package com.awwsheeshh.sheeshsphone.nightmare

import android.accessibilityservice.AccessibilityService
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.view.accessibility.AccessibilityEvent

/**
 * Sees only which package came to the front — the same signal Re-Focus uses, and
 * the only thing Nightmare ever looks at. No text, no URLs, no screen content.
 *
 * When a protected app is opened it goes home first (so the protected app is not
 * sitting under the gate) and then raises NightmareGateActivity. If the answer is
 * correct the gate relaunches that one package and nothing else.
 */
class NightmareService : AccessibilityService() {

    companion object {
        @Volatile var instance: NightmareService? = null
        private const val REPEAT_MS = 1500L
        private const val GATE_GRACE_MS = 900L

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
    private val handler = Handler(Looper.getMainLooper())
    private var lastPkg: String? = null
    private var lastGatePkg: String? = null
    private var lastGateAt = 0L
    /** After a grant we relaunch the app ourselves; ignore that one event. */
    @Volatile var suppressPkg: String? = null
    @Volatile var suppressUntil = 0L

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
        handler.removeCallbacksAndMessages(null)
        super.onDestroy()
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        val e = event ?: return
        if (e.eventType != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) return
        val pkg = e.packageName?.toString() ?: return
        if (pkg == packageName) return
        if (pkg == "com.android.systemui" || pkg == "android") return
        val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager
        if (pm?.isInteractive == false) return
        val now = System.currentTimeMillis()
        val suppressed = suppressPkg
        if (suppressed != null && pkg == suppressed && now < suppressUntil) return
        if (pkg != lastPkg) lastPkg = pkg
        val decision = NightmareEngine.decide(kv, pkg, now)
        if (!decision.gate) return
        if (NightmareGateActivity.isShowing) return
        if (pkg == lastGatePkg && now - lastGateAt < REPEAT_MS) return
        lastGatePkg = pkg
        lastGateAt = now
        performGlobalAction(GLOBAL_ACTION_HOME)
        handler.postDelayed({
            // The activity may have come and gone in the meantime.
            if (NightmareGateActivity.isShowing) return@postDelayed
            try { startActivity(NightmareGateActivity.intentFor(this, pkg)) } catch (_: Exception) {}
        }, GATE_GRACE_MS)
    }
}
