package com.awwsheeshh.videomaster;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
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

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        uri = getIntent().getData();
        if (uri == null || !"content".equals(uri.getScheme())) { finish(); return; }
        prefs = getSharedPreferences("video_master", MODE_PRIVATE);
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
        root.addView(view, new LinearLayout.LayoutParams(-1, 0, 1));
        android.widget.HorizontalScrollView scroll = new android.widget.HorizontalScrollView(this);
        LinearLayout bar = new LinearLayout(this);
        bar.setGravity(Gravity.CENTER);
        addButton(bar, "Back", this::finish);
        addButton(bar, "Speed", this::chooseSpeed);
        addButton(bar, "Aspect", this::chooseAspect);
        addButton(bar, "Audio", () -> chooseTrack(C.TRACK_TYPE_AUDIO));
        addButton(bar, "Subtitles", () -> chooseTrack(C.TRACK_TYPE_TEXT));
        addButton(bar, "Open subtitle", this::pickSubtitle);
        addButton(bar, "Resume setting", this::chooseResume);
        scroll.addView(bar);
        root.addView(scroll, new LinearLayout.LayoutParams(-1, ViewGroup.LayoutParams.WRAP_CONTENT));
        setContentView(root);
    }

    private void addButton(LinearLayout bar, String label, Runnable action) {
        Button button = new Button(this);
        button.setText(label);
        button.setOnClickListener(v -> action.run());
        bar.addView(button);
    }

    @Override protected void onStart() { super.onStart(); initializePlayer(); }
    @Override protected void onStop() { releasePlayer(); super.onStop(); }
    @Override protected void onSaveInstanceState(Bundle out) {
        if (player != null) { position = player.getCurrentPosition(); playWhenReady = player.getPlayWhenReady(); }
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

    private void chooseSpeed() {
        String[] choices = {"0.5×", "0.75×", "1×", "1.25×", "1.5×", "2×"};
        float[] speeds = {0.5f, 0.75f, 1f, 1.25f, 1.5f, 2f};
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
