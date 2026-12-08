package com.awwsheeshh.rumi.ai

import android.content.Context
import android.os.Build
import android.os.PowerManager
import android.util.Log
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * The on-device acceptance test.
 *
 * The integration is NOT considered complete because Gradle builds. This class
 * runs the gate the specification requires, on real hardware, and produces a
 * machine-readable report plus a human-readable text log:
 *
 *   1. download the exact pinned model (resumable, checksum-verified)
 *   2. initialize the engine (CPU backend)
 *   3. complete a conversation (streaming, measured)
 *   4. execute a validated tool call (read-only) and return its result
 *   5. run again with the network disabled  -> caller drives step 5 by
 *      re-running [runOfflinePhase] after enabling airplane mode
 *   6. release resources without crashing (close Conversation, then Engine)
 *
 * Everything is recorded: Android version, ABI, SoC/GPU as *detected* (never
 * assumed), init success, peak memory, time to first token, tokens/second,
 * thermal status and battery delta.
 *
 * Threading: [run] is blocking for minutes. Call it from a background thread
 * only. Progress arrives on [RumiAiBridge.Callback] as EVENT_STATE /
 * EVENT_DOWNLOAD_PROGRESS / "acceptance" events.
 */
class RumiAiAcceptanceTest(
    private val context: Context,
    private val controller: RumiAiController
) {

    private val ANSWER_NOW = RumiAiGateSequence.ToolTurn.Decision.ANSWER_NOW
    private val TURN_FINISHED = RumiAiGateSequence.ToolTurn.Decision.FINISHED

    /** Prompt used for the conversation phase. */
    var conversationPrompt: String = DEFAULT_PROMPT

    /** Prompt expected to trigger a read-only tool call. */
    var toolPrompt: String = DEFAULT_TOOL_PROMPT

    /** Skip the download phase when the model is already verified. */
    var skipDownloadIfPresent: Boolean = true

    data class PhaseResult(
        val name: String,
        val ok: Boolean,
        val skipped: Boolean = false,
        val detail: String = "",
        val metrics: Map<String, Any> = emptyMap(),
        val durationMillis: Long = -1L
    )

    data class Report(
        val startedAt: String,
        val finishedAt: String,
        val passed: Boolean,
        val phases: List<PhaseResult>,
        val device: Map<String, Any>,
        val model: Map<String, Any>,
        val notes: List<String>
    )

    /**
     * Runs the online gate: preflight, download, verify, model info, initialize,
     * conversation, tool call, release.
     *
     * Phase 5 (the offline re-run) is a separate call because the operator has
     * to enable airplane mode first — see [runOfflinePhase].
     */
    fun run(): Report = execute(offline = false)

    /**
     * Phase 5: proves inference works with no network.
     *
     * Requires the model to be downloaded already and the network to be off.
     * The connectivity check is reported, not enforced, so a device that cannot
     * disable mobile data still yields a usable result — but a run with the
     * network up is recorded as a FAILED assertion, never as a pass.
     */
    fun runOfflinePhase(): Report = execute(offline = true)

    /**
     * One gate run, online or offline.
     *
     * A report is always committed. If a phase throws, times out, or the whole
     * run aborts, the phases that did complete are still emitted and persisted:
     * a partial report is what shows where this device actually got to. A run
     * that ended silently is what left the screen reading `GATE: NOT RUN` after
     * ten minutes of work and the operator tapping again into `already_running`.
     */
    private fun execute(offline: Boolean): Report {
        val plan = RumiAiGateSequence.phasesFor(offline)
        val startedAt = now()
        val startedMs = System.currentTimeMillis()
        val phases = mutableListOf<PhaseResult>()
        val notes = mutableListOf<String>()
        val device = deviceReport()
        val batteryBefore = battery()
        controller.beginGate(offline, plan.size)
        try {
            if (offline) offlinePlan(plan, phases, notes) else onlinePlan(plan, phases, notes)
        } catch (t: Throwable) {
            Log.e(TAG, "gate aborted: ${t.javaClass.simpleName}: ${t.message}")
            notes += "Gate aborted by ${t.javaClass.simpleName}: ${t.message}"
            phases += PhaseResult("gate_aborted", false, detail = "${t.javaClass.simpleName}: ${t.message}")
        }
        return finish(startedAt, startedMs, phases, device, batteryBefore, notes)
    }

    // ---------------------------------------------------------------- plans

    private fun onlinePlan(
        plan: List<RumiAiGateSequence.Phase>,
        phases: MutableList<PhaseResult>,
        notes: MutableList<String>
    ) {
        // ---- Phase 0: preflight (ABI + native library) --------------------
        val nativeOk = controller.nativeLibraryAvailable()
        phases += phase(plan, "preflight_native_library") {
            if (!nativeOk) {
                PhaseResult(
                    "preflight_native_library", false,
                    detail = "LiteRT-LM JNI could not load on ABI ${Build.SUPPORTED_ABIS.joinToString()}. " +
                        "No further phase can pass on this device."
                )
            } else {
                PhaseResult(
                    "preflight_native_library", true,
                    detail = "JNI loaded for ABI ${Build.SUPPORTED_ABIS.firstOrNull()}",
                    metrics = mapOf("abis" to Build.SUPPORTED_ABIS.toList())
                )
            }
        }
        if (!nativeOk) {
            notes += "Stopped after preflight: the native library is unavailable for this ABI."
            return
        }

        // ---- Phase 1: download + verify the exact pinned artifact ---------
        val alreadyThere = skipDownloadIfPresent && controller.status()["downloaded"] == true
        phases += phase(plan, "download_model") {
            if (alreadyThere) {
                PhaseResult(
                    "download_model", true, skipped = true,
                    detail = "Model already present; skipped download (verification still runs)."
                )
            } else {
                runCatching { downloadBlocking() }
                    .fold(
                        { PhaseResult("download_model", true, detail = it) },
                        { e -> PhaseResult("download_model", false, detail = "${e.javaClass.simpleName}: ${e.message}") }
                    )
            }
        }

        val verified = phase(plan, "verify_checksum") {
            val store = RumiAiModelStore(context)
            val v = store.verify()
            PhaseResult(
                "verify_checksum", v.ok,
                detail = v.detail,
                metrics = mapOf(
                    "status" to v.status,
                    "bytes" to v.bytes,
                    "expectedBytes" to RumiAiModel.SIZE_BYTES,
                    "sha256" to v.sha256,
                    "expectedSha256" to RumiAiModel.SHA256,
                    "revision" to RumiAiModel.REVISION
                )
            )
        }
        phases += verified
        if (!verified.ok) {
            notes += "Stopped: the artifact did not verify, so initializing would be meaningless."
            return
        }

        // ---- Phase 1b: ModelInfo preflight (capabilities from the file) ---
        phases += phase(plan, "model_info") { modelInfoPhase() }

        // ---- Phase 2: initialize the engine on CPU ------------------------
        // The gate proves initialize and teardown, so the engine has to be the
        // gate's own. The chat loads the model on demand, so on a device that
        // had been conversing minutes earlier this phase failed with
        // already_initialized - and the report then claimed the CPU path was
        // unusable, the opposite of the truth. Both calls queue on the runtime's
        // single executor, so the release is ordered before the initialize.
        if (controller.status()["initialized"] == true) {
            notes += "The app was using the engine; the gate released it before initializing its own."
            runCatching { controller.close() }
        }
        val initResult = phase(plan, "initialize_engine") { initializeBlocking() }
        phases += initResult
        if (!initResult.ok) {
            // Quote the actual refusal. A blanket "the CPU path is not usable"
            // turned a scheduling conflict into a hardware verdict.
            notes += "Stopped: engine initialization failed" +
                initResult.detail.takeIf { it.isNotBlank() }?.let { " (${it.take(160)})" }.orEmpty() + "."
            return
        }

        // ---- Phase 3: complete a conversation (streamed, measured) --------
        phases += phase(plan, "conversation") { conversationPhase(conversationPrompt, "conversation") }

        // ---- Phase 4: a validated tool call, executed and returned --------
        phases += phase(plan, "tool_call") { toolCallPhase("tool_call") }

        // ---- Phase 6: release resources without crashing ------------------
        phases += phase(plan, "release_resources") { releasePhase() }

        notes += "Phase 5 (offline re-run) is separate: enable airplane mode, then run the offline phase."
    }

    private fun offlinePlan(
        plan: List<RumiAiGateSequence.Phase>,
        phases: MutableList<PhaseResult>,
        notes: MutableList<String>
    ) {
        val nativeOk = controller.nativeLibraryAvailable()
        phases += phase(plan, "preflight_native_library") {
            PhaseResult(
                "preflight_native_library", nativeOk,
                detail = if (nativeOk) "JNI loaded for ABI ${Build.SUPPORTED_ABIS.firstOrNull()}"
                else "LiteRT-LM JNI could not load on ABI ${Build.SUPPORTED_ABIS.joinToString()}."
            )
        }
        if (!nativeOk) {
            notes += "Stopped after preflight: the native library is unavailable for this ABI."
            return
        }

        val online = isNetworkAvailable()
        phases += phase(plan, "offline_assertion") {
            PhaseResult(
                // Asserting offline means the network must be DOWN. Recording
                // `online` here scored a connected run as a passing assertion,
                // so an offline gate with mobile data still on could report
                // PASSED without ever proving offline operation.
                "offline_assertion", !online,
                detail = if (online) "Network is STILL available; this run does not prove offline operation."
                else "Network confirmed unavailable (airplane mode or no connectivity)."
            )
        }
        if (online) notes += "Offline phase ran with the network up: treat its result as unverified."

        if (controller.status()["initialized"] == true) {
            notes += "The app was using the engine; the gate released it before initializing its own."
            runCatching { controller.close() }
        }
        val init = phase(plan, "initialize_engine") { initializeBlocking() }
        phases += init
        if (!init.ok) {
            notes += "Offline phase could not initialize the engine" +
                init.detail.takeIf { it.isNotBlank() }?.let { " (${it.take(160)})" }.orEmpty() + "."
            return
        }
        phases += phase(plan, "offline_conversation") { conversationPhase(conversationPrompt, "offline_conversation") }
        phases += phase(plan, "offline_tool_call") { toolCallPhase("offline_tool_call") }
        phases += phase(plan, "offline_release") { releasePhase() }
    }

    // --------------------------------------------------------------- phases

    /**
     * Runs one phase, announcing it before and after.
     *
     * The announcement is what the screen binds to. Without it the gate is a
     * minutes-long silence in which the badge still says `not run` and the
     * buttons still look tappable, which is exactly how an operator ends up
     * tapping twice and being told `already_running`.
     *
     * A phase that throws is recorded as a failed phase rather than taking the
     * run down with it.
     */
    private fun phase(
        plan: List<RumiAiGateSequence.Phase>,
        name: String,
        block: () -> PhaseResult
    ): PhaseResult {
        val index = plan.indexOfFirst { it.name == name }
        // The label names the backend this run asked for, so a GPU gate run is
        // not narrated as a CPU one on the screen the operator is watching.
        val label = RumiAiGateSequence.labelFor(name, controller.backendPreference())
        controller.gatePhase(index, name, label)
        val started = System.currentTimeMillis()
        val result = runCatching { block() }.getOrElse {
            Log.e(TAG, "phase $name threw: ${it.javaClass.simpleName}: ${it.message}")
            PhaseResult(name, false, detail = "${it.javaClass.simpleName}: ${it.message}")
        }
        val measured = if (result.durationMillis < 0) {
            result.copy(durationMillis = System.currentTimeMillis() - started)
        } else {
            result
        }
        // A phase result carries the name the plan declared for it, never a name
        // a phase helper hardcoded. releasePhase() built its result as
        // "release_resources", so the offline run of 2026-12-08 persisted a
        // report whose last phase was named after the ONLINE plan: the one
        // durable artifact the gate produces disagreed with the plan it ran, and
        // a later lookup by "offline_release" would have found nothing. Renaming
        // here rather than in the helper keeps every future phase honest.
        val named = if (measured.name == name) measured else measured.copy(name = name)
        controller.gatePhaseResult(index, name, label, named.ok, named.skipped, named.detail, named.durationMillis)
        return named
    }

    /** What the artifact's own metadata claimed on this run, for cross-checking. */
    private var lastModelInfo: RumiAiRuntime.ModelReport? = null

    private fun modelInfoPhase(): PhaseResult {
        val latch = CountDownLatch(1)
        var report: RumiAiRuntime.ModelReport? = null
        var error = ""
        val store = RumiAiModelStore(context)
        if (!store.modelFile().isFile) {
            return PhaseResult("model_info", false, detail = "Model file absent.")
        }
        // ModelInfo is read through a throwaway runtime so the acceptance test
        // does not disturb the controller's engine ownership.
        val rt = RumiAiRuntime(context)
        rt.listener = object : RumiAiRuntime.Listener {
            override fun onModelInfo(r: RumiAiRuntime.ModelReport) {
                report = r
                latch.countDown()
            }

            override fun onError(code: String, message: String) {
                error = "$code: $message"
                latch.countDown()
            }
        }
        rt.inspectModel()
        val done = latch.await(MODEL_INFO_TIMEOUT_SECONDS, TimeUnit.SECONDS)
        rt.close()
        val r = report
        lastModelInfo = r
        return if (!done) {
            PhaseResult("model_info", false, detail = "Timed out reading ModelInfo.")
        } else if (r == null) {
            PhaseResult("model_info", false, detail = error.ifBlank { "No ModelInfo returned." })
        } else {
            PhaseResult(
                "model_info", true,
                detail = "type=${r.modelType} context=${r.maxContextTokens} minRuntime=${r.minRuntimeVersion}",
                metrics = mapOf(
                    "modelType" to r.modelType,
                    "maxContextTokens" to r.maxContextTokens,
                    "isDynamicContext" to r.isDynamicContext,
                    "minRuntimeVersion" to r.minRuntimeVersion,
                    "supportedTextBackends" to r.supportedTextBackends,
                    "supportsFunctionCalling" to r.supportsFunctionCalling,
                    "supportsThinking" to r.supportsThinking,
                    "supportsSpeculativeDecoding" to r.supportsSpeculativeDecoding,
                    "inputModalities" to r.inputModalities,
                    "pinnedRuntimeVersion" to RumiAiModel.RUNTIME_VERSION
                )
            )
        }
    }

    private fun initializeBlocking(): PhaseResult {
        val latch = CountDownLatch(1)
        var init: RumiAiRuntime.InitReport? = null
        var error = ""
        val done = scope.scoped({ host -> wrapper(host) { event, payload ->
            when (event) {
                RumiAiBridge.EVENT_INITIALIZED -> {
                    init = payloadAsInit(payload)
                    latch.countDown()
                }
                RumiAiBridge.EVENT_ERROR -> {
                    // Any error seen while this probe is attached belongs to this
                    // phase. Filtering on the controller's state looked safer but
                    // hung the phase for its whole 600 s timeout whenever the
                    // failure moved the state first — a retired host, for
                    // instance, fails straight to `failed` and never reports
                    // `initializing`.
                    error = "${payload["code"]}: ${payload["message"]}"
                    latch.countDown()
                }
            }
        } }) {
            controller.initialize()
            latch.await(INIT_TIMEOUT_SECONDS, TimeUnit.SECONDS)
        }
        val r = init
        return when {
            !done -> PhaseResult(
                "initialize_engine", false,
                detail = "Engine did not initialize within $INIT_TIMEOUT_SECONDS s.",
                metrics = mapOf("peakRssKb" to peakRssKb())
            )
            r == null -> PhaseResult(
                "initialize_engine", false, detail = error.ifBlank { "Unknown initialization failure." },
                metrics = mapOf("peakRssKb" to peakRssKb())
            )
            else -> PhaseResult(
                "initialize_engine", true,
                detail = "CPU backend, ${r.threadCount} threads, ${r.initMillis} ms",
                durationMillis = r.initMillis,
                metrics = mapOf(
                    "backend" to r.backend,
                    "threadCount" to r.threadCount,
                    "initMillis" to r.initMillis,
                    "modelBytes" to r.modelBytes,
                    "toolCount" to r.toolCount,
                    "automaticToolCalling" to r.automaticToolCalling,
                    "peakRssKb" to peakRssKb()
                )
            )
        }
    }

    private fun conversationPhase(prompt: String, name: String): PhaseResult {
        val latch = CountDownLatch(1)
        val text = StringBuilder()
        var firstTokenMillis = -1L
        var done: Map<String, Any>? = null
        var error = ""
        val started = System.currentTimeMillis()
        val finished = scope.scoped({ host -> wrapper(host) { event, payload ->
            when (event) {
                RumiAiBridge.EVENT_FIRST_TOKEN -> {
                    firstTokenMillis = (payload["millis"] as? Number)?.toLong() ?: -1L
                }
                RumiAiBridge.EVENT_TOKEN -> text.append(payload["text"] as? String ?: "")
                RumiAiBridge.EVENT_DONE -> {
                    done = payload
                    latch.countDown()
                }
                RumiAiBridge.EVENT_ERROR -> {
                    error = "${payload["code"]}: ${payload["message"]}"
                    latch.countDown()
                }
            }
        } }) {
            controller.send(prompt)
            latch.await(GENERATION_TIMEOUT_SECONDS, TimeUnit.SECONDS)
        }
        val wall = System.currentTimeMillis() - started
        val d = done
        if (!finished) {
            controller.cancel()
            return PhaseResult(
                name, false,
                detail = "Generation did not finish within $GENERATION_TIMEOUT_SECONDS s (cancelled).",
                durationMillis = wall
            )
        }
        if (d == null) {
            return PhaseResult(name, false, detail = error.ifBlank { "No completion." }, durationMillis = wall)
        }
        val chars = text.length
        val benchmark = d["benchmark"] as? Map<*, *>
        val decodeTps = (benchmark?.get("decodeTokensPerSecond") as? Number)?.toDouble()
        val prefillTps = (benchmark?.get("prefillTokensPerSecond") as? Number)?.toDouble()
        return PhaseResult(
            name, chars > 0,
            detail = if (chars > 0) "Model replied with $chars characters." else "Model returned an empty reply.",
            durationMillis = wall,
            metrics = metricsOf(
                "replyChars" to chars,
                "replyPreview" to text.toString().take(REPLY_PREVIEW_CHARS),
                "timeToFirstTokenMillis" to firstTokenMillis,
                "wallMillis" to wall,
                "tokenCount" to (d["tokenCount"] as? Number)?.toInt(),
                "prefillTokensPerSecond" to prefillTps,
                "decodeTokensPerSecond" to decodeTps,
                "libraryTimeToFirstTokenSeconds" to (benchmark?.get("timeToFirstTokenSeconds") as? Number)?.toDouble(),
                "peakRssKb" to peakRssKb(),
                "thermalStatus" to thermalStatus()
            )
        )
    }

    /**
     * Asks for something only a tool can answer, executes the tool the model
     * requested *if it is on the read-only allow-list*, and returns the result
     * so the model can give its final answer.
     *
     * Two turns, strictly ordered:
     *
     *   turn 1: prompt          -> model requests a tool -> done
     *   turn 2: tool results    -> model's final answer  -> done
     *
     * The results go back only after turn 1's `done`. They used to be sent from
     * inside the tool-call event — that is, while turn 1 was still decoding —
     * which put two native calls on one conversation handle and killed the
     * process. The log showed `tool call requested: get_current_date_time` and
     * then nothing at all, because a segfault in liblitertlm_jni.so produces no
     * Kotlin stack trace and no report. [RumiAiGateSequence.ToolTurn] encodes the
     * ordering rule and is unit tested without the native library.
     */
    private fun toolCallPhase(name: String): PhaseResult {
        val turn = RumiAiGateSequence.ToolTurn()
        val firstTurn = CountDownLatch(1)
        val finalTurn = CountDownLatch(1)
        val requestedArgs = mutableListOf<Any?>()
        var turnText = ""
        var finalText = ""
        var error = ""
        val started = System.currentTimeMillis()

        turn.begin()
        val firstFinished = scope.scoped({ host -> wrapper(host) { event, payload ->
            when (event) {
                RumiAiBridge.EVENT_TOOL_CALL -> {
                    val names = ArrayList<String>()
                    for (item in (payload["calls"] as? List<*>) ?: emptyList<Any?>()) {
                        val call = item as? Map<*, *> ?: continue
                        val toolName = call["name"] as? String ?: continue
                        names += toolName
                        requestedArgs += call["arguments"]
                    }
                    // Record only. This event fires mid-decode: sending anything
                    // now would race the native call still in flight.
                    turn.noteToolCall(names)
                }
                RumiAiBridge.EVENT_DONE -> {
                    val text = payload["text"] as? String ?: ""
                    when (turn.endTurn()) {
                        ANSWER_NOW -> {
                            turnText = text
                            firstTurn.countDown()
                        }
                        TURN_FINISHED -> {
                            // No tool was requested, or the final answer arrived.
                            finalText = text
                            finalTurn.countDown()
                            firstTurn.countDown()
                        }
                        else -> Unit
                    }
                }
                RumiAiBridge.EVENT_ERROR -> {
                    error = "${payload["code"]}: ${payload["message"]}"
                    turn.fail()
                    firstTurn.countDown()
                    finalTurn.countDown()
                }
            }
        } }) {
            controller.send(toolPrompt)
            if (!firstTurn.await(GENERATION_TIMEOUT_SECONDS, TimeUnit.SECONDS)) return@scoped false

            if (!turn.sawToolCall) return@scoped true
            if (turn.requestedTools.isEmpty()) return@scoped true

            // Turn 1 is over and the conversation is idle. Execute the tools on
            // THIS thread — never on the JNI callback thread — then return them.
            val results = executeAllowListed(turn.requestedTools, requestedArgs)
            if (results.isEmpty()) return@scoped true
            controller.sendToolResults("acceptance", results)
            finalTurn.await(GENERATION_TIMEOUT_SECONDS, TimeUnit.SECONDS)
        }
        val wall = System.currentTimeMillis() - started

        if (!firstFinished) {
            controller.cancel()
            return PhaseResult(
                name, false,
                detail = "Tool phase timed out after $GENERATION_TIMEOUT_SECONDS s and was cancelled.",
                durationMillis = wall
            )
        }
        if (error.isNotBlank()) {
            return PhaseResult(name, false, detail = error, durationMillis = wall)
        }
        if (!turn.sawToolCall) {
            return PhaseResult(
                name, false,
                detail = "The model never emitted a tool call for: \"$toolPrompt\". " +
                    "Function calling is therefore NOT verified with runtime ${RumiAiModel.RUNTIME_VERSION} " +
                    "and ${RumiAiModel.FILE_NAME}. Do not wire app tools until this passes. " +
                    (turnText.take(REPLY_PREVIEW_CHARS)),
                durationMillis = wall,
                metrics = metricsOf("replyPreview" to turnText.take(REPLY_PREVIEW_CHARS))
            )
        }
        val refused = turn.requestedTools.filterNot { RumiAiToolCatalog.isAllowed(it) }
        val ok = finalText.isNotBlank()
        return PhaseResult(
            name, ok,
            detail = when {
                ok -> "Tool call executed after the turn finished, and the model produced a final answer."
                refused.isNotEmpty() -> "Model requested tools but none were allow-listed: $refused"
                else -> "Tool call observed and returned, but the model produced no final answer."
            },
            durationMillis = wall,
            metrics = linkedMapOf(
                "requestedTools" to turn.requestedTools.toList(),
                "requestedArguments" to requestedArgs.toList(),
                "refusedTools" to refused,
                "allowListedOnly" to refused.isEmpty(),
                "resultsSentAfterTurnFinished" to true,
                "turnTextPreview" to turnText.take(REPLY_PREVIEW_CHARS),
                "finalAnswerPreview" to finalText.take(REPLY_PREVIEW_CHARS),
                "automaticToolCalling" to false
            )
        )
    }

    /**
     * Executes the requested tools, skipping anything not on the read-only
     * allow-list.
     *
     * Runs on the gate thread after the requesting turn has finished. The
     * refusal is recorded rather than silent: `automaticToolCalling = false`
     * exists so the app decides, and the report has to show what it decided.
     */
    private fun executeAllowListed(names: List<String>, args: List<Any?>): List<Map<String, String>> {
        val results = mutableListOf<Map<String, String>>()
        names.forEachIndexed { i, toolName ->
            if (!RumiAiToolCatalog.isAllowed(toolName)) {
                Log.w(TAG, "refusing non-allow-listed tool call: $toolName")
                return@forEachIndexed
            }
            val argsJson = org.json.JSONObject(args.getOrNull(i) as? Map<*, *> ?: emptyMap<Any, Any>()).toString()
            val outcome = executeTool(toolName, argsJson)
            results += mapOf(
                "name" to toolName,
                "json" to if (outcome.ok) outcome.json
                else """{"error":${org.json.JSONObject.quote(outcome.error)}}"""
            )
        }
        return results
    }

    private fun releasePhase(): PhaseResult {
        val before = controller.status()["initialized"] == true
        val crashed = runCatching { controller.close() }.exceptionOrNull()
        val after = controller.status()["initialized"] == true
        // Closing twice must also be safe: the spec requires resources to be
        // released exactly once, and a double close must not crash.
        val doubleClose = runCatching { controller.close() }.exceptionOrNull()
        return PhaseResult(
            "release_resources",
            crashed == null && doubleClose == null && before && !after,
            detail = when {
                crashed != null -> "close() threw ${crashed.javaClass.simpleName}: ${crashed.message}"
                doubleClose != null -> "second close() threw ${doubleClose.javaClass.simpleName}: ${doubleClose.message}"
                !before -> "Engine was not initialized before release."
                after -> "Engine still reports initialized after close()."
                else -> "Conversation and Engine closed once; a second close was a safe no-op."
            },
            metrics = mapOf(
                "initializedBefore" to before,
                "initializedAfter" to after,
                "peakRssKb" to peakRssKb()
            )
        )
    }

    private fun downloadBlocking(): String {
        val latch = CountDownLatch(1)
        var lastPercent = -1
        var failure = ""
        val finished = scope.scoped({ host -> wrapper(host) { event, payload ->
            when (event) {
                RumiAiBridge.EVENT_DOWNLOAD_PROGRESS -> {
                    lastPercent = (payload["percent"] as? Number)?.toInt() ?: lastPercent
                }
                RumiAiBridge.EVENT_ERROR -> {
                    failure = "${payload["code"]}: ${payload["message"]}"
                    latch.countDown()
                }
                RumiAiBridge.EVENT_STATE -> {
                    if (payload["state"] == RumiAiBridge.STATE_IDLE && payload["downloaded"] == true) latch.countDown()
                }
            }
        } }) {
            controller.downloadModel()
            latch.await(DOWNLOAD_TIMEOUT_MINUTES, TimeUnit.MINUTES)
        }
        return when {
            !finished -> throw IllegalStateException("Download did not finish within $DOWNLOAD_TIMEOUT_MINUTES minutes (last $lastPercent%).")
            failure.isNotBlank() -> throw IllegalStateException(failure)
            else -> "Downloaded and finalized (last reported $lastPercent%)."
        }
    }

    /**
     * Executes an allow-listed read-only tool through the controller, so the
     * host's single registered data provider is the only source of truth.
     */
    private fun executeTool(name: String, argumentsJson: String): RumiAiToolCatalog.ToolResult =
        controller.executeTool(name, argumentsJson)

    // -------------------------------------------------------------- events

    /**
     * Installs a phase probe over the host callback and restores the host
     * exactly afterwards.
     *
     * The controller has one callback slot, so running the gate must neither
     * disconnect the UI nor leave anything behind. The previous version restored
     * `controller.currentCallback()`, which by then was the probe it had just
     * installed — so detach was a no-op, every phase stacked another layer, and
     * each event was replayed into all the earlier phases' probes as well as
     * reaching the host several times. [RumiAiGateSequence.ProbeScope] captures
     * the host at attach time instead, and refuses to nest.
     */
    private val scope = RumiAiGateSequence.ProbeScope<RumiAiBridge.Callback>(
        current = { controller.currentCallback() },
        install = { controller.setCallback(it) }
    )

    /** Builds a callback that runs [onEvent] and then forwards to [host]. */
    private fun wrapper(
        host: RumiAiBridge.Callback?,
        onEvent: (String, Map<String, Any>) -> Unit
    ): RumiAiBridge.Callback = object : RumiAiBridge.Callback {
        override fun onEvent(event: String, payload: Map<String, Any>) {
            try {
                onEvent(event, payload)
            } catch (t: Throwable) {
                Log.w(TAG, "acceptance probe failed on $event: ${t.javaClass.simpleName}: ${t.message}")
            }
            try {
                host?.onEvent(event, payload)
            } catch (t: Throwable) {
                Log.w(TAG, "host callback failed on $event: ${t.javaClass.simpleName}: ${t.message}")
            }
        }
    }

    private fun payloadAsInit(payload: Map<String, Any>): RumiAiRuntime.InitReport =
        RumiAiRuntime.InitReport(
            backend = payload["backend"] as? String ?: "",
            threadCount = (payload["threadCount"] as? Number)?.toInt() ?: -1,
            initMillis = (payload["initMillis"] as? Number)?.toLong() ?: -1L,
            modelBytes = (payload["modelBytes"] as? Number)?.toLong() ?: -1L,
            toolCount = (payload["toolCount"] as? Number)?.toInt() ?: 0,
            automaticToolCalling = payload["automaticToolCalling"] as? Boolean ?: false
        )

    // -------------------------------------------------------------- device

    private fun deviceReport(): Map<String, Any> {
        val facts = RumiAiRuntime.deviceFacts()
        val map = LinkedHashMap<String, Any>(facts)
        map["peakRssKb"] = peakRssKb()
        map["thermalStatus"] = thermalStatus()
        map["gpuRenderer"] = gpuRenderer()
        map["totalRamBytes"] = totalRamBytes()
        map["availRamBytes"] = availRamBytes()
        map["freeStorageBytes"] = RumiAiModelStore(context).availableBytes()
        map["nativeLibraryAvailable"] = controller.nativeLibraryAvailable()
        // Where the JNI library this run actually loaded lives. deviceFacts()
        // cannot supply it: it has no Context, and a key that always prints
        // empty reads like a failure to read.
        map["nativeLibDir"] = nativeLibDir()
        map["networkAvailable"] = isNetworkAvailable()
        return map
    }

    /**
     * GPU renderer as reported by the system, not guessed.
     *
     * OpenGL ES strings are only reliable once a GL context exists, so this
     * reports what the platform exposes and otherwise an empty string. The
     * report must never claim a GPU backend works on the strength of a name.
     */
    /** The directory Android loaded this process's native libraries from. */
    private fun nativeLibDir(): String = try {
        context.applicationInfo.nativeLibraryDir ?: ""
    } catch (_: Throwable) {
        ""
    }

    private fun gpuRenderer(): String {
        val candidates = listOf(
            "ro.hardware.egl",
            "ro.hardware.vulkan",
            "ro.board.platform",
            "ro.soc.model",
            "ro.soc.manufacturer"
        )
        val found = LinkedHashMap<String, String>()
        for (key in candidates) {
            val value = systemProperty(key)
            if (value.isNotBlank()) found[key] = value
        }
        return if (found.isEmpty()) "" else found.entries.joinToString("; ") { "${it.key}=${it.value}" }
    }

    private fun systemProperty(key: String): String = try {
        val cls = Class.forName("android.os.SystemProperties")
        val get = cls.getMethod("get", String::class.java, String::class.java)
        (get.invoke(null, key, "") as? String)?.trim() ?: ""
    } catch (_: Throwable) {
        ""
    }

    private fun thermalStatus(): String = try {
        if (Build.VERSION.SDK_INT >= 29) {
            val pm = context.getSystemService(Context.POWER_SERVICE) as? PowerManager
            when (pm?.currentThermalStatus) {
                PowerManager.THERMAL_STATUS_NONE -> "none"
                PowerManager.THERMAL_STATUS_LIGHT -> "light"
                PowerManager.THERMAL_STATUS_MODERATE -> "moderate"
                PowerManager.THERMAL_STATUS_SEVERE -> "severe"
                PowerManager.THERMAL_STATUS_CRITICAL -> "critical"
                PowerManager.THERMAL_STATUS_EMERGENCY -> "emergency"
                PowerManager.THERMAL_STATUS_SHUTDOWN -> "shutdown"
                else -> "unknown"
            }
        } else "unsupported_below_api29"
    } catch (_: Throwable) {
        "error"
    }

    private fun battery(): Map<String, Any> = try {
        val bm = context.getSystemService(Context.BATTERY_SERVICE) as? android.os.BatteryManager
        val level = bm?.getIntProperty(android.os.BatteryManager.BATTERY_PROPERTY_CAPACITY) ?: -1
        mapOf("percent" to level, "thermalStatus" to thermalStatus(), "atMillis" to System.currentTimeMillis())
    } catch (_: Throwable) {
        mapOf("percent" to -1)
    }

    private fun totalRamBytes(): Long = try {
        val am = context.getSystemService(Context.ACTIVITY_SERVICE) as? android.app.ActivityManager
        val info = android.app.ActivityManager.MemoryInfo()
        am?.getMemoryInfo(info)
        info?.totalMem ?: -1L
    } catch (_: Throwable) {
        -1L
    }

    private fun availRamBytes(): Long = try {
        val am = context.getSystemService(Context.ACTIVITY_SERVICE) as? android.app.ActivityManager
        val info = android.app.ActivityManager.MemoryInfo()
        am?.getMemoryInfo(info)
        info?.availMem ?: -1L
    } catch (_: Throwable) {
        -1L
    }

    /**
     * Whether the device has connectivity right now.
     *
     * Used by the offline phase: the report records this so a run with the
     * network up can never be mistaken for proof that the model works offline.
     * On an unreadable connectivity state it answers "available" — assuming
     * offline would be the dishonest direction.
     */
    private fun isNetworkAvailable(): Boolean {
        return try {
            val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? android.net.ConnectivityManager
            val network = cm?.activeNetwork ?: return false
            val caps = cm.getNetworkCapabilities(network) ?: return false
            caps.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_INTERNET)
        } catch (_: Throwable) {
            true // unknown: do not claim offline
        }
    }

    /**
     * Builds a phase's metric map, dropping anything that could not be measured.
     *
     * A missing metric must not turn into a fake 0 in the report: if the runtime
     * refused benchmarking, the report should simply not claim a tokens/sec
     * number rather than print one that never happened.
     */
    private fun metricsOf(vararg pairs: Pair<String, Any?>): Map<String, Any> {
        val map = LinkedHashMap<String, Any>()
        for (pair in pairs) {
            val value = pair.second
            if (value != null) map[pair.first] = value
        }
        return map
    }

    private fun peakRssKb(): Long = try {
        java.io.File("/proc/self/status").readLines()
            .firstOrNull { it.startsWith("VmHWM:") }
            ?.substringAfter(":")?.trim()?.removeSuffix("kB")?.trim()?.toLongOrNull() ?: -1L
    } catch (_: Throwable) {
        -1L
    }

    // -------------------------------------------------------------- report

    private fun finish(
        startedAt: String,
        startedMs: Long,
        phases: List<PhaseResult>,
        device: Map<String, Any>,
        batteryBefore: Map<String, Any>,
        notes: List<String>
    ): Report {
        val batteryAfter = battery()
        // VmHWM is a high-water mark, so reading it again at the end yields the
        // peak for the whole run. The value captured before the first phase is
        // only the watermark the process arrived with: the first device run
        // reported 303692 kB there against a real peak of 1706712 kB, and that
        // understated number is what the screen shows as "Peak RSS during run".
        val peakAtStart = (device["peakRssKb"] as? Long) ?: -1L
        val peakAtEnd = peakRssKb()
        // finish() is handed an immutable List<String>, so the cross-check
        // returns its notes instead of mutating a parameter it could not.
        val allNotes = (notes + noteMetadataDisagreements(phases)).toMutableList()
        if (peakAtStart > 0 && peakAtEnd == peakAtStart) {
            // VmHWM only ever rises for the life of the process, so a second gate
            // run in the same process cannot report a lower peak than the first.
            // When the run did not move the watermark the figure was inherited and
            // cannot be attributed to these phases: the offline run on the CPH2757
            // read 1692272 kB at both start and end because the online run thirty
            // minutes earlier had already peaked there. Saying so beats printing a
            // number that looks like this run's own measurement.
            allNotes += "Peak RSS ${peakAtEnd} kB is this process's high-water mark, already reached before " +
                "this run started; it is inherited from an earlier gate in the same process and is not a " +
                "figure these phases alone produced. Restart the app to measure a single run in isolation."
        }
        // A gate that died before teardown must never report PASSED, so passing
        // requires the release phase to have run — under either plan's name.
        val releaseRan = phases.any { it.name in RELEASE_PHASE_NAMES && it.ok }
        val passed = RumiAiGateSequence.verdict(
            phases.map { it.ok },
            phases.map { it.skipped },
            releaseRan
        )
        val report = Report(
            startedAt = startedAt,
            finishedAt = now(),
            passed = passed,
            phases = phases,
            device = device + mapOf(
                "peakRssKb" to maxOf(peakAtStart, peakAtEnd),
                "peakRssKbAtStart" to peakAtStart,
                "batteryBefore" to batteryBefore,
                "batteryAfter" to batteryAfter,
                "batteryDeltaPercent" to ((batteryAfter["percent"] as? Int ?: 0) - (batteryBefore["percent"] as? Int ?: 0)),
                "totalDurationMillis" to (System.currentTimeMillis() - startedMs)
            ),
            model = controller.manifest(),
            notes = allNotes
        )
        // Leaves the `running` gate state whatever happened, so the screen can
        // re-enable its buttons, then hands the report to the controller to emit.
        controller.endGate(passed)
        controller.emitGateReport(reportMap(report))
        Log.i(TAG, "acceptance test ${if (report.passed) "PASSED" else "DID NOT PASS"}: ${report.phases.size} phases")
        return report
    }

    /**
     * Records where the artifact's metadata and what actually happened disagree.
     *
     * The first device run exposed exactly this: the bundle reported
     * `supportsFunctionCalling=false`, and the tool phase then called
     * `get_current_date_time` and the model answered correctly from the result.
     * Neither number is trustworthy on its own, so the report says both. A
     * future reader must not conclude that tools are broken here — nor treat the
     * metadata flag as a green light without the phase that proves it.
     */
    private fun noteMetadataDisagreements(phases: List<PhaseResult>): List<String> {
        val notes = mutableListOf<String>()
        val info = lastModelInfo ?: return notes
        val toolPhase = phases.firstOrNull { it.name == "tool_call" || it.name == "offline_tool_call" } ?: return notes
        when {
            !info.supportsFunctionCalling && toolPhase.ok -> notes +=
                "The bundle metadata reports supportsFunctionCalling=false, yet the tool phase passed " +
                    "and the model answered from a real tool result. The flag is advisory metadata, not a " +
                    "capability test; on this artifact it understates what works. Do not wire app tools on " +
                    "the strength of the flag alone — this phase is the evidence."
            info.supportsFunctionCalling && !toolPhase.ok -> notes +=
                "The bundle metadata reports supportsFunctionCalling=true, but the tool phase did not pass: " +
                    "${toolPhase.detail.take(200)} Treat function calling as unverified on this device."
        }
        if (info.minRuntimeVersion.isBlank()) {
            notes += "The bundle carries no minRuntimeVersion, so the pinned-runtime gate could not be " +
                "checked against it; runtime ${RumiAiModel.RUNTIME_VERSION} loaded and ran it regardless."
        }
        return notes
    }

    private fun now(): String = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ssXXX", Locale.US).format(Date())

    companion object {
        private const val TAG = "RumiAiAcceptance"
        private const val REPLY_PREVIEW_CHARS = 400
        private const val DOWNLOAD_TIMEOUT_MINUTES = 90L
        private const val INIT_TIMEOUT_SECONDS = 600L
        private const val GENERATION_TIMEOUT_SECONDS = 300L
        private const val MODEL_INFO_TIMEOUT_SECONDS = 120L

        /**
         * The teardown phase, named per plan. Passing requires one of them.
         *
         * The event that carries the finished report is
         * `RumiAiBridge.EVENT_ACCEPTANCE`; a second copy of that name lived here
         * and had no readers, which is how two constants drift apart.
         */
        val RELEASE_PHASE_NAMES: Set<String> = setOf("release_resources", "offline_release")

        const val DEFAULT_PROMPT: String =
            "In two sentences, say hello and tell me what you can help with on this phone."

        /**
         * Asks something only the clock tool can answer accurately, so the
         * model has a real reason to call a tool.
         */
        const val DEFAULT_TOOL_PROMPT: String =
            "Use your tools to tell me the exact current date and time on this device, then repeat it back to me."

        /** Serializes a report into plain Java types for the bridge. */
        @JvmStatic
        fun reportMap(report: Report): Map<String, Any> = linkedMapOf(
            "startedAt" to report.startedAt,
            "finishedAt" to report.finishedAt,
            "passed" to report.passed,
            "phases" to report.phases.map {
                linkedMapOf(
                    "name" to it.name,
                    "ok" to it.ok,
                    "skipped" to it.skipped,
                    "detail" to it.detail,
                    "durationMillis" to it.durationMillis,
                    "metrics" to it.metrics
                )
            },
            "device" to report.device,
            "model" to report.model,
            "notes" to report.notes
        )

        /**
         * Human-readable log from the serialized map form, for Java callers
         * (the bridge never exposes the Kotlin [Report] type).
         */
        @JvmStatic
        @Suppress("UNCHECKED_CAST")
        fun formatReportMap(map: Map<String, Any>): String {
            val sb = StringBuilder()
            sb.append("Rumi local AI acceptance test\n")
            sb.append("result: ").append(if (map["passed"] == true) "PASSED" else "DID NOT PASS").append('\n')
            sb.append("window: ").append(map["startedAt"]).append(" -> ").append(map["finishedAt"]).append('\n')
            for (section in listOf("model", "device")) {
                sb.append("\n").append(section).append('\n')
                (map[section] as? Map<String, Any>)?.forEach { (k, v) -> sb.append("  ").append(k).append(": ").append(v).append('\n') }
            }
            sb.append("\nphases\n")
            (map["phases"] as? List<Map<String, Any>>)?.forEach { phase ->
                val ok = phase["ok"] == true
                val skipped = phase["skipped"] == true
                // Skipped first: a phase that never ran is not a pass.
                sb.append("  [").append(if (skipped) "SKIP" else if (ok) "PASS" else "FAIL").append("] ")
                    .append(phase["name"])
                val duration = (phase["durationMillis"] as? Number)?.toLong() ?: -1L
                if (duration >= 0) sb.append(" (").append(duration).append(" ms)")
                sb.append('\n')
                val detail = phase["detail"] as? String ?: ""
                if (detail.isNotBlank()) sb.append("      ").append(detail).append('\n')
                (phase["metrics"] as? Map<String, Any>)?.forEach { (k, v) ->
                    sb.append("      ").append(k).append(": ").append(v).append('\n')
                }
            }
            (map["notes"] as? List<String>)?.takeIf { it.isNotEmpty() }?.let { notes ->
                sb.append("\nnotes\n")
                notes.forEach { sb.append("  - ").append(it).append('\n') }
            }
            return sb.toString()
        }

        /** Human-readable log, so a device test can be reported as text. */
        @JvmStatic
        fun formatReport(report: Report): String {
            val sb = StringBuilder()
            sb.append("Rumi local AI acceptance test\n")
            sb.append("result: ").append(if (report.passed) "PASSED" else "DID NOT PASS").append('\n')
            sb.append("window: ").append(report.startedAt).append(" -> ").append(report.finishedAt).append('\n')
            sb.append("\nmodel (pinned)\n")
            for ((k, v) in report.model) sb.append("  ").append(k).append(": ").append(v).append('\n')
            sb.append("\ndevice (detected)\n")
            for ((k, v) in report.device) sb.append("  ").append(k).append(": ").append(v).append('\n')
            sb.append("\nphases\n")
            for (p in report.phases) {
                sb.append("  [").append(if (p.skipped) "SKIP" else if (p.ok) "PASS" else "FAIL").append("] ")
                    .append(p.name)
                if (p.durationMillis >= 0) sb.append(" (").append(p.durationMillis).append(" ms)")
                sb.append('\n')
                if (p.detail.isNotBlank()) sb.append("      ").append(p.detail).append('\n')
                for ((k, v) in p.metrics) sb.append("      ").append(k).append(": ").append(v).append('\n')
            }
            if (report.notes.isNotEmpty()) {
                sb.append("\nnotes\n")
                for (n in report.notes) sb.append("  - ").append(n).append('\n')
            }
            return sb.toString()
        }
    }
}
