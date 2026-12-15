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

    companion object {
        /**
         * Rows + header share for the older list designs (checklist / cards / minimal / habits), derived from the
         * real widget size in design units instead of a fixed 4 / 8 grid: ≈ 11 units per row under a 17 unit header.
         */
        fun legacyGrid(instance: JSONObject, wPx: Int, hPx: Int): Pair<Int, Float> {
            val st = instance.optJSONObject("style")
            val k = if (instance.optInt("v", 1) >= 2) instance.optDouble("k", 1.0).toFloat() else 1f
            val u = min(wPx, hPx) / 100f * ((st?.optDouble("fontSize", 100.0) ?: 100.0).toFloat() / 100f) * k
            val hU = hPx / max(.01f, u)
            val rows = ((hU - 17f) / 11f).toInt().coerceIn(1, 8)
            return Pair(rows, min(.3f, 17f / hU))
        }
    }

    /** Result of one draw: the bitmap plus which item each tappable list row belongs to. */
    class Result(val bitmap: Bitmap, val rowIds: List<String?>, val zones: List<Zone>)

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
    private var fontKey = "sans"
    private var weight = 500
    private var align = "left"
    private lateinit var inst: JSONObject
    private lateinit var opts: JSONObject
    private lateinit var style: JSONObject
    private var data: JSONObject? = null
    private var size = "medium"
    /** V2 configs are in design units (same as the web renderer); V1 snapshots keep the old dp reading. */
    private var v2 = false
    private var spec: JSONObject? = null
    private var accent2 = Color.BLUE
    // The widget measured in design units (the same W / H / pad the web renderer lays out with).
    private val wU get() = w / u
    private val hU get() = h / u
    private val padU get() = pad / u
    private val rowIds = ArrayList<String?>()
    private val p = Paint(Paint.ANTI_ALIAS_FLAG)
    private val zone: ZoneId = ZoneId.systemDefault()

    // ------------------------------------------------------------------ helpers
    private fun col(s: String?, d: Int): Int = try { Color.parseColor(s) } catch (_: Exception) { d }
    private fun alpha(color: Int, a: Float): Int = Color.argb((255 * a).toInt().coerceIn(0, 255), Color.red(color), Color.green(color), Color.blue(color))
    private val muted get() = alpha(tc, .62f)
    private val faint get() = alpha(tc, .14f)   // same as the web renderer's --gw-faint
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
            circle(cx, cy, r, accent2)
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
        c = Canvas(bmp); rowIds.clear(); zones.clear()
        v2 = instance.optInt("v", 1) >= 2; spec = instance.optJSONObject("spec")
        val kScale = if (v2) instance.optDouble("k", 1.0).toFloat() else 1f
        u = min(w, h) / 100f * (style.optDouble("fontSize", 100.0).toFloat() / 100f) * kScale
        pad = if (v2) style.optDouble("padding", 6.5).toFloat() * u else style.optInt("padding", 14) * density
        tc = col(style.optString("text"), Color.WHITE); accent = col(style.optString("accent"), Color.BLUE)
        accent2 = col(style.optString("accent2"), accent)
        val pg = style.optString("progress", ""); prog = if (pg.isEmpty()) accent2 else col(pg, accent2)
        bgSolid = col(style.optString("bg"), Color.BLACK)
        fontKey = style.optString("font", "sans"); weight = style.optInt("fontWeight", 500); align = style.optString("align", "left")
        val type = instance.optString("type")
        drawBackground()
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
        // The provider binds three real buttons over this strip; draw them so the bitmap agrees.
        if (type == "todo" || type == "habit") drawWidgetActions()
        if (zones.isEmpty() && (type == "todo" || type == "habit")) {
            zones.add(Zone(legacyY0.toInt(), null))
            for (i in 0 until rowIds.size) zones.add(Zone(legacyRowH.toInt(), rowIds[i]))
        }
        return Result(bmp, ArrayList(rowIds), ArrayList(zones))
    }

    companion object {
        /** Width of one header action slot; the layout uses the same 46dp buttons. */
        const val ACTION_SLOT_DP = 46f
    }

    /** Settings · Refresh · Add, drawn exactly where the provider's three tap zones sit. */
    private fun drawWidgetActions() {
        val slot = ACTION_SLOT_DP * density
        val bandTop = 4f * density
        val bandH = 48f * density
        val right = w - 4f * density
        val cy = bandTop + bandH / 2f
        val radius = min(slot * .27f, bandH * .34f)
        val thin = 1.5f * density
        val ink = alpha(tc, .9f)
        // A soft plate keeps the glyphs readable over any design underneath.
        rr(right - slot * 3, bandTop, right, bandTop + bandH, bandH * .48f, alpha(Color.BLACK, .32f))
        val first = right - slot * 3 + slot / 2f
        // Settings: gear (ring + teeth + hub).
        val gear = radius * .52f
        ring(first, cy, gear, thin, 100f, ink, alpha(tc, .4f))
        for (i in 0 until 8) {
            val a = i * PI / 4
            line(first + (gear * .8f * cos(a)).toFloat(), cy + (gear * .8f * sin(a)).toFloat(),
                 first + (gear * 1.42f * cos(a)).toFloat(), cy + (gear * 1.42f * sin(a)).toFloat(), ink, thin * 1.6f)
        }
        circle(first, cy, gear * .28f, ink)
        // Refresh: closed arc + arrow head.
        val rx = first + slot
        p.reset(); p.isAntiAlias = true; p.style = Paint.Style.STROKE; p.strokeWidth = thin * 1.7f; p.color = ink; p.strokeCap = Paint.Cap.ROUND
        c.drawArc(RectF(rx - gear * 1.2f, cy - gear * 1.2f, rx + gear * 1.2f, cy + gear * 1.2f), 45f, 285f, false, p)
        val tipA = 45.0 * PI / 180.0
        val tipX = rx + (gear * 1.2f * cos(tipA)).toFloat(); val tipY = cy - (gear * 1.2f * sin(tipA)).toFloat()
        val head = Path().apply {
            moveTo(tipX + gear * .5f, tipY - gear * .04f)
            lineTo(tipX - gear * .3f, tipY - gear * .32f)
            lineTo(tipX - gear * .02f, tipY + gear * .5f)
            close()
        }
        p.reset(); p.isAntiAlias = true; p.style = Paint.Style.FILL; p.color = ink; c.drawPath(head, p)
        // Add: plus.
        val px = first + slot * 2
        val arm = radius * .8f
        line(px - arm, cy, px + arm, cy, ink, thin * 2f)
        line(px, cy - arm, px, cy + arm, ink, thin * 2f)
    }

    private fun drawBackground() {
        // V2: the radius is in cqmin-style units (a share of the smaller side), exactly like the CSS --gw-r
        val radius = cornerRadius()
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


    // -------------------------------------------------------------- shared metrics
    /** Spec value shared with the web renderer (registry.LAYOUT_SPEC); falls back to the same defaults. */
    private fun sp(group: String, key: String, d: Double): Float = (spec?.optJSONObject(group)?.optDouble(key, d) ?: d).toFloat()

    /** Baseline of a line box of height [lh] whose font size is [f] (font metrics ≈ CSS content-area centring). */
    private fun base(top: Float, lh: Float, f: Float) = top + lh / 2f + .345f * f

    private fun lum(color: Int): Double {
        fun f(c: Int): Double { val x = c / 255.0; return if (x <= 0.03928) x / 12.92 else Math.pow((x + 0.055) / 1.055, 2.4) }
        return 0.2126 * f(Color.red(color)) + 0.7152 * f(Color.green(color)) + 0.0722 * f(Color.blue(color))
    }
    private fun readable(bg: Int) = if (lum(bg) > 0.42) Color.parseColor("#111216") else Color.WHITE
    private val primaryC get() = col(style.optString("primary"), accent)
    private val onPrimary get() = style.optString("headerText").let { if (it.isNotEmpty()) col(it, Color.WHITE) else readable(primaryC) }
    private val iconC get() = style.optString("iconColor").let { if (it.isNotEmpty()) col(it, onPrimary) else onPrimary }

    /** Colour parser that also understands CSS #rrggbbaa. */
    private fun colA(s: String?, d: Int): Int {
        if (s.isNullOrEmpty()) return d
        return try {
            if (s.length == 9 && s[0] == '#') Color.parseColor("#" + s.substring(7, 9) + s.substring(1, 7)) else Color.parseColor(s)
        } catch (_: Exception) { d }
    }

    private fun cornerRadius(): Float = min(if (v2) style.optDouble("radius", 14.0).toFloat() * min(w, h) / 100f else style.optInt("radius", 22) * density, min(w, h) / 2)

    /** One vertical tap zone of the launcher widget (height in px; item = to-do / habit id, null = open the app). */
    class Zone(val heightPx: Int, val itemId: String?)
    private val zones = ArrayList<Zone>()
    private var legacyY0 = 0f
    private var legacyRowH = 0f

    private class Circle(val stack: Boolean, val dia: Float, val numF: Float, val unitF: Float, val showUnit: Boolean, val gap: Float,
                         val titleF: Float, val dateF: Float)

    /** Countdown ring layout in design units — the same formulas as registry.circleMetrics (web). */
    private fun circleMetrics(showTitle: Boolean, showLabel: Boolean, digits: Int, done: Boolean): Circle {
        fun s(k: String, d: Double) = sp("circle", k, d)
        val aw = wU - 2 * padU; val ah = hU - 2 * padU
        val stack = size != "medium"
        var dia = if (!stack) min(ah, aw * s("rowMaxW", .42))
                  else min(aw * s("stackMaxW", .9), ah - (if (showTitle) s("titleReserve", 9.5) else 0f))
        dia = max(20f, dia)
        val glyph = s("glyphW", .58); val n = max(1, digits)
        val numF = if (done) min(dia * s("doneRatio", .2), dia * s("numFit", .62) / (max(3, n) * glyph * 1.05f))
                   else min(dia * s("numRatio", .46), dia * s("numFit", .62) / (n * glyph))
        val unitF = min(s("unitMax", 9.0), max(s("unitMin", 4.2), numF * s("unitRatio", .27)))
        val showUnit = showLabel && !done && (numF + unitF * (1 + s("unitGap", .06))) <= dia * .7f
        return Circle(stack, dia, numF, unitF, showUnit, unitF * s("unitGap", .06), if (!stack) 7.4f else if (size == "small") 5.8f else 6.6f, 4.8f)
    }

    private fun strikeLine(x: Float, y: Float, wd: Float, color: Int) = line(x, y, x + wd, y, color, max(1f, .5f * u), false)

    // ------------------------------------------------------------- toolbar icons
    private fun iconPlus(cx: Float, cy: Float, s: Float, color: Int) { val a = 7f * s; line(cx - a, cy, cx + a, cy, color, 2f * s); line(cx, cy - a, cx, cy + a, color, 2f * s) }
    private fun iconRefresh(cx: Float, cy: Float, s: Float, color: Int) {
        p.reset(); p.isAntiAlias = true; p.style = Paint.Style.STROKE; p.strokeWidth = 2f * s; p.color = color; p.strokeCap = Paint.Cap.ROUND
        val r = 7.5f * s
        c.drawArc(RectF(cx - r, cy - r, cx + r, cy + r), 200f, 150f, false, p); c.drawArc(RectF(cx - r, cy - r, cx + r, cy + r), 20f, 150f, false, p)
        line(cx + 8f * s, cy - 8f * s, cx + 8f * s, cy - 3f * s, color, 2f * s); line(cx + 8f * s, cy - 3f * s, cx + 3f * s, cy - 3f * s, color, 2f * s)
        line(cx - 8f * s, cy + 8f * s, cx - 8f * s, cy + 3f * s, color, 2f * s); line(cx - 8f * s, cy + 3f * s, cx - 3f * s, cy + 3f * s, color, 2f * s)
    }
    private fun iconGear(cx: Float, cy: Float, s: Float, color: Int) {
        p.reset(); p.isAntiAlias = true; p.style = Paint.Style.STROKE; p.strokeWidth = 2f * s; p.color = color; p.strokeJoin = Paint.Join.ROUND
        val path = Path()
        for (i in 0 until 6) { val a = Math.toRadians(-90.0 + i * 60.0); val x = cx + (9.6f * s * cos(a)).toFloat(); val y = cy + (9.6f * s * sin(a)).toFloat(); if (i == 0) path.moveTo(x, y) else path.lineTo(x, y) }
        path.close(); c.drawPath(path, p); c.drawCircle(cx, cy, 2.8f * s, p)
    }

    // ---------------------------------------------------------------- Clean List
    /**
     * Clean List (todo.clean): the same geometry as the web renderer's design — a full-bleed primary header band with
     * title, count chip and the + / refresh / settings toolbar, then grouped rows. Row / heading heights, font sizes and
     * the "+N more" fit rule are the web values (registry.LAYOUT_SPEC.todo.clean) in design units, so both render the
     * same layout at the size the launcher actually gives the widget.
     */
    private fun todoClean(list: List<Row>, remaining: Int) {
        fun t(k: String, d: Double) = (spec?.optJSONObject("todo")?.optJSONObject("clean")?.optDouble(k, d) ?: d).toFloat()
        val hh = if (size == "medium") t("headMedium", 17.0) else t("head", 16.0)
        val rowM = if (size == "small") t("rowSmall", 11.0) else t("row", 11.4)
        val headM = t("group", 8.2); val moreH = t("moreH", 6.0); val pitch = rowM - 1f
        val checks = opts.bool("checks", true); val showDue = opts.bool("due", true)
        val title = opts.optString("title", "All Tasks")
        val rad = cornerRadius()
        // header band, clipped to the rounded widget shape
        c.save(); val clip = Path(); clip.addRoundRect(RectF(0f, 0f, w, h), rad, rad, Path.Direction.CW); c.clipPath(clip)
        p.reset(); p.isAntiAlias = true; p.style = Paint.Style.FILL; p.color = primaryC; c.drawRect(0f, 0f, w, hh * u, p); c.restore()
        val hf = (if (size == "small") t("headFSmall", 7.6) else t("headF", 8.4)) * u
        val onP = onPrimary
        val quick = opts.bool("quickAdd", true)
        val btn = 10.4f * u; val n = if (quick) 3 else 2
        val actW = n * btn + (n - 1) * .4f * u
        val actLeft = w - pad * .55f - actW
        val showChip = opts.bool("count", true) && size != "small" && list.isNotEmpty()
        val chipText = "$remaining"; val chipF = 5.4f * u
        val chipW = if (showChip) measure(chipText, chipF, 700) + chipF * 1.2f else 0f
        val titleMax = actLeft - pad - 1.6f * u - (if (showChip) chipW + 2f * u else 0f)
        val tw = txt(title, pad, base(0f, hh * u, hf), hf, onP, 700, maxW = max(1f, titleMax), spacing = -.01f)
        if (showChip) {
            val cx0 = pad + tw + 2f * u; val chH = chipF * 1.3f
            rr(cx0, hh * u / 2 - chH / 2, cx0 + chipW, hh * u / 2 + chH / 2, chH / 2, alpha(Color.WHITE, .22f))
            txt(chipText, cx0 + chipW / 2, base(hh * u / 2 - chH / 2, chH, chipF), chipF, onP, 700, Paint.Align.CENTER)
        }
        var bx = actLeft; val icy = hh * u / 2; val sc = 6.6f * u / 24f
        if (quick) { iconPlus(bx + btn / 2, icy, sc, iconC); bx += btn + .4f * u }
        iconRefresh(bx + btn / 2, icy, sc, iconC); bx += btn + .4f * u
        iconGear(bx + btn / 2, icy, sc, iconC)

        // body
        val bodyTop = hh + .7f + 1.6f
        val limit = hU - hh - padU * .5f - 1f   // identical to the web budget (renderFitted avail)
        val order = listOf("Previous", "Today", "Upcoming", "No date", "Done today")
        val groupMode = opts.optString("group", "date")
        class Item(val head: String?, val row: Row?)
        val items = ArrayList<Item>()
        if (groupMode == "none" || groupMode.isEmpty()) list.forEach { items.add(Item(null, it)) }
        else {
            val keyOf = { r: Row -> if (groupMode == "list") r.listName.ifEmpty { "Tasks" } else if (r.done) "Done today" else r.group.ifEmpty { "Today" } }
            val buckets = LinkedHashMap<String, ArrayList<Row>>(); if (groupMode != "list") order.forEach { buckets[it] = ArrayList() }
            list.forEach { r -> buckets.getOrPut(keyOf(r)) { ArrayList() }.add(r) }
            buckets.forEach { (k, rs) -> if (rs.isNotEmpty()) { items.add(Item(k, null)); rs.forEach { items.add(Item(null, it)) } } }
        }
        fun hOf(i: Item) = if (i.head != null) headM else rowM
        fun place(lim: Float): Pair<List<Item>, Boolean> {
            val out = ArrayList<Item>(); var used = 0f
            for (i in items) { val hx = hOf(i); if (used + hx <= lim + .01f) { out.add(i); used += hx } else return Pair(out, false) }
            return Pair(out, true)
        }
        var r = place(limit - 0f); if (!r.second) r = place(limit - moreH)
        val placed = ArrayList(r.first); while (placed.isNotEmpty() && placed.last().head != null) placed.removeAt(placed.size - 1)
        val hidden = items.count { it.row != null } - placed.count { it.row != null }
        zones.clear(); zones.add(Zone((bodyTop * u).toInt(), null))
        var y = bodyTop
        if (list.isEmpty()) {
            val empty = data?.optBoolean("empty") == true
            txt(if (empty) "No tasks yet" else "All clear", w / 2, base(h / 2 - 8 * u, 8 * u, 7 * u), 7 * u, tc, 700, Paint.Align.CENTER, w - 2 * pad)
            txt(if (empty) "Tap + to add your first task" else "Nothing to do here — enjoy it", w / 2, h / 2 + 4 * u, 4.8f * u, muted, 500, Paint.Align.CENTER, w - 2 * pad)
            zones.add(Zone(((hU - bodyTop) * u).toInt(), null)); return
        }
        val dateFmt = opts.optString("dateFormat", "dd-MM").ifEmpty { "dd-MM" }
        for (i in placed) {
            if (i.head != null) {
                txt(i.head, pad, y * u + (headM - .8f) * u - 4.8f * u * .26f, 4.8f * u, muted, 700, maxW = w - 2 * pad)
                zones.add(Zone((headM * u).toInt(), null)); y += headM; continue
            }
            val row = i.row ?: continue
            val top = y * u; val bh = pitch * u; val cy = top + bh / 2
            val fade = if (row.done) (if (opts.optString("doneStyle") == "fade") .4f else .5f) else 1f
            var tx = pad
            if (checks) { check(pad + 2.6f * u, cy, 2.6f * u, row.done); tx += 5.2f * u + 2.4f * u }
            var dueW = 0f
            if (showDue && row.due.length >= 10) {
                val ds = try { fmtDate(java.time.LocalDate.parse(row.due.take(10)).atStartOfDay(zone), dateFmt) } catch (_: Exception) { "" }
                if (ds.isNotEmpty()) { dueW = txt(ds, w - pad, base(top, bh, 5.4f * u), 5.4f * u, if (row.overdue && !row.done) accent2 else muted, 700, Paint.Align.RIGHT) + 2.4f * u }
            }
            val ttl = if (opts.bool("uppercase", false)) row.title.uppercase() else row.title
            val tcol = alpha(tc, fade)
            val tww = txt(ttl, tx, base(top, bh, 7.4f * u), 7.4f * u, tcol, 800, maxW = max(1f, w - pad - dueW - tx))
            if (row.done && opts.optString("doneStyle") != "fade") strikeLine(tx, base(top, bh, 7.4f * u) - 7.4f * u * .28f, tww, tcol)
            zones.add(Zone(bh.toInt(), row.id)); y += pitch
        }
        if (hidden > 0) { txt("+$hidden more", w / 2, base(y * u, moreH * u, 4.6f * u), 4.6f * u, muted, 700, Paint.Align.CENTER); zones.add(Zone((moreH * u).toInt(), null)); y += moreH }
        zones.add(Zone(max(0f, (hU - y) * u).toInt(), null))
    }

    // -------------------------------------------------------------------- to-do
    private class Row(val id: String, val title: String, val done: Boolean, val overdue: Boolean, val due: String, val group: String = "", val listName: String = "")

    private fun todoRows(): List<Row> {
        val d = data ?: return emptyList()
        val list = ArrayList<Row>()
        items(d.optJSONArray("tasks")).forEach { list.add(Row(it.optString("id"), it.optString("title"), it.optBoolean("done"), it.optBoolean("overdue"), it.optString("due"), it.optString("group"), it.optString("listName"))) }
        if (opts.optString("doneStyle") != "hide") items(d.optJSONArray("justDone")).forEach { list.add(Row(it.optString("id"), it.optString("title"), true, false, "")) }
        return list
    }

    private fun todo(design: String, rows: Int, headerFrac: Float) {
        val d = data ?: JSONObject()
        val list = todoRows()
        val title = opts.optString("title", "Today")
        val remaining = d.optInt("remaining", list.count { !it.done })
        if (design == "todo.clean") { todoClean(list, remaining); return }
        val y0 = h * headerFrac; val rowH = (h - y0) / rows; legacyY0 = y0; legacyRowH = rowH
        val l = pad; val r = w - pad
        val showCount = opts.bool("count", true); val checks = opts.bool("checks", true)
        fun rowIdFor(i: Int) = list.getOrNull(i)?.id
        for (i in 0 until rows) rowIds.add(if (design == "todo.focus") list.firstOrNull { !it.done }?.id ?: list.firstOrNull()?.id else rowIdFor(i))
        if (list.isEmpty()) {
            txt(if (d.optBoolean("empty")) "No tasks yet" else "All clear", w / 2, h / 2, 6.4f * u, tc, 700, Paint.Align.CENTER)
            txt(if (d.optBoolean("empty")) "Add one in the To-Do app" else "Nothing due", w / 2, h / 2 + 7 * u, 4.6f * u, muted, 500, Paint.Align.CENTER)
        }
        when (design) {
            "todo.checklist" -> {
                txt(title, l, y0 * .72f, 8f * u, tc, weight, italic = true, maxW = (r - l) * .6f)
                if (showCount) txt("$remaining to do", r, y0 * .7f, 4.6f * u, muted, 500, Paint.Align.RIGHT)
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
                txt(title, l, y0 * .7f, 7f * u, tc, 700, maxW = (r - l) * .6f)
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
                txt(title.uppercase(), l, y0 * .62f, 4.4f * u, muted, 600, spacing = .18f)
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
                txt(title, l + rad * 2 + 3 * u, y0 * .5f + 2.4f * u, 7f * u, tc, 700, maxW = r - l - rad * 2 - 3 * u)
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
        val y0 = h * headerFrac; val rowH = (h - y0) / rows; legacyY0 = y0; legacyRowH = rowH; val l = pad; val r = w - pad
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
        txt(title, l, y0 * .7f, (if (design == "habit.streak") 7.4f else 6.4f) * u, tc, 700, maxW = (r - l) * .6f, italic = false)
        if (opts.bool("summary", true)) txt("${d.optInt("done")}/${d.optInt("total")}", r, y0 * .7f, 4.6f * u, muted, 500, Paint.Align.RIGHT)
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
        val aw = wU - 2 * padU; val ah = hU - 2 * padU
        val pct = elapsedPct(primary, past, today, now)
        when (design) {
            "countdown.minimal" -> {
                // Same fit rule as the web renderer: the number is the biggest thing that fits the content width.
                val len = if (today) big.length * 1.1f else big.length.toFloat()
                fun bigFit(maxH: Float) = min(maxH, aw / (max(1f, len) * .6f))
                val f = if (size == "large") min(40f, bigFit(40f)) else min(if (today) 26f else 44f, bigFit(46f))
                val hasUnit = showLabel && unit.isNotEmpty()
                val blockH = f * .9f + (if (hasUnit) 1.2f + 5.6f * 1.2f else 0f) + (if (showDate && primary.valid) .8f + 4.6f * 1.2f else 0f)
                val titleH = if (showTitle) 4.8f * 1.2f else 0f
                val listN = if (size == "large") others.size else 0
                val listH = if (listN > 0) 2f + listN * (4.8f * 1.2f + 1.2f) + 1.2f else 0f
                val blockTop = if (listN > 0) padU + titleH + ((hU - padU - listH) - (padU + titleH) - blockH) / 2f else hU - padU - blockH
                if (showTitle) txt(primary.title.uppercase(), l, base(pad, titleH * u, 4.8f * u), 4.8f * u, muted, 600, maxW = r - l, spacing = .14f)
                var y = blockTop
                txt(big, l, base(y * u, f * .9f * u, f * u), f * u, tc, weight, maxW = r - l, spacing = -.04f); y += f * .9f
                if (hasUnit) { y += 1.2f; txt(unit, l, base(y * u, 5.6f * 1.2f * u, 5.6f * u), 5.6f * u, muted); y += 5.6f * 1.2f }
                if (showDate && primary.valid) { y += .8f; txt(dateText, l, base(y * u, 4.6f * 1.2f * u, 4.6f * u), 4.6f * u, muted, maxW = r - l) }
                if (listN > 0) {
                    var ly = hU - padU - listH + 2f
                    line(l, (ly - 2f) * u + 1f, r, (ly - 2f) * u + 1f, faint, 1f * density, false)
                    others.forEach { o -> val rh = 4.8f * 1.2f
                        txt(o.title, l, base(ly * u, rh * u, 4.8f * u), 4.8f * u, tc, 500, maxW = (r - l) * .7f)
                        txt("${abs(o.days)}", r, base(ly * u, rh * u, 4.8f * u), 4.8f * u, tc, 700, Paint.Align.RIGHT); ly += rh + 1.2f }
                }
            }
            "countdown.circle" -> {
                // Responsive typography: the number is sized from the ring itself (circleMetrics ≡ registry.circleMetrics).
                val text0 = if (!primary.valid) "—" else if (today) big else "$d"
                val m = circleMetrics(showTitle, showLabel, text0.length, today && primary.valid)
                val titleLines = (if (showTitle) m.titleF * 1.1f else 0f)
                val dateLine = if (showDate && size != "small") 4.8f * 1.2f else 0f
                val chip = if (!m.stack && showLabel && !today) 4.6f * 1.2f + .36f * 4.6f else 0f
                val parts = listOf(titleLines, dateLine, chip).filter { it > 0f }
                val textH = if (parts.isEmpty()) 0f else parts.sum() + (parts.size - 1) * 1.4f
                val hasText = !(size == "small" && !showTitle)
                val dia = m.dia
                val cx: Float; val cy: Float; val textX: Float
                if (m.stack) {
                    val g = dia + (if (hasText && textH > 0f) 2f + textH else 0f); val top = (hU - g) / 2f
                    cx = w / 2; cy = (top + dia / 2) * u; textX = w / 2
                } else { cx = pad + dia / 2 * u; cy = h / 2; textX = pad + (dia + 7f) * u }
                ring(cx, cy, dia * sp("circle", "ringR", .42) * u, dia * sp("circle", "ringSw", .09) * u, pct, prog)
                val block = m.numF + (if (m.showUnit) m.gap + m.unitF else 0f)
                val bTop = cy / u - block / 2f
                txt(text0, cx, base(bTop * u, m.numF * u, m.numF * u), m.numF * u, tc, 800, Paint.Align.CENTER, dia * u * .8f, spacing = -.02f)
                if (m.showUnit) txt(if (d == 1L) "day" else "days", cx, base((bTop + m.numF + m.gap) * u, m.unitF * u, m.unitF * u), m.unitF * u, muted, 500, Paint.Align.CENTER)
                if (hasText && textH > 0f) {
                    val ta = if (m.stack) Paint.Align.CENTER else Paint.Align.LEFT
                    val maxW = if (m.stack) w - 2 * pad else r - textX
                    var ty = if (m.stack) cy / u + dia / 2 + 2f else h / 2 / u - textH / 2f
                    if (showTitle) { txt(primary.title, textX, base(ty * u, titleLines * u, m.titleF * u), m.titleF * u, tc, 700, ta, maxW); ty += titleLines + 1.4f }
                    if (dateLine > 0f) { txt(dateText, textX, base(ty * u, dateLine * u, 4.8f * u), 4.8f * u, muted, 500, ta, maxW); ty += dateLine + 1.4f }
                    if (chip > 0f) {
                        val ct = "$big $unit".trim(); val cf = 4.6f * u; val cw = min(maxW, measure(ct, cf, 600) + 1.6f * cf)
                        rr(textX, ty * u, textX + cw, (ty + chip) * u, 99f * u, faint)
                        txt(ct, textX + cw / 2, base(ty * u, chip * u, cf), cf, tc, 600, Paint.Align.CENTER, cw)
                    }
                }
            }
            "countdown.card" -> {
                val tf = if (size == "small") 6f else 7.4f; val hdr = if (showTitle) tf * 1.2f else 0f
                if (showTitle) txt(primary.title, l, base(pad, hdr * u, tf * u), tf * u, tc, 700, maxW = (r - l) * .7f)
                if (valid.isNotEmpty() && primary.valid && !today && d >= 7 && size != "small") txt("${d / 7} wk ${d % 7} d", r, base(pad, hdr * u, 4f * u), 4f * u, muted, 600, Paint.Align.RIGHT)
                val f = if (today) 12f else if (size == "small") 21f else 26f
                var y = padU + hdr + 1.8f
                val bl = base(y * u, f * u, f * u)
                val bw = txt(big, l, bl, f * u, accent2, 700, maxW = r - l, spacing = -.02f)
                if (showLabel && unit.isNotEmpty()) txt(unit, l + bw + 2 * u, bl, 5f * u, muted, maxW = max(1f, r - l - bw - 2 * u))
                y += f + 1.8f
                if (showDate && primary.valid) txt(dateText, l, base(y * u, 4.8f * 1.2f * u, 4.8f * u), 4.8f * u, muted, 500, italic = true, maxW = r - l)
                val listN = if (size == "large") others.size else 0
                val listH = if (listN > 0) 1.4f + listN * (4.8f * 1.2f + 1.2f + 1.2f) else 0f
                val barY = hU - padU - listH - 1.8f
                bar(l, barY * u, r - l, 1.8f * u, pct, prog)
                var ly = barY + 1.8f + 1.4f
                others.take(listN).forEach { o ->
                    line(l, ly * u, r, ly * u, faint, 1f * density, false)
                    txt(o.title, l, base((ly + 1.2f) * u, 4.8f * 1.2f * u, 4.8f * u), 4.8f * u, tc, 400, maxW = (r - l) * .7f)
                    txt("${abs(o.days)}", r, base((ly + 1.2f) * u, 4.8f * 1.2f * u, 4.8f * u), 4.8f * u, accent2, 700, Paint.Align.RIGHT)
                    ly += 4.8f * 1.2f + 2.4f
                }
            }
            else -> { // countdown.calendar (and countdown.stack, which maps here)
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
                    val bw = txt(big, tx, h * .42f + 14 * u, (if (today) 9f else 14f) * u, accent2, 700)
                    if (showLabel && unit.isNotEmpty()) txt(unit, tx + bw + 2 * u, h * .42f + 14 * u, 4.8f * u, muted)
                } else if (showTitle) txt("$big ${unit}".trim(), w / 2, h - pad, 5f * u, accent2, 700, Paint.Align.CENTER, w - 2 * pad)
            }
        }
    }

    /** Share of the time between the countdown's start and target that has elapsed (web: `pct`). */
    private fun elapsedPct(primary: Cd, past: Boolean, today: Boolean, now: Long): Float {
        if (!primary.valid) return 0f
        if (past || today) return 100f
        val created = inst.optString("createdAt"); val start = opts.optString("start")
        val s0 = if (start.isNotEmpty()) CountdownMath.target(start, zone) else try { Instant.parse(created).toEpochMilli() } catch (_: Exception) { null }
        return if (s0 != null && primary.target > s0) (100f * (now - s0) / (primary.target - s0)).coerceIn(3f, 100f) else 3f
    }

    // ------------------------------------------------------------------- clocks
    /**
     * Analog clock — a Canvas port of the web renderer's `analogSvg` (200-unit face): identical face size rule
     * (`faceSize` of the widget height), bezel, dial fills, markers, minute ticks, label, date chip and hand
     * geometry for every analog design, because the designs only differ in their options. The widget background is
     * drawn like on the web. Only the seconds hand is omitted (the widget refreshes once a minute).
     */
    private fun analog(design: String, now: Long) {
        val z = Instant.ofEpochMilli(now).atZone(zone)
        val faceU = min(max((hU - 2 * padU * .4f) * (opts.optDouble("faceSize", 96.0).toFloat() / 100f), 20f), max(20f, hU - 2f))
        val side = faceU * u; val k = side / 200f
        val showLabel = opts.bool("showLabel", true) && opts.optString("label", "").isNotEmpty()
        val showDate = opts.bool("showDate", true)
        val info = size == "medium" && (showDate || showLabel)
        val cx = if (info) pad * .6f + side / 2f else w / 2f; val cy = h / 2f
        fun X(x: Float) = cx + (x - 100f) * k
        fun Y(y: Float) = cy + (y - 100f) * k
        val text = tc
        val dial = colA(opts.optString("dialColor"), if (lum(bgSolid) > .4) Color.WHITE else colA("#ffffff14", Color.TRANSPARENT))
        val bezelC = colA(opts.optString("bezelColor"), primaryC); val handC = colA(opts.optString("handColor"), text); val secC = colA(opts.optString("secondColor"), accent2)
        val hw = (if (opts.has("handWidth")) opts.optDouble("handWidth", 100.0).toFloat() else 100f) / 100f
        val bez = opts.optDouble("bezel", 2.4).toFloat() * 1.5f
        val sq = opts.optString("shape") == "squircle"
        val rim = 100f - bez / 2f - 1f
        fun faceShape(paint: Paint) { if (sq) c.drawRoundRect(RectF(X(100 - rim), Y(100 - rim), X(100 + rim), Y(100 + rim)), rim * .42f * k, rim * .42f * k, paint) else c.drawCircle(cx, cy, rim * k, paint) }
        p.reset(); p.isAntiAlias = true; p.style = Paint.Style.FILL; p.color = dial; faceShape(p)
        val fill = opts.optString("dialFill")
        if (fill == "gradient") {
            p.reset(); p.isAntiAlias = true; p.style = Paint.Style.FILL
            p.shader = android.graphics.RadialGradient(X(100 - rim + .4f * 2 * rim), Y(100 - rim + .35f * 2 * rim), .75f * 2 * rim * k, intArrayOf(Color.argb(140, 255, 255, 255), Color.argb(41, 0, 0, 0)), null, Shader.TileMode.CLAMP)
            faceShape(p); p.shader = null
        }
        if (fill == "sunburst") {
            c.save()
            val clip = Path(); if (sq) clip.addRoundRect(RectF(X(100 - rim), Y(100 - rim), X(100 + rim), Y(100 + rim)), rim * .42f * k, rim * .42f * k, Path.Direction.CW) else clip.addCircle(cx, cy, rim * k, Path.Direction.CW)
            c.clipPath(clip)
            p.reset(); p.isAntiAlias = true; p.style = Paint.Style.FILL; p.color = alpha(text, .05f)
            for (i in 0 until 60 step 2) {
                val a1 = i * PI / 30; val a2 = (i + 1) * PI / 30; val path = Path()
                path.moveTo(cx, cy); path.lineTo(cx + (120 * k * sin(a1)).toFloat(), cy - (120 * k * cos(a1)).toFloat()); path.lineTo(cx + (120 * k * sin(a2)).toFloat(), cy - (120 * k * cos(a2)).toFloat()); path.close(); c.drawPath(path, p)
            }
            c.restore()
        }
        if (bez > 0f) { p.reset(); p.isAntiAlias = true; p.style = Paint.Style.STROKE; p.strokeWidth = bez * k; p.color = bezelC; faceShape(p) }
        fun pt(deg: Float, rad: Float): Pair<Float, Float> { val a = Math.toRadians(deg.toDouble()); return Pair(cx + (rad * k * sin(a)).toFloat(), cy - (rad * k * cos(a)).toFloat()) }
        val mk = opts.optString("markers", "lines")
        if (opts.bool("minuteTicks", true) && mk != "none") for (i in 0 until 60) {
            if (i % 5 == 0 && mk == "lines") continue
            val (x1, y1) = pt(i * 6f, rim - bez / 2f - 4f); val (x2, y2) = pt(i * 6f, rim - bez / 2f - 8.5f)
            line(x1, y1, x2, y2, alpha(text, .38f), 1.2f * k)
        }
        val roman = arrayOf("XII", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI")
        val r0 = rim - bez / 2f - 4f
        for (i in 0 until 12) {
            val major = i % 3 == 0; val markC = if (major) primaryC else text
            when (mk) {
                "lines" -> { val (x1, y1) = pt(i * 30f, r0); val (x2, y2) = pt(i * 30f, r0 - (if (major) 15f else 10f)); line(x1, y1, x2, y2, markC, (if (major) 4.2f else 2.8f) * k) }
                "dots" -> { val (x, y) = pt(i * 30f, r0 - 6f); circle(x, y, (if (major) 4.6f else 3f) * k, markC) }
                "numerals", "roman" -> {
                    val rr0 = r0 - 14f; val (x, y) = pt(i * 30f, rr0); val isRoman = mk == "roman"
                    txt(if (isRoman) roman[i] else "${if (i == 0) 12 else i}", x, y + (if (isRoman) 5.5f else 8f) * k, (if (isRoman) 17f else 26f) * k, text, if (isRoman) 600 else 800, Paint.Align.CENTER)
                }
            }
        }
        val label = opts.optString("label", "")
        if (showLabel) txt(label.uppercase(), X(100f), Y(if (mk == "numerals") 72f else 66f) + 4f * k, 12f * k, alpha(text, .6f), 500, Paint.Align.CENTER, spacing = .2f)
        val datePattern = when (val dp = opts.optString("dateFormat", "short")) { "short" -> "EEE d"; "long" -> "EEE, d MMM"; "day" -> "d"; "iso" -> "yyyy-MM-dd"; else -> dp }
        if (showDate && size != "medium") {
            val dt = fmtDate(z, datePattern).uppercase()
            rr(X(100f - 4f - dt.length * 4.6f), Y(126f), X(100f + 4f + dt.length * 4.6f), Y(148f), 6f * k, alpha(text, .1f))
            txt(dt, X(100f), Y(141.5f), 14f * k, text, 700, Paint.Align.CENTER)
        }
        // hands (angles measured clockwise from 12 o'clock; geometry in the 200-unit face space)
        val aH = ((z.hour % 12) + z.minute / 60f) * 30f; val aM = (z.minute + z.second / 60f) * 6f
        fun rot(deg: Float, draw: () -> Unit) { c.save(); c.rotate(deg, cx, cy); draw(); c.restore() }
        fun vline(y1: Float, y2: Float, color: Int, wd: Float) = line(X(100f), Y(y1), X(100f), Y(y2), color, wd * k)
        fun tri(wHalf: Float, yBase: Float, yTip: Float, color: Int) {
            val path = Path(); path.moveTo(X(100f - wHalf), Y(yBase)); path.lineTo(X(100f), Y(yTip)); path.lineTo(X(100f + wHalf), Y(yBase)); path.close()
            p.reset(); p.isAntiAlias = true; p.style = Paint.Style.FILL; p.color = color; c.drawPath(path, p)
        }
        fun box(wd: Float, y: Float, hgt: Float, rad: Float, color: Int) = rr(X(100f - wd / 2), Y(y), X(100f + wd / 2), Y(y + hgt), rad * k, color)
        val hs = opts.optString("handStyle", "classic")
        rot(aH) {
            when (hs) {
                "slim" -> vline(108f, 56f, handC, 3.4f * hw)
                "bold" -> vline(106f, 58f, handC, 10f * hw)
                "baton" -> { box(10f * hw, 52f, 56f, 2f, handC); box(4.8f * hw, 58f, 30f, 1.5f, alpha(accent2, .85f)) }
                else -> tri(5.5f * hw, 110f, 50f, handC)
            }
        }
        rot(aM) {
            when (hs) {
                "slim" -> vline(112f, 26f, handC, 2.6f * hw)
                "bold" -> vline(110f, 30f, handC, 7f * hw)
                "baton" -> { box(7.2f * hw, 26f, 86f, 2f, handC); box(3.2f * hw, 32f, 54f, 1f, alpha(accent2, .85f)) }
                else -> tri(3.6f * hw, 112f, 24f, handC)
            }
        }
        val seconds = opts.bool("showSeconds", false)
        circle(cx, cy, (if (hs == "bold") 6.5f else 4.4f) * k, if (seconds) secC else handC); circle(cx, cy, 1.8f * k, dial)
        if (info) {
            val infoCol = readable(bgSolid); val x = pad * .6f + side + 8f * u
            val lines = ArrayList<Triple<String, Float, Int>>()   // text, line height (units), style
            if (showLabel) lines.add(Triple(label, 4.6f * 1.2f, 0))
            if (showDate) { lines.add(Triple(fmtDate(z, "EEEE"), 11f, 1)); lines.add(Triple(fmtDate(z, "d MMMM"), 6.4f * 1.2f, 2)) }
            val total = lines.sumOf { it.second.toDouble() }.toFloat() + (lines.size - 1) * 1f
            var y = h / 2 / u - total / 2f
            val maxW = w - pad * .6f - x
            lines.forEach { (t, lh, st) ->
                when (st) {
                    0 -> txt(t.uppercase(), x, base(y * u, lh * u, 4.6f * u), 4.6f * u, muted, 500, maxW = maxW, spacing = .18f)
                    1 -> txt(t, x, base(y * u, lh * u, 11f * u), 11f * u, infoCol, 700, maxW = maxW, spacing = -.02f)
                    else -> txt(t, x, base(y * u, lh * u, 6.4f * u), 6.4f * u, accent2, 700, maxW = maxW)
                }
                y += lh + 1f
            }
        }
    }

    private fun fmtDate(z: ZonedDateTime, pattern: String): String {
        val days = arrayOf("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
        val months = arrayOf("January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December")
        val tokens = mapOf("EEEE" to days[z.dayOfWeek.value - 1], "EEE" to days[z.dayOfWeek.value - 1].take(3), "MMMM" to months[z.monthValue - 1], "MMM" to months[z.monthValue - 1].take(3),
            "yyyy" to "${z.year}", "yy" to "${z.year % 100}".padStart(2, '0'), "MM" to "%02d".format(z.monthValue), "M" to "${z.monthValue}", "dd" to "%02d".format(z.dayOfMonth), "d" to "${z.dayOfMonth}")
        return Regex("\\[([^\\]]*)]|EEEE|EEE|MMMM|MMM|yyyy|yy|MM|M|dd|d").replace(pattern) { m -> if (m.groupValues[1].isNotEmpty() || m.value.startsWith("[")) m.groupValues[1] else tokens[m.value] ?: m.value }
    }

    /**
     * Digital clocks. The time is sized from the *available* content box exactly like the web renderer
     * (`f = min(height budget, width / glyph count)`), so it fills a 2×2, 4×2 or 4×4 widget instead of using a
     * fixed font size. Seconds are not drawn (the widget refreshes once a minute).
     */
    private fun digital(design: String, now: Long) {
        val z = Instant.ofEpochMilli(now).atZone(zone)
        val h12 = opts.bool("hour12", false); val hh = if (h12) "${if (z.hour % 12 == 0) 12 else z.hour % 12}" else "%02d".format(z.hour)
        val mm = "%02d".format(z.minute); val ampm = if (z.hour < 12) "AM" else "PM"
        val l = pad; val r = w - pad
        val aw = wU - 2 * padU; val ah = hU - 2 * padU
        val dateText = fmtDate(z, opts.optString("dateFormat", "EEE, d MMM")); val showDate = opts.bool("showDate", true)
        val label = if (opts.bool("showLabel", true)) opts.optString("label", "") else ""
        val showAp = h12 && opts.bool("showAmPm", true)
        val timeTxt = "$hh:$mm"
        when (design) {
            "digital.flip" -> {
                val dateRow = if (showDate) 9f else 0f; val topRow = if (label.isNotEmpty()) 7f else 0f
                val f = min((ah - dateRow - topRow) / 1.45f, aw / (2 * 1.55f + .5f + .6f))
                val tileW = measure("00", f * u, 800) + .4f * f * u; val tileH = 1.32f * f * u; val gap = f * .12f * u
                val colonW = measure(":", f * .7f * u, 800)
                val rowW = tileW * 2 + colonW + gap * 2
                val labelH = if (label.isNotEmpty()) 4.4f * 1.2f else 0f; val dateH = if (showDate) 5.6f * 1.2f else 0f
                val parts = listOf(labelH, tileH / u, dateH).filter { it > 0f }
                val total = parts.sum() + (parts.size - 1) * 2f
                var y = (hU - total) / 2f
                if (label.isNotEmpty()) { txt(label.uppercase(), w / 2, base(y * u, labelH * u, 4.4f * u), 4.4f * u, muted, 500, Paint.Align.CENTER, aw * u, spacing = .2f); y += labelH + 2f }
                val x0 = w / 2 - rowW / 2; val top = y * u
                listOf(hh.padStart(2, '0') to x0, mm to x0 + tileW + gap + colonW + gap).forEach { (t, x) ->
                    p.reset(); p.isAntiAlias = true; p.style = Paint.Style.FILL
                    c.save(); val clip = Path(); clip.addRoundRect(RectF(x, top, x + tileW, top + tileH), .16f * f * u, .16f * f * u, Path.Direction.CW); c.clipPath(clip)
                    p.color = Color.argb(33, 255, 255, 255); c.drawRect(x, top, x + tileW, top + tileH / 2, p)
                    p.color = Color.argb(13, 255, 255, 255); c.drawRect(x, top + tileH / 2, x + tileW, top + tileH, p); c.restore()
                    strokeRR(x, top, x + tileW, top + tileH, .16f * f * u, faint, 1f * density)
                    line(x, top + tileH / 2, x + tileW, top + tileH / 2, alpha(bgSolid, .85f), max(1f * density, .04f * f * u), false)
                    txt(t, x + tileW / 2, base(top, tileH, f * u), f * u, tc, 800, Paint.Align.CENTER)
                }
                txt(":", x0 + tileW + gap + colonW / 2, base(top, tileH, f * .7f * u), f * .7f * u, accent2, 800, Paint.Align.CENTER)
                if (showAp) txt(ampm, x0 + rowW + 1 * u, top + tileH, max(4.6f, f * .24f) * u, accent2, 700)
                y += tileH / u + 2f
                if (showDate) txt(dateText, w / 2, base(y * u, dateH * u, 5.6f * u), 5.6f * u, muted, 500, Paint.Align.CENTER, aw * u, spacing = .06f)
            }
            "digital.minimal" -> {
                val len = timeTxt.length + (if (showAp) 1.6f else 0f); val dateRow = if (showDate) 8f else 0f
                val f = min((ah - dateRow) * .8f, aw / (len * .53f))
                val labelH = if (label.isNotEmpty()) 4.4f * 1.2f else 0f; val dateH = if (showDate) 1.4f + 6f * 1.2f else 0f
                val total = labelH + f + dateH; var y = (hU - total) / 2f
                val ap = alignP; val x = ax(l, r)
                if (label.isNotEmpty()) { txt(label.uppercase(), x, base(y * u, labelH * u, 4.4f * u), 4.4f * u, muted, 500, ap, aw * u, spacing = .2f); y += labelH }
                val bw = measure(timeTxt, f * u, style.optInt("fontWeight", 500)) + (if (showAp) measure(ampm, f * .27f * u, 700) + 1.2f * u else 0f)
                val tx = when (align) { "center" -> x - bw / 2; "right" -> x - bw; else -> x }
                val tw = txt(timeTxt, tx, base(y * u, f * u, f * u), f * u, tc, weight, spacing = -.04f)
                if (showAp) txt(ampm, tx + tw + 1.2f * u, base(y * u, f * u, f * u), (if (size == "small") 5f else 6f) * u, accent2, 700)
                y += f
                if (showDate) txt(dateText, x, base((y + 1.4f) * u, 6f * 1.2f * u, 6f * u), 6f * u, muted, 500, ap, aw * u)
            }
            "digital.display" -> {
                val len = timeTxt.length
                val f = min((ah - 14f) * .78f, (aw - 8f) / (len * .62f))
                val top = padU + 4.2f * 1.2f + 1.2f; val bottom = hU - padU - (if (showDate) 4.4f * 1.2f + 1.2f else 0f)
                txt(if (label.isNotEmpty()) label.uppercase() else "TIME", l, base(padU * u, 4.2f * 1.2f * u, 4.2f * u), 4.2f * u, alpha(accent2, .8f), 500, maxW = aw * u * .7f, spacing = .16f)
                txt(if (showAp) ampm else if (h12) "" else "24H", r, base(padU * u, 4.2f * 1.2f * u, 4.2f * u), 4.2f * u, alpha(accent2, .8f), 500, Paint.Align.RIGHT, spacing = .16f)
                rr(l, top * u, r, bottom * u, 2.4f * u, Color.argb(87, 0, 0, 0)); strokeRR(l, top * u, r, bottom * u, 2.4f * u, faint, 1f * density)
                val cyy = (top + bottom) / 2f * u
                txt(timeTxt.replace(Regex("\\d"), "8"), w / 2, base(cyy - f * u / 2, f * u, f * u), f * u, alpha(tc, .11f), weight, Paint.Align.CENTER, spacing = .02f)
                txt(timeTxt, w / 2, base(cyy - f * u / 2, f * u, f * u), f * u, tc, weight, Paint.Align.CENTER, spacing = .02f)
                if (showDate) txt(dateText.uppercase(), w / 2, base((hU - padU - 4.4f * 1.2f) * u, 4.4f * 1.2f * u, 4.4f * u), 4.4f * u, alpha(accent2, .8f), 500, Paint.Align.CENTER, aw * u, spacing = .14f)
            }
            "digital.stack" -> {
                val f = min(ah / 2.05f, aw / (if (size == "small") 1.7f else 2.6f))
                val side = !(size == "small" && !showDate)
                val colH = f * .86f * 2
                val top = (hU - colH) / 2f
                txt(hh.padStart(2, '0'), l, base(top * u, f * .86f * u, f * u), f * u, tc, weight, spacing = -.05f)
                txt(mm, l, base((top + f * .86f) * u, f * .86f * u, f * u), f * u, accent2, weight, spacing = -.05f)
                if (side) {
                    val leftW = measure("00", f * u, weight) + 4f * u; val maxW = max(1f, r - l - leftW)
                    val lines = ArrayList<Triple<String, Float, Int>>()
                    if (label.isNotEmpty()) lines.add(Triple(label.uppercase(), 4.4f, 0))
                    if (showAp) lines.add(Triple(ampm, 6f, 1))
                    if (showDate) lines.add(Triple(dateText, 5f, 2))
                    var y = h / 2 / u + lines.sumOf { it.second * 1.2 }.toFloat() / 2f
                    lines.reversed().forEach { (t, fs, st) -> y -= fs * 1.2f; txt(t, r, base(y * u, fs * 1.2f * u, fs * u), fs * u, if (st == 1) accent2 else muted, if (st == 1) 700 else 500, Paint.Align.RIGHT, maxW) }
                }
            }
            else -> { // digital.editorial
                val wide = size != "small"
                val f = min(ah * (if (wide) .62f else .5f), (if (wide) aw * .62f else aw) / (5 * .5f))
                val kick = if (label.isNotEmpty()) label else "The hour"
                val topH = 4.4f * 1.2f + 1f + .2f
                txt(kick.uppercase(), l, base(pad, 4.4f * 1.2f * u, 4.4f * u), 4.4f * u, tc, 500, maxW = aw * u * .7f, spacing = .2f)
                if (showAp) txt(ampm, r, base(pad, 4.4f * 1.2f * u, 4.4f * u), 4.4f * u, accent2, 500, Paint.Align.RIGHT)
                line(l, (padU + topH) * u - .75f * density, r, (padU + topH) * u - .75f * density, tc, 1.5f * density, false)
                val botH = if (showDate && !wide) 5f * 1.2f + 1f + .15f else 0f
                val midTop = padU + topH + ((hU - padU - botH) - (padU + topH) - f * .9f) / 2f
                val tw = txt(timeTxt, l, base(midTop * u, f * .9f * u, f * u), f * u, tc, weight, italic = true, maxW = aw * u * (if (wide && showDate) .66f else 1f), spacing = -.03f)
                if (showDate && wide) {
                    txt(fmtDate(z, "EEEE"), r, base((midTop + f * .9f - 6.6f * 1.2f - 5.4f * 1.2f - 1f) * u, 6.6f * 1.2f * u, 6.6f * u), 6.6f * u, tc, 700, Paint.Align.RIGHT, r - l - tw - 3 * u)
                    txt(fmtDate(z, "d MMMM"), r, base((midTop + f * .9f - 5.4f * 1.2f - 1f) * u, 5.4f * 1.2f * u, 5.4f * u), 5.4f * u, muted, 500, Paint.Align.RIGHT, r - l - tw - 3 * u)
                }
                if (showDate && !wide) {
                    line(l, (hU - padU - botH) * u, r, (hU - padU - botH) * u, faint, 1f * density, false)
                    txt(dateText, l, base((hU - padU - 5f * 1.2f) * u, 5f * 1.2f * u, 5f * u), 5f * u, muted, 500, maxW = aw * u)
                }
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
