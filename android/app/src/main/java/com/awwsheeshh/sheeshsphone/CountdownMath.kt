package com.awwsheeshh.sheeshsphone

import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import kotlin.math.max

/**
 * The arithmetic behind the countdown widget.
 *
 * Widget Pro keeps the countdown in the WebView; the Android side only receives
 * the bits it needs (`title`, `date`, `color`). Everything here is pure so a
 * launcher update never depends on anything but a date string.
 */
object CountdownMath {

    data class Remaining(
        val valid: Boolean,
        val started: Boolean,
        val days: Long,
        val hours: Long,
        val minutes: Long
    )

    private val PATTERNS = listOf(
        "yyyy-MM-dd'T'HH:mm:ss",
        "yyyy-MM-dd'T'HH:mm",
        "yyyy-MM-dd HH:mm",
        "yyyy-MM-dd"
    )

    private fun parseLocal(text: String, zone: ZoneId): Long? {
        for (pattern in PATTERNS) {
            val formatter = DateTimeFormatter.ofPattern(pattern)
            try {
                return if (pattern == "yyyy-MM-dd") {
                    LocalDate.parse(text, formatter).atStartOfDay(zone).toInstant().toEpochMilli()
                } else {
                    LocalDateTime.parse(text, formatter).atZone(zone).toInstant().toEpochMilli()
                }
            } catch (_: Exception) {
                // Try the next shape the date picker can emit.
            }
        }
        return null
    }

    /** Epoch millis for a countdown date, or null when the text is unreadable. */
    fun target(date: String?, zone: ZoneId = ZoneId.systemDefault()): Long? {
        val text = date?.trim().orEmpty()
        if (text.isEmpty()) return null
        try {
            return Instant.parse(text).toEpochMilli()
        } catch (_: Exception) {
            // Not an ISO instant; it is a wall-clock date from the picker.
        }
        return parseLocal(text, zone)
    }

    fun remaining(date: String?, now: Long = System.currentTimeMillis(), zone: ZoneId = ZoneId.systemDefault()): Remaining {
        val target = target(date, zone) ?: return Remaining(false, false, 0, 0, 0)
        val delta = target - now
        if (delta <= 0) {
            val daysSince = max(0L, -delta / 86_400_000L)
            return Remaining(true, true, daysSince, 0, 0)
        }
        val days = delta / 86_400_000L
        val hours = (delta % 86_400_000L) / 3_600_000L
        val minutes = (delta % 3_600_000L) / 60_000L
        return Remaining(true, false, days, hours, minutes)
    }

    /** The big number a launcher shows: days when there are any, otherwise a clock. */
    fun value(remaining: Remaining): String = when {
        !remaining.valid -> "—"
        remaining.started -> "0"
        remaining.days > 0 -> remaining.days.toString()
        else -> "%dh %02dm".format(remaining.hours, remaining.minutes)
    }

    /** The caption under the number, as a string resource id. */
    fun caption(remaining: Remaining): Int = when {
        !remaining.valid -> R.string.widget_countdown_unknown
        remaining.started -> R.string.widget_countdown_started
        remaining.days > 1 -> R.string.widget_countdown_days_to_go
        remaining.days == 1L -> R.string.widget_countdown_day_to_go
        else -> R.string.widget_countdown_left_today
    }
}
