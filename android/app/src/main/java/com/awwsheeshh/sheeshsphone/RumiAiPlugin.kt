package com.awwsheeshh.sheeshsphone

import android.os.Handler
import android.os.Looper
import com.awwsheeshh.rumi.ai.RumiAiBridge
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/**
 * Capacitor bridge to Rumi's on-device LiteRT-LM runtime.
 *
 * This file is the proof that the `:rumi-ai` module is genuinely isolated: it
 * imports [RumiAiBridge] (plain Java) and nothing else from that module. No
 * LiteRT-LM type and no Kotlin 2.x-compiled type appears here, so :app's Kotlin
 * 1.9.22 compiler never has to read newer metadata.
 *
 * Contract with the web layer:
 *  - every method resolves with plain JSON; failures are `{ ok:false, code,
 *    error }`, never a rejected bridge call.
 *  - long-running work (a 2.59 GB download, engine init, generation, the
 *    acceptance gate) reports through events: `aiState`, `aiDownloadProgress`,
 *    `aiToken`, `aiDone`, `aiToolCall`, `aiError`, `aiAcceptance`, ...
 *  - all heavy work runs on the module's AI thread; events are marshalled to the
 *    main thread before Capacitor passes them to the WebView.
 */
@CapacitorPlugin(name = "RumiAi")
class RumiAiPlugin : Plugin() {

    private val mainHandler = Handler(Looper.getMainLooper())

    /** Last acceptance report, so the UI can re-read it without re-running. */
    private var lastReport: JSObject? = null

    /**
     * Set once the bridge is going away.
     *
     * The gate runs for minutes on its own thread and outlives the screen that
     * started it, so it can finish after `handleOnDestroy`. Posting to a dead
     * WebView is at best wasted work and at worst a crash on a callback into a
     * torn-down bridge, so every delivery is checked against this first.
     */
    @Volatile
    private var destroyed = false

    /**
     * Whether the module answers at all.
     *
     * Normally true; exists so a stripped or ABI-mismatched build degrades to
     * "unsupported" instead of throwing across the bridge.
     */
    private val moduleAvailable: Boolean by lazy {
        runCatching { RumiAiBridge.status(context) }.isSuccess
    }

    override fun load() {
        if (!moduleAvailable) return
        RumiAiBridge.setCallback(
            context,
            object : RumiAiBridge.Callback {
                override fun onEvent(event: String, payload: MutableMap<String, Any>) = forward(event, payload)
            }
        )
        RumiAiBridge.setDataProvider(context, Provider())
        RumiNudgeWorker.schedule(context)
    }

    /**
     * Deliberately does nothing.
     *
     * Backgrounding the app must not tear the engine down: a 2.59 GB model takes
     * minutes to initialize, an acceptance gate takes longer, and the operator
     * is told to enable airplane mode mid-run — which on most devices means
     * leaving the app. Closing here would abort a legitimate run every time the
     * screen went dark. Inference is CPU work on the module's own thread with no
     * UI callback, so it is safe to keep running; teardown belongs in
     * [handleOnDestroy].
     */
    override fun handleOnPause() {
        super.handleOnPause()
    }

    override fun handleOnDestroy() {
        destroyed = true
        // LiteRT-LM resources must not outlive their owner: retiring releases the
        // Conversation and then the Engine exactly once, and refuses to build
        // another one while no host is listening. The module queues that release
        // on its own AI thread — freeing a native handle from the main thread
        // while a decode is inside it kills the process, and this is reached from
        // the main thread.
        runCatching { RumiAiBridge.retire(context) }
        // A gate in flight will not be able to report through this bridge. Leave
        // the running state so a relaunch does not inherit a stuck `running`.
        runCatching { RumiAiBridge.abandonGate(context, "bridge destroyed") }
        super.handleOnDestroy()
    }

    // -------------------------------------------------------------- status

