package com.awwsheeshh.sheeshsphone

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import android.view.View
import android.widget.RemoteViews
import org.json.JSONObject

/**
 * The To-Do widget that lives on the real Android home screen.
 *
 * The WebView owns the tasks, so `SheeshWidgetPlugin` writes a small JSON
 * snapshot into SharedPreferences every time Widget Pro applies a design (and
 * on demand); this provider only renders that snapshot. Keeping the data flow
 * one-way means the launcher process never touches WebView storage.
 */
class TodoWidgetProvider : AppWidgetProvider() {

    companion object {
        const val PREFS = "sheesh_widgets"
        const val KEY_TODO = "todo_state"

        private val ROWS = intArrayOf(
            R.id.widget_row_1,
            R.id.widget_row_2,
            R.id.widget_row_3,
            R.id.widget_row_4,
            R.id.widget_row_5
        )

        fun refreshAll(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            val ids = manager.getAppWidgetIds(ComponentName(context, TodoWidgetProvider::class.java))
            if (ids.isEmpty()) return
            val views = render(context)
            ids.forEach { id -> manager.updateAppWidget(id, views) }
        }

        fun render(context: Context): RemoteViews {
            val views = RemoteViews(context.packageName, R.layout.widget_todo)
            var title = "Today"
            var accent = "#e889b0"
            val items = mutableListOf<Pair<String, Boolean>>()

            val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_TODO, null)
            if (!raw.isNullOrBlank()) {
                try {
                    val payload = JSONObject(raw)
                    title = payload.optString("title", title).ifBlank { title }
                    accent = payload.optString("color", accent).ifBlank { accent }
                    val rows = payload.optJSONArray("items")
                    if (rows != null) {
                        for (i in 0 until rows.length()) {
                            val row = rows.optJSONObject(i) ?: continue
                            val text = row.optString("title", "").trim()
                            if (text.isEmpty()) continue
                            items.add(text to row.optBoolean("done", false))
                        }
                    }
                } catch (_: Exception) {
                    // A malformed snapshot must never crash a launcher update.
                }
            }

            views.setTextViewText(R.id.widget_title, title)
            views.setTextColor(R.id.widget_title, safeColor(accent, Color.parseColor("#f7f3ff")))

            ROWS.forEachIndexed { index, rowId ->
                val item = items.getOrNull(index)
                if (item == null) {
                    views.setViewVisibility(rowId, View.GONE)
                } else {
                    views.setViewVisibility(rowId, View.VISIBLE)
                    views.setTextViewText(rowId, (if (item.second) "\u2714  " else "\u2022  ") + item.first)
                    views.setTextColor(
                        rowId,
                        if (item.second) safeColor(accent, Color.WHITE) else Color.parseColor("#ece9f6")
                    )
                }
            }
            views.setViewVisibility(R.id.widget_empty, if (items.isEmpty()) View.VISIBLE else View.GONE)

            val launch = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
                putExtra("sheeshWidgetRoute", "todo")
            }
            val pending = PendingIntent.getActivity(
                context,
                0,
                launch,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.widget_root, pending)
            return views
        }

        private fun safeColor(value: String, fallback: Int): Int = try {
            Color.parseColor(value)
        } catch (_: Exception) {
            fallback
        }
    }

    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        if (appWidgetIds.isEmpty()) return
        val views = render(context)
        appWidgetIds.forEach { id -> appWidgetManager.updateAppWidget(id, views) }
    }

    override fun onAppWidgetOptionsChanged(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetId: Int,
        newOptions: Bundle
    ) {
        appWidgetManager.updateAppWidget(appWidgetId, render(context))
    }
}
