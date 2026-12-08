package com.awwsheeshh.sheeshsphone.grey

import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin

/**
 * Draws GREY's eyes (and the cheek blush that belongs to them) from a
 * [GreyEyeController]. Reusable: it knows nothing about the body, only a face
 * centre and a unit length, so the same renderer serves the floating overlay,
 * previews and any future surface.
 *
 * Eye design (GREY's own, not Rumi's): large glossy dark-navy ovals with a
 * lighter iris ring, a hard pupil, a big and a small catch-light that slide
 * against the gaze for a wet look. Lids are real geometry - the visible part
 * of an eye is `oval - upper lid - lower lid` - so lid height, slant, squint
 * and the happy "^" crescent are all produced by the same shapes moving
 * continuously. No bitmaps are swapped.
 *
 * Instances own scratch Paint/Path/Matrix objects and allocate nothing per frame.
 */
class GreyEyeRenderer {

    private val fill = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
    private val stroke = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
    }

    private val eyePath = Path()
    private val lidPath = Path()
    private val tmpPath = Path()
    private val visiblePath = Path()
    private val matrix = Matrix()
    private val rect = RectF()

    private val EYE_DARK = Color.parseColor("#0B1633")
    private val EYE_MID = Color.parseColor("#17306B")
    private val IRIS = Color.parseColor("#3C6BD6")
    private val SCREEN_GLOW = Color.parseColor("#BFF1FF")
    private val NOTE = Color.parseColor("#FFE9FF")
    private val HEART = Color.parseColor("#FF6FA8")
    private val TEAR = Color.parseColor("#CFF2FF")

    /** Draw blush cheeks. Call with the canvas already clipped to the body. */
    fun drawCheeks(canvas: Canvas, eyes: GreyEyeController, cx: Float, cy: Float, unit: Float) {
        val blush = eyes[Eye.BLUSH].coerceIn(0f, 1f)
        if (blush < 0.02f) return
        val spread = unit * 0.265f * eyes[Eye.SPREAD]
        val r = unit * 0.115f
        for (side in intArrayOf(-1, 1)) {
            val x = cx + side * spread
            val y = cy + unit * 0.145f
            fill.shader = RadialGradient(
                x, y, r,
                intArrayOf(withAlpha(GreyColors.BLUSH, 0.85f * blush), withAlpha(GreyColors.BLUSH, 0.38f * blush), withAlpha(GreyColors.BLUSH, 0f)),
                floatArrayOf(0f, 0.55f, 1f), Shader.TileMode.CLAMP
            )
            rect.set(x - r * 1.15f, y - r * 0.8f, x + r * 1.15f, y + r * 0.8f)
            canvas.drawOval(rect, fill)
            fill.shader = null
        }
    }

    /** Draw both eyes centred on ([cx], [cy]); [unit] is the body width. [timeSec] drives overlay animation. */
    fun draw(canvas: Canvas, eyes: GreyEyeController, cx: Float, cy: Float, unit: Float, timeSec: Float) {
        val spread = unit * 0.2f * eyes[Eye.SPREAD]
        drawEye(canvas, eyes, true, cx - spread, cy, unit, timeSec)
        drawEye(canvas, eyes, false, cx + spread, cy, unit, timeSec)
    }

    private fun drawEye(canvas: Canvas, eyes: GreyEyeController, left: Boolean, ex: Float, ey: Float, unit: Float, t: Float) {
        val size = eyes.size(left)
        val open = eyes.open(left)
        val tilt = eyes.tilt(left)
        val smile = eyes[Eye.SMILE]
        val squint = eyes[Eye.SQUINT].coerceIn(0f, 1f)

        val w = unit * 0.15f * size
        val tall = max(1f, min(open, 1.45f))
        val h = unit * 0.2f * size * tall
        val cx = ex + eyes.shiverX() * w
        val cy = ey + eyes.shiverY() * h

        // ---- the eye ball
        rect.set(cx - w / 2f, cy - h / 2f, cx + w / 2f, cy + h / 2f)
        eyePath.reset()
        eyePath.addOval(rect, Path.Direction.CW)

        // ---- upper lid: everything above a slanted line
        val cover = (1f - open).coerceIn(0f, 1f)
        visiblePath.set(eyePath)
        if (cover > 0.001f || abs(tilt) > 0.01f) {
            val lineY = cy - h / 2f + cover * h
            // inner corner = toward the nose: right edge of the left eye, left edge of the right eye
            val angleDeg = Math.toDegrees((tilt * 0.62f).toDouble()).toFloat() * (if (left) 1f else -1f)
            lidPath.reset()
            lidPath.addRect(cx - w * 1.6f, cy - h * 2.2f, cx + w * 1.6f, lineY, Path.Direction.CW)
            matrix.setRotate(angleDeg, cx, lineY)
            lidPath.transform(matrix)
            tmpPath.set(visiblePath)
            visiblePath.op(tmpPath, lidPath, Path.Op.DIFFERENCE)
        }

        // ---- lower lid: a big circle rising from below (cheek squint / happy crescent)
        val lift = max(squint * 0.45f, max(0f, smile))
        if (lift > 0.01f) {
            val radius = w * 0.95f
            val centreY = cy + h / 2f + radius - lift * h * 1.02f
            lidPath.reset()
            lidPath.addCircle(cx, centreY, radius, Path.Direction.CW)
            tmpPath.set(visiblePath)
            visiblePath.op(tmpPath, lidPath, Path.Op.DIFFERENCE)
        }

        canvas.save()
        canvas.clipPath(visiblePath)

        // ball
        fill.shader = RadialGradient(
            cx - w * 0.1f, cy - h * 0.15f, h * 0.75f,
            intArrayOf(EYE_MID, EYE_DARK), floatArrayOf(0f, 1f), Shader.TileMode.CLAMP
        )
        canvas.drawPath(eyePath, fill)
        fill.shader = null

        // gaze
        val reachX = w * 0.2f
        val reachY = h * 0.17f
        val gx = cx + (eyes.gazeX() * reachX)
        val gy = cy + (eyes.gazeY() * reachY)
        val pupil = eyes[Eye.PUPIL].coerceIn(0.25f, 1.5f)
        val irisR = w * 0.4f * (0.82f + 0.18f * min(pupil, 1.2f))
        val pupilR = irisR * 0.56f * pupil.coerceIn(0.5f, 1.3f)

        // iris ring + pupil
        fill.shader = RadialGradient(
            gx, gy, irisR,
            intArrayOf(Color.TRANSPARENT, withAlpha(IRIS, 0.9f), withAlpha(IRIS, 0.0f)),
            floatArrayOf(0.55f, 0.85f, 1f), Shader.TileMode.CLAMP
        )
        canvas.drawCircle(gx, gy, irisR, fill)
        fill.shader = null
        fill.color = Color.BLACK
        canvas.drawCircle(gx, gy, pupilR, fill)

        drawPupilOverlays(canvas, eyes, gx, gy, pupilR, irisR, t)

        // catch-lights slide against the gaze: that is what makes the eye look wet and round
        val shine = eyes[Eye.SHINE].coerceIn(0f, 1f)
        if (shine > 0.02f) {
            val px = -eyes.gazeX() * w * 0.04f
            val py = -eyes.gazeY() * h * 0.03f
            fill.color = withAlpha(Color.WHITE, 0.95f * shine)
            canvas.drawCircle(cx - w * 0.17f + px, cy - h * 0.2f + py, w * 0.15f, fill)
            fill.color = withAlpha(Color.WHITE, 0.75f * shine)
            canvas.drawCircle(cx + w * 0.17f + px, cy + h * 0.17f + py, w * 0.065f, fill)
        }

        // wet lower rim
        val wet = eyes[Eye.WET].coerceIn(0f, 1f)
        if (wet > 0.02f) {
            stroke.color = withAlpha(TEAR, 0.75f * wet)
            stroke.strokeWidth = max(1.2f, w * 0.07f)
            rect.set(cx - w * 0.42f, cy + h * 0.05f, cx + w * 0.42f, cy + h * 0.46f)
            canvas.drawArc(rect, 20f, 140f, false, stroke)
        }
        canvas.restore()

        // ---- lash line when (almost) shut, and the peaceful "u" of sleep
        if (open < 0.3f) {
            val a = ((0.3f - open) / 0.3f).coerceIn(0f, 1f)
            stroke.color = withAlpha(EYE_DARK, 0.9f * a)
            stroke.strokeWidth = max(2f, w * 0.12f)
            val sag = if (smile < -0.05f) h * 0.2f * -smile else h * 0.08f
            tmpPath.reset()
            tmpPath.moveTo(cx - w * 0.5f, cy - h * 0.02f)
            tmpPath.quadTo(cx, cy + sag * 2f, cx + w * 0.5f, cy - h * 0.02f)
            canvas.drawPath(tmpPath, stroke)
        }
        // ---- happy crescent edge gets a soft outline so the thin arc never disappears into the body
        if (smile > 0.3f) {
            stroke.color = withAlpha(EYE_DARK, 0.55f * smile)
            stroke.strokeWidth = max(1f, w * 0.05f)
            canvas.drawPath(visiblePath, stroke)
        }

        // ---- sweat and tears sit outside the clip
        val sweat = eyes[Eye.SWEAT].coerceIn(0f, 1f)
        if (sweat > 0.02f) drawDrop(canvas, cx + (if (left) -1f else 1f) * w * 0.72f, cy - h * 0.55f + ((t * 0.5f) % 1f) * h * 0.18f, w * 0.17f, sweat * 0.9f)
        val tear = eyes[Eye.TEAR].coerceIn(0f, 1f)
        if (tear > 0.02f && left) {
            val phase = (t * 0.45f) % 1f
            drawDrop(canvas, cx - w * 0.28f, cy + h * 0.5f + phase * h * 0.9f, w * 0.15f * (0.6f + phase * 0.4f), tear * (1f - phase * 0.6f))
        }
    }

    private fun drawPupilOverlays(canvas: Canvas, eyes: GreyEyeController, gx: Float, gy: Float, pupilR: Float, irisR: Float, t: Float) {
        val heart = eyes[Eye.HEART].coerceIn(0f, 1f)
        if (heart > 0.02f) {
            val s = irisR * (0.95f + 0.1f * sin(t * 6f))
            fill.color = withAlpha(HEART, heart)
            tmpPath.reset()
            tmpPath.moveTo(gx, gy + s * 0.75f)
            tmpPath.cubicTo(gx - s * 1.25f, gy - s * 0.05f, gx - s * 0.65f, gy - s * 0.95f, gx, gy - s * 0.3f)
            tmpPath.cubicTo(gx + s * 0.65f, gy - s * 0.95f, gx + s * 1.25f, gy - s * 0.05f, gx, gy + s * 0.75f)
            canvas.drawPath(tmpPath, fill)
        }
        val spiral = eyes[Eye.SPIRAL].coerceIn(0f, 1f)
        if (spiral > 0.02f) {
            stroke.color = withAlpha(Color.WHITE, 0.9f * spiral)
            stroke.strokeWidth = max(1.5f, irisR * 0.16f)
            tmpPath.reset()
            val spin = t * 9f
            var first = true
            var a = 0f
            while (a < 4f * PI) {
                val r = irisR * 0.95f * (a / (4f * PI.toFloat()))
                val x = gx + r * cos(a + spin)
                val y = gy + r * sin(a + spin)
                if (first) { tmpPath.moveTo(x, y); first = false } else tmpPath.lineTo(x, y)
                a += 0.35f
            }
            canvas.drawPath(tmpPath, stroke)
        }
        val screen = eyes[Eye.SCREEN].coerceIn(0f, 1f)
        if (screen > 0.02f) {
            // the picture glows in the pupil: flickering backlight + a play triangle
            val flicker = 0.7f + 0.3f * sin(t * 13f) * sin(t * 5.3f)
            fill.shader = RadialGradient(
                gx, gy, irisR * 1.1f,
                intArrayOf(withAlpha(SCREEN_GLOW, 0.75f * screen * flicker), withAlpha(SCREEN_GLOW, 0f)),
                floatArrayOf(0.2f, 1f), Shader.TileMode.CLAMP
            )
            canvas.drawCircle(gx, gy, irisR * 1.1f, fill)
            fill.shader = null
            fill.color = withAlpha(Color.WHITE, 0.92f * screen)
            val s = pupilR * 0.85f
            tmpPath.reset()
            tmpPath.moveTo(gx - s * 0.4f, gy - s * 0.6f)
            tmpPath.lineTo(gx + s * 0.7f, gy)
            tmpPath.lineTo(gx - s * 0.4f, gy + s * 0.6f)
            tmpPath.close()
            canvas.drawPath(tmpPath, fill)
        }
        val note = eyes[Eye.NOTE].coerceIn(0f, 1f)
        if (note > 0.02f) {
            val bob = sin(t * 5f) * pupilR * 0.18f
            val s = pupilR * 1.15f
            fill.color = withAlpha(NOTE, note)
            rect.set(gx - s * 0.55f, gy + s * 0.25f + bob, gx + s * 0.1f, gy + s * 0.7f + bob)
            canvas.drawOval(rect, fill)
            stroke.color = withAlpha(NOTE, note)
            stroke.strokeWidth = max(1.2f, s * 0.14f)
            tmpPath.reset()
            tmpPath.moveTo(gx + s * 0.06f, gy + s * 0.45f + bob)
            tmpPath.lineTo(gx + s * 0.06f, gy - s * 0.65f + bob)
            tmpPath.quadTo(gx + s * 0.55f, gy - s * 0.5f + bob, gx + s * 0.5f, gy - s * 0.05f + bob)
            canvas.drawPath(tmpPath, stroke)
        }
    }

    private fun drawDrop(canvas: Canvas, x: Float, y: Float, r: Float, alpha: Float) {
        fill.color = withAlpha(TEAR, alpha.coerceIn(0f, 1f))
        tmpPath.reset()
        tmpPath.moveTo(x, y - r * 1.7f)
        tmpPath.cubicTo(x + r * 1.2f, y - r * 0.2f, x + r, y + r, x, y + r)
        tmpPath.cubicTo(x - r, y + r, x - r * 1.2f, y - r * 0.2f, x, y - r * 1.7f)
        canvas.drawPath(tmpPath, fill)
        fill.color = withAlpha(Color.WHITE, 0.7f * alpha.coerceIn(0f, 1f))
        canvas.drawCircle(x - r * 0.3f, y, r * 0.28f, fill)
    }

    companion object {
        fun withAlpha(color: Int, alpha: Float): Int {
            val a = (alpha.coerceIn(0f, 1f) * 255f).toInt()
            return (color and 0x00FFFFFF) or (a shl 24)
        }
    }
}
