package com.awwsheeshh.rumi.ai

import android.content.Context
import android.os.Build
import android.util.Log
import com.google.ai.edge.litertlm.Engine
import com.google.ai.edge.litertlm.LogSeverity
import java.io.File

/**
 * The one controller for Rumi's local AI.
 *
 * Single-owner rule: this object is the only holder of the LiteRT-LM
 * [RumiAiRuntime] (and therefore of its Engine and Conversation). The host app
 * reaches it through [RumiAiBridge.controller] and can never construct another.
 *
 * Threading: every operation is dispatched onto the runtime's single AI thread.
 * Callbacks are emitted on that same thread; the host must marshal to its own
 * main thread before touching UI.
 */
class RumiAiController private constructor(private val context: Context) {

    private val store = RumiAiModelStore(context)
    private var runtime: RumiAiRuntime? = null

    @Volatile
    private var callback: RumiAiBridge.Callback? = null

    @Volatile
    private var dataProvider: RumiAiBridge.DataProvider? = null

    @Volatile
    var state: String = RumiAiBridge.STATE_IDLE
        private set

    /** True once the JNI library resolved for this device's ABI. */
    @Volatile
    private var nativeOk: Boolean? = null

    // ------------------------------------------------------------- gate state

    /**
     * Where the acceptance gate is: not_run, running, passed or failed.
     *
     * The screen binds to this. Before it existed the gate ran for minutes in
     * silence, the badge stayed `GATE: NOT RUN`, and a second tap was refused
     * with `already_running` and no explanation on screen.
     */
    @Volatile
    var gateState: String = RumiAiBridge.GATE_NOT_RUN
        private set

    @Volatile private var gatePhaseName: String = ""
    @Volatile private var gatePhaseLabel: String = ""
    @Volatile private var gatePhaseIndex: Int = -1
    @Volatile private var gatePhaseCount: Int = 0
    @Volatile private var gateOffline: Boolean = false
    @Volatile private var gateStartedAt: Long = 0L

    /**
     * Set when the host bridge goes away, and cleared when a callback is
     * registered again.
     *
     * This app keeps its process alive with a floating overlay service, so an
     * Activity destroy does not end the process. Without this flag a gate that
     * was still running would call [initialize] after the WebView was gone, and
     * `ensureRuntime` would happily build a fresh engine for a 2.59 GB model
     * that nothing could ever report on — memory spent for nobody, with native
     * callbacks pointing at a dead bridge.
     */
    @Volatile
    private var retired = false

    fun setCallback(cb: RumiAiBridge.Callback?) {
        callback = cb
        // A live host registering a callback means the bridge is back.
        if (cb != null) retired = false
    }

    /**
     * Releases the engine and refuses to build another one until a host returns.
     *
     * Called from the plugin's `handleOnDestroy`. Distinct from [close], which
     * is a normal user-facing "Release resources" and must stay reversible.
     */
    fun retire() {
        retired = true
        abandonGate("host bridge destroyed")
        close()
    }

    fun setDataProvider(provider: RumiAiBridge.DataProvider?) {
        dataProvider = provider
    }

    /**
     * The callback the host registered.
     *
     * The acceptance test chains onto this instead of replacing it, so running
     * the gate cannot silently disconnect the UI.
     */
    fun currentCallback(): RumiAiBridge.Callback? = callback

    /**
     * Executes an allow-listed read-only tool with the host's data.
     *
     * Exposed for the web layer and the acceptance test; the model itself never
     * reaches this path directly because `automaticToolCalling` is false.
     */
    fun executeTool(name: String, argumentsJson: String): RumiAiToolCatalog.ToolResult {
        val provider = dataProvider
            ?: return RumiAiToolCatalog.ToolResult(false, "", "No data provider is registered.")
        if (dataProvider == null) {
            return RumiAiToolCatalog.ToolResult(false, "", "No data provider is registered.")
        }
        return RumiAiTools(Adapter()).execute(name, argumentsJson)
    }

