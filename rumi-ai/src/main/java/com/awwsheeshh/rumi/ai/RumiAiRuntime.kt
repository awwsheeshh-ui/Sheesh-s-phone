package com.awwsheeshh.rumi.ai

import android.content.Context
import android.os.Build
import android.util.Log
import com.google.ai.edge.litertlm.Backend
import com.google.ai.edge.litertlm.Conversation
import com.google.ai.edge.litertlm.ConversationConfig
import com.google.ai.edge.litertlm.Contents
import com.google.ai.edge.litertlm.Engine
import com.google.ai.edge.litertlm.EngineConfig
import com.google.ai.edge.litertlm.ExperimentalApi
import com.google.ai.edge.litertlm.ExperimentalFlags
import com.google.ai.edge.litertlm.Message
import com.google.ai.edge.litertlm.MessageCallback
import com.google.ai.edge.litertlm.ModelInfo
import com.google.ai.edge.litertlm.Modality
import com.google.ai.edge.litertlm.SamplerConfig
import com.google.ai.edge.litertlm.ToolCall
import com.google.ai.edge.litertlm.tool
import java.util.concurrent.CountDownLatch
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

/**
 * Single owner of the LiteRT-LM [Engine] and its [Conversation].
 *
 * LiteRT-LM lifecycle rules this class exists to enforce:
 *  - one owner. The engine and the conversation are created, used and closed
 *    only here. Nothing else in the app may hold them.
 *  - closed exactly once. [close] is guarded by an [AtomicBoolean] and is
 *    idempotent, because [Conversation.close] and [Engine.close] both throw
 *    `IllegalStateException` on a second call (they `check` their alive flag).
 *  - ordering. The conversation is always closed before the engine that created
 *    it; closing the engine first would leave a conversation pointing at a
 *    freed native handle.
 *  - never on the main thread. [Engine.initialize] is a *blocking* call that the
 *    library documents as taking ~10 s (seconds-to-minutes for a 2.59 GB
 *    model), and inference is blocking too. Everything runs on [executor], a
 *    single-thread executor: one model, one in-flight operation, no locks
 *    needed around the native handle.
 *  - one native operation at a time, *actually*. [Conversation.sendMessageAsync]
 *    returns as soon as the JNI call is queued and the decode continues on
 *    LiteRT-LM's own thread, so a single-thread executor does not serialize
 *    anything by itself: [send] holds the AI thread until `onDone`/`onError`
 *    arrives. Two native calls on one conversation handle do not throw — they
 *    segfault, and the process dies with no Java stack trace.
 *  - teardown on the owning thread. [close] queues the release of the
 *    conversation and engine handles on [executor] instead of freeing them from
 *    whatever thread called it (the main thread, via `handleOnDestroy`).
 *
 * Backend policy: CPU only. GPU is *not* attempted by default — a generic GPU
 * delegate does not support every Gemma bundle, and the `-gpu` artifact is a
 * different file. [attemptBackend] records what was tried and what happened so
 * the CPU path can always be retained.
 */
class RumiAiRuntime(private val context: Context) {

    /** One thread: the model is a single serial resource. */
    private val executor: ExecutorService = Executors.newSingleThreadExecutor { r ->
        Thread(r, "rumi-ai").apply { priority = Thread.NORM_PRIORITY }
    }

    private val engineRef = AtomicReference<Engine?>(null)
    private val conversationRef = AtomicReference<Conversation?>(null)
    private val initialized = AtomicBoolean(false)
    private val closed = AtomicBoolean(false)
    private val generating = AtomicBoolean(false)
    /**
     * Set while a user-requested cancellation is in flight.
     *
     * `Conversation.cancelProcess()` delivers a `CancellationException` to the
     * in-flight callback, so without this flag a deliberate Stop would surface
     * as both `aiCancelled` and `aiError` and the diagnostics log would show a
     * failure that never happened.
     */
    private val cancelRequested = AtomicBoolean(false)

    /**
     * One tool turn is waiting for its results, or none is.
     *
     * Two web screens can be subscribed to native events at once - the chat and
     * the diagnostics screen were, when an operator switched between them - and
     * both executed the same requested tool call and both sent results. The
     * conversation then received a second, bogus tool turn, and the KV cache
     * desynced into repeated tails and empty replies. The web cannot be trusted
     * to be single-owner, so the runtime accepts results only for a turn that
     * actually asked for them, and refuses the duplicate outright.
     */
    private val toolTurnPending = AtomicBoolean(false)

    private val store = RumiAiModelStore(context)

    @Volatile
    var listener: Listener? = null

    @Volatile
    var tools: RumiAiTools? = null

    /** Backend actually in use once initialized; "" until then. */
    @Volatile
    var activeBackend: String = ""
        private set

