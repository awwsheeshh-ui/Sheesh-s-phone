package com.awwsheeshh.sheeshsphone.backup

import com.awwsheeshh.sheeshsphone.SheeshDatabaseHelper
import com.awwsheeshh.sheeshsphone.RumiAiReportStore
import com.awwsheeshh.sheeshsphone.rumi2.Rumi2BackupModule
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * Clean abstraction over Sheesh's Phone persistent stores (SQLite snapshots, KV store,
 * media tables, PIN hashes, Griply snapshots, and Rumi native SharedPreferences) so all 18 built-in
 * BackupModules work identically in production Android and JVM unit tests.
 */
interface BackupDataGateway {
    fun getSnapshot(scope: String, feature: String): SheeshDatabaseHelper.SnapshotRecord?
    fun putSnapshot(scope: String, feature: String, dataJson: String, revision: Int)
    fun listKvEntries(prefixFilters: List<String>, exactKeys: List<String> = emptyList()): Map<String, String>
    fun putKvEntry(scope: String, fullKey: String, value: String)
    fun getNotePin(scope: String): Triple<String, String, Int>?
    fun restoreNotePin(scope: String, salt: String, pinHash: String, iterations: Int)
    fun getOmnitrixSecurity(): OmnitrixSecurityBackupRecord?
    fun restoreOmnitrixSecurity(record: OmnitrixSecurityBackupRecord)

    fun listMedia(kind: String): List<SheeshDatabaseHelper.MediaItemRecord>
    fun upsertMedia(record: SheeshDatabaseHelper.MediaItemRecord): Long
    fun listJournalMedia(): List<SheeshDatabaseHelper.JournalMediaRecord>
    fun upsertJournalMedia(record: SheeshDatabaseHelper.JournalMediaRecord): Long

    fun exportRumiConfigJson(): JSONObject
    fun importRumiConfigJson(obj: JSONObject)
    fun exportRumiCustomizationsJson(): JSONObject
    fun importRumiCustomizationsJson(obj: JSONObject)
    fun exportRumiToolkitJson(): JSONObject
    fun importRumiToolkitJson(obj: JSONObject)
    fun exportRumiDailyReportsJson(scope: String): JSONObject
    fun importRumiDailyReportsJson(scope: String, obj: JSONObject): Boolean
    fun exportRumiAiDiagnosticsJson(scope: String): JSONObject
    fun importRumiAiDiagnosticsJson(scope: String, obj: JSONObject): Boolean

    /** Ordinary (non-private) Rumi memories + consent switches. Defaults keep older gateways/test fakes valid. */
    fun exportRumiMemoryJson(): JSONObject = JSONObject()
    fun importRumiMemoryJson(obj: JSONObject): Boolean = true
    fun exportRumi2StateJson(): JSONObject = JSONObject()
    fun importRumi2StateJson(obj: JSONObject, replaceMode: Boolean = false): Int = 0
    fun exportRumiRuntimeAttachments(): List<BackupAttachmentSpec> = emptyList()
    fun restoreRumiRuntimeFiles(extractedRoot: File): Boolean = true
}

data class OmnitrixSecurityBackupRecord(
    val salt: String,
    val pinHash: String,
    val iterations: Int,
    val lockEnabled: Boolean
)

/**
 * Registers all built-in Sheesh's Phone BackupModules and sequential migrations.
 */
object BackupBuiltinRegistrar {
    /**
     * Maps every `app_snapshots.feature` name in `sheesh_phone.db` to its owning BackupModule ID.
     * Used by regression tests to enforce the Future Feature Backup Rule.
     */
    val COVERED_SNAPSHOT_FEATURES: Map<String, String> = mapOf(
        "notes" to "notes",
        "todos" to "todos",
        "goals" to "goals",
        "claude_journal" to "journals",
        "claude_journal2" to "journals",
        "shytlyf" to "life_trackers",
        "sheeshlyf" to "life_trackers",
        "sheeshlyf2" to "life_trackers",
        "music_playlists" to "playlists",
        "griply" to "griply",
        "preferences" to "app_preferences"
    )

    val ALL_BUILTIN_MODULE_IDS: List<String> = listOf(
        "app_preferences",
        "notes",
        "todos",
        "goals",
        "journals",
        "life_trackers",
        "records",
        "music_library",
        "playlists",
        "gallery",
        "griply",
        "rumi_config",
        "rumi_customizations",
        "rumi_toolkit",
        "rumi_daily_reports",
        "rumi_ai_diagnostics",
        "rumi_memory",
        "rumi2_state"
    )

    fun registerAll(
        registry: BackupRegistry,
        migrationManager: BackupMigrationManager,
        gateway: BackupDataGateway
    ) {
        registry.register(AppPreferencesBackupModule(gateway))
        registry.register(NotesBackupModule(gateway))
        registry.register(TodosBackupModule(gateway))
        registry.register(GoalsBackupModule(gateway))
        registry.register(JournalsBackupModule(gateway))
        registry.register(LifeTrackersBackupModule(gateway))
        registry.register(RecordsBackupModule(gateway))
        registry.register(MusicLibraryBackupModule(gateway))
        registry.register(PlaylistsBackupModule(gateway))
        registry.register(GalleryBackupModule(gateway))
        registry.register(GriplyBackupModule(gateway))
        registry.register(RumiConfigBackupModule(gateway))
        registry.register(RumiCustomizationsBackupModule(gateway))
        registry.register(RumiToolkitBackupModule(gateway))
        registry.register(RumiDailyReportsBackupModule(gateway))
        registry.register(RumiAiDiagnosticsBackupModule(gateway))
        registry.register(RumiMemoryBackupModule(gateway))
        registry.register(Rumi2BackupModule(gateway))

        // Sequential schema migrations (supporting legacy V0 -> V1 upgrades cleanly)
        migrationManager.registerStep(NotesV0ToV1MigrationStep())
        migrationManager.registerStep(TodosV0ToV1MigrationStep())
        migrationManager.registerStep(RumiToolkitV0ToV1MigrationStep())
        migrationManager.registerStep(GriplyV0ToV1MigrationStep())
    }
}