    // ------------------------------------------------------------ gate events

    /** A gate run has started. */
    fun beginGate(offline: Boolean, phaseCount: Int) {
        gateOffline = offline
        gatePhaseCount = phaseCount
        gatePhaseIndex = -1
        gatePhaseName = ""
        gatePhaseLabel = ""
        gateStartedAt = System.currentTimeMillis()
        gateState = RumiAiBridge.GATE_RUNNING
        emitGate("started")
    }

    /** The phase that is about to run, so the screen can name it. */
    fun gatePhase(index: Int, name: String, label: String) {
        gatePhaseIndex = index
        gatePhaseName = name
        gatePhaseLabel = label
        emitGate("phase")
    }

    /** How a phase ended. */
    fun gatePhaseResult(
        index: Int,
        name: String,
        label: String,
        ok: Boolean,
        skipped: Boolean,
        detail: String,
        durationMillis: Long
    ) {
        gatePhaseIndex = index
        gatePhaseName = name
        gatePhaseLabel = label
        emitGate(
            "phase_result",
            linkedMapOf(
                "ok" to ok,
                "skipped" to skipped,
                "detail" to detail,
                "durationMillis" to durationMillis
            )
        )
    }

    /**
     * Records the verdict and leaves the running state.
     *
     * Always called, including when the run aborted: leaving `gateState` at
     * `running` would keep the screen's buttons disabled forever.
     */
    fun endGate(passed: Boolean) {
        gateState = if (passed) RumiAiBridge.GATE_PASSED else RumiAiBridge.GATE_FAILED
        gatePhaseName = ""
        gatePhaseLabel = ""
        gatePhaseIndex = -1
        emitGate("finished", linkedMapOf("passed" to passed))
    }

    /**
     * Leaves the running state without a verdict.
     *
     * For a gate that produced no report at all: the bridge threw before the run
     * started, or the plugin was destroyed mid-run. Without this the screen
     * would keep its buttons disabled and read `GATE: RUNNING` forever, which is
     * how an operator ends up unable to retry after a failure.
     */
    fun abandonGate(reason: String) {
        if (gateState != RumiAiBridge.GATE_RUNNING) return
        gateState = RumiAiBridge.GATE_FAILED
        gatePhaseName = ""
        gatePhaseLabel = ""
        gatePhaseIndex = -1
        emitGate("abandoned", linkedMapOf("reason" to reason))
    }

    /** Emits the finished report. The controller owns emission, not the gate. */
    fun emitGateReport(payload: Map<String, Any>) {
        emit(RumiAiBridge.EVENT_ACCEPTANCE, payload)
    }

    /** Gate facts for `status()`, so a reopened screen sees a run in progress. */
    fun gateStatus(): Map<String, Any> = linkedMapOf(
        "gate" to gateState,
        "gatePhase" to gatePhaseName,
        "gatePhaseLabel" to gatePhaseLabel,
        "gatePhaseIndex" to gatePhaseIndex,
        "gatePhaseCount" to gatePhaseCount,
        "gateOffline" to gateOffline,
        "gateElapsedMillis" to (if (gateStartedAt > 0L) System.currentTimeMillis() - gateStartedAt else 0L)
    )

    private fun emitGate(kind: String, extra: Map<String, Any> = emptyMap()) {
        emit(RumiAiBridge.EVENT_GATE_PROGRESS, gateStatus() + mapOf("kind" to kind) + extra)
    }

    // ------------------------------------------------------------ reporting

    private fun emit(event: String, payload: Map<String, Any> = emptyMap()) {
        val cb = callback ?: return
        try {
            cb.onEvent(event, payload)
        } catch (t: Throwable) {
            Log.w(TAG, "callback failed for $event: ${t.message}")
        }
    }

    private fun setState(next: String, extra: Map<String, Any> = emptyMap()) {
        state = next
        emit(RumiAiBridge.EVENT_STATE, mapOf("state" to next) + extra)
    }

