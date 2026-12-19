package com.awwsheeshh.musicv2

import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import android.view.View
import androidx.activity.OnBackPressedCallback
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(MusicLibraryPlugin::class.java)
        super.onCreate(savedInstanceState)
        bridge?.webView?.settings?.mediaPlaybackRequiresUserGesture = false

        // One explicit, version-independent window-inset policy (edge-to-edge is enforced on Android 15, and the
        // old adjustResize behaviour is not reliable with it). The WebView is padded by the system bars and by the
        // keyboard, so the web layer always gets a viewport that matches the visible area: the bottom navigation can
        // never end up floating after the keyboard closes and never sits under the system navigation bar.
        WindowCompat.setDecorFitsSystemWindows(window, false)
        window.decorView.setBackgroundColor(Color.parseColor("#0F0E14"))
        val content = findViewById<View>(android.R.id.content)
        ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            view.setPadding(bars.left, bars.top, bars.right, maxOf(bars.bottom, ime.bottom))
            WindowInsetsCompat.CONSUMED
        }
        WindowCompat.getInsetsController(window, window.decorView)?.apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = false
        }

        // Without @capacitor/app nothing intercepted the system back gesture, so
        // Android finished the activity while a sheet was open. Ask the web layer
        // first (dialog → sheet → player → page → library) and only leave when it is done.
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

    // Receives the system "Allow Music Pro to delete these files?" confirmation (MediaStore delete request).
    @Deprecated("Required for the MediaStore delete confirmation result")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        val plugin = bridge?.getPlugin("MusicLibrary")?.instance as? MusicLibraryPlugin
        if (plugin != null && plugin.onDeleteResult(requestCode, resultCode)) return
        @Suppress("DEPRECATION")
        super.onActivityResult(requestCode, resultCode, data)
    }
}
