package com.awwsheeshh.musicv2

import android.os.Bundle
import androidx.activity.OnBackPressedCallback
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(MusicLibraryPlugin::class.java)
        super.onCreate(savedInstanceState)
        bridge?.webView?.settings?.mediaPlaybackRequiresUserGesture = false

        // Without @capacitor/app nothing intercepted the system back gesture, so
        // Android finished the activity while a sheet was open. Ask the web layer
        // first (sheet → player → page → library) and only leave when it is done.
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                val web = bridge?.webView
                if (web == null) {
                    finish()
                    return
                }
                web.evaluateJavascript(
                    "(function(){try{return !!(window.SheeshNavigateBack&&window.SheeshNavigateBack())}catch(e){return false}})()"
                ) { result ->
                    if (result?.trim('"') != "true") finish()
                }
            }
        })
    }
}
