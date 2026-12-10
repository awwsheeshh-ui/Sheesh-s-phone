package com.awwsheeshh.sheeshsphone.rumi2

import android.content.Context
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters

/** Cancels the retired Gemini-only periodic nudge worker on upgraded installs. */
class Rumi2ProactiveWorker(appContext: Context, params: WorkerParameters) : Worker(appContext, params) {
    companion object {
        private const val WORK_NAME = "rumi2_proactive_periodic_v1"
        fun cancelScheduled(context: Context) { WorkManager.getInstance(context.applicationContext).cancelUniqueWork(WORK_NAME) }
        fun isWithinQuietHours(hour: Int, minute: Int, startHm: String, endHm: String): Boolean {
            val cur = hour * 60 + minute
            fun parse(value: String, fallback: Int): Int {
                val parts = value.split(":")
                if (parts.size != 2) return fallback
                val h = parts[0].toIntOrNull() ?: return fallback
                val m = parts[1].toIntOrNull() ?: return fallback
                return h.coerceIn(0, 23) * 60 + m.coerceIn(0, 59)
            }
            val start = parse(startHm, 22 * 60 + 30)
            val end = parse(endHm, 7 * 60)
            return if (start <= end) cur in start until end else cur >= start || cur < end
        }
    }
    override fun doWork(): Result = Result.success()
}
