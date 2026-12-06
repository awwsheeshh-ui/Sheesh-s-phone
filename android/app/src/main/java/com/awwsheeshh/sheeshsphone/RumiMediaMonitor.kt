package com.awwsheeshh.sheeshsphone

import android.content.ComponentName
import android.content.Context
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.AudioPlaybackConfiguration
import android.media.MediaMetadata
import android.media.session.MediaController
import android.media.session.MediaSessionManager
import android.media.session.PlaybackState
import android.os.Build
import android.os.Handler
import android.os.Looper

data class RumiMediaState(
    val kind: String = "none", // "none" | "music" | "video"
    val playing: Boolean = false,
    val pausedRecently: Boolean = false,
    val packageName: String? = null,
    val trackTitle: String? = null,
    val trackArtist: String? = null,
    val trackChangedToken: Int = 0,
    val usingMediaSessions: Boolean = false
)

/**
 * Event-driven MediaSessionManager + AudioPlaybackCallback monitor.
 * Never records or intercepts audio; reads only public playback state & metadata.
 */
class RumiMediaMonitor(
    private val context: Context,
    private val onStateChanged: (RumiMediaState) -> Unit
) {
    private val handler = Handler(Looper.getMainLooper())
    private val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
    private val mediaSessionManager = context.getSystemService(Context.MEDIA_SESSION_SERVICE) as? MediaSessionManager

    private val activeCallbacks = LinkedHashMap<MediaController, MediaController.Callback>()
    private var sessionsListener: MediaSessionManager.OnActiveSessionsChangedListener? = null
    private var audioPlaybackCallback: AudioManager.AudioPlaybackCallback? = null

    private var lastTrackSignature: String = ""
    private var trackChangeCounter = 0
    private var lastPausedAtMs = 0L
    private var lastKind = "none"
    private var lastPackage: String? = null
    private var pauseClearRunnable: Runnable? = null

    private var currentState = RumiMediaState()
    private var started = false

    fun getCurrentState(): RumiMediaState = currentState

    fun start() {
        if (started) return
        started = true
        attachSessionListenerIfPermitted()
        attachAudioPlaybackFallback()
        evaluateNow()
    }

    fun refreshPermissionsAndRebind() {
        if (!started) return
        detachSessionListener()
        attachSessionListenerIfPermitted()
        evaluateNow()
    }

    fun stop() {
        started = false
        pauseClearRunnable?.let { handler.removeCallbacks(it) }
        detachSessionListener()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && audioPlaybackCallback != null) {
            try {
                audioManager?.unregisterAudioPlaybackCallback(audioPlaybackCallback!!)
            } catch (_: Exception) {}
            audioPlaybackCallback = null
        }
    }

    private fun attachSessionListenerIfPermitted() {
        val msm = mediaSessionManager ?: return
        if (!RumiNotificationListenerService.isPermissionGranted(context)) return
        val comp = ComponentName(context, RumiNotificationListenerService::class.java)
        val listener = MediaSessionManager.OnActiveSessionsChangedListener { controllers ->
            handler.post {
                bindControllers(controllers ?: emptyList())
                evaluateNow(controllers ?: emptyList())
            }
        }
        sessionsListener = listener
        try {
            msm.addOnActiveSessionsChangedListener(listener, comp, handler)
            val existing = msm.getActiveSessions(comp)
            bindControllers(existing)
        } catch (_: SecurityException) {
            sessionsListener = null
        } catch (_: Exception) {}
    }

    private fun detachSessionListener() {
        val listener = sessionsListener
        if (listener != null) {
            try { mediaSessionManager?.removeOnActiveSessionsChangedListener(listener) } catch (_: Exception) {}
            sessionsListener = null
        }
        activeCallbacks.forEach { (controller, cb) ->
            try { controller.unregisterCallback(cb) } catch (_: Exception) {}
        }
        activeCallbacks.clear()
    }

    private fun bindControllers(controllers: List<MediaController>) {
        activeCallbacks.forEach { (controller, cb) ->
            try { controller.unregisterCallback(cb) } catch (_: Exception) {}
        }
        activeCallbacks.clear()
        controllers.forEach { controller ->
            val cb = object : MediaController.Callback() {
                override fun onPlaybackStateChanged(state: PlaybackState?) {
                    handler.post { evaluateNow() }
                }
                override fun onMetadataChanged(metadata: MediaMetadata?) {
                    handler.post { evaluateNow() }
                }
                override fun onSessionDestroyed() {
                    handler.post { evaluateNow() }
                }
            }
            try {
                controller.registerCallback(cb, handler)
                activeCallbacks[controller] = cb
            } catch (_: Exception) {}
        }
    }

    private fun attachAudioPlaybackFallback() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val cb = object : AudioManager.AudioPlaybackCallback() {
                override fun onPlaybackConfigChanged(configs: MutableList<AudioPlaybackConfiguration>?) {
                    handler.post { evaluateNow() }
                }
            }
            audioPlaybackCallback = cb
            try {
                audioManager?.registerAudioPlaybackCallback(cb, handler)
            } catch (_: Exception) {}
        }
    }

    fun evaluateNow(overrideControllers: List<MediaController>? = null) {
        if (!started) return
        val canUseSessions = RumiNotificationListenerService.isPermissionGranted(context)
        if (canUseSessions) {
            val controllers = overrideControllers ?: try {
                val comp = ComponentName(context, RumiNotificationListenerService::class.java)
                mediaSessionManager?.getActiveSessions(comp) ?: emptyList()
            } catch (_: Exception) {
                emptyList()
            }
            val chosen = controllers.firstOrNull { isPlayingState(it.playbackState?.state) }
                ?: controllers.firstOrNull { it.playbackState?.state == PlaybackState.STATE_PAUSED }
            if (chosen != null) {
                val pbState = chosen.playbackState?.state ?: PlaybackState.STATE_NONE
                val playing = isPlayingState(pbState)
                val pkg = chosen.packageName
                val meta = chosen.metadata
                val title = meta?.getString(MediaMetadata.METADATA_KEY_TITLE)?.take(64)
                val artist = meta?.getString(MediaMetadata.METADATA_KEY_ARTIST)?.take(48)
                val kind = classifyMediaKind(pkg, meta)
                val sig = "${pkg ?: ""}|${title ?: ""}|${artist ?: ""}"
                if (playing && sig.isNotBlank() && sig != lastTrackSignature && lastTrackSignature.isNotBlank()) {
                    trackChangeCounter++
                }
                if (sig.isNotBlank()) lastTrackSignature = sig

                if (!playing && pbState == PlaybackState.STATE_PAUSED && (lastKind != "none" || kind != "none")) {
                    markPaused(kind, pkg)
                } else if (playing) {
                    lastKind = kind
                    lastPackage = pkg
                    pauseClearRunnable?.let { handler.removeCallbacks(it) }
                }

                val pausedRecent = !playing && pbState == PlaybackState.STATE_PAUSED && (System.currentTimeMillis() - lastPausedAtMs) < 9000L
                publishState(
                    RumiMediaState(
                        kind = if (playing || pausedRecent) kind else "none",
                        playing = playing,
                        pausedRecently = pausedRecent,
                        packageName = pkg,
                        trackTitle = title,
                        trackArtist = artist,
                        trackChangedToken = trackChangeCounter,
                        usingMediaSessions = true
                    )
                )
                return
            }
        }

        // Fallback when Notification Listener is disabled or no active MediaSession exists:
        // Use AudioManager active playback without faking metadata or unsupported video state.
        val audioActive = isFallbackAudioPlaying()
        if (audioActive) {
            val fallbackKind = if (lastKind == "video") "video" else "music"
            lastKind = fallbackKind
            pauseClearRunnable?.let { handler.removeCallbacks(it) }
            publishState(
                RumiMediaState(
                    kind = fallbackKind,
                    playing = true,
                    pausedRecently = false,
                    packageName = lastPackage,
                    trackChangedToken = trackChangeCounter,
                    usingMediaSessions = canUseSessions
                )
            )
        } else {
            val pausedRecent = lastKind != "none" && (System.currentTimeMillis() - lastPausedAtMs) < 5500L
            publishState(
                RumiMediaState(
                    kind = if (pausedRecent) lastKind else "none",
                    playing = false,
                    pausedRecently = pausedRecent,
                    packageName = lastPackage,
                    trackChangedToken = trackChangeCounter,
                    usingMediaSessions = canUseSessions
                )
            )
        }
    }

    private fun markPaused(kind: String, pkg: String?) {
        lastKind = kind
        lastPackage = pkg
        lastPausedAtMs = System.currentTimeMillis()
        pauseClearRunnable?.let { handler.removeCallbacks(it) }
        val r = Runnable {
            lastKind = "none"
            evaluateNow()
        }
        pauseClearRunnable = r
        handler.postDelayed(r, 9200L)
    }

    private fun isFallbackAudioPlaying(): Boolean {
        val am = audioManager ?: return false
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                val hasMediaUsage = am.activePlaybackConfigurations.any { cfg ->
                    val usage = cfg.audioAttributes.usage
                    usage == AudioAttributes.USAGE_MEDIA
                }
                if (hasMediaUsage) return true
            } catch (_: Exception) {}
        }
        return try {
            am.isMusicActive
        } catch (_: Exception) {
            false
        }
    }

    private fun isPlayingState(state: Int?): Boolean =
        state == PlaybackState.STATE_PLAYING || state == PlaybackState.STATE_BUFFERING

    private fun classifyMediaKind(packageName: String?, metadata: MediaMetadata?): String {
        val profile = RumiPreferences.getProfileForPackage(context, packageName)
        if (profile != null) {
            if (profile.category == RumiAppCategory.VIDEO) return "video"
            if (profile.category == RumiAppCategory.MUSIC) return "music"
        }
        val pkg = (packageName ?: "").lowercase()
        if (pkg.contains("youtube") && !pkg.contains("music")) return "video"
        if (pkg.contains("netflix") || pkg.contains("vlc") || pkg.contains("mxtech") || pkg.contains("prime") || pkg.contains("disney") || pkg.contains("twitch")) {
            return "video"
        }
        if (pkg.contains("spotify") || pkg.contains("music") || pkg.contains("audio") || pkg.contains("soundcloud")) {
            return "music"
        }
        // Browser media without explicit music artist/album metadata is usually video or web stream
        val artist = metadata?.getString(MediaMetadata.METADATA_KEY_ARTIST)
        val album = metadata?.getString(MediaMetadata.METADATA_KEY_ALBUM)
        if (!artist.isNullOrBlank() || !album.isNullOrBlank()) return "music"
        if (pkg.contains("chrome") || pkg.contains("firefox") || pkg.contains("browser") || pkg.contains("edge")) return "video"
        return "music"
    }

    private fun publishState(next: RumiMediaState) {
        if (next != currentState) {
            currentState = next
            onStateChanged(next)
        }
    }
}
