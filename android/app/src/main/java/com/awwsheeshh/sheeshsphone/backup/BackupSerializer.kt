package com.awwsheeshh.sheeshsphone.backup

import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.security.MessageDigest
import java.util.zip.ZipEntry
import java.util.zip.ZipFile
import java.util.zip.ZipOutputStream
import javax.crypto.SecretKey

class BackupSerializationException(message: String, cause: Throwable? = null) : Exception(message, cause)

/**
 * Reads and writes deterministic, checksummed, optionally encrypted `.sheeshbackup` ZIP archives.
 */
class BackupSerializer(
    private val encryptionManager: BackupEncryptionManager
) {
    data class ArchiveWriteRequest(
        val destinationFile: File,
        val manifestWithoutPayloadHash: BackupManifest,
        val modulePayloads: Map<String, BackupModulePayload>,
        val encryptionKey: SecretKey?
    )

    data class ReadArchiveResult(
        val manifest: BackupManifest,
        val checksumMap: Map<String, String>,
        val encryptedPayloads: Map<String, ByteArray>,
        val decryptedPayloads: Map<String, BackupModulePayload>,
        val extractedFilesDir: File
    )

    fun writeArchive(request: ArchiveWriteRequest): BackupManifest {
        val tempFile = File(request.destinationFile.parentFile, "${request.destinationFile.name}.tmp")
        request.destinationFile.parentFile?.mkdirs()

        val checksums = sortedMapOf<String, String>()
        val finalModules = linkedMapOf<String, BackupModuleManifestEntry>()
        val finalFiles = mutableListOf<BackupFileEntry>()
        val encrypted = request.encryptionKey != null
        val backupId = request.manifestWithoutPayloadHash.backupId

        try {
            // Prepare encrypted/plaintext module bytes & attachment hashes before writing manifest
            val moduleBytesMap = linkedMapOf<String, ByteArray>()
            val attachmentEntries = mutableListOf<Pair<BackupFileEntry, ByteArray>>()

            request.manifestWithoutPayloadHash.modules.toSortedMap().forEach { (moduleId, baseEntry) ->
                if (baseEntry.incrementalState == "unchanged") {
                    finalModules[moduleId] = baseEntry
                    return@forEach
                }

                val payload = request.modulePayloads[moduleId]
                    ?: throw BackupSerializationException("Missing payload for module '$moduleId'")
                val plainJsonBytes = payload.dataJson.toByteArray(Charsets.UTF_8)
                val plainSha = BackupEncryptionManager.sha256Hex(plainJsonBytes)
                val ext = if (encrypted) "enc" else "json"
                val entryPath = "modules/$moduleId.$ext"

                val storedBytes = if (encrypted && request.encryptionKey != null) {
                    encryptionManager.encryptBytes(
                        plaintext = plainJsonBytes,
                        key = request.encryptionKey,
                        aad = "module:$backupId:$moduleId:${payload.schemaVersion}".toByteArray(Charsets.UTF_8)
                    )
                } else {
                    plainJsonBytes
                }

                val storedSha = BackupEncryptionManager.sha256Hex(storedBytes)
                checksums[entryPath] = storedSha
                moduleBytesMap[entryPath] = storedBytes

                finalModules[moduleId] = baseEntry.copy(
                    payloadFile = entryPath,
                    payloadSha256 = plainSha,
                    payloadSizeBytes = plainJsonBytes.size.toLong(),
                    recordCount = payload.recordCount
                )

                payload.attachments.sortedBy { it.relativePath }.forEach { att ->
                    val normalizedRel = normalizeRelativePath(att.relativePath)
                    val zipPath = if (encrypted) "files/$normalizedRel.enc" else "files/$normalizedRel"
                    val rawBytes = att.sourceFile.readBytes()
                    val plainFileSha = BackupEncryptionManager.sha256Hex(rawBytes)
                    val storedFileBytes = if (encrypted && request.encryptionKey != null) {
                        encryptionManager.encryptBytes(
                            plaintext = rawBytes,
                            key = request.encryptionKey,
                            aad = "file:$backupId:$normalizedRel".toByteArray(Charsets.UTF_8)
                        )
                    } else {
                        rawBytes
                    }
                    checksums[zipPath] = BackupEncryptionManager.sha256Hex(storedFileBytes)
                    val fileEntry = BackupFileEntry(
                        relativePath = normalizedRel,
                        moduleId = moduleId,
                        sizeBytes = rawBytes.size.toLong(),
                        sha256 = plainFileSha,
                        mimeType = att.mimeType,
                        encrypted = encrypted
                    )
                    finalFiles.add(fileEntry)
                    attachmentEntries.add(fileEntry to storedFileBytes)
                }
            }

            val checksumText = buildString {
                checksums.forEach { (path, hash) -> append(hash).append("  ").append(path).append('\n') }
            }
            val payloadAggregateSha = BackupEncryptionManager.sha256Hex(checksumText)

            val finalManifest = request.manifestWithoutPayloadHash.copy(
                modules = finalModules,
                files = finalFiles.sortedBy { it.relativePath },
                payloadSha256 = payloadAggregateSha
            )

            ZipOutputStream(BufferedOutputStream(FileOutputStream(tempFile))).use { zos ->
                writeZipEntry(zos, "manifest.json", finalManifest.toPrettyJsonString().toByteArray(Charsets.UTF_8))
                writeZipEntry(zos, "checksums.sha256", checksumText.toByteArray(Charsets.UTF_8))
                moduleBytesMap.toSortedMap().forEach { (path, bytes) ->
                    writeZipEntry(zos, path, bytes)
                }
                attachmentEntries.sortedBy { it.first.relativePath }.forEach { (entry, bytes) ->
                    val zipPath = if (entry.encrypted) "files/${entry.relativePath}.enc" else "files/${entry.relativePath}"
                    writeZipEntry(zos, zipPath, bytes)
                }
            }

            if (request.destinationFile.exists()) {
                request.destinationFile.delete()
            }
            if (!tempFile.renameTo(request.destinationFile)) {
                tempFile.copyTo(request.destinationFile, overwrite = true)
                tempFile.delete()
            }
            return finalManifest
        } catch (t: Throwable) {
            tempFile.delete()
            throw if (t is BackupSerializationException) t else BackupSerializationException("Failed to write backup archive: ${t.message}", t)
        }
    }

    fun inspectManifestOnly(archiveFile: File): Pair<BackupManifest, Map<String, String>> {
        if (!archiveFile.exists() || !archiveFile.isFile || archiveFile.length() == 0L) {
            throw BackupSerializationException("Backup archive does not exist or is empty.")
        }
        try {
            ZipFile(archiveFile).use { zip ->
                val manifestEntry = zip.getEntry("manifest.json")
                    ?: throw BackupSerializationException("Archive is missing manifest.json")
                val manifestRaw = zip.getInputStream(manifestEntry).use { it.readBytes().toString(Charsets.UTF_8) }
                val manifest = BackupManifest.fromJsonString(manifestRaw)

                val checksums = linkedMapOf<String, String>()
                val checksumEntry = zip.getEntry("checksums.sha256")
                if (checksumEntry != null) {
                    val raw = zip.getInputStream(checksumEntry).use { it.readBytes().toString(Charsets.UTF_8) }
                    raw.lineSequence().filter { it.isNotBlank() }.forEach { line ->
                        val parts = line.trim().split(Regex("\\s+"), limit = 2)
                        if (parts.size == 2) checksums[parts[1]] = parts[0]
                    }
                }
                return manifest to checksums
            }
        } catch (e: BackupSerializationException) {
            throw e
        } catch (e: Throwable) {
            throw BackupSerializationException("Backup archive is unreadable or corrupted: ${e.message}", e)
        }
    }

    fun readAndDecryptArchive(
        archiveFile: File,
        password: String?,
        extractDir: File
    ): ReadArchiveResult {
        val (manifest, checksums) = inspectManifestOnly(archiveFile)
        val key = encryptionManager.openDecryptionSession(
            backupId = manifest.backupId,
            metadata = manifest.encryption,
            password = password
        )

        extractDir.mkdirs()
        val encryptedPayloads = linkedMapOf<String, ByteArray>()
        val decryptedPayloads = linkedMapOf<String, BackupModulePayload>()

        ZipFile(archiveFile).use { zip ->
            // Verify every listed entry checksum first
            checksums.forEach { (entryPath, expectedHash) ->
                val entry = zip.getEntry(entryPath)
                    ?: throw BackupSerializationException("Archive integrity check failed: missing entry '$entryPath'")
                // ZIP entries may be large videos. Verify their stored bytes without
                // allocating an array proportional to the entry size.
                val digest = MessageDigest.getInstance("SHA-256")
                zip.getInputStream(entry).use { input ->
                    val buffer = ByteArray(DEFAULT_BUFFER_SIZE)
                    while (true) {
                        val n = input.read(buffer)
                        if (n < 0) break
                        if (n > 0) digest.update(buffer, 0, n)
                    }
                }
                val actualHash = digest.digest().joinToString("") { "%02x".format(it) }
                if (!actualHash.equals(expectedHash, ignoreCase = true)) {
                    throw BackupSerializationException("Checksum mismatch for '$entryPath' (archive may be corrupted or modified).")
                }
            }

            // Read & decrypt included modules
            manifest.modules.values.forEach { modEntry ->
                if (modEntry.incrementalState == "unchanged") return@forEach
                val zipEntry = zip.getEntry(modEntry.payloadFile)
                    ?: throw BackupSerializationException("Missing payload entry '${modEntry.payloadFile}' for module '${modEntry.moduleId}'")
                val storedBytes = zip.getInputStream(zipEntry).use { it.readBytes() }
                encryptedPayloads[modEntry.moduleId] = storedBytes

                val plainBytes = if (manifest.encryption.mode != EncryptionMode.NONE && key != null) {
                    encryptionManager.decryptBytes(
                        ciphertext = storedBytes,
                        key = key,
                        aad = "module:${manifest.backupId}:${modEntry.moduleId}:${modEntry.schemaVersion}".toByteArray(Charsets.UTF_8)
                    )
                } else {
                    storedBytes
                }

                val plainSha = BackupEncryptionManager.sha256Hex(plainBytes)
                if (modEntry.payloadSha256.isNotEmpty() && !plainSha.equals(modEntry.payloadSha256, ignoreCase = true)) {
                    throw BackupSerializationException("Decrypted payload checksum mismatch for module '${modEntry.moduleId}'")
                }

                decryptedPayloads[modEntry.moduleId] = BackupModulePayload(
                    moduleId = modEntry.moduleId,
                    moduleVersion = modEntry.moduleVersion,
                    schemaVersion = modEntry.schemaVersion,
                    dataJson = String(plainBytes, Charsets.UTF_8),
                    recordCount = modEntry.recordCount
                )
            }

            // Extract attachments safely
            manifest.files.forEach { fileEntry ->
                val normalized = normalizeRelativePath(fileEntry.relativePath)
                val zipPath = if (fileEntry.encrypted) "files/$normalized.enc" else "files/$normalized"
                val zipEntry = zip.getEntry(zipPath)
                    ?: throw BackupSerializationException("Missing attachment '$zipPath' in backup archive.")
                val storedBytes = zip.getInputStream(zipEntry).use { it.readBytes() }

                val plainBytes = if (fileEntry.encrypted && key != null) {
                    encryptionManager.decryptBytes(
                        ciphertext = storedBytes,
                        key = key,
                        aad = "file:${manifest.backupId}:$normalized".toByteArray(Charsets.UTF_8)
                    )
                } else {
                    storedBytes
                }

                val actualSha = BackupEncryptionManager.sha256Hex(plainBytes)
                if (fileEntry.sha256.isNotEmpty() && !actualSha.equals(fileEntry.sha256, ignoreCase = true)) {
                    throw BackupSerializationException("Attachment checksum mismatch for '$normalized'")
                }

                val targetFile = File(extractDir, normalized).canonicalFile
                val canonicalRoot = extractDir.canonicalFile
                if (!targetFile.path.startsWith(canonicalRoot.path + File.separator)) {
                    throw BackupSerializationException("Blocked unsafe path in backup archive: '$normalized'")
                }
                targetFile.parentFile?.mkdirs()
                targetFile.writeBytes(plainBytes)
            }
        }

        return ReadArchiveResult(
            manifest = manifest,
            checksumMap = checksums,
            encryptedPayloads = encryptedPayloads,
            decryptedPayloads = decryptedPayloads,
            extractedFilesDir = extractDir
        )
    }

    private fun writeZipEntry(zos: ZipOutputStream, name: String, data: ByteArray) {
        val entry = ZipEntry(name).apply {
            time = 0L // deterministic archive timestamp for zip entries
        }
        zos.putNextEntry(entry)
        zos.write(data)
        zos.closeEntry()
    }

    private fun normalizeRelativePath(path: String): String {
        val clean = path.replace('\\', '/').trimStart('/')
        require(!clean.contains("..")) { "Invalid relative path '$path'" }
        require(clean.isNotBlank()) { "Relative path must not be blank" }
        return clean
    }
}
