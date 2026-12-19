package com.awwsheeshh.musicv2

import android.Manifest
import android.app.Activity
import android.app.RecoverableSecurityException
import android.content.ContentUris
import android.content.Intent
import android.content.ClipData
import android.content.pm.PackageManager
import android.database.Cursor
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.util.Base64
import androidx.core.content.ContextCompat
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import java.io.ByteArrayOutputStream
import java.io.FileInputStream
import java.util.concurrent.Executors

/** MediaStore access for the user's existing audio files: read, share and (only after the user confirms) delete. */
@CapacitorPlugin(
    name = "MusicLibrary",
    permissions = [
        Permission(alias = "audio", strings = [Manifest.permission.READ_MEDIA_AUDIO]),
        Permission(alias = "legacyAudio", strings = [Manifest.permission.READ_EXTERNAL_STORAGE]),
        Permission(alias = "legacyWrite", strings = [Manifest.permission.WRITE_EXTERNAL_STORAGE])
    ]
)
class MusicLibraryPlugin : Plugin() {
    private val io = Executors.newSingleThreadExecutor()
    private val audioPermissionAlias: String
        get() = if (Build.VERSION.SDK_INT >= 33) "audio" else "legacyAudio"

    /* Capacitor's PluginCall.getLong() only accepts a Long, but a JavaScript
       number arrives as Integer or Double, so getLong() answered null for every
       track id ("Missing audio track ID.") and for every page offset. Read the
       value and coerce it instead. */
    private fun PluginCall.numberArg(name: String): Double? {
        val value = data?.opt(name) ?: return null
        return when (value) {
            is Number -> value.toDouble()
            is String -> value.trim().toDoubleOrNull()
            else -> null
        }
    }

    private fun PluginCall.longArg(name: String, fallback: Long? = null): Long? =
        numberArg(name)?.toLong() ?: fallback

    private fun PluginCall.intArg(name: String, fallback: Int? = null): Int? =
        numberArg(name)?.toInt() ?: fallback

