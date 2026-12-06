package com.awwsheeshh.sheeshsphone

import android.content.Context
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.os.Build
import android.os.StatFs
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean

internal data class UpdateRelease(
    val versionCode: Long,
    val versionName: String,
    val tag: String,
    val apkUrl: String,
    val apkSha256: String,
    val changelog: String,
    val minimumSupportedVersionCode: Long?,
    val critical: Boolean
)

/** Pure release metadata parsing and policy helpers, kept separate for deterministic unit tests. */
internal object UpdatePolicy {
    const val APP_ID = "com.awwsheeshh.sheeshsphone"
    const val EXPECTED_CERT_SHA256 = "B9:22:FD:B3:7A:CD:3E:75:EA:00:9A:09:54:A7:E0:A1:BB:86:7F:5E:6C:61:E7:C3:F4:3F:43:30:A8:C0:45:1E"
    private val shaPattern = Regex("^[a-fA-F0-9]{64}$")

    fun isNewer(remoteCode: Long, installedCode: Long): Boolean = remoteCode > installedCode
    fun isCompleteDownload(bytesRead: Long, expectedBytes: Long): Boolean = bytesRead > 0L && (expectedBytes <= 0L || bytesRead == expectedBytes)
    fun httpFailureMessage(status: Int, rateLimitRemaining: String?): String = when {
        (status == 403 && rateLimitRemaining == "0") || status == 429 -> "GitHub's release-check limit has been reached. Please try again later."
        status == 404 -> "No published stable update is available yet."
        else -> "GitHub release check failed (HTTP $status). Please try again when your connection is available."
    }
    fun isStable(published: Boolean, draft: Boolean, prerelease: Boolean): Boolean = published && !draft && !prerelease
    fun hasRequiredAssets(names: Set<String>): Boolean = names.contains("sheeshs-phone-release.apk") && names.contains("sheeshs-phone-release.apk.sha256")
    fun checksumMatches(expected: String, actual: String): Boolean = normalizeSha256(expected) == normalizeSha256(actual) && normalizeSha256(expected).matches(Regex("^[A-F0-9]{64}$"))
    fun certificateMatches(observedSha256: String): Boolean = normalizeSha256(observedSha256) == normalizeSha256(EXPECTED_CERT_SHA256)
    fun shouldNotify(releaseTag: String, lastNotifiedTag: String, quiet: Boolean, updateInProgress: Boolean): Boolean = releaseTag.isNotBlank() && releaseTag != lastNotifiedTag && !quiet && !updateInProgress
    fun shouldUseRumi(announcements: Boolean, rumiEnabled: Boolean, overlayPermission: Boolean, running: Boolean): Boolean = announcements && rumiEnabled && overlayPermission && running
    fun shouldRumiAnnounce(announcements: Boolean, notificationReactions: Boolean, quiet: Boolean, rumiEnabled: Boolean, overlayPermission: Boolean): Boolean = announcements && notificationReactions && !quiet && rumiEnabled && overlayPermission
    fun isDuplicateAnnouncement(key: String, previousKey: String, previousAt: Long, now: Long, windowMillis: Long): Boolean = key.isNotBlank() && key == previousKey && now >= previousAt && now - previousAt < windowMillis
    fun shouldAnnounceProgress(percent: Int, previousMilestone: Int): Boolean = percent >= 50 && previousMilestone < 50
    fun installedUpdateDetected(installedCode: Long, pendingCode: Long): Boolean = pendingCode > 0 && installedCode >= pendingCode
    fun quietHoursContain(hour: Int, start: Int, end: Int, globalQuiet: Boolean): Boolean {
        if (globalQuiet) return true
        val from = start.coerceIn(0, 23); val endHour = end.coerceIn(0, 23); val current = hour.coerceIn(0, 23)
        if (from == endHour) return false
        return if (from < endHour) current >= from && current < endHour else current >= from || current < endHour
    }

