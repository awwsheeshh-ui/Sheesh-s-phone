package com.awwsheeshh.sheeshsphone.grey

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import android.os.SystemClock
import android.view.View
import android.view.animation.LinearInterpolator
import com.awwsheeshh.sheeshsphone.RumiCharacterView
import org.json.JSONObject
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin

/**
 * GREY's floating body: a native Canvas renderer with its own animation system.
 *
 * It satisfies the shared [RumiCharacterView] contract, so the existing floating
 * service, behaviour engine, animation controller and toolkit drive it without
 * knowing which mascot is on screen, and additionally implements
 * [GreyInteractionTarget] for GREY's drag / throw / poke physics.
 *
 * Nothing here is shared with Rumi's renderer. The pieces:
 *  - [GreyEyeController] + [GreyEyeRenderer]: springs, blinks, gaze, lids.
 *  - [GreyJellyBody]: squash, stretch, shear, wobbling outline, hops.
 *  - [GreyColorController]: heart-to-skin emotional colour.
 *  - [GreyAnimationPresets]: per-expression idle motion.
 */
class GreyOverlayView(context: Context) : View(context), RumiCharacterView, GreyInteractionTarget {

    // ------------------------------------------------------------ shared contract

    private var contextualExpression = GreyExpression.NORMAL

    override var expression: String = "idle"
        set(value) {
            field = if (studyMode) "focused" else value
            refreshContextualExpression()
        }

    override var prop: String = "none"
        set(value) {
            field = if (studyMode) "graduation_cap" else value
            refreshContextualExpression()
        }

    override var pose: String = "float"
        set(value) {
            field = if (studyMode) "sit" else value
            refreshContextualExpression()
        }

    override var studyMode: Boolean = false
        set(value) {
            field = value
            if (value) {
                expression = "focused"
                prop = "graduation_cap"
                pose = "sit"
            }
            refreshContextualExpression()
        }

    override var batteryFriendly: Boolean = false

    override var intensityScale: Float = 1f
        set(value) {
            field = value
            body.intensity = value
        }

    /** GREY does not wear Rumi's wardrobe: appearance is his own and fixed. */
    override fun setWardrobeProfile(profile: JSONObject?) = Unit

    // ------------------------------------------------------------------ model

    private val eyes = GreyEyeController()
    private val colors = GreyColorController()
    private val body = GreyJellyBody()
    private val eyeRenderer = GreyEyeRenderer()

    private var transientExpression: GreyExpression? = null
    private var transientUntilMs = 0L
    private var shownExpression = GreyExpression.NORMAL

    private var animator: ValueAnimator? = null
    private var lastFrameNs = 0L
    private var lastDrawMs = 0L
    private var timeSec = 0f
    private var untilShiver = 0f

    private var grabbed = false
    private var flying = false
    private var lastDragAtMs = 0L

    // mouth springs: curve -1 (frown) .. 1 (smile), open 0..1
    private val mouthCurve = Spring(omega = 16f, zeta = 0.6f)
    private val mouthOpen = Spring(omega = 16f, zeta = 0.7f)

    // antennae lag behind the body (secondary motion)
    private val antennaL = Spring(omega = 11f, zeta = 0.22f)
    private val antennaR = Spring(omega = 10f, zeta = 0.2f)

    // ----------------------------------------------------------------- paints

