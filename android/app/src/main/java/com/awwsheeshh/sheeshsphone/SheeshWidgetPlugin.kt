package com.awwsheeshh.sheeshsphone

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.os.Build
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * Bridges the WebView's home-widget designs to the real Android home screen:
 * stores the To-Do snapshot the AppWidget renders, asks the launcher to pin the
 * widget, and refreshes it on demand.
 */
@CapacitorPlugin(name = "SheeshWidgets")
class SheeshWidgetPlugin : Plugin() {

    @PluginMethod
    fun saveState(call: PluginCall) {
        val data = call.getString("data")
        if (data == null) {
            call.reject("Missing widget data")
            return
        }
        context.getSharedPreferences(TodoWidgetProvider.PREFS, Context.MODE_PRIVATE)
            .edit()
            .putString(TodoWidgetProvider.KEY_TODO, data)
            .apply()
        TodoWidgetProvider.refreshAll(context)
        call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun pin(call: PluginCall) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            call.resolve(JSObject().put("requested", false).put("supported", false))
            return
        }
        val manager = AppWidgetManager.getInstance(context)
        if (!manager.isRequestPinAppWidgetSupported) {
            // Older launchers still expose the widget through their widget picker.
            call.resolve(JSObject().put("requested", false).put("supported", false))
            return
        }
        val provider = ComponentName(context, TodoWidgetProvider::class.java)
        val requested = try {
            manager.requestPinAppWidget(provider, null, null)
        } catch (_: Exception) {
            false
        }
        call.resolve(JSObject().put("requested", requested).put("supported", true))
    }

    @PluginMethod
    fun refresh(call: PluginCall) {
        TodoWidgetProvider.refreshAll(context)
        call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun isPresent(call: PluginCall) {
        val manager = AppWidgetManager.getInstance(context)
        val ids = manager.getAppWidgetIds(ComponentName(context, TodoWidgetProvider::class.java))
        call.resolve(JSObject().put("pinned", ids.isNotEmpty()).put("count", ids.size))
    }
}
