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
    }

    override fun handleOnDestroy() {
        // LiteRT-LM resources must not outlive their owner: closing releases the
        // Conversation and then the Engine, exactly once.
        runCatching { RumiAiBridge.close(context) }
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
            try {
                val report = RumiAiBridge.runAcceptanceTest(context, offline, skipDownload)
                val js = JSObject(jsonOf(report))
                js.put("formatted", RumiAiBridge.formatAcceptanceReport(report))
                lastReport = js
                // Persist: the report is the evidence for the acceptance gate and
                // is part of the backup set (see RumiAiDiagnosticsBackupModule).
                // The store recomputes `passed` from the phases.
                runCatching { RumiAiReportStore.save(context, org.json.JSONObject(jsonOf(report))) }
                mainHandler.post { runCatching { notifyListeners("aiAcceptance", js) } }
            } catch (t: Throwable) {
                val js = errObj(t)
                lastReport = js
                mainHandler.post { runCatching { notifyListeners("aiAcceptance", js) } }
            } finally {
                acceptanceRunning = false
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
        lastReport?.let { call.resolve(it); return }
        val stored = runCatching { RumiAiReportStore.load(context) }.getOrNull()
        if (stored == null) {
            call.resolve(err("no_report", "No acceptance test has run yet on this install."))
            return
        }
        val js = JSObject(stored.toString())
        lastReport = js
        call.resolve(js)
    }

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
            RumiAiBridge.EVENT_ACCEPTANCE -> "aiAcceptance"
            else -> "ai$event"
        }
        // Capacitor's notifyListeners belongs on the main thread; the module
        // calls back from its AI thread.
        mainHandler.post { runCatching { notifyListeners(name, js) } }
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
        /** Owned by RumiReminderScheduler; read-only here. */
        private const val DAILY_WORK_PREFS = "rumi_daily_work_v1"
    }
}
