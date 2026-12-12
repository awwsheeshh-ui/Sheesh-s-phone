package com.awwsheeshh.musicv2

import android.Manifest
import android.content.ContentUris
import android.content.Intent
import android.content.ClipData
import android.content.pm.PackageManager
import android.database.Cursor
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.util.Base64
import androidx.core.content.ContextCompat
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import java.io.FileInputStream
import java.util.concurrent.Executors

/** Read-only MediaStore access for the user's existing audio files. */
@CapacitorPlugin(
    name = "MusicLibrary",
    permissions = [
        Permission(alias = "audio", strings = [Manifest.permission.READ_MEDIA_AUDIO]),
        Permission(alias = "legacyAudio", strings = [Manifest.permission.READ_EXTERNAL_STORAGE])
    ]
)
class MusicLibraryPlugin : Plugin() {
    private val io = Executors.newSingleThreadExecutor()
    private val audioPermissionAlias: String
        get() = if (Build.VERSION.SDK_INT >= 33) "audio" else "legacyAudio"

    private fun hasAudioPermission(): Boolean {
        val permission = if (Build.VERSION.SDK_INT >= 33) Manifest.permission.READ_MEDIA_AUDIO else Manifest.permission.READ_EXTERNAL_STORAGE
        return ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED
    }

    @PluginMethod
    fun requestAudioPermission(call: PluginCall) {
        if (hasAudioPermission()) {
            call.resolve(JSObject().put("granted", true))
            return
        }
        requestPermissionForAlias(audioPermissionAlias, call, "audioPermissionCallback")
    }

    @PermissionCallback
    private fun audioPermissionCallback(call: PluginCall) {
        call.resolve(JSObject().put("granted", hasAudioPermission()))
    }

