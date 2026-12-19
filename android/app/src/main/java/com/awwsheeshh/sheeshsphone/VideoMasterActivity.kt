package com.awwsheeshh.sheeshsphone

import android.app.Activity
import android.app.AlertDialog
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.*
import org.videolan.libvlc.LibVLC
import org.videolan.libvlc.Media
import org.videolan.libvlc.MediaPlayer
import org.videolan.libvlc.util.VLCVideoLayout
import java.io.File
import java.util.Locale

class VideoMasterActivity : Activity() {
    private var vlc: LibVLC? = null
    private var player: MediaPlayer? = null
    private lateinit var video: VLCVideoLayout
    private lateinit var controls: LinearLayout
    private lateinit var seek: SeekBar
    private lateinit var clock: TextView
    private lateinit var toggle: Button
    private val handler = Handler(Looper.getMainLooper())
    private var seeking = false
    private var id = ""
    private var locked = false
    private var visibleControls = true
    private var lastTap = 0L
    private var downX = 0f
    private var downY = 0f
    private var startTime = 0L
    private var startVolume = 100
    private var startBrightness = 0.5f
    private val prefs by lazy { getSharedPreferences("video-master-player", MODE_PRIVATE) }
    private val tick = object : Runnable {
        override fun run() {
            val p = player ?: return
            val length = p.length
            if (!seeking && length > 0) {
                seek.progress = (p.time.coerceAtLeast(0) * 1000 / length).toInt().coerceIn(0,1000)
                clock.text = format(p.time) + " / " + format(length)
                prefs.edit().putLong(id, p.time).apply()
            }
            toggle.text = if (p.isPlaying) "Ⅱ" else "▶"
            handler.postDelayed(this, 500)
        }
    }
    private fun format(ms: Long): String {
        val s = ms.coerceAtLeast(0) / 1000
        return String.format(Locale.US, "%d:%02d", s / 60, s % 60)
    }
    private fun button(label: String, action: () -> Unit): Button = Button(this).apply {
        text = label
        setOnClickListener { action() }
    }
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        id = intent.getStringExtra("id") ?: run { finish(); return }
        if (!id.matches(Regex("[a-f0-9-]+\\.media"))) { finish(); return }
        val file = File(filesDir, "video-master-native/" + id)
        if (!file.isFile) { finish(); return }
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        val root = FrameLayout(this)
        video = VLCVideoLayout(this)
        root.addView(video, FrameLayout.LayoutParams(-1,-1))
        controls = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(0x66000000)
            gravity = Gravity.CENTER
        }
        val top = LinearLayout(this).apply { gravity = Gravity.CENTER }
        top.addView(button("Back") { finish() })
        top.addView(button("Audio") { tracks(true) })
        top.addView(button("Subtitles") { tracks(false) })
        top.addView(button("Speed") { speed() })
        controls.addView(top)
        val middle = LinearLayout(this).apply { gravity = Gravity.CENTER }
        middle.addView(button("−10") { player?.let { it.setTime((it.time - 10000).coerceAtLeast(0)) } })
        toggle = button("Ⅱ") { player?.let { if (it.isPlaying) it.pause() else it.play() } }
        middle.addView(toggle)
        middle.addView(button("+10") { player?.let { it.setTime((it.time + 10000).coerceAtMost(it.length)) } })
        controls.addView(middle, LinearLayout.LayoutParams(-1,0,1f))
        clock = TextView(this).apply { setTextColor(-1); gravity = Gravity.CENTER }
        controls.addView(clock)
        seek = SeekBar(this).apply {
            max = 1000
            setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                override fun onStartTrackingTouch(s: SeekBar) { seeking = true }
                override fun onProgressChanged(s: SeekBar, progress: Int, fromUser: Boolean) {}
                override fun onStopTrackingTouch(s: SeekBar) {
                    player?.let { if (it.length > 0) it.setTime(it.length * s.progress / 1000) }
                    seeking = false
                }
            })
        }
        controls.addView(seek)
        val bottom = LinearLayout(this).apply { gravity = Gravity.CENTER }
        bottom.addView(button("Lock") { locked = true; controls.visibility = View.GONE; Toast.makeText(this,"Tap to unlock",Toast.LENGTH_SHORT).show() })
        bottom.addView(button("Fit") { player?.let { it.setScale(if (it.scale == 0f) 1.3f else 0f) } })
        controls.addView(bottom)
        root.addView(controls, FrameLayout.LayoutParams(-1,-1))
        setContentView(root)
        try {
            vlc = LibVLC(this, arrayListOf("--no-video-title-show", "--no-sub-autodetect-file"))
            val p = MediaPlayer(vlc!!)
            player = p
            p.attachViews(video, null, false, false)
            val media = Media(vlc!!, Uri.fromFile(file))
            media.setHWDecoderEnabled(true, false)
            p.media = media
            media.release()
            p.setEventListener { event ->
                if (event.type == MediaPlayer.Event.Playing) {
                    val resume = prefs.getLong(id, 0)
                    if (resume > 0 && p.time < 1000) p.setTime(resume)
                }
                if (event.type == MediaPlayer.Event.EncounteredError)
                    runOnUiThread { Toast.makeText(this,"Unable to decode this media",Toast.LENGTH_LONG).show() }
            }
            p.play()
            handler.post(tick)
        } catch (e: Exception) {
            Toast.makeText(this, "Native player unavailable: " + e.message, Toast.LENGTH_LONG).show()
            finish()
        }
        video.setOnTouchListener { _, e ->
            val p = player ?: return@setOnTouchListener false
            when (e.actionMasked) {
                android.view.MotionEvent.ACTION_DOWN -> {
                    downX = e.x; downY = e.y; startTime = p.time; startVolume = p.volume
                    startBrightness = window.attributes.screenBrightness.takeIf { it >= 0 } ?: 0.5f
                    true
                }
                android.view.MotionEvent.ACTION_UP -> {
                    val dx = e.x - downX; val dy = e.y - downY
                    if (locked) { locked = false; controls.visibility = View.VISIBLE; visibleControls = true }
                    else if (kotlin.math.abs(dx) > 40 && kotlin.math.abs(dx) > kotlin.math.abs(dy)) {
                        p.setTime((startTime + dx / video.width.coerceAtLeast(1) * 120000).toLong().coerceIn(0,p.length.coerceAtLeast(0)))
                    } else if (kotlin.math.abs(dy) > 40) {
                        val delta = -dy / video.height.coerceAtLeast(1)
                        if (downX < video.width / 2) {
                            val a = window.attributes; a.screenBrightness = (startBrightness + delta).coerceIn(0.05f,1f); window.attributes = a
                        } else p.setVolume((startVolume + delta * 100).toInt().coerceIn(0,100))
                    } else {
                        val now = System.currentTimeMillis()
                        if (now - lastTap < 300) {
                            val offset = if (e.x < video.width / 2) -10000 else 10000
                            p.setTime((p.time + offset).coerceIn(0,p.length.coerceAtLeast(0))); lastTap = 0
                        } else {
                            visibleControls = !visibleControls
                            controls.visibility = if (visibleControls) View.VISIBLE else View.GONE
                            lastTap = now
                        }
                    }
                    true
                }
                else -> true
            }
        }
    }
    private fun tracks(audio: Boolean) {
        val p = player ?: return
        val tracks = if (audio) p.audioTracks else p.spuTracks
        if (tracks.isNullOrEmpty()) { Toast.makeText(this,"No tracks available",Toast.LENGTH_SHORT).show(); return }
        val names = tracks.map { it.name ?: ("Track " + it.id) }.toTypedArray()
        val selected = tracks.indexOfFirst { it.id == if (audio) p.audioTrack else p.spuTrack }
        AlertDialog.Builder(this).setTitle(if (audio) "Audio track" else "Subtitle track")
            .setSingleChoiceItems(names, selected) { dialog, which ->
                if (audio) p.setAudioTrack(tracks[which].id) else p.setSpuTrack(tracks[which].id)
                dialog.dismiss()
            }.setNegativeButton("Cancel", null).show()
    }
    private fun speed() {
        val rates = floatArrayOf(0.5f,0.75f,1f,1.25f,1.5f,2f)
        AlertDialog.Builder(this).setTitle("Playback speed")
            .setItems(rates.map { "${it}×" }.toTypedArray()) { _, i -> player?.setRate(rates[i]) }.show()
    }
    override fun onStop() { player?.pause(); super.onStop() }
    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        player?.let { it.stop(); it.detachViews(); it.release() }
        player = null
        vlc?.release(); vlc = null
        super.onDestroy()
    }
}
