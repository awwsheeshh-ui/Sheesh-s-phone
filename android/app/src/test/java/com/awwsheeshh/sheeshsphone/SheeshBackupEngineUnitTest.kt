package com.awwsheeshh.sheeshsphone

import com.awwsheeshh.sheeshsphone.backup.BackupBuiltinRegistrar
import com.awwsheeshh.sheeshsphone.backup.BackupChainState
import com.awwsheeshh.sheeshsphone.backup.BackupCreateOptions
import com.awwsheeshh.sheeshsphone.backup.BackupDataGateway
import com.awwsheeshh.sheeshsphone.backup.BackupEncryptionManager
import com.awwsheeshh.sheeshsphone.backup.BackupExportContext
import com.awwsheeshh.sheeshsphone.backup.BackupFormat
import com.awwsheeshh.sheeshsphone.backup.BackupImportContext
import com.awwsheeshh.sheeshsphone.backup.BackupManifest
import com.awwsheeshh.sheeshsphone.backup.BackupMetadataStore
import com.awwsheeshh.sheeshsphone.backup.BackupMigrationManager
import com.awwsheeshh.sheeshsphone.backup.BackupMigrationResult
import com.awwsheeshh.sheeshsphone.backup.BackupModule
import com.awwsheeshh.sheeshsphone.backup.BackupModuleImportResult
import com.awwsheeshh.sheeshsphone.backup.BackupModuleManifestEntry
import com.awwsheeshh.sheeshsphone.backup.BackupModulePayload
import com.awwsheeshh.sheeshsphone.backup.BackupProviderException
import com.awwsheeshh.sheeshsphone.backup.BackupRegistry
import com.awwsheeshh.sheeshsphone.backup.BackupRestoreManager
import com.awwsheeshh.sheeshsphone.backup.BackupRestoreOptions
import com.awwsheeshh.sheeshsphone.backup.BackupSchemaMigrationStep
import com.awwsheeshh.sheeshsphone.backup.BackupSerializer
import com.awwsheeshh.sheeshsphone.backup.BackupTransactionRunner
import com.awwsheeshh.sheeshsphone.backup.BackupType
import com.awwsheeshh.sheeshsphone.backup.BackupValidationResult
import com.awwsheeshh.sheeshsphone.backup.BackupValidator
import com.awwsheeshh.sheeshsphone.backup.BackupEngine
import com.awwsheeshh.sheeshsphone.backup.DriveAuthClient
import com.awwsheeshh.sheeshsphone.backup.DriveAuthStatus
import com.awwsheeshh.sheeshsphone.backup.DriveRemoteFile
import com.awwsheeshh.sheeshsphone.backup.DriveRestClient
import com.awwsheeshh.sheeshsphone.backup.GoogleDriveBackupProvider
import com.awwsheeshh.sheeshsphone.backup.GriplyBackupModule
import com.awwsheeshh.sheeshsphone.backup.InMemoryDeviceKeyProvider
import com.awwsheeshh.sheeshsphone.backup.LocalBackupProvider
import com.awwsheeshh.sheeshsphone.backup.ModuleSchemaStateStore
import com.awwsheeshh.sheeshsphone.backup.OmnitrixSecurityBackupRecord
import com.awwsheeshh.sheeshsphone.backup.PreservedUnknownModuleEntry
import com.awwsheeshh.sheeshsphone.backup.MxProBackupModule
import com.awwsheeshh.sheeshsphone.backup.RecordsBackupModule
import com.awwsheeshh.sheeshsphone.backup.UnknownModuleStore
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.zip.ZipEntry
import java.util.zip.ZipFile
import java.util.zip.ZipOutputStream

class SheeshBackupEngineUnitTest {

    @get:Rule
    val tempFolder = TemporaryFolder()

    // ---- Test Harness / In-Memory Transactional Gateway --------------------
    private class InMemoryBackupGateway : BackupDataGateway {
        val snapshots = linkedMapOf<Pair<String, String>, SheeshDatabaseHelper.SnapshotRecord>()
        val kv = linkedMapOf<String, String>()
        var notePin: Triple<String, String, Int>? = null
        var omnitrixSec: OmnitrixSecurityBackupRecord? = null
        val media = linkedMapOf<Long, SheeshDatabaseHelper.MediaItemRecord>()
        val journalMedia = linkedMapOf<Long, SheeshDatabaseHelper.JournalMediaRecord>()
        var rumiConfig = JSONObject().put("enabled", true).put("speechBubbles", true)
        var rumiCustom = JSONObject().put("mood", "happy").put("home_profile", JSONObject()
            .put("ownerAccountId", "123").put("rumiName", "Mochi").put("userName", "Backup User")
            .put("personalities", JSONArray().put("sweet").put("curious"))
            .put("wardrobe", JSONObject().put("headwear", "beanie").put("outfit", "hoodie"))
            .put("outfits", JSONArray().put(JSONObject().put("name", "Cozy").put("wardrobe", JSONObject().put("glasses", "round")))))
            .put("app_profiles", JSONArray())
        var rumiToolkit = JSONObject().put("open_gesture", "double_tap").put("slots", JSONArray().put(JSONObject().put("actionId", "quick_note").put("enabled", true)))
        var rumiDailyReports = JSONObject().put("version", 1).put("snapshots", JSONObject()).put("reports", JSONObject())

        fun copyStateFrom(other: InMemoryBackupGateway) {
            snapshots.clear(); snapshots.putAll(other.snapshots)
            kv.clear(); kv.putAll(other.kv)
            notePin = other.notePin
            omnitrixSec = other.omnitrixSec
            media.clear(); media.putAll(other.media)
            journalMedia.clear(); journalMedia.putAll(other.journalMedia)
            rumiConfig = JSONObject(other.rumiConfig.toString())
            rumiCustom = JSONObject(other.rumiCustom.toString())
            rumiToolkit = JSONObject(other.rumiToolkit.toString())
            rumiDailyReports = JSONObject(other.rumiDailyReports.toString())
        }

        fun cloneGateway(): InMemoryBackupGateway = InMemoryBackupGateway().also { it.copyStateFrom(this) }

