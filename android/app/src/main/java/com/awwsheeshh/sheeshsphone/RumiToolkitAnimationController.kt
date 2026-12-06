package com.awwsheeshh.sheeshsphone

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.view.View
import android.view.animation.AccelerateInterpolator
import android.view.animation.OvershootInterpolator

/**
 * Handles staggered spring-like radial opening/closing animations and tactile
 * bubble press feedback around Rumi's center anchor.
 */
class RumiToolkitAnimationController {

    var isOpeningOrClosing: Boolean = false
        private set

    fun animateBubblesOpen(
        bubbles: List<View>,
        hubCenterX: Float,
        hubCenterY: Float,
        bubbleWidth: Int,
        bubbleHeight: Int,
        targetCenters: List<RumiBubblePlacement>,
        onInteractive: () -> Unit
    ) {
        if (bubbles.isEmpty() || targetCenters.isEmpty()) {
            isOpeningOrClosing = false
            onInteractive()
            return
        }
        isOpeningOrClosing = true
        val interpolator = OvershootInterpolator(1.38f)
        val halfW = bubbleWidth * 0.5f
        val halfH = bubbleHeight * 0.5f
        var maxDelay = 0L

        bubbles.forEachIndexed { idx, view ->
            val target = targetCenters.getOrNull(idx) ?: return@forEachIndexed
            val targetLeft = target.centerX - halfW
            val targetTop = target.centerY - halfH
            val startDeltaX = (hubCenterX - halfW) - targetLeft
            val startDeltaY = (hubCenterY - halfH) - targetTop

            view.animate().cancel()
            view.translationX = startDeltaX
            view.translationY = startDeltaY
            view.scaleX = 0.22f
            view.scaleY = 0.22f
            view.alpha = 0f

            val delay = idx * 28L
            if (delay > maxDelay) maxDelay = delay
            view.animate()
                .translationX(0f)
                .translationY(0f)
                .scaleX(1f)
                .scaleY(1f)
                .alpha(1f)
                .setStartDelay(delay)
                .setDuration(250L)
                .setInterpolator(interpolator)
                .start()
        }

        // Become interactive right after staggered spring expansion finishes
        val totalMs = maxDelay + 230L
        bubbles.firstOrNull()?.postDelayed({
            isOpeningOrClosing = false
            onInteractive()
        }, totalMs)
    }

    fun animateBubblesClose(
        bubbles: List<View>,
        hubCenterX: Float,
        hubCenterY: Float,
        bubbleWidth: Int,
        bubbleHeight: Int,
        targetCenters: List<RumiBubblePlacement>,
        onClosed: () -> Unit
    ) {
        if (bubbles.isEmpty()) {
            isOpeningOrClosing = false
            onClosed()
            return
        }
        isOpeningOrClosing = true
        val interpolator = AccelerateInterpolator(1.25f)
        val halfW = bubbleWidth * 0.5f
        val halfH = bubbleHeight * 0.5f
        var completed = false

        val lastIdx = bubbles.lastIndex
        bubbles.forEachIndexed { idx, view ->
            val target = targetCenters.getOrNull(idx)
            val targetLeft = (target?.centerX ?: hubCenterX) - halfW
            val targetTop = (target?.centerY ?: hubCenterY) - halfH
            val endDeltaX = (hubCenterX - halfW) - targetLeft
            val endDeltaY = (hubCenterY - halfH) - targetTop

            view.animate().cancel()
            val anim = view.animate()
                .translationX(endDeltaX)
                .translationY(endDeltaY)
                .scaleX(0.2f)
                .scaleY(0.2f)
                .alpha(0f)
                .setStartDelay((lastIdx - idx) * 14L)
                .setDuration(175L)
                .setInterpolator(interpolator)

            if (idx == 0) {
                anim.setListener(object : AnimatorListenerAdapter() {
                    override fun onAnimationEnd(animation: Animator) {
                        if (!completed) {
                            completed = true
                            isOpeningOrClosing = false
                            onClosed()
                        }
                    }

                    override fun onAnimationCancel(animation: Animator) {
                        if (!completed) {
                            completed = true
                            isOpeningOrClosing = false
                            onClosed()
                        }
                    }
                })
            }
            anim.start()
        }
    }

    fun animatePress(view: View, pressed: Boolean) {
        view.animate()
            .scaleX(if (pressed) 0.9f else 1f)
            .scaleY(if (pressed) 0.9f else 1f)
            .setDuration(pressed.let { if (it) 85L else 140L })
            .setInterpolator(if (pressed) null else OvershootInterpolator(1.4f))
            .start()
    }
}
