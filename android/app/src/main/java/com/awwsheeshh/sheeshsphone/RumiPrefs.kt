package com.awwsheeshh.sheeshsphone

import android.content.Context
import android.content.SharedPreferences

object RumiPrefs {
    private const val PREF_NAME = "rumi_overlay_prefs"
    private const val KEY_ENABLED = "enabled"
    private const val KEY_HIDDEN = "hidden"
    private const val KEY_X_FRAC = "x_frac"
    private const val KEY_Y_FRAC = "y_frac"
    private const val KEY_SIZE_DP = "size_dp"
    private const val KEY_OPACITY = "opacity"
    private const val KEY_BUBBLES = "speech_bubbles"
    private const val KEY_MOOD = "mood"
    private const val KEY_SLEEPING = "sleeping"

    private fun prefs(ctx: Context): SharedPreferences =
        ctx.applicationContext.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)

    fun isEnabled(ctx: Context): Boolean = prefs(ctx).getBoolean(KEY_ENABLED, false)
    fun setEnabled(ctx: Context, value: Boolean) { prefs(ctx).edit().putBoolean(KEY_ENABLED, value).apply() }

    fun isHidden(ctx: Context): Boolean = prefs(ctx).getBoolean(KEY_HIDDEN, false)
    fun setHidden(ctx: Context, value: Boolean) { prefs(ctx).edit().putBoolean(KEY_HIDDEN, value).apply() }

    fun getXFraction(ctx: Context): Float = prefs(ctx).getFloat(KEY_X_FRAC, 0.92f).coerceIn(0f, 1f)
    fun getYFraction(ctx: Context): Float = prefs(ctx).getFloat(KEY_Y_FRAC, 0.56f).coerceIn(0f, 1f)
    fun setPositionFraction(ctx: Context, xf: Float, yf: Float) {
        prefs(ctx).edit()
            .putFloat(KEY_X_FRAC, xf.coerceIn(0f, 1f))
            .putFloat(KEY_Y_FRAC, yf.coerceIn(0f, 1f))
            .apply()
    }

    fun resetPosition(ctx: Context) {
        setPositionFraction(ctx, 0.92f, 0.56f)
    }

    fun getSizeDp(ctx: Context): Int = prefs(ctx).getInt(KEY_SIZE_DP, 88).coerceIn(64, 132)
    fun setSizeDp(ctx: Context, dp: Int) { prefs(ctx).edit().putInt(KEY_SIZE_DP, dp.coerceIn(64, 132)).apply() }

    fun getOpacity(ctx: Context): Float = prefs(ctx).getFloat(KEY_OPACITY, 1.0f).coerceIn(0.35f, 1.0f)
    fun setOpacity(ctx: Context, alpha: Float) { prefs(ctx).edit().putFloat(KEY_OPACITY, alpha.coerceIn(0.35f, 1.0f)).apply() }

    fun isSpeechBubbles(ctx: Context): Boolean = prefs(ctx).getBoolean(KEY_BUBBLES, true)
    fun setSpeechBubbles(ctx: Context, value: Boolean) { prefs(ctx).edit().putBoolean(KEY_BUBBLES, value).apply() }

    fun getMood(ctx: Context): String = prefs(ctx).getString(KEY_MOOD, "idle") ?: "idle"
    fun setMood(ctx: Context, mood: String) { prefs(ctx).edit().putString(KEY_MOOD, mood).apply() }

    fun isSleeping(ctx: Context): Boolean = prefs(ctx).getBoolean(KEY_SLEEPING, false)
    fun setSleeping(ctx: Context, sleeping: Boolean) { prefs(ctx).edit().putBoolean(KEY_SLEEPING, sleeping).apply() }
}