        override fun getSnapshot(scope: String, feature: String) = snapshots[scope to feature]
        override fun putSnapshot(scope: String, feature: String, dataJson: String, revision: Int) {
            snapshots[scope to feature] = SheeshDatabaseHelper.SnapshotRecord(dataJson, revision, 1000L)
        }
        override fun listKvEntries(prefixFilters: List<String>, exactKeys: List<String>): Map<String, String> {
            return kv.filterKeys { k ->
                val stripped = k.removePrefix("shytphone:user:1:")
                prefixFilters.any { k.startsWith(it) || stripped.startsWith(it) } || exactKeys.any { k == it || stripped == it }
            }
        }
        override fun putKvEntry(scope: String, fullKey: String, value: String) { kv[fullKey] = value }
        override fun getNotePin(scope: String) = notePin
        override fun restoreNotePin(scope: String, salt: String, pinHash: String, iterations: Int) {
            notePin = Triple(salt, pinHash, iterations)
        }
        override fun getOmnitrixSecurity() = omnitrixSec
        override fun restoreOmnitrixSecurity(record: OmnitrixSecurityBackupRecord) { omnitrixSec = record }
        override fun listMedia(kind: String) = media.values.filter { it.kind == kind }.sortedBy { it.id }
        override fun upsertMedia(record: SheeshDatabaseHelper.MediaItemRecord): Long {
            val existing = media.values.firstOrNull { it.kind == record.kind && record.contentHash.isNotEmpty() && it.contentHash == record.contentHash }
            val id = existing?.id ?: record.id
            media[id] = record.copy(id = id)
            return id
        }
        override fun listJournalMedia() = journalMedia.values.sortedBy { it.id }
        override fun upsertJournalMedia(record: SheeshDatabaseHelper.JournalMediaRecord): Long {
            journalMedia[record.id] = record
            return record.id
        }
        override fun exportRumiConfigJson() = JSONObject(rumiConfig.toString())
        override fun importRumiConfigJson(obj: JSONObject) { rumiConfig = JSONObject(obj.toString()) }
        override fun exportRumiCustomizationsJson() = JSONObject(rumiCustom.toString())
        override fun importRumiCustomizationsJson(obj: JSONObject) { rumiCustom = JSONObject(obj.toString()) }
        override fun exportRumiToolkitJson() = JSONObject(rumiToolkit.toString())
        override fun importRumiToolkitJson(obj: JSONObject) { rumiToolkit = JSONObject(obj.toString()) }
        override fun exportRumiDailyReportsJson(scope: String) = JSONObject(rumiDailyReports.toString())
        override fun importRumiDailyReportsJson(scope: String, obj: JSONObject): Boolean { rumiDailyReports = JSONObject(obj.toString()); return true }
    }

    private class InMemoryMetaStore : BackupMetadataStore {
        var chain = BackupChainState()
        var lastRestoreTs = 0L
        var lastRestoreId: String? = null
        var lastErr: String? = null
        var lastStatus = "Ready"
        override fun loadChainState() = chain
        override fun saveChainState(state: BackupChainState) { chain = state }
        override fun recordRestoreEvent(backupId: String, timestamp: Long, summary: String) {
            lastRestoreTs = timestamp; lastRestoreId = backupId
        }
        override fun getLastRestoreInfo() = lastRestoreTs to lastRestoreId
        override fun getLastBackupError() = lastErr
        override fun setLastBackupError(error: String?) { lastErr = error }
        override fun getLastBackupStatus() = lastStatus
        override fun setLastBackupStatus(status: String) { lastStatus = status }
    }

    private class InMemoryUnknownStore : UnknownModuleStore {
        val stored = linkedMapOf<String, PreservedUnknownModuleEntry>()
        override fun saveUnknownModule(moduleId: String, schemaVersion: Int, payloadJson: String, sourceBackupId: String) {
            stored[moduleId] = PreservedUnknownModuleEntry(moduleId, schemaVersion, payloadJson, sourceBackupId)
        }
        override fun listUnknownModules() = stored.values.toList()
    }

    private class InMemorySchemaStore : ModuleSchemaStateStore {
        val schemas = linkedMapOf<String, Int>()
        override fun saveSchemaState(moduleId: String, moduleVersion: Int, schemaVersion: Int, fingerprint: String) {
            schemas[moduleId] = schemaVersion
        }
    }

    private data class TestHarness(
        val root: File,
        val gateway: InMemoryBackupGateway,
        val registry: BackupRegistry,
        val migrationManager: BackupMigrationManager,
        val metadataStore: InMemoryMetaStore,
        val unknownStore: InMemoryUnknownStore,
        val schemaStore: InMemorySchemaStore,
        val localProvider: LocalBackupProvider,
        val engine: BackupEngine,
        val clock: () -> Long
    )

    private fun buildHarness(
        driveAuth: DriveAuthClient? = null,
        driveRest: DriveRestClient? = null,
        initialTime: Long = 1_700_000_000_000L
    ): TestHarness {
        var now = initialTime
        val clock: () -> Long = { now += 1000L; now }
        val root = tempFolder.newFolder()
        val backupsDir = File(root, "backups")
        val workDir = File(root, "work")
        val mediaRoot = File(root, "media").apply { mkdirs() }
        val gateway = InMemoryBackupGateway()
        val registry = BackupRegistry()
        val migrationManager = BackupMigrationManager()
        BackupBuiltinRegistrar.registerAll(registry, migrationManager, gateway)

        val enc = BackupEncryptionManager(InMemoryDeviceKeyProvider())
        val serializer = BackupSerializer(enc)
        val validator = BackupValidator(registry)
        val metaStore = InMemoryMetaStore()
        val unknownStore = InMemoryUnknownStore()
        val schemaStore = InMemorySchemaStore()
        val localProvider = LocalBackupProvider(backupsDir, serializer)
        val driveProvider = if (driveAuth != null && driveRest != null) GoogleDriveBackupProvider(driveAuth, driveRest) else null

        val txRunner = object : BackupTransactionRunner {
            override fun runInTransaction(block: () -> Unit) {
                val snap = gateway.cloneGateway()
                try {
                    block()
                } catch (t: Throwable) {
                    gateway.copyStateFrom(snap)
                    throw t
                }
            }
        }

        val restoreManager = BackupRestoreManager(
            registry = registry,
            serializer = serializer,
            validator = validator,
            migrationManager = migrationManager,
            transactionRunner = txRunner,
            unknownModuleStore = unknownStore,
            schemaStateStore = schemaStore,
            metadataStore = metaStore,
            scope = "shytphone:user:1:",
            appVersion = "1.0.28",
            mediaRootDir = mediaRoot,
            workRootDir = workDir
        )

        val engine = BackupEngine(
            registry = registry,
            encryptionManager = enc,
            serializer = serializer,
            validator = validator,
            migrationManager = migrationManager,
            restoreManager = restoreManager,
            metadataStore = metaStore,
            unknownModuleStore = unknownStore,
            localProvider = localProvider,
            driveProvider = driveProvider,
            scope = "shytphone:user:1:",
            appVersion = "1.0.28",
            workRootDir = workDir,
            clockMillis = clock
        )

        return TestHarness(root, gateway, registry, migrationManager, metaStore, unknownStore, schemaStore, localProvider, engine, clock)
    }

    private fun griplyPayload(taskTitle: String = "Prepare weekly plan"): String = JSONObject()
        .put("schemaVersion", 1)
        .put("data", JSONObject()
            .put("tasks", JSONArray().put(JSONObject().put("id", "task-01").put("title", taskTitle).put("done", false)))
            .put("habits", JSONArray().put(JSONObject().put("id", "habit-02").put("name", "Read")))
            .put("goals", JSONArray().put(JSONObject().put("id", "goal-03").put("title", "Finish project")))
            .put("projects", JSONArray().put(JSONObject().put("id", "project-04").put("name", "Home")))
            .put("lifeAreas", JSONArray().put(JSONObject().put("id", "area-05").put("name", "Health")))
            .put("events", JSONArray().put(JSONObject().put("id", "event-06").put("title", "Review")))
            .put("notes", JSONArray().put(JSONObject().put("id", "note-07").put("text", "Keep going")))
            .put("tags", JSONArray().put(JSONObject().put("id", "tag-08").put("name", "important")))
            .put("settings", JSONObject().put("weekStartsOn", "monday").put("theme", "dark")))
        .toString()

