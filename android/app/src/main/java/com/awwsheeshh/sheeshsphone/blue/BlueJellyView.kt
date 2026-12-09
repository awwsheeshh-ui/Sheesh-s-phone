package com.awwsheeshh.sheeshsphone.blue

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import android.os.SystemClock
import android.view.Choreographer
import android.view.View
import com.awwsheeshh.sheeshsphone.RumiCharacterView
import org.json.JSONObject
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.random.Random

/**
 * BLUE's floating renderer: a translucent jelly body with a glowing core, a spring-driven eye rig
 * and fx/props, drawn natively on a Canvas (no WebView, no bitmaps). Implements the same
 * [RumiCharacterView] contract the shared controllers already drive, so music/video/typing/
 * charging reactions reach BLUE through the existing infrastructure — but he *expresses* them
 * with his own eyes, body language and animation presets.
 */
class BlueJellyView(context: Context) : View(context), RumiCharacterView, BluePresetHost {

    private val rig = BlueEyeRig(seed = 11L)
    override val body = BlueJellyBody()

    private var currentExpression = "idle"
    private var currentProp = "none"
    private var currentPose = "float"
    private var overrideId: String? = null
    private var overrideUntilMs = 0L

    override var studyMode: Boolean = false
        set(value) { field = value; refreshExpression() }
    override var batteryFriendly: Boolean = false
    override var intensityScale: Float = 1f
    override var expression: String
        get() = currentExpression
        set(value) { currentExpression = value; refreshExpression() }
    override var prop: String
        get() = currentProp
        set(value) { currentProp = value; refreshExpression() }
    override var pose: String
        get() = currentPose
        set(value) { currentPose = value; refreshExpression() }

    /** Resolved BLUE expression id currently shown (after overrides). */
    var activeExpressionId: String = "idle"
        private set

    // ---- animation loop -------------------------------------------------
    private var wantRunning = false
    private var running = false
    private var lastFrameNanos = 0L
    private var skipToggle = false
    private val pending = ArrayList<Pair<Float, () -> Unit>>()
    private var clock = 0f
    private val spontaneous = Random(5L)
    private var nextSpontaneousAt = 4f
    private var released = false

    private val frameCallback = object : Choreographer.FrameCallback {
        override fun doFrame(frameTimeNanos: Long) {
            if (!running) return
            Choreographer.getInstance().postFrameCallback(this)
            if (batteryFriendly) { skipToggle = !skipToggle; if (skipToggle) return }
            val dt = if (lastFrameNanos == 0L) 0.016f else min(0.05f, (frameTimeNanos - lastFrameNanos) / 1e9f)
            lastFrameNanos = frameTimeNanos
            advance(dt)
            invalidate()
        }
    }

    init {
        setBackgroundColor(Color.TRANSPARENT)
        setLayerType(LAYER_TYPE_HARDWARE, null)
        isFocusable = false
        isClickable = false
        body.onLand = { speed -> if (speed > 140f) rig.lookAt(0f, 0.4f, 0.5f) }
        refreshExpression()
    }

    /** One simulation step; also called directly by tests/previews. */
    internal fun advance(dt: Float) {
        clock += dt
        if (overrideId != null && SystemClock.uptimeMillis() >= overrideUntilMs) { overrideId = null; refreshExpression() }
        var i = 0
        while (i < pending.size) {
            if (pending[i].first <= clock) { val job = pending.removeAt(i); job.second() } else i++
        }
        body.update(dt, rig.spec, currentPose, intensityScale)
        rig.update(dt)
        // BLUE can't sit still: now and then he hops on his own (not asleep, not studying).
        if (clock >= nextSpontaneousAt) {
            nextSpontaneousAt = clock + (5f + spontaneous.nextFloat() * 5f) / max(0.5f, intensityScale)
            val calm = rig.spec.id in CALM_IDS || currentPose == "curl"
            if (!calm && body.hop <= 0f && abs(body.motionVx) + abs(body.motionVy) < 1f) {
                if (spontaneous.nextInt(3) == 0) BluePreset.WOBBLE.run(this) else body.hopUp(70f + 50f * spontaneous.nextFloat())
            }
        }
    }

    private fun refreshExpression() {
        val id = overrideId ?: BlueExpressions.resolve(currentExpression, currentProp, studyMode)
        activeExpressionId = id
        rig.setExpression(BlueExpressions.get(id))
        invalidate()
    }

