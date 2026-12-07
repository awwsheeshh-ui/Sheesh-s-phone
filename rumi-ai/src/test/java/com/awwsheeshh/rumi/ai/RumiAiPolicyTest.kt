package com.awwsheeshh.rumi.ai

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Unit tests for the pure decision helpers.
 *
 * Everything here is deliberately free of Android and LiteRT-LM types so the
 * download/resume/checksum policy and the runtime-version gate can be verified
 * on a JVM. The on-device behaviour itself is what the acceptance gate is for.
 */
class RumiAiPolicyTest {

    private val MIB = 1024L * 1024L
    private val HEADROOM = 512L * MIB

    // ------------------------------------------------------------ resume

    @Test
    fun resumeHeaderIsOnlySentWhenBytesAlreadyExist() {
        assertNull(RumiAiModelStore.Companion.Policy.resumeHeader(0L))
        assertEquals("bytes=1048576-", RumiAiModelStore.Companion.Policy.resumeHeader(1024L * 1024L))
    }

    @Test
    fun aFreshDownloadAcceptsAnySuccessStatus() {
        assertTrue(RumiAiModelStore.Companion.Policy.isResumeHonoured(200, 0L))
        assertTrue(RumiAiModelStore.Companion.Policy.isResumeHonoured(206, 0L))
        assertFalse(RumiAiModelStore.Companion.Policy.isResumeHonoured(404, 0L))
    }

    @Test
    fun aResumedDownloadIsOnlyHonouredBy206() {
        assertTrue(RumiAiModelStore.Companion.Policy.isResumeHonoured(206, 4096L))
        assertFalse(
            "A 200 while resuming means the server ignored Range: appending that " +
                "body would corrupt the artifact.",
            RumiAiModelStore.Companion.Policy.isResumeHonoured(200, 4096L)
        )
    }

    @Test
    fun partialIsDiscardedWhenTheServerIgnoredTheRangeHeader() {
        assertTrue(RumiAiModelStore.Companion.Policy.mustDiscardPartial(200, 4096L))
        assertFalse(RumiAiModelStore.Companion.Policy.mustDiscardPartial(206, 4096L))
        assertFalse(RumiAiModelStore.Companion.Policy.mustDiscardPartial(200, 0L))
        assertFalse(RumiAiModelStore.Companion.Policy.mustDiscardPartial(500, 4096L))
    }

    // ----------------------------------------------------------- headroom

    @Test
    fun headroomMustCoverTheRemainingBytesPlusTheReserve() {
        val remaining = 100L * MIB
        assertFalse(RumiAiModelStore.Companion.Policy.hasHeadroom(remaining, remaining))
        assertFalse(RumiAiModelStore.Companion.Policy.hasHeadroom(remaining + HEADROOM - 1, remaining))
        assertTrue(RumiAiModelStore.Companion.Policy.hasHeadroom(remaining + HEADROOM, remaining))
    }

    // ----------------------------------------------------------- checksum

    @Test
    fun checksumComparisonIgnoresFormattingButNotLength() {
        val sha = RumiAiModel.SHA256
        assertTrue(RumiAiModelStore.Companion.Policy.checksumMatches(sha, sha))
        assertTrue(RumiAiModelStore.Companion.Policy.checksumMatches(sha.uppercase(), sha))
        assertTrue(RumiAiModelStore.Companion.Policy.checksumMatches(sha, " " + sha + " "))
        assertFalse(
            "A truncated digest must not pass: a partial file that happens to " +
                "start with the right bytes is exactly the failure to catch.",
            RumiAiModelStore.Companion.Policy.checksumMatches(sha, sha.substring(0, 63))
        )
        assertFalse(RumiAiModelStore.Companion.Policy.checksumMatches(sha, "0".repeat(64)))
        assertFalse(RumiAiModelStore.Companion.Policy.checksumMatches("", sha))
    }

    @Test
    fun normalizeStripsSeparatorsAndCase() {
        assertEquals(
            "181938105e0eefd105961417e8da75903eacda102c4fce9ce90f50b97139a63c",
            RumiAiModelStore.Companion.Policy.normalize("1819:3810 5E0EEFD1") +
                RumiAiModelStore.Companion.Policy.normalize("05961417e8da75903eacda102c4fce9ce90f50b97139a63c")
        )
    }

