package com.awwsheeshh.rumi2.ai

import android.util.Log
import com.google.ai.edge.litertlm.Backend
import com.google.ai.edge.litertlm.Content
import com.google.ai.edge.litertlm.Contents
import com.google.ai.edge.litertlm.Conversation
import com.google.ai.edge.litertlm.ConversationConfig
import com.google.ai.edge.litertlm.Engine
import com.google.ai.edge.litertlm.EngineConfig
import com.google.ai.edge.litertlm.ExperimentalApi
import com.google.ai.edge.litertlm.ExperimentalFlags
import com.google.ai.edge.litertlm.Message
import com.google.ai.edge.litertlm.MessageCallback
import com.google.ai.edge.litertlm.Modality
import com.google.ai.edge.litertlm.ModelInfo
import com.google.ai.edge.litertlm.SamplerConfig
import java.io.File
import java.util.concurrent.CancellationException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

/**
 * LiteRT-LM 0.18.0 implementation of [Rumi2InferenceRuntime].
 *
 * Enforces all hardware-verified concurrency & stability invariants:
 * - Dedicated single-thread executor (`rumi2-ai-exec`)
 * - Synchronous latch inside [generate] so `sendMessageAsync` never races another native call
 * - Idle auto-unload timer so the model does not burn RAM or battery when the user is away
 * - GPU opt-in with automatic CPU fallback and honest backend reporting
 */
@OptIn(ExperimentalApi::class)
class LiteRtLmRumi2Runtime : Rumi2InferenceRuntime {
    companion object {
        private const val TAG = "Rumi2LiteRtRuntime"
    }

    override val runtimeName: String = "LiteRT-LM 0.18.0"

    private val executor = Executors.newSingleThreadScheduledExecutor { r ->
        Thread(r, "rumi2-ai-exec").apply { isDaemon = true }
    }
    private val engineRef = AtomicReference<Engine?>(null)
    private val conversationRef = AtomicReference<Conversation?>(null)
    private val busy = AtomicBoolean(false)
    private val closed = AtomicBoolean(false)
    private var currentConfig: Rumi2RuntimeConfig? = null
    private var activeBackendName: String = ""
    private var lastBackendNote: String = ""
    private var idleFuture: ScheduledFuture<*>? = null

    override fun isInitialized(): Boolean = engineRef.get() != null && conversationRef.get() != null
    override fun isBusy(): Boolean = busy.get()
    override fun activeBackend(): String = activeBackendName
    override fun backendNote(): String = lastBackendNote

    override fun initialize(config: Rumi2RuntimeConfig): Result<Rumi2RuntimeMetrics> {
        if (closed.get()) return Result.failure(IllegalStateException("Runtime has been closed"))
        val latch = CountDownLatch(1)
        var outcome: Result<Rumi2RuntimeMetrics> = Result.failure(IllegalStateException("Init did not run"))
        executor.execute {
            val t0 = System.currentTimeMillis()
            try {
                releaseHandlesOnExecutor()
                val file = File(config.modelPath)
                if (!file.exists() || !file.isFile) {
                    outcome = Result.failure(IllegalStateException("Model file not found: ${config.modelPath}"))
                    return@execute
                }
                val modelInfo = runCatching { ModelInfo.from(config.modelPath) }.getOrNull()
                if (modelInfo != null) {
                    val supported = runCatching { modelInfo.supportedBackends(Modality.TEXT).map { it.name } }.getOrDefault(emptyList())
                    if (supported.isNotEmpty() && !supported.contains("CPU") && !supported.contains("GPU")) {
                        outcome = Result.failure(IllegalStateException("Incompatible model backends: $supported"))
                        return@execute
                    }
                }
                ExperimentalFlags.enableBenchmark = true
                val (engine, chosenBackend, note) = createEngineWithFallback(config)
                val conv = createConversation(engine, config)
                engineRef.set(engine)
                conversationRef.set(conv)
                currentConfig = config
                activeBackendName = chosenBackend
                lastBackendNote = note
                scheduleIdleUnload(config.idleUnloadMs)
                val initMs = System.currentTimeMillis() - t0
                outcome = Result.success(
                    Rumi2RuntimeMetrics(
                        backend = chosenBackend,
                        backendNote = note,
                        initTimeMs = initMs,
                        ttftMs = 0L,
                        prefillTokPerSec = 0.0,
                        decodeTokPerSec = 0.0,
                        outputTokens = 0,
                        peakRssKb = readPeakRssKb()
                    )
                )
            } catch (t: Throwable) {
                Log.w(TAG, "initialize failed", t)
                releaseHandlesOnExecutor()
                outcome = Result.failure(t)
            } finally {
                latch.countDown()
            }
        }
        latch.await(90, TimeUnit.SECONDS)
        return outcome
    }

