package com.awwsheeshh.sheeshsphone

import android.Manifest
import android.os.Build
import androidx.work.WorkManager
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import org.json.JSONArray
import org.json.JSONObject

@CapacitorPlugin(
    name = "RumiDaily",
    permissions = [Permission(strings = [Manifest.permission.POST_NOTIFICATIONS], alias = "notifications")]
)
class RumiDailyPlugin : Plugin() {
    @PluginMethod
    fun syncReminders(call: PluginCall) {
        val accountId = call.getString("accountId")
        val payload = call.getString("payload")
        if (accountId.isNullOrBlank() || payload.isNullOrBlank() || payload.length > 750_000) {
            call.reject("Valid accountId and reminder payload are required")
            return
        }
        try {
            val root = JSONObject(payload)
            val reminders = root.optJSONArray("reminders") ?: JSONArray()
            if (reminders.length() > 200) { call.reject("At most 200 local reminders may be scheduled"); return }
            val policy = root.optJSONObject("policy") ?: JSONObject()
            RumiReminderScheduler.sync(context, accountId, reminders, policy)
            call.resolve(JSObject().put("ok", true).put("count", reminders.length()).put("notificationsEnabled", RumiReminderScheduler.notificationsAllowedForPlugin(context)))
        } catch (error: Exception) {
            call.reject("Could not reconcile local reminders", error)
        }
    }

    @PluginMethod
    fun cancelAll(call: PluginCall) {
        val accountId = call.getString("accountId")
        if (accountId.isNullOrBlank()) { call.reject("accountId is required"); return }
        RumiReminderScheduler.sync(context, accountId, JSONArray(), JSONObject())
        call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun getStatus(call: PluginCall) {
        call.resolve(JSObject().put("supported", true).put("notificationsEnabled", RumiReminderScheduler.notificationsAllowedForPlugin(context)))
    }

    @PluginMethod
    fun requestNotificationPermission(call: PluginCall) {
        if (Build.VERSION.SDK_INT < 33) {
            call.resolve(JSObject().put("granted", true))
            return
        }
        if (getPermissionState("notifications") == PermissionState.GRANTED) {
            call.resolve(JSObject().put("granted", true))
            return
        }
        requestPermissionForAlias("notifications", call, "notificationPermissionResult")
    }

    @PermissionCallback
    private fun notificationPermissionResult(call: PluginCall) {
        call.resolve(JSObject().put("granted", getPermissionState("notifications") == PermissionState.GRANTED))
    }
}