    @Test
    fun sizeIsCheckedAgainstThePin() {
        assertTrue(RumiAiModelStore.Companion.Policy.sizeMatches(RumiAiModel.SIZE_BYTES))
        assertFalse(RumiAiModelStore.Companion.Policy.sizeMatches(RumiAiModel.SIZE_BYTES - 1))
        assertFalse(RumiAiModelStore.Companion.Policy.sizeMatches(0L))
    }

    @Test
    fun anErrorPageIsRecognisedAsTooSmall() {
        assertTrue(
            "Following an LFS pointer file or an HTML error page yields a tiny body; " +
                "that must be refused before hashing.",
            RumiAiModelStore.Companion.Policy.isSuspiciouslySmall(135L)
        )
        assertTrue(RumiAiModelStore.Companion.Policy.isSuspiciouslySmall(1024L * 1024L))
        assertFalse(RumiAiModelStore.Companion.Policy.isSuspiciouslySmall(RumiAiModel.SIZE_BYTES))
        assertFalse(RumiAiModelStore.Companion.Policy.isSuspiciouslySmall(0L))
    }

    // -------------------------------------------------- runtime version gate

    @Test
    fun pinnedRuntimeSatisfiesThePinnedModel() {
        assertTrue(RumiAiRuntime.runtimeSatisfies("0.18.0", RumiAiModel.RUNTIME_VERSION))
    }

    @Test
    fun aModelCompiledForANewerRuntimeIsRejected() {
        assertFalse(
            "Refusing early beats an opaque JNI failure: a bundle built for 0.19 " +
                "cannot be assumed to load on 0.18.",
            RumiAiRuntime.runtimeSatisfies("0.19.0", "0.18.0")
        )
        assertFalse(RumiAiRuntime.runtimeSatisfies("1.0.0", "0.18.0"))
        assertFalse(RumiAiRuntime.runtimeSatisfies("0.18.1", "0.18.0"))
    }

    @Test
    fun aNewerRuntimeStillSatisfiesAnOlderModel() {
        assertTrue(RumiAiRuntime.runtimeSatisfies("0.18.0", "0.20.1"))
        assertTrue(RumiAiRuntime.runtimeSatisfies("0.18.0", "0.18.0"))
        assertTrue(RumiAiRuntime.runtimeSatisfies("0.18", "0.18.0"))
    }

    @Test
    fun versionStringsCarryingSuffixesStillCompare() {
        assertTrue(RumiAiRuntime.runtimeSatisfies("v0.18.0", "0.18.0"))
        assertTrue(RumiAiRuntime.runtimeSatisfies("0.18.0-alpha", "0.18.0"))
        assertTrue(RumiAiRuntime.runtimeSatisfies("0.18.0", "0.18.0-rc1"))
    }

    @Test
    fun anUndeclaredMinimumNeverBlocksButAnUnreadableRuntimeDoes() {
        assertTrue(
            "A model that declares no minimum must not be refused for that reason.",
            RumiAiRuntime.runtimeSatisfies("", "0.18.0")
        )
        assertFalse(
            "If our own runtime version cannot be parsed, do not claim compatibility.",
            RumiAiRuntime.runtimeSatisfies("0.18.0", "")
        )
    }

    // ------------------------------------------------------------- defaults

    @Test
    fun cpuDefaultsMatchTheModelCardsBenchmarkConfiguration() {
        assertEquals(
            "The card benchmarks CPU with XNNPACK on 4 threads.",
            4,
            RumiAiRuntime.DEFAULT_CPU_THREADS
        )
        assertEquals(10, RumiAiRuntime.DEFAULT_TOP_K)
        assertEquals(0.95, RumiAiRuntime.DEFAULT_TOP_P, 0.0001)
        assertEquals(0.8, RumiAiRuntime.DEFAULT_TEMPERATURE, 0.0001)
        assertEquals(512, RumiAiRuntime.DEFAULT_MAX_OUTPUT_TOKENS)
        assertTrue(
            "The context cap is deliberately below the bundle's 32k to bound KV-cache " +
                "memory alongside the floating overlay service.",
            RumiAiRuntime.DEFAULT_MAX_NUM_TOKENS <= 4096
        )
    }
}