private fun canonicalFingerprint(payloadJson: String): String =
    BackupEncryptionManager.sha256Hex(payloadJson)

private fun isJsonObject(raw: String): Boolean =
    runCatching { JSONObject(raw); true }.getOrDefault(false)

abstract class BaseJsonBackupModule(
    protected val gateway: BackupDataGateway
) : BackupModule {
    override fun validatePayload(
        payload: BackupModulePayload,
        manifestEntry: BackupModuleManifestEntry
    ): BackupValidationResult {
        if (payload.dataJson.isBlank()) {
            return BackupValidationResult(false, errors = listOf("Payload JSON is empty."))
        }
        if (!isJsonObject(payload.dataJson)) {
            return BackupValidationResult(false, errors = listOf("Payload is not a valid JSON object."))
        }
        if (manifestEntry.schemaVersion < 0) {
            return BackupValidationResult(false, errors = listOf("Invalid negative schema_version."))
        }
        return BackupValidationResult(true)
    }

    override fun migratePayload(
        payload: BackupModulePayload,
        fromSchemaVersion: Int,
        toSchemaVersion: Int
    ): BackupMigrationResult {
        if (fromSchemaVersion <= toSchemaVersion) {
            return BackupMigrationResult(
                success = true,
                payload = payload.copy(schemaVersion = toSchemaVersion),
                fromSchemaVersion = fromSchemaVersion,
                toSchemaVersion = toSchemaVersion,
                stepsApplied = listOf("Normalized schema v$fromSchemaVersion -> v$toSchemaVersion")
            )
        }
        return BackupMigrationResult(
            success = false,
            payload = payload,
            fromSchemaVersion = fromSchemaVersion,
            toSchemaVersion = toSchemaVersion,
            error = "Cannot downgrade schema v$fromSchemaVersion to v$toSchemaVersion"
        )
    }

    override fun computeFingerprint(context: BackupExportContext): String {
        val exported = exportData(context.copy(includeMediaFiles = false))
        return canonicalFingerprint(exported.dataJson)
    }
}

private fun putSnapshotBundle(
    root: JSONObject,
    gateway: BackupDataGateway,
    scope: String,
    feature: String
): Int {
    val snap = gateway.getSnapshot(scope, feature) ?: return 0
    val data = snap.data ?: return 0
    root.put("snapshot_$feature", JSONObject().apply {
        put("data", data)
        put("revision", snap.revision)
        put("updated_at", snap.updatedAt)
    })
    return countJsonItems(data)
}

private fun restoreSnapshotBundle(
    root: JSONObject,
    gateway: BackupDataGateway,
    scope: String,
    feature: String
): Int {
    val snapObj = root.optJSONObject("snapshot_$feature") ?: return 0
    val data = snapObj.optString("data", "")
    if (data.isEmpty()) return 0
    val rev = snapObj.optInt("revision", 1)
    gateway.putSnapshot(scope, feature, data, rev)
    return countJsonItems(data)
}

private fun countJsonItems(raw: String): Int {
    return runCatching {
        val trimmed = raw.trim()
        when {
            trimmed.startsWith("[") -> JSONArray(trimmed).length()
            trimmed.startsWith("{") -> {
                val obj = JSONObject(trimmed)
                var total = 0
                val keys = obj.keys()
                while (keys.hasNext()) {
                    val v = obj.opt(keys.next())
                    total += if (v is JSONArray) v.length() else 1
                }
                maxOf(total, 1)
            }
            trimmed.isNotEmpty() -> 1
            else -> 0
        }
    }.getOrDefault(if (raw.isNotBlank()) 1 else 0)
}

private fun JSONObject.putKvMap(kv: Map<String, String>) {
    val kvObj = JSONObject()
    kv.toSortedMap().forEach { (k, v) -> kvObj.put(k, v) }
    put("kv", kvObj)
}

private fun restoreKvMap(root: JSONObject, gateway: BackupDataGateway, scope: String): Int {
    val kvObj = root.optJSONObject("kv") ?: return 0
    var count = 0
    val keys = kvObj.keys()
    while (keys.hasNext()) {
        val k = keys.next()
        gateway.putKvEntry(scope, k, kvObj.optString(k, ""))
        count++
    }
    return count
}

// ---- 1. App Preferences & Core State ---------------------------------------
class AppPreferencesBackupModule(gateway: BackupDataGateway) : BaseJsonBackupModule(gateway) {
    override val moduleId = "app_preferences"
    override val displayName = "Phone Settings, Launcher & Widgets"
    override val moduleVersion = 1
    override val schemaVersion = 1
    override val priority = 10
    override val required = true

