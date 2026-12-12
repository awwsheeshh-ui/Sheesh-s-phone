package com.awwsheeshh.sheeshsphone

import android.appwidget.AppWidgetManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Receives the "widget was placed" callback from `requestPinAppWidget`. The launcher
 * adds the new widget id to the intent, which lets us bind that exact widget to the
 * countdown the user picked in Widget Pro, so several countdowns can sit side by side.
 */
class WidgetPinReceiver : BroadcastReceiver() {

    companion object {
        const val EXTRA_TYPE = "sheeshWidgetType"
        const val EXTRA_ITEM = "sheeshWidgetItem"
    }

    override fun onReceive(context: Context, intent: Intent) {
        val widgetId = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
        if (widgetId == AppWidgetManager.INVALID_APPWIDGET_ID) return
        if (intent.getStringExtra(EXTRA_TYPE) != "countdown") return
        val itemId = intent.getStringExtra(EXTRA_ITEM) ?: return
        if (itemId.isEmpty()) return
        CountdownWidgetProvider.bind(context, widgetId, itemId)
        CountdownWidgetProvider.refresh(context, widgetId)
    }
}
