package com.awwsheeshh.sheeshsphone.backup

import java.io.File
import java.io.InputStream
import java.io.OutputStream

/**
 * Offline-first local backup provider managing `.sheeshbackup` archives in app-private storage,
 * with SAF import/export stream helpers.
 */
class LocalBackupProvider(
    val backupsDir: File,
    private val serializer: BackupSerializer
) : BackupStorageProvider {

    override val providerId: String = "local"
    override val displayName: String = "Local Device Storage"

    init {
        backupsDir.mkdirs()
    }

    override fun isAvailable(): Boolean = backupsDir.exists() || backupsDir.mkdirs()

    override fun listBackups(): List<BackupDescriptor> {
        if (!backupsDir.exists()) return emptyList()
        val files = backupsDir.listFiles { f ->
            f.isFile && f.name.endsWith(BackupFormat.FILE_EXTENSION) && !f.name.endsWith(".tmp")
        } ?: return emptyList()

        return files.mapNotNull { file ->
            runCatching {
                val (manifest, _) = serializer.inspectManifestOnly(file)
                toDescriptor(manifest, file)
            }.getOrNull()
        }.sortedByDescending { it.createdAt }
    }

    override fun saveBackup(manifest: BackupManifest, archiveFile: File): BackupDescriptor {
        backupsDir.mkdirs()
        val targetName = sanitizeFileName(archiveFile.name.ifBlank {
            "sheesh_${manifest.createdAt}_${manifest.backupId.take(8)}${BackupFormat.FILE_EXTENSION}"
        })
        val targetFile = File(backupsDir, targetName)
        if (archiveFile.canonicalFile != targetFile.canonicalFile) {
            val tmp = File(backupsDir, "$targetName.tmp")
            archiveFile.copyTo(tmp, overwrite = true)
            if (targetFile.exists()) targetFile.delete()
            if (!tmp.renameTo(targetFile)) {
                tmp.copyTo(targetFile, overwrite = true)
                tmp.delete()
            }
        }
        return toDescriptor(manifest, targetFile)
    }

    override fun resolveBackupFile(backupId: String, workDir: File): File {
        val found = findFileForBackupId(backupId)
            ?: throw BackupProviderException("Local backup '$backupId' not found.")
        return found
    }

    override fun deleteBackup(backupId: String, forceDeleteDependents: Boolean): Boolean {
        val dependents = getDependentBackupIds(backupId)
        if (dependents.isNotEmpty() && !forceDeleteDependents) {
            throw BackupProviderException(
                "Cannot delete backup '$backupId' while ${dependents.size} incremental backup(s) depend on it (${dependents.joinToString(", ")})."
            )
        }
        if (forceDeleteDependents) {
            dependents.forEach { depId ->
                findFileForBackupId(depId)?.delete()
            }
        }
        val target = findFileForBackupId(backupId) ?: return false
        return target.delete()
    }

    fun exportToStream(backupId: String, outputStream: OutputStream) {
        val file = findFileForBackupId(backupId)
            ?: throw BackupProviderException("Backup '$backupId' not found for export.")
        file.inputStream().use { input ->
            input.copyTo(outputStream)
        }
    }

    fun importFromStream(inputStream: InputStream, suggestedName: String? = null): BackupDescriptor {
        backupsDir.mkdirs()
        val tmp = File(backupsDir, "import_${System.currentTimeMillis()}.tmp")
        try {
            tmp.outputStream().use { out -> inputStream.copyTo(out) }
            val (manifest, _) = serializer.inspectManifestOnly(tmp)
            val safeName = sanitizeFileName(
                suggestedName?.takeIf { it.endsWith(BackupFormat.FILE_EXTENSION) }
                    ?: "imported_${manifest.createdAt}_${manifest.backupId.take(8)}${BackupFormat.FILE_EXTENSION}"
            )
            // Never overwrite an existing backup with the same name/newer timestamp; disambiguate if needed
            var dest = File(backupsDir, safeName)
            if (dest.exists()) {
                val existing = runCatching { serializer.inspectManifestOnly(dest).first }.getOrNull()
                if (existing != null && existing.backupId == manifest.backupId) {
                    tmp.delete()
                    return toDescriptor(existing, dest)
                }
                dest = File(backupsDir, "${safeName.removeSuffix(BackupFormat.FILE_EXTENSION)}_${System.currentTimeMillis()}${BackupFormat.FILE_EXTENSION}")
            }
            if (!tmp.renameTo(dest)) {
                tmp.copyTo(dest, overwrite = true)
                tmp.delete()
            }
            return toDescriptor(manifest, dest)
        } catch (t: Throwable) {
            tmp.delete()
            throw if (t is BackupProviderException) t else BackupProviderException("Imported file is not a valid Sheesh backup: ${t.message}", t)
        }
    }

    fun findFileForBackupId(backupId: String): File? {
        val files = backupsDir.listFiles { f ->
            f.isFile && f.name.endsWith(BackupFormat.FILE_EXTENSION) && !f.name.endsWith(".tmp")
        } ?: return null
        return files.firstOrNull { file ->
            runCatching {
                serializer.inspectManifestOnly(file).first.backupId == backupId
            }.getOrDefault(false)
        }
    }

    private fun toDescriptor(manifest: BackupManifest, file: File): BackupDescriptor {
        val sha = BackupEncryptionManager.sha256Hex(file.readBytes())
        return BackupDescriptor(
            backupId = manifest.backupId,
            providerId = providerId,
            fileName = file.name,
            createdAt = manifest.createdAt,
            appVersion = manifest.appVersion,
            formatVersion = manifest.backupFormat,
            backupType = manifest.backupType,
            baseBackupId = manifest.baseBackupId,
            parentBackupId = manifest.parentBackupId,
            sequenceNumber = manifest.sequenceNumber,
            sizeBytes = file.length(),
            encrypted = manifest.encryption.mode != EncryptionMode.NONE,
            encryptionMode = manifest.encryption.mode,
            description = manifest.description,
            moduleCount = manifest.modules.size,
            recordCount = manifest.totalRecordCount(),
            sha256 = sha,
            remoteId = file.absolutePath
        )
    }

    private fun sanitizeFileName(name: String): String {
        val base = name.replace(Regex("[^a-zA-Z0-9._-]"), "_")
        return if (base.endsWith(BackupFormat.FILE_EXTENSION)) base else "$base${BackupFormat.FILE_EXTENSION}"
    }
}
