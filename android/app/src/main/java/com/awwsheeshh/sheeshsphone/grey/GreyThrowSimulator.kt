package com.awwsheeshh.sheeshsphone.grey

import com.awwsheeshh.sheeshsphone.ScreenSpaceBounce

import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min

/** A surface hit during a throw: [intensity] is 0..1, ([nx], [ny]) the surface normal. */
class GreyImpact(val intensity: Float, val nx: Float, val ny: Float) {
    val impactClass: GreyImpactClass get() = GreyImpactClass.forIntensity(intensity)
}

/** Screen-space limits for the top-left corner of GREY's window, in pixels. */
class GreyBounds(val minX: Float, val maxX: Float, val minY: Float, val maxY: Float) {
    init {
        require(maxX >= minX && maxY >= minY) { "Bounds must not be inverted" }
    }
}

/**
 * Physics of a thrown GREY (window coordinates). Pure Kotlin.
 *
 * GREY floats, so there is no gravity: after release he coasts, slowing with
 * air drag, and rebounds off the screen edges with a high restitution
 * (0.86 vs. Rumi's 0.24 restitution), losing a little energy on each hit.
 * [step] reports every edge impact so the renderer can squash the jelly body
 * and the service can pick a reaction by intensity. The simulation always
 * terminates: below [stopSpeed] it stops, and [maxBounces] caps pathological
 * bouncing in tiny bounds.
 */
class GreyThrowSimulator(
    private val restitution: Float = ScreenSpaceBounce.GREY_RESTITUTION,
    private val dragPerSecond: Float = 1.5f,
    private val stopSpeed: Float = 45f,
    private val maxSpeed: Float = 7000f,
    private val referenceImpactSpeed: Float = 2600f,
    private val maxBounces: Int = 24
) {
    var x = 0f
        private set
    var y = 0f
        private set
    var vx = 0f
        private set
    var vy = 0f
        private set
    var active = false
        private set
    var bounces = 0
        private set

    private var bounds = GreyBounds(0f, 0f, 0f, 0f)

    val speed: Float get() = hypot(vx, vy)

    fun launch(startX: Float, startY: Float, velocityX: Float, velocityY: Float, within: GreyBounds) {
        bounds = within
        x = startX.coerceIn(within.minX, within.maxX)
        y = startY.coerceIn(within.minY, within.maxY)
        val s = hypot(velocityX, velocityY)
        val k = if (s > maxSpeed) maxSpeed / s else 1f
        vx = velocityX * k
        vy = velocityY * k
        bounces = 0
        active = speed > stopSpeed
    }

    /** Update the bounds without restarting (rotation, toolkit close). */
    fun setBounds(within: GreyBounds) {
        bounds = within
        x = x.coerceIn(within.minX, within.maxX)
        y = y.coerceIn(within.minY, within.maxY)
    }

    fun cancel() {
        active = false
        vx = 0f
        vy = 0f
    }

    /** Advance by [dtSeconds]; returns the impact if an edge was hit this step. */
    fun step(dtSeconds: Float): GreyImpact? {
        if (!active) return null
        val dt = dtSeconds.coerceIn(0f, 0.05f)

        val damp = max(0f, 1f - dragPerSecond * dt)
        vx *= damp
        vy *= damp
        x += vx * dt
        y += vy * dt

        var impact: GreyImpact? = null
        var hitNx = 0f
        var hitNy = 0f
        var normalSpeed = 0f

        if (x < bounds.minX) {
            x = bounds.minX; normalSpeed = max(normalSpeed, abs(vx)); vx = abs(vx) * restitution; hitNx = 1f
        } else if (x > bounds.maxX) {
            x = bounds.maxX; normalSpeed = max(normalSpeed, abs(vx)); vx = -abs(vx) * restitution; hitNx = -1f
        }
        if (y < bounds.minY) {
            y = bounds.minY; normalSpeed = max(normalSpeed, abs(vy)); vy = abs(vy) * restitution; hitNy = 1f
        } else if (y > bounds.maxY) {
            y = bounds.maxY; normalSpeed = max(normalSpeed, abs(vy)); vy = -abs(vy) * restitution; hitNy = -1f
        }
        if (hitNx != 0f || hitNy != 0f) {
            bounces++
            impact = GreyImpact(min(1f, normalSpeed / referenceImpactSpeed), hitNx, hitNy)
        }

        if (speed < stopSpeed || bounces >= maxBounces) {
            active = false
            vx = 0f
            vy = 0f
        }
        return impact
    }
}
