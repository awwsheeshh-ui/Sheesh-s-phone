package com.awwsheeshh.sheeshsphone

import com.awwsheeshh.sheeshsphone.blue.BlueColors
import com.awwsheeshh.sheeshsphone.blue.BlueExpressions
import com.awwsheeshh.sheeshsphone.blue.BlueEyeRig
import com.awwsheeshh.sheeshsphone.blue.BlueImpactLevel
import com.awwsheeshh.sheeshsphone.blue.BlueJellyBody
import com.awwsheeshh.sheeshsphone.blue.BlueThrowPhysics
import com.awwsheeshh.sheeshsphone.blue.BluePreset
import com.awwsheeshh.sheeshsphone.blue.BluePresetHost
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import kotlin.math.abs

/** BLUE: expression library, eye rig, jelly + throw physics, mascot selection and integration guards. */
class BlueMascotUnitTest {

    private fun source(path: String): String =
        listOf("src/main/java/com/awwsheeshh/sheeshsphone/$path", "app/src/main/java/com/awwsheeshh/sheeshsphone/$path", "android/app/src/main/java/com/awwsheeshh/sheeshsphone/$path")
            .map(::File).firstOrNull { it.exists() }?.readText() ?: throw AssertionError("source file not found: $path")

    // ---- expression library ------------------------------------------------
    @Test
    fun `all required emotional states exist with unique ids`() {
        val required = listOf("idle", "confused", "curious", "nervous", "surprised", "happy", "excited", "sad", "sleepy", "angry",
            "embarrassed", "playful", "focused", "watching", "music", "video")
        for (id in required) assertTrue("missing $id", BlueExpressions.has(id))
        assertEquals(BlueExpressions.ALL.size, BlueExpressions.ids.toSet().size)
    }

    @Test
    fun `body colour follows emotion`() {
        fun rgb(id: String) = BlueColors.rgb(BlueExpressions.get(id).color)
        val idle = rgb("idle"); val angry = rgb("angry"); val nervous = rgb("nervous"); val blush = rgb("embarrassed")
        assertTrue("default is blue", idle[2] > idle[0] && idle[2] > idle[1] * 0.9f)
        assertTrue("angry is red/warm", angry[0] > angry[2] * 1.8f)
        fun sat(c: FloatArray) = (c.max() - c.min()) / c.max()
        assertTrue("nervous is desaturated", sat(nervous) < sat(idle))
        assertTrue("embarrassed is pink", blush[0] > blush[1] && blush[2] > blush[1])
        assertTrue(BlueExpressions.get("embarrassed").blush >= 0.9f)
    }

    @Test
    fun `shared companion vocabulary resolves to BLUE expressions`() {
        assertEquals("music", BlueExpressions.resolve("dance", "headphones"))
        assertEquals("music", BlueExpressions.resolve("happy", "headphones"))
        assertEquals("video", BlueExpressions.resolve("happy", "popcorn"))
        assertEquals("focused", BlueExpressions.resolve("idle", "book"))
        assertEquals("focused", BlueExpressions.resolve("happy", "none", studyMode = true))
        assertEquals("playful", BlueExpressions.resolve("mischievous", "none"))
        assertEquals("sleepy", BlueExpressions.resolve("yawn", "none"))
        assertEquals("idle", BlueExpressions.resolve("totally-unknown", "none"))
        assertEquals("angry", BlueExpressions.resolve("angry", "headphones"))
    }

    // ---- eye rig ---------------------------------------------------------------
    @Test
    fun `eye transitions are smooth springs, not instant swaps`() {
        val rig = BlueEyeRig(1L)
        rig.setExpression(BlueExpressions.get("surprised"))
        rig.update(1f / 60f)
        val first = rig.leftShape().open
        assertTrue("moved toward the target", first > 1f)
        assertTrue("but did not jump there", first < BlueExpressions.get("surprised").left.open - 0.05f)
        repeat(120) { rig.update(1f / 60f) }
        assertEquals(BlueExpressions.get("surprised").left.open, rig.leftShape().open, 0.02f)
    }

    @Test
    fun `eyes can be asymmetric and blink`() {
        val rig = BlueEyeRig(2L)
        rig.setExpression(BlueExpressions.get("confused"))
        repeat(90) { rig.update(1f / 60f) }
        assertTrue("confused eyes differ", abs(rig.leftShape().open - rig.rightShape().open) > 0.3f)
        rig.setExpression(BlueExpressions.get("idle"))
        var blinked = false
        repeat(60 * 12) { rig.update(1f / 60f); if (rig.blink > 0.5f) blinked = true }
        assertTrue("idle BLUE blinks", blinked)
    }

    @Test
    fun `gaze goes where it is told and then returns to the expression behaviour`() {
        val rig = BlueEyeRig(3L)
        rig.setExpression(BlueExpressions.get("focused"))
        rig.lookAt(1f, 0f, 0.5f)
        repeat(20) { rig.update(1f / 60f) }
        assertTrue(rig.gazeX > 0.5f)
        repeat(120) { rig.update(1f / 60f) }
        assertTrue("focused gaze locks forward again", abs(rig.gazeX) < 0.1f)
    }