    /** State, pinned manifest, storage and ABI facts. */
    @PluginMethod
    fun getStatus(call: PluginCall) = guard(call) {
        call.resolve(ok(JSObject(jsonOf(RumiAiBridge.status(context)))))
    }

    /** Whether this device can run the pinned runtime at all. */
    @PluginMethod
    fun isSupported(call: PluginCall) {
        if (!moduleAvailable) {
            call.resolve(JSObject().put("supported", false).put("reason", "module_unavailable"))
            return
        }
        val native = runCatching { RumiAiBridge.isNativeLibraryAvailable(context) }.getOrDefault(false)
        call.resolve(
            JSObject()
                .put("supported", native)
                .put("nativeLibraryAvailable", native)
                .put("runtimeVersion", runCatching { RumiAiBridge.modelManifest(context)["runtimeVersion"] }.getOrNull())
                .put("primaryAbi", RumiAiBridge.deviceFacts()["primaryAbi"])
                .put("reason", if (native) "" else "native_library_unavailable_for_abi")
        )
    }

    // ------------------------------------------------------------ download

    /** Starts or resumes the pinned, checksum-verified model download. */
    @PluginMethod
    fun downloadModel(call: PluginCall) = guard(call) {
        RumiAiBridge.downloadModel(context)
        call.resolve(ok(JSObject().put("started", true)))
    }

    @PluginMethod
    fun cancelDownload(call: PluginCall) = guard(call) {
        RumiAiBridge.cancelDownload(context)
        call.resolve(ok(JSObject()))
    }

    /** Verifies the stored artifact against the pinned SHA-256 and byte size. */
    @PluginMethod
    fun verifyModel(call: PluginCall) = guard(call) {
        RumiAiBridge.verifyModel(context)
        call.resolve(ok(JSObject()))
    }

    /** Reads model capabilities, context limit and minimum runtime version. */
    @PluginMethod
    fun inspectModel(call: PluginCall) = guard(call) {
        RumiAiBridge.inspectModel(context)
        call.resolve(ok(JSObject()))
    }

    /** Closes the engine and deletes the downloaded model. */
    @PluginMethod
    fun deleteModel(call: PluginCall) = guard(call) {
        val deleted = RumiAiBridge.deleteModel(context)
        call.resolve(ok(JSObject().put("deleted", deleted)))
    }

    // -------------------------------------------------------------- engine

    @PluginMethod
    fun initialize(call: PluginCall) = guard(call) {
        RumiAiBridge.initialize(context, call.getInt("maxNumTokens") ?: 0, call.getInt("threadCount") ?: 0)
        call.resolve(ok(JSObject().put("started", true)))
    }

    @PluginMethod
    fun close(call: PluginCall) = guard(call) {
        RumiAiBridge.close(context)
        call.resolve(ok(JSObject()))
    }

    /** Clean conversation thread; the loaded engine stays loaded. */
    @PluginMethod
    fun resetConversation(call: PluginCall) = guard(call) {
        RumiAiBridge.resetConversation(context)
        call.resolve(ok(JSObject().put("ok", true)))
    }

    /** Read-only state snapshot from the web layer, for the model's tools. */
    @PluginMethod
    fun syncContext(call: PluginCall) = guard(call) {
        val json = call.getString("json") ?: ""
        RumiAiBridge.syncContext(context, json)
        call.resolve(ok(JSObject().put("ok", true)))
    }

    /** "cpu" (default, proven) or "gpu" (opt-in experiment with CPU fallback). */
    @PluginMethod
    fun setBackend(call: PluginCall) = guard(call) {
        val pref = call.getString("backend") ?: "cpu"
        if (pref != "cpu" && pref != "gpu") {
            call.resolve(ok(JSObject().put("ok", false).put("error", "unknown_backend")))
            return
        }
        RumiAiBridge.setBackendPreference(context, pref)
        call.resolve(ok(JSObject().put("ok", true).put("backend", pref)))
    }

    // ---------------------------------------------------------- generation

