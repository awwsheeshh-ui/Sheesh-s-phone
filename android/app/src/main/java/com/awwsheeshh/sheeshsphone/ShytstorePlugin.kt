package com.awwsheeshh.sheeshsphone

import android.app.PendingIntent
import android.content.Intent
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.Executors

/** Downloads only catalog-listed HTTPS APKs, verifies their digest and package identity,
 * then hands installation to Android's own package installer. Android confirmation remains mandatory. */
@CapacitorPlugin(name = "Shytstore")
class ShytstorePlugin : Plugin() {
    private val executor = Executors.newSingleThreadExecutor()
    private val maxApkBytes = 250L * 1024L * 1024L

    @PluginMethod
    fun refreshCatalog(call: PluginCall) {
        executor.execute {
            var connection: HttpURLConnection? = null
            try {
                val catalogUrl = URL("https://raw.githubusercontent.com/awwsheeshh-ui/Sheesh-s-phone/main/store/manifest.json")
                if (catalogUrl.protocol != "https" || catalogUrl.host != "raw.githubusercontent.com") {
                    throw SecurityException("Shytstore catalog must come from the configured GitHub repository.")
                }
                connection = (catalogUrl.openConnection() as HttpURLConnection).apply {
                    instanceFollowRedirects = false
                    connectTimeout = 15_000
                    readTimeout = 20_000
                    setRequestProperty("Accept", "application/json")
                    setRequestProperty("Cache-Control", "no-cache")
                    setRequestProperty("User-Agent", "Shytstore/1.0")
                }
                if (connection!!.responseCode != 200) throw IllegalStateException("Could not refresh Shytstore catalog (HTTP ${connection!!.responseCode}).")
                val body = connection!!.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
                if (body.toByteArray(Charsets.UTF_8).size > 1_048_576) throw SecurityException("Shytstore catalog exceeds the allowed size.")
                val manifest = JSONObject(body)
                if (manifest.optInt("schemaVersion", -1) != 1 || manifest.optJSONArray("apps") == null) {
                    throw SecurityException("Shytstore catalog format is invalid.")
                }
                activity.runOnUiThread { call.resolve(JSObject().put("manifest", manifest)) }
            } catch (e: Exception) {
                activity.runOnUiThread { call.reject(e.message ?: "Could not refresh Shytstore.") }
            } finally { connection?.disconnect() }
        }
    }

    @PluginMethod
    fun getInstalledState(call: PluginCall) {
        val packageName = call.getString("packageName")?.trim().orEmpty()
        if (!packageName.matches(Regex("^[A-Za-z][A-Za-z0-9_]*(\\.[A-Za-z][A-Za-z0-9_]*)+$"))) {
            call.reject("A valid Android package name is required."); return
        }
        // Hashing an installed APK is not free, so the caller asks for it explicitly
        // and only when the version numbers are equal. That is the case where a
        // rebuilt app (same version, new bytes) used to look "up to date" forever.
        val wantsHash = call.getBoolean("sha256") == true
        executor.execute {
            try {
                @Suppress("DEPRECATION")
                val info = context.packageManager.getPackageInfo(packageName, 0)
                val payload = JSObject()
                    .put("installed", true)
                    .put("versionCode", if (Build.VERSION.SDK_INT >= 28) info.longVersionCode else info.versionCode.toLong())
                    .put("versionName", info.versionName ?: "")
                if (wantsHash) {
                    val source = info.applicationInfo?.sourceDir
                    payload.put("sha256", if (source.isNullOrEmpty()) "" else sha256(File(source)))
                }
                activity.runOnUiThread { call.resolve(payload) }
            } catch (_: PackageManager.NameNotFoundException) {
                activity.runOnUiThread { call.resolve(JSObject().put("installed", false).put("versionCode", 0L).put("sha256", "")) }
            } catch (e: Exception) {
                activity.runOnUiThread { call.reject("Could not check installed app: ${e.message}") }
            }
        }
    }

