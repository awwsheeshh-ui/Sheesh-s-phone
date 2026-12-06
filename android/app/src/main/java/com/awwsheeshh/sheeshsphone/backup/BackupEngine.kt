package com.awwsheeshh.sheeshsphone.backup

import java.io.File
import java.util.UUID

/**
 * Top-level Sheesh Backup Engine orchestrating creation, incremental change tracking,
 * inspection, restore, and provider operations across Local and Google Drive providers.
 */
class BackupEngine(
    val registry: BackupRegistry,
    private val encryptionManager: BackupEncryptionManager,
    val serializer: BackupSerializer,
    val validator: BackupValidator,
    val migrationManager: BackupMigrationManager,
    val restoreManager: BackupRestoreManager,
    val metadataStore: BackupMetadataStore,
    private val unknownModuleStore: UnknownModuleStore,
    val localProvider: LocalBackupProvider,
    val driveProvider: GoogleDriveBackupProvider?,
    private val scope: String,
    private val appVersion: String,
    private val workRootDir: File,
    private val clockMillis: () -> Long = { System.currentTimeMillis() }
) {
    fun createBackup(
        options: BackupCreateOptions = BackupCreateOptions(),
        targetProvider: BackupStorageProvider = localProvider
    ): BackupCreateResult {
        val sessionDir = File(workRootDir, "create_${UUID.randomUUID().toString().take(8)}").apply { mkdirs() }
        try {
            val now = clockMillis()
            val backupId = "bk_${now}_${UUID.randomUUID().toString().take(8)}"
            val orderedModules = registry.getOrderedModules(options.selectedModules)

            val exportCtx = BackupExportContext(
                scope = scope,
                appVersion = appVersion,
                includeMediaFiles = options.includeMediaFiles,
                stagingDir = sessionDir
            )

            // Compute fingerprints first for incremental skip / delta detection
            val currentFingerprints = linkedMapOf<String, String>()
            orderedModules.forEach { mod ->
                currentFingerprints[mod.moduleId] = mod.computeFingerprint(exportCtx)
            }

            val prevChain = metadataStore.loadChainState()
            val canDoIncremental = options.backupType == BackupType.INCREMENTAL &&
                !options.forceFull &&
                options.selectedModules == null &&
                !prevChain.lastBaseBackupId.isNullOrBlank() &&
                !prevChain.lastBackupId.isNullOrBlank() &&
                prevChain.sequenceNumber < BackupFormat.MAX_INCREMENTAL_CHAIN_DEPTH &&
                runCatching { targetProvider.listBackups().any { it.backupId == prevChain.lastBaseBackupId } }.getOrDefault(false)

            val effectiveType = if (canDoIncremental) BackupType.INCREMENTAL else BackupType.FULL
            if (effectiveType == BackupType.INCREMENTAL && currentFingerprints == prevChain.moduleFingerprints) {
                metadataStore.setLastBackupStatus("Up to date (no changes since last backup)")
                return BackupCreateResult(
                    success = true,
                    skippedUnchanged = true,
                    message = "Skipped backup: no data changed since last backup."
                )
            }

            val seqNum = if (effectiveType == BackupType.INCREMENTAL) prevChain.sequenceNumber + 1 else 1
            val baseBackupId = if (effectiveType == BackupType.INCREMENTAL) prevChain.lastBaseBackupId else backupId
            val parentBackupId = if (effectiveType == BackupType.INCREMENTAL) prevChain.lastBackupId else null
            val chainRootId = baseBackupId

            val payloads = linkedMapOf<String, BackupModulePayload>()
            val moduleEntries = linkedMapOf<String, BackupModuleManifestEntry>()

            orderedModules.forEach { mod ->
                val fp = currentFingerprints[mod.moduleId].orEmpty()
                val prevFp = prevChain.moduleFingerprints[mod.moduleId]
                val unchanged = effectiveType == BackupType.INCREMENTAL && prevFp != null && prevFp == fp

                if (unchanged) {
                    moduleEntries[mod.moduleId] = BackupModuleManifestEntry(
                        moduleId = mod.moduleId,
                        moduleVersion = mod.moduleVersion,
                        schemaVersion = mod.schemaVersion,
                        required = mod.required,
                        priority = mod.priority,
                        dependencies = mod.dependencies,
                        recordCount = 0,
                        payloadFile = "",
                        payloadSha256 = "",
                        payloadSizeBytes = 0L,
                        fingerprint = fp,
                        incrementalState = "unchanged",
                        referenceBackupId = prevChain.lastBackupId
                    )
                } else {
                    val payload = mod.exportData(exportCtx)
                    payloads[mod.moduleId] = payload
                    moduleEntries[mod.moduleId] = BackupModuleManifestEntry(
                        moduleId = mod.moduleId,
                        moduleVersion = mod.moduleVersion,
                        schemaVersion = mod.schemaVersion,
                        required = mod.required,
                        priority = mod.priority,
                        dependencies = mod.dependencies,
                        recordCount = payload.recordCount,
                        payloadFile = "modules/${mod.moduleId}.json",
                        payloadSha256 = "",
                        payloadSizeBytes = 0L,
                        fingerprint = fp,
                        incrementalState = "included",
                        referenceBackupId = null
                    )
                }
            }

            // Re-emit previously preserved unknown future modules on full backups so future data is never lost!
            val preservedUnknownIds = mutableListOf<String>()
            if (effectiveType == BackupType.FULL && options.selectedModules == null) {
                unknownModuleStore.listUnknownModules().forEach { unk ->
                    if (!moduleEntries.containsKey(unk.moduleId)) {
                        payloads[unk.moduleId] = BackupModulePayload(
                            moduleId = unk.moduleId,
                            moduleVersion = 1,
                            schemaVersion = unk.schemaVersion,
                            dataJson = unk.payloadJson,
                            recordCount = 0
                        )
                        moduleEntries[unk.moduleId] = BackupModuleManifestEntry(
                            moduleId = unk.moduleId,
                            moduleVersion = 1,
                            schemaVersion = unk.schemaVersion,
                            required = false,
                            priority = 999,
                            dependencies = emptyList(),
                            recordCount = 0,
                            payloadFile = "modules/${unk.moduleId}.json",
                            payloadSha256 = "",
                            payloadSizeBytes = 0L,
                            fingerprint = BackupEncryptionManager.sha256Hex(unk.payloadJson),
                            incrementalState = "included"
                        )
                        preservedUnknownIds.add(unk.moduleId)
                    }
                }
            }

            val encSession = encryptionManager.createEncryptionSession(
                backupId = backupId,
                password = options.password,
                useDeviceEncryption = options.useDeviceEncryption
            )

            val draftManifest = BackupManifest(
                backupFormat = BackupFormat.CURRENT_FORMAT_VERSION,
                appId = BackupFormat.APP_ID,
                appVersion = appVersion,
                backupId = backupId,
                createdAt = now,
                backupType = effectiveType,
                baseBackupId = baseBackupId,
                parentBackupId = parentBackupId,
                chainRootId = chainRootId,
                sequenceNumber = seqNum,
                description = options.description,
                modules = moduleEntries,
                encryption = encSession.metadata,
                unknownModulesPreserved = preservedUnknownIds
            )

            val fileName = "sheesh_${effectiveType.wireValue}_${now}_${backupId.take(10)}${BackupFormat.FILE_EXTENSION}"
            val stagedArchive = File(sessionDir, fileName)
            val finalManifest = serializer.writeArchive(
                BackupSerializer.ArchiveWriteRequest(
                    destinationFile = stagedArchive,
                    manifestWithoutPayloadHash = draftManifest,
                    modulePayloads = payloads,
                    encryptionKey = encSession.secretKey
                )
            )

            val savedDescriptor = targetProvider.saveBackup(finalManifest, stagedArchive)
            val finalFile = if (targetProvider is LocalBackupProvider) {
                targetProvider.findFileForBackupId(finalManifest.backupId) ?: stagedArchive
            } else {
                stagedArchive
            }

            // Update incremental chain state only for full workspace backups saved to local storage
            if (options.selectedModules == null && targetProvider is LocalBackupProvider) {
                metadataStore.saveChainState(
                    BackupChainState(
                        lastBaseBackupId = if (effectiveType == BackupType.FULL) finalManifest.backupId else prevChain.lastBaseBackupId,
                        lastBackupId = finalManifest.backupId,
                        sequenceNumber = seqNum,
                        moduleFingerprints = currentFingerprints,
                        lastBackupTimestamp = now
                    )
                )
            }
            metadataStore.setLastBackupError(null)
            metadataStore.setLastBackupStatus("Last backup succeeded (${savedDescriptor.backupType.wireValue})")

            return BackupCreateResult(
                success = true,
                manifest = finalManifest,
                backupFile = finalFile,
                message = "Backup created (${finalManifest.modules.size} modules, ${finalManifest.totalRecordCount()} records)."
            )
        } catch (t: Throwable) {
            val err = t.message ?: "Backup creation failed."
            metadataStore.setLastBackupError(err)
            metadataStore.setLastBackupStatus("Last backup failed")
            return BackupCreateResult(
                success = false,
                error = err
            )
        } finally {
            if (targetProvider !is LocalBackupProvider) {
                // LocalProvider copies to its managed folder; staged dir can always be cleaned
            }
            sessionDir.deleteRecursively()
        }
    }

    fun inspectBackup(backupId: String, provider: BackupStorageProvider = localProvider): BackupInspectionResult {
        val work = File(workRootDir, "inspect_${UUID.randomUUID().toString().take(8)}").apply { mkdirs() }
        return try {
            val file = provider.resolveBackupFile(backupId, work)
            restoreManager.inspectArchive(file)
        } catch (t: Throwable) {
            BackupInspectionResult(valid = false, compatible = false, errors = listOf(t.message ?: "Inspection failed"))
        } finally {
            work.deleteRecursively()
        }
    }

    fun restoreBackup(
        backupId: String,
        options: BackupRestoreOptions,
        provider: BackupStorageProvider = localProvider
    ): BackupRestoreResult {
        val work = File(workRootDir, "provider_restore_${UUID.randomUUID().toString().take(8)}").apply { mkdirs() }
        return try {
            val archiveFile = provider.resolveBackupFile(backupId, work)
            restoreManager.restoreFromFile(
                archiveFile = archiveFile,
                options = options,
                providerResolver = { id, dir -> provider.resolveBackupFile(id, dir) },
                safetySnapshotCreator = { createPreRestoreSafetySnapshot() }
            )
        } catch (t: Throwable) {
            BackupRestoreResult(
                success = false,
                backupId = backupId,
                error = t.message ?: "Could not load backup '$backupId'."
            )
        } finally {
            work.deleteRecursively()
        }
    }

    fun createPreRestoreSafetySnapshot(): File? {
        val safetyDir = File(localProvider.backupsDir, "safety_snapshots").apply { mkdirs() }
        // Keep only the 2 most recent safety snapshots to control disk usage
        safetyDir.listFiles { f -> f.isFile && f.name.endsWith(BackupFormat.FILE_EXTENSION) }
            ?.sortedByDescending { it.lastModified() }
            ?.drop(2)
            ?.forEach { it.delete() }

        val tempProvider = LocalBackupProvider(safetyDir, serializer)
        val res = createBackup(
            options = BackupCreateOptions(
                description = "Automatic pre-restore safety snapshot",
                backupType = BackupType.FULL,
                forceFull = true,
                includeMediaFiles = true,
                password = null,
                useDeviceEncryption = false
            ),
            targetProvider = tempProvider
        )
        return if (res.success) res.backupFile else null
    }

    fun listBackups(provider: BackupStorageProvider = localProvider): List<BackupDescriptor> {
        return provider.listBackups()
    }

    fun deleteBackup(
        backupId: String,
        provider: BackupStorageProvider = localProvider,
        forceDeleteDependents: Boolean = false
    ): Boolean {
        return provider.deleteBackup(backupId, forceDeleteDependents)
    }

    fun uploadLocalBackupToDrive(backupId: String): BackupDescriptor {
        val drive = driveProvider
            ?: throw BackupProviderException("Google Drive provider is unavailable.")
        val file = localProvider.findFileForBackupId(backupId)
            ?: throw BackupProviderException("Local backup '$backupId' not found.")
        val (manifest, _) = serializer.inspectManifestOnly(file)
        return drive.saveBackup(manifest, file)
    }
}