    private val kvPrefixes = listOf(
        "shytphone-launcher-layout",
        "shytphone-widget-todo",
        "shytphone-countdown",
        "shytphone-clock-widget",
        "shytphone-widget-gallery",
        "shytphone-removed-home-apps",
        "shytphone-browser-bookmarks",
        "shytphone-recent-apps",
        "shytphone-notes-view-mode",
        "shytphone-rumi-daily",
        "shytphone-refocus",
        "shytphone-phone-ui",
        "shytphone-preferences-sync",
        "shytphone:simulated-notifications",
        "shytphone:simulated-quick-settings",
        "sheeshphone:local-profile",
        "sheeshphone:local-security"
    )

    override fun exportData(context: BackupExportContext): BackupModulePayload {
        val root = JSONObject()
        var count = putSnapshotBundle(root, gateway, context.scope, "preferences")
        val kv = gateway.listKvEntries(kvPrefixes)
        root.putKvMap(kv)
        count += kv.size

        val sec = gateway.getOmnitrixSecurity()
        if (sec != null) {
            // Salted PBKDF2 hash only — never plaintext PIN
            root.put("omnitrix_security", JSONObject().apply {
                put("salt", sec.salt)
                put("pin_hash", sec.pinHash)
                put("iterations", sec.iterations)
                put("lock_enabled", sec.lockEnabled)
            })
            count++
        }

        return BackupModulePayload(
            moduleId = moduleId,
            moduleVersion = moduleVersion,
            schemaVersion = schemaVersion,
            dataJson = root.toString(),
            recordCount = count
        )
    }

    override fun importData(context: BackupImportContext, payload: BackupModulePayload): BackupModuleImportResult {
        val obj = JSONObject(payload.dataJson)
        var restored = restoreSnapshotBundle(obj, gateway, context.scope, "preferences")
        restored += restoreKvMap(obj, gateway, context.scope)
        val secObj = obj.optJSONObject("omnitrix_security")
        if (secObj != null && secObj.optString("pin_hash", "").isNotEmpty()) {
            gateway.restoreOmnitrixSecurity(
                OmnitrixSecurityBackupRecord(
                    salt = secObj.getString("salt"),
                    pinHash = secObj.getString("pin_hash"),
                    iterations = secObj.optInt("iterations", 120_000),
                    lockEnabled = secObj.optBoolean("lock_enabled", false)
                )
            )
            restored++
        }
        return BackupModuleImportResult(moduleId = moduleId, success = true, restoredCount = restored)
    }
}

// ---- 2. Notes & Secret Notes -----------------------------------------------
class NotesBackupModule(gateway: BackupDataGateway) : BaseJsonBackupModule(gateway) {
    override val moduleId = "notes"
    override val displayName = "Notes & Secret Notes"
    override val moduleVersion = 1
    override val schemaVersion = 1
    override val priority = 20
    override val required = true

    override fun exportData(context: BackupExportContext): BackupModulePayload {
        val root = JSONObject()
        var count = putSnapshotBundle(root, gateway, context.scope, "notes")
        val kv = gateway.listKvEntries(
            listOf("shytphone-notes", "shytphone-note-settings", "sheeshphone-note-settings")
        )
        root.putKvMap(kv)
        count += kv.size

        val pin = gateway.getNotePin(context.scope)
        if (pin != null) {
            root.put("note_pin_hash", JSONObject().apply {
                put("salt", pin.first)
                put("pin_hash", pin.second)
                put("iterations", pin.third)
            })
            count++
        }
        return BackupModulePayload(moduleId, moduleVersion, schemaVersion, root.toString(), count)
    }

    override fun importData(context: BackupImportContext, payload: BackupModulePayload): BackupModuleImportResult {
        val obj = JSONObject(payload.dataJson)
        var count = restoreSnapshotBundle(obj, gateway, context.scope, "notes")
        count += restoreKvMap(obj, gateway, context.scope)
        val pinObj = obj.optJSONObject("note_pin_hash")
        if (pinObj != null && pinObj.optString("pin_hash", "").isNotEmpty()) {
            gateway.restoreNotePin(
                scope = context.scope,
                salt = pinObj.getString("salt"),
                pinHash = pinObj.getString("pin_hash"),
                iterations = pinObj.optInt("iterations", 120_000)
            )
            count++
        }
        return BackupModuleImportResult(moduleId, true, count)
    }
}

class NotesV0ToV1MigrationStep : BackupSchemaMigrationStep {
    override val moduleId = "notes"
    override val fromSchemaVersion = 0
    override val toSchemaVersion = 1
    override val description = "Wrap legacy V0 notes array into snapshot_notes envelope with default timestamps"

    override fun migrate(payload: BackupModulePayload): BackupModulePayload {
        val raw = JSONObject(payload.dataJson)
        if (!raw.has("snapshot_notes") && raw.has("notes")) {
            val arr = raw.optJSONArray("notes") ?: JSONArray()
            val normalized = JSONArray()
            for (i in 0 until arr.length()) {
                val item = arr.optJSONObject(i) ?: continue
                if (!item.has("pinned")) item.put("pinned", false)
                if (!item.has("archived")) item.put("archived", false)
                if (!item.has("secret")) item.put("secret", false)
                normalized.put(item)
            }
            raw.put("snapshot_notes", JSONObject().apply {
                put("data", normalized.toString())
                put("revision", 1)
            })
            raw.remove("notes")
        }
        return payload.copy(schemaVersion = 1, dataJson = raw.toString())
    }
}