    /**
     * Refusals from the runtime's own guards. The engine is fine when these
     * happen: a duplicate tool-result send was ignored, a send arrived with
     * nothing to send, the conversation was busy, or initialize was asked for
     * twice. Flipping the state to `failed` for them made the chat show
     * "Model failed to start" on the NEXT send of a session whose engine was
     * running, which is the opposite of what the operator needed to know.
     * They are still emitted as error events so logs and reports stay honest.
     */
    private val NON_FATAL_ERRORS = setOf(
        "no_pending_tool_turn", "no_tool_results", "busy", "already_initialized", "not_initialized"
    )

    private fun fail(code: String, message: String) {
        if (code in NON_FATAL_ERRORS) {
            emit(RumiAiBridge.EVENT_ERROR, mapOf("code" to code, "message" to message))
            return
        }
        setState(RumiAiBridge.STATE_FAILED, mapOf("code" to code, "message" to message))
        emit(RumiAiBridge.EVENT_ERROR, mapOf("code" to code, "message" to message))
    }

    // ------------------------------------------------------------- manifest

    /** The pinned artifact facts, for display and for the report. */
    fun manifest(): Map<String, Any> = linkedMapOf(
        "runtimeVersion" to RumiAiModel.RUNTIME_VERSION,
        "repoId" to RumiAiModel.REPO_ID,
        "revision" to RumiAiModel.REVISION,
        "fileName" to RumiAiModel.FILE_NAME,
        "sizeBytes" to RumiAiModel.SIZE_BYTES,
        "approxSizeMiB" to RumiAiModel.APPROX_SIZE_MIB,
        "sha256" to RumiAiModel.SHA256,
        "license" to RumiAiModel.LICENSE,
        "downloadUrl" to RumiAiModel.DOWNLOAD_URL,
        "backend" to "CPU",
        "storagePath" to store.modelFile().absolutePath,
        "downloaded" to store.isDownloaded(),
        "availableBytes" to store.availableBytes(),
        "requiredFreeBytes" to RumiAiModel.MIN_FREE_BYTES
    )

    // ------------------------------------------------------------- preflight

    /**
     * Whether the LiteRT-LM native library can load on this device.
     *
     * Checked before any download: an ABI mismatch makes the whole feature
     * unavailable here, and reporting that up front is better than failing after
     * a 2.59 GB download.
     */
    fun nativeLibraryAvailable(): Boolean {
        nativeOk?.let { return it }
        val ok = try {
            // Touching the JNI entry point forces NativeLibraryLoader.load().
            Engine.setNativeMinLogSeverity(LogSeverity.WARNING)
            true
        } catch (t: Throwable) {
            Log.w(TAG, "LiteRT-LM native library unavailable: ${t.javaClass.simpleName}: ${t.message}")
            false
        }
        nativeOk = ok
        return ok
    }

    /** Storage/ABI/readiness facts without touching the model. */
    fun status(): Map<String, Any> = linkedMapOf(
        "state" to state,
        "initialized" to (runtime?.isInitialized() == true),
        "generating" to (runtime?.isGenerating() == true),
        "backend" to (runtime?.activeBackend ?: ""),
        "backendPreference" to backendPreference(),
        "backendNote" to (runtime?.backendNote ?: ""),
        "downloaded" to store.isDownloaded(),
        "modelBytesOnDisk" to (store.modelFile().takeIf { it.isFile }?.length() ?: 0L),
        "expectedBytes" to RumiAiModel.SIZE_BYTES,
        "availableBytes" to store.availableBytes(),
        "requiredFreeBytes" to RumiAiModel.MIN_FREE_BYTES,
        "nativeLibraryAvailable" to nativeLibraryAvailable(),
        "primaryAbi" to (Build.SUPPORTED_ABIS.firstOrNull() ?: ""),
        "abis" to Build.SUPPORTED_ABIS.toList(),
        "tools" to (runtime?.tools?.names() ?: RumiAiToolCatalog.NAMES)
    ) + gateStatus() + manifest()

