package com.awwsheeshh.sheeshsphone

import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Context
import java.util.Calendar

/**
 * Per-app, per-day foreground time built from UsageStatsManager events.
 * Requires the user to grant Usage Access. Nothing here leaves the device.
 */
object RefocusUsage {

    // Literal values so we don't depend on API-level specific constants.
    private const val EVT_RESUMED = 1          // MOVE_TO_FOREGROUND / ACTIVITY_RESUMED
    private const val EVT_PAUSED = 2           // MOVE_TO_BACKGROUND / ACTIVITY_PAUSED
    private const val EVT_STOPPED = 23         // ACTIVITY_STOPPED
    private const val EVT_SCREEN_OFF = 16      // SCREEN_NON_INTERACTIVE
    private const val EVT_SHUTDOWN = 26        // DEVICE_SHUTDOWN

    fun dayStart(ts: Long): Long {
        val c = Calendar.getInstance()
        c.timeInMillis = ts
        c.set(Calendar.HOUR_OF_DAY, 0)
        c.set(Calendar.MINUTE, 0)
        c.set(Calendar.SECOND, 0)
        c.set(Calendar.MILLISECOND, 0)
        return c.timeInMillis
    }

    private fun nextDayStart(dayStart: Long): Long {
        val c = Calendar.getInstance()
        c.timeInMillis = dayStart
        c.add(Calendar.DAY_OF_YEAR, 1)
        return c.timeInMillis
    }

    /** Returns map: dayStartMs -> (packageName -> foreground ms). */
    fun perDay(ctx: Context, startMs: Long, endMs: Long): Map<Long, Map<String, Long>> {
        val usm = ctx.getSystemService(Context.USAGE_STATS_SERVICE) as? UsageStatsManager
            ?: return emptyMap()
        val events = try {
            usm.queryEvents(startMs, endMs)
        } catch (_: Exception) {
            return emptyMap()
        } ?: return emptyMap()

        val result = HashMap<Long, HashMap<String, Long>>()
        val depth = HashMap<String, Int>()
        val openedAt = HashMap<String, Long>()

        fun addSpan(pkg: String, from: Long, to: Long) {
            var cursor = maxOf(from, startMs)
            val limit = minOf(to, endMs)
            while (cursor < limit) {
                val ds = dayStart(cursor)
                val next = minOf(nextDayStart(ds), limit)
                val bucket = result.getOrPut(ds) { HashMap() }
                bucket[pkg] = (bucket[pkg] ?: 0L) + (next - cursor)
                cursor = next
            }
        }

        fun closeAll(at: Long) {
            for ((pkg, from) in openedAt) addSpan(pkg, from, at)
            openedAt.clear()
            depth.clear()
        }

        val e = UsageEvents.Event()
        while (events.hasNextEvent()) {
            events.getNextEvent(e)
            val pkg = e.packageName ?: continue
            when (e.eventType) {
                EVT_RESUMED -> {
                    val d = depth[pkg] ?: 0
                    if (d == 0) openedAt[pkg] = e.timeStamp
                    depth[pkg] = d + 1
                }
                EVT_PAUSED, EVT_STOPPED -> {
                    val d = (depth[pkg] ?: 0) - 1
                    if (d <= 0) {
                        depth.remove(pkg)
                        openedAt.remove(pkg)?.let { addSpan(pkg, it, e.timeStamp) }
                    } else {
                        depth[pkg] = d
                    }
                }
                EVT_SCREEN_OFF, EVT_SHUTDOWN -> closeAll(e.timeStamp)
            }
        }
        closeAll(minOf(endMs, System.currentTimeMillis()))
        return result
    }

    fun todayByPackage(ctx: Context, now: Long): Map<String, Long> =
        perDay(ctx, dayStart(now), now)[dayStart(now)] ?: emptyMap()
}
