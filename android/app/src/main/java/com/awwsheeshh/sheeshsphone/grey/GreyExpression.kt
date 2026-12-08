package com.awwsheeshh.sheeshsphone.grey

/**
 * GREY's own expression library.
 *
 * These are *eye states*: GREY communicates with his eyes first and his words
 * second. The first fifteen entries are the required set; the rest are small
 * extensions used by existing Rumi interactions (petting, feeding, the circular
 * "dizzy" gesture, sleeping).
 *
 * [id] is the wire name. It is deliberately not Rumi's vocabulary: Rumi's
 * strings ("idle", "dance", ...) are translated by [GreyExpressionResolver].
 */
enum class GreyExpression(val id: String) {
    NORMAL("normal"),
    CONFUSED("confused"),
    CURIOUS("curious"),
    NERVOUS("nervous"),
    SURPRISED("surprised"),
    HAPPY("happy"),
    SAD("sad"),
    SLEEPY("sleepy"),
    ANGRY("angry"),
    EMBARRASSED("embarrassed"),
    PLAYFUL("playful"),
    FOCUSED("focused"),
    WATCHING("watching"),
    MUSIC("music"),
    VIDEO("video"),

    // Extensions
    LOVE("love"),
    EATING("eating"),
    DIZZY("dizzy"),
    BORED("bored"),
    SLEEPING("sleeping");

    companion object {
        /** The fifteen states every build must support. */
        val REQUIRED: List<GreyExpression> = listOf(
            NORMAL, CONFUSED, CURIOUS, NERVOUS, SURPRISED, HAPPY, SAD, SLEEPY,
            ANGRY, EMBARRASSED, PLAYFUL, FOCUSED, WATCHING, MUSIC, VIDEO
        )

        /** GREY-only ids that are not also part of Rumi's vocabulary. */
        val GREY_ONLY_IDS: Set<String> = setOf(
            "normal", "confused", "curious", "nervous", "embarrassed", "playful",
            "watching", "music", "video", "dizzy"
        )

        val ids: Set<String> = values().map { it.id }.toSet()

        fun fromId(raw: String?): GreyExpression? =
            values().firstOrNull { it.id == raw?.trim()?.lowercase() }
    }
}

/**
 * Translates the shared companion vocabulary - the `expression`, `prop` and
 * `pose` strings the existing Rumi behaviour engine, toolkit and service
 * already emit through `RumiCharacterView` - into GREY's eye states.
 *
 * This is what lets GREY reuse the existing music / video / typing / charging
 * detection untouched while *expressing* it differently: Rumi puts on
 * headphones and dances, GREY gets glossy listening eyes and a body sway; Rumi
 * eats popcorn, GREY stares at the screen with the picture reflected in his
 * pupils.
 *
 * Pure and total: any input yields an expression.
 */
object GreyExpressionResolver {

    @Suppress("UNUSED_PARAMETER")
    fun resolve(expression: String?, prop: String?, pose: String?, studyMode: Boolean = false): GreyExpression {
        if (studyMode) return GreyExpression.FOCUSED
        val expr = expression?.trim()?.lowercase().orEmpty()
        val p = prop?.trim()?.lowercase().orEmpty()

        // Ids that only exist in GREY's vocabulary always win.
        if (expr in GreyExpression.GREY_ONLY_IDS) GreyExpression.fromId(expr)?.let { return it }

        // Prop-driven context states: the activity matters more than the mood.
        if (p == "headphones" && expr != "surprised" && expr != "sleeping") return GreyExpression.MUSIC
        if (p == "popcorn") return if (expr == "bored") GreyExpression.WATCHING else GreyExpression.VIDEO
        if (p == "graduation_cap") return GreyExpression.FOCUSED
        if (p == "book" && expr != "sleepy" && expr != "sleeping") return GreyExpression.FOCUSED

        return when (expr) {
            "idle", "", "normal" -> GreyExpression.NORMAL
            "happy", "excited", "cheer" -> GreyExpression.HAPPY
            // Without the headphones prop "dance" is a celebration, not listening.
            "dance" -> GreyExpression.HAPPY
            "love" -> GreyExpression.LOVE
            "eating" -> GreyExpression.EATING
            "angry", "irritated" -> GreyExpression.ANGRY
            "sad" -> GreyExpression.SAD
            "sleepy", "yawn", "tired" -> GreyExpression.SLEEPY
            "sleeping" -> GreyExpression.SLEEPING
            "surprised", "shocked" -> GreyExpression.SURPRISED
            "mischievous", "sassy" -> GreyExpression.PLAYFUL
            "bored" -> GreyExpression.BORED
            "focused", "study" -> GreyExpression.FOCUSED
            else -> GreyExpression.NORMAL
        }
    }
}