    fun parseManifest(json: String, publishedReleaseTag: String, releasePublished: Boolean, releaseDraft: Boolean, releasePrerelease: Boolean): UpdateRelease {
        require(isStable(releasePublished, releaseDraft, releasePrerelease)) { "This release is not a published stable release." }
        val data = JSONObject(json)
        require(data.optInt("schemaVersion") == 1) { "Unsupported update metadata version." }
        require(data.optString("applicationId") == APP_ID) { "Update metadata is for a different application." }
        require(data.optString("publicationStatus") == "ready") { "Release assets are not marked ready." }
        val versionCode = data.optLong("versionCode", 0L)
        require(versionCode > 0L) { "Update metadata has an invalid versionCode." }
        val versionName = data.optString("versionName").trim()
        val tag = data.optString("releaseTag").trim()
        require(versionName.isNotEmpty() && tag.isNotEmpty() && tag == publishedReleaseTag) { "Release metadata does not match its published tag." }
        val apkAsset = data.optString("apkAsset").trim()
        require(apkAsset == "sheeshs-phone-release.apk") { "The release APK asset is missing or has an unexpected name." }
        val apkUrl = data.optString("apkUrl").trim()
        val uri = URL(apkUrl)
        require(uri.protocol == "https" && (uri.host.equals("github.com", true) || uri.host.endsWith(".githubusercontent.com", true))) { "The release APK URL is not a trusted HTTPS GitHub asset URL." }
        require(uri.path.contains("/releases/download/$tag/")) { "The APK URL does not belong to the published release tag." }
        val checksum = data.optString("apkSha256").replace(":", "").trim()
        require(shaPattern.matches(checksum)) { "The release APK checksum is missing or invalid." }
        val minimum = if (data.has("minimumSupportedVersionCode") && !data.isNull("minimumSupportedVersionCode")) data.optLong("minimumSupportedVersionCode").takeIf { it > 0 } else null
        return UpdateRelease(versionCode, versionName, tag, apkUrl, checksum.lowercase(Locale.US), data.optString("changelog", "").take(12000), minimum, data.optBoolean("critical", false))
    }

    fun normalizeSha256(value: String): String = value.replace(":", "").replace(" ", "").uppercase(Locale.US)
}

internal class UpdateManager(private val context: Context) {
    companion object {
        private const val RELEASES_URL = "https://api.github.com/repos/awwsheeshh-ui/Sheesh-s-phone/releases/latest"
        private const val CONNECT_TIMEOUT_MS = 15000
        private const val READ_TIMEOUT_MS = 25000
        private const val MIN_FREE_BYTES = 8L * 1024L * 1024L
    }

    data class CheckResult(val release: UpdateRelease?, val installedVersionCode: Long, val installedVersionName: String, val lastCheckMillis: Long)

    @Volatile private var activeConnection: HttpURLConnection? = null
    private val cancelled = AtomicBoolean(false)

    @Suppress("DEPRECATION")
    fun installed(): Pair<Long, String> {
        val pm = context.packageManager
        val info = if (Build.VERSION.SDK_INT >= 33) pm.getPackageInfo(context.packageName, PackageManager.PackageInfoFlags.of(0L)) else pm.getPackageInfo(context.packageName, 0)
        return info.longVersionCodeCompat() to (info.versionName ?: "Unknown")
    }

