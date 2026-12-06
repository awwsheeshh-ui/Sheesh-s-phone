package com.awwsheeshh.sheeshsphone.backup

import java.io.File

object BackupFormat {
    const val CURRENT_FORMAT_VERSION = 1
    const val MIN_SUPPORTED_FORMAT_VERSION = 1
    const val MAX_SUPPORTED_FORMAT_VERSION = 1
    const val APP_ID = "com.awwsheeshh.sheeshsphone"
    const val FILE_EXTENSION = ".sheeshbackup"
    const val MIME_TYPE = "application/octet-stream"
    const val MAX_INCREMENTAL_CHAIN_DEPTH = 7
}

enum class BackupType(val wireValue: String) {
    FULL("full"),
    INCREMENTAL("incremental");

    companion object {
        fun fromWire(value: String?): BackupType {
            return values().firstOrNull { it.wireValue.equals(value, ignoreCase = true) } ?: FULL
        }
    }
}

enum class EncryptionMode(val wireValue: String) {
    NONE("none"),
    DEVICE_KEY("aes-256-gcm-device"),
    PASSWORD("aes-256-gcm-pbkdf2");

    companion object {
        fun fromWire(value: String?): EncryptionMode {
            return values().firstOrNull { it.wireValue.equals(value, ignoreCase = true) } ?: NONE
        }
    }
}

data class BackupEncryptionMetadata(
    val mode: EncryptionMode = EncryptionMode.NONE,
    val algorithm: String = "AES/GCM/NoPadding",
    val kdf: String = "",
    val kdfIterations: Int = 0,
    val saltBase64: String = "",
    val keyAlias: String = "",
    val verificationTagBase64: String = ""
)

data class BackupFileEntry(
    val relativePath: String,
    val moduleId: String,
    val sizeBytes: Long,
    val sha256: String,
    val mimeType: String = "application/octet-stream",
    val encrypted: Boolean = false
)

data class BackupModuleManifestEntry(
    val moduleId: String,
    val moduleVersion: Int,
    val schemaVersion: Int,
    val required: Boolean,
    val priority: Int,
    val dependencies: List<String>,
    val recordCount: Int,
    val payloadFile: String,
    val payloadSha256: String,
    val payloadSizeBytes: Long,
    val fingerprint: String,
    val incrementalState: String = "included", // "included" | "unchanged"
    val referenceBackupId: String? = null
)

data class BackupModulePayload(
    val moduleId: String,
    val moduleVersion: Int,
    val schemaVersion: Int,
    val dataJson: String,
    val recordCount: Int = 0,
    val attachments: List<BackupAttachmentSpec> = emptyList(),
    val metadata: Map<String, String> = emptyMap()
)

data class BackupAttachmentSpec(
    val relativePath: String,
    val sourceFile: File,
    val mimeType: String,
    val sha256: String,
    val sizeBytes: Long
)

data class BackupValidationResult(
    val valid: Boolean,
    val errors: List<String> = emptyList(),
    val warnings: List<String> = emptyList()
)

data class BackupMigrationResult(
    val success: Boolean,
    val payload: BackupModulePayload,
    val fromSchemaVersion: Int,
    val toSchemaVersion: Int,
    val stepsApplied: List<String> = emptyList(),
    val error: String? = null
)

data class BackupModuleImportResult(
    val moduleId: String,
    val success: Boolean,
    val restoredCount: Int = 0,
    val skippedCount: Int = 0,
    val warnings: List<String> = emptyList(),
    val error: String? = null
)

data class BackupCreateOptions(
    val description: String = "",
    val backupType: BackupType = BackupType.FULL,
    val forceFull: Boolean = false,
    val includeMediaFiles: Boolean = true,
    val password: String? = null,
    val useDeviceEncryption: Boolean = false,
    val selectedModules: Set<String>? = null
)

data class BackupCreateResult(
    val success: Boolean,
    val manifest: BackupManifest? = null,
    val backupFile: File? = null,
    val skippedUnchanged: Boolean = false,
    val message: String = "",
    val error: String? = null
)

data class BackupInspectionResult(
    val valid: Boolean,
    val manifest: BackupManifest? = null,
    val compatible: Boolean = false,
    val compatibilityNotes: List<String> = emptyList(),
    val knownModules: List<String> = emptyList(),
    val unknownModules: List<String> = emptyList(),
    val missingRequiredModules: List<String> = emptyList(),
    val requiresPassword: Boolean = false,
    val errors: List<String> = emptyList()
)

data class BackupRestoreOptions(
    val password: String? = null,
    val selectedModules: Set<String>? = null,
    val confirmFullOverwrite: Boolean = false,
    val preserveUnknownModules: Boolean = true,
    val restoreMediaFiles: Boolean = true
)

data class BackupRestoreResult(
    val success: Boolean,
    val backupId: String = "",
    val restoredModules: List<String> = emptyList(),
    val migratedModules: Map<String, String> = emptyMap(),
    val initializedMissingModules: List<String> = emptyList(),
    val preservedUnknownModules: List<String> = emptyList(),
    val skippedModules: List<String> = emptyList(),
    val warnings: List<String> = emptyList(),
    val safetySnapshotId: String? = null,
    val rolledBack: Boolean = false,
    val failedModule: String? = null,
    val error: String? = null
)

data class BackupDescriptor(
    val backupId: String,
    val providerId: String,
    val fileName: String,
    val createdAt: Long,
    val appVersion: String,
    val formatVersion: Int,
    val backupType: BackupType,
    val baseBackupId: String?,
    val parentBackupId: String?,
    val sequenceNumber: Int,
    val sizeBytes: Long,
    val encrypted: Boolean,
    val encryptionMode: EncryptionMode,
    val description: String,
    val moduleCount: Int,
    val recordCount: Int,
    val sha256: String,
    val remoteId: String? = null
)

data class BackupChainState(
    val lastBaseBackupId: String? = null,
    val lastBackupId: String? = null,
    val sequenceNumber: Int = 0,
    val moduleFingerprints: Map<String, String> = emptyMap(),
    val lastBackupTimestamp: Long = 0L
)

interface BackupMetadataStore {
    fun loadChainState(): BackupChainState
    fun saveChainState(state: BackupChainState)
    fun recordRestoreEvent(backupId: String, timestamp: Long, summary: String)
    fun getLastRestoreInfo(): Pair<Long, String?>
    fun getLastBackupError(): String?
    fun setLastBackupError(error: String?)
    fun getLastBackupStatus(): String
    fun setLastBackupStatus(status: String)
}
