package com.awwsheeshh.sheeshsphone.rumi2

import android.content.Context
import com.awwsheeshh.sheeshsphone.backup.BackupDataGateway
import com.awwsheeshh.sheeshsphone.backup.BackupEncryptionManager
import com.awwsheeshh.sheeshsphone.backup.BackupExportContext
import com.awwsheeshh.sheeshsphone.backup.BackupImportContext
import com.awwsheeshh.sheeshsphone.backup.BackupMigrationResult
import com.awwsheeshh.sheeshsphone.backup.BackupModule
import com.awwsheeshh.sheeshsphone.backup.BackupModuleImportResult
import com.awwsheeshh.sheeshsphone.backup.BackupModuleManifestEntry
import com.awwsheeshh.sheeshsphone.backup.BackupModulePayload
import com.awwsheeshh.sheeshsphone.backup.BackupAttachmentSpec
import java.io.File
import java.security.MessageDigest
import com.awwsheeshh.sheeshsphone.backup.BackupValidationResult
import org.json.JSONObject

/** Complete Rumi 2.0 state, including private memories and local model/runtime assets. */
class Rumi2BackupModule(
    private val gateway: BackupDataGateway,
    private val androidContext: Context? = null
) : BackupModule {
    override val moduleId: String = "rumi2_state"
    override val displayName: String = "Rumi 2.0 Companion & Memory"
    override val moduleVersion: Int = 1
    override val schemaVersion: Int = 1
    override val priority: Int = 92
    override val required: Boolean = true

    override fun exportData(context: BackupExportContext): BackupModulePayload {
        val dataObj = androidContext?.let { Rumi2Database.getInstance(it).exportForBackup() }
            ?: gateway.exportRumi2StateJson()
        if (!dataObj.has("schemaVersion")) dataObj.put("schemaVersion", schemaVersion)
        val json = dataObj.toString()
        val count = (dataObj.optJSONArray("memories")?.length() ?: 0) +
            (dataObj.optJSONArray("alarms")?.length() ?: 0) +
            (dataObj.optJSONArray("sessions")?.length() ?: 0)
        val attachments = androidContext?.let { ctx ->
            listOf(File(ctx.filesDir, "rumi2-models"), File(ctx.filesDir, "rumi-ai")).flatMap { root ->
                if (!root.exists()) emptyList() else root.walkTopDown().filter { it.isFile }.map { file ->
                    val relative = file.relativeTo(ctx.filesDir).invariantSeparatorsPath
                    val digest = MessageDigest.getInstance("SHA-256")
                    file.inputStream().buffered().use { input ->
                        val buffer = ByteArray(64 * 1024)
                        while (true) { val n = input.read(buffer); if (n < 0) break; digest.update(buffer, 0, n) }
                    }
                    BackupAttachmentSpec(
                        relativePath = "rumi-runtime/$relative",
                        sourceFile = file,
                        mimeType = "application/octet-stream",
                        sha256 = digest.digest().joinToString("") { "%02x".format(it) },
                        sizeBytes = file.length()
                    )
                }.toList()
            }
        }.orEmpty()
        return BackupModulePayload(
            moduleId = moduleId,
            moduleVersion = moduleVersion,
            schemaVersion = schemaVersion,
            dataJson = json,
            recordCount = count,
            attachments = attachments
        )
    }

    override fun validatePayload(
        payload: BackupModulePayload,
        manifestEntry: BackupModuleManifestEntry
    ): BackupValidationResult {
        return runCatching {
            val obj = JSONObject(payload.dataJson)
            if (obj.optInt("schemaVersion", 0) < 1) {
                BackupValidationResult(false, errors = listOf("Missing or invalid schemaVersion"))
            } else if (obj.has("memories") && obj.optJSONArray("memories") == null) {
                BackupValidationResult(false, errors = listOf("memories must be an array"))
            } else if (obj.has("alarms") && obj.optJSONArray("alarms") == null) {
                BackupValidationResult(false, errors = listOf("alarms must be an array"))
            } else {
                BackupValidationResult(true)
            }
        }.getOrElse {
            BackupValidationResult(false, errors = listOf("Invalid Rumi 2.0 backup JSON"))
        }
    }

    override fun migratePayload(
        payload: BackupModulePayload,
        fromSchemaVersion: Int,
        toSchemaVersion: Int
    ): BackupMigrationResult = BackupMigrationResult(
        success = true,
        payload = payload.copy(schemaVersion = toSchemaVersion),
        fromSchemaVersion = fromSchemaVersion,
        toSchemaVersion = toSchemaVersion
    )

    override fun importData(
        context: BackupImportContext,
        payload: BackupModulePayload
    ): BackupModuleImportResult {
        val obj = runCatching { JSONObject(payload.dataJson) }.getOrNull()
            ?: return BackupModuleImportResult(moduleId, success = false, restoredCount = 0)
        val restored = androidContext?.let {
            val n = Rumi2Database.getInstance(it).importFromBackup(obj, context.isFullRestore)
            Rumi2AlarmManager.rearmAll(it)
            n
        } ?: gateway.importRumi2StateJson(obj, context.isFullRestore)
        if (androidContext != null && context.restoreMediaFiles) {
            val root = File(context.extractedFilesDir, "rumi-runtime")
            if (root.exists()) {
                root.walkTopDown().filter { it.isFile }.forEach { source ->
                    val relative = source.relativeTo(root).invariantSeparatorsPath
                    require(relative.split('/').none { it == ".." }) { "Unsafe Rumi runtime path" }
                    val target = File(androidContext.filesDir, relative)
                    require(target.canonicalPath.startsWith(androidContext.filesDir.canonicalPath + File.separator)) {
                        "Rumi runtime path escaped app storage"
                    }
                    target.parentFile?.mkdirs()
                    source.copyTo(target, overwrite = true)
                }
            }
        }
        return BackupModuleImportResult(moduleId, success = true, restoredCount = restored)
    }

    override fun computeFingerprint(context: BackupExportContext): String =
        BackupEncryptionManager.sha256Hex(exportData(context).dataJson)
}
