package com.awwsheeshh.sheeshsphone

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import android.text.TextUtils
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.temporal.ChronoUnit
import java.time.temporal.TemporalAdjusters
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin

/**
 * Draws a Widget Gallery design with android.graphics so it can live on the real launcher.
 * Every design id in the registry has a native drawing routine; they use the same style tokens
 * (colours, gradient, radius, typeface, size, alignment) as the in-app preview, in the same
 * "1 unit = 1% of the smaller side" scale. RemoteViews cannot run CSS, so these are faithful
 * adaptations rather than pixel copies — see docs/WIDGET_GALLERY.md for the exact differences.
 */
class GalleryWidgetRenderer(private val context: Context) {

    /** Result of one draw: the bitmap plus which item each tappable list row belongs to. */
    class Result(val bitmap: Bitmap, val rowIds: List<String?>)

    private lateinit var c: Canvas
    private var w = 0f
    private var h = 0f
    private var density = 1f
    private var u = 1f
    private var pad = 0f
    private var tc = Color.WHITE
    private var accent = Color.BLUE
    private var prog = Color.BLUE
    private var bgSolid = Color.BLACK
    /** Width reserved on the header's right edge for the widget's own action buttons. */
    private var actionInset = 0f
    private var fontKey = "sans"
    private var weight = 500
    private var align = "left"
    private lateinit var inst: JSONObject
    private lateinit var opts: JSONObject
    private lateinit var style: JSONObject
    private var data: JSONObject? = null
    private var size = "medium"
    private val rowIds = ArrayList<String?>()
    private val p = Paint(Paint.ANTI_ALIAS_FLAG)
    private val zone: ZoneId = ZoneId.systemDefault()

    // ------------------------------------------------------------------ helpers
    private fun col(s: String?, d: Int): Int = try { Color.parseColor(s) } catch (_: Exception) { d }
    private fun alpha(color: Int, a: Float): Int = Color.argb((255 * a).toInt().coerceIn(0, 255), Color.red(color), Color.green(color), Color.blue(color))
    private val muted get() = alpha(tc, .62f)
    private val faint get() = alpha(tc, .16f)
    private fun typeface(font: String, wt: Int, italic: Boolean = false): Typeface {
        val bold = wt >= 600
        val base = when (font) {
            "serif" -> Typeface.SERIF
            "mono" -> Typeface.MONOSPACE
            "techno" -> Typeface.create("sans-serif-condensed", Typeface.NORMAL)
            "display" -> Typeface.create("sans-serif-medium", Typeface.NORMAL)
            "rounded" -> Typeface.create("sans-serif-medium", Typeface.NORMAL)
            else -> Typeface.DEFAULT
        }
        val styleBits = (if (bold) Typeface.BOLD else Typeface.NORMAL) or (if (italic) Typeface.ITALIC else 0)
        return Typeface.create(base, if (wt <= 350 && font != "mono") Typeface.NORMAL else styleBits)
    }

    private fun txt(s: String, x: Float, y: Float, sz: Float, color: Int, wt: Int = weight, a: Paint.Align = Paint.Align.LEFT,
                    maxW: Float = 0f, italic: Boolean = false, font: String = fontKey, spacing: Float = 0f): Float {
        val tp = TextPaint(Paint.ANTI_ALIAS_FLAG)
        tp.typeface = typeface(font, wt, italic); tp.textSize = sz; tp.color = color; tp.textAlign = a
        if (spacing != 0f) tp.letterSpacing = spacing
        val out = if (maxW > 0f) TextUtils.ellipsize(s, tp, maxW, TextUtils.TruncateAt.END).toString() else s
        c.drawText(out, x, y, tp)
        return tp.measureText(out)
    }

    private fun measure(s: String, sz: Float, wt: Int = weight, font: String = fontKey): Float {
        val tp = TextPaint(Paint.ANTI_ALIAS_FLAG); tp.typeface = typeface(font, wt); tp.textSize = sz
        return tp.measureText(s)
    }

    private fun wrap(s: String, x: Float, y: Float, width: Float, sz: Float, color: Int, maxLines: Int, a: Layout.Alignment,
                     wt: Int = weight, italic: Boolean = false, font: String = fontKey, mult: Float = 1.15f, upper: Boolean = false): Float {
        val tp = TextPaint(Paint.ANTI_ALIAS_FLAG)
        tp.typeface = typeface(font, wt, italic); tp.textSize = sz; tp.color = color
        val text = if (upper) s.uppercase() else s
        val layout = StaticLayout.Builder.obtain(text, 0, text.length, tp, max(1, width.toInt()))
            .setAlignment(a).setMaxLines(maxLines).setEllipsize(TextUtils.TruncateAt.END).setLineSpacing(0f, mult).build()
        c.save(); c.translate(x, y); layout.draw(c); c.restore()
        return layout.height.toFloat()
    }

    private fun rr(l: Float, t: Float, r: Float, b: Float, rad: Float, color: Int) {
        p.reset(); p.isAntiAlias = true; p.style = Paint.Style.FILL; p.color = color
        c.drawRoundRect(RectF(l, t, r, b), rad, rad, p)
    }

    private fun strokeRR(l: Float, t: Float, r: Float, b: Float, rad: Float, color: Int, sw: Float) {
        p.reset(); p.isAntiAlias = true; p.style = Paint.Style.STROKE; p.strokeWidth = sw; p.color = color
        c.drawRoundRect(RectF(l, t, r, b), rad, rad, p)
    }

    private fun circle(cx: Float, cy: Float, r: Float, color: Int, fill: Boolean = true, sw: Float = 0f) {
        p.reset(); p.isAntiAlias = true; p.color = color
        if (fill) p.style = Paint.Style.FILL else { p.style = Paint.Style.STROKE; p.strokeWidth = sw }
        c.drawCircle(cx, cy, r, p)
    }

    private fun line(x1: Float, y1: Float, x2: Float, y2: Float, color: Int, sw: Float, round: Boolean = true) {
        p.reset(); p.isAntiAlias = true; p.style = Paint.Style.STROKE; p.strokeWidth = sw; p.color = color
        p.strokeCap = if (round) Paint.Cap.ROUND else Paint.Cap.BUTT
        c.drawLine(x1, y1, x2, y2, p)
    }

    private fun ring(cx: Float, cy: Float, r: Float, sw: Float, pct: Float, color: Int, track: Int = faint) {
        circle(cx, cy, r, track, false, sw)
        if (pct <= 0f) return
        p.reset(); p.isAntiAlias = true; p.style = Paint.Style.STROKE; p.strokeWidth = sw; p.color = color; p.strokeCap = Paint.Cap.ROUND
        c.drawArc(RectF(cx - r, cy - r, cx + r, cy + r), -90f, 360f * min(100f, pct) / 100f, false, p)
    }

    private fun bar(x: Float, y: Float, bw: Float, bh: Float, pct: Float, color: Int, track: Int = faint) {
        rr(x, y, x + bw, y + bh, bh / 2, track)
        if (pct > 0f) rr(x, y, x + max(bh, bw * min(100f, pct) / 100f), y + bh, bh / 2, color)
    }

    private fun check(cx: Float, cy: Float, r: Float, done: Boolean) {
        if (done) {
            circle(cx, cy, r, accent)
            p.reset(); p.isAntiAlias = true; p.style = Paint.Style.STROKE; p.strokeWidth = r * .24f; p.color = bgSolid; p.strokeCap = Paint.Cap.ROUND; p.strokeJoin = Paint.Join.ROUND
            val path = Path(); path.moveTo(cx - r * .42f, cy + r * .02f); path.lineTo(cx - r * .1f, cy + r * .34f); path.lineTo(cx + r * .46f, cy - r * .32f)
            c.drawPath(path, p)
        } else circle(cx, cy, r - r * .08f, muted, false, r * .16f)
    }

    private fun num(o: JSONObject?, k: String, d: Double) = o?.optDouble(k, d) ?: d
    private fun JSONObject.bool(k: String, d: Boolean) = if (has(k)) optBoolean(k, d) else d
    private fun items(a: JSONArray?): List<JSONObject> { val out = ArrayList<JSONObject>(); if (a != null) for (i in 0 until a.length()) a.optJSONObject(i)?.let { out.add(it) }; return out }
    private val alignP get() = when (align) { "center" -> Paint.Align.CENTER; "right" -> Paint.Align.RIGHT; else -> Paint.Align.LEFT }
    private val alignL get() = when (align) { "center" -> Layout.Alignment.ALIGN_CENTER; "right" -> Layout.Alignment.ALIGN_OPPOSITE; else -> Layout.Alignment.ALIGN_NORMAL }
    private fun ax(l: Float, r: Float) = when (align) { "center" -> (l + r) / 2; "right" -> r; else -> l }

