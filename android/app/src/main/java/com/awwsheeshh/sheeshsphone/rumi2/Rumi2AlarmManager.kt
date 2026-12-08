package com.awwsheeshh.sheeshsphone.rumi2

import android.app.Activity
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.Ringtone
import android.media.RingtoneManager
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.provider.AlarmClock
import android.view.Gravity
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.app.NotificationCompat
import com.awwsheeshh.sheeshsphone.MainActivity
import org.json.JSONArray
import org.json.JSONObject
import java.util.Calendar
import java.util.TimeZone

/**
 * Real Android alarm & reminder scheduler for Rumi 2.0.
 *
 * Unlike Rumi 1.0 (which only created To-Do items + best-effort notification bubbles),
 * Rumi 2.0 schedules genuine `AlarmManager.setAlarmClock()` alarms with full-screen ringing,
 * ringtone + vibration, Snooze/Dismiss controls, boot re-arming, and optional system Clock export.
 */
object Rumi2AlarmManager {
    const val ACTION_FIRE = "com.awwsheeshh.sheeshsphone.RUMI2_ALARM_FIRE"
    const val ACTION_SNOOZE = "com.awwsheeshh.sheeshsphone.RUMI2_ALARM_SNOOZE"
    const val ACTION_DISMISS = "com.awwsheeshh.sheeshsphone.RUMI2_ALARM_DISMISS"
    const val CHANNEL_ALARM = "rumi2_alarms_channel"
    const val CHANNEL_REMINDER = "rumi2_reminders_channel"


    /**
     * Pure calculation of the next valid trigger time in milliseconds, respecting
     * local timezone and daylight-saving transitions via Calendar.
     * `repeatDays` uses Calendar.SUNDAY (1) .. Calendar.SATURDAY (7).
     */
    fun computeNextOccurrenceMillis(
        hour: Int,
        minute: Int,
        repeatDays: List<Int>,
        nowMillis: Long,
        timeZone: TimeZone = TimeZone.getDefault()
    ): Long {
        val validDays = repeatDays.filter { it in Calendar.SUNDAY..Calendar.SATURDAY }.toSet()
        val cal = Calendar.getInstance(timeZone).apply {
            timeInMillis = nowMillis
            set(Calendar.HOUR_OF_DAY, hour.coerceIn(0, 23))
            set(Calendar.MINUTE, minute.coerceIn(0, 59))
            set(Calendar.SECOND, 0)
            set(Calendar.MILLISECOND, 0)
        }
        if (validDays.isEmpty()) {
            if (cal.timeInMillis <= nowMillis) cal.add(Calendar.DAY_OF_YEAR, 1)
            return cal.timeInMillis
        }
        for (offset in 0..7) {
            val cand = (cal.clone() as Calendar).apply { add(Calendar.DAY_OF_YEAR, offset) }
            if (cand.get(Calendar.DAY_OF_WEEK) in validDays && cand.timeInMillis > nowMillis) {
                return cand.timeInMillis
            }
        }
        cal.add(Calendar.DAY_OF_YEAR, 1)
        return cal.timeInMillis
    }

    fun parseRepeatDays(arr: JSONArray?): List<Int> {
        if (arr == null) return emptyList()
        val out = mutableListOf<Int>()
        for (i in 0 until arr.length()) {
            val v = arr.optInt(i, -1)
            if (v in Calendar.SUNDAY..Calendar.SATURDAY) out.add(v)
        }
        return out.distinct()
    }