    /** Sends one user turn; tokens stream back as `aiToken` events. */
    @PluginMethod
    fun send(call: PluginCall) = guard(call) {
        val text = call.getString("text")?.trim().orEmpty()
        if (text.isEmpty()) {
            call.resolve(err("empty_prompt", "Nothing to send."))
            return@guard
        }
        RumiAiBridge.send(context, text, call.getInt("maxOutputTokens") ?: 0)
        call.resolve(ok(JSObject().put("started", true)))
    }

    @PluginMethod
    fun cancel(call: PluginCall) = guard(call) {
        RumiAiBridge.cancel(context)
        call.resolve(ok(JSObject()))
    }

    /**
     * Returns executed tool results to the model.
     *
     * Tool calls are never executed automatically (`automaticToolCalling` is
     * false in the module), so the app decides what runs.
     */
    @PluginMethod
    fun sendToolResults(call: PluginCall) = guard(call) {
        val callId = call.getString("callId") ?: "web"
        val array = call.getArray("results") ?: JSArray()
        val results = mutableListOf<Map<String, String>>()
        for (i in 0 until array.length()) {
            val item = array.optJSONObject(i) ?: continue
            results += mapOf("name" to item.optString("name"), "json" to item.optString("json"))
        }
        RumiAiBridge.sendToolResults(context, callId, results)
        call.resolve(ok(JSObject().put("started", true)))
    }

    // --------------------------------------------------------------- tools

    /** The read-only tool names the model may call. */
    @PluginMethod
    fun listTools(call: PluginCall) {
        val names = JSArray()
        RumiAiBridge.toolNames().forEach { names.put(it) }
        call.resolve(
            ok(
                JSObject()
                    .put("tools", names)
                    .put("readOnly", true)
                    .put("automaticToolCalling", false)
            )
        )
    }

    /** Executes one allow-listed read-only tool with real app data. */
    @PluginMethod
    fun executeTool(call: PluginCall) = guard(call) {
        val name = call.getString("name").orEmpty()
        val args = call.getString("arguments") ?: "{}"
        val outcome = RumiAiBridge.executeTool(context, name, args)
        call.resolve(
            ok(
                JSObject()
                    .put("name", name)
                    .put("toolOk", outcome.ok)
                    .put("json", outcome.json)
                    .put("error", outcome.error)
            )
        )
    }

    // ----------------------------------------------------- acceptance gate

    /**
     * Runs the on-device acceptance gate.
     *
     * Blocking for minutes, so it is dispatched on its own thread and the report
     * arrives as an `aiAcceptance` event; [getAcceptanceReport] re-reads it.
     *
     * `offline: true` runs the offline phase instead. The report records whether
     * the network was actually down, so a run with connectivity cannot be
     * mistaken for proof of offline operation.
     */
    @PluginMethod
    fun runAcceptanceTest(call: PluginCall) = guard(call) {
        val offline = call.getBoolean("offline") ?: false
        val skipDownload = call.getBoolean("skipDownloadIfPresent") ?: true
        if (acceptanceRunning) {
            call.resolve(err("already_running", "An acceptance test is already running."))
            return@guard
        }
        acceptanceRunning = true
        call.resolve(ok(JSObject().put("started", true).put("offline", offline)))
        Thread {
            var reported = false
            try {
                val report = RumiAiBridge.runAcceptanceTest(context, offline, skipDownload)
                reported = true
                val js = JSObject(jsonOf(report))
                js.put("formatted", RumiAiBridge.formatAcceptanceReport(report))
                lastReport = js
                // Persist: the report is the evidence for the acceptance gate and
                // is part of the backup set (see RumiAiDiagnosticsBackupModule).
                // The store recomputes `passed` from the phases, and refuses a
                // payload with no phases, so a failure can never overwrite an
                // earlier PASSED report.
                // A report that is not persisted is a report the operator has to
                // re-run after every restart, so a refusal is logged, not
                // swallowed: save() returns false when the payload has no phases.
                val persisted = runCatching { RumiAiReportStore.save(context, org.json.JSONObject(jsonOf(report))) }
                    .onFailure { android.util.Log.w(TAG, "could not persist the acceptance report: ${it.message}") }
                    .getOrDefault(false)
                if (!persisted) {
                    android.util.Log.w(TAG, "the acceptance report was not persisted; the store refused the payload")
                    js.put("persisted", false)
                } else {
                    js.put("persisted", true)
                }
                mainHandler.post { if (!destroyed) runCatching { notifyListeners("aiAcceptance", js) } }
            } catch (t: Throwable) {
                // The gate produced no report at all. `lastReport` is left alone
                // on purpose: an error object stored there would mask a report
                // that did persist on an earlier run.
                android.util.Log.e(TAG, "acceptance gate failed: ${t.javaClass.simpleName}: ${t.message}")
                val js = errObj(t)
                mainHandler.post { if (!destroyed) runCatching { notifyListeners("aiAcceptance", js) } }
            } finally {
                // Always release the lock, including on error and on the way out
                // of a cancellation — a stuck lock is what made a second tap
                // answer `already_running` with no visible reason.
                acceptanceRunning = false
                if (!reported) {
                    runCatching { RumiAiBridge.abandonGate(context, "gate ended without a report") }
                }
            }
        }.apply {
            name = "rumi-ai-acceptance"
            isDaemon = true
        }.start()
    }