    // ------------------------------------------------------------------- entry
    /**
     * @param rows number of tappable list rows below the header (to-do / habits) and the share of the
     *             height the header takes; must match the layout's hit zones.
     */
    fun render(instance: JSONObject, wPx: Int, hPx: Int, densityPx: Float, rows: Int, headerFrac: Float, now: Long = System.currentTimeMillis()): Result {
        inst = instance; w = wPx.toFloat(); h = hPx.toFloat(); density = densityPx
        style = instance.optJSONObject("style") ?: JSONObject(); opts = instance.optJSONObject("opts") ?: JSONObject(); data = instance.optJSONObject("data")
        size = instance.optString("size", "medium")
        val bmp = Bitmap.createBitmap(max(1, wPx), max(1, hPx), Bitmap.Config.ARGB_8888)
        c = Canvas(bmp); rowIds.clear()
        u = min(w, h) / 100f * (style.optInt("fontSize", 100) / 100f)
        pad = style.optInt("padding", 14) * density
        tc = col(style.optString("text"), Color.WHITE); accent = col(style.optString("accent"), Color.BLUE)
        val pg = style.optString("progress", ""); prog = if (pg.isEmpty()) accent else col(pg, accent)
        bgSolid = col(style.optString("bg"), Color.BLACK)
        fontKey = style.optString("font", "sans"); weight = style.optInt("fontWeight", 500); align = style.optString("align", "left")
        val type = instance.optString("type")
        /* To-do and habit widgets carry three header buttons (settings, refresh, add) that the
           provider binds to real intents; the header text must stop before them. */
        actionInset = if (type == "todo" || type == "habit") 3 * ACTION_SLOT_DP * density else 0f
        if (type != "analog") drawBackground()
        val design = instance.optString("designId")
        try {
            when (type) {
                "todo" -> todo(design, rows, headerFrac)
                "habit" -> habit(design, rows, headerFrac)
                "goal" -> goal(design)
                "syllabus" -> syllabus(design)
                "countdown" -> countdown(design, now)
                "analog" -> analog(design, now)
                "digital" -> digital(design, now)
                "quote" -> quote(design, now)
                "timeprogress" -> timeProgress(design, now)
                else -> txt("Unsupported widget", pad, h / 2, 5 * u, tc)
            }
        } catch (e: Exception) {
            txt("Widget error", pad, h / 2, 5 * u, tc)
        }
        if (actionInset > 0f) drawHeaderActions()
        return Result(bmp, ArrayList(rowIds))
    }

    private fun drawBackground() {
        val radius = min(style.optInt("radius", 22) * density, min(w, h) / 2)
        val bw = style.optInt("borderWidth", 0) * density
        val bgOp = style.optInt("bgOpacity", 100) / 100f
        val mode = style.optString("bgMode", "solid")
        val rect = RectF(0f, 0f, w, h)
        p.reset(); p.isAntiAlias = true; p.style = Paint.Style.FILL
        if (mode == "gradient") {
            val a = Math.toRadians(style.optDouble("gradAngle", 145.0))
            val dx = sin(a).toFloat(); val dy = (-cos(a)).toFloat()
            val len = (abs(w * dx) + abs(h * dy)) / 2
            p.shader = LinearGradient(w / 2 - dx * len, h / 2 - dy * len, w / 2 + dx * len, h / 2 + dy * len, col(style.optString("bg"), Color.BLACK), col(style.optString("bg2"), Color.DKGRAY), Shader.TileMode.CLAMP)
        } else p.color = bgSolid
        p.alpha = (255 * bgOp).toInt()
        c.drawRoundRect(rect, radius, radius, p)
        p.shader = null
        val image = style.optString("bgImage", "")
        if (mode == "image" && image.startsWith("data:image")) {
            try {
                val bytes = Base64.decode(image.substringAfter("base64,"), Base64.DEFAULT)
                val src = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
                if (src != null) {
                    val s = max(w / src.width, h / src.height)
                    val sw = src.width * s; val sh = src.height * s
                    c.save(); val clip = Path(); clip.addRoundRect(rect, radius, radius, Path.Direction.CW); c.clipPath(clip)
                    p.reset(); p.isAntiAlias = true; p.isFilterBitmap = true; p.alpha = (255 * bgOp).toInt()
                    c.drawBitmap(src, null, RectF((w - sw) / 2, (h - sh) / 2, (w + sw) / 2, (h + sh) / 2), p)
                    p.reset(); p.color = Color.argb((255 * style.optInt("imageDim", 35) / 100f * bgOp).toInt(), 0, 0, 0)
                    c.drawRect(rect, p); c.restore()
                }
            } catch (_: Exception) { /* keep the plain colour */ }
        }
        if (bw > 0f) strokeRR(bw / 2, bw / 2, w - bw / 2, h - bw / 2, radius, col(style.optString("borderColor"), Color.GRAY), bw)
    }

    // -------------------------------------------------------------------- to-do
    companion object {
        /** Width of one header action button; the provider's layout uses the same 40dp slots. */
        const val ACTION_SLOT_DP = 40f
    }

    /** Settings · Refresh · Add, drawn top-right exactly where the layout's three tap zones sit. */
    private fun drawHeaderActions() {
        val slot = ACTION_SLOT_DP * density
        val cy = h * .1f                      // the header band is the first 20% of the height
        val radius = min(slot * .30f, max(4f * density, cy * .72f))
        val thin = 1.5f * density
        val ink = alpha(tc, .88f)
        val cx0 = w - pad - slot * 2.5f

        // Settings: a gear, drawn from a ring, eight teeth and a hub.
        val gear = radius * .46f
        ring(cx0, cy, gear, thin, 100f, ink, alpha(tc, .45f))
        for (i in 0 until 8) {
            val a = i * PI / 4
            line(cx0 + (gear * .78f * cos(a)).toFloat(), cy + (gear * .78f * sin(a)).toFloat(),
                 cx0 + (gear * 1.45f * cos(a)).toFloat(), cy + (gear * 1.45f * sin(a)).toFloat(), ink, thin * 1.7f)
        }
        circle(cx0, cy, gear * .30f, ink)

        // Refresh: an almost-closed circle plus an arrow head.
        val rx = cx0 + slot
        circle(rx, cy, gear * 1.25f, alpha(tc, .45f), false, thin)
        p.reset(); p.isAntiAlias = true; p.style = Paint.Style.STROKE; p.strokeWidth = thin * 1.7f; p.color = ink; p.strokeCap = Paint.Cap.ROUND
        c.drawArc(RectF(rx - gear * 1.25f, cy - gear * 1.25f, rx + gear * 1.25f, cy + gear * 1.25f), 40f, 285f, false, p)
        val tipA = 40.0 * PI / 180.0
        val tipX = rx + (gear * 1.25f * cos(tipA)).toFloat(); val tipY = cy - (gear * 1.25f * sin(tipA)).toFloat()
        val head = Path().apply {
            moveTo(tipX + gear * .52f, tipY - gear * .05f)
            lineTo(tipX - gear * .30f, tipY - gear * .34f)
            lineTo(tipX - gear * .02f, tipY + gear * .52f)
            close()
        }
        p.reset(); p.isAntiAlias = true; p.style = Paint.Style.FILL; p.color = ink; c.drawPath(head, p)

        // Add: a plus.
        val px = cx0 + slot * 2
        val arm = radius * .78f
        line(px - arm, cy, px + arm, cy, ink, thin * 2f)
        line(px, cy - arm, px, cy + arm, ink, thin * 2f)
    }

    private class Row(val id: String, val title: String, val done: Boolean, val overdue: Boolean, val due: String)

    private fun todoRows(): List<Row> {
        val d = data ?: return emptyList()
        val list = ArrayList<Row>()
        items(d.optJSONArray("tasks")).forEach { list.add(Row(it.optString("id"), it.optString("title"), it.optBoolean("done"), it.optBoolean("overdue"), it.optString("due"))) }
        if (opts.optString("doneStyle") != "hide") items(d.optJSONArray("justDone")).forEach { list.add(Row(it.optString("id"), it.optString("title"), true, false, "")) }
        return list
    }