    fun canScheduleExact(context: Context): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true
        val am = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return false
        return runCatching { am.canScheduleExactAlarms() }.getOrDefault(false)
    }

    fun capabilityJson(context: Context): JSONObject = JSONObject()
        .put("sdkInt", Build.VERSION.SDK_INT)
        .put("exactAlarms", canScheduleExact(context))
        .put("needsSettingsGrant", Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !canScheduleExact(context))

    fun ensureChannels(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
        if (nm.getNotificationChannel(CHANNEL_ALARM) == null) {
            val ch = NotificationChannel(CHANNEL_ALARM, "Rumi 2.0 Alarms", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "Full-priority alarms scheduled by Rumi 2.0"
                enableVibration(true)
            }
            nm.createNotificationChannel(ch)
        }
        if (nm.getNotificationChannel(CHANNEL_REMINDER) == null) {
            val ch = NotificationChannel(CHANNEL_REMINDER, "Rumi 2.0 Reminders", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "Scheduled reminders and study nudges from Rumi 2.0"
                enableVibration(true)
            }
            nm.createNotificationChannel(ch)
        }
    }

    private fun firePendingIntent(context: Context, alarmId: String, isSnooze: Boolean = false): PendingIntent {
        val intent = Intent(context.applicationContext, Rumi2AlarmReceiver::class.java)
            .setAction(ACTION_FIRE)
            .putExtra("alarm_id", alarmId)
            .putExtra("is_snooze", isSnooze)
        val reqCode = ((if (isSnooze) "rumi2_snooze_" else "rumi2_alarm_") + alarmId).hashCode()
        return PendingIntent.getBroadcast(
            context.applicationContext,
            reqCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    fun schedule(context: Context, alarm: JSONObject): JSONObject {
        ensureChannels(context)
        val db = Rumi2Database.getInstance(context)
        db.upsertAlarm(alarm)

        val id = alarm.getString("id")
        val triggerAt = alarm.getLong("triggerAt")
        val enabled = alarm.optBoolean("enabled", true)
        val kind = alarm.optString("kind", "alarm")
        if (!enabled || triggerAt <= System.currentTimeMillis() - 15_000L) {
            return JSONObject().put("scheduled", false).put("id", id).put("reason", "disabled_or_past")
        }

        val am = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager
            ?: return JSONObject().put("scheduled", false).put("id", id).put("reason", "no_alarm_manager")

        val pi = firePendingIntent(context, id)
        var mode = "exact"
        try {
            if (kind == "alarm") {
                val showIntent = PendingIntent.getActivity(
                    context.applicationContext,
                    id.hashCode(),
                    Intent(context.applicationContext, MainActivity::class.java),
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )
                am.setAlarmClock(AlarmManager.AlarmClockInfo(triggerAt, showIntent), pi)
                mode = "alarm_clock"
            } else if (canScheduleExact(context)) {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi)
                mode = "exact"
            } else {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi)
                mode = "inexact_fallback"
            }
        } catch (_: SecurityException) {
            runCatching { am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi) }
            mode = "inexact_fallback"
        }

        return JSONObject()
            .put("scheduled", true)
            .put("id", id)
            .put("triggerAt", triggerAt)
            .put("mode", mode)
            .put("kind", kind)
    }

    fun cancel(context: Context, alarmId: String): Boolean {
        val am = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager
        am?.cancel(firePendingIntent(context, alarmId, false))
        am?.cancel(firePendingIntent(context, alarmId, true))
        return Rumi2Database.getInstance(context).deleteAlarm(alarmId)
    }

    fun snooze(context: Context, alarmId: String, minutes: Int = 10): JSONObject {
        ensureChannels(context)
        val db = Rumi2Database.getInstance(context)
        val existing = db.getAlarm(alarmId) ?: return JSONObject().put("snoozed", false)
        val nextAt = System.currentTimeMillis() + minutes * 60_000L
        existing.put("snoozedUntil", nextAt)
        db.upsertAlarm(existing)
        val am = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager
        val pi = firePendingIntent(context, alarmId, isSnooze = true)
        if (am != null) {
            try {
                if (canScheduleExact(context)) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, nextAt, pi)
                else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, nextAt, pi)
            } catch (_: SecurityException) {
                runCatching { am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, nextAt, pi) }
            }
        }
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
        nm?.cancel(alarmId.hashCode())
        return JSONObject().put("snoozed", true).put("id", alarmId).put("snoozedUntil", nextAt).put("minutes", minutes)
    }

    fun rearmAll(context: Context) {
        val alarms = Rumi2Database.getInstance(context).listAlarms()
        val now = System.currentTimeMillis()
        for (i in 0 until alarms.length()) {
            val a = alarms.optJSONObject(i) ?: continue
            if (!a.optBoolean("enabled", true)) continue
            val repeatDays = parseRepeatDays(a.optJSONArray("repeatDays"))
            if (repeatDays.isNotEmpty() && a.optLong("triggerAt", 0L) <= now) {
                val nextAt = computeNextOccurrenceMillis(a.optInt("hour", 7), a.optInt("minute", 0), repeatDays, now)
                a.put("triggerAt", nextAt)
            }
            if (a.optLong("triggerAt", 0L) > now - 15_000L) {
                schedule(context, a)
            }
        }
    }

    fun launchSystemClockAlarm(context: Context, hour: Int, minute: Int, label: String): Boolean {
        return runCatching {
            val intent = Intent(AlarmClock.ACTION_SET_ALARM).apply {
                putExtra(AlarmClock.EXTRA_HOUR, hour)
                putExtra(AlarmClock.EXTRA_MINUTES, minute)
                putExtra(AlarmClock.EXTRA_MESSAGE, label)
                putExtra(AlarmClock.EXTRA_SKIP_UI, true)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
            true
        }.getOrDefault(false)
    }
}

