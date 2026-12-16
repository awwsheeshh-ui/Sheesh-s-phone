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
        registerPlugin(OrbiSecretsPlugin::class.java)
        registerPlugin(RumiPlugin::class.java)
        registerPlugin(RefocusPlugin::class.java)
        registerPlugin(RumiDailyPlugin::class.java)
        registerPlugin(RumiCompanionPlugin::class.java)
        registerPlugin(UpdatePlugin::class.java)
        registerPlugin(ShytstorePlugin::class.java)
        registerPlugin(com.awwsheeshh.sheeshsphone.nightmare.NightmarePlugin::class.java)
        registerPlugin(SheeshBackupPlugin::class.java)
        registerPlugin(SheeshWidgetPlugin::class.java)
        // Rumi's on-device LiteRT-LM runtime. Registered last so a failure to
        // load the AI module can never stop the rest of the app's plugins.
        runCatching { registerPlugin(RumiAiPlugin::class.java) }
        runCatching { registerPlugin(com.awwsheeshh.sheeshsphone.rumi2.Rumi2Plugin::class.java) }
        super.onCreate(savedInstanceState)
        // Retire the old Gemini Rumi periodic worker on upgraded installs.
        runCatching { com.awwsheeshh.sheeshsphone.rumi2.Rumi2ProactiveWorker.cancelScheduled(this) }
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
        dispatchSheeshNotesIntent(intent)
        dispatchShytLyfTodoIntent(intent)
        dispatchSharedImagesIntent(intent)
        dispatchWidgetRoute(intent)
    }

    /**
     * A tap on a Widget Gallery launcher widget asks the web app to open the matching screen.
     * The settings button also carries the widget it belongs to (so Widget Gallery opens that
     * widget's own studio) and the add button carries the action the widget asked for.
     */
    private fun dispatchWidgetRoute(intent: android.content.Intent?) {
        val route = intent?.getStringExtra("sheeshWidgetRoute")?.takeIf { it.matches(Regex("[A-Za-z0-9_-]{1,32}")) } ?: return
        val action = intent.getStringExtra("sheeshWidgetAction")?.takeIf { it.matches(Regex("[A-Za-z0-9_-]{1,32}")) }
        val edit = intent.getStringExtra("sheeshWidgetEdit")?.takeIf { it.matches(Regex("[A-Za-z0-9_-]{1,64}")) }
        intent.removeExtra("sheeshWidgetRoute")
        intent.removeExtra("sheeshWidgetAction")
        intent.removeExtra("sheeshWidgetEdit")
        val view = bridge?.webView ?: return
        view.postDelayed({
            view.evaluateJavascript("window.ShytphoneOpenApp&&window.ShytphoneOpenApp('$route')", null)
            if (edit != null) view.evaluateJavascript("window.WidgetGallery&&window.WidgetGallery.ui&&window.WidgetGallery.ui.editInstance&&window.WidgetGallery.ui.editInstance('$edit')", null)
            if (action == "new-todo") view.evaluateJavascript("window.SheeshLyfPro&&window.SheeshLyfPro.compose&&window.SheeshLyfPro.compose('todo')", null)
        }, 900)
    }

    private fun dispatchSharedImagesIntent(intent: android.content.Intent?) {
        if (intent == null) return
        val action = intent.action ?: return
        if (action != android.content.Intent.ACTION_SEND && action != android.content.Intent.ACTION_SEND_MULTIPLE) return
        val uris = mutableListOf<android.net.Uri>()
        if (action == android.content.Intent.ACTION_SEND) {
            @Suppress("DEPRECATION")
            val single = intent.getParcelableExtra<android.net.Uri>(android.content.Intent.EXTRA_STREAM)
            if (single != null) uris.add(single)
        } else {
            @Suppress("DEPRECATION")
            val multi = intent.getParcelableArrayListExtra<android.net.Uri>(android.content.Intent.EXTRA_STREAM)
            if (multi != null) uris.addAll(multi)
        }
        if (uris.isEmpty()) return
        val webView = bridge?.webView ?: return
        Thread {
            val mediaEncoded = org.json.JSONArray()
            val audioEncoded = org.json.JSONArray()
            for (uri in uris) {
                runCatching {
                    val mime = contentResolver.getType(uri) ?: "image/jpeg"
                    contentResolver.openInputStream(uri)?.use { input ->
                        val bytes = input.readBytes()
                        if (bytes.isNotEmpty() && bytes.size <= 24 * 1024 * 1024) {
                            val b64 = android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP)
                            val dataUrl = "data:$mime;base64,$b64"
                            if (mime.startsWith("audio/")) audioEncoded.put(dataUrl)
                            else mediaEncoded.put(dataUrl)
                        }
                    }
                }
            }
            if (mediaEncoded.length() > 0) {
                val js = "window.dispatchEvent(new CustomEvent('sheesh-gallery-import',{detail:{images:${mediaEncoded}}}));"
                dispatchToWebWhenReady(webView, js)
            }
            if (audioEncoded.length() > 0) {
                val js = "window.dispatchEvent(new CustomEvent('sheesh-music-import',{detail:{tracks:${audioEncoded}}}));"
                dispatchToWebWhenReady(webView, js)
            }
        }.start()
    }

    /**
     * Shared media used to be fired at a fixed 800 ms after launch, which lost
     * the payload on a cold start (the web layer was not listening yet) — the
     * share sheet looked broken. Retry until the bridge exists, bounded so a
     * broken page cannot loop forever.
     */
    private fun dispatchToWebWhenReady(webView: android.webkit.WebView, js: String) {
        val ready = "(function(){return typeof window.ShytphoneOpenApp==='function' && !!window.SheeshPlatform})()"
        val attempt = object : Runnable {
            private var tries = 0
            override fun run() {
                webView.evaluateJavascript(ready) { result ->
                    if (result == "true") {
                        webView.evaluateJavascript(js, null)
                    } else if (tries++ < 24) {
                        webView.postDelayed(this, 500L)
                    }
                }
            }
        }
        webView.postDelayed(attempt, 400L)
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
        dispatchWidgetRoute(intent)
        setIntent(intent)
        dispatchSharedImagesIntent(intent)
        dispatchRumiReminderIntent(intent)
        dispatchRumiHomeShortcut(intent)
        dispatchSheeshNotesIntent(intent)
        dispatchShytLyfTodoIntent(intent)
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


    /** Open the Notes app when launched from Shytphone's Orbi Note action. */
    private fun dispatchSheeshNotesIntent(intent: android.content.Intent?) {
        if (intent?.getBooleanExtra("open_sheesh_notes", false) != true) return
        val webView = bridge?.webView ?: return
        val ready = "(function(){return typeof window.ShytphoneOpenApp==='function'})()"
        val open = "window.ShytphoneOpenApp('notes')"
        val attempt = object : Runnable {
            private var tries = 0
            override fun run() {
                if (intent.getBooleanExtra("open_sheesh_notes", false).not()) return
                webView.evaluateJavascript(ready) { result ->
                    if (result == "true") {
                        webView.evaluateJavascript(open, null)
                        intent.removeExtra("open_sheesh_notes")
                    } else if (tries++ < 24) {
                        webView.postDelayed(this, 500L)
                    }
                }
            }
        }
        webView.postDelayed(attempt, 600L)
    }

    /** Open Shyt Lyf's To-do tab inside Sheesh's Phone (never launch the separate Shytphone app). */
    private fun dispatchShytLyfTodoIntent(intent: android.content.Intent?) {
        if (intent?.getBooleanExtra("open_shytlyf_todo", false) != true) return
        val webView = bridge?.webView ?: return
        val ready = "(function(){return typeof window.ShytphoneOpenApp==='function' && !!window.ShytphoneLyf})()"
        val open = "window.ShytphoneOpenApp('shytlyf');window.ShytphoneLyf.showTab('todo')"
        val attempt = object : Runnable {
            private var tries = 0
            override fun run() {
                if (intent.getBooleanExtra("open_shytlyf_todo", false).not()) return
                webView.evaluateJavascript(ready) { result ->
                    if (result == "true") {
                        webView.evaluateJavascript(open, null)
                        intent.removeExtra("open_shytlyf_todo")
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