    private fun todo(design: String, rows: Int, headerFrac: Float) {
        val d = data ?: JSONObject()
        val list = todoRows()
        val title = opts.optString("title", "Today")
        val remaining = d.optInt("remaining", list.count { !it.done })
        val y0 = h * headerFrac; val rowH = (h - y0) / rows
        val l = pad; val r = w - pad; val hr = w - pad - actionInset
        val showCount = opts.bool("count", true); val checks = opts.bool("checks", true)
        fun rowIdFor(i: Int) = list.getOrNull(i)?.id
        for (i in 0 until rows) rowIds.add(if (design == "todo.focus") list.firstOrNull { !it.done }?.id ?: list.firstOrNull()?.id else rowIdFor(i))
        if (list.isEmpty()) {
            txt(if (d.optBoolean("empty")) "No tasks yet" else "All clear", w / 2, h / 2, 6.4f * u, tc, 700, Paint.Align.CENTER)
            txt(if (d.optBoolean("empty")) "Add one in the To-Do app" else "Nothing due", w / 2, h / 2 + 7 * u, 4.6f * u, muted, 500, Paint.Align.CENTER)
        }
        when (design) {
            "todo.checklist" -> {
                txt(title, l, y0 * .72f, 8f * u, tc, weight, italic = true, maxW = (hr - l) * .6f)
                if (showCount) txt("$remaining to do", hr, y0 * .7f, 4.6f * u, muted, 500, Paint.Align.RIGHT)
                val mx = l + 3 * u
                line(mx, y0 * .9f, mx, h - pad * .4f, accent, 1.5f * density)
                for (i in 0 until rows) {
                    val row = list.getOrNull(i); val y = y0 + rowH * i
                    line(mx, y + rowH, r, y + rowH, faint, 1f * density, false)
                    if (row != null) {
                        if (checks) check(mx + 7 * u, y + rowH / 2, min(2.6f * u, rowH * .3f), row.done)
                        txt(row.title, mx + 12 * u, y + rowH / 2 + 1.9f * u, 5.4f * u, if (row.done) muted else tc, weight, maxW = r - mx - 14 * u)
                    }
                }
            }
            "todo.cards" -> {
                txt(title, l, y0 * .7f, 7f * u, tc, 700, maxW = (hr - l) * .6f)
                if (showCount) { val cw = measure("$remaining", 4.2f * u) + 4 * u; rr(l + measure(title, 7f * u, 700) + 3 * u, y0 * .7f - 5 * u, l + measure(title, 7f * u, 700) + 3 * u + cw, y0 * .7f + 1.4f * u, 3 * u, accent); txt("$remaining", l + measure(title, 7f * u, 700) + 3 * u + cw / 2, y0 * .7f - .6f * u, 4.2f * u, bgSolid, 700, Paint.Align.CENTER) }
                for (i in 0 until rows) {
                    val row = list.getOrNull(i) ?: continue; val y = y0 + rowH * i
                    rr(l, y + 1 * density, r, y + rowH - 1 * density, 3.4f * u, faint)
                    rr(l, y + 1 * density, l + 1.1f * u, y + rowH - 1 * density, 0.5f * u, accent)
                    if (checks) check(l + 5.5f * u, y + rowH / 2, min(2.5f * u, rowH * .3f), row.done)
                    txt(row.title, l + 10 * u, y + rowH / 2 + 1.9f * u, 5.2f * u, if (row.done) muted else tc, 600, maxW = r - l - 12 * u)
                }
            }
            "todo.focus" -> {
                txt(title.uppercase(), l, y0 * .62f, 4.4f * u, muted, 600, spacing = .18f, maxW = hr - l)
                val t = list.firstOrNull { !it.done } ?: list.firstOrNull()
                if (t != null) {
                    if (checks) check(l + 4.5f * u, y0 + 6.5f * u, 4.5f * u, t.done)
                    wrap(t.title, l + (if (checks) 12 else 0) * u, y0 + 1.5f * u, r - l - (if (checks) 12 else 0) * u, (if (size == "small") 7.6f else 10.5f) * u, tc, 3, Layout.Alignment.ALIGN_NORMAL, 700, mult = 1.05f)
                }
                if (showCount) txt((if (remaining > 1) "+${remaining - 1} more · " else "") + "${d.optInt("doneToday")} done today", l, h - pad * .6f, 4.4f * u, muted)
            }
            else -> { // todo.ring
                val pct = if (d.optInt("total") > 0) d.optInt("doneToday") * 100f / d.optInt("total") else 100f
                val rad = y0 * .36f
                ring(l + rad, y0 * .5f, rad, 3.2f * u, pct, accent, alpha(tc, .25f))
                txt("$remaining", l + rad, y0 * .5f + 1.8f * u, 5f * u, tc, 800, Paint.Align.CENTER)
                txt(title, l + rad * 2 + 3 * u, y0 * .5f + 2.4f * u, 7f * u, tc, 700, maxW = hr - l - rad * 2 - 3 * u)
                for (i in 0 until rows) {
                    val row = list.getOrNull(i) ?: continue; val y = y0 + rowH * i
                    if (checks) check(l + 3 * u, y + rowH / 2, min(2.4f * u, rowH * .3f), row.done)
                    txt(row.title, l + 9 * u, y + rowH / 2 + 1.8f * u, 5.2f * u, if (row.done) muted else tc, 600, maxW = r - l - 10 * u)
                }
            }
        }
    }

    // ------------------------------------------------------------------- habits
    private fun habit(design: String, rows: Int, headerFrac: Float) {
        val d = data ?: JSONObject()
        val hs = items(d.optJSONArray("habits"))
        val title = opts.optString("title", "Habits")
        val y0 = h * headerFrac; val rowH = (h - y0) / rows; val l = pad; val r = w - pad; val hr = w - pad - actionInset
        val showStreak = opts.bool("streak", true)
        if (design == "habit.focus") {
            val x = hs.firstOrNull { !it.optBoolean("done") } ?: hs.firstOrNull()
            for (i in 0 until rows) rowIds.add(x?.optString("id"))
            if (x == null) { txt("No habits yet", w / 2, h / 2, 6.4f * u, tc, 700, Paint.Align.CENTER); return }
            val dia = min(w, h) * (if (size == "small") .34f else .3f)
            val cx = w / 2; val cy = h * .4f
            val numeric = x.optBoolean("numeric"); val pct = if (numeric) min(100.0, x.optDouble("value") / max(1.0, x.optDouble("target", 1.0)) * 100).toFloat() else if (x.optBoolean("done")) 100f else 0f
            ring(cx, cy, dia, 5.5f * u, pct, accent)
            if (x.optBoolean("done")) check(cx, cy, dia * .45f, true) else txt("${x.optInt("streak")}", cx, cy + 2.2f * u, 7f * u, tc, 800, Paint.Align.CENTER)
            txt(x.optString("title"), cx, h - pad * 1.5f - 5 * u, 5.6f * u, tc, 700, Paint.Align.CENTER, w - pad * 2)
            if (showStreak) txt("${x.optInt("streak")} day streak", cx, h - pad * 1.2f, 4f * u, muted, 500, Paint.Align.CENTER)
            return
        }
        txt(title, l, y0 * .7f, (if (design == "habit.streak") 7.4f else 6.4f) * u, tc, 700, maxW = (hr - l) * .6f, italic = false)
        if (opts.bool("summary", true)) txt("${d.optInt("done")}/${d.optInt("total")}", hr, y0 * .7f, 4.6f * u, muted, 500, Paint.Align.RIGHT)
        if (design == "habit.streak") line(l, y0 * .92f, r, y0 * .92f, tc, 1.5f * density, false)
        for (i in 0 until rows) rowIds.add(hs.getOrNull(i)?.optString("id"))
        if (hs.isEmpty()) txt("No habits yet", w / 2, h / 2 + 4 * u, 6f * u, muted, 600, Paint.Align.CENTER)
        for (i in 0 until rows) {
            val x = hs.getOrNull(i) ?: continue; val y = y0 + rowH * i; val cy = y + rowH / 2; val done = x.optBoolean("done")
            val rad = min(rowH * .36f, 4.6f * u)
            when (design) {
                "habit.rings" -> {
                    val pct = if (x.optBoolean("numeric")) min(100.0, x.optDouble("value") / max(1.0, x.optDouble("target", 1.0)) * 100).toFloat() else if (done) 100f else 0f
                    ring(l + rad, cy, rad, 2.2f * u, pct, accent, alpha(tc, .2f))
                    if (done) check(l + rad, cy, rad * .5f, true)
                    txt(x.optString("title"), l + rad * 2 + 3 * u, cy + 1.9f * u, 5.4f * u, tc, 700, maxW = r - l - rad * 2 - 14 * u)
                    if (showStreak) txt("${x.optInt("streak")}", r, cy + 1.9f * u, 5.4f * u, accent, 800, Paint.Align.RIGHT)
                }
                "habit.streak" -> {
                    txt(x.optString("title"), l, cy + 1.9f * u, 5.6f * u, if (done) muted else tc, weight, maxW = r - l - 22 * u)
                    if (showStreak) txt("${x.optInt("streak")}", r - 9 * u, cy + 2.4f * u, 7f * u, accent, 700, Paint.Align.RIGHT)
                    check(r - 3.4f * u, cy, min(3.2f * u, rowH * .34f), done)
                    line(l, y + rowH, r, y + rowH, faint, 1f * density, false)
                }
                else -> { // habit.week
                    txt(x.optString("title"), l, cy + 1.8f * u, 5.2f * u, tc, weight, maxW = r - l - 52 * u)
                    val week = x.optJSONArray("week"); val cell = min(rowH * .56f, 4.2f * u); val gapW = 1.6f * u
                    for (k in 0 until 7) {
                        val v = week?.optInt(k, -1) ?: -1
                        val cx = r - 10 * u - (6 - k) * (cell + gapW) - cell
                        rr(cx, cy - cell / 2, cx + cell, cy + cell / 2, cell * .28f, if (v == 1) accent else if (v == 0) faint else Color.TRANSPARENT)
                    }
                    check(r - 3.4f * u, cy, min(3.2f * u, rowH * .34f), done)
                }
            }
        }
    }

