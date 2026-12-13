package com.awwsheeshh.griply

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import org.json.JSONArray
import org.json.JSONObject

class GriplyReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (Build.VERSION.SDK_INT >= 33 &&
            context.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED
        ) return

        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= 26) {
            manager.createNotificationChannel(
                NotificationChannel(CHANNEL_ID, "Griply reminders", NotificationManager.IMPORTANCE_DEFAULT)
            )
        }
        val notificationId = intent.getIntExtra(EXTRA_NOTIFICATION_ID, 1)
        val openApp = PendingIntent.getActivity(
            context,
            notificationId,
            Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT or immutableFlag()
        )
        val notification = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_griply_notification)
            .setContentTitle(intent.getStringExtra(EXTRA_TITLE).orEmpty().ifBlank { "Griply reminder" })
            .setContentText(intent.getStringExtra(EXTRA_BODY).orEmpty())
            .setContentIntent(openApp)
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .build()
        manager.notify(notificationId, notification)
    }

    companion object {
        const val CHANNEL_ID = "griply_reminders_v1"
        const val EXTRA_NOTIFICATION_ID = "notification_id"
        const val EXTRA_TITLE = "title"
        const val EXTRA_BODY = "body"
        fun immutableFlag(): Int = if (Build.VERSION.SDK_INT >= 23) PendingIntent.FLAG_IMMUTABLE else 0
    }
}

class GriplyNativeBridge(private val activity: MainActivity) {
    private val storage by lazy { activity.getSharedPreferences("griply_native_store_v1", Context.MODE_PRIVATE) }

    @android.webkit.JavascriptInterface
    fun loadSnapshot(): String {
        val stored = storage.getString("snapshot", null)
        return stored ?: JSONObject()
            .put("data", emptyGriplyDocument())
            .put("revision", 0)
            .put("updatedAt", 0)
            .toString()
    }

    @android.webkit.JavascriptInterface
    fun saveSnapshot(dataJson: String, expectedRevision: Int): String {
        val data = runCatching { JSONObject(dataJson) }.getOrElse {
            return JSONObject().put("ok", false).put("error", "Griply data is not valid JSON.").toString()
        }
        val invalid = validateGriplyDocument(data)
        if (invalid != null) return JSONObject().put("ok", false).put("error", invalid).toString()
        val previous = runCatching { JSONObject(storage.getString("snapshot", null) ?: "{}") }.getOrDefault(JSONObject())
        val revision = previous.optInt("revision", 0)
        if (revision != expectedRevision) {
            return JSONObject().put("ok", false).put("conflict", true).put("revision", revision).toString()
        }
        val nextRevision = revision + 1
        val updatedAt = maxOf(System.currentTimeMillis() / 1000, previous.optLong("updatedAt", 0) + 1)
        val snapshot = JSONObject().put("data", data).put("revision", nextRevision).put("updatedAt", updatedAt)
        if (!storage.edit().putString("snapshot", snapshot.toString()).commit()) {
            return JSONObject().put("ok", false).put("error", "Android could not persist Griply data.").toString()
        }
        return JSONObject().put("ok", true).put("revision", nextRevision).put("updatedAt", updatedAt).toString()
    }

    private fun emptyGriplyDocument(): JSONObject = JSONObject()
        .put("schemaVersion", 1)
        .put("data", JSONObject().apply {
            listOf("tasks", "habits", "goals", "projects", "lifeAreas", "events", "notes", "tags").forEach { put(it, JSONArray()) }
            put("settings", JSONObject().put("theme", "dark").put("weekStartsOn", 1).put("firstDayOfWeek", 1).put("timeFormat", "24h"))
        })
        .put("updatedAt", 0)

    private fun validateGriplyDocument(document: JSONObject): String? {
        if (document.optInt("schemaVersion", -1) != 1) return "Unsupported Griply schema version."
        val data = document.optJSONObject("data") ?: return "Griply data envelope is missing."
        val arrays = listOf("tasks", "habits", "goals", "projects", "lifeAreas", "events", "notes", "tags")
        for (key in arrays) {
            val records = data.optJSONArray(key) ?: return "Griply collection $key is invalid."
            val ids = mutableSetOf<String>()
            for (index in 0 until records.length()) {
                val item = records.optJSONObject(index) ?: return "Griply collection $key contains an invalid record."
                val id = item.optString("id", "").trim()
                if (id.isEmpty() || !ids.add(id)) return "Griply collection $key contains a missing or duplicate ID."
            }
        }
        if (data.optJSONObject("settings") == null) return "Griply settings are invalid."
        return null
    }

    @android.webkit.JavascriptInterface
    fun requestNotificationPermission(): String {
        if (Build.VERSION.SDK_INT < 33) return "granted"
        if (activity.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) == android.content.pm.PackageManager.PERMISSION_GRANTED) return "granted"
        activity.runOnUiThread {
            activity.requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS), MainActivity.NOTIFICATION_PERMISSION_REQUEST)
        }
        return "requested"
    }

    @android.webkit.JavascriptInterface
    fun scheduleReminder(id: String, title: String, body: String, atEpochMillis: Double) {
        val at = atEpochMillis.toLong()
        if (at <= System.currentTimeMillis()) return
        activity.runOnUiThread {
            val alarmManager = activity.getSystemService(Context.ALARM_SERVICE) as AlarmManager
            val notificationId = id.hashCode().and(Int.MAX_VALUE).coerceAtLeast(1)
            val intent = Intent(activity, GriplyReminderReceiver::class.java).apply {
                putExtra(GriplyReminderReceiver.EXTRA_NOTIFICATION_ID, notificationId)
                putExtra(GriplyReminderReceiver.EXTRA_TITLE, title.take(120))
                putExtra(GriplyReminderReceiver.EXTRA_BODY, body.take(240))
            }
            val pending = PendingIntent.getBroadcast(
                activity,
                notificationId,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or GriplyReminderReceiver.immutableFlag()
            )
            alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending)
        }
    }

    @android.webkit.JavascriptInterface
    fun cancelReminder(id: String) {
        activity.runOnUiThread {
            val alarmManager = activity.getSystemService(Context.ALARM_SERVICE) as AlarmManager
            val notificationId = id.hashCode().and(Int.MAX_VALUE).coerceAtLeast(1)
            val pending = PendingIntent.getBroadcast(
                activity,
                notificationId,
                Intent(activity, GriplyReminderReceiver::class.java),
                PendingIntent.FLAG_NO_CREATE or GriplyReminderReceiver.immutableFlag()
            ) ?: return@runOnUiThread
            alarmManager.cancel(pending)
            pending.cancel()
        }
    }
}