    // ---- RumiCharacterView ------------------------------------------------
    override fun setWardrobeProfile(profile: JSONObject?) {
        // BLUE has no wardrobe: the call is accepted and ignored so shared code can stay generic.
    }

    override fun startAnimation() {
        wantRunning = true
        if (running || released || !isAttachedToWindow) return
        running = true; lastFrameNanos = 0L
        Choreographer.getInstance().postFrameCallback(frameCallback)
    }

    override fun stopAnimation() {
        wantRunning = false
        running = false
        Choreographer.getInstance().removeFrameCallback(frameCallback)
    }

    /** Rumi's name for an impact bounce; BLUE answers with a squishy boing. */
    override fun bounceOnImpact() { BluePreset.BOING.run(this) }

    // ---- BLUE-specific interaction API (used by the service) --------------
    fun setMotion(vx: Float, vy: Float) { body.motionVx = vx; body.motionVy = vy }

    /** Touch: ripples the jelly at the touch point and makes the eyes look at it. */
    fun poke(xFraction: Float, yFraction: Float) {
        val angle = Math.atan2((yFraction - 0.55f).toDouble(), (xFraction - 0.5f).toDouble()).toFloat()
        body.poke(angle + PI.toFloat(), 4f)
        rig.lookAt((xFraction - 0.5f) * 2f, (yFraction - 0.5f) * 2f, 0.9f)
    }

    /** Edge impact during a throw; the reaction depends on how hard it was. */
    fun onThrowImpact(nx: Float, ny: Float, intensity: Float) {
        body.impact(nx, ny, intensity)
        val level = BlueImpactLevel.of(intensity)
        level.expression?.let { showExpression(it, level.holdMs) }
    }

    fun playPreset(id: String): Boolean { val p = BluePreset.byId(id) ?: return false; p.run(this); return true }

    override fun later(delayMs: Long, action: () -> Unit) { pending.add((clock + delayMs / 1000f) to action) }

    override fun showExpression(id: String, holdMs: Long) {
        if (!BlueExpressions.has(id)) return
        overrideId = id
        overrideUntilMs = SystemClock.uptimeMillis() + holdMs
        refreshExpression()
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        if (wantRunning) startAnimation()
    }

    override fun onDetachedFromWindow() {
        super.onDetachedFromWindow()
        running = false
        Choreographer.getInstance().removeFrameCallback(frameCallback)
    }

    /** Permanently stop; the service calls this on teardown/mascot switch. */
    fun release() {
        released = true
        stopAnimation()
        pending.clear()
        body.onLand = null
    }

