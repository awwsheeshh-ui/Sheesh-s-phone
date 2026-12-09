package com.awwsheeshh.sheeshsphone.grey

import kotlin.random.Random

/**
 * What GREY says. Short, wide-eyed, a little lost - never Rumi's phrasing.
 *
 * Speech is secondary to the eyes, so lines are brief. Two entry points:
 *  - [line] for the companion's own interactions (pet, feed, tap, ...);
 *  - [translateContextLine] for the fixed lines the shared behaviour engine
 *    emits about what the phone is doing (music, video, typing, ...), so the
 *    detection code stays shared while the words are GREY's.
 */
object GreyVoice {

    private val lines: Map<String, List<String>> = mapOf(
        "tap" to listOf("Eep! …oh. Hi!", "Boing!", "Hehe, that wobbles!", "Wh-what was that?"),
        "pet" to listOf("Mmmm… squishy happy~", "Again, again!", "I'm wobbling on purpose!"),
        "feed" to listOf("Nom! …is it a gummy? Am I a gummy?", "Mmf! Tasty-wobbly!", "Thank you! I think!"),
        "hug" to listOf("Squish! Don't pop me!", "Warm… I like warm.", "Hug-wobble!"),
        "play" to listOf("Boing boing boing!", "Catch me! …wait, where am I?", "Wheee-ee-ee!"),
        "sleep" to listOf("Gonna melt into a puddle now… zzz", "Squishing down… night night…"),
        "wake" to listOf("Mrp?! Oh! I'm awake!", "Where… oh. Hi!"),
        "yawn" to listOf("Mmm… my edges are sleepy…", "Yaaawn… wobble…"),
        "toolkit" to listOf("Um, one second… opening things!", "Buttons! So many buttons…"),
        "dizzy" to listOf("Wooo… everything is jelly…", "I… spun… too much…"),
        "thrown" to listOf("W-WHEEEE!", "Aaaa! I'm flying!"),
        "bounce.soft" to listOf("Boing~", "Hehe!"),
        "bounce.medium" to listOf("Eep! The wall is hard!", "Oof! Boing!"),
        "bounce.hard" to listOf("Owww… I'm all squished…", "Stars… I see stars…"),
        "grab" to listOf("Eek! I'm being picked up!", "Where are we going?"),
        "blush" to listOf("D-don't look at me like that…", "Eh… my cheeks are hot…")
    )

    /** Rumi-engine context lines and GREY's version of each. */
    private val context: Map<String, String> = mapOf(
        "Ooh, music! ♪" to "Ooo… what's that sound? It tickles~ ♪",
        "Popcorn time!" to "Ooh! Tiny moving pictures?!",
        "Whatcha typing?" to "Your fingers are so fast… what does it say?",
        "You got this!!" to "Boing! You can do it!",
        "Comfy charge time~" to "Mmm… something warm is filling me up…",
        "Ping!" to "Eep! Something pinged me!"
    )

    fun line(key: String, random: Random = Random.Default): String {
        val options = lines[key] ?: return ""
        return options[random.nextInt(options.size)]
    }

    fun hasLine(key: String): Boolean = lines.containsKey(key)

    fun keys(): Set<String> = lines.keys

    /** GREY's version of a shared context line; unknown text (reminders, AI replies) passes through untouched. */
    fun translateContextLine(text: String): String = context[text] ?: text
}
