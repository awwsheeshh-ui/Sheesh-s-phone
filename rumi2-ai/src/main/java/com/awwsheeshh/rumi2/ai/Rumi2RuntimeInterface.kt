package com.awwsheeshh.rumi2.ai

import org.json.JSONObject

/**
 * Modular runtime contract for Rumi 2.0.
 *
 * Any on-device inference backend (LiteRT-LM, llama.cpp JNI, MLC-LLM, or a test double)
 * implements this interface so Rumi 2.0 can upgrade models or engines without touching
 * :app or the web brain.
 */
enum class Rumi2BackendPref(val wireValue: String) {
    CPU("cpu"),
    GPU("gpu");

    companion object {
        fun fromWire(value: String?): Rumi2BackendPref =
            if (value.equals("gpu", ignoreCase = true)) GPU else CPU
    }
}

data class Rumi2RuntimeConfig(
    val modelPath: String,
    val profileId: String,
    val systemInstruction: String,
    val backendPref: Rumi2BackendPref = Rumi2BackendPref.CPU,
    val cpuThreads: Int = Rumi2ModelCatalog.DEFAULT_CPU_THREADS,
    val maxTokens: Int = 2048,
    val temperature: Double = 0.6,
    val topK: Int = 40,
    val idleUnloadMs: Long = 180_000L
)

data class Rumi2RuntimeMetrics(
    val backend: String,
    val backendNote: String,
    val initTimeMs: Long,
    val ttftMs: Long,
    val prefillTokPerSec: Double,
    val decodeTokPerSec: Double,
    val outputTokens: Int,
    val peakRssKb: Long
) {
    fun toJson(): JSONObject = JSONObject()
        .put("backend", backend)
        .put("backendNote", backendNote)
        .put("initTimeMs", initTimeMs)
        .put("ttftMs", ttftMs)
        .put("prefillTokPerSec", prefillTokPerSec)
        .put("decodeTokPerSec", decodeTokPerSec)
        .put("outputTokens", outputTokens)
        .put("peakRssKb", peakRssKb)
}

interface Rumi2StreamListener {
    fun onToken(token: String)
    fun onDone(fullText: String, metrics: Rumi2RuntimeMetrics)
    fun onCancelled(partialText: String)
    fun onError(code: String, message: String)
}

interface Rumi2InferenceRuntime {
    val runtimeName: String
    fun isInitialized(): Boolean
    fun isBusy(): Boolean
    fun activeBackend(): String
    fun backendNote(): String
    fun initialize(config: Rumi2RuntimeConfig): Result<Rumi2RuntimeMetrics>
    fun generate(prompt: String, listener: Rumi2StreamListener)
    fun resetConversation(systemInstruction: String): Boolean
    fun cancelGeneration(): Boolean
    fun close()
}
