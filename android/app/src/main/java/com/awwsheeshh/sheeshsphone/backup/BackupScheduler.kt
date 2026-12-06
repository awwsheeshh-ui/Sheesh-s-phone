package com.awwsheeshh.sheeshsphone.backup

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import org.json.JSONObject
import java.util.concurrent.TimeUnit

enum class BackupFrequency(val wireValue: String) {
    MANUAL("manual"),
    DAILY("daily"),
    WEEKLY("weekly");

    companion object {
        fun fromWire(value: String?): BackupFrequency =
            values().firstOrNull { it.wireValue.equals(value, ignoreCase = true) } ?: MANUAL
    }
}

data class BackupScheduleConfig(
    val frequency: BackupFrequency = BackupFrequency.MANUAL,
    val wifiOnly: Boolean = true,
    val chargingOnly: Boolean = false,
    val batteryNotLow: Boolean = true,
    val autoUploadDrive: Boolean = false,
    val useDeviceEncryption: Boolean = false,
    val includeMediaFiles: Boolean = true
) {
    fun toJson(): JSONObject = JSONObject()
        .put("frequency", frequency.wireValue)
        .put("wifiOnly", wifiOnly)
        .put("chargingOnly", chargingOnly)
        .put("batteryNotLow", batteryNotLow)
        .put("autoUploadDrive", autoUploadDrive)
        .put("useDeviceEncryption", useDeviceEncryption)
        .put("includeMediaFiles", includeMediaFiles)
}

/**
 * Manages WorkManager automatic periodic backups with device constraints,
 * incremental delta creation, unchanged-data skipping, and safe retries.
 */
object BackupScheduler {
    private const val PREFS = "sheesh_backup_schedule"
    private const val WORK_NAME = "sheesh_auto_backup_periodic"

    fun getConfig(context: Context): BackupScheduleConfig {
        val p = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        return BackupScheduleConfig(
            frequency = BackupFrequency.fromWire(p.getString("frequency", BackupFrequency.MANUAL.wireValue)),
            wifiOnly = p.getBoolean("wifi_only", true),
            chargingOnly = p.getBoolean("charging_only", false),
            batteryNotLow = p.getBoolean("battery_not_low", true),
            autoUploadDrive = p.getBoolean("auto_upload_drive", false),
            useDeviceEncryption = p.getBoolean("use_device_encryption", false),
            includeMediaFiles = p.getBoolean("include_media_files", true)
        )
    }

    fun saveAndApply(context: Context, config: BackupScheduleConfig) {
        val appCtx = context.applicationContext
        appCtx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString("frequency", config.frequency.wireValue)
            .putBoolean("wifi_only", config.wifiOnly)
            .putBoolean("charging_only", config.chargingOnly)
            .putBoolean("battery_not_low", config.batteryNotLow)
            .putBoolean("auto_upload_drive", config.autoUploadDrive)
            .putBoolean("use_device_encryption", config.useDeviceEncryption)
            .putBoolean("include_media_files", config.includeMediaFiles)
            .apply()

        val wm = WorkManager.getInstance(appCtx)
        if (config.frequency == BackupFrequency.MANUAL) {
            wm.cancelUniqueWork(WORK_NAME)
            return
        }

        val intervalDays = if (config.frequency == BackupFrequency.WEEKLY) 7L else 1L
        val constraints = Constraints.Builder()
            .setRequiresCharging(config.chargingOnly)
            .setRequiresBatteryNotLow(config.batteryNotLow)
            .setRequiredNetworkType(
                if (config.autoUploadDrive) {
                    if (config.wifiOnly) NetworkType.UNMETERED else NetworkType.CONNECTED
                } else {
                    NetworkType.NOT_REQUIRED
                }
            )
            .build()

        val request = PeriodicWorkRequestBuilder<SheeshAutoBackupWorker>(intervalDays, TimeUnit.DAYS)
            .setConstraints(constraints)
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 15, TimeUnit.MINUTES)
            .build()

        wm.enqueueUniquePeriodicWork(
            WORK_NAME,
            ExistingPeriodicWorkPolicy.UPDATE,
            request
        )
    }
}

class SheeshAutoBackupWorker(
    appContext: Context,
    params: WorkerParameters
) : Worker(appContext, params) {

    override fun doWork(): Result {
        val cfg = BackupScheduler.getConfig(applicationContext)
        if (cfg.frequency == BackupFrequency.MANUAL) {
            return Result.success()
        }

        val engine = BackupEngineProvider.getOrCreate(applicationContext)
        val createRes = engine.createBackup(
            BackupCreateOptions(
                description = "Automatic ${cfg.frequency.wireValue} backup",
                backupType = BackupType.INCREMENTAL,
                forceFull = false,
                includeMediaFiles = cfg.includeMediaFiles,
                password = null,
                useDeviceEncryption = cfg.useDeviceEncryption
            )
        )

        if (!createRes.success) {
            return if (runAttemptCount < 3) Result.retry() else Result.failure()
        }

        val manifest = createRes.manifest
        if (cfg.autoUploadDrive && manifest != null && !createRes.skippedUnchanged) {
            val driveAuth = BackupEngineProvider.getDriveAuthClient(applicationContext).getStatus()
            if (driveAuth.configured && driveAuth.connected && driveAuth.scopeGranted) {
                val uploadOk = runCatching {
                    engine.uploadLocalBackupToDrive(manifest.backupId)
                    true
                }.getOrDefault(false)
                if (!uploadOk && runAttemptCount < 3) {
                    return Result.retry()
                }
            }
        }

        return Result.success()
    }
}
