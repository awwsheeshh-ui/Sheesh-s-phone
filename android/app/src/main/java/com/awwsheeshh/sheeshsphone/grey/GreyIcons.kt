package com.awwsheeshh.sheeshsphone.grey

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import android.view.View

/**
 * GREY's icon style: every icon is a glossy gel bead (a tinted radial-gradient
 * disc with a specular highlight) carrying a simple white glyph. Rumi's icons
 * are flat line glyphs; GREY's are round, bright and squishy.
 */
class GreyIconView(context: Context, private val glyph: String, private val tint: Int) : View(context) {

    private val fill = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
    private val line = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        color = Color.WHITE
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
    }
    private val path = Path()
    private val rect = RectF()

    override fun onDraw(canvas: Canvas) {
        val s = minOf(width, height).toFloat()
        if (s <= 0f) return
        val cx = width / 2f
        val cy = height / 2f
        val r = s / 2f - 1f

        // gel bead
        fill.shader = RadialGradient(
            cx - r * 0.3f, cy - r * 0.35f, r * 1.25f,
            intArrayOf(lighten(tint, 0.55f), tint, darken(tint, 0.35f)),
            floatArrayOf(0f, 0.55f, 1f), Shader.TileMode.CLAMP
        )
        canvas.drawCircle(cx, cy, r, fill)
        fill.shader = null

        line.strokeWidth = s * 0.085f
        fill.color = Color.WHITE
        val u = s / 24f
        canvas.save()
        canvas.translate(cx - 12f * u, cy - 12f * u)
        drawGlyph(canvas, u)
        canvas.restore()

        // specular highlight
        fill.color = Color.argb(170, 255, 255, 255)
        rect.set(cx - r * 0.62f, cy - r * 0.72f, cx - r * 0.05f, cy - r * 0.38f)
        canvas.drawOval(rect, fill)
    }

    private fun drawGlyph(c: Canvas, u: Float) {
        path.reset()
        when (glyph) {
            "pet" -> { // heart
                path.moveTo(12 * u, 18.5f * u)
                path.cubicTo(3 * u, 12 * u, 5.5f * u, 5 * u, 12 * u, 9 * u)
                path.cubicTo(18.5f * u, 5 * u, 21 * u, 12 * u, 12 * u, 18.5f * u)
                c.drawPath(path, fill)
            }
            "feed" -> { // berry with leaf
                c.drawCircle(12 * u, 14 * u, 5.5f * u, fill)
                line.strokeWidth = 1.8f * u
                c.drawLine(12 * u, 8.5f * u, 15 * u, 5 * u, line)
            }
            "hug" -> { // two embracing arcs
                line.strokeWidth = 2f * u
                rect.set(4 * u, 6 * u, 15 * u, 18 * u)
                c.drawArc(rect, 90f, 200f, false, line)
                rect.set(9 * u, 6 * u, 20 * u, 18 * u)
                c.drawArc(rect, -110f, 200f, false, line)
            }
            "play" -> { // bouncing ball
                line.strokeWidth = 1.8f * u
                c.drawCircle(12 * u, 12 * u, 6.5f * u, line)
                path.moveTo(6 * u, 11 * u); path.quadTo(12 * u, 15 * u, 18 * u, 11 * u)
                c.drawPath(path, line)
            }
            "daily" -> { // check mark
                line.strokeWidth = 2.4f * u
                path.moveTo(6.5f * u, 12.5f * u); path.lineTo(10.5f * u, 16.5f * u); path.lineTo(17.5f * u, 8 * u)
                c.drawPath(path, line)
            }
            "home" -> { // house
                path.moveTo(4.5f * u, 12 * u); path.lineTo(12 * u, 5 * u); path.lineTo(19.5f * u, 12 * u)
                path.lineTo(17.5f * u, 12 * u); path.lineTo(17.5f * u, 18.5f * u); path.lineTo(6.5f * u, 18.5f * u)
                path.lineTo(6.5f * u, 12 * u); path.close()
                c.drawPath(path, fill)
            }
            "gallery" -> { // picture with a hill
                line.strokeWidth = 1.8f * u
                rect.set(4.5f * u, 6 * u, 19.5f * u, 18 * u)
                c.drawRoundRect(rect, 2.5f * u, 2.5f * u, line)
                path.moveTo(6 * u, 16 * u); path.lineTo(10.5f * u, 11 * u); path.lineTo(14 * u, 15 * u); path.lineTo(16 * u, 13 * u); path.lineTo(18 * u, 16 * u)
                c.drawPath(path, line)
            }
            "study" -> { // graduation cap
                path.moveTo(3.5f * u, 10 * u); path.lineTo(12 * u, 5.5f * u); path.lineTo(20.5f * u, 10 * u)
                path.lineTo(12 * u, 14.5f * u); path.close()
                c.drawPath(path, fill)
                line.strokeWidth = 1.8f * u
                path.reset(); path.moveTo(7 * u, 13 * u); path.lineTo(7 * u, 16.5f * u); path.quadTo(12 * u, 19.5f * u, 17 * u, 16.5f * u); path.lineTo(17 * u, 13 * u)
                c.drawPath(path, line)
            }
            "hide" -> { // eye with slash
                line.strokeWidth = 1.9f * u
                rect.set(4 * u, 8 * u, 20 * u, 16 * u)
                c.drawOval(rect, line)
                c.drawCircle(12 * u, 12 * u, 2 * u, fill)
                c.drawLine(5 * u, 19 * u, 19 * u, 5 * u, line)
            }
            else -> c.drawCircle(12 * u, 12 * u, 4 * u, fill)
        }
    }

    companion object {
        /** Rotating bead tints: cyan, violet, mint, pink. */
        val TINTS = intArrayOf(
            Color.parseColor("#3FA9F5"), Color.parseColor("#8E6CF0"),
            Color.parseColor("#2FCFB0"), Color.parseColor("#F26FB5")
        )

        private fun lighten(c: Int, f: Float): Int = Color.rgb(
            (Color.red(c) + (255 - Color.red(c)) * f).toInt(),
            (Color.green(c) + (255 - Color.green(c)) * f).toInt(),
            (Color.blue(c) + (255 - Color.blue(c)) * f).toInt()
        )

        private fun darken(c: Int, f: Float): Int = Color.rgb(
            (Color.red(c) * (1 - f)).toInt(), (Color.green(c) * (1 - f)).toInt(), (Color.blue(c) * (1 - f)).toInt()
        )
    }
}
