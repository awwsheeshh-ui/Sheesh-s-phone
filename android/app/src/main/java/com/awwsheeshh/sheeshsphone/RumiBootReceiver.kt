package com.awwsheeshh.sheeshsphone

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Settings
import androidx.core.content.ContextCompat

/**
 * Restores RumiFloatingService after a device reboot or an app update, but only
 * when the user previously enabled system-wide floating Rumi and the overlay
 * permission is still granted. An update kills the process and with it the
 * overlay window, so without this Rumi would silently disappear until the app
 * was opened again; the service then rebuilds exactly one overlay from the
 * saved position, size and wardrobe.
 */
class RumiBootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context?, intent: Intent?) {
        if (context == null) return
        when (intent?.action) {
            Intent.ACTION_BOOT_COMPLETED,
            Intent.ACTION_TIMEZONE_CHANGED,
            Intent.ACTION_DATE_CHANGED,
            "android.intent.action.TIME_SET",
            "android.app.action.SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED",
            Intent.ACTION_MY_PACKAGE_REPLACED -> {
                // OEM killers take the WebView down with the screen; the native nudge
        // chain keeps the check-ins the user opted into alive without them.
        RumiNudgeWorker.schedule(context)
        RumiReminderScheduler.restoreSaved(context)
                RumiDailyReportScheduler.restoreSaved(context)
            }
            else -> return
        }
        if (intent?.action != Intent.ACTION_BOOT_COMPLETED && intent?.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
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
