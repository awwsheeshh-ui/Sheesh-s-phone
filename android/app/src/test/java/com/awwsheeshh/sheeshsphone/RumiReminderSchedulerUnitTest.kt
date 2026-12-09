package com.awwsheeshh.sheeshsphone

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.ZoneId
import java.time.ZonedDateTime

class RumiReminderSchedulerUnitTest {
    @Test fun quietHoursHandleOvernightAndEqualBounds() {
        val zone = ZoneId.of("Asia/Kolkata")
        assertNotNull(RumiReminderScheduler.quietUntil(ZonedDateTime.parse("2026-12-06T23:30:00+05:30[Asia/Kolkata]"), true, 22, 7))
        assertNotNull(RumiReminderScheduler.quietUntil(ZonedDateTime.parse("2026-12-06T03:00:00+05:30[Asia/Kolkata]"), true, 22, 7))
        assertNull(RumiReminderScheduler.quietUntil(ZonedDateTime.parse("2026-12-06T12:00:00+05:30[Asia/Kolkata]"), true, 22, 7))
        assertNotNull(RumiReminderScheduler.quietUntil(ZonedDateTime.now(zone), true, 8, 8))
        assertNull(RumiReminderScheduler.quietUntil(ZonedDateTime.now(zone), false, 8, 8))
    }

    @Test fun localScheduleRecalculatesForTimezoneAndDateChanges() {
        val india = RumiReminderScheduler.nextLocalAt("2026-12-07", "08:30", ZoneId.of("Asia/Kolkata"))
        val losAngeles = RumiReminderScheduler.nextLocalAt("2026-12-07", "08:30", ZoneId.of("America/Los_Angeles"))
        assertNotNull(india); assertNotNull(losAngeles); assertNotEquals(india, losAngeles)
        assertEquals("2026-12-07T03:00:00Z", Instant.ofEpochMilli(india!!).toString())
        assertEquals("2026-12-07T16:30:00Z", Instant.ofEpochMilli(losAngeles!!).toString())
        assertNull(RumiReminderScheduler.nextLocalAt("not-a-date", "08:30", ZoneId.of("UTC")))
    }

    @Test fun reconcileDiffCancelsRemovedAndReschedulesOnlyChangedItems() {
        val before = JSONObject().put("a", JSONObject().put("id", "a").put("dueAt", 100L))
            .put("b", JSONObject().put("id", "b").put("dueAt", 200L))
        val after = JSONObject().put("a", JSONObject().put("id", "a").put("dueAt", 150L))
            .put("c", JSONObject().put("id", "c").put("dueAt", 300L))
        val diff = RumiReminderScheduler.planChanges(before, after)
        assertEquals(setOf("c"), diff.added)
        assertEquals(setOf("b"), diff.removed)
        assertEquals(setOf("a"), diff.changed)
        assertTrue(diff.unchanged.isEmpty())
    }

    @Test fun duplicateWorkNamesAreStableAndGenerationChangesCreateNewWork() {
        val one = RumiReminderScheduler.uniqueName("acct", "todo:42", 1)
        assertEquals(one, RumiReminderScheduler.uniqueName("acct", "todo:42", 1))
        assertNotEquals(one, RumiReminderScheduler.uniqueName("acct", "todo:42", 2))
        assertNotEquals(one, RumiReminderScheduler.uniqueName("other", "todo:42", 1))
    }

    @Test fun workerRejectsCompletedStaleAndPausedItemsWithoutNotificationPermission() {
        val item = JSONObject().put("generation", 4).put("completed", false).put("done", false)
        val policy = JSONObject().put("paused", false).put("notificationsEnabled", true)
        assertTrue(RumiReminderScheduler.shouldDeliver(item, 4, policy))
        assertFalse(RumiReminderScheduler.shouldDeliver(item, 3, policy))
        assertFalse(RumiReminderScheduler.shouldDeliver(JSONObject(item.toString()).put("completed", true), 4, policy))
        assertFalse(RumiReminderScheduler.shouldDeliver(JSONObject(item.toString()).put("done", true), 4, policy))
        assertFalse(RumiReminderScheduler.shouldDeliver(item, 4, JSONObject(policy.toString()).put("paused", true)))
        assertTrue(RumiReminderScheduler.shouldDeliver(item, 4, JSONObject(policy.toString()).put("notificationsEnabled", false)))
    }

    @Test fun accountabilityEscalatesButStopsAtConfiguredCap() {
        assertEquals(1, RumiReminderScheduler.nextAccountabilityLevel(0, 4))
        assertEquals(2, RumiReminderScheduler.nextAccountabilityLevel(1, 4))
        assertEquals(4, RumiReminderScheduler.nextAccountabilityLevel(3, 4))
        assertNull(RumiReminderScheduler.nextAccountabilityLevel(4, 4))
        assertNull(RumiReminderScheduler.nextAccountabilityLevel(1, 1))
    }

    @Test fun bubbleReminderPlansAreNetworkIndependentAndAccountNamesAreOpaque() {
        val accountHash = RumiReminderScheduler.stableHash("12345")
        assertEquals(24, accountHash.length)
        assertFalse(accountHash.contains("12345"))
        assertTrue(RumiReminderScheduler.uniqueName(accountHash, "task:1", 1).startsWith("rumi.daily."))
    }
}