    private fun griplyManifestEntry(schemaVersion: Int = 1) = BackupModuleManifestEntry(
        moduleId = "griply", moduleVersion = 1, schemaVersion = schemaVersion, required = false,
        priority = 32, dependencies = emptyList(), recordCount = 0, payloadFile = "modules/griply.json",
        payloadSha256 = "", payloadSizeBytes = 0L, fingerprint = ""
    )

    private fun seedRealisticUserData(h: TestHarness) {
        val scope = "shytphone:user:1:"
        h.gateway.putSnapshot(scope, "notes", """[{"id":"n1","title":"Secret Idea","content":"hello","secret":true}]""", 3)
        h.gateway.putSnapshot(scope, "todos", """[{"id":"t1","title":"Buy milk","done":false}]""", 2)
        h.gateway.putSnapshot(scope, "goals", """{"goals":[{"id":"g1","title":"Ship Backup Engine"}],"tasks":[]}""", 1)
        h.gateway.putSnapshot(scope, "claude_journal", """[{"id":"j1","body":"Great day"}]""", 4)
        h.gateway.putSnapshot(scope, "claude_journal2", """[{"id":"b2","kind":"book","title":"2027","coverText":"2027","daily":true,"startDay":"2026-12-07"}]""", 2)
        h.gateway.putSnapshot(scope, "sheeshlyf2", """{"plans":[{"id":"p1","title":"2026"}]}""", 1)
        h.gateway.putSnapshot(scope, "music_playlists", """[{"id":"pl1","name":"Focus"}]""", 1)
        h.gateway.putSnapshot(scope, "preferences", """{"shytphone-launcher-layout-v3":"{}"}""", 1)
        h.gateway.putKvEntry(scope, "${scope}shytphone-records-v1", """{"trackers":[{"id":"r1","name":"Water"}]}""")
        h.gateway.putKvEntry(scope, "${scope}shytphone-phone-ui-v1", """{"theme":"light"}""")
        h.gateway.omnitrixSec = OmnitrixSecurityBackupRecord("salt1", "hash1", 120000, true)
        h.gateway.notePin = Triple("nsalt", "nhash", 120000)

        val samplePhoto = File(h.root, "sample_photo.jpg").apply { writeBytes("JPEGDATA_1234".toByteArray()) }
        val sampleJournalImg = File(h.root, "journal_img.png").apply { writeBytes("PNGDATA_999".toByteArray()) }
        h.gateway.upsertMedia(
            SheeshDatabaseHelper.MediaItemRecord(
                id = 10L, kind = "gallery", filePath = samplePhoto.absolutePath, fileName = "sample_photo.jpg",
                mimeType = "image/jpeg", fileSize = samplePhoto.length(), title = "", artist = "", duration = 0,
                caption = "Sunset", contentHash = BackupEncryptionManager.sha256Hex(samplePhoto.readBytes()), createdAt = 100L
            )
        )
        h.gateway.upsertJournalMedia(
            SheeshDatabaseHelper.JournalMediaRecord(
                id = 20L, filePath = sampleJournalImg.absolutePath, mimeType = "image/png",
                fileSize = sampleJournalImg.length(), createdAt = 101L
            )
        )
    }

    @Test
    fun notesAndJournalModulesRoundTripScopedSyntheticKvAndKeepUnrelatedData() {
        val source = buildHarness()
        val target = buildHarness()
        val scope = "shytphone:user:1:"
        val notesKey = "${scope}shytphone-notes-pro.store"
        val mediaKey = "${scope}shytphone-notes-pro.media.fixture"
        val journalKey = "${scope}shytphone-journal2-local-v1"
        val unrelatedKey = "${scope}shytphone-todos-v1"
        val notesValue = """{"notes":[{"id":"synthetic-note","blocks":[{"t":"img","mid":"fixture"}]}],"trash":[]}"""
        val mediaValue = """{"src":"data:image/png;base64,c3ludGhldGlj"}"""
        val journalValue = """[{"id":"synthetic-page","title":"Fixture"}]"""
        source.gateway.putKvEntry(scope, notesKey, notesValue)
        source.gateway.putKvEntry(scope, mediaKey, mediaValue)
        source.gateway.putKvEntry(scope, journalKey, journalValue)
        source.gateway.putKvEntry(scope, unrelatedKey, "source task")
        target.gateway.putKvEntry(scope, unrelatedKey, "keep target task")

        val exportContext = BackupExportContext(scope, "test", false, tempFolder.newFolder())
        val importContext = BackupImportContext(scope, "test", false, tempFolder.newFolder(), tempFolder.newFolder(), true)
        for (moduleId in listOf("notes", "journals")) {
            val payload = source.registry.get(moduleId)!!.exportData(exportContext)
            assertTrue(target.registry.get(moduleId)!!.importData(importContext, payload).success)
        }
        assertEquals(notesValue, target.gateway.kv[notesKey])
        assertEquals(mediaValue, target.gateway.kv[mediaKey])
        assertEquals(journalValue, target.gateway.kv[journalKey])
        assertEquals("keep target task", target.gateway.kv[unrelatedKey])
    }

    @Test
    fun scopedNotesProAndJournalCopiesSurviveFullArchiveStreamAndRepeatedRestore() {
        val h = buildHarness()
        val scope = "shytphone:user:1:"
        val expected = linkedMapOf(
            "${scope}shytphone-notes-pro.store" to """{"notes":[{"id":"fixture-note","blocks":[{"t":"img","mid":"fixture-media"}]}],"trash":[]}""",
            "${scope}shytphone-notes-pro.media.fixture-media" to """{"src":"data:image/png;base64,c3ludGhldGlj"}""",
            "${scope}shytphone-journal2-local-v1" to """[{"id":"fixture-page","title":"Local edit"}]""",
            "${scope}shytphone-journal2-conflict-backup-v1" to """[{"id":"fixture-page","title":"Conflict copy"}]"""
        )
        expected.forEach { (key, value) -> h.gateway.putKvEntry(scope, key, value) }
        val created = h.engine.createBackup(BackupCreateOptions(forceFull = true))
        assertTrue(created.error ?: "", created.success)
        val id = created.manifest!!.backupId
        val stream = ByteArrayOutputStream()
        h.localProvider.exportToStream(id, stream)
        h.gateway.kv.clear()
        val imported = h.localProvider.importFromStream(ByteArrayInputStream(stream.toByteArray()), "synthetic.sheeshbackup")
        assertEquals(id, imported.backupId)
        repeat(2) {
            val restored = h.engine.restoreBackup(id, BackupRestoreOptions(confirmFullOverwrite = true))
            assertTrue(restored.error ?: "", restored.success)
            expected.forEach { (key, value) -> assertEquals("Restore $key", value, h.gateway.kv[key]) }
        }
    }