    /**
     * The most recent acceptance report on this install.
     *
     * Falls back to the persisted copy, so a report from before a process
     * restart — or one restored from a backup — is still readable. A restored
     * report is flagged, and the UI refuses to present it as this device's
     * verification.
     */
    @PluginMethod
    fun getAcceptanceReport(call: PluginCall) {
        // Only a real report is served from memory. Anything else — including an
        // error object left by a failed run — falls through to the persisted
        // copy, so one bad run cannot hide the PASSED report underneath it.
        lastReport?.takeIf { it.has("phases") }?.let { call.resolve(it); return }
        val stored = runCatching { RumiAiReportStore.load(context) }.getOrNull()
        if (stored == null) {
            call.resolve(err("no_report", "No acceptance test has run yet on this install."))
            return
        }
        val js = JSObject(stored.toString())
        if (!js.has("formatted")) {
            // A report restored from a backup has no rendered text; the screen
            // offers "Copy report" against whatever this returns.
            runCatching { js.put("formatted", RumiAiBridge.formatAcceptanceReport(jsonToMap(stored))) }
        }
        lastReport = js
        call.resolve(js)
    }

    /** Plain map view of a stored report, for the module's formatter. */
    private fun jsonToMap(json: org.json.JSONObject): Map<String, Any> {
        val map = LinkedHashMap<String, Any>()
        val keys = json.keys()
        while (keys.hasNext()) {
            val key = keys.next()
            json.opt(key)?.let { value ->
                if (value != org.json.JSONObject.NULL) plainOf(value)?.let { map[key] = it }
            }
        }
        return map
    }

    /**
     * Converts one JSON value into the plain Kotlin types the module's formatter
     * reads. Positions are preserved in arrays: dropping a null entry would
     * misalign a phase list against its metrics.
     */
    private fun plainOf(value: Any?): Any? = when (value) {
        null, org.json.JSONObject.NULL -> null
        is org.json.JSONObject -> jsonToMap(value)
        is org.json.JSONArray -> (0 until value.length()).map { plainOf(value.opt(it)) }
        else -> value
    }

    /**
     * One gate at a time.
     *
     * Released in the gate thread's `finally`, so an error, a cancellation or a
     * thrown exception cannot leave the button permanently refused. It is
     * process memory, not persisted: a crash clears it, which is the right
     * behaviour, because nothing is running any more.
     */
    @Volatile
    private var acceptanceRunning = false

    // ------------------------------------------------------------- events