    private val fill = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
    private val line = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
    }
    private val bodyPath = Path()
    private val tmp = Path()
    private val rectF = RectF()
    private val pts = FloatArray(BODY_POINTS * 2)

    init {
        setWillNotDraw(false)
        setLayerType(LAYER_TYPE_HARDWARE, null)
        applyExpressionTargets(GreyExpression.NORMAL, snap = true)
    }

    // -------------------------------------------------------------- expressions

    private fun refreshContextualExpression() {
        contextualExpression = GreyExpressionResolver.resolve(expression, prop, pose, studyMode)
        updateShownExpression()
    }

    private fun updateShownExpression() {
        val now = SystemClock.uptimeMillis()
        if (transientExpression != null && now >= transientUntilMs) transientExpression = null
        val next = transientExpression ?: contextualExpression
        if (next != shownExpression) {
            shownExpression = next
            applyExpressionTargets(next, snap = false)
        }
    }

    private fun applyExpressionTargets(next: GreyExpression, snap: Boolean) {
        eyes.setExpression(next)
        colors.setExpression(next)
        GreyAnimationPresets.apply(body, GreyAnimationPresets.forExpression(next), intensityScale)
        val (curve, open) = mouthFor(next)
        mouthCurve.target = curve
        mouthOpen.target = open
        if (snap) {
            mouthCurve.snap(curve)
            mouthOpen.snap(open)
        }
    }

    private fun mouthFor(e: GreyExpression): Pair<Float, Float> = when (e) {
        GreyExpression.HAPPY, GreyExpression.MUSIC -> 0.85f to 0f
        GreyExpression.LOVE, GreyExpression.PLAYFUL -> 0.6f to 0f
        GreyExpression.EATING -> 0.5f to 0.35f
        GreyExpression.NORMAL, GreyExpression.CURIOUS, GreyExpression.WATCHING -> 0.2f to 0f
        GreyExpression.SAD -> -0.8f to 0f
        GreyExpression.ANGRY -> -0.45f to 0f
        GreyExpression.NERVOUS, GreyExpression.CONFUSED, GreyExpression.DIZZY -> -0.2f to 0f
        GreyExpression.SURPRISED -> 0f to 1f
        GreyExpression.SLEEPY -> 0f to 0.35f
        GreyExpression.EMBARRASSED -> 0.1f to 0f
        else -> 0f to 0f
    }

    override fun currentGreyExpression(): GreyExpression = shownExpression

    override fun showTransient(expression: GreyExpression, durationMs: Long) {
        transientExpression = expression
        transientUntilMs = SystemClock.uptimeMillis() + durationMs
        updateShownExpression()
    }

    // ------------------------------------------------------------ interactions

    override fun onGrab() {
        grabbed = true
        GreyAnimationPresets.react(body, GreyReaction.GRAB)
        eyes.kick(Eye.OPEN_L, 12f)
        eyes.kick(Eye.OPEN_R, 12f)
        eyes.lookAt(0f, -0.6f, 0.8f)
    }

    override fun onDrag(vx: Float, vy: Float) {
        lastDragAtMs = SystemClock.uptimeMillis()
        body.setMotion(vx, vy, stretchGain = DRAG_GAIN, maxStretch = DRAG_MAX)
        // He looks where he is being taken.
        val n = max(1f, kotlin.math.hypot(vx, vy))
        eyes.lookAt(vx / n * 0.8f, vy / n * 0.6f, 0.25f)
    }

    override fun onRelease() {
        grabbed = false
        body.endMotion(overshoot = true)
        eyes.releaseLook()
    }

    override fun onThrown(vx: Float, vy: Float) {
        grabbed = false
        flying = true
        showTransient(GreyExpression.SURPRISED, 700L)
        body.setMotion(vx, vy, FLIGHT_GAIN, FLIGHT_MAX)
    }

    override fun onFlight(vx: Float, vy: Float) {
        body.setMotion(vx, vy, FLIGHT_GAIN, FLIGHT_MAX)
        val n = max(1f, kotlin.math.hypot(vx, vy))
        eyes.lookAt(vx / n * 0.9f, vy / n * 0.7f, 0.2f)
    }

    override fun onImpact(impact: GreyImpact) {
        body.impact(impact.intensity, impact.nx, impact.ny)
        val cls = impact.impactClass
        showTransient(cls.expression, cls.reactionMs)
        eyes.blinkNow()
        if (cls == GreyImpactClass.HARD) {
            eyes.kick(Eye.SIZE_L, 14f)
            eyes.kick(Eye.SIZE_R, -14f)
        }
    }

    override fun onFlightEnd() {
        flying = false
        body.endMotion(overshoot = true)
        GreyAnimationPresets.react(body, GreyReaction.SETTLE)
        eyes.releaseLook()
    }

    override fun onPoke() {
        GreyAnimationPresets.react(body, GreyReaction.POKE)
        eyes.kick(Eye.OPEN_L, 16f)
        eyes.kick(Eye.OPEN_R, 16f)
        eyes.blinkNow()
    }

    override fun onDizzy() {
        GreyAnimationPresets.react(body, GreyReaction.DIZZY_SPIN)
        showTransient(GreyExpression.DIZZY, 2400L)
    }

    override fun lookAt(nx: Float, ny: Float, holdSeconds: Float) = eyes.lookAt(nx, ny, holdSeconds)

    // --------------------------------------------------------------- lifecycle

    override fun startAnimation() {
        if (animator != null) return
        lastFrameNs = 0L
        animator = ValueAnimator.ofFloat(0f, 1f).apply {
            duration = 1000L
            repeatCount = ValueAnimator.INFINITE
            interpolator = LinearInterpolator()
            addUpdateListener {
                val nowMs = SystemClock.uptimeMillis()
                val minFrameMs = if (batteryFriendly) 55L else 16L
                if (nowMs - lastDrawMs < minFrameMs) return@addUpdateListener
                lastDrawMs = nowMs
                advance()
                invalidate()
            }
            start()
        }
    }

    override fun stopAnimation() {
        animator?.cancel()
        animator = null
        lastFrameNs = 0L
    }

    override fun bounceOnImpact() {
        // The shared "bounce" hook (edge nudge, dizzy gesture): a medium squash with a wobble.
        body.impact(0.55f, 0f, -1f)
        eyes.blinkNow()
        invalidate()
    }

    fun release() {
        stopAnimation()
    }

    override fun onDetachedFromWindow() {
        stopAnimation()
        super.onDetachedFromWindow()
    }

    private fun advance() {
        val now = System.nanoTime()
        val dt = if (lastFrameNs == 0L) 1f / 60f else ((now - lastFrameNs) / 1e9f).coerceIn(0f, 0.1f)
        lastFrameNs = now
        timeSec += dt
        updateShownExpression()

        if (!grabbed && !flying) {
            // Without a finger on him his stretch relaxes even if the caller never says so.
            body.endMotion(overshoot = false)
        } else if (grabbed && SystemClock.uptimeMillis() - lastDragAtMs > 90L) {
            // A held-still finger sends no move events: let the stretch ease off.
            body.setMotion(0f, 0f, DRAG_GAIN, DRAG_MAX)
        }
        val preset = GreyAnimationPresets.forExpression(shownExpression)
        if (preset.shiverEverySec > 0f) {
            untilShiver -= dt
            if (untilShiver <= 0f) {
                body.shiver(0.8f * intensityScale)
                untilShiver = preset.shiverEverySec
            }
        }
        body.update(dt)
        eyes.update(dt)
        colors.update(dt)
        mouthCurve.step(dt.coerceAtMost(1f / 60f))
        mouthOpen.step(dt.coerceAtMost(1f / 60f))
        antennaL.target = (-(body.shear * 2.2f) - body.tilt * 1.6f - body.stretch * 0.6f * cos(body.dirAngle)).coerceIn(-1f, 1f)
        antennaR.target = antennaL.target * 0.9f
        antennaL.step(dt.coerceAtMost(1f / 60f))
        antennaR.step(dt.coerceAtMost(1f / 60f))
    }

    // ------------------------------------------------------------------ drawing

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val w = width.toFloat()
        val h = height.toFloat()
        if (w <= 0f || h <= 0f) return
        val s = min(w, h)

        canvas.save()
        canvas.translate((w - s) / 2f, (h - s) / 2f)

        val bw = s * 0.62f
        val bh = s * 0.54f
        val cx = s * 0.5f
        val bottom = s * 0.86f
        val hop = body.hopHeight * s * 0.3f

        drawShadow(canvas, cx, bottom, bw, hop)

        canvas.save()
        canvas.translate(cx + body.offsetX * s * 0.45f, bottom + body.offsetY * s * 0.45f - hop)
        canvas.rotate(Math.toDegrees(body.tilt.toDouble()).toFloat())
        val dirDeg = Math.toDegrees(body.dirAngle.toDouble()).toFloat()
        val st = (1f + body.stretch).coerceAtLeast(0.4f)
        canvas.rotate(dirDeg)
        canvas.scale(st, 1f / st.pow(0.85f))
        canvas.rotate(-dirDeg)
        canvas.skew(body.shear, 0f)
        canvas.scale(body.scaleX, body.scaleY)
        canvas.translate(-cx, -bottom)

        val cy = bottom - bh / 2f
        buildBodyPath(cx, cy, bw / 2f, bh / 2f)

        drawAntennae(canvas, cx, cy - bh * 0.46f, bw)
        drawJelly(canvas, cx, cy, bw, bh)

        // face, clipped to the body so blush and eyes live *inside* the jelly
        canvas.save()
        canvas.clipPath(bodyPath)
        val faceY = cy - bh * 0.06f
        eyeRenderer.drawCheeks(canvas, eyes, cx, faceY, bw)
        eyeRenderer.draw(canvas, eyes, cx, faceY, bw, timeSec)
        drawMouth(canvas, cx, faceY + bh * 0.2f, bw)
        canvas.restore()

        drawGloss(canvas, cx, cy, bw, bh)
        drawProp(canvas, cx, cy, bw, bh)
        canvas.restore()

        drawEffects(canvas, cx, bottom - bh, s)
        canvas.restore()
    }

    private fun drawShadow(canvas: Canvas, cx: Float, bottom: Float, bw: Float, hop: Float) {
        val squash = body.scaleX
        val sw = bw * 0.5f * squash * (1f - min(0.5f, hop / (bw * 1.2f)))
        fill.shader = RadialGradient(
            cx, bottom + bw * 0.02f, max(1f, sw),
            intArrayOf(Color.argb(70, 10, 25, 70), Color.argb(0, 10, 25, 70)),
            floatArrayOf(0.3f, 1f), Shader.TileMode.CLAMP
        )
        rectF.set(cx - sw, bottom - bw * 0.035f, cx + sw, bottom + bw * 0.075f)
        canvas.drawOval(rectF, fill)
        fill.shader = null
    }

    /** Gumdrop outline: domed top, slightly flatter and wider base, ringing with the lobe modes. */
    private fun buildBodyPath(cx: Float, cy: Float, rx: Float, ry: Float) {
        val l2 = body.lobe2Amount
        val l3 = body.lobe3Amount
        val phi = body.lobeAngle
        val ripple = 0.012f * intensityScale
        for (i in 0 until BODY_POINTS) {
            val th = (2.0 * PI * i / BODY_POINTS).toFloat()
            val sinT = sin(th)
            val x = rx * cos(th) * (1f + 0.1f * max(0f, sinT))
            val y = ry * sinT * (if (sinT > 0f) 0.9f else 1f)
            val f = 1f + l2 * cos(2f * (th - phi)) + l3 * cos(3f * (th - phi)) + ripple * sin(3f * th + timeSec * 2.1f)
            pts[i * 2] = cx + x * f
            pts[i * 2 + 1] = cy + y * f
        }
        bodyPath.reset()
        // Smooth closed curve through midpoints (quadratic B-spline).
        fun px(i: Int) = pts[(i % BODY_POINTS) * 2]
        fun py(i: Int) = pts[(i % BODY_POINTS) * 2 + 1]
        bodyPath.moveTo((px(0) + px(1)) / 2f, (py(0) + py(1)) / 2f)
        for (i in 1..BODY_POINTS) {
            bodyPath.quadTo(px(i), py(i), (px(i) + px(i + 1)) / 2f, (py(i) + py(i + 1)) / 2f)
        }
        bodyPath.close()
    }

    private fun drawJelly(canvas: Canvas, cx: Float, cy: Float, bw: Float, bh: Float) {
        val core = colors.core
        val mid = colors.mid
        val rim = colors.rim
        // translucent skin: the body is deliberately not fully opaque
        fill.shader = RadialGradient(
            cx, cy - bh * 0.12f, bw * 0.72f,
            intArrayOf(
                GreyEyeRenderer.withAlpha(core, 0.96f),
                GreyEyeRenderer.withAlpha(mid, 0.9f),
                GreyEyeRenderer.withAlpha(rim, 0.92f)
            ),
            floatArrayOf(0f, 0.62f, 1f), Shader.TileMode.CLAMP
        )
        canvas.drawPath(bodyPath, fill)
        fill.shader = null

        canvas.save()
        canvas.clipPath(bodyPath)
        // light gathers at the bottom of a jelly (caustic)
        fill.shader = RadialGradient(
            cx, cy + bh * 0.46f, bw * 0.5f,
            intArrayOf(GreyEyeRenderer.withAlpha(core, 0.55f), GreyEyeRenderer.withAlpha(core, 0f)),
            floatArrayOf(0f, 1f), Shader.TileMode.CLAMP
        )
        rectF.set(cx - bw * 0.5f, cy + bh * 0.1f, cx + bw * 0.5f, cy + bh * 0.62f)
        canvas.drawOval(rectF, fill)
        fill.shader = null

        // emotional bloom: a ring of the new heart colour travelling outward through the body
        val bloom = colors.bloom
        if (bloom > 0.01f) {
            val r = bw * (0.15f + (1f - bloom) * 0.75f)
            line.color = GreyEyeRenderer.withAlpha(core, 0.7f * bloom)
            line.strokeWidth = bw * 0.05f * (0.4f + bloom)
            canvas.drawCircle(cx, cy - bh * 0.05f, r, line)
        }
        // video flicker: the screen light plays on the skin
        if (eyes[Eye.SCREEN] > 0.3f) {
            val flicker = 0.12f + 0.08f * sin(timeSec * 11f) * sin(timeSec * 4.1f)
            fill.color = Color.argb((flicker * 255).toInt().coerceIn(0, 255), 190, 240, 255)
            canvas.drawPath(bodyPath, fill)
        }
        canvas.restore()

        // soft rim light
        line.color = GreyEyeRenderer.withAlpha(core, 0.55f)
        line.strokeWidth = max(1.5f, bw * 0.014f)
        canvas.drawPath(bodyPath, line)
    }

    private fun drawGloss(canvas: Canvas, cx: Float, cy: Float, bw: Float, bh: Float) {
        // main specular streak
        line.color = Color.argb(150, 255, 255, 255)
        line.strokeWidth = bw * 0.045f
        rectF.set(cx - bw * 0.36f, cy - bh * 0.42f, cx + bw * 0.1f, cy - bh * 0.02f)
        canvas.drawArc(rectF, 200f, 70f, false, line)
        fill.color = Color.argb(190, 255, 255, 255)
        canvas.drawCircle(cx - bw * 0.37f, cy - bh * 0.08f, bw * 0.022f, fill)
        // secondary glint, lower right
        line.color = Color.argb(70, 255, 255, 255)
        line.strokeWidth = bw * 0.025f
        rectF.set(cx + bw * 0.1f, cy + bh * 0.05f, cx + bw * 0.4f, cy + bh * 0.42f)
        canvas.drawArc(rectF, 330f, 50f, false, line)
    }

    private fun drawAntennae(canvas: Canvas, cx: Float, topY: Float, bw: Float) {
        for (side in intArrayOf(-1, 1)) {
            val spring = if (side < 0) antennaL else antennaR
            val baseX = cx + side * bw * 0.16f
            val len = bw * 0.22f
            val lean = spring.value * 0.9f + side * 0.28f
            val tipX = baseX + sin(lean) * len
            val tipY = topY - cos(lean) * len + bw * 0.03f
            line.color = colors.rim
            line.strokeWidth = bw * 0.028f
            tmp.reset()
            tmp.moveTo(baseX, topY + bw * 0.04f)
            tmp.quadTo(baseX + sin(lean * 0.4f) * len * 0.5f, topY - len * 0.45f, tipX, tipY)
            canvas.drawPath(tmp, line)
            val glowR = bw * 0.075f
            fill.shader = RadialGradient(
                tipX, tipY, glowR,
                intArrayOf(Color.WHITE, GreyEyeRenderer.withAlpha(colors.core, 0.9f), GreyEyeRenderer.withAlpha(colors.mid, 0f)),
                floatArrayOf(0f, 0.45f, 1f), Shader.TileMode.CLAMP
            )
            canvas.drawCircle(tipX, tipY, glowR, fill)
            fill.shader = null
        }
    }

    private fun drawMouth(canvas: Canvas, cx: Float, y: Float, bw: Float) {
        val curve = mouthCurve.value.coerceIn(-1f, 1f)
        val open = mouthOpen.value.coerceIn(0f, 1f)
        val half = bw * 0.055f * (1f + 0.4f * abs(curve))
        val ink = Color.parseColor("#14285A")
        if (open > 0.08f) {
            fill.color = ink
            rectF.set(cx - half * 0.7f, y - half * 0.2f, cx + half * 0.7f, y - half * 0.2f + half * (0.5f + 1.3f * open))
            canvas.drawOval(rectF, fill)
            fill.color = Color.parseColor("#FF8FB0")
            rectF.set(cx - half * 0.4f, y + half * 0.2f * open, cx + half * 0.4f, y + half * 0.2f * open + half * 0.5f * open)
            canvas.drawOval(rectF, fill)
        }
        line.color = GreyEyeRenderer.withAlpha(ink, 1f - open * 0.9f)
        line.strokeWidth = max(1.6f, bw * 0.017f)
        val wobble = if (shownExpression == GreyExpression.NERVOUS) sin(timeSec * 40f) * half * 0.12f else 0f
        tmp.reset()
        tmp.moveTo(cx - half, y + wobble)
        tmp.quadTo(cx, y + curve * half * 1.1f - wobble, cx + half, y + wobble)
        canvas.drawPath(tmp, line)
    }

    private fun drawProp(canvas: Canvas, cx: Float, cy: Float, bw: Float, bh: Float) {
        when {
            prop == "headphones" || shownExpression == GreyExpression.MUSIC -> drawHeadphones(canvas, cx, cy, bw, bh)
            prop == "graduation_cap" || studyMode -> drawCap(canvas, cx, cy - bh * 0.5f, bw)
            prop == "torch" -> {
                fill.shader = RadialGradient(
                    cx + bw * 0.5f, cy - bh * 0.3f, bw * 0.28f,
                    intArrayOf(Color.argb(230, 255, 245, 190), Color.argb(0, 255, 245, 190)),
                    floatArrayOf(0f, 1f), Shader.TileMode.CLAMP
                )
                canvas.drawCircle(cx + bw * 0.5f, cy - bh * 0.3f, bw * 0.28f, fill)
                fill.shader = null
            }
        }
    }

    /** GREY's headphones are glossy gel cups with a soft band, pulsing to the beat. */
    private fun drawHeadphones(canvas: Canvas, cx: Float, cy: Float, bw: Float, bh: Float) {
        val beat = 1f + 0.06f * sin(timeSec * 2f * PI.toFloat() * 1.9f)
        line.color = Color.parseColor("#2A2F66")
        line.strokeWidth = bw * 0.04f
        rectF.set(cx - bw * 0.5f, cy - bh * 0.62f, cx + bw * 0.5f, cy + bh * 0.2f)
        canvas.drawArc(rectF, 190f, 160f, false, line)
        for (side in intArrayOf(-1, 1)) {
            val x = cx + side * bw * 0.5f
            val y = cy - bh * 0.14f
            fill.shader = RadialGradient(
                x - side * bw * 0.01f, y - bw * 0.03f, bw * 0.14f * beat,
                intArrayOf(Color.parseColor("#FFB6F2"), Color.parseColor("#B063E6"), Color.parseColor("#4B2A98")),
                floatArrayOf(0f, 0.55f, 1f), Shader.TileMode.CLAMP
            )
            rectF.set(x - bw * 0.075f * beat, y - bw * 0.12f * beat, x + bw * 0.075f * beat, y + bw * 0.12f * beat)
            canvas.drawOval(rectF, fill)
            fill.shader = null
            fill.color = Color.argb(180, 255, 255, 255)
            canvas.drawCircle(x - bw * 0.02f, y - bw * 0.05f, bw * 0.018f, fill)
        }
    }

    private fun drawCap(canvas: Canvas, cx: Float, topY: Float, bw: Float) {
        fill.color = Color.parseColor("#3C3F9E")
        tmp.reset()
        tmp.moveTo(cx - bw * 0.3f, topY + bw * 0.02f)
        tmp.lineTo(cx, topY - bw * 0.1f)
        tmp.lineTo(cx + bw * 0.3f, topY + bw * 0.02f)
        tmp.lineTo(cx, topY + bw * 0.14f)
        tmp.close()
        canvas.drawPath(tmp, fill)
        line.color = Color.parseColor("#FFD66B")
        line.strokeWidth = bw * 0.018f
        canvas.drawLine(cx + bw * 0.3f, topY + bw * 0.02f, cx + bw * 0.33f, topY + bw * 0.2f, line)
    }

    /** Floating symbols that go with a mood: notes, hearts, zzz. Positioned in view space, not on the body. */
    private fun drawEffects(canvas: Canvas, cx: Float, topY: Float, s: Float) {
        when (shownExpression) {
            GreyExpression.MUSIC -> for (i in 0 until 3) {
                val phase = ((timeSec * 0.5f + i / 3f) % 1f)
                val x = cx + (i - 1) * s * 0.2f + sin(phase * 6f + i) * s * 0.03f
                val y = topY + s * 0.05f - phase * s * 0.3f
                glyph(canvas, "♪", x, y, s * 0.11f, Color.argb(((1f - phase) * 230).toInt(), 255, 220, 255))
            }
            GreyExpression.LOVE -> for (i in 0 until 3) {
                val phase = ((timeSec * 0.45f + i / 3f) % 1f)
                glyph(canvas, "♥", cx + (i - 1) * s * 0.18f, topY + s * 0.1f - phase * s * 0.28f, s * 0.1f, Color.argb(((1f - phase) * 230).toInt(), 255, 110, 170))
            }
            GreyExpression.SLEEPING -> for (i in 0 until 2) {
                val phase = ((timeSec * 0.3f + i / 2f) % 1f)
                glyph(canvas, "z", cx + s * 0.2f + phase * s * 0.1f, topY + s * 0.1f - phase * s * 0.25f, s * (0.07f + 0.04f * i), Color.argb(((1f - phase) * 220).toInt(), 230, 240, 255))
            }
            else -> Unit
        }
    }

    private val glyphPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        textAlign = Paint.Align.CENTER
        isFakeBoldText = true
    }

    private fun glyph(canvas: Canvas, text: String, x: Float, y: Float, size: Float, color: Int) {
        glyphPaint.textSize = size
        glyphPaint.color = color
        canvas.drawText(text, x, y, glyphPaint)
    }

    companion object {
        private const val BODY_POINTS = 40

        // Stretch per px/s of velocity: a drag only leans a little, a throw stretches a lot.
        private const val DRAG_GAIN = 0.00008f
        private const val DRAG_MAX = 0.16f
        private const val FLIGHT_GAIN = 0.00015f
        private const val FLIGHT_MAX = 0.45f
    }
}
