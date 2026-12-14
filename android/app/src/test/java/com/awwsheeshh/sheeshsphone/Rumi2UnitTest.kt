package com.awwsheeshh.sheeshsphone

import com.awwsheeshh.sheeshsphone.backup.BackupDataGateway
import com.awwsheeshh.sheeshsphone.backup.BackupExportContext
import com.awwsheeshh.sheeshsphone.backup.BackupImportContext
import com.awwsheeshh.sheeshsphone.backup.BackupModuleManifestEntry
import com.awwsheeshh.sheeshsphone.backup.OmnitrixSecurityBackupRecord
import com.awwsheeshh.sheeshsphone.rumi2.Rumi2AlarmManager
import com.awwsheeshh.sheeshsphone.rumi2.Rumi2BackupModule
import com.awwsheeshh.sheeshsphone.rumi2.Rumi2ProactiveWorker
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.util.Calendar
import java.util.TimeZone

class Rumi2UnitTest {

    @Test
    fun `quiet hours handles midnight wrap accurately`() {
        assertTrue(Rumi2ProactiveWorker.isWithinQuietHours(23, 15, "22:30", "07:00"))
        assertTrue(Rumi2ProactiveWorker.isWithinQuietHours(2, 0, "22:30", "07:00"))
        assertFalse(Rumi2ProactiveWorker.isWithinQuietHours(14, 0, "22:30", "07:00"))
        assertFalse(Rumi2ProactiveWorker.isWithinQuietHours(7, 0, "22:30", "07:00"))
    }

    @Test
    fun `recurring alarm computes next valid weekday in local timezone`() {
        val tz = TimeZone.getTimeZone("Asia/Kolkata")
        val nowCal = Calendar.getInstance(tz).apply {
            set(2026, Calendar.DECEMBER, 7, 8, 0, 0) // Monday 08:00
            set(Calendar.MILLISECOND, 0)
        }
        // Repeat on Monday & Wednesday at 07:00 -> Monday 07:00 already passed, so next is Wednesday Dec 9 07:00
        val next = Rumi2AlarmManager.computeNextOccurrenceMillis(
            hour = 7,
            minute = 0,
            repeatDays = listOf(Calendar.MONDAY, Calendar.WEDNESDAY),
            nowMillis = nowCal.timeInMillis,
            timeZone = tz
        )
        val outCal = Calendar.getInstance(tz).apply { timeInMillis = next }
        assertEquals(Calendar.WEDNESDAY, outCal.get(Calendar.DAY_OF_WEEK))
        assertEquals(9, outCal.get(Calendar.DAY_OF_MONTH))
        assertEquals(7, outCal.get(Calendar.HOUR_OF_DAY))
        assertEquals(0, outCal.get(Calendar.MINUTE))
    }

    @Test
    fun `rumi2 backup module validates exports and imports in merge and replace modes`() {
        var storedState = JSONObject().put("schemaVersion", 1).put("memories", org.json.JSONArray())
            .put("sessions", org.json.JSONArray()).put("messages", org.json.JSONArray())
            .put("alarms", org.json.JSONArray()).put("activityLog", org.json.JSONArray())
            .put("nudgeHistory", org.json.JSONArray()).put("settings", JSONObject())
        var lastReplaceMode: Boolean? = null
        val gateway = object : BackupDataGateway {
            override fun getSnapshot(scope: String, feature: String): SheeshDatabaseHelper.SnapshotRecord? = null
            override fun putSnapshot(scope: String, feature: String, dataJson: String, revision: Int) {}
            override fun listKvEntries(prefixFilters: List<String>, exactKeys: List<String>) = emptyMap<String, String>()
            override fun putKvEntry(scope: String, fullKey: String, value: String) {}
            override fun getNotePin(scope: String) = null
            override fun restoreNotePin(scope: String, salt: String, pinHash: String, iterations: Int) {}
            override fun getOmnitrixSecurity(): OmnitrixSecurityBackupRecord? = null
            override fun restoreOmnitrixSecurity(record: OmnitrixSecurityBackupRecord) {}
            override fun listMedia(kind: String) = emptyList<SheeshDatabaseHelper.MediaItemRecord>()
            override fun upsertMedia(record: SheeshDatabaseHelper.MediaItemRecord) = 0L
            override fun listJournalMedia() = emptyList<SheeshDatabaseHelper.JournalMediaRecord>()
            override fun upsertJournalMedia(record: SheeshDatabaseHelper.JournalMediaRecord) = 0L
            override fun exportRumiConfigJson() = JSONObject()
            override fun importRumiConfigJson(obj: JSONObject) {}
            override fun exportRumiCustomizationsJson() = JSONObject()
            override fun importRumiCustomizationsJson(obj: JSONObject) {}
            override fun exportRumiToolkitJson() = JSONObject()
            override fun importRumiToolkitJson(obj: JSONObject) {}
            override fun exportRumiDailyReportsJson(scope: String) = JSONObject()
            override fun importRumiDailyReportsJson(scope: String, obj: JSONObject) = true
            override fun exportRumiAiDiagnosticsJson(scope: String) = JSONObject()
            override fun importRumiAiDiagnosticsJson(scope: String, obj: JSONObject) = true
            override fun exportRumi2StateJson(): JSONObject = storedState
            override fun importRumi2StateJson(obj: JSONObject, replaceMode: Boolean): Int {
                lastReplaceMode = replaceMode
                storedState = obj
                return 1
            }
        }

        val mod = Rumi2BackupModule(gateway)
        assertTrue("Rumi private companion state is mandatory for full backups", mod.required)
        val tmpDir = File(System.getProperty("java.io.tmpdir"))
        val payload = mod.exportData(BackupExportContext("default", "1.0.0", false, tmpDir))
        val entry = BackupModuleManifestEntry(
            moduleId = "rumi2_state",
            moduleVersion = 1,
            schemaVersion = 1,
            required = false,
            priority = 92,
            dependencies = emptyList(),
            recordCount = payload.recordCount,
            payloadFile = "rumi2_state.json",
            payloadSha256 = "",
            payloadSizeBytes = payload.dataJson.length.toLong(),
            fingerprint = ""
        )
        assertTrue(mod.validatePayload(payload, entry).valid)
        listOf("memories", "sessions", "messages", "alarms", "activityLog", "nudgeHistory")
            .forEach { key -> assertTrue("Rumi export must include $key", JSONObject(payload.dataJson).has(key)) }

        // Corrupt payload is rejected
        val badPayload = payload.copy(dataJson = "{\"schemaVersion\": 0}")
        assertFalse(mod.validatePayload(badPayload, entry).valid)

        // Merge mode passes replaceMode = false
        val mergeRes = mod.importData(BackupImportContext("default", "1.0.0", false, tmpDir, tmpDir, isFullRestore = false), payload)
        assertTrue(mergeRes.success)
        assertEquals(false, lastReplaceMode)

        // Replace mode passes replaceMode = true
        val replaceRes = mod.importData(BackupImportContext("default", "1.0.0", false, tmpDir, tmpDir, isFullRestore = true), payload)
        assertTrue(replaceRes.success)
        assertEquals(true, lastReplaceMode)
    }
}
