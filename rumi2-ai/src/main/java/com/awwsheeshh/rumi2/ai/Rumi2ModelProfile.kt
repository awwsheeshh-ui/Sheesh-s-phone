package com.awwsheeshh.rumi2.ai

import org.json.JSONArray
import org.json.JSONObject

/**
 * Rumi 2.0 Model Catalog & Hardware Feasibility Evaluator.
 *
 * Every model artifact here is:
 * 1) Ungated on Hugging Face (`gated: false`) so in-app downloads succeed without auth tokens.
 * 2) Explicitly verified against LiteRT-LM 0.18.0 (.litertlm bundle format).
 * 3) Pinned to an exact commit revision, exact byte size, and mandatory SHA-256 checksum.
 *
 * Performance numbers for OPPO CPH2757 (SM7550) are marked as estimates unless measured
 * on the physical device via the Benchmark Runner.
 */
data class Rumi2ModelProfile(
    val id: String,
    val displayName: String,
    val family: String,
    val repo: String,
    val revision: String,
    val fileName: String,
    val downloadUrl: String,
    val sizeBytes: Long,
    val sha256: String,
    val license: String,
    val minRuntimeVersion: String,
    val defaultContextTokens: Int,
    val maxContextTokens: Int,
    val estimatedRssMb: Int,
    val estimatedSm7550DecodeTokPerSec: String,
    val estimatedSm7550TtftSec: String,
    val performanceMeasuredOnDevice: Boolean,
    val supportsToolCalling: Boolean,
    val recommended: Boolean,
    val summary: String
) {
    fun toJson(): JSONObject = JSONObject()
        .put("id", id)
        .put("displayName", displayName)
        .put("family", family)
        .put("repo", repo)
        .put("revision", revision)
        .put("fileName", fileName)
        .put("downloadUrl", downloadUrl)
        .put("sizeBytes", sizeBytes)
        .put("sha256", sha256)
        .put("license", license)
        .put("minRuntimeVersion", minRuntimeVersion)
        .put("defaultContextTokens", defaultContextTokens)
        .put("maxContextTokens", maxContextTokens)
        .put("estimatedRssMb", estimatedRssMb)
        .put("expectedSm7550DecodeTokPerSec", estimatedSm7550DecodeTokPerSec)
        .put("expectedSm7550TtftSec", estimatedSm7550TtftSec)
        .put("performanceMeasuredOnDevice", performanceMeasuredOnDevice)
        .put("supportsToolCalling", supportsToolCalling)
        .put("recommended", recommended)
        .put("summary", summary)
}

object Rumi2ModelCatalog {
    const val RUNTIME_LIBRARY = "com.google.ai.edge.litertlm:litertlm-android:0.18.0"
    const val RUNTIME_VERSION = "0.18.0"
    const val STORAGE_DIR_NAME = "rumi2-models"
    const val DEFAULT_PROFILE_ID = "qwen2_5_1_5b_q8"
    const val DEFAULT_CPU_THREADS = 4 // Matches SM7550's 4x Cortex-A715 performance cores
    const val OS_SAFETY_HEADROOM_MB = 768L

