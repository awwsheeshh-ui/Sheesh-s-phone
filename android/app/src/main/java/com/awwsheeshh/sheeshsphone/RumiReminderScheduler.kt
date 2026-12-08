package com.awwsheeshh.sheeshsphone

import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationManagerCompat
import androidx.work.Data
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import org.json.JSONArray
import org.json.JSONObject
import java.security.MessageDigest
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZonedDateTime
import java.util.concurrent.TimeUnit

/** Persistent, offline reminder plan. WorkManager owns delivery; this object reconciles it with Rumi's local snapshot. */
internal object RumiReminderScheduler {
    private const val PREFS = "rumi_daily_work_v1"
    private const val CHANNEL = "rumi_daily_reminders"
    private const val TAG = "rumi_daily"
    private const val PREF_PREFIX = "account:"
    private const val INPUT_ACCOUNT = "account_hash"
    private const val INPUT_ID = "reminder_id"
    private const val INPUT_GENERATION = "generation"

    data class Plan(val id: String, val kind: String, val dueAt: Long, val quietStart: Int, val quietEnd: Int)
    data class ReconcileChanges(val added: Set<String>, val removed: Set<String>, val changed: Set<String>, val unchanged: Set<String>)

    fun planChanges(old: JSONObject, next: JSONObject): ReconcileChanges {
        val oldIds = old.keys().asSequence().toSet()
        val nextIds = next.keys().asSequence().toSet()
        val added = nextIds - oldIds
        val removed = oldIds - nextIds
        val shared = oldIds intersect nextIds
        val changed = shared.filterTo(mutableSetOf()) { old.optJSONObject(it)?.toString() != next.optJSONObject(it)?.toString() }
        return ReconcileChanges(added, removed, changed, shared - changed)
    }

    fun shouldDeliver(item: JSONObject, expectedGeneration: Int, policy: JSONObject): Boolean =
        item.optInt("generation", 0) == expectedGeneration &&
            !item.optBoolean("completed", false) && !item.optBoolean("done", false) &&
            !policy.optBoolean("paused", false)

    fun nextAccountabilityLevel(delivered: Int, maximum: Int): Int? {
        val cap = maximum.coerceIn(1, 4)
        return if (delivered >= cap) null else (delivered + 1).coerceAtMost(cap)
    }

    fun stableHash(value: String): String = MessageDigest.getInstance("SHA-256")
        .digest(value.toByteArray(Charsets.UTF_8)).take(12).joinToString("") { "%02x".format(it) }

    private fun notificationId(account: String, id: String): Int = stableHash(account + id).take(7).toLong(16).toInt().coerceAtLeast(1)

    fun uniqueName(accountHash: String, id: String, generation: Int): String =
        "rumi.daily.$accountHash.${stableHash(id)}.$generation"

    fun nextLocalAt(date: String, time: String, zone: ZoneId): Long? = runCatching {
        ZonedDateTime.of(LocalDate.parse(date), LocalTime.parse(time), zone).toInstant().toEpochMilli()
    }.getOrNull()

    fun quietUntil(now: ZonedDateTime, enabled: Boolean, start: Int, end: Int): ZonedDateTime? {
        if (!enabled) return null
        val hour = now.hour
        val quiet = when {
            start == end -> true
            start < end -> hour >= start && hour < end
            else -> hour >= start || hour < end
        }
        if (!quiet) return null
        val targetDate = if (start == end || start < end || hour >= start) now.toLocalDate().plusDays(1) else now.toLocalDate()
        return targetDate.atTime(end, 0).atZone(now.zone)
    }

    fun notificationsAllowedForPlugin(context: Context): Boolean = notificationsAllowed(context)

