package com.awwsheeshh.sheeshsphone

import android.content.ContentValues
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.pdf.PdfDocument
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.ParcelFileDescriptor
import android.provider.MediaStore
import android.util.Base64
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.util.concurrent.Executors
import kotlin.math.max
import kotlin.math.min

/**
 * Local file output and PDF compression for Toolbox.
 *
 * PDF compression intentionally rasterizes each page to a JPEG-backed page.
 * This is predictable and offline, but text/vector content is no longer selectable.
 */
@CapacitorPlugin(name = "Toolbox")
class ToolboxPlugin : Plugin() {
    private val executor = Executors.newSingleThreadExecutor()

    @PluginMethod
    fun saveFile(call: PluginCall) {
        val encoded = call.getString("base64") ?: return call.reject("Missing file data.")
        val name = safeName(call.getString("fileName") ?: "toolbox-output")
        val mime = call.getString("mimeType") ?: "application/octet-stream"
        executor.execute {
            try {
                val bytes = Base64.decode(encoded, Base64.DEFAULT)
                if (bytes.isEmpty()) throw IllegalArgumentException("The output file is empty.")
                val uri = saveToDownloads(bytes, name, mime)
                call.resolve(fileResult(uri, name, bytes.size.toLong()))
            } catch (error: Exception) {
                call.reject(error.message ?: "Could not save the file.")
            }
        }
    }

    @PluginMethod
    fun compressPdf(call: PluginCall) {
        val encoded = call.getString("base64") ?: return call.reject("Choose a PDF first.")
        val sourceName = safeName(call.getString("fileName") ?: "document.pdf")
        val quality = when (call.getString("quality") ?: "balanced") {
            "small" -> 52
            "best" -> 84
            else -> 68
        }
        executor.execute {
            val input = File(context.cacheDir, "toolbox-pdf-in-${System.nanoTime()}.pdf")
            val output = File(context.cacheDir, "toolbox-pdf-out-${System.nanoTime()}.pdf")
            try {
                val bytes = Base64.decode(encoded, Base64.DEFAULT)
                if (bytes.isEmpty()) throw IllegalArgumentException("The selected PDF is empty.")
                if (bytes.size > 100 * 1024 * 1024) throw IllegalArgumentException("PDFs larger than 100 MB are not supported.")
                FileOutputStream(input).use { it.write(bytes) }

                val descriptor = ParcelFileDescriptor.open(input, ParcelFileDescriptor.MODE_READ_ONLY)
                descriptor.use { pfd ->
                    PdfRenderer(pfd).use { renderer ->
                        if (renderer.pageCount == 0) throw IllegalArgumentException("This PDF has no pages.")
                        val document = PdfDocument()
                        try {
                            for (index in 0 until renderer.pageCount) {
                                val page = renderer.openPage(index)
                                try {
                                    val scale = min(2.5f, 1800f / max(page.width, page.height).toFloat())
                                    val bitmap = Bitmap.createBitmap(
                                        max(1, (page.width * scale).toInt()),
                                        max(1, (page.height * scale).toInt()),
                                        Bitmap.Config.ARGB_8888
                                    )
                                    try {
                                        val transform = Matrix().apply { setScale(scale, scale) }
                                        page.render(bitmap, null, transform, PdfRenderer.Page.RENDER_MODE_FOR_PRINT)
                                        val jpeg = ByteArrayOutputStream()
                                        bitmap.compress(Bitmap.CompressFormat.JPEG, quality, jpeg)
                                        val compressed = BitmapFactory.decodeByteArray(jpeg.toByteArray(), 0, jpeg.size())
                                            ?: throw IllegalStateException("Could not encode PDF page ${index + 1}.")
                                        try {
                                            val info = PdfDocument.PageInfo.Builder(page.width, page.height, index + 1).create()
                                            val outputPage = document.startPage(info)
                                            outputPage.canvas.drawBitmap(
                                                compressed,
                                                null,
                                                RectF(0f, 0f, page.width.toFloat(), page.height.toFloat()),
                                                Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG)
                                            )
                                            document.finishPage(outputPage)
                                        } finally {
                                            compressed.recycle()
                                        }
                                    } finally {
                                        bitmap.recycle()
                                    }
                                } finally {
                                    page.close()
                                }
                            }
                            FileOutputStream(output).use { document.writeTo(it) }
                        } finally {
                            document.close()
                        }
                    }
                }
                if (!output.exists() || output.length() == 0L) throw IllegalStateException("PDF compression produced no output.")
                val outputName = sourceName.substringBeforeLast('.', sourceName) + "-compressed.pdf"
                val resultUri = saveToDownloads(output.readBytes(), outputName, "application/pdf")
                call.resolve(
                    fileResult(resultUri, outputName, output.length())
                        .put("originalBytes", input.length())
                        .put("pages", runCatching {
                            ParcelFileDescriptor.open(output, ParcelFileDescriptor.MODE_READ_ONLY).use { PdfRenderer(it).use { pdf -> pdf.pageCount } }
                        }.getOrDefault(0))
                )
            } catch (error: OutOfMemoryError) {
                call.reject("This PDF is too large to process on this device. Try a smaller file.")
            } catch (error: Exception) {
                call.reject(error.message ?: "Could not compress this PDF. It may be encrypted or damaged.")
            } finally {
                input.delete()
                output.delete()
            }
        }
    }

    private fun saveToDownloads(bytes: ByteArray, name: String, mime: String): Uri {
        val resolver = context.contentResolver
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val values = ContentValues().apply {
                put(MediaStore.MediaColumns.DISPLAY_NAME, name)
                put(MediaStore.MediaColumns.MIME_TYPE, mime)
                put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Toolbox")
                put(MediaStore.MediaColumns.IS_PENDING, 1)
            }
            val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                ?: throw IllegalStateException("Could not create the output file in Downloads.")
            try {
                resolver.openOutputStream(uri)?.use { it.write(bytes) }
                    ?: throw IllegalStateException("Could not write the output file.")
                values.clear()
                values.put(MediaStore.MediaColumns.IS_PENDING, 0)
                resolver.update(uri, values, null, null)
                return uri
            } catch (error: Exception) {
                resolver.delete(uri, null, null)
                throw error
            }
        }
        val directory = File(context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), "Toolbox")
        if (!directory.exists() && !directory.mkdirs()) throw IllegalStateException("Could not create the output folder.")
        val file = File(directory, name)
        FileOutputStream(file).use { it.write(bytes) }
        return Uri.fromFile(file)
    }

    private fun fileResult(uri: Uri, name: String, size: Long): JSObject {
        val folder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            File(Environment.getExternalStorageDirectory(), "Download/Toolbox")
        } else {
            File(context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), "Toolbox")
        }
        val exactPath = File(folder, name).absolutePath
        return JSObject()
            .put("saved", true)
            .put("uri", uri.toString())
            .put("fileName", name)
            .put("bytes", size)
            .put("folder", folder.absolutePath)
            .put("path", exactPath)
    }

    private fun safeName(value: String): String {
        val clean = value.substringAfterLast('/').substringAfterLast('\\')
            .replace(Regex("[^A-Za-z0-9._-]"), "_")
            .trim('.', '_')
        return clean.take(100).ifBlank { "toolbox-output" }
    }
}