    // ------------------------------------------------------------- download

    /** Downloads (resumable) and checksum-verifies the pinned model. */
    fun downloadModel() {
        val rt = ensureRuntime() ?: return failRetired()
        setState(
            RumiAiBridge.STATE_DOWNLOADING,
            mapOf("bytes" to (store.modelFile().takeIf { it.isFile }?.length() ?: 0L), "total" to RumiAiModel.SIZE_BYTES)
        )
        rt.submit {
            try {
                val free = store.availableBytes()
                if (!store.isDownloaded() && free < RumiAiModel.MIN_FREE_BYTES) {
                    fail(
                        "insufficient_storage",
                        "Need ${RumiAiModel.MIN_FREE_BYTES / MIB} MiB free, have ${free / MIB} MiB."
                    )
                    return@submit
                }
                if (!nativeLibraryAvailable()) {
                    fail(
                        "native_unavailable",
                        "LiteRT-LM's native library cannot load on ABI ${Build.SUPPORTED_ABIS.joinToString()}. " +
                            "The model would download but never run here."
                    )
                    return@submit
                }
                val file = store.download { done, total ->
                    emit(
                        RumiAiBridge.EVENT_DOWNLOAD_PROGRESS,
                        mapOf(
                            "bytes" to done,
                            "total" to total,
                            "percent" to if (total > 0) (done * 100 / total).toInt() else 0
                        )
                    )
                }
                setState(RumiAiBridge.STATE_VERIFYING)
                val verify = store.verify()
                emit(
                    "verify",
                    mapOf(
                        "ok" to verify.ok,
                        "status" to verify.status,
                        "bytes" to verify.bytes,
                        "sha256" to verify.sha256,
                        "detail" to verify.detail,
                        "path" to file.absolutePath
                    )
                )
                if (!verify.ok) {
                    fail("checksum_${verify.status}", verify.detail)
                    return@submit
                }
                setState(RumiAiBridge.STATE_IDLE, mapOf("downloaded" to true))
            } catch (e: InterruptedException) {
                setState(RumiAiBridge.STATE_IDLE, mapOf("cancelled" to true))
                emit(RumiAiBridge.EVENT_CANCELLED, mapOf("phase" to "download"))
            } catch (t: Throwable) {
                fail(t.javaClass.simpleName, t.message ?: "download failed")
            }
        }
    }

    fun cancelDownload() {
        store.cancel()
    }

    /** Re-verifies the stored artifact without downloading. */
    fun verifyModel() {
        val rt = ensureRuntime() ?: return failRetired()
        rt.submit {
            setState(RumiAiBridge.STATE_VERIFYING)
            val v = store.verify()
            emit(
                "verify",
                mapOf("ok" to v.ok, "status" to v.status, "bytes" to v.bytes, "sha256" to v.sha256, "detail" to v.detail)
            )
            setState(if (v.ok) RumiAiBridge.STATE_IDLE else RumiAiBridge.STATE_FAILED)
        }
    }

    /** Reads ModelInfo (capabilities, context, min runtime) from the artifact. */
    fun inspectModel() {
        val rt = ensureRuntime() ?: return failRetired()
        rt.inspectModel()
    }

    // ----------------------------------------------------------- initialize

    /**
     * Initializes Engine + Conversation on the preferred backend.
     *
     * CPU is the default and the only proven path. "gpu" is an opt-in
     * experiment the operator chooses in diagnostics; the runtime falls back to
     * CPU with a note if the GPU engine cannot start, so choosing it can never
     * leave the device without local AI.
     */
    fun initialize(maxNumTokens: Int = 0, threadCount: Int = 0) {
        val rt = ensureRuntime() ?: return failRetired()
        setState(RumiAiBridge.STATE_INITIALIZING)
        rt.initialize(
            maxNumTokens = if (maxNumTokens > 0) maxNumTokens else RumiAiRuntime.DEFAULT_MAX_NUM_TOKENS,
            threadCount = if (threadCount > 0) threadCount else RumiAiRuntime.DEFAULT_CPU_THREADS,
            backendPref = backendPreference()
        )
    }