// ---- 3. Todos --------------------------------------------------------------
class TodosBackupModule(gateway: BackupDataGateway) : BaseJsonBackupModule(gateway) {
    override val moduleId = "todos"
    override val displayName = "To-Do Lists & Tasks"
    override val moduleVersion = 1
    override val schemaVersion = 1
    override val priority = 25
    override val required = true

    override fun exportData(context: BackupExportContext): BackupModulePayload {
        val root = JSONObject()
        val count = putSnapshotBundle(root, gateway, context.scope, "todos")
        val kv = gateway.listKvEntries(listOf("shytphone-todos"))
        root.putKvMap(kv)
        return BackupModulePayload(moduleId, moduleVersion, schemaVersion, root.toString(), count + kv.size)
    }

    override fun importData(context: BackupImportContext, payload: BackupModulePayload): BackupModuleImportResult {
        val obj = JSONObject(payload.dataJson)
        var count = restoreSnapshotBundle(obj, gateway, context.scope, "todos")
        count += restoreKvMap(obj, gateway, context.scope)
        return BackupModuleImportResult(moduleId, true, count)
    }
}

class TodosV0ToV1MigrationStep : BackupSchemaMigrationStep {
    override val moduleId = "todos"
    override val fromSchemaVersion = 0
    override val toSchemaVersion = 1
    override val description = "Migrate V0 todo items array into V1 snapshot_todos container"

    override fun migrate(payload: BackupModulePayload): BackupModulePayload {
        val raw = JSONObject(payload.dataJson)
        if (!raw.has("snapshot_todos") && raw.has("items")) {
            raw.put("snapshot_todos", JSONObject().apply {
                put("data", (raw.optJSONArray("items") ?: JSONArray()).toString())
                put("revision", 1)
            })
            raw.remove("items")
        }
        return payload.copy(schemaVersion = 1, dataJson = raw.toString())
    }
}

// ---- 4. Goals --------------------------------------------------------------
class GoalsBackupModule(gateway: BackupDataGateway) : BaseJsonBackupModule(gateway) {
    override val moduleId = "goals"
    override val displayName = "Goals & Linked Tasks"
    override val moduleVersion = 1
    override val schemaVersion = 1
    override val priority = 30
    override val required = true

    override fun exportData(context: BackupExportContext): BackupModulePayload {
        val root = JSONObject()
        var count = putSnapshotBundle(root, gateway, context.scope, "goals")
        val kv = gateway.listKvEntries(listOf("shytphone-goals", "shytphone-goal-tasks"))
        root.putKvMap(kv)
        count += kv.size
        return BackupModulePayload(moduleId, moduleVersion, schemaVersion, root.toString(), count)
    }

    override fun importData(context: BackupImportContext, payload: BackupModulePayload): BackupModuleImportResult {
        val obj = JSONObject(payload.dataJson)
        var count = restoreSnapshotBundle(obj, gateway, context.scope, "goals")
        count += restoreKvMap(obj, gateway, context.scope)
        return BackupModuleImportResult(moduleId, true, count)
    }
}

// ---- 5. Journals & Journal Media -------------------------------------------
class JournalsBackupModule(gateway: BackupDataGateway) : BaseJsonBackupModule(gateway) {
    override val moduleId = "journals"
    override val displayName = "Journal Pages & Drawings"
    override val moduleVersion = 1
    override val schemaVersion = 1
    override val priority = 35
    override val required = true

    override fun exportData(context: BackupExportContext): BackupModulePayload {
        val root = JSONObject()
        var count = putSnapshotBundle(root, gateway, context.scope, "claude_journal")
        count += putSnapshotBundle(root, gateway, context.scope, "claude_journal2")
        val kv = gateway.listKvEntries(listOf("claude-journal", "shytphone-journal"))
        root.putKvMap(kv)
        count += kv.size

        val journalMedia = gateway.listJournalMedia()
        val mediaArr = JSONArray()
        val attachments = mutableListOf<BackupAttachmentSpec>()

        journalMedia.forEach { item ->
            val src = File(item.filePath)
            val relPath = "journal/${item.id}_${src.name.ifBlank { "media.bin" }}"
            val exists = src.exists() && src.isFile
            val sha = if (exists) BackupEncryptionManager.sha256Hex(src.readBytes()) else ""
            if (context.includeMediaFiles && exists) {
                attachments.add(
                    BackupAttachmentSpec(
                        relativePath = relPath,
                        sourceFile = src,
                        mimeType = item.mimeType,
                        sha256 = sha,
                        sizeBytes = src.length()
                    )
                )
            }
            mediaArr.put(JSONObject().apply {
                put("id", item.id)
                put("file_path", item.filePath)
                put("relative_path", relPath)
                put("mime_type", item.mimeType)
                put("file_size", item.fileSize)
                put("created_at", item.createdAt)
            })
            count++
        }
        root.put("journal_media", mediaArr)

        return BackupModulePayload(
            moduleId = moduleId,
            moduleVersion = moduleVersion,
            schemaVersion = schemaVersion,
            dataJson = root.toString(),
            recordCount = count,
            attachments = attachments
        )
    }

