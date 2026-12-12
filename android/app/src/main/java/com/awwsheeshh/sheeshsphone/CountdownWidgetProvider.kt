package com.awwsheeshh.sheeshsphone

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import android.widget.RemoteViews
import org.json.JSONArray
import org.json.JSONObject

/**
 * The countdown widget that lives on the real Android home screen.
 *
 * Widget Pro owns the countdown and pushes a small snapshot
 * (`{"items":[{id,title,date,color}]}`) through `SheeshWidgetPlugin`; this
 * provider draws whichever item the widget was pinned for. Several countdowns
 * can sit side by side because each widget id keeps its own binding, written by
 * `WidgetPinReceiver` when the launcher finishes placing the widget.
 */
class CountdownWidgetProvider : AppWidgetProvider() {

    companion object {
        const val PREFS = TodoWidgetProvider.PREFS
        const val KEY_STATE = "countdown_state"
        private const val KEY_BINDS = "countdown_binds"
        private const val DEFAULT_ACCENT = "#e889b0"
        private const val FALLBACK =
            "{\"items\":[{\"id\":\"default\",\"title\":\"My countdown\",\"date\":\"2027-01-01T00:00\",\"color\":\"#e889b0\"}]}"

        private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

        private fun binds(context: Context): JSONObject = try {
            JSONObject(prefs(context).getString(KEY_BINDS, null) ?: "{}")
        } catch (_: Exception) {
            JSONObject()
        }

        private fun items(context: Context): JSONArray {
            val raw = prefs(context).getString(KEY_STATE, null)
            val root = try {
                if (raw.isNullOrBlank()) JSONObject(FALLBACK) else JSONObject(raw)
            } catch (_: Exception) {
                JSONObject(FALLBACK)
            }
            return root.optJSONArray("items") ?: JSONObject(FALLBACK).optJSONArray("items") ?: JSONArray()
        }

        /** Ties one widget to one countdown, so two widgets show two countdowns. */
        fun bind(context: Context, widgetId: Int, itemId: String) {
            val next = binds(context).put(widgetId.toString(), itemId)
            prefs(context).edit().putString(KEY_BINDS, next.toString()).apply()
        }

        fun unbind(context: Context, widgetId: Int) {
            val next = binds(context)
            next.remove(widgetId.toString())
            prefs(context).edit().putString(KEY_BINDS, next.toString()).apply()
        }

        private fun itemFor(context: Context, widgetId: Int): JSONObject {
            val list = items(context)
            val wanted = binds(context).optString(widgetId.toString(), "")
            if (wanted.isNotEmpty()) {
                for (index in 0 until list.length()) {
                    val item = list.optJSONObject(index) ?: continue
                    if (item.optString("id") == wanted) return item
                }
            }
            return list.optJSONObject(0) ?: JSONObject()
        }

        private fun accent(value: String): Int = try {
            Color.parseColor(value.ifBlank { DEFAULT_ACCENT })
        } catch (_: Exception) {
            Color.parseColor(DEFAULT_ACCENT)
        }

        fun refreshAll(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            val ids = manager.getAppWidgetIds(ComponentName(context, CountdownWidgetProvider::class.java))
            ids.forEach { id -> manager.updateAppWidget(id, render(context, id)) }
        }

        fun refresh(context: Context, widgetId: Int) {
            AppWidgetManager.getInstance(context).updateAppWidget(widgetId, render(context, widgetId))
        }

        fun render(context: Context, widgetId: Int): RemoteViews {
            val views = RemoteViews(context.packageName, R.layout.widget_countdown)
            val item = itemFor(context, widgetId)
            val remaining = CountdownMath.remaining(item.optString("date", ""))
            val title = item.optString("title", "").trim().ifBlank { context.getString(R.string.widget_countdown_title) }
            try {
                views.setTextViewText(R.id.widget_cd_title, title)
                views.setTextViewText(R.id.widget_cd_value, CountdownMath.value(remaining))
                views.setTextViewText(R.id.widget_cd_label, context.getString(CountdownMath.caption(remaining)))
                views.setTextColor(R.id.widget_cd_value, accent(item.optString("color", "")))
            } catch (_: Exception) {
                // Keep whatever the launcher already shows if drawing fails.
            }
            val launch = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
                putExtra("sheeshWidgetRoute", "countdown")
            }
            val pending = PendingIntent.getActivity(
                context,
                widgetId,
                launch,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.widget_root, pending)
            return views
        }
    }

    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        appWidgetIds.forEach { id -> appWidgetManager.updateAppWidget(id, render(context, id)) }
    }

    override fun onAppWidgetOptionsChanged(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetId: Int,
        newOptions: Bundle
    ) {
        appWidgetManager.updateAppWidget(appWidgetId, render(context, appWidgetId))
    }

    override fun onDeleted(context: Context, appWidgetIds: IntArray) {
        appWidgetIds.forEach { id -> unbind(context, id) }
    }
}
