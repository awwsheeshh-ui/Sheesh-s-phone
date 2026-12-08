package com.awwsheeshh.sheeshsphone.grey

/**
 * Idle motion for one expression: how GREY's body moves while he feels it.
 * Applied to [GreyJellyBody]'s breathing / sway / hop parameters.
 *
 * Rumi has float / sit / peek / cheer / curl poses; GREY does not use them
 * directly. He expresses the same situations with these presets.
 */
data class GreyMotionPreset(
    val breathAmp: Float,
    val breathHz: Float,
    val swayAmp: Float,
    val swayHz: Float,
    val bobAmp: Float,
    /** Seconds between spontaneous hops, 0 = never. */
    val hopEverySec: Float = 0f,
    val hopStrength: Float = 0.6f,
    /** Constant vertical squash: negative = slumped / melted, positive = perked up. */
    val droop: Float = 0f,
    /** Fine shiver rate per second (0 = none). */
    val shiverEverySec: Float = 0f
)

/** One-shot reflex applied on top of whatever GREY is doing. */
enum class GreyReaction {
    /** Finger tap / poke. */
    POKE,

    /** Jumped out of his skin. */
    STARTLE,

    /** Happy squirm. */
    GIGGLE,

    /** Dizzy after the circular gesture. */
    DIZZY_SPIN,

    /** Being picked up. */
    GRAB,

    /** Landing after a throw. */
    SETTLE
}

object GreyAnimationPresets {

    private val calm = GreyMotionPreset(0.03f, 0.42f, 0.03f, 0.28f, 0.03f)

    private val presets: Map<GreyExpression, GreyMotionPreset> = mapOf(
        GreyExpression.NORMAL to GreyMotionPreset(0.035f, 0.5f, 0.035f, 0.3f, 0.03f, hopEverySec = 11f, hopStrength = 0.35f),
        GreyExpression.CONFUSED to GreyMotionPreset(0.03f, 0.45f, 0.1f, 0.22f, 0.025f),
        GreyExpression.CURIOUS to GreyMotionPreset(0.04f, 0.6f, 0.07f, 0.35f, 0.035f, hopEverySec = 6f, hopStrength = 0.4f),
        GreyExpression.NERVOUS to GreyMotionPreset(0.02f, 1.3f, 0.015f, 1.1f, 0.012f, droop = -0.04f, shiverEverySec = 0.45f),
        GreyExpression.SURPRISED to GreyMotionPreset(0.015f, 0.4f, 0.01f, 0.3f, 0.01f, droop = 0.1f),
        GreyExpression.HAPPY to GreyMotionPreset(0.05f, 0.9f, 0.05f, 0.7f, 0.045f, hopEverySec = 2.8f, hopStrength = 0.75f),
        GreyExpression.SAD to GreyMotionPreset(0.02f, 0.28f, 0.02f, 0.18f, 0.012f, droop = -0.12f),
        GreyExpression.SLEEPY to GreyMotionPreset(0.05f, 0.22f, 0.04f, 0.14f, 0.012f, droop = -0.1f),
        GreyExpression.ANGRY to GreyMotionPreset(0.02f, 1.1f, 0.02f, 1.4f, 0.01f, droop = -0.05f, shiverEverySec = 0.9f),
        GreyExpression.EMBARRASSED to GreyMotionPreset(0.03f, 0.8f, 0.07f, 0.9f, 0.02f, droop = -0.05f),
        GreyExpression.PLAYFUL to GreyMotionPreset(0.045f, 0.9f, 0.09f, 0.8f, 0.04f, hopEverySec = 3.2f, hopStrength = 0.7f),
        GreyExpression.FOCUSED to GreyMotionPreset(0.012f, 0.3f, 0.008f, 0.2f, 0.008f),
        GreyExpression.WATCHING to GreyMotionPreset(0.02f, 0.38f, 0.03f, 0.2f, 0.015f, droop = 0.03f),
        GreyExpression.MUSIC to GreyMotionPreset(0.055f, 1.7f, 0.12f, 0.85f, 0.05f, hopEverySec = 1.6f, hopStrength = 0.55f),
        GreyExpression.VIDEO to GreyMotionPreset(0.015f, 0.35f, 0.012f, 0.2f, 0.01f, droop = 0.02f),
        GreyExpression.LOVE to GreyMotionPreset(0.05f, 1.1f, 0.06f, 0.6f, 0.04f, hopEverySec = 3.5f, hopStrength = 0.5f),
        GreyExpression.EATING to GreyMotionPreset(0.07f, 3.2f, 0.03f, 0.9f, 0.02f),
        GreyExpression.DIZZY to GreyMotionPreset(0.03f, 0.9f, 0.2f, 1.3f, 0.03f),
        GreyExpression.BORED to GreyMotionPreset(0.02f, 0.3f, 0.05f, 0.16f, 0.01f, droop = -0.08f),
        GreyExpression.SLEEPING to GreyMotionPreset(0.04f, 0.2f, 0.01f, 0.1f, 0.006f, droop = -0.16f)
    )

    fun forExpression(expression: GreyExpression): GreyMotionPreset = presets[expression] ?: calm

    /** Apply a preset to a body, scaled by Rumi's animation-intensity setting. */
    fun apply(body: GreyJellyBody, preset: GreyMotionPreset, intensity: Float) {
        body.breathAmp = preset.breathAmp
        body.breathHz = preset.breathHz
        body.swayAmp = preset.swayAmp
        body.swayHz = preset.swayHz
        body.bobAmp = preset.bobAmp
        body.hopEverySec = preset.hopEverySec
        body.hopStrength = preset.hopStrength
        body.droop = preset.droop
        body.intensity = intensity
    }

    /** Fire a one-shot reflex on the body (the eyes are kicked separately by the view). */
    fun react(body: GreyJellyBody, reaction: GreyReaction) {
        when (reaction) {
            GreyReaction.POKE -> body.poke(0f, 1f, 0.9f)
            GreyReaction.STARTLE -> body.startle(1f)
            GreyReaction.GIGGLE -> { body.hop(0.55f); body.shiver(0.8f) }
            GreyReaction.DIZZY_SPIN -> { body.shiver(1.4f); body.poke(1f, 0f, 1.1f) }
            GreyReaction.GRAB -> body.poke(0f, -1f, 0.7f)
            GreyReaction.SETTLE -> body.shiver(0.6f)
        }
    }
}