    /**
     * "cpu" (default, proven) or "gpu" (opt-in, experimental). Written by the
     * controller from any thread, read on the executor, hence volatile.
     */
    @Volatile
    var backendPreference: String = "cpu"

    /** Why the active backend is not the preferred one, when that happened. */
    @Volatile
    var backendNote: String = ""
        private set

    /**
     * Throws away the conversation thread and starts a clean one on the same
     * engine. Clearing a chat or forgetting a memory that the model already saw
     * must not leave that text in the KV cache; reloading a 2.6 GB model to
     * achieve that would be absurd. Emits [Listener.onConversationReset].
     */
    fun resetConversation() = submit {
        val engine = engineRef.get()
        if (!initialized.get() || engine == null) {
            listener?.onError("not_initialized", "Engine is not initialized; nothing to reset.")
            return@submit
        }
        if (generating.get()) {
            listener?.onError("busy", "A generation is in flight; the conversation was not reset.")
            return@submit
        }
        conversationRef.get()?.let { runCatching { it.close() } }
        toolTurnPending.set(false)
        val conversation = try {
            newConversation(engine)
        } catch (t: Throwable) {
            // No half-state: without a conversation the engine is not usable.
            initialized.set(false)
            conversationRef.set(null)
            report(t, phase = "createConversation")
            return@submit
        }
        conversationRef.set(conversation)
        listener?.onConversationReset()
    }

    /** Populated by [inspectModel]; the pre-flight capability report. */
    @Volatile
    var modelInfo: ModelReport? = null
        private set

    fun isInitialized(): Boolean = initialized.get() && engineRef.get()?.isInitialized() == true

    fun isGenerating(): Boolean = generating.get()

    fun isClosed(): Boolean = closed.get()

    // ---------------------------------------------------------------- submit

    /** Runs [block] on the AI thread. All engine work goes through here. */
    fun submit(block: () -> Unit) {
        if (closed.get()) {
            listener?.onError("closed", "Runtime is closed; create a new instance.")
            return
        }
        try {
            executor.execute {
                try {
                    block()
                } catch (t: Throwable) {
                    report(t)
                }
            }
        } catch (e: Exception) {
            report(e)
        }
    }

    // --------------------------------------------------------------- inspect

    /**
     * Reads the model's own metadata *before* building an engine, so capability
     * claims come from the artifact rather than from assumptions.
     *
     * Uses `ModelInfo`, added in LiteRT-LM 0.18.0. What it reports is advisory
     * metadata, not a capability test: on the first device run this bundle said
     * `supportsFunctionCalling = false` and `minRuntimeVersion = ""`, and the
     * acceptance gate's tool phase then called `get_current_date_time` and the
     * model answered correctly from the result. The gate records that
     * disagreement rather than trusting either side; the phase that exercises a
     * tool is the only evidence that function calling works here.
     */
    fun inspectModel() = submit {
        val file = store.modelFile()
        if (!file.isFile) {
            listener?.onError("model_missing", "Model is not downloaded yet.")
            return@submit
        }
        ModelInfo.from(file.absolutePath).use { info ->
            val backends = try {
                info.supportedBackends(Modality.TEXT).map { it.name }
            } catch (t: Throwable) {
                emptyList()
            }
            val llm = info as? ModelInfo.Llm
            val report = ModelReport(
                modelType = info.modelType.name,
                maxContextTokens = info.maxContextTokens(),
                isDynamicContext = info.isDynamicContext(),
                minRuntimeVersion = info.minRuntimeVersion() ?: "",
                supportedTextBackends = backends,
                supportsFunctionCalling = llm?.supportsFunctionCalling() ?: false,
                supportsThinking = llm?.supportsThinking() ?: false,
                supportsSpeculativeDecoding = llm?.hasSpeculativeDecodingSupport() ?: false,
                inputModalities = info.inputModalities().let {
                    listOfNotNull(
                        "text".takeIf { _ -> it.text },
                        "vision".takeIf { _ -> it.vision },
                        "audio".takeIf { _ -> it.audio },
                        "video".takeIf { _ -> it.video }
                    )
                },
                defaultSampler = llm?.defaultSamplerParams()?.let {
                    SamplerDefaults(
                        type = it.type,
                        temperature = it.temperature.toDouble(),
                        topK = it.topK,
                        topP = it.topP.toDouble()
                    )
                }
            )
            modelInfo = report
            listener?.onModelInfo(report)

            // A model compiled for a newer runtime than the pinned one must be
            // reported, not silently attempted.
            report.minRuntimeVersion.takeIf { it.isNotBlank() }?.let { min ->
                if (!runtimeSatisfies(min, RumiAiModel.RUNTIME_VERSION)) {
                    listener?.onError(
                        "runtime_too_old",
                        "Model requires LiteRT-LM $min but this build pins ${RumiAiModel.RUNTIME_VERSION}."
                    )
                }
            }
        }
    }

    // ------------------------------------------------------------ initialize

