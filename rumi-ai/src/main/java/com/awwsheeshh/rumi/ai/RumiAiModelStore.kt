package com.awwsheeshh.rumi.ai

import android.content.Context
import android.os.StatFs
import android.util.Log
import java.io.File
import java.io.RandomAccessFile
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Downloads and verifies the pinned LiteRT-LM model into **app-private**
 * storage. The 2.59 GB artifact is never bundled in the APK.
 *
 * Rules enforced here:
 *  - `filesDir` (internal, app-private, no permission needed), NOT `cacheDir`:
 *    the OS may evict cache at any time, which would silently invalidate an
 *    initialized engine's mmap.
 *  - excluded from backup/transfer, because `allowBackup="true"` would
 *    otherwise try to copy 2.59 GB into cloud backup.
 *  - resume via HTTP `Range`, so a 2.59 GB download survives a dropped
 *    connection instead of restarting.
 *  - SHA-256 + exact byte length verified against [RumiAiModel] before the
 *    file is ever handed to the engine. A mismatch is fatal and deletes the
 *    file: a corrupt or swapped model must never be loaded.
 *
 * All methods are blocking and must be called from a background thread.
 */
class RumiAiModelStore(private val context: Context) {

    private val cancelled = AtomicBoolean(false)

    @Volatile
    private var activeConnection: HttpURLConnection? = null

    /** Directory holding the model. Created on demand. */
    fun modelDir(): File = File(context.filesDir, "rumi-ai").apply { mkdirs() }

    /** The verified model file, if and only if it is present and complete. */
    fun modelFile(): File = File(modelDir(), RumiAiModel.FILE_NAME)

    private fun partialFile(): File = File(modelDir(), "${RumiAiModel.FILE_NAME}.part")

    /** Where LiteRT-LM may write its own cache (improves second-load time). */
    fun cacheDir(): File = File(modelDir(), "cache").apply { mkdirs() }

    fun isDownloaded(): Boolean {
        val f = modelFile()
        return f.isFile && f.length() == RumiAiModel.SIZE_BYTES
    }

    /**
     * Verifies size and SHA-256 of the stored model.
     *
     * Hashing 2.59 GB takes a few seconds, so this is only called on demand
     * (after a download, and from the acceptance test), never on a hot path.
     */
    fun verify(): VerifyResult {
        val f = modelFile()
        if (!f.isFile) return VerifyResult(false, "missing", 0L, "model file is not present")
        val length = f.length()
        if (length != RumiAiModel.SIZE_BYTES) {
            return VerifyResult(false, "size_mismatch", length, "expected ${RumiAiModel.SIZE_BYTES} bytes, found $length")
        }
        val actual = sha256(f)
        val ok = actual.equals(RumiAiModel.SHA256, ignoreCase = true)
        return VerifyResult(
            ok,
            if (ok) "verified" else "checksum_mismatch",
            length,
            if (ok) "sha256 matches pinned revision ${RumiAiModel.REVISION.take(7)}" else "expected ${RumiAiModel.SHA256}, got $actual",
            actual
        )
    }

    /** Free bytes on the volume that holds [modelDir]. */
    fun availableBytes(): Long = StatFs(modelDir().absolutePath).availableBytes