    @Test
    fun `colour is living - the core leads and the shell lags`() {
        val rig = BlueEyeRig(4L)
        repeat(10) { rig.update(1f / 60f) }
        val core0 = rig.core.copyOf(); val shell0 = rig.shell.copyOf()
        rig.setExpression(BlueExpressions.get("angry"))
        repeat(12) { rig.update(1f / 60f) }
        val (coreTarget, shellTarget) = BlueColors.tones(BlueColors.rgb(BlueExpressions.get("angry").color))
        fun progress(now: FloatArray, start: FloatArray, target: FloatArray): Float {
            var moved = 0f; var total = 0f
            for (i in 0..2) { moved += abs(now[i] - start[i]); total += abs(target[i] - start[i]) }
            return moved / total
        }
        assertTrue("core reacts first", progress(rig.core, core0, coreTarget) > progress(rig.shell, shell0, shellTarget) + 0.2f)
        repeat(300) { rig.update(1f / 60f) }
        assertTrue("shell eventually follows", rig.shell[0] > shell0[0] + 20f)
    }

    // ---- jelly body ------------------------------------------------------------
    @Test
    fun `impact squashes then the body settles by itself`() {
        val body = BlueJellyBody()
        val spec = BlueExpressions.IDLE
        repeat(60) { body.update(1f / 60f, spec, "float", 1f) }
        body.impact(0f, 1f, 1f)
        var peak = 0f
        repeat(30) { body.update(1f / 60f, spec, "float", 1f); peak = maxOf(peak, abs(body.sq.x)) }
        assertTrue("visible squash", peak > 0.12f)
        repeat(60 * 6) { body.update(1f / 60f, spec, "float", 1f) }
        assertTrue("settled", abs(body.sq.x) < 0.06f && body.radial.all { abs(it) < 0.02f })
    }

    @Test
    fun `squash and stretch preserve volume`() {
        val body = BlueJellyBody()
        for (sq in listOf(-0.3f, -0.1f, 0f, 0.2f, 0.4f)) {
            body.sq.x = sq
            assertEquals(1f, body.scaleX * body.scaleY, 0.001f)
        }
    }

    @Test
    fun `motion stretches toward the direction of movement and recovers`() {
        val body = BlueJellyBody()
        body.motionVx = 1500f; body.motionVy = 0f
        repeat(30) { body.update(1f / 60f, BlueExpressions.IDLE, "float", 1f) }
        assertTrue(body.stretch.x > 0.15f)
        assertEquals(0f, body.stretchAngDeg, 1f)
        body.motionVx = 0f
        repeat(60 * 3) { body.update(1f / 60f, BlueExpressions.IDLE, "float", 1f) }
        assertTrue("recovered natural shape", abs(body.stretch.x) < 0.02f)
    }

    @Test
    fun `hop lands with a squash`() {
        val body = BlueJellyBody()
        var landed = 0f
        body.onLand = { landed = it }
        body.hopUp(240f)
        repeat(120) { body.update(1f / 60f, BlueExpressions.IDLE, "float", 1f) }
        assertTrue(landed > 100f)
        assertEquals(0f, body.hop, 0.001f)
    }

    // ---- throw physics -----------------------------------------------------------
    @Test
    fun `thrown BLUE bounces off edges stays in bounds and settles`() {
        val phys = BlueThrowPhysics(0f, 600f, 0f, 1200f)
        phys.launch(300f, 600f, 3000f, -400f)
        var bounces = 0; var strongest = 0f
        var steps = 0
        while (phys.active && steps++ < 60 * 30) {
            phys.step(1f / 60f)?.let { bounces++; strongest = maxOf(strongest, it.intensity) }
            assertTrue(phys.x in 0f..600f && phys.y in 0f..1200f)
        }
        assertFalse("came to rest", phys.active)
        assertTrue("bounced at least once", bounces >= 1)
        assertTrue("first hit was hard", strongest > 0.4f)
    }

    @Test
    fun `impact reaction depends on intensity`() {
        assertEquals(BlueImpactLevel.SOFT, BlueImpactLevel.of(0.1f))
        assertEquals(BlueImpactLevel.MEDIUM, BlueImpactLevel.of(0.4f))
        assertEquals(BlueImpactLevel.HARD, BlueImpactLevel.of(0.9f))
        assertNull(BlueImpactLevel.SOFT.expression)
        assertTrue(BlueExpressions.has(BlueImpactLevel.MEDIUM.expression))
        assertTrue(BlueExpressions.has(BlueImpactLevel.HARD.expression))
    }

    @Test
    fun `gentle drop does not trigger a bounce impact`() {
        val phys = BlueThrowPhysics(0f, 600f, 0f, 1200f)
        phys.launch(300f, 600f, 60f, 0f)
        repeat(300) { assertNull(phys.step(1f / 60f)) }
    }