    val PROFILES: List<Rumi2ModelProfile> = listOf(
        Rumi2ModelProfile(
            id = "qwen2_5_1_5b_q8",
            displayName = "Qwen 2.5 1.5B Instruct (Q8)",
            family = "qwen2.5",
            repo = "litert-community/Qwen2.5-1.5B-Instruct",
            revision = "60257f9f1d00ca1f24cc5ce3b829b4139be1ca2b",
            fileName = "Qwen2.5-1.5B-Instruct_multi-prefill-seq_q8_ekv4096.litertlm",
            downloadUrl = "https://huggingface.co/litert-community/Qwen2.5-1.5B-Instruct/resolve/60257f9f1d00ca1f24cc5ce3b829b4139be1ca2b/Qwen2.5-1.5B-Instruct_multi-prefill-seq_q8_ekv4096.litertlm",
            sizeBytes = 1_597_922_856L,
            sha256 = "c4a9b7289365ab80fe599b844b77ad253eb3c53fb0e5d963d699146a6f01255e",
            license = "Apache 2.0",
            minRuntimeVersion = "0.18.0",
            defaultContextTokens = 4096,
            maxContextTokens = 4096,
            estimatedRssMb = 1850,
            estimatedSm7550DecodeTokPerSec = "~11–16 tok/s (est.)",
            estimatedSm7550TtftSec = "~1.8–3.2 s (est.)",
            performanceMeasuredOnDevice = false,
            supportsToolCalling = true,
            recommended = true,
            summary = "Verified LiteRT-LM 0.18.0 bundle. Best balance of instruction following and memory bandwidth on SM7550."
        ),
        Rumi2ModelProfile(
            id = "qwen3_0_6b",
            displayName = "Qwen 3 0.6B (INT8, Ultra-Fast)",
            family = "qwen3",
            repo = "litert-community/Qwen3-0.6B",
            revision = "8d42ab5f1db14cad987fac57aeb17d070f9e180d",
            fileName = "Qwen3-0.6B.litertlm",
            downloadUrl = "https://huggingface.co/litert-community/Qwen3-0.6B/resolve/8d42ab5f1db14cad987fac57aeb17d070f9e180d/Qwen3-0.6B.litertlm",
            sizeBytes = 613_722_264L,
            sha256 = "c5f39b4191926786c3e6668b62af4d6eb15248dfc7a5348252a9b406f33f2108",
            license = "Apache 2.0",
            minRuntimeVersion = "0.18.0",
            defaultContextTokens = 4096,
            maxContextTokens = 4096,
            estimatedRssMb = 950,
            estimatedSm7550DecodeTokPerSec = "~24–36 tok/s (est.)",
            estimatedSm7550TtftSec = "~0.8–1.5 s (est.)",
            performanceMeasuredOnDevice = false,
            supportsToolCalling = true,
            recommended = false,
            summary = "Verified LiteRT-LM 0.18.0 INT8 bundle with embedded Qwen3 tokenizer. Lowest thermal/battery load."
        ),
        Rumi2ModelProfile(
            id = "gemma4_e2b",
            displayName = "Gemma 4 E2B IT (High Capacity)",
            family = "gemma4",
            repo = "litert-community/gemma-4-E2B-it-litert-lm",
            revision = "2e12bfd869b2962984f97a1f2a26807316d534cc",
            fileName = "gemma-4-E2B-it.litertlm",
            downloadUrl = "https://huggingface.co/litert-community/gemma-4-E2B-it-litert-lm/resolve/2e12bfd869b2962984f97a1f2a26807316d534cc/gemma-4-E2B-it.litertlm",
            sizeBytes = 2_588_147_712L,
            sha256 = "181938105e0eefd105961417e8da75903eacda102c4fce9ce90f50b97139a63c",
            license = "Apache 2.0",
            minRuntimeVersion = "0.18.0",
            defaultContextTokens = 4096,
            maxContextTokens = 32003,
            estimatedRssMb = 1750,
            estimatedSm7550DecodeTokPerSec = "6.6–8.95 tok/s (measured in Rumi 1.0)",
            estimatedSm7550TtftSec = "4.0–7.9 s (measured in Rumi 1.0)",
            performanceMeasuredOnDevice = true,
            supportsToolCalling = true,
            recommended = false,
            summary = "Richer world knowledge, but bandwidth-limited on SM7550 CPU with higher thermal throttling."
        ),
        Rumi2ModelProfile(
            id = "qwen3_1_7b_int4",
            displayName = "Qwen 3 1.7B (INT4)",
            family = "qwen3",
            repo = "litert-community/Qwen3-1.7B",
            revision = "3e71fdc616e563401dead2e0992fbf39c79390f6",
            fileName = "Qwen3-1.7B_dynamic_wi4b32_afp32.litertlm",
            downloadUrl = "https://huggingface.co/litert-community/Qwen3-1.7B/resolve/3e71fdc616e563401dead2e0992fbf39c79390f6/Qwen3-1.7B_dynamic_wi4b32_afp32.litertlm",
            sizeBytes = 977_184_032L,
            sha256 = "2a72330b504a6596d53a2c00923c57173b10f1b83e6a541213ffec08d1fc5de8",
            license = "Apache 2.0",
            minRuntimeVersion = "0.18.0",
            defaultContextTokens = 4096,
            maxContextTokens = 4096,
            estimatedRssMb = 1600,
            estimatedSm7550DecodeTokPerSec = "unmeasured",
            estimatedSm7550TtftSec = "unmeasured",
            performanceMeasuredOnDevice = false,
            supportsToolCalling = false,
            recommended = false,
            summary = "Added by Orbi AI. Model card: Qwen3-1.7B dynamic INT4 bundle tested on LiteRT-LM 0.18.0. Not yet run on this device."
        ),
        Rumi2ModelProfile(
            id = "qwen3_1_7b_q8",
            displayName = "Qwen 3 1.7B (INT8)",
            family = "qwen3",
            repo = "litert-community/Qwen3-1.7B",
            revision = "3e71fdc616e563401dead2e0992fbf39c79390f6",
            fileName = "Qwen3_1.7B.litertlm",
            downloadUrl = "https://huggingface.co/litert-community/Qwen3-1.7B/resolve/3e71fdc616e563401dead2e0992fbf39c79390f6/Qwen3_1.7B.litertlm",
            sizeBytes = 1_754_890_240L,
            sha256 = "e40599625f3e446d6522674586a40566d6a3a117af608f6e9ea46ac86d326461",
            license = "Apache 2.0",
            minRuntimeVersion = "0.18.0",
            defaultContextTokens = 4096,
            maxContextTokens = 4096,
            estimatedRssMb = 3460,
            estimatedSm7550DecodeTokPerSec = "unmeasured",
            estimatedSm7550TtftSec = "unmeasured",
            performanceMeasuredOnDevice = false,
            supportsToolCalling = false,
            recommended = false,
            summary = "Added by Orbi AI. Model card reports CPU path on LiteRT-LM 0.18.0+. Not yet run on this device."
        ),
        Rumi2ModelProfile(
            id = "deepseek_r1_distill_qwen_1_5b_q8",
            displayName = "DeepSeek-R1 Distill Qwen 1.5B (Q8)",
            family = "deepseek-r1",
            repo = "litert-community/DeepSeek-R1-Distill-Qwen-1.5B",
            revision = "1e4af2ff557cbb7b7ff12ff4b0a7a1fac1f126a5",
            fileName = "DeepSeek-R1-Distill-Qwen-1.5B_multi-prefill-seq_q8_ekv4096.litertlm",
            downloadUrl = "https://huggingface.co/litert-community/DeepSeek-R1-Distill-Qwen-1.5B/resolve/1e4af2ff557cbb7b7ff12ff4b0a7a1fac1f126a5/DeepSeek-R1-Distill-Qwen-1.5B_multi-prefill-seq_q8_ekv4096.litertlm",
            sizeBytes = 1_833_451_520L,
            sha256 = "69b35f01759eed765641ab4af589bbe98131fd2825662a086d9037409b8c1295",
            license = "MIT",
            minRuntimeVersion = "0.18.0",
            defaultContextTokens = 4096,
            maxContextTokens = 4096,
            estimatedRssMb = 2100,
            estimatedSm7550DecodeTokPerSec = "unmeasured",
            estimatedSm7550TtftSec = "unmeasured",
            performanceMeasuredOnDevice = false,
            supportsToolCalling = false,
            recommended = false,
            summary = "Added by Orbi AI. Exact LiteRT-LM bundle pin from the supplied patch; not yet run on this device."
        ),
        Rumi2ModelProfile(
            id = "gemma4_e4b",
            displayName = "Gemma 4 E4B IT",
            family = "gemma4",
            repo = "litert-community/gemma-4-E4B-it-litert-lm",
            revision = "f254b5ba6e36f7d89cc7892e268e9877bc20f0a0",
            fileName = "gemma-4-E4B-it.litertlm",
            downloadUrl = "https://huggingface.co/litert-community/gemma-4-E4B-it-litert-lm/resolve/f254b5ba6e36f7d89cc7892e268e9877bc20f0a0/gemma-4-E4B-it.litertlm",
            sizeBytes = 3_659_530_240L,
            sha256 = "0b2a8980ce155fd97673d8e820b4d29d9c7d99b8fa6806f425d969b145bd52e0",
            license = "Apache 2.0",
            minRuntimeVersion = "0.18.0",
            defaultContextTokens = 4096,
            maxContextTokens = 4096,
            estimatedRssMb = 3283,
            estimatedSm7550DecodeTokPerSec = "unmeasured",
            estimatedSm7550TtftSec = "unmeasured",
            performanceMeasuredOnDevice = false,
            supportsToolCalling = false,
            recommended = false,
            summary = "Added by Orbi AI. LiteRT-LM CPU bundle; not yet run on this device."
        )
    )

