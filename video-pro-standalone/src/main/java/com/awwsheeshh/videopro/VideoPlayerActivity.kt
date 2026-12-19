package com.awwsheeshh.videopro

import android.app.AlertDialog
import android.content.ContentValues
import android.content.Intent
import android.graphics.Color
import android.media.AudioManager
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.ImageButton
import android.widget.LinearLayout
import android.widget.SeekBar
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.CaptionStyleCompat
import androidx.media3.ui.PlayerView
import java.io.File
import java.util.Locale

private const val P_BG = 0xFF07090C.toInt()
private const val P_TEXT = 0xFFF6F7F9.toInt()
private const val P_MUTED = 0xFFADB3BD.toInt()
private const val P_BLUE = 0xFF4C9CF6.toInt()

class VideoPlayerActivity : AppCompatActivity() {
    private lateinit var playerView: PlayerView
    private lateinit var player: ExoPlayer
    private lateinit var overlay: LinearLayout
    private lateinit var titleView: TextView
    private lateinit var playButton: TextView
    private lateinit var progress: SeekBar
    private lateinit var elapsed: TextView
    private lateinit var remaining: TextView
    private lateinit var speedButton: TextView
    private lateinit var resizeButton: TextView
    private var uri: Uri? = null
    private var videoTitle = "Video"
    private var queueUris = arrayListOf<String>()
    private var queueTitles = arrayListOf<String>()
    private var queueIndex = 0
    private var resizeIndex = 0
    private var locked = false
    private var backgroundPlayback = true
    private var nightMode = false
    private var subtitleSizeSp = 20f
    private var seekSeconds = 10
    private var autoHideSeconds = 4
    private var touchStartX = 0f
    private var touchStartY = 0f
    private var lastTouchX = 0f
    private var lastTouchY = 0f
    private var lastTapTime = 0L
    private var ignoreGesture = false
    private val handler = Handler(Looper.getMainLooper())
    private val hideControls = Runnable { if (!locked) overlay.visibility = View.GONE }
    private val updateProgress = object : Runnable {
        override fun run() {
            if (::player.isInitialized && player.isPlaying && ::progress.isInitialized && !progress.isPressed) {
                val duration = player.duration.coerceAtLeast(0L)
                if (duration > 0) progress.progress = (player.currentPosition * progress.max / duration).toInt()
                elapsed.text = clock(player.currentPosition)
                remaining.text = "-${clock((duration - player.currentPosition).coerceAtLeast(0))}"
            }
            handler.postDelayed(this, 250)
        }
    }

    private val subtitlePicker = registerForActivityResult(ActivityResultContracts.OpenDocument()) { picked ->
        if (picked != null) addExternalSubtitle(picked)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        window.statusBarColor = Color.BLACK
        window.navigationBarColor = Color.BLACK
        hideSystemBars()
        uri = Uri.parse(intent.getStringExtra(EXTRA_URI) ?: return finish())
        videoTitle = intent.getStringExtra(EXTRA_TITLE).orEmpty().ifBlank { "Video" }
        queueUris = intent.getStringArrayListExtra(EXTRA_QUEUE_URIS) ?: arrayListOf(uri.toString())
        queueTitles = intent.getStringArrayListExtra(EXTRA_QUEUE_TITLES) ?: arrayListOf(videoTitle)
        queueIndex = intent.getIntExtra(EXTRA_INDEX, 0).coerceIn(0, (queueUris.size - 1).coerceAtLeast(0))
        backgroundPlayback = intent.getBooleanExtra(EXTRA_BACKGROUND_PLAYBACK, true)
        seekSeconds = intent.getIntExtra(EXTRA_SEEK_SECONDS, 10).coerceAtLeast(1)
        autoHideSeconds = intent.getIntExtra(EXTRA_AUTOHIDE_SECONDS, 4).coerceAtLeast(0)
        subtitleSizeSp = intent.getIntExtra(EXTRA_SUBTITLE_SIZE_SP, 20).toFloat()
        buildPlayerView()
        val savedPosition = savedInstanceState?.getLong(STATE_POSITION)
        val resumePosition = intent.getLongExtra(EXTRA_RESUME_POSITION, 0L)
        val startPosition = savedPosition ?: if (intent.getBooleanExtra(EXTRA_SHOW_CONTINUE, true)) resumePosition else 0L
        initPlayer(startPosition)
        speedButton.text = String.format(Locale.ROOT, "%.1f×", player.playbackParameters.speed)
        applySubtitleStyle(if (VideoPreferences.subtitleStyle == "Yellow · dark outline") Color.YELLOW else Color.WHITE)
        if (intent.getBooleanExtra(EXTRA_SHOW_CONTINUE, true) && intent.getLongExtra(EXTRA_RESUME_POSITION, 0L) > 3000) {
            AlertDialog.Builder(this).setTitle("Continue watching?")
                .setMessage("Continue from where you stopped.")
                .setNegativeButton("Start over") { _, _ -> player.seekTo(0) }
                .setPositiveButton("Continue") { _, _ -> player.seekTo(intent.getLongExtra(EXTRA_RESUME_POSITION, 0L)) }
                .show()
        }
        handler.post(updateProgress)
        showControls()
    }