    fun check(): CheckResult {
        val installed = installed()
        val releaseResponse = request(RELEASES_URL, accept = "application/vnd.github+json")
        val release = JSONObject(releaseResponse)
        val tag = release.optString("tag_name")
        val publishedAt = release.optString("published_at")
        val isDraft = release.optBoolean("draft", true)
        val isPrerelease = release.optBoolean("prerelease", true)
        if (publishedAt.isBlank() || isDraft || isPrerelease) throw IllegalStateException("GitHub did not return a published stable release.")
        val assets = release.optJSONArray("assets") ?: throw IllegalStateException("The latest release has no downloadable assets yet.")
        val metadataAsset = (0 until assets.length()).map { assets.getJSONObject(it) }.firstOrNull { it.optString("name") == "release-metadata.json" }
            ?: throw IllegalStateException("The latest stable release is incomplete: release metadata is not available yet.")
        val metadataUrl = metadataAsset.optString("browser_download_url")
        val manifestText = request(metadataUrl)
        val parsed = UpdatePolicy.parseManifest(manifestText, tag, true, isDraft, isPrerelease)
        val releaseAssets = (0 until assets.length()).map { assets.getJSONObject(it) }.filter { it.optLong("size", 0L) > 0 }
        val assetNames = releaseAssets.map { it.optString("name") }.toSet()
        require(UpdatePolicy.hasRequiredAssets(assetNames)) { "The latest stable release is incomplete: APK or checksum asset is missing." }
        val apkAsset = releaseAssets.first { it.optString("name") == "sheeshs-phone-release.apk" }
        require(parsed.apkUrl == apkAsset.optString("browser_download_url")) { "Release metadata does not point to the release APK asset." }
        val checksumAsset = releaseAssets.first { it.optString("name") == "sheeshs-phone-release.apk.sha256" }
        val publishedChecksum = request(checksumAsset.optString("browser_download_url")).trim().split(Regex("\\s+")).firstOrNull().orEmpty()
        require(UpdatePolicy.checksumMatches(parsed.apkSha256, publishedChecksum)) { "Release metadata and the published APK checksum disagree." }
        val releaseState = UpdatePreferences(context)
        val now = System.currentTimeMillis()
        releaseState.lastSuccessfulCheck = now
        releaseState.saveLatest(parsed)
        return CheckResult(parsed.takeIf { UpdatePolicy.isNewer(it.versionCode, installed.first) }, installed.first, installed.second, now)
    }

    private fun request(urlText: String, accept: String = "application/octet-stream"): String {
        val url = URL(urlText)
        require(url.protocol == "https" && (url.host.equals("api.github.com", true) || url.host.equals("github.com", true) || url.host.endsWith(".githubusercontent.com", true))) { "Only HTTPS GitHub release endpoints are allowed." }
        val connection = (url.openConnection() as HttpURLConnection).apply {
            connectTimeout = CONNECT_TIMEOUT_MS
            readTimeout = READ_TIMEOUT_MS
            instanceFollowRedirects = true
            setRequestProperty("Accept", accept)
            setRequestProperty("User-Agent", "SheeshsPhone-Android-Updater")
            setRequestProperty("X-GitHub-Api-Version", "2022-11-28")
        }
        activeConnection = connection
        try {
            val code = connection.responseCode
            if (code !in 200..299) {
                throw IllegalStateException(UpdatePolicy.httpFailureMessage(code, connection.getHeaderField("X-RateLimit-Remaining")))
            }
            return connection.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
        } finally {
            connection.disconnect()
            activeConnection = null
        }
    }

    fun prepareDownload() { cancelled.set(false) }

    fun download(release: UpdateRelease, onProgress: (Long, Long) -> Unit): File {
        val cache = File(context.cacheDir, "updates").apply { mkdirs() }
        cleanup(cache)
        val finalFile = File(cache, "sheeshs-phone-${release.versionCode}.apk")
        val tempFile = File(cache, "sheeshs-phone-${release.versionCode}.apk.part")
        val connection = (URL(release.apkUrl).openConnection() as HttpURLConnection).apply {
            connectTimeout = CONNECT_TIMEOUT_MS
            readTimeout = 30000
            instanceFollowRedirects = true
            setRequestProperty("User-Agent", "SheeshsPhone-Android-Updater")
            setRequestProperty("Accept", "application/vnd.android.package-archive")
        }
        activeConnection = connection
        try {
            val status = connection.responseCode
            if (status !in 200..299) throw IllegalStateException("APK download failed (HTTP $status).")
            val length = connection.contentLengthLong
            val available = StatFs(context.cacheDir.absolutePath).availableBytes
            if (available < MIN_FREE_BYTES || (length > 0 && available < length + MIN_FREE_BYTES)) throw IllegalStateException("There is not enough free app storage to download this update safely.")
            var count = 0L
            connection.inputStream.buffered().use { input ->
                FileOutputStream(tempFile).use { output ->
                    val buffer = ByteArray(64 * 1024)
                    while (true) {
                        if (cancelled.get()) throw InterruptedException("Download cancelled.")
                        val read = input.read(buffer)
                        if (read < 0) break
                        output.write(buffer, 0, read)
                        count += read
                        onProgress(count, length)
                    }
                    output.fd.sync()
                }
            }
            if (!UpdatePolicy.isCompleteDownload(count, length)) throw IllegalStateException("The APK download was incomplete. Please retry.")
            val actual = sha256(tempFile)
            if (!UpdatePolicy.checksumMatches(release.apkSha256, actual)) throw SecurityException("The downloaded APK failed its SHA-256 integrity check. It was discarded.")
            verifyApk(tempFile, release)
            if (finalFile.exists() && !finalFile.delete()) throw IllegalStateException("Could not replace a previous temporary update file.")
            if (!tempFile.renameTo(finalFile)) throw IllegalStateException("Could not safely finalize the downloaded update.")
            return finalFile
        } catch (e: Exception) {
            tempFile.delete()
            throw e
        } finally {
            connection.disconnect()
            activeConnection = null
        }
    }