    override fun importData(context: BackupImportContext, payload: BackupModulePayload): BackupModuleImportResult {
        val obj = JSONObject(payload.dataJson)
        var count = restoreSnapshotBundle(obj, gateway, context.scope, "claude_journal")
        count += restoreSnapshotBundle(obj, gateway, context.scope, "claude_journal2")
        count += restoreKvMap(obj, gateway, context.scope)
        val mediaArr = obj.optJSONArray("journal_media") ?: JSONArray()
        val journalDir = File(context.mediaRootDir, "journal").apply { mkdirs() }

        for (i in 0 until mediaArr.length()) {
            val m = mediaArr.getJSONObject(i)
            val relPath = m.optString("relative_path", "")
            var finalPath = m.optString("file_path", "")
            if (context.restoreMediaFiles && relPath.isNotEmpty()) {
                val extracted = File(context.extractedFilesDir, relPath)
                if (extracted.exists()) {
                    val dest = File(journalDir, extracted.name)
                    extracted.copyTo(dest, overwrite = true)
                    finalPath = dest.absolutePath
                }
            }
            gateway.upsertJournalMedia(
                SheeshDatabaseHelper.JournalMediaRecord(
                    id = m.optLong("id", 0L),
                    filePath = finalPath,
                    mimeType = m.optString("mime_type", "image/jpeg"),
                    fileSize = m.optLong("file_size", 0L),
                    createdAt = m.optLong("created_at", System.currentTimeMillis() / 1000L)
                )
            )
            count++
        }
        return BackupModuleImportResult(moduleId, true, count)
    }
}

// ---- 6. Life Trackers (Shyt Lyf / Sheesh Lyf / Sheesh Lyf 2) ---------------
class LifeTrackersBackupModule(gateway: BackupDataGateway) : BaseJsonBackupModule(gateway) {
    override val moduleId = "life_trackers"
    override val displayName = "Sheesh's Lyf, Lyf 2 & Habits"
    override val moduleVersion = 1
    override val schemaVersion = 1
    override val priority = 40

    override fun exportData(context: BackupExportContext): BackupModulePayload {
        val root = JSONObject()
        var count = 0
        count += putSnapshotBundle(root, gateway, context.scope, "shytlyf")
        count += putSnapshotBundle(root, gateway, context.scope, "sheeshlyf")
        count += putSnapshotBundle(root, gateway, context.scope, "sheeshlyf2")
        val kv = gateway.listKvEntries(listOf("shytlyf", "sheesh-lyf", "sheeshlyf"))
        root.putKvMap(kv)
        count += kv.size
        return BackupModulePayload(moduleId, moduleVersion, schemaVersion, root.toString(), count)
    }

    override fun importData(context: BackupImportContext, payload: BackupModulePayload): BackupModuleImportResult {
        val obj = JSONObject(payload.dataJson)
        var count = 0
        count += restoreSnapshotBundle(obj, gateway, context.scope, "shytlyf")
        count += restoreSnapshotBundle(obj, gateway, context.scope, "sheeshlyf")
        count += restoreSnapshotBundle(obj, gateway, context.scope, "sheeshlyf2")
        count += restoreKvMap(obj, gateway, context.scope)
        return BackupModuleImportResult(moduleId, true, count)
    }
}

// ---- 7. Progress Records ---------------------------------------------------
class RecordsBackupModule(gateway: BackupDataGateway) : BaseJsonBackupModule(gateway) {
    override val moduleId = "records"
    override val displayName = "Syllabus Tracker & Metric Records"
    override val moduleVersion = 2
    override val schemaVersion = 1
    override val priority = 45

    override fun exportData(context: BackupExportContext): BackupModulePayload {
        val root = JSONObject()
        // The Syllabus Tracker (formerly Records) writes the account-scoped
        // `progress-records-v1` key. That key carries syllabus chapters, task
        // templates, subject defaults and Goal/To-do link metadata, so it is
        // exported verbatim; the legacy `shytphone-records` prefix is kept for
        // older installs. Both match the raw or scope-stripped key.
        val kv = gateway.listKvEntries(listOf("shytphone-records", "progress-records-v1"))
        root.putKvMap(kv)
        val count = kv.values.sumOf { countJsonItems(it) }
        return BackupModulePayload(moduleId, moduleVersion, schemaVersion, root.toString(), count)
    }

    override fun importData(context: BackupImportContext, payload: BackupModulePayload): BackupModuleImportResult {
        val obj = JSONObject(payload.dataJson)
        val count = restoreKvMap(obj, gateway, context.scope)
        return BackupModuleImportResult(moduleId, true, count)
    }
}

// ---- 8. Music Library ------------------------------------------------------
class MusicLibraryBackupModule(gateway: BackupDataGateway) : BaseJsonBackupModule(gateway) {
    override val moduleId = "music_library"
    override val displayName = "Music Library & Audio Tracks"
    override val moduleVersion = 1
    override val schemaVersion = 1
    override val priority = 50

    override fun exportData(context: BackupExportContext): BackupModulePayload {
        val root = JSONObject()
        val kv = gateway.listKvEntries(listOf("shytphone.music", "shytphone-music"))
        root.putKvMap(kv)
        val items = gateway.listMedia("music")
        val arr = JSONArray()
        val attachments = mutableListOf<BackupAttachmentSpec>()

        items.forEach { rec ->
            val src = File(rec.filePath)
            val safeName = src.name.ifBlank { rec.fileName.ifBlank { "track_${rec.id}.mp3" } }
            val relPath = "music/${rec.id}_$safeName"
            val exists = src.exists() && src.isFile
            if (context.includeMediaFiles && exists) {
                attachments.add(
                    BackupAttachmentSpec(
                        relativePath = relPath,
                        sourceFile = src,
                        mimeType = rec.mimeType,
                        sha256 = rec.contentHash.ifBlank { BackupEncryptionManager.sha256Hex(src.readBytes()) },
                        sizeBytes = src.length()
                    )
                )
            }
            arr.put(mediaRecordToJson(rec, relPath))
        }
        root.put("tracks", arr)
        return BackupModulePayload(moduleId, moduleVersion, schemaVersion, root.toString(), items.size + kv.size, attachments)
    }