    /** Album art data URLs, newest last. Cover art is small and read off the UI thread. */
    private val artCache = object : LinkedHashMap<String, String>(64, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, String>?): Boolean = size > 48
    }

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
        val offset = (call.intArg("offset") ?: 0).coerceAtLeast(0)
        val limit = (call.intArg("limit") ?: 100).coerceIn(1, 500)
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
                    MediaStore.Audio.Media.MIME_TYPE,
                    MediaStore.Audio.Media.ALBUM_ID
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
        val albumId = runCatching { cursor.getLong(cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ALBUM_ID)) }.getOrDefault(0L)
        return JSObject()
            .put("id", id)
            .put("albumId", albumId)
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
        val id = call.longArg("trackId") ?: return call.reject("Missing audio track ID.")
        val offset = (call.longArg("offset") ?: 0L).coerceAtLeast(0L)
        val length = (call.intArg("length") ?: 512 * 1024).coerceIn(32 * 1024, 2 * 1024 * 1024)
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

    /* ───────────── Deleting audio files ─────────────
       Scoped storage (Android 10+) does not let an app delete another app's media silently. Android 11+ shows one
       system confirmation for the whole batch (MediaStore.createDeleteRequest). Android 10 asks per file through
       RecoverableSecurityException. Android 7–9 deletes directly with WRITE_EXTERNAL_STORAGE. After every path we
       re-query MediaStore, so JavaScript only ever hears about files that are really gone. */
    private class DeleteJob(
        val callId: String,
        val ids: List<Long>,
        val deleted: MutableList<Long> = mutableListOf(),
        val failed: MutableList<Long> = mutableListOf(),
        var index: Int = 0,
        var cancelled: Boolean = false,
        var error: String = ""
    )

    @Volatile private var deleteJob: DeleteJob? = null

    private fun trackUri(id: Long): Uri = ContentUris.withAppendedId(audioCollection(), id)

    // A failed/null query is unknown, not proof that the user's file is gone.
    private fun trackExists(uri: Uri): Boolean? = try {
        context.contentResolver.query(uri, arrayOf(MediaStore.Audio.Media._ID), null, null, null)?.use { it.moveToFirst() }
    } catch (_: Exception) { null }

    @PluginMethod
    fun deleteTracks(call: PluginCall) {
        if (!hasAudioPermission()) return call.reject("Allow Music and audio access before deleting audio files.")
        if (deleteJob != null) return call.reject("Another delete request is still waiting for your confirmation.")
        // Only Android 7–9 need the legacy write permission; do not request it
        // together with read access on newer Android where it is not declared.
        if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.P &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
            requestPermissionForAlias("legacyWrite", call, "legacyWritePermissionCallback")
            return
        }
        val raw = call.getArray("ids")
        val ids = ArrayList<Long>()
        if (raw != null) for (i in 0 until raw.length()) {
            val v = raw.optLong(i, -1L)
            if (v >= 0 && !ids.contains(v)) ids.add(v)
        }
        if (ids.isEmpty()) return call.reject("No audio tracks were selected.")
        bridge.saveCall(call)
        val job = DeleteJob(call.callbackId, ids)
        deleteJob = job
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            try {
                val sender = MediaStore.createDeleteRequest(context.contentResolver, ids.map { trackUri(it) }).intentSender
                getActivity().startIntentSenderForResult(sender, REQUEST_DELETE, null, 0, 0, 0)
            } catch (error: Exception) {
                job.error = error.message ?: "Android could not open the delete confirmation."
                job.failed.addAll(ids)
                finishDelete(job)
            }
        } else {
            stepLegacyDelete(job)
        }
    }

    @PermissionCallback
    private fun legacyWritePermissionCallback(call: PluginCall) {
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.WRITE_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED) {
            deleteTracks(call)
        } else {
            call.reject("Allow storage access to delete audio files on this Android version.")
        }
    }

    /** Android 7–10: delete one file at a time; on Android 10 ask the user to approve a file when required. */
    private fun stepLegacyDelete(job: DeleteJob) {
        while (job.index < job.ids.size) {
            val id = job.ids[job.index]
            val uri = trackUri(id)
            try {
                val rows = context.contentResolver.delete(uri, null, null)
                if (rows > 0 || trackExists(uri) == false) job.deleted.add(id) else job.failed.add(id)
                job.index++
            } catch (error: SecurityException) {
                if (Build.VERSION.SDK_INT == Build.VERSION_CODES.Q && error is RecoverableSecurityException) {
                    try {
                        getActivity().startIntentSenderForResult(error.userAction.actionIntent.intentSender, REQUEST_DELETE, null, 0, 0, 0)
                        return // continue in onDeleteResult
                    } catch (_: Exception) { /* fall through to failure */ }
                }
                job.error = "Android did not allow Music Pro to delete some files."
                job.failed.add(id)
                job.index++
            } catch (error: Exception) {
                job.error = error.message ?: "Could not delete a file."
                job.failed.add(id)
                job.index++
            }
        }
        finishDelete(job)
    }

    /** Called by MainActivity.onActivityResult. Returns true when the result belonged to a delete request. */
    fun onDeleteResult(requestCode: Int, resultCode: Int): Boolean {
        if (requestCode != REQUEST_DELETE) return false
        val job = deleteJob ?: return true
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            if (resultCode == Activity.RESULT_OK) {
                for (id in job.ids) if (trackExists(trackUri(id)) == false) job.deleted.add(id) else job.failed.add(id)
            } else {
                job.cancelled = true
                job.failed.addAll(job.ids)
            }
            finishDelete(job)
        } else if (resultCode == Activity.RESULT_OK) {
            stepLegacyDelete(job) // retry the same file now that the user approved it
        } else {
            job.cancelled = true
            job.failed.addAll(job.ids.drop(job.index))
            finishDelete(job)
        }
        return true
    }

    private fun finishDelete(job: DeleteJob) {
        deleteJob = null
        val saved = bridge.getSavedCall(job.callId) ?: return
        saved.resolve(
            JSObject()
                .put("deleted", JSArray(job.deleted))
                .put("failed", JSArray(job.failed))
                .put("cancelled", job.cancelled)
                .put("error", job.error)
        )
        bridge.releaseCall(saved)
    }

    companion object { const val REQUEST_DELETE = 7311 }

    @PluginMethod
    fun shareTrack(call: PluginCall) {
        if (!hasAudioPermission()) return call.reject("Allow Music and audio access before sharing audio.")
        val id = call.longArg("trackId") ?: return call.reject("Missing audio track ID.")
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

    /**
     * Cover art for one track: the album's artwork when Android has one, otherwise
     * the picture embedded in the file. Returned as a JPEG data URL so the player
     * can show real covers instead of the title's first letter.
     */
    @PluginMethod
    fun albumArt(call: PluginCall) {
        if (!hasAudioPermission()) return call.reject("Allow Music and audio access to load cover art.")
        val id = call.longArg("trackId") ?: return call.reject("Missing audio track ID.")
        val key = id.toString()
        artCache[key]?.let { cached ->
            call.resolve(JSObject().put("dataUrl", cached).put("key", key))
            return
        }
        io.execute {
            val dataUrl = try {
                val uri = ContentUris.withAppendedId(audioCollection(), id)
                val albumId = queryAlbumId(uri)
                val raw = (if (albumId > 0) readAlbumArt(albumId) else null) ?: readEmbeddedArt(uri)
                raw?.let { encodeArt(it) }
            } catch (_: Exception) {
                null
            }
            if (dataUrl != null) artCache[key] = dataUrl
            call.resolve(
                JSObject()
                    .put("dataUrl", dataUrl ?: org.json.JSONObject.NULL)
                    .put("key", key)
            )
        }
    }

    private fun queryAlbumId(uri: Uri): Long =
        context.contentResolver.query(uri, arrayOf(MediaStore.Audio.Media.ALBUM_ID), null, null, null)?.use { c ->
            if (c.moveToFirst()) c.getLong(0).coerceAtLeast(0L) else 0L
        } ?: 0L

    private fun readAlbumArt(albumId: Long): ByteArray? = try {
        val uri = ContentUris.withAppendedId(Uri.parse("content://media/external/audio/albumart"), albumId)
        context.contentResolver.openInputStream(uri)?.use { it.readBytes() }
    } catch (_: Exception) {
        null
    }

    private fun readEmbeddedArt(uri: Uri): ByteArray? {
        val retriever = MediaMetadataRetriever()
        return try {
            retriever.setDataSource(context, uri)
            retriever.embeddedPicture
        } catch (_: Exception) {
            null
        } finally {
            try { retriever.release() } catch (_: Exception) {}
        }
    }

    /** Decode, shrink to a thumbnail and re-encode so the bridge stays small. */
    private fun encodeArt(raw: ByteArray): String? {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(raw, 0, raw.size, bounds)
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
        var sample = 1
        while (bounds.outWidth / (sample * 2) >= 360 && bounds.outHeight / (sample * 2) >= 360) sample *= 2
        val bitmap = BitmapFactory.decodeByteArray(raw, 0, raw.size, BitmapFactory.Options().apply { inSampleSize = sample })
            ?: return null
        val widest = maxOf(bitmap.width, bitmap.height).coerceAtLeast(1)
        val scaled = if (widest > 360) {
            val ratio = 360f / widest
            Bitmap.createScaledBitmap(
                bitmap,
                (bitmap.width * ratio).toInt().coerceAtLeast(1),
                (bitmap.height * ratio).toInt().coerceAtLeast(1),
                true
            )
        } else {
            bitmap
        }
        val out = ByteArrayOutputStream()
        scaled.compress(Bitmap.CompressFormat.JPEG, 86, out)
        if (scaled !== bitmap) scaled.recycle()
        bitmap.recycle()
        return "data:image/jpeg;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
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
