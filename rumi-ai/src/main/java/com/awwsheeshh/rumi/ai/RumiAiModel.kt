package com.awwsheeshh.rumi.ai

/**
 * The exact model artifact Rumi downloads, pinned for reproducibility.
 *
 * Nothing here may be "latest". A `.litertlm` bundle is compiled for a specific
 * runtime, so a drifting revision could download a model this build cannot load.
 *
 * Source of truth (retrieved 2026-12-07):
 *   repo     https://huggingface.co/litert-community/gemma-4-E2B-it-litert-lm
 *   revision 2e12bfd869b2962984f97a1f2a26807316d534cc  (repo tip, "verified")
 *   license  apache-2.0 (from the model card front matter)
 *
 * The SHA-256 below is the file's Git LFS oid, which for LFS-backed blobs is
 * the SHA-256 of the file content. Size is the exact byte length reported by
 * the Hugging Face tree API for that revision.
 */
object RumiAiModel {

    /** LiteRT-LM runtime version this build pins, reported in diagnostics. */
    const val RUNTIME_VERSION: String = "0.18.0"

    const val REPO_ID: String = "litert-community/gemma-4-E2B-it-litert-lm"

    /** Pinned commit, so a re-download always fetches identical bytes. */
    const val REVISION: String = "2e12bfd869b2962984f97a1f2a26807316d534cc"

    /**
     * CPU-compatible bundle. The `-gpu` artifact and the per-SoC NPU artifacts
     * (Google_Tensor_G5/G6, Qualcomm_QCS8275, intel_LNL/PTL) are deliberately
     * NOT used: a GPU/NPU bundle is device-specific and must only be selected
     * after on-device verification.
     */
    const val FILE_NAME: String = "gemma-4-E2B-it.litertlm"

    /** Exact byte length at the pinned revision. */
    const val SIZE_BYTES: Long = 2_588_147_712L

    /** SHA-256 of the artifact at the pinned revision (Git LFS oid). */
    const val SHA256: String = "181938105e0eefd105961417e8da75903eacda102c4fce9ce90f50b97139a63c"

    const val LICENSE: String = "apache-2.0"

    /**
     * Resolve URL. `?download=true` forces the LFS object instead of the
     * pointer file; the revision is pinned rather than `main`.
     */
    val DOWNLOAD_URL: String =
        "https://huggingface.co/$REPO_ID/resolve/$REVISION/$FILE_NAME?download=true"

    /**
     * Free bytes required before a download may start: the model plus room for
     * the `.part` file to be renamed and for LiteRT-LM's cache directory.
     */
    const val MIN_FREE_BYTES: Long = SIZE_BYTES + 768L * 1024L * 1024L

    /** Approximate on-disk size in MiB, for UI copy only. */
    val APPROX_SIZE_MIB: Long = SIZE_BYTES / (1024L * 1024L)
}
