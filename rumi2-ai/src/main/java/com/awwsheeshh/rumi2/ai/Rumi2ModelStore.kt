package com.awwsheeshh.rumi2.ai

import android.content.Context
import android.os.StatFs
import java.io.BufferedInputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Manages Rumi 2.0's app-private model directory (`filesDir/rumi2-models/`).
 * Enforces mandatory byte-size and SHA-256 integrity checks before any model is accepted.
 */
class Rumi2ModelStore(context: Context) {
    private val appContext = context.applicationContext
    val modelsDir: File = File(appContext.filesDir, Rumi2ModelCatalog.STORAGE_DIR_NAME)

    fun modelFile(profile: Rumi2ModelProfile): File = File(modelsDir, profile.fileName)
    fun partialFile(profile: Rumi2ModelProfile): File = File(modelsDir, "${profile.fileName}.part")

    fun isInstalled(profile: Rumi2ModelProfile): Boolean {
        val f = modelFile(profile)
        return f.exists() && f.isFile && f.length() == profile.sizeBytes && profile.fileName.endsWith(".litertlm")
    }

    fun freeStorageMb(): Long = runCatching {
        modelsDir.mkdirs()
        val stat = StatFs(modelsDir.absolutePath)
        stat.availableBytes / (1024L * 1024L)
    }.getOrDefault(0L)

    fun deleteModel(profile: Rumi2ModelProfile): Boolean {
        val a = runCatching { partialFile(profile).delete() }.getOrDefault(false)
        val b = runCatching { modelFile(profile).delete() }.getOrDefault(false)
        return a || b
    }

    fun verifyIntegrity(file: File, profile: Rumi2ModelProfile): Result<Unit> {
        if (!Rumi2ModelCatalog.hasValidPin(profile)) {
            return Result.failure(IllegalStateException("Model profile ${profile.id} has no valid SHA-256 pin"))
        }
        if (!file.exists() || !file.isFile) {
            return Result.failure(IllegalStateException("Model file missing"))
        }
        if (file.length() != profile.sizeBytes) {
            return Result.failure(IllegalStateException("Incomplete or corrupted file: expected ${profile.sizeBytes} bytes, got ${file.length()}"))
        }
        val digest = MessageDigest.getInstance("SHA-256")
        BufferedInputStream(FileInputStream(file), 64 * 1024).use { input ->
            val buf = ByteArray(64 * 1024)
            while (true) {
                val n = input.read(buf)
                if (n <= 0) break
                digest.update(buf, 0, n)
            }
        }
        val hex = digest.digest().joinToString("") { "%02x".format(it) }
        if (!hex.equals(profile.sha256, ignoreCase = true)) {
            return Result.failure(IllegalStateException("SHA-256 mismatch: expected ${profile.sha256}, got $hex"))
        }
        return Result.success(Unit)
    }

    fun download(
        profile: Rumi2ModelProfile,
        cancelled: AtomicBoolean,
        onProgress: (downloadedBytes: Long, totalBytes: Long) -> Unit
    ): Result<File> {
        if (!Rumi2ModelCatalog.hasValidPin(profile)) {
            return Result.failure(IllegalStateException("Refusing unpinned model ${profile.id}"))
        }
        modelsDir.mkdirs()
        val finalFile = modelFile(profile)
        if (finalFile.exists()) {
            val check = verifyIntegrity(finalFile, profile)
            if (check.isSuccess) return Result.success(finalFile)
            finalFile.delete()
        }

        val part = partialFile(profile)
        if (part.exists() && part.length() > profile.sizeBytes) {
            part.delete()
        }
        var existingBytes = if (part.exists()) part.length() else 0L
        var conn: HttpURLConnection? = null
        return try {
            val url = URL(profile.downloadUrl)
            conn = (url.openConnection() as HttpURLConnection).apply {
                connectTimeout = 20_000
                readTimeout = 30_000
                instanceFollowRedirects = true
                if (existingBytes > 0L) {
                    setRequestProperty("Range", "bytes=$existingBytes-")
                }
            }
            val code = conn.responseCode
            val append = code == HttpURLConnection.HTTP_PARTIAL
            if (!append) existingBytes = 0L
            if (code != HttpURLConnection.HTTP_OK && code != HttpURLConnection.HTTP_PARTIAL) {
                return Result.failure(IllegalStateException("HTTP $code downloading ${profile.fileName}"))
            }
            val total = profile.sizeBytes
            conn.inputStream.use { input ->
                FileOutputStream(part, append).use { out ->
                    val buf = ByteArray(64 * 1024)
                    var downloaded = existingBytes
                    var lastReport = 0L
                    while (!cancelled.get()) {
                        val n = input.read(buf)
                        if (n < 0) break
                        if (n > 0) {
                            out.write(buf, 0, n)
                            downloaded += n
                            val now = System.currentTimeMillis()
                            if (now - lastReport >= 250L) {
                                lastReport = now
                                onProgress(downloaded, total)
                            }
                        }
                    }
                    onProgress(downloaded, total)
                }
            }
            if (cancelled.get()) {
                return Result.failure(IllegalStateException("Download cancelled (partial file kept for resume)"))
            }
            val check = verifyIntegrity(part, profile)
            if (check.isFailure) {
                part.delete()
                return Result.failure(check.exceptionOrNull() ?: IllegalStateException("Integrity check failed"))
            }
            if (finalFile.exists()) finalFile.delete()
            if (!part.renameTo(finalFile)) {
                return Result.failure(IllegalStateException("Could not move verified model into place"))
            }
            Result.success(finalFile)
        } catch (t: Throwable) {
            Result.failure(t)
        } finally {
            conn?.disconnect()
        }
    }
}
