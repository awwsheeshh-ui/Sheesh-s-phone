package com.awwsheeshh.videomaster;

import android.app.Activity;
import android.net.Uri;
import android.os.Bundle;
import android.widget.MediaController;
import android.widget.Toast;
import android.widget.VideoView;

/** Minimal local player using platform codecs; not the reference player UI. */
public class PlayerActivity extends Activity {
    private VideoView video;
    private int position;
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        Uri uri = getIntent().getData();
        if (uri == null || !"content".equals(uri.getScheme())) { finish(); return; }
        position = state == null ? 0 : state.getInt("position", 0);
        video = new VideoView(this);
        MediaController controls = new MediaController(this);
        controls.setAnchorView(video);
        video.setMediaController(controls);
        video.setOnPreparedListener(mp -> { video.seekTo(position); video.start(); });
        video.setOnErrorListener((mp, what, extra) -> {
            Toast.makeText(this, "This video could not be played on this device.", Toast.LENGTH_LONG).show();
            return true;
        });
        setContentView(video);
        video.setVideoURI(uri);
    }
    @Override protected void onSaveInstanceState(Bundle state) {
        state.putInt("position", video == null ? position : video.getCurrentPosition());
        super.onSaveInstanceState(state);
    }
    @Override protected void onPause() {
        super.onPause();
        if (video != null) { position = video.getCurrentPosition(); video.pause(); }
    }
    @Override protected void onResume() { super.onResume(); if (video != null) video.start(); }
    @Override protected void onDestroy() { if (video != null) video.stopPlayback(); super.onDestroy(); }
}