    override fun importData(context: BackupImportContext, payload: BackupModulePayload): BackupModuleImportResult {
        val obj = JSONObject(payload.dataJson)
        var count = restoreKvMap(obj, gateway, context.scope)
        val arr = obj.optJSONArray("tracks") ?: JSONArray()
        val musicDir = File(context.mediaRootDir, "music").apply { mkdirs() }

        for (i in 0 until arr.length()) {
            val m = arr.getJSONObject(i)
            val relPath = m.optString("relative_path", "")
            var finalPath = m.optString("file_path", "")
            if (context.restoreMediaFiles && relPath.isNotEmpty()) {
                val extracted = File(context.extractedFilesDir, relPath)
                if (extracted.exists()) {
                    val dest = File(musicDir, extracted.name)
                    extracted.copyTo(dest, overwrite = true)
                    finalPath = dest.absolutePath
                }
            }
            gateway.upsertMedia(jsonToMediaRecord(m, "music", finalPath))
            count++
        }
        return BackupModuleImportResult(moduleId, true, count)
    }
}

// ---- 9. Playlists ----------------------------------------------------------
class PlaylistsBackupModule(gateway: BackupDataGateway) : BaseJsonBackupModule(gateway) {
    override val moduleId = "playlists"
    override val displayName = "Music Playlists"
    override val moduleVersion = 1
    override val schemaVersion = 1
    override val dependencies = listOf("music_library")
    override val priority = 55

    override fun exportData(context: BackupExportContext): BackupModulePayload {
        val root = JSONObject()
        val count = putSnapshotBundle(root, gateway, context.scope, "music_playlists")
        return BackupModulePayload(moduleId, moduleVersion, schemaVersion, root.toString(), count)
    }

    override fun importData(context: BackupImportContext, payload: BackupModulePayload): BackupModuleImportResult {
        val obj = JSONObject(payload.dataJson)
        val count = restoreSnapshotBundle(obj, gateway, context.scope, "music_playlists")
        return BackupModuleImportResult(moduleId, true, count)
    }
}

// ---- 10. Gallery -----------------------------------------------------------
class GalleryBackupModule(gateway: BackupDataGateway) : BaseJsonBackupModule(gateway) {
    override val moduleId = "gallery"
    override val displayName = "Gallery Photos"
    override val moduleVersion = 1
    override val schemaVersion = 1
    override val priority = 60

    override fun exportData(context: BackupExportContext): BackupModulePayload {
        val root = JSONObject()
        val items = gateway.listMedia("gallery")
        val arr = JSONArray()
        val attachments = mutableListOf<BackupAttachmentSpec>()

        items.forEach { rec ->
            val src = File(rec.filePath)
            val safeName = src.name.ifBlank { rec.fileName.ifBlank { "photo_${rec.id}.jpg" } }
            val relPath = "gallery/${rec.id}_$safeName"
            val exists = src.exists() && src.isFile
            if (context.includeMediaFiles && exists) {
                attachments.add(
                    BackupAttachmentSpec(
                        relativePath = relPath,
                        sourceFile = src,
                        mimeType = rec.mimeType,
                        sha256 = rec.contentHash.ifBlank { BackupEncryptionManager.sha256Hex(src.readBytes()) },
                        sizeBytes = src.length()
                    )
                )
            }
            arr.put(mediaRecordToJson(rec, relPath))
        }
        root.put("photos", arr)
        return BackupModulePayload(moduleId, moduleVersion, schemaVersion, root.toString(), items.size, attachments)
    }

    override fun importData(context: BackupImportContext, payload: BackupModulePayload): BackupModuleImportResult {
        val obj = JSONObject(payload.dataJson)
        val arr = obj.optJSONArray("photos") ?: JSONArray()
        val galleryDir = File(context.mediaRootDir, "gallery").apply { mkdirs() }
        var count = 0

        for (i in 0 until arr.length()) {
            val m = arr.getJSONObject(i)
            val relPath = m.optString("relative_path", "")
            var finalPath = m.optString("file_path", "")
            if (context.restoreMediaFiles && relPath.isNotEmpty()) {
                val extracted = File(context.extractedFilesDir, relPath)
                if (extracted.exists()) {
                    val dest = File(galleryDir, extracted.name)
                    extracted.copyTo(dest, overwrite = true)
                    finalPath = dest.absolutePath
                }
            }
            gateway.upsertMedia(jsonToMediaRecord(m, "gallery", finalPath))
            count++
        }
        return BackupModuleImportResult(moduleId, true, count)
    }
}

// ---- 11. Rumi Config & Companion Brain -------------------------------------
class RumiConfigBackupModule(gateway: BackupDataGateway) : BaseJsonBackupModule(gateway) {
    override val moduleId = "rumi_config"
    override val displayName = "Rumi Companion & Context Settings"
    override val moduleVersion = 1
    override val schemaVersion = 1
    override val priority = 70

