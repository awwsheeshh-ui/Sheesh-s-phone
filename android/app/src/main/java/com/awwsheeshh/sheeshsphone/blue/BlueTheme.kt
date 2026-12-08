package com.awwsheeshh.sheeshsphone.blue

import android.animation.TimeInterpolator
import android.content.Context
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
import android.view.View
import android.view.animation.OvershootInterpolator
import android.widget.LinearLayout
import android.widget.TextView

/** BLUE's own colours: light "jelly glass" surfaces instead of Rumi's dark lavender cards. */
object BluePalette {
    val PANEL_TOP = Color.parseColor("#F5F9FFFF")
    val PANEL_BOTTOM = Color.parseColor("#F2CFE0FF")
    val PANEL_STROKE = Color.parseColor("#99FFFFFF")
    val TEXT = Color.parseColor("#1B2B4D")
    val TEXT_SOFT = Color.parseColor("#4B5F8F")
    val ACCENT = Color.parseColor("#4F7CE8")
    val ACCENT_ALT = Color.parseColor("#8A7CE0")
    val PRESSED = Color.parseColor("#334F7CE8")
    val CHIP = Color.parseColor("#26FFFFFF")
    val BUBBLE_TOP = Color.parseColor("#F6FAFF")
    val BUBBLE_BOTTOM = Color.parseColor("#C9DBFF")
}

/**
 * BLUE's speech: shorter, wide-eyed, a little lost. Messages that the shared Rumi controllers
 * produce in Rumi's voice are re-voiced here, so the same *events* reach the user as BLUE.
 */
object BlueVoice {
    private val REVOICE = mapOf(
        "Ooh, music! ♪" to "Ooh?! What's that sound?! It's… wiggly! ♪",
        "Popcorn time!" to "Ooh, tiny moving world! Is it real?",
        "Whatcha typing?" to "Why are your fingers dancing?",
        "You got this!!" to "Eek! Is it scary?! …you've got this!",
        "Comfy charge time~" to "Mmm, warm… zzzap! ⚡",
        "Ping!" to "Bzzt?! The phone poked me!",
        "Hehe~ ♡" to "Boing! Hehe!",
        "Prrrr~ that tickles! ♡" to "E-eh?! That's… squishy… //",
        "Nom nom nom! Thank you! 🍓" to "Nom! What IS this?! …more please!",
        "Squeeeze~ you're my favourite human ♡" to "Eep! You're so warm! Boing~",
        "Wheee! Let's play!" to "Boing boing boing! Again, again!",
        "Goodnight… zzz" to "Goodnight… *blub* …zzz",
        "Mrrp~ I'm awake!" to "W-whoa! I'm up! I'm up!",
        "Opening Rumi controls…" to "Opening BLUE's squish-menu…",
        "Let's check in together. ♡" to "Let's check in! …what's a check-in?",
        "Aaaah… getting a little bored over here 🥱" to "Hmm… nothing's happening… *wobble*",
        "Hi! Still watching over your screen ♡" to "Hi! I'm still here! …where is here?",
        "Boop me whenever you want a smile!" to "Poke me! I won't pop! …I think.",
        "Study mode on. I'll stay focused with you. 🎓" to "Study mode! I'll be super still… *wiggles*",
        "Study mode off. Play time? ♡" to "Study done?! Boing time?!"
    )

    fun revoice(text: String): String = REVOICE[text] ?: text

    fun pet() = "E-eh?! That's… squishy… //"
    fun feed() = "Nom! What IS this?! …more please!"
    fun hug() = "Eep! You're so warm! Boing~"
    fun play() = "Boing boing boing! Again, again!"
    fun sleep() = "Goodnight… *blub* …zzz"
    fun wake() = "W-whoa! I'm up! I'm up!"
    fun tap(n: Int): String = TAPS[((n % TAPS.size) + TAPS.size) % TAPS.size]
    private val TAPS = listOf("Boing! Hehe!", "Eep!?", "Wha—? Oh. Hi!", "Squish! …do that again!", "Was that a poke?!")
}

