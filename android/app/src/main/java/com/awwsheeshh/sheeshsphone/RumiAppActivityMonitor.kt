package com.awwsheeshh.sheeshsphone

import android.app.AppOpsManager
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.os.BatteryManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.Process

data class RumiDeviceActivityState(
    val screenOn: Boolean = true,
    val charging: Boolean = false,
    val lowBattery: Boolean = false,
    val foregroundPackage: String? = null,
    val foregroundLabel: String? = null,
    val foregroundCategory: RumiAppCategory = RumiAppCategory.OTHER,
    val appSwitchedRecently: Boolean = false,
    val lastUserActivityAtMs: Long = System.currentTimeMillis()
)

/**
 * Monitors screen on/off, charging/battery status via BroadcastReceivers (event-driven),
 * and optionally resolves current foreground app category via UsageStatsManager only when
 * Usage Access is explicitly granted and screen is on.
 */
class RumiAppActivityMonitor(
    private val context: Context,
    private val onStateChanged: (RumiDeviceActivityState) -> Unit
) {
    private val handler = Handler(Looper.getMainLooper())
    private val usageStatsManager = context.getSystemService(Context.USAGE_STATS_SERVICE) as? UsageStatsManager
    private val powerManager = context.getSystemService(Context.POWER_SERVICE) as? PowerManager

    private var state = RumiDeviceActivityState(
        screenOn = powerManager?.isInteractive != false
    )
    private var started = false
    private var inSelfApp = false
    private var usageRunnable: Runnable? = null
    private var switchClearRunnable: Runnable? = null

    private val systemReceiver = object : BroadcastReceiver() {
        override fun onReceive(ctx: Context?, intent: Intent?) {
            when (intent?.action) {
                Intent.ACTION_SCREEN_ON, Intent.ACTION_USER_PRESENT -> {
                    state = state.copy(screenOn = true, lastUserActivityAtMs = System.currentTimeMillis())
                    onStateChanged(state)
                    scheduleNextUsageCheck(immediate = true)
                }
                Intent.ACTION_SCREEN_OFF -> {
                    usageRunnable?.let { handler.removeCallbacks(it) }
                    state = state.copy(screenOn = false)
                    onStateChanged(state)
                }
                Intent.ACTION_POWER_CONNECTED -> {
                    state = state.copy(charging = true)
                    onStateChanged(state)
                }
                Intent.ACTION_POWER_DISCONNECTED -> {
                    state = state.copy(charging = false)
                    onStateChanged(state)
                }
                Intent.ACTION_BATTERY_LOW -> {
                    state = state.copy(lowBattery = true)
                    onStateChanged(state)
                }
                Intent.ACTION_BATTERY_OKAY -> {
                    state = state.copy(lowBattery = false)
                    onStateChanged(state)
                }
            }
        }
    }

    companion object {
        fun hasUsageAccess(ctx: Context): Boolean {
            return try {
                val appOps = ctx.getSystemService(Context.APP_OPS_SERVICE) as? AppOpsManager ?: return false
                val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    appOps.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), ctx.packageName)
                } else {
                    @Suppress("DEPRECATION")
                    appOps.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), ctx.packageName)
                }
                mode == AppOpsManager.MODE_ALLOWED
            } catch (_: Exception) {
                false
            }
        }
    }

    fun getCurrentState(): RumiDeviceActivityState = state

    fun setSelfAppForeground(isSelf: Boolean) {
        inSelfApp = isSelf
        if (isSelf) {
            usageRunnable?.let { handler.removeCallbacks(it) }
        } else if (started && state.screenOn) {
            scheduleNextUsageCheck(immediate = true)
        }
    }

    fun start() {
        if (started) return
        started = true
        readInitialBatteryState()
        val filter = IntentFilter().apply {
            addAction(Intent.ACTION_SCREEN_ON)
            addAction(Intent.ACTION_SCREEN_OFF)
            addAction(Intent.ACTION_USER_PRESENT)
            addAction(Intent.ACTION_POWER_CONNECTED)
            addAction(Intent.ACTION_POWER_DISCONNECTED)
            addAction(Intent.ACTION_BATTERY_LOW)
            addAction(Intent.ACTION_BATTERY_OKAY)
        }
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                context.registerReceiver(systemReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
            } else {
                context.registerReceiver(systemReceiver, filter)
            }
        } catch (_: Exception) {}
        scheduleNextUsageCheck(immediate = true)
    }

    fun stop() {
        started = false
        usageRunnable?.let { handler.removeCallbacks(it) }
        switchClearRunnable?.let { handler.removeCallbacks(it) }
        try { context.unregisterReceiver(systemReceiver) } catch (_: Exception) {}
    }

    private fun readInitialBatteryState() {
        try {
            val sticky = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
            if (sticky != null) {
                val status = sticky.getIntExtra(BatteryManager.EXTRA_STATUS, -1)
                val charging = status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL
                val level = sticky.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
                val scale = sticky.getIntExtra(BatteryManager.EXTRA_SCALE, 100).coerceAtLeast(1)
                val pct = if (level >= 0) (level * 100) / scale else 100
                state = state.copy(charging = charging, lowBattery = pct in 1..15)
            }
        } catch (_: Exception) {}
    }

    fun scheduleNextUsageCheck(immediate: Boolean = false) {
        usageRunnable?.let { handler.removeCallbacks(it) }
        if (!started || !state.screenOn || inSelfApp) return
        if (!RumiPreferences.isContextAwarenessEnabled(context) || !hasUsageAccess(context)) return

        val delay = if (immediate) 250L
        else if (RumiPreferences.isBatteryFriendlyMode(context)) 12_000L
        else 5_500L

        val r = Runnable {
            checkForegroundAppOnce()
            scheduleNextUsageCheck(immediate = false)
        }
        usageRunnable = r
        handler.postDelayed(r, delay)
    }

    private fun checkForegroundAppOnce() {
        if (!started || !state.screenOn || inSelfApp || !hasUsageAccess(context)) return
        val usm = usageStatsManager ?: return
        val now = System.currentTimeMillis()
        var latestPkg: String? = null
        var latestTs = 0L
        try {
            val events = usm.queryEvents(now - 20_000L, now)
            val ev = UsageEvents.Event()
            while (events.hasNextEvent()) {
                events.getNextEvent(ev)
                val type = ev.eventType
                val isResume = type == UsageEvents.Event.ACTIVITY_RESUMED ||
                    (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q && type == UsageEvents.Event.MOVE_TO_FOREGROUND)
                if (isResume && ev.timeStamp >= latestTs) {
                    latestTs = ev.timeStamp
                    latestPkg = ev.packageName
                }
            }
        } catch (_: Exception) {
            return
        }
        if (latestPkg.isNullOrBlank()) return

        val label = resolveAppLabel(latestPkg)
        if (latestPkg != context.packageName) {
            RumiPreferences.recordDetectedApp(context, latestPkg, label)
        }
        val profile = RumiPreferences.getProfileForPackage(context, latestPkg)
        val cat = profile?.category ?: RumiPreferences.inferCategoryFallback(latestPkg)
        val switched = state.foregroundPackage != null && state.foregroundPackage != latestPkg

        if (switched) {
            switchClearRunnable?.let { handler.removeCallbacks(it) }
            val clear = Runnable {
                state = state.copy(appSwitchedRecently = false)
                onStateChanged(state)
            }
            switchClearRunnable = clear
            handler.postDelayed(clear, 2_200L)
        }

        val next = state.copy(
            foregroundPackage = latestPkg,
            foregroundLabel = label,
            foregroundCategory = cat,
            appSwitchedRecently = if (switched) true else state.appSwitchedRecently,
            lastUserActivityAtMs = if (switched) now else state.lastUserActivityAtMs
        )
        if (next != state) {
            state = next
            onStateChanged(state)
        }
    }

    private fun resolveAppLabel(pkg: String): String {
        return try {
            val pm = context.packageManager
            val info = pm.getApplicationInfo(pkg, 0)
            pm.getApplicationLabel(info)?.toString()?.take(48) ?: pkg
        } catch (_: PackageManager.NameNotFoundException) {
            pkg
        } catch (_: Exception) {
            pkg
        }
    }
}