    fun find(id: String?): Rumi2ModelProfile =
        PROFILES.firstOrNull { it.id == id } ?: PROFILES.first { it.id == DEFAULT_PROFILE_ID }

    fun toJsonArray(): JSONArray = JSONArray().apply {
        PROFILES.forEach { put(it.toJson()) }
    }

    /** Pure integrity policy check (unit-tested on JVM). */
    fun hasValidPin(profile: Rumi2ModelProfile): Boolean =
        profile.fileName.endsWith(".litertlm") &&
            profile.sizeBytes > 10_000_000L &&
            profile.sha256.length == 64 &&
            profile.sha256.all { it in '0'..'9' || it in 'a'..'f' || it in 'A'..'F' }

    /**
     * Pure feasibility check evaluating:
     * - CPU architecture (`arm64-v8a`)
     * - Free storage (model size + 256 MB workspace)
     * - Available RAM (estimated model RSS + 768 MB OS safety headroom; never substitutes totalRamMb)
     * - Valid artifact pin & runtime compatibility
     */
    fun evaluateFeasibility(
        profile: Rumi2ModelProfile,
        totalRamMb: Long,
        availableRamMb: Long,
        freeStorageMb: Long,
        abis: List<String>,
        runtimeVersion: String = RUNTIME_VERSION
    ): JSONObject {
        val hasArm64 = abis.any { it.equals("arm64-v8a", ignoreCase = true) }
        val neededStorageMb = (profile.sizeBytes / (1024L * 1024L)) + 256L
        val storageOk = freeStorageMb >= neededStorageMb
        val requiredAvailRamMb = profile.estimatedRssMb.toLong() + OS_SAFETY_HEADROOM_MB
        val ramOk = availableRamMb >= requiredAvailRamMb
        val pinOk = hasValidPin(profile)
        val runtimeOk = runtimeVersion >= profile.minRuntimeVersion

        val compatibleWithDevice = hasArm64 && runtimeOk
        val technicallyInstallable = compatibleWithDevice && storageOk && pinOk
        val recommendedToRun = technicallyInstallable && ramOk
        val feasible = recommendedToRun

        val reasons = mutableListOf<String>()
        if (!hasArm64) reasons.add("Requires arm64-v8a CPU architecture (found: ${abis.joinToString()})")
        if (!runtimeOk) reasons.add("Requires LiteRT-LM >= ${profile.minRuntimeVersion} (have $runtimeVersion)")
        if (!pinOk) reasons.add("Model artifact pin or SHA-256 checksum is invalid")
        if (!storageOk) reasons.add("Insufficient free storage: need $neededStorageMb MB, have $freeStorageMb MB")
        if (!ramOk) reasons.add("Insufficient available RAM: need $requiredAvailRamMb MB (including $OS_SAFETY_HEADROOM_MB MB OS headroom), have $availableRamMb MB")

        return JSONObject()
            .put("profileId", profile.id)
            .put("feasible", feasible)
            .put("compatibleWithDevice", compatibleWithDevice)
            .put("technicallyInstallable", technicallyInstallable)
            .put("recommendedToRun", recommendedToRun)
            .put("hasArm64", hasArm64)
            .put("storageOk", storageOk)
            .put("ramOk", ramOk)
            .put("hasValidPin", pinOk)
            .put("runtimeOk", runtimeOk)
            .put("neededStorageMb", neededStorageMb)
            .put("freeStorageMb", freeStorageMb)
            .put("requiredAvailableRamMb", requiredAvailRamMb)
            .put("availableRamMb", availableRamMb)
            .put("totalRamMb", totalRamMb)
            .put("reasons", JSONArray(reasons))
    }
}