    // -------------------------------------------------------------------- goals
    private fun goal(design: String) {
        val gs = items(data?.optJSONArray("goals"))
        val title = opts.optString("title", "Goals")
        val l = pad; val r = w - pad
        if (gs.isEmpty()) { txt("No goals yet", w / 2, h / 2, 6.4f * u, tc, 700, Paint.Align.CENTER); txt("Create one in Goals", w / 2, h / 2 + 7 * u, 4.6f * u, muted, 500, Paint.Align.CENTER); return }
        val g0 = gs[0]
        fun gp(g: JSONObject) = g.optInt("progress").toFloat()
        fun ms(g: JSONObject) = g.optJSONObject("milestones")
        when (design) {
            "goal.bars" -> {
                txt(title.uppercase(), l, pad + 5 * u, 5.4f * u, muted, 600, spacing = .08f)
                val n = min(gs.size, if (size == "small") 2 else if (h > w * .8f) 5 else 3)
                val top = pad + 9 * u; val rh = (h - top - pad) / n
                for (i in 0 until n) {
                    val g = gs[i]; val y = top + rh * i
                    txt(g.optString("title"), l, y + rh * .4f, 5.4f * u, tc, 600, maxW = (r - l) * .75f)
                    if (opts.bool("percent", true)) txt("${g.optInt("progress")}%", r, y + rh * .4f, 5.4f * u, tc, 700, Paint.Align.RIGHT)
                    bar(l, y + rh * .6f, r - l, 2f * u, gp(g), col(g.optString("color"), prog))
                    val m = ms(g); if (size != "small" && opts.bool("milestones", true) && m != null && m.optInt("total") > 0) txt("${m.optInt("done")}/${m.optInt("total")} milestones", l, y + rh * .6f + 6.4f * u, 3.6f * u, muted)
                }
            }
            "goal.spotlight" -> {
                val dia = min(w, h) * (if (size == "medium") .3f else .27f)
                val cx = if (size == "medium") l + dia + 2 * u else w / 2; val cy = if (size == "medium") h / 2 else h * .4f
                ring(cx, cy, dia, 4.4f * u, gp(g0), col(g0.optString("color"), accent))
                txt("${g0.optInt("progress")}%", cx, cy + 2.6f * u, 7f * u, tc, 700, Paint.Align.CENTER)
                val tx = if (size == "medium") cx + dia + 8 * u else w / 2; val ta = if (size == "medium") Paint.Align.LEFT else Paint.Align.CENTER
                val ty = if (size == "medium") h * .42f else h - pad - 6 * u
                txt(g0.optString("title"), tx, ty, (if (size == "small") 5f else 7.6f) * u, tc, 700, ta, if (size == "medium") r - tx else w - pad * 2)
                val next = ms(g0)?.optString("next") ?: ""
                if (size == "medium" && next.isNotEmpty() && opts.bool("milestones", true)) txt("Next: $next", tx, ty + 7 * u, 4.4f * u, accent, 500, ta, r - tx, true)
            }
            "goal.roadmap" -> {
                txt(g0.optString("title"), l, pad + 6 * u, 7f * u, tc, 700, maxW = (r - l) * .72f)
                if (opts.bool("percent", true)) txt("${g0.optInt("progress")}%", r, pad + 7 * u, 9f * u, accent, 700, Paint.Align.RIGHT)
                val steps = items(ms(g0)?.optJSONArray("steps")); val n = max(2, min(if (steps.isEmpty()) 3 else steps.size, 6))
                val y = h * .56f; val step = (r - l) / n
                line(l + step / 2, y, r - step / 2, y, faint, 2f * density, false)
                var firstOpen = -1
                for (i in 0 until n) { val done = steps.getOrNull(i)?.optBoolean("done") ?: (g0.optInt("progress") >= (i + 1) * 100 / n); if (!done && firstOpen < 0) firstOpen = i }
                for (i in 0 until n) {
                    val done = steps.getOrNull(i)?.optBoolean("done") ?: (g0.optInt("progress") >= (i + 1) * 100 / n)
                    val cx = l + step * i + step / 2
                    circle(cx, y, 2.8f * u, if (done) accent else bgSolid); circle(cx, y, 2.8f * u, if (done || i == firstOpen) accent else faint, false, 2f * density)
                    if (size != "small") txt(steps.getOrNull(i)?.optString("title") ?: "", cx, y + 8 * u, 3.4f * u, if (done) tc else muted, 500, Paint.Align.CENTER, step - 2 * u)
                }
                val m = ms(g0); if (m != null && m.optInt("total") > 0 && opts.bool("milestones", true)) txt("${m.optInt("done")}/${m.optInt("total")} milestones", l, h - pad, 4f * u, muted)
            }
            else -> { // goal.trophy
                val dia = min(w, h) * (if (h > w * .8f) .2f else .27f); val cx = l + dia + 1 * u; val cy = h * .42f
                ring(cx, cy, dia, 5f * u, gp(g0), accent, alpha(tc, .25f))
                txt("${g0.optInt("progress")}%", cx, cy + 2.6f * u, 6.4f * u, tc, 800, Paint.Align.CENTER)
                txt(g0.optString("title"), cx, cy + dia + 7 * u, 4f * u, tc, 600, Paint.Align.CENTER, dia * 2 + 6 * u)
                val tx = cx + dia + 8 * u
                txt("ACHIEVEMENTS", tx, pad + 6 * u, 5f * u, muted, 700, spacing = .1f)
                val ach = ArrayList<String>(); gs.forEach { g -> items(g.optJSONArray("achievements")).forEach { ach.add(it.optString("title")) } }
                if (ach.isEmpty()) txt("None yet — keep going", tx, pad + 16 * u, 4.6f * u, muted)
                ach.take(if (h > w * .8f) 5 else 2).forEachIndexed { i, t ->
                    val y = pad + 16 * u + i * 8 * u; star(tx + 2.4f * u, y - 1.6f * u, 2.6f * u, accent); txt(t, tx + 7 * u, y, 5f * u, tc, 600, maxW = r - tx - 7 * u)
                }
            }
        }
    }

    private fun star(cx: Float, cy: Float, r: Float, color: Int) {
        val path = Path()
        for (i in 0 until 10) { val rad = if (i % 2 == 0) r else r * .45f; val a = -PI / 2 + i * PI / 5; val x = cx + (rad * cos(a)).toFloat(); val y = cy + (rad * sin(a)).toFloat(); if (i == 0) path.moveTo(x, y) else path.lineTo(x, y) }
        path.close(); p.reset(); p.isAntiAlias = true; p.color = color; p.style = Paint.Style.FILL; c.drawPath(path, p)
    }

