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
        registerPlugin(SheeshBackupPlugin::class.java)
        super.onCreate(savedInstanceState)

        val webView = bridge?.webView ?: return
        webView.settings.mediaPlaybackRequiresUserGesture = false
        webView.settings.allowFileAccess = true
        val db = SheeshDatabaseHelper.getInstance(this)
        webView.addJavascriptInterface(NativeSyncBridge(db), "__SheeshNativeSync")
    }

    private class NativeSyncBridge(private val db: SheeshDatabaseHelper) {
        @JavascriptInterface
        fun getAllKvJson(scope: String): String {
            return db.getAllKvJson(scope)
        }
    }
}
