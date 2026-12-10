package com.awwsheeshh.rumi2.ai

import android.app.ActivityManager
import android.content.Context
import android.os.BatteryManager
import android.os.Build
import android.os.PowerManager
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

/**
 * Singleton lifecycle owner and event dispatcher for Rumi 2.0's on-device AI runtime.
 * Exposed to :app exclusively through [Rumi2Bridge].
 */
class Rumi2Controller private constructor(context: Context) {
    interface EventSink {
        fun onEvent(eventName: String, payloadJson: String)
    }

    companion object {
        @Volatile private var instance: Rumi2Controller? = null
        private const val PREFS_NAME = "rumi2_ai_prefs_v1"
        private const val KEY_PROFILE_ID = "selected_profile_id"
        private const val KEY_BACKEND = "selected_backend"

        @JvmStatic
        fun getInstance(context: Context): Rumi2Controller =
            instance ?: synchronized(this) {
                instance ?: Rumi2Controller(context.applicationContext).also { instance = it }
            }
    }

    private val appContext = context.applicationContext
    private val prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    private val store = Rumi2ModelStore(appContext)
    private val runtime = LiteRtLmRumi2Runtime()
    private val downloadExec = Executors.newSingleThreadExecutor { r ->
        Thread(r, "rumi2-download").apply { isDaemon = true }
    }
    private val downloadCancelled = AtomicBoolean(false)
    private val downloading = AtomicBoolean(false)
    private val sinkRef = AtomicReference<EventSink?>(null)

    fun setEventSink(sink: EventSink?) {
        sinkRef.set(sink)
    }

    private fun emit(event: String, payload: JSONObject) {
        sinkRef.get()?.onEvent(event, payload.toString())
    }

    fun selectedProfile(): Rumi2ModelProfile =
        Rumi2ModelCatalog.find(prefs.getString(KEY_PROFILE_ID, Rumi2ModelCatalog.DEFAULT_PROFILE_ID))

    fun setSelectedProfile(profileId: String): JSONObject {
        val profile = Rumi2ModelCatalog.find(profileId)
        if (runtime.isInitialized()) runtime.unloadModel()
        prefs.edit().putString(KEY_PROFILE_ID, profile.id).apply()
        return statusJson()
    }

    fun backendPreference(): Rumi2BackendPref =
        Rumi2BackendPref.fromWire(prefs.getString(KEY_BACKEND, Rumi2BackendPref.CPU.wireValue))

    fun setBackendPreference(prefWire: String): JSONObject {
        val pref = Rumi2BackendPref.fromWire(prefWire)
        prefs.edit().putString(KEY_BACKEND, pref.wireValue).apply()
        if (runtime.isInitialized()) runtime.unloadModel()
        return statusJson()
    }

    fun statusJson(): JSONObject {
        val profile = selectedProfile()
        val am = appContext.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
        val memInfo = ActivityManager.MemoryInfo()
        am?.getMemoryInfo(memInfo)
        val totalRamMb = memInfo.totalMem / (1024L * 1024L)
        val availRamMb = memInfo.availMem / (1024L * 1024L)
        val freeStorageMb = store.freeStorageMb()
        val abis = Build.SUPPORTED_ABIS.toList()
        val feasibility = Rumi2ModelCatalog.evaluateFeasibility(
            profile = profile,
            totalRamMb = totalRamMb,
            availableRamMb = availRamMb,
            freeStorageMb = freeStorageMb,
            abis = abis
        )
        return JSONObject()
            .put("runtimeLibrary", Rumi2ModelCatalog.RUNTIME_LIBRARY)
            .put("runtimeName", runtime.runtimeName)
            .put("selectedProfile", profile.toJson())
            .put("catalog", Rumi2ModelCatalog.toJsonArray())
            .put("installed", store.isInstalled(profile))
            .put("installedProfileIds", JSONArray(Rumi2ModelCatalog.PROFILES.filter { store.isInstalled(it) }.map { it.id }))
            .put("downloading", downloading.get())
            .put("loaded", runtime.isInitialized())
            .put("busy", runtime.isBusy())
            .put("backendPref", backendPreference().wireValue)
            .put("activeBackend", runtime.activeBackend())
            .put("backendNote", runtime.backendNote())
            .put("feasibility", feasibility)
            .put("device", JSONObject()
                .put("model", Build.MODEL)
                .put("manufacturer", Build.MANUFACTURER)
                .put("sdkInt", Build.VERSION.SDK_INT)
                .put("abis", JSONArray(abis))
                .put("totalRamMb", totalRamMb)
                .put("availableRamMb", availRamMb)
                .put("freeStorageMb", freeStorageMb)
            )
    }