    // ----------------------------------------------------------------- syllabus
    private fun syllabus(design: String) {
        val subs = items(data?.optJSONArray("subjects"))
        val l = pad; val r = w - pad; val title = opts.optString("title", "Syllabus")
        if (subs.isEmpty()) { txt("No syllabus yet", w / 2, h / 2, 6.4f * u, tc, 700, Paint.Align.CENTER); return }
        val tints = intArrayOf(accent, col("#6aa5ff", accent), col("#ff9f5a", accent))
        val pc = opts.bool("percent", true)
        when (design) {
            "syllabus.bars" -> {
                txt(title.uppercase(), l, pad + 5 * u, 5.4f * u, muted, 600, spacing = .08f)
                if (pc) txt("${data?.optInt("overall")}%", r, pad + 5 * u, 5.8f * u, tc, 700, Paint.Align.RIGHT)
                val top = pad + 9 * u; val rh = (h - top - pad) / subs.size
                subs.forEachIndexed { i, s ->
                    val y = top + rh * i
                    txt(s.optString("name"), l, y + rh * .42f, 5.4f * u, tc, weight)
                    txt((if (opts.bool("counts", true) && size != "small") "${s.optInt("done")}/${s.optInt("total")} · " else "") + (if (pc) "${s.optInt("pct")}%" else ""), r, y + rh * .42f, 5f * u, muted, 600, Paint.Align.RIGHT)
                    bar(l, y + rh * .6f, r - l, 2.4f * u, s.optInt("pct").toFloat(), tints[i % 3])
                }
            }
            "syllabus.rings" -> {
                val dia = min(w, h) * (if (h > w * .8f) .22f else .36f); val cx = l + dia + 2 * u; val cy = h / 2
                subs.take(3).forEachIndexed { i, s -> val rr = dia * (1f - i * .25f); ring(cx, cy, rr, dia * .17f, s.optInt("pct").toFloat(), tints[i % 3]) }
                val tx = cx + dia + 8 * u
                txt(title.uppercase(), tx, cy - subs.size * 4.6f * u, 4.6f * u, muted, 700, spacing = .14f)
                subs.forEachIndexed { i, s ->
                    val y = cy - subs.size * 4.6f * u + 8.6f * u + i * 7.4f * u
                    circle(tx + 1.5f * u, y - 1.7f * u, 1.5f * u, tints[i % 3]); txt(s.optString("name"), tx + 6 * u, y, 5.4f * u, tc, weight, maxW = r - tx - 22 * u)
                    if (pc) txt("${s.optInt("pct")}%", r, y, 5.4f * u, tc, 700, Paint.Align.RIGHT)
                }
            }
            "syllabus.columns" -> {
                txt(title.uppercase(), l, pad + 5 * u, 5f * u, alpha(tc, .7f), 700, spacing = .1f)
                val n = subs.size; val cw = (r - l) / n; val top = pad + 14 * u; val bottom = h - pad - 7 * u
                subs.forEachIndexed { i, s ->
                    val cx = l + cw * i + cw / 2; val tw = min(13 * u, cw * .5f)
                    if (pc) txt("${s.optInt("pct")}%", cx, top - 2 * u, 6f * u, tc, 700, Paint.Align.CENTER)
                    rr(cx - tw / 2, top, cx + tw / 2, bottom, tw / 3, faint)
                    val fh = max(tw / 3, (bottom - top) * s.optInt("pct") / 100f); rr(cx - tw / 2, bottom - fh, cx + tw / 2, bottom, tw / 3, tints[i % 3])
                    txt(s.optString("name").take(if (size == "small") 4 else 9), cx, h - pad - 1.2f * u, 4f * u, tc, 500, Paint.Align.CENTER)
                }
            }
            else -> { // syllabus.numbers
                txt(title.uppercase(), l, pad + 4.6f * u, 4.4f * u, muted, 600, spacing = .16f)
                txt("${data?.optInt("overall")}% overall", r, pad + 4.6f * u, 4.4f * u, muted, 600, Paint.Align.RIGHT)
                val cw = (r - l) / subs.size; val big = (if (size == "small") 15f else 24f) * u
                subs.forEachIndexed { i, s ->
                    val x = l + cw * i
                    txt("${s.optInt("pct")}", x, h - pad - 14 * u, big, tc, 800); txt("%", x + measure("${s.optInt("pct")}", big, 800) + .5f * u, h - pad - 14 * u, big * .35f, tc, 800)
                    txt(s.optString("name").take(if (size == "small") 4 else 10).uppercase(), x, h - pad - 8 * u, 3.8f * u, muted, 600, spacing = .12f)
                    bar(x, h - pad - 4 * u, cw - 3 * u, .9f * u, s.optInt("pct").toFloat(), prog)
                }
            }
        }
    }

    // ---------------------------------------------------------------- countdown
    private class Cd(val title: String, val target: Long, val days: Long, val valid: Boolean)

    private fun countdowns(now: Long): List<Cd> {
        val arr = opts.optJSONArray("countdowns")
        return items(arr).map { o ->
            val t = CountdownMath.target(o.optString("date"), zone)
            if (t == null) Cd(o.optString("title"), 0, 0, false)
            else Cd(o.optString("title"), t, ChronoUnit.DAYS.between(Instant.ofEpochMilli(now).atZone(zone).toLocalDate(), Instant.ofEpochMilli(t).atZone(zone).toLocalDate()), true)
        }
    }

    private fun countdown(design: String, now: Long) {
        val all = countdowns(now)
        val valid = all.filter { it.valid }
        val upcoming = valid.filter { it.days >= 0 }.sortedBy { it.target }
        val auto = opts.bool("auto", true)
        val primary = (if (auto) upcoming.firstOrNull() ?: valid.firstOrNull() else all.firstOrNull()) ?: Cd("Countdown", 0, 0, false)
        val others = (if (auto) upcoming else valid).filter { it !== primary }.take(3)
        val l = pad; val r = w - pad
        val showTitle = opts.bool("showTitle", true); val showLabel = opts.bool("showLabel", true); val showDate = opts.bool("showDate", true)
        val d = abs(primary.days)
        val today = primary.valid && primary.days == 0L
        val past = primary.valid && primary.days < 0
        val unitWord = if (d == 1L) "day" else "days"
        val custom = opts.optString("unitLabel", "")
        val unit = if (today) "" else if (past) "$unitWord ago" else if (custom.isNotEmpty()) custom else "$unitWord left"
        val weeksMode = opts.optString("unit") == "weeks" || (opts.optString("unit") == "auto" && d >= 60)
        val big = if (!primary.valid) "—" else if (today) opts.optString("doneText", "Today!") else if (weeksMode && d >= 7) "${d / 7}w" + (if (d % 7 != 0L) " ${d % 7}d" else "") else "$d"
        val dateFmt = when (opts.optString("dateFormat", "long")) { "short" -> "d MMM"; "numeric" -> "dd/MM/yyyy"; "iso" -> "yyyy-MM-dd"; else -> "EEE, d MMM yyyy" }
        val dateText = if (primary.valid) java.time.format.DateTimeFormatter.ofPattern(dateFmt).format(Instant.ofEpochMilli(primary.target).atZone(zone)) else ""
        val bigSize = if (today) 14f * u else (if (size == "small") 30f else 40f) * u
        when (design) {
            "countdown.minimal" -> {
                if (showTitle) txt(primary.title.uppercase(), l, pad + 5 * u, 5f * u, muted, 600, maxW = r - l, spacing = .14f)
                txt(big, l, h - pad - (if (showLabel) 9 else 2) * u, bigSize, tc, 800, spacing = -.04f)
                if (showLabel && unit.isNotEmpty()) txt(unit, l, h - pad - 1.5f * u, 5.6f * u, muted)
                if (size == "large") others.forEachIndexed { i, o -> txt(o.title, l, h * .5f + i * 7 * u, 4.8f * u, muted, 500, maxW = (r - l) * .7f); txt("${abs(o.days)}d", r, h * .5f + i * 7 * u, 4.8f * u, tc, 700, Paint.Align.RIGHT) }
            }
            "countdown.circle" -> {
                val wide = size == "medium"; val dia = min(w, h) * (if (wide) .36f else .3f)
                val cx = if (wide) l + dia + 2 * u else w / 2; val cy = if (wide || !showTitle) h / 2 else h * .4f
                ring(cx, cy, dia, 4.4f * u, if (!primary.valid) 0f else if (past) 100f else {
                    val created = inst.optString("createdAt"); val start = opts.optString("start")
                    val s0 = if (start.isNotEmpty()) CountdownMath.target(start, zone) else try { Instant.parse(created).toEpochMilli() } catch (_: Exception) { null }
                    if (s0 != null && primary.target > s0) (100f * (now - s0) / (primary.target - s0)).coerceIn(2f, 100f) else 0f
                }, prog)
                txt(if (today) big else "$d", cx, cy + 2.4f * u, (if (today) 7f else 12f) * u, tc, 800, Paint.Align.CENTER)
                if (showLabel && !today) txt(if (past) "ago" else "days", cx, cy + 8 * u, 3.6f * u, muted, 500, Paint.Align.CENTER)
                val tx = if (wide) cx + dia + 8 * u else w / 2; val ta = if (wide) Paint.Align.LEFT else Paint.Align.CENTER
                if (showTitle) txt(primary.title, tx, if (wide) h * .46f else h - pad - 1 * u, (if (wide) 7f else 5f) * u, tc, 700, ta, if (wide) r - tx else w - 2 * pad)
                if (showDate && wide) txt(dateText, tx, h * .46f + 7 * u, 4.6f * u, muted, 500, ta, r - tx)
            }
            "countdown.card" -> {
                if (showTitle) txt(primary.title, l, pad + 6 * u, (if (size == "small") 6f else 7.4f) * u, tc, 700, maxW = (r - l) * .7f)
                if (valid.isNotEmpty() && primary.valid && !today && d >= 7) txt("${d / 7} wk ${d % 7} d", r, pad + 6 * u, 4f * u, muted, 600, Paint.Align.RIGHT)
                val y = pad + 6 * u + (if (size == "small") 20 else 26) * u
                val bw = txt(big, l, y, (if (today) 12f else if (size == "small") 20f else 24f) * u, accent, 700)
                if (showLabel && unit.isNotEmpty()) txt(unit, l + bw + 2 * u, y, 5.4f * u, muted)
                if (showDate) txt(dateText, l, y + 7 * u, 4.8f * u, muted, 500, italic = true)
                bar(l, h - pad - 2f * u, r - l, 1.8f * u, if (past) 100f else 40f, prog)
            }
            else -> { // countdown.calendar
                val pw = (if (size == "small") 50f else 46f) * u; val ph = (if (size == "small") 58f else 66f) * u
                val px = if (size == "small") (w - pw) / 2 else l; val py = if (size == "small") pad else (h - ph) / 2
                rr(px, py, px + pw, py + ph, 5 * u, faint)
                val tdt = if (primary.valid) Instant.ofEpochMilli(primary.target).atZone(zone) else null
                c.save(); val clip = Path(); clip.addRoundRect(RectF(px, py, px + pw, py + ph), 5 * u, 5 * u, Path.Direction.CW); c.clipPath(clip)
                rr(px, py, px + pw, py + 10 * u, 0f, accent); c.restore()
                txt((tdt?.month?.name?.take(3) ?: "---"), px + pw / 2, py + 7.4f * u, 4.8f * u, Color.WHITE, 700, Paint.Align.CENTER, spacing = .12f)
                txt("${tdt?.dayOfMonth ?: "–"}", px + pw / 2, py + ph - 14 * u, 20f * u, tc, 800, Paint.Align.CENTER)
                txt((tdt?.dayOfWeek?.name?.take(3) ?: ""), px + pw / 2, py + ph - 4 * u, 4f * u, muted, 600, Paint.Align.CENTER)
                if (size != "small") {
                    val tx = px + pw + 8 * u
                    if (showTitle) txt(primary.title, tx, h * .42f, 6.4f * u, tc, 700, maxW = r - tx)
                    val bw = txt(big, tx, h * .42f + 14 * u, (if (today) 9f else 14f) * u, accent, 700)
                    if (showLabel && unit.isNotEmpty()) txt(unit, tx + bw + 2 * u, h * .42f + 14 * u, 4.8f * u, muted)
                } else if (showTitle) txt("$big ${unit}".trim(), w / 2, h - pad, 5f * u, accent, 700, Paint.Align.CENTER, w - 2 * pad)
            }
        }
    }

