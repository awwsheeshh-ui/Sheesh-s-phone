package com.awwsheeshh.sheeshsphone.blue

/**
 * BLUE's expression library — the data half of the reusable eye-expression system.
 *
 * Nothing here is shared with Rumi: no artwork, no expression ids beyond the generic English
 * words both characters naturally use, and no code. The numbers mirror web/js/blue-art.js
 * (tests/blue-mascot.test.js fails if the two libraries drift apart).
 *
 * Eye model (200x200 body space): every eye is a tall capsule (the reference design) that can be
 * opened/closed ([BlueEyeShape.open]), widened, tilted, covered from above by a slanted lid
 * (angry / sad / sleepy), pushed up from below by a squint circle (happy ^ ^), and moved by gaze.
 * The two eyes are independent, which gives asymmetric expressions (confused, playful, curious).
 */
data class BlueEyeShape(
    val open: Float = 1f,
    val width: Float = 1f,
    val tilt: Float = -9f,
    val lidDrop: Float = 0f,
    val lidSlant: Float = 0f,
    val squint: Float = 0f,
    val shine: Float = 1f,
    val dy: Float = 0f
) {
    fun toArray(): FloatArray = floatArrayOf(open, width, tilt, lidDrop, lidSlant, squint, shine, dy)

    companion object {
        const val FIELDS = 8
        fun fromArray(a: FloatArray) = BlueEyeShape(a[0], a[1], a[2], a[3], a[4], a[5], a[6], a[7])
    }
}

/** How the pupils/highlights move while an expression is active. */
enum class BlueGaze(val everySec: Float) {
    FORWARD(99f), DOWN(99f), SIDE(99f), UP(99f), SPIN(99f),
    SHY(1.6f), WANDER(2.2f), INSPECT(1.5f), DART(0.45f), SCAN(1.9f)
}

/** Small drawn effects floating around the body. */
enum class BlueFx { NONE, QUESTION, EXCLAIM, SWEAT, TEAR, ZZZ, STEAM, HEARTS, NOTES, SPARKLE, STARS, SCREEN }

data class BlueExpression(
    val id: String,
    val label: String,
    val left: BlueEyeShape,
    val right: BlueEyeShape,
    val color: Int,
    val blush: Float = 0f,
    val bodyTilt: Float = 0f,
    val squash: Float = 0f,
    val energy: Float = 1f,
    val wobble: Float = 0.3f,
    val gaze: BlueGaze = BlueGaze.WANDER,
    val blink: Float = 3.4f,
    val fx: BlueFx = BlueFx.NONE,
    val chew: Float = 0f
)

object BlueExpressions {
    private fun x(
        id: String, label: String,
        left: BlueEyeShape = BlueEyeShape(), right: BlueEyeShape = BlueEyeShape(),
        color: Long = 0xFF7C9CD6, blush: Float = 0f, bodyTilt: Float = 0f, squash: Float = 0f,
        energy: Float = 1f, wobble: Float = 0.3f, gaze: BlueGaze = BlueGaze.WANDER, blink: Float = 3.4f,
        fx: BlueFx = BlueFx.NONE, chew: Float = 0f
    ) = BlueExpression(id, label, left, right, color.toInt(), blush, bodyTilt, squash, energy, wobble, gaze, blink, fx, chew)

    private fun eye(open: Float = 1f, width: Float = 1f, tilt: Float = -9f, lidDrop: Float = 0f, lidSlant: Float = 0f, squint: Float = 0f, shine: Float = 1f, dy: Float = 0f) =
        BlueEyeShape(open, width, tilt, lidDrop, lidSlant, squint, shine, dy)

