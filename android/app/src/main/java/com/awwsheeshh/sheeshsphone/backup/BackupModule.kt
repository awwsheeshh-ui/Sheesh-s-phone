package com.awwsheeshh.sheeshsphone.backup

import java.io.File

data class BackupExportContext(
    val scope: String,
    val appVersion: String,
    val includeMediaFiles: Boolean,
    val stagingDir: File
)

data class BackupImportContext(
    val scope: String,
    val appVersion: String,
    val restoreMediaFiles: Boolean,
    val extractedFilesDir: File,
    val mediaRootDir: File,
    val isFullRestore: Boolean
)

/**
 * Contract for every persistent feature module in Sheesh's Phone.
 *
 * New features MUST implement and register a BackupModule in BackupRegistry.
 */
interface BackupModule {
    val moduleId: String
    val displayName: String
    val moduleVersion: Int
    val schemaVersion: Int
    val dependencies: List<String> get() = emptyList()
    val priority: Int get() = 100
    val required: Boolean get() = false

    fun exportData(context: BackupExportContext): BackupModulePayload

    fun validatePayload(
        payload: BackupModulePayload,
        manifestEntry: BackupModuleManifestEntry
    ): BackupValidationResult

    fun migratePayload(
        payload: BackupModulePayload,
        fromSchemaVersion: Int,
        toSchemaVersion: Int
    ): BackupMigrationResult

    fun importData(
        context: BackupImportContext,
        payload: BackupModulePayload
    ): BackupModuleImportResult

    /**
     * Called during a full restore when a module exists in the current app version
     * but is absent from an older backup. Must safely initialize defaults without
     * crashing or corrupting state.
     */
    fun initializeDefaultState(context: BackupImportContext): BackupModuleImportResult {
        return BackupModuleImportResult(moduleId = moduleId, success = true, restoredCount = 0)
    }

    /**
     * Deterministic SHA-256 hex digest representing this module's current persistent state.
     * Used by incremental backups to skip unchanged modules.
     */
    fun computeFingerprint(context: BackupExportContext): String
}
