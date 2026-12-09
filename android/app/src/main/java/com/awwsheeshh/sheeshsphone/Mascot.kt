package com.awwsheeshh.sheeshsphone

import android.content.Context

/**
 * The selectable floating mascots. Exactly one is active at any time; the choice lives in
 * Rumi's existing overlay preferences (key `active_mascot`), so it survives app/service/device
 * restarts, is covered by the existing `rumi_customizations` backup entry, and never needs a new
 * data store. Rumi is the default, which keeps every existing installation unchanged.
 */
enum class Mascot(val id: String, val displayName: String) {
    RUMI("rumi", "Rumi"),
    BLUE("blue", "BLUE"),
    GREY("grey", "GREY");

    companion object {
        val DEFAULT = RUMI

        /** Unknown, null or corrupt values fall back to Rumi — never to "both" or "none". */
        fun fromId(raw: String?): Mascot = values().firstOrNull { it.id == raw?.trim()?.lowercase() } ?: DEFAULT

        fun isValid(raw: String?): Boolean = values().any { it.id == raw?.trim()?.lowercase() }
    }
}

object MascotPrefs {
    fun get(ctx: Context): Mascot = Mascot.fromId(RumiPreferences.getActiveMascotId(ctx))

    /** Returns true when the selection actually changed. */
    fun set(ctx: Context, mascot: Mascot): Boolean {
        val changed = get(ctx) != mascot
        RumiPreferences.setActiveMascotId(ctx, mascot.id)
        return changed
    }
}
