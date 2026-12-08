package com.awwsheeshh.sheeshsphone.grey

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt

/** A damped spring with explicit velocity, integrated semi-implicitly. */
class Spring(var omega: Float, var zeta: Float, var value: Float = 0f) {
    var target: Float = value
    var velocity: Float = 0f

    fun step(h: Float) {
        val accel = omega * omega * (target - value) - 2f * zeta * omega * velocity
        velocity += accel * h
        value += velocity * h
    }

    fun kick(delta: Float) {
        velocity += delta
    }

    fun snap(v: Float) {
        value = v
        target = v
        velocity = 0f
    }

    fun isSettled(eps: Float): Boolean = abs(target - value) < eps && abs(velocity) < eps
}

/**
 * How hard something hit, and how GREY feels about it.
 * Thresholds are on a 0..1 intensity where 1 is a full-speed wall hit.
 */
enum class GreyImpactClass(val expression: GreyExpression, val reactionMs: Long) {
    /** A gentle bump: giggly. */
    SOFT(GreyExpression.HAPPY, 1400L),

    /** A proper bounce: startled, then fine. */
    MEDIUM(GreyExpression.SURPRISED, 1500L),

    /** A hard slam: dazed. */
    HARD(GreyExpression.DIZZY, 2200L);

    companion object {
        fun forIntensity(intensity: Float): GreyImpactClass = when {
            intensity < 0.28f -> SOFT
            intensity < 0.62f -> MEDIUM
            else -> HARD
        }
    }
}

/**
 * GREY's jelly body: a bundle of springs that the renderer turns into a
 * wobbling, squashing, stretching blob. Pure Kotlin, no Android types, so the
 * behaviour is unit-testable.
 *
 * Model (all dimensionless; 1 = the view's rest size):
 *  - [squash]: volume-preserving vertical stretch (+ taller & thinner, - flatter & wider).
 *  - [stretch] along [dirAngle]: area-preserving stretch toward a movement direction.
 *  - [shear]: sideways lean, so the top of the body lags behind the bottom.
 *  - [tilt]: rotation in radians.
 *  - [offsetX], [offsetY]: body displacement inside the window (poke, hop).
 *  - two outline "lobe" modes that ring after every impact, so the *outline*
 *    wobbles, not just the whole shape.
 *
 * The springs are deliberately under-damped (zeta 0.1-0.3): GREY should be
 * visibly bouncier than Rumi and take several oscillations to settle.
 */
class GreyJellyBody {

    // Breathing / idle motion, set from the active animation preset.
    var breathAmp = 0.025f
    var breathHz = 0.45f
    var swayAmp = 0.03f
    var swayHz = 0.3f
    var bobAmp = 0.025f
    var hopEverySec = 0f
    var hopStrength = 0.6f
    var droop = 0f

    /** Multiplies every idle amplitude (Rumi's animation-intensity setting). */
    var intensity = 1f

    private val squashSpring = Spring(omega = 17f, zeta = 0.2f)
    private val stretchSpring = Spring(omega = 15f, zeta = 0.24f)
    private val shearSpring = Spring(omega = 13f, zeta = 0.22f)
    private val tiltSpring = Spring(omega = 12f, zeta = 0.3f)
    private val offsetXSpring = Spring(omega = 14f, zeta = 0.3f)
    private val offsetYSpring = Spring(omega = 14f, zeta = 0.3f)
    private val lobe2 = Spring(omega = 15f, zeta = 0.09f)
    private val lobe3 = Spring(omega = 23f, zeta = 0.07f)

    // hop (ballistic) state, in units of view height
    private var hopY = 0f
    private var hopV = 0f
    private var hopping = false

    private var time = 0f
    private var untilHop = 2.5f
    private var lobePhase = 0f
    private var dirAngleValue = 0f
    private var lastImpactAt = -10f

    // ------------------------------------------------------------------ input

    /**
     * The body struck a surface with normal ([nx], [ny]) (pointing away from the
     * surface). [intensity] is 0..1. Compresses along the normal, then rebounds
     * past rest and rings.
     */
    fun impact(intensity: Float, nx: Float = 0f, ny: Float = -1f) {
        val i = intensity.coerceIn(0f, 1f)
        if (i <= 0.01f) return
        val len = max(1e-4f, hypot(nx, ny))
        val ux = nx / len
        val uy = ny / len
        // Vertical surface normal (floor/ceiling) flattens the body; a wall makes it tall and thin.
        val vertical = abs(uy)
        squashSpring.kick(-(vertical - (1f - vertical)) * 8.5f * i)
        // Shove the body into the surface, then let it spring back.
        offsetXSpring.kick(-ux * 1.4f * i)
        offsetYSpring.kick(-uy * 1.4f * i)
        lobe2.kick(16f * i)
        lobe3.kick(-11f * i)
        lobePhase = atan2(uy, ux)
        shearSpring.kick(-ux * 4f * i)
        lastImpactAt = time
    }

    /** Drag / flight: stretch toward a velocity (px per second) with a gain. */
    fun setMotion(vx: Float, vy: Float, stretchGain: Float, maxStretch: Float) {
        val speed = hypot(vx, vy)
        if (speed > 120f) {
            val ang = atan2(vy, vx)
            // Shortest-path angle smoothing so the stretch axis never spins the long way round.
            var delta = ang - dirAngleValue
            while (delta > PI) delta -= (2 * PI).toFloat()
            while (delta < -PI) delta += (2 * PI).toFloat()
            dirAngleValue += delta * 0.35f
        }
        stretchSpring.target = min(maxStretch, speed * stretchGain)
        shearSpring.target = (-vx * stretchGain * 0.45f).coerceIn(-maxStretch * 0.5f, maxStretch * 0.5f)
    }

