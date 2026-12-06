package com.awwsheeshh.sheeshsphone

import android.app.admin.DevicePolicyManager
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ComponentName
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.hardware.camera2.CameraAccessException
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.media.AudioManager
import android.media.MediaMetadata
import android.media.session.MediaController
import android.media.session.MediaSessionManager
import android.media.session.PlaybackState
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.AlarmClock
import android.provider.MediaStore
import android.provider.Settings
import android.text.TextUtils
import android.view.KeyEvent
import androidx.core.content.FileProvider
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

data class RumiActionOutcome(
    val ok: Boolean,
    val message: String,
    val closeToolkit: Boolean = true,
    val needsSetup: Boolean = false,
    val setupType: String? = null, // "accessibility" | "device_admin" | "notification_listener"
    val extraUri: Uri? = null
)

/**
 * Native hardware & Android system action executors for Rumi's Radial Toolkit.
 * Every action preserves Android permission/security boundaries and fails gracefully.
 */
object RumiToolkitActions {

    // ---- 1. Flashlight (CameraManager) --------------------------------------
    class FlashlightController(private val context: Context) {
        private val cameraManager = context.getSystemService(Context.CAMERA_SERVICE) as? CameraManager
        private val handler = Handler(Looper.getMainLooper())
        private var torchCameraId: String? = null
        @Volatile
        var isTorchOn: Boolean = false
            private set
        @Volatile
        var onTorchStateChanged: ((Boolean) -> Unit)? = null

        private val torchCallback = object : CameraManager.TorchCallback() {
            override fun onTorchModeChanged(cameraId: String, enabled: Boolean) {
                if (torchCameraId == null || torchCameraId == cameraId) {
                    isTorchOn = enabled
                    handler.post { onTorchStateChanged?.invoke(enabled) }
                }
            }

            override fun onTorchModeUnavailable(cameraId: String) {
                if (torchCameraId == cameraId) {
                    isTorchOn = false
                    handler.post { onTorchStateChanged?.invoke(false) }
                }
            }
        }

        fun start() {
            torchCameraId = resolveFlashCameraId()
            if (torchCameraId != null) {
                try {
                    cameraManager?.registerTorchCallback(torchCallback, handler)
                } catch (_: Exception) {}
            }
        }

        fun stop() {
            try {
                cameraManager?.unregisterTorchCallback(torchCallback)
            } catch (_: Exception) {}
        }

        fun hasTorch(): Boolean {
            if (torchCameraId == null) torchCameraId = resolveFlashCameraId()
            return torchCameraId != null
        }

        private fun resolveFlashCameraId(): String? {
            val cm = cameraManager ?: return null
            return try {
                var fallbackId: String? = null
                for (id in cm.cameraIdList) {
                    val chars = cm.getCameraCharacteristics(id)
                    val hasFlash = chars.get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true
                    if (!hasFlash) continue
                    val facing = chars.get(CameraCharacteristics.LENS_FACING)
                    if (facing == CameraCharacteristics.LENS_FACING_BACK) return id
                    if (fallbackId == null) fallbackId = id
                }
                fallbackId
            } catch (_: Exception) {
                null
            }
        }

        fun toggle(): RumiActionOutcome {
            val cm = cameraManager
            val id = torchCameraId ?: resolveFlashCameraId()
            torchCameraId = id
            if (cm == null || id == null) {
                return RumiActionOutcome(
                    ok = false,
                    message = "This device doesn't have a camera flashlight.",
                    closeToolkit = false
                )
            }
            val next = !isTorchOn
            return try {
                cm.setTorchMode(id, next)
                isTorchOn = next
                RumiActionOutcome(
                    ok = true,
                    message = if (next) "Flashlight on!" else "Flashlight off.",
                    closeToolkit = false
                )
            } catch (e: CameraAccessException) {
                val msg = when (e.reason) {
                    CameraAccessException.CAMERA_IN_USE,
                    CameraAccessException.MAX_CAMERAS_IN_USE -> "Camera is busy in another app right now."
                    CameraAccessException.CAMERA_DISABLED -> "Camera flashlight is disabled by device policy."
                    else -> "Couldn't toggle flashlight right now."
                }
                RumiActionOutcome(ok = false, message = msg, closeToolkit = false)
            } catch (_: SecurityException) {
                RumiActionOutcome(
                    ok = false,
                    message = "Flashlight permission unavailable on this device.",
                    closeToolkit = false
                )
            } catch (_: Exception) {
                RumiActionOutcome(ok = false, message = "Flashlight unavailable.", closeToolkit = false)
            }
        }
    }

