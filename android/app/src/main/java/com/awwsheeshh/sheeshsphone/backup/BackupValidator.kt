package com.awwsheeshh.sheeshsphone.backup

/**
 * Validates archive compatibility, checksums, required modules, and payloads
 * before any user data is modified.
 */
class BackupValidator(
    private val registry: BackupRegistry
) {
    fun validateManifestCompatibility(
        manifest: BackupManifest,
        checksums: Map<String, String> = emptyMap(),
        isSelectiveRestore: Boolean = false
    ): BackupInspectionResult {
        val errors = mutableListOf<String>()
        val notes = mutableListOf<String>()

        if (manifest.backupFormat < BackupFormat.MIN_SUPPORTED_FORMAT_VERSION) {
            errors.add(
                "Backup format version ${manifest.backupFormat} is older than minimum supported version ${BackupFormat.MIN_SUPPORTED_FORMAT_VERSION}."
            )
        }
        if (manifest.backupFormat > BackupFormat.MAX_SUPPORTED_FORMAT_VERSION) {
            errors.add(
                "Backup format version ${manifest.backupFormat} was created by a newer version of Sheesh's Phone (max supported: ${BackupFormat.MAX_SUPPORTED_FORMAT_VERSION}). Please update the app before restoring."
            )
        }
        if (manifest.appId.isNotBlank() && manifest.appId != BackupFormat.APP_ID) {
            errors.add("Backup belongs to a different application ID: '${manifest.appId}'.")
        }
        if (manifest.backupId.isBlank()) {
            errors.add("Backup manifest is missing backup_id.")
        }

        if (checksums.isNotEmpty() && manifest.payloadSha256.isNotEmpty()) {
            val checksumText = buildString {
                checksums.toSortedMap().forEach { (path, hash) -> append(hash).append("  ").append(path).append('\n') }
            }
            val actualAggregate = BackupEncryptionManager.sha256Hex(checksumText)
            if (!actualAggregate.equals(manifest.payloadSha256, ignoreCase = true)) {
                errors.add("Archive aggregate SHA-256 verification failed. The backup file may be corrupted.")
            }
        }

        val known = mutableListOf<String>()
        val unknown = mutableListOf<String>()
        manifest.modules.keys.sorted().forEach { modId ->
            if (registry.contains(modId)) known.add(modId) else unknown.add(modId)
        }

        if (unknown.isNotEmpty()) {
            notes.add(
                "Backup contains ${unknown.size} future/unknown module(s) (${unknown.joinToString(", ")}). They will be safely preserved."
            )
        }

        val missingInBackup = registry.listModuleIds().filter { it !in manifest.modules.keys }
        if (!isSelectiveRestore && missingInBackup.isNotEmpty()) {
            notes.add(
                "Older backup omits ${missingInBackup.size} newer module(s) (${missingInBackup.joinToString(", ")}); defaults will be safely initialized."
            )
        }

        val missingRequired = registry.getOrderedModules()
            .filter { it.required && it.moduleId !in manifest.modules.keys }
            .map { it.moduleId }
        if (missingRequired.isNotEmpty()) {
            notes.add(
                "Required module(s) absent from older backup (${missingRequired.joinToString(", ")}); safe initialization will run."
            )
        }

        return BackupInspectionResult(
            valid = errors.isEmpty(),
            manifest = manifest,
            compatible = errors.isEmpty(),
            compatibilityNotes = notes,
            knownModules = known,
            unknownModules = unknown,
            missingRequiredModules = missingRequired,
            requiresPassword = manifest.encryption.mode == EncryptionMode.PASSWORD,
            errors = errors
        )
    }

    fun validateDecryptedModulePayloads(
        manifest: BackupManifest,
        payloads: Map<String, BackupModulePayload>
    ): BackupValidationResult {
        val errors = mutableListOf<String>()
        val warnings = mutableListOf<String>()

        manifest.modules.forEach { (moduleId, entry) ->
            if (entry.incrementalState == "unchanged") return@forEach
            val mod = registry.get(moduleId)
            val payload = payloads[moduleId]
            if (payload == null) {
                errors.add("Missing decrypted payload for module '$moduleId'.")
                return@forEach
            }
            if (mod == null) {
                warnings.add("Skipping schema validation for preserved unknown module '$moduleId'.")
                return@forEach
            }
            val modRes = mod.validatePayload(payload, entry)
            if (!modRes.valid) {
                errors.addAll(modRes.errors.map { "[$moduleId] $it" })
            }
            warnings.addAll(modRes.warnings.map { "[$moduleId] $it" })
        }

        return BackupValidationResult(
            valid = errors.isEmpty(),
            errors = errors,
            warnings = warnings
        )
    }
}
