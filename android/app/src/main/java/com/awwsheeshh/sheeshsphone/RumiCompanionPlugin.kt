package com.awwsheeshh.sheeshsphone

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * Storage + capability bridge for Rumi's memory, chat and proactive features.
 *
 * It does NOT mutate life data (to-dos, goals, habits, journal): the WebView adapters own those.
 * It only persists Rumi's own collections (see [RumiCollections]) and reports platform capability.
 * No SQL, shell or arbitrary file path ever comes from JavaScript: names are allow-listed.
 */
@CapacitorPlugin(name = "RumiCompanion")
class RumiCompanionPlugin : Plugin() {
    private fun privateStore() = RumiPrivateFileStore(File(context.noBackupFilesDir, RumiCollections.PRIVATE_DIR))
    private fun db() = SheeshDatabaseHelper.getInstance(context)

    @PluginMethod
    fun loadCollection(call: PluginCall) {
        val name = call.getString("name") ?: return call.reject("name required")
        if (!RumiCollections.isAllowed(name)) return call.reject("unknown collection")
        try {
            val json = if (RumiCollections.isDeviceOnly(name)) privateStore().read(name) else db().loadDocs(name)
            call.resolve(JSObject().put("ok", true).put("json", json).put("durability", if (RumiCollections.isDeviceOnly(name)) "device_only_no_backup" else "database_backed_up"))
        } catch (e: Exception) { call.reject("load failed", e) }
    }

    @PluginMethod
    fun saveCollection(call: PluginCall) {
        val name = call.getString("name") ?: return call.reject("name required")
        val json = RumiCollections.normalise(name, call.getString("json") ?: "") ?: return call.reject("invalid collection payload")
        try {
            val ok = if (RumiCollections.isDeviceOnly(name)) privateStore().write(name, json) else { db().replaceDocs(name, json); true }
            call.resolve(JSObject().put("ok", ok))
        } catch (e: Exception) { call.reject("save failed", e) }
    }

    /** Erases every Rumi collection on this device (the "delete all Rumi data" control). */
    @PluginMethod
    fun wipeAll(call: PluginCall) {
        try {
            privateStore().wipeAll()
            RumiCollections.DB_BACKED.forEach { db().replaceDocs(it, RumiCollections.empty(it)) }
            call.resolve(JSObject().put("ok", true))
        } catch (e: Exception) { call.reject("wipe failed", e) }
    }

    /** Foreground time per package over the last [windowMinutes]. Needs Usage Access; labels are applied in JS. */
    @PluginMethod
    fun getUsageSample(call: PluginCall) {
        val minutes = (call.getInt("windowMinutes") ?: 15).coerceIn(5, 120)
        if (!RumiAppActivityMonitor.hasUsageAccess(context)) { call.resolve(JSObject().put("ok", true).put("hasAccess", false)); return }
        val now = System.currentTimeMillis()
        val start = now - minutes * 60_000L
        val byDay = RefocusUsage.perDay(context, start, now)
        val totals = HashMap<String, Long>()
        byDay.values.forEach { m -> m.forEach { (pkg, ms) -> totals[pkg] = (totals[pkg] ?: 0L) + ms } }
        val arr = JSONArray()
        totals.entries.filter { it.value >= 30_000L && it.key != context.packageName }.sortedByDescending { it.value }.take(12).forEach { (pkg, ms) ->
            val label = runCatching { context.packageManager.getApplicationLabel(context.packageManager.getApplicationInfo(pkg, 0)).toString() }.getOrDefault(pkg)
            arr.put(JSONObject().put("pkg", pkg).put("name", label).put("ms", ms))
        }
        call.resolve(JSObject().put("ok", true).put("hasAccess", true).put("at", now).put("windowMinutes", minutes).put("packages", arr))
    }

    @PluginMethod
    fun getReminderCapability(call: PluginCall) {
        val cap = RumiExactAlarms.capability(context)
        cap.put("notificationsAllowed", RumiReminderScheduler.notificationsAllowedForPlugin(context))
        call.resolve(JSObject(cap.toString()).put("ok", true))
    }

    @PluginMethod
    fun openExactAlarmSettings(call: PluginCall) {
        try {
            val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:${context.packageName}"))
            else Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}"))
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent); call.resolve(JSObject().put("ok", true))
        } catch (e: Exception) { call.resolve(JSObject().put("ok", false)) }
    }

    /** Honest description of what is and is not backed up, for the in-app privacy page. */
    @PluginMethod
    fun getBackupBoundary(call: PluginCall) {
        call.resolve(JSObject()
            .put("ok", true)
            .put("backedUp", JSONArray(listOf("Ordinary memories and memory-consent switches (table rumi_docs inside sheesh_phone.db: included in Android Auto Backup with the whole database file, and in the in-app backup module rumi_memory).")))
            .put("excluded", JSONArray(listOf("Private/sensitive memories", "Review inbox", "Chat history", "Nudge settings and state", "Outbox and action ledger", "'Don't suggest again' rules", "The on-device model (rumi-ai/)")))
            .put("note", "Auto Backup cannot exclude single database tables; sensitive data is therefore kept in noBackupFilesDir instead of the database."))
    }

    /** One-time bridge to migrate Gemini Rumi's independent memory/chat store into Orbi. */
    @PluginMethod
    fun exportLegacyOrbiData(call: PluginCall) {
        try {
            val legacy = com.awwsheeshh.sheeshsphone.rumi2.Rumi2Database.getInstance(context)
            val sessions = legacy.listSessions(100)
            val messages = JSONArray()
            var remaining = 500
            for (i in sessions.length() - 1 downTo 0) {
                if (remaining <= 0) break
                val session = sessions.optJSONObject(i) ?: continue
                val rows = legacy.listMessages(session.optString("id"), minOf(remaining, 200))
                for (j in 0 until rows.length()) { messages.put(rows.getJSONObject(j)); remaining-- }
            }
            call.resolve(JSObject().put("ok", true)
                .put("memories", legacy.listMemories(includePrivate = true))
                .put("sessions", sessions).put("messages", messages))
        } catch (error: Exception) { call.resolve(JSObject().put("ok", false).put("error", "legacy_data_unavailable")) }
    }
}