    // ---- presets -------------------------------------------------------------------
    @Test
    fun `every preset runs against the host and ids are unique`() {
        assertEquals(BluePreset.values().size, BluePreset.values().map { it.id }.toSet().size)
        val body = BlueJellyBody()
        val queued = ArrayList<() -> Unit>()
        val shown = ArrayList<String>()
        val host = object : BluePresetHost {
            override val body = body
            override fun later(delayMs: Long, action: () -> Unit) { queued.add(action) }
            override fun showExpression(id: String, holdMs: Long) { shown.add(id) }
        }
        for (p in BluePreset.values()) { p.run(host); queued.toList().also { queued.clear() }.forEach { it() } }
        assertTrue(shown.all { BlueExpressions.has(it) })
        assertNotNull(BluePreset.byId("bounce"))
        assertNull(BluePreset.byId("nope"))
    }

    // ---- mascot selection ----------------------------------------------------------------
    @Test
    fun `mascot ids fall back to Rumi and only valid ids are accepted`() {
        assertEquals(Mascot.RUMI, Mascot.fromId(null))
        assertEquals(Mascot.RUMI, Mascot.fromId(""))
        assertEquals(Mascot.RUMI, Mascot.fromId("both"))
        assertEquals(Mascot.BLUE, Mascot.fromId(" Blue "))
        assertTrue(Mascot.isValid("rumi") && Mascot.isValid("blue"))
        assertFalse(Mascot.isValid("claude") || Mascot.isValid(null))
        assertEquals(Mascot.RUMI, Mascot.DEFAULT)
    }

    // ---- integration guards (source level, like the existing overlay tests) --------------------
    @Test
    fun `only one mascot window can exist - attach tears down first and the service owns one view`() {
        val service = source("RumiFloatingService.kt")
        val attach = service.substring(service.indexOf("private fun attachOverlay()"), service.indexOf("private fun bindDragAndTap"))
        assertTrue("old window removed before the new one is built", attach.indexOf("removeOverlayViews()") in 0..700)
        assertEquals("a single published character view", 1, Regex("\\brumiView = pet\\b").findAll(service).count())
        assertTrue(service.contains("private var rumiView: RumiCharacterView?"))
        assertEquals("one BLUE view construction site", 1, Regex("BlueJellyView\\(this\\)").findAll(service).count())
        assertEquals("one Rumi view construction site", 1, Regex("RumiSharedOverlayView\\(this\\)").findAll(service).count())
        assertTrue("teardown clears the mascot marker", service.contains("attachedMascot = null"))
        assertTrue("teardown cancels throw physics", service.substring(service.indexOf("private fun removeOverlayViews()")).take(900).contains("stopThrow()"))
    }

    @Test
    fun `switching is handled by the existing service - no second service or overlay`() {
        val service = source("RumiFloatingService.kt")
        assertTrue(service.contains("ACTION_MASCOT_CHANGED"))
        assertTrue("every intent verifies the selected mascot", service.contains("syncMascot()"))
        val plugin = source("RumiPlugin.kt")
        val setMascot = plugin.substring(plugin.indexOf("fun setMascot"), plugin.indexOf("fun setMascot") + 900)
        assertTrue(setMascot.contains("Mascot.isValid(raw)"))
        assertTrue("reuses RumiFloatingService, never starts a new one", setMascot.contains("RumiFloatingService.isRunning") && !setMascot.contains("startForegroundService"))
        assertFalse("no extra service class exists", File("android/app/src/main/java/com/awwsheeshh/sheeshsphone/blue").listFiles().orEmpty().any { it.readText().contains(": Service()") })
    }

    @Test
    fun `selection persists in the existing prefs and is part of the existing backup`() {
        val prefs = source("RumiPreferences.kt")
        assertTrue(prefs.contains("KEY_ACTIVE_MASCOT = \"active_mascot\""))
        assertTrue("default is Rumi so existing installs are unchanged", prefs.contains("?: Mascot.DEFAULT.id"))
        val backup = source("backup/AndroidBackupGateway.kt")
        assertTrue(backup.contains("put(\"active_mascot\""))
        assertTrue("import is optional/additive", backup.contains("if (obj.has(\"active_mascot\"))"))
    }

    @Test
    fun `BLUE does not reuse Rumi artwork or code`() {
        for (name in listOf("blue/BlueJellyView.kt", "blue/BlueExpressions.kt", "blue/BlueJellyModel.kt", "blue/BlueTheme.kt")) {
            val code = source(name)
            assertFalse("$name must not depend on Rumi's renderer", code.contains("RumiOverlayView") || code.contains("RumiSharedOverlayView") || code.contains("companion-art") || code.contains("rumi-overlay.html"))
        }
    }

    @Test
    fun `Rumi renderers are untouched except the interface default`() {
        val shared = source("RumiSharedOverlayView.kt")
        assertTrue(shared.contains("class RumiSharedOverlayView"))
        assertFalse(shared.contains("Blue"))
        assertFalse(source("RumiOverlayView.kt").contains("Blue"))
        assertFalse(source("RumiAnimationController.kt").contains("Blue"))
    }
}
