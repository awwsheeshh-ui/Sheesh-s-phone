package com.awwsheeshh.sheeshsphone.grey

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.random.Random

/**
 * The live state of GREY's eyes: springs, blinking and gaze.
 *
 * This class contains no Android types. A renderer (see `GreyEyeRenderer`)
 * reads the numbers; a test can drive it with a fake clock and a seeded
 * [Random]. Nothing in here ever "swaps" an expression: [setExpression] only
 * moves the spring *targets*, so every transition - including an interrupted
 * one - is continuous.
 *
 *  - Lids, size, tilt and pupils use slightly under-damped springs, so a
 *    surprise visibly pops and settles like jelly.
 *  - Mood overlays (blush, tear, sweat, sparkle) use slow critically-damped
 *    springs, so they fade in like a feeling, not a sticker.
 *  - The gaze uses a fast spring for darting saccades, driven by per-expression
 *    wander / scan amounts, or by an explicit [lookAt] override.
 *  - Blinks are scheduled from the expression's blink rate, including
 *    occasional double blinks, and are suppressed while the eyes are already
 *    shut or smiling.
 */
class GreyEyeController(
    private val random: Random = Random.Default,
    initial: GreyExpression = GreyExpression.NORMAL
) {
    var expression: GreyExpression = initial
        private set

    private var target: GreyEyePose = GreyEyeLibrary.poseFor(initial)
    private val value = target.values.copyOf()
    private val velocity = FloatArray(Eye.COUNT)

    private var time = 0f

    // gaze
    private var gazeX = target[Eye.GAZE_X]
    private var gazeY = target[Eye.GAZE_Y]
    private var gazeVX = 0f
    private var gazeVY = 0f
    private var wanderX = 0f
    private var wanderY = 0f
    private var untilSaccade = 0.6f
    private var overrideX = 0f
    private var overrideY = 0f
    private var overrideLeft = 0f

    // blink
    private var untilBlink = 1.8f
    private var blinkT = -1f
    private var doubleBlinkPending = false

    fun setExpression(next: GreyExpression) {
        if (next == expression) return
        expression = next
        target = GreyEyeLibrary.poseFor(next)
        // A new mood gets a fresh glance instead of inheriting the old drift.
        untilSaccade = min(untilSaccade, 0.15f)
    }

    /** Look toward a point (-1..1 each axis) for [holdSeconds], overriding wander. */
    fun lookAt(x: Float, y: Float, holdSeconds: Float = 1.2f) {
        overrideX = x.coerceIn(-1f, 1f)
        overrideY = y.coerceIn(-1f, 1f)
        overrideLeft = max(0f, holdSeconds)
    }

    fun releaseLook() {
        overrideLeft = 0f
    }

    fun blinkNow() {
        if (blinkT < 0f) blinkT = 0f
    }

    /**
     * Give one parameter an instant velocity kick. Used for reflex reactions
     * (a poke widens the eyes and they spring back) without changing the
     * expression, so it composes with whatever GREY currently feels.
     */
    fun kick(index: Int, velocityDelta: Float) {
        if (index in 0 until Eye.COUNT) velocity[index] += velocityDelta
    }

    /** Advance the simulation. [dtSeconds] is clamped, so a long frame can never explode the springs. */
    fun update(dtSeconds: Float) {
        var remaining = dtSeconds.coerceIn(0f, 0.1f)
        while (remaining > 0f) {
            val h = min(remaining, MAX_STEP)
            step(h)
            remaining -= h
        }
    }

    private fun step(h: Float) {
        time += h
        for (i in 0 until Eye.COUNT) {
            val omega = OMEGA[i]
            val zeta = ZETA[i]
            val accel = omega * omega * (target.values[i] - value[i]) - 2f * zeta * omega * velocity[i]
            velocity[i] += accel * h
            value[i] += velocity[i] * h
        }
        stepGaze(h)
        stepBlink(h)
    }

    private fun stepGaze(h: Float) {
        if (overrideLeft > 0f) overrideLeft -= h

        untilSaccade -= h
        if (untilSaccade <= 0f) {
            val wander = value[Eye.WANDER].coerceIn(0f, 1f)
            wanderX = (random.nextFloat() - 0.5f) * 2f * 0.6f * wander
            wanderY = (random.nextFloat() - 0.5f) * 2f * 0.4f * wander
            untilSaccade = (0.5f + random.nextFloat() * 1.9f) / (0.45f + wander)
        }

        val scan = value[Eye.SCAN].coerceIn(0f, 1f)
        val desiredX: Float
        val desiredY: Float
        if (overrideLeft > 0f) {
            desiredX = overrideX
            desiredY = overrideY
        } else {
            desiredX = value[Eye.GAZE_X] + wanderX + scan * 0.8f * sin(time * 0.95f)
            desiredY = value[Eye.GAZE_Y] + wanderY + scan * 0.12f * sin(time * 1.9f + 1f)
        }
        val k = GAZE_OMEGA * GAZE_OMEGA
        val c = 2f * GAZE_ZETA * GAZE_OMEGA
        gazeVX += (k * (desiredX - gazeX) - c * gazeVX) * h
        gazeVY += (k * (desiredY - gazeY) - c * gazeVY) * h
        gazeX += gazeVX * h
        gazeY += gazeVY * h
        gazeX = gazeX.coerceIn(-1.2f, 1.2f)
        gazeY = gazeY.coerceIn(-1.2f, 1.2f)
    }

    private fun stepBlink(h: Float) {
        if (blinkT >= 0f) {
            blinkT += h / BLINK_SECONDS
            if (blinkT >= 1f) {
                blinkT = -1f
                if (doubleBlinkPending) {
                    doubleBlinkPending = false
                    untilBlink = 0.09f
                } else {
                    scheduleNextBlink()
                }
            }
            return
        }
        untilBlink -= h
        if (untilBlink > 0f) return
        if (canBlink()) {
            blinkT = 0f
            doubleBlinkPending = random.nextFloat() < 0.18f
        } else {
            scheduleNextBlink()
        }
    }

    private fun canBlink(): Boolean =
        value[Eye.BLINK] > 0.05f && value[Eye.OPEN_L] > 0.22f && value[Eye.OPEN_R] > 0.22f && abs(value[Eye.SMILE]) < 0.5f

    private fun scheduleNextBlink() {
        val rate = value[Eye.BLINK].coerceIn(0.1f, 3f)
        untilBlink = (2.2f + random.nextFloat() * 3.4f) / rate
    }

    // ---------------------------------------------------------------- output

    /** 0 = open, 1 = fully closed by a blink. */
    fun blinkAmount(): Float = if (blinkT < 0f) 0f else sin(PI.toFloat() * blinkT.coerceIn(0f, 1f))

    /** Raw spring value of a parameter (no blink applied). */
    operator fun get(index: Int): Float = value[index]

    /** Eyelid opening including the blink. */
    fun open(left: Boolean): Float =
        (value[if (left) Eye.OPEN_L else Eye.OPEN_R] * (1f - blinkAmount())).coerceIn(0f, 1.6f)

    fun size(left: Boolean): Float = value[if (left) Eye.SIZE_L else Eye.SIZE_R].coerceIn(0.5f, 1.6f)

    fun tilt(left: Boolean): Float = value[if (left) Eye.TILT_L else Eye.TILT_R].coerceIn(-1f, 1f)

    fun gazeX(): Float = gazeX
    fun gazeY(): Float = gazeY

    /** Small high-frequency offsets for trembling eyes (fraction of eye size). */
    fun shiverX(): Float = value[Eye.TREMBLE] * 0.045f * sin(time * 61f)
    fun shiverY(): Float = value[Eye.TREMBLE] * 0.03f * sin(time * 73f + 1.7f)

    /** True once every parameter is within [epsilon] of its target and still. */
    fun isSettled(epsilon: Float = 0.01f): Boolean {
        for (i in 0 until Eye.COUNT) {
            if (abs(target.values[i] - value[i]) > epsilon || abs(velocity[i]) > epsilon) return false
        }
        return true
    }

    companion object {
        private const val MAX_STEP = 1f / 120f
        private const val BLINK_SECONDS = 0.17f
        private const val GAZE_OMEGA = 30f
        private const val GAZE_ZETA = 0.82f

        private val OMEGA = FloatArray(Eye.COUNT) { 10f }.also {
            for (i in intArrayOf(Eye.OPEN_L, Eye.OPEN_R, Eye.SIZE_L, Eye.SIZE_R, Eye.TILT_L, Eye.TILT_R, Eye.PUPIL)) it[i] = 24f
            for (i in intArrayOf(Eye.SQUINT, Eye.SMILE)) it[i] = 17f
            for (i in intArrayOf(Eye.GAZE_X, Eye.GAZE_Y, Eye.SPREAD)) it[i] = 14f
            for (i in intArrayOf(Eye.BLUSH, Eye.WET, Eye.TEAR, Eye.SWEAT)) it[i] = 5.5f
        }
        private val ZETA = FloatArray(Eye.COUNT) { 1f }.also {
            // Slightly under-damped: lids and pupils overshoot a touch and settle - jelly, not a slider.
            for (i in intArrayOf(Eye.OPEN_L, Eye.OPEN_R, Eye.SIZE_L, Eye.SIZE_R, Eye.PUPIL)) it[i] = 0.58f
            for (i in intArrayOf(Eye.TILT_L, Eye.TILT_R)) it[i] = 0.7f
            for (i in intArrayOf(Eye.SQUINT, Eye.SMILE)) it[i] = 0.78f
        }
    }
}
