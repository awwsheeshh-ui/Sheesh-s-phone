package com.awwsheeshh.sheeshsphone.grey

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.abs

class GreyColorTest {

    private fun red(c: Int) = (c shr 16) and 0xFF
    private fun green(c: Int) = (c shr 8) and 0xFF
    private fun blue(c: Int) = c and 0xFF
    private fun saturation(c: Int): Float {
        val mx = maxOf(red(c), green(c), blue(c)).toFloat(); val mn = minOf(red(c), green(c), blue(c)).toFloat()
        return if (mx == 0f) 0f else (mx - mn) / mx
    }
    private fun settle(c: GreyColorController, s: Float = 5f) { var t = 0f; while (t < s) { c.update(1f / 60f); t += 1f / 60f } }

    @Test
    fun `default body is blue`() {
        val c = GreyColorController()
        assertTrue(blue(c.mid) > red(c.mid) && blue(c.mid) > green(c.mid) - 40)
    }

    @Test
    fun `angry is red and warm`() {
        val c = GreyColorController(); c.setExpression(GreyExpression.ANGRY); settle(c)
        assertTrue(red(c.mid) > 180 && red(c.mid) > blue(c.mid) + 80)
    }

    @Test
    fun `nervous is paler and less saturated than normal`() {
        val normal = GreyColorController(); settle(normal)
        val nervous = GreyColorController(); nervous.setExpression(GreyExpression.NERVOUS); settle(nervous)
        assertTrue(saturation(nervous.mid) < saturation(normal.mid) - 0.1f)
        assertTrue(green(nervous.mid) > green(normal.mid))
    }

    @Test
    fun `embarrassed goes pink`() {
        val c = GreyColorController(); c.setExpression(GreyExpression.EMBARRASSED); settle(c)
        assertTrue(red(c.mid) > blue(c.mid) - 40 && red(c.mid) > 200)
    }

    @Test
    fun `colour spreads from the heart outward - core leads, skin lags`() {
        val c = GreyColorController(); c.setExpression(GreyExpression.ANGRY)
        repeat(18) { c.update(1f / 60f) } // 0.3 s
        val target = GreyColors.paletteFor(GreyExpression.ANGRY)
        val coreProgress = abs(red(c.core) - 0xA8).toFloat() / abs(red(target.core) - 0xA8)
        val rimProgress = abs(red(c.rim) - 0x3E).toFloat() / abs(red(target.rim) - 0x3E)
        assertTrue("core $coreProgress should lead rim $rimProgress", coreProgress > rimProgress + 0.1f)
    }

    @Test
    fun `transition is gradual and bloom decays`() {
        val c = GreyColorController(); c.setExpression(GreyExpression.ANGRY)
        c.update(1f / 60f)
        assertTrue(red(c.mid) < 0xA0)
        assertEquals(1f, c.bloom, 0.05f)
        settle(c)
        assertEquals(0f, c.bloom, 0f)
        assertTrue(c.isSettled())
    }

    @Test
    fun `every expression has its own palette and all colours are opaque`() {
        val seen = HashSet<Int>()
        for (e in GreyExpression.values()) {
            val p = GreyColors.paletteFor(e)
            assertEquals(0xFF, p.mid ushr 24)
            seen.add(p.mid)
        }
        assertTrue("palettes should be varied", seen.size >= 16)
    }
}
