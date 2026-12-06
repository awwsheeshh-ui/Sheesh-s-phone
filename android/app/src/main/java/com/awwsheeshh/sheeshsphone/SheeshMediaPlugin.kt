package com.awwsheeshh.sheeshsphone

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.graphics.BitmapFactory
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import android.util.Base64
import android.webkit.MimeTypeMap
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
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.Executors

@CapacitorPlugin(name = "SheeshMedia")
class SheeshMediaPlugin : Plugin() {

    private val db: SheeshDatabaseHelper by lazy { SheeshDatabaseHelper.getInstance(context) }
    private val ioExecutor = Executors.newSingleThreadExecutor()
    private var focusRequest: AudioFocusRequest? = null
    private val legacyFocusListener = AudioManager.OnAudioFocusChangeListener { change ->
        if (change == AudioManager.AUDIOFOCUS_LOSS || change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
            notifyListeners("audioFocusLost", JSObject().put("change", change))
        }
    }

    private fun mediaDir(sub: String): File {
        val dir = File(context.filesDir, "media/$sub")
        if (!dir.exists()) dir.mkdirs()
        return dir
    }

    private fun toCapacitorFileUrl(absPath: String): String {
        val clean = if (absPath.startsWith("/")) absPath else "/$absPath"
        return "${bridge.localUrl}/_capacitor_file_$clean"
    }

    private fun relativeLocation(sub: String, file: File): String = "media/$sub/${file.name}"