    private fun createEngineWithFallback(config: Rumi2RuntimeConfig): Triple<Engine, String, String> {
        val cpuBackend = Backend.CPU(threadCount = config.cpuThreads)
        if (config.backendPref == Rumi2BackendPref.GPU) {
            try {
                val gpuEngine = Engine(
                    EngineConfig(
                        modelPath = config.modelPath,
                        backend = Backend.GPU(),
                        maxNumTokens = config.maxTokens
                    )
                )
                gpuEngine.initialize()
                return Triple(gpuEngine, "GPU", "Adreno OpenCL GPU active")
            } catch (t: Throwable) {
                Log.w(TAG, "GPU backend failed; falling back to CPU", t)
                val cpuEngine = Engine(
                    EngineConfig(
                        modelPath = config.modelPath,
                        backend = cpuBackend,
                        maxNumTokens = config.maxTokens
                    )
                )
                cpuEngine.initialize()
                return Triple(cpuEngine, "CPU", "GPU fallback (${t.javaClass.simpleName}): using CPU ${config.cpuThreads}T")
            }
        }
        val cpuEngine = Engine(
            EngineConfig(
                modelPath = config.modelPath,
                backend = cpuBackend,
                maxNumTokens = config.maxTokens
            )
        )
        cpuEngine.initialize()
        return Triple(cpuEngine, "CPU", "CPU ${config.cpuThreads} threads (XNNPACK)")
    }

    private fun createConversation(engine: Engine, config: Rumi2RuntimeConfig): Conversation {
        val sysContents = if (config.systemInstruction.isNotBlank()) {
            Contents.of(Content.Text(config.systemInstruction))
        } else null
        return engine.createConversation(
            ConversationConfig(
                systemInstruction = sysContents,
                samplerConfig = SamplerConfig(
                    topK = config.topK,
                    topP = 0.95,
                    temperature = config.temperature
                )
            )
        )
    }

    override fun generate(prompt: String, listener: Rumi2StreamListener) {
        if (closed.get()) {
            listener.onError("runtime_closed", "Runtime is closed")
            return
        }
        if (!busy.compareAndSet(false, true)) {
            listener.onError("busy", "Another generation is currently active")
            return
        }
        executor.execute {
            cancelIdleUnload()
            val conv = conversationRef.get()
            if (conv == null) {
                busy.set(false)
                listener.onError("not_initialized", "Model is not loaded")
                return@execute
            }
            val turnLatch = CountDownLatch(1)
            val sb = StringBuilder()
            val tStart = System.currentTimeMillis()
            var firstTokenMs = 0L
            var tokenEvents = 0
            try {
                conv.sendMessageAsync(
                    Contents.of(Content.Text(prompt)),
                    object : MessageCallback {
                        override fun onMessage(message: Message) {
                            val chunk = extractText(message)
                            if (chunk.isNotEmpty()) {
                                if (firstTokenMs == 0L) {
                                    firstTokenMs = System.currentTimeMillis() - tStart
                                }
                                tokenEvents++
                                sb.append(chunk)
                                listener.onToken(chunk)
                            }
                        }

                        override fun onDone() {
                            val totalMs = (System.currentTimeMillis() - tStart).coerceAtLeast(1L)
                            val decodeWindowSec = ((totalMs - firstTokenMs).coerceAtLeast(50L)) / 1000.0
                            val approxDecodeTps = if (tokenEvents > 1) (tokenEvents / decodeWindowSec) else 0.0
                            val bench = runCatching { conv.getBenchmarkInfo() }.getOrNull()
                            val metrics = Rumi2RuntimeMetrics(
                                backend = activeBackendName,
                                backendNote = lastBackendNote,
                                initTimeMs = 0L,
                                ttftMs = if (firstTokenMs > 0L) firstTokenMs else totalMs,
                                prefillTokPerSec = bench?.lastPrefillTokensPerSecond ?: 0.0,
                                decodeTokPerSec = bench?.lastDecodeTokensPerSecond ?: approxDecodeTps,
                                outputTokens = tokenEvents,
                                peakRssKb = readPeakRssKb()
                            )
                            busy.set(false)
                            currentConfig?.let { scheduleIdleUnload(it.idleUnloadMs) }
                            listener.onDone(sb.toString(), metrics)
                            turnLatch.countDown()
                        }

                        override fun onError(throwable: Throwable) {
                            busy.set(false)
                            if (throwable is CancellationException) {
                                // Rebuild cancelled conversation per LiteRT-LM guidance
                                rebuildConversationOnExecutor()
                                listener.onCancelled(sb.toString())
                            } else if (activeBackendName == "GPU" && sb.isEmpty()) {
                                Log.w(TAG, "GPU inference failed; falling back to CPU", throwable)
                                val cfg = currentConfig
                                if (cfg != null) {
                                    runCatching {
                                        releaseHandlesOnExecutor()
                                        val cpuCfg = cfg.copy(backendPref = Rumi2BackendPref.CPU)
                                        val (cpuEng, _, _) = createEngineWithFallback(cpuCfg)
                                        val cpuConv = createConversation(cpuEng, cpuCfg)
                                        engineRef.set(cpuEng)
                                        conversationRef.set(cpuConv)
                                        activeBackendName = "CPU"
                                        lastBackendNote = "GPU inference fallback (${throwable.javaClass.simpleName}): switched to CPU ${cpuCfg.cpuThreads}T"
                                    }
                                }
                                listener.onError(
                                    "gpu_fallback_retry",
                                    "Switched to CPU after GPU error (${throwable.message}); please resend."
                                )
                            } else {
                                listener.onError(
                                    throwable.javaClass.simpleName,
                                    throwable.message ?: "Inference error"
                                )
                            }
                            currentConfig?.let { scheduleIdleUnload(it.idleUnloadMs) }
                            turnLatch.countDown()
                        }
                    }
                )
                turnLatch.await(120, TimeUnit.SECONDS)
            } catch (t: Throwable) {
                busy.set(false)
                listener.onError(t.javaClass.simpleName, t.message ?: "Failed to dispatch generation")
                turnLatch.countDown()
            }
        }
    }

