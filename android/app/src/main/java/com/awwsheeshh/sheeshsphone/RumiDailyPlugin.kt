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
    fun syncDailyReport(call: PluginCall) {
        val accountId = call.getString("accountId")
        val configRaw = call.getString("config")
        val snapshotRaw = call.getString("snapshot")
        if (accountId.isNullOrBlank() || configRaw.isNullOrBlank() || configRaw.length > 20_000 || (snapshotRaw?.length ?: 0) > 500_000) {
            call.reject("Valid report account, settings, and snapshot are required")
            return
        }
        try {
            val importedLegacy = RumiDailyReportScheduler.sync(
                context,
                accountId,
                JSONObject(configRaw),
                snapshotRaw?.takeIf { it.isNotBlank() }?.let { JSONObject(it) }
            )
            call.resolve(JSObject().put("ok", true).put("legacyPendingImported", importedLegacy))
        } catch (error: Exception) {
            call.reject("Could not schedule Rumi's daily report", error)
        }
    }

    @PluginMethod
    fun getPendingDailyReports(call: PluginCall) {
        val accountId = call.getString("accountId")
        if (accountId.isNullOrBlank()) { call.reject("accountId is required"); return }
        call.resolve(JSObject().put("reports", RumiDailyReportScheduler.pending(context, accountId)))
    }

    @PluginMethod
    fun acknowledgeDailyReport(call: PluginCall) {
        val accountId = call.getString("accountId")
        val reportId = call.getString("reportId")
        val localDate = call.getString("date")
        if (accountId.isNullOrBlank() || reportId.isNullOrBlank() || localDate.isNullOrBlank()) {
            call.reject("accountId, reportId, and date are required")
            return
        }
        val saved = RumiDailyReportScheduler.acknowledge(context, accountId, reportId, localDate)
        call.resolve(JSObject().put("ok", saved))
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
