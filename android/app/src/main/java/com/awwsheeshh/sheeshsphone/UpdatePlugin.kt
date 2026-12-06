package com.awwsheeshh.sheeshsphone

import android.Manifest
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.ContextCompat
import androidx.work.WorkManager
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.PermissionState
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import java.io.File
import java.util.concurrent.Executors

@CapacitorPlugin(name = "SheeshUpdater", permissions = [Permission(strings = [Manifest.permission.POST_NOTIFICATIONS], alias = "notifications")])
class UpdatePlugin : Plugin() {
    private val executor = Executors.newSingleThreadExecutor()
    private val manager by lazy { UpdateManager(context) }
    private val settings by lazy { UpdatePreferences(context) }
    @Volatile private var downloadActive = false
    @Volatile private var lastProgressAnnounced = -1
    @Volatile private var lastProgressNotification = 0

    override fun load() {
        if (settings.updateInProgress && settings.pendingInstallVersion == 0L) {
            settings.updateInProgress = false
            File(context.cacheDir, "updates").listFiles()?.filter { it.name.endsWith(".part") }?.forEach { it.delete() }
        }
        UpdateNotifications.schedule(context, settings.autoChecksEnabled)
        super.load()
    }

    override fun handleOnStart() {
        super.handleOnStart()
        UpdateNotifications.schedule(context, settings.autoChecksEnabled)
    }

    @PluginMethod
    fun getState(call: PluginCall) {
        executor.execute {
            try {
                val installed = manager.installed()
                val latest = settings.getLatest()
                val hasUpdate = latest != null && latest.versionCode > installed.first
                var installedRecently = settings.installedCelebrationVersionName.isNotBlank()
                if (installedRecently) settings.installedCelebrationVersionName = ""
                if (settings.pendingInstallVersion > 0) {
                    if (UpdatePolicy.installedUpdateDetected(installed.first, settings.pendingInstallVersion)) installedRecently = true
                    settings.pendingInstallVersion = 0
                    settings.updateInProgress = false
                }
                val ready = settings.readyFile(context)?.takeIf { settings.readyVersionCode == latest?.versionCode && hasUpdate }
                val result = JSObject()
                    .put("installedVersionCode", installed.first).put("installedVersionName", installed.second)
                    .put("latestVersionCode", latest?.versionCode ?: 0L).put("latestVersionName", latest?.versionName ?: "")
                    .put("releaseTag", latest?.tag ?: "").put("changelog", latest?.changelog ?: "")
                    .put("critical", latest?.critical ?: false).put("updateAvailable", hasUpdate)
                    .put("downloadReady", ready != null).put("downloadActive", downloadActive)
                    .put("lastSuccessfulCheck", settings.lastSuccessfulCheck).put("installedRecently", installedRecently)
                    .put("autoChecksEnabled", settings.autoChecksEnabled).put("rumiAnnouncementsEnabled", settings.rumiAnnouncementsEnabled)
                    .put("fileSize", ready?.length() ?: 0L)
                activity.runOnUiThread { call.resolve(result) }
            } catch (e: Exception) { activity.runOnUiThread { call.reject(userMessage(e)) } }
        }
    }

    @PluginMethod
    fun checkForUpdates(call: PluginCall) {
        executor.execute {
            try {
                val result = manager.check()
                result.release?.let { UpdateNotifications.announceIfNew(context, it) }
                val response = JSObject().put("checked", true).put("updateAvailable", result.release != null)
                    .put("installedVersionCode", result.installedVersionCode).put("installedVersionName", result.installedVersionName)
                    .put("lastSuccessfulCheck", result.lastCheckMillis)
                result.release?.let { response.put("latestVersionCode", it.versionCode).put("latestVersionName", it.versionName).put("releaseTag", it.tag).put("changelog", it.changelog).put("critical", it.critical) }
                activity.runOnUiThread { call.resolve(response); notifyListeners("updateStateChanged", response) }
            } catch (e: Exception) { activity.runOnUiThread { call.reject(userMessage(e)) } }
        }
    }