    // ---- 2. Media Controls (MediaSessionManager + AudioManager fallback) ----
    object MediaControlHelper {
        data class MediaSessionSummary(
            val hasSession: Boolean,
            val isPlaying: Boolean,
            val title: String?,
            val artist: String?,
            val packageName: String?,
            val hasNotificationAccess: Boolean,
            val volumePercent: Int
        )

        private fun getActiveController(ctx: Context): MediaController? {
            if (!RumiNotificationListenerService.isPermissionGranted(ctx)) return null
            return try {
                val msm = ctx.getSystemService(Context.MEDIA_SESSION_SERVICE) as? MediaSessionManager ?: return null
                val comp = ComponentName(ctx, RumiNotificationListenerService::class.java)
                val list = msm.getActiveSessions(comp)
                list.firstOrNull {
                    val s = it.playbackState?.state
                    s == PlaybackState.STATE_PLAYING || s == PlaybackState.STATE_BUFFERING
                } ?: list.firstOrNull()
            } catch (_: Exception) {
                null
            }
        }

        fun getSummary(ctx: Context): MediaSessionSummary {
            val am = ctx.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
            val curVol = am?.getStreamVolume(AudioManager.STREAM_MUSIC) ?: 0
            val maxVol = am?.getStreamMaxVolume(AudioManager.STREAM_MUSIC)?.coerceAtLeast(1) ?: 15
            val volPct = ((curVol.toFloat() / maxVol.toFloat()) * 100f).toInt().coerceIn(0, 100)
            val hasAccess = RumiNotificationListenerService.isPermissionGranted(ctx)
            val ctrl = getActiveController(ctx)
            if (ctrl != null) {
                val s = ctrl.playbackState?.state
                val playing = s == PlaybackState.STATE_PLAYING || s == PlaybackState.STATE_BUFFERING
                val title = ctrl.metadata?.getString(MediaMetadata.METADATA_KEY_TITLE)?.take(42)
                val artist = ctrl.metadata?.getString(MediaMetadata.METADATA_KEY_ARTIST)?.take(32)
                return MediaSessionSummary(
                    hasSession = true,
                    isPlaying = playing,
                    title = title,
                    artist = artist,
                    packageName = ctrl.packageName,
                    hasNotificationAccess = hasAccess,
                    volumePercent = volPct
                )
            }
            val audioActive = try { am?.isMusicActive == true } catch (_: Exception) { false }
            return MediaSessionSummary(
                hasSession = audioActive,
                isPlaying = audioActive,
                title = null,
                artist = null,
                packageName = null,
                hasNotificationAccess = hasAccess,
                volumePercent = volPct
            )
        }

        private fun dispatchMediaKey(ctx: Context, keyCode: Int): Boolean {
            val am = ctx.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return false
            return try {
                val now = SystemClock.uptimeMillis()
                am.dispatchMediaKeyEvent(KeyEvent(now, now, KeyEvent.ACTION_DOWN, keyCode, 0))
                am.dispatchMediaKeyEvent(KeyEvent(now, now, KeyEvent.ACTION_UP, keyCode, 0))
                true
            } catch (_: Exception) {
                false
            }
        }

        fun playPause(ctx: Context): RumiActionOutcome {
            val ctrl = getActiveController(ctx)
            if (ctrl != null) {
                val state = ctrl.playbackState?.state
                val playing = state == PlaybackState.STATE_PLAYING || state == PlaybackState.STATE_BUFFERING
                return try {
                    if (playing) ctrl.transportControls.pause() else ctrl.transportControls.play()
                    RumiActionOutcome(true, if (playing) "Paused ♪" else "Playing ♪", closeToolkit = false)
                } catch (_: Exception) {
                    val sent = dispatchMediaKey(ctx, KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE)
                    RumiActionOutcome(sent, if (sent) "Play / Pause toggled ♪" else "No active media player.", closeToolkit = false)
                }
            }
            val sent = dispatchMediaKey(ctx, KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE)
            return RumiActionOutcome(sent, if (sent) "Sent Play / Pause ♪" else "Could not reach a media player.", closeToolkit = false)
        }

        fun next(ctx: Context): RumiActionOutcome {
            val ctrl = getActiveController(ctx)
            if (ctrl != null) {
                try {
                    ctrl.transportControls.skipToNext()
                    return RumiActionOutcome(true, "Next track ♪", closeToolkit = false)
                } catch (_: Exception) {}
            }
            val sent = dispatchMediaKey(ctx, KeyEvent.KEYCODE_MEDIA_NEXT)
            return RumiActionOutcome(sent, if (sent) "Next track ♪" else "Could not skip forward.", closeToolkit = false)
        }