    // ---- painting -----------------------------------------------------------
    private val fill = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
    private val stroke = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeCap = Paint.Cap.ROUND; strokeJoin = Paint.Join.ROUND }
    private val bodyPath = Path()
    private val eyePath = Path()
    private val lidPath = Path()
    private val tmpPath = Path()
    private val matrix = Matrix()
    private val rect = RectF()

    private fun radialPaint(cx: Float, cy: Float, r: Float, inner: Int, outer: Int): Paint {
        fill.shader = RadialGradient(cx, cy, r, inner, outer, Shader.TileMode.CLAMP)
        return fill
    }

    private fun buildBody() {
        val n = BlueJellyBody.N
        val px = FloatArray(n); val py = FloatArray(n)
        for (i in 0 until n) {
            val a = i.toFloat() / n * 2f * PI.toFloat()
            val s = sin(a); val c = cos(a)
            val bx = c * RX * (1f + 0.08f * max(0f, s)) + max(0f, -s) * 5f
            val by = s * (if (s > 0f) RY_DOWN else RY_UP)
            val k = 1f + body.radial[i]
            px[i] = CX + bx * k; py[i] = CY + by * k
        }
        bodyPath.reset()
        bodyPath.moveTo(px[0], py[0])
        for (i in 0 until n) {
            val p0 = (i + n - 1) % n; val p2 = (i + 1) % n; val p3 = (i + 2) % n
            bodyPath.cubicTo(
                px[i] + (px[p2] - px[p0]) / 6f, py[i] + (py[p2] - py[p0]) / 6f,
                px[p2] - (px[p3] - px[i]) / 6f, py[p2] - (py[p3] - py[i]) / 6f,
                px[p2], py[p2]
            )
        }
        bodyPath.close()
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        if (width == 0 || height == 0) return
        val s = min(width, height) / 200f * 0.9f
        canvas.save()
        canvas.translate(width / 2f - 100f * s, height / 2f - 100f * s)
        canvas.scale(s, s)
        drawFrame(canvas)
        canvas.restore()
    }

    private fun drawFrame(c: Canvas) {
        val spec = rig.spec
        val core = rig.core; val shell = rig.shell
        val mid = floatArrayOf((core[0] + shell[0]) / 2f, (core[1] + shell[1]) / 2f, (core[2] + shell[2]) / 2f)
        val lift = max(0f, body.hop) + body.bob + (if (currentPose == "peek") -10f else 0f)
        val coreX = 100f + sin(rig.time * 0.6f) * 10f
        val coreY = 124f + cos(rig.time * 0.45f) * 7f

        // contact shadow
        fill.shader = null
        fill.color = Color.argb(((clampF(0.22f - max(0f, body.hop) * 0.0009f, 0.06f, 0.22f)) * 255).toInt(), 25, 35, 70)
        rect.set(100f - max(30f, 52f - max(0f, body.hop) * 0.25f), GROUND_Y + 0f, 100f + max(30f, 52f - max(0f, body.hop) * 0.25f), GROUND_Y + 12f)
        c.drawOval(rect, fill)

        c.save()
        c.translate(100f, GROUND_Y - lift)
        c.rotate(body.lean.x + body.spin.x)
        c.rotate(body.stretchAngDeg)
        c.scale(1f + body.stretch.x, 1f / (1f + body.stretch.x))
        c.rotate(-body.stretchAngDeg)
        c.scale(body.scaleX, body.scaleY)
        c.translate(-100f, -GROUND_Y)

        buildBody()
        // shell + translucent depth
        c.drawPath(bodyPath, radialPaint(coreX, coreY - 14f, 112f, BlueColors.argb(core), BlueColors.argb(shell)).also {
            it.shader = RadialGradient(coreX, coreY - 14f, 112f,
                intArrayOf(BlueColors.argb(core), BlueColors.argb(mid), BlueColors.argb(shell)), floatArrayOf(0f, 0.55f, 1f), Shader.TileMode.CLAMP)
        })
        c.save()
        c.clipPath(bodyPath)
        // the glowing core drifts inside the jelly
        c.drawCircle(coreX, coreY, 58f, radialPaint(coreX, coreY, 58f, BlueColors.argb(core, 0.9f), BlueColors.argb(core, 0f)))
        fill.shader = null; fill.color = BlueColors.argb(core, 0.34f)
        rect.set(48f, 153f, 152f, 171f); c.drawOval(rect, fill)
        // soft specular + gloss
        c.save(); c.translate(130f, 62f); c.rotate(-18f); c.scale(32f, 15f)
        c.drawCircle(0f, 0f, 1f, radialPaint(0f, 0f, 1f, Color.argb(158, 255, 255, 255), Color.argb(0, 255, 255, 255))); c.restore()
        fill.shader = null; fill.color = Color.argb(128, 255, 255, 255)
        c.save(); c.translate(60f, 72f); c.rotate(-38f); rect.set(-9f, -5f, 9f, 5f); c.drawOval(rect, fill); c.restore()
        if (spec.blush > 0.01f) {
            val a = clampF(spec.blush, 0f, 1f)
            for ((bx, by) in listOf(62f to 121f, 136f to 113f)) {
                c.save(); c.translate(bx, by); c.scale(17f, 9f)
                c.drawCircle(0f, 0f, 1f, radialPaint(0f, 0f, 1f, Color.argb((217 * a).toInt(), 255, 122, 168), Color.argb(0, 255, 122, 168))); c.restore()
            }
        }
        c.restore()
        fill.shader = null
        stroke.shader = null; stroke.color = BlueColors.argb(shell, 0.55f); stroke.strokeWidth = 2f
        c.drawPath(bodyPath, stroke)

        drawEye(c, true, rig.leftShape())
        drawEye(c, false, rig.rightShape())
        drawProp(c)
        c.restore()
        drawFx(c, spec.fx)
    }

    private fun drawEye(c: Canvas, left: Boolean, shape: BlueEyeShape) {
        val baseX = if (left) EYE_LX else EYE_RX
        val baseY = if (left) EYE_LY else EYE_RY
        val sgn = if (left) 1f else -1f
        val w = EYE_W * shape.width
        val open = max(0.05f, shape.open * (1f - 0.94f * rig.blink))
        val hh = max(2.2f, EYE_H * open)
        val r = min(w / 2f, hh / 2f)
        val cx = baseX + rig.gazeX * 4.2f + body.lagX.x
        val cy = baseY + rig.gazeY * 3.2f + body.lagY.x + shape.dy * EYE_H
        eyePath.reset()
        rect.set(-w / 2f, -hh / 2f, w / 2f, hh / 2f)
        eyePath.addRoundRect(rect, r, r, Path.Direction.CW)
        if (shape.lidDrop > 0.005f || abs(shape.lidSlant) > 0.005f) {
            lidPath.reset(); lidPath.addRect(-60f, -120f, 60f, 0f, Path.Direction.CW)
            matrix.reset(); matrix.postRotate(shape.lidSlant * 24f * sgn); matrix.postTranslate(0f, -hh / 2f + shape.lidDrop * hh)
            lidPath.transform(matrix)
            eyePath.op(lidPath, Path.Op.DIFFERENCE)
        }
        if (shape.squint > 0.01f) {
            val rad = w * 0.62f
            tmpPath.reset(); tmpPath.addCircle(0f, hh / 2f - shape.squint * hh * 0.95f + rad, rad, Path.Direction.CW)
            eyePath.op(tmpPath, Path.Op.DIFFERENCE)
        }
        c.save()
        c.translate(cx, cy); c.rotate(shape.tilt)
        fill.shader = null; fill.color = 0xFF0B0B0E.toInt()
        c.drawPath(eyePath, fill)
        c.clipPath(eyePath)
        val k = min(1f, shape.width)
        val gx = rig.gazeX * w * 0.1f; val gy = rig.gazeY * hh * 0.06f
        fill.color = 0xFFE6ECFB.toInt()
        c.drawCircle(w * 0.035f + gx, -0.26f * hh + gy, 4.6f * shape.shine * k, fill)
        c.drawCircle(-w * 0.18f + gx, -0.02f * hh + gy, 2.2f * shape.shine * k, fill)
        c.restore()
    }

    private fun star(c: Canvas, x: Float, y: Float, s: Float, alpha: Float, color: Int = Color.WHITE) {
        tmpPath.reset()
        tmpPath.moveTo(x, y - s); tmpPath.quadTo(x, y, x + s, y); tmpPath.quadTo(x, y, x, y + s)
        tmpPath.quadTo(x, y, x - s, y); tmpPath.quadTo(x, y, x, y - s); tmpPath.close()
        fill.shader = null; fill.color = (color and 0x00FFFFFF) or ((clampF(alpha, 0f, 1f) * 255).toInt() shl 24)
        c.drawPath(tmpPath, fill)
    }

    private fun drawDrop(c: Canvas, x: Float, y: Float, alpha: Float, size: Float) {
        tmpPath.reset()
        tmpPath.moveTo(x, y - size); tmpPath.quadTo(x + size * 0.8f, y, x, y + size * 0.6f); tmpPath.quadTo(x - size * 0.8f, y, x, y - size); tmpPath.close()
        fill.shader = null; fill.color = Color.argb((clampF(alpha, 0f, 1f) * 230).toInt(), 207, 234, 255)
        c.drawPath(tmpPath, fill)
    }

    private fun phase(k: Float, speed: Float): Float = (((rig.time * speed + k) % 1f) + 1f) % 1f
    private fun fade(p: Float): Float = sin(p * PI.toFloat())

    private fun drawFx(c: Canvas, fx: BlueFx) {
        val s = min(width, height) / 200f * 0.9f
        c.save()
        c.translate(width / 2f - 100f * s, height / 2f - 100f * s); c.scale(s, s)
        val t = rig.time
        stroke.shader = null; stroke.strokeCap = Paint.Cap.ROUND
        when (fx) {
            BlueFx.QUESTION -> {
                c.save(); c.translate(150f, 34f + sin(t * 3f) * 2f); c.rotate(sin(t * 2f) * 8f)
                stroke.color = 0xFFDFE8FF.toInt(); stroke.strokeWidth = 4f
                tmpPath.reset(); tmpPath.moveTo(-6f, -6f); tmpPath.quadTo(-6f, -14f, 1f, -14f); tmpPath.quadTo(8f, -14f, 8f, -7f); tmpPath.quadTo(8f, -2f, 1f, 1f); tmpPath.lineTo(1f, 5f)
                c.drawPath(tmpPath, stroke); fill.shader = null; fill.color = 0xFFDFE8FF.toInt(); c.drawCircle(1f, 12f, 1.6f, fill); c.restore()
            }
            BlueFx.EXCLAIM -> {
                val k = 1f + max(0f, sin(t * 9f)) * 0.1f
                c.save(); c.translate(152f, 36f); c.scale(k, k); fill.shader = null; fill.color = Color.WHITE
                rect.set(-3f, -15f, 3f, 3f); c.drawRoundRect(rect, 3f, 3f, fill); c.drawCircle(0f, 9f, 3.4f, fill); c.restore()
            }
            BlueFx.SWEAT -> { val p = phase(0f, 0.55f); drawDrop(c, 150f, 52f + p * 26f, fade(p), 7f) }
            BlueFx.TEAR -> { val p = phase(0f, 0.4f); drawDrop(c, 70f, 112f + p * 40f, fade(p), 5f) }
            BlueFx.ZZZ -> for (k in floatArrayOf(0f, 0.33f, 0.66f)) {
                val p = phase(k, 0.28f)
                c.save(); c.translate(142f + p * 18f, 56f - p * 40f); val z = 0.7f + p * 0.7f; c.scale(z, z)
                stroke.color = Color.argb((fade(p) * 255).toInt(), 233, 240, 255); stroke.strokeWidth = 2.4f
                tmpPath.reset(); tmpPath.moveTo(-4f, -3f); tmpPath.lineTo(4f, -3f); tmpPath.lineTo(-4f, 4f); tmpPath.lineTo(4f, 4f)
                c.drawPath(tmpPath, stroke); c.restore()
            }
            BlueFx.STEAM -> for (k in floatArrayOf(0f, 0.5f)) {
                val p = phase(k, 0.9f); fill.shader = null; fill.color = Color.argb((fade(p) * 140).toInt(), 255, 255, 255)
                c.drawCircle(54f + k * 92f, 36f - p * 18f, 4f + p * 6f, fill)
            }
            BlueFx.HEARTS -> for (k in floatArrayOf(0f, 0.5f)) {
                val p = phase(k, 0.45f); val hs = 1.6f - p * 0.4f
                c.save(); c.translate(60f + k * 80f + sin(p * 6f) * 6f, 52f - p * 36f); c.scale(hs, hs)
                tmpPath.reset(); tmpPath.moveTo(0f, 4f); tmpPath.cubicTo(-8f, -2f, -5f, -8f, 0f, -4f); tmpPath.cubicTo(5f, -8f, 8f, -2f, 0f, 4f); tmpPath.close()
                fill.shader = null; fill.color = Color.argb((fade(p) * 255).toInt(), 255, 156, 205); c.drawPath(tmpPath, fill); c.restore()
            }
            BlueFx.NOTES -> for (k in floatArrayOf(0f, 0.5f)) {
                val p = phase(k, 0.5f)
                c.save(); c.translate(150f - k * 100f + sin(p * 7f) * 5f, 60f - p * 42f)
                val a = (fade(p) * 255).toInt()
                fill.shader = null; fill.color = Color.argb(a, 255, 255, 255); stroke.color = fill.color; stroke.strokeWidth = 2f
                c.save(); c.rotate(-20f); rect.set(-4f, 3f, 4f, 9f); c.drawOval(rect, fill); c.restore()
                tmpPath.reset(); tmpPath.moveTo(3.6f, 5f); tmpPath.lineTo(3.6f, -9f); tmpPath.quadTo(10f, -6f, 8f, 0f)
                c.drawPath(tmpPath, stroke); c.restore()
            }
            BlueFx.SPARKLE -> for ((i, k) in floatArrayOf(0f, 0.34f, 0.67f).withIndex()) {
                val p = phase(k, 0.7f)
                star(c, floatArrayOf(48f, 152f, 100f)[i], floatArrayOf(50f, 46f, 24f)[i], 3f + fade(p) * 5f, fade(p))
            }
            BlueFx.STARS -> for (i in 0..2) { val a = t * 4f + i * 2.09f; star(c, 100f + cos(a) * 46f, 30f + sin(a) * 9f, 4f, 0.95f, 0xFFFFE27A.toInt()) }
            BlueFx.SCREEN -> {
                fill.shader = null; fill.color = Color.argb(((0.16f + 0.1f * abs(sin(t * 7.3f) * sin(t * 2.1f))) * 255).toInt(), 159, 227, 255)
                rect.set(42f, 108f, 158f, 128f); c.drawOval(rect, fill)
            }
            BlueFx.NONE -> Unit
        }
        c.restore()
    }

    private fun drawProp(c: Canvas) {
        val t = rig.time
        when (currentProp) {
            "headphones" -> {
                stroke.color = 0xFF2B2F55.toInt(); stroke.strokeWidth = 7f
                tmpPath.reset(); tmpPath.moveTo(26f, 108f); tmpPath.cubicTo(20f, -14f, 180f, -14f, 174f, 108f)
                c.drawPath(tmpPath, stroke)
                for (x in floatArrayOf(14f, 166f)) {
                    rect.set(x, 94f, x + 20f, 132f)
                    fill.shader = null; fill.color = 0xFF8A7CE0.toInt(); c.drawRoundRect(rect, 10f, 10f, fill)
                    stroke.strokeWidth = 3f; c.drawRoundRect(rect, 10f, 10f, stroke)
                    fill.color = Color.argb(115, 255, 255, 255); rect.set(x + 4f, 99f, x + 9f, 113f); c.drawRoundRect(rect, 2.5f, 2.5f, fill)
                }
            }
            "popcorn" -> {
                c.save(); c.translate(0f, sin(t * 5f) * 0.8f)
                fill.shader = null
                fill.color = 0xFFFFF6D8.toInt(); c.drawCircle(134f, 122f, 7f, fill); c.drawCircle(158f, 123f, 7f, fill)
                fill.color = 0xFFFFEFB8.toInt(); c.drawCircle(146f, 119f, 8f, fill)
                tmpPath.reset(); tmpPath.moveTo(126f, 128f); tmpPath.lineTo(166f, 128f); tmpPath.lineTo(162f, 170f); tmpPath.lineTo(130f, 170f); tmpPath.close()
                fill.color = 0xFFE9484F.toInt(); c.drawPath(tmpPath, fill)
                stroke.color = Color.WHITE; stroke.strokeWidth = 4f
                c.drawLine(137f, 128f, 140f, 170f, stroke); c.drawLine(148f, 128f, 148f, 170f, stroke); c.drawLine(159f, 128f, 156f, 170f, stroke)
                c.restore()
            }
            "book" -> {
                tmpPath.reset(); tmpPath.moveTo(56f, 140f); tmpPath.quadTo(78f, 130f, 100f, 140f); tmpPath.quadTo(122f, 130f, 144f, 140f)
                tmpPath.lineTo(144f, 168f); tmpPath.quadTo(122f, 160f, 100f, 168f); tmpPath.quadTo(78f, 160f, 56f, 168f); tmpPath.close()
                fill.shader = null; fill.color = 0xFFF4F1E8.toInt(); c.drawPath(tmpPath, fill)
                stroke.color = 0xFF3D4A7A.toInt(); stroke.strokeWidth = 3f; c.drawPath(tmpPath, stroke); c.drawLine(100f, 140f, 100f, 168f, stroke)
            }
            "graduation_cap" -> {
                c.save(); c.rotate(-8f, 100f, 40f)
                tmpPath.reset(); tmpPath.moveTo(58f, 38f); tmpPath.lineTo(100f, 20f); tmpPath.lineTo(142f, 38f); tmpPath.lineTo(100f, 56f); tmpPath.close()
                fill.shader = null; fill.color = 0xFF26356B.toInt(); c.drawPath(tmpPath, fill)
                tmpPath.reset(); tmpPath.moveTo(78f, 47f); tmpPath.lineTo(78f, 60f); tmpPath.quadTo(100f, 70f, 122f, 60f); tmpPath.lineTo(122f, 47f); tmpPath.close()
                fill.color = 0xFF1D2A57.toInt(); c.drawPath(tmpPath, fill)
                stroke.color = 0xFFFFD35A.toInt(); stroke.strokeWidth = 2.6f; c.drawLine(142f, 38f, 142f, 58f, stroke)
                fill.color = 0xFFFFD35A.toInt(); c.drawCircle(142f, 61f, 3.6f, fill); c.restore()
            }
            "cheer" -> {
                star(c, 40f, 48f, 6f, 0.95f, 0xFFFFE27A.toInt()); star(c, 162f, 40f, 7f, 0.95f, 0xFFFFE27A.toInt()); star(c, 172f, 100f, 4f, 0.9f)
            }
        }
    }

    companion object {
        private const val CX = 100f
        private const val CY = 116f
        private const val RX = 80f
        private const val RY_UP = 80f
        private const val RY_DOWN = 53f
        private const val GROUND_Y = 166f
        private const val EYE_LX = 79.5f
        private const val EYE_LY = 93.9f
        private const val EYE_RX = 119.5f
        private const val EYE_RY = 86.8f
        private const val EYE_W = 22f
        private const val EYE_H = 54f
        private val CALM_IDS = setOf("sleeping", "sleepy", "focused", "sad", "bored", "dizzy")
    }
}
