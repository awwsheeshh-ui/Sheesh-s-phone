package com.awwsheeshh.sheeshsphone.blue

import com.awwsheeshh.sheeshsphone.ScreenSpaceBounce

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.random.Random

/**
 * Platform-free model of BLUE: eye rig, jelly body physics, throw physics and animation presets.
 * No android.* import on purpose, so all of it is covered by plain JVM unit tests and the same
 * numbers drive the Canvas renderer ([BlueJellyView]) and the web design panel (blue-art.js).
 */
internal fun clampF(v: Float, lo: Float, hi: Float): Float = if (v < lo) lo else if (v > hi) hi else v

/** Semi-implicit damped spring; sub-stepped so large frame gaps cannot blow it up. */
class Spring(var x: Float = 0f, var v: Float = 0f) {
    fun step(target: Float, k: Float, c: Float, dt: Float) {
        var left = dt
        while (left > 0f) {
            val h = min(left, 1f / 120f)
            v += ((target - x) * k - v * c) * h
            x += v * h
            left -= h
        }
    }
}

/* ------------------------------------------------------------------ colour */
/** HSL helpers for the "living" colour: a bright core that leads and a darker shell that lags. */
object BlueColors {
    fun rgb(color: Int): FloatArray = floatArrayOf(((color shr 16) and 255).toFloat(), ((color shr 8) and 255).toFloat(), (color and 255).toFloat())
    fun argb(rgb: FloatArray, alpha: Float = 1f): Int =
        (Math.round(clampF(alpha, 0f, 1f) * 255) shl 24) or (Math.round(clampF(rgb[0], 0f, 255f)) shl 16) or (Math.round(clampF(rgb[1], 0f, 255f)) shl 8) or Math.round(clampF(rgb[2], 0f, 255f))

    private fun toHsl(c: FloatArray): FloatArray {
        val r = c[0] / 255f; val g = c[1] / 255f; val b = c[2] / 255f
        val mx = max(r, max(g, b)); val mn = min(r, min(g, b)); val l = (mx + mn) / 2f
        var h = 0f; var s = 0f
        if (mx != mn) {
            val d = mx - mn
            s = if (l > 0.5f) d / (2f - mx - mn) else d / (mx + mn)
            h = when (mx) { r -> (g - b) / d + (if (g < b) 6f else 0f); g -> (b - r) / d + 2f; else -> (r - g) / d + 4f } / 6f
        }
        return floatArrayOf(h, s, l)
    }

    private fun fromHsl(h: Float, s: Float, l: Float): FloatArray {
        if (s == 0f) return floatArrayOf(l * 255f, l * 255f, l * 255f)
        val q = if (l < 0.5f) l * (1 + s) else l + s - l * s
        val p = 2 * l - q
        fun k(t0: Float): Float {
            val t = ((t0 % 1f) + 1f) % 1f
            return when {
                t < 1f / 6f -> p + (q - p) * 6f * t
                t < 0.5f -> q
                t < 2f / 3f -> p + (q - p) * (2f / 3f - t) * 6f
                else -> p
            }
        }
        return floatArrayOf(k(h + 1f / 3f) * 255f, k(h) * 255f, k(h - 1f / 3f) * 255f)
    }

    /** mid colour -> (core, shell). */
    fun tones(mid: FloatArray): Pair<FloatArray, FloatArray> {
        val (h, s, l) = toHsl(mid).let { Triple(it[0], it[1], it[2]) }
        return fromHsl(h, clampF(s * 0.85f, 0f, 1f), clampF(l + 0.2f, 0f, 0.88f)) to
            fromHsl((h + 0.992f) % 1f, clampF(s * 1.1f, 0f, 1f), clampF(l - 0.2f, 0.05f, 1f))
    }
}

/* -------------------------------------------------------------------- eyes */
/**
 * The reusable eye-expression engine. Give it an expression and it animates every parameter
 * with springs (slight overshoot = soft, squishy transitions), blinks on its own schedule,
 * moves the gaze according to the expression's [BlueGaze] mode and lets callers point the eyes
 * somewhere ([lookAt]) for a moment — e.g. toward a touch.
 */
class BlueEyeRig(seed: Long = 7L, start: BlueExpression = BlueExpressions.IDLE) {
    private val rnd = Random(seed)
    var spec: BlueExpression = start
        private set
    private val l = Array(BlueEyeShape.FIELDS) { Spring(start.left.toArray()[it]) }
    private val r = Array(BlueEyeShape.FIELDS) { Spring(start.right.toArray()[it]) }
    private val gx = Spring(); private val gy = Spring()
    private var gazeTx = 0f; private var gazeTy = 0f; private var gazeClock = 0f
    private var overrideX = 0f; private var overrideY = 0f; private var overrideUntil = -1f
    private var blinkClock = 1.5f; private var blinkPhase = -1f
    var time = 0f; private set
    var blink = 0f; private set
    val gazeX: Float get() = gx.x
    val gazeY: Float get() = gy.x
    val core: FloatArray
    val shell: FloatArray

