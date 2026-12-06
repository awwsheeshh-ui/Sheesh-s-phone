package com.awwsheeshh.sheeshsphone

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Settings
import androidx.core.content.ContextCompat

/**
 * Restores RumiFloatingService after device reboot only when the user previously
 * enabled system-wide floating Rumi and overlay permission is still granted.
 */
class RumiBootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context?, intent: Intent?) {
        if (context == null || intent?.action != Intent.ACTION_BOOT_COMPLETED) return
        if (!RumiPreferences.isEnabled(context)) return
        if (!Settings.canDrawOverlays(context)) return
        val start = Intent(context, RumiFloatingService::class.java).apply {
            action = RumiFloatingService.ACTION_START
        }
        try {
            ContextCompat.startForegroundService(context, start)
        } catch (_: Exception) {}
    }
}
