package com.awwsheeshh.sheeshsphone

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import org.json.JSONObject

/**
 * Exact-alarm support for user-set reminders — best effort, never a guarantee.
 *
 * Android can still delay or drop alarms: SCHEDULE_EXACT_ALARM may be denied or revoked (revocation
 * cancels our alarms), Doze/OEM battery managers can interfere, a force-stop cancels everything until
 * the app is opened again, and a reboot clears alarms until RumiBootReceiver re-arms them. This object
 * therefore (1) reports the real capability to the UI, (2) falls back to an inexact-while-idle alarm
 * and the existing WorkManager job, and (3) guarantees at-most-once delivery when more than one of
 * those paths fires, via [RumiDeliveryLedger].
 */
object RumiExactAlarmPolicy {
    enum class Mode { EXACT, INEXACT_FALLBACK }

    /** Pure decision so it can be unit-tested without a device. */
    fun decide(sdkInt: Int, canScheduleExact: Boolean): Mode =
        if (sdkInt < Build.VERSION_CODES.S || canScheduleExact) Mode.EXACT else Mode.INEXACT_FALLBACK

    fun describe(sdkInt: Int, canScheduleExact: Boolean): JSONObject = JSONObject()
        .put("sdkInt", sdkInt)
        .put("exactAlarms", decide(sdkInt, canScheduleExact) == Mode.EXACT)
        .put("needsSettingsGrant", sdkInt >= Build.VERSION_CODES.S && !canScheduleExact)
        .put("bestEffort", true)
        .put("caveats", org.json.JSONArray(listOf(
            "Reminders are best-effort: battery saver, Doze and OEM task killers can delay them.",
            "A force-stop cancels all alarms until Sheesh's Phone is opened again.",
            "After a reboot alarms are re-armed when the device finishes booting.",
            "If exact-alarm permission is revoked Android cancels our exact alarms; we fall back to an inexact alarm plus WorkManager."
        )))
}

/** Claim-once ledger: [claim] returns true for exactly one caller per key, across alarm and worker paths. */
interface RumiClaimStore { fun putIfAbsent(key: String): Boolean }

class RumiDeliveryLedger(private val store: RumiClaimStore) {
    fun key(account: String, reminderId: String, generation: Int): String = "claimed:$account:$reminderId:$generation"
    fun claim(account: String, reminderId: String, generation: Int): Boolean = store.putIfAbsent(key(account, reminderId, generation))
}

class SharedPrefsClaimStore(context: Context) : RumiClaimStore {
    private val prefs = context.applicationContext.getSharedPreferences("rumi_delivery_ledger_v1", Context.MODE_PRIVATE)
    @Synchronized override fun putIfAbsent(key: String): Boolean {
        if (prefs.contains(key)) return false
        val all = prefs.all.keys.filter { it.startsWith("claimed:") }
        val editor = prefs.edit()
        if (all.size > 400) all.sorted().take(all.size - 300).forEach { editor.remove(it) }
        return editor.putLong(key, System.currentTimeMillis()).commit()
    }
}

object RumiExactAlarms {
    private const val ACTION = "com.awwsheeshh.sheeshsphone.RUMI_EXACT_REMINDER"

    fun canScheduleExact(context: Context): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true
        val am = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return false
        return runCatching { am.canScheduleExactAlarms() }.getOrDefault(false)
    }

    fun capability(context: Context): JSONObject = RumiExactAlarmPolicy.describe(Build.VERSION.SDK_INT, canScheduleExact(context))

    fun claimDelivery(context: Context, account: String, reminderId: String, generation: Int): Boolean =
        RumiDeliveryLedger(SharedPrefsClaimStore(context)).claim(account, reminderId, generation)

    private fun pending(context: Context, account: String, id: String, generation: Int): PendingIntent {
        val intent = Intent(context, RumiAlarmReceiver::class.java).setAction(ACTION)
            .putExtra("account_hash", account).putExtra("reminder_id", id).putExtra("generation", generation)
        val code = RumiReminderScheduler.uniqueName(account, id, generation).hashCode()
        return PendingIntent.getBroadcast(context, code, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    /** Arms an exact alarm when allowed, otherwise an inexact one. Never throws. Returns the mode used. */
    fun arm(context: Context, account: String, item: JSONObject): RumiExactAlarmPolicy.Mode? {
        val at = item.optLong("dueAt", 0L)
        if (at <= System.currentTimeMillis() - 60_000L) return null
        val am = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return null
        val pi = pending(context.applicationContext, account, item.optString("id"), item.optInt("generation", 1))
        val mode = RumiExactAlarmPolicy.decide(Build.VERSION.SDK_INT, canScheduleExact(context))
        return try {
            if (mode == RumiExactAlarmPolicy.Mode.EXACT) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
            else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
            mode
        } catch (_: SecurityException) {
            runCatching { am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi) }
            RumiExactAlarmPolicy.Mode.INEXACT_FALLBACK
        } catch (_: Exception) { null }
    }

    fun cancel(context: Context, account: String, item: JSONObject) {
        val am = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        runCatching { am.cancel(pending(context.applicationContext, account, item.optString("id"), item.optInt("generation", 1))) }
    }
}

/** Fires for exact/inexact alarms. Delivery is still gated by the claim ledger and the existing quiet-hours logic. */
class RumiAlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context?, intent: Intent?) {
        if (context == null || intent == null) return
        val account = intent.getStringExtra("account_hash") ?: return
        val id = intent.getStringExtra("reminder_id") ?: return
        val generation = intent.getIntExtra("generation", 0)
        runCatching { RumiReminderScheduler.runReminder(context, account, id, generation) }
    }
}
