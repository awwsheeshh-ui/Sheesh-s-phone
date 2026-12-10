package com.awwsheeshh.refocus

import android.os.Bundle
import com.getcapacitor.BridgeActivity

class RefocusMainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(RefocusPlugin::class.java)
        super.onCreate(savedInstanceState)
        bridge?.webView?.settings?.mediaPlaybackRequiresUserGesture = false
    }

    override fun onBackPressed() {
        val webView = bridge?.webView
        if (webView == null) {
            super.onBackPressed()
            return
        }
        webView.evaluateJavascript("window.ShytphoneRefocus?.back?.() === true") { result ->
            if (result != "true") runOnUiThread { super.onBackPressed() }
        }
    }
}
