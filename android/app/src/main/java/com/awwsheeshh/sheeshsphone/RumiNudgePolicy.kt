package com.awwsheeshh.sheeshsphone

/**
 * The proactive-nudge rules, ported from `web/js/rumi-policy.js` so they can run
 * in native scheduled work when the WebView is not alive.
 *
 * The port is deliberate and conservative: same order of refusals, same default
 * numbers, same explanation shape, and the same honesty rules - a nudge always
 * says it is only a prompt, because usage statistics cannot show what someone
 * was actually doing. The WebView evaluator remains the primary one; this exists
 * so a phone whose web layer was killed by the OEM still gets the check-ins it
 * asked for. Where the two could disagree, the web settings snapshot (synced by
 * `syncContext`) is the single source of truth for both.
 *
 * Pure and JVM-testable: no Android types in here.
 */
object RumiNudgePolicy {

    data class PkgUse(val pkg: String, val ms: Long)
    data class Sample(val at: Long, val packages: List<PkgUse>)
    data class Window(val days: List<Int>, val startHour: Int, val endHour: Int)
    data class Label(val label: String, val name: String)
    data class Settings(
        val enabled: Boolean = false,
        val pausedUntil: Long = 0,
        val quietEnabled: Boolean = true,
        val quietStart: Int = 22,
        val quietEnd: Int = 7,
        val cooldownMin: Int = 45,
        val dailyLimit: Int = 3,
        val thresholdMin: Int = 10,
        val minSamples: Int = 2,
        val sampleWindowMin: Int = 15,
        val studyWindows: List<Window> = emptyList(),
        val labels: Map<String, Label> = emptyMap()
    ) {
        companion object {
            /** OFF by default, exactly like the web settings. */
            fun default(): Settings = Settings()
        }
    }

    data class State(val lastNudgeAt: Long = 0, val sentDate: String = "", val sentCount: Int = 0)

    data class Decision(
        val send: Boolean,
        val reason: String,
        val explanation: String,
        val text: String = "",
        val pkg: String = "",
        val dedupeKey: String = ""
    )

    private fun pad(n: Int) = if (n < 10) "0$n" else "$n"

    private fun hourOf(at: Long, offsetHours: Int): Int =
        ((at / 3600000L) + offsetHours).floorMod(24).toInt()

    private fun Long.floorMod(m: Long): Long = ((this % m) + m) % m

    /** Local-day string without pulling java.time formatting into the hot path. */
    private fun dayOf(at: Long, offsetHours: Int): String {
        val days = ((at / 86400000L) + offsetHours).floorMod(100000L)
        return "d$days"
    }

    private fun dayOfWeek(at: Long, offsetHours: Int): Int =
        (((at / 86400000L) + offsetHours).floorMod(7L) + 4).toInt() % 7 // 1970-01-01 was a Thursday(4)

    private fun quietNow(at: Long, s: Settings, offsetHours: Int): Boolean {
        if (!s.quietEnabled) return false
        val h = hourOf(at, offsetHours)
        return if (s.quietStart <= s.quietEnd) h in s.quietStart until s.quietEnd
        else h >= s.quietStart || h < s.quietEnd
    }

    private fun inStudyWindow(at: Long, s: Settings, offsetHours: Int): Window? {
        val h = hourOf(at, offsetHours)
        val dow = dayOfWeek(at, offsetHours)
        return s.studyWindows.firstOrNull { w ->
            (w.days.isEmpty() || dow in w.days) &&
                if (w.startHour <= w.endHour) h in w.startHour until w.endHour
                else h >= w.startHour || h < w.endHour
        }
    }

