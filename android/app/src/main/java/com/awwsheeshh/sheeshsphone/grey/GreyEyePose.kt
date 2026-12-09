package com.awwsheeshh.sheeshsphone.grey

/**
 * Parameter indices of GREY's eye model.
 *
 * Every expression is just a point in this 25-dimensional space, and every
 * transition is a spring moving the live values toward the new point. That is
 * what makes expressions *morph* (a confused eye slides into a surprised eye,
 * overshooting slightly) instead of swapping artwork.
 *
 * Units are normalised and independent of view size.
 */
object Eye {
    /** Eyelid opening per eye. 0 = shut, 1 = relaxed, ~1.4 = stretched wide. */
    const val OPEN_L = 0
    const val OPEN_R = 1

    /** Eye size per eye (1 = default). Differences give asymmetry. */
    const val SIZE_L = 2
    const val SIZE_R = 3

    /** Upper-lid slant per eye. + = inner corner down (angry), - = inner corner up (sad / worried). */
    const val TILT_L = 4
    const val TILT_R = 5

    /** Lower lid pushed up (cheek squint). 0..1 */
    const val SQUINT = 6

    /** Eye morph toward an arc. + = happy "^" crescent, - = peaceful closed "u" arc. -1..1 */
    const val SMILE = 7

    /** Pupil / iris scale. Tiny = frightened, big = pleading or delighted. */
    const val PUPIL = 8

    /** Resting gaze offset, -1..1 (x right, y down). */
    const val GAZE_X = 9
    const val GAZE_Y = 10

    /** Strength of the glossy highlights. 0..1 */
    const val SHINE = 11

    /** Wet shimmer along the lower lid (sad / emotional). 0..1 */
    const val WET = 12

    /** A tear gathering and rolling. 0..1 */
    const val TEAR = 13

    /** Cold-sweat drop beside the eye. 0..1 */
    const val SWEAT = 14

    /** Cheek blush that glows *inside* the body. 0..1 */
    const val BLUSH = 15

    /** Dizzy spiral in the pupils. 0..1 */
    const val SPIRAL = 16

    /** Heart-shaped pupils. 0..1 */
    const val HEART = 17

    /** Music-note reflection in the pupils. 0..1 */
    const val NOTE = 18

    /** Screen / play-triangle reflection in the pupils. 0..1 */
    const val SCREEN = 19

    /** Fine shiver amplitude. 0..1 */
    const val TREMBLE = 20

    /** How much the gaze wanders on its own. 0..1 */
    const val WANDER = 21

    /** Smooth left-right scanning sweep (observing). 0..1 */
    const val SCAN = 22

    /** Blink rate multiplier. 0 = never, 1 = normal. */
    const val BLINK = 23

    /** Eye spacing multiplier (1 = default). */
    const val SPREAD = 24

    const val COUNT = 25

    val NAMES = arrayOf(
        "openL", "openR", "sizeL", "sizeR", "tiltL", "tiltR", "squint", "smile", "pupil",
        "gazeX", "gazeY", "shine", "wet", "tear", "sweat", "blush", "spiral", "heart",
        "note", "screen", "tremble", "wander", "scan", "blink", "spread"
    )
}

/** An immutable target point in eye-parameter space. */
class GreyEyePose(val values: FloatArray) {
    init {
        require(values.size == Eye.COUNT) { "An eye pose needs exactly ${Eye.COUNT} values" }
    }

    operator fun get(index: Int): Float = values[index]

    companion object {
        /** The relaxed default every expression is described as a difference from. */
        private val BASE = floatArrayOf(
            1f, 1f,        // open
            1f, 1f,        // size
            0f, 0f,        // tilt
            0f, 0f,        // squint, smile
            1f,            // pupil
            0f, 0f,        // gaze
            0.9f,          // shine
            0f, 0f, 0f,    // wet, tear, sweat
            0f, 0f, 0f,    // blush, spiral, heart
            0f, 0f,        // note, screen
            0f,            // tremble
            0.35f, 0f,     // wander, scan
            1f,            // blink
            1f             // spread
        )

        /** Build a pose from the base values plus named overrides. */
        fun of(vararg overrides: Pair<Int, Float>): GreyEyePose {
            val v = BASE.copyOf()
            for ((i, value) in overrides) v[i] = value
            return GreyEyePose(v)
        }

        /** Both-eyes helper for symmetric parameters. */
        fun both(left: Int, right: Int, value: Float): List<Pair<Int, Float>> = listOf(left to value, right to value)
    }
}

/**
 * GREY's expression library: one eye pose per [GreyExpression].
 *
 * Nothing here is shared with Rumi's face artwork. GREY has big glossy dark
 * eyes with two highlights; emotion lives in lid shape, pupil size, gaze,
 * asymmetry and small overlays (sweat, tear, blush, notes, screen glow).
 */
object GreyEyeLibrary {

    private fun pose(vararg o: Pair<Int, Float>) = GreyEyePose.of(*o)
    private fun sym(l: Int, r: Int, v: Float) = arrayOf(l to v, r to v)