    /** Clean conversation thread, same engine. See [RumiAiRuntime.resetConversation]. */
    fun resetConversation() {
        runtime?.resetConversation() ?: failRetired()
    }

    /** Persisted backend choice; survives restarts so a verified choice sticks. */
    fun backendPreference(): String =
        context.getSharedPreferences("rumi_ai_backend", Context.MODE_PRIVATE)
            .getString("pref", "cpu") ?: "cpu"

    fun setBackendPreference(pref: String): Boolean {
        if (pref != "cpu" && pref != "gpu") return false
        context.getSharedPreferences("rumi_ai_backend", Context.MODE_PRIVATE)
            .edit().putString("pref", pref).apply()
        runtime?.backendPreference = pref
        return true
    }

    /** Streams one user turn. */
    fun send(text: String, maxOutputTokens: Int = 0) {
        val rt = runtime
        if (rt == null || !rt.isInitialized()) {
            fail("not_initialized", "Initialize the engine before sending messages.")
            return
        }
        setState(RumiAiBridge.STATE_GENERATING)
        rt.send(text, if (maxOutputTokens > 0) maxOutputTokens else null)
    }

    /** Returns validated tool results to the model for its final answer. */
    fun sendToolResults(callId: String, results: List<Map<String, String>>) {
        val rt = runtime ?: return fail("not_initialized", "Runtime is not initialized.")
        setState(RumiAiBridge.STATE_GENERATING)
        rt.sendToolResults(callId, results.map { (it["name"] ?: "") to (it["json"] ?: "") })
    }

    /** Cancels an in-flight generation and rebuilds the conversation. */
    fun cancel() {
        runtime?.cancel() ?: setState(RumiAiBridge.STATE_IDLE)
    }

    /** Closes Conversation then Engine, exactly once, and drops the runtime. */
    fun close() {
        val rt = runtime ?: return
        setState(RumiAiBridge.STATE_CLOSING)
        rt.close()
        runtime = null
        setState(RumiAiBridge.STATE_CLOSED)
    }

    /** Deletes the downloaded model. Closes the engine first. */
    fun deleteModel(): Boolean {
        close()
        val ok = store.delete()
        setState(RumiAiBridge.STATE_IDLE, mapOf("downloaded" to false))
        return ok
    }

    // ------------------------------------------------------------ internals

    private fun failRetired() {
        fail(
            "host_gone",
            "The screen that owns local AI was closed. Reopen Rumi Local AI before starting the engine again."
        )
    }