    @PluginMethod
    fun downloadUpdate(call: PluginCall) {
        val release = settings.getLatest()
        if (release == null || release.versionCode <= runCatching { manager.installed().first }.getOrDefault(Long.MAX_VALUE)) {
            call.reject("There is no newer verified release to download."); return
        }
        if (downloadActive) { call.reject("An update download is already in progress."); return }
        downloadActive = true
        settings.updateInProgress = true
        manager.prepareDownload()
        lastProgressAnnounced = -1
        lastProgressNotification = 0
        notifyListeners("updateProgress", JSObject().put("state", "downloading").put("downloadedBytes", 0).put("totalBytes", 0).put("percent", 0))
        executor.execute {
            try {
                val file = manager.download(release) { downloaded, total ->
                    val percent = if (total > 0) ((downloaded * 100) / total).toInt().coerceIn(0, 100) else 0
                    val payload = JSObject().put("state", "downloading").put("downloadedBytes", downloaded).put("totalBytes", total).put("percent", percent)
                    activity.runOnUiThread { notifyListeners("updateProgress", payload) }
                    if (percent >= lastProgressNotification + 25) {
                        lastProgressNotification = percent
                        UpdateNotifications.notifyProgress(context, percent)
                    }
                    if (UpdatePolicy.shouldAnnounceProgress(percent, lastProgressAnnounced)) {
                        lastProgressAnnounced = 50
                        UpdateNotifications.announceRumi(context, RumiFloatingService.ACTION_UPDATE_PROGRESS, "Your update is halfway downloaded! ✨", "progress:${release.tag}:50")
                    }
                }
                settings.markReady(file, release.versionCode)
                downloadActive = false
                settings.updateInProgress = false
                UpdateNotifications.notifyProgress(context, 100, true)
                UpdateNotifications.announceRumi(context, RumiFloatingService.ACTION_UPDATE_READY, "Your new Sheesh's Phone update is ready to install! 💖", "ready:${release.tag}")
                val payload = JSObject().put("state", "ready").put("versionCode", release.versionCode).put("size", file.length())
                activity.runOnUiThread { call.resolve(payload); notifyListeners("updateProgress", payload); notifyListeners("updateStateChanged", payload) }
            } catch (e: Exception) {
                downloadActive = false
                settings.updateInProgress = false
                val cancelled = manager.isDownloadCancelled() || e is InterruptedException
                val message = if (cancelled) "The update download was cancelled." else userMessage(e)
                val payload = JSObject().put("state", if (cancelled) "cancelled" else "error").put("message", message)
                activity.runOnUiThread { call.reject(message); notifyListeners("updateProgress", payload) }
            }
        }
    }

    @PluginMethod
    fun cancelDownload(call: PluginCall) {
        manager.cancelDownload()
        activity.runOnUiThread { notifyListeners("updateProgress", JSObject().put("state", "cancelled")); call.resolve(JSObject().put("cancelled", true)) }
    }

    @PluginMethod
    fun installUpdate(call: PluginCall) {
        executor.execute {
            try {
                val file = settings.readyFile(context) ?: throw IllegalStateException("The verified update file is no longer available. Download it again.")
                val release = settings.getLatest() ?: throw IllegalStateException("Release information is no longer available. Check for updates again.")
                manager.verifyApk(file, release)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !context.packageManager.canRequestPackageInstalls()) {
                    val intent = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    activity.runOnUiThread {
                        runCatching { context.startActivity(intent); call.resolve(JSObject().put("permissionRequired", true)) }
                            .onFailure { call.reject("Could not open Android's install permission settings: ${it.message}") }
                    }
                    return@execute
                }
                settings.pendingInstallVersion = release.versionCode
                settings.updateInProgress = true
                val intent = manager.installerIntent(file)
                activity.runOnUiThread {
                    try { context.startActivity(intent); call.resolve(JSObject().put("installerLaunched", true)) }
                    catch (e: Exception) { settings.pendingInstallVersion = 0; settings.updateInProgress = false; call.reject("Android could not open the package installer: ${e.message}") }
                }
            } catch (e: Exception) { activity.runOnUiThread { call.reject(userMessage(e)) } }
        }
    }

    @PluginMethod
    fun setPreferences(call: PluginCall) {
        call.getBoolean("autoChecksEnabled")?.let { settings.autoChecksEnabled = it }
        call.getBoolean("rumiAnnouncementsEnabled")?.let { settings.rumiAnnouncementsEnabled = it }
        UpdateNotifications.schedule(context, settings.autoChecksEnabled)
        call.resolve(JSObject().put("autoChecksEnabled", settings.autoChecksEnabled).put("rumiAnnouncementsEnabled", settings.rumiAnnouncementsEnabled))
    }

    @PluginMethod
    fun getPreferences(call: PluginCall) {
        call.resolve(JSObject().put("autoChecksEnabled", settings.autoChecksEnabled).put("rumiAnnouncementsEnabled", settings.rumiAnnouncementsEnabled))
    }

    @PluginMethod
    fun openInstallPermissionSettings(call: PluginCall) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || context.packageManager.canRequestPackageInstalls()) {
            call.resolve(JSObject().put("granted", true)); return
        }
        try { context.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); call.resolve(JSObject().put("opened", true)) }
        catch (e: Exception) { call.reject("Could not open install permission settings: ${e.message}") }
    }

    @PluginMethod
    fun requestNotificationPermission(call: PluginCall) {
        if (Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == android.content.pm.PackageManager.PERMISSION_GRANTED) {
            call.resolve(JSObject().put("granted", true)); return
        }
        requestPermissionForAlias("notifications", call, "notificationPermissionResult")
    }

    @com.getcapacitor.annotation.PermissionCallback
    private fun notificationPermissionResult(call: PluginCall) {
        call.resolve(JSObject().put("granted", getPermissionState("notifications") == PermissionState.GRANTED))
    }

    private fun userMessage(e: Exception): String = when (e) {
        is java.net.SocketTimeoutException -> "The GitHub connection timed out. Check your connection and retry."
        is java.net.UnknownHostException -> "GitHub could not be reached. Check your internet connection."
        is SecurityException -> e.message ?: "The update failed a security verification and was rejected."
        is InterruptedException -> "The update download was cancelled."
        else -> e.message ?: "The update could not be completed. Please retry."
    }
}
