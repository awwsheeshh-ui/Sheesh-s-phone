package com.awwsheeshh.videomaster;

import android.Manifest;
import android.app.Activity;
import android.content.ContentUris;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.ArrayList;

/** Small offline library foundation; the reference UI and settings are not yet implemented. */
public class MainActivity extends Activity {
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private LinearLayout list;
    private TextView status;
    private int scanGeneration;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(24, 24, 24, 24);
        TextView title = new TextView(this);
        title.setText("Video Master · development");
        title.setTextSize(22);
        root.addView(title);
        status = new TextView(this);
        root.addView(status);
        Button refresh = new Button(this);
        refresh.setText("Grant access / refresh");
        refresh.setOnClickListener(v -> requestOrScan());
        root.addView(refresh);
        ScrollView scroll = new ScrollView(this);
        list = new LinearLayout(this);
        list.setOrientation(LinearLayout.VERTICAL);
        scroll.addView(list);
        root.addView(scroll);
        setContentView(root);
        requestOrScan();
    }

    private String permission() {
        return Build.VERSION.SDK_INT >= 33 ? Manifest.permission.READ_MEDIA_VIDEO : Manifest.permission.READ_EXTERNAL_STORAGE;
    }

    private void requestOrScan() {
        if (Build.VERSION.SDK_INT >= 23 && checkSelfPermission(permission()) != PackageManager.PERMISSION_GRANTED) {
            list.removeAllViews();
            status.setText("Video access is needed to show the local library.");
            requestPermissions(new String[]{permission()}, 1);
        } else scan();
    }

    @Override public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(request, permissions, results);
        if (request != 1) return;
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) scan();
        else status.setText("Video access denied. Grant it in system settings to browse the library.");
    }

    private void scan() {
        final int generation = ++scanGeneration;
        list.removeAllViews();
        status.setText("Scanning local videos…");
        worker.execute(() -> {
            ArrayList<Video> videos = new ArrayList<>();
            String error = null;
            try {
                Uri collection = MediaStore.Video.Media.EXTERNAL_CONTENT_URI;
                String[] columns = {MediaStore.Video.Media._ID, MediaStore.Video.Media.DISPLAY_NAME};
                try (Cursor cursor = getContentResolver().query(collection, columns, null, null, MediaStore.Video.Media.DATE_ADDED + " DESC")) {
                    if (cursor == null) throw new IllegalStateException("MediaStore returned no result");
                    int id = cursor.getColumnIndexOrThrow(MediaStore.Video.Media._ID);
                    int name = cursor.getColumnIndexOrThrow(MediaStore.Video.Media.DISPLAY_NAME);
                    while (cursor.moveToNext()) videos.add(new Video(ContentUris.withAppendedId(collection, cursor.getLong(id)), cursor.getString(name)));
                }
            } catch (Exception e) { error = "Could not read the local library. Check permissions and refresh."; }
            final String message = error;
            runOnUiThread(() -> {
                if (isFinishing() || isDestroyed() || generation != scanGeneration) return;
                list.removeAllViews();
                if (message != null) { status.setText(message); return; }
                status.setText(videos.isEmpty() ? "No local videos found." : videos.size() + " local videos");
                for (Video video : videos) {
                    Button item = new Button(this);
                    item.setText(video.name == null ? "Untitled video" : video.name);
                    item.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);
                    item.setOnClickListener(v -> {
                        Intent intent = new Intent(this, PlayerActivity.class);
                        intent.setData(video.uri);
                        startActivity(intent);
                    });
                    list.addView(item);
                }
            });
        });
    }

    @Override protected void onDestroy() { scanGeneration++; worker.shutdownNow(); super.onDestroy(); }
    private static final class Video {
        final Uri uri; final String name;
        Video(Uri uri, String name) { this.uri = uri; this.name = name; }
    }
}
