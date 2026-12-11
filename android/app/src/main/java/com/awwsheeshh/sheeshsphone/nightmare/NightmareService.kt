package com.awwsheeshh.sheeshsphone.nightmare

import android.accessibilityservice.AccessibilityService
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.PowerManager
import android.provider.Settings
import android.view.accessibility.AccessibilityEvent

/**
 * Sees only which package came to the front — the same signal Re-Focus uses, and
 * the only thing Nightmare ever looks at. No text, no URLs, no screen content.
 *
 * When a protected app is opened, NightmareGateActivity is raised immediately as
 * a translucent question sheet above it. A correct answer reveals the app in place;
 * a wrong answer records its cooldown and returns the user to Home.
 */
class NightmareService : AccessibilityService() {

    companion object {
        @Volatile var instance: NightmareService? = null

        fun isEnabled(ctx: Context): Boolean {
            return try {
                val flat = Settings.Secure.getString(
                    ctx.contentResolver,
                    Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
                ) ?: return false
                val me = ComponentName(ctx, NightmareService::class.java)
                flat.split(':').any { ComponentName.unflattenFromString(it) == me }
            } catch (_: Exception) {
                false
            }
        }
    }

    private val kv: NightmareKv by lazy { NightmarePrefs(this) }

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
    }

    override fun onInterrupt() {}

    override fun onUnbind(intent: Intent?): Boolean {
        instance = null
        return super.onUnbind(intent)
    }

    override fun onDestroy() {
        instance = null
        super.onDestroy()
    }

    /** Called by the gate only after an incorrect answer, give-up or cooldown dismissal. */
    fun sendUserHome(): Boolean = performGlobalAction(GLOBAL_ACTION_HOME)

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        val e = event ?: return
        if (e.eventType != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) return
        val pkg = e.packageName?.toString() ?: return
        if (pkg == packageName) return
        if (pkg == "com.android.systemui" || pkg == "android") return
        val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager
        if (pm?.isInteractive == false) return
        val now = System.currentTimeMillis()
        val decision = NightmareEngine.decide(kv, pkg, now)
        if (!decision.gate) return
        if (NightmareGateActivity.isShowing) return
        // Claim the gate before starting it so repeated accessibility events cannot
        // race a second Activity onto the same app.
        NightmareGateActivity.isShowing = true
        // Keep the selected app alive underneath the translucent question sheet.
        try {
            startActivity(NightmareGateActivity.intentFor(this, pkg))
        } catch (_: Exception) {
            NightmareGateActivity.isShowing = false
        }
    }
}