        fun previous(ctx: Context): RumiActionOutcome {
            val ctrl = getActiveController(ctx)
            if (ctrl != null) {
                try {
                    ctrl.transportControls.skipToPrevious()
                    return RumiActionOutcome(true, "Previous track ♪", closeToolkit = false)
                } catch (_: Exception) {}
            }
            val sent = dispatchMediaKey(ctx, KeyEvent.KEYCODE_MEDIA_PREVIOUS)
            return RumiActionOutcome(sent, if (sent) "Previous track ♪" else "Could not go back a track.", closeToolkit = false)
        }

        fun adjustVolume(ctx: Context, direction: Int): RumiActionOutcome {
            val am = ctx.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
                ?: return RumiActionOutcome(false, "Audio service unavailable.", closeToolkit = false)
            return try {
                am.adjustStreamVolume(AudioManager.STREAM_MUSIC, direction, AudioManager.FLAG_SHOW_UI)
                val pct = getSummary(ctx).volumePercent
                val label = when (direction) {
                    AudioManager.ADJUST_RAISE -> "Volume $pct%"
                    AudioManager.ADJUST_LOWER -> "Volume $pct%"
                    AudioManager.ADJUST_TOGGLE_MUTE -> "Toggled mute"
                    else -> "Volume $pct%"
                }
                RumiActionOutcome(true, label, closeToolkit = false)
            } catch (_: SecurityException) {
                RumiActionOutcome(false, "Do Not Disturb restricts volume changes.", closeToolkit = false)
            } catch (_: Exception) {
                RumiActionOutcome(false, "Could not adjust volume.", closeToolkit = false)
            }
        }
    }

    // ---- 3. Lock Phone (DevicePolicyManager or API 28+ Accessibility) -------
    object LockController {
        fun isAuthorized(ctx: Context): Boolean {
            val dpm = ctx.getSystemService(Context.DEVICE_POLICY_SERVICE) as? DevicePolicyManager
            val adminOk = dpm?.isAdminActive(RumiDeviceAdminReceiver.componentName(ctx)) == true
            val a11yLockOk = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && RumiTypingAccessibilityService.isServiceRunning
            return adminOk || a11yLockOk
        }

        fun lockPhone(ctx: Context): RumiActionOutcome {
            val dpm = ctx.getSystemService(Context.DEVICE_POLICY_SERVICE) as? DevicePolicyManager
            if (dpm?.isAdminActive(RumiDeviceAdminReceiver.componentName(ctx)) == true) {
                return try {
                    dpm.lockNow()
                    RumiActionOutcome(true, "Nighty night~", closeToolkit = true)
                } catch (_: SecurityException) {
                    RumiActionOutcome(
                        ok = false,
                        message = "Device Admin lock permission is needed to lock the screen.",
                        closeToolkit = false,
                        needsSetup = true,
                        setupType = "device_admin"
                    )
                }
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && RumiTypingAccessibilityService.performGlobalLockScreen()) {
                return RumiActionOutcome(true, "Nighty night~", closeToolkit = true)
            }
            return RumiActionOutcome(
                ok = false,
                message = "Enable Rumi Device Admin (lock-only) or Accessibility to lock your phone.",
                closeToolkit = false,
                needsSetup = true,
                setupType = "device_admin"
            )
        }
    }

    // ---- 4. Back Navigation (Optional AccessibilityService) ----------------
    object BackController {
        fun isAuthorized(ctx: Context): Boolean =
            RumiTypingAccessibilityService.isAccessibilityEnabled(ctx) && RumiTypingAccessibilityService.isServiceRunning

        fun performBack(ctx: Context): RumiActionOutcome {
            if (RumiTypingAccessibilityService.performGlobalBack()) {
                return RumiActionOutcome(true, "Back!", closeToolkit = true)
            }
            return RumiActionOutcome(
                ok = false,
                message = "System-wide Back requires Rumi's optional Accessibility service. Typed text and screen contents are never read.",
                closeToolkit = false,
                needsSetup = true,
                setupType = "accessibility"
            )
        }
    }

    // ---- 5. Quick Note Persistence (SheeshDatabaseHelper) ------------------
    object QuickNoteRepository {
        private const val LOCAL_SCOPE = "shytphone:user:1:"
        private const val FEATURE_NOTES = "notes"
        private const val KV_SNAPSHOT_KEY = "shytphone:user:1:sheeshphone:snapshot:notes"
        private const val KV_BACKUP_KEY = "shytphone:user:1:shytphone-notes-unsynced-v1"
        private const val KV_LEGACY_KEY = "shytphone:user:1:shytphone-notes-v1"

