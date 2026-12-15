package com.awwsheeshh.sheeshsphone

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.os.Bundle
import android.view.View
import android.widget.RemoteViews
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

/**
 * Real Android home-screen widgets for Widget Gallery.
 *
 * One provider class per default launcher size (2x2, 4x2, 4x4) so the launcher's picker offers
 * all three; each can be resized freely and re-renders at the size the launcher reports. Every
 * placed widget is bound to one Widget Gallery instance (see [GalleryWidgetStore]).
 *
 * Time-based widgets refresh on an inexact alarm chain (about every minute for clocks) which is
 * started when the first widget is placed, restored after reboot / app update / time changes and
 * stopped when the last widget is removed. Seconds are not drawn natively.
 */
abstract class GalleryWidgetProvider : AppWidgetProvider() {

    companion object {
        const val ACTION_TOGGLE = "com.awwsheeshh.sheeshsphone.GALLERY_TOGGLE"
        const val ACTION_TICK = "com.awwsheeshh.sheeshsphone.GALLERY_TICK"
        /** Refresh button: re-reads this widget's stored snapshot and redraws it in place. */
        const val ACTION_REFRESH = "com.awwsheeshh.sheeshsphone.GALLERY_REFRESH"
        const val EXTRA_INSTANCE = "gwInstance"
        const val EXTRA_ITEM = "gwItem"
        const val EXTRA_WIDGET_ID = "gwWidgetId"
        const val EXTRA_WIDGET_ACTION = "sheeshWidgetAction"
        private const val MAX_PIXELS = 1_000_000

        private val PROVIDERS: List<Class<*>> = listOf(
            GalleryWidgetSmall::class.java, GalleryWidgetMedium::class.java, GalleryWidgetLarge::class.java,
            TodoWidgetProvider::class.java, CountdownWidgetProvider::class.java
        )
        private val HIT_IDS = intArrayOf(R.id.gw_hit_1, R.id.gw_hit_2, R.id.gw_hit_3, R.id.gw_hit_4, R.id.gw_hit_5, R.id.gw_hit_6, R.id.gw_hit_7, R.id.gw_hit_8)

        fun placedIds(context: Context): List<Pair<Int, Class<*>>> {
            val manager = AppWidgetManager.getInstance(context)
            val out = ArrayList<Pair<Int, Class<*>>>()
            PROVIDERS.forEach { cls -> manager.getAppWidgetIds(ComponentName(context, cls)).forEach { out.add(it to cls) } }
            return out
        }

        fun refreshAll(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            placedIds(context).forEach { (id, cls) -> manager.updateAppWidget(id, build(context, manager, id, cls)) }
            scheduleTick(context)
        }

        fun refresh(context: Context, widgetId: Int) {
            val manager = AppWidgetManager.getInstance(context)
            val cls = placedIds(context).firstOrNull { it.first == widgetId }?.second ?: return
            manager.updateAppWidget(widgetId, build(context, manager, widgetId, cls))
        }

        /** The route in the web app a tap on this widget should open. */
        private fun routeFor(type: String?): String = when (type) {
            "todo" -> "todo"; "habit" -> "sheeshLyf"; "goal" -> "goals"; "syllabus" -> "records"
            "analog", "digital" -> "clock"; else -> "widgetGallery"
        }

        private fun openApp(context: Context, request: Int, route: String, action: String? = null, editInstance: String? = null): PendingIntent {
            val launch = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
                putExtra("sheeshWidgetRoute", route)
                if (action != null) putExtra(EXTRA_WIDGET_ACTION, action)
                if (editInstance != null) putExtra("sheeshWidgetEdit", editInstance)
                data = android.net.Uri.parse("sheeshwidget://open/$route/$request")
            }
            return PendingIntent.getActivity(context, request, launch, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        }

        fun build(context: Context, manager: AppWidgetManager, widgetId: Int, provider: Class<*>): RemoteViews {
            val opt = manager.getAppWidgetOptions(widgetId)
            val portrait = context.resources.configuration.orientation != Configuration.ORIENTATION_LANDSCAPE
            val wDp = (if (portrait) opt.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0) else opt.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, 0)).let { if (it > 0) it else 250 }
            val hDp = (if (portrait) opt.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0) else opt.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 0)).let { if (it > 0) it else 110 }
            val density = context.resources.displayMetrics.density
            var wPx = wDp * density; var hPx = hDp * density
            var drawDensity = density
            if (wPx * hPx > MAX_PIXELS) { val k = sqrt(MAX_PIXELS / (wPx * hPx)); wPx *= k; hPx *= k; drawDensity *= k }   // RemoteViews has a bitmap memory limit
            val large = hDp >= 200
            val views = RemoteViews(context.packageName, if (large) R.layout.gw_widget_large else R.layout.gw_widget)
            val rows = if (large) 8 else 4
            val instanceId = GalleryWidgetStore.instanceIdFor(context, widgetId)
            val inst = GalleryWidgetStore.instance(context, instanceId)
            val request = widgetId * 32

            if (inst == null) {
                views.setImageViewBitmap(R.id.gw_image, placeholder(context, wPx.toInt(), hPx.toInt(), drawDensity, instanceId != null))
                views.setInt(R.id.gw_image, "setImageAlpha", 255)
                for (i in 0 until 8) views.setViewVisibility(HIT_IDS[i], View.GONE)
                views.setViewVisibility(R.id.gw_hit_header, View.GONE)
                val configure = Intent(context, GalleryWidgetConfigActivity::class.java).apply {
                    putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId); flags = Intent.FLAG_ACTIVITY_NEW_TASK
                    data = android.net.Uri.parse("sheeshwidget://configure/$widgetId")
                }
                views.setOnClickPendingIntent(R.id.gw_root, PendingIntent.getActivity(context, request, configure, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
                return views
            }

            val result = GalleryWidgetRenderer(context).render(inst, max(1, wPx.toInt()), max(1, hPx.toInt()), drawDensity, rows, 0.2f)
            views.setImageViewBitmap(R.id.gw_image, result.bitmap)
            views.setInt(R.id.gw_image, "setImageAlpha", (255 * (inst.optJSONObject("style")?.optInt("opacity", 100) ?: 100) / 100))
            val route = routeFor(inst.optString("type"))
            views.setOnClickPendingIntent(R.id.gw_root, openApp(context, request, route))
            val interactive = inst.optString("type") == "todo" || inst.optString("type") == "habit"
            views.setViewVisibility(R.id.gw_hit_header, if (interactive) View.VISIBLE else View.GONE)
            if (interactive) views.setOnClickPendingIntent(R.id.gw_hit_header, openApp(context, request + 1, route))
            /* Three real buttons, each with its own identity: this widget's settings, this widget's
               refresh, and "add" which opens Lyf Pro's To-do composer (not the To-do list). */
            val actionZones = intArrayOf(R.id.gw_hit_settings, R.id.gw_hit_refresh, R.id.gw_hit_plus)
            actionZones.forEach { views.setViewVisibility(it, if (interactive) View.VISIBLE else View.GONE) }
            if (interactive) {
                views.setOnClickPendingIntent(R.id.gw_hit_settings, openApp(context, request + 20, "widgetGallery", editInstance = instanceId))
                val refresh = Intent(context, provider).apply {
                    action = ACTION_REFRESH
                    putExtra(EXTRA_WIDGET_ID, widgetId)
                    data = android.net.Uri.parse("sheeshwidget://refresh/$widgetId")
                }
                views.setOnClickPendingIntent(R.id.gw_hit_refresh, PendingIntent.getBroadcast(context, request + 21, refresh, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
                views.setOnClickPendingIntent(R.id.gw_hit_plus, openApp(context, request + 22, "todo", action = "new-todo"))
            }
            for (i in 0 until 8) {
                val itemId = if (interactive && i < rows) result.rowIds.getOrNull(i) else null
                if (itemId == null) { views.setViewVisibility(HIT_IDS[i], if (interactive && i < rows) View.VISIBLE else View.GONE); if (interactive && i < rows) views.setOnClickPendingIntent(HIT_IDS[i], openApp(context, request + 2 + i, route)); continue }
                views.setViewVisibility(HIT_IDS[i], View.VISIBLE)
                val toggle = Intent(context, provider).apply { action = ACTION_TOGGLE; putExtra(EXTRA_INSTANCE, instanceId); putExtra(EXTRA_ITEM, itemId); data = android.net.Uri.parse("sheeshwidget://toggle/$widgetId/$i") }
                views.setOnClickPendingIntent(HIT_IDS[i], PendingIntent.getBroadcast(context, request + 2 + i, toggle, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
            }
            return views
        }

        private fun placeholder(context: Context, w: Int, h: Int, density: Float, removed: Boolean): Bitmap {
            val bmp = Bitmap.createBitmap(max(1, w), max(1, h), Bitmap.Config.ARGB_8888)
            val c = Canvas(bmp); val p = Paint(Paint.ANTI_ALIAS_FLAG)
            p.color = Color.parseColor("#1b1d23"); c.drawRoundRect(RectF(0f, 0f, w.toFloat(), h.toFloat()), 22 * density, 22 * density, p)
            p.color = Color.WHITE; p.textAlign = Paint.Align.CENTER; p.textSize = min(w, h) * .085f; p.isFakeBoldText = true
            c.drawText(if (removed) "Widget removed" else "Widget Gallery", w / 2f, h / 2f - p.textSize * .2f, p)
            p.isFakeBoldText = false; p.color = Color.parseColor("#9aa0b4"); p.textSize = min(w, h) * .062f
            c.drawText(if (removed) "Tap to choose another design" else "Tap to choose a design", w / 2f, h / 2f + p.textSize * 1.6f, p)
            return bmp
        }

        /** Shortest refresh interval any bound widget needs, or 0 when nothing needs a timer. */
        private fun intervalMs(context: Context): Long {
            var best = 0L
            fun take(v: Long) { if (best == 0L || v < best) best = v }
            placedIds(context).forEach { (id, _) ->
                val inst = GalleryWidgetStore.instance(context, GalleryWidgetStore.instanceIdFor(context, id)) ?: return@forEach
                when (inst.optString("type")) {
                    "analog", "digital" -> take(60_000L)
                    "timeprogress" -> take(300_000L)
                    "countdown" -> take(900_000L)
                    "quote" -> { val m = inst.optJSONObject("opts")?.optString("rotate", "0")?.toLongOrNull() ?: 0L; if (m > 0) take(max(60_000L, m * 60_000L)) }
                }
            }
            return best
        }

        fun scheduleTick(context: Context) {
            val alarms = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
            val tick = PendingIntent.getBroadcast(context, 7001, Intent(context, GalleryWidgetMedium::class.java).setAction(ACTION_TICK), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            val interval = intervalMs(context)
            if (interval <= 0L) { alarms.cancel(tick); return }
            val now = System.currentTimeMillis()
            val at = if (interval <= 60_000L) (now / 60_000L + 1) * 60_000L else now + interval
            alarms.set(AlarmManager.RTC, at, tick)   // inexact and non-waking: no permission, no battery drain while idle
        }
    }

    /**
     * The refresh button asks the app for its newest to-do list. The web layer pushes a fresh
     * snapshot whenever the data changes, so re-reading the stored instance and redrawing is
     * enough; nothing is re-created and no widget binding changes. A short "Refreshing…" note
     * gives immediate feedback.
     */
    private fun showRefreshing(context: Context, widgetId: Int) {
        val manager = AppWidgetManager.getInstance(context)
        val cls = placedIds(context).firstOrNull { it.first == widgetId }?.second ?: return
        val views = build(context, manager, widgetId, cls)
        views.setViewVisibility(R.id.gw_refresh_note, View.VISIBLE)
        manager.updateAppWidget(widgetId, views)
        val handler = android.os.Handler(android.os.Looper.getMainLooper())
        handler.postDelayed({
            val fresh = build(context, manager, widgetId, cls)
            fresh.setViewVisibility(R.id.gw_refresh_note, View.GONE)
            manager.updateAppWidget(widgetId, fresh)
            refreshAll(context)
        }, 450)
    }

    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        appWidgetIds.forEach { appWidgetManager.updateAppWidget(it, build(context, appWidgetManager, it, this.javaClass)) }
        scheduleTick(context)
    }

    override fun onAppWidgetOptionsChanged(context: Context, appWidgetManager: AppWidgetManager, appWidgetId: Int, newOptions: Bundle) {
        appWidgetManager.updateAppWidget(appWidgetId, build(context, appWidgetManager, appWidgetId, this.javaClass))
    }

    override fun onDeleted(context: Context, appWidgetIds: IntArray) {
        appWidgetIds.forEach { GalleryWidgetStore.unbind(context, it) }
        scheduleTick(context)
    }

    override fun onRestored(context: Context, oldWidgetIds: IntArray, newWidgetIds: IntArray) {
        // Launcher backup/restore hands widgets new ids: carry the bindings over.
        for (i in oldWidgetIds.indices) {
            val inst = GalleryWidgetStore.instanceIdFor(context, oldWidgetIds[i]) ?: continue
            // `continue` inside getOrElse's lambda is an experimental Kotlin feature,
            // so look the id up first and skip the pair when the launcher dropped it.
            val next = newWidgetIds.getOrNull(i) ?: continue
            GalleryWidgetStore.bind(context, next, inst)
            GalleryWidgetStore.unbind(context, oldWidgetIds[i])
        }
    }

    override fun onEnabled(context: Context) = scheduleTick(context)
    override fun onDisabled(context: Context) = scheduleTick(context)

    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            ACTION_TOGGLE -> {
                val inst = intent.getStringExtra(EXTRA_INSTANCE) ?: return
                val item = intent.getStringExtra(EXTRA_ITEM) ?: return
                if (GalleryWidgetStore.toggleLocal(context, inst, item)) refreshAll(context)
                return
            }
            ACTION_REFRESH -> {
                val widgetId = intent.getIntExtra(EXTRA_WIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
                if (widgetId != AppWidgetManager.INVALID_APPWIDGET_ID) showRefreshing(context, widgetId)
                return
            }
            ACTION_TICK, Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED, Intent.ACTION_TIME_CHANGED,
            Intent.ACTION_TIMEZONE_CHANGED, Intent.ACTION_DATE_CHANGED -> { refreshAll(context); return }
        }
        super.onReceive(context, intent)
    }
}

class GalleryWidgetSmall : GalleryWidgetProvider()
class GalleryWidgetMedium : GalleryWidgetProvider()
class GalleryWidgetLarge : GalleryWidgetProvider()

/** Widgets placed before Widget Gallery existed. They keep working as unbound widgets: tap one to pick a Widget Gallery design. */
class TodoWidgetProvider : GalleryWidgetProvider()
class CountdownWidgetProvider : GalleryWidgetProvider()