    fun startDownload(): JSONObject {
        if (!downloading.compareAndSet(false, true)) {
            return JSONObject().put("started", false).put("reason", "already_downloading")
        }
        downloadCancelled.set(false)
        val profile = selectedProfile()
        downloadExec.execute {
            try {
                emit("rumi2AiDownload", JSONObject().put("state", "started").put("profileId", profile.id))
                val res = store.download(profile, downloadCancelled) { done, total ->
                    val pct = if (total > 0L) ((done * 100L) / total).toInt().coerceIn(0, 100) else 0
                    emit("rumi2AiDownload", JSONObject()
                        .put("state", "progress")
                        .put("profileId", profile.id)
                        .put("downloadedBytes", done)
                        .put("totalBytes", total)
                        .put("percent", pct))
                }
                res.onSuccess {
                    emit("rumi2AiDownload", JSONObject().put("state", "completed").put("profileId", profile.id))
                }.onFailure { err ->
                    emit("rumi2AiDownload", JSONObject().put("state", "failed").put("profileId", profile.id).put("error", err.message ?: "Download failed"))
                }
            } finally {
                downloading.set(false)
            }
        }
        return JSONObject().put("started", true).put("profileId", profile.id)
    }

    fun cancelDownload(): JSONObject {
        downloadCancelled.set(true)
        return JSONObject().put("cancelled", true)
    }

    fun deleteModel(profileId: String?): JSONObject {
        val profile = Rumi2ModelCatalog.find(profileId ?: selectedProfile().id)
        if (runtime.isInitialized()) runtime.unloadModel()
        val deleted = store.deleteModel(profile)
        return JSONObject().put("deleted", deleted).put("profileId", profile.id)
    }

    fun ensureLoaded(systemInstruction: String): JSONObject {
        if (runtime.isInitialized()) {
            return JSONObject().put("loaded", true).put("backend", runtime.activeBackend()).put("alreadyLoaded", true)
        }
        val profile = selectedProfile()
        if (!store.isInstalled(profile)) {
            return JSONObject().put("loaded", false).put("error", "model_not_installed")
        }
        val integrity = store.verifyIntegrity(store.modelFile(profile), profile)
        if (integrity.isFailure) {
            return JSONObject().put("loaded", false).put("error", integrity.exceptionOrNull()?.message ?: "integrity_failed")
        }
        val cfg = Rumi2RuntimeConfig(
            modelPath = store.modelFile(profile).absolutePath,
            profileId = profile.id,
            systemInstruction = systemInstruction,
            backendPref = backendPreference()
        )
        val res = runtime.initialize(cfg)
        return res.fold(
            onSuccess = { m ->
                emit("rumi2AiState", JSONObject().put("loaded", true).put("backend", m.backend).put("initTimeMs", m.initTimeMs))
                JSONObject().put("loaded", true).put("metrics", m.toJson())
            },
            onFailure = { err ->
                JSONObject().put("loaded", false).put("error", err.message ?: "init_failed")
            }
        )
    }

    fun unload(): JSONObject {
        runtime.unloadModel()
        emit("rumi2AiState", JSONObject().put("loaded", false))
        return JSONObject().put("unloaded", true)
    }

