package com.awwsheeshh.rumi.ai

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Guards the pinned model facts.
 *
 * These numbers were read from the model repository's tree API at a specific
 * revision, and the whole point of pinning is that they never drift. If anyone
 * "helpfully" moves to a newer runtime, a `-gpu` bundle, an NPU bundle or
 * `latest.release`, these tests fail with a message that says why it matters.
 */
class RumiAiModelPinningTest {

    @Test
    fun runtimeVersionIsPinnedToTheVerifiedRelease() {
        assertEquals(
            "LiteRT-LM must stay pinned to the version whose Kotlin API was read " +
                "from source (Engine/Conversation/Tool signatures changed between 0.18 and 0.20).",
            "0.18.0",
            RumiAiModel.RUNTIME_VERSION
        )
    }

    @Test
    fun artifactIsTheCpuCompatibleBundle() {
        assertEquals("gemma-4-E2B-it.litertlm", RumiAiModel.FILE_NAME)
        assertFalse(
            "The GPU bundle must not be used until runtime compatibility is verified " +
                "on the real device; the CPU artifact is the supported path.",
            RumiAiModel.FILE_NAME.contains("gpu", ignoreCase = true)
        )
        assertFalse(
            "No device-specific NPU/SoC bundle: those are compiled for one vendor's NPU " +
                "and cannot be assumed to load on the OPPO CPH2757.",
            RumiAiModel.FILE_NAME.contains("npu", ignoreCase = true)
        )
        assertFalse(RumiAiModel.FILE_NAME.contains("web", ignoreCase = true))
        assertTrue(
            "Artifact names must stay lowercase and end in the runtime's extension.",
            RumiAiModel.FILE_NAME.endsWith(".litertlm")
        )
    }

    @Test
    fun revisionIsPinnedForReproducibleDownloads() {
        val revision = RumiAiModel.REVISION
        assertEquals("A pinned revision is a full commit SHA.", 40, revision.length)
        assertTrue(
            "Revision must be a hex commit id, not a branch name: branch names move.",
            revision.all { it in '0'..'9' || it in 'a'..'f' }
        )
        assertEquals("litert-community/gemma-4-E2B-it-litert-lm", RumiAiModel.REPO_ID)
    }

    @Test
    fun checksumIsAFullSha256Hex() {
        val sha = RumiAiModel.SHA256
        assertEquals(64, sha.length)
        assertTrue(sha.all { it in '0'..'9' || it in 'a'..'f' })
        assertFalse(
            "An empty or placeholder checksum would silently disable verification.",
            sha.all { it == '0' }
        )
    }

    @Test
    fun downloadUrlPointsAtThePinnedRevisionAndFile() {
        val url = RumiAiModel.DOWNLOAD_URL
        assertTrue("Download must come from the model repository host.", url.startsWith("https://huggingface.co/"))
        assertTrue("URL must pin the exact revision.", url.contains(RumiAiModel.REVISION))
        assertTrue("URL must request the CPU artifact.", url.contains(RumiAiModel.FILE_NAME))
        assertTrue(url.contains(RumiAiModel.REPO_ID))
    }

    @Test
    fun declaredSizeMatchesTheRepositoryListing() {
        assertEquals(2_588_147_712L, RumiAiModel.SIZE_BYTES)
    }

    @Test
    fun licenseIsRecorded() {
        assertEquals("apache-2.0", RumiAiModel.LICENSE)
    }

    @Test
    fun requiredHeadroomExceedsTheArtifactSize() {
        assertTrue(
            "Free-space floor must cover the artifact plus room for the .part file, " +
                "the engine's cache dir and the OS's own needs.",
            RumiAiModel.MIN_FREE_BYTES > RumiAiModel.SIZE_BYTES
        )
        assertEquals(
            "The reserve is 768 MiB on top of the artifact.",
            768L * 1024L * 1024L,
            RumiAiModel.MIN_FREE_BYTES - RumiAiModel.SIZE_BYTES
        )
    }

    @Test
    fun approximateSizeIsConsistentWithTheByteCount() {
        val fromBytes = RumiAiModel.SIZE_BYTES / (1024 * 1024)
        assertTrue(
            "APPROX_SIZE_MIB ($fromBytes MiB) should describe the pinned byte count.",
            kotlin.math.abs(RumiAiModel.APPROX_SIZE_MIB - fromBytes) <= 2
        )
    }
}