    override fun resetConversation(systemInstruction: String): Boolean {
        val latch = CountDownLatch(1)
        var ok = false
        executor.execute {
            try {
                val engine = engineRef.get() ?: return@execute
                val cfg = (currentConfig ?: return@execute).copy(systemInstruction = systemInstruction)
                currentConfig = cfg
                runCatching { conversationRef.getAndSet(null)?.close() }
                conversationRef.set(createConversation(engine, cfg))
                ok = true
            } catch (t: Throwable) {
                Log.w(TAG, "resetConversation failed", t)
            } finally {
                latch.countDown()
            }
        }
        latch.await(10, TimeUnit.SECONDS)
        return ok
    }

    override fun cancelGeneration(): Boolean {
        val conv = conversationRef.get() ?: return false
        return runCatching {
            conv.cancelProcess()
            true
        }.getOrDefault(false)
    }

    override fun close() {
        if (!closed.compareAndSet(false, true)) return
        cancelIdleUnload()
        val latch = CountDownLatch(1)
        executor.execute {
            releaseHandlesOnExecutor()
            latch.countDown()
        }
        runCatching { latch.await(3, TimeUnit.SECONDS) }
    }

    fun unloadModel() {
        val latch = CountDownLatch(1)
        executor.execute {
            releaseHandlesOnExecutor()
            latch.countDown()
        }
        runCatching { latch.await(3, TimeUnit.SECONDS) }
    }

    private fun rebuildConversationOnExecutor() {
        val engine = engineRef.get() ?: return
        val cfg = currentConfig ?: return
        runCatching { conversationRef.getAndSet(null)?.close() }
        runCatching { conversationRef.set(createConversation(engine, cfg)) }
    }

    private fun releaseHandlesOnExecutor() {
        runCatching { conversationRef.getAndSet(null)?.close() }
        runCatching { engineRef.getAndSet(null)?.close() }
        activeBackendName = ""
        lastBackendNote = ""
        busy.set(false)
    }

    private fun cancelIdleUnload() {
        idleFuture?.cancel(false)
        idleFuture = null
    }

    private fun scheduleIdleUnload(delayMs: Long) {
        cancelIdleUnload()
        if (delayMs <= 0L) return
        idleFuture = executor.schedule({
            if (!busy.get()) {
                Log.i(TAG, "Auto-unloading idle model to save RAM & battery")
                releaseHandlesOnExecutor()
            }
        }, delayMs, TimeUnit.MILLISECONDS)
    }

    private fun extractText(message: Message): String {
        val out = StringBuilder()
        for (c in message.contents.contents) {
            if (c is Content.Text) out.append(c.text)
        }
        return out.toString()
    }

    private fun readPeakRssKb(): Long = runCatching {
        File("/proc/self/status").useLines { lines ->
            lines.firstOrNull { it.startsWith("VmHWM:") }
                ?.replace(Regex("[^0-9]"), "")
                ?.toLongOrNull() ?: 0L
        }
    }.getOrDefault(0L)
}