    fun generate(turnId: String, prompt: String, systemInstruction: String): JSONObject {
        if (!runtime.isInitialized()) {
            val loaded = ensureLoaded(systemInstruction)
            if (!loaded.optBoolean("loaded", false)) {
                return JSONObject().put("started", false).put("error", loaded.optString("error", "not_loaded"))
            }
        }
        runtime.generate(prompt, object : Rumi2StreamListener {
            override fun onToken(token: String) {
                emit("rumi2AiToken", JSONObject().put("turnId", turnId).put("token", token))
            }

            override fun onDone(fullText: String, metrics: Rumi2RuntimeMetrics) {
                emit("rumi2AiDone", JSONObject()
                    .put("turnId", turnId)
                    .put("text", fullText)
                    .put("metrics", metrics.toJson()))
            }

            override fun onCancelled(partialText: String) {
                emit("rumi2AiCancelled", JSONObject().put("turnId", turnId).put("partialText", partialText))
            }

            override fun onError(code: String, message: String) {
                emit("rumi2AiError", JSONObject().put("turnId", turnId).put("code", code).put("message", message))
            }
        })
        return JSONObject().put("started", true).put("turnId", turnId)
    }

    fun resetConversation(systemInstruction: String): JSONObject {
        val ok = runtime.resetConversation(systemInstruction)
        return JSONObject().put("reset", ok)
    }


    fun runBenchmark(): JSONObject {
        val profile = selectedProfile()
        if (!store.isInstalled(profile)) {
            return JSONObject().put("ok", false).put("error", "model_not_installed")
        }
        val integrity = store.verifyIntegrity(store.modelFile(profile), profile)
        if (integrity.isFailure) {
            return JSONObject().put("ok", false).put("error", integrity.exceptionOrNull()?.message ?: "integrity_failed")
        }
        val coldStart = !runtime.isInitialized()
        val bm = appContext.getSystemService(Context.BATTERY_SERVICE) as? BatteryManager
        val batBefore = bm?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY) ?: -1
        val pm = appContext.getSystemService(Context.POWER_SERVICE) as? PowerManager
        val thermalBefore = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) pm?.currentThermalStatus ?: -1 else -1

        val loadRes = ensureLoaded("You are Rumi 2.0. Reply in one concise sentence.")
        if (!loadRes.optBoolean("loaded", false)) {
            return JSONObject().put("ok", false).put("error", loadRes.optString("error", "load_failed"))
        }
        val initMs = loadRes.optJSONObject("metrics")?.optLong("initTimeMs", 0L) ?: 0L

        val latch = java.util.concurrent.CountDownLatch(1)
        var doneMetrics: Rumi2RuntimeMetrics? = null
        var errorMsg = ""
        var outputChars = 0
        runtime.generate("Summarize why offline privacy matters in one sentence.", object : Rumi2StreamListener {
            override fun onToken(token: String) {}
            override fun onDone(fullText: String, metrics: Rumi2RuntimeMetrics) {
                outputChars = fullText.length
                doneMetrics = metrics
                latch.countDown()
            }
            override fun onCancelled(partialText: String) {
                errorMsg = "cancelled"
                latch.countDown()
            }
            override fun onError(code: String, message: String) {
                errorMsg = "$code: $message"
                latch.countDown()
            }
        })
        latch.await(90, java.util.concurrent.TimeUnit.SECONDS)

        val batAfter = bm?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY) ?: -1
        val thermalAfter = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) pm?.currentThermalStatus ?: -1 else -1
        if (errorMsg.isNotEmpty() || doneMetrics == null) {
            return JSONObject().put("ok", false).put("error", errorMsg.ifEmpty { "benchmark_timeout" })
        }
        return JSONObject()
            .put("ok", true)
            .put("profileId", profile.id)
            .put("coldStart", coldStart)
            .put("initTimeMs", initMs)
            .put("outputChars", outputChars)
            .put("metrics", doneMetrics!!.toJson())
            .put("batteryBeforePct", batBefore)
            .put("batteryAfterPct", batAfter)
            .put("thermalBefore", thermalBefore)
            .put("thermalAfter", thermalAfter)
    }

    fun cancelGeneration(): JSONObject {
        val ok = runtime.cancelGeneration()
        return JSONObject().put("cancelled", ok)
    }
}
