package com.awwsheeshh.sheeshsphone

import android.os.Bundle
import android.webkit.JavascriptInterface
import com.awwsheeshh.sheeshsphone.backup.SheeshBackupPlugin
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(SheeshStoragePlugin::class.java)
        registerPlugin(SheeshMediaPlugin::class.java)
        registerPlugin(SheeshNativePlugin::class.java)
        registerPlugin(RumiPlugin::class.java)
        registerPlugin(UpdatePlugin::class.java)
        registerPlugin(SheeshBackupPlugin::class.java)
        super.onCreate(savedInstanceState)
        RumiPreferences.clearActiveHomeAccount(this)

        val webView = bridge?.webView ?: return
        webView.settings.mediaPlaybackRequiresUserGesture = false
        webView.settings.allowFileAccess = true
        val db = SheeshDatabaseHelper.getInstance(this)
        webView.addJavascriptInterface(NativeSyncBridge(db), "__SheeshNativeSync")
        if (intent?.getBooleanExtra("open_updates", false) == true) {
            webView.postDelayed({ webView.evaluateJavascript("window.dispatchEvent(new Event('sheesh-update-open'))", null); intent.removeExtra("open_updates") }, 1500)
        }
    }

    override fun onResume() {
        super.onResume()
        val state = UpdatePreferences(this)
        val pendingVersion = state.pendingInstallVersion
        if (pendingVersion > 0L) {
            val info = runCatching { packageManager.getPackageInfo(packageName, 0) }.getOrNull()
            @Suppress("DEPRECATION")
            val legacyCode = info?.versionCode?.toLong() ?: 0L
            val installedCode = if (android.os.Build.VERSION.SDK_INT >= 28) info?.longVersionCode ?: 0L else legacyCode
            if (installedCode >= pendingVersion) {
                state.installedCelebrationVersionName = info?.versionName ?: "new version"
                if (state.rumiAnnouncementsEnabled && RumiPrefs.isEnabled(this) && android.provider.Settings.canDrawOverlays(this)) {
                    UpdateNotifications.announceRumi(this, RumiFloatingService.ACTION_UPDATE_INSTALLED, "We did it! Sheesh's Phone is all upgraded. Thanks for keeping me up to date! 🎉", "installed:$pendingVersion")
                }
            }
            state.pendingInstallVersion = 0L
            state.updateInProgress = false
        }
    }

    override fun onNewIntent(intent: android.content.Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        if (intent.getBooleanExtra("open_updates", false)) {
            bridge?.webView?.post {
                bridge?.webView?.evaluateJavascript("window.dispatchEvent(new Event('sheesh-update-open'))", null)
            }
        }
    }

    private class NativeSyncBridge(private val db: SheeshDatabaseHelper) {
        @JavascriptInterface
        fun getAllKvJson(scope: String): String {
            return db.getAllKvJson(scope)
        }
    }
}