    fun sync(context: Context, accountId: String, reminders: JSONArray, policy: JSONObject) {
        if (accountId.isBlank() || accountId.length > 100) return
        val app = context.applicationContext
        val account = stableHash(accountId)
        val preferences = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val activeAccount = preferences.getString("active_account", null)
        if (activeAccount != null && activeAccount != account) {
            val oldSchedules = parseObject(preferences.getString("$PREF_PREFIX$activeAccount:schedules", null))
            val oldIds = oldSchedules.keys();while (oldIds.hasNext()) oldSchedules.optJSONObject(oldIds.next())?.let { cancelWork(app, activeAccount, it) }
        }
        preferences.edit().putString("active_account", account).apply()
        val prefix = "$PREF_PREFIX$account:"
        val scheduleKey = prefix + "schedules"
        val policyKey = prefix + "policy"
        val old = parseObject(preferences.getString(scheduleKey, null))
        val next = JSONObject()
        for (i in 0 until reminders.length()) {
            val item = reminders.optJSONObject(i) ?: continue
            val id = item.optString("id", "").take(120)
            val kind = item.optString("kind", "")
            if (id.isBlank() || kind !in setOf("task", "habit", "study", "checkin")) continue
            val localTime = item.optString("localTime", "")
            val localDate = item.optString("localDate", "")
            val zone = item.optString("timeZone", "")
            val dismissalDate = item.optString("dedupeDate", localDate)
            val dismissedKey = prefix + "dismissed:" + stableHash(id + ":" + dismissalDate)
            if (preferences.getBoolean(dismissedKey, false)) continue
            val scheduledAt = if (localTime.isNotBlank() && localDate.isNotBlank()) {
                val tz = if (item.optBoolean("useDeviceZone", false)) ZoneId.systemDefault() else runCatching { ZoneId.of(zone) }.getOrDefault(ZoneId.systemDefault())
                nextLocalAt(localDate, localTime, tz)
            } else item.optLong("dueAt", 0L).takeIf { it > 0L }
            if (scheduledAt == null) continue
            val clean = JSONObject(item.toString()).put("dueAt", scheduledAt).put("generation", item.optInt("generation", 1).coerceAtLeast(1))
            next.put(id, clean)
        }
        val changes = planChanges(old, next)
        for (id in changes.removed) {
            val item = old.optJSONObject(id) ?: continue
            cancelWork(app, account, item)
            runCatching { NotificationManagerCompat.from(app).cancel(notificationId(account, id)) }
        }
        val policyString = policy.toString()
        val policyChanged = preferences.getString(policyKey, "") != policyString
        val ids = next.keys()
        while (ids.hasNext()) {
            val id = ids.next()
            val item = next.optJSONObject(id) ?: continue
            val previous = old.optJSONObject(id)
            val itemChanged = previous != null && previous.toString() != item.toString()
            if (previous != null && (itemChanged || policyChanged)) {
                cancelWork(app, account, previous)
                runCatching { NotificationManagerCompat.from(app).cancel(notificationId(account, id)) }
                item.put("generation", previous.optInt("generation", 1) + 1)
                next.put(id, item)
            }
            // KEEP is idempotent for unchanged work and restores missing work after app update/reboot.
            enqueue(app, account, item, policy)
        }
        preferences.edit().putString(scheduleKey, next.toString()).putString(policyKey, policyString).apply()
    }

    fun restoreSaved(context: Context) {
        val app = context.applicationContext
        val prefs = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val activeAccount = prefs.getString("active_account", null) ?: return
        val schedulesKey = "$PREF_PREFIX$activeAccount:schedules"
        val value = prefs.getString(schedulesKey, null) ?: return
        run {
            val key = schedulesKey
            if (!key.startsWith(PREF_PREFIX) || !key.endsWith(":schedules")) return
            val account = key.removePrefix(PREF_PREFIX).removeSuffix(":schedules")
            val schedules = parseObject(value)
            val policy = parseObject(prefs.getString("$PREF_PREFIX$account:policy", null))
            val ids = schedules.keys()
            while (ids.hasNext()) {
                val id = ids.next()
                val item = schedules.optJSONObject(id) ?: continue
                if (!item.optBoolean("absoluteDue", false) && item.optString("localDate").isNotBlank() && item.optString("localTime").isNotBlank()) {
                    val zone = if (item.optBoolean("useDeviceZone", false)) ZoneId.systemDefault() else runCatching { ZoneId.of(item.optString("timeZone")) }.getOrDefault(ZoneId.systemDefault())
                    val recalculated = nextLocalAt(item.optString("localDate"), item.optString("localTime"), zone)
                    if (recalculated != null && recalculated != item.optLong("dueAt")) {
                        cancelWork(app, account, item)
                        item.put("dueAt", recalculated).put("generation", item.optInt("generation", 1) + 1)
                        schedules.put(id, item)
                    }
                }
                enqueue(app, account, item, policy)
            }
            prefs.edit().putString(key, schedules.toString()).apply()
        }
    }

