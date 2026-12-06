package com.awwsheeshh.sheeshsphone

import android.os.Handler
import android.os.Looper

/**
 * Manages entry -> loop -> exit transitions on a single RumiOverlayView without flickering,
 * duplicate overlays, or overlapping incompatible states.
 */
class RumiAnimationController(
    private val viewProvider: () -> RumiOverlayView?,
    private val bubbleCallback: (String, Long) -> Unit
) {
    private val handler = Handler(Looper.getMainLooper())
    private var currentState: RumiContextState = RumiContextState.IDLE
    private var manualLockUntilMs = 0L
    private var lastStateChangeAtMs = 0L
    private var lastBubbleAtMs = 0L
    private var entryRunnable: Runnable? = null

    fun applyManualReaction(expression: String, prop: String = "none", durationMs: Long = 3500L, bubble: String? = null) {
        val now = System.currentTimeMillis()
        manualLockUntilMs = now + durationMs
        entryRunnable?.let { handler.removeCallbacks(it) }
        val view = viewProvider() ?: return
        view.expression = expression
        view.prop = prop
        view.pose = "float"
        if (!bubble.isNullOrBlank()) {
            bubbleCallback(bubble, durationMs)
            lastBubbleAtMs = now
        }
    }

    fun clearManualLock() {
        manualLockUntilMs = 0L
    }

    fun applyConfig(intensity: String, batteryFriendly: Boolean, screenOn: Boolean) {
        val view = viewProvider() ?: return
        view.batteryFriendly = batteryFriendly
        view.intensityScale = when (intensity) {
            "calm" -> 0.65f
            "lively" -> 1.25f
            else -> 1.0f
        }
        if (!screenOn) {
            view.stopAnimation()
        } else {
            view.startAnimation()
        }
    }

    fun applyDecision(decision: RumiBehaviourDecision, trackChanged: Boolean = false) {
        val now = System.currentTimeMillis()
        if (now < manualLockUntilMs && decision.state != RumiContextState.NIGHT_IDLE && decision.interruptible) {
            return
        }
        val view = viewProvider() ?: return

        val stateChanged = decision.state != currentState
        if (stateChanged) {
            entryRunnable?.let { handler.removeCallbacks(it) }
            // Smooth entry reaction on major state transitions (without layout recreation)
            when (decision.state) {
                RumiContextState.MUSIC_PLAYING -> {
                    view.expression = "surprised"
                    view.prop = "headphones"
                    view.pose = "float"
                    val r = Runnable {
                        view.expression = decision.expression
                        view.prop = decision.prop
                        view.pose = decision.pose
                    }
                    entryRunnable = r
                    handler.postDelayed(r, 420L)
                    maybeBubble("Ooh, music! ♪", decision.quietApplied, now)
                }
                RumiContextState.VIDEO_PLAYING -> {
                    view.expression = "happy"
                    view.prop = "popcorn"
                    view.pose = "sit"
                    maybeBubble("Popcorn time!", decision.quietApplied, now)
                }
                RumiContextState.TYPING -> {
                    view.expression = decision.expression
                    view.prop = decision.prop
                    view.pose = decision.pose
                    maybeBubble("Whatcha typing?", decision.quietApplied, now)
                }
                RumiContextState.GAMING -> {
                    view.expression = decision.expression
                    view.prop = decision.prop
                    view.pose = decision.pose
                    maybeBubble("You got this!!", decision.quietApplied, now)
                }
                RumiContextState.READING -> {
                    view.expression = decision.expression
                    view.prop = decision.prop
                    view.pose = decision.pose
                }
                RumiContextState.CHARGING -> {
                    view.expression = decision.expression
                    view.prop = decision.prop
                    view.pose = decision.pose
                    maybeBubble("Comfy charge time~", decision.quietApplied, now)
                }
                RumiContextState.NOTIFICATION_RECEIVED -> {
                    view.expression = "surprised"
                    view.prop = "none"
                    view.pose = "peek"
                    maybeBubble("Ping!", decision.quietApplied, now)
                }
                else -> {
                    view.expression = decision.expression
                    view.prop = decision.prop
                    view.pose = decision.pose
                }
            }
            currentState = decision.state
            lastStateChangeAtMs = now
        } else {
            view.expression = decision.expression
            view.prop = decision.prop
            view.pose = decision.pose
            if (trackChanged && decision.state == RumiContextState.MUSIC_PLAYING) {
                view.expression = "happy"
                entryRunnable?.let { handler.removeCallbacks(it) }
                val r = Runnable { view.expression = decision.expression }
                entryRunnable = r
                handler.postDelayed(r, 900L)
            }
        }
    }

    private fun maybeBubble(text: String, quietApplied: Boolean, now: Long) {
        if (quietApplied) return
        if (now - lastBubbleAtMs < 22_000L) return
        lastBubbleAtMs = now
        bubbleCallback(text, 2800L)
    }

    fun release() {
        entryRunnable?.let { handler.removeCallbacks(it) }
        entryRunnable = null
    }
}
