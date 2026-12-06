package com.awwsheeshh.sheeshsphone

import android.content.Context
import org.json.JSONObject
import java.io.File

internal class UpdatePreferences(context: Context) {
    private val prefs = context.getSharedPreferences("native_updater_v1", Context.MODE_PRIVATE)
    val readyFileName: String get() = prefs.getString("ready_file", "").orEmpty()
    var lastSuccessfulCheck: Long
        get() = prefs.getLong("last_successful_check", 0L)
        set(value) { prefs.edit().putLong("last_successful_check", value).apply() }
    var notifiedReleaseTag: String
        get() = prefs.getString("notified_release_tag", "").orEmpty()
        set(value) { prefs.edit().putString("notified_release_tag", value).apply() }
    var pendingInstallVersion: Long
        get() = prefs.getLong("pending_install_version", 0L)
        set(value) { prefs.edit().putLong("pending_install_version", value).apply() }
    var updateInProgress: Boolean
        get() = prefs.getBoolean("update_in_progress", false)
        set(value) { prefs.edit().putBoolean("update_in_progress", value).apply() }
    var installedCelebrationVersionName: String
        get() = prefs.getString("installed_celebration_version_name", "").orEmpty()
        set(value) { prefs.edit().putString("installed_celebration_version_name", value).apply() }

    fun claimRumiAnnouncement(key: String, now: Long = System.currentTimeMillis()): Boolean = synchronized(prefs) {
        if (key.isBlank()) return@synchronized false
        val previousKey = prefs.getString("rumi_last_announcement_key", "").orEmpty()
        val previousAt = prefs.getLong("rumi_last_announcement_at", 0L)
        if (UpdatePolicy.isDuplicateAnnouncement(key, previousKey, previousAt, now, 24L * 60L * 60L * 1000L)) return@synchronized false
        prefs.edit().putString("rumi_last_announcement_key", key).putLong("rumi_last_announcement_at", now).apply()
        true
    }
    var autoChecksEnabled: Boolean
        get() = prefs.getBoolean("auto_checks_enabled", true)
        set(value) { prefs.edit().putBoolean("auto_checks_enabled", value).apply() }
    var rumiAnnouncementsEnabled: Boolean
        get() = prefs.getBoolean("rumi_announcements_enabled", true)
        set(value) { prefs.edit().putBoolean("rumi_announcements_enabled", value).apply() }
    var latestJson: String
        get() = prefs.getString("latest_release_json", "").orEmpty()
        set(value) { prefs.edit().putString("latest_release_json", value).apply() }
    var readyVersionCode: Long
        get() = prefs.getLong("ready_version_code", 0L)
        set(value) { prefs.edit().putLong("ready_version_code", value).apply() }

    fun saveLatest(release: UpdateRelease) {
        latestJson = JSONObject()
            .put("versionCode", release.versionCode).put("versionName", release.versionName)
            .put("releaseTag", release.tag).put("apkUrl", release.apkUrl).put("apkSha256", release.apkSha256)
            .put("changelog", release.changelog).put("minimumSupportedVersionCode", release.minimumSupportedVersionCode)
            .put("critical", release.critical).toString()
    }

    fun getLatest(): UpdateRelease? = runCatching {
        val json = JSONObject(latestJson)
        UpdateRelease(json.getLong("versionCode"), json.getString("versionName"), json.getString("releaseTag"), json.getString("apkUrl"), json.getString("apkSha256"), json.optString("changelog"), if (json.isNull("minimumSupportedVersionCode")) null else json.optLong("minimumSupportedVersionCode"), json.optBoolean("critical"))
    }.getOrNull()

    fun readyFile(context: Context): File? {
        val name = readyFileName
        if (name.isBlank() || name.contains('/') || name.contains("..")) return null
        return File(File(context.cacheDir, "updates"), name).takeIf { it.isFile && it.length() > 0L }
    }

    fun markReady(file: File, versionCode: Long) {
        prefs.edit().putString("ready_file", file.name).putLong("ready_version_code", versionCode).apply()
    }

    fun clearReady() {
        prefs.edit().remove("ready_file").putLong("ready_version_code", 0L).apply()
    }
}
