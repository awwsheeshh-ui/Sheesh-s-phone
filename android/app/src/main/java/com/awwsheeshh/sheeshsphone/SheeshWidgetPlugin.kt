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
import org.json.JSONArray

/**
 * Bridge between the Widget Gallery web app and the real Android launcher widgets:
 * pushes instance snapshots, asks the launcher to pin a widget, reports which instances are
 * actually placed, and hands back taps made on the widgets (to-do / habit check-offs).
 */
@CapacitorPlugin(name = "SheeshWidgets")
class SheeshWidgetPlugin : Plugin() {

    @PluginMethod
    fun syncInstances(call: PluginCall) {
        val payload = call.getString("payload")
        if (payload == null || !GalleryWidgetStore.saveInstances(context, payload)) { call.reject("Invalid widget payload"); return }
        GalleryWidgetProvider.refreshAll(context)
        call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun pinWidget(call: PluginCall) {
        val instanceId = call.getString("instanceId")
        if (instanceId.isNullOrEmpty() || GalleryWidgetStore.instance(context, instanceId) == null) { call.reject("Unknown widget instance"); return }
        val manager = AppWidgetManager.getInstance(context)
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || !manager.isRequestPinAppWidgetSupported) {
            GalleryWidgetStore.addPending(context, instanceId)   // the picker flow binds it when the user adds the widget by hand
            call.resolve(JSObject().put("requested", false).put("supported", false))
            return
        }
        val provider = ComponentName(context, when (call.getString("size")) {
            "small" -> GalleryWidgetSmall::class.java
            "large" -> GalleryWidgetLarge::class.java
            else -> GalleryWidgetMedium::class.java
        })
        GalleryWidgetStore.addPending(context, instanceId)
        val callback = PendingIntent.getBroadcast(
            context, instanceId.hashCode(),
            Intent(context, WidgetPinReceiver::class.java).putExtra(WidgetPinReceiver.EXTRA_ITEM, instanceId),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
        )
        val requested = try { manager.requestPinAppWidget(provider, null, callback) } catch (_: Exception) { false }
        call.resolve(JSObject().put("requested", requested).put("supported", true))
    }

    @PluginMethod
    fun getBindings(call: PluginCall) {
        val ids = GalleryWidgetProvider.placedIds(context).map { it.first.toString() }.toSet()
        val live = org.json.JSONObject()
        val binds = GalleryWidgetStore.binds(context)
        binds.keys().forEach { k -> if (k in ids) live.put(k, binds.getString(k)) }
        call.resolve(JSObject().put("bindings", live).put("count", live.length()))
    }

    @PluginMethod
    fun drainActions(call: PluginCall) {
        val arr: JSONArray = GalleryWidgetStore.drain(context)
        call.resolve(JSObject().put("actions", arr))
    }

    @PluginMethod
    fun refresh(call: PluginCall) {
        GalleryWidgetProvider.refreshAll(context)
        call.resolve(JSObject().put("ok", true))
    }
}
