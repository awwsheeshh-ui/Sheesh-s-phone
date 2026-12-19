package com.awwsheeshh.videopro

import android.content.ContentUris
import android.content.Context
import android.graphics.Bitmap
import android.os.Build
import android.provider.MediaStore
import android.net.Uri
import java.util.Locale

/** One item indexed from the device's local MediaStore video library. */
data class VideoItem(
    val id: Long,
    val uri: Uri,
    val title: String,
    val fileName: String,
    val mimeType: String,
    val durationMs: Long,
    val sizeBytes: Long,
    val relativePath: String,
    val width: Int,
    val height: Int,
    val dateAdded: Long
) {
    val folderName: String
        get() = relativePath.trimEnd('/').substringAfterLast('/').ifBlank { "Internal storage" }
    val extension: String
        get() = fileName.substringAfterLast('.', "").uppercase(Locale.ROOT)
    val resolution: String
        get() = if (width > 0 && height > 0) "${width} × $height" else "Unknown resolution"
}

object VideoLibrary {
    fun scan(context: Context, includeExternalVolumes: Boolean = true): List<VideoItem> {
        val collection = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            MediaStore.Video.Media.getContentUri(if (includeExternalVolumes) MediaStore.VOLUME_EXTERNAL else MediaStore.VOLUME_EXTERNAL_PRIMARY)
        } else {
            MediaStore.Video.Media.EXTERNAL_CONTENT_URI
        }
        val columns = mutableListOf(
            MediaStore.Video.Media._ID,
            MediaStore.Video.Media.TITLE,
            MediaStore.Video.Media.DISPLAY_NAME,
            MediaStore.Video.Media.DURATION,
            MediaStore.Video.Media.SIZE,
            MediaStore.Video.Media.MIME_TYPE,
            MediaStore.Video.Media.DATE_ADDED,
            MediaStore.Video.Media.WIDTH,
            MediaStore.Video.Media.HEIGHT
        )
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) columns += MediaStore.Video.Media.RELATIVE_PATH
        val result = ArrayList<VideoItem>()
        val selection = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) "${MediaStore.MediaColumns.IS_PENDING}=0" else null
        context.contentResolver.query(
            collection,
            columns.toTypedArray(),
            selection,
            null,
            "${MediaStore.Video.Media.DATE_ADDED} DESC"
        )?.use { cursor ->
            val idCol = cursor.getColumnIndexOrThrow(MediaStore.Video.Media._ID)
            val titleCol = cursor.getColumnIndex(MediaStore.Video.Media.TITLE)
            val nameCol = cursor.getColumnIndexOrThrow(MediaStore.Video.Media.DISPLAY_NAME)
            val durationCol = cursor.getColumnIndex(MediaStore.Video.Media.DURATION)
            val sizeCol = cursor.getColumnIndex(MediaStore.Video.Media.SIZE)
            val mimeCol = cursor.getColumnIndex(MediaStore.Video.Media.MIME_TYPE)
            val dateCol = cursor.getColumnIndex(MediaStore.Video.Media.DATE_ADDED)
            val widthCol = cursor.getColumnIndex(MediaStore.Video.Media.WIDTH)
            val heightCol = cursor.getColumnIndex(MediaStore.Video.Media.HEIGHT)
            val pathCol = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) cursor.getColumnIndex(MediaStore.Video.Media.RELATIVE_PATH) else -1
            while (cursor.moveToNext()) {
                val id = cursor.getLong(idCol)
                val name = cursor.getString(nameCol).orEmpty()
                val title = if (titleCol >= 0) cursor.getString(titleCol).orEmpty().ifBlank { name.substringBeforeLast('.', name) } else name.substringBeforeLast('.', name)
                val path = if (pathCol >= 0) cursor.getString(pathCol).orEmpty() else ""
                result += VideoItem(
                    id = id,
                    uri = ContentUris.withAppendedId(collection, id),
                    title = title.ifBlank { "Untitled video" },
                    fileName = name,
                    mimeType = if (mimeCol >= 0) cursor.getString(mimeCol).orEmpty() else "video/*",
                    durationMs = if (durationCol >= 0) cursor.getLong(durationCol).coerceAtLeast(0) else 0,
                    sizeBytes = if (sizeCol >= 0) cursor.getLong(sizeCol).coerceAtLeast(0) else 0,
                    relativePath = path,
                    width = if (widthCol >= 0) cursor.getInt(widthCol).coerceAtLeast(0) else 0,
                    height = if (heightCol >= 0) cursor.getInt(heightCol).coerceAtLeast(0) else 0,
                    dateAdded = if (dateCol >= 0) cursor.getLong(dateCol).coerceAtLeast(0) else 0
                )
            }
        }
        return result
    }

    fun thumbnail(context: Context, item: VideoItem, widthPx: Int = 360, heightPx: Int = 220): Bitmap? = try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            context.contentResolver.loadThumbnail(item.uri, android.util.Size(widthPx, heightPx), null)
        } else {
            @Suppress("DEPRECATION")
            MediaStore.Video.Thumbnails.getThumbnail(
                context.contentResolver,
                item.id,
                MediaStore.Video.Thumbnails.MINI_KIND,
                null
            )
        }
    } catch (_: Exception) {
        null
    }

    fun formatDuration(ms: Long): String {
        val total = (ms / 1000).coerceAtLeast(0)
        val seconds = total % 60
        val minutes = (total / 60) % 60
        val hours = total / 3600
        return if (hours > 0) String.format(Locale.ROOT, "%d:%02d:%02d", hours, minutes, seconds)
        else String.format(Locale.ROOT, "%d:%02d", minutes, seconds)
    }

    fun formatBytes(bytes: Long): String = when {
        bytes >= 1L shl 30 -> String.format(Locale.ROOT, "%.1f GB", bytes / (1L shl 30).toDouble())
        bytes >= 1L shl 20 -> String.format(Locale.ROOT, "%.0f MB", bytes / (1L shl 20).toDouble())
        bytes >= 1L shl 10 -> String.format(Locale.ROOT, "%.0f KB", bytes / (1L shl 10).toDouble())
        else -> "$bytes B"
    }

    fun folderKey(path: String): String = path.trimEnd('/').ifBlank { "Internal storage" }
}
