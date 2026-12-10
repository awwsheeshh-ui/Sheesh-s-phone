package com.awwsheeshh.refocus
import android.content.ComponentName
import android.content.Context
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
class RefocusNotificationListenerService : NotificationListenerService() {
 companion object {
  fun isPermissionGranted(ctx: Context): Boolean {
   return try {
    val enabled=Settings.Secure.getString(ctx.contentResolver,"enabled_notification_listeners") ?: return false
    val flat=ComponentName(ctx,RefocusNotificationListenerService::class.java).flattenToString()
    enabled.split(':').any { it.equals(flat,ignoreCase=true) }
   } catch (_:Exception) { false }
  }
 }
 override fun onNotificationPosted(sbn:StatusBarNotification?) {
  val pkg=sbn?.packageName ?: return
  if(pkg!=packageName && RefocusEngine.shouldBlockNotification(applicationContext,pkg)) runCatching { cancelNotification(sbn.key) }
 }
}