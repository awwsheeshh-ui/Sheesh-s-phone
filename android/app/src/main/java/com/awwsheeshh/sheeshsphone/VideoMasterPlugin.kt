package com.awwsheeshh.sheeshsphone

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import com.getcapacitor.*
import com.getcapacitor.annotation.*
import androidx.activity.result.ActivityResult
import org.json.JSONArray
import org.json.JSONObject

@CapacitorPlugin(name = "VideoMaster", permissions = [
    Permission(alias = "videos", strings = ["android.permission.READ_MEDIA_VIDEO"]),
    Permission(alias = "legacy", strings = ["android.permission.READ_EXTERNAL_STORAGE"])
])
class VideoMasterPlugin : Plugin() {
    private val prefs get() = context.getSharedPreferences("video-master", 0)
    private fun entries(): JSONArray = try { JSONArray(prefs.getString("videos", "[]")) } catch (_: Exception) { JSONArray() }
    private fun permission() = if (android.os.Build.VERSION.SDK_INT >= 33) "videos" else "legacy"
    @PluginMethod fun scan(call: PluginCall) {
        if (getPermissionState(permission()) != PermissionState.GRANTED) {
            requestPermissionForAlias(permission(), call, "scanGranted"); return
        }
        scanGranted(call)
    }
    @PermissionCallback private fun scanGranted(call: PluginCall) {
        if (getPermissionState(permission()) != PermissionState.GRANTED) { call.reject("Video access permission was denied"); return }
        val arr = entries()
        val base = android.provider.MediaStore.Video.Media.EXTERNAL_CONTENT_URI
        val projection = if (android.os.Build.VERSION.SDK_INT >= 29) arrayOf("_id", "_display_name", "_size", "date_added", "relative_path") else arrayOf("_id", "_display_name", "_size", "date_added")
        try {
            context.contentResolver.query(base, projection, null, null, null)?.use { c ->
                while (c.moveToNext()) {
                    val uri = android.content.ContentUris.withAppendedId(base, c.getLong(0)).toString()
                    if ((0 until arr.length()).any { arr.optJSONObject(it)?.optString("uri") == uri }) continue
                    arr.put(JSONObject().put("uri", uri).put("name", c.getString(1) ?: "Video").put("size", c.getLong(2)).put("added", c.getLong(3) * 1000).put("folder", if (c.columnCount > 4) c.getString(4) ?: "Videos" else "Videos"))
                }
            }
            prefs.edit().putString("videos", arr.toString()).apply()
            list(call)
        } catch (e: Exception) { call.reject("Unable to scan videos", e) }
    }
    @PluginMethod fun list(call: PluginCall) { call.resolve(JSObject().put("videos", entries())) }
    @PluginMethod fun add(call: PluginCall) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE); type = "video/*"
            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
        }
        startActivityForResult(call, intent, "picked")
    }
    @ActivityCallback private fun picked(call: PluginCall, result: ActivityResult) {
        if (result.resultCode != Activity.RESULT_OK) { list(call); return }
        val data = result.data
        val uris = mutableListOf<Uri>()
        data?.data?.let { uris.add(it) }
        data?.clipData?.let { for (i in 0 until it.itemCount) uris.add(it.getItemAt(i).uri) }
        val arr = entries()
        for (uri in uris) {
            val id = uri.toString()
            if ((0 until arr.length()).any { arr.optJSONObject(it)?.optString("uri") == id }) continue
            try { context.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION) } catch (_: Exception) { continue }
            var name = uri.lastPathSegment ?: "Video"
            var size = 0L
            try { context.contentResolver.query(uri, null, null, null, null)?.use { c ->
                if (c.moveToFirst()) {
                    val n = c.getColumnIndex(OpenableColumns.DISPLAY_NAME); if (n >= 0) name = c.getString(n) ?: name
                    val z = c.getColumnIndex(OpenableColumns.SIZE); if (z >= 0) size = c.getLong(z)
                }
            } } catch (_: Exception) {}
            arr.put(JSONObject().put("uri", id).put("name", name).put("size", size).put("added", System.currentTimeMillis()))
        }
        prefs.edit().putString("videos", arr.toString()).apply(); list(call)
    }
    @PluginMethod fun play(call: PluginCall) {
        val uri = call.getString("uri") ?: return call.reject("Missing video")
        val item = (0 until entries().length()).mapNotNull { entries().optJSONObject(it) }.find { it.optString("uri") == uri }
            ?: return call.reject("Video not in library")
        val intent = Intent(context, VideoMasterPlayer::class.java).putExtra("uri", uri).putExtra("title", item.optString("name"))
        activity.startActivity(intent); call.resolve()
    }
    @PluginMethod fun remove(call: PluginCall) {
        val uri = call.getString("uri") ?: return call.reject("Missing video")
        val old = entries(); val next = JSONArray()
        for (i in 0 until old.length()) if (old.optJSONObject(i)?.optString("uri") != uri) next.put(old.optJSONObject(i))
        prefs.edit().putString("videos", next.toString()).apply()
        try { context.contentResolver.releasePersistableUriPermission(Uri.parse(uri), Intent.FLAG_GRANT_READ_URI_PERMISSION) } catch (_: Exception) {}
        list(call)
    }
}
