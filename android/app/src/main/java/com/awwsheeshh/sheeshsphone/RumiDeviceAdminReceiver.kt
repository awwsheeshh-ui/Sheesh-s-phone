package com.awwsheeshh.sheeshsphone

import android.app.admin.DeviceAdminReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent

/**
 * Optional Device Administrator receiver used strictly for Rumi's "Lock Phone" quick action
 * when explicitly enabled by the user.
 */
class RumiDeviceAdminReceiver : DeviceAdminReceiver() {
    companion object {
        fun componentName(context: Context): ComponentName =
            ComponentName(context.applicationContext, RumiDeviceAdminReceiver::class.java)
    }

    override fun onEnabled(context: Context, intent: Intent) {
        super.onEnabled(context, intent)
        RumiFloatingService.stateListener?.invoke()
    }

    override fun onDisabled(context: Context, intent: Intent) {
        super.onDisabled(context, intent)
        RumiFloatingService.stateListener?.invoke()
    }
}
