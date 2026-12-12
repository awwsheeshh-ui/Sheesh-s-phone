package com.awwsheeshh.sheeshsphone

import android.appwidget.AppWidgetManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Success callback of `requestPinAppWidget`. The launcher adds the new widget id; if the widget's
 * configuration screen has not already bound it, bind it to the instance that was pinned.
 */
class WidgetPinReceiver : BroadcastReceiver() {
    companion object { const val EXTRA_ITEM = "sheeshWidgetItem" }

    override fun onReceive(context: Context, intent: Intent) {
        val widgetId = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
        if (widgetId == AppWidgetManager.INVALID_APPWIDGET_ID) return
        val instanceId = intent.getStringExtra(EXTRA_ITEM)?.takeIf { it.isNotEmpty() } ?: return
        if (GalleryWidgetStore.instanceIdFor(context, widgetId) == null && GalleryWidgetStore.instance(context, instanceId) != null) {
            GalleryWidgetStore.bind(context, widgetId, instanceId)
        }
        GalleryWidgetProvider.refresh(context, widgetId)
    }
}