    fun isDownloadCancelled(): Boolean = cancelled.get()

    fun cancelDownload() {
        cancelled.set(true)
        activeConnection?.disconnect()
    }

    internal fun verifyApk(file: File, release: UpdateRelease) {
        val pm = context.packageManager
        @Suppress("DEPRECATION")
        val archiveFlags = if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES
        val info: PackageInfo = (if (Build.VERSION.SDK_INT >= 33) pm.getPackageArchiveInfo(file.absolutePath, PackageManager.PackageInfoFlags.of(archiveFlags.toLong()))
            else pm.getPackageArchiveInfo(file.absolutePath, archiveFlags))
            ?: throw SecurityException("Android could not inspect the downloaded APK.")
        require(info.packageName == UpdatePolicy.APP_ID && info.packageName == context.packageName) { "The APK belongs to a different application." }
        require(info.longVersionCodeCompat() == release.versionCode && info.versionName == release.versionName) { "APK version does not match the published release metadata." }
        require(UpdatePolicy.isNewer(info.longVersionCodeCompat(), installed().first)) { "This update is not newer than the installed version. Downgrades are blocked." }
        release.minimumSupportedVersionCode?.let { require(installed().first >= it) { "This update requires a newer installed version." } }
        @Suppress("DEPRECATION")
        val certs = if (Build.VERSION.SDK_INT >= 28) info.signingInfo?.apkContentsSigners else info.signatures
        require(!certs.isNullOrEmpty()) { "The APK has no verifiable signing certificate." }
        val observed = certs.map { MessageDigest.getInstance("SHA-256").digest(it.toByteArray()).joinToString("") { byte -> "%02X".format(byte) } }
        require(observed.size == 1 && UpdatePolicy.certificateMatches(observed.single())) { "The APK signing certificate does not match the permanent Sheesh's Phone release certificate." }
    }

    fun installerIntent(file: File): android.content.Intent {
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.updateprovider", file)
        return android.content.Intent(android.content.Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "application/vnd.android.package-archive")
            addFlags(android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION or android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
            clipData = android.content.ClipData.newUri(context.contentResolver, "Sheesh's Phone update", uri)
        }
    }

    private fun cleanup(dir: File) {
        dir.listFiles()?.filter { it.name.endsWith(".part") || (it.name.endsWith(".apk") && it.name != UpdatePreferences(context).readyFileName) }?.forEach { it.delete() }
    }

    private fun sha256(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        file.inputStream().buffered().use { input ->
            val bytes = ByteArray(64 * 1024)
            while (true) { val n = input.read(bytes); if (n < 0) break; digest.update(bytes, 0, n) }
        }
        return digest.digest().joinToString("") { "%02x".format(it) }
    }
}

@Suppress("DEPRECATION")
private fun PackageInfo.longVersionCodeCompat(): Long = if (Build.VERSION.SDK_INT >= 28) longVersionCode else versionCode.toLong()