    private fun audioCollection(): Uri = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL)
    } else {
        MediaStore.Audio.Media.EXTERNAL_CONTENT_URI
    }

    @PluginMethod
    fun listMusic(call: PluginCall) {
        if (!hasAudioPermission()) {
            call.resolve(JSObject().put("items", org.json.JSONArray()).put("nextOffset", org.json.JSONObject.NULL).put("permissionRequired", true))
            return
        }
        val offset = (call.getInt("offset") ?: 0).coerceAtLeast(0)
        val limit = (call.getInt("limit") ?: 100).coerceIn(1, 500)
        io.execute {
            try {
                val items = org.json.JSONArray()
                val collection = audioCollection()
                val projection = arrayOf(
                    MediaStore.Audio.Media._ID,
                    MediaStore.Audio.Media.TITLE,
                    MediaStore.Audio.Media.ARTIST,
                    MediaStore.Audio.Media.ALBUM,
                    MediaStore.Audio.Media.DURATION,
                    MediaStore.Audio.Media.DISPLAY_NAME,
                    MediaStore.Audio.Media.SIZE,
                    MediaStore.Audio.Media.MIME_TYPE
                )
                val selection = if (Build.VERSION.SDK_INT >= 29) "${MediaStore.MediaColumns.IS_PENDING}=0" else null
                // MediaStore splices this string into ORDER BY, so it may only be a
                // sort expression. "LIMIT 100 OFFSET 0" there makes SQLite reject the
                // whole query ("Invalid token LIMIT"), which is what left the library
                // empty. Page through the ordered cursor instead.
                val sort = "${MediaStore.Audio.Media.TITLE} COLLATE NOCASE ASC"
                var total = 0
                context.contentResolver.query(collection, projection, selection, null, sort)?.use { cursor ->
                    total = cursor.count
                    if (offset < total) {
                        cursor.moveToPosition(offset - 1)   // -1 for the first page: a no-op
                        var taken = 0
                        while (taken < limit && cursor.moveToNext()) {
                            items.put(trackJson(cursor))
                            taken++
                        }
                    }
                } ?: throw IllegalStateException("Android could not read the audio library.")
                val next: Any = if (offset + items.length() < total) offset + items.length() else org.json.JSONObject.NULL
                call.resolve(JSObject()
                    .put("items", items)
                    .put("nextOffset", next)
                    .put("permissionRequired", false)
                    .put("storage", JSObject().put("status", "local_media_store")))
            } catch (error: Exception) {
                call.reject(error.message ?: "Could not scan music on this device.")
            }
        }
    }

    private fun trackJson(cursor: Cursor): JSObject {
        val id = cursor.getLong(cursor.getColumnIndexOrThrow(MediaStore.Audio.Media._ID))
        val rawTitle = cursor.getString(cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.TITLE)).orEmpty()
        val rawName = cursor.getString(cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DISPLAY_NAME)).orEmpty()
        val title = rawTitle.ifBlank { rawName.substringBeforeLast('.', rawName).ifBlank { "Untitled audio" } }
        val artist = cursor.getString(cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ARTIST)).orEmpty()
            .takeUnless { it.equals("<unknown>", true) }.orEmpty()
        val durationMs = cursor.getLong(cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DURATION)).coerceAtLeast(0)
        val size = cursor.getLong(cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.SIZE)).coerceAtLeast(0)
        val mime = cursor.getString(cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.MIME_TYPE))
            ?: mimeFromName(rawName)
        val album = cursor.getString(cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ALBUM)).orEmpty()
            .takeUnless { it.equals("<unknown>", true) }.orEmpty()
        return JSObject()
            .put("id", id)
            .put("title", title)
            .put("artist", artist)
            .put("album", album)
            .put("duration", durationMs / 1000.0)
            .put("mimeType", mime)
            .put("fileName", rawName)
            .put("fileSize", size)
    }

    @PluginMethod
    fun readAudioChunk(call: PluginCall) {
        if (!hasAudioPermission()) return call.reject("Allow Music and audio access to play this file.")
        val id = call.getLong("trackId") ?: return call.reject("Missing audio track ID.")
        val offset = (call.getLong("offset") ?: 0L).coerceAtLeast(0L)
        val length = (call.getInt("length") ?: 512 * 1024).coerceIn(32 * 1024, 2 * 1024 * 1024)
        io.execute {
            try {
                val uri = ContentUris.withAppendedId(audioCollection(), id)
                val size = querySize(uri)
                if (size <= 0 || offset >= size) throw IllegalArgumentException("Audio file is empty or the read position is invalid.")
                val toRead = minOf(length.toLong(), size - offset).toInt()
                val buffer = ByteArray(toRead)
                val descriptor = context.contentResolver.openFileDescriptor(uri, "r")
                    ?: throw IllegalStateException("Android could not open this audio file.")
                descriptor.use { pfd ->
                    FileInputStream(pfd.fileDescriptor).use { input ->
                        var remaining = offset
                        while (remaining > 0) {
                            val skipped = input.skip(remaining)
                            if (skipped <= 0) throw IllegalStateException("Could not seek within the audio file.")
                            remaining -= skipped
                        }
                        var read = 0
                        while (read < toRead) {
                            val count = input.read(buffer, read, toRead - read)
                            if (count < 0) break
                            read += count
                        }
                        if (read != toRead) throw IllegalStateException("Audio file changed while it was being read.")
                    }
                }
                val next: Any = if (offset + toRead < size) offset + toRead else org.json.JSONObject.NULL
                call.resolve(JSObject()
                    .put("ok", true)
                    .put("chunkBase64", Base64.encodeToString(buffer, Base64.NO_WRAP))
                    .put("offset", offset)
                    .put("totalBytes", size)
                    .put("nextOffset", next))
            } catch (error: Exception) {
                call.reject(error.message ?: "Could not read this audio file.")
            }
        }
    }

    private fun querySize(uri: Uri): Long {
        context.contentResolver.query(uri, arrayOf(MediaStore.Audio.Media.SIZE), null, null, null)?.use { c ->
            if (c.moveToFirst()) return c.getLong(0).coerceAtLeast(0)
        }
        return 0L
    }

    @PluginMethod
    fun shareTrack(call: PluginCall) {
        if (!hasAudioPermission()) return call.reject("Allow Music and audio access before sharing audio.")
        val id = call.getLong("trackId") ?: return call.reject("Missing audio track ID.")
        try {
            val uri = ContentUris.withAppendedId(audioCollection(), id)
            val mime = context.contentResolver.getType(uri) ?: "audio/*"
            val title = context.contentResolver.query(uri, arrayOf(MediaStore.Audio.Media.TITLE), null, null, null)?.use { c ->
                if (c.moveToFirst()) c.getString(0) else null
            } ?: "audio file"
            val send = Intent(Intent.ACTION_SEND).apply {
                type = mime
                putExtra(Intent.EXTRA_STREAM, uri)
                putExtra(Intent.EXTRA_SUBJECT, title)
                clipData = ClipData.newUri(context.contentResolver, title, uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            getActivity().startActivity(Intent.createChooser(send, "Share audio"))
            call.resolve(JSObject().put("shared", true))
        } catch (error: Exception) {
            call.reject(error.message ?: "Could not share this audio file.")
        }
    }

    private fun mimeFromName(name: String): String = when (name.substringAfterLast('.', "").lowercase()) {
        "mp3" -> "audio/mpeg"
        "m4a", "mp4" -> "audio/mp4"
        "aac" -> "audio/aac"
        "wav" -> "audio/wav"
        "ogg" -> "audio/ogg"
        "opus" -> "audio/opus"
        "flac" -> "audio/flac"
        "amr" -> "audio/amr"
        "mid", "midi" -> "audio/midi"
        "3gp" -> "audio/3gpp"
        else -> "audio/*"
    }
}