    /**
     * @param offsetHours the device UTC offset in hours, so "18:00 study window"
     *   means local 18:00; the worker passes it in from TimeZone.
     */
    fun evaluate(
        now: Long,
        settings: Settings,
        state: State,
        samples: List<Sample>,
        studySessionActive: Boolean = false,
        usageAvailable: Boolean = true,
        offsetHours: Int = 0
    ): Decision {
        val no = { code: String, why: String -> Decision(false, code, why) }
        if (!settings.enabled) return no("disabled", "Proactive nudges are off.")
        if (settings.pausedUntil > now) return no("paused", "Nudges are paused.")
        if (quietNow(now, settings, offsetHours)) {
            return no("quiet_hours", "It’s inside your quiet hours (${pad(settings.quietStart)}:00–${pad(settings.quietEnd)}:00).")
        }
        if (!usageAvailable) return no("no_usage_access", "Usage Access isn’t granted, so I can’t see which apps are open.")
        val day = dayOf(now, offsetHours)
        val sent = if (state.sentDate == day) state.sentCount else 0
        if (sent >= settings.dailyLimit) return no("daily_limit", "I’ve already sent $sent of ${settings.dailyLimit} nudges today.")
        if (state.lastNudgeAt > 0 && now - state.lastNudgeAt < settings.cooldownMin * 60000L) {
            return no("cooldown", "My last nudge was less than ${settings.cooldownMin} minutes ago.")
        }
        val window = inStudyWindow(now, settings, offsetHours)
        if (window == null && !studySessionActive) {
            return no("outside_study_time", "You’re not in a study window or study session, so I won’t comment on app use.")
        }
        val span = settings.sampleWindowMin * 60000L * settings.minSamples + 60000L
        val recent = samples.filter { now - it.at <= span }.takeLast(settings.minSamples)
        if (recent.size < settings.minSamples) {
            return no("not_enough_samples", "I need a few more usage samples before saying anything.")
        }
        val last = recent.last()
        val studyMs = last.packages.filter { settings.labels[it.pkg]?.label == "study" }.sumOf { it.ms }
        val distMs = last.packages.filter { settings.labels[it.pkg]?.label == "distracting" }.sumOf { it.ms }
        if (studyMs >= distMs && studyMs > 0) return no("study_app_active", "A study app you labelled is in use right now.")

        data class Agg(val label: String, val name: String, var samplesOver: Int, var lastMin: Int)
        val per = mutableMapOf<String, Agg>()
        for (sample in recent) {
            for (p in sample.packages) {
                val lab = settings.labels[p.pkg] ?: continue
                val minutes = (p.ms / 60000L).toInt()
                val a = per.getOrPut(p.pkg) { Agg(lab.label, lab.name, 0, 0) }
                if (minutes >= settings.thresholdMin) a.samplesOver += 1
                a.lastMin = minutes
            }
        }
        val hit = per.values
            .filter { it.label == "distracting" && it.samplesOver >= settings.minSamples }
            .maxByOrNull { it.lastMin }
            ?: return no("below_threshold", "None of the apps you labelled as distracting crossed your threshold.")

        val where = if (studySessionActive) "your study session"
        else "your ${pad(window!!.startHour)}:00–${pad(window.endHour)}:00 study window"
        val explanation = "You labelled ${hit.name} as “distracting”. It was in use for about ${hit.lastMin} of the last " +
            "${settings.sampleWindowMin} minutes, in ${recent.size} checks in a row (your threshold is " +
            "${settings.thresholdMin} min), during $where. Usage can’t tell me what you were actually doing, so this " +
            "is only a prompt. Cooldown ${settings.cooldownMin} min · ${sent + 1} of ${settings.dailyLimit} nudges today."
        val lines = listOf(
            "Quick check-in: ${hit.name} has been open a while. Want to start a short study block, or are you good?",
            "Hey, it’s $where. Shall I set a 25-minute session, or snooze me?"
        )
        val hour = "${day}T${pad(hourOf(now, offsetHours))}"
        return Decision(
            send = true,
            reason = "distracting_label_threshold",
            explanation = explanation,
            text = lines[sent % lines.size].take(200),
            pkg = per.entries.first { it.value === hit }.key,
            dedupeKey = "distraction:${per.entries.first { it.value === hit }.key}:$hour"
        )
    }
}
