package com.awwsheeshh.videomaster;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.WindowManager;
import android.media.AudioManager;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.Toast;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.Player;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.TrackSelectionOverride;
import androidx.media3.common.Tracks;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.ui.AspectRatioFrameLayout;
import androidx.media3.ui.PlayerView;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Locale;

/** Local content-URI player. Network access and playback in the background are intentionally disabled. */
public class PlayerActivity extends Activity {
    private static final int PICK_SUBTITLE = 42;
    private PlayerView view;
    private ExoPlayer player;
    private Uri uri;
    private Uri subtitle;
    private String subtitleMime;
    private long position;
    private boolean playWhenReady = true;
    private SharedPreferences prefs;
    private ArrayList<String> queue;
    private int queueIndex;
    private boolean locked;
    private LinearLayout controlsBar;
    private float downX, downY;
    private long lastTap;
    private android.widget.TextView gestureMessage;
    private final android.os.Handler handler = new android.os.Handler(android.os.Looper.getMainLooper());
    private final Runnable hideMessage = () -> gestureMessage.setVisibility(android.view.View.GONE);

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        uri = state != null && state.getString("uri") != null ? Uri.parse(state.getString("uri")) : getIntent().getData();
        if (uri == null || !"content".equals(uri.getScheme())) { uri = null; finish(); return; }
        queue = getIntent().getStringArrayListExtra("queue");
        if (queue == null || queue.isEmpty()) { queue = new ArrayList<>(); queue.add(uri.toString()); }
        queueIndex = state == null ? getIntent().getIntExtra("queueIndex", 0) : state.getInt("queueIndex", 0);
        queueIndex = Math.max(0, Math.min(queue.size() - 1, queueIndex));
        prefs = getSharedPreferences("video_master", MODE_PRIVATE);
        setRequestedOrientation(prefs.getInt("orientation", android.content.pm.ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED));
        position = state == null ? (prefs.getBoolean("resume", true) ? prefs.getLong("position:" + uri, 0) : 0) : state.getLong("position", 0);
        playWhenReady = state == null || state.getBoolean("playing", true);
        if (state != null && state.getString("subtitle") != null) {
            subtitle = Uri.parse(state.getString("subtitle"));
            subtitleMime = state.getString("subtitleMime");
        }
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(0xff000000);
        view = new PlayerView(this);
        view.setKeepScreenOn(true);
        view.setResizeMode(prefs.getInt("resize", AspectRatioFrameLayout.RESIZE_MODE_FIT));
        android.widget.FrameLayout videoFrame = new android.widget.FrameLayout(this);
        videoFrame.addView(view, new android.widget.FrameLayout.LayoutParams(-1, -1));
        gestureMessage = new android.widget.TextView(this);
        gestureMessage.setTextColor(0xffffffff); gestureMessage.setTextSize(20);
        gestureMessage.setPadding(20, 12, 20, 12); gestureMessage.setBackgroundColor(0xaa000000);
        gestureMessage.setVisibility(android.view.View.GONE);
        android.widget.FrameLayout.LayoutParams messageLayout = new android.widget.FrameLayout.LayoutParams(-2, -2, Gravity.CENTER);
        videoFrame.addView(gestureMessage, messageLayout);
        view.setOnTouchListener((v, event) -> handleGesture(event));
        root.addView(videoFrame, new LinearLayout.LayoutParams(-1, 0, 1));
        if (view.getSubtitleView() != null) view.getSubtitleView().setFractionalTextSize(prefs.getFloat("subtitleSize", 0.0533f));
        android.widget.HorizontalScrollView scroll = new android.widget.HorizontalScrollView(this);
        LinearLayout bar = new LinearLayout(this);
        controlsBar = bar;
        bar.setGravity(Gravity.CENTER);
        addButton(bar, "Back", this::finish);
        addButton(bar, "Previous", () -> changeVideo(-1));
        addButton(bar, "Next", () -> changeVideo(1));
        addButton(bar, "Speed", this::chooseSpeed);
        addButton(bar, "Aspect", this::chooseAspect);
        addButton(bar, "Orientation", this::chooseOrientation);
        addButton(bar, "Gestures", this::chooseGestures);
        addButton(bar, "Audio", () -> chooseTrack(C.TRACK_TYPE_AUDIO));
        addButton(bar, "Subtitles", () -> chooseTrack(C.TRACK_TYPE_TEXT));
        addButton(bar, "Open subtitle", this::pickSubtitle);
        addButton(bar, "Subtitle size", this::chooseSubtitleSize);
        addButton(bar, "Lock", this::toggleLock);
        addButton(bar, "Resume setting", this::chooseResume);
        scroll.addView(bar);
        root.addView(scroll, new LinearLayout.LayoutParams(-1, ViewGroup.LayoutParams.WRAP_CONTENT));
        setContentView(root);
        if (state != null && state.getBoolean("locked", false)) toggleLock();
    }

    private void addButton(LinearLayout bar, String label, Runnable action) {
        Button button = new Button(this);
        button.setText(label);
        button.setTag(label);
        button.setOnClickListener(v -> action.run());
        bar.addView(button);
    }

    @Override protected void onStart() { super.onStart(); if (uri != null) initializePlayer(); }
    @Override protected void onStop() { releasePlayer(); super.onStop(); }
    @Override protected void onSaveInstanceState(Bundle out) {
        if (player != null) { position = player.getCurrentPosition(); playWhenReady = player.getPlayWhenReady(); }
        out.putString("uri", uri == null ? null : uri.toString());
        out.putInt("queueIndex", queueIndex);
        out.putBoolean("locked", locked);
        out.putLong("position", position);
        out.putBoolean("playing", playWhenReady);
        if (subtitle != null) { out.putString("subtitle", subtitle.toString()); out.putString("subtitleMime", subtitleMime); }
        super.onSaveInstanceState(out);
    }

    private MediaItem mediaItem() {
        MediaItem.Builder builder = new MediaItem.Builder().setUri(uri);
        if (subtitle != null && subtitleMime != null) {
            MediaItem.SubtitleConfiguration config = new MediaItem.SubtitleConfiguration.Builder(subtitle)
                    .setMimeType(subtitleMime).setSelectionFlags(C.SELECTION_FLAG_DEFAULT).build();
            builder.setSubtitleConfigurations(Collections.singletonList(config));
        }
        return builder.build();
    }

    private void initializePlayer() {
        if (player != null) return;
        player = new ExoPlayer.Builder(this).build();
        player.setAudioAttributes(new androidx.media3.common.AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build(), true);
        player.setHandleAudioBecomingNoisy(true);
        player.addListener(new Player.Listener() {
            @Override public void onPlayerError(PlaybackException error) {
                Toast.makeText(PlayerActivity.this, "Playback failed. This file or subtitle may be unsupported or inaccessible.", Toast.LENGTH_LONG).show();
            }
            @Override public void onPlaybackStateChanged(int state) {
                if (state == Player.STATE_ENDED) { position = 0; prefs.edit().remove("position:" + uri).apply(); }
            }
        });
        view.setPlayer(player);
        player.setMediaItem(mediaItem());
        player.setPlaybackSpeed(prefs.getFloat("speed", 1f));
        player.seekTo(position);
        player.setPlayWhenReady(playWhenReady);
        player.prepare();
    }

    private void releasePlayer() {
        if (player == null) return;
        position = player.getPlaybackState() == Player.STATE_ENDED ? 0 : Math.max(0, player.getCurrentPosition());
        playWhenReady = player.getPlayWhenReady() && player.getPlaybackState() != Player.STATE_ENDED;
        if (prefs.getBoolean("resume", true)) prefs.edit().putLong("position:" + uri, position).apply();
        view.setPlayer(null);
        player.release();
        player = null;
    }

    @Override protected void onDestroy() { handler.removeCallbacks(hideMessage); super.onDestroy(); }

    private void changeVideo(int direction) {
        int next = queueIndex + direction;
        if (next < 0 || next >= queue.size()) { showGesture("No more videos in this list"); return; }
        Uri nextUri = Uri.parse(queue.get(next));
        if (!"content".equals(nextUri.getScheme())) return;
        releasePlayer();
        queueIndex = next; uri = nextUri; subtitle = null; subtitleMime = null;
        position = prefs.getBoolean("resume", true) ? prefs.getLong("position:" + uri, 0) : 0;
        playWhenReady = true;
        initializePlayer();
    }
    private void chooseSubtitleSize() {
        String[] labels = {"Small", "Medium", "Large", "Extra large"};
        float[] sizes = {0.04f, 0.0533f, 0.07f, 0.09f};
        new AlertDialog.Builder(this).setTitle("Subtitle size").setItems(labels, (dialog, which) -> {
            prefs.edit().putFloat("subtitleSize", sizes[which]).apply();
            if (view.getSubtitleView() != null) view.getSubtitleView().setFractionalTextSize(sizes[which]);
        }).show();
    }
    private void toggleLock() {
        locked = !locked;
        view.setUseController(!locked);
        for (int i = 0; i < controlsBar.getChildCount(); i++) {
            android.view.View child = controlsBar.getChildAt(i);
            Object tag = child.getTag();
            if (!"Back".equals(tag) && !"Lock".equals(tag)) child.setEnabled(!locked);
            if ("Lock".equals(tag) && child instanceof Button) ((Button) child).setText(locked ? "Unlock" : "Lock");
        }
        showGesture(locked ? "Playback controls locked · tap Lock to unlock" : "Playback controls unlocked");
    }
    private void showGesture(String text) {
        gestureMessage.setText(text); gestureMessage.setVisibility(android.view.View.VISIBLE);
        handler.removeCallbacks(hideMessage); handler.postDelayed(hideMessage, 1400);
    }
    private boolean handleGesture(MotionEvent event) {
        if (locked) return true;
        if (player == null || !prefs.getBoolean("gestures", true)) return false;
        switch (event.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                downX = event.getX(); downY = event.getY(); return false;
            case MotionEvent.ACTION_UP:
                float dx = event.getX() - downX, dy = event.getY() - downY;
                float threshold = 60 * getResources().getDisplayMetrics().density;
                if (Math.abs(dx) > threshold && Math.abs(dx) > Math.abs(dy) * 1.5f) {
                    long length = player.getDuration();
                    long target = Math.max(0, player.getCurrentPosition() + (long)(dx / Math.max(1, view.getWidth()) * 120000));
                    if (length > 0) target = Math.min(target, length);
                    player.seekTo(target); showGesture("Seek " + (dx > 0 ? "+" : "−") + Math.round(Math.abs(dx) / Math.max(1, view.getWidth()) * 120) + " s");
                    return true;
                }
                if (Math.abs(dy) > threshold && Math.abs(dy) > Math.abs(dx) * 1.5f) {
                    float change = -dy / Math.max(1, view.getHeight());
                    if (downX < view.getWidth() / 2f) {
                        WindowManager.LayoutParams attrs = getWindow().getAttributes();
                        float current = attrs.screenBrightness < 0 ? 0.5f : attrs.screenBrightness;
                        attrs.screenBrightness = Math.max(0.01f, Math.min(1f, current + change));
                        getWindow().setAttributes(attrs); showGesture("Brightness " + Math.round(attrs.screenBrightness * 100) + "%");
                    } else {
                        AudioManager audio = (AudioManager) getSystemService(AUDIO_SERVICE);
                        int max = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
                        int value = Math.max(0, Math.min(max, audio.getStreamVolume(AudioManager.STREAM_MUSIC) + Math.round(change * max)));
                        audio.setStreamVolume(AudioManager.STREAM_MUSIC, value, 0); showGesture("Volume " + (max == 0 ? 0 : value * 100 / max) + "%");
                    }
                    return true;
                }
                long now = android.os.SystemClock.elapsedRealtime();
                if (now - lastTap < 300 && (downX < view.getWidth() * .35f || downX > view.getWidth() * .65f)) {
                    long delta = downX < view.getWidth() / 2f ? -10000 : 10000;
                    player.seekTo(Math.max(0, player.getCurrentPosition() + delta));
                    showGesture(delta < 0 ? "−10 seconds" : "+10 seconds"); lastTap = 0; return true;
                }
                lastTap = now; return false;
            default: return false;
        }
    }

    private void chooseSpeed() {
        String[] choices = {"0.25×", "0.5×", "0.75×", "1×", "1.25×", "1.5×", "2×", "3×", "4×"};
        float[] speeds = {0.25f, 0.5f, 0.75f, 1f, 1.25f, 1.5f, 2f, 3f, 4f};
        new AlertDialog.Builder(this).setTitle("Playback speed").setItems(choices, (d, i) -> {
            prefs.edit().putFloat("speed", speeds[i]).apply();
            if (player != null) player.setPlaybackSpeed(speeds[i]);
        }).show();
    }
    private void chooseAspect() {
        String[] choices = {"Fit", "Fill", "Zoom"};
        int[] modes = {AspectRatioFrameLayout.RESIZE_MODE_FIT, AspectRatioFrameLayout.RESIZE_MODE_FILL, AspectRatioFrameLayout.RESIZE_MODE_ZOOM};
        new AlertDialog.Builder(this).setTitle("Aspect ratio").setItems(choices, (d, i) -> {
            prefs.edit().putInt("resize", modes[i]).apply(); view.setResizeMode(modes[i]);
        }).show();
    }
    private void chooseOrientation() {
        String[] labels = {"System", "Landscape", "Portrait"};
        int[] modes = {android.content.pm.ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED,
            android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE,
            android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT};
        new AlertDialog.Builder(this).setTitle("Orientation").setItems(labels, (dialog, which) -> {
            prefs.edit().putInt("orientation", modes[which]).apply(); setRequestedOrientation(modes[which]);
        }).show();
    }
    private void chooseGestures() {
        boolean enabled = prefs.getBoolean("gestures", true);
        new AlertDialog.Builder(this).setTitle("Playback gestures")
            .setSingleChoiceItems(new String[]{"On", "Off"}, enabled ? 0 : 1, (dialog, which) -> {
                prefs.edit().putBoolean("gestures", which == 0).apply(); dialog.dismiss();
            }).setNegativeButton("Cancel", null).show();
    }
    private void chooseResume() {
        boolean enabled = prefs.getBoolean("resume", true);
        new AlertDialog.Builder(this).setTitle("Resume playback")
            .setSingleChoiceItems(new String[]{"On", "Off"}, enabled ? 0 : 1, (dialog, which) -> {
                prefs.edit().putBoolean("resume", which == 0).apply(); dialog.dismiss();
            }).setNegativeButton("Cancel", null).show();
    }

    private void chooseTrack(int type) {
        if (player == null) return;
        ArrayList<String> names = new ArrayList<>();
        ArrayList<TrackSelectionOverride> selections = new ArrayList<>();
        names.add("Automatic"); selections.add(null);
        if (type == C.TRACK_TYPE_TEXT) { names.add("Off"); selections.add(null); }
        for (Tracks.Group group : player.getCurrentTracks().getGroups()) {
            if (group.getType() != type) continue;
            for (int i = 0; i < group.length; i++) {
                if (!group.isTrackSupported(i)) continue;
                androidx.media3.common.Format format = group.getTrackFormat(i);
                String language = format.language == null ? "Unknown language" : format.language;
                names.add(String.format(Locale.ROOT, "%s%s%s", language, format.label == null ? "" : " · " + format.label, group.isTrackSelected(i) ? " ✓" : ""));
                selections.add(new TrackSelectionOverride(group.getMediaTrackGroup(), Collections.singletonList(i)));
            }
        }
        new AlertDialog.Builder(this).setTitle(type == C.TRACK_TYPE_AUDIO ? "Audio track" : "Subtitle track")
            .setItems(names.toArray(new String[0]), (d, which) -> {
                if (player == null) return;
                androidx.media3.common.TrackSelectionParameters.Builder builder = player.getTrackSelectionParameters().buildUpon()
                    .clearOverridesOfType(type).setTrackTypeDisabled(type, type == C.TRACK_TYPE_TEXT && which == 1);
                TrackSelectionOverride selected = selections.get(which);
                if (selected != null) builder.addOverride(selected);
                player.setTrackSelectionParameters(builder.build());
            }).show();
    }
    private void pickSubtitle() {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*").addCategory(Intent.CATEGORY_OPENABLE)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        try { startActivityForResult(intent, PICK_SUBTITLE); }
        catch (android.content.ActivityNotFoundException e) { Toast.makeText(this, "No document picker is available.", Toast.LENGTH_SHORT).show(); }
    }
    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != PICK_SUBTITLE || result != RESULT_OK || data == null || data.getData() == null) return;
        Uri picked = data.getData();
        if (!"content".equals(picked.getScheme())) return;
        String name = "";
        try (android.database.Cursor c = getContentResolver().query(picked, new String[]{android.provider.OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst()) name = c.getString(0);
        } catch (Exception ignored) { }
        String lower = name == null ? "" : name.toLowerCase(Locale.ROOT);
        String mime = lower.endsWith(".srt") ? MimeTypes.APPLICATION_SUBRIP : lower.endsWith(".vtt") ? MimeTypes.TEXT_VTT : lower.endsWith(".ssa") || lower.endsWith(".ass") ? MimeTypes.TEXT_SSA : null;
        if (mime == null) { Toast.makeText(this, "Choose an SRT, VTT, SSA or ASS subtitle file.", Toast.LENGTH_LONG).show(); return; }
        try { getContentResolver().takePersistableUriPermission(picked, Intent.FLAG_GRANT_READ_URI_PERMISSION); } catch (SecurityException ignored) { }
        subtitle = picked; subtitleMime = mime;
        if (player != null) {
            long at = player.getCurrentPosition(); boolean playing = player.getPlayWhenReady();
            player.setMediaItem(mediaItem(), at); player.prepare(); player.setPlayWhenReady(playing);
        }
    }
}