    /**
     * Applies a reminder action. Returns false when there was nothing to act on
     * (unknown reminder, stale generation, or a non-snoozable kind), so a caller
     * drawing a button can tell the user the tap did not do what it said.
     */
    internal fun handleAction(context: Context, accountHash: String, reminderId: String, generation: Int, action: String): Boolean {
        val app = context.applicationContext
        val prefs = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val prefix = "$PREF_PREFIX$accountHash:"
        val schedules = parseObject(prefs.getString(prefix + "schedules", null))
        val item = schedules.optJSONObject(reminderId) ?: return false
        if (item.optInt("generation", 0) != generation) return false
        val id = notificationId(accountHash, reminderId)
        runCatching { NotificationManagerCompat.from(app).cancel(id) }
        when (action) {
            RumiReminderActionReceiver.ACTION_SNOOZE -> {
                if (item.optString("kind") != "task") return false
                val at = System.currentTimeMillis() + 30 * 60_000L
                enqueueAt(app, accountHash, item, at)
            }
            RumiReminderActionReceiver.ACTION_DISMISS -> {
                val date = item.optString("dedupeDate", item.optString("localDate", LocalDate.now().toString()))
                prefs.edit().putBoolean(prefix + "dismissed:" + stableHash(reminderId + ":" + date), true).apply()
                if (item.optBoolean("repeatDaily", false)) {
                    val max = item.optInt("maxLevel", 1).coerceIn(1, 4)
                    val ledgerKey = prefix + "delivered:" + stableHash(reminderId + ":" + date)
                    prefs.edit().putInt(ledgerKey, max).apply()
                    enqueueNextDay(app, accountHash, reminderId, item)
                } else {
                    schedules.remove(reminderId)
                    prefs.edit().putString(prefix + "schedules", schedules.toString()).apply()
                }
            }
        }
        return true
    }

    internal fun runReminder(context: Context, accountHash: String, reminderId: String, generation: Int): Boolean {
        val app = context.applicationContext
        val prefs = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val prefix = "$PREF_PREFIX$accountHash:"
        val schedules = parseObject(prefs.getString(prefix + "schedules", null))
        val policy = parseObject(prefs.getString(prefix + "policy", null))
        val item = schedules.optJSONObject(reminderId) ?: return false
        if (!shouldDeliver(item, generation, policy)) return false
        if (!integrationAllows(policy, item.optString("kind"))) return false
        val zone = if (item.optBoolean("useDeviceZone", false)) ZoneId.systemDefault() else runCatching { ZoneId.of(item.optString("timeZone")) }.getOrDefault(ZoneId.systemDefault())
        val now = ZonedDateTime.now(zone)
        val quiet = quietUntil(now, policy.optBoolean("quietEnabled", true), policy.optInt("quietStart", 23), policy.optInt("quietEnd", 6))
        if (quiet != null) {
            enqueueAt(app, accountHash, item, quiet.toInstant().toEpochMilli())
            return true
        }
        val focus = parseObject(policy.optString("focus", null))
        val focusUntil = focus.optLong("endsAt", 0L)
        if (focus.optBoolean("active", false) && focusUntil > System.currentTimeMillis()) {
            enqueueAt(app, accountHash, item, focusUntil)
            return true
        }
        val dedupeKey = prefix + "delivered:" + stableHash(reminderId + ":" + item.optString("dedupeDate", item.optString("localDate", "")))
        val delivered = prefs.getInt(dedupeKey, 0)
        val maxLevel = item.optInt("maxLevel", policy.optInt("maxIntervention", 4)).coerceIn(1, 4)
        val nextLevel = nextAccountabilityLevel(delivered, maxLevel)
        if (nextLevel == null) {
            if (item.optBoolean("repeatDaily", false)) enqueueNextDay(app, accountHash, reminderId, item)
            return false
        }
        val level = nextLevel ?: return false
        // Alarm and WorkManager can both fire for the same generation: only the first claim delivers.
        if (item.optBoolean("exact", false) && !RumiExactAlarms.claimDelivery(app, accountHash, reminderId, generation)) return false
        val body = item.optString("body", "I’m here when you’re ready.").take(300)
        val message = if (level > 1) "$body · gentle check-in $level" else body
        // The bubble is the only surface this reminder gets, so it carries the
        // same actions the notification would: snooze through the shared
        // receiver path, dismiss, or open the list it came from.
        val actions = JSONArray().apply {
            if (item.optString("kind") == "task") {
                put(JSONObject().put("id", "snooze_reminder").put("label", "Snooze 30 min")
                    .put("accountHash", accountHash).put("reminderId", reminderId).put("generation", generation))
            }
            put(JSONObject().put("id", "dismiss").put("label", "Dismiss"))
            put(JSONObject().put("id", "open_tasks").put("label", "Open tasks"))
        }
        deliverBubble(app, prefs, message, actions.toString())
        prefs.edit().putInt(dedupeKey, level).apply()
        if (item.optBoolean("repeatDaily", false)) {
            enqueueNextDay(app, accountHash, reminderId, item)
        } else if (item.optString("kind") == "task" && level < policy.optInt("maxIntervention", 4).coerceIn(1, 4)) {
            val cooldown = item.optLong("cooldownMs", 30 * 60_000L).coerceIn(15 * 60_000L, 4 * 60 * 60_000L)
            val nextTime = System.currentTimeMillis() + cooldown
            val endOfDay = item.optLong("endAt", 0L)
            if (endOfDay == 0L || nextTime < endOfDay) enqueueAt(app, accountHash, item, nextTime)
        }
        return true
    }

