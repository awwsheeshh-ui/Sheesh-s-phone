package com.awwsheeshh.sheeshsphone

import android.app.Activity
import android.content.Intent
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.provider.OpenableColumns
import android.util.Base64
import androidx.activity.result.ActivityResult
import androidx.documentfile.provider.DocumentFile
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.RandomAccessFile
import java.util.UUID

@CapacitorPlugin(name = "SheeshMedia")
class SheeshMediaPlugin : Plugin() {

    private val db: SheeshDatabaseHelper by lazy { SheeshDatabaseHelper.getInstance(context) }

    private fun mediaDir(sub: String): File {
        val dir = File(context.filesDir, "media/$sub")
        if (!dir.exists()) dir.mkdirs()
        return dir
    }

    private fun toCapacitorFileUrl(absPath: String): String {
        val clean = if (absPath.startsWith("/")) absPath else "/$absPath"
        return "${bridge.localUrl}/_capacitor_file_$clean"
    }

    private fun queryNameAndSize(uri: Uri): Pair<String, Long> {
        var name = "media_${System.currentTimeMillis()}"
        var size = 0L
        context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
            if (c.moveToFirst()) {
                val nIdx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                val sIdx = c.getColumnIndex(OpenableColumns.SIZE)
                if (nIdx >= 0 && !c.isNull(nIdx)) name = c.getString(nIdx)
                if (sIdx >= 0 && !c.isNull(sIdx)) size = c.getLong(sIdx)
            }
        }
        return Pair(name, size)
    }

    private fun copyUriToPrivateFile(uri: Uri, folder: File, fallbackExt: String): File {
        val (origName, _) = queryNameAndSize(uri)
        val ext = origName.substringAfterLast('.', fallbackExt).lowercase().take(8).ifEmpty { fallbackExt }
        val outFile = File(folder, "${System.currentTimeMillis()}_${UUID.randomUUID().toString().take(8)}.$ext")
        context.contentResolver.openInputStream(uri)?.use { input ->
            FileOutputStream(outFile).use { output ->
                input.copyTo(output, 65536)
            }
        } ?: throw IllegalStateException("Cannot read selected file.")
        return outFile
    }

    private fun collectSelectedUris(data: Intent?): List<Uri> {
        val uris = mutableListOf<Uri>()
        if (data == null) return uris
        val clip = data.clipData
        if (clip != null) {
            for (i in 0 until clip.itemCount) {
                clip.getItemAt(i)?.uri?.let { uris.add(it) }
            }
        } else {
            data.data?.let { uris.add(it) }
        }
        return uris
    }

    // ---- Gallery ----
    @PluginMethod
    fun importGalleryPhotos(call: PluginCall) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "image/*"
            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
        }
        startActivityForResult(call, intent, "onGalleryPicked")
    }

    @ActivityCallback
    private fun onGalleryPicked(call: PluginCall, result: ActivityResult) {
        if (result.resultCode != Activity.RESULT_OK) {
            call.resolve(JSObject().put("imported", 0).put("cancelled", true))
            return
        }
        val uris = collectSelectedUris(result.data)
        if (uris.isEmpty()) {
            call.resolve(JSObject().put("imported", 0).put("cancelled", true))
            return
        }
        var imported = 0
        val dir = mediaDir("gallery")
        for (uri in uris) {
            try {
                val (name, _) = queryNameAndSize(uri)
                val mime = context.contentResolver.getType(uri) ?: "image/jpeg"
                val dest = copyUriToPrivateFile(uri, dir, "jpg")
                db.insertMediaItem(
                    kind = "gallery",
                    filePath = dest.absolutePath,
                    fileName = name,
                    mimeType = mime,
                    fileSize = dest.length(),
                    title = name.substringBeforeLast('.'),
                    artist = "",
                    duration = 0,
                    caption = name.substringBeforeLast('.')
                )
                imported++
            } catch (_: Exception) {
            }
        }
        call.resolve(JSObject().put("imported", imported))
    }

    @PluginMethod
    fun listGallery(call: PluginCall) {
        val offset = call.getInt("offset") ?: 0
        val limit = call.getInt("limit") ?: 12
        val total = db.countMedia("gallery")
        val rows = db.listMedia("gallery", offset, limit)
        val items = JSArray()
        for (row in rows) {
            val file = File(row.filePath)
            if (!file.exists()) continue
            items.put(
                JSObject()
                    .put("id", row.id)
                    .put("type", "photo")
                    .put("mimeType", row.mimeType)
                    .put("dataUrl", toCapacitorFileUrl(row.filePath))
                    .put("caption", row.caption)
                    .put("date", row.createdAt)
            )
        }
        val nextOffset: Any = if (offset + rows.size < total) offset + rows.size else JSONObject.NULL
        call.resolve(
            JSObject()
                .put("items", items)
                .put("count", items.length())
                .put("indexedCount", total)
                .put("nextOffset", nextOffset)
                .put("failedCount", 0)
                .put("failedItems", JSArray())
                .put("isAdmin", true)
                .put("channelStatus", "local")
                .put("channelError", JSONObject.NULL)
                .put("standalone", true)
        )
    }

    // ---- Music ----
    @PluginMethod
    fun importMusicFiles(call: PluginCall) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "audio/*"
            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
        }
        startActivityForResult(call, intent, "onMusicFilesPicked")
    }

    @ActivityCallback
    private fun onMusicFilesPicked(call: PluginCall, result: ActivityResult) {
        if (result.resultCode != Activity.RESULT_OK) {
            call.resolve(JSObject().put("imported", 0).put("cancelled", true))
            return
        }
        val uris = collectSelectedUris(result.data)
        if (uris.isEmpty()) {
            call.resolve(JSObject().put("imported", 0).put("cancelled", true))
            return
        }
        var imported = 0
        for (uri in uris) {
            if (importAudioUri(uri)) imported++
        }
        call.resolve(JSObject().put("imported", imported))
    }

    @PluginMethod
    fun importMusicFolder(call: PluginCall) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)
        startActivityForResult(call, intent, "onMusicFolderPicked")
    }

    @ActivityCallback
    private fun onMusicFolderPicked(call: PluginCall, result: ActivityResult) {
        if (result.resultCode != Activity.RESULT_OK || result.data?.data == null) {
            call.resolve(JSObject().put("imported", 0).put("cancelled", true))
            return
        }
        val rootDoc = DocumentFile.fromTreeUri(context, result.data!!.data!!)
        if (rootDoc == null) {
            call.resolve(JSObject().put("imported", 0))
            return
        }
        val audioExts = setOf("mp3", "m4a", "wav", "ogg", "opus", "flac", "aac")
        var imported = 0
        fun walk(doc: DocumentFile, depth: Int) {
            if (depth > 3) return
            for (child in doc.listFiles()) {
                val name = child.name ?: continue
                if (name.startsWith(".")) continue
                if (child.isDirectory) {
                    walk(child, depth + 1)
                } else if (child.isFile) {
                    val mime = child.type ?: ""
                    val ext = name.substringAfterLast('.', "").lowercase()
                    if (mime.startsWith("audio/") || ext in audioExts) {
                        if (importAudioUri(child.uri, name, mime.ifEmpty { "audio/mpeg" })) imported++
                    }
                }
            }
        }
        walk(rootDoc, 0)
        call.resolve(JSObject().put("imported", imported))
    }

    private fun importAudioUri(uri: Uri, fallbackName: String? = null, fallbackMime: String? = null): Boolean {
        return try {
            val (queriedName, _) = queryNameAndSize(uri)
            val name = fallbackName ?: queriedName
            val mime = fallbackMime ?: context.contentResolver.getType(uri) ?: "audio/mpeg"
            val dest = copyUriToPrivateFile(uri, mediaDir("music"), "mp3")
            val retriever = MediaMetadataRetriever()
            var title = name.substringBeforeLast('.')
            var artist = ""
            var durationSec = 0
            try {
                retriever.setDataSource(dest.absolutePath)
                val metaTitle = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_TITLE)?.trim()
                val metaArtist = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ARTIST)?.trim()
                val metaDurMs = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0L
                if (!metaTitle.isNullOrEmpty()) title = metaTitle
                if (!metaArtist.isNullOrEmpty()) artist = metaArtist
                if (metaDurMs > 0) durationSec = (metaDurMs / 1000L).toInt()
            } catch (_: Exception) {
            } finally {
                try { retriever.release() } catch (_: Exception) {}
            }
            if (artist.isEmpty() && title.contains(" - ")) {
                val parts = title.split(" - ", limit = 2)
                artist = parts[0].trim()
                title = parts[1].trim().ifEmpty { title }
            }
            db.insertMediaItem(
                kind = "music",
                filePath = dest.absolutePath,
                fileName = name,
                mimeType = mime,
                fileSize = dest.length(),
                title = title.ifEmpty { "Untitled track" },
                artist = artist,
                duration = durationSec,
                caption = ""
            )
            true
        } catch (_: Exception) {
            false
        }
    }

    @PluginMethod
    fun listMusic(call: PluginCall) {
        val offset = call.getInt("offset") ?: 0
        val limit = call.getInt("limit") ?: 20
        val total = db.countMedia("music")
        val rows = db.listMedia("music", offset, limit)
        val items = JSArray()
        for (row in rows) {
            if (!File(row.filePath).exists()) continue
            items.put(
                JSObject()
                    .put("id", row.id)
                    .put("title", row.title)
                    .put("artist", row.artist)
                    .put("duration", row.duration)
                    .put("mimeType", row.mimeType)
                    .put("fileName", row.fileName)
                    .put("fileSize", row.fileSize)
                    .put("date", row.createdAt)
            )
        }
        val nextOffset: Any = if (offset + rows.size < total) offset + rows.size else JSONObject.NULL
        call.resolve(
            JSObject()
                .put("items", items)
                .put("count", items.length())
                .put("indexedCount", total)
                .put("nextOffset", nextOffset)
                .put("storage", JSObject().put("status", "local").put("isAdmin", true).put("error", JSONObject.NULL))
                .put("standalone", true)
                .put(
                    "diagnostic",
                    JSObject()
                        .put("code", "MUSIC_LOCAL_READY")
                        .put("stage", "local_library")
                        .put("indexedTracks", total)
                        .put("storageStatus", "local")
                        .put("storageAdmin", true)
                        .put("storageError", JSONObject.NULL)
                )
        )
    }

    @PluginMethod
    fun readMusicChunk(call: PluginCall) {
        val trackId = call.getLong("trackId") ?: return call.reject("Missing trackId")
        val offset = call.getLong("offset") ?: 0L
        val length = (call.getInt("length") ?: (1024 * 1024)).coerceIn(1024, 2 * 1024 * 1024)
        val row = db.getMediaById(trackId)
        if (row == null) {
            call.resolve(JSObject().put("error", JSObject().put("code", "TRACK_NOT_FOUND").put("message", "Track not found in local library.")))
            return
        }
        val file = File(row.filePath)
        if (!file.exists()) {
            call.resolve(JSObject().put("error", JSObject().put("code", "TRACK_FILE_MISSING").put("message", "Audio file missing from device storage.")))
            return
        }
        val total = file.length()
        if (offset < 0 || offset >= total) {
            call.resolve(JSObject().put("error", JSObject().put("code", "INVALID_CHUNK_OFFSET").put("message", "Chunk outside track bounds.")))
            return
        }
        val toRead = minOf(length.toLong(), total - offset).toInt()
        val buf = ByteArray(toRead)
        RandomAccessFile(file, "r").use { raf ->
            raf.seek(offset)
            raf.readFully(buf)
        }
        val nextOffset: Any = if (offset + toRead < total) offset + toRead else JSONObject.NULL
        call.resolve(
            JSObject()
                .put("ok", true)
                .put("trackId", trackId)
                .put("totalBytes", total)
                .put("offset", offset)
                .put("nextOffset", nextOffset)
                .put("mimeType", row.mimeType)
                .put("chunkBase64", Base64.encodeToString(buf, Base64.NO_WRAP))
        )
    }

    // ---- Journal Media & Delete ----
    @PluginMethod
    fun saveJournalMedia(call: PluginCall) {
        val dataUrl = call.getString("dataUrl") ?: return call.reject("Missing dataUrl")
        val comma = dataUrl.indexOf(',')
        if (comma < 0) return call.reject("Invalid dataUrl")
        val header = dataUrl.substring(0, comma)
        val mime = header.removePrefix("data:").substringBefore(';').ifEmpty { "image/jpeg" }
        val bytes = Base64.decode(dataUrl.substring(comma + 1), Base64.DEFAULT)
        val ext = when {
            mime.contains("png") -> "png"
            mime.contains("webp") -> "webp"
            else -> "jpg"
        }
        val outFile = File(mediaDir("journal"), "${System.currentTimeMillis()}_${UUID.randomUUID().toString().take(8)}.$ext")
        FileOutputStream(outFile).use { it.write(bytes) }
        val id = db.insertJournalMedia(outFile.absolutePath, mime, outFile.length())
        call.resolve(JSObject().put("id", id).put("mimeType", mime).put("size", outFile.length()))
    }

    @PluginMethod
    fun getJournalMedia(call: PluginCall) {
        val ids = call.getArray("ids") ?: JSArray()
        val items = JSArray()
        for (i in 0 until ids.length()) {
            val id = ids.optLong(i, -1L)
            if (id <= 0) continue
            val pair = db.getJournalMedia(id) ?: continue
            val file = File(pair.first)
            if (!file.exists()) continue
            items.put(
                JSObject()
                    .put("id", id)
                    .put("dataUrl", toCapacitorFileUrl(pair.first))
            )
        }
        call.resolve(JSObject().put("items", items))
    }

    @PluginMethod
    fun deleteMedia(call: PluginCall) {
        val kind = call.getString("kind") ?: "gallery"
        val ids = call.getArray("ids") ?: JSArray()
        val deleted = JSArray()
        val failed = JSArray()
        for (i in 0 until ids.length()) {
            val id = ids.optLong(i, -1L)
            if (id <= 0) continue
            val path = if (kind == "journal_media") db.deleteJournalMedia(id) else db.deleteMediaById(id)
            if (path != null) {
                try { File(path).delete() } catch (_: Exception) {}
                deleted.put(id)
            } else {
                failed.put(id)
            }
        }
        call.resolve(JSObject().put("ok", true).put("deleted", deleted).put("failed", failed))
    }
}
