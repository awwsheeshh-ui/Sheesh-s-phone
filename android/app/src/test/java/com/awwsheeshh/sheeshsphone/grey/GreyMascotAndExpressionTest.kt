package com.awwsheeshh.sheeshsphone.grey

import com.awwsheeshh.sheeshsphone.Mascot

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

class GreyMascotAndExpressionTest {

    @Test
    fun `no stored choice means Rumi so existing installs are untouched`() {
        assertEquals(Mascot.RUMI, Mascot.fromId(null))
        assertEquals(Mascot.RUMI, Mascot.fromId(""))
        assertEquals(Mascot.RUMI, Mascot.fromId("   "))
        assertEquals(Mascot.RUMI, Mascot.DEFAULT)
    }

    @Test
    fun `corrupt or unknown ids fall back to Rumi, valid ids round-trip`() {
        assertEquals(Mascot.RUMI, Mascot.fromId("claude"))
        assertEquals(Mascot.RUMI, Mascot.fromId("gemini"))
        assertEquals(Mascot.RUMI, Mascot.fromId("{\"x\":1}"))
        assertEquals(Mascot.GREY, Mascot.fromId("grey"))
        assertEquals(Mascot.GREY, Mascot.fromId(" GREY "))
        for (m in Mascot.values()) assertEquals(m, Mascot.fromId(m.id))
        assertTrue(Mascot.isValid("rumi"))
        assertTrue(Mascot.isValid("grey"))
        assertFalse(Mascot.isValid("both"))
        assertFalse(Mascot.isValid(null))
    }

    @Test
    fun `Rumi, BLUE, and GREY are separate selectable mascots so there is nothing like a both option`() {
        assertEquals(setOf("rumi", "blue", "grey"), Mascot.values().map { it.id }.toSet())
    }

    @Test
    fun `all fifteen required expressions exist and have an eye pose`() {
        assertEquals(15, GreyExpression.REQUIRED.size)
        assertTrue(GreyEyeLibrary.isComplete())
        for (e in GreyExpression.values()) assertEquals(Eye.COUNT, GreyEyeLibrary.poseFor(e).values.size)
    }

    @Test
    fun `expressions are visually distinct - no two poses are identical`() {
        val all = GreyExpression.values()
        for (i in all.indices) for (j in i + 1 until all.size) {
            val a = GreyEyeLibrary.poseFor(all[i]).values
            val b = GreyEyeLibrary.poseFor(all[j]).values
            assertFalse("${all[i]} and ${all[j]} share an identical pose", a.contentEquals(b))
        }
    }

    @Test
    fun `required eye behaviours are encoded in the poses`() {
        val normal = GreyEyeLibrary.poseFor(GreyExpression.NORMAL)
        val confused = GreyEyeLibrary.poseFor(GreyExpression.CONFUSED)
        assertTrue("confusion is asymmetric", confused[Eye.OPEN_L] != confused[Eye.OPEN_R])
        val nervous = GreyEyeLibrary.poseFor(GreyExpression.NERVOUS)
        assertTrue("nervous pupils shrink", nervous[Eye.PUPIL] < normal[Eye.PUPIL])
        assertTrue(nervous[Eye.TREMBLE] > 0.5f)
        val surprised = GreyEyeLibrary.poseFor(GreyExpression.SURPRISED)
        assertTrue("surprise widens", surprised[Eye.OPEN_L] > 1.3f && surprised[Eye.SIZE_L] > 1.2f)
        assertTrue(GreyEyeLibrary.poseFor(GreyExpression.HAPPY)[Eye.SMILE] > 0.5f)
        assertTrue(GreyEyeLibrary.poseFor(GreyExpression.SAD)[Eye.TILT_L] < -0.4f)
        assertTrue(GreyEyeLibrary.poseFor(GreyExpression.ANGRY)[Eye.TILT_L] > 0.5f)
        assertTrue(GreyEyeLibrary.poseFor(GreyExpression.SLEEPY)[Eye.OPEN_L] < 0.4f)
        assertEquals(1f, GreyEyeLibrary.poseFor(GreyExpression.EMBARRASSED)[Eye.BLUSH], 0.001f)
        val playful = GreyEyeLibrary.poseFor(GreyExpression.PLAYFUL)
        assertTrue("playful is a near-wink", playful[Eye.OPEN_R] < playful[Eye.OPEN_L] - 0.3f)
        assertEquals(0f, GreyEyeLibrary.poseFor(GreyExpression.FOCUSED)[Eye.WANDER], 0f)
        assertEquals(1f, GreyEyeLibrary.poseFor(GreyExpression.WATCHING)[Eye.SCAN], 0f)
        assertEquals(1f, GreyEyeLibrary.poseFor(GreyExpression.MUSIC)[Eye.NOTE], 0f)
        assertEquals(1f, GreyEyeLibrary.poseFor(GreyExpression.VIDEO)[Eye.SCREEN], 0f)
    }

