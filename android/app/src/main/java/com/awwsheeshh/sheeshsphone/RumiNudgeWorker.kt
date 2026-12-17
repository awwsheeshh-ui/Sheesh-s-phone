package com.awwsheeshh.sheeshsphone

import android.app.usage.UsageStatsManager
import android.content.Context
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import org.json.JSONArray
import org.json.JSONObject
import java.util.Calendar
import java.util.concurrent.TimeUnit

/**
 * Native catch-up for proactive nudges when the WebView is not alive.
 *
 * The web layer evaluates nudges while it runs; OEM battery managers routinely
 * kill WebViews, and a nudge policy that only lives there silently stops on
 * exactly the phones that need it. This worker takes one usage sample per run
 * (every 15 minutes, the minimum WorkManager period), keeps a short rolling
 * sample list in prefs, and evaluates [RumiNudgePolicy] - the same rules, same
 * defaults, same honesty - delivering through the existing bubble path.
 *
 * It never loads the AI model: a nudge is policy plus usage statistics, not
 * inference, so keeping the model out of the background is free here.
 */
class RumiNudgeWorker(context: Context, params: WorkerParameters) : Worker(context, params) {

    override fun doWork(): Result {
        val app = applicationContext
        val prefs = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val snapshot = contextSnapshot(app)?.optJSONObject("policy") ?: return Result.success()
        val settings = parseSettings(snapshot)
        if (!settings.enabled) return Result.success()

        val now = System.currentTimeMillis()
        val offsetHours = Calendar.getInstance().timeZone.getOffset(now) / 3600000

        val usage = sampleUsage(app, now, settings.sampleWindowMin)
            ?: return Result.success() // no usage access: stay silent, like the web layer
        val samples = readSamples(prefs) + usage
        val trimmed = samples.takeLast(MAX_SAMPLES)
        prefs.edit().putString(KEY_SAMPLES, JSONArray().apply {
            trimmed.forEach { s ->
                put(JSONObject().put("at", s.at).put("packages", JSONArray().apply {
                    s.packages.forEach { p -> put(JSONObject().put("pkg", p.pkg).put("ms", p.ms)) }
                }))
            }
        }.toString()).apply()

        val state = RumiNudgePolicy.State(
            lastNudgeAt = prefs.getLong(KEY_LAST_NUDGE, 0L),
            sentDate = prefs.getString(KEY_SENT_DATE, "").orEmpty(),
            sentCount = prefs.getInt(KEY_SENT_COUNT, 0)
        )
        val studyActive = snapshot.optJSONObject("study")?.optBoolean("focusActive", false) == true
        val decision = RumiNudgePolicy.evaluate(
            now = now,
            settings = settings,
            state = state,
            samples = trimmed,
            studySessionActive = studyActive,
            usageAvailable = true,
            offsetHours = offsetHours
        )
        if (!decision.send) return Result.success()

        val actions = JSONArray().apply {
            put(JSONObject().put("id", "start_study").put("label", "Start study"))
            put(JSONObject().put("id", "dismiss").put("label", "Dismiss"))
            put(JSONObject().put("id", "pause_nudges").put("label", "Pause"))
        }
        RumiReminderScheduler.deliverNudge(app, decision.text, actions.toString())

        val day = dayKey(now, offsetHours)
        val count = if (state.sentDate == day) state.sentCount else 0
        prefs.edit()
            .putLong(KEY_LAST_NUDGE, now)
            .putString(KEY_SENT_DATE, day)
            .putInt(KEY_SENT_COUNT, count + 1)
            .apply()
        return Result.success()
    }

    /**
     * The read-only snapshot the web layer leaves behind, or null.
     *
     * The nudge rules and their settings live in the app, not in any model, so
     * this worker reads the same preferences key it always did. An absent
     * snapshot means the phone has not opted into proactivity yet: stay silent
     * rather than guess.
     */
    private fun contextSnapshot(app: Context): JSONObject? {
        val raw = runCatching {
            app.getSharedPreferences("rumi_ai_context", Context.MODE_PRIVATE).getString("snapshot", null)
        }.getOrNull() ?: return null
        return runCatching { JSONObject(raw) }.getOrNull()
    }

    private fun dayKey(at: Long, offsetHours: Int): String {
        val cal = Calendar.getInstance().apply { timeInMillis = at + offsetHours * 3600000L }
        return String.format("%04d-%02d-%02d", cal.get(Calendar.YEAR), cal.get(Calendar.MONTH) + 1, cal.get(Calendar.DAY_OF_MONTH))
    }

