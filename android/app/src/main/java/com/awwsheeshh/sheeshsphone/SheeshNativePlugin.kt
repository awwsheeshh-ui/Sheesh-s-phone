package com.awwsheeshh.sheeshsphone

import androidx.core.view.WindowCompat
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

@CapacitorPlugin(name = "SheeshNative")
class SheeshNativePlugin : Plugin() {

    @PluginMethod
    fun setSystemBarsTheme(call: PluginCall) {
        val light = call.getBoolean("light", false) ?: false
        activity.runOnUiThread {
            val window = activity.window
            val controller = WindowCompat.getInsetsController(window, window.decorView)
            controller.isAppearanceLightStatusBars = light
            controller.isAppearanceLightNavigationBars = light
        }
        call.resolve(JSObject().put("ok", true))
    }
}