        fun saveQuickNote(ctx: Context, rawTitle: String, rawBody: String): RumiActionOutcome {
            val title = rawTitle.trim()
            val body = rawBody.trim()
            if (title.isEmpty() && body.isEmpty()) {
                return RumiActionOutcome(false, "Write something before saving.", closeToolkit = false)
            }
            return try {
                val db = SheeshDatabaseHelper.getInstance(ctx)
                val snap = db.loadSnapshot(LOCAL_SCOPE, FEATURE_NOTES)
                val arr = parseNotesArray(snap.data)
                    ?: parseNotesArray(readKvValue(db, KV_LEGACY_KEY))
                    ?: JSONArray()

                val nowMs = System.currentTimeMillis()
                val nowSec = maxOf(nowMs / 1000L, snap.updatedAt + 1L)
                val nextRev = snap.revision + 1
                val displayTitle = if (title.isNotEmpty()) title else {
                    val fmt = SimpleDateFormat("MMM d, HH:mm", Locale.getDefault())
                    "Quick Note · ${fmt.format(Date(nowMs))}"
                }
                val encodedHtmlBody = TextUtils.htmlEncode(body).replace("\n", "<br>")
                val noteObj = JSONObject()
                    .put("id", "qn_${nowMs}_${(100..999).random()}")
                    .put("title", displayTitle)
                    .put("content", encodedHtmlBody)
                    .put("pinned", false)
                    .put("archived", false)
                    .put("secret", false)
                    .put("created", nowMs)
                    .put("updated", nowMs)

                val updated = JSONArray()
                updated.put(noteObj)
                for (i in 0 until arr.length()) {
                    updated.put(arr.get(i))
                }
                val dataStr = updated.toString()
                db.saveSnapshot(LOCAL_SCOPE, FEATURE_NOTES, dataStr, nextRev, nowSec)

                val kvSnap = JSONObject()
                    .put("data", updated)
                    .put("revision", nextRev)
                    .put("updatedAt", nowSec)
                    .toString()
                db.setKv(LOCAL_SCOPE, KV_SNAPSHOT_KEY, kvSnap)

                // Keep unsynced backup synchronized if it exists in kv_store
                if (!readKvValue(db, KV_BACKUP_KEY).isNullOrBlank()) {
                    db.setKv(LOCAL_SCOPE, KV_BACKUP_KEY, dataStr)
                }

                RumiActionOutcome(true, "Saved to Notes!", closeToolkit = false)
            } catch (_: Exception) {
                RumiActionOutcome(false, "Couldn't save note locally.", closeToolkit = false)
            }
        }

        private fun parseNotesArray(raw: String?): JSONArray? {
            if (raw.isNullOrBlank()) return null
            return try {
                JSONArray(raw)
            } catch (_: Exception) {
                null
            }
        }

        private fun readKvValue(db: SheeshDatabaseHelper, key: String): String? {
            return try {
                val all = JSONObject(db.getAllKvJson(LOCAL_SCOPE))
                if (all.has(key) && !all.isNull(key)) all.optString(key, "") else null
            } catch (_: Exception) {
                null
            }
        }
    }

