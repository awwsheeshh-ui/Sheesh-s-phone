package com.awwsheeshh.sheeshsphone.grey

import kotlin.math.exp
import kotlin.math.max

/** Three colours that make up the jelly: a glowing [core], the body [mid] and a darker [rim]. ARGB ints. */
class GreyBodyPalette(val core: Int, val mid: Int, val rim: Int)

/**
 * Emotional colour of GREY's body.
 *
 * The colour is stored in three concentric layers (heart, body, skin) and each
 * layer chases its target at a different speed - the heart changes first, the
 * skin last - so a mood visibly *spreads outward* through the jelly instead of
 * the whole body flipping like a flat tint. A "bloom" (1 → 0) is raised on
 * every change; the renderer draws it as a ring of the new heart colour
 * expanding from the centre.
 */
class GreyColorController(initial: GreyExpression = GreyExpression.NORMAL) {

    private val start = GreyColors.paletteFor(initial)
    private val coreRgb = unpack(start.core)
    private val midRgb = unpack(start.mid)
    private val rimRgb = unpack(start.rim)
    private var target = start

    var expression: GreyExpression = initial
        private set

    /** 1 right after a change, easing to 0. */
    var bloom = 0f
        private set

    fun setExpression(next: GreyExpression) {
        if (next == expression) return
        expression = next
        target = GreyColors.paletteFor(next)
        bloom = 1f
    }

    /** Set an arbitrary palette (custom emotional variants). Returns to library colours on the next [setExpression]. */
    fun setCustom(palette: GreyBodyPalette) {
        target = palette
        bloom = 1f
    }

    fun update(dtSeconds: Float) {
        val dt = dtSeconds.coerceIn(0f, 0.1f)
        approach(coreRgb, unpack(target.core), CORE_RATE, dt)
        approach(midRgb, unpack(target.mid), MID_RATE, dt)
        approach(rimRgb, unpack(target.rim), RIM_RATE, dt)
        bloom = max(0f, bloom - dt * 1.6f)
    }

    val core: Int get() = pack(coreRgb)
    val mid: Int get() = pack(midRgb)
    val rim: Int get() = pack(rimRgb)

    /** True once all three layers are within 1/255 of their targets. */
    fun isSettled(): Boolean = distance(coreRgb, unpack(target.core)) < 1.5f &&
        distance(midRgb, unpack(target.mid)) < 1.5f && distance(rimRgb, unpack(target.rim)) < 1.5f

    private fun approach(current: FloatArray, goal: FloatArray, rate: Float, dt: Float) {
        val k = 1f - exp(-rate * dt)
        for (i in 0..2) current[i] += (goal[i] - current[i]) * k
    }

    private fun distance(a: FloatArray, b: FloatArray): Float =
        max(max(kotlin.math.abs(a[0] - b[0]), kotlin.math.abs(a[1] - b[1])), kotlin.math.abs(a[2] - b[2]))

    companion object {
        private const val CORE_RATE = 7f
        private const val MID_RATE = 3.6f
        private const val RIM_RATE = 2.1f

        fun unpack(argb: Int): FloatArray = floatArrayOf(
            ((argb shr 16) and 0xFF).toFloat(), ((argb shr 8) and 0xFF).toFloat(), (argb and 0xFF).toFloat()
        )

        fun pack(rgb: FloatArray): Int =
            (0xFF shl 24) or
                (rgb[0].toInt().coerceIn(0, 255) shl 16) or
                (rgb[1].toInt().coerceIn(0, 255) shl 8) or
                rgb[2].toInt().coerceIn(0, 255)
    }
}

/** GREY's colour library, one palette per expression. */
object GreyColors {
    private fun p(core: Long, mid: Long, rim: Long) =
        GreyBodyPalette((0xFF000000L or core).toInt(), (0xFF000000L or mid).toInt(), (0xFF000000L or rim).toInt())

    /** Default: blue / blue-grey. */
    val DEFAULT = p(0xA8DCFF, 0x6A9BD8, 0x3E5F96)

    private val palettes: Map<GreyExpression, GreyBodyPalette> = mapOf(
        GreyExpression.NORMAL to DEFAULT,
        GreyExpression.CONFUSED to p(0xC5C0F5, 0x8C86D6, 0x5A55A0),
        GreyExpression.CURIOUS to p(0xA8F0F0, 0x4FB6D8, 0x2D7BA6),
        // Frightened: drained, pale, desaturated.
        GreyExpression.NERVOUS to p(0xE6F0F6, 0xA9BCCB, 0x7388A0),
        GreyExpression.SURPRISED to p(0xE2F6FF, 0x86C8F0, 0x4C86C0),
        GreyExpression.HAPPY to p(0xC4F2FF, 0x5FC0F0, 0x3A7FC4),
        GreyExpression.SAD to p(0x8FB2D0, 0x566F96, 0x2F3F63),
        GreyExpression.SLEEPY to p(0xA9B4E6, 0x6F7BBF, 0x43508F),
        // Irritated: red / warm.
        GreyExpression.ANGRY to p(0xFFB199, 0xE5533F, 0x9C2226),
        // Blushing: pink flows through the body.
        GreyExpression.EMBARRASSED to p(0xFFD3E1, 0xE59AC4, 0xA9588F),
        GreyExpression.PLAYFUL to p(0xB9FFE6, 0x55D6C4, 0x2E8F9E),
        GreyExpression.FOCUSED to p(0x8FB0F0, 0x3F66C0, 0x223C82),
        GreyExpression.WATCHING to p(0xB0D4FF, 0x5F8FD0, 0x36549A),
        GreyExpression.MUSIC to p(0xE0B8FF, 0x8F7AE8, 0x5642B0),
        GreyExpression.VIDEO to p(0xA8E8FF, 0x4F9FE0, 0x2C5FA8),
        GreyExpression.LOVE to p(0xFFD0F0, 0xE88AD0, 0xA9559F),
        GreyExpression.EATING to p(0xD0FFC8, 0x7FD39A, 0x3E9168),
        GreyExpression.DIZZY to p(0xD0F0C0, 0x8CC8A0, 0x4F8A78),
        GreyExpression.BORED to p(0xB8C8D8, 0x7F93AE, 0x4E5F7D),
        GreyExpression.SLEEPING to p(0x9AA4D8, 0x606BA8, 0x39447A)
    )

    fun paletteFor(expression: GreyExpression): GreyBodyPalette = palettes[expression] ?: DEFAULT

    /** Cheek blush colour (ARGB without alpha applied; alpha comes from the eye BLUSH parameter). */
    const val BLUSH: Int = 0xFFFF7FAE.toInt()
}
