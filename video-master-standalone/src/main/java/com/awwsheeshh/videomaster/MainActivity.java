package com.awwsheeshh.videomaster;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ContentUris;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.text.Editable;
import android.text.TextWatcher;
import android.view.Gravity;
import android.view.View;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ListView;
import android.widget.TextView;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Offline MediaStore browser. No network or external storage write permission is required. */
public class MainActivity extends Activity {
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final ArrayList<Video> videos = new ArrayList<>();
    private final ArrayList<Video> shown = new ArrayList<>();
    private final ArrayList<String> shownFolders = new ArrayList<>();
    private ArrayAdapter<String> adapter;
    private TextView status;
    private EditText search;
    private String folder;
    private int scanGeneration;
    private boolean firstStart = true;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        if (state != null) folder = state.getString("folder");
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(dp(12), dp(12), dp(12), 0);
        root.setBackgroundColor(0xff080a0e);
        TextView title = new TextView(this);
        title.setText("Video Master · development"); title.setTextSize(22); title.setTextColor(-1);
        root.addView(title);
        LinearLayout bar = new LinearLayout(this);
        addButton(bar, "Folders", () -> { folder = null; render(); });
        addButton(bar, "All videos", () -> { folder = "*"; render(); });
        addButton(bar, "Continue", () -> { folder = "@resume"; render(); });
        addButton(bar, "Favourites", () -> { folder = "@favourites"; render(); });
        addButton(bar, "Playlists", this::showPlaylists);
        addButton(bar, "Sort", this::chooseSort);
        addButton(bar, "Refresh", this::requestOrScan);
        if (Build.VERSION.SDK_INT >= 34) addButton(bar, "Access", this::requestSelectedAccess);
        android.widget.HorizontalScrollView barScroll = new android.widget.HorizontalScrollView(this);
        barScroll.addView(bar); root.addView(barScroll);
        search = new EditText(this);
        search.setSingleLine(true); search.setHint("Search local videos"); search.setTextColor(-1); search.setHintTextColor(0xff9a9a9a);
        search.addTextChangedListener(new TextWatcher() {
            public void beforeTextChanged(CharSequence s, int start, int count, int after) { }
            public void onTextChanged(CharSequence s, int start, int before, int count) { render(); }
            public void afterTextChanged(Editable s) { }
        });
        root.addView(search);
        status = new TextView(this); status.setTextColor(0xffbbbbbb); root.addView(status);
        ListView list = new ListView(this);
        adapter = new ArrayAdapter<>(this, android.R.layout.simple_list_item_1, new ArrayList<>());
        list.setAdapter(adapter);
        list.setOnItemClickListener((parent, view, index, id) -> {
            if (folder == null) { folder = shownFolders.get(index); render(); }
            else {
                Video item = shown.get(index);
                Intent intent = new Intent(this, PlayerActivity.class).setData(item.uri);
                ArrayList<String> queue = new ArrayList<>();
                int start = Math.max(0, Math.min(index - 200, shown.size() - 400));
                int end = Math.min(shown.size(), start + 400);
                for (int i = start; i < end; i++) queue.add(shown.get(i).uri.toString());
                intent.putStringArrayListExtra("queue", queue);
                intent.putExtra("queueIndex", index - start);
                startActivity(intent);
            }
        });
        list.setOnItemLongClickListener((parent, view, index, id) -> {
            if (folder == null || index >= shown.size()) return false;
            showVideoActions(shown.get(index)); return true;
        });
        root.addView(list, new LinearLayout.LayoutParams(-1, 0, 1));
        setContentView(root);
        requestOrScan();
    }
    private int dp(int n) { return Math.round(n * getResources().getDisplayMetrics().density); }
    private void addButton(LinearLayout bar, String text, Runnable action) {
        Button b = new Button(this); b.setText(text); b.setOnClickListener(v -> action.run()); bar.addView(b);
    }
    @Override protected void onStart() {
        super.onStart();
        if (firstStart) firstStart = false;
        else if (hasAccess()) scan();
        else { scanGeneration++; videos.clear(); render(); status.setText("Video access is needed. Use Refresh to grant it."); }
    }
    @Override protected void onSaveInstanceState(Bundle state) { state.putString("folder", folder); super.onSaveInstanceState(state); }
    @Override public void onBackPressed() { if (folder != null) { folder = null; render(); } else super.onBackPressed(); }
    private boolean granted(String p) { return checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED; }
    private boolean hasAccess() {
        if (Build.VERSION.SDK_INT >= 34) return granted(Manifest.permission.READ_MEDIA_VIDEO) || granted(Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED);
        if (Build.VERSION.SDK_INT >= 33) return granted(Manifest.permission.READ_MEDIA_VIDEO);
        return granted(Manifest.permission.READ_EXTERNAL_STORAGE);
    }
    private void requestSelectedAccess() {
        if (Build.VERSION.SDK_INT >= 34) requestPermissions(new String[]{Manifest.permission.READ_MEDIA_VIDEO, Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED}, 1);
    }
    private void requestOrScan() {
        if (hasAccess()) { scan(); return; }
        scanGeneration++; videos.clear(); render();
        status.setText("Video access is needed to show the local library.");
        if (Build.VERSION.SDK_INT >= 34) requestPermissions(new String[]{Manifest.permission.READ_MEDIA_VIDEO, Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED}, 1);
        else if (Build.VERSION.SDK_INT >= 33) requestPermissions(new String[]{Manifest.permission.READ_MEDIA_VIDEO}, 1);
        else requestPermissions(new String[]{Manifest.permission.READ_EXTERNAL_STORAGE}, 1);
    }
    @Override public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(request, permissions, results);
        if (request != 1) return;
        if (hasAccess()) scan();
        else status.setText("Video access denied. Grant it in system settings to browse the library.");
    }
    private void scan() {
        final int generation = ++scanGeneration;
        status.setText("Scanning local videos…");
        worker.execute(() -> {
            ArrayList<Video> found = new ArrayList<>();
            String error = null;
            try {
                if (Build.VERSION.SDK_INT >= 29) {
                    Set<String> volumes = MediaStore.getExternalVolumeNames(this);
                    for (String volume : volumes) scanVolume(MediaStore.Video.Media.getContentUri(volume), found);
                } else scanVolume(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, found);
            } catch (Exception e) { error = "Could not read the local library. Check permissions and refresh."; }
            final String message = error;
            runOnUiThread(() -> {
                if (isFinishing() || isDestroyed() || generation != scanGeneration) return;
                videos.clear();
                if (message != null) { render(); status.setText(message); return; }
                videos.addAll(found); render();
            });
        });
    }
    private void scanVolume(Uri collection, List<Video> out) {
        ArrayList<String> cols = new ArrayList<>();
        cols.add(MediaStore.Video.Media._ID); cols.add(MediaStore.Video.Media.DISPLAY_NAME);
        cols.add(MediaStore.Video.Media.DATE_ADDED); cols.add(MediaStore.Video.Media.DURATION); cols.add(MediaStore.Video.Media.SIZE);
        if (Build.VERSION.SDK_INT >= 29) cols.add(MediaStore.Video.Media.RELATIVE_PATH);
        else cols.add(MediaStore.Video.Media.DATA);
        String selection = Build.VERSION.SDK_INT >= 29 ? MediaStore.MediaColumns.IS_PENDING + "=0" : null;
        try (Cursor c = getContentResolver().query(collection, cols.toArray(new String[0]), selection, null, null)) {
            if (c == null) throw new IllegalStateException("MediaStore returned no cursor");
            while (c.moveToNext()) {
                String path = c.getString(5);
                if (Build.VERSION.SDK_INT < 29 && path != null) {
                    int slash = path.lastIndexOf('/'); path = slash < 0 ? "" : path.substring(0, slash + 1);
                }
                String name = c.getString(1);
                out.add(new Video(ContentUris.withAppendedId(collection, c.getLong(0)), name == null ? "Untitled video" : name,
                        path == null || path.isEmpty() ? "Internal storage" : path, c.getLong(2), c.getLong(3), c.getLong(4)));
            }
        }
    }
    private void chooseSort() {
        String[] choices = {"Name", "Newest", "Duration", "Size"};
        int selected = getPreferences(MODE_PRIVATE).getInt("sort", 1);
        new AlertDialog.Builder(this).setTitle("Sort videos").setSingleChoiceItems(choices, selected, (dialog, which) -> {
            getPreferences(MODE_PRIVATE).edit().putInt("sort", which).apply(); dialog.dismiss(); render();
        }).setNegativeButton("Cancel", null).show();
    }
    private void render() {
        if (adapter == null) return;
        String term = search.getText().toString().trim().toLowerCase(Locale.ROOT);
        ArrayList<String> labels = new ArrayList<>(); shown.clear(); shownFolders.clear();
        if (folder == null) {
            java.util.TreeMap<String, Integer> counts = new java.util.TreeMap<>(String.CASE_INSENSITIVE_ORDER);
            for (Video v : videos) if (v.name.toLowerCase(Locale.ROOT).contains(term) || v.folder.toLowerCase(Locale.ROOT).contains(term)) counts.put(v.folder, counts.getOrDefault(v.folder, 0) + 1);
            for (String name : counts.keySet()) { shownFolders.add(name); labels.add(name + "  ·  " + counts.get(name) + " videos"); }
        } else {
            java.util.Set<String> savedFavourites = folder.equals("@favourites") ? favourites() : java.util.Collections.emptySet();
            java.util.Set<String> playlistItems = folder.startsWith("@playlist:") ? playlistItems(folder.substring(10)) : java.util.Collections.emptySet();
            for (Video v : videos) {
                boolean inFolder = folder.equals("*") || folder.equals(v.folder)
                        || (folder.equals("@resume") && getSharedPreferences("video_master", MODE_PRIVATE).getLong("position:" + v.uri, 0) > 0)
                        || (folder.equals("@favourites") && savedFavourites.contains(v.uri.toString()))
                        || (folder.startsWith("@playlist:") && playlistItems.contains(v.uri.toString()));
                if (inFolder && v.name.toLowerCase(Locale.ROOT).contains(term)) shown.add(v);
            }
            int sort = getPreferences(MODE_PRIVATE).getInt("sort", 1);
            Comparator<Video> byName = (a, b) -> String.CASE_INSENSITIVE_ORDER.compare(a.name, b.name);
            if (sort == 0) shown.sort(byName);
            else if (sort == 2) shown.sort((a, b) -> Long.compare(b.duration, a.duration));
            else if (sort == 3) shown.sort((a, b) -> Long.compare(b.size, a.size));
            else shown.sort((a, b) -> Long.compare(b.date, a.date));
            for (Video v : shown) labels.add(v.name + "\n" + duration(v.duration));
        }
        adapter.clear(); adapter.addAll(labels); adapter.notifyDataSetChanged();
        status.setText((folder == null ? "Folders" : folder.equals("*") ? "All videos" : folder.equals("@resume") ? "Continue watching" : folder.equals("@favourites") ? "Favourites" : folder.startsWith("@playlist:") ? folder.substring(10) : folder) + " · " + labels.size() + (Build.VERSION.SDK_INT >= 34 && !granted(Manifest.permission.READ_MEDIA_VIDEO) && hasAccess() ? " · selected access" : ""));
    }
    private java.util.Set<String> favourites() {
        return new java.util.HashSet<>(getSharedPreferences("video_master", MODE_PRIVATE)
            .getStringSet("favourites", java.util.Collections.emptySet()));
    }
    private java.util.Set<String> playlists() {
        return new java.util.HashSet<>(getSharedPreferences("video_master", MODE_PRIVATE)
            .getStringSet("playlists", java.util.Collections.emptySet()));
    }
    private java.util.Set<String> playlistItems(String name) {
        return new java.util.HashSet<>(getSharedPreferences("video_master", MODE_PRIVATE)
            .getStringSet("playlist:" + name, java.util.Collections.emptySet()));
    }
    private ArrayList<String> sortedPlaylists() {
        ArrayList<String> names = new ArrayList<>(playlists());
        names.sort(String.CASE_INSENSITIVE_ORDER); return names;
    }
    private void showPlaylists() {
        ArrayList<String> names = sortedPlaylists();
        ArrayList<String> labels = new ArrayList<>(); labels.add("Create playlist"); labels.add("Delete playlist"); labels.addAll(names);
        new AlertDialog.Builder(this).setTitle("Playlists").setItems(labels.toArray(new String[0]), (dialog, which) -> {
            if (which == 0) createPlaylist(null);
            else if (which == 1) deletePlaylist();
            else { folder = "@playlist:" + names.get(which - 2); render(); }
        }).setNegativeButton("Cancel", null).show();
    }
    private void createPlaylist(Video pending) {
        EditText input = new EditText(this); input.setSingleLine(true); input.setHint("Playlist name");
        new AlertDialog.Builder(this).setTitle("Create playlist").setView(input)
            .setPositiveButton("Create", (dialog, which) -> {
                String name = input.getText().toString().trim();
                if (name.isEmpty() || name.length() > 80) { status.setText("Enter a playlist name of 1–80 characters."); return; }
                java.util.Set<String> names = playlists();
                if (!names.add(name)) { status.setText("A playlist with that name already exists."); return; }
                getSharedPreferences("video_master", MODE_PRIVATE).edit().putStringSet("playlists", names).apply();
                if (pending != null) addToPlaylist(name, pending);
                folder = "@playlist:" + name; render();
            }).setNegativeButton("Cancel", null).show();
    }
    private void deletePlaylist() {
        ArrayList<String> names = sortedPlaylists();
        if (names.isEmpty()) { status.setText("No playlists to delete."); return; }
        new AlertDialog.Builder(this).setTitle("Delete playlist").setItems(names.toArray(new String[0]), (dialog, which) -> {
            String name = names.get(which);
            new AlertDialog.Builder(this).setTitle("Delete playlist?").setMessage("Delete “" + name + "”? Videos are not deleted.")
                .setPositiveButton("Delete", (confirm, button) -> {
                    java.util.Set<String> saved = playlists(); saved.remove(name);
                    getSharedPreferences("video_master", MODE_PRIVATE).edit().putStringSet("playlists", saved).remove("playlist:" + name).apply();
                    if (("@playlist:" + name).equals(folder)) folder = null;
                    render();
                }).setNegativeButton("Cancel", null).show();
        }).setNegativeButton("Cancel", null).show();
    }
    private void addToPlaylist(String name, Video video) {
        java.util.Set<String> saved = playlistItems(name); saved.add(video.uri.toString());
        getSharedPreferences("video_master", MODE_PRIVATE).edit().putStringSet("playlist:" + name, saved).apply();
    }
    private void choosePlaylist(Video item) {
        ArrayList<String> names = sortedPlaylists();
        ArrayList<String> labels = new ArrayList<>(); labels.add("Create playlist"); labels.addAll(names);
        new AlertDialog.Builder(this).setTitle("Add to playlist").setItems(labels.toArray(new String[0]), (dialog, which) -> {
            if (which == 0) createPlaylist(item);
            else { addToPlaylist(names.get(which - 1), item); status.setText("Added to " + names.get(which - 1)); }
        }).setNegativeButton("Cancel", null).show();
    }
    private void showVideoActions(Video item) {
        boolean favourite = favourites().contains(item.uri.toString());
        boolean inPlaylist = folder != null && folder.startsWith("@playlist:");
        String[] actions = {"Details", "Share", favourite ? "Remove from favourites" : "Add to favourites",
            "Add to playlist", inPlaylist ? "Remove from this playlist" : "Play"};
        new AlertDialog.Builder(this).setTitle(item.name).setItems(actions, (dialog, which) -> {
            if (which == 0) {
                new AlertDialog.Builder(this).setTitle("Video details")
                    .setMessage("Name: " + item.name + "\nFolder: " + item.folder + "\nDuration: " + duration(item.duration)
                        + "\nSize: " + android.text.format.Formatter.formatFileSize(this, Math.max(0, item.size)))
                    .setPositiveButton("OK", null).show();
            } else if (which == 1) {
                Intent send = new Intent(Intent.ACTION_SEND).setType("video/*")
                    .putExtra(Intent.EXTRA_STREAM, item.uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                try { startActivity(Intent.createChooser(send, "Share video")); }
                catch (android.content.ActivityNotFoundException e) { status.setText("No app is available for sharing."); }
            } else if (which == 2) {
                java.util.Set<String> saved = favourites();
                if (favourite) saved.remove(item.uri.toString()); else saved.add(item.uri.toString());
                getSharedPreferences("video_master", MODE_PRIVATE).edit().putStringSet("favourites", saved).apply();
                render();
            } else if (which == 3) {
                choosePlaylist(item);
            } else if (inPlaylist) {
                String name = folder.substring(10);
                java.util.Set<String> saved = playlistItems(name); saved.remove(item.uri.toString());
                getSharedPreferences("video_master", MODE_PRIVATE).edit().putStringSet("playlist:" + name, saved).apply(); render();
            } else startActivity(new Intent(this, PlayerActivity.class).setData(item.uri));
        }).show();
    }
    private static String duration(long ms) {
        long sec = Math.max(ms, 0) / 1000; return String.format(Locale.ROOT, "%d:%02d:%02d", sec / 3600, (sec / 60) % 60, sec % 60);
    }
    @Override protected void onDestroy() { scanGeneration++; worker.shutdownNow(); super.onDestroy(); }
    private static final class Video {
        final Uri uri; final String name, folder; final long date, duration, size;
        Video(Uri uri, String name, String folder, long date, long duration, long size) {
            this.uri = uri; this.name = name; this.folder = folder; this.date = date; this.duration = duration; this.size = size;
        }
    }
}