    /**
     * Downloads the pinned artifact, resuming if a `.part` file exists.
     *
     * @param onProgress receives (bytesOnDisk, totalBytes); totalBytes is the
     *   pinned size, so progress stays correct across resumes.
     * @return the verified model file
     * @throws IllegalStateException on HTTP, storage or incompleteness errors
     * @throws SecurityException if the checksum does not match the pin
     * @throws InterruptedException if cancelled
     */
    fun download(onProgress: (Long, Long) -> Unit): File {
        cancelled.set(false)
        val finalFile = modelFile()
        val part = partialFile()

        if (isDownloaded()) {
            val v = verify()
            if (v.ok) {
                onProgress(RumiAiModel.SIZE_BYTES, RumiAiModel.SIZE_BYTES)
                return finalFile
            }
            // Present but wrong bytes: discard and re-download.
            finalFile.delete()
        }

        part.parentFile?.mkdirs()
        var have = if (part.isFile) part.length() else 0L
        if (have > RumiAiModel.SIZE_BYTES) {
            // Longer than the pinned artifact: not resumable, start clean.
            part.delete()
            have = 0L
        }
        if (have == RumiAiModel.SIZE_BYTES) {
            finalize(part, finalFile, onProgress)
            return finalFile
        }

        val free = availableBytes()
        val needed = RumiAiModel.SIZE_BYTES - have
        if (free < needed + FREE_BYTES_HEADROOM) {
            throw IllegalStateException(
                "Not enough free storage: need ${mb(needed + FREE_BYTES_HEADROOM)} MiB, " +
                    "have ${mb(free)} MiB."
            )
        }

        val connection = (URL(RumiAiModel.DOWNLOAD_URL).openConnection() as HttpURLConnection).apply {
            connectTimeout = CONNECT_TIMEOUT_MS
            readTimeout = READ_TIMEOUT_MS
            instanceFollowRedirects = true
            setRequestProperty("User-Agent", USER_AGENT)
            setRequestProperty("Accept", "*/*")
            if (have > 0L) setRequestProperty("Range", "bytes=$have-")
        }
        activeConnection = connection
        try {
            val status = connection.responseCode
            when {
                // 206: server honoured the Range header, append.
                status == HttpURLConnection.HTTP_PARTIAL && have > 0L -> Unit
                // 200: full body. A resume request answered with 200 means the
                // server ignored Range, so the partial file must be discarded
                // or the result would be corrupt (and caught only by checksum).
                status in 200..299 -> {
                    if (have > 0L) {
                        part.delete()
                        have = 0L
                    }
                }
                // 416: range not satisfiable — treat as restart.
                status == 416 -> {
                    part.delete()
                    have = 0L
                    throw IllegalStateException("Resume rejected (HTTP 416); retry to restart the download.")
                }
                else -> throw IllegalStateException("Model download failed (HTTP $status).")
            }

            val reported = connection.contentLengthLong
            val total = RumiAiModel.SIZE_BYTES
            if (reported in 1 until total && have == 0L) {
                // A redirect to an HTML error page or an LFS pointer file would
                // show up as a suspiciously small body.
                throw IllegalStateException(
                    "Download returned $reported bytes for a $total byte artifact; refusing to continue."
                )
            }

            var written = have
            onProgress(written, total)
            connection.inputStream.buffered(BUFFER).use { input ->
                RandomAccessFile(part, "rw").use { raf ->
                    raf.seek(written)
                    val buffer = ByteArray(BUFFER)
                    var lastReport = written
                    while (true) {
                        if (cancelled.get()) throw InterruptedException("Model download cancelled.")
                        val read = input.read(buffer)
                        if (read < 0) break
                        raf.write(buffer, 0, read)
                        written += read
                        if (written - lastReport >= PROGRESS_STEP || written >= total) {
                            lastReport = written
                            onProgress(written, total)
                        }
                    }
                    raf.fd.sync()
                }
            }
            if (written != total) {
                // Keep the .part file: the next call resumes from here.
                throw IllegalStateException(
                    "Download incomplete: $written of $total bytes. Resume to continue."
                )
            }
            finalize(part, finalFile, onProgress)
            return finalFile
        } catch (e: InterruptedException) {
            throw e
        } catch (e: Exception) {
            Log.w(TAG, "model download failed: ${e.message}")
            throw e
        } finally {
            connection.disconnect()
            activeConnection = null
        }
    }