    /**
     * Creates the runtime at most once and wires the listener that turns
     * Kotlin-side reports into Java-map events.
     *
     * Returns null once [retire] has run, so no engine is built for a host that
     * can no longer receive its callbacks.
     */
    @Synchronized
    private fun ensureRuntime(): RumiAiRuntime? {
        if (retired) {
            Log.w(TAG, "refusing to create an engine: the host bridge is gone")
            return null
        }
        runtime?.let { return it }
        val rt = RumiAiRuntime(context)
        rt.tools = RumiAiTools(Adapter())
        // A runtime created after the operator chose a backend has to know about
        // it even when initialize() is called without an explicit preference.
        rt.backendPreference = backendPreference()
        rt.listener = object : RumiAiRuntime.Listener {
            override fun onModelInfo(report: RumiAiRuntime.ModelReport) =
                emit(RumiAiBridge.EVENT_MODEL_INFO, modelInfoMap(report))

            override fun onInitialized(report: RumiAiRuntime.InitReport) {
                setState(RumiAiBridge.STATE_READY, mapOf("backend" to report.backend))
                emit(RumiAiBridge.EVENT_INITIALIZED, initMap(report))
            }

            override fun onFirstToken(millis: Long) =
                emit(RumiAiBridge.EVENT_FIRST_TOKEN, mapOf("millis" to millis))

            override fun onToken(text: String) =
                emit(RumiAiBridge.EVENT_TOKEN, mapOf("text" to text))

            override fun onThought(text: String) =
                emit(RumiAiBridge.EVENT_THOUGHT, mapOf("text" to text))

            override fun onToolCalls(calls: List<RumiAiRuntime.ToolCallInfo>) {
                setState(RumiAiBridge.STATE_READY)
                emit(
                    RumiAiBridge.EVENT_TOOL_CALL,
                    mapOf(
                        "calls" to calls.map { linkedMapOf("name" to it.name, "arguments" to it.arguments) },
                        "automaticToolCalling" to false,
                        "allowed" to calls.map { RumiAiToolCatalog.isAllowed(it.name) }
                    )
                )
            }

            override fun onDone(report: RumiAiRuntime.GenerationReport) {
                setState(RumiAiBridge.STATE_READY)
                emit(RumiAiBridge.EVENT_DONE, doneMap(report))
            }

            override fun onCancelled() {
                setState(if (rt.isInitialized()) RumiAiBridge.STATE_READY else RumiAiBridge.STATE_IDLE)
                emit(RumiAiBridge.EVENT_CANCELLED, mapOf("phase" to "generation"))
            }

            override fun onError(code: String, message: String) = fail(code, message)

            override fun onClosed() = setState(RumiAiBridge.STATE_CLOSED)

            override fun onConversationReset() =
                emit(RumiAiBridge.EVENT_CONVERSATION_RESET, mapOf("ok" to true))
        }
        runtime = rt
        return rt
    }

    private fun modelInfoMap(r: RumiAiRuntime.ModelReport): Map<String, Any> = linkedMapOf(
        "modelType" to r.modelType,
        "maxContextTokens" to r.maxContextTokens,
        "isDynamicContext" to r.isDynamicContext,
        "minRuntimeVersion" to r.minRuntimeVersion,
        "supportedTextBackends" to r.supportedTextBackends,
        "supportsFunctionCalling" to r.supportsFunctionCalling,
        "supportsThinking" to r.supportsThinking,
        "supportsSpeculativeDecoding" to r.supportsSpeculativeDecoding,
        "inputModalities" to r.inputModalities,
        "runtimeVersion" to RumiAiModel.RUNTIME_VERSION,
        "defaultSampler" to (r.defaultSampler?.let {
            linkedMapOf(
                "type" to it.type,
                "temperature" to it.temperature,
                "topK" to it.topK,
                "topP" to it.topP
            )
        } ?: emptyMap())
    )

    private fun initMap(r: RumiAiRuntime.InitReport): Map<String, Any> = linkedMapOf(
        "backend" to r.backend,
        "threadCount" to r.threadCount,
        "initMillis" to r.initMillis,
        "modelBytes" to r.modelBytes,
        "toolCount" to r.toolCount,
        "automaticToolCalling" to r.automaticToolCalling,
        "peakRssKb" to peakRssKb()
    )

    private fun doneMap(r: RumiAiRuntime.GenerationReport): Map<String, Any> {
        val map = linkedMapOf<String, Any>(
            "text" to r.text,
            "wallMillis" to r.wallMillis,
            "timeToFirstTokenMillis" to r.timeToFirstTokenMillis,
            "tokenCount" to r.tokenCount,
            "toolCallObserved" to r.toolCallObserved,
            "peakRssKb" to peakRssKb()
        )
        r.benchmark?.let {
            map["benchmark"] = linkedMapOf(
                "initSeconds" to it.initSeconds,
                "timeToFirstTokenSeconds" to it.timeToFirstTokenSeconds,
                "prefillTokens" to it.prefillTokens,
                "decodeTokens" to it.decodeTokens,
                "prefillTokensPerSecond" to it.prefillTokensPerSecond,
                "decodeTokensPerSecond" to it.decodeTokensPerSecond
            )
        }
        return map
    }