    override fun exportData(context: BackupExportContext): BackupModulePayload {
        val root = JSONObject()
        root.put("native_config", gateway.exportRumiConfigJson())
        val kv = gateway.listKvEntries(listOf("shytphone:companion:v1"))
        root.putKvMap(kv)
        return BackupModulePayload(moduleId, moduleVersion, schemaVersion, root.toString(), 1 + kv.size)
    }

    override fun importData(context: BackupImportContext, payload: BackupModulePayload): BackupModuleImportResult {
        val obj = JSONObject(payload.dataJson)
        var count = 0
        obj.optJSONObject("native_config")?.let {
            gateway.importRumiConfigJson(it)
            count++
        }
        count += restoreKvMap(obj, gateway, context.scope)
        return BackupModuleImportResult(moduleId, true, count)
    }
}

// ---- 12. Rumi Customizations & App Profiles --------------------------------
class RumiCustomizationsBackupModule(gateway: BackupDataGateway) : BaseJsonBackupModule(gateway) {
    override val moduleId = "rumi_customizations"
    override val displayName = "Rumi App Profiles & Appearance"
    override val moduleVersion = 1
    override val schemaVersion = 1
    override val dependencies = listOf("rumi_config")
    override val priority = 75

    override fun exportData(context: BackupExportContext): BackupModulePayload {
        val root = gateway.exportRumiCustomizationsJson()
        val count = maxOf(1, root.optJSONArray("app_profiles")?.length() ?: 1)
        return BackupModulePayload(moduleId, moduleVersion, schemaVersion, root.toString(), count)
    }

    override fun importData(context: BackupImportContext, payload: BackupModulePayload): BackupModuleImportResult {
        val obj = JSONObject(payload.dataJson)
        gateway.importRumiCustomizationsJson(obj)
        return BackupModuleImportResult(moduleId, true, maxOf(1, obj.optJSONArray("app_profiles")?.length() ?: 1))
    }
}

// ---- 13. Rumi Radial Toolkit -----------------------------------------------
class RumiToolkitBackupModule(gateway: BackupDataGateway) : BaseJsonBackupModule(gateway) {
    override val moduleId = "rumi_toolkit"
    override val displayName = "Rumi Radial Toolkit Slots"
    override val moduleVersion = 1
    override val schemaVersion = 1
    override val dependencies = listOf("rumi_config")
    override val priority = 80

    override fun exportData(context: BackupExportContext): BackupModulePayload {
        val root = gateway.exportRumiToolkitJson()
        val count = root.optJSONArray("slots")?.length() ?: 6
        return BackupModulePayload(moduleId, moduleVersion, schemaVersion, root.toString(), count)
    }

    override fun importData(context: BackupImportContext, payload: BackupModulePayload): BackupModuleImportResult {
        val obj = JSONObject(payload.dataJson)
        gateway.importRumiToolkitJson(obj)
        return BackupModuleImportResult(moduleId, true, obj.optJSONArray("slots")?.length() ?: 6)
    }
}

class RumiDailyReportsBackupModule(gateway: BackupDataGateway) : BaseJsonBackupModule(gateway) {
    override val moduleId = "rumi_daily_reports"
    override val displayName = "Rumi Daily Reports & Pending Snapshots"
    override val moduleVersion = 1
    override val schemaVersion = 1
    override val dependencies = listOf("rumi_config")
    override val priority = 85

    override fun exportData(context: BackupExportContext): BackupModulePayload {
        val root = gateway.exportRumiDailyReportsJson(context.scope)
        val snapshots = root.optJSONObject("snapshots")?.length() ?: 0
        val reports = root.optJSONObject("reports")?.length() ?: 0
        return BackupModulePayload(moduleId, moduleVersion, schemaVersion, root.toString(), snapshots + reports)
    }

    override fun importData(context: BackupImportContext, payload: BackupModulePayload): BackupModuleImportResult {
        val ok = gateway.importRumiDailyReportsJson(context.scope, JSONObject(payload.dataJson))
        return BackupModuleImportResult(moduleId, ok, if (ok) payload.recordCount else 0,
            warnings = if (ok) emptyList() else listOf("Rumi report backup belongs to a different account or has an unsupported schema."))
    }
}

/**
 * Rumi's local-AI acceptance report and diagnostics state.
 *
 * The 2.59 GB model itself is deliberately NOT part of any backup: it is
 * re-downloadable, checksum-verified and excluded from Android's own backup via
 * `res/xml/rumi_ai_backup_rules.xml`. What is worth keeping is the evidence —
 * the phase-by-phase report that says whether on-device inference was verified
 * on a device, with its SoC, backend, latency and memory numbers.
 *
 * `passed` is recomputed from the phases on both save and import, and an
 * imported report is flagged as restored, so no backup can manufacture a green
 * acceptance gate for a device that never ran one.
 */
class RumiAiDiagnosticsBackupModule(gateway: BackupDataGateway) : BaseJsonBackupModule(gateway) {
    override val moduleId = "rumi_ai_diagnostics"
    override val displayName = "Rumi Local AI Diagnostics & Acceptance Report"
    override val moduleVersion = 1
    override val schemaVersion = RumiAiReportStore.SCHEMA_VERSION
    override val priority = 90

    override fun exportData(context: BackupExportContext): BackupModulePayload {
        val root = gateway.exportRumiAiDiagnosticsJson(context.scope)
        val phases = root.optJSONObject("report")?.optJSONArray("phases")?.length() ?: 0
        return BackupModulePayload(moduleId, moduleVersion, schemaVersion, root.toString(), phases)
    }

