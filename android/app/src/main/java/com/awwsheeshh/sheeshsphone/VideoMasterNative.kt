package com.awwsheeshh.sheeshsphone

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import com.getcapacitor.*
import com.getcapacitor.annotation.*
import androidx.activity.result.ActivityResult
import org.json.JSONArray
import java.io.File
import java.util.UUID

@CapacitorPlugin(name = "VideoMasterNative")
class VideoMasterNative : Plugin() {
    private val folder get() = File(context.filesDir, "video-master-native").apply { mkdirs() }

    @PluginMethod
    fun list(call: PluginCall) {
        val a = JSArray()
        folder.listFiles()?.filter { it.name.endsWith(".media") }?.forEach { f ->
            val meta = File(folder, f.name + ".name")
            a.put(JSObject().put("id", f.name).put("title", if (meta.exists()) meta.readText() else f.name)
                .put("size", f.length()).put("date", f.lastModified()).put("folder", "Imported"))
        }
        call.resolve(JSObject().put("items", a))
    }

    @PluginMethod
    fun pick(call: PluginCall) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "*/*"
            putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("video/*", "audio/*", "application/octet-stream"))
            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
        }
        startActivityForResult(call, intent, "picked")
    }

    @ActivityCallback
    fun picked(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        if (result.resultCode != Activity.RESULT_OK) { call.resolve(); return }
        val data = result.data
        val uris = mutableListOf<Uri>()
        data?.clipData?.let { c -> for (i in 0 until c.itemCount) c.getItemAt(i).uri?.let { uris.add(it) } }
        if (uris.isEmpty()) data?.data?.let { uris.add(it) }
        Thread {
            try {
                for (uri in uris) {
                    var name = "Media"
                    context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
                        if (it.moveToFirst()) name = it.getString(0) ?: name
                    }
                    val id = UUID.randomUUID().toString() + ".media"
                    val dest = File(folder, id)
                    val input = context.contentResolver.openInputStream(uri) ?: continue
                    try {
                        input.use { src -> dest.outputStream().use { out -> src.copyTo(out) } }
                        File(folder, id + ".name").writeText(name)
                    } catch (e: Exception) { dest.delete(); throw e }
                }
                call.resolve()
            } catch (e: Exception) { call.reject("Import failed: " + e.message) }
        }.start()
    }

    @PluginMethod
    fun play(call: PluginCall) {
        val id = call.getString("id") ?: return call.reject("Missing media id")
        if (!id.matches(Regex("[a-f0-9-]+\\.media"))) return call.reject("Invalid media id")
        val f = File(folder, id)
        if (!f.isFile) return call.reject("Media not found")
        activity.runOnUiThread {
            activity.startActivity(Intent(context, VideoMasterActivity::class.java).putExtra("id", id))
            call.resolve()
        }
    }
}