/** Speech bubble in BLUE's design: a glossy jelly pill with a squishy tail and a pop-in. */
class BlueBubbleDrawable(private val density: Float) : Drawable() {
    var tailDown: Boolean = true
        set(value) { if (field != value) { field = value; invalidateSelf() } }
    private val fill = Paint(Paint.ANTI_ALIAS_FLAG)
    private val edge = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; color = Color.WHITE; strokeWidth = 1.5f * density }
    private val sheen = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.argb(120, 255, 255, 255) }
    private val path = Path()
    private val rect = RectF()

    override fun draw(canvas: Canvas) {
        val b = bounds
        val tail = TAIL_DP * density
        val top = if (tailDown) b.top.toFloat() else b.top + tail
        val bottom = if (tailDown) b.bottom - tail else b.bottom.toFloat()
        rect.set(b.left + density, top + density, b.right - density, bottom - density)
        fill.shader = LinearGradient(0f, rect.top, 0f, rect.bottom, BluePalette.BUBBLE_TOP, BluePalette.BUBBLE_BOTTOM, Shader.TileMode.CLAMP)
        val radius = 20f * density
        path.reset()
        path.addRoundRect(rect, radius, radius, Path.Direction.CW)
        val cx = rect.centerX()
        if (tailDown) {
            path.moveTo(cx - 7f * density, rect.bottom - density)
            path.quadTo(cx, rect.bottom + tail * 1.35f, cx + 7f * density, rect.bottom - density)
        } else {
            path.moveTo(cx - 7f * density, rect.top + density)
            path.quadTo(cx, rect.top - tail * 1.35f, cx + 7f * density, rect.top + density)
        }
        canvas.drawPath(path, fill)
        canvas.drawPath(path, edge)
        val s = RectF(rect.left + 12f * density, rect.top + 4f * density, rect.right - 22f * density, rect.top + 9f * density)
        canvas.drawRoundRect(s, 3f * density, 3f * density, sheen)
    }

    override fun setAlpha(alpha: Int) { fill.alpha = alpha }
    override fun setColorFilter(colorFilter: ColorFilter?) { fill.colorFilter = colorFilter }
    @Deprecated("Deprecated in Java")
    override fun getOpacity(): Int = PixelFormat.TRANSLUCENT

    companion object { const val TAIL_DP = 8 }
}

object BlueBubbleStyle {
    fun apply(wrap: LinearLayout, text: TextView, dp: (Int) -> Int, density: Float) {
        wrap.background = BlueBubbleDrawable(density)
        wrap.setPadding(dp(14), dp(9), dp(14), dp(9) + dp(BlueBubbleDrawable.TAIL_DP))
        text.setTextColor(BluePalette.TEXT)
        text.textSize = 13.5f
        text.paint.isFakeBoldText = true
    }

    /** Called whenever the bubble is placed above (tail down) or below (tail up) BLUE. */
    fun setTail(wrap: LinearLayout, down: Boolean, dp: (Int) -> Int) {
        val d = wrap.background as? BlueBubbleDrawable ?: return
        if (d.tailDown == down) return
        d.tailDown = down
        val tail = dp(BlueBubbleDrawable.TAIL_DP)
        wrap.setPadding(dp(14), dp(9) + (if (down) 0 else tail), dp(14), dp(9) + (if (down) tail else 0))
    }

    fun popIn(view: View) {
        view.post {
            view.pivotX = view.width / 2f
            view.pivotY = view.height.toFloat()
            view.scaleX = 0.55f; view.scaleY = 0.55f
            view.animate().scaleX(1f).scaleY(1f).setDuration(300L).setInterpolator(OvershootInterpolator(2.6f) as TimeInterpolator).start()
        }
    }