    @PluginMethod
    fun installApk(call: PluginCall) {
        val apkUrl = call.getString("url")?.trim().orEmpty()
        val expectedSha = call.getString("sha256")?.trim()?.lowercase().orEmpty()
        val expectedPackage = call.getString("packageName")?.trim().orEmpty()
        val expectedVersion = call.data.optLong("versionCode", 0L)
        if (!apkUrl.startsWith("https://") || expectedSha.matches(Regex("^[a-f0-9]{64}$")).not() ||
            !expectedPackage.matches(Regex("^[A-Za-z][A-Za-z0-9_]*(\\.[A-Za-z][A-Za-z0-9_]*)+$")) || expectedVersion < 1L) {
            call.reject("The app listing is missing a valid HTTPS APK URL, SHA-256, package ID or version."); return
        }
        executor.execute {
            try {
                // filesDir, not cacheDir: the staged APK must survive until Android's
                // installer has finished reading it (cache can be trimmed under memory
                // pressure, which hands the installer a truncated or missing file).
                val dir = File(context.filesDir, "shytstore").apply { mkdirs() }
                val apk = File(dir, "${expectedPackage.substringAfterLast('.')}-$expectedVersion.apk")
                downloadVerified(apkUrl, apk, expectedSha)
                verifyArchive(apk, expectedPackage, expectedVersion)

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !context.packageManager.canRequestPackageInstalls()) {
                    val permissionIntent = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}"))
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    activity.runOnUiThread {
                        try {
                            context.startActivity(permissionIntent)
                            call.resolve(JSObject().put("permissionRequired", true))
                        } catch (e: Exception) { call.reject("Could not open Android install permission settings: ${e.message}") }
                    }
                    return@execute
                }

                // Stream the verified file into a PackageInstaller session. This avoids
                // the content:// hand-off entirely (URI grants and FileProvider roots
                // are a common source of "There was a problem while parsing the
                // package") and gives us Android's real install result.
                val sessionId = startInstallSession(apk, expectedPackage)
                activity.runOnUiThread {
                    call.resolve(JSObject()
                        .put("sessionStarted", true)
                        .put("sessionId", sessionId)
                        .put("packageName", expectedPackage)
                        .put("versionCode", expectedVersion))
                }
            } catch (e: Exception) {
                activity.runOnUiThread { call.reject(e.message ?: "The APK could not be verified or installed.") }
            }
        }
    }

    @PluginMethod
    fun getInstallStatus(call: PluginCall) {
        val sessionId = call.data.optInt("sessionId", -1)
        val snapshot = ShytstoreInstallState.get(sessionId)
        if (snapshot == null) {
            call.resolve(JSObject().put("sessionId", sessionId).put("status", -1)
                .put("pending", true).put("installed", false).put("failed", false).put("message", "Waiting for Android"))
            return
        }
        val pending = snapshot.status == PackageInstaller.STATUS_PENDING_USER_ACTION
        call.resolve(JSObject()
            .put("sessionId", snapshot.sessionId)
            .put("packageName", snapshot.packageName)
            .put("status", snapshot.status)
            .put("message", snapshot.message)
            .put("pending", pending)
            .put("installed", snapshot.status == PackageInstaller.STATUS_SUCCESS)
            .put("failed", !pending && snapshot.status != PackageInstaller.STATUS_SUCCESS))
    }

    /** Verifies the downloaded bytes are a complete, matching APK before Android is asked to install it. */
    private fun verifyArchive(apk: File, expectedPackage: String, expectedVersion: Long) {
        if (!apk.isFile || apk.length() < 1024L) throw SecurityException("The downloaded APK is empty or incomplete.")
        val header = ByteArray(4)
        FileInputStream(apk).use { it.read(header) }
        if (header[0] != 0x50.toByte() || header[1] != 0x4b.toByte()) {
            throw SecurityException("The downloaded file is not an APK archive. The server response was probably not the release asset.")
        }
        // End of central directory record must be present, otherwise the ZIP is truncated.
        java.io.RandomAccessFile(apk, "r").use { file ->
            if (file.length() > 64 * 1024) file.seek(file.length() - 64 * 1024)
            val buffer = ByteArray(64 * 1024)
            val read = file.read(buffer)
            var found = false
            for (i in (read - 4) downTo 0) {
                if (buffer[i] == 0x50.toByte() && buffer[i + 1] == 0x4b.toByte() && buffer[i + 2] == 0x05.toByte() && buffer[i + 3] == 0x06.toByte()) { found = true; break }
            }
            if (!found) throw SecurityException("The downloaded APK is truncated.")
        }
        val archive = packageInfoForArchive(apk)
            ?: throw SecurityException("The downloaded file is not a valid Android APK. It may be an error page instead of the release asset.")
        if (archive.packageName != expectedPackage) throw SecurityException("APK package ID does not match the Shytstore listing.")
        val actualVersion = if (Build.VERSION.SDK_INT >= 28) archive.longVersionCode else archive.versionCode.toLong()
        if (actualVersion != expectedVersion) throw SecurityException("APK version does not match the Shytstore listing.")
    }

    private fun startInstallSession(apk: File, expectedPackage: String): Int {
        val installer = context.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
        var sessionId = -1
        try {
            sessionId = installer.createSession(params)
            installer.openSession(sessionId).use { session ->
                FileInputStream(apk).use { input ->
                    session.openWrite("base.apk", 0L, apk.length()).use { output ->
                        val buffer = ByteArray(64 * 1024)
                        var total = 0L
                        while (true) {
                            val read = input.read(buffer)
                            if (read < 0) break
                            total += read
                            if (total > maxApkBytes) throw SecurityException("APK exceeds the allowed size.")
                            output.write(buffer, 0, read)
                        }
                        session.fsync(output)
                    }
                }
                val statusIntent = Intent(context, ShytstoreInstallReceiver::class.java)
                    .putExtra(PackageInstaller.EXTRA_SESSION_ID, sessionId)
                    .putExtra("packageName", expectedPackage)
                val flags = PendingIntent.FLAG_UPDATE_CURRENT or if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
                val pending = PendingIntent.getBroadcast(context, sessionId, statusIntent, flags)
                ShytstoreInstallState.begin(sessionId, expectedPackage)
                session.commit(pending.intentSender)
            }
            return sessionId
        } catch (e: Exception) {
            if (sessionId >= 0) { try { installer.abandonSession(sessionId) } catch (_: Exception) {} }
            throw e
        }
    }

    private fun sha256(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        file.inputStream().buffered().use { input ->
            val bytes = ByteArray(64 * 1024)
            while (true) { val n = input.read(bytes); if (n < 0) break; digest.update(bytes, 0, n) }
        }
        return digest.digest().joinToString("") { "%02x".format(it) }
    }

    private fun downloadVerified(source: String, destination: File, expectedSha: String) {
        var current = URL(source)
        var connection: HttpURLConnection? = null
        try {
            repeat(6) {
                if (current.protocol != "https") throw SecurityException("Shytstore only accepts HTTPS downloads.")
                val allowedHosts = setOf("github.com", "objects.githubusercontent.com", "release-assets.githubusercontent.com", "github-releases.githubusercontent.com")
                if (current.host.lowercase() !in allowedHosts) throw SecurityException("APK downloads must come from the official GitHub release host.")
                connection = (current.openConnection() as HttpURLConnection).apply {
                    instanceFollowRedirects = false
                    connectTimeout = 20_000
                    readTimeout = 45_000
                    setRequestProperty("User-Agent", "Shytstore/1.0")
                }
                val code = connection!!.responseCode
                if (code in 300..399) {
                    val location = connection!!.getHeaderField("Location") ?: throw SecurityException("APK download redirect is invalid.")
                    connection!!.disconnect(); connection = null
                    current = URL(current, location)
                } else {
                    if (code !in 200..299) throw IllegalStateException("APK download failed (HTTP $code).")
                    val length = connection!!.contentLengthLong
                    if (length > maxApkBytes) throw SecurityException("APK exceeds the allowed download size.")
                    val digest = MessageDigest.getInstance("SHA-256")
                    var total = 0L
                    connection!!.inputStream.use { input ->
                        FileOutputStream(destination).use { output ->
                            val buffer = ByteArray(32 * 1024)
                            while (true) {
                                val count = input.read(buffer)
                                if (count < 0) break
                                total += count
                                if (total > maxApkBytes) throw SecurityException("APK exceeds the allowed download size.")
                                digest.update(buffer, 0, count)
                                output.write(buffer, 0, count)
                            }
                        }
                    }
                    val actual = digest.digest().joinToString("") { "%02x".format(it.toInt() and 0xff) }
                    if (!actual.equals(expectedSha, ignoreCase = true)) {
                        destination.delete()
                        throw SecurityException("APK SHA-256 verification failed. The file was rejected.")
                    }
                    return
                }
            }
            throw IllegalStateException("Too many APK download redirects.")
        } finally { connection?.disconnect() }
    }

    @Suppress("DEPRECATION")
    private fun packageInfoForArchive(file: File) =
        context.packageManager.getPackageArchiveInfo(file.absolutePath, 0)
}
