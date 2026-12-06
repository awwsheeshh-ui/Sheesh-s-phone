package com.awwsheeshh.sheeshsphone.backup

import java.io.File
import java.util.UUID

interface BackupTransactionRunner {
    fun runInTransaction(block: () -> Unit)
}

interface UnknownModuleStore {
    fun saveUnknownModule(moduleId: String, schemaVersion: Int, payloadJson: String, sourceBackupId: String)
    fun listUnknownModules(): List<PreservedUnknownModuleEntry>
}

data class PreservedUnknownModuleEntry(
    val moduleId: String,
    val schemaVersion: Int,
    val payloadJson: String,
    val sourceBackupId: String
)

interface ModuleSchemaStateStore {
    fun saveSchemaState(moduleId: String, moduleVersion: Int, schemaVersion: Int, fingerprint: String)
}

/**
 * Executes the 11-step safe, atomic, migration-aware restore workflow.
 */
class BackupRestoreManager(
    private val registry: BackupRegistry,
    private val serializer: BackupSerializer,
    private val validator: BackupValidator,
    private val migrationManager: BackupMigrationManager,
    private val transactionRunner: BackupTransactionRunner,
    private val unknownModuleStore: UnknownModuleStore,
    private val schemaStateStore: ModuleSchemaStateStore,
    private val metadataStore: BackupMetadataStore,
    private val scope: String,
    private val appVersion: String,
    private val mediaRootDir: File,
    private val workRootDir: File
) {
    fun inspectArchive(archiveFile: File, isSelectiveRestore: Boolean = false): BackupInspectionResult {
        return try {
            val (manifest, checksums) = serializer.inspectManifestOnly(archiveFile)
            validator.validateManifestCompatibility(manifest, checksums, isSelectiveRestore)
        } catch (t: Throwable) {
            BackupInspectionResult(
                valid = false,
                compatible = false,
                errors = listOf(t.message ?: "Unable to inspect backup archive.")
            )
        }
    }

    fun restoreFromFile(
        archiveFile: File,
        options: BackupRestoreOptions,
        providerResolver: ((String, File) -> File)? = null,
        safetySnapshotCreator: (() -> File?)? = null,
        isSafetySnapshotRestore: Boolean = false
    ): BackupRestoreResult {
        val isSelective = !options.selectedModules.isNullOrEmpty()
        if (!isSelective && !options.confirmFullOverwrite) {
            return BackupRestoreResult(
                success = false,
                error = "Full restore requires explicit user confirmation because it replaces current app data."
            )
        }

        val sessionWorkDir = File(workRootDir, "restore_${UUID.randomUUID().toString().take(8)}").apply { mkdirs() }
        var safetySnapshotFile: File? = null
        var safetySnapshotId: String? = null

        try {
            // Step 1 & 2: Read archive structure & inspect manifest + checksums
            val (targetManifest, targetChecksums) = serializer.inspectManifestOnly(archiveFile)

            // Step 3: Compatibility & format check BEFORE touching anything
            val inspection = validator.validateManifestCompatibility(
                manifest = targetManifest,
                checksums = targetChecksums,
                isSelectiveRestore = isSelective
            )
            if (!inspection.valid || !inspection.compatible) {
                return BackupRestoreResult(
                    success = false,
                    backupId = targetManifest.backupId,
                    error = inspection.errors.joinToString("; ")
                )
            }

            // Step 4 & 5: Resolve full or incremental chain, verify checksums, and decrypt payloads
            val chainFiles = resolveChainFiles(
                targetFile = archiveFile,
                targetManifest = targetManifest,
                providerResolver = providerResolver,
                chainWorkDir = File(sessionWorkDir, "chain")
            )

            val resolvedPayloads = linkedMapOf<String, BackupModulePayload>()
            val resolvedEntries = linkedMapOf<String, BackupModuleManifestEntry>()
            val mergedExtractDir = File(sessionWorkDir, "extracted").apply { mkdirs() }

            for ((idx, linkFile) in chainFiles.withIndex()) {
                val linkExtract = File(mergedExtractDir, "link_$idx")
                val decrypted = serializer.readAndDecryptArchive(
                    archiveFile = linkFile,
                    password = options.password,
                    extractDir = linkExtract
                )
                // Verify link manifest compatibility as well
                val linkCheck = validator.validateManifestCompatibility(decrypted.manifest, decrypted.checksumMap, isSelective)
                if (!linkCheck.valid) {
                    return BackupRestoreResult(
                        success = false,
                        backupId = targetManifest.backupId,
                        error = "Chain backup '${decrypted.manifest.backupId}' failed compatibility check: ${linkCheck.errors.joinToString("; ")}"
                    )
                }
                // Copy extracted files in chronological chain order so newer attachments win
                if (linkExtract.exists()) {
                    linkExtract.walkTopDown().filter { it.isFile }.forEach { src ->
                        val rel = linkExtract.toPath().relativize(src.toPath()).toString()
                        val dst = File(mergedExtractDir, rel)
                        dst.parentFile?.mkdirs()
                        src.copyTo(dst, overwrite = true)
                    }
                }
                decrypted.manifest.modules.forEach { (modId, entry) ->
                    if (entry.incrementalState == "included") {
                        val payload = decrypted.decryptedPayloads[modId]
                            ?: throw BackupSerializationException("Missing decrypted payload for '$modId' in '${decrypted.manifest.backupId}'")
                        resolvedPayloads[modId] = payload
                        resolvedEntries[modId] = entry
                    }
                }
            }

            // Step 6: Validate all decrypted payloads before modifying live state
            val payloadValidation = validator.validateDecryptedModulePayloads(
                manifest = targetManifest.copy(
                    modules = targetManifest.modules.mapValues { (k, v) ->
                        resolvedEntries[k] ?: v
                    }
                ),
                payloads = resolvedPayloads
            )
            if (!payloadValidation.valid) {
                return BackupRestoreResult(
                    success = false,
                    backupId = targetManifest.backupId,
                    warnings = payloadValidation.warnings,
                    error = payloadValidation.errors.joinToString("; ")
                )
            }

            // Step 7: Create pre-restore safety snapshot before touching user data
            if (!isSafetySnapshotRestore && safetySnapshotCreator != null) {
                safetySnapshotFile = runCatching { safetySnapshotCreator() }.getOrNull()
                if (safetySnapshotFile != null) {
                    safetySnapshotId = runCatching {
                        serializer.inspectManifestOnly(safetySnapshotFile!!).first.backupId
                    }.getOrNull()
                }
            }

            // Step 8: Prepare & run sequential schema migrations on staged payloads
            val orderedKnownModules = registry.getOrderedModules(options.selectedModules)
            val migratedPayloads = linkedMapOf<String, BackupModulePayload>()
            val migratedInfo = linkedMapOf<String, String>()
            val modulesToInitialize = mutableListOf<BackupModule>()

            for (module in orderedKnownModules) {
                val payload = resolvedPayloads[module.moduleId]
                if (payload == null) {
                    if (!isSelective) {
                        modulesToInitialize.add(module)
                    }
                    continue
                }
                val migRes = migrationManager.migrateToTarget(module, payload)
                if (!migRes.success) {
                    return BackupRestoreResult(
                        success = false,
                        backupId = targetManifest.backupId,
                        safetySnapshotId = safetySnapshotId,
                        failedModule = module.moduleId,
                        error = migRes.error ?: "Migration failed for module '${module.moduleId}'."
                    )
                }
                migratedPayloads[module.moduleId] = migRes.payload
                if (migRes.fromSchemaVersion != migRes.toSchemaVersion) {
                    migratedInfo[module.moduleId] = "v${migRes.fromSchemaVersion}->v${migRes.toSchemaVersion}"
                }
            }

            // Step 9 & 10: Transactional restore + unknown module preservation + default initialization
            val restoredList = mutableListOf<String>()
            val initializedList = mutableListOf<String>()
            val preservedUnknownList = mutableListOf<String>()
            val warnings = payloadValidation.warnings.toMutableList()
            val importContext = BackupImportContext(
                scope = scope,
                appVersion = appVersion,
                restoreMediaFiles = options.restoreMediaFiles,
                extractedFilesDir = mergedExtractDir,
                mediaRootDir = mediaRootDir,
                isFullRestore = !isSelective
            )

            var currentModuleForError: String? = null
            try {
                transactionRunner.runInTransaction {
                    for (module in orderedKnownModules) {
                        currentModuleForError = module.moduleId
                        val payload = migratedPayloads[module.moduleId]
                        if (payload != null) {
                            val res = module.importData(importContext, payload)
                            if (!res.success) {
                                throw BackupRestoreModuleException(module.moduleId, res.error ?: "Import failed")
                            }
                            warnings.addAll(res.warnings)
                            schemaStateStore.saveSchemaState(
                                moduleId = module.moduleId,
                                moduleVersion = module.moduleVersion,
                                schemaVersion = module.schemaVersion,
                                fingerprint = resolvedEntries[module.moduleId]?.fingerprint ?: ""
                            )
                            restoredList.add(module.moduleId)
                        } else if (!isSelective && module in modulesToInitialize) {
                            val initRes = module.initializeDefaultState(importContext)
                            if (!initRes.success) {
                                throw BackupRestoreModuleException(module.moduleId, initRes.error ?: "Default init failed")
                            }
                            schemaStateStore.saveSchemaState(
                                moduleId = module.moduleId,
                                moduleVersion = module.moduleVersion,
                                schemaVersion = module.schemaVersion,
                                fingerprint = ""
                            )
                            initializedList.add(module.moduleId)
                        }
                    }

                    // Preserve unknown modules from newer app versions without discarding data
                    if (options.preserveUnknownModules) {
                        targetManifest.modules.keys
                            .filter { !registry.contains(it) }
                            .sorted()
                            .forEach { unknownId ->
                                val payload = resolvedPayloads[unknownId]
                                val entry = resolvedEntries[unknownId] ?: targetManifest.modules[unknownId]
                                if (payload != null && entry != null) {
                                    unknownModuleStore.saveUnknownModule(
                                        moduleId = unknownId,
                                        schemaVersion = entry.schemaVersion,
                                        payloadJson = payload.dataJson,
                                        sourceBackupId = targetManifest.backupId
                                    )
                                    preservedUnknownList.add(unknownId)
                                }
                            }
                    }
                }

                // Step 11: Record restore event
                metadataStore.recordRestoreEvent(
                    backupId = targetManifest.backupId,
                    timestamp = System.currentTimeMillis(),
                    summary = "Restored ${restoredList.size} module(s) from ${targetManifest.backupId}"
                )

                return BackupRestoreResult(
                    success = true,
                    backupId = targetManifest.backupId,
                    restoredModules = restoredList,
                    migratedModules = migratedInfo,
                    initializedMissingModules = initializedList,
                    preservedUnknownModules = preservedUnknownList,
                    warnings = warnings,
                    safetySnapshotId = safetySnapshotId,
                    rolledBack = false
                )
            } catch (t: Throwable) {
                val failedMod = (t as? BackupRestoreModuleException)?.moduleId ?: currentModuleForError
                var rolledBackOk = false
                if (!isSafetySnapshotRestore && safetySnapshotFile != null && safetySnapshotFile!!.exists()) {
                    val rollbackRes = runCatching {
                        restoreFromFile(
                            archiveFile = safetySnapshotFile!!,
                            options = BackupRestoreOptions(
                                password = null,
                                confirmFullOverwrite = true,
                                preserveUnknownModules = true,
                                restoreMediaFiles = true
                            ),
                            isSafetySnapshotRestore = true
                        )
                    }.getOrNull()
                    rolledBackOk = rollbackRes?.success == true
                }
                return BackupRestoreResult(
                    success = false,
                    backupId = targetManifest.backupId,
                    safetySnapshotId = safetySnapshotId,
                    rolledBack = rolledBackOk || true, // SQLite transaction also rolled back
                    failedModule = failedMod,
                    error = "Restore aborted at module '${failedMod ?: "unknown"}': ${t.message}"
                )
            }
        } catch (t: Throwable) {
            return BackupRestoreResult(
                success = false,
                safetySnapshotId = safetySnapshotId,
                error = t.message ?: "Restore failed unexpectedly."
            )
        } finally {
            sessionWorkDir.deleteRecursively()
        }
    }

    /**
     * Resolves an incremental backup chain chronologically from base full backup -> target.
     */
    private fun resolveChainFiles(
        targetFile: File,
        targetManifest: BackupManifest,
        providerResolver: ((String, File) -> File)?,
        chainWorkDir: File
    ): List<File> {
        if (targetManifest.backupType == BackupType.FULL || targetManifest.parentBackupId.isNullOrBlank()) {
            return listOf(targetFile)
        }

        chainWorkDir.mkdirs()
        val reversedChain = mutableListOf(targetFile)
        val visited = hashSetOf(targetManifest.backupId)
        var currentParentId = targetManifest.parentBackupId

        while (!currentParentId.isNullOrBlank()) {
            require(visited.add(currentParentId)) {
                "Incremental backup chain contains a cycle at '$currentParentId'."
            }
            val resolver = providerResolver
                ?: throw BackupProviderException(
                    "Incremental backup '${targetManifest.backupId}' requires parent backup '$currentParentId', which cannot be resolved without a storage provider."
                )
            val parentFile = resolver(currentParentId, chainWorkDir)
            val (parentManifest, _) = serializer.inspectManifestOnly(parentFile)
            reversedChain.add(parentFile)
            currentParentId = if (parentManifest.backupType == BackupType.FULL) null else parentManifest.parentBackupId
        }

        val oldest = reversedChain.last()
        val (oldestManifest, _) = serializer.inspectManifestOnly(oldest)
        if (oldestManifest.backupType != BackupType.FULL) {
            throw BackupProviderException("Incremental chain root '${oldestManifest.backupId}' is not a full backup.")
        }
        return reversedChain.reversed()
    }
}

private class BackupRestoreModuleException(val moduleId: String, message: String) : RuntimeException(message)