    fun styleActionButton(tv: TextView, dp: (Int) -> Int) {
        tv.setTextColor(Color.WHITE)
        tv.background = android.graphics.drawable.GradientDrawable().apply {
            setColor(BluePalette.ACCENT)
            cornerRadius = dp(14).toFloat()
        }
    }
}

/**
 * BLUE's icon style: every glyph is a soft, filled shape sitting on a glossy jelly blob — no
 * thin outlines like Rumi's toolkit icons.
 */
class BlueIconView(context: Context, private val iconId: String, private val tint: Int) : View(context) {
    private val blob = Paint(Paint.ANTI_ALIAS_FLAG)
    private val glyph = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE; style = Paint.Style.FILL }
    private val gloss = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.argb(110, 255, 255, 255) }
    private val path = Path()
    private val rect = RectF()

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val s = minOf(width, height) / 24f
        if (s <= 0f) return
        canvas.save(); canvas.scale(s, s)
        blob.shader = LinearGradient(0f, 0f, 0f, 24f, tint, Color.argb(255, Color.red(tint) * 3 / 4, Color.green(tint) * 3 / 4, Color.blue(tint) * 3 / 4), Shader.TileMode.CLAMP)
        rect.set(1f, 2f, 23f, 23f); canvas.drawRoundRect(rect, 10f, 9f, blob)
        rect.set(5f, 3.6f, 14f, 7f); canvas.drawRoundRect(rect, 2f, 2f, gloss)
        path.reset()
        when (iconId) {
            "pet", "hug" -> { path.moveTo(12f, 18.5f); path.cubicTo(4.5f, 13f, 7f, 6.8f, 12f, 10.6f); path.cubicTo(17f, 6.8f, 19.5f, 13f, 12f, 18.5f) }
            "feed" -> { canvas.drawCircle(12f, 14f, 4.6f, glyph); path.moveTo(12f, 9.6f); path.quadTo(15.5f, 6f, 17f, 8f); path.quadTo(14.5f, 10.2f, 12f, 9.6f) }
            "play" -> { path.moveTo(12f, 6.5f); path.quadTo(12.6f, 12f, 18f, 12f); path.quadTo(12.6f, 12f, 12f, 17.5f); path.quadTo(11.4f, 12f, 6f, 12f); path.quadTo(11.4f, 12f, 12f, 6.5f) ; canvas.drawCircle(12f, 12f, 3.4f, glyph) }
            "daily" -> { rect.set(6f, 7f, 18f, 15f); canvas.drawRoundRect(rect, 3.4f, 3.4f, glyph); path.moveTo(9f, 14.5f); path.lineTo(9f, 18.5f); path.lineTo(13f, 14.5f) }
            "home" -> { path.moveTo(12f, 6.5f); path.lineTo(18.5f, 12.2f); path.lineTo(17f, 12.2f); path.lineTo(17f, 18f); path.lineTo(7f, 18f); path.lineTo(7f, 12.2f); path.lineTo(5.5f, 12.2f) }
            "gallery" -> { rect.set(5.5f, 7f, 18.5f, 17f); canvas.drawRoundRect(rect, 2.6f, 2.6f, glyph); blob.shader = null; blob.color = tint; canvas.drawCircle(9.5f, 10.4f, 1.4f, blob); path.reset() }
            "study" -> { path.moveTo(4.5f, 10.5f); path.lineTo(12f, 7f); path.lineTo(19.5f, 10.5f); path.lineTo(12f, 14f); path.close(); path.moveTo(8f, 13f); path.lineTo(8f, 16f); path.quadTo(12f, 18.4f, 16f, 16f); path.lineTo(16f, 13f) }
            "hide" -> { path.moveTo(12f, 6.5f); path.quadTo(18f, 13f, 12f, 17.6f); path.quadTo(6f, 13f, 12f, 6.5f) }
            else -> canvas.drawCircle(12f, 12.4f, 4.4f, glyph)
        }
        if (!path.isEmpty) canvas.drawPath(path, glyph)
        canvas.restore()
    }
}
