package com.awwsheeshh.sheeshsphone.grey

import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorFilter
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.drawable.Drawable
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.view.View
import android.widget.LinearLayout
import android.widget.TextView
import kotlin.math.min

/**
 * GREY's message bubble: a glossy, light gel droplet - the opposite of Rumi's
 * dark rounded card. Soft cyan-white body, bright highlight, navy text, and a
 * tail made of two shrinking droplets pointing at GREY.
 */
class GreyBubbleDrawable(private val density: Float) : Drawable() {

    /** True when the bubble sits above GREY, so the droplets hang from its bottom edge. */
    var tailOnBottom: Boolean = true
        set(value) {
            if (field != value) {
                field = value
                invalidateSelf()
            }
        }

    private val fill = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
    private val stroke = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        color = Color.parseColor("#7FB6F2")
        strokeWidth = 1.5f * density
    }
    private val path = Path()
    private val rect = RectF()

    /** Space the layout must reserve for the droplet tail, in px. */
    val tailSpace: Int get() = (13f * density).toInt()

    override fun draw(canvas: Canvas) {
        val b = bounds
        val tail = tailSpace.toFloat()
        val top = b.top + if (tailOnBottom) 0f else tail
        val bottom = b.bottom - if (tailOnBottom) tail else 0f
        rect.set(b.left + 1.5f * density, top + 1.5f * density, b.right - 1.5f * density, bottom - 1.5f * density)
        val r = min(rect.height() / 2f, 20f * density)

        // faintly wobbly gel edge: slightly larger radius at the corners than a plain round rect
        path.reset()
        path.addRoundRect(rect, r, r, Path.Direction.CW)

        fill.shader = LinearGradient(
            0f, rect.top, 0f, rect.bottom,
            intArrayOf(Color.parseColor("#F7FDFF"), Color.parseColor("#D6EEFF"), Color.parseColor("#BFE0FF")),
            floatArrayOf(0f, 0.6f, 1f), Shader.TileMode.CLAMP
        )
        fill.alpha = 245
        canvas.drawPath(path, fill)
        fill.shader = null
        canvas.drawPath(path, stroke)

        // gloss
        fill.color = Color.argb(150, 255, 255, 255)
        val g = RectF(rect.left + r * 0.7f, rect.top + 3f * density, rect.right - r * 1.6f, rect.top + 3f * density + rect.height() * 0.2f)
        canvas.drawRoundRect(g, 6f * density, 6f * density, fill)

        // droplet tail
        val cx = b.centerX().toFloat()
        val dir = if (tailOnBottom) 1f else -1f
        val edge = if (tailOnBottom) bottom else top
        fill.color = Color.parseColor("#D6EEFF")
        canvas.drawCircle(cx, edge + dir * 3.5f * density, 3.6f * density, fill)
        canvas.drawCircle(cx, edge + dir * 3.5f * density, 3.6f * density, stroke)
        canvas.drawCircle(cx + 2f * density, edge + dir * 9.5f * density, 2.1f * density, fill)
    }

    override fun setAlpha(alpha: Int) { fill.alpha = alpha }
    override fun setColorFilter(colorFilter: ColorFilter?) { fill.colorFilter = colorFilter }
    @Suppress("OVERRIDE_DEPRECATION")
    override fun getOpacity(): Int = PixelFormat.TRANSLUCENT
}

object GreyBubbleStyle {

    val TEXT_COLOR: Int = Color.parseColor("#17325C")

    /** Apply GREY's bubble design to the service's bubble container + text. */
    fun apply(container: LinearLayout, text: TextView, density: Float) {
        val drawable = GreyBubbleDrawable(density)
        container.background = drawable
        container.setPadding(
            (14f * density).toInt(),
            (8f * density).toInt(),
            (14f * density).toInt(),
            (8f * density).toInt() + drawable.tailSpace
        )
        text.setTextColor(TEXT_COLOR)
        text.textSize = 13.5f
        text.gravity = Gravity.CENTER
    }

    /** Point the droplet tail toward GREY: bottom edge when the bubble is above him, top edge when below. */
    fun setTail(container: View?, bubbleAboveGrey: Boolean) {
        val drawable = container?.background as? GreyBubbleDrawable ?: return
        if (drawable.tailOnBottom == bubbleAboveGrey) return
        drawable.tailOnBottom = bubbleAboveGrey
        val density = container.resources.displayMetrics.density
        val tail = drawable.tailSpace
        val side = (14f * density).toInt()
        val pad = (8f * density).toInt()
        container.setPadding(side, if (bubbleAboveGrey) pad else pad + tail, side, if (bubbleAboveGrey) pad + tail else pad)
    }

    /** Gel pill used for the quick-action buttons under a bubble. */
    fun styleActionButton(button: TextView, density: Float) {
        button.setTextColor(Color.parseColor("#0F2A5E"))
        button.background = GradientDrawable(
            GradientDrawable.Orientation.TOP_BOTTOM,
            intArrayOf(Color.parseColor("#9FD2FF"), Color.parseColor("#6FB0F2"))
        ).apply {
            cornerRadius = 14f * density
            setStroke((1f * density).toInt().coerceAtLeast(1), Color.parseColor("#FFFFFF"))
        }
    }
}
