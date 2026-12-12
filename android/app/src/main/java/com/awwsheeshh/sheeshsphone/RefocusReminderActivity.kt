package com.awwsheeshh.sheeshsphone

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.media.Ringtone
import android.media.RingtoneManager
import android.os.Build
import android.os.Bundle
import android.view.Gravity
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

/** Full screen "your focus schedule is starting" reminder with the poster chosen in Re-Focus. */
class RefocusReminderActivity : Activity() {

    companion object {
        private const val X_NAME = "name"
        private const val X_POSTER = "poster"
        private const val X_SOUND = "sound"
        // Same order as POSTERS in web/js/refocus.js.
        private val QUOTES = listOf(
            "Keep going, you know you're gonna make it.", "Bro, go study!!", "TIME TO PROVE THEM WRONG",
            "There is no tomorrow", "Study hard, so you don't have to worry about results.", "\"I Always Win\""
        )
        private val COLORS = listOf(
            intArrayOf(Color.parseColor("#2f7a34"), Color.parseColor("#b5481f")),
            intArrayOf(Color.parseColor("#5c9fd6"), Color.parseColor("#2a5d93")),
            intArrayOf(Color.parseColor("#7d3fa8"), Color.parseColor("#ff8a5b")),
            intArrayOf(Color.parseColor("#35507a"), Color.parseColor("#8a8f9a")),
            intArrayOf(Color.parseColor("#e0884a"), Color.parseColor("#2a2230")),
            intArrayOf(Color.parseColor("#cfcfcf"), Color.parseColor("#8c8c8c"))
        )

        fun intentFor(ctx: Context, name: String, poster: Int, sound: Boolean = true): Intent =
            Intent(ctx, RefocusReminderActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
                .putExtra(X_NAME, name).putExtra(X_POSTER, poster).putExtra(X_SOUND, sound)
    }

    private var ringtone: Ringtone? = null
    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
        } else {
            @Suppress("DEPRECATION")
            window.addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON)
        }
        val name = intent.getStringExtra(X_NAME) ?: "Focus schedule"
        val idx = (intent.getIntExtra(X_POSTER, 0)).coerceIn(0, QUOTES.size - 1)

        val col = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(Color.parseColor("#0b0b0c"))
            setPadding(dp(24), dp(40), dp(24), dp(40))
        }
        val poster = TextView(this).apply {
            text = QUOTES[idx]
            textSize = 26f
            setTextColor(Color.WHITE)
            setTypeface(typeface, Typeface.BOLD)
            gravity = Gravity.CENTER
            setPadding(dp(24), dp(24), dp(24), dp(24))
            background = GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, COLORS[idx]).apply { cornerRadius = dp(26).toFloat() }
            layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f)
        }
        col.addView(poster)
        col.addView(TextView(this).apply {
            text = "$name is starting"
            textSize = 18f
            setTextColor(Color.parseColor("#e9f3e5"))
            gravity = Gravity.CENTER
            setPadding(0, dp(18), 0, dp(6))
        })
        fun pill(label: String, filled: Boolean, onClick: () -> Unit) = Button(this).apply {
            text = label
            isAllCaps = false
            textSize = 16f
            setTextColor(if (filled) Color.parseColor("#0b0b0b") else Color.WHITE)
            background = GradientDrawable().apply {
                cornerRadius = dp(28).toFloat()
                if (filled) setColor(Color.parseColor("#f4f4f1")) else setStroke(dp(1), Color.parseColor("#4a4a4c"))
            }
            layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(54)).apply { topMargin = dp(12) }
            setOnClickListener { onClick() }
        }
        col.addView(pill("Start focusing", true) {
            startActivity(Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP))
            finish()
        })
        col.addView(pill("Dismiss", false) { finish() })
        setContentView(col)

        if (!intent.getBooleanExtra(X_SOUND, true)) return
        try {
            ringtone = RingtoneManager.getRingtone(this, RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM))
            ringtone?.play()
        } catch (_: Exception) {
        }
    }

    override fun onDestroy() {
        try { ringtone?.stop() } catch (_: Exception) {}
        super.onDestroy()
    }
}