    override fun validatePayload(
        payload: BackupModulePayload,
        manifestEntry: BackupModuleManifestEntry
    ): BackupValidationResult {
        val base = super.validatePayload(payload, manifestEntry)
        if (!base.valid) return base
        if (manifestEntry.schemaVersion > RumiAiReportStore.SCHEMA_VERSION) {
            return BackupValidationResult(
                false,
                errors = listOf(
                    "Rumi AI diagnostics schema v${manifestEntry.schemaVersion} is newer than this build understands (v${RumiAiReportStore.SCHEMA_VERSION})."
                )
            )
        }
        return try {
            val root = JSONObject(payload.dataJson)
            if (RumiAiReportStore.isValidPayload(root)) BackupValidationResult(true)
            else BackupValidationResult(false, errors = listOf("Rumi AI diagnostics payload is missing its phase list."))
        } catch (t: Throwable) {
            BackupValidationResult(false, errors = listOf("Rumi AI diagnostics payload is not readable JSON: ${t.message}"))
        }
    }

    override fun importData(context: BackupImportContext, payload: BackupModulePayload): BackupModuleImportResult {
        val ok = gateway.importRumiAiDiagnosticsJson(context.scope, JSONObject(payload.dataJson))
        return BackupModuleImportResult(
            moduleId, ok, if (ok) payload.recordCount else 0,
            warnings = if (ok) listOf("Acceptance reports restored from a backup are marked as restored: they do not verify this device.")
            else listOf("Rumi AI diagnostics backup has an unsupported schema or is not a valid report.")
        )
    }
}

class RumiToolkitV0ToV1MigrationStep : BackupSchemaMigrationStep {
    override val moduleId = "rumi_toolkit"
    override val fromSchemaVersion = 0
    override val toSchemaVersion = 1
    override val description = "Add open_gesture default and enabled flag to legacy V0 toolkit slots"

    override fun migrate(payload: BackupModulePayload): BackupModulePayload {
        val obj = JSONObject(payload.dataJson)
        if (!obj.has("open_gesture")) obj.put("open_gesture", "double_tap")
        val slots = obj.optJSONArray("slots") ?: JSONArray()
        for (i in 0 until slots.length()) {
            val s = slots.optJSONObject(i) ?: continue
            if (!s.has("enabled")) s.put("enabled", true)
        }
        return payload.copy(schemaVersion = 1, dataJson = obj.toString())
    }
}

private fun mediaRecordToJson(rec: SheeshDatabaseHelper.MediaItemRecord, relPath: String): JSONObject {
    return JSONObject().apply {
        put("id", rec.id)
        put("kind", rec.kind)
        put("file_path", rec.filePath)
        put("relative_path", relPath)
        put("file_name", rec.fileName)
        put("mime_type", rec.mimeType)
        put("file_size", rec.fileSize)
        put("title", rec.title)
        put("artist", rec.artist)
        put("duration", rec.duration)
        put("caption", rec.caption)
        put("content_hash", rec.contentHash)
        put("created_at", rec.createdAt)
    }
}

private fun jsonToMediaRecord(m: JSONObject, defaultKind: String, finalPath: String): SheeshDatabaseHelper.MediaItemRecord {
    return SheeshDatabaseHelper.MediaItemRecord(
        id = m.optLong("id", 0L),
        kind = m.optString("kind", defaultKind),
        filePath = finalPath,
        fileName = m.optString("file_name", ""),
        mimeType = m.optString("mime_type", if (defaultKind == "music") "audio/mpeg" else "image/jpeg"),
        fileSize = m.optLong("file_size", 0L),
        title = m.optString("title", ""),
        artist = m.optString("artist", ""),
        duration = m.optInt("duration", 0),
        caption = m.optString("caption", ""),
        contentHash = m.optString("content_hash", ""),
        createdAt = m.optLong("created_at", System.currentTimeMillis() / 1000L)
    )
}


/**
 * Rumi long-term memory (ordinary partition only).
 *
 * Exports `memories` and the consent switches. It NEVER exports private/sensitive memories, the
 * review inbox, chat history, nudge state, the outbox or "don't suggest again" text: those live in
 * noBackupFilesDir (see RumiCollections). Import merges by id (newer updatedAt wins), drops any
 * item flagged private/sensitive, and never turns implicit learning ON from a backup.
 */
class RumiMemoryBackupModule(gateway: BackupDataGateway) : BaseJsonBackupModule(gateway) {
    override val moduleId = "rumi_memory"
    override val displayName = "Rumi Memories (ordinary only; private memories are never backed up)"
    override val moduleVersion = 1
    override val schemaVersion = 1
    override val priority = 95

    override fun exportData(context: BackupExportContext): BackupModulePayload {
        val root = gateway.exportRumiMemoryJson()
        return BackupModulePayload(moduleId, moduleVersion, schemaVersion, root.toString(), root.optJSONArray("memories")?.length() ?: 0)
    }

    override fun importData(context: BackupImportContext, payload: BackupModulePayload): BackupModuleImportResult {
        val ok = gateway.importRumiMemoryJson(JSONObject(payload.dataJson))
        return BackupModuleImportResult(moduleId, ok, if (ok) payload.recordCount else 0,
            warnings = if (ok) emptyList() else listOf("Rumi memory backup could not be applied."))
    }
}
