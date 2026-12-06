package com.awwsheeshh.sheeshsphone

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.view.View
import android.view.animation.LinearInterpolator
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

/**
 * Native Canvas renderer faithful to Rumi's SVG design in web/js/companion-art.js
 * (200x200 normalized space, pastel pink cat #ffdce2, chocolate outline #6b463f, teal bow #7ec8c0).
 */
class RumiOverlayView(context: Context) : View(context) {

    var expression: String = "idle"
        set(value) {
            field = value
            invalidate()
        }

    private var phase = 0f
    private var animator: ValueAnimator? = null

    private val strokeColor = Color.parseColor("#6B463F")
    private val furColor = Color.parseColor("#FFDCE2")
    private val furShadeColor = Color.parseColor("#F5C3CE")
    private val innerEarColor = Color.parseColor("#F5A7B8")
    private val bowColor = Color.parseColor("#7EC8C0")
    private val bowLightColor = Color.parseColor("#B6E5DF")
    private val cheekColor = Color.parseColor("#F79DB1")
    private val noseColor = Color.parseColor("#EB849B")
    private val heartColor = Color.parseColor("#F0627F")
    private val mouthFillColor = Color.parseColor("#E36D84")
    private val eyeIrisColor = Color.parseColor("#472C2A")
    private val podOuterColor = Color.parseColor("#C7B8F3")
    private val podInnerColor = Color.parseColor("#2A2442")

