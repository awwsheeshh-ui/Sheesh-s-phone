package com.awwsheeshh.sheeshsphone.grey

import com.awwsheeshh.sheeshsphone.ScreenSpaceBounce
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.abs
import kotlin.math.hypot

class GreyBodyAndPhysicsTest {

    private fun run(body: GreyJellyBody, seconds: Float, each: (GreyJellyBody) -> Unit = {}) {
        var t = 0f
        while (t < seconds) { body.update(1f / 60f); each(body); t += 1f / 60f }
    }

    private fun quiet(body: GreyJellyBody = GreyJellyBody()) = body.apply {
        breathAmp = 0f; swayAmp = 0f; bobAmp = 0f; hopEverySec = 0f; droop = 0f
    }

    @Test
    fun `floor impact squashes then overshoots tall - jelly rebound`() {
        val b = quiet()
        b.impact(1f, 0f, -1f)
        var minY = 9f; var maxY = -9f
        run(b, 1.2f) { minY = minOf(minY, it.scaleY); maxY = maxOf(maxY, it.scaleY) }
        assertTrue("flattened (min scaleY $minY)", minY < 0.75f)
        assertTrue("rebounds past rest (max scaleY $maxY)", maxY > 1.05f)
    }

    @Test
    fun `wall impact makes him tall and thin instead`() {
        val b = quiet()
        b.impact(1f, 1f, 0f)
        var maxY = -9f
        run(b, 0.6f) { maxY = maxOf(maxY, it.scaleY) }
        assertTrue("taller on a wall hit ($maxY)", maxY > 1.2f)
    }

    @Test
    fun `squash preserves 3D volume - wider when flatter`() {
        val b = quiet()
        b.impact(0.8f, 0f, -1f)
        run(b, 0.3f) { assertEquals(1f, it.scaleX * it.scaleX * it.scaleY, 0.0001f) }
    }

    @Test
    fun `harder impacts deform more than soft ones`() {
        fun maxSquash(i: Float): Float { val b = quiet(); b.impact(i, 0f, -1f); var m = 0f; run(b, 0.5f) { m = maxOf(m, -it.squash) }; return m }
        assertTrue(maxSquash(1f) > maxSquash(0.5f))
        assertTrue(maxSquash(0.5f) > maxSquash(0.1f))
        assertEquals(0f, maxSquash(0f), 0.001f)
    }

    @Test
    fun `wobble rings for a while then settles naturally`() {
        val b = quiet()
        b.impact(1f, 0f, -1f)
        run(b, 0.5f)
        assertFalse("still wobbling after half a second", b.isSettled())
        run(b, 10f)
        assertTrue("settled within ten seconds", b.isSettled())
        assertEquals(1f, b.scaleY, 0.06f)
    }

    @Test
    fun `outline lobes ring after an impact`() {
        val b = quiet()
        b.impact(1f, 0f, -1f)
        var peak = 0f
        run(b, 1f) { peak = maxOf(peak, abs(it.lobe2Amount)) }
        assertTrue("outline deforms ($peak)", peak > 0.03f)
    }

    @Test
    fun `dragging stretches slightly toward motion and release restores shape`() {
        val b = quiet()
        repeat(30) { b.setMotion(2000f, 0f, 0.00008f, 0.16f); b.update(1f / 60f) }
        assertTrue("stretched along +x", b.stretch in 0.08f..0.17f)
        assertEquals("axis points along the motion", 0f, b.dirAngle, 0.15f)
        b.endMotion()
        run(b, 6f)
        assertEquals(0f, b.stretch, 0.03f)
        assertTrue(b.isSettled())
    }

    @Test
    fun `drag stretch is capped`() {
        val b = quiet()
        repeat(60) { b.setMotion(90000f, 0f, 0.00008f, 0.16f); b.update(1f / 60f) }
        assertTrue(b.stretch < 0.25f)
    }

    @Test
    fun `release overshoots to the other side before settling`() {
        val b = quiet()
        repeat(30) { b.setMotion(0f, 3000f, 0.00015f, 0.45f); b.update(1f / 60f) }
        b.endMotion(overshoot = true)
        var minS = 9f
        run(b, 1f) { minS = minOf(minS, it.stretch) }
        assertTrue("snaps past rest ($minS)", minS < -0.02f)
    }

    @Test
    fun `stretch axis takes the short way around`() {
        val b = quiet()
        val a170 = Math.toRadians(170.0)
        repeat(40) { b.setMotion((1000 * Math.cos(a170)).toFloat(), (1000 * Math.sin(a170)).toFloat(), 0.0001f, 0.3f) }
        val before = b.dirAngle
        assertTrue(before > 2.8f)
        val a190 = Math.toRadians(190.0)
        b.setMotion((1000 * Math.cos(a190)).toFloat(), (1000 * Math.sin(a190)).toFloat(), 0.0001f, 0.3f)
        assertTrue("moves on through pi instead of spinning back through zero", b.dirAngle > before)
    }

