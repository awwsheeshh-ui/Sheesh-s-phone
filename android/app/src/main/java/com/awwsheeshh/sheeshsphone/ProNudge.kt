package com.awwsheeshh.sheeshsphone

import android.content.Context
import android.widget.Toast

/** Re-Focus Pro nudges, spoken by the floating Orbie as the user switches apps. */
object ProNudge {
    private var lastDistraction = 0L
    private var lastGoal = System.currentTimeMillis()

    fun onApp(ctx: Context, pkg: String) {
        val nudge = RefocusEngine.config(ctx).optJSONObject("nudge") ?: return
        if (pkg == ctx.packageName) return
        val now = System.currentTimeMillis()
        val sameDay = now - nudge.optLong("dayStart", 0L) < 86_400_000L
        val left = nudge.optInt("goalMin", 0) - if (sameDay) nudge.optInt("doneMin", 0) else 0
        val studying = nudge.optBoolean("studying", false)
        val list = nudge.optJSONArray("distracting")
        val distracting = list != null && (0 until list.length()).any { list.optString(it) == pkg }
        val time = if (left >= 60) "${left / 60}h ${left % 60}m" else "${left}m"
        if (distracting) {
            if (now - lastDistraction < 120_000L || (!studying && left <= 0)) return
            lastDistraction = now
            say(ctx, if (studying) listOf("Hey! We're studying. Come back?", "That can wait. Your work can't.", "Eyes back on the page, please.").random()
            else "$time of today's focus goal is still left. Study first?")
        } else if (!studying && left > 0 && now - lastGoal > 7_200_000L) {
            lastGoal = now
            say(ctx, "$time to go on today's focus goal. One round?")
        }
    }

    private fun say(ctx: Context, text: String) {
        if (!RumiFloatingService.nudge(text)) Toast.makeText(ctx, "Rumi: $text", Toast.LENGTH_LONG).show()
    }
}
