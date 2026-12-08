package com.awwsheeshh.rumi2.ai

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class Rumi2ModelCatalogTest {

    @Test
    fun `recommended profile is feasible on OPPO CPH2757 SM7550 with sufficient available RAM and storage`() {
        val profile = Rumi2ModelCatalog.find(Rumi2ModelCatalog.DEFAULT_PROFILE_ID)
        val res = Rumi2ModelCatalog.evaluateFeasibility(
            profile = profile,
            totalRamMb = 11760L,
            availableRamMb = 4260L,
            freeStorageMb = 85800L,
            abis = listOf("arm64-v8a")
        )
        assertTrue(res.getBoolean("feasible"))
        assertTrue(res.getBoolean("compatibleWithDevice"))
        assertTrue(res.getBoolean("technicallyInstallable"))
        assertTrue(res.getBoolean("recommendedToRun"))
        assertTrue(res.getBoolean("ramOk"))
        assertEquals(0, res.getJSONArray("reasons").length())
    }

    @Test
    fun `low available RAM marks model unfeasible even when total RAM is 12GB`() {
        val profile = Rumi2ModelCatalog.find(Rumi2ModelCatalog.DEFAULT_PROFILE_ID)
        val res = Rumi2ModelCatalog.evaluateFeasibility(
            profile = profile,
            totalRamMb = 11760L,
            availableRamMb = 1200L, // Below 1850 + 768 MB headroom
            freeStorageMb = 85800L,
            abis = listOf("arm64-v8a")
        )
        assertFalse(res.getBoolean("ramOk"))
        assertTrue(res.getBoolean("technicallyInstallable"))
        assertFalse(res.getBoolean("recommendedToRun"))
        assertFalse(res.getBoolean("feasible"))
        assertTrue(res.getJSONArray("reasons").length() > 0)
    }

    @Test
    fun `insufficient storage marks model not installable and not feasible`() {
        val profile = Rumi2ModelCatalog.find(Rumi2ModelCatalog.DEFAULT_PROFILE_ID)
        val res = Rumi2ModelCatalog.evaluateFeasibility(
            profile = profile,
            totalRamMb = 11760L,
            availableRamMb = 4260L,
            freeStorageMb = 500L,
            abis = listOf("arm64-v8a")
        )
        assertFalse(res.getBoolean("storageOk"))
        assertFalse(res.getBoolean("technicallyInstallable"))
        assertFalse(res.getBoolean("feasible"))
    }

    @Test
    fun `x86 device without arm64-v8a is rejected cleanly`() {
        val profile = Rumi2ModelCatalog.find("qwen3_0_6b")
        val res = Rumi2ModelCatalog.evaluateFeasibility(
            profile = profile,
            totalRamMb = 8192L,
            availableRamMb = 4096L,
            freeStorageMb = 20000L,
            abis = listOf("x86_64")
        )
        assertFalse(res.getBoolean("compatibleWithDevice"))
        assertFalse(res.getBoolean("feasible"))
        assertFalse(res.getBoolean("hasArm64"))
    }

    @Test
    fun `invalid model pin is rejected by feasibility and hasValidPin`() {
        val base = Rumi2ModelCatalog.find("qwen3_0_6b")
        val badPin = base.copy(sha256 = "not_a_valid_sha")
        assertFalse(Rumi2ModelCatalog.hasValidPin(badPin))
        val res = Rumi2ModelCatalog.evaluateFeasibility(
            profile = badPin,
            totalRamMb = 11760L,
            availableRamMb = 4260L,
            freeStorageMb = 85800L,
            abis = listOf("arm64-v8a")
        )
        assertFalse(res.getBoolean("hasValidPin"))
        assertFalse(res.getBoolean("technicallyInstallable"))
        assertFalse(res.getBoolean("feasible"))
    }

    @Test
    fun `all catalog profiles have valid 64-char SHA-256 and litertlm extension`() {
        for (p in Rumi2ModelCatalog.PROFILES) {
            assertTrue("Invalid pin for ${p.id}", Rumi2ModelCatalog.hasValidPin(p))
        }
    }
}
