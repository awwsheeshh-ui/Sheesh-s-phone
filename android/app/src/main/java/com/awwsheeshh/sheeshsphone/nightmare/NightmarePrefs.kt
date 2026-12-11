package com.awwsheeshh.sheeshsphone.nightmare

import android.content.Context

/**
 * Nightmare's own SharedPreferences file. Separate from Re-Focus and Rumi
 * storage on purpose: neither app can read or change Nightmare's state by
 * accident, and turning Nightmare off cannot disturb REGAIN.
 */
class NightmarePrefs(context: Context) : NightmareKv {

    private val prefs = context.applicationContext.getSharedPreferences(FILE, Context.MODE_PRIVATE)

    override fun get(key: String): String? = prefs.getString(key, null)

    override fun put(key: String, value: String) {
        // commit() rather than apply(): an access grant must be on disk before the
        // gate closes, or a crash could forget an unlock that is already running.
        prefs.edit().putString(key, value).commit()
    }

    companion object {
        const val FILE = "nightmare_native"
    }
}