    init {
        val (c, s) = BlueColors.tones(BlueColors.rgb(start.color)); core = c; shell = s
    }

    fun setExpression(e: BlueExpression) { spec = e }
    fun lookAt(x: Float, y: Float, seconds: Float = 1.2f) { overrideX = clampF(x, -1f, 1f); overrideY = clampF(y, -1f, 1f); overrideUntil = time + seconds }
    fun leftShape(): BlueEyeShape = BlueEyeShape.fromArray(FloatArray(BlueEyeShape.FIELDS) { l[it].x })
    fun rightShape(): BlueEyeShape = BlueEyeShape.fromArray(FloatArray(BlueEyeShape.FIELDS) { r[it].x })

    fun update(dt: Float) {
        time += dt
        val s = spec
        val lt = s.left.toArray(); val rt = s.right.toArray()
        for (i in 0 until BlueEyeShape.FIELDS) { l[i].step(lt[i], 260f, 20f, dt); r[i].step(rt[i], 260f, 20f, dt) }
        val (tc, ts) = BlueColors.tones(BlueColors.rgb(s.color))
        val kc = min(1f, dt * 9f); val ks = min(1f, dt * 3.2f)
        for (i in 0..2) { core[i] += (tc[i] - core[i]) * kc; shell[i] += (ts[i] - shell[i]) * ks }
        gazeClock -= dt
        if (s.gaze == BlueGaze.SPIN) { val a = time * 9f; gazeTx = cos(a) * 0.8f; gazeTy = sin(a) * 0.8f }
        else if (time < overrideUntil) { gazeTx = overrideX; gazeTy = overrideY }
        else if (gazeClock <= 0f) {
            pickGaze(s.gaze)
            gazeClock = s.gaze.everySec * (0.6f + rnd.nextFloat() * 0.8f)
        }
        gx.step(gazeTx, 320f, 26f, dt); gy.step(gazeTy, 320f, 26f, dt)
        gx.x = clampF(gx.x, -1.2f, 1.2f); gy.x = clampF(gy.x, -1.2f, 1.2f)
        if (blinkPhase < 0f) {
            blinkClock -= dt; blink = 0f
            if (s.blink > 0f && blinkClock <= 0f) { blinkPhase = 0f; blinkClock = s.blink * (0.6f + rnd.nextFloat() * 0.8f) }
        } else {
            blinkPhase += dt / (if (s.id == "sleepy") 0.5f else 0.17f)
            blink = sin(clampF(blinkPhase, 0f, 1f) * PI.toFloat())
            if (blinkPhase >= 1f) { blinkPhase = -1f; blink = 0f }
        }
    }

    private fun rr() = rnd.nextFloat() * 2f - 1f
    private fun pickGaze(g: BlueGaze) {
        when (g) {
            BlueGaze.FORWARD -> { gazeTx = 0f; gazeTy = 0f }
            BlueGaze.DOWN -> { gazeTx = 0f; gazeTy = 0.7f }
            BlueGaze.SIDE -> { gazeTx = 0.8f; gazeTy = 0.1f }
            BlueGaze.UP -> { gazeTx = 0.1f; gazeTy = -0.7f }
            BlueGaze.SHY -> { gazeTx = -0.7f; gazeTy = 0.55f }
            BlueGaze.WANDER -> { gazeTx = rr() * 0.8f; gazeTy = rr() * 0.5f }
            BlueGaze.INSPECT -> { gazeTx = (if (rnd.nextBoolean()) -1f else 1f) * (0.5f + rnd.nextFloat() * 0.5f); gazeTy = rr() * 0.6f }
            BlueGaze.DART -> { gazeTx = rr() * 0.9f; gazeTy = rr() * 0.7f }
            BlueGaze.SCAN -> { gazeTx = rr(); gazeTy = rr() * 0.15f }
            BlueGaze.SPIN -> Unit
        }
    }
}

/* -------------------------------------------------------------------- body */
/**
 * Jelly body: volume-preserving squash/stretch springs, a lean spring, a hop with gravity, a
 * directional "motion stretch", eyes that float inside the body (lag), and a ring of 12 coupled
 * outline springs that ripple when the body is poked or lands. All of it settles by itself.
 */
