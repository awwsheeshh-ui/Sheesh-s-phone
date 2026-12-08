package com.awwsheeshh.sheeshsphone.grey

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.abs
import kotlin.random.Random

class GreyEyeControllerTest {

    private fun run(c: GreyEyeController, seconds: Float, dt: Float = 1f / 60f, each: (GreyEyeController) -> Unit = {}) {
        var t = 0f
        while (t < seconds) { c.update(dt); each(c); t += dt }
    }

    @Test
    fun `expression change is a continuous transition, not a swap`() {
        val c = GreyEyeController(Random(1), GreyExpression.NORMAL)
        c.setExpression(GreyExpression.SURPRISED)
        // immediately after the change the lids have not teleported
        assertEquals(1f, c[Eye.OPEN_L], 0.0001f)
        c.update(1f / 60f)
        val first = c[Eye.OPEN_L]
        assertTrue("moves toward the target", first > 1f)
        assertTrue("but nowhere near it yet", first < 1.2f)
        run(c, 2f)
        assertEquals(1.42f, c[Eye.OPEN_L], 0.03f)
    }

    @Test
    fun `an interrupted transition keeps moving from where it was`() {
        val c = GreyEyeController(Random(2), GreyExpression.NORMAL)
        c.setExpression(GreyExpression.SAD)
        run(c, 0.1f)
        val mid = c[Eye.TILT_L]
        c.setExpression(GreyExpression.ANGRY)
        c.update(1f / 120f)
        assertTrue("no jump on interruption", abs(c[Eye.TILT_L] - mid) < 0.1f)
        run(c, 2.5f)
        assertEquals(0.82f, c[Eye.TILT_L], 0.04f)
    }

    @Test
    fun `lids overshoot slightly - jelly-like pop on surprise`() {
        val c = GreyEyeController(Random(3), GreyExpression.NORMAL)
        c.setExpression(GreyExpression.SURPRISED)
        var peak = 0f
        run(c, 1.5f) { peak = maxOf(peak, it[Eye.OPEN_L]) }
        assertTrue("peak $peak should exceed the 1.42 target", peak > 1.43f)
    }

    @Test
    fun `every expression settles and never produces NaN or runaway values`() {
        for (e in GreyExpression.values()) {
            val c = GreyEyeController(Random(4))
            c.setExpression(e)
            run(c, 4f) {
                for (i in 0 until Eye.COUNT) {
                    assertFalse("$e ${Eye.NAMES[i]} NaN", it[i].isNaN())
                    assertTrue("$e ${Eye.NAMES[i]} bounded", abs(it[i]) < 6f)
                }
                assertFalse(it.gazeX().isNaN() || it.gazeY().isNaN())
            }
            assertTrue("$e settles", c.isSettled(0.05f))
        }
    }

    @Test
    fun `a huge frame delta cannot blow the springs up`() {
        val c = GreyEyeController(Random(5))
        c.setExpression(GreyExpression.SURPRISED)
        c.update(50f)
        for (i in 0 until Eye.COUNT) assertTrue(abs(c[i]) < 6f)
    }

    @Test
    fun `eyes blink on their own and a sleeping or smiling eye does not`() {
        val c = GreyEyeController(Random(6), GreyExpression.NORMAL)
        var blinks = 0
        var prev = 0f
        run(c, 30f) { val b = it.blinkAmount(); if (prev < 0.5f && b >= 0.5f) blinks++; prev = b }
        assertTrue("normal eyes blink several times in 30s, got $blinks", blinks in 4..20)

        val sleeping = GreyEyeController(Random(6), GreyExpression.SLEEPING)
        var sleepBlink = 0f
        run(sleeping, 20f) { sleepBlink = maxOf(sleepBlink, it.blinkAmount()) }
        assertEquals(0f, sleepBlink, 0f)

        val happy = GreyEyeController(Random(6), GreyExpression.HAPPY)
        var happyBlink = 0f
        run(happy, 20f) { happyBlink = maxOf(happyBlink, it.blinkAmount()) }
        assertEquals("happy crescents don't blink", 0f, happyBlink, 0f)
    }

    @Test
    fun `nervous eyes blink faster than focused eyes`() {
        fun count(e: GreyExpression): Int {
            val c = GreyEyeController(Random(8), e)
            var n = 0; var prev = 0f
            run(c, 60f) { val b = it.blinkAmount(); if (prev < 0.5f && b >= 0.5f) n++; prev = b }
            return n
        }
        assertTrue(count(GreyExpression.NERVOUS) > count(GreyExpression.FOCUSED))
    }

    @Test
    fun `blinkNow closes then reopens the lids`() {
        val c = GreyEyeController(Random(9))
        c.blinkNow()
        var peak = 0f
        run(c, 0.4f) { peak = maxOf(peak, it.blinkAmount()) }
        assertTrue(peak > 0.9f)
        assertEquals(0f, c.blinkAmount(), 0.01f)
        assertTrue(c.open(true) > 0.9f)
    }

    @Test
    fun `lookAt overrides wander and then releases`() {
        val c = GreyEyeController(Random(10), GreyExpression.CONFUSED)
        c.lookAt(1f, 0f, 1f)
        run(c, 0.6f)
        assertTrue("looks right", c.gazeX() > 0.8f)
        run(c, 3f)
        assertTrue("override expired: gaze is back to the expression's drift", c.gazeX() < 0.9f || c.gazeX() > -2f)
    }

    @Test
    fun `watching scans left and right`() {
        val c = GreyEyeController(Random(11), GreyExpression.WATCHING)
        var min = 9f; var max = -9f
        run(c, 8f) { min = minOf(min, it.gazeX()); max = maxOf(max, it.gazeX()) }
        assertTrue("scan range ${min}..${max}", min < -0.4f && max > 0.4f)
    }

    @Test
    fun `focused gaze stays locked`() {
        val c = GreyEyeController(Random(12), GreyExpression.FOCUSED)
        var span = 0f; var min = 9f; var max = -9f
        run(c, 8f) { min = minOf(min, it.gazeX()); max = maxOf(max, it.gazeX()); span = max - min }
        assertTrue("focused span $span", span < 0.2f)
    }

    @Test
    fun `seeded controllers are deterministic`() {
        fun trace(): List<Float> {
            val c = GreyEyeController(Random(42), GreyExpression.CURIOUS)
            val out = mutableListOf<Float>()
            run(c, 3f) { out.add(it.gazeX() + it.blinkAmount()) }
            return out
        }
        assertEquals(trace(), trace())
    }

    @Test
    fun `kick gives a reflex that returns to the expression`() {
        val c = GreyEyeController(Random(13))
        run(c, 1f)
        c.kick(Eye.OPEN_L, 18f)
        var peak = 0f
        run(c, 1f) { peak = maxOf(peak, it[Eye.OPEN_L]) }
        assertTrue(peak > 1.15f)
        run(c, 3f)
        assertEquals(1f, c[Eye.OPEN_L], 0.03f)
    }
}