    private fun readSamples(prefs: android.content.SharedPreferences): List<RumiNudgePolicy.Sample> {
        val arr = runCatching { JSONArray(prefs.getString(KEY_SAMPLES, null) ?: return emptyList()) }.getOrNull() ?: return emptyList()
        return (0 until arr.length()).mapNotNull { i ->
            val o = arr.optJSONObject(i) ?: return@mapNotNull null
            val pkgs = o.optJSONArray("packages") ?: return@mapNotNull null
            RumiNudgePolicy.Sample(
                at = o.optLong("at"),
                packages = (0 until pkgs.length()).mapNotNull { j ->
                    val p = pkgs.optJSONObject(j) ?: return@mapNotNull null
                    RumiNudgePolicy.PkgUse(p.optString("pkg"), p.optLong("ms"))
                }
            )
        }
    }

    /** One sample for the last windowMinutes, or null when Usage Access is denied. */
    private fun sampleUsage(app: Context, now: Long, windowMinutes: Int): List<RumiNudgePolicy.Sample>? {
        val usm = app.getSystemService(Context.USAGE_STATS_SERVICE) as? UsageStatsManager ?: return null
        if (!RumiAppActivityMonitor.hasUsageAccess(app)) return null
        val from = now - windowMinutes * 60000L
        val stats = runCatching { usm.queryUsageStats(UsageStatsManager.INTERVAL_BEST, from, now) }.getOrNull()
            ?: return emptyList()
        val pkgs = stats
            .filter { it.totalTimeInForeground > 0 && it.packageName != app.packageName }
            .sortedByDescending { it.totalTimeInForeground }
            .take(12)
            .map { RumiNudgePolicy.PkgUse(it.packageName, it.totalTimeInForeground) }
        return listOf(RumiNudgePolicy.Sample(now, pkgs))
    }

    private fun parseSettings(o: JSONObject): RumiNudgePolicy.Settings {
        val quiet = o.optJSONObject("quiet")
        val windows = mutableListOf<RumiNudgePolicy.Window>()
        o.optJSONArray("studyWindows")?.let { arr ->
            for (i in 0 until arr.length()) {
                val w = arr.optJSONObject(i) ?: continue
                val days = mutableListOf<Int>()
                w.optJSONArray("days")?.let { d -> for (j in 0 until d.length()) days.add(d.optInt(j)) }
                windows += RumiNudgePolicy.Window(days, hourOf(w.optString("start")), hourOf(w.optString("end")))
            }
        }
        val labels = mutableMapOf<String, RumiNudgePolicy.Label>()
        o.optJSONObject("labels")?.let { l ->
            for (key in l.keys()) {
                val e = l.optJSONObject(key) ?: continue
                labels[key] = RumiNudgePolicy.Label(e.optString("label"), e.optString("name", key))
            }
        }
        return RumiNudgePolicy.Settings(
            enabled = o.optBoolean("enabled", false),
            pausedUntil = o.optLong("pausedUntil", 0L),
            quietEnabled = quiet?.optBoolean("enabled", true) ?: true,
            quietStart = quiet?.optInt("start", 22) ?: 22,
            quietEnd = quiet?.optInt("end", 7) ?: 7,
            cooldownMin = o.optInt("cooldownMin", 45),
            dailyLimit = o.optInt("dailyLimit", 3),
            thresholdMin = o.optInt("thresholdMin", 10),
            minSamples = o.optInt("minSamples", 2),
            sampleWindowMin = o.optInt("sampleWindowMin", 15),
            studyWindows = windows,
            labels = labels
        )
    }

    private fun hourOf(hm: String): Int = hm.substringBefore(':').toIntOrNull() ?: 0

    companion object {
        private const val PREFS = "rumi_nudge_native"
        private const val KEY_SAMPLES = "samples"
        private const val KEY_LAST_NUDGE = "lastNudgeAt"
        private const val KEY_SENT_DATE = "sentDate"
        private const val KEY_SENT_COUNT = "sentCount"
        private const val MAX_SAMPLES = 8
        private const val WORK_NAME = "rumi_nudge_catchup"

        /** Idempotent: one periodic chain, never stacked. */
        fun schedule(context: Context) {
            val req = PeriodicWorkRequestBuilder<RumiNudgeWorker>(15, TimeUnit.MINUTES).build()
            WorkManager.getInstance(context).enqueueUniquePeriodicWork(
                WORK_NAME, ExistingPeriodicWorkPolicy.KEEP, req
            )
        }
    }
}
