package com.awwsheeshh.refocus

import android.app.Notification
import android.content.ComponentName
import android.content.Context
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification

/**
 * Optional NotificationListenerService used ONLY for:
 * 1) Allowing MediaSessionManager to observe active music/video sessions across apps.
 * 2) Triggering a privacy-safe "glance" reaction when a notification arrives.
 *
 * STRICT PRIVACY: Never reads notification title, text, sender, or extras.
 */
class RefocusNotificationListenerService : NotificationListenerService() {

    companion object {
        @Volatile
        var isConnected: Boolean = false
            private set

        @Volatile
        var listenerCallback: ((eventType: String, packageName: String?) -> Unit)? = null

        fun isPermissionGranted(ctx: Context): Boolean {
            return try {
                val enabled = Settings.Secure.getString(ctx.contentResolver, "enabled_notification_listeners") ?: return false
                val flat = ComponentName(ctx, RefocusNotificationListenerService::class.java).flattenToString()
                enabled.split(':').any { it.equals(flat, ignoreCase = true) || it.contains(ctx.packageName) }
            } catch (_: Exception) {
                false
            }
        }
    }

    override fun onListenerConnected() {
        super.onListenerConnected()
        isConnected = true
        listenerCallback?.invoke("connected", null)
    }

    override fun onListenerDisconnected() {
        isConnected = false
        listenerCallback?.invoke("disconnected", null)
        super.onListenerDisconnected()
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        val pkg = sbn?.packageName ?: return
        if (pkg == packageName) return
        // Re-Focus "Block notifications": only the package name is used, never the content.
        if (RefocusEngine.shouldBlockNotification(applicationContext, pkg)) {
            try { cancelNotification(sbn.key) } catch (_: Exception) {}
            return
        }
        val notif = sbn.notification ?: return
        // Ignore ongoing background service / transport notifications to avoid noisy reactions
        if ((notif.flags and Notification.FLAG_ONGOING_EVENT) != 0) return
        listenerCallback?.invoke("posted", pkg)
    }
}
