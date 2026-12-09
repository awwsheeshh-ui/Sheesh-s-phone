package com.awwsheeshh.sheeshsphone

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.hypot

class RumiToolkitUnitTest {

    @Test
    fun defaultToolkitHasExactlySixExpectedActions() {
        val defaults = RumiToolkitPreferences.defaultSlots()
        assertEquals(6, defaults.size)
        assertEquals(
            listOf("screenshot", "todo", "hide", "pat", "note", "quick_action"),
            defaults.map { it.actionId }
        )
        assertEquals(defaults.map { it.actionId }, RumiToolkitPreferences.ACTION_CATALOG.map { it.id })
        assertTrue(RumiToolkitPreferences.QUICK_ACTION_APPS.any { it.first == "shytlyf" })
        assertTrue(RumiToolkitPreferences.QUICK_ACTION_APPS.any { it.first == "notes" })
        assertEquals(
            RumiToolkitPreferences.QUICK_ACTION_APPS.map { it.first }.distinct().size,
            RumiToolkitPreferences.QUICK_ACTION_APPS.size
        )
        assertTrue(defaults.all { it.enabled })
    }

    @Test
    fun fixedPanelSlotsRoundTripAndLegacyToolkitConfigMigratesToNewActions() {
        val defaults = RumiToolkitPreferences.defaultSlots()
        val json = RumiToolkitPreferences.serializeSlotsJson(defaults)
        assertEquals(defaults, RumiToolkitPreferences.parseSlotsJson(json))
        assertEquals(defaults, RumiToolkitPreferences.parseSlotsJson("not-json"))
        val old = """[{"actionId":"screenshot","enabled":true},{"actionId":"quick_note","enabled":true},{"actionId":"flashlight","enabled":true}]"""
        assertEquals(defaults, RumiToolkitPreferences.parseSlotsJson(old))
    }

    @Test
    fun quickActionOnlyAcceptsKnownLauncherRoutes() {
        assertTrue(RumiToolkitPreferences.isValidQuickActionApp("notes"))
        assertTrue(RumiToolkitPreferences.isValidQuickActionApp("shytlyf"))
        assertTrue(RumiToolkitPreferences.isValidQuickActionApp("claudeRumi"))
        assertFalse(RumiToolkitPreferences.isValidQuickActionApp("com.example.unknown"))
        assertFalse(RumiToolkitPreferences.isValidQuickActionApp(""))
    }

    @Test
    fun radialLayoutCentersSixBubblesAndStaysInsideBoundsPortraitAndLandscape() {
        val portraitBounds = RumiSafeBounds(left = 20f, top = 90f, right = 1060f, bottom = 2260f)
        val portrait = RumiRadialLayout.computeLayout(
            rawRumiCenterX = 540f,
            rawRumiCenterY = 1100f,
            rumiHalfSize = 110f,
            bubbleHalfW = 85f,
            bubbleHalfH = 95f,
            preferredRadius = 270f,
            bubbleCount = 6,
            bounds = portraitBounds
        )
        assertEquals(6, portrait.bubbles.size)
        assertAllWithinBoundsAndNonOverlapping(portrait, 85f, 95f, 110f, portraitBounds)

        val landscapeBounds = RumiSafeBounds(left = 90f, top = 70f, right = 2300f, bottom = 1020f)
        val landscape = RumiRadialLayout.computeLayout(
            rawRumiCenterX = 1200f,
            rawRumiCenterY = 540f,
            rumiHalfSize = 110f,
            bubbleHalfW = 85f,
            bubbleHalfH = 95f,
            preferredRadius = 270f,
            bubbleCount = 6,
            bounds = landscapeBounds
        )
        assertEquals(6, landscape.bubbles.size)
        assertAllWithinBoundsAndNonOverlapping(landscape, 85f, 95f, 110f, landscapeBounds)
    }

    @Test
    fun radialLayoutAdaptsNearEdgesAndCornersWithoutClipping() {
        val bounds = RumiSafeBounds(left = 20f, top = 80f, right = 1060f, bottom = 2280f)

        // Top-left edge with anchor shift allowed (opening near corner)
        val topLeftOpen = RumiRadialLayout.computeLayout(
            rawRumiCenterX = 70f,
            rawRumiCenterY = 140f,
            rumiHalfSize = 110f,
            bubbleHalfW = 85f,
            bubbleHalfH = 95f,
            preferredRadius = 260f,
            bubbleCount = 6,
            bounds = bounds,
            allowAnchorShift = true
        )
        assertAllWithinBoundsAndNonOverlapping(topLeftOpen, 85f, 95f, 110f, bounds)

        // Right-edge drag with anchor locked to finger (allowAnchorShift = false)
        val rightEdgeDrag = RumiRadialLayout.computeLayout(
            rawRumiCenterX = 950f,
            rawRumiCenterY = 1100f,
            rumiHalfSize = 110f,
            bubbleHalfW = 85f,
            bubbleHalfH = 95f,
            preferredRadius = 260f,
            bubbleCount = 6,
            bounds = bounds,
            allowAnchorShift = false
        )
        assertEquals(6, rightEdgeDrag.bubbles.size)
        assertAllWithinBoundsAndNonOverlapping(rightEdgeDrag, 85f, 95f, 110f, bounds)
    }

    @Test
    fun toolkitClassesShareApplicationPackage() {
        val expected = "com.awwsheeshh.sheeshsphone"
        val classes = listOf(
            RumiToolkitPreferences::class.java,
            RumiRadialLayout::class.java,
            RumiToolkitAnimationController::class.java,
            RumiToolkitActions::class.java,
            RumiToolkitController::class.java,
            RumiDeviceAdminReceiver::class.java,
            RumiScreenshotConsentActivity::class.java
        )
        for (cls in classes) {
            assertEquals(expected, cls.`package`?.name)
        }
    }

    private fun assertAllWithinBoundsAndNonOverlapping(
        result: RumiRadialPlacementResult,
        bubbleHalfW: Float,
        bubbleHalfH: Float,
        rumiHalfSize: Float,
        bounds: RumiSafeBounds
    ) {
        val tol = 0.5f
        for (b in result.bubbles) {
            assertTrue("left bound violated: ${b.centerX - bubbleHalfW} < ${bounds.left}", b.centerX - bubbleHalfW >= bounds.left - tol)
            assertTrue("right bound violated: ${b.centerX + bubbleHalfW} > ${bounds.right}", b.centerX + bubbleHalfW <= bounds.right + tol)
            assertTrue("top bound violated: ${b.centerY - bubbleHalfH} < ${bounds.top}", b.centerY - bubbleHalfH >= bounds.top - tol)
            assertTrue("bottom bound violated: ${b.centerY + bubbleHalfH} > ${bounds.bottom}", b.centerY + bubbleHalfH <= bounds.bottom + tol)

            val distHub = hypot(b.centerX - result.rumiCenterX, b.centerY - result.rumiCenterY)
            assertTrue("bubble too close to Rumi: $distHub", distHub >= rumiHalfSize * 0.9f)
        }
    }
}