    private val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
    private val strokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        color = strokeColor
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
    }
    private val textPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#C7B8F3")
        textAlign = Paint.Align.CENTER
        isFakeBoldText = true
    }

    init {
        setWillNotDraw(false)
        setLayerType(LAYER_TYPE_HARDWARE, null)
    }

    fun startAnimation() {
        if (animator != null) return
        animator = ValueAnimator.ofFloat(0f, (2.0 * PI).toFloat()).apply {
            duration = 3200L
            repeatCount = ValueAnimator.INFINITE
            interpolator = LinearInterpolator()
            addUpdateListener {
                phase = it.animatedValue as Float
                invalidate()
            }
            start()
        }
    }

    fun stopAnimation() {
        animator?.cancel()
        animator = null
    }

    override fun onDetachedFromWindow() {
        stopAnimation()
        super.onDetachedFromWindow()
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val w = width.toFloat()
        val h = height.toFloat()
        if (w <= 0f || h <= 0f) return

        val scale = minOf(w, h) / 200f
        canvas.save()
        canvas.translate((w - 200f * scale) / 2f, (h - 200f * scale) / 2f)
        canvas.scale(scale, scale)

        val bobY = if (expression == "sleeping") sin(phase) * 1.5f else sin(phase) * 3.5f
        val swayDeg = if (expression == "happy" || expression == "love") sin(phase * 2f) * 3.5f else sin(phase) * 1.5f

        if (expression == "sleeping") {
            drawSleepingPod(canvas, bobY)
            canvas.restore()
            return
        }

        canvas.save()
        canvas.translate(0f, bobY)
        canvas.rotate(swayDeg, 100f, 150f)

        // Tail
        drawTail(canvas)

        // Body
        fillPaint.color = furColor
        strokePaint.strokeWidth = 4.6f
        val bodyPath = Path().apply {
            moveTo(64f, 134f)
            cubicTo(48f, 152f, 52f, 178f, 70f, 184f)
            lineTo(130f, 184f)
            cubicTo(148f, 178f, 152f, 152f, 136f, 134f)
            close()
        }
        canvas.drawPath(bodyPath, fillPaint)
        canvas.drawPath(bodyPath, strokePaint)

        // Feet
        drawOval(canvas, 79f, 182f, 13f, 8f, furColor, strokePaint)
        drawOval(canvas, 121f, 182f, 13f, 8f, furColor, strokePaint)

        // Paws
        val pawLift = if (expression == "happy" || expression == "surprised") -10f else 0f
        drawOval(canvas, 60f, 148f + pawLift, 11f, 9f, furColor, strokePaint)
        drawOval(canvas, 140f, 148f + pawLift, 11f, 9f, furColor, strokePaint)

        // Ears
        drawEar(canvas, isLeft = true)
        drawEar(canvas, isLeft = false)

        // Head
        drawOval(canvas, 100f, 98f, 55f, 47f, furColor, strokePaint)

        // Forelock tuft
        val tuftPath = Path().apply {
            moveTo(92f, 52f)
            quadTo(99f, 42f, 104f, 53f)
            quadTo(111f, 44f, 113f, 55f)
        }
        fillPaint.color = furColor
        canvas.drawPath(tuftPath, fillPaint)
        canvas.drawPath(tuftPath, strokePaint)

        // Signature teal bow on left ear
        drawBow(canvas)

        // Blush cheeks
        fillPaint.color = cheekColor
        fillPaint.alpha = if (expression == "love") 210 else 155
        canvas.drawOval(RectF(50f, 105f, 70f, 117f), fillPaint)
        canvas.drawOval(RectF(130f, 105f, 150f, 117f), fillPaint)
        fillPaint.alpha = 255

        // Whiskers
        strokePaint.strokeWidth = 2.6f
        canvas.drawLine(36f, 97f, 54f, 101f, strokePaint)
        canvas.drawLine(34f, 107f, 54f, 107f, strokePaint)
        canvas.drawLine(37f, 117f, 54f, 113f, strokePaint)
        canvas.drawLine(164f, 97f, 146f, 101f, strokePaint)
        canvas.drawLine(166f, 107f, 146f, 107f, strokePaint)
        canvas.drawLine(163f, 117f, 146f, 113f, strokePaint)

        // Eyes
        drawEyes(canvas)

        // Nose
        fillPaint.color = noseColor
        val nose = Path().apply {
            moveTo(96.5f, 104.5f)
            lineTo(103.5f, 104.5f)
            lineTo(100f, 109.5f)
            close()
        }
        canvas.drawPath(nose, fillPaint)

        // Mouth
        drawMouth(canvas)

        // Mood sparkles
        if (expression == "love") {
            drawHeart(canvas, 162f, 48f - sin(phase * 2f) * 6f, 8f)
        } else if (expression == "happy") {
            textPaint.color = Color.parseColor("#FFD878")
            textPaint.textSize = 22f
            canvas.drawText("✦", 162f, 48f - cos(phase * 2f) * 5f, textPaint)
        }

        canvas.restore()
        canvas.restore()
    }

    private fun drawOval(canvas: Canvas, cx: Float, cy: Float, rx: Float, ry: Float, fill: Int, stroke: Paint) {
        val r = RectF(cx - rx, cy - ry, cx + rx, cy + ry)
        fillPaint.color = fill
        canvas.drawOval(r, fillPaint)
        canvas.drawOval(r, stroke)
    }

    private fun drawTail(canvas: Canvas) {
        val wag = sin(phase * 1.5f) * 7f
        val tail = Path().apply {
            moveTo(138f, 166f)
            cubicTo(164f, 166f + wag, 178f, 140f + wag, 165f, 126f + wag)
            cubicTo(158f, 119f + wag, 148f, 128f + wag, 152f, 138f + wag)
            cubicTo(157f, 149f + wag, 148f, 156f, 138f, 158f)
            close()
        }
        fillPaint.color = furShadeColor
        strokePaint.strokeWidth = 4.2f
        canvas.drawPath(tail, fillPaint)
        canvas.drawPath(tail, strokePaint)
    }

    private fun drawEar(canvas: Canvas, isLeft: Boolean) {
        strokePaint.strokeWidth = 4.6f
        val outer = Path()
        val inner = Path()
        if (isLeft) {
            outer.moveTo(54f, 70f)
            outer.quadTo(44f, 22f, 76f, 34f)
            outer.quadTo(86f, 44f, 88f, 58f)
            outer.close()
            inner.moveTo(58f, 64f)
            inner.quadTo(53f, 35f, 73f, 42f)
            inner.quadTo(79f, 49f, 80f, 57f)
            inner.close()
        } else {
            outer.moveTo(146f, 70f)
            outer.quadTo(156f, 22f, 124f, 34f)
            outer.quadTo(114f, 44f, 112f, 58f)
            outer.close()
            inner.moveTo(142f, 64f)
            inner.quadTo(147f, 35f, 127f, 42f)
            inner.quadTo(121f, 49f, 120f, 57f)
            inner.close()
        }
        fillPaint.color = furColor
        canvas.drawPath(outer, fillPaint)
        canvas.drawPath(outer, strokePaint)
        fillPaint.color = innerEarColor
        canvas.drawPath(inner, fillPaint)
    }

    private fun drawBow(canvas: Canvas) {
        canvas.save()
        canvas.translate(64f, 52f)
        canvas.rotate(-22f)
        strokePaint.strokeWidth = 3.2f
        val leftLoop = Path().apply {
            moveTo(-2f, 0f)
            cubicTo(-20f, -13f, -24f, 11f, -2f, 3f)
            close()
        }
        val rightLoop = Path().apply {
            moveTo(2f, 0f)
            cubicTo(20f, -13f, 24f, 11f, 2f, 3f)
            close()
        }
        fillPaint.color = bowColor
        canvas.drawPath(leftLoop, fillPaint)
        canvas.drawPath(leftLoop, strokePaint)
        canvas.drawPath(rightLoop, fillPaint)
        canvas.drawPath(rightLoop, strokePaint)
        drawOval(canvas, 0f, 1f, 5.5f, 4.8f, bowLightColor, strokePaint)
        canvas.restore()
    }

    private fun drawEyes(canvas: Canvas) {
        val blinking = sin(phase) > 0.96f && expression == "idle"
        when {
            blinking || expression == "sleepy" -> {
                strokePaint.strokeWidth = 3.6f
                canvas.drawArc(RectF(66f, 89f, 88f, 102f), 10f, 160f, false, strokePaint)
                canvas.drawArc(RectF(112f, 89f, 134f, 102f), 10f, 160f, false, strokePaint)
            }
            expression == "happy" -> {
                strokePaint.strokeWidth = 3.8f
                canvas.drawArc(RectF(66f, 86f, 88f, 103f), 190f, 160f, false, strokePaint)
                canvas.drawArc(RectF(112f, 86f, 134f, 103f), 190f, 160f, false, strokePaint)
            }
            expression == "love" -> {
                drawHeart(canvas, 77f, 94f, 10f)
                drawHeart(canvas, 123f, 94f, 10f)
            }
            expression == "angry" -> {
                drawStandardEye(canvas, 77f, 94f, 8.5f)
                drawStandardEye(canvas, 123f, 94f, 8.5f)
                strokePaint.strokeWidth = 3.6f
                canvas.drawLine(64f, 79f, 88f, 86f, strokePaint)
                canvas.drawLine(136f, 79f, 112f, 86f, strokePaint)
            }
            expression == "sad" -> {
                drawStandardEye(canvas, 77f, 96f, 8.5f)
                drawStandardEye(canvas, 123f, 96f, 8.5f)
                strokePaint.strokeWidth = 3.2f
                canvas.drawLine(64f, 85f, 86f, 79f, strokePaint)
                canvas.drawLine(136f, 85f, 114f, 79f, strokePaint)
            }
            expression == "surprised" -> {
                drawStandardEye(canvas, 77f, 93f, 11.5f)
                drawStandardEye(canvas, 123f, 93f, 11.5f)
            }
            else -> {
                drawStandardEye(canvas, 77f, 94f, 9.5f)
                drawStandardEye(canvas, 123f, 94f, 9.5f)
            }
        }
    }

    private fun drawStandardEye(canvas: Canvas, cx: Float, cy: Float, r: Float) {
        fillPaint.color = eyeIrisColor
        canvas.drawCircle(cx, cy, r, fillPaint)
        fillPaint.color = Color.WHITE
        canvas.drawCircle(cx - r * 0.32f, cy - r * 0.32f, r * 0.34f, fillPaint)
        canvas.drawCircle(cx + r * 0.25f, cy + r * 0.28f, r * 0.16f, fillPaint)
    }

    private fun drawHeart(canvas: Canvas, cx: Float, cy: Float, size: Float) {
        fillPaint.color = heartColor
        val p = Path().apply {
            moveTo(cx, cy + size * 0.7f)
            cubicTo(cx - size * 1.2f, cy - size * 0.1f, cx - size * 0.6f, cy - size, cx, cy - size * 0.3f)
            cubicTo(cx + size * 0.6f, cy - size, cx + size * 1.2f, cy - size * 0.1f, cx, cy + size * 0.7f)
            close()
        }
        canvas.drawPath(p, fillPaint)
    }

    private fun drawMouth(canvas: Canvas) {
        strokePaint.strokeWidth = 3.2f
        when (expression) {
            "yawn", "surprised" -> {
                fillPaint.color = mouthFillColor
                canvas.drawOval(RectF(93f, 113f, 107f, 126f), fillPaint)
                canvas.drawOval(RectF(93f, 113f, 107f, 126f), strokePaint)
            }
            "sad", "angry" -> {
                canvas.drawArc(RectF(91f, 116f, 109f, 126f), 200f, 140f, false, strokePaint)
            }
            "eating" -> {
                val chew = sin(phase * 4f) * 3f
                fillPaint.color = mouthFillColor
                canvas.drawOval(RectF(92f, 114f, 108f, 122f + chew), fillPaint)
                canvas.drawOval(RectF(92f, 114f, 108f, 122f + chew), strokePaint)
            }
            else -> {
                val w = Path().apply {
                    moveTo(89f, 115f)
                    quadTo(95f, 122f, 100f, 115f)
                    quadTo(105f, 122f, 111f, 115f)
                }
                canvas.drawPath(w, strokePaint)
            }
        }
    }

    private fun drawSleepingPod(canvas: Canvas, bobY: Float) {
        canvas.save()
        canvas.translate(0f, bobY)
        strokePaint.strokeWidth = 4.5f
        drawOval(canvas, 100f, 118f, 64f, 48f, podOuterColor, strokePaint)
        fillPaint.color = podInnerColor
        canvas.drawOval(RectF(48f, 84f, 152f, 146f), fillPaint)
        // Curled pink Rumi silhouette inside pod
        fillPaint.color = furColor
        canvas.drawOval(RectF(62f, 94f, 138f, 144f), fillPaint)
        canvas.drawOval(RectF(62f, 94f, 138f, 144f), strokePaint)
        // Closed eyes
        strokePaint.strokeWidth = 3.2f
        canvas.drawArc(RectF(75f, 112f, 93f, 122f), 10f, 160f, false, strokePaint)
        canvas.drawArc(RectF(107f, 112f, 125f, 122f), 10f, 160f, false, strokePaint)
        // Zzz
        val zDrift = ((phase / (2f * PI.toFloat())) * 24f) % 24f
        textPaint.color = Color.parseColor("#EDE8FF")
        textPaint.textSize = 20f
        canvas.drawText("Z", 142f, 66f - zDrift, textPaint)
        textPaint.textSize = 15f
        canvas.drawText("z", 156f, 52f - zDrift * 0.8f, textPaint)
        canvas.restore()
    }
}