    @Test
    fun allDiscoveredSqliteSnapshotFeaturesAreRegisteredInBackupRegistry() {
        val h = buildHarness()
        val uncovered = h.registry.findUncoveredStores(
            discoveredStores = BackupBuiltinRegistrar.COVERED_SNAPSHOT_FEATURES.keys,
            coveredStoreMappings = BackupBuiltinRegistrar.COVERED_SNAPSHOT_FEATURES
        )
        assertTrue("All discovered app_snapshots features must have registered BackupModules: $uncovered", uncovered.isEmpty())

        // Verify unregistered feature detection catches omissions immediately
        val missing = h.registry.findUncoveredStores(
            discoveredStores = BackupBuiltinRegistrar.COVERED_SNAPSHOT_FEATURES.keys + "new_unregistered_feature",
            coveredStoreMappings = BackupBuiltinRegistrar.COVERED_SNAPSHOT_FEATURES
        )
        assertEquals(listOf("new_unregistered_feature"), missing)
    }

    @Test
    fun griplyExportRestoreRoundTripPreservesIdsAndRepeatedRestoreIsIdempotent() {
        val h = buildHarness()
        val scope = "shytphone:user:1:"
        h.gateway.putSnapshot(scope, "griply", griplyPayload(), 7)
        val module = h.registry.get("griply") as GriplyBackupModule
        val payload = module.exportData(BackupExportContext(scope, "test", false, tempFolder.newFolder()))
        assertEquals("griply", payload.moduleId)
        assertTrue(module.validatePayload(payload, griplyManifestEntry()).valid)

        val target = InMemoryBackupGateway()
        val targetModule = GriplyBackupModule(target)
        val context = BackupImportContext(scope, "test", false, tempFolder.newFolder(), tempFolder.newFolder(), true)
        val first = targetModule.importData(context, payload)
        val restoredJson = target.getSnapshot(scope, "griply")!!.data!!
        val restoredData = JSONObject(restoredJson).getJSONObject("data")
        assertTrue(first.success)
        assertEquals("task-01", restoredData.getJSONArray("tasks").getJSONObject(0).getString("id"))
        assertEquals("habit-02", restoredData.getJSONArray("habits").getJSONObject(0).getString("id"))
        assertEquals("goal-03", restoredData.getJSONArray("goals").getJSONObject(0).getString("id"))

        val second = targetModule.importData(context, payload)
        assertTrue(second.success)
        assertEquals(restoredJson, target.getSnapshot(scope, "griply")!!.data)
        assertEquals(1, target.snapshots.size)
    }

    @Test
    fun griplyV0MigrationWrapsLegacyCollectionsWithoutDroppingFields() {
        val h = buildHarness()
        val module = h.registry.get("griply")!!
        val legacy = JSONObject()
            .put("tasks", JSONArray().put(JSONObject().put("id", "legacy-task").put("title", "Keep me")))
            .put("settings", JSONObject().put("weekStartsOn", "sunday"))
            .put("legacyExtension", JSONObject().put("custom", true))
            .toString()
        assertTrue(module.validatePayload(BackupModulePayload("griply", 1, 0, legacy, 1), griplyManifestEntry(0)).valid)
        val migration = h.migrationManager.migrateToTarget(module, BackupModulePayload("griply", 1, 0, legacy, 1))
        assertTrue(migration.error ?: "", migration.success)
        assertEquals(1, migration.toSchemaVersion)
        val migrated = JSONObject(migration.payload.dataJson)
        assertEquals(1, migrated.getInt("schemaVersion"))
        val data = migrated.getJSONObject("data")
        assertEquals("legacy-task", data.getJSONArray("tasks").getJSONObject(0).getString("id"))
        assertEquals(true, data.getJSONObject("legacyExtension").getBoolean("custom"))
        assertEquals(0, data.getJSONArray("habits").length())
        assertTrue(module.validatePayload(migration.payload, griplyManifestEntry()).valid)

        val context = BackupImportContext("shytphone:user:1:", "test", false, tempFolder.newFolder(), tempFolder.newFolder(), true)
        assertTrue(module.importData(context, migration.payload).success)
        assertEquals("legacy-task", JSONObject(h.gateway.getSnapshot(context.scope, "griply")!!.data!!)
            .getJSONObject("data").getJSONArray("tasks").getJSONObject(0).getString("id"))
    }

    @Test
    fun griplyCorruptOrWrongSchemaPayloadsAreRejectedWithoutChangingStoredSnapshot() {
        val h = buildHarness()
        val scope = "shytphone:user:1:"
        val existing = griplyPayload("Keep current data")
        h.gateway.putSnapshot(scope, "griply", existing, 4)
        val module = h.registry.get("griply")!!
        val badPayloads = listOf(
            "{not-json",
            """{"schemaVersion":2,"data":{}}""",
            """{"schemaVersion":1,"data":{"tasks":{},"habits":[],"goals":[],"projects":[],"lifeAreas":[],"events":[],"notes":[],"tags":[],"settings":{}}}""",
            """{"schemaVersion":1,"data":{"tasks":[],"habits":[],"goals":[],"projects":[],"lifeAreas":[],"events":[],"notes":[],"tags":[]}}"""
        )
        badPayloads.forEach { raw ->
            val payload = BackupModulePayload("griply", 1, 1, raw)
            assertFalse("Corrupt Griply payload should be rejected: $raw", module.validatePayload(payload, griplyManifestEntry()).valid)
            val result = module.importData(
                BackupImportContext(scope, "test", false, tempFolder.newFolder(), tempFolder.newFolder(), true), payload
            )
            assertFalse(result.success)
            assertEquals(existing, h.gateway.getSnapshot(scope, "griply")!!.data)
        }
    }

    @Test
    fun griplyDefaultsAreSafeAndFingerprintsDriveIncrementalDetection() {
        val h = buildHarness()
        val scope = "shytphone:user:1:"
        val module = h.registry.get("griply") as GriplyBackupModule
        val importContext = BackupImportContext(scope, "test", false, tempFolder.newFolder(), tempFolder.newFolder(), true)
        assertTrue(module.initializeDefaultState(importContext).success)
        val defaults = JSONObject(h.gateway.getSnapshot(scope, "griply")!!.data!!).getJSONObject("data")
        assertEquals(0, defaults.getJSONArray("tasks").length())
        val live = griplyPayload("Do not erase")
        h.gateway.putSnapshot(scope, "griply", live, 2)
        module.initializeDefaultState(importContext)
        assertTrue(h.gateway.getSnapshot(scope, "griply")!!.data!!.contains("Do not erase"))

        val exportContext = BackupExportContext(scope, "test", false, tempFolder.newFolder())
        val fingerprint = module.computeFingerprint(exportContext)
        // Reordering object keys and adding whitespace does not change the state fingerprint.
        val equivalent = JSONObject().put("data", JSONObject(live).getJSONObject("data")).put("schemaVersion", 1)
        h.gateway.putSnapshot(scope, "griply", " { ${JSONObject.quote("data")}: ${equivalent.getJSONObject("data")}, \"schemaVersion\": 1 } ", 3)
        assertEquals(fingerprint, module.computeFingerprint(exportContext))

        val base = h.engine.createBackup(BackupCreateOptions(backupType = BackupType.INCREMENTAL))
        assertTrue(base.error ?: "", base.success)
        val unchanged = h.engine.createBackup(BackupCreateOptions(backupType = BackupType.INCREMENTAL))
        assertTrue(unchanged.skippedUnchanged)
        h.gateway.putSnapshot(scope, "griply", griplyPayload("Changed task"), 4)
        assertTrue(fingerprint != module.computeFingerprint(exportContext))
        val delta = h.engine.createBackup(BackupCreateOptions(backupType = BackupType.INCREMENTAL))
        assertTrue(delta.error ?: "", delta.success)
        assertEquals("included", delta.manifest!!.modules["griply"]!!.incrementalState)
        assertEquals("unchanged", delta.manifest!!.modules["notes"]!!.incrementalState)
    }

