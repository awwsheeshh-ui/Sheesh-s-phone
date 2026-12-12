package com.awwsheeshh.sheeshsphone

import android.appwidget.AppWidgetManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Receives the "widget was placed" callback from `requestPinAppWidget`. The launcher
 * adds the new widget id to the intent, which lets us bind that exact widget to the
 * design the user pinned in Widget Pro — so two widgets can show two designs, and
 * two countdowns can sit side by side.
 */
class WidgetPinReceiver : BroadcastReceiver() {

    companion object {
        const val EXTRA_TYPE = "sheeshWidgetType"
        const val EXTRA_ITEM = "sheeshWidgetItem"
    }

    override fun onReceive(context: Context, intent: Intent) {
        val widgetId = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
        if (widgetId == AppWidgetManager.INVALID_APPWIDGET_ID) return
        val itemId = intent.getStringExtra(EXTRA_ITEM) ?: return
        if (itemId.isEmpty()) return
        if (intent.getStringExtra(EXTRA_TYPE) == "countdown") {
            CountdownWidgetProvider.bind(context, widgetId, itemId)
            CountdownWidgetProvider.refresh(context, widgetId)
        } else {
            TodoWidgetProvider.bind(context, widgetId, itemId)
            TodoWidgetProvider.refresh(context, widgetId)
        }
    }
}