class BlueJellyBody {
    companion object {
        const val N = 12
        const val GRAVITY = 640f
    }
    val sq = Spring(); val lean = Spring(); val stretch = Spring(); val spin = Spring()
    val lagX = Spring(); val lagY = Spring()
    var hop = 0f; var hopV = 0f
    var stretchAngDeg = 0f
    var bob = 0f
    var jitter = 0f
    var time = 0f; private set
    val radial = FloatArray(N); val radialV = FloatArray(N)
    /** Pixels/second of the overlay window, set by drag/throw code; drives stretch and eye lag. */
    var motionVx = 0f; var motionVy = 0f
    /** Called when a hop lands; argument is the landing speed. */
    var onLand: ((Float) -> Unit)? = null

    fun kick(angle: Float, strength: Float) {
        for (i in 0 until N) radialV[i] -= cos(i.toFloat() / N * 2f * PI.toFloat() - angle) * strength * 9f
    }

    fun poke(angle: Float, strength: Float) { kick(angle, strength); sq.v += strength * 0.9f }
    fun hopUp(v: Float) { hopV = max(hopV, v); hop = max(hop, 0.01f) }

    /** Wall/edge impact: squash flat against the surface, ripple at the contact point. */
    fun impact(nx: Float, ny: Float, intensity: Float) {
        val i = clampF(intensity, 0f, 1.5f)
        sq.v += i * 7f * (if (abs(ny) >= abs(nx)) 1f else -0.6f)
        stretchAngDeg = Math.toDegrees(atan2(ny, nx).toDouble()).toFloat()
        stretch.v -= i * 2.2f
        kick(atan2(-ny, -nx), i * 5f)
        lean.v += -nx * i * 90f
    }

    fun update(dt: Float, spec: BlueExpression, pose: String, energyScale: Float) {
        time += dt
        val e = spec.energy * energyScale
        val poseSq = when (pose) { "sit" -> 0.07f; "curl" -> 0.2f; else -> 0f }
        val chew = if (spec.chew > 0f) sin(time * 11f) * 0.05f else 0f
        val breath = sin(time * 2f * PI.toFloat() * (0.5f + 0.25f * e)) * 0.018f * (0.5f + e * 0.5f)
        sq.step(spec.squash + poseSq + breath + chew, 190f, 9f, dt)
        lean.step(spec.bodyTilt + (if (pose == "peek") 12f else 0f) + sin(time * 1.3f) * 1.5f * e, 120f, 7f, dt)
        if (pose == "cheer" && hop <= 0.01f && hopV <= 0f) { hopV = 150f; hop = 0.01f }
        if (hop > 0f || hopV > 0f) {
            hopV -= GRAVITY * dt; hop += hopV * dt
            if (hop <= 0f) {
                val v = -hopV; hop = 0f; hopV = 0f
                sq.v += v * 0.012f; kick(PI.toFloat() / 2f, v * 0.0016f)
                onLand?.invoke(v)
            }
        }
        val sp = hypot(motionVx, motionVy)
        if (sp > 1f) stretchAngDeg = Math.toDegrees(atan2(motionVy, motionVx).toDouble()).toFloat()
        stretch.step(clampF(sp / 1700f, 0f, 0.34f), 260f, 13f, dt)
        lagX.step(-motionVx * 0.004f, 150f, 10f, dt); lagY.step(-motionVy * 0.004f, 150f, 10f, dt)
        spin.step(0f, 70f, 8f, dt)
        var left = dt
        while (left > 0f) {
            val h = min(left, 1f / 120f)
            val jit = (if (spec.wobble > 0.9f) (spec.wobble - 0.9f) * 0.012f else 0f) + jitter
            for (i in 0 until N) {
                val a = radial[(i + N - 1) % N]; val c = radial[(i + 1) % N]
                radialV[i] += ((-radial[i]) * 170f + (a + c - 2f * radial[i]) * 80f - radialV[i] * 6.5f) * h
                if (jit > 0f) radialV[i] += sin(time * 38f + i * 1.9f) * jit * 600f * h
            }
            for (i in 0 until N) radial[i] = clampF(radial[i] + radialV[i] * h, -0.3f, 0.3f)
            left -= h
        }
        bob = sin(time * 2f * PI.toFloat() * (0.8f + 0.35f * e)) * (1.6f + 1.7f * e) * (if (pose == "sit" || pose == "curl") 0.3f else 1f)
        jitter = max(0f, jitter - dt * 0.05f)
    }

    /** Volume-preserving scale factors: wider when squashed, taller when stretched. */
    val scaleY: Float get() = clampF(1f - sq.x, 0.55f, 1.45f)
    val scaleX: Float get() = 1f / scaleY
}

