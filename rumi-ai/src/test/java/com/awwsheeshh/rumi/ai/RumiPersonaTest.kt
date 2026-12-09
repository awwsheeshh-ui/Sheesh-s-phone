package com.awwsheeshh.rumi.ai

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class RumiPersonaTest {
    @Test fun runtimeUsesTheSingleCanonicalPersona() {
        assertEquals(RumiPersona.SYSTEM_INSTRUCTION, RumiAiRuntime.SYSTEM_INSTRUCTION)
    }
    @Test fun personaKeepsIdentityAndSafetyRules() {
        val p = RumiPersona.SYSTEM_INSTRUCTION
        assertTrue(p.startsWith("You are Rumi"))
        assertTrue(p.contains("Never invent personal data"))
        assertTrue(p.contains("[Context for this reply]"))
        assertTrue(p.contains("Do not accuse the user of wasting time"))
        assertEquals(1, Regex("You are Rumi").findAll(p).count())
    }
}
