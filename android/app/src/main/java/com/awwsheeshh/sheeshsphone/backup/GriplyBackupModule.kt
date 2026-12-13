package com.awwsheeshh.sheeshsphone.backup

import org.json.JSONArray
import org.json.JSONObject
import java.math.BigDecimal

/** Native backup integration for Griply's app_snapshots row. */
class GriplyBackupModule(
    private val gateway: BackupDataGateway
) : BackupModule {
    override val moduleId = "griply"
    override val displayName = "Griply"
    override val moduleVersion = 1
    override val schemaVersion = 1
    override val priority = 32

    override fun exportData(context: BackupExportContext): BackupModulePayload {
        val raw = gateway.getSnapshot(context.scope, SNAPSHOT_FEATURE)?.data
        val root = if (raw == null) defaultPayloadJson() else JSONObject(raw)
        val validation = validatePayload(
            BackupModulePayload(moduleId, moduleVersion, schemaVersion, root.toString()),
            manifestEntry(schemaVersion)
        )
        check(validation.valid) {
            "Cannot back up invalid Griply snapshot: ${validation.errors.joinToString("; ")}"
        }
        val canonical = canonicalJson(root)
        return BackupModulePayload(
            moduleId = moduleId,
            moduleVersion = moduleVersion,
            schemaVersion = schemaVersion,
            dataJson = canonical,
            recordCount = countRecords(root.optJSONObject("data")!!)
        )
    }

    override fun validatePayload(
        payload: BackupModulePayload,
        manifestEntry: BackupModuleManifestEntry
    ): BackupValidationResult {
        val errors = mutableListOf<String>()
        if (payload.moduleId != moduleId || manifestEntry.moduleId != moduleId) {
            errors.add("Payload and manifest must identify the griply module.")
        }
        if (payload.schemaVersion != manifestEntry.schemaVersion || manifestEntry.schemaVersion !in 0..schemaVersion) {
            errors.add("Griply payload and manifest use an unsupported schema version.")
        }
        val root = try {
            JSONObject(payload.dataJson)
        } catch (t: Throwable) {
            return BackupValidationResult(false, errors + "Griply payload is not a valid JSON object: ${t.message}")
        }
        val version = root.opt("schemaVersion")
        if (manifestEntry.schemaVersion == 0) {
            if (version != null && (version !is Number || version.toDouble() != 0.0)) {
                errors.add("Griply V0 payload has an inconsistent schemaVersion.")
            }
            if (root.has("data") && root.optJSONObject("data") == null) {
                errors.add("Griply V0 data, when present, must be an object.")
            }
            val legacyData = root.optJSONObject("data") ?: root
            REQUIRED_ARRAYS.forEach { key ->
                if (legacyData.has(key) && legacyData.optJSONArray(key) == null) {
                    errors.add("Griply V0 $key, when present, must be an array.")
                }
            }
            if (legacyData.has("settings") && legacyData.optJSONObject("settings") == null) {
                errors.add("Griply V0 settings, when present, must be an object.")
            }
        } else {
            if (version !is Number || version.toDouble() != schemaVersion.toDouble()) {
                errors.add("Griply payload must declare schemaVersion $schemaVersion.")
            }
            val data = root.optJSONObject("data")
            if (data == null) {
                errors.add("Griply payload must contain a data object.")
            } else {
                REQUIRED_ARRAYS.forEach { key ->
                    if (data.optJSONArray(key) == null) {
                        errors.add("Griply data.$key must be an array.")
                    }
                }
                if (data.optJSONObject("settings") == null) {
                    errors.add("Griply data.settings must be an object.")
                }
            }
        }
        return BackupValidationResult(errors.isEmpty(), errors)
    }

    override fun migratePayload(
        payload: BackupModulePayload,
        fromSchemaVersion: Int,
        toSchemaVersion: Int
    ): BackupMigrationResult {
        if (fromSchemaVersion != 0 || toSchemaVersion != schemaVersion) {
            return BackupMigrationResult(
                success = false,
                payload = payload,
                fromSchemaVersion = fromSchemaVersion,
                toSchemaVersion = toSchemaVersion,
                error = "Griply supports only the V0 -> V1 migration."
            )
        }
        return runCatching {
            val migrated = migrateV0Json(payload.dataJson)
            BackupMigrationResult(
                success = true,
                payload = payload.copy(schemaVersion = schemaVersion, dataJson = migrated.toString()),
                fromSchemaVersion = fromSchemaVersion,
                toSchemaVersion = toSchemaVersion,
                stepsApplied = listOf("Normalized Griply V0 data into the V1 envelope without dropping fields")
            )
        }.getOrElse { t ->
            BackupMigrationResult(
                success = false,
                payload = payload,
                fromSchemaVersion = fromSchemaVersion,
                toSchemaVersion = toSchemaVersion,
                error = "Griply V0 payload could not be migrated: ${t.message}"
            )
        }
    }

    override fun importData(
        context: BackupImportContext,
        payload: BackupModulePayload
    ): BackupModuleImportResult {
        val validation = validatePayload(payload, manifestEntry(payload.schemaVersion))
        if (!validation.valid) {
            return BackupModuleImportResult(
                moduleId = moduleId,
                success = false,
                error = validation.errors.joinToString("; ")
            )
        }
        val normalized = canonicalJson(JSONObject(payload.dataJson))
        val existingRevision = gateway.getSnapshot(context.scope, SNAPSHOT_FEATURE)?.revision ?: 0
        val nextRevision = if (existingRevision == Int.MAX_VALUE) Int.MAX_VALUE else maxOf(1, existingRevision + 1)
        gateway.putSnapshot(context.scope, SNAPSHOT_FEATURE, normalized, nextRevision)
        return BackupModuleImportResult(moduleId, success = true, restoredCount = countRecords(JSONObject(normalized).getJSONObject("data")))
    }

    /** Full restore initialization is intentionally non-destructive to any live Griply snapshot. */
    override fun initializeDefaultState(context: BackupImportContext): BackupModuleImportResult {
        if (gateway.getSnapshot(context.scope, SNAPSHOT_FEATURE) != null) {
            return BackupModuleImportResult(moduleId, success = true, restoredCount = 0)
        }
        gateway.putSnapshot(context.scope, SNAPSHOT_FEATURE, canonicalJson(defaultPayloadJson()), revision = 1)
        return BackupModuleImportResult(moduleId, success = true, restoredCount = 0)
    }

    override fun computeFingerprint(context: BackupExportContext): String {
        val payload = exportData(context.copy(includeMediaFiles = false))
        return BackupEncryptionManager.sha256Hex(canonicalJson(JSONObject(payload.dataJson)))
    }

    private fun countRecords(data: JSONObject): Int =
        REQUIRED_ARRAYS.sumOf { data.optJSONArray(it)?.length() ?: 0 } + (data.optJSONObject("settings")?.length() ?: 0)

    companion object {
        const val SNAPSHOT_FEATURE = "griply"
        private val REQUIRED_ARRAYS = listOf("tasks", "habits", "goals", "projects", "lifeAreas", "events", "notes", "tags")

        private fun manifestEntry(version: Int) = BackupModuleManifestEntry(
            moduleId = "griply",
            moduleVersion = 1,
            schemaVersion = version,
            required = false,
            priority = 32,
            dependencies = emptyList(),
            recordCount = 0,
            payloadFile = "modules/griply.json",
            payloadSha256 = "",
            payloadSizeBytes = 0L,
            fingerprint = ""
        )

        private fun defaultPayloadJson(): JSONObject = JSONObject().apply {
            put("schemaVersion", 1)
            put("data", JSONObject().apply {
                REQUIRED_ARRAYS.forEach { put(it, JSONArray()) }
                put("settings", JSONObject())
            })
        }

        /**
         * V0 backups stored the collections directly at the root (or under data) without a schema
         * envelope. Unknown fields are retained inside data, while only missing known collections
         * receive empty defaults. Existing stored snapshots are never modified by this conversion.
         */
        internal fun migrateV0Json(rawJson: String): JSONObject {
            val oldRoot = JSONObject(rawJson)
            val oldData = oldRoot.optJSONObject("data")
            val data = if (oldData != null) JSONObject(oldData.toString()) else JSONObject()
            if (oldData == null) {
                val keys = oldRoot.keys()
                while (keys.hasNext()) {
                    val key = keys.next()
                    if (key != "schemaVersion" && key != "data") data.put(key, oldRoot.opt(key))
                }
            } else {
                // Preserve any envelope-level extension fields alongside prior data fields.
                val keys = oldRoot.keys()
                while (keys.hasNext()) {
                    val key = keys.next()
                    if (key != "schemaVersion" && key != "data" && !data.has(key)) data.put(key, oldRoot.opt(key))
                }
            }
            REQUIRED_ARRAYS.forEach { key -> if (!data.has(key)) data.put(key, JSONArray()) }
            if (!data.has("settings")) data.put("settings", JSONObject())
            return JSONObject().put("schemaVersion", 1).put("data", data)
        }

        /** Canonical JSON recursively sorts object keys while retaining array order. */
        private fun canonicalJson(value: Any?): String = when (value) {
            null, JSONObject.NULL -> "null"
            is JSONObject -> {
                val keys = value.keys().asSequence().toList().sorted()
                keys.joinToString(prefix = "{", postfix = "}", separator = ",") { key ->
                    "${JSONObject.quote(key)}:${canonicalJson(value.opt(key))}"
                }
            }
            is JSONArray -> (0 until value.length()).joinToString(prefix = "[", postfix = "]", separator = ",") {
                canonicalJson(value.opt(it))
            }
            is String -> JSONObject.quote(value)
            is Boolean -> value.toString()
            is Number -> runCatching { BigDecimal(value.toString()).stripTrailingZeros().toPlainString() }
                .getOrElse { value.toString() }
            else -> JSONObject.quote(value.toString())
        }
    }
}

class GriplyV0ToV1MigrationStep : BackupSchemaMigrationStep {
    override val moduleId = "griply"
    override val fromSchemaVersion = 0
    override val toSchemaVersion = 1
    override val description = "Wrap Griply V0 collections in the V1 schemaVersion/data envelope without dropping fields"

    override fun migrate(payload: BackupModulePayload): BackupModulePayload = payload.copy(
        schemaVersion = toSchemaVersion,
        dataJson = GriplyBackupModule.migrateV0Json(payload.dataJson).toString()
    )
}
