package com.awwsheeshh.sheeshsphone

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import androidx.core.app.NotificationManagerCompat
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import java.util.Calendar
import java.util.concurrent.TimeUnit

internal object UpdateNotifications {
    private const val CHANNEL_ID = "app_updates"
    private const val NOTIFICATION_ID = 7304

    fun schedule(context: Context, enabled: Boolean) {
        val work = WorkManager.getInstance(context)
        if (!enabled) {
            work.cancelUniqueWork("sheesh-update-periodic")
            work.cancelUniqueWork("sheesh-update-launch")
            return
        }
        val constraints = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()
        val periodic = PeriodicWorkRequestBuilder<UpdateCheckWorker>(12, TimeUnit.HOURS)
            .setConstraints(constraints).build()
        work.enqueueUniquePeriodicWork("sheesh-update-periodic", ExistingPeriodicWorkPolicy.KEEP, periodic)
        val startup = OneTimeWorkRequestBuilder<UpdateCheckWorker>().setConstraints(constraints).build()
        work.enqueueUniqueWork("sheesh-update-launch", ExistingWorkPolicy.KEEP, startup)
    }

    fun announceIfNew(context: Context, release: UpdateRelease) {
        val settings = UpdatePreferences(context)
        if (!UpdatePolicy.shouldNotify(release.tag, settings.notifiedReleaseTag, isQuietTime(context), settings.updateInProgress)) return
        val notificationManager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        ensureChannel(context, notificationManager)
        val launch = Intent(context, MainActivity::class.java).apply {
            action = "${context.packageName}.OPEN_UPDATES"
            putExtra("open_updates", true)
            addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        }
        val pending = PendingIntent.getActivity(context, 7304, launch, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val body = "Psst... hey! Your Sheesh's Phone has a new upgrade! 👀✨ Wanna see what's new?"
        val notification = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_sys_download_done)
            .setContentTitle("Sheesh's Phone ${release.versionName} is here")
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body + "\n\n" + release.changelog.take(350)))
            .setPriority(if (release.critical) NotificationCompat.PRIORITY_HIGH else NotificationCompat.PRIORITY_DEFAULT)
            .setAutoCancel(true).setContentIntent(pending).build()
        var announced = false
        val notificationsAllowed = (Build.VERSION.SDK_INT < 33 || NotificationManagerCompat.from(context).areNotificationsEnabled()) &&
            (Build.VERSION.SDK_INT < 26 || notificationManager.getNotificationChannel(CHANNEL_ID)?.importance != NotificationManager.IMPORTANCE_NONE)
        if (notificationsAllowed) {
            try { NotificationManagerCompat.from(context).notify(NOTIFICATION_ID, notification); announced = true }
            catch (_: SecurityException) { /* Notification permission is optional. */ }
        }
        announced = announceRumi(context, RumiFloatingService.ACTION_UPDATE_DISCOVERED, body, "release:${release.tag}") || announced
        // A denied/blocked alert remains discoverable in Settings and may be announced
        // later if the user grants notifications; do not mark an invisible announcement.
        if (announced) settings.notifiedReleaseTag = release.tag
    }

    fun announceRumi(context: Context, action: String, message: String, announcementKey: String): Boolean {
        val preferences = UpdatePreferences(context)
        if (!preferences.rumiAnnouncementsEnabled || !RumiPrefs.isEnabled(context) || !Settings.canDrawOverlays(context)) return false
        val rumiSettings = RumiPreferences.toSettingsJson(context)
        val allowed = UpdatePolicy.shouldRumiAnnounce(
            preferences.rumiAnnouncementsEnabled,
            rumiSettings.optBoolean("notificationReactions", true),
            isQuietTime(context),
            RumiPrefs.isEnabled(context),
            Settings.canDrawOverlays(context)
        )
        if (!allowed) return false
        val reaction = Intent(context, RumiFloatingService::class.java).apply {
            this.action = action
            putExtra(RumiFloatingService.EXTRA_UPDATE_MESSAGE, message)
        }
        if (!preferences.claimRumiAnnouncement(announcementKey)) return false
        return runCatching {
            if (RumiFloatingService.isRunning) {
                context.startService(reaction)
            } else {
                ContextCompat.startForegroundService(context, Intent(context, RumiFloatingService::class.java).apply { this.action = RumiFloatingService.ACTION_START })
                Handler(Looper.getMainLooper()).postDelayed({ runCatching { context.startService(reaction) } }, 1400L)
            }
        }.isSuccess
    }

    fun notifyProgress(context: Context, percent: Int, ready: Boolean = false) {
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        ensureChannel(context, manager)
        val launch = Intent(context, MainActivity::class.java).apply { putExtra("open_updates", true); addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP) }
        val pending = PendingIntent.getActivity(context, 7305, launch, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val title = if (ready) "Update ready to install" else "Downloading Sheesh's Phone update"
        val notification = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(if (ready) android.R.drawable.stat_sys_download_done else android.R.drawable.stat_sys_download)
            .setContentTitle(title).setContentText(if (ready) "Tap to review and install with Android." else "$percent% downloaded")
            .setProgress(100, percent.coerceIn(0, 100), false).setOngoing(!ready).setAutoCancel(ready).setContentIntent(pending).build()
        runCatching { NotificationManagerCompat.from(context).notify(NOTIFICATION_ID + 1, notification) }
    }

    private fun ensureChannel(context: Context, manager: NotificationManager) {
        if (Build.VERSION.SDK_INT >= 26 && manager.getNotificationChannel(CHANNEL_ID) == null) {
            manager.createNotificationChannel(NotificationChannel(CHANNEL_ID, "App updates", NotificationManager.IMPORTANCE_DEFAULT).apply { description = "Sheesh's Phone update announcements and download status" })
        }
    }

    private fun isQuietTime(context: Context): Boolean {
        val settings = RumiPreferences.toSettingsJson(context)
        val start = settings.optInt("quietStartHour", 22)
        val end = settings.optInt("quietEndHour", 7)
        val hour = Calendar.getInstance().get(Calendar.HOUR_OF_DAY)
        return UpdatePolicy.quietHoursContain(hour, start, end, settings.optBoolean("globalQuietMode", false))
    }
}

class UpdateCheckWorker(context: Context, params: androidx.work.WorkerParameters) : androidx.work.Worker(context, params) {
    override fun doWork(): Result {
        val state = UpdatePreferences(applicationContext)
        if (!state.autoChecksEnabled) return Result.success()
        if (state.lastSuccessfulCheck > 0L && System.currentTimeMillis() - state.lastSuccessfulCheck < TimeUnit.HOURS.toMillis(11)) return Result.success()
        return try {
            val result = UpdateManager(applicationContext).check()
            result.release?.let { UpdateNotifications.announceIfNew(applicationContext, it) }
            Result.success()
        } catch (e: Exception) {
            if (runAttemptCount < 3) Result.retry() else Result.success()
        }
    }
}