    private fun queryNameAndSize(uri: Uri): Pair<String, Long> {
        var name = "media_${System.currentTimeMillis()}"
        var size = 0L
        try {
            context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
                if (c.moveToFirst()) {
                    val nIdx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    val sIdx = c.getColumnIndex(OpenableColumns.SIZE)
                    if (nIdx >= 0 && !c.isNull(nIdx)) name = c.getString(nIdx) ?: name
                    if (sIdx >= 0 && !c.isNull(sIdx)) size = c.getLong(sIdx)
                }
            }
        } catch (_: Exception) {
        }
        return Pair(name, size)
    }

    private fun resolveExtension(origName: String, mime: String, fallbackExt: String): String {
        val fromName = origName.substringAfterLast('.', "").lowercase().replace(Regex("[^a-z0-9]"), "")
        if (fromName.isNotEmpty() && fromName.length <= 6) return fromName
        val fromMime = MimeTypeMap.getSingleton().getExtensionFromMimeType(mime)?.lowercase()
        if (!fromMime.isNullOrEmpty()) return fromMime
        return fallbackExt
    }

    private fun resolveImageMime(origName: String, resolverMime: String?): String {
        if (!resolverMime.isNullOrBlank() && resolverMime.startsWith("image/") && resolverMime != "image/*") {
            return resolverMime
        }
        val ext = origName.substringAfterLast('.', "").lowercase()
        return when (ext) {
            "png" -> "image/png"
            "webp" -> "image/webp"
            "gif" -> "image/gif"
            "heic" -> "image/heic"
            "heif" -> "image/heif"
            "bmp" -> "image/bmp"
            else -> "image/jpeg"
        }
    }

    private fun resolveAudioMime(origName: String, resolverMime: String?): String {
        if (!resolverMime.isNullOrBlank() && resolverMime.startsWith("audio/") && resolverMime != "audio/*") {
            return resolverMime
        }
        val ext = origName.substringAfterLast('.', "").lowercase()
        return when (ext) {
            "mp3" -> "audio/mpeg"
            "m4a", "mp4", "aac" -> "audio/mp4"
            "wav" -> "audio/wav"
            "ogg", "oga" -> "audio/ogg"
            "opus" -> "audio/opus"
            "flac" -> "audio/flac"
            else -> "audio/mpeg"
        }
    }

    private data class CopiedFile(val file: File, val sha256: String)

    private fun copyUriToPrivateFile(uri: Uri, folder: File, origName: String, mime: String, fallbackExt: String): CopiedFile {
        val ext = resolveExtension(origName, mime, fallbackExt)
        val outFile = File(folder, "${System.currentTimeMillis()}_${UUID.randomUUID().toString().take(8)}.$ext")
        val digest = MessageDigest.getInstance("SHA-256")
        val input = context.contentResolver.openInputStream(uri)
            ?: throw IllegalStateException("Cannot open selected file stream.")
        try {
            input.use { src ->
                FileOutputStream(outFile).use { dst ->
                    val buf = ByteArray(65536)
                    while (true) {
                        val read = src.read(buf)
                        if (read <= 0) break
                        dst.write(buf, 0, read)
                        digest.update(buf, 0, read)
                    }
                    dst.flush()
                }
            }
            if (!outFile.exists() || outFile.length() <= 0L) {
                outFile.delete()
                throw IllegalStateException("Selected file is empty.")
            }
            val hex = digest.digest().joinToString("") { "%02x".format(it) }
            return CopiedFile(outFile, hex)
        } catch (e: Exception) {
            try { outFile.delete() } catch (_: Exception) {}
            throw e
        }
    }

    private fun isValidImageFile(file: File): Boolean {
        val opts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(file.absolutePath, opts)
        return opts.outWidth > 0 && opts.outHeight > 0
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
            putExtra(
                Intent.EXTRA_MIME_TYPES,
                arrayOf("image/jpeg", "image/png", "image/webp", "image/gif", "image/heic", "image/heif", "image/bmp", "image/*")
            )
            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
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
        ioExecutor.execute {
            var imported = 0
            var skippedDuplicates = 0
            var failed = 0
            val errors = JSArray()
            val dir = mediaDir("gallery")
            for (uri in uris) {
                try {
                    val (name, _) = queryNameAndSize(uri)
                    val mime = resolveImageMime(name, context.contentResolver.getType(uri))
                    val copied = copyUriToPrivateFile(uri, dir, name, mime, "jpg")
                    val existing = db.findMediaByHash("gallery", copied.sha256)
                    if (existing != null && File(existing.filePath).exists()) {
                        copied.file.delete()
                        skippedDuplicates++
                        continue
                    }
                    if (!isValidImageFile(copied.file)) {
                        copied.file.delete()
                        failed++
                        errors.put("$name: unsupported or corrupted image file")
                        continue
                    }
                    db.insertMediaItem(
                        kind = "gallery",
                        filePath = copied.file.absolutePath,
                        fileName = name,
                        mimeType = mime,
                        fileSize = copied.file.length(),
                        title = name.substringBeforeLast('.').ifEmpty { name },
                        artist = "",
                        duration = 0,
                        caption = name.substringBeforeLast('.').ifEmpty { name },
                        contentHash = copied.sha256
                    )
                    imported++
                } catch (e: Exception) {
                    failed++
                    errors.put(e.message ?: "Could not import selected photo")
                }
            }
            call.resolve(
                JSObject()
                    .put("imported", imported)
                    .put("skippedDuplicates", skippedDuplicates)
                    .put("failed", failed)
                    .put("errors", errors)
            )
        }
    }

    @PluginMethod
    fun listGallery(call: PluginCall) {
        val offset = call.getInt("offset") ?: 0
        val limit = call.getInt("limit") ?: 12
        ioExecutor.execute {
            val total = db.countMedia("gallery")
            val rows = db.listMedia("gallery", offset, limit)
            val items = JSArray()
            for (row in rows) {
                val file = File(row.filePath)
                if (!file.exists() || file.length() <= 0L) continue
                items.put(
                    JSObject()
                        .put("id", row.id)
                        .put("type", "photo")
                        .put("mimeType", row.mimeType)
                        .put("fileName", row.fileName)
                        .put("fileSize", row.fileSize)
                        .put("storedLocation", relativeLocation("gallery", file))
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
    }

    // ---- Music ----
    @PluginMethod
    fun importMusicFiles(call: PluginCall) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "audio/*"
            putExtra(
                Intent.EXTRA_MIME_TYPES,
                arrayOf("audio/mpeg", "audio/mp4", "audio/x-m4a", "audio/wav", "audio/x-wav", "audio/ogg", "audio/opus", "audio/flac", "audio/aac", "audio/*")
            )
            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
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
        ioExecutor.execute {
            var imported = 0
            var skippedDuplicates = 0
            var failed = 0
            val errors = JSArray()
            for (uri in uris) {
                when (val outcome = importAudioUri(uri)) {
                    ImportOutcome.IMPORTED -> imported++
                    ImportOutcome.DUPLICATE -> skippedDuplicates++
                    is ImportOutcome.FAILED -> {
                        failed++
                        errors.put(outcome.reason)
                    }
                }
            }
            call.resolve(
                JSObject()
                    .put("imported", imported)
                    .put("skippedDuplicates", skippedDuplicates)
                    .put("failed", failed)
                    .put("errors", errors)
            )
        }
    }

    @PluginMethod
    fun importMusicFolder(call: PluginCall) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        startActivityForResult(call, intent, "onMusicFolderPicked")
    }

    @ActivityCallback
    private fun onMusicFolderPicked(call: PluginCall, result: ActivityResult) {
        if (result.resultCode != Activity.RESULT_OK || result.data?.data == null) {
            call.resolve(JSObject().put("imported", 0).put("cancelled", true))
            return
        }
        val treeUri = result.data!!.data!!
        ioExecutor.execute {
            val rootDoc = DocumentFile.fromTreeUri(context, treeUri)
            if (rootDoc == null) {
                call.resolve(JSObject().put("imported", 0).put("failed", 1))
                return@execute
            }
            val audioExts = setOf("mp3", "m4a", "wav", "ogg", "opus", "flac", "aac")
            var imported = 0
            var skippedDuplicates = 0
            var failed = 0
            val errors = JSArray()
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
                            when (val outcome = importAudioUri(child.uri, name, mime.ifEmpty { null })) {
                                ImportOutcome.IMPORTED -> imported++
                                ImportOutcome.DUPLICATE -> skippedDuplicates++
                                is ImportOutcome.FAILED -> {
                                    failed++
                                    errors.put(outcome.reason)
                                }
                            }
                        }
                    }
                }
            }
            walk(rootDoc, 0)
            call.resolve(
                JSObject()
                    .put("imported", imported)
                    .put("skippedDuplicates", skippedDuplicates)
                    .put("failed", failed)
                    .put("errors", errors)
            )
        }
    }

    private sealed class ImportOutcome {
        data object IMPORTED : ImportOutcome()
        data object DUPLICATE : ImportOutcome()
        data class FAILED(val reason: String) : ImportOutcome()
    }

    private fun importAudioUri(uri: Uri, fallbackName: String? = null, fallbackMime: String? = null): ImportOutcome {
        var copied: CopiedFile? = null
        return try {
            val (queriedName, _) = queryNameAndSize(uri)
            val name = fallbackName ?: queriedName
            val mime = resolveAudioMime(name, fallbackMime ?: context.contentResolver.getType(uri))
            copied = copyUriToPrivateFile(uri, mediaDir("music"), name, mime, "mp3")
            val existing = db.findMediaByHash("music", copied.sha256)
            if (existing != null && File(existing.filePath).exists()) {
                copied.file.delete()
                return ImportOutcome.DUPLICATE
            }
            val retriever = MediaMetadataRetriever()
            var title = name.substringBeforeLast('.').ifEmpty { name }
            var artist = ""
            var durationSec = 0
            var hasAudio = false
            try {
                retriever.setDataSource(copied.file.absolutePath)
                val metaAudio = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_HAS_AUDIO)
                val metaTitle = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_TITLE)?.trim()
                val metaArtist = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ARTIST)?.trim()
                val metaDurMs = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0L
                hasAudio = metaAudio == "yes" || metaDurMs > 0
                if (!metaTitle.isNullOrEmpty()) title = metaTitle
                if (!metaArtist.isNullOrEmpty()) artist = metaArtist
                if (metaDurMs > 0) durationSec = (metaDurMs / 1000L).toInt()
            } catch (_: Exception) {
            } finally {
                try { retriever.release() } catch (_: Exception) {}
            }
            if (!hasAudio) {
                val ext = copied.file.extension.lowercase()
                if (ext !in setOf("mp3", "m4a", "wav", "ogg", "opus", "flac", "aac") || copied.file.length() < 128L) {
                    copied.file.delete()
                    return ImportOutcome.FAILED("$name: not a valid audio track")
                }
            }
            if (artist.isEmpty() && title.contains(" - ")) {
                val parts = title.split(" - ", limit = 2)
                artist = parts[0].trim()
                title = parts[1].trim().ifEmpty { title }
            }
            db.insertMediaItem(
                kind = "music",
                filePath = copied.file.absolutePath,
                fileName = name,
                mimeType = mime,
                fileSize = copied.file.length(),
                title = title.ifEmpty { "Untitled track" },
                artist = artist,
                duration = durationSec,
                caption = "",
                contentHash = copied.sha256
            )
            ImportOutcome.IMPORTED
        } catch (e: Exception) {
            try { copied?.file?.delete() } catch (_: Exception) {}
            ImportOutcome.FAILED(e.message ?: "Could not import audio file")
        }
    }

    @PluginMethod
    fun listMusic(call: PluginCall) {
        val offset = call.getInt("offset") ?: 0
        val limit = call.getInt("limit") ?: 20
        ioExecutor.execute {
            val total = db.countMedia("music")
            val rows = db.listMedia("music", offset, limit)
            val items = JSArray()
            for (row in rows) {
                val file = File(row.filePath)
                if (!file.exists() || file.length() <= 0L) continue
                items.put(
                    JSObject()
                        .put("id", row.id)
                        .put("title", row.title)
                        .put("artist", row.artist)
                        .put("duration", row.duration)
                        .put("mimeType", row.mimeType)
                        .put("fileName", row.fileName)
                        .put("fileSize", row.fileSize)
                        .put("fileUrl", toCapacitorFileUrl(row.filePath))
                        .put("storedLocation", relativeLocation("music", file))
                        .put("dbStatus", "indexed")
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
    }

    @PluginMethod
    fun readMusicChunk(call: PluginCall) {
        val trackId = call.getLong("trackId") ?: return call.reject("Missing trackId")
        val offset = call.getLong("offset") ?: 0L
        val length = (call.getInt("length") ?: (1024 * 1024)).coerceIn(1024, 4 * 1024 * 1024)
        ioExecutor.execute {
            val row = db.getMediaById(trackId)
            if (row == null) {
                call.resolve(JSObject().put("error", JSObject().put("code", "TRACK_NOT_FOUND").put("message", "Track not found in local library.")))
                return@execute
            }
            val file = File(row.filePath)
            if (!file.exists() || file.length() <= 0L) {
                call.resolve(JSObject().put("error", JSObject().put("code", "TRACK_FILE_MISSING").put("message", "Audio file missing from device storage.")))
                return@execute
            }
            val total = file.length()
            if (offset < 0 || offset >= total) {
                call.resolve(JSObject().put("error", JSObject().put("code", "INVALID_CHUNK_OFFSET").put("message", "Chunk outside track bounds.")))
                return@execute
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
                    .put("storedLocation", relativeLocation("music", file))
                    .put("chunkBase64", Base64.encodeToString(buf, Base64.NO_WRAP))
            )
        }
    }

    @PluginMethod
    fun requestAudioFocus(call: PluginCall) {
        val am = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
        if (am == null) {
            call.resolve(JSObject().put("granted", true))
            return
        }
        val granted = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                .setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                        .build()
                )
                .setOnAudioFocusChangeListener(legacyFocusListener)
                .build()
            focusRequest = req
            am.requestAudioFocus(req) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
        } else {
            @Suppress("DEPRECATION")
            am.requestAudioFocus(legacyFocusListener, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
        }
        call.resolve(JSObject().put("granted", granted))
    }

    @PluginMethod
    fun abandonAudioFocus(call: PluginCall) {
        val am = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
        if (am != null) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                focusRequest?.let { am.abandonAudioFocusRequest(it) }
                focusRequest = null
            } else {
                @Suppress("DEPRECATION")
                am.abandonAudioFocus(legacyFocusListener)
            }
        }
        call.resolve(JSObject().put("ok", true))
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
        ioExecutor.execute {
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
}
