package com.awwsheeshh.neetmare

import android.app.admin.DeviceAdminReceiver
import android.content.ComponentName
import android.content.Context

/** No device policies are requested. Android blocks uninstall while this admin
 * is active; the user can always deactivate it from Android Settings. */
class NightmareDeviceAdminReceiver : DeviceAdminReceiver() {
    companion object {
        fun componentName(context: Context): ComponentName =
            ComponentName(context.applicationContext, NightmareDeviceAdminReceiver::class.java)
    }
}
