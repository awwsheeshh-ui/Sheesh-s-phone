package com.awwsheeshh.sheeshsphone.backup

import java.io.File

class BackupProviderException(message: String, cause: Throwable? = null) : Exception(message, cause)

interface BackupStorageProvider {
    val providerId: String
    val displayName: String

    fun isAvailable(): Boolean

    fun listBackups(): List<BackupDescriptor>

    fun saveBackup(manifest: BackupManifest, archiveFile: File): BackupDescriptor

    fun resolveBackupFile(backupId: String, workDir: File): File

    fun deleteBackup(backupId: String, forceDeleteDependents: Boolean = false): Boolean

    fun getDependentBackupIds(backupId: String): List<String> {
        return listBackups()
            .filter {
                it.backupId != backupId &&
                    (it.baseBackupId == backupId || it.parentBackupId == backupId)
            }
            .map { it.backupId }
    }
}
