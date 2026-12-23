package com.awwsheeshh.sheeshsphone

import androidx.core.view.WindowCompat
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

@CapacitorPlugin(name = "SheeshNative")
class SheeshNativePlugin : Plugin() {

    /** Called only from a user-initiated Paste button, never in the background. */
    @PluginMethod
    fun readClipboardForPaste(call: PluginCall) {
        val manager = context.getSystemService(android.content.Context.CLIPBOARD_SERVICE) as android.content.ClipboardManager
        val clip = try { manager.primaryClip } catch (_: SecurityException) { null }
        if (clip == null || clip.itemCount == 0) { call.reject("Clipboard is empty or unavailable"); return }
        val item = clip.getItemAt(0)
        val uri = item.uri
        if (uri != null && uri.scheme == "content") {
            Thread {
                try {
                    val resolver = context.contentResolver
                    val mime = resolver.getType(uri)?.lowercase() ?: ""
                    if (mime !in setOf("image/png", "image/jpeg", "image/webp", "image/gif")) {
                        call.reject("Clipboard image format is not supported"); return@Thread
                    }
                    val limit = 8 * 1024 * 1024
                    val bytes = resolver.openInputStream(uri)?.use { input ->
                        val output = java.io.ByteArrayOutputStream()
                        val buffer = ByteArray(8192)
                        var total = 0
                        while (true) {
                            val count = input.read(buffer)
                            if (count < 0) break
                            total += count
                            if (total > limit) throw IllegalArgumentException("Clipboard image is too large")
                            output.write(buffer, 0, count)
                        }
                        output.toByteArray()
                    } ?: throw IllegalArgumentException("Clipboard image is unavailable")
                    val data = android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP)
                    call.resolve(JSObject().put("type", mime).put("value", "data:$mime;base64,$data"))
                } catch (_: Exception) { call.reject("Could not read clipboard image") }
            }.start()
            return
        }
        val text = item.text?.toString()
        if (text == null) { call.reject("Clipboard does not contain text or a supported image"); return }
        if (text.length > 1_000_000) { call.reject("Clipboard text is too large"); return }
        call.resolve(JSObject().put("type", "text/plain").put("value", text))
    }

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