    // ---- 6. Screenshot Saving (MediaStore / FileProvider) ------------------
    object ScreenshotSaver {
        fun saveBitmap(ctx: Context, bitmap: Bitmap): Uri? {
            val stamp = SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(Date())
            val fileName = "Rumi_Screenshot_$stamp.png"
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val values = ContentValues().apply {
                    put(MediaStore.Images.Media.DISPLAY_NAME, fileName)
                    put(MediaStore.Images.Media.MIME_TYPE, "image/png")
                    put(MediaStore.Images.Media.RELATIVE_PATH, "${Environment.DIRECTORY_PICTURES}/SheeshScreenshots")
                    put(MediaStore.Images.Media.IS_PENDING, 1)
                }
                val resolver = ctx.contentResolver
                val uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values) ?: return null
                return try {
                    resolver.openOutputStream(uri)?.use { out ->
                        bitmap.compress(Bitmap.CompressFormat.PNG, 100, out)
                    }
                    values.clear()
                    values.put(MediaStore.Images.Media.IS_PENDING, 0)
                    resolver.update(uri, values, null, null)
                    uri
                } catch (_: Exception) {
                    try { resolver.delete(uri, null, null) } catch (_: Exception) {}
                    null
                }
            } else {
                val dir = File(ctx.getExternalFilesDir(Environment.DIRECTORY_PICTURES), "Screenshots")
                if (!dir.exists()) dir.mkdirs()
                val file = File(dir, fileName)
                return try {
                    FileOutputStream(file).use { out ->
                        bitmap.compress(Bitmap.CompressFormat.PNG, 100, out)
                    }
                    FileProvider.getUriForFile(ctx, "${ctx.packageName}.fileprovider", file)
                } catch (_: Exception) {
                    null
                }
            }
        }
    }

    // ---- 7. Rumi Play (Phase 8, non-repeating & respects quiet mode) -------
    object RumiPlayController {
        private var lastIndex = -1
        private val PLAY_OPTIONS = listOf(
            Triple("dance", "headphones", "Wiggle dance time~ ♪"),
            Triple("happy", "cheer", "Big stretch!! Feel better?"),
            Triple("love", "none", "Sending pocket sparkles ♡"),
            Triple("surprised", "none", "Peekaboo! Caught you smiling!"),
            Triple("mischievous", "none", "Hehe~ Rumi zoomies activated!")
        )

        fun nextPlay(ctx: Context): Triple<String, String, String?> {
            val quiet = RumiPreferences.isGlobalQuietMode(ctx)
            var idx = (PLAY_OPTIONS.indices).random()
            if (PLAY_OPTIONS.size > 1 && idx == lastIndex) {
                idx = (idx + 1) % PLAY_OPTIONS.size
            }
            lastIndex = idx
            val (expr, prop, line) = PLAY_OPTIONS[idx]
            return if (quiet) {
                Triple(if (expr == "dance") "happy" else expr, prop, null)
            } else {
                Triple(expr, prop, line)
            }
        }
    }

    // ---- 8. Extended Configurable Actions (Phase 7) ------------------------
    fun launchAdditionalAction(ctx: Context, actionId: String): RumiActionOutcome {
        return when (actionId) {
            RumiToolkitPreferences.ACTION_HOME -> {
                val homeIntent = Intent(Intent.ACTION_MAIN).apply {
                    addCategory(Intent.CATEGORY_HOME)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                startSafely(ctx, homeIntent, "Home!", "Could not open Home screen.")
            }
            RumiToolkitPreferences.ACTION_TIMER -> {
                val timerIntent = Intent(AlarmClock.ACTION_SHOW_TIMERS).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                val res = startSafely(ctx, timerIntent, "Timers!", "")
                if (res.ok) res else {
                    val setTimer = Intent(AlarmClock.ACTION_SET_TIMER).apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    startSafely(ctx, setTimer, "Set a timer!", "No clock/timer app found.")
                }
            }
            RumiToolkitPreferences.ACTION_OPEN_APP -> {
                val appIntent = Intent(ctx, MainActivity::class.java).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                }
                startSafely(ctx, appIntent, "Opening Sheesh's Phone…", "Could not open app.")
            }
            RumiToolkitPreferences.ACTION_CONNECTIVITY -> {
                val netIntent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    Intent(Settings.Panel.ACTION_INTERNET_CONNECTIVITY)
                } else {
                    Intent(Settings.ACTION_WIFI_SETTINGS)
                }.apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
                startSafely(ctx, netIntent, "Connectivity panel!", "Could not open network settings.")
            }
            RumiToolkitPreferences.ACTION_OPEN_CAMERA -> {
                val camIntent = Intent(MediaStore.INTENT_ACTION_STILL_IMAGE_CAMERA).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                startSafely(ctx, camIntent, "Opening Camera!", "No camera app found.")
            }
            RumiToolkitPreferences.ACTION_CLIPBOARD -> {
                readOrClearClipboard(ctx)
            }
            else -> RumiActionOutcome(false, "Action not supported.", closeToolkit = false)
        }
    }

    private fun readOrClearClipboard(ctx: Context): RumiActionOutcome {
        return try {
            val cm = ctx.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
            val clip: ClipData? = cm?.primaryClip
            val itemText = clip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(ctx)?.toString()?.trim()
            if (itemText.isNullOrEmpty()) {
                RumiActionOutcome(true, "Clipboard is empty.", closeToolkit = false)
            } else {
                val preview = if (itemText.length > 36) itemText.take(36) + "…" else itemText
                RumiActionOutcome(true, "Clipboard: \"$preview\"", closeToolkit = false)
            }
        } catch (_: Exception) {
            RumiActionOutcome(false, "Clipboard access is restricted here.", closeToolkit = false)
        }
    }

    private fun startSafely(ctx: Context, intent: Intent, okMsg: String, errMsg: String): RumiActionOutcome {
        return try {
            ctx.startActivity(intent)
            RumiActionOutcome(true, okMsg, closeToolkit = true)
        } catch (_: Exception) {
            RumiActionOutcome(false, errMsg, closeToolkit = false)
        }
    }
}