    @Test
    fun syllabusTrackerTemplatesDefaultsAndLinksAreBackedUpAndRestoredIdempotently() {
        val h = buildHarness()
        val scope = "shytphone:user:1:"
        val module = RecordsBackupModule(h.gateway)
        val trackerJson = """{"schemaVersion":2,"syllabi":[{"id":"s1","name":"NEET 2027","subjects":[{"id":"sub1","name":"Biology","chapters":[{"id":"c1","name":"Cell cycle","subtasks":[{"id":"k1","name":"PYQ","done":false,"link":{"goal":{"id":"g1","title":"Complete Biology"}}}]}],"link":{"todo":{"id":"td1"}}}]}],"templates":[{"id":"tpl1","name":"bio default","tasks":["Reading","Topic wise QP","PYQ"]}],"subjectDefaults":{"biology":{"templateId":"tpl1","enabled":true}},"marksTests":[{"id":"m1"}]}"""
        h.gateway.putKvEntry(scope, scope + "progress-records-v1", trackerJson)

        val payload = module.exportData(BackupExportContext(scope, "test", false, tempFolder.newFolder()))
        assertEquals("records", payload.moduleId)
        assertEquals(2, payload.moduleVersion)
        assertTrue(payload.dataJson.contains("bio default"))
        assertTrue(payload.dataJson.contains("Complete Biology"))
        assertTrue(payload.dataJson.contains("marksTests"))

        // Restoring the exported payload into a clean gateway brings the whole
        // object back, and restoring it again changes nothing.
        h.gateway.kv.clear()
        val importContext = BackupImportContext(scope, "test", true, tempFolder.newFolder(), tempFolder.newFolder(), true)
        val first = module.importData(importContext, payload)
        val second = module.importData(importContext, payload)
        assertTrue(first.success)
        assertTrue(second.success)
        assertEquals(1, first.restoredCount)
        assertEquals(1, h.gateway.kv.keys.count { it.endsWith("progress-records-v1") })
        assertEquals(trackerJson, h.gateway.kv[scope + "progress-records-v1"])
    }

    @Test
    fun mxProStateIsBackedUpAndRestoredIdempotently() {
        val h = buildHarness()
        val scope = "shytphone:user:1:"
        val module = MxProBackupModule(h.gateway)
        val stateJson = """{"v":1,"settings":{"theme":"dark"},"history":{"m1":{"pos":42.5}},"playlists":[{"id":"p1","name":"Faves","ids":["m1"]}],"favourites":["m1"],"bookmarks":{"m1":[12,30]}}"""
        h.gateway.putKvEntry(scope, scope + "shytphone-mxpro.state", stateJson)

        val payload = module.exportData(BackupExportContext(scope, "test", false, tempFolder.newFolder()))
        assertEquals("mxpro", payload.moduleId)
        assertTrue(payload.dataJson.contains("Faves"))
        assertTrue(payload.dataJson.contains("bookmarks"))

        h.gateway.kv.clear()
        val importContext = BackupImportContext(scope, "test", true, tempFolder.newFolder(), tempFolder.newFolder(), true)
        val first = module.importData(importContext, payload)
        val second = module.importData(importContext, payload)
        assertTrue(first.success)
        assertTrue(second.success)
        assertEquals(1, h.gateway.kv.keys.count { it.endsWith("shytphone-mxpro.state") })
        assertEquals(stateJson, h.gateway.kv[scope + "shytphone-mxpro.state"])
    }

    @Test
    fun fullBackupAndRestoreRoundTripWithAttachmentsAndSafStreams() {
        val h = buildHarness()
        seedRealisticUserData(h)
        h.gateway.rumiDailyReports = JSONObject().put("version", 1)
            .put("snapshots", JSONObject().put("2026-12-06", JSONObject().put("capturedAt", 1_796_585_000_000L).put("sources", JSONObject().put("todo", JSONObject().put("available", true)))))
            .put("reports", JSONObject().put("2026-12-06", JSONObject().put("status", "ready").put("reportId", "rumi-report:test:2026-12-06").put("content", "Pending report")))

        val createRes = h.engine.createBackup(BackupCreateOptions(description = "Full test", backupType = BackupType.FULL))
        assertTrue(createRes.success)
        val backupId = createRes.manifest!!.backupId
        assertEquals(BackupBuiltinRegistrar.ALL_BUILTIN_MODULE_IDS.size, createRes.manifest!!.modules.size)
        assertEquals(2, createRes.manifest!!.files.size)

        // SAF export + import stream round-trip
        val exportedBytes = ByteArrayOutputStream()
        h.localProvider.exportToStream(backupId, exportedBytes)
        assertTrue(exportedBytes.size() > 100)

        // Wipe user data in gateway to simulate fresh install
        h.gateway.snapshots.clear()
        h.gateway.kv.clear()
        h.gateway.media.clear()
        h.gateway.journalMedia.clear()
        h.gateway.omnitrixSec = null
        h.gateway.notePin = null
        h.gateway.rumiDailyReports = JSONObject().put("version", 1).put("snapshots", JSONObject()).put("reports", JSONObject())
        val importedDesc = h.localProvider.importFromStream(ByteArrayInputStream(exportedBytes.toByteArray()), "portable.sheeshbackup")
        assertEquals(backupId, importedDesc.backupId)

        // Full restore must require explicit overwrite confirmation
        val refused = h.engine.restoreBackup(backupId, BackupRestoreOptions(confirmFullOverwrite = false))
        assertFalse(refused.success)

        val restored = h.engine.restoreBackup(backupId, BackupRestoreOptions(confirmFullOverwrite = true))
        assertTrue(restored.error ?: "", restored.success)
        assertTrue(h.gateway.getSnapshot("shytphone:user:1:", "notes")?.data?.contains("Secret Idea") == true)
        assertTrue(h.gateway.getSnapshot("shytphone:user:1:", "goals")?.data?.contains("Ship Backup Engine") == true)
        val restoredHome = h.gateway.rumiCustom.optJSONObject("home_profile")!!
        assertEquals("123", restoredHome.optString("ownerAccountId"))
        assertEquals("Mochi", restoredHome.optString("rumiName"))
        assertEquals("Backup User", restoredHome.optString("userName"))
        assertEquals("sweet", restoredHome.optJSONArray("personalities")?.optString(0))
        assertEquals("beanie", restoredHome.optJSONObject("wardrobe")?.optString("headwear"))
        assertEquals("Cozy", restoredHome.optJSONArray("outfits")?.optJSONObject(0)?.optString("name"))
        assertEquals("Pending report", h.gateway.rumiDailyReports.optJSONObject("reports")?.optJSONObject("2026-12-06")?.optString("content"))
        assertEquals(1, h.gateway.rumiDailyReports.optJSONObject("snapshots")?.length())
        assertEquals("""{"theme":"light"}""", h.gateway.kv["shytphone:user:1:shytphone-phone-ui-v1"])
        assertEquals(1, h.gateway.listMedia("gallery").size)
        val restoredPhoto = File(h.gateway.listMedia("gallery").first().filePath)
        assertTrue(restoredPhoto.exists())
        assertEquals("JPEGDATA_1234", restoredPhoto.readText())
        assertEquals(1, h.gateway.listJournalMedia().size)
        val restoredJournalImage = File(h.gateway.listJournalMedia().first().filePath)
        assertTrue(restoredJournalImage.exists())
        assertEquals("PNGDATA_999", restoredJournalImage.readText())
        assertEquals("nhash", h.gateway.notePin?.second)
        assertEquals("hash1", h.gateway.omnitrixSec?.pinHash)
    }