    private fun forward(event: String, payload: Map<String, Any>) {
        val js = JSObject(jsonOf(payload))
        val name = when (event) {
            RumiAiBridge.EVENT_STATE -> "aiState"
            RumiAiBridge.EVENT_DOWNLOAD_PROGRESS -> "aiDownloadProgress"
            RumiAiBridge.EVENT_VERIFY -> "aiVerify"
            RumiAiBridge.EVENT_MODEL_INFO -> "aiModelInfo"
            RumiAiBridge.EVENT_INITIALIZED -> "aiInitialized"
            RumiAiBridge.EVENT_FIRST_TOKEN -> "aiFirstToken"
            RumiAiBridge.EVENT_TOKEN -> "aiToken"
            RumiAiBridge.EVENT_THOUGHT -> "aiThought"
            RumiAiBridge.EVENT_TOOL_CALL -> "aiToolCall"
            RumiAiBridge.EVENT_DONE -> "aiDone"
            RumiAiBridge.EVENT_CANCELLED -> "aiCancelled"
            RumiAiBridge.EVENT_ERROR -> "aiError"
            RumiAiBridge.EVENT_CLOSED -> "aiClosed"
            RumiAiBridge.EVENT_CONVERSATION_RESET -> "aiConversationReset"
            RumiAiBridge.EVENT_ACCEPTANCE -> "aiAcceptance"
            RumiAiBridge.EVENT_GATE_PROGRESS -> "aiGateProgress"
            else -> "ai$event"
        }
        // Capacitor's notifyListeners belongs on the main thread; the module
        // calls back from its AI thread.
        mainHandler.post { if (!destroyed) runCatching { notifyListeners(name, js) } }
    }

    // ------------------------------------------------------------ helpers

    private inline fun guard(call: PluginCall, block: () -> Unit) {
        if (!moduleAvailable) {
            call.resolve(err("module_unavailable", "The local AI module is not available in this build."))
            return
        }
        try {
            block()
        } catch (t: Throwable) {
            call.resolve(errObj(t))
        }
    }

    private fun ok(obj: JSObject): JSObject = obj.put("ok", true)

    private fun err(code: String, message: String): JSObject =
        JSObject().put("ok", false).put("code", code).put("error", message)

    private fun errObj(t: Throwable): JSObject =
        err(t.javaClass.simpleName, t.message ?: "local AI call failed")

    private fun jsonOf(map: Map<String, Any?>): String = org.json.JSONObject(map).toString()

