package com.awwsheeshh.sheeshsphone

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class ScreenSpaceBounceUnitTest {
    @Test
    fun `corner overshoot reflects on both axes`() {
        val point = ScreenSpaceBounce.reflect(110f, 110f, 0f, 100f, 0f, 100f, 0.5f)
        assertEquals(95f, point.x, 0.001f)
        assertEquals(95f, point.y, 0.001f)
    }

    @Test
    fun `all edges reflect back inside their bounds`() {
        val leftTop = ScreenSpaceBounce.reflect(-10f, -10f, 0f, 100f, 0f, 100f, 0.5f)
        val rightBottom = ScreenSpaceBounce.reflect(110f, 110f, 0f, 100f, 0f, 100f, 0.5f)
        assertEquals(5f, leftTop.x, 0.001f)
        assertEquals(5f, leftTop.y, 0.001f)
        assertEquals(95f, rightBottom.x, 0.001f)
        assertEquals(95f, rightBottom.y, 0.001f)
    }

    @Test
    fun `BLUE and GREY bounce more than Rumi`() {
        val rumi = ScreenSpaceBounce.reflect(120f, 50f, 0f, 100f, 0f, 100f, ScreenSpaceBounce.RUMI_RESTITUTION)
        val blue = ScreenSpaceBounce.reflect(120f, 50f, 0f, 100f, 0f, 100f, ScreenSpaceBounce.BLUE_RESTITUTION)
        val grey = ScreenSpaceBounce.reflect(120f, 50f, 0f, 100f, 0f, 100f, ScreenSpaceBounce.GREY_RESTITUTION)
        assertTrue(blue.x < rumi.x)
        assertTrue(grey.x < blue.x)
    }
}