    @Test
    fun attachmentChecksumRejectsCorruptionBeforeRestore() {
        val h = buildHarness()
        seedRealisticUserData(h)
        val backup = h.engine.createBackup(BackupCreateOptions(description = "attachment integrity"))
        assertTrue(backup.success)
        val tampered = File(h.root, "corrupt-attachment.sheeshbackup")
        var changed = false
        ZipFile(backup.backupFile!!).use { src ->
            ZipOutputStream(tampered.outputStream()).use { dst ->
                val entries = src.entries()
                while (entries.hasMoreElements()) {
                    val entry = entries.nextElement()
                    dst.putNextEntry(ZipEntry(entry.name))
                    val bytes = src.getInputStream(entry).use { it.readBytes() }
                    if (!changed && entry.name.startsWith("files/") && bytes.isNotEmpty()) {
                        bytes[0] = (bytes[0].toInt() xor 1).toByte()
                        changed = true
                    }
                    dst.write(bytes)
                    dst.closeEntry()
                }
            }
        }
        assertTrue(changed)
        val result = h.engine.restoreManager.restoreFromFile(tampered, BackupRestoreOptions(confirmFullOverwrite = true))
        assertFalse(result.success)
        assertTrue(result.error.orEmpty().contains("Checksum"))
        assertTrue(h.gateway.getSnapshot("shytphone:user:1:", "notes")?.data?.contains("Secret Idea") == true)
    }

    @Test
    fun aes256GcmPasswordEncryptionRejectsWrongPasswordAndHidesPlaintext() {
        val h = buildHarness()
        seedRealisticUserData(h)

        val res = h.engine.createBackup(
            BackupCreateOptions(
                description = "Encrypted",
                password = "SuperSecretPassword!2026"
            )
        )
        assertTrue(res.success)
        val file = res.backupFile!!

        // Verify plaintext secrets and password NEVER appear anywhere in archive entries
        ZipFile(file).use { zip ->
            val manifestBytes = zip.getInputStream(zip.getEntry("manifest.json")).readBytes().toString(Charsets.UTF_8)
            assertFalse(manifestBytes.contains("SuperSecretPassword"))
            val notesEntry = zip.getEntry("modules/notes.enc")
            assertNotNull(notesEntry)
            val rawNotes = zip.getInputStream(notesEntry).readBytes().toString(Charsets.UTF_8)
            assertFalse(rawNotes.contains("Secret Idea"))
        }

        // Mutate live data to verify wrong password does NOT modify live data
        h.gateway.putSnapshot("shytphone:user:1:", "notes", """[{"id":"live","title":"Keep Me"}]""", 99)

        val wrongPwd = h.engine.restoreBackup(
            res.manifest!!.backupId,
            BackupRestoreOptions(password = "WrongPassword", confirmFullOverwrite = true)
        )
        assertFalse(wrongPwd.success)
        assertTrue(h.gateway.getSnapshot("shytphone:user:1:", "notes")!!.data!!.contains("Keep Me"))

        val rightPwd = h.engine.restoreBackup(
            res.manifest!!.backupId,
            BackupRestoreOptions(password = "SuperSecretPassword!2026", confirmFullOverwrite = true)
        )
        assertTrue(rightPwd.error ?: "", rightPwd.success)
        assertTrue(h.gateway.getSnapshot("shytphone:user:1:", "notes")!!.data!!.contains("Secret Idea"))
    }

