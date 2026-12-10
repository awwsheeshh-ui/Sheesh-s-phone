package com.awwsheeshh.refocus

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.text.format.DateFormat
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import java.util.Date

/** Full screen "this app is blocked" page shown by the accessibility service. */
class RefocusBlockActivity : Activity() {

    companion object {
        private const val X_PKG = "pkg"
        private const val X_KIND = "kind"
        private const val X_TITLE = "title"
        private const val X_STRICT = "strict"
        private const val X_UNTIL = "until"
        private const val X_LEFT = "left"

        fun intentFor(ctx: Context, d: RefocusDecision): Intent =
            Intent(ctx, RefocusBlockActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_NO_ANIMATION)
                .putExtra(X_PKG, d.pkg).putExtra(X_KIND, d.kind).putExtra(X_TITLE, d.title)
                .putExtra(X_STRICT, d.strict).putExtra(X_UNTIL, d.untilMs).putExtra(X_LEFT, d.emergencyLeft)
    }

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    private fun label(pkg: String): String = try {
        packageManager.getApplicationLabel(packageManager.getApplicationInfo(pkg, 0)).toString()
    } catch (_: Exception) { pkg }

    private fun pill(text: String, filled: Boolean, onClick: () -> Unit): Button = Button(this).apply {
        this.text = text
        isAllCaps = false
        textSize = 16f
        setTextColor(if (filled) Color.parseColor("#0b140d") else Color.parseColor("#e9f3e5"))
        background = GradientDrawable().apply {
            cornerRadius = dp(28).toFloat()
            if (filled) setColor(Color.parseColor("#8ddb5a")) else setStroke(dp(1), Color.parseColor("#3a4a3c"))
        }
        layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(54)).apply { topMargin = dp(12) }
        setOnClickListener { onClick() }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val pkg = intent.getStringExtra(X_PKG) ?: ""
        val kind = intent.getStringExtra(X_KIND) ?: "session"
        val title = intent.getStringExtra(X_TITLE) ?: "Focus"
        val strict = intent.getBooleanExtra(X_STRICT, false)
        val until = intent.getLongExtra(X_UNTIL, 0L)
        val left = intent.getIntExtra(X_LEFT, 0)
        val app = label(pkg)

        val col = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(Color.parseColor("#0b140d"))
            setPadding(dp(28), dp(48), dp(28), dp(48))
        }
        fun text(t: String, size: Float, color: String, bold: Boolean = false) = TextView(this).apply {
            this.text = t; textSize = size; setTextColor(Color.parseColor(color)); gravity = Gravity.CENTER
            if (bold) setTypeface(typeface, Typeface.BOLD)
            layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(8) }
        }
        col.addView(text("$app is blocked", 26f, "#ffffff", true))
        val why = when (kind) {
            "limit" -> "You've hit today's limit for $app."
            "schedule" -> "$title is running."
            else -> "You're in a focus session."
        }
        col.addView(text(why, 16f, "#b8c9b4"))
        if (until > 0L && kind != "limit") {
            col.addView(text("Until " + DateFormat.getTimeFormat(this).format(Date(until)), 15f, "#8ddb5a"))
        }
        if (strict) col.addView(text("Strict mode is on.", 14f, "#ffd23f"))

        col.addView(View(this), LinearLayout.LayoutParams(1, dp(24)))
        col.addView(pill("Back to focus", true) { goHome() })
        col.addView(pill("Open Re-Focus", false) {
            startActivity(Intent(this, RefocusMainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP))
            finish()
        })
        if (kind == "limit") {
            if (!strict) {
                col.addView(pill("Continue for 5 min", false) { passAndOpen(pkg, spend = false) })
            } else if (left > 0) {
                col.addView(pill("Emergency use ($left left) - 5 min", false) { passAndOpen(pkg, spend = true) })
            }
        }
        setContentView(col)
    }

    private fun passAndOpen(pkg: String, spend: Boolean) {
        val ok = if (spend) RefocusEngine.useEmergency(this, pkg) else { RefocusEngine.grantPass(this, pkg); true }
        if (!ok) return
        packageManager.getLaunchIntentForPackage(pkg)?.let {
            it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            startActivity(it)
        }
        finish()
    }

    private fun goHome() {
        startActivity(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        finish()
    }

    @Deprecated("Back always leaves the blocked app behind")
    override fun onBackPressed() { goHome() }
}