    // ------------------------------------------------------------------- clocks
    private fun analog(design: String, now: Long) {
        val z = Instant.ofEpochMilli(now).atZone(zone)
        val hAng = ((z.hour % 12) + z.minute / 60f) * 30f; val mAng = z.minute * 6f
        val side = min(w, h) * .96f; val cx = w / 2; val cy = h / 2; val R = side / 2; val k = side / 100f
        fun pt(deg: Float, rad: Float): Pair<Float, Float> { val a = Math.toRadians(deg.toDouble() - 90); return Pair(cx + (rad * k * cos(a)).toFloat(), cy + (rad * k * sin(a)).toFloat()) }
        // dial
        val bgOp = style.optInt("bgOpacity", 100) / 100f
        p.reset(); p.isAntiAlias = true
        if (style.optString("bgMode") == "gradient") p.shader = LinearGradient(cx - R, cy - R, cx + R, cy + R, col(style.optString("bg"), Color.BLACK), col(style.optString("bg2"), Color.DKGRAY), Shader.TileMode.CLAMP) else p.color = bgSolid
        p.alpha = (255 * bgOp).toInt(); c.drawCircle(cx, cy, R * .972f, p); p.shader = null
        val bw = style.optInt("borderWidth", 0) * density
        if (bw > 0) circle(cx, cy, R * .972f - bw / 2, col(style.optString("borderColor"), Color.GRAY), false, bw)
        val markers = opts.optString("markers", "lines"); val roman = design == "analog.classic"
        when (markers) {
            "lines" -> for (i in 0 until 60) { val major = i % 5 == 0; val (x1, y1) = pt(i * 6f, 43.5f); val (x2, y2) = pt(i * 6f, if (major) 38f else 41.4f); line(x1, y1, x2, y2, if (major) tc else muted, (if (major) 1.8f else .6f) * k, true) }
            "dots" -> for (i in 0 until 12) { val (x, y) = pt(i * 30f, 39f); circle(x, y, (if (i % 3 == 0) 2f else 1.2f) * k, if (i % 3 == 0) accent else tc) }
            "numerals" -> { val rom = arrayOf("XII", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI"); for (i in 0 until 12) { val (x, y) = pt(i * 30f, 36f); txt(if (roman) rom[i] else "${if (i == 0) 12 else i}", x, y + 3.2f * k, (if (roman) 7.4f else 9f) * k, tc, weight, Paint.Align.CENTER) } }
        }
        val label = opts.optString("label", "")
        if (opts.bool("showLabel", true) && label.isNotEmpty()) txt(label.uppercase(), cx, cy + (if (design == "analog.orbit") 40f else 20f) * k, 4.2f * k, muted, 600, Paint.Align.CENTER, spacing = .1f)
        val dateTxt = java.time.format.DateTimeFormatter.ofPattern(when (opts.optString("dateFormat", "short")) { "long" -> "EEE, d MMM"; "day" -> "d"; "iso" -> "yyyy-MM-dd"; else -> "EEE d" }).format(z)
        fun hand(deg: Float, from: Float, to: Float, color: Int, width: Float) { val (x1, y1) = pt(deg, from); val (x2, y2) = pt(deg, to); line(x1, y1, x2, y2, color, width * k) }
        when (design) {
            "analog.classic" -> {
                if (opts.bool("showDate", true)) txt(dateTxt, cx, cy - 16 * k, 4.6f * k, muted, 500, Paint.Align.CENTER)
                hand(hAng, -4f, 26f, tc, 3.2f); hand(mAng, -5f, 40f, tc, 2f)
            }
            "analog.minimal" -> {
                if (opts.bool("showDate", true)) txt(dateTxt.uppercase(), cx, cy - 14 * k, 4.4f * k, muted, 500, Paint.Align.CENTER, spacing = .08f)
                hand(hAng, 0f, 23f, tc, 2.2f); hand(mAng, 0f, 36f, tc, 1.2f)
            }
            "analog.modern" -> {
                if (opts.bool("showDate", true)) { rr(cx + 14 * k, cy - 4 * k, cx + 27 * k, cy + 4 * k, 1.6f * k, faint); txt("${z.dayOfMonth}", cx + 20.5f * k, cy + 2 * k, 5.4f * k, tc, 700, Paint.Align.CENTER) }
                hand(hAng, 0f, 24f, tc, 4.8f); hand(mAng, 0f, 40f, tc, 3.2f); hand(mAng, 26f, 40f, accent, 3.2f)
            }
            else -> { // analog.orbit
                val sec = z.second * 6f
                listOf(Triple(41f, sec, 2.2f), Triple(31f, mAng, 3.6f), Triple(20f, hAng, 5f)).forEachIndexed { i, (rad, deg, dot) ->
                    circle(cx, cy, rad * k, faint, false, (if (i == 2) 1.2f else .7f) * k)
                    val (x, y) = pt(if (i == 0) 0f else deg, rad); circle(x, y, dot * k, if (i == 1) tc else accent)
                }
                txt("${z.hour}:${"%02d".format(z.minute)}", cx, cy + 2.4f * k, 7f * k, tc, 700, Paint.Align.CENTER)
                if (opts.bool("showDate", true)) txt(dateTxt.uppercase(), cx, cy + 8.6f * k, 3.6f * k, muted, 500, Paint.Align.CENTER, spacing = .08f)
            }
        }
        if (design != "analog.orbit") { circle(cx, cy, 2.6f * k, accent); circle(cx, cy, 1f * k, tc) }
    }

    private fun fmtDate(z: ZonedDateTime, pattern: String): String {
        val days = arrayOf("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
        val months = arrayOf("January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December")
        val tokens = mapOf("EEEE" to days[z.dayOfWeek.value - 1], "EEE" to days[z.dayOfWeek.value - 1].take(3), "MMMM" to months[z.monthValue - 1], "MMM" to months[z.monthValue - 1].take(3),
            "yyyy" to "${z.year}", "yy" to "${z.year % 100}".padStart(2, '0'), "MM" to "%02d".format(z.monthValue), "M" to "${z.monthValue}", "dd" to "%02d".format(z.dayOfMonth), "d" to "${z.dayOfMonth}")
        return Regex("\\[([^\\]]*)]|EEEE|EEE|MMMM|MMM|yyyy|yy|MM|M|dd|d").replace(pattern) { m -> if (m.groupValues[1].isNotEmpty() || m.value.startsWith("[")) m.groupValues[1] else tokens[m.value] ?: m.value }
    }

    private fun digital(design: String, now: Long) {
        val z = Instant.ofEpochMilli(now).atZone(zone)
        val h12 = opts.bool("hour12", false); val hh = if (h12) "${if (z.hour % 12 == 0) 12 else z.hour % 12}" else "%02d".format(z.hour)
        val mm = "%02d".format(z.minute); val ampm = if (z.hour < 12) "AM" else "PM"
        val l = pad; val r = w - pad
        val dateText = fmtDate(z, opts.optString("dateFormat", "EEE, d MMM")); val showDate = opts.bool("showDate", true)
        val label = if (opts.bool("showLabel", true)) opts.optString("label", "") else ""
        val showAp = h12 && opts.bool("showAmPm", true)
        val big = (if (size == "small") 27f else if (size == "medium") 42f else 44f) * u
        when (design) {
            "digital.flip" -> {
                val tw = measure("00", big, 800) + 5 * u; val th = big * 1.25f; val gap = 4 * u
                val total = tw * 2 + gap + 4 * u; val x0 = w / 2 - total / 2; val top = h / 2 - th / 2 - (if (showDate) 2 else 0) * u
                if (label.isNotEmpty()) txt(label.uppercase(), w / 2, top - 3 * u, 4.4f * u, muted, 600, Paint.Align.CENTER, spacing = .14f)
                listOf(hh.padStart(2, '0') to x0, mm to x0 + tw + gap + 4 * u).forEach { (t, x) -> rr(x, top, x + tw, top + th, 3.4f * u, alpha(tc, .1f)); line(x, top + th / 2, x + tw, top + th / 2, bgSolid, 2f * density, false); txt(t, x + tw / 2, top + th * .74f, big, tc, 800, Paint.Align.CENTER) }
                txt(":", x0 + tw + gap / 2 + 2 * u, top + th * .72f, big * .6f, accent, 800, Paint.Align.CENTER)
                if (showAp) txt(ampm, x0 + total + 1 * u, top + th, 5f * u, accent, 700, Paint.Align.RIGHT)
                if (showDate) txt(dateText, w / 2, top + th + 7 * u, 5f * u, muted, 500, Paint.Align.CENTER)
            }
            "digital.minimal" -> {
                if (label.isNotEmpty()) txt(label.uppercase(), l, h * .22f, 4.6f * u, muted, 600, spacing = .16f)
                val bw = txt("$hh:$mm", l, h * .62f, big * 1.05f, tc, style.optInt("fontWeight", 300), spacing = -.05f)
                if (showAp) txt(ampm, l + bw + 2 * u, h * .62f, big * .22f, accent, 700)
                if (showDate) txt(dateText, l, h * .62f + 9 * u, 5.4f * u, muted)
            }
            "digital.display" -> {
                val bw = measure("88:88", big * .95f, 700, "mono"); val bh = big * 1.9f
                val x0 = w / 2 - bw / 2 - 5 * u; val y0 = h / 2 - bh / 2
                rr(x0, y0, x0 + bw + 10 * u, y0 + bh, 2.4f * u, Color.argb(80, 0, 0, 0)); strokeRR(x0, y0, x0 + bw + 10 * u, y0 + bh, 2.4f * u, faint, 1f * density)
                txt("88:88", w / 2, y0 + bh * .64f, big * .95f, alpha(tc, .1f), 700, Paint.Align.CENTER, font = "mono")
                txt("$hh:$mm", w / 2, y0 + bh * .64f, big * .95f, tc, 700, Paint.Align.CENTER, font = "mono")
                if (showDate) txt(dateText.uppercase(), x0 + 4 * u, y0 + bh - 3 * u, 4f * u, alpha(tc, .8f), 600, font = "mono")
                if (showAp) txt(ampm, x0 + bw + 6 * u, y0 + bh - 3 * u, 4f * u, tc, 700, Paint.Align.RIGHT, font = "mono")
                if (label.isNotEmpty()) txt(label.uppercase(), w / 2, y0 - 2 * u, 4f * u, muted, 600, Paint.Align.CENTER, font = "mono")
            }
            else -> { // digital.editorial
                val kick = if (label.isNotEmpty()) label else fmtDate(z, "EEEE")
                txt(kick.uppercase(), l, pad + 4.4f * u, 4.4f * u, accent, 700, spacing = .22f); line(l, pad + 7 * u, r, pad + 7 * u, tc, 1f * density, false)
                val bw = txt("$hh:$mm", l, h - pad - (if (showDate) 9 else 2) * u, big * .95f, tc, 600, spacing = -.035f)
                if (showAp) txt(ampm.lowercase(), l + bw + 2 * u, h - pad - (if (showDate) 9 else 2) * u, big * .22f, tc, 400, italic = true)
                if (showDate) txt(dateText, l, h - pad - 1 * u, 5f * u, muted, 500, italic = true)
            }
        }
    }

    // -------------------------------------------------------------------- quote
    private fun hash32(s: String): Int { var hv = -2128831035; for (ch in s) { hv = hv xor ch.code; hv *= 16777619 }; return hv }

    private fun quote(design: String, now: Long) {
        val qs = items(opts.optJSONArray("quotes"))
        var pool = qs
        if (opts.optBoolean("favOnly") && qs.any { it.optBoolean("fav") }) pool = qs.filter { it.optBoolean("fav") }
        val l = pad; val r = w - pad
        if (pool.isEmpty()) { txt("No quotes yet", w / 2, h / 2, 6.4f * u, tc, 700, Paint.Align.CENTER); return }
        val mins = opts.optString("rotate", "0").toLongOrNull() ?: 0L
        val localMillis = now + zone.rules.getOffset(Instant.ofEpochMilli(now)).totalSeconds * 1000L
        val slot = if (mins > 0) Math.floorDiv(localMillis, mins * 60000L) else 0L
        val idx = if (opts.optString("order") == "sequential") (slot % pool.size).toInt()
        else (((((slot + 1).toInt()) * -1640531535) xor hash32(inst.optString("id"))).toLong() and 0xFFFFFFFFL).rem(pool.size.toLong()).toInt()
        val q = pool[idx]; val text = q.optString("text"); val author = q.optString("author")
        val k = (if (text.length < 50) 1f else if (text.length < 90) .82f else if (text.length < 140) .68f else .56f) * (if (size == "small") .74f else if (size == "large") 1.12f else 1f)
        val italic = opts.optBoolean("italic"); val marks = opts.bool("showMarks", true); val showAuthor = opts.bool("showAuthor", true)
        when (design) {
            "quote.editorial" -> {
                rr(l, pad + .5f * u, l + 10 * u, pad + 1.2f * u, 0f, accent)
                val body = (if (marks) "“" else "") + text + (if (marks) "”" else "")
                wrap(body, l, pad + 6 * u, r - l, 11f * k * u, tc, if (size == "large") 8 else 4, Layout.Alignment.ALIGN_NORMAL, italic = italic, mult = 1.0f)
                if (showAuthor && author.isNotEmpty()) txt(author.uppercase(), l, h - pad, 4.6f * u, accent, 600, spacing = .16f, maxW = r - l)
            }
            "quote.postcard" -> {
                if (marks && size != "small") txt("“", w / 2, pad + 12 * u, 18f * u, accent, 400, Paint.Align.CENTER, font = "serif")
                wrap(text, l, h * (if (marks && size != "small") .3f else .2f), r - l, 9.6f * k * u, tc, if (size == "large") 6 else 3, Layout.Alignment.ALIGN_CENTER, italic = italic, mult = 1.1f)
                if (showAuthor && author.isNotEmpty()) txt("—  $author  —", w / 2, h - pad, 4.4f * u, accent, 500, Paint.Align.CENTER, r - l)
            }
            "quote.plain" -> {
                wrap((if (marks) "“" else "") + text + (if (marks) "”" else ""), l, pad + 2 * u, r - l, 8.6f * k * u, tc, if (size == "large") 8 else 5, Layout.Alignment.ALIGN_NORMAL, italic = italic, mult = 1.25f)
                if (showAuthor && author.isNotEmpty()) txt(author, l, h - pad, 4.4f * u, muted, 500, maxW = r - l)
            }
            else -> { // quote.poster
                wrap(text, l, pad, r - l, 12.4f * k * u, tc, if (size == "large") 7 else 4, Layout.Alignment.ALIGN_NORMAL, 800, italic, mult = .98f, upper = true)
                if (showAuthor && author.isNotEmpty()) { val tw = min(measure(author.uppercase(), 4.2f * u, 700) + 5.2f * u, (r - l) * .8f); rr(l, h - pad - 6.4f * u, l + tw, h - pad, 3.2f * u, accent); txt(author.uppercase(), l + 2.6f * u, h - pad - 2f * u, 4.2f * u, bgSolid, 700, maxW = tw - 5 * u) }
            }
        }
    }

    // ------------------------------------------------------------ time progress
    private class Prog(val id: String, val name: String, val pct: Float, val remainingMs: Long)

    private fun periods(now: Long): List<Prog> {
        val z = Instant.ofEpochMilli(now).atZone(zone)
        val day0 = z.toLocalDate().atStartOfDay(zone)
        val ws = when (opts.optString("weekStart", "monday")) { "sunday" -> DayOfWeek.SUNDAY; "saturday" -> DayOfWeek.SATURDAY; else -> DayOfWeek.MONDAY }
        val week0 = z.toLocalDate().with(TemporalAdjusters.previousOrSame(ws)).atStartOfDay(zone)
        val month0 = z.toLocalDate().withDayOfMonth(1).atStartOfDay(zone)
        val year0 = z.toLocalDate().withDayOfYear(1).atStartOfDay(zone)
        fun mk(id: String, name: String, a: ZonedDateTime, b: ZonedDateTime): Prog {
            val total = b.toInstant().toEpochMilli() - a.toInstant().toEpochMilli(); val el = (now - a.toInstant().toEpochMilli()).coerceIn(0, total)
            return Prog(id, name, if (total > 0) 100f * el / total else 0f, total - el)
        }
        val all = mapOf("day" to mk("day", "Today", day0, day0.plusDays(1)), "week" to mk("week", "Week", week0, week0.plusWeeks(1)),
            "month" to mk("month", z.month.name.lowercase().replaceFirstChar { it.uppercase() }, month0, month0.plusMonths(1)), "year" to mk("year", "${z.year}", year0, year0.plusYears(1)))
        val ids = items(null).let { opts.optJSONArray("periods")?.let { a -> (0 until a.length()).map { a.optString(it) } } ?: listOf("day", "week", "month", "year") }
        return ids.mapNotNull { all[it] }.ifEmpty { listOf(all.getValue("day")) }
    }

    private fun remaining(ms: Long): String { val m = max(0L, ms / 60000); val d = m / 1440; val hh = m % 1440 / 60; val mi = m % 60; return if (d >= 1) "${d}d ${hh}h" else if (hh >= 1) "${hh}h ${"%02d".format(mi)}m" else "${mi}m" }

    private fun timeProgress(design: String, now: Long) {
        val ps = periods(now); val l = pad; val r = w - pad
        val showPct = opts.bool("showPercent", true); val showLabels = opts.bool("showLabels", true); val showRem = opts.bool("showRemaining", true)
        when (design) {
            "timeprogress.rings" -> {
                val n = ps.size; val cols = if (size == "medium") n else min(2, n); val rowsN = (n + cols - 1) / cols
                val cw = (r - l) / cols; val ch = (h - 2 * pad) / rowsN
                ps.forEachIndexed { i, pr ->
                    val cx = l + cw * (i % cols) + cw / 2; val cy = pad + ch * (i / cols) + ch * (if (showLabels) .42f else .5f); val rad = min(cw * .4f, ch * (if (showLabels) .34f else .42f))
                    ring(cx, cy, rad, rad * .22f, pr.pct, prog)
                    if (showPct) txt("${pr.pct.toInt()}%", cx, cy + rad * .16f, rad * .5f, tc, 700, Paint.Align.CENTER)
                    if (showLabels) txt(pr.name.uppercase(), cx, pad + ch * (i / cols) + ch * .92f, 3.8f * u, muted, 600, Paint.Align.CENTER, cw, spacing = .1f)
                }
            }
            "timeprogress.bars" -> {
                val rh = (h - 2 * pad) / ps.size
                ps.forEachIndexed { i, pr ->
                    val y = pad + rh * i
                    if (showLabels) txt(pr.name, l, y + rh * .42f, (if (size == "small") 4.8f else 5.4f) * u, tc, 700)
                    val right = (if (showRem && size != "small") remaining(pr.remainingMs) + " left · " else "") + (if (showPct) "${pr.pct.toInt()}%" else "")
                    txt(right, r, y + rh * .42f, (if (size == "small") 4.8f else 5.4f) * u, muted, 600, Paint.Align.RIGHT)
                    bar(l, y + rh * .62f, r - l, (if (size == "small") 1.6f else 2.2f) * u, pr.pct, prog)
                }
            }
            "timeprogress.grid" -> {
                val per = opts.optString("gridPeriod", "year"); val pr = ps.firstOrNull { it.id == per } ?: periods(now).first()
                val all = periods(now); val z = Instant.ofEpochMilli(now).atZone(zone)
                val use = when (per) { "day" -> all.firstOrNull { it.id == "day" }; "month" -> all.firstOrNull { it.id == "month" }; else -> all.firstOrNull { it.id == "year" } } ?: pr
                val total = when (per) { "day" -> 24; "month" -> z.toLocalDate().lengthOfMonth(); else -> 52 }; val cols = if (per == "year") 13 else 8
                val filled = use.pct / 100f * total
                if (showPct) txt("${use.pct.toInt()}%", l, h / 2 + 2 * u, (if (size == "small") 15f else 18f) * u, tc, 700)
                if (showLabels) txt(use.name.uppercase(), l, h / 2 + 9 * u, 4.4f * u, muted, 600, spacing = .1f)
                if (showRem) txt(remaining(use.remainingMs) + " left", l, h / 2 + 15 * u, 4f * u, muted)
                val gx = l + (if (size == "small") 30 else 34) * u; val rowsN = (total + cols - 1) / cols
                val cell = min((r - gx) / cols, (h - 2 * pad) / rowsN); val gw = cell * cols; val gy = h / 2 - cell * rowsN / 2
                for (i in 0 until total) { val f = (filled - i).coerceIn(0f, 1f); val cx = gx + (r - gx - gw) / 2 + cell * (i % cols) + cell / 2; val cy = gy + cell * (i / cols) + cell / 2; circle(cx, cy, cell * .36f, faint); if (f > 0f) circle(cx, cy, cell * .36f * (.4f + .6f * f), prog) }
            }
            else -> { // timeprogress.type
                val first = ps.first()
                val bw = txt("${first.pct.toInt()}", l, pad + (if (size == "small") 24 else 33) * u, (if (size == "small") 24f else 33f) * u, tc, 700, spacing = -.05f)
                txt("%", l + bw + 1 * u, pad + (if (size == "small") 24 else 33) * u, 10f * u, accent, 700)
                if (showLabels) { txt("OF THE ${first.id.uppercase()}", r, pad + 6 * u, 4.2f * u, accent, 700, Paint.Align.RIGHT, spacing = .2f); if (showRem) txt(remaining(first.remainingMs) + " left", r, pad + 12 * u, 3.8f * u, muted, 500, Paint.Align.RIGHT) }
                val rest = ps.drop(1)
                if (rest.isNotEmpty()) { line(l, h - pad - 15 * u, r, h - pad - 15 * u, tc, 1f * density, false); val cw = (r - l) / rest.size
                    rest.forEachIndexed { i, pr -> txt("${pr.pct.toInt()}%", l + cw * i, h - pad - 4 * u, (if (size == "small") 7f else 9f) * u, tc, 700); if (showLabels) txt(pr.id.uppercase(), l + cw * i, h - pad + 0.5f * u - 0f, 3.4f * u, muted, 600, spacing = .14f) } }
            }
        }
    }
}