    @Test
    fun versionCompatibilityHandlesV1ToV2ToV3MigrationsUnknownModulesAndUnsupportedFormats() {
        val h = buildHarness()
        seedRealisticUserData(h)

        // 1. V0 legacy payloads migrate sequentially to V1
        val legacyArchive = File(h.root, "legacy_v0.sheeshbackup")
        val legacyNotesJson = JSONObject().put("notes", JSONArray().put(JSONObject().put("id", "old1").put("title", "Legacy Note"))).toString()
        val legacyManifest = BackupManifest(
            backupFormat = 1,
            appId = BackupFormat.APP_ID,
            appVersion = "0.9.0",
            backupId = "bk_legacy_v0",
            createdAt = 1_600_000_000_000L,
            modules = mapOf(
                "notes" to BackupModuleManifestEntry(
                    moduleId = "notes", moduleVersion = 1, schemaVersion = 0, required = true,
                    priority = 20, dependencies = emptyList(), recordCount = 1,
                    payloadFile = "modules/notes.json",
                    payloadSha256 = BackupEncryptionManager.sha256Hex(legacyNotesJson),
                    payloadSizeBytes = legacyNotesJson.length.toLong(),
                    fingerprint = "fp0"
                ),
                // Future unknown module simulated in an archive
                "future_ai_memory" to BackupModuleManifestEntry(
                    moduleId = "future_ai_memory", moduleVersion = 1, schemaVersion = 3, required = false,
                    priority = 90, dependencies = emptyList(), recordCount = 1,
                    payloadFile = "modules/future_ai_memory.json",
                    payloadSha256 = BackupEncryptionManager.sha256Hex("""{"memories":["alpha"]}"""),
                    payloadSizeBytes = 22L,
                    fingerprint = "fp_future"
                )
            )
        )
        h.engine.serializer.writeArchive(
            BackupSerializer.ArchiveWriteRequest(
                destinationFile = legacyArchive,
                manifestWithoutPayloadHash = legacyManifest,
                modulePayloads = mapOf(
                    "notes" to BackupModulePayload("notes", 1, 0, legacyNotesJson, 1),
                    "future_ai_memory" to BackupModulePayload("future_ai_memory", 1, 3, """{"memories":["alpha"]}""", 1)
                ),
                encryptionKey = null
            )
        )

        val restoreRes = h.engine.restoreManager.restoreFromFile(
            legacyArchive,
            BackupRestoreOptions(confirmFullOverwrite = true)
        )
        assertTrue(restoreRes.error ?: "", restoreRes.success)
        assertEquals("v0->v1", restoreRes.migratedModules["notes"])
        assertTrue(restoreRes.initializedMissingModules.contains("todos"))
        assertEquals(listOf("future_ai_memory"), restoreRes.preservedUnknownModules)
        assertTrue(h.gateway.getSnapshot("shytphone:user:1:", "notes")!!.data!!.contains("Legacy Note"))

        // Re-exporting full backup preserves unknown future module data!
        val nextFull = h.engine.createBackup(BackupCreateOptions(forceFull = true))
        assertTrue(nextFull.manifest!!.unknownModulesPreserved.contains("future_ai_memory"))

        // 2. Multi-step sequential migration V1 -> V2 -> V3
        val v3Module = object : BackupModule {
            override val moduleId = "custom_habits"
            override val displayName = "Habits"
            override val moduleVersion = 3
            override val schemaVersion = 3
            var importedPayload = ""
            override fun exportData(context: BackupExportContext) = BackupModulePayload(moduleId, 3, 3, importedPayload.ifBlank { "{}" }, 1)
            override fun validatePayload(payload: BackupModulePayload, manifestEntry: BackupModuleManifestEntry) = BackupValidationResult(true)
            override fun migratePayload(payload: BackupModulePayload, fromSchemaVersion: Int, toSchemaVersion: Int) =
                BackupMigrationResult(true, payload, fromSchemaVersion, toSchemaVersion)
            override fun importData(context: BackupImportContext, payload: BackupModulePayload): BackupModuleImportResult {
                importedPayload = payload.dataJson; return BackupModuleImportResult(moduleId, true, 1)
            }
            override fun computeFingerprint(context: BackupExportContext) = "fp"
        }
        h.registry.register(v3Module)
        h.migrationManager.registerStep(object : BackupSchemaMigrationStep {
            override val moduleId = "custom_habits"; override val fromSchemaVersion = 1; override val toSchemaVersion = 2; override val description = "add streak"
            override fun migrate(payload: BackupModulePayload) = payload.copy(dataJson = JSONObject(payload.dataJson).put("streak", 0).toString())
        })
        h.migrationManager.registerStep(object : BackupSchemaMigrationStep {
            override val moduleId = "custom_habits"; override val fromSchemaVersion = 2; override val toSchemaVersion = 3; override val description = "add archived"
            override fun migrate(payload: BackupModulePayload) = payload.copy(dataJson = JSONObject(payload.dataJson).put("archived", false).toString())
        })
        val migResult = h.migrationManager.migrateToTarget(v3Module, BackupModulePayload("custom_habits", 1, 1, """{"name":"Run"}""", 1))
        assertTrue(migResult.success)
        assertEquals(2, migResult.stepsApplied.size)
        val migratedJson = JSONObject(migResult.payload.dataJson)
        assertEquals(0, migratedJson.getInt("streak"))
        assertEquals(false, migratedJson.getBoolean("archived"))

        // 3. Unsupported future backup_format rejected safely
        val futureArchive = File(h.root, "future_format.sheeshbackup")
        val futureManifest = BackupManifest(backupFormat = 999, appVersion = "9.0.0", backupId = "bk_future", createdAt = 2_000_000_000L)
        ZipOutputStream(futureArchive.outputStream()).use { zos ->
            zos.putNextEntry(ZipEntry("manifest.json"))
            zos.write(futureManifest.toPrettyJsonString().toByteArray())
            zos.closeEntry()
        }
        val futureInsp = h.engine.restoreManager.inspectArchive(futureArchive)
        assertFalse(futureInsp.compatible)
        assertTrue(futureInsp.errors.first().contains("999"))
    }

    @Test
    fun corruptedArchiveAndMidRestoreFailureRollBackSafelyWithoutDataLoss() {
        val h = buildHarness()
        seedRealisticUserData(h)

        val good = h.engine.createBackup(BackupCreateOptions(description = "Clean"))
        assertTrue(good.success)

        // Tamper a byte inside notes.json inside a copied archive -> checksum mismatch
        val tampered = File(h.root, "tampered.sheeshbackup")
        ZipFile(good.backupFile!!).use { src ->
            ZipOutputStream(tampered.outputStream()).use { dst ->
                val entries = src.entries()
                while (entries.hasMoreElements()) {
                    val e = entries.nextElement()
                    dst.putNextEntry(ZipEntry(e.name))
                    val bytes = src.getInputStream(e).readBytes()
                    if (e.name == "modules/notes.json") {
                        bytes[bytes.size - 2] = (bytes[bytes.size - 2].toInt() xor 0x01).toByte()
                    }
                    dst.write(bytes)
                    dst.closeEntry()
                }
            }
        }
        val corruptRes = h.engine.restoreManager.restoreFromFile(tampered, BackupRestoreOptions(confirmFullOverwrite = true))
        assertFalse(corruptRes.success)
        assertTrue(corruptRes.error!!.contains("Checksum") || corruptRes.error!!.contains("SHA-256"))

        // Simulate mid-restore failure in a high-priority module AFTER notes already wrote inside tx
        h.gateway.putSnapshot("shytphone:user:1:", "notes", """[{"id":"original","title":"Pre-Restore Truth"}]""", 10)
        val failingModule = object : BackupModule {
            override val moduleId = "failing_module"
            override val displayName = "Failing Module"
            override val moduleVersion = 1
            override val schemaVersion = 1
            override val priority = 95
            override fun exportData(context: BackupExportContext) = BackupModulePayload(moduleId, 1, 1, """{"ok":true}""", 1)
            override fun validatePayload(payload: BackupModulePayload, manifestEntry: BackupModuleManifestEntry) = BackupValidationResult(true)
            override fun migratePayload(payload: BackupModulePayload, fromSchemaVersion: Int, toSchemaVersion: Int) = BackupMigrationResult(true, payload, 1, 1)
            override fun importData(context: BackupImportContext, payload: BackupModulePayload): BackupModuleImportResult {
                return BackupModuleImportResult(moduleId, success = false, error = "Simulated disk failure")
            }
            override fun computeFingerprint(context: BackupExportContext) = "fail_fp"
        }
        h.registry.register(failingModule)
        val backupWithFail = h.engine.createBackup(BackupCreateOptions(forceFull = true))
        assertTrue(backupWithFail.success)

        // Mutate live note before attempting restore, then fail mid-restore -> original live note MUST survive!
        h.gateway.putSnapshot("shytphone:user:1:", "notes", """[{"id":"live_now","title":"Current Live Note"}]""", 11)
        val failedRestore = h.engine.restoreBackup(backupWithFail.manifest!!.backupId, BackupRestoreOptions(confirmFullOverwrite = true))
        assertFalse(failedRestore.success)
        assertTrue(failedRestore.rolledBack)
        assertEquals("failing_module", failedRestore.failedModule)
        assertTrue(h.gateway.getSnapshot("shytphone:user:1:", "notes")!!.data!!.contains("Current Live Note"))
    }

