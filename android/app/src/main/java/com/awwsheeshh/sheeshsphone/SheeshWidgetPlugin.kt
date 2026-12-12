package com.awwsheeshh.sheeshsphone

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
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
        val countdown = call.getString("countdown")
        if (data == null && countdown == null) {
            call.reject("Missing widget data")
            return
        }
        val editor = context.getSharedPreferences(TodoWidgetProvider.PREFS, Context.MODE_PRIVATE).edit()
        if (data != null) editor.putString(TodoWidgetProvider.KEY_TODO, data)
        if (countdown != null) editor.putString(CountdownWidgetProvider.KEY_STATE, countdown)
        editor.apply()
        if (data != null) TodoWidgetProvider.refreshAll(context)
        if (countdown != null) CountdownWidgetProvider.refreshAll(context)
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
        val type = (call.getString("type") ?: "todo").lowercase()
        val item = call.getString("item") ?: ""
        val provider = ComponentName(
            context,
            if (type == "countdown") CountdownWidgetProvider::class.java else TodoWidgetProvider::class.java
        )
        // The success callback is what the launcher fires once the widget is on
        // the home screen, and it hands us the new widget id; the receiver uses
        // it to bind that widget to the countdown the user picked.
        val callback = PendingIntent.getBroadcast(
            context,
            // A fresh request code per pin: reusing one PendingIntent would hand the
            // second widget the first widget's design.
            nextRequestCode(type == "countdown"),
            Intent(context, WidgetPinReceiver::class.java).apply {
                putExtra(WidgetPinReceiver.EXTRA_TYPE, type)
                putExtra(WidgetPinReceiver.EXTRA_ITEM, item)
            },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val requested = try {
            manager.requestPinAppWidget(provider, null, callback)
        } catch (_: Exception) {
            false
        }
        call.resolve(JSObject().put("requested", requested).put("supported", true))
    }

    /** Type in the high bits, a rotating counter low, so every pin is its own intent. */
    private fun nextRequestCode(countdown: Boolean): Int {
        val prefs = context.getSharedPreferences(TodoWidgetProvider.PREFS, Context.MODE_PRIVATE)
        val seq = (prefs.getInt("pin_seq", 0) + 1) and 0xFFFF
        prefs.edit().putInt("pin_seq", seq).apply()
        return ((if (countdown) 2 else 1) shl 16) or seq
    }

    @PluginMethod
    fun refresh(call: PluginCall) {
        TodoWidgetProvider.refreshAll(context)
        CountdownWidgetProvider.refreshAll(context)
        call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun isPresent(call: PluginCall) {
        val manager = AppWidgetManager.getInstance(context)
        val ids = manager.getAppWidgetIds(ComponentName(context, TodoWidgetProvider::class.java))
        val countdowns = manager.getAppWidgetIds(ComponentName(context, CountdownWidgetProvider::class.java))
        call.resolve(
            JSObject()
                .put("pinned", ids.isNotEmpty())
                .put("count", ids.size)
                .put("countdown", countdowns.size)
        )
    }
}
