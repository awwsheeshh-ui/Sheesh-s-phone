package com.awwsheeshh.sheeshsphone

import android.app.Activity
import android.os.Bundle
import android.net.Uri
import android.view.Gravity
import android.view.View
import android.widget.*

class VideoMasterPlayer : Activity() {
    private lateinit var video: VideoView
    private var position = 0
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
        val root = FrameLayout(this).apply { setBackgroundColor(0xff000000.toInt()) }
        video = VideoView(this)
        root.addView(video, FrameLayout.LayoutParams(-1, -1, Gravity.CENTER))
        setContentView(root)
        val uri = intent.getStringExtra("uri") ?: return finish()
        position = state?.getInt("position") ?: getSharedPreferences("video-master", 0).getInt("pos:$uri", 0)
        val controller = MediaController(this)
        controller.setAnchorView(root); video.setMediaController(controller)
        video.setOnPreparedListener { video.seekTo(position); video.start() }
        video.setOnErrorListener { _, _, _ -> Toast.makeText(this, "This video format cannot be played on this device.", Toast.LENGTH_LONG).show(); finish(); true }
        video.setVideoURI(Uri.parse(uri))
    }
    override fun onSaveInstanceState(out: Bundle) { out.putInt("position", video.currentPosition); super.onSaveInstanceState(out) }
    override fun onPause() {
        val uri = intent.getStringExtra("uri")
        if (uri != null && ::video.isInitialized) {
            getSharedPreferences("video-master", 0).edit().putInt("pos:$uri", video.currentPosition).apply()
            video.pause()
        }
        super.onPause()
    }
    override fun onResume() { super.onResume(); if (::video.isInitialized) video.start() }
    override fun onDestroy() { if (::video.isInitialized) video.stopPlayback(); super.onDestroy() }
}