class Rumi2AlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context?, intent: Intent?) {
        if (context == null || intent == null) return
        val alarmId = intent.getStringExtra("alarm_id") ?: return
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
        val wl = runCatching {
            (context.getSystemService(Context.POWER_SERVICE) as? PowerManager)
                ?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "rumi2:alarm_rx")
                ?.apply { acquire(10_000L) }
        }.getOrNull()
        try {
        when (intent.action) {
            Rumi2AlarmManager.ACTION_SNOOZE -> {
                Rumi2AlarmActivity.stopActiveIfAny()
                Rumi2AlarmManager.snooze(context, alarmId, 10)
                return
            }
            Rumi2AlarmManager.ACTION_DISMISS -> {
                Rumi2AlarmActivity.stopActiveIfAny()
                nm?.cancel(alarmId.hashCode())
                return
            }
        }

        Rumi2AlarmManager.ensureChannels(context)
        val db = Rumi2Database.getInstance(context)
        val alarm = db.getAlarm(alarmId) ?: return
        val label = alarm.optString("label", "Rumi 2.0 Alarm")
        val kind = alarm.optString("kind", "alarm")

        val isSnooze = intent.getBooleanExtra("is_snooze", false)
        val repeatDays = Rumi2AlarmManager.parseRepeatDays(alarm.optJSONArray("repeatDays"))
        if (!isSnooze) {
            if (repeatDays.isEmpty()) {
                alarm.put("enabled", false)
                db.upsertAlarm(alarm)
            } else {
                val nextAt = Rumi2AlarmManager.computeNextOccurrenceMillis(
                    alarm.optInt("hour", 7),
                    alarm.optInt("minute", 0),
                    repeatDays,
                    System.currentTimeMillis() + 1_000L
                )
                alarm.put("triggerAt", nextAt)
                alarm.put("enabled", true)
                Rumi2AlarmManager.schedule(context, alarm)
            }
        } else {
            alarm.put("snoozedUntil", 0L)
            db.upsertAlarm(alarm)
        }

        // Notify floating bubble if active
        Rumi2BubbleService.postNudgeIfRunning(context, label, kind)

        val snoozePi = PendingIntent.getBroadcast(
            context, ("snooze_$alarmId").hashCode(),
            Intent(context, Rumi2AlarmReceiver::class.java).setAction(Rumi2AlarmManager.ACTION_SNOOZE).putExtra("alarm_id", alarmId),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val dismissPi = PendingIntent.getBroadcast(
            context, ("dismiss_$alarmId").hashCode(),
            Intent(context, Rumi2AlarmReceiver::class.java).setAction(Rumi2AlarmManager.ACTION_DISMISS).putExtra("alarm_id", alarmId),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val channel = if (kind == "alarm") Rumi2AlarmManager.CHANNEL_ALARM else Rumi2AlarmManager.CHANNEL_REMINDER
        val builder = NotificationCompat.Builder(context, channel)
            .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setContentTitle(if (kind == "alarm") "Rumi Alarm" else "Rumi Reminder")
            .setContentText(label)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(if (kind == "alarm") NotificationCompat.CATEGORY_ALARM else NotificationCompat.CATEGORY_REMINDER)
            .setAutoCancel(true)
            .addAction(0, "Snooze 10m", snoozePi)
            .addAction(0, "Dismiss", dismissPi)

        if (kind == "alarm") {
            val fullScreenIntent = Intent(context, Rumi2AlarmActivity::class.java).apply {
                putExtra("alarm_id", alarmId)
                putExtra("label", label)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            }
            val fullScreenPi = PendingIntent.getActivity(
                context, ("fs_$alarmId").hashCode(), fullScreenIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            builder.setFullScreenIntent(fullScreenPi, true)
            runCatching { context.startActivity(fullScreenIntent) }
        }

        nm?.notify(alarmId.hashCode(), builder.build())
        } finally {
            runCatching { if (wl?.isHeld == true) wl.release() }
        }
    }
}

class Rumi2AlarmActivity : Activity() {
    companion object {
        @Volatile private var activeRef: java.lang.ref.WeakReference<Rumi2AlarmActivity>? = null
        fun stopActiveIfAny() {
            activeRef?.get()?.let { act ->
                act.runOnUiThread {
                    act.stopAlert()
                    act.finish()
                }
            }
        }
    }
    private var ringtone: Ringtone? = null
    private var vibrator: Vibrator? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        activeRef = java.lang.ref.WeakReference(this)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
        }
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        val alarmId = intent.getStringExtra("alarm_id") ?: ""
        val label = intent.getStringExtra("label") ?: "Rumi 2.0 Alarm"

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(0xFF0E131F.toInt())
            setPadding(48, 64, 48, 64)
        }
        val badge = TextView(this).apply {
            text = "RUMI 2.0 ALARM"
            textSize = 14f
            setTextColor(0xFF8BE9FD.toInt())
            gravity = Gravity.CENTER
        }
        val title = TextView(this).apply {
            text = label
            textSize = 28f
            setTextColor(0xFFFFFFFF.toInt())
            gravity = Gravity.CENTER
            setPadding(0, 24, 0, 48)
        }
        val dismissBtn = Button(this).apply {
            text = "Dismiss"
            setOnClickListener {
                stopAlert()
                val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
                nm?.cancel(alarmId.hashCode())
                finish()
            }
        }
        val snoozeBtn = Button(this).apply {
            text = "Snooze 10 minutes"
            setOnClickListener {
                stopAlert()
                Rumi2AlarmManager.snooze(this@Rumi2AlarmActivity, alarmId, 10)
                finish()
            }
        }
        root.addView(badge)
        root.addView(title)
        root.addView(dismissBtn)
        root.addView(snoozeBtn)
        setContentView(root)

        startAlert()
    }

    private fun startAlert() {
        runCatching {
            val uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
                ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
            ringtone = RingtoneManager.getRingtone(this, uri)?.apply {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) isLooping = true
                audioAttributes = AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build()
                play()
            }
        }
        runCatching {
            vibrator = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                (getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager)?.defaultVibrator
            } else {
                @Suppress("DEPRECATION")
                getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
            }
            val pattern = longArrayOf(0, 600, 400)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                vibrator?.vibrate(VibrationEffect.createWaveform(pattern, 0))
            }
        }
    }

    private fun stopAlert() {
        runCatching { ringtone?.stop() }
        runCatching { vibrator?.cancel() }
    }

    override fun onDestroy() {
        stopAlert()
        super.onDestroy()
    }
}

class Rumi2BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context?, intent: Intent?) {
        if (context == null || intent == null) return
        Rumi2AlarmManager.rearmAll(context)
        Rumi2ProactiveWorker.ensureScheduled(context)
    }
}