    /**
     * Initializes the engine on CPU and opens one conversation.
     *
     * @param maxNumTokens KV-cache/context cap. Kept modest by default: the
     *   model supports up to 32k, but a large KV cache multiplies peak RSS on a
     *   phone that also runs an overlay service.
     */
    fun initialize(
        maxNumTokens: Int? = DEFAULT_MAX_NUM_TOKENS,
        threadCount: Int? = DEFAULT_CPU_THREADS,
        backendPref: String? = null
    ) = submit {
        if (initialized.get()) {
            listener?.onError("already_initialized", "Engine is already initialized.")
            return@submit
        }
        val file = store.modelFile()
        if (!file.isFile || file.length() != RumiAiModel.SIZE_BYTES) {
            listener?.onError("model_missing", "Model file is absent or incomplete; download it first.")
            return@submit
        }
        val verify = store.verify()
        if (!verify.ok) {
            listener?.onError("checksum_${verify.status}", verify.detail)
            return@submit
        }

        enableBenchmarking()

        val started = System.nanoTime()
        val cpu = Backend.CPU(threadCount = threadCount)
        val wantGpu = (backendPref ?: backendPreference) == "gpu"
        backendNote = ""

        fun startWith(b: Backend): Engine {
            val e = Engine(
                EngineConfig(
                    modelPath = file.absolutePath,
                    backend = b,
                    // Writable cache dir speeds up the second load; must not be the
                    // model dir itself if that is ever read-only.
                    cacheDir = store.cacheDir().absolutePath,
                    maxNumTokens = maxNumTokens
                )
            )
            e.initialize()
            return e
        }

        // GPU is opt-in and unproven on any handset yet: the bundle advertises
        // [CPU, GPU], but only a run can say whether this Adreno driver copes.
        // A GPU failure therefore lands on the proven CPU path with a note in
        // the report, never on an error screen - and CPU stays the default.
        val engine = try {
            if (wantGpu) startWith(Backend.GPU()) else startWith(cpu)
        } catch (t: Throwable) {
            if (!wantGpu) {
                report(t, phase = "initialize", backend = "CPU")
                return@submit
            }
            backendNote = "GPU engine failed (" + t.javaClass.simpleName + ": " + (t.message?.take(120) ?: "") + "); " +
                "fell back to the CPU path."
            Log.w(TAG, backendNote)
            try {
                startWith(cpu)
            } catch (t2: Throwable) {
                report(t2, phase = "initialize", backend = "CPU")
                return@submit
            }
        }
        engineRef.set(engine)
        val chosenBackend = if (wantGpu && backendNote.isEmpty()) "GPU" else "CPU"

        val toolProviders = tools?.providers() ?: emptyList()
        val conversation = try {
            newConversation(engine)
        } catch (t: Throwable) {
            safeCloseEngine(engine)
            engineRef.set(null)
            report(t, phase = "createConversation", backend = "CPU")
            return@submit
        }
        conversationRef.set(conversation)
        initialized.set(true)
        activeBackend = chosenBackend

        val initMs = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - started)
        listener?.onInitialized(
            InitReport(
                backend = chosenBackend,
                threadCount = threadCount ?: -1,
                initMillis = initMs,
                modelBytes = file.length(),
                toolCount = toolProviders.size,
                automaticToolCalling = false
            )
        )
    }

    // ------------------------------------------------------------- generate

    /**
     * Streams a user turn. Tokens arrive on [Listener.onToken]; tool calls on
     * [Listener.onToolCalls] (they are NOT executed automatically); completion
     * on [Listener.onDone].
     *
     * Only one generation may be in flight: the conversation is a single native
     * resource and [Conversation.cancelProcess] cannot distinguish two
     * concurrent decodes.
     */
    fun send(text: String, maxOutputTokens: Int? = null) = submit {
        val conversation = conversationRef.get()
        if (!initialized.get() || conversation == null || !conversation.isAlive) {
            listener?.onError("not_initialized", "Engine is not initialized.")
            return@submit
        }
        val prompt = text.trim()
        if (prompt.isEmpty()) {
            listener?.onError("empty_prompt", "Nothing to send.")
            return@submit
        }
        if (!generating.compareAndSet(false, true)) {
            listener?.onError("busy", "A generation is already running; cancel it first.")
            return@submit
        }

        val startedAt = System.nanoTime()
        cancelRequested.set(false)
        var firstTokenAt = 0L
        val pieces = StringBuilder()
        var sawToolCall = false
        val finished = CountDownLatch(1)

        try {
            conversation.sendMessageAsync(
                prompt,
                object : MessageCallback {
                    override fun onMessage(message: Message) {
                        if (firstTokenAt == 0L) {
                            firstTokenAt = System.nanoTime()
                            listener?.onFirstToken(
                                TimeUnit.NANOSECONDS.toMillis(firstTokenAt - startedAt)
                            )
                        }
                        val chunk = message.textOf()
                        if (chunk.isNotEmpty()) {
                            pieces.append(chunk)
                            listener?.onToken(chunk)
                        }
                        if (message.toolCalls.isNotEmpty()) {
                            sawToolCall = true
                            if (message.toolCalls.isNotEmpty()) toolTurnPending.set(true)
                            listener?.onToolCalls(message.toolCalls.map { it.describe() })
                        }
                        val thought = message.channels["thought"]
                        if (!thought.isNullOrEmpty()) listener?.onThought(thought)
                    }

                    override fun onDone() {
                        generating.set(false)
                        val elapsedNanos = System.nanoTime() - startedAt
                        val benchmark = readBenchmark(conversation)
                        listener?.onDone(
                            GenerationReport(
                                text = pieces.toString(),
                                wallMillis = TimeUnit.NANOSECONDS.toMillis(elapsedNanos),
                                timeToFirstTokenMillis = if (firstTokenAt == 0L) -1L
                                else TimeUnit.NANOSECONDS.toMillis(firstTokenAt - startedAt),
                                tokenCount = runCatching { conversation.getTokenCount() }.getOrDefault(-1),
                                toolCallObserved = sawToolCall,
                                benchmark = benchmark
                            )
                        )
                        // Released last: whoever is waiting on the AI thread must
                        // not see it free before every listener has been served.
                        finished.countDown()
                    }

                    override fun onError(throwable: Throwable) {
                        generating.set(false)
                        finished.countDown()
                        report(throwable, phase = "stream")
                    }
                },
                maxOutputToken = maxOutputTokens ?: DEFAULT_MAX_OUTPUT_TOKENS
            )
        } catch (t: Throwable) {
            generating.set(false)
            report(t, phase = "sendMessageAsync")
            return@submit
        }

        // Hold the AI thread until the native decode is genuinely over.
        //
        // sendMessageAsync() returned the moment the JNI call was queued, so
        // without this the executor is free while generation is still running
        // inside the same conversation handle. The next queued task — a tool
        // result, a cancel, a close — would then touch that handle concurrently,
        // which kills the process rather than throwing. This is what the
        // acceptance gate hit: it returned tool results from inside the callback
        // that reported the tool call, i.e. mid-decode.
        if (!finished.await(GENERATION_BACKSTOP_SECONDS, TimeUnit.SECONDS)) {
            generating.set(false)
            Log.w(TAG, "generation did not report completion within $GENERATION_BACKSTOP_SECONDS s")
            try {
                conversation.cancelProcess()
            } catch (t: Throwable) {
                Log.w(TAG, "cancel after generation timeout failed: ${t.message}")
            }
            listener?.onError(
                "generation_timeout",
                "Generation did not complete within $GENERATION_BACKSTOP_SECONDS s and was cancelled."
            )
        }
    }

    /**
     * Feeds tool results back so the model can produce its final answer.
     *
     * Used with `automaticToolCalling = false`: the app executes a validated
     * tool itself, then returns the JSON result. [results] maps tool name to
     * the JSON string produced by [RumiAiTools].
     *
     * Callers must wait for the turn that requested the tools to finish. This
     * method also refuses to run while a decode is in flight, because a second
     * native call on a busy conversation is a process-killing segfault rather
     * than an exception — see [RumiAiGateSequence.ToolTurn] for the rule the
     * acceptance gate follows.
     */
    fun sendToolResults(callId: String, results: List<Pair<String, String>>) = submit {
        val conversation = conversationRef.get()
        if (!initialized.get() || conversation == null || !conversation.isAlive) {
            listener?.onError("not_initialized", "Engine is not initialized.")
            return@submit
        }
        if (!toolTurnPending.compareAndSet(true, false)) {
            // A duplicate executor (a second subscribed screen) or a stale retry.
            // Delivering these results would open a tool turn the model never
            // asked for and corrupt the conversation state, so they are refused
            // loudly instead of absorbed silently.
            listener?.onError(
                "no_pending_tool_turn",
                "No tool turn is waiting for results; this send was ignored."
            )
            return@submit
        }
        if (results.isEmpty()) {
            listener?.onError("no_tool_results", "No tool results to return.")
            return@submit
        }
        if (!awaitIdle(TOOL_RESULT_WAIT_SECONDS)) {
            listener?.onError(
                "busy",
                "The previous turn is still generating; tool results were not sent. " +
                    "Wait for it to finish, then return them."
            )
            return@submit
        }
        try {
            val contents = Contents.of(
                results.map { (name, json) ->
                    com.google.ai.edge.litertlm.Content.ToolResponse(name, toolPayload(json))
                }
            )
            val response = conversation.sendMessage(Message.tool(contents))
            listener?.onDone(
                GenerationReport(
                    text = response.textOf(),
                    wallMillis = -1L,
                    timeToFirstTokenMillis = -1L,
                    tokenCount = runCatching { conversation.getTokenCount() }.getOrDefault(-1),
                    toolCallObserved = response.toolCalls.isNotEmpty(),
                    benchmark = readBenchmark(conversation)
                )
            )
            if (response.toolCalls.isNotEmpty()) {
                if (response.toolCalls.isNotEmpty()) toolTurnPending.set(true)
                listener?.onToolCalls(response.toolCalls.map { it.describe() })
            }
        } catch (t: Throwable) {
            report(t, phase = "sendToolResults")
        }
        Log.d(TAG, "tool results returned for $callId")
    }

    /**
     * Blocks until no generation is in flight, or [seconds] have passed.
     *
     * Runs on the AI thread, so it is a backstop rather than the main defence:
     * [send] already holds that thread for the duration of a decode. It matters
     * when a decode outlived its backstop timeout and the next task would
     * otherwise meet it inside the native handle.
     */
    private fun awaitIdle(seconds: Long): Boolean {
        val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(seconds)
        while (generating.get()) {
            if (System.nanoTime() > deadline) return false
            try {
                Thread.sleep(IDLE_POLL_MILLIS)
            } catch (_: InterruptedException) {
                Thread.currentThread().interrupt()
                return false
            }
        }
        return true
    }

    /**
     * Converts a tool's JSON result into the shape the runtime serializes.
     *
     * `Content.ToolResponse.response` goes through the library's
     * `Any?.toJsonElement()`, which maps a `String` to a JSON *primitive* and a
     * `Map` to a JSON *object*. Passing the raw text would hand the model an
     * escaped string where its own automatic-tool path sends an object, so the
     * result is parsed into plain Kotlin collections first.
     */
    private fun toolPayload(json: String): Any? = try {
        plainJson(org.json.JSONObject(json))
    } catch (_: Throwable) {
        // Not a JSON object — a bare array, or text a tool produced. Send it as
        // a string rather than dropping the result the model asked for.
        json
    }

    private fun plainJson(value: Any?): Any? = when {
        value == null -> null
        // JSONObject.NULL is a sentinel instance, not a type, so it is compared
        // rather than matched with `is`.
        value == org.json.JSONObject.NULL -> null
        value is org.json.JSONObject -> {
            val map = LinkedHashMap<String, Any?>()
            val keys = value.keys()
            while (keys.hasNext()) {
                val key = keys.next()
                map[key] = plainJson(value.opt(key))
            }
            map
        }
        value is org.json.JSONArray -> (0 until value.length()).map { plainJson(value.opt(it)) }
        else -> value
    }

    // -------------------------------------------------------------- cancel

    /**
     * Cancels an in-flight generation.
     *
     * Deliberately *not* dispatched through [submit]: [send] holds the AI thread
     * until the decode reports completion, so a queued cancel would only run
     * after the generation had already finished and Stop would do nothing.
     * `cancelProcess()` is the one native call the library documents as safe
     * from another thread during generation — that is its entire purpose.
     *
     * LiteRT-LM documents that a cancelled conversation must not be reused
     * (b/450903294: the internal state is not rolled back), so the rebuild is
     * queued on the AI thread and runs once the interrupted decode has let go of
     * the handle.
     */
    fun cancel() {
        cancelRequested.set(true)
        val conversation = conversationRef.get()
        if (conversation == null || !conversation.isAlive) {
            generating.set(false)
            listener?.onCancelled()
            return
        }
        try {
            conversation.cancelProcess()
        } catch (t: Throwable) {
            Log.w(TAG, "cancelProcess failed: ${t.message}")
        }
        submit {
            generating.set(false)
            if (closed.get()) {
                listener?.onCancelled()
                return@submit
            }
            // Do not reuse a cancelled conversation.
            safeCloseConversation(conversation)
            conversationRef.set(null)
            val engine = engineRef.get()
            if (engine != null && engine.isInitialized()) {
                try {
                    conversationRef.set(newConversation(engine))
                    listener?.onCancelled()
                    return@submit
                } catch (t: Throwable) {
                    Log.w(TAG, "conversation recreate after cancel failed: ${t.message}")
                }
            }
            listener?.onCancelled()
        }
    }

    /**
     * Opens a conversation with the app's fixed policy.
     *
     * One definition on purpose: the initial conversation and the one rebuilt
     * after a cancel must carry identical configuration, including
     * `automaticToolCalling = false`.
     */
    private fun newConversation(engine: Engine): Conversation = engine.createConversation(
        ConversationConfig(
            systemInstruction = Contents.of(SYSTEM_INSTRUCTION),
            samplerConfig = SamplerConfig(
                topK = DEFAULT_TOP_K,
                topP = DEFAULT_TOP_P,
                temperature = DEFAULT_TEMPERATURE
            ),
            tools = tools?.providers() ?: emptyList(),
            // Manual tool calling: the model proposes, the app decides.
            // Automatic execution would let an unverified local model
            // invoke app actions with no confirmation step.
            automaticToolCalling = false,
            maxOutputToken = DEFAULT_MAX_OUTPUT_TOKENS
        )
    )

    // --------------------------------------------------------------- close

    /**
     * Releases everything exactly once: conversation first, then engine.
     * Idempotent and safe to call from any thread.
     *
     * The teardown runs on [executor], never on the caller's thread.
     * `handleOnDestroy()` reaches this from the main thread, the acceptance gate
     * from its own, and the plugin's `close` from Capacitor's bridge thread —
     * while a decode may still be inside the native handle. Freeing a
     * conversation or engine from a foreign thread at that moment is a segfault,
     * not an exception, and it is what killed the app when the operator
     * navigated away mid-run. Queuing it puts the release behind whatever the AI
     * thread is finishing.
     */
    fun close() {
        if (!closed.compareAndSet(false, true)) return

        // 1. Ask an in-flight decode to stop first, so the queued teardown is not
        //    waiting on a generation nobody is going to read.
        val live = conversationRef.get()
        if (generating.get() && live != null && live.isAlive) {
            cancelRequested.set(true)
            try {
                live.cancelProcess()
            } catch (t: Throwable) {
                Log.w(TAG, "cancelProcess during close failed: ${t.message}")
            }
        }

        // 2. Release on the owning thread: conversation before engine, because
        //    closing the engine first leaves the conversation pointing at freed
        //    native memory.
        val teardown = Runnable {
            conversationRef.getAndSet(null)?.let { safeCloseConversation(it) }
            engineRef.getAndSet(null)?.let { safeCloseEngine(it) }
            initialized.set(false)
            generating.set(false)
            activeBackend = ""
        }
        val queued = try {
            val future = executor.submit(teardown)
            try {
                future.get(TEARDOWN_TIMEOUT_SECONDS, TimeUnit.SECONDS)
                true
            } catch (_: TimeoutException) {
                // Leave it to the AI thread rather than freeing the handle here.
                // An unfinished release costs memory this process is about to
                // give back anyway; a concurrent free costs the process.
                Log.w(TAG, "teardown did not finish within $TEARDOWN_TIMEOUT_SECONDS s; the AI thread will complete it")
                false
            }
        } catch (_: InterruptedException) {
            // This thread was interrupted while waiting. That says nothing about
            // the AI thread, so leave the release to it.
            Thread.currentThread().interrupt()
            Log.w(TAG, "interrupted while waiting for teardown; the AI thread will complete it")
            false
        } catch (t: Throwable) {
            // The executor already stopped (awaitQuiesce ran, or a previous close
            // finished), so nothing is executing and this thread may do it.
            Log.w(TAG, "teardown could not be queued (${t.javaClass.simpleName}); running it here")
            runCatching { teardown.run() }
            false
        }

        executor.shutdown()
        try {
            val grace = if (queued) 1L else TEARDOWN_TIMEOUT_SECONDS
            if (!executor.awaitTermination(grace, TimeUnit.SECONDS)) {
                // Never shutdownNow(): interrupting a thread that is inside JNI
                // can abort the native runtime mid-call.
                Log.w(TAG, "AI thread still busy after close; leaving it to finish")
            }
        } catch (_: InterruptedException) {
            Thread.currentThread().interrupt()
        }
        listener?.onClosed()
    }

    /** True once [close] has run; a closed runtime must never be reused. */
    fun awaitQuiesce(millis: Long = 1500L): Boolean {
        executor.shutdown()
        return try {
            executor.awaitTermination(millis, TimeUnit.MILLISECONDS)
        } catch (_: InterruptedException) {
            Thread.currentThread().interrupt()
            false
        }
    }

    // ------------------------------------------------------------ internals

    /**
     * Benchmarking is what yields time-to-first-token and tokens/second for the
     * device report. The flag is process-global and must be set *before*
     * `Engine.initialize()`.
     */
    @OptIn(ExperimentalApi::class)
    private fun enableBenchmarking() {
        runCatching { ExperimentalFlags.enableBenchmark = true }
            .onFailure { Log.i(TAG, "benchmark flag unavailable: ${it.message}") }
    }

    @OptIn(ExperimentalApi::class)
    private fun readBenchmark(conversation: Conversation): Benchmark? = try {
        conversation.getBenchmarkInfo().let {
            Benchmark(
                initSeconds = it.initTimeInSecond,
                timeToFirstTokenSeconds = it.timeToFirstTokenInSecond,
                prefillTokens = it.lastPrefillTokenCount,
                decodeTokens = it.lastDecodeTokenCount,
                prefillTokensPerSecond = it.lastPrefillTokensPerSecond,
                decodeTokensPerSecond = it.lastDecodeTokensPerSecond
            )
        }
    } catch (t: Throwable) {
        // Benchmarking needs ExperimentalFlags.enableBenchmark before
        // initialize(); if the runtime refuses it, report null rather than fail
        // the generation.
        Log.i(TAG, "benchmark unavailable: ${t.message}")
        null
    }

    private fun safeCloseConversation(conversation: Conversation) {
        if (!conversation.isAlive) return
        try {
            conversation.close()
        } catch (t: Throwable) {
            Log.w(TAG, "conversation close failed: ${t.message}")
        }
    }

    private fun safeCloseEngine(engine: Engine) {
        if (!engine.isInitialized()) return
        try {
            engine.close()
        } catch (t: Throwable) {
            Log.w(TAG, "engine close failed: ${t.message}")
        }
    }

    private fun report(t: Throwable, phase: String = "", backend: String = activeBackend) {
        val type = t.javaClass.simpleName
        // A cancellation is an outcome, not an error: cancel() has already
        // reported it through Listener.onCancelled().
        if (cancelRequested.getAndSet(false) && isCancellation(t)) {
            generating.set(false)
            Log.i(TAG, "generation cancelled on request${if (phase.isEmpty()) "" else " ($phase)"}")
            return
        }
        val message = t.message ?: type
        Log.e(TAG, "liteRT-LM failure${if (phase.isEmpty()) "" else " ($phase)"}: $type: $message")
        // A native failure can leave the engine unusable. Drop it so the next
        // initialize() starts clean instead of throwing "already initialized".
        if (phase == "initialize" || phase == "createConversation") {
            initialized.set(false)
            conversationRef.set(null)
            engineRef.set(null)
            activeBackend = ""
        }
        listener?.onError(
            if (phase.isEmpty()) type else "${phase}:${type}",
            message + backendSuffix(backend)
        )
    }

    /**
     * Recognises the runtime's cancellation signal.
     *
     * `kotlinx.coroutines.CancellationException` is a typealias for the JDK one,
     * but a native `LiteRtLmJniException` can wrap it, so the cause chain is
     * walked and matched by name as well as by type.
     */
    private fun isCancellation(t: Throwable): Boolean {
        var current: Throwable? = t
        var hops = 0
        while (current != null && hops < 5) {
            if (current is java.util.concurrent.CancellationException) return true
            if (current.javaClass.simpleName.endsWith("CancellationException")) return true
            current = current.cause?.takeIf { it !== current }
            hops++
        }
        return false
    }

    private fun backendSuffix(backend: String): String =
        if (backend.isBlank()) "" else " [backend=$backend]"

    /**
     * Extracts the generated text from a [Message].
     *
     * LiteRT-LM 0.18.0's `Message` exposes only `role`, `contents`, `toolCalls`
     * and `channels`; there is no `.text` property (the DevSite example that
     * prints `finalMessage.text` does not compile against 0.18.0). `Contents`
     * is a list of [Content], and only the [Content.Text] entries are language
     * output — images and audio must not be stringified into the reply.
     */
    private fun Message.textOf(): String {
        val builder = StringBuilder()
        for (content in contents.contents) {
            if (content is com.google.ai.edge.litertlm.Content.Text) builder.append(content.text)
        }
        return builder.toString()
    }

    private fun ToolCall.describe(): ToolCallInfo = ToolCallInfo(
        name = name,
        arguments = arguments.mapValues { (_, v) -> v?.toString() ?: "" }
    )

    // ---------------------------------------------------------------- types

    interface Listener {
        fun onModelInfo(report: ModelReport) {}
        fun onInitialized(report: InitReport) {}
        fun onFirstToken(millis: Long) {}
        fun onToken(text: String) {}
        fun onThought(text: String) {}
        fun onToolCalls(calls: List<ToolCallInfo>) {}
        fun onDone(report: GenerationReport) {}
        fun onCancelled() {}
        fun onError(code: String, message: String) {}
        fun onClosed() {}
        fun onConversationReset() {}
    }

    data class ModelReport(
        val modelType: String,
        val maxContextTokens: Int,
        val isDynamicContext: Boolean,
        val minRuntimeVersion: String,
        val supportedTextBackends: List<String>,
        val supportsFunctionCalling: Boolean,
        val supportsThinking: Boolean,
        val supportsSpeculativeDecoding: Boolean,
        val inputModalities: List<String>,
        val defaultSampler: SamplerDefaults?
    )

    /** The sampler parameters baked into the model file. */
    data class SamplerDefaults(
        val type: Int,
        val temperature: Double,
        val topK: Int,
        val topP: Double
    )

    data class InitReport(
        val backend: String,
        val threadCount: Int,
        val initMillis: Long,
        val modelBytes: Long,
        val toolCount: Int,
        val automaticToolCalling: Boolean
    )

    data class GenerationReport(
        val text: String,
        val wallMillis: Long,
        val timeToFirstTokenMillis: Long,
        val tokenCount: Int,
        val toolCallObserved: Boolean,
        val benchmark: Benchmark?
    )

    data class Benchmark(
        val initSeconds: Double,
        val timeToFirstTokenSeconds: Double,
        val prefillTokens: Int,
        val decodeTokens: Int,
        val prefillTokensPerSecond: Double,
        val decodeTokensPerSecond: Double
    )

    data class ToolCallInfo(val name: String, val arguments: Map<String, String>)

    companion object {
        private const val TAG = "RumiAiRuntime"

        /**
         * The model card benchmarks CPU with XNNPACK on 4 threads; that is the
         * documented configuration, so it is the default rather than a guess.
         * Callers may still pass null explicitly to let the native engine
         * decide the thread count.
         */
        const val DEFAULT_CPU_THREADS: Int = 4

        /**
         * Modest context cap. The bundle supports up to 32k, but KV cache grows
         * with it and this app also runs a foreground overlay service.
         */
        const val DEFAULT_MAX_NUM_TOKENS: Int = 4096

        const val DEFAULT_MAX_OUTPUT_TOKENS: Int = 512
        const val DEFAULT_TOP_K: Int = 10
        const val DEFAULT_TOP_P: Double = 0.95
        const val DEFAULT_TEMPERATURE: Double = 0.8

        /**
         * Backstop on holding the AI thread for a decode.
         *
         * Deliberately longer than any caller's own timeout (the acceptance gate
         * gives up at 300 s and cancels), so a wedged generation is reported by
         * the caller's logic first and this only catches the case where no
         * caller is watching.
         */
        const val GENERATION_BACKSTOP_SECONDS: Long = 900L

        /** How long [sendToolResults] waits for a decode to finish before refusing. */
        const val TOOL_RESULT_WAIT_SECONDS: Long = 30L

        /** Poll interval while waiting for the native side to go idle. */
        const val IDLE_POLL_MILLIS: Long = 20L

        /**
         * How long [close] waits for the queued teardown.
         *
         * Bounded because `handleOnDestroy()` calls this on the main thread and
         * an unbounded wait there is an ANR. On timeout the release is left to
         * the AI thread instead of being done from the caller's.
         */
        const val TEARDOWN_TIMEOUT_SECONDS: Long = 3L

        /** Single canonical persona; see [RumiPersona]. */
        val SYSTEM_INSTRUCTION: String = RumiPersona.SYSTEM_INSTRUCTION

        /**
         * Compares two dotted runtime versions. Returns true when [actual] is
         * at least [required]. Used to reject a model compiled for a newer
         * LiteRT-LM than the pinned one, instead of failing deep in JNI.
         */
        @JvmStatic
        fun runtimeSatisfies(required: String, actual: String): Boolean {
            val r = parse(required) ?: return true // unparsable pin: do not block
            val a = parse(actual) ?: return false
            for (i in 0 until maxOf(r.size, a.size)) {
                val rv = r.getOrElse(i) { 0 }
                val av = a.getOrElse(i) { 0 }
                if (av != rv) return av > rv
            }
            return true
        }

        private fun parse(version: String): List<Int>? {
            val parts = version.trim().removePrefix("v").split('.', '-')
            val numbers = parts.takeWhile { it.all(Char::isDigit) && it.isNotEmpty() }
            if (numbers.isEmpty()) return null
            return numbers.map { it.toIntOrNull() ?: return null }
        }

        /** Device facts recorded for the verification report. */
        @JvmStatic
        fun deviceFacts(): Map<String, String> {
            val map = LinkedHashMap<String, String>()
            map["androidVersion"] = Build.VERSION.RELEASE
            map["sdkInt"] = Build.VERSION.SDK_INT.toString()
            map["manufacturer"] = Build.MANUFACTURER
            map["model"] = Build.MODEL
            map["device"] = Build.DEVICE
            map["hardware"] = Build.HARDWARE
            map["board"] = Build.BOARD
            map["abis"] = Build.SUPPORTED_ABIS.joinToString(",")
            map["primaryAbi"] = Build.SUPPORTED_ABIS.firstOrNull() ?: ""
            // Build.SOC_MANUFACTURER / SOC_MODEL exist from API 31 and are the
            // only honest way to report the chipset; below that they are absent,
            // and the SoC must NOT be guessed from Build.HARDWARE.
            if (Build.VERSION.SDK_INT >= 31) {
                map["socManufacturer"] = Build.SOC_MANUFACTURER
                map["socModel"] = Build.SOC_MODEL
            } else {
                map["socManufacturer"] = ""
                map["socModel"] = ""
            }
            // nativeLibDir is deliberately absent: it needs a Context, and a key
            // that always prints empty looks like a read that failed. The
            // acceptance test supplies it where one is available.
            return map
        }
    }
}
