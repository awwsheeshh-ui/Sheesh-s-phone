package com.awwsheeshh.shytstorepro

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.appcompat.app.AppCompatActivity
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

class MainActivity : AppCompatActivity() {
    private lateinit var web: WebView
    private val installReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
            val message = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: ""
            val pkg = intent.getStringExtra(PackageInstaller.EXTRA_PACKAGE_NAME) ?: ""
            val json = JSONObject().put("status", status).put("message", message).put("packageName", pkg)
            if (::web.isInitialized) web.evaluateJavascript("window.onNativeInstallResult && window.onNativeInstallResult(${JSONObject.quote(json.toString())})", null)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        web = WebView(this)
        setContentView(web)
        with(web.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = true
            allowContentAccess = false
            mediaPlaybackRequiresUserGesture = true
        }
        web.webChromeClient = WebChromeClient()
        web.webViewClient = WebViewClient()
        web.addJavascriptInterface(StoreBridge(this), "ShytStoreNative")
        web.loadUrl("file:///android_asset/index.html")
        if (android.os.Build.VERSION.SDK_INT >= 33) {
            registerReceiver(installReceiver, IntentFilter(ACTION_INSTALL_RESULT), Context.RECEIVER_NOT_EXPORTED)
        } else {
            @Suppress("DEPRECATION")
            registerReceiver(installReceiver, IntentFilter(ACTION_INSTALL_RESULT))
        }
    }

    override fun onDestroy() {
        try { unregisterReceiver(installReceiver) } catch (_: Exception) {}
        if (::web.isInitialized) { web.removeJavascriptInterface("ShytStoreNative"); web.destroy() }
        super.onDestroy()
    }

    override fun onBackPressed() {
        if (::web.isInitialized && web.canGoBack()) web.goBack() else super.onBackPressed()
    }

    private class StoreBridge(private val activity: MainActivity) {
        @JavascriptInterface fun loadCatalog(): String = try {
            val connection = URL(CATALOG_URL).openConnection() as HttpURLConnection
            connection.connectTimeout = 12000
            connection.readTimeout = 18000
            connection.setRequestProperty("Accept", "application/json")
            try { connection.inputStream.bufferedReader().use { it.readText() } } finally { connection.disconnect() }
        } catch (e: Exception) {
            JSONObject().put("error", e.message ?: "Unable to load catalog").toString()
        }

        @JavascriptInterface fun canInstallUnknownApps(): Boolean =
            android.os.Build.VERSION.SDK_INT < 26 || activity.packageManager.canRequestPackageInstalls()

        @JavascriptInterface fun openInstallPermission() {
            if (android.os.Build.VERSION.SDK_INT >= 26) {
                val intent = Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${activity.packageName}"))
                activity.startActivity(intent)
            }
        }

        @JavascriptInterface fun installedVersion(packageName: String): Long = try {
            val info = activity.packageManager.getPackageInfo(packageName, 0)
            if (android.os.Build.VERSION.SDK_INT >= 28) info.longVersionCode else info.versionCode.toLong()
        } catch (_: Exception) { 0L }

        @JavascriptInterface fun installApk(apkUrl: String, expectedSha256: String, expectedPackage: String, expectedVersionCode: String) {
            activity.runOnUiThread { activity.web.evaluateJavascript("window.setInstallState && window.setInstallState('Downloading…')", null) }
            Thread {
                var sessionId = -1
                var file: File? = null
                try {
                    require(apkUrl.startsWith(RELEASE_PREFIX)) { "APK host is not trusted" }
                    require(expectedSha256.matches(Regex("[a-fA-F0-9]{64}"))) { "Invalid SHA-256" }
                    val connection = URL(apkUrl).openConnection() as HttpURLConnection
                    connection.connectTimeout = 15000
                    connection.readTimeout = 30000
                    connection.instanceFollowRedirects = true
                    connection.connect()
                    require(connection.responseCode in 200..299) { "Download failed: HTTP ${connection.responseCode}" }
                    file = File(activity.cacheDir, "shytstore-pro-${System.currentTimeMillis()}.apk")
                    connection.inputStream.use { input -> file!!.outputStream().use { output ->
                        val buffer = ByteArray(64 * 1024)
                        var total = 0L
                        while (true) {
                            val n = input.read(buffer)
                            if (n < 0) break
                            total += n
                            require(total <= 300L * 1024L * 1024L) { "APK exceeds 300 MB limit" }
                            output.write(buffer, 0, n)
                        }
                    } }
                    connection.disconnect()
                    val digestEngine = MessageDigest.getInstance("SHA-256")
                    file!!.inputStream().use { input ->
                        val buffer = ByteArray(64 * 1024)
                        while (true) { val n = input.read(buffer); if (n < 0) break; digestEngine.update(buffer, 0, n) }
                    }
                    val digest = digestEngine.digest().joinToString("") { "%02x".format(it) }
                    require(digest.equals(expectedSha256, true)) { "SHA-256 verification failed" }
                    @Suppress("DEPRECATION")
                    val archive = activity.packageManager.getPackageArchiveInfo(file!!.absolutePath, 0)
                        ?: throw IllegalArgumentException("Downloaded file is not a valid APK")
                    require(archive.packageName == expectedPackage) { "Package ID mismatch" }
                    val version = if (android.os.Build.VERSION.SDK_INT >= 28) archive.longVersionCode else archive.versionCode.toLong()
                    require(version == expectedVersionCode.toLong()) { "APK version mismatch" }
                    require(android.os.Build.VERSION.SDK_INT < 26 || activity.packageManager.canRequestPackageInstalls()) { "Allow installs from ShytStore Pro in Android Settings first" }
                    val installer = activity.packageManager.packageInstaller
                    val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
                    params.setAppPackageName(expectedPackage)
                    sessionId = installer.createSession(params)
                    installer.openSession(sessionId).use { session ->
                        file!!.inputStream().use { input ->
                            session.openWrite("base.apk", 0, file!!.length()).use { output ->
                                input.copyTo(output)
                                session.fsync(output)
                            }
                        }
                        val callback = Intent(activity, InstallStatusReceiver::class.java).setAction(ACTION_INSTALL_RESULT)
                        val pending = android.app.PendingIntent.getBroadcast(activity, sessionId, callback,
                            android.app.PendingIntent.FLAG_UPDATE_CURRENT or android.app.PendingIntent.FLAG_MUTABLE)
                        session.commit(pending.intentSender)
                    }
                    file!!.delete()
                    activity.runOnUiThread { activity.web.evaluateJavascript("window.setInstallState && window.setInstallState('Waiting for Android confirmation…')", null) }
                } catch (e: Exception) {
                    if (sessionId >= 0) try { activity.packageManager.packageInstaller.abandonSession(sessionId) } catch (_: Exception) {}
                    file?.delete()
                    activity.runOnUiThread {
                        val message = JSONObject.quote("Install failed: " + (e.message ?: "Unknown error"))
                        activity.web.evaluateJavascript("window.setInstallState && window.setInstallState($message)", null)
                    }
                }
            }.start()
        }
    }

    companion object {
        const val ACTION_INSTALL_RESULT = "com.awwsheeshh.shytstorepro.INSTALL_RESULT"
        private const val CATALOG_URL = "https://raw.githubusercontent.com/awwsheeshh-ui/Sheesh-s-phone/main/store/manifest.json"
        private const val RELEASE_PREFIX = "https://github.com/awwsheeshh-ui/Sheesh-s-phone/releases/download/"
    }
}
