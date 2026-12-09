package com.awwsheeshh.sheeshsphone.rumi2

import android.content.Context
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.util.Calendar
import java.util.UUID
import java.util.concurrent.TimeUnit

/**
 * Lightweight background proactive scheduler for Rumi 2.0.
 *
 * Runs via WorkManager without loading the AI model, respecting quiet hours and cooldowns.
 */
class Rumi2ProactiveWorker(
    appContext: Context,
    params: WorkerParameters
) : Worker(appContext, params) {

    companion object {
        private const val WORK_NAME = "rumi2_proactive_periodic_v1"

        fun ensureScheduled(context: Context) {
            val req = PeriodicWorkRequestBuilder<Rumi2ProactiveWorker>(15, TimeUnit.MINUTES).build()
            WorkManager.getInstance(context.applicationContext)
                .enqueueUniquePeriodicWork(WORK_NAME, ExistingPeriodicWorkPolicy.KEEP, req)
        }

        fun isWithinQuietHours(hour: Int, minute: Int, startHm: String, endHm: String): Boolean {
            val cur = hour * 60 + minute
            val start = parseHm(startHm, 22 * 60 + 30)
            val end = parseHm(endHm, 7 * 60)
            return if (start <= end) cur in start until end else (cur >= start || cur < end)
        }

        private fun parseHm(hm: String, fallback: Int): Int {
            val parts = hm.split(":")
            if (parts.size != 2) return fallback
            val h = parts[0].toIntOrNull() ?: return fallback
            val m = parts[1].toIntOrNull() ?: return fallback
            return (h.coerceIn(0, 23) * 60) + m.coerceIn(0, 59)
        }
    }

    override fun doWork(): Result {
        val db = Rumi2Database.getInstance(applicationContext)
        if (db.getSetting("proactive_enabled", "true") != "true") return Result.success()

        val cal = Calendar.getInstance()
        val quietStart = db.getSetting("quiet_start", "22:30")
        val quietEnd = db.getSetting("quiet_end", "07:00")
        if (isWithinQuietHours(cal.get(Calendar.HOUR_OF_DAY), cal.get(Calendar.MINUTE), quietStart, quietEnd)) {
            return Result.success()
        }

        val lastNudgeMs = db.getSetting("last_nudge_ms", "0").toLongOrNull() ?: 0L
        val cooldownMin = db.getSetting("nudge_cooldown_min", "45").toLongOrNull() ?: 45L
        val now = System.currentTimeMillis()
        if (now - lastNudgeMs < cooldownMin * 60_000L) return Result.success()

        // Check for any upcoming alarm/reminder within the next 15 minutes
        val alarms = db.listAlarms()
        for (i in 0 until alarms.length()) {
            val a = alarms.optJSONObject(i) ?: continue
            if (!a.optBoolean("enabled", true)) continue
            val t = a.optLong("triggerAt", 0L)
            if (t in now..(now + 15 * 60_000L)) {
                val msg = "Upcoming ${a.optString("kind", "reminder")}: ${a.optString("label", "Rumi")}"
                db.setSetting("last_nudge_ms", now.toString())
                db.logNudge(UUID.randomUUID().toString(), "upcoming_alarm", msg, "Within 15m window")
                Rumi2BubbleService.postNudgeIfRunning(applicationContext, msg, "nudge", a.optString("id"))
                break
            }
        }
        return Result.success()
    }
}