    @Test
    fun incrementalBackupChainSkipsUnchangedMergesDeltasAndGuardsBaseDeletion() {
        val h = buildHarness()
        seedRealisticUserData(h)

        val base = h.engine.createBackup(BackupCreateOptions(backupType = BackupType.INCREMENTAL))
        assertTrue(base.success)
        assertEquals(BackupType.FULL, base.manifest!!.backupType)

        // Immediate second incremental skips when nothing changed
        val skipped = h.engine.createBackup(BackupCreateOptions(backupType = BackupType.INCREMENTAL))
        assertTrue(skipped.success)
        assertTrue(skipped.skippedUnchanged)

        // Modify ONLY todos -> incremental #2 includes todos and marks others unchanged
        h.gateway.putSnapshot("shytphone:user:1:", "todos", """[{"id":"t2","title":"Updated Todo","done":true}]""", 3)
        val inc2 = h.engine.createBackup(BackupCreateOptions(backupType = BackupType.INCREMENTAL))
        assertTrue(inc2.success)
        assertEquals(BackupType.INCREMENTAL, inc2.manifest!!.backupType)
        assertEquals(base.manifest!!.backupId, inc2.manifest!!.baseBackupId)
        assertEquals("included", inc2.manifest!!.modules["todos"]!!.incrementalState)
        assertEquals("unchanged", inc2.manifest!!.modules["notes"]!!.incrementalState)

        // Deleting base backup while inc2 depends on it MUST throw
        var blocked = false
        try {
            h.engine.deleteBackup(base.manifest!!.backupId, forceDeleteDependents = false)
        } catch (_: BackupProviderException) {
            blocked = true
        }
        assertTrue(blocked)

        // Wipe live data and restore from incremental #2 -> resolves full base + delta cleanly!
        h.gateway.snapshots.clear()
        val restoreInc = h.engine.restoreBackup(inc2.manifest!!.backupId, BackupRestoreOptions(confirmFullOverwrite = true))
        assertTrue(restoreInc.error ?: "", restoreInc.success)
        assertTrue(h.gateway.getSnapshot("shytphone:user:1:", "notes")!!.data!!.contains("Secret Idea"))
        assertTrue(h.gateway.getSnapshot("shytphone:user:1:", "todos")!!.data!!.contains("Updated Todo"))
    }

    @Test
    fun selectiveRestoreAndIdempotencyDoNotDuplicateRecords() {
        val h = buildHarness()
        seedRealisticUserData(h)
        val full = h.engine.createBackup(BackupCreateOptions(forceFull = true))
        assertTrue(full.success)

        // Change both notes and todos
        h.gateway.putSnapshot("shytphone:user:1:", "notes", """[{"id":"n_new","title":"Keep New Note"}]""", 5)
        h.gateway.putSnapshot("shytphone:user:1:", "todos", """[{"id":"t_new","title":"Overwrite Me"}]""", 5)

        // Selective restore ONLY todos -> notes remains untouched!
        val sel = h.engine.restoreBackup(
            full.manifest!!.backupId,
            BackupRestoreOptions(selectedModules = setOf("todos"), confirmFullOverwrite = false)
        )
        assertTrue(sel.error ?: "", sel.success)
        assertEquals(listOf("todos"), sel.restoredModules)
        assertTrue(h.gateway.getSnapshot("shytphone:user:1:", "notes")!!.data!!.contains("Keep New Note"))
        assertTrue(h.gateway.getSnapshot("shytphone:user:1:", "todos")!!.data!!.contains("Buy milk"))

        // Repeated full restores remain idempotent (no duplicate gallery records)
        h.engine.restoreBackup(full.manifest!!.backupId, BackupRestoreOptions(confirmFullOverwrite = true))
        h.engine.restoreBackup(full.manifest!!.backupId, BackupRestoreOptions(confirmFullOverwrite = true))
        assertEquals(1, h.gateway.listMedia("gallery").size)
    }

    @Test
    fun googleDriveProviderHandlesUnconfiguredAuthAndMockedAppDataFolderLifecycle() {
        // 1. Unconfigured build state never fakes auth or uploads, while local backups keep working
        val unconfiguredAuth = object : DriveAuthClient {
            override fun getStatus() = DriveAuthStatus(configured = false, connected = false, message = "Unconfigured")
            override fun getAccessToken() = throw BackupProviderException("Unconfigured")
            override fun disconnect() {}
        }
        val remoteFiles = linkedMapOf<String, Pair<DriveRemoteFile, ByteArray>>()
        val fakeRest = object : DriveRestClient {
            override fun listAppDataFiles(accessToken: String) = remoteFiles.values.map { it.first }
            override fun uploadMultipartToAppData(
                accessToken: String,
                fileName: String,
                mimeType: String,
                appProperties: Map<String, String>,
                fileBytes: ByteArray
            ): DriveRemoteFile {
                val id = "drive_${remoteFiles.size + 1}"
                val rf = DriveRemoteFile(id, fileName, fileBytes.size.toLong(), 1000L, appProperties)
                remoteFiles[id] = rf to fileBytes
                return rf
            }
            override fun downloadFile(accessToken: String, fileId: String) =
                remoteFiles[fileId]?.second ?: throw BackupProviderException("404")
            override fun deleteFile(accessToken: String, fileId: String) =
                remoteFiles.remove(fileId) != null
        }

        val h1 = buildHarness(driveAuth = unconfiguredAuth, driveRest = fakeRest)
        seedRealisticUserData(h1)
        assertFalse(h1.engine.driveProvider!!.isAvailable())
        val localRes = h1.engine.createBackup()
        assertTrue(localRes.success)

        var driveThrew = false
        try {
            h1.engine.uploadLocalBackupToDrive(localRes.manifest!!.backupId)
        } catch (_: BackupProviderException) {
            driveThrew = true
        }
        assertTrue(driveThrew)

        // 2. Connected Drive account uploads, avoids duplicates, lists, restores, and disconnects cleanly
        var signedIn = true
        val connectedAuth = object : DriveAuthClient {
            override fun getStatus() = DriveAuthStatus(
                configured = true,
                connected = signedIn,
                accountEmail = if (signedIn) "sheesh@example.com" else null,
                scopeGranted = signedIn
            )
            override fun getAccessToken() = if (signedIn) "valid-test-token" else throw BackupProviderException("Signed out")
            override fun disconnect() { signedIn = false }
        }
        val h2 = buildHarness(driveAuth = connectedAuth, driveRest = fakeRest)
        seedRealisticUserData(h2)
        val local2 = h2.engine.createBackup(BackupCreateOptions(password = "DrivePwd!"))
        val uploaded = h2.engine.uploadLocalBackupToDrive(local2.manifest!!.backupId)
        assertEquals(local2.manifest!!.backupId, uploaded.backupId)
        // Second upload of same backup_id is idempotent (no duplicate Drive file)
        h2.engine.uploadLocalBackupToDrive(local2.manifest!!.backupId)
        assertEquals(1, h2.engine.listBackups(h2.engine.driveProvider!!).size)

        h2.gateway.snapshots.clear()
        val restoredFromDrive = h2.engine.restoreBackup(
            local2.manifest!!.backupId,
            BackupRestoreOptions(password = "DrivePwd!", confirmFullOverwrite = true),
            provider = h2.engine.driveProvider!!
        )
        assertTrue(restoredFromDrive.error ?: "", restoredFromDrive.success)
        assertTrue(h2.gateway.getSnapshot("shytphone:user:1:", "notes")!!.data!!.contains("Secret Idea"))

        h2.engine.driveProvider!!.disconnect()
        assertFalse(h2.engine.driveProvider!!.isAvailable())
    }
}