    private fun integrationAllows(policy: JSONObject, kind: String): Boolean {
        val integrations = parseObject(policy.optString("integrations", null))
        return when (kind) {
            "task" -> integrations.optBoolean("todo", true) && integrations.optBoolean("todoReminders", true)
            "habit" -> integrations.optBoolean("habits", true) && integrations.optBoolean("habitReminders", true)
            "study" -> integrations.optBoolean("study", true)
            "checkin" -> integrations.optBoolean("checkin", true)
            else -> false
        }
    }

    private fun enqueue(context: Context, account: String, item: JSONObject, policy: JSONObject) {
        val at = item.optLong("dueAt", 0L)
        val now = System.currentTimeMillis()
        if (at <= 0L) return
        val id = item.optString("id")
        val generation = item.optInt("generation", 1)
        val name = uniqueName(account, id, generation)
        val delay = (at - now).coerceAtLeast(0L)
        val data = Data.Builder().putString(INPUT_ACCOUNT, account).putString(INPUT_ID, id).putInt(INPUT_GENERATION, generation).build()
        val request = OneTimeWorkRequestBuilder<RumiReminderWorker>()
            .setInputData(data)
            .setInitialDelay(delay, TimeUnit.MILLISECONDS)
            .addTag(TAG)
            .build()
        WorkManager.getInstance(context).enqueueUniqueWork(name, ExistingWorkPolicy.KEEP, request)
        // User-set, explicit-time reminders also get an alarm. WorkManager stays as the fallback; delivery is claimed once.
        if (item.optBoolean("exact", false)) RumiExactAlarms.arm(context, account, item)
    }

    private fun enqueueAt(context: Context, account: String, item: JSONObject, at: Long) {
        val id = item.optString("id")
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val prefix = "$PREF_PREFIX$account:"
        val schedules = parseObject(prefs.getString(prefix + "schedules", null))
        val current = schedules.optJSONObject(id) ?: return
        if (current.optInt("generation", 0) != item.optInt("generation", 0)) return
        val generation = current.optInt("generation", 1) + 1
        val updated = JSONObject(current.toString()).put("generation", generation).put("dueAt", at).put("absoluteDue", true)
        schedules.put(id, updated)
        prefs.edit().putString(prefix + "schedules", schedules.toString()).apply()
        enqueue(context, account, updated, parseObject(prefs.getString(prefix + "policy", null)))
    }