    @Test
    fun `every Rumi expression string resolves to some GREY expression`() {
        val rumi = listOf(
            "idle", "happy", "angry", "sad", "sleepy", "sleeping", "surprised", "mischievous", "love",
            "bored", "sassy", "yawn", "eating", "dance", "focused", "dizzy", "study", "unknown-thing", "", null
        )
        for (r in rumi) assertNotNull(GreyExpressionResolver.resolve(r, "none", "float"))
    }

    @Test
    fun `music and video context states map to GREY's listening and screen eyes`() {
        // headphones prop is what the existing engine emits while music plays
        assertEquals(GreyExpression.MUSIC, GreyExpressionResolver.resolve("dance", "headphones", "float"))
        assertEquals(GreyExpression.MUSIC, GreyExpressionResolver.resolve("happy", "headphones", "float"))
        // a celebration dance without headphones is excitement, not listening
        assertEquals(GreyExpression.HAPPY, GreyExpressionResolver.resolve("dance", "none", "float"))
        // entry reaction is a surprise before the dance starts
        assertEquals(GreyExpression.SURPRISED, GreyExpressionResolver.resolve("surprised", "headphones", "float"))
        // popcorn prop = video playing; paused video = waiting/watching
        assertEquals(GreyExpression.VIDEO, GreyExpressionResolver.resolve("happy", "popcorn", "sit"))
        assertEquals(GreyExpression.WATCHING, GreyExpressionResolver.resolve("bored", "popcorn", "sit"))
        assertEquals(GreyExpression.FOCUSED, GreyExpressionResolver.resolve("idle", "book", "sit"))
        assertEquals(GreyExpression.SLEEPY, GreyExpressionResolver.resolve("sleepy", "book", "sit"))
    }

    @Test
    fun `study mode always focuses, and sleeping stays sleeping`() {
        assertEquals(GreyExpression.FOCUSED, GreyExpressionResolver.resolve("happy", "none", "float", studyMode = true))
        assertEquals(GreyExpression.SLEEPING, GreyExpressionResolver.resolve("sleeping", "none", "curl"))
    }

    @Test
    fun `GREY-only ids pass straight through`() {
        for (id in GreyExpression.GREY_ONLY_IDS) {
            assertEquals(GreyExpression.fromId(id), GreyExpressionResolver.resolve(id, "none", "float"))
        }
    }

    @Test
    fun `voice never reuses Rumi phrasing and passes unknown lines through`() {
        assertEquals("Eep! Something pinged me!", GreyVoice.translateContextLine("Ping!"))
        assertEquals("Do the thing at 5pm", GreyVoice.translateContextLine("Do the thing at 5pm"))
        for (k in GreyVoice.keys()) {
            val line = GreyVoice.line(k)
            assertTrue(k, line.isNotBlank())
            assertFalse(k, line.contains("Rumi"))
            assertFalse(k, line.contains("Prrrr"))
            assertFalse(k, line.contains("Mrrp~ I'm awake"))
        }
    }
}
