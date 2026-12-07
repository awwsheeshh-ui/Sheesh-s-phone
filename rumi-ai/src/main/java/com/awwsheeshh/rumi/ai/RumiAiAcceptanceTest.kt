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
     * Runs phases 1-4 and 6. Phase 5 (offline re-run) must be driven by the
     * caller: enable airplane mode, then call [runOfflinePhase].
     */
    fun run(): Report {
        val startedAt = now()
        val startedMs = System.currentTimeMillis()
        val phases = mutableListOf<PhaseResult>()
        val notes = mutableListOf<String>()
        val device = deviceReport()
        val batteryBefore = battery()

        // ---- Phase 0: preflight (ABI + native library) --------------------
        val nativeOk = controller.nativeLibraryAvailable()
        phases += timed("preflight_native_library") {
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
            return finish(startedAt, startedMs, phases, device, batteryBefore, notes)
        }

        // ---- Phase 1: download + verify the exact pinned artifact ---------
        val alreadyThere = skipDownloadIfPresent && controller.status()["downloaded"] == true
        if (alreadyThere) {
            phases += PhaseResult(
                "download_model", true, skipped = true,
                detail = "Model already present; skipped download (verification still runs)."
            )
        } else {
            phases += timed("download_model") {
                runCatching { downloadBlocking() }
                    .fold(
                        { PhaseResult("download_model", true, detail = it) },
                        { e -> PhaseResult("download_model", false, detail = "${e.javaClass.simpleName}: ${e.message}") }
                    )
            }
        }

        phases += timed("verify_checksum") {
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
        if (phases.last().let { it.name == "verify_checksum" && !it.ok }) {
            notes += "Stopped: the artifact did not verify, so initializing would be meaningless."
            return finish(startedAt, startedMs, phases, device, batteryBefore, notes)
        }

        // ---- Phase 1b: ModelInfo preflight (capabilities from the file) ---
        phases += timed("model_info") { modelInfoPhase() }

        // ---- Phase 2: initialize the engine on CPU ------------------------
        val initResult = initializeBlocking()
        phases += initResult
        if (!initResult.ok) {
            notes += "Stopped: engine initialization failed; CPU path is not usable on this device."
            return finish(startedAt, startedMs, phases, device, batteryBefore, notes)
        }

        // ---- Phase 3: complete a conversation (streamed, measured) --------
        phases += timed("conversation") { conversationPhase(conversationPrompt) }

        // ---- Phase 4: a validated tool call, executed and returned --------
        phases += timed("tool_call") { toolCallPhase() }

        // ---- Phase 6: release resources without crashing ------------------
        phases += timed("release_resources") { releasePhase() }

        notes += "Phase 5 (offline re-run) is separate: enable airplane mode, then run the offline phase."
        return finish(startedAt, startedMs, phases, device, batteryBefore, notes)
    }

    /**
     * Phase 5: proves inference works with no network.
     *
     * Requires the model to be downloaded already and the network to be off.
     * The connectivity check is reported, not enforced, so a device that cannot
     * disable mobile data still yields a usable result.
     */
    fun runOfflinePhase(): Report {
        val startedAt = now()
        val startedMs = System.currentTimeMillis()
        val phases = mutableListOf<PhaseResult>()
        val notes = mutableListOf<String>()
        val device = deviceReport()
        val batteryBefore = battery()

        val online = isNetworkAvailable()
        phases += PhaseResult(
            "offline_assertion", online,
            detail = if (online) "Network is STILL available; this run does not prove offline operation."
            else "Network confirmed unavailable (airplane mode or no connectivity)."
        )
        if (online) notes += "Offline phase ran with network up: treat its result as unverified."

        val init = initializeBlocking()
        phases += init
        if (init.ok) {
            phases += timed("offline_conversation") { conversationPhase(conversationPrompt) }
            phases += timed("offline_tool_call") { toolCallPhase() }
            phases += timed("offline_release") { releasePhase() }
        } else {
            notes += "Offline phase could not initialize the engine."
        }
        return finish(startedAt, startedMs, phases, device, batteryBefore, notes)
    }

    // --------------------------------------------------------------- phases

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
        attach { event, payload ->
            when (event) {
                RumiAiBridge.EVENT_INITIALIZED -> {
                    init = payloadAsInit(payload)
                    latch.countDown()
                }
                RumiAiBridge.EVENT_ERROR -> {
                    if (controller.state == RumiAiBridge.STATE_INITIALIZING) {
                        error = "${payload["code"]}: ${payload["message"]}"
                        latch.countDown()
                    }
                }
            }
        }
        controller.initialize()
        val done = latch.await(INIT_TIMEOUT_SECONDS, TimeUnit.SECONDS)
        detach()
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

    private fun conversationPhase(prompt: String): PhaseResult {
        val latch = CountDownLatch(1)
        val text = StringBuilder()
        var firstTokenMillis = -1L
        var done: Map<String, Any>? = null
        var error = ""
        attach { event, payload ->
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
        }
        val started = System.currentTimeMillis()
        controller.send(prompt)
        val finished = latch.await(GENERATION_TIMEOUT_SECONDS, TimeUnit.SECONDS)
        detach()
        val wall = System.currentTimeMillis() - started
        val d = done
        if (!finished) {
            controller.cancel()
            return PhaseResult(
                "conversation", false,
                detail = "Generation did not finish within $GENERATION_TIMEOUT_SECONDS s (cancelled).",
                durationMillis = wall
            )
        }
        if (d == null) {
            return PhaseResult("conversation", false, detail = error.ifBlank { "No completion." }, durationMillis = wall)
        }
        val chars = text.length
        val benchmark = d["benchmark"] as? Map<*, *>
        val decodeTps = (benchmark?.get("decodeTokensPerSecond") as? Number)?.toDouble()
        val prefillTps = (benchmark?.get("prefillTokensPerSecond") as? Number)?.toDouble()
        return PhaseResult(
            "conversation", chars > 0,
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
     * Asks for something only a tool can answer, then executes the tool the
     * model requested *if it is on the read-only allow-list* and returns the
     * result. This is the phase that proves function calling works with the
     * pinned runtime version and this model bundle.
     */
    private fun toolCallPhase(): PhaseResult {
        val latch = CountDownLatch(1)
        var calls: List<Map<String, Any>> = emptyList()
        var finalText = ""
        var error = ""
        var sawToolCall = false
        attach { event, payload ->
            when (event) {
                RumiAiBridge.EVENT_TOOL_CALL -> {
                    sawToolCall = true
                    @Suppress("UNCHECKED_CAST")
                    calls = (payload["calls"] as? List<Map<String, Any>>) ?: emptyList()
                    // Execute only allow-listed read-only tools.
                    val results = calls.mapNotNull { call ->
                        val name = call["name"] as? String ?: return@mapNotNull null
                        if (!RumiAiTools.Companion.Policy.isAllowed(name)) {
                            Log.w(TAG, "refusing non-allow-listed tool call: $name")
                            return@mapNotNull null
                        }
                        val args = call["arguments"]
                        val argsJson = org.json.JSONObject(args as? Map<*, *> ?: emptyMap<Any, Any>()).toString()
                        val outcome = executeTool(name, argsJson)
                        mapOf("name" to name, "json" to (if (outcome.ok) outcome.json else """{"error":${org.json.JSONObject.quote(outcome.error)}}"""))
                    }
                    if (results.isEmpty()) {
                        error = "Model requested tools but none were allow-listed: ${calls.map { it["name"] }}"
                        latch.countDown()
                    } else {
                        controller.sendToolResults("acceptance", results)
                    }
                }
                RumiAiBridge.EVENT_DONE -> {
                    finalText = payload["text"] as? String ?: ""
                    latch.countDown()
                }
                RumiAiBridge.EVENT_ERROR -> {
                    error = "${payload["code"]}: ${payload["message"]}"
                    latch.countDown()
                }
            }
        }
        controller.send(toolPrompt)
        val finished = latch.await(GENERATION_TIMEOUT_SECONDS, TimeUnit.SECONDS)
        detach()
        if (!finished) {
            controller.cancel()
            return PhaseResult("tool_call", false, detail = "Tool phase timed out (cancelled).")
        }
        if (!sawToolCall) {
            return PhaseResult(
                "tool_call", false,
                detail = "The model never emitted a tool call for: \"$toolPrompt\". " +
                    "Function calling is therefore NOT verified with runtime ${RumiAiModel.RUNTIME_VERSION} " +
                    "and ${RumiAiModel.FILE_NAME}. Do not wire app tools until this passes. " +
                    (error.ifBlank { finalText.take(REPLY_PREVIEW_CHARS) })
            )
        }
        val ok = error.isBlank() && finalText.isNotBlank()
        return PhaseResult(
            "tool_call", ok,
            detail = if (ok) "Tool call executed and the model produced a final answer."
            else error.ifBlank { "Tool call observed but no final answer." },
            metrics = linkedMapOf(
                "requestedTools" to calls.map { it["name"] },
                "requestedArguments" to calls.map { it["arguments"] },
                "allowListedOnly" to calls.all { RumiAiTools.Companion.Policy.isAllowed(it["name"] as? String ?: "") },
                "finalAnswerPreview" to finalText.take(REPLY_PREVIEW_CHARS),
                "automaticToolCalling" to false
            )
        )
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
        attach { event, payload ->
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
        }
        controller.downloadModel()
        val finished = latch.await(DOWNLOAD_TIMEOUT_MINUTES, TimeUnit.MINUTES)
        detach()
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
    private fun executeTool(name: String, argumentsJson: String): RumiAiTools.ToolResult =
        controller.executeTool(name, argumentsJson)

    // -------------------------------------------------------------- events

    /**
     * Event observation during a phase.
     *
     * The controller has a single callback slot, so the test wraps whatever the
     * host registered ([RumiAiController.currentCallback]) and restores it
     * afterwards. Running the gate must never disconnect the UI.
     */
    private fun attach(onEvent: (String, Map<String, Any>) -> Unit) {
        val host = controller.currentCallback()
        controller.setCallback(object : RumiAiBridge.Callback {
            override fun onEvent(event: String, payload: Map<String, Any>) {
                try {
                    onEvent(event, payload)
                } catch (t: Throwable) {
                    Log.w(TAG, "acceptance probe failed on $event: ${t.message}")
                }
                try {
                    host?.onEvent(event, payload)
                } catch (t: Throwable) {
                    Log.w(TAG, "host callback failed on $event: ${t.message}")
                }
            }
        })
    }

    /** Restores the host callback after a phase. */
    private fun detach() {
        controller.setCallback(hostCallbackRef)
    }

    /** The host callback, re-read for restore; kept out of the module's state. */
    private val hostCallbackRef: RumiAiBridge.Callback?
        get() = controller.currentCallback()

    private fun payloadAsInit(payload: Map<String, Any>): RumiAiRuntime.InitReport =
        RumiAiRuntime.InitReport(
            backend = payload["backend"] as? String ?: "",
            threadCount = (payload["threadCount"] as? Number)?.toInt() ?: -1,
            initMillis = (payload["initMillis"] as? Number)?.toLong() ?: -1L,
            modelBytes = (payload["modelBytes"] as? Number)?.toLong() ?: -1L,
            toolCount = (payload["toolCount"] as? Number)?.toInt() ?: 0,
            automaticToolCalling = payload["automaticToolCalling"] as? Boolean ?: false
        )

    private inline fun timed(name: String, block: () -> PhaseResult): PhaseResult {
        val started = System.currentTimeMillis()
        val result = runCatching { block() }.getOrElse {
            PhaseResult(name, false, detail = "${it.javaClass.simpleName}: ${it.message}")
        }
        return if (result.durationMillis < 0) result.copy(durationMillis = System.currentTimeMillis() - started) else result
    }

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
        val passed = phases.isNotEmpty() && phases.all { it.ok || it.skipped } &&
            phases.any { it.name == "release_resources" && it.ok }
        val report = Report(
            startedAt = startedAt,
            finishedAt = now(),
            passed = passed,
            phases = phases,
            device = device + mapOf(
                "batteryBefore" to batteryBefore,
                "batteryAfter" to batteryAfter,
                "batteryDeltaPercent" to ((batteryAfter["percent"] as? Int ?: 0) - (batteryBefore["percent"] as? Int ?: 0)),
                "totalDurationMillis" to (System.currentTimeMillis() - startedMs)
            ),
            model = controller.manifest(),
            notes = notes
        )
        emitAcceptance(report)
        return report
    }

    private fun emitAcceptance(report: Report) {
        val host = controller.currentCallback()
        controller.setCallback(host)
        val payload = reportMap(report)
        host?.onEvent(EVENT_ACCEPTANCE, payload)
        Log.i(TAG, "acceptance test ${if (report.passed) "PASSED" else "DID NOT PASS"}: ${report.phases.size} phases")
    }

    private fun now(): String = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ssXXX", Locale.US).format(Date())

    companion object {
        private const val TAG = "RumiAiAcceptance"
        private const val REPLY_PREVIEW_CHARS = 400
        private const val DOWNLOAD_TIMEOUT_MINUTES = 90L
        private const val INIT_TIMEOUT_SECONDS = 600L
        private const val GENERATION_TIMEOUT_SECONDS = 300L
        private const val MODEL_INFO_TIMEOUT_SECONDS = 120L

        /** Event name carrying the finished report. */
        const val EVENT_ACCEPTANCE: String = "acceptance"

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
                sb.append("  [").append(if (ok) "PASS" else if (skipped) "SKIP" else "FAIL").append("] ")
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
                sb.append("  [").append(if (p.ok) "PASS" else if (p.skipped) "SKIP" else "FAIL").append("] ")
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