    /** Checksum-gates the finished download, then atomically renames it. */
    private fun finalize(part: File, finalFile: File, onProgress: (Long, Long) -> Unit) {
        val actual = sha256(part)
        if (!actual.equals(RumiAiModel.SHA256, ignoreCase = true)) {
            part.delete()
            throw SecurityException(
                "Model failed its SHA-256 check and was discarded. " +
                    "Expected ${RumiAiModel.SHA256}, got $actual."
            )
        }
        if (part.length() != RumiAiModel.SIZE_BYTES) {
            part.delete()
            throw SecurityException("Model size mismatch after checksum; discarded.")
        }
        if (finalFile.exists() && !finalFile.delete()) {
            throw IllegalStateException("Could not replace an existing model file.")
        }
        if (!part.renameTo(finalFile)) {
            throw IllegalStateException("Could not finalize the downloaded model.")
        }
        // Backup exclusion is declared in the app's data-extraction rules
        // (res/xml/rumi_ai_backup_rules.xml), not per file at runtime.
        onProgress(RumiAiModel.SIZE_BYTES, RumiAiModel.SIZE_BYTES)
    }

    fun cancel() {
        cancelled.set(true)
        try {
            activeConnection?.disconnect()
        } catch (_: Exception) {
        }
    }

    fun isCancelled(): Boolean = cancelled.get()

    /** Deletes the model and its cache; an initialized engine must be closed first. */
    fun delete(): Boolean {
        val dir = modelDir()
        var ok = true
        dir.listFiles()?.forEach { f ->
            if (f.isDirectory) ok = f.deleteRecursively() && ok else ok = f.delete() && ok
        }
        return ok
    }

    private fun sha256(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        file.inputStream().buffered(BUFFER).use { input ->
            val bytes = ByteArray(BUFFER)
            while (true) {
                if (cancelled.get()) throw InterruptedException("Checksum cancelled.")
                val n = input.read(bytes)
                if (n < 0) break
                digest.update(bytes, 0, n)
            }
        }
        return digest.digest().joinToString("") { "%02x".format(it) }
    }

    private fun mb(bytes: Long): Long = bytes / (1024L * 1024L)

    data class VerifyResult(
        val ok: Boolean,
        val status: String,
        val bytes: Long,
        val detail: String,
        val sha256: String = ""
    )

    companion object {
        private const val TAG = "RumiAiStore"
        private const val BUFFER = 256 * 1024
        private const val PROGRESS_STEP = 8L * 1024L * 1024L
        private const val CONNECT_TIMEOUT_MS = 20_000
        private const val READ_TIMEOUT_MS = 60_000
        private const val FREE_BYTES_HEADROOM = 512L * 1024L * 1024L
        private const val USER_AGENT = "SheeshsPhone-RumiAI/1.0"

        /**
         * Pure helpers, exposed for unit tests that cannot touch Android I/O.
         */
        object Policy {
            fun resumeHeader(bytesHave: Long): String? =
                if (bytesHave > 0L) "bytes=$bytesHave-" else null

            fun isResumeHonoured(status: Int, bytesHave: Long): Boolean =
                if (bytesHave > 0L) status == 206 else status in 200..299

            fun mustDiscardPartial(status: Int, bytesHave: Long): Boolean =
                bytesHave > 0L && status in 200..299 && status != 206

            fun hasHeadroom(freeBytes: Long, bytesRemaining: Long): Boolean =
                freeBytes >= bytesRemaining + FREE_BYTES_HEADROOM

            fun checksumMatches(expected: String, actual: String): Boolean {
                val e = normalize(expected)
                val a = normalize(actual)
                return e.length == 64 && e == a
            }

            fun normalize(value: String): String =
                value.replace(":", "").replace(" ", "").lowercase()

            fun sizeMatches(actual: Long): Boolean = actual == RumiAiModel.SIZE_BYTES

            /** A body far smaller than the pin means we followed an error page. */
            fun isSuspiciouslySmall(reported: Long): Boolean =
                reported in 1 until RumiAiModel.SIZE_BYTES
        }
    }
}
