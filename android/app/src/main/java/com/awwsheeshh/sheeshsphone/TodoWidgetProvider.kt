package com.awwsheeshh.sheeshsphone

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.widget.RemoteViews
import org.json.JSONObject

/**
 * The To-Do widget that lives on the real Android home screen.
 *
 * The WebView owns the tasks, so `SheeshWidgetPlugin` stores a JSON snapshot in
 * SharedPreferences whenever Widget Pro applies a design or the task list
 * changes. The snapshot already carries the resolved colours of the chosen
 * design, and `WidgetPainter` draws it, so the widget matches the in-app preview.
 */
class TodoWidgetProvider : AppWidgetProvider() {

    companion object {
        const val PREFS = "sheesh_widgets"
        const val KEY_TODO = "todo_state"

        private const val FALLBACK = "{\"design\":\"header-bar\",\"title\":\"Today\",\"items\":[]," +
            "\"style\":{\"bg1\":\"#FFEAF3FF\",\"headBg\":\"#FF2B8CFF\",\"headFg\":\"#FFFFFFFF\",\"fg\":\"#FF1C2230\"," +
            "\"muted\":\"#8C1C2230\",\"check\":\"#FF2B8CFF\",\"checkOn\":\"#FF2B8CFF\",\"checkMark\":\"#FFFFFFFF\"," +
            "\"line\":\"#171C2230\",\"btnBg\":\"#33FFFFFF\",\"btnFg\":\"#FFFFFFFF\",\"radius\":20,\"fontScale\":1}}"

        fun refreshAll(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            val ids = manager.getAppWidgetIds(ComponentName(context, TodoWidgetProvider::class.java))
            ids.forEach { id -> manager.updateAppWidget(id, render(context, manager, id)) }
        }

        private fun payload(context: Context): JSONObject {
            val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_TODO, null)
            return try {
                if (raw.isNullOrBlank()) JSONObject(FALLBACK) else JSONObject(raw)
            } catch (_: Exception) {
                // A malformed snapshot must never crash a launcher update.
                JSONObject(FALLBACK)
            }
        }

        fun render(context: Context, manager: AppWidgetManager, id: Int): RemoteViews {
            val views = RemoteViews(context.packageName, R.layout.widget_todo)
            try {
                val (w, h, scale) = WidgetPainter.sizeFor(context, manager, id, 250, 170)
                views.setImageViewBitmap(R.id.widget_canvas, WidgetPainter.todo(payload(context), w, h, scale))
            } catch (_: Exception) {
                // Keep whatever the launcher already shows if drawing fails.
            } catch (_: OutOfMemoryError) {
            }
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
    }

    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        appWidgetIds.forEach { id -> appWidgetManager.updateAppWidget(id, render(context, appWidgetManager, id)) }
    }

    override fun onAppWidgetOptionsChanged(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetId: Int,
        newOptions: Bundle
    ) {
        appWidgetManager.updateAppWidget(appWidgetId, render(context, appWidgetManager, appWidgetId))
    }
}