    /** Read-only app data the model's tools may return. */
    private inner class Provider : RumiAiBridge.DataProvider {

        /**
         * The web layer pushes a read-only snapshot (open tasks, habits, goals,
         * public memories, study totals) whenever it changes; the tools read it
         * here. Absent snapshot means absent data - the tools say so rather than
         * inventing an empty day.
         */
        private fun snap(): org.json.JSONObject = runCatching {
            org.json.JSONObject(RumiAiBridge.contextSnapshot(context) ?: "{}")
        }.getOrDefault(org.json.JSONObject())

        @Suppress("UNCHECKED_CAST")
        private fun listOfMaps(key: String): List<Map<String, Any?>> {
            val arr = snap().optJSONArray(key) ?: return emptyList()
            return (0 until arr.length()).mapNotNull { i ->
                val o = arr.optJSONObject(i) ?: return@mapNotNull null
                val m = linkedMapOf<String, Any?>()
                for (k in o.keys()) m[k] = o.opt(k)
                m
            }.take(60)
        }

        override fun openTasks(): List<Map<String, Any?>> = listOfMaps("openTasks")
        override fun goals(): List<Map<String, Any?>> = listOfMaps("goals")
        override fun habits(): List<Map<String, Any?>> = listOfMaps("habits")
        override fun publicMemories(): List<Map<String, Any?>> = listOfMaps("memories")

        @Suppress("UNCHECKED_CAST")
        override fun studyToday(): Map<String, Any?> {
            val o = snap().optJSONObject("study") ?: return emptyMap()
            val m = linkedMapOf<String, Any?>()
            for (k in o.keys()) m[k] = o.opt(k)
            return m
        }

        override fun currentDateTime(): MutableMap<String, String> {
            val now = Date()
            val tz = TimeZone.getDefault()
            val iso = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", Locale.US).apply { timeZone = tz }
            val human = SimpleDateFormat("EEEE, d MMMM yyyy 'at' h:mm a", Locale.US).apply { timeZone = tz }
            return linkedMapOf(
                "iso" to iso.format(now),
                "human" to human.format(now),
                "timeZone" to tz.id,
                "dayOfWeek" to SimpleDateFormat("EEEE", Locale.US).format(now)
            )
        }

        /**
         * Daily check-in state.
         *
         * The conversation itself lives in the web layer's localStorage, which
         * native code cannot read. Only the native reminder scheduler's own
         * preferences are reported, and the payload says so — inventing keys to
         * look more complete would be worse than being explicit.
         */
        override fun dailyCheckInState(): MutableMap<String, Any> {
            val map = linkedMapOf<String, Any>()
            map["source"] = "native_scheduler"
            map["note"] = "Conversation history lives in the web layer; this is the native scheduler's state."
            map["today"] = today()
            runCatching {
                val prefs = context.getSharedPreferences(DAILY_WORK_PREFS, android.content.Context.MODE_PRIVATE)
                map["pendingReportCount"] = prefs.getInt("pending_count", 0)
                map["lastRunMillis"] = prefs.getLong("last_run_at", 0L)
            }.onFailure { map["error"] = it.message ?: "unavailable" }
            return map
        }

        override fun reminders(): MutableList<MutableMap<String, Any>> {
            val list = mutableListOf<MutableMap<String, Any>>()
            runCatching {
                val prefs = context.getSharedPreferences(DAILY_WORK_PREFS, android.content.Context.MODE_PRIVATE)
                val raw = prefs.getString("scheduled", "") ?: ""
                if (raw.isNotBlank()) {
                    val arr = org.json.JSONArray(raw)
                    for (i in 0 until arr.length()) {
                        val o = arr.optJSONObject(i) ?: continue
                        list += linkedMapOf(
                            "title" to o.optString("title"),
                            "when" to o.optString("at"),
                            "enabled" to o.optBoolean("enabled", true)
                        )
                    }
                }
            }
            return list
        }

        override fun focusStatus(): MutableMap<String, Any> = linkedMapOf(
            "studyMode" to runCatching { RumiPrefs.isStudyMode(context) }.getOrDefault(false),
            "manualStudyMode" to runCatching { RumiPrefs.isManualStudyMode(context) }.getOrDefault(false)
        )

        override fun companionStatus(): MutableMap<String, Any> = linkedMapOf(
            "enabled" to runCatching { RumiPrefs.isEnabled(context) }.getOrDefault(false),
            "hidden" to runCatching { RumiPrefs.isHidden(context) }.getOrDefault(false),
            "sleeping" to runCatching { RumiPrefs.isSleeping(context) }.getOrDefault(false),
            "mood" to runCatching { RumiPrefs.getMood(context) }.getOrDefault(""),
            "overlayRunning" to runCatching { RumiFloatingService.isRunning }.getOrDefault(false)
        )

        override fun deviceInfo(): MutableMap<String, Any> {
            val map = linkedMapOf<String, Any>()
            runCatching { RumiAiBridge.deviceFacts().forEach { (k, v) -> map[k] = v } }
            runCatching {
                val rt = Runtime.getRuntime()
                map["jvmMaxMemoryBytes"] = rt.maxMemory()
                map["jvmTotalMemoryBytes"] = rt.totalMemory()
                map["jvmFreeMemoryBytes"] = rt.freeMemory()
                map["processors"] = rt.availableProcessors()
            }
            return map
        }

        private fun today(): String = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())
    }

    companion object {
        private const val TAG = "RumiAiPlugin"

        /** Owned by RumiReminderScheduler; read-only here. */
        private const val DAILY_WORK_PREFS = "rumi_daily_work_v1"
    }
}
