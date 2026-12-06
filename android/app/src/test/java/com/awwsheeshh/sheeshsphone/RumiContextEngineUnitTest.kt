package com.awwsheeshh.sheeshsphone

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class RumiContextEngineUnitTest {

    @Test
    fun musicPlayingSelectsDanceAndHeadphones() {
        val d = RumiContextEngine.evaluate(
            RumiContextSnapshot(mediaKind = "music", mediaPlaying = true),
            RumiContextPolicy()
        )
        assertEquals(RumiContextState.MUSIC_PLAYING, d.state)
        assertEquals("dance", d.expression)
        assertEquals("headphones", d.prop)
    }

    @Test
    fun videoPlayingSelectsPopcornAndSit() {
        val d = RumiContextEngine.evaluate(
            RumiContextSnapshot(mediaKind = "video", mediaPlaying = true),
            RumiContextPolicy()
        )
        assertEquals(RumiContextState.VIDEO_PLAYING, d.state)
        assertEquals("popcorn", d.prop)
        assertEquals("sit", d.pose)
    }

    @Test
    fun typingTakesPriorityOverMusicAndChangesMoodWhenProlonged() {
        val shortTyping = RumiContextEngine.evaluate(
            RumiContextSnapshot(mediaKind = "music", mediaPlaying = true, typingActive = true, typingDurationMs = 2_000L),
            RumiContextPolicy()
        )
        assertEquals(RumiContextState.TYPING, shortTyping.state)
        assertEquals("mischievous", shortTyping.expression)
        assertEquals("peek", shortTyping.pose)

        val longTyping = RumiContextEngine.evaluate(
            RumiContextSnapshot(typingActive = true, typingDurationMs = 35_000L),
            RumiContextPolicy()
        )
        assertEquals(RumiContextState.TYPING, longTyping.state)
        assertEquals("sleepy", longTyping.expression)
    }

    @Test
    fun gamingReadingBrowsingAndChargingMapToExpectedProps() {
        val gaming = RumiContextEngine.evaluate(
            RumiContextSnapshot(foregroundCategory = RumiAppCategory.GAMING),
            RumiContextPolicy()
        )
        assertEquals(RumiContextState.GAMING, gaming.state)
        assertEquals("cheer", gaming.prop)

        val reading = RumiContextEngine.evaluate(
            RumiContextSnapshot(foregroundCategory = RumiAppCategory.READING),
            RumiContextPolicy()
        )
        assertEquals(RumiContextState.READING, reading.state)
        assertEquals("book", reading.prop)

        val charging = RumiContextEngine.evaluate(
            RumiContextSnapshot(charging = true),
            RumiContextPolicy()
        )
        assertEquals(RumiContextState.CHARGING, charging.state)
        assertEquals("cozy", charging.prop)
    }

    @Test
    fun nightHoursWrapAroundMidnightAndQuietModeSoftensDance() {
        assertTrue(RumiContextEngine.isWithinNightHours(23, 23, 6))
        assertTrue(RumiContextEngine.isWithinNightHours(2, 23, 6))
        assertFalse(RumiContextEngine.isWithinNightHours(14, 23, 6))

        val night = RumiContextEngine.evaluate(
            RumiContextSnapshot(hourOfDay = 1),
            RumiContextPolicy(nightBehaviour = true, quietStartHour = 23, quietEndHour = 6)
        )
        assertEquals(RumiContextState.NIGHT_IDLE, night.state)
        assertEquals("sleepy", night.expression)

        val quietMusic = RumiContextEngine.evaluate(
            RumiContextSnapshot(mediaKind = "music", mediaPlaying = true),
            RumiContextPolicy(globalQuietMode = true)
        )
        assertEquals(RumiContextState.MUSIC_PLAYING, quietMusic.state)
        assertEquals("happy", quietMusic.expression)
        assertTrue(quietMusic.quietApplied)
    }

    @Test
    fun perAppProfileCanHideOrDisableReactions() {
        val hiddenProfile = RumiAppProfile("com.example.bank", "Bank", RumiAppCategory.PRODUCTIVITY, hideInApp = true)
        val dHidden = RumiContextEngine.evaluate(
            RumiContextSnapshot(mediaKind = "music", mediaPlaying = true),
            RumiContextPolicy(appProfile = hiddenProfile)
        )
        assertTrue(dHidden.shouldHideForApp)

        val disabledProfile = RumiAppProfile("com.example.work", "Work", RumiAppCategory.PRODUCTIVITY, enabled = false)
        val dDisabled = RumiContextEngine.evaluate(
            RumiContextSnapshot(mediaKind = "music", mediaPlaying = true),
            RumiContextPolicy(appProfile = disabledProfile)
        )
        assertEquals(RumiContextState.IDLE, dDisabled.state)
        assertEquals("none", dDisabled.prop)
    }

    @Test
    fun context2ClassesMatchExpectedNamespace() {
        val expected = "com.awwsheeshh.sheeshsphone"
        val classes = listOf(
            RumiPreferences::class.java,
            RumiContextEngine::class.java,
            RumiMediaMonitor::class.java,
            RumiAppActivityMonitor::class.java,
            RumiTypingMonitor::class.java,
            RumiTypingAccessibilityService::class.java,
            RumiNotificationListenerService::class.java,
            RumiAnimationController::class.java,
            RumiBehaviourController::class.java,
            RumiBootReceiver::class.java
        )
        for (cls in classes) {
            assertEquals(expected, cls.`package`?.name)
        }
    }
}