    private val poses: Map<GreyExpression, GreyEyePose> = mapOf(
        GreyExpression.NORMAL to pose(),

        // Lost: one eye a little droopier and bigger than the other, pupils shrunk,
        // gaze drifting up and to the side, wandering a lot.
        GreyExpression.CONFUSED to pose(
            Eye.OPEN_L to 1.08f, Eye.OPEN_R to 0.78f,
            Eye.SIZE_L to 1.1f, Eye.SIZE_R to 0.9f,
            Eye.TILT_L to -0.32f, Eye.TILT_R to 0.12f,
            Eye.PUPIL to 0.72f, Eye.GAZE_X to -0.3f, Eye.GAZE_Y to -0.32f,
            Eye.WANDER to 0.9f, Eye.SHINE to 0.8f, Eye.SPREAD to 1.04f
        ),

        // Investigating: big, wide, one eye slightly bigger, gaze leaning at the subject.
        GreyExpression.CURIOUS to pose(
            Eye.OPEN_L to 1.22f, Eye.OPEN_R to 1.18f,
            Eye.SIZE_L to 1.2f, Eye.SIZE_R to 1.06f,
            Eye.TILT_R to -0.12f,
            Eye.PUPIL to 1.2f, Eye.GAZE_X to 0.45f, Eye.GAZE_Y to -0.15f,
            Eye.SHINE to 1f, Eye.WANDER to 0.6f, Eye.BLINK to 0.7f
        ),

        // Frightened: wide, tiny pupils, worried lids, shaking, sweat, rapid darting.
        GreyExpression.NERVOUS to pose(
            *sym(Eye.OPEN_L, Eye.OPEN_R, 1.2f),
            *sym(Eye.SIZE_L, Eye.SIZE_R, 0.94f),
            *sym(Eye.TILT_L, Eye.TILT_R, -0.42f),
            Eye.PUPIL to 0.42f, Eye.SHINE to 0.4f, Eye.SWEAT to 1f, Eye.TREMBLE to 0.85f,
            Eye.WANDER to 1f, Eye.BLINK to 2f, Eye.SPREAD to 0.93f
        ),

        // Shocked: stretched wide, pinprick pupils, frozen.
        GreyExpression.SURPRISED to pose(
            *sym(Eye.OPEN_L, Eye.OPEN_R, 1.42f),
            *sym(Eye.SIZE_L, Eye.SIZE_R, 1.26f),
            Eye.PUPIL to 0.34f, Eye.SHINE to 1f, Eye.WANDER to 0f, Eye.BLINK to 0.1f, Eye.SPREAD to 1.06f
        ),

        // Delighted: upward crescents, cheeks up, blush hint.
        GreyExpression.HAPPY to pose(
            *sym(Eye.OPEN_L, Eye.OPEN_R, 0.9f),
            Eye.SMILE to 0.88f, Eye.SQUINT to 0.35f, Eye.SHINE to 1f, Eye.BLUSH to 0.18f,
            Eye.WANDER to 0.1f, Eye.BLINK to 0.35f
        ),

        // Disappointed: big wet pupils, inner corners up, looking down, a tear.
        GreyExpression.SAD to pose(
            *sym(Eye.OPEN_L, Eye.OPEN_R, 0.78f),
            *sym(Eye.TILT_L, Eye.TILT_R, -0.68f),
            Eye.PUPIL to 1.28f, Eye.GAZE_Y to 0.38f, Eye.SHINE to 0.75f, Eye.WET to 1f,
            Eye.TEAR to 0.7f, Eye.WANDER to 0.15f, Eye.BLINK to 0.55f
        ),

        // Tired: heavy half-shut lids, slow blinks, gaze sinking.
        GreyExpression.SLEEPY to pose(
            *sym(Eye.OPEN_L, Eye.OPEN_R, 0.3f),
            *sym(Eye.TILT_L, Eye.TILT_R, 0.16f),
            Eye.PUPIL to 0.9f, Eye.GAZE_Y to 0.22f, Eye.SHINE to 0.55f, Eye.WANDER to 0.04f, Eye.BLINK to 0.35f
        ),

        // Irritated: lids slammed down toward the nose, small hard pupils, faint shake.
        GreyExpression.ANGRY to pose(
            *sym(Eye.OPEN_L, Eye.OPEN_R, 0.76f),
            *sym(Eye.TILT_L, Eye.TILT_R, 0.82f),
            Eye.PUPIL to 0.52f, Eye.SQUINT to 0.22f, Eye.SHINE to 0.22f, Eye.TREMBLE to 0.18f,
            Eye.WANDER to 0f, Eye.BLINK to 0.25f, Eye.SPREAD to 0.96f
        ),

        // Blushing: looks away and down, soft sad-ish lids, sweat bead, glowing cheeks.
        GreyExpression.EMBARRASSED to pose(
            *sym(Eye.OPEN_L, Eye.OPEN_R, 0.82f),
            *sym(Eye.TILT_L, Eye.TILT_R, -0.28f),
            Eye.PUPIL to 1.1f, Eye.GAZE_X to -0.55f, Eye.GAZE_Y to 0.45f, Eye.SHINE to 0.85f,
            Eye.BLUSH to 1f, Eye.SWEAT to 0.35f, Eye.WANDER to 0.18f, Eye.BLINK to 1.4f
        ),

        // Mischievous: one eye nearly a wink, both lids slanted, gaze sliding sideways.
        GreyExpression.PLAYFUL to pose(
            Eye.OPEN_L to 1f, Eye.OPEN_R to 0.46f,
            Eye.TILT_L to 0.24f, Eye.TILT_R to 0.36f,
            Eye.SMILE to 0.2f, Eye.SQUINT to 0.3f, Eye.GAZE_X to 0.5f, Eye.GAZE_Y to -0.1f,
            Eye.SHINE to 1f, Eye.WANDER to 0.25f, Eye.BLINK to 0.6f
        ),

        // Concentrating: narrowed, steady, gaze locked, rare blinks.
        GreyExpression.FOCUSED to pose(
            *sym(Eye.OPEN_L, Eye.OPEN_R, 0.64f),
            *sym(Eye.TILT_L, Eye.TILT_R, 0.24f),
            Eye.PUPIL to 0.82f, Eye.SQUINT to 0.15f, Eye.SHINE to 0.6f, Eye.WANDER to 0f, Eye.BLINK to 0.3f
        ),

        // Observing: round and attentive, slowly sweeping the scene.
        GreyExpression.WATCHING to pose(
            *sym(Eye.OPEN_L, Eye.OPEN_R, 1.02f),
            *sym(Eye.SIZE_L, Eye.SIZE_R, 1.05f),
            Eye.PUPIL to 1.05f, Eye.SCAN to 1f, Eye.WANDER to 0.05f, Eye.SHINE to 0.95f, Eye.BLINK to 0.6f
        ),

        // Listening: half-closed blissful crescents, a note drifting in the shine, warm cheeks.
        GreyExpression.MUSIC to pose(
            *sym(Eye.OPEN_L, Eye.OPEN_R, 0.7f),
            Eye.SMILE to 0.72f, Eye.SQUINT to 0.2f, Eye.NOTE to 1f, Eye.SHINE to 1f,
            Eye.BLUSH to 0.22f, Eye.WANDER to 0f, Eye.BLINK to 0.2f
        ),

        // Watching a video: wide, locked on the screen, picture glowing in the pupils.
        GreyExpression.VIDEO to pose(
            *sym(Eye.OPEN_L, Eye.OPEN_R, 1.16f),
            *sym(Eye.SIZE_L, Eye.SIZE_R, 1.14f),
            Eye.PUPIL to 1.12f, Eye.SCREEN to 1f, Eye.SHINE to 0.6f, Eye.WANDER to 0f, Eye.BLINK to 0.3f
        ),

        GreyExpression.LOVE to pose(
            *sym(Eye.SIZE_L, Eye.SIZE_R, 1.14f),
            Eye.HEART to 1f, Eye.BLUSH to 0.6f, Eye.SMILE to 0.15f, Eye.SHINE to 1f, Eye.WANDER to 0.05f
        ),

        GreyExpression.EATING to pose(
            *sym(Eye.OPEN_L, Eye.OPEN_R, 0.8f),
            Eye.SMILE to 0.55f, Eye.SQUINT to 0.5f, Eye.BLUSH to 0.3f, Eye.WANDER to 0f, Eye.BLINK to 0.3f
        ),

        GreyExpression.DIZZY to pose(
            *sym(Eye.OPEN_L, Eye.OPEN_R, 1.1f),
            Eye.SPIRAL to 1f, Eye.PUPIL to 1f, Eye.WANDER to 0f, Eye.BLINK to 0f, Eye.SHINE to 0.3f
        ),

        GreyExpression.BORED to pose(
            *sym(Eye.OPEN_L, Eye.OPEN_R, 0.55f),
            *sym(Eye.TILT_L, Eye.TILT_R, 0.18f),
            Eye.PUPIL to 0.85f, Eye.GAZE_X to 0.35f, Eye.GAZE_Y to -0.1f, Eye.SHINE to 0.5f,
            Eye.WANDER to 0.35f, Eye.BLINK to 0.5f
        ),

        GreyExpression.SLEEPING to pose(
            *sym(Eye.OPEN_L, Eye.OPEN_R, 0f),
            Eye.SMILE to -0.8f, Eye.SHINE to 0f, Eye.WANDER to 0f, Eye.BLINK to 0f
        )
    )

    fun poseFor(expression: GreyExpression): GreyEyePose =
        poses[expression] ?: error("Missing eye pose for $expression")

    /** True when every expression has a pose; asserted by the unit tests. */
    fun isComplete(): Boolean = GreyExpression.values().all { it in poses }
}
