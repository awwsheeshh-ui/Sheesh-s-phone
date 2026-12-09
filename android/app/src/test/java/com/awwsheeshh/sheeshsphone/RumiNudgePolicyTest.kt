package com.awwsheeshh.sheeshsphone

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The native nudge policy is a port of `web/js/rumi-policy.js`, so its tests are
 * a port of that file's: OFF by default, neutral on unlabelled apps, and a nudge
 * only for a user-labelled app over threshold, repeatedly, inside a study
 * window - with the honesty sentence intact.
 */
class RumiNudgePolicyTest {

    private fun at(hour: Int, minute: Int = 0): Long {
        // Anchor: 2026-12-07T00:00:00Z is a Monday; offset 0 keeps the maths plain.
        val day = 1796601600000L
        return day + hour * 3600000L + minute * 60000L
    }

    private fun settings(enabled: Boolean = true) =
        RumiNudgePolicy.Settings(
            enabled = enabled,
            studyWindows = listOf(RumiNudgePolicy.Window(listOf(1), 18, 20)),
            labels = mapOf(
                "com.social" to RumiNudgePolicy.Label("distracting", "ChatterGram"),
                "com.notes" to RumiNudgePolicy.Label("study", "Notes")
            )
        )

    private fun sample(at: Long, pkg: String, minutes: Int) =
        RumiNudgePolicy.Sample(at, listOf(RumiNudgePolicy.PkgUse(pkg, minutes * 60000L)))

    @Test
    fun offByDefaultAndDoesNothingWhenDisabled() {
        assertEquals(false, RumiNudgePolicy.Settings.default().enabled)
        val d = RumiNudgePolicy.evaluate(at(18, 30), settings(enabled = false), RumiNudgePolicy.State(), listOf())
        assertEquals("disabled", d.reason)
        assertFalse(d.send)
    }

    @Test
    fun nudgesOnlyForLabelledAppOverThresholdInsideTheWindow() {
        val now = at(18, 30)
        val samples = listOf(sample(now - 15 * 60000L, "com.social", 12), sample(now, "com.social", 13))
        val d = RumiNudgePolicy.evaluate(now, settings(), RumiNudgePolicy.State(), samples)
        assertTrue(d.send)
        assertEquals("distracting_label_threshold", d.reason)
        assertTrue(d.explanation.contains("You labelled ChatterGram as “distracting”"))
        assertTrue(d.explanation.contains("can’t tell me what you were actually doing"))
        assertTrue(d.explanation.contains("Cooldown 45 min"))
        assertTrue(d.text.isNotEmpty())
        assertTrue(d.dedupeKey.startsWith("distraction:com.social:"))
    }

    @Test
    fun unlabelledAppsAreNeutralAndStudyAppsSilenceTheNudge() {
        val now = at(18, 30)
        val plain = RumiNudgePolicy.evaluate(
            now, settings(), RumiNudgePolicy.State(),
            listOf(sample(now - 15 * 60000L, "com.unknown", 30), sample(now, "com.unknown", 30))
        )
        assertEquals("below_threshold", plain.reason)
        assertFalse(plain.send)

        val studying = RumiNudgePolicy.evaluate(
            now, settings(), RumiNudgePolicy.State(),
            listOf(sample(now - 15 * 60000L, "com.social", 12), sample(now, "com.notes", 20))
        )
        assertEquals("study_app_active", studying.reason)
        assertFalse(studying.send)
    }

    @Test
    fun cooldownAndDailyLimitRefuse() {
        val now = at(18, 30)
        val samples = listOf(sample(now - 15 * 60000L, "com.social", 12), sample(now, "com.social", 13))
        val cool = RumiNudgePolicy.evaluate(now, settings(), RumiNudgePolicy.State(lastNudgeAt = now - 10 * 60000L), samples)
        assertEquals("cooldown", cool.reason)
        val day = "d" + ((now / 86400000L) % 100000L)
        val capped = RumiNudgePolicy.evaluate(now, settings(), RumiNudgePolicy.State(sentDate = day, sentCount = 3), samples)
        assertEquals("daily_limit", capped.reason)
        assertFalse(capped.send)
        val quiet = RumiNudgePolicy.evaluate(at(23, 0), settings(), RumiNudgePolicy.State(), samples)
        assertEquals("quiet_hours", quiet.reason)
        val outside = RumiNudgePolicy.evaluate(at(9, 0), settings(), RumiNudgePolicy.State(), samples)
        assertEquals("outside_study_time", outside.reason)
    }
}