    @Test
    fun `hop leaves the ground and lands with a squash`() {
        val b = quiet()
        b.hop(1f)
        var maxH = 0f; var minSq = 0f
        run(b, 2f) { maxH = maxOf(maxH, it.hopHeight); minSq = minOf(minSq, it.squash) }
        assertTrue("airborne ($maxH)", maxH > 0.05f)
        assertTrue("landing squash ($minSq)", minSq < -0.05f)
        run(b, 3f)
        assertFalse(b.isHopping)
        assertEquals(0f, b.hopHeight, 0.001f)
    }

    @Test
    fun `physics never goes non finite`() {
        val b = GreyJellyBody()
        repeat(2000) {
            if (it % 50 == 0) b.impact(1f, 1f, 0f)
            if (it % 70 == 0) b.startle()
            b.setMotion(5000f * (it % 3 - 1), 4000f, 0.0002f, 0.5f)
            b.update(0.016f)
            assertTrue(b.scaleX.isFinite() && b.scaleY.isFinite() && b.offsetX.isFinite() && b.offsetY.isFinite())
            assertTrue(b.scaleY in 0.35f..1.7f)
        }
    }

    @Test
    fun `impact classes pick different reactions by intensity`() {
        assertEquals(GreyImpactClass.SOFT, GreyImpactClass.forIntensity(0.1f))
        assertEquals(GreyImpactClass.MEDIUM, GreyImpactClass.forIntensity(0.45f))
        assertEquals(GreyImpactClass.HARD, GreyImpactClass.forIntensity(0.9f))
        assertTrue(GreyImpactClass.SOFT.expression != GreyImpactClass.HARD.expression)
        assertTrue(GreyImpactClass.HARD.reactionMs > GreyImpactClass.SOFT.reactionMs)
    }

    // ----------------------------------------------------------------- throw

    private val bounds = GreyBounds(0f, 800f, 24f, 1600f)

    @Test
    fun `a slow release is not a throw`() {
        val s = GreyThrowSimulator()
        s.launch(100f, 100f, 20f, 10f, bounds)
        assertFalse(s.active)
    }

    @Test
    fun `a throw always terminates and stays on screen`() {
        for (angle in 0 until 360 step 15) {
            val s = GreyThrowSimulator()
            val rad = Math.toRadians(angle.toDouble())
            s.launch(400f, 800f, (6000 * Math.cos(rad)).toFloat(), (6000 * Math.sin(rad)).toFloat(), bounds)
            var steps = 0
            while (s.active && steps < 100_000) {
                s.step(1f / 60f)
                assertTrue(s.x in 0f..800f && s.y in 24f..1600f)
                steps++
            }
            assertFalse("angle $angle ended", s.active)
            assertTrue("angle $angle finished in under 30s of sim, took ${steps / 60f}s", steps < 1800)
        }
    }

    @Test
    fun `bounces are elastic - lose some energy but remain lively`() {
        val s = GreyThrowSimulator(dragPerSecond = 0f)
        s.launch(700f, 800f, 2000f, 0f, bounds)
        var impact: GreyImpact? = null
        while (impact == null && s.active) impact = s.step(1f / 60f)
        assertTrue(impact != null)
        assertEquals("hit the right wall, normal points left", -1f, impact!!.nx, 0f)
        assertEquals(0f, impact.ny, 0f)
        assertEquals(-2000f * ScreenSpaceBounce.GREY_RESTITUTION, s.vx, 1f)
        assertTrue("restitution above Rumi-like damping", abs(s.vx) > 1500f)
    }

    @Test
    fun `impact intensity scales with speed and drives different reactions`() {
        fun hit(v: Float): GreyImpact {
            val s = GreyThrowSimulator(dragPerSecond = 0f)
            s.launch(790f, 800f, v, 0f, bounds)
            var i: GreyImpact? = null
            var n = 0
            while (i == null && n++ < 600) i = s.step(1f / 60f)
            return i!!
        }
        val soft = hit(300f); val medium = hit(1100f); val hard = hit(4000f)
        assertTrue(soft.intensity < medium.intensity && medium.intensity < hard.intensity)
        assertEquals(GreyImpactClass.SOFT, soft.impactClass)
        assertEquals(GreyImpactClass.MEDIUM, medium.impactClass)
        assertEquals(GreyImpactClass.HARD, hard.impactClass)
    }

    @Test
    fun `corner hit reports a diagonal normal`() {
        val s = GreyThrowSimulator(dragPerSecond = 0f)
        s.launch(790f, 1590f, 1500f, 1500f, bounds)
        var i: GreyImpact? = null
        var n = 0
        while (i == null && n++ < 100) i = s.step(1f / 60f)
        assertEquals(-1f, i!!.nx, 0f); assertEquals(-1f, i.ny, 0f)
    }

    @Test
    fun `cancel stops the flight and speed is capped`() {
        val s = GreyThrowSimulator()
        s.launch(400f, 800f, 90000f, 0f, bounds)
        assertTrue(hypot(s.vx, s.vy) <= 7000.5f)
        s.cancel()
        assertFalse(s.active)
        assertEquals(null, s.step(0.016f))
    }

    @Test
    fun `degenerate bounds still terminate`() {
        val s = GreyThrowSimulator()
        s.launch(0f, 0f, 3000f, 3000f, GreyBounds(0f, 0f, 0f, 0f))
        var n = 0
        while (s.active && n++ < 10_000) s.step(1f / 60f)
        assertFalse(s.active)
    }
}
