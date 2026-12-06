package com.awwsheeshh.sheeshsphone

import android.content.Context
import android.os.Handler
import android.os.Looper

/**
 * Coordinates privacy-safe typing focus signals from either the optional
 * RumiTypingAccessibilityService (cross-app focus metadata only) or in-app DOM input signals.
 */
class RumiTypingMonitor(
    private val context: Context,
    private val onTypingChanged: (active: Boolean, durationMs: Long, packageName: String?) -> Unit
) {
    private val handler = Handler(Looper.getMainLooper())
    private var typingActive = false
    private var typingStartedAtMs = 0L
    private var typingPackage: String? = null
    private var autoExpireRunnable: Runnable? = null
    private var tickRunnable: Runnable? = null

    fun isAccessibilityGranted(): Boolean = RumiTypingAccessibilityService.isAccessibilityEnabled(context)

    fun start() {
        RumiTypingAccessibilityService.typingFocusCallback = { focused, pkg ->
            handler.post {
                handleFocusSignal(focused, pkg)
            }
        }
    }

    fun stop() {
        RumiTypingAccessibilityService.typingFocusCallback = null
        autoExpireRunnable?.let { handler.removeCallbacks(it) }
        tickRunnable?.let { handler.removeCallbacks(it) }
        typingActive = false
        typingStartedAtMs = 0L
    }

    fun onForegroundAppChanged(packageName: String?) {
        if (typingActive && packageName != null && typingPackage != null && packageName != typingPackage) {
            handleFocusSignal(false, packageName)
        }
    }

    fun handleFocusSignal(focused: Boolean, packageName: String?) {
        autoExpireRunnable?.let { handler.removeCallbacks(it) }
        tickRunnable?.let { handler.removeCallbacks(it) }

        if (focused) {
            val now = System.currentTimeMillis()
            if (!typingActive) {
                typingActive = true
                typingStartedAtMs = now
            }
            typingPackage = packageName
            val duration = now - typingStartedAtMs
            onTypingChanged(true, duration, packageName)

            val expire = Runnable {
                handleFocusSignal(false, typingPackage)
            }
            autoExpireRunnable = expire
            handler.postDelayed(expire, 14_000L)

            val tick = Runnable {
                if (typingActive) {
                    onTypingChanged(true, System.currentTimeMillis() - typingStartedAtMs, typingPackage)
                }
            }
            tickRunnable = tick
            handler.postDelayed(tick, 17_000L)
        } else if (typingActive) {
            typingActive = false
            typingStartedAtMs = 0L
            typingPackage = packageName
            onTypingChanged(false, 0L, packageName)
        }
    }
}
