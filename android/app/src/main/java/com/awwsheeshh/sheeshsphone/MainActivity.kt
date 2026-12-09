package com.awwsheeshh.sheeshsphone

import android.os.Bundle
import android.webkit.JavascriptInterface
import com.awwsheeshh.sheeshsphone.backup.SheeshBackupPlugin
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(SheeshStoragePlugin::class.java)
        registerPlugin(SheeshMediaPlugin::class.java)
        registerPlugin(ToolboxPlugin::class.java)
        registerPlugin(SheeshNativePlugin::class.java)
        registerPlugin(RumiPlugin::class.java)
        registerPlugin(RefocusPlugin::class.java)
        registerPlugin(RumiDailyPlugin::class.java)
        registerPlugin(RumiCompanionPlugin::class.java)
        registerPlugin(UpdatePlugin::class.java)
        registerPlugin(SheeshBackupPlugin::class.java)
        // Rumi's on-device LiteRT-LM runtime. Registered last so a failure to
        // load the AI module can never stop the rest of the app's plugins.
        runCatching { registerPlugin(RumiAiPlugin::class.java) }
        runCatching { registerPlugin(com.awwsheeshh.sheeshsphone.rumi2.Rumi2Plugin::class.java) }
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
        dispatchRumiReminderIntent(intent)
        dispatchRumiHomeShortcut(intent)
        dispatchAppRouteIntent(intent)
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
        dispatchRumiReminderIntent(intent)
        dispatchRumiHomeShortcut(intent)
        dispatchAppRouteIntent(intent)
        if (intent.getBooleanExtra("open_updates", false)) {
            bridge?.webView?.post {
                bridge?.webView?.evaluateJavascript("window.dispatchEvent(new Event('sheesh-update-open'))", null)
            }
        }
    }

    /**
     * Home-screen shortcut entry point. It only tells the web layer to open
     * Rumi's Home on a page — it never starts a service, so the single floating
     * companion stays exactly as it is.
     *
     * The page may still be loading on a cold start, so the route is retried
     * until the web layer reports that it is ready (bounded, at most ~12 s).
     */
    private fun dispatchRumiHomeShortcut(intent: android.content.Intent?) {
        if (intent?.getBooleanExtra(RumiShortcut.EXTRA_OPEN_RUMI_HOME, false) != true) return
        val page = intent.getStringExtra(RumiShortcut.EXTRA_RUMI_HOME_PAGE)
            ?.takeIf { it in RumiShortcut.PAGES } ?: RumiShortcut.PAGE_HOME
        val webView = bridge?.webView ?: return
        val quoted = org.json.JSONObject.quote(page)
        val route = "(function(){var p=$quoted;window.__pendingRumiHomePage=p;" +
            "window.dispatchEvent(new CustomEvent('rumi:open-home',{detail:{page:p}}))})()"
        val ready = "(function(){return !!(window.ShytphoneOpenApp&&window.RumiHome)})()"
        val attempt = object : Runnable {
            private var tries = 0
            override fun run() {
                if (!intent.getBooleanExtra(RumiShortcut.EXTRA_OPEN_RUMI_HOME, false)) return
                webView.evaluateJavascript(ready) { result ->
                    if (result == "true") {
                        webView.evaluateJavascript(route, null)
                        intent.removeExtra(RumiShortcut.EXTRA_OPEN_RUMI_HOME)
                    } else if (tries++ < 24) {
                        webView.postDelayed(this, 500L)
                    }
                }
            }
        }
        webView.postDelayed(attempt, 600L)
    }


    /** Open a launcher app (and optional subpage) from the system-wide Orbi panel. */
    private fun dispatchAppRouteIntent(intent: android.content.Intent?) {
        val sourceIntent = intent ?: return
        val legacyNote = sourceIntent.getBooleanExtra("open_sheesh_notes", false)
        val route = sourceIntent.getStringExtra("open_app_route")?.takeIf { it.isNotBlank() }
            ?: if (legacyNote) "notes" else return
        val section = sourceIntent.getStringExtra("open_app_section").orEmpty()
        val webView = bridge?.webView ?: return
        val quotedRoute = org.json.JSONObject.quote(route)
        val quotedSection = org.json.JSONObject.quote(section)
        val ready = "(function(){return typeof window.ShytphoneOpenAppRoute==='function'})()"
        val open = "window.ShytphoneOpenAppRoute($quotedRoute,$quotedSection)"
        val attempt = object : Runnable {
            private var tries = 0
            override fun run() {
                val pending = sourceIntent.hasExtra("open_app_route") || sourceIntent.getBooleanExtra("open_sheesh_notes", false)
                if (!pending) return
                webView.evaluateJavascript(ready) { result ->
                    if (result == "true") {
                        webView.evaluateJavascript(open, null)
                        sourceIntent.removeExtra("open_app_route")
                        sourceIntent.removeExtra("open_app_section")
                        sourceIntent.removeExtra("open_sheesh_notes")
                    } else if (tries++ < 24) {
                        webView.postDelayed(this, 500L)
                    }
                }
            }
        }
        webView.postDelayed(attempt, 600L)
    }

    private fun dispatchRumiReminderIntent(intent: android.content.Intent?) {
        if (intent?.getBooleanExtra("open_rumi_daily", false) != true) return
        val route = intent.getStringExtra("rumi_route") ?: "rumi-daily"
        val quoted = org.json.JSONObject.quote(route)
        val script = "window.__pendingRumiRoute=$quoted;window.dispatchEvent(new CustomEvent('rumi:open-daily',{detail:{route:$quoted}}))"
        bridge?.webView?.postDelayed({
            bridge?.webView?.evaluateJavascript(script, null)
            intent.removeExtra("open_rumi_daily")
        }, 1500L)
    }

    private class NativeSyncBridge(private val db: SheeshDatabaseHelper) {
        @JavascriptInterface
        fun getAllKvJson(scope: String): String {
            return db.getAllKvJson(scope)
        }
    }
}