    // One line per expression — parsed by tests/blue-mascot.test.js (ids + colours) against blue-art.js.
    val ALL: List<BlueExpression> = listOf(
        x("idle", "Normal", color = 0xFF7C9CD6),
        x("confused", "Confused / lost", eye(1.1f, 1.05f, -15f, dy = -0.03f), eye(0.66f, 0.95f, -2f, 0.12f, -0.3f), color = 0xFF8FA3C9, bodyTilt = -7f, energy = 0.8f, wobble = 0.5f, gaze = BlueGaze.SCAN, blink = 2.4f, fx = BlueFx.QUESTION),
        x("curious", "Curious", eye(1.14f, 1.1f, shine = 1.3f), eye(1f, 1f, -9f, shine = 1.1f), color = 0xFF6FB1E8, bodyTilt = 8f, energy = 1.2f, gaze = BlueGaze.INSPECT, blink = 3.8f),
        x("nervous", "Nervous", eye(1.06f, 0.86f, -4f, 0.08f, -0.3f, shine = 0.8f), eye(1.06f, 0.86f, 4f, 0.08f, -0.3f, shine = 0.8f), color = 0xFFB8C3D8, squash = 0.05f, energy = 0.6f, wobble = 1.7f, gaze = BlueGaze.DART, blink = 1.3f, fx = BlueFx.SWEAT),
        x("surprised", "Surprised", eye(1.26f, 1.2f, -3f, shine = 1.4f), eye(1.26f, 1.2f, 3f, shine = 1.4f), color = 0xFF8EC8F5, squash = -0.08f, energy = 1.1f, wobble = 0.8f, gaze = BlueGaze.FORWARD, blink = 0f, fx = BlueFx.EXCLAIM),
        x("happy", "Happy", eye(0.82f, 1.3f, -6f, squint = 0.7f, shine = 1.2f), eye(0.82f, 1.3f, 6f, squint = 0.7f, shine = 1.2f), color = 0xFF6FA8F0, energy = 1.5f, gaze = BlueGaze.FORWARD, blink = 0f, fx = BlueFx.SPARKLE),
        x("excited", "Excited", eye(1.16f, 1.12f, -6f, shine = 1.55f), eye(1.16f, 1.12f, 6f, shine = 1.55f), color = 0xFF5FA2F4, squash = -0.04f, energy = 2f, wobble = 0.7f, gaze = BlueGaze.WANDER, blink = 4.5f, fx = BlueFx.SPARKLE),
        x("sad", "Sad", eye(0.96f, 1f, -3f, 0.2f, -0.75f, shine = 1.15f, dy = 0.06f), eye(0.96f, 1f, 3f, 0.2f, -0.75f, shine = 1.15f, dy = 0.06f), color = 0xFF6C80AA, squash = 0.1f, energy = 0.4f, wobble = 0.2f, gaze = BlueGaze.DOWN, blink = 3f, fx = BlueFx.TEAR),
        x("sleepy", "Sleepy", eye(0.78f, lidDrop = 0.55f, shine = 0.8f), eye(0.78f, lidDrop = 0.55f, shine = 0.8f), color = 0xFF7A8DB5, squash = 0.08f, energy = 0.35f, wobble = 0.15f, gaze = BlueGaze.DOWN, blink = 1.9f, fx = BlueFx.ZZZ),
        x("sleeping", "Asleep", eye(0.07f, 1.2f, -4f), eye(0.07f, 1.2f, 4f), color = 0xFF71829F, squash = 0.14f, energy = 0.25f, wobble = 0.1f, gaze = BlueGaze.FORWARD, blink = 0f, fx = BlueFx.ZZZ),
        x("angry", "Angry", eye(0.92f, 1f, -6f, 0.36f, 0.9f, shine = 0.5f), eye(0.92f, 1f, 6f, 0.36f, 0.9f, shine = 0.5f), color = 0xFFE0584F, squash = 0.08f, energy = 1.2f, wobble = 1f, gaze = BlueGaze.FORWARD, blink = 0f, fx = BlueFx.STEAM),
        x("embarrassed", "Embarrassed", eye(0.8f, 1f, -4f, 0.06f, 0f, 0.2f, 1.2f), eye(0.8f, 1f, 4f, 0.06f, 0f, 0.2f, 1.2f), color = 0xFFE7A3BF, blush = 1f, bodyTilt = 5f, squash = 0.04f, energy = 0.8f, wobble = 0.9f, gaze = BlueGaze.SHY, blink = 2f),
        x("playful", "Playful", eye(0.78f, 1f, -12f, 0.26f, 0.55f, 0.1f), eye(1.12f, 1.12f, -4f, shine = 1.35f), color = 0xFF76C7DA, bodyTilt = -8f, energy = 1.6f, wobble = 0.6f, gaze = BlueGaze.SIDE, blink = 3f, fx = BlueFx.SPARKLE),
        x("focused", "Focused", eye(0.82f, 0.92f, -6f, 0.15f, 0.25f, shine = 0.9f), eye(0.82f, 0.92f, 6f, 0.15f, 0.25f, shine = 0.9f), color = 0xFF5E8AD0, squash = 0.03f, energy = 0.35f, wobble = 0.1f, gaze = BlueGaze.FORWARD, blink = 5.5f),
        x("watching", "Watching", eye(1f, 1f, shine = 1.1f), eye(1f, 1f, shine = 1.1f), color = 0xFF7E9AD0, bodyTilt = 3f, energy = 0.6f, wobble = 0.2f, gaze = BlueGaze.SCAN, blink = 4f),
        x("music", "Listening to music", eye(0.95f, 1.2f, -6f, squint = 0.55f, shine = 1.2f), eye(0.95f, 1.2f, 6f, squint = 0.55f, shine = 1.2f), color = 0xFF8A7CE0, energy = 1.7f, wobble = 0.5f, gaze = BlueGaze.FORWARD, blink = 0f, fx = BlueFx.NOTES),
        x("video", "Reacting to video", eye(1.12f, 1.08f, shine = 1.35f), eye(1.12f, 1.08f, shine = 1.35f), color = 0xFF62B0D8, squash = 0.04f, energy = 0.6f, wobble = 0.3f, gaze = BlueGaze.SCAN, blink = 5f, fx = BlueFx.SCREEN),
        x("love", "In love", eye(0.9f, 1.18f, -6f, squint = 0.55f, shine = 1.6f), eye(0.9f, 1.18f, 6f, squint = 0.55f, shine = 1.6f), color = 0xFFF0A5D2, blush = 0.7f, energy = 1.4f, gaze = BlueGaze.FORWARD, blink = 0f, fx = BlueFx.HEARTS),
        x("bored", "Bored", eye(0.86f, 1f, -6f, 0.34f, shine = 0.85f), eye(0.86f, 1f, 6f, 0.34f, shine = 0.85f), color = 0xFF7E92B8, squash = 0.05f, energy = 0.45f, wobble = 0.15f, gaze = BlueGaze.SIDE, blink = 2.8f),
        x("dizzy", "Dizzy", eye(1f, 1f, -26f), eye(1f, 1f, 26f), color = 0xFF90B4B0, energy = 0.9f, wobble = 2.4f, gaze = BlueGaze.SPIN, blink = 0f, fx = BlueFx.STARS),
        x("eating", "Nom nom", eye(0.9f, 1.2f, -6f, squint = 0.5f, shine = 1.2f), eye(0.9f, 1.2f, 6f, squint = 0.5f, shine = 1.2f), color = 0xFF78A9E6, energy = 1.9f, wobble = 0.4f, gaze = BlueGaze.FORWARD, blink = 0f, fx = BlueFx.SPARKLE, chew = 1f)
    )

    private val byId: Map<String, BlueExpression> = ALL.associateBy { it.id }
    val IDLE: BlueExpression = byId.getValue("idle")
    val ids: List<String> get() = ALL.map { it.id }

    fun get(id: String?): BlueExpression = byId[id] ?: IDLE
    fun has(id: String?): Boolean = id != null && byId.containsKey(id)

    /**
     * Maps the companion vocabulary the shared controllers speak (expression / prop / pose set by
     * RumiAnimationController) onto BLUE's own library. Headphones always read as "listening to
     * music", popcorn as "reacting to video", study props as "focused".
     */
    fun resolve(expression: String, prop: String, studyMode: Boolean = false): String {
        if (studyMode) return "focused"
        if (has(expression) && expression != "happy" && expression != "idle") return expression
        return when {
            prop == "headphones" -> "music"
            prop == "popcorn" -> "video"
            prop == "book" || prop == "graduation_cap" -> "focused"
            else -> when (expression) {
                "dance" -> "excited"
                "mischievous", "sassy" -> "playful"
                "yawn" -> "sleepy"
                "peek" -> "surprised"
                else -> if (has(expression)) expression else "idle"
            }
        }
    }
}
