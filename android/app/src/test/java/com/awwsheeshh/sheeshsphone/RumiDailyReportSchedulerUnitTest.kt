package com.awwsheeshh.sheeshsphone

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

class RumiDailyReportSchedulerUnitTest {
    private val date = "2026-12-06"
    private val dueAt = Instant.parse("2026-12-07T04:00:00Z").toEpochMilli()
    private val config = JSONObject().put("integrations", JSONObject()
        .put("todo", true).put("habits", true).put("goals", true).put("study", true).put("checkin", true))

    private fun snapshot(capturedAt: Long = dueAt - 60_000L): JSONObject = JSONObject()
        .put("schema", 1).put("date", date).put("capturedAt", capturedAt).put("timeZone", "Asia/Kolkata")
        .put("sources", JSONObject()
            .put("todo", JSONObject().put("available", true).put("data", JSONObject()
                .put("total", 2).put("completed", 1).put("completedTitles", JSONArray().put("Read"))
                .put("pending", JSONArray().put("Revise"))))
            .put("habits", JSONObject().put("available", true).put("data", JSONObject()
                .put("total", 1).put("completed", 1).put("items", JSONArray().put(JSONObject().put("title", "Walk").put("done", true)))))
            .put("goals", JSONObject().put("available", true).put("data", JSONObject().put("items", JSONArray().put(JSONObject().put("title", "Exams").put("progress", 50)))))
            .put("study", JSONObject().put("available", true).put("data", JSONObject().put("sessions", 1).put("minutes", 25)))
            .put("checkin", JSONObject().put("available", true).put("data", JSONObject().put("date", date).put("checkedIn", true).put("at", dueAt - 120_000L))))

    @Test fun workCanProcessInBackgroundAfterDeadlineUsingOnlyPriorTimestampedSnapshot() {
        assertTrue(RumiDailyReportScheduler.shouldProcess(true, false, dueAt, dueAt + 5_000L, dueAt - 60_000L))
        assertFalse(RumiDailyReportScheduler.shouldProcess(true, false, dueAt, dueAt - 1L, dueAt - 60_000L))
        assertFalse(RumiDailyReportScheduler.shouldProcess(true, false, dueAt, dueAt + 5_000L, dueAt + 10_000L))
        assertFalse(RumiDailyReportScheduler.shouldProcess(false, false, dueAt, dueAt + 5_000L, dueAt - 60_000L))
        assertFalse(RumiDailyReportScheduler.shouldProcess(true, true, dueAt, dueAt + 5_000L, dueAt - 60_000L))
    }

    @Test fun processDeathAndRebootKeepTheSameAccountDateWorkAndSnapshotIdentity() {
        val account = RumiDailyReportScheduler.accountHash("123456")
        val work = RumiDailyReportScheduler.reportWorkName(account, date)
        val serialized = JSONObject().put("snapshot", snapshot()).put("work", work).toString()
        val restored = JSONObject(serialized)
        assertEquals(work, restored.optString("work"))
        assertEquals(snapshot().optLong("capturedAt"), restored.optJSONObject("snapshot")?.optLong("capturedAt"))
        assertEquals(RumiDailyReportScheduler.stableReportId("123456", date), RumiDailyReportScheduler.stableReportId("123456", date))
        assertNotEquals(work, RumiDailyReportScheduler.reportWorkName(RumiDailyReportScheduler.accountHash("654321"), date))
    }

    @Test fun missedScheduleProducesFactualReportFromItsDateSnapshotAndDoesNotUseLiveData() {
        val persisted = JSONObject(snapshot().toString())
        val entry = RumiDailyReportScheduler.buildReportEntry("accthash", date, persisted, config, dueAt + 86_400_000L, "UTC")
        assertEquals("ready", entry.optString("status"))
        assertEquals("Rumi’s Report", entry.optString("title"))
        assertTrue(entry.optString("content").contains("Read"))
        assertTrue(entry.optString("content").contains("Exams: 50%"))
        assertEquals(snapshot().optLong("capturedAt"), entry.optLong("capturedAt"))
        assertEquals(date, entry.optString("date"))
    }

    @Test fun missingSnapshotOrEnabledSourceStaysPendingForReviewWithoutInventedContent() {
        val noSnapshot = RumiDailyReportScheduler.buildReportEntry("accthash", date, null, config, dueAt, "UTC")
        assertEquals("needs_review", noSnapshot.optString("status"))
        assertFalse(noSnapshot.has("content"))
        val missingGoal = snapshot().put("sources", JSONObject(snapshot().optJSONObject("sources").toString())
            .put("goals", JSONObject().put("available", false)))
        val unavailable = RumiDailyReportScheduler.buildReportEntry("accthash", date, missingGoal, config, dueAt, "UTC")
        assertEquals("needs_review", unavailable.optString("status"))
        assertTrue(unavailable.optString("reason").contains("goals"))
        assertFalse(unavailable.has("content"))
    }

    @Test fun daylightSavingLocalSchedulesResolveDeterministicallyAcrossGapAndOverlap() {
        val spring = RumiDailyReportScheduler.nextLocalAt("2026-03-08", "02:30", "America/New_York")
        val overlap = RumiDailyReportScheduler.nextLocalAt("2026-11-01", "01:30", "America/New_York")
        assertEquals("2026-03-08T07:30:00Z", Instant.ofEpochMilli(spring!!).toString())
        assertEquals("2026-11-01T05:30:00Z", Instant.ofEpochMilli(overlap!!).toString())
        assertEquals(spring, RumiDailyReportScheduler.nextLocalAt("2026-03-08", "02:30", "America/New_York"))
    }

    @Test fun timezoneChangesKeepStableIdsPerLocalDateAndDoNotReplacePreparedReports() {
        val reportId = RumiDailyReportScheduler.stableReportId("123456", date)
        assertEquals(reportId, RumiDailyReportScheduler.stableReportId("123456", date))
        assertNotEquals(reportId, RumiDailyReportScheduler.stableReportId("123456", "2026-12-07"))
        assertTrue(RumiDailyReportScheduler.alreadyPrepared("ready"))
        assertTrue(RumiDailyReportScheduler.alreadyPrepared("saved"))
        assertFalse(RumiDailyReportScheduler.alreadyPrepared("needs_review"))
    }

    @Test fun journalRetryReplaysTheSameReadyIdUntilAcknowledgedAndStopsAfterAck() {
        val ready = RumiDailyReportScheduler.buildReportEntry("accthash", date, snapshot(), config, dueAt, "UTC")
        assertTrue(RumiDailyReportScheduler.canRetryJournalHandoff(ready.optString("status")))
        val retry = RumiDailyReportScheduler.buildReportEntry("accthash", date, snapshot(), config, dueAt + 1L, "UTC")
        assertEquals(ready.optString("reportId"), retry.optString("reportId"))
        assertFalse(RumiDailyReportScheduler.canRetryJournalHandoff("saved"))
        assertFalse(RumiDailyReportScheduler.canRetryJournalHandoff("needs_review"))
    }
}