    /**
     * Peak RSS of this process in KiB, read from /proc/self/status.
     *
     * This is the number the verification report needs ("peak memory usage"):
     * the model card measures CPU memory with `rusage::ru_maxrss`, and VmHWM is
     * the same quantity from procfs.
     */
    private fun peakRssKb(): Long = try {
        File("/proc/self/status").readLines()
            .firstOrNull { it.startsWith("VmHWM:") }
            ?.substringAfter(":")
            ?.trim()
            ?.removeSuffix("kB")
            ?.trim()
            ?.toLongOrNull()
            ?: -1L
    } catch (_: Throwable) {
        -1L
    }

    /** Adapts the Java [RumiAiBridge.DataProvider] to the Kotlin tool set. */
    private inner class Adapter : RumiAiToolCatalog.DataProvider {
        private val p: RumiAiBridge.DataProvider?
            get() = dataProvider

        override fun currentDateTime(): Map<String, String> = p?.currentDateTime() ?: emptyMap()

        @Suppress("UNCHECKED_CAST")
        override fun openTasks(): List<Map<String, Any?>> = (p?.openTasks() as List<Map<String, Any?>>?) ?: emptyList()

        @Suppress("UNCHECKED_CAST")
        override fun goals(): List<Map<String, Any?>> = (p?.goals() as List<Map<String, Any?>>?) ?: emptyList()

        @Suppress("UNCHECKED_CAST")
        override fun habits(): List<Map<String, Any?>> = (p?.habits() as List<Map<String, Any?>>?) ?: emptyList()

        @Suppress("UNCHECKED_CAST")
        override fun publicMemories(): List<Map<String, Any?>> = (p?.publicMemories() as List<Map<String, Any?>>?) ?: emptyList()

        @Suppress("UNCHECKED_CAST")
        override fun studyToday(): Map<String, Any?> = (p?.studyToday() as Map<String, Any?>?) ?: emptyMap()

        @Suppress("UNCHECKED_CAST")
        override fun dailyCheckInState(): Map<String, Any?> = (p?.dailyCheckInState() as Map<String, Any?>?) ?: emptyMap()

        @Suppress("UNCHECKED_CAST")
        override fun reminders(): List<Map<String, Any?>> = (p?.reminders() as List<Map<String, Any?>>?) ?: emptyList()

        @Suppress("UNCHECKED_CAST")
        override fun focusStatus(): Map<String, Any?> = (p?.focusStatus() as Map<String, Any?>?) ?: emptyMap()

        @Suppress("UNCHECKED_CAST")
        override fun companionStatus(): Map<String, Any?> = (p?.companionStatus() as Map<String, Any?>?) ?: emptyMap()

        @Suppress("UNCHECKED_CAST")
        override fun deviceInfo(): Map<String, Any?> = (p?.deviceInfo() as Map<String, Any?>?) ?: emptyMap()
    }

    companion object {
        private const val TAG = "RumiAiController"
        private const val MIB = 1024L * 1024L

        /**
         * Process-wide singleton: the single-owner guarantee for Engine and
         * Conversation. `INSTANCE` is reachable from Java as
         * `RumiAiController.INSTANCE`.
         */
        @JvmField
        val INSTANCE: Holder = Holder()

        class Holder {
            @Volatile
            private var controller: RumiAiController? = null

            @Synchronized
            fun get(context: Context): RumiAiController =
                controller ?: RumiAiController(context.applicationContext).also { controller = it }

            /** Test/diagnostics hook: forget the instance so a new one is built. */
            @Synchronized
            fun reset() {
                controller?.close()
                controller = null
            }
        }
    }
}
