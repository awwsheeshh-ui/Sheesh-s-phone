package com.awwsheeshh.sheeshsphone

import android.content.Context

/**
 * Backwards-compatible delegate forwarding to RumiPreferences.
 */
object RumiPrefs {
    fun isEnabled(ctx: Context): Boolean = RumiPreferences.isEnabled(ctx)
    fun setEnabled(ctx: Context, value: Boolean) = RumiPreferences.setEnabled(ctx, value)

    fun isHidden(ctx: Context): Boolean = RumiPreferences.isHidden(ctx)
    fun setHidden(ctx: Context, value: Boolean) = RumiPreferences.setHidden(ctx, value)

    fun getXFraction(ctx: Context): Float = RumiPreferences.getXFraction(ctx)
    fun getYFraction(ctx: Context): Float = RumiPreferences.getYFraction(ctx)
    fun setPositionFraction(ctx: Context, xf: Float, yf: Float) = RumiPreferences.setPositionFraction(ctx, xf, yf)
    fun resetPosition(ctx: Context) = RumiPreferences.resetPosition(ctx)

    fun getSizeDp(ctx: Context): Int = RumiPreferences.getSizeDp(ctx)
    fun setSizeDp(ctx: Context, dp: Int) = RumiPreferences.setSizeDp(ctx, dp)

    fun getOpacity(ctx: Context): Float = RumiPreferences.getOpacity(ctx)
    fun setOpacity(ctx: Context, alpha: Float) = RumiPreferences.setOpacity(ctx, alpha)

    fun isSpeechBubbles(ctx: Context): Boolean = RumiPreferences.isSpeechBubbles(ctx)
    fun setSpeechBubbles(ctx: Context, value: Boolean) = RumiPreferences.setSpeechBubbles(ctx, value)

    fun getMood(ctx: Context): String = RumiPreferences.getMood(ctx)
    fun setMood(ctx: Context, mood: String) = RumiPreferences.setMood(ctx, mood)

    fun isSleeping(ctx: Context): Boolean = RumiPreferences.isSleeping(ctx)
    fun setSleeping(ctx: Context, sleeping: Boolean) = RumiPreferences.setSleeping(ctx, sleeping)
    fun isManualStudyMode(ctx: Context): Boolean = RumiPreferences.isManualStudyMode(ctx)
    fun setManualStudyMode(ctx: Context, enabled: Boolean) = RumiPreferences.setManualStudyMode(ctx, enabled)
    fun isRefocusStudyMode(ctx: Context): Boolean = RumiPreferences.isRefocusStudyMode(ctx)
    fun setRefocusStudyMode(ctx: Context, enabled: Boolean) = RumiPreferences.setRefocusStudyMode(ctx, enabled)
    fun isStudyMode(ctx: Context): Boolean = RumiPreferences.isStudyMode(ctx)
}