    private fun enqueueNextDay(context: Context, account: String, id: String, oldItem: JSONObject) {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val prefix = "$PREF_PREFIX$account:"
        val schedules = parseObject(prefs.getString(prefix + "schedules", null))
        val item = schedules.optJSONObject(id) ?: return
        val zone = if (item.optBoolean("useDeviceZone", false)) ZoneId.systemDefault() else runCatching { ZoneId.of(item.optString("timeZone")) }.getOrDefault(ZoneId.systemDefault())
        val nextDate = LocalDate.now(zone).plusDays(1)
        val next = JSONObject(item.toString()).put("localDate", nextDate.toString()).put("dedupeDate", nextDate.toString()).put("absoluteDue", false).put("generation", item.optInt("generation", 1) + 1)
        val at = nextLocalAt(nextDate.toString(), item.optString("localTime", "08:30"), zone) ?: return
        next.put("dueAt", at)
        schedules.put(id, next)
        prefs.edit().putString(prefix + "schedules", schedules.toString()).apply()
        enqueue(context, account, next, parseObject(prefs.getString(prefix + "policy", null)))
    }

    private fun cancelWork(context: Context, account: String, item: JSONObject) {
        val manager = WorkManager.getInstance(context)
        manager.cancelUniqueWork(uniqueName(account, item.optString("id"), item.optInt("generation", 1)))
        RumiExactAlarms.cancel(context, account, item)
    }

    /** Deliver reminders through Rumi's floating speech bubble, never the notification shade. */
    /**
     * Entry point for native background nudges: same bubble, same queue, same
     * "delivered is not acked" ledger as everything else Rumi says out loud.
     */
    internal fun deliverNudge(context: Context, message: String, actionsJson: String) {
        val app = context.applicationContext
        deliverBubble(app, app.getSharedPreferences(PREFS, Context.MODE_PRIVATE), message, actionsJson)
    }

    private fun deliverBubble(context: Context, prefs: android.content.SharedPreferences, message: String, actionsJson: String = "[]") {
        val clean = message.take(300)
        val intent = Intent(context, RumiFloatingService::class.java).apply {
            action = RumiFloatingService.ACTION_DAILY_REMINDER
            putExtra(RumiFloatingService.EXTRA_DAILY_MESSAGE, clean)
            putExtra(RumiFloatingService.EXTRA_ACTIONS, actionsJson)
        }
        val delivered = if (RumiFloatingService.isRunning && !RumiPrefs.isHidden(context)) {
            runCatching { context.startService(intent) }.isSuccess
        } else false
        if (!delivered) {
            val queue = runCatching { JSONArray(prefs.getString("pending_bubble_messages", "[]")) }.getOrDefault(JSONArray())
            queue.put(clean)
            while (queue.length() > 5) queue.remove(0)
            prefs.edit().putString("pending_bubble_messages", queue.toString()).apply()
        }
    }

    internal fun consumePendingBubble(context: Context): String? {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val queue = runCatching { JSONArray(prefs.getString("pending_bubble_messages", "[]")) }.getOrDefault(JSONArray())
        if (queue.length() == 0) return null
        val message = queue.optString(0).takeIf { it.isNotBlank() } ?: return null
        val remaining = JSONArray()
        for (i in 1 until queue.length()) remaining.put(queue.optString(i))
        prefs.edit().putString("pending_bubble_messages", remaining.toString()).apply()
        return message
    }

    private fun actionPending(context: Context, account: String, item: JSONObject, action: String, requestCode: Int): PendingIntent {
        val intent = Intent(context, RumiReminderActionReceiver::class.java).apply {
            this.action = action
            putExtra("account_hash", account)
            putExtra("reminder_id", item.optString("id"))
            putExtra("generation", item.optInt("generation", 1))
        }
        return PendingIntent.getBroadcast(context, requestCode, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    private fun notificationsAllowed(context: Context): Boolean {
        if (Build.VERSION.SDK_INT >= 33 && context.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return false
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return false
        if (Build.VERSION.SDK_INT >= 26) {
            val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val channel = manager.getNotificationChannel(CHANNEL)
            if (channel != null && channel.importance == NotificationManager.IMPORTANCE_NONE) return false
        }
        return true
    }

    private fun parseObject(value: String?): JSONObject = runCatching { JSONObject(value ?: "{}") }.getOrDefault(JSONObject())
}

class RumiReminderWorker(context: Context, params: androidx.work.WorkerParameters) : androidx.work.Worker(context, params) {
    override fun doWork(): Result {
        val account = inputData.getString("account_hash") ?: return Result.failure()
        val id = inputData.getString("reminder_id") ?: return Result.failure()
        val generation = inputData.getInt("generation", 0)
        return if (RumiReminderScheduler.runReminder(applicationContext, account, id, generation)) Result.success() else Result.success()
    }
}
