package com.awwsheeshh.sheeshsphone

import android.app.admin.DeviceAdminReceiver
import android.content.ComponentName
import android.content.Context

/**
 * Re-Focus "Uninstall protection". Declares no policies: while this admin is active Android
 * will not let the app be uninstalled until the admin is deactivated in Settings.
 */
class RefocusDeviceAdminReceiver : DeviceAdminReceiver() {
    companion object {
        fun componentName(context: Context): ComponentName =
            ComponentName(context.applicationContext, RefocusDeviceAdminReceiver::class.java)
    }
}