/* ------------------------------------------------------------------- throw */
/** Pure 2-D throw: air drag, elastic edge bounces, impact reports for squash & reactions. */
class BlueThrowPhysics(
    var minX: Float, var maxX: Float, var minY: Float, var maxY: Float,
    private val restitution: Float = ScreenSpaceBounce.BLUE_RESTITUTION,
    private val drag: Float = 2.1f
) {
    class Impact(val nx: Float, val ny: Float, val intensity: Float)

    var x = 0f; var y = 0f; var vx = 0f; var vy = 0f
    var active = false; private set
    val speed: Float get() = hypot(vx, vy)

    fun launch(x: Float, y: Float, vx: Float, vy: Float) {
        this.x = x; this.y = y; this.vx = vx; this.vy = vy; active = true
    }

    fun stop() { active = false; vx = 0f; vy = 0f }

    /** Advance by [dt] seconds; returns the strongest impact of this step, if any. */
    fun step(dt: Float): Impact? {
        if (!active) return null
        val damp = exp(-drag * dt)
        vx *= damp; vy *= damp
        x += vx * dt; y += vy * dt
        var hitX = 0f
        var hitY = 0f
        var normalSpeedSquared = 0f
        if (x < minX) { x = minX; hitX = 1f; normalSpeedSquared += vx * vx; vx = if (abs(vx) < MIN_BOUNCE) 0f else -vx * restitution }
        else if (x > maxX) { x = maxX; hitX = -1f; normalSpeedSquared += vx * vx; vx = if (abs(vx) < MIN_BOUNCE) 0f else -vx * restitution }
        if (y < minY) { y = minY; hitY = 1f; normalSpeedSquared += vy * vy; vy = if (abs(vy) < MIN_BOUNCE) 0f else -vy * restitution }
        else if (y > maxY) { y = maxY; hitY = -1f; normalSpeedSquared += vy * vy; vy = if (abs(vy) < MIN_BOUNCE) 0f else -vy * restitution }
        val hit = if (hitX != 0f || hitY != 0f) Impact(hitX, hitY, clampF(kotlin.math.sqrt(normalSpeedSquared) / REFERENCE_SPEED, 0f, 1.5f)) else null
        if (speed < SETTLE_SPEED) stop()
        return hit
    }

    companion object {
        const val REFERENCE_SPEED = 2600f
        const val MIN_BOUNCE = 90f
        const val SETTLE_SPEED = 28f
    }
}

/** How hard BLUE hit something decides how he reacts. */
enum class BlueImpactLevel(val expression: String?, val holdMs: Long) {
    SOFT(null, 0L), MEDIUM("surprised", 700L), HARD("dizzy", 1700L);

    companion object {
        fun of(intensity: Float): BlueImpactLevel = when {
            intensity < 0.22f -> SOFT
            intensity < 0.6f -> MEDIUM
            else -> HARD
        }
    }
}

/* ----------------------------------------------------------------- presets */
/** What a preset may do to the live mascot. Implemented by [BlueJellyView]. */
interface BluePresetHost {
    val body: BlueJellyBody
    fun later(delayMs: Long, action: () -> Unit)
    fun showExpression(id: String, holdMs: Long)
}

/** BLUE's animation presets. Mirrors PRESETS in web/js/blue-art.js. */
enum class BluePreset(val id: String, val label: String) {
    BOUNCE("bounce", "Bounce") {
        override fun run(h: BluePresetHost) { h.body.hopUp(190f); h.later(520) { h.body.hopUp(150f) }; h.later(960) { h.body.hopUp(105f) } }
    },
    WOBBLE("wobble", "Wobble") {
        override fun run(h: BluePresetHost) { h.body.lean.v += 220f; h.body.poke(0f, 5f); h.later(300) { h.body.poke(PI.toFloat(), 4f) } }
    },
    BOING("boing", "Boing") {
        override fun run(h: BluePresetHost) { h.body.sq.v += 6f; h.later(160) { h.body.hopUp(260f) } }
    },
    MELT("melt", "Melt") {
        override fun run(h: BluePresetHost) { h.body.sq.x = 0.3f; h.body.sq.v = 0.4f; h.later(500) { h.body.hopUp(110f) } }
    },
    SPIN("spin", "Spin-pop") {
        override fun run(h: BluePresetHost) { h.body.spin.v = 2600f; h.body.hopUp(170f) }
    },
    SHIVER("shiver", "Shiver") {
        override fun run(h: BluePresetHost) { h.body.jitter = 0.07f; h.showExpression("nervous", 1400L) }
    },
    PEEK("peek", "Peek-a-boo") {
        override fun run(h: BluePresetHost) { h.body.sq.x = 0.34f; h.later(550) { h.body.hopUp(230f); h.showExpression("surprised", 900L) } }
    };

    abstract fun run(h: BluePresetHost)

    companion object {
        fun byId(id: String?): BluePreset? = values().firstOrNull { it.id == id }
    }
}
