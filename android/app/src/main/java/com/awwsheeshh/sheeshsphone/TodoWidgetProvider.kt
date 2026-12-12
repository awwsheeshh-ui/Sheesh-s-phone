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
import org.json.JSONArray
import org.json.JSONObject

/**
 * The To-Do widget that lives on the real Android home screen.
 *
 * The WebView owns the tasks, so `SheeshWidgetPlugin` pushes a set of snapshots
 * (`{"items":[{id,title,color,layout,items:[...]}]}`) into SharedPreferences.
 * Each placed widget is bound to one snapshot by `WidgetPinReceiver`, so two
 * widgets can carry two different designs — pinning "Sticky Note" next to
 * "Modern Dark" gives two different widgets instead of two copies of one.
 */
class TodoWidgetProvider : AppWidgetProvider() {

    /** Colours for one design; drawn with plain RemoteViews. */
    data class Palette(
        val background: Int,
        val title: Int,
        val text: Int,
        val done: Int,
        val empty: Int
    )

    companion object {
        const val PREFS = "sheesh_widgets"
        const val KEY_TODO = "todo_state"
        private const val KEY_BINDS = "todo_binds"
        private const val DEFAULT_ACCENT = "#e889b0"
        private val FALLBACK =
            "{\"items\":[{\"id\":\"default\",\"title\":\"Today\",\"color\":\"#e889b0\",\"layout\":\"standard\",\"items\":[]}]}"

        private val ROWS = intArrayOf(
            R.id.widget_row_1,
            R.id.widget_row_2,
            R.id.widget_row_3,
            R.id.widget_row_4,
            R.id.widget_row_5
        )

        private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

        private fun binds(context: Context): JSONObject = try {
            JSONObject(prefs(context).getString(KEY_BINDS, null) ?: "{}")
        } catch (_: Exception) {
            JSONObject()
        }

        /** Ties one widget to one design snapshot, so every widget keeps its own look. */
        fun bind(context: Context, widgetId: Int, itemId: String) {
            val next = binds(context).put(widgetId.toString(), itemId)
            prefs(context).edit().putString(KEY_BINDS, next.toString()).apply()
        }

        fun unbind(context: Context, widgetId: Int) {
            val next = binds(context)
            next.remove(widgetId.toString())
            prefs(context).edit().putString(KEY_BINDS, next.toString()).apply()
        }

        /** Every snapshot the WebView pushed; tolerates the old single-object payload. */
        internal fun items(context: Context): JSONArray {
            val raw = prefs(context).getString(KEY_TODO, null)
            val root = try {
                if (raw.isNullOrBlank()) JSONObject(FALLBACK) else JSONObject(raw)
            } catch (_: Exception) {
                JSONObject(FALLBACK)
            }
            root.optJSONArray("items")?.let { return it }
            val legacy = JSONArray()
            try {
                legacy.put(root.put("id", root.optString("id", "default")))
            } catch (_: Exception) {
                // Ignore a payload we cannot read; the fallback still renders.
            }
            return if (legacy.length() > 0) legacy else JSONObject(FALLBACK).optJSONArray("items") ?: JSONArray()
        }

        internal fun itemFor(context: Context, widgetId: Int): JSONObject {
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

        private fun hex(value: String, fallback: Int): Int = try {
            Color.parseColor(value.ifBlank { DEFAULT_ACCENT })
        } catch (_: Exception) {
            fallback
        }

        private fun mix(base: Int, tint: Int, ratio: Float): Int {
            val r = (Color.red(base) * (1f - ratio) + Color.red(tint) * ratio).toInt().coerceIn(0, 255)
            val g = (Color.green(base) * (1f - ratio) + Color.green(tint) * ratio).toInt().coerceIn(0, 255)
            val b = (Color.blue(base) * (1f - ratio) + Color.blue(tint) * ratio).toInt().coerceIn(0, 255)
            return Color.rgb(r, g, b)
        }

        /**
         * The eight designs differ in the only ways RemoteViews can express:
         * background, title, item and done colours.
         */
        internal fun palette(layout: String, accentHex: String): Palette {
            val accent = hex(accentHex, Color.parseColor(DEFAULT_ACCENT))
            return when (layout) {
                "sticky-portrait", "sticky-landscape" -> Palette(
                    Color.parseColor("#f6e7a8"), Color.parseColor("#4a3a10"),
                    Color.parseColor("#4a3a10"), Color.parseColor("#8a7640"), Color.parseColor("#8a7640")
                )
                "checklist" -> Palette(
                    Color.parseColor("#fbf8f0"), Color.parseColor("#2b2823"),
                    Color.parseColor("#33302a"), Color.parseColor("#8a8478"), Color.parseColor("#8a8478")
                )
                "glass" -> Palette(
                    Color.parseColor("#3a3346"), Color.parseColor("#f7f3ff"),
                    Color.parseColor("#ece9f6"), accent, Color.parseColor("#b9b3c6")
                )
                "modern-dark" -> Palette(
                    Color.parseColor("#101018"), accent,
                    Color.parseColor("#e6e6ef"), accent, Color.parseColor("#7c7c8c")
                )
                "soft-gradient" -> Palette(
                    mix(Color.WHITE, accent, 0.35f), Color.parseColor("#2a2230"),
                    Color.parseColor("#3a3140"), accent, Color.parseColor("#7a7080")
                )
                "compact" -> Palette(
                    mix(Color.parseColor("#191420"), accent, 0.18f), accent,
                    Color.parseColor("#e2dff0"), accent, Color.parseColor("#8f8aa5")
                )
                else -> Palette(
                    mix(Color.parseColor("#191420"), accent, 0.28f), accent,
                    Color.parseColor("#ece9f6"), accent, Color.parseColor("#9a95ab")
                )
            }
        }

        fun refreshAll(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            val ids = manager.getAppWidgetIds(ComponentName(context, TodoWidgetProvider::class.java))
            ids.forEach { id -> manager.updateAppWidget(id, render(context, id)) }
        }

        fun refresh(context: Context, widgetId: Int) {
            AppWidgetManager.getInstance(context).updateAppWidget(widgetId, render(context, widgetId))
        }

        internal fun render(context: Context, widgetId: Int): RemoteViews {
            val views = RemoteViews(context.packageName, R.layout.widget_todo)
            val item = itemFor(context, widgetId)
            val palette = palette(item.optString("layout", "standard"), item.optString("color", DEFAULT_ACCENT))
            val title = item.optString("title", "Today").trim().ifBlank { "Today" }
            val tasks = mutableListOf<Pair<String, Boolean>>()
            item.optJSONArray("items")?.let { rows ->
                for (i in 0 until rows.length()) {
                    val row = rows.optJSONObject(i) ?: continue
                    val text = row.optString("title", "").trim()
                    if (text.isEmpty()) continue
                    tasks.add(text to row.optBoolean("done", false))
                }
            }

            views.setInt(R.id.widget_root, "setBackgroundColor", palette.background)
            views.setTextViewText(R.id.widget_title, title)
            views.setTextColor(R.id.widget_title, palette.title)
            views.setTextColor(R.id.widget_empty, palette.empty)

            ROWS.forEachIndexed { index, rowId ->
                val task = tasks.getOrNull(index)
                if (task == null) {
                    views.setViewVisibility(rowId, View.GONE)
                } else {
                    views.setViewVisibility(rowId, View.VISIBLE)
                    views.setTextViewText(rowId, (if (task.second) "\u2714  " else "\u2022  ") + task.first)
                    views.setTextColor(rowId, if (task.second) palette.done else palette.text)
                }
            }
            views.setViewVisibility(R.id.widget_empty, if (tasks.isEmpty()) View.VISIBLE else View.GONE)

            val launch = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
                putExtra("sheeshWidgetRoute", "todo")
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
