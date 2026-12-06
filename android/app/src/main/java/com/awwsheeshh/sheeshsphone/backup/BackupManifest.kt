package com.awwsheeshh.sheeshsphone.backup

import org.json.JSONArray
import org.json.JSONObject

data class BackupManifest(
    val backupFormat: Int = BackupFormat.CURRENT_FORMAT_VERSION,
    val appId: String = BackupFormat.APP_ID,
    val appVersion: String,
    val backupId: String,
    val createdAt: Long,
    val backupType: BackupType = BackupType.FULL,
    val baseBackupId: String? = null,
    val parentBackupId: String? = null,
    val chainRootId: String? = null,
    val sequenceNumber: Int = 1,
    val description: String = "",
    val modules: Map<String, BackupModuleManifestEntry> = emptyMap(),
    val files: List<BackupFileEntry> = emptyList(),
    val encryption: BackupEncryptionMetadata = BackupEncryptionMetadata(),
    val payloadSha256: String = "",
    val unknownModulesPreserved: List<String> = emptyList()
) {
    fun totalRecordCount(): Int = modules.values.sumOf { it.recordCount }

    fun toJson(): JSONObject {
        val root = JSONObject()
        root.put("backup_format", backupFormat)
        root.put("app_id", appId)
        root.put("app_version", appVersion)
        root.put("backup_id", backupId)
        root.put("created_at", createdAt)
        root.put("backup_type", backupType.wireValue)
        if (baseBackupId != null) root.put("base_backup_id", baseBackupId) else root.put("base_backup_id", JSONObject.NULL)
        if (parentBackupId != null) root.put("parent_backup_id", parentBackupId) else root.put("parent_backup_id", JSONObject.NULL)
        if (chainRootId != null) root.put("chain_root_id", chainRootId) else root.put("chain_root_id", JSONObject.NULL)
        root.put("sequence_number", sequenceNumber)
        root.put("description", description)
        root.put("payload_sha256", payloadSha256)

        val encJson = JSONObject().apply {
            put("mode", encryption.mode.wireValue)
            put("algorithm", encryption.algorithm)
            put("kdf", encryption.kdf)
            put("kdf_iterations", encryption.kdfIterations)
            put("salt_b64", encryption.saltBase64)
            put("key_alias", encryption.keyAlias)
            put("verification_tag_b64", encryption.verificationTagBase64)
        }
        root.put("encryption", encJson)

        val modsJson = JSONObject()
        modules.toSortedMap().forEach { (id, entry) ->
            modsJson.put(id, JSONObject().apply {
                put("module_id", entry.moduleId)
                put("module_version", entry.moduleVersion)
                put("schema_version", entry.schemaVersion)
                put("required", entry.required)
                put("priority", entry.priority)
                put("dependencies", JSONArray(entry.dependencies))
                put("record_count", entry.recordCount)
                put("payload_file", entry.payloadFile)
                put("payload_sha256", entry.payloadSha256)
                put("payload_size_bytes", entry.payloadSizeBytes)
                put("fingerprint", entry.fingerprint)
                put("incremental_state", entry.incrementalState)
                if (entry.referenceBackupId != null) put("reference_backup_id", entry.referenceBackupId)
            })
        }
        root.put("modules", modsJson)

        val filesArr = JSONArray()
        files.sortedBy { it.relativePath }.forEach { f ->
            filesArr.put(JSONObject().apply {
                put("relative_path", f.relativePath)
                put("module_id", f.moduleId)
                put("size_bytes", f.sizeBytes)
                put("sha256", f.sha256)
                put("mime_type", f.mimeType)
                put("encrypted", f.encrypted)
            })
        }
        root.put("files", filesArr)
        root.put("unknown_modules_preserved", JSONArray(unknownModulesPreserved))
        return root
    }

    fun toPrettyJsonString(): String = toJson().toString(2)

    companion object {
        fun fromJsonString(raw: String): BackupManifest {
            val obj = JSONObject(raw)
            val encObj = obj.optJSONObject("encryption") ?: JSONObject()
            val encryption = BackupEncryptionMetadata(
                mode = EncryptionMode.fromWire(encObj.optString("mode", EncryptionMode.NONE.wireValue)),
                algorithm = encObj.optString("algorithm", "AES/GCM/NoPadding"),
                kdf = encObj.optString("kdf", ""),
                kdfIterations = encObj.optInt("kdf_iterations", 0),
                saltBase64 = encObj.optString("salt_b64", ""),
                keyAlias = encObj.optString("key_alias", ""),
                verificationTagBase64 = encObj.optString("verification_tag_b64", "")
            )

            val modules = linkedMapOf<String, BackupModuleManifestEntry>()
            val modsObj = obj.optJSONObject("modules") ?: JSONObject()
            val modKeys = modsObj.keys()
            while (modKeys.hasNext()) {
                val id = modKeys.next()
                val m = modsObj.getJSONObject(id)
                val depsArr = m.optJSONArray("dependencies") ?: JSONArray()
                val deps = mutableListOf<String>()
                for (i in 0 until depsArr.length()) deps.add(depsArr.getString(i))
                modules[id] = BackupModuleManifestEntry(
                    moduleId = m.optString("module_id", id),
                    moduleVersion = m.optInt("module_version", 1),
                    schemaVersion = m.optInt("schema_version", 1),
                    required = m.optBoolean("required", false),
                    priority = m.optInt("priority", 100),
                    dependencies = deps,
                    recordCount = m.optInt("record_count", 0),
                    payloadFile = m.optString("payload_file", "modules/$id.json"),
                    payloadSha256 = m.optString("payload_sha256", ""),
                    payloadSizeBytes = m.optLong("payload_size_bytes", 0L),
                    fingerprint = m.optString("fingerprint", ""),
                    incrementalState = m.optString("incremental_state", "included"),
                    referenceBackupId = if (m.has("reference_backup_id") && !m.isNull("reference_backup_id")) m.optString("reference_backup_id") else null
                )
            }

            val files = mutableListOf<BackupFileEntry>()
            val filesArr = obj.optJSONArray("files") ?: JSONArray()
            for (i in 0 until filesArr.length()) {
                val f = filesArr.getJSONObject(i)
                files.add(
                    BackupFileEntry(
                        relativePath = f.getString("relative_path"),
                        moduleId = f.optString("module_id", ""),
                        sizeBytes = f.optLong("size_bytes", 0L),
                        sha256 = f.optString("sha256", ""),
                        mimeType = f.optString("mime_type", "application/octet-stream"),
                        encrypted = f.optBoolean("encrypted", false)
                    )
                )
            }

            val unknownList = mutableListOf<String>()
            val unkArr = obj.optJSONArray("unknown_modules_preserved") ?: JSONArray()
            for (i in 0 until unkArr.length()) unknownList.add(unkArr.getString(i))

            return BackupManifest(
                backupFormat = obj.getInt("backup_format"),
                appId = obj.optString("app_id", ""),
                appVersion = obj.optString("app_version", "1.0.0"),
                backupId = obj.getString("backup_id"),
                createdAt = obj.getLong("created_at"),
                backupType = BackupType.fromWire(obj.optString("backup_type", "full")),
                baseBackupId = if (obj.has("base_backup_id") && !obj.isNull("base_backup_id")) obj.optString("base_backup_id") else null,
                parentBackupId = if (obj.has("parent_backup_id") && !obj.isNull("parent_backup_id")) obj.optString("parent_backup_id") else null,
                chainRootId = if (obj.has("chain_root_id") && !obj.isNull("chain_root_id")) obj.optString("chain_root_id") else null,
                sequenceNumber = obj.optInt("sequence_number", 1),
                description = obj.optString("description", ""),
                modules = modules,
                files = files,
                encryption = encryption,
                payloadSha256 = obj.optString("payload_sha256", ""),
                unknownModulesPreserved = unknownList
            )
        }
    }
}
