package com.awwsheeshh.sheeshsphone

import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.File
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
        try {
            @Suppress("DEPRECATION")
            val info = context.packageManager.getPackageInfo(packageName, 0)
            call.resolve(JSObject().put("installed", true).put("versionCode", if (Build.VERSION.SDK_INT >= 28) info.longVersionCode else info.versionCode.toLong()))
        } catch (_: PackageManager.NameNotFoundException) {
            call.resolve(JSObject().put("installed", false).put("versionCode", 0L))
        } catch (e: Exception) {
            call.reject("Could not check installed app: ${e.message}")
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
                val dir = File(context.cacheDir, "shytstore").apply { mkdirs() }
                val apk = File(dir, "${expectedPackage.substringAfterLast('.')}-$expectedVersion.apk")
                downloadVerified(apkUrl, apk, expectedSha)
                val archive = packageInfoForArchive(apk)
                    ?: throw SecurityException("The downloaded file is not a valid Android APK.")
                if (archive.packageName != expectedPackage) throw SecurityException("APK package ID does not match the Shytstore listing.")
                val actualVersion = if (Build.VERSION.SDK_INT >= 28) archive.longVersionCode else archive.versionCode.toLong()
                if (actualVersion != expectedVersion) throw SecurityException("APK version does not match the Shytstore listing.")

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

                val uri = FileProvider.getUriForFile(context, "${context.packageName}.shytstoreprovider", apk)
                val intent = Intent(Intent.ACTION_VIEW)
                    .setDataAndType(uri, "application/vnd.android.package-archive")
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
                activity.runOnUiThread {
                    try {
                        context.startActivity(intent)
                        call.resolve(JSObject().put("installerLaunched", true).put("packageName", expectedPackage).put("versionCode", expectedVersion))
                    } catch (e: Exception) { call.reject("Android could not open the package installer: ${e.message}") }
                }
            } catch (e: Exception) {
                activity.runOnUiThread { call.reject(e.message ?: "The APK could not be verified or installed.") }
            }
        }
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