    /** Motion has ended (finger lifted without a throw, or flight finished): recover, with an overshoot. */
    fun endMotion(overshoot: Boolean = true) {
        val hadStretch = stretchSpring.value
        stretchSpring.target = 0f
        shearSpring.target = 0f
        if (overshoot && abs(hadStretch) > 0.02f) {
            // Release the stretched band: snap past rest on the other side, then ring out.
            stretchSpring.kick(-hadStretch * 9f)
            lobe2.kick(hadStretch * 14f)
            squashSpring.kick(hadStretch * 5f)
        }
    }

    /** A fingertip poke: body dents away from the touch, then wobbles back. */
    fun poke(dx: Float, dy: Float, strength: Float = 1f) {
        val len = max(1e-4f, hypot(dx, dy))
        offsetXSpring.kick(-dx / len * 1.8f * strength)
        offsetYSpring.kick(-dy / len * 1.8f * strength)
        squashSpring.kick(-3.5f * strength)
        lobe2.kick(10f * strength)
        lobe3.kick(8f * strength)
    }

    /** A bouncy hop: leaves the ground, hangs, lands with a squash. */
    fun hop(strength: Float = 0.6f) {
        if (hopping) return
        hopping = true
        hopV = 2.4f * strength.coerceIn(0.1f, 1.4f)
        squashSpring.kick(-3f * strength) // crouch
    }

    /** A startled jump: tall, thin, wobbling. */
    fun startle(strength: Float = 1f) {
        squashSpring.kick(8f * strength)
        stretchSpring.kick(-3f * strength)
        lobe2.kick(12f * strength)
        lobe3.kick(9f * strength)
        hop(0.45f * strength)
    }

    /** A shiver: fast tiny wobbles without displacement. */
    fun shiver(strength: Float = 1f) {
        lobe3.kick(9f * strength)
        lobe2.kick(-6f * strength)
    }

    // ----------------------------------------------------------------- update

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
        val k = intensity.coerceIn(0.3f, 1.6f)

        // Idle breathing rides on the spring targets so it blends with every reaction.
        squashSpring.target = droop + sin(time * 2f * PI.toFloat() * breathHz) * breathAmp * k
        tiltSpring.target = sin(time * 2f * PI.toFloat() * swayHz) * swayAmp * k
        offsetYSpring.target = -sin(time * 2f * PI.toFloat() * (breathHz * 0.7f) + 0.6f) * bobAmp * k

        if (hopEverySec > 0f && !hopping) {
            untilHop -= h
            if (untilHop <= 0f) {
                hop(hopStrength * k)
                untilHop = hopEverySec * (0.7f + 0.6f * ((sin(time * 12.9898f) * 43758.5453f) % 1f).let { abs(it) })
            }
        }
        if (hopping) stepHop(h)

        squashSpring.step(h)
        stretchSpring.step(h)
        shearSpring.step(h)
        tiltSpring.step(h)
        offsetXSpring.step(h)
        offsetYSpring.step(h)
        lobe2.step(h)
        lobe3.step(h)
    }

    private fun stepHop(h: Float) {
        hopV -= GRAVITY * h
        hopY += hopV * h
        if (hopY <= 0f && hopV < 0f) {
            val landing = (-hopV / 2.4f).coerceIn(0f, 1f)
            hopY = 0f
            impact(landing * 0.8f, 0f, -1f)
            if (landing > 0.35f) {
                hopV = -hopV * 0.42f // jelly rebound
            } else {
                hopV = 0f
                hopping = false
            }
        }
    }

    // ----------------------------------------------------------------- output

    val dirAngle: Float get() = dirAngleValue
    val stretch: Float get() = stretchSpring.value.coerceIn(-0.6f, 0.9f)
    val squash: Float get() = squashSpring.value.coerceIn(-0.55f, 0.7f)
    val shear: Float get() = shearSpring.value.coerceIn(-0.5f, 0.5f)
    val tilt: Float get() = tiltSpring.value.coerceIn(-0.6f, 0.6f)
    val offsetX: Float get() = offsetXSpring.value.coerceIn(-1.2f, 1.2f)
    val offsetY: Float get() = offsetYSpring.value.coerceIn(-1.2f, 1.2f)

    /** Height of a hop in view-heights (0 when grounded). Separate from [offsetY] so the renderer can scale it independently. */
    val hopHeight: Float get() = hopY.coerceIn(0f, 1f)

    /** Radial outline deformation of the two ringing modes, as a fraction of the body radius. */
    val lobe2Amount: Float get() = lobe2.value.coerceIn(-1.2f, 1.2f) * 0.09f
    val lobe3Amount: Float get() = lobe3.value.coerceIn(-1.2f, 1.2f) * 0.07f
    val lobeAngle: Float get() = lobePhase
    val isHopping: Boolean get() = hopping

    /** Vertical scale after the volume-preserving squash. */
    val scaleY: Float get() = (1f + squash).coerceAtLeast(0.35f)

    /** Horizontal scale after the volume-preserving squash. */
    val scaleX: Float get() = 1f / sqrt(scaleY)

    /** Seconds since the last impact; used by the view to time reactions. */
    fun secondsSinceImpact(): Float = time - lastImpactAt

    fun isSettled(eps: Float = 0.02f): Boolean =
        !hopping &&
            abs(squash) < 0.06f &&
            stretchSpring.isSettled(eps) &&
            shearSpring.isSettled(eps) &&
            abs(lobe2.value) < 0.08f && abs(lobe3.value) < 0.08f

    companion object {
        private const val MAX_STEP = 1f / 120f
        private const val GRAVITY = 9.5f
    }
}