    private fun buildPlayerView() {
        val frame = FrameLayout(this).apply { setBackgroundColor(Color.BLACK) }
        playerView = PlayerView(this).apply {
            useController = false
            resizeMode = AspectRatioFrameLayout.RESIZE_MODE_FIT
            setShutterBackgroundColor(Color.BLACK)
            setBackgroundColor(Color.BLACK)
        }
        frame.addView(playerView, FrameLayout.LayoutParams(-1, -1))
        overlay = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(14), dp(10), dp(14), dp(12))
            background = android.graphics.drawable.GradientDrawable(android.graphics.drawable.GradientDrawable.Orientation.TOP_BOTTOM, intArrayOf(0xCC000000.toInt(), 0x00000000, 0xD9000000.toInt()))
        }
        val top = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        top.addView(controlButton("‹", 29) { finish() }, lp(42, 44))
        val titleBox = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(7), 0, dp(5), 0) }
        titleView = text(videoTitle, 16, P_TEXT, true).apply { maxLines = 1; ellipsize = android.text.TextUtils.TruncateAt.END }
        titleBox.addView(titleView)
        titleBox.addView(text("LOCAL VIDEO", 9, P_MUTED, true))
        top.addView(titleBox, LinearLayout.LayoutParams(0, -2, 1f))
        top.addView(controlButton("HW", 13) { showDecoderInfo() }, lp(44, 42))
        top.addView(controlButton("⋮", 23) { showPlayerMenu() }, lp(42, 42))
        overlay.addView(top)
        val spacer = FrameLayout(this)
        overlay.addView(spacer, LinearLayout.LayoutParams(-1, 0, 1f))
        val toolRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER }
        speedButton = controlButton("1×", 13) { showSpeedSheet() }
        resizeButton = controlButton("FIT", 11) { cycleResize() }
        toolRow.addView(speedButton, lp(54, 44))
        toolRow.addView(controlButton("◖", 18) { showAudioTracks() }, lp(48, 44))
        toolRow.addView(controlButton("CC", 12) { showSubtitleTracks() }, lp(48, 44))
        toolRow.addView(resizeButton, lp(54, 44))
        toolRow.addView(controlButton("☾", 18) { toggleNightMode() }, lp(48, 44))
        overlay.addView(toolRow)
        val timeRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        elapsed = text("00:00", 11, P_TEXT, false)
        remaining = text("-00:00", 11, P_MUTED, false)
        timeRow.addView(elapsed, lp(48, 22))
        progress = SeekBar(this).apply {
            max = 1000
            progressTintList = android.content.res.ColorStateList.valueOf(P_BLUE)
            thumbTintList = android.content.res.ColorStateList.valueOf(P_BLUE)
            progressBackgroundTintList = android.content.res.ColorStateList.valueOf(0x77FFFFFF)
            setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                override fun onProgressChanged(seekBar: SeekBar?, value: Int, fromUser: Boolean) {
                    if (fromUser && player.duration > 0) {
                        val position = player.duration * value / seekBar!!.max
                        elapsed.text = clock(position)
                    }
                }
                override fun onStartTrackingTouch(seekBar: SeekBar?) { handler.removeCallbacks(hideControls) }
                override fun onStopTrackingTouch(seekBar: SeekBar?) {
                    if (player.duration > 0) player.seekTo(player.duration * seekBar!!.progress / seekBar.max)
                    scheduleHide()
                }
            })
        }
        timeRow.addView(progress, LinearLayout.LayoutParams(0, dp(27), 1f))
        timeRow.addView(remaining, LinearLayout.LayoutParams(dp(48), dp(22)).apply { gravity = Gravity.END })
        overlay.addView(timeRow)
        val transport = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER }
        transport.addView(controlButton("▣", 17) { takeScreenshot() }, lp(52, 48))
        transport.addView(controlButton("|◀", 18) { previousVideo() }, lp(52, 48))
        playButton = controlButton("Ⅱ", 27) { togglePlay() }
        transport.addView(playButton, lp(60, 48))
        transport.addView(controlButton("▶|", 18) { nextVideo() }, lp(52, 48))
        transport.addView(controlButton("⤢", 19) { toggleFullscreen() }, lp(52, 48))
        overlay.addView(transport)
        frame.addView(overlay, FrameLayout.LayoutParams(-1, -1))
        playerView.setOnTouchListener { _, event -> onGesture(event) }
        setContentView(frame)
    }

    private fun initPlayer(startPosition: Long) {
        player = ExoPlayer.Builder(this).build()
        playerView.player = player
        val mediaItems = queueUris.map { MediaItem.fromUri(it) }
        player.setMediaItems(mediaItems.ifEmpty { listOf(MediaItem.fromUri(uri!!)) }, queueIndex, startPosition.coerceAtLeast(0L))
        player.playbackParameters = PlaybackParameters(intent.getFloatExtra(EXTRA_DEFAULT_SPEED, 1f).coerceIn(.25f, 4f))
        if (intent.getStringExtra(EXTRA_DEFAULT_SUBTITLE_TRACK) == "Always off") {
            player.trackSelectionParameters = player.trackSelectionParameters.buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true).build()
        }
        player.prepare()
        player.playWhenReady = true
        player.addListener(object : androidx.media3.common.Player.Listener {
            override fun onIsPlayingChanged(isPlaying: Boolean) { if (::playButton.isInitialized) playButton.text = if (isPlaying) "Ⅱ" else "▶" }
            override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
                val newUri = mediaItem?.localConfiguration?.uri
                if (newUri != null) {
                    uri = newUri
                    queueIndex = queueUris.indexOf(newUri.toString()).takeIf { it >= 0 } ?: queueIndex
                    videoTitle = queueTitles.getOrNull(queueIndex) ?: newUri.lastPathSegment ?: "Video"
                    titleView.text = videoTitle
                    VideoSessionState.mark(newUri.toString())
                }
            }
            override fun onPlayerError(error: androidx.media3.common.PlaybackException) {
                Toast.makeText(this@VideoPlayerActivity, "This video cannot be played by the codecs on this device.", Toast.LENGTH_LONG).show()
            }
        })
    }

    private fun showControls() {
        overlay.visibility = View.VISIBLE
        elapsed.text = clock(player.currentPosition)
        remaining.text = "-${clock((player.duration - player.currentPosition).coerceAtLeast(0))}"
        playButton.text = if (player.isPlaying) "Ⅱ" else "▶"
        scheduleHide()
    }

    private fun toggleControls() { if (overlay.visibility == View.VISIBLE) { handler.removeCallbacks(hideControls); overlay.visibility = View.GONE } else showControls() }
    private fun scheduleHide() { handler.removeCallbacks(hideControls); if (!locked && player.isPlaying && autoHideSeconds > 0) handler.postDelayed(hideControls, autoHideSeconds * 1000L) }

    private fun togglePlay() { if (player.isPlaying) player.pause() else player.play(); playButton.text = if (player.isPlaying) "Ⅱ" else "▶"; showControls() }
    private fun skip(delta: Long) { player.seekTo((player.currentPosition + delta).coerceIn(0L, player.duration.coerceAtLeast(0L))); showControls() }
    private fun previousVideo() { if (player.hasPreviousMediaItem()) player.seekToPreviousMediaItem() else player.seekTo(0); showControls() }
    private fun nextVideo() { if (player.hasNextMediaItem()) player.seekToNextMediaItem() else toast("End of list"); showControls() }

    private fun showSpeedSheet() {
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(20), dp(18), dp(20), dp(18)); setBackgroundColor(0xFF202329.toInt()) }
        val value = text(String.format(Locale.ROOT, "%.2f×", player.playbackParameters.speed), 24, P_TEXT, true).apply { gravity = Gravity.CENTER }
        box.addView(value, LinearLayout.LayoutParams(-1, dp(42)))
        val seek = SeekBar(this).apply { max = 75; progress = ((player.playbackParameters.speed - .25f) / 3.75f * max).toInt().coerceIn(0, max); progressTintList = android.content.res.ColorStateList.valueOf(P_BLUE); thumbTintList = android.content.res.ColorStateList.valueOf(P_BLUE) }
        seek.setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
            override fun onProgressChanged(bar: SeekBar?, p: Int, fromUser: Boolean) {
                if (fromUser) { val speed = .25f + p / 75f * 3.75f; player.playbackParameters = PlaybackParameters(speed); value.text = String.format(Locale.ROOT, "%.2f×", speed); speedButton.text = String.format(Locale.ROOT, "%.1f×", speed) }
            }
            override fun onStartTrackingTouch(bar: SeekBar?) = Unit
            override fun onStopTrackingTouch(bar: SeekBar?) = Unit
        })
        box.addView(seek)
        val marks = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER }
        listOf(.25f, .5f, 1f, 1.5f, 2f, 3f, 4f).forEach { speed -> marks.addView(text("${speed}×", 10, P_MUTED, false).apply { gravity = Gravity.CENTER; isClickable = true; setOnClickListener { player.playbackParameters = PlaybackParameters(speed); seek.progress = ((speed - .25f) / 3.75f * seek.max).toInt(); value.text = "${speed}×"; speedButton.text = "${speed}×" } }, LinearLayout.LayoutParams(0, dp(30), 1f)) }
        box.addView(marks)
        val dialog = AlertDialog.Builder(this).create()
        dialog.setView(box)
        dialog.show()
        dialog.window?.setBackgroundDrawableResource(android.R.color.transparent)
        dialog.window?.setLayout((resources.displayMetrics.widthPixels * .94).toInt(), -2)
    }

    private fun showAudioTracks() = showTracks(C.TRACK_TYPE_AUDIO, "Audio track")
    private fun showSubtitleTracks() {
        val choices = arrayListOf("Off", "Add subtitle file…")
        val indexed = arrayListOf<Pair<Tracks.Group, Int>>()
        player.currentTracks.groups.filter { it.type == C.TRACK_TYPE_TEXT }.forEach { group ->
            for (i in 0 until group.length) {
                if (!group.isTrackSupported(i)) continue
                val format = group.getTrackFormat(i)
                choices += (format.label ?: format.language ?: "Subtitle ${indexed.size + 1}").toString()
                indexed += group to i
            }
        }
        AlertDialog.Builder(this).setTitle("Subtitles").setItems(choices.toTypedArray()) { _, which ->
            when (which) {
                0 -> player.trackSelectionParameters = player.trackSelectionParameters.buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true).clearOverridesOfType(C.TRACK_TYPE_TEXT).build()
                1 -> subtitlePicker.launch(arrayOf("text/*", "application/x-subrip", "application/octet-stream"))
                else -> selectTrack(indexed[which - 2], C.TRACK_TYPE_TEXT)
            }
            if (which >= 0) showControls()
        }.setNeutralButton("Style") { _, _ -> showSubtitleStyle() }.show()
    }

    private fun showTracks(type: Int, heading: String) {
        val choices = arrayListOf("Automatic")
        val indexed = arrayListOf<Pair<Tracks.Group, Int>>()
        player.currentTracks.groups.filter { it.type == type }.forEach { group ->
            for (i in 0 until group.length) {
                if (!group.isTrackSupported(i)) continue
                val format = group.getTrackFormat(i)
                val language = format.language?.uppercase(Locale.ROOT) ?: "Unknown language"
                val label = format.label?.let { "$language · $it" } ?: language
                choices += label
                indexed += group to i
            }
        }
        AlertDialog.Builder(this).setTitle(heading).setItems(choices.toTypedArray()) { _, which ->
            if (which == 0) player.trackSelectionParameters = player.trackSelectionParameters.buildUpon().clearOverridesOfType(type).setTrackTypeDisabled(type, false).build()
            else selectTrack(indexed[which - 1], type)
            showControls()
        }.show()
    }

    private fun selectTrack(pair: Pair<Tracks.Group, Int>, type: Int) {
        val override = TrackSelectionOverride(pair.first.mediaTrackGroup, listOf(pair.second))
        player.trackSelectionParameters = player.trackSelectionParameters.buildUpon().clearOverridesOfType(type).setTrackTypeDisabled(type, false).setOverrideForType(override).build()
    }

    private fun addExternalSubtitle(subtitleUri: Uri) {
        runCatching { contentResolver.takePersistableUriPermission(subtitleUri, Intent.FLAG_GRANT_READ_URI_PERMISSION) }
        val extension = subtitleUri.lastPathSegment.orEmpty().substringAfterLast('.', "vtt").lowercase(Locale.ROOT)
        val mime = when (extension) {
            "srt" -> "application/x-subrip"
            "ass", "ssa" -> "text/x-ssa"
            "ttml", "xml" -> "application/ttml+xml"
            else -> "text/vtt"
        }
        val config = MediaItem.SubtitleConfiguration.Builder(subtitleUri).setMimeType(mime).setLanguage("und").setSelectionFlags(C.SELECTION_FLAG_DEFAULT).build()
        val position = player.currentPosition
        val item = MediaItem.Builder().setUri(uri!!).setSubtitleConfigurations(listOf(config)).build()
        val updated = queueUris.mapIndexed { index, itemUri -> if (index == queueIndex) item else MediaItem.fromUri(itemUri) }
        player.setMediaItems(updated.ifEmpty { listOf(item) }, queueIndex, position)
        player.prepare()
        player.play()
        toast("Subtitle file added")
    }

    private fun showSubtitleStyle() {
        val content = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(18), dp(8), dp(18), dp(12)); setBackgroundColor(0xFF202329.toInt()) }
        content.addView(text("TEXT SIZE", 12, P_MUTED, true))
        val sizeLabel = text("${subtitleSizeSp.toInt()} sp", 16, P_TEXT, true)
        content.addView(sizeLabel)
        val size = SeekBar(this).apply { max = 22; progress = (subtitleSizeSp - 14).toInt().coerceIn(0, max) }
        size.setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
            override fun onProgressChanged(bar: SeekBar?, p: Int, fromUser: Boolean) { subtitleSizeSp = (14 + p).toFloat(); sizeLabel.text = "${subtitleSizeSp.toInt()} sp"; applySubtitleStyle() }
            override fun onStartTrackingTouch(bar: SeekBar?) = Unit
            override fun onStopTrackingTouch(bar: SeekBar?) = Unit
        })
        content.addView(size)
        val colors = arrayOf("White", "Yellow", "Cyan")
        var color = when (VideoPreferences.subtitleStyle) { "Yellow · dark outline" -> Color.YELLOW; else -> Color.WHITE }
        AlertDialog.Builder(this).setTitle("Subtitle customization").setView(content)
            .setSingleChoiceItems(colors, when (VideoPreferences.subtitleStyle) { "Yellow · dark outline" -> 1; else -> 0 }) { _, which -> color = when (which) { 1 -> Color.YELLOW; 2 -> Color.CYAN; else -> Color.WHITE }; applySubtitleStyle(color) }
            .setPositiveButton("Done", null).show()
    }

    private fun applySubtitleStyle(color: Int = Color.WHITE) {
        playerView.subtitleView?.apply {
            setFixedTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, subtitleSizeSp)
            val backgroundColor = if (VideoPreferences.subtitleStyle == "White · translucent box") 0x99000000.toInt() else Color.TRANSPARENT
            val edgeType = if (backgroundColor == Color.TRANSPARENT) CaptionStyleCompat.EDGE_TYPE_OUTLINE else CaptionStyleCompat.EDGE_TYPE_NONE
            setStyle(CaptionStyleCompat(color, backgroundColor, Color.TRANSPARENT, edgeType, Color.BLACK, null))
        }
    }

    private fun showDecoderInfo() {
        AlertDialog.Builder(this).setTitle("Video decoder")
            .setMessage("Video Pro uses Android's built-in media decoder for this file. Hardware acceleration is selected by the device when available; codec support varies by phone and video format.")
            .setPositiveButton("OK", null).show()
    }

    private fun showPlayerMenu() {
        val entries = arrayOf("Aspect ratio  ·  $resizeMode", "Display settings", "Playback options", "Information", "Lock controls", "Open subtitles…")
        AlertDialog.Builder(this).setItems(entries) { _, which -> when (which) {
            0 -> showAspectRatios()
            1 -> showDisplaySettings()
            2 -> showPlaybackOptions()
            3 -> showInformation()
            4 -> toggleLock()
            5 -> subtitlePicker.launch(arrayOf("text/*", "application/x-subrip", "application/octet-stream"))
        } }.show()
    }

    private val resizeMode: String get() = listOf("Fit to screen", "Crop", "Stretch")[resizeIndex % 3]
    private fun cycleResize() {
        resizeIndex = (resizeIndex + 1) % 3
        applyResize()
        resizeButton.text = listOf("FIT", "CROP", "FILL")[resizeIndex]
        toast(resizeMode)
    }
    private fun applyResize() {
        playerView.resizeMode = when (resizeIndex % 3) {
            1 -> AspectRatioFrameLayout.RESIZE_MODE_ZOOM
            2 -> AspectRatioFrameLayout.RESIZE_MODE_FILL
            else -> AspectRatioFrameLayout.RESIZE_MODE_FIT
        }
    }
    private fun showAspectRatios() {
        val options = arrayOf("Fit to screen", "Crop", "Stretch")
        AlertDialog.Builder(this).setTitle("Aspect ratio").setSingleChoiceItems(options, resizeIndex % 3) { dialog, which -> resizeIndex = which; applyResize(); resizeButton.text = arrayOf("FIT", "CROP", "FILL")[which]; dialog.dismiss() }.show()
    }

    private fun showDisplaySettings() {
        val checks = arrayOf("Keep screen on", "Auto-hide controls", "Double-tap to seek", "Vertical volume / brightness gestures", "Show filename", "Night mode")
        val values = BooleanArray(checks.size) { true }
        values[5] = nightMode
        AlertDialog.Builder(this).setTitle("Display settings").setMultiChoiceItems(checks, values) { _, which, checked ->
            if (which == 5) { nightMode = checked; applyNightMode() }
            if (which == 0) { if (checked) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) }
            if (which == 4) titleView.visibility = if (checked) View.VISIBLE else View.INVISIBLE
        }.setPositiveButton("Done", null).show()
    }

    private fun showPlaybackOptions() {
        val values = booleanArrayOf(player.shuffleModeEnabled, player.repeatMode == androidx.media3.common.Player.REPEAT_MODE_ONE, backgroundPlayback)
        val names = arrayOf("Shuffle next video", "Repeat this video", "Continue audio in background")
        AlertDialog.Builder(this).setTitle("Playback").setMultiChoiceItems(names, values) { _, which, checked ->
            when (which) {
                0 -> player.shuffleModeEnabled = checked
                1 -> player.repeatMode = if (checked) androidx.media3.common.Player.REPEAT_MODE_ONE else androidx.media3.common.Player.REPEAT_MODE_OFF
                2 -> backgroundPlayback = checked
            }
        }.setPositiveButton("Done", null).show()
    }

    private fun showInformation() {
        val retriever = MediaMetadataRetriever()
        val message = runCatching {
            retriever.setDataSource(this, uri!!)
            val width = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH) ?: "—"
            val height = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT) ?: "—"
            val fps = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_CAPTURE_FRAMERATE) ?: "—"
            val bitrate = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_BITRATE)?.toLongOrNull()?.let { VideoLibrary.formatBytes(it / 8) + "/s" } ?: "—"
            val mime = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_MIMETYPE) ?: "Unknown format"
            "${videoTitle}\n\nFormat  $mime\nResolution  ${width} × $height\nFrame rate  $fps fps\nBitrate  $bitrate\nDuration  ${clock(player.duration)}\nDecoder  Android device decoder\nSource  Local file"
        }.getOrElse { "${videoTitle}\n\nLocal video · ${clock(player.duration)}" }
        runCatching { retriever.release() }
        AlertDialog.Builder(this).setTitle("Information").setMessage(message).setPositiveButton("Close", null).show()
    }

    private fun toggleNightMode() { nightMode = !nightMode; applyNightMode(); toast(if (nightMode) "Night mode on" else "Night mode off") }
    private fun applyNightMode() { window.attributes = window.attributes.apply { screenBrightness = if (nightMode) .4f else WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE } }

    private fun toggleLock() {
        locked = !locked
        if (locked) {
            overlay.visibility = View.GONE
            val unlock = controlButton("⌑", 23) { locked = false; showControls() }
            val params = FrameLayout.LayoutParams(dp(52), dp(52), Gravity.TOP or Gravity.START).apply { topMargin = dp(18); leftMargin = dp(18) }
            (playerView.parent as? FrameLayout)?.addView(unlock, params)
            toast("Controls locked")
        } else { showControls(); toast("Controls unlocked") }
    }

    private fun takeScreenshot() {
        val current = uri ?: return
        val bitmap = runCatching {
            MediaMetadataRetriever().run { setDataSource(this@VideoPlayerActivity, current); getFrameAtTime(player.currentPosition * 1000, MediaMetadataRetriever.OPTION_CLOSEST).also { release() } }
        }.getOrNull()
        if (bitmap == null) { toast("Could not capture this frame"); return }
        runCatching {
            val values = ContentValues().apply {
                put(MediaStore.Images.Media.DISPLAY_NAME, "VideoPro-${System.currentTimeMillis()}.jpg")
                put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg")
                if (Build.VERSION.SDK_INT >= 29) put(MediaStore.Images.Media.RELATIVE_PATH, "Pictures/Video Pro")
            }
            val target = contentResolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values) ?: error("Could not save image")
            contentResolver.openOutputStream(target)?.use { bitmap.compress(android.graphics.Bitmap.CompressFormat.JPEG, 94, it) } ?: error("Could not write image")
            toast("Screenshot saved to Pictures/Video Pro")
        }.onFailure { toast("Screenshot could not be saved") }
        bitmap.recycle()
    }

    private fun onGesture(event: MotionEvent): Boolean {
        if (locked) return true
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> { touchStartX = event.x; touchStartY = event.y; lastTouchX = event.x; lastTouchY = event.y; ignoreGesture = false; return true }
            MotionEvent.ACTION_MOVE -> {
                val dx = event.x - touchStartX
                val dy = event.y - touchStartY
                if (!ignoreGesture && kotlin.math.abs(dx) > dp(38) && kotlin.math.abs(dx) > kotlin.math.abs(dy)) {
                    ignoreGesture = true
                    val delta = seekSeconds * 1000L
                    player.seekTo((player.currentPosition + if (dx > 0) delta else -delta).coerceIn(0L, player.duration.coerceAtLeast(0L)))
                    toast(if (dx > 0) "+$seekSeconds sec" else "−$seekSeconds sec")
                    showControls()
                } else if (!ignoreGesture && kotlin.math.abs(dy) > dp(32) && kotlin.math.abs(dy) > kotlin.math.abs(dx)) {
                    ignoreGesture = true
                    val leftSide = touchStartX < resources.displayMetrics.widthPixels / 2f
                    if (leftSide) {
                        val attr = window.attributes
                        val current = if (attr.screenBrightness < 0) .65f else attr.screenBrightness
                        attr.screenBrightness = (current - dy / heightPx() * .8f).coerceIn(.05f, 1f)
                        window.attributes = attr
                        toast("Brightness ${((attr.screenBrightness * 100).toInt())}%")
                    } else {
                        val audio = getSystemService(AUDIO_SERVICE) as AudioManager
                        val max = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
                        val current = audio.getStreamVolume(AudioManager.STREAM_MUSIC)
                        val next = (current - (dy / dp(360)).toInt()).coerceIn(0, max)
                        audio.setStreamVolume(AudioManager.STREAM_MUSIC, next, 0)
                        toast("Volume ${next * 100 / max}%")
                    }
                }
                lastTouchX = event.x; lastTouchY = event.y
                return true
            }
            MotionEvent.ACTION_UP -> {
                if (!ignoreGesture) {
                    val now = System.currentTimeMillis()
                    if (now - lastTapTime < 300) {
                        val delta = seekSeconds * 1000L
                        val forward = event.x >= resources.displayMetrics.widthPixels / 2f
                        player.seekTo((player.currentPosition + if (forward) delta else -delta).coerceIn(0L, player.duration.coerceAtLeast(0L)))
                        toast(if (forward) "+$seekSeconds sec" else "−$seekSeconds sec")
                        showControls()
                        lastTapTime = 0L
                    } else {
                        lastTapTime = now
                        toggleControls()
                    }
                }
                return true
            }
        }
        return true
    }

    private fun toggleFullscreen() {
        val current = requestedOrientation
        requestedOrientation = if (current == android.content.pm.ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE) android.content.pm.ActivityInfo.SCREEN_ORIENTATION_PORTRAIT else android.content.pm.ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE
        showControls()
    }

    private fun hideSystemBars() {
        if (Build.VERSION.SDK_INT >= 30) {
            window.insetsController?.hide(android.view.WindowInsets.Type.statusBars() or android.view.WindowInsets.Type.navigationBars())
            window.insetsController?.systemBarsBehavior = android.view.WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        } else {
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility = (View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or View.SYSTEM_UI_FLAG_LAYOUT_STABLE)
        }
    }

    private fun controlButton(value: String, size: Int, action: () -> Unit): TextView = text(value, size, P_TEXT, true).apply {
        gravity = Gravity.CENTER
        isClickable = true
        isFocusable = true
        setOnClickListener { action() }
    }
    private fun text(value: String, size: Int, color: Int, bold: Boolean): TextView = TextView(this).apply { text = value; textSize = size.toFloat(); setTextColor(color); if (bold) setTypeface(typeface, android.graphics.Typeface.BOLD); gravity = Gravity.CENTER_VERTICAL; includeFontPadding = false }
    private fun lp(width: Int, height: Int) = LinearLayout.LayoutParams(dp(width), dp(height))
    private fun dp(value: Int) = (value * resources.displayMetrics.density + .5f).toInt()
    private fun heightPx() = resources.displayMetrics.heightPixels.toFloat().coerceAtLeast(1f)
    private fun clock(ms: Long): String { val seconds = (ms / 1000).coerceAtLeast(0); return if (seconds >= 3600) String.format(Locale.ROOT, "%d:%02d:%02d", seconds / 3600, seconds / 60 % 60, seconds % 60) else String.format(Locale.ROOT, "%02d:%02d", seconds / 60, seconds % 60) }
    private fun toast(message: String) = Toast.makeText(this, message, Toast.LENGTH_SHORT).show()

    override fun onPause() { if (!backgroundPlayback) player.pause(); super.onPause() }
    override fun onResume() { super.onResume(); hideSystemBars() }
    override fun onSaveInstanceState(outState: Bundle) { outState.putLong(STATE_POSITION, player.currentPosition); super.onSaveInstanceState(outState) }
    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        val result = Intent().putExtra(RESULT_URI, uri?.toString()).putExtra(RESULT_POSITION, if (::player.isInitialized) player.currentPosition else 0L)
        setResult(RESULT_OK, result)
        if (::player.isInitialized) player.release()
        super.onDestroy()
    }

    companion object {
        const val EXTRA_URI = "video_uri"
        const val EXTRA_TITLE = "video_title"
        const val EXTRA_DURATION = "video_duration"
        const val EXTRA_QUEUE_URIS = "video_queue_uris"
        const val EXTRA_QUEUE_TITLES = "video_queue_titles"
        const val EXTRA_INDEX = "video_queue_index"
        const val EXTRA_RESUME_POSITION = "video_resume_position"
        const val EXTRA_SHOW_CONTINUE = "show_continue_dialog"
        const val EXTRA_BACKGROUND_PLAYBACK = "background_playback"
        const val EXTRA_DEFAULT_SPEED = "default_speed"
        const val EXTRA_SEEK_SECONDS = "seek_seconds"
        const val EXTRA_AUTOHIDE_SECONDS = "autohide_seconds"
        const val EXTRA_SUBTITLE_SIZE_SP = "subtitle_size_sp"
        const val EXTRA_DEFAULT_SUBTITLE_TRACK = "default_subtitle_track"
        const val RESULT_URI = "video_result_uri"
        const val RESULT_POSITION = "video_result_position"
        private const val STATE_POSITION = "video_saved_position"
    }
}
