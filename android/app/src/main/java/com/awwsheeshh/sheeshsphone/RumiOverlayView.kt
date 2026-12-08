package com.awwsheeshh.sheeshsphone

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import android.view.View
import org.json.JSONObject
import android.view.animation.LinearInterpolator
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

/**
 * Native Canvas renderer faithful to Rumi's layered SVG design in web/js/companion-art.js
 * and her red/white sleep capsule in web/js/companion.js (200x200 normalized space).
 */
class RumiOverlayView(context: Context) : View(context), RumiCharacterView {

    override var expression: String = "idle"
        set(value) {
            if (field != value) {
                field = if (studyMode) "focused" else value
                invalidate()
            }
        }

    override var prop: String = "none" // none | headphones | popcorn | book | cheer | cozy | camera | pencil | lock | arrow_back | torch | graduation_cap
        set(value) {
            if (field != value) {
                field = if (studyMode) "graduation_cap" else value
                invalidate()
            }
        }

    override var pose: String = "float" // float | sit | peek | cheer | curl
        set(value) {
            if (field != value) {
                field = if (studyMode) "sit" else value
                invalidate()
            }
        }

    private var wardrobeProfile: JSONObject = JSONObject()
    override fun setWardrobeProfile(profile: JSONObject?) {
        // Null means "unknown" (account still resolving): keep the last known
        // wardrobe so Rumi's appearance stays deterministic across restarts.
        if (profile == null) return
        wardrobeProfile = profile
        invalidate()
    }

    override var studyMode: Boolean = false
        set(value) { field = value; if (value) { expression = "focused"; prop = "graduation_cap"; pose = "sit" }; invalidate() }

    override var batteryFriendly: Boolean = false
    override var intensityScale: Float = 1.0f // 0.65f calm, 1.0f normal, 1.25f lively

    private var phase = 0f
    private var lastFrameAtMs = 0L
    private var animator: ValueAnimator? = null
    private var impactAnimator: ValueAnimator? = null
    private var impactScaleX = 1f
    private var impactScaleY = 1f

    private val inkColor = Color.parseColor("#6B463F")
    private val eyeColor = Color.parseColor("#4A2A24")
    private val innerEarColor = Color.parseColor("#7B4A3A")
    private val furHighlight = Color.parseColor("#FFF2F3")
    private val furColor = Color.parseColor("#FFDCE2")
    private val furShade = Color.parseColor("#F6BDCA")
    private val earTopColor = Color.parseColor("#FFE3E7")
    private val earBotColor = Color.parseColor("#F9C3CD")
    private val bowTopColor = Color.parseColor("#FBB7C6")
    private val bowBotColor = Color.parseColor("#EE8CA6")
    private val bowKnotColor = Color.parseColor("#EC86A1")
    private val blushColor = Color.parseColor("#F26D8B")
    private val heartFill = Color.parseColor("#F47D9C")
    private val heartStroke = Color.parseColor("#D9587C")
    private val mouthFill = Color.parseColor("#EA7D87")
    private val tongueFill = Color.parseColor("#F7A5AA")
    private val starFill = Color.parseColor("#FFE08A")
    private val starStroke = Color.parseColor("#E0B24F")

    private val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
    private val strokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        color = inkColor
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
    }
    private val textPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#EDE8FF")
        textAlign = Paint.Align.CENTER
        isFakeBoldText = true
    }

    private val bodyShader = RadialGradient(
        86f, 88f, 110f,
        intArrayOf(furHighlight, furColor, furShade),
        floatArrayOf(0f, 0.55f, 1f),
        Shader.TileMode.CLAMP
    )
    private val earShader = LinearGradient(
        0f, 38f, 0f, 100f,
        earTopColor, earBotColor,
        Shader.TileMode.CLAMP
    )
    private val bowShader = LinearGradient(
        0f, 26f, 0f, 52f,
        bowTopColor, bowBotColor,
        Shader.TileMode.CLAMP
    )

    init {
        setWillNotDraw(false)
        setLayerType(LAYER_TYPE_HARDWARE, null)
    }

    override fun startAnimation() {
        if (animator != null) return
        animator = ValueAnimator.ofFloat(0f, (2.0 * PI).toFloat()).apply {
            duration = 3200L
            repeatCount = ValueAnimator.INFINITE
            interpolator = LinearInterpolator()
            addUpdateListener {
                val now = android.os.SystemClock.uptimeMillis()
                val minFrameMs = if (batteryFriendly) 55L else 16L
                if (now - lastFrameAtMs < minFrameMs) return@addUpdateListener
                lastFrameAtMs = now
                phase = it.animatedValue as Float
                invalidate()
            }
            start()
        }
    }

    override fun bounceOnImpact() {
        impactAnimator?.cancel()
        impactAnimator = ValueAnimator.ofFloat(0f, 1f).apply {
            duration = 420L
            interpolator = android.view.animation.DecelerateInterpolator()
            addUpdateListener {
                val t = it.animatedValue as Float
                val squash = kotlin.math.sin(t * Math.PI).toFloat()
                impactScaleX = 1f + 0.16f * squash
                impactScaleY = 1f - 0.13f * squash
                invalidate()
            }
            start()
        }
    }

    override fun stopAnimation() {
        animator?.cancel()
        animator = null
        impactAnimator?.cancel()
        impactAnimator = null
        impactScaleX = 1f
        impactScaleY = 1f
    }

    override fun onDetachedFromWindow() {
        stopAnimation()
        super.onDetachedFromWindow()
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val w = width.toFloat()
        val h = height.toFloat()
        if (w <= 0f || h <= 0f) return

        val scale = minOf(w, h) / 200f
        canvas.save()
        canvas.translate((w - 200f * scale) / 2f, (h - 200f * scale) / 2f)
        canvas.scale(scale, scale)
        canvas.scale(impactScaleX, impactScaleY, 100f, 145f)

        val bobY = when {
            expression == "sleeping" -> sin(phase) * 1.5f
            expression == "dance" -> -kotlin.math.abs(sin(phase * 4f)) * 9f * intensityScale
            pose == "sit" -> sin(phase) * 1.2f * intensityScale
            pose == "peek" -> sin(phase * 1.5f) * 2.2f * intensityScale
            else -> sin(phase) * 3.5f * intensityScale
        }
        val swayDeg = when {
            expression == "dance" -> sin(phase * 2f) * 7f * intensityScale
            pose == "cheer" -> sin(phase * 3f) * 5f * intensityScale
            expression == "happy" || expression == "love" -> sin(phase * 2f) * 3.5f * intensityScale
            pose == "sit" -> 0.5f * sin(phase)
            else -> sin(phase) * 1.3f * intensityScale
        }

        if (expression == "sleeping") {
            drawSleepingPod(canvas, bobY)
            canvas.restore()
            return
        }

        canvas.save()
        canvas.translate(0f, bobY)
        canvas.rotate(swayDeg, 100f, 145f)

        // Feet (exact SVG paths)
        fillPaint.shader = bodyShader
        strokePaint.color = inkColor
        strokePaint.strokeWidth = 3f
        val leftFoot = Path().apply {
            moveTo(50f, 170f)
            cubicTo(43f, 172f, 38f, 179f, 43f, 185f)
            cubicTo(50f, 189f, 67f, 188f, 77f, 181f)
            cubicTo(81f, 175f, 73f, 168f, 62f, 168f)
            close()
        }
        val rightFoot = Path().apply {
            moveTo(150f, 170f)
            cubicTo(157f, 172f, 162f, 179f, 157f, 185f)
            cubicTo(150f, 189f, 133f, 188f, 123f, 181f)
            cubicTo(119f, 175f, 127f, 168f, 138f, 168f)
            close()
        }
        canvas.drawPath(leftFoot, fillPaint)
        canvas.drawPath(leftFoot, strokePaint)
        canvas.drawPath(rightFoot, fillPaint)
        canvas.drawPath(rightFoot, strokePaint)

        // Ears (dark brown inner ear matching companion-art.js)
        drawEars(canvas)

        // Round chubby body
        val body = Path().apply {
            moveTo(100f, 53f)
            cubicTo(141f, 51f, 176f, 76f, 177f, 117f)
            cubicTo(178f, 153f, 148f, 175f, 100f, 175f)
            cubicTo(52f, 175f, 22f, 153f, 23f, 117f)
            cubicTo(24f, 76f, 59f, 51f, 100f, 53f)
            close()
        }
        fillPaint.shader = bodyShader
        strokePaint.strokeWidth = 3.4f
        canvas.drawPath(body, fillPaint)
        canvas.drawPath(body, strokePaint)
        fillPaint.shader = null

        // Soft watercolour shading
        fillPaint.color = Color.parseColor("#F4B3C1")
        fillPaint.alpha = 82
        canvas.drawOval(RectF(38f, 148f, 162f, 172f), fillPaint)
        fillPaint.color = Color.WHITE
        fillPaint.alpha = 128
        canvas.save()
        canvas.rotate(-28f, 63f, 82f)
        canvas.drawOval(RectF(41f, 73f, 85f, 91f), fillPaint)
        canvas.restore()
        fillPaint.alpha = 255
        drawWardrobeOutfit(canvas)

        // Raised arms when happy/surprised/love/dance/cheer
        if (expression == "dance" || pose == "cheer") {
            val lRot = -110f + sin(phase * 2f) * 40f
            val rRot = 110f + sin(phase * 2f) * 40f
            drawArm(canvas, 34f, 128f, lRot)
            drawArm(canvas, 166f, 128f, rRot)
        } else if (expression == "happy" || expression == "surprised" || expression == "love") {
            drawArm(canvas, 34f, 128f, -125f)
            drawArm(canvas, 166f, 128f, 125f)
        }

        // Curled forelock
        drawForelock(canvas)

        // Centered pink ribbon bow
        drawCenteredPinkBow(canvas)
        drawWardrobeHeadwear(canvas)
        drawWardrobeHeadphones(canvas)

        // Whiskers
        strokePaint.color = inkColor
        strokePaint.alpha = 190
        strokePaint.strokeWidth = 1.9f
        canvas.drawLine(37f, 111f, 53f, 113f, strokePaint)
        canvas.drawLine(35f, 121f, 53f, 121f, strokePaint)
        canvas.drawLine(39f, 131f, 54f, 128f, strokePaint)
        canvas.drawLine(163f, 111f, 147f, 113f, strokePaint)
        canvas.drawLine(165f, 121f, 147f, 121f, strokePaint)
        canvas.drawLine(161f, 131f, 146f, 128f, strokePaint)
        strokePaint.alpha = 255

        // Blush cheeks
        fillPaint.color = blushColor
        fillPaint.alpha = if (expression == "love") 185 else 130
        canvas.drawOval(RectF(47f, 120f, 73f, 136f), fillPaint)
        canvas.drawOval(RectF(127f, 120f, 153f, 136f), fillPaint)
        fillPaint.alpha = 255

        // Eyes & brows
        drawEyesAndBrows(canvas)
        drawWardrobeGlasses(canvas)

        // Mouth
        drawMouth(canvas)
        drawWardrobeNeck(canvas)

        // Mood effects & contextual layered props (preserves Rumi's silhouette)
        when (prop) {
            "headphones" -> drawHeadphonesProp(canvas)
            "popcorn" -> drawPopcornProp(canvas)
            "book" -> drawBookProp(canvas)
            "cozy" -> drawCozyProp(canvas)
            "camera" -> drawCameraProp(canvas)
            "pencil" -> drawPencilProp(canvas)
            "lock" -> drawLockProp(canvas)
            "arrow_back" -> drawBackArrowProp(canvas)
            "torch" -> drawTorchProp(canvas)
            "graduation_cap" -> drawGraduationCapProp(canvas)
        }

        if (expression == "love") {
            drawHeart(canvas, 34f, 52f - sin(phase * 2f) * 5f, 0.72f)
            drawHeart(canvas, 168f, 48f - cos(phase * 2f) * 5f, 0.85f)
        } else if (expression == "happy" || prop == "cheer") {
            drawStar(canvas, 17f, 58f - sin(phase * 2f) * 4f, 9f)
            drawStar(canvas, 184f, 60f - cos(phase * 2f) * 4f, 7.5f)
        } else if (expression == "dance") {
            textPaint.color = Color.parseColor("#8F7AE0")
            textPaint.textSize = 24f
            canvas.drawText("♪", 20f, 56f - sin(phase * 2f) * 6f, textPaint)
            textPaint.color = Color.parseColor("#E889B0")
            canvas.drawText("♪", 180f, 52f - cos(phase * 2f) * 6f, textPaint)
        }

        canvas.restore()
        canvas.restore()
    }

    private fun drawGraduationCapProp(canvas: Canvas) {
        // Small purple mortarboard, positioned above the shared Rumi head silhouette.
        val cap = Path().apply {
            moveTo(67f, 43f); lineTo(100f, 27f); lineTo(133f, 43f); lineTo(100f, 59f); close()
        }
        fillPaint.color = Color.parseColor("#8E79D6")
        strokePaint.color = inkColor
        strokePaint.strokeWidth = 2.8f
        canvas.drawPath(cap, fillPaint)
        canvas.drawPath(cap, strokePaint)
        val band = Path().apply {
            moveTo(78f, 49f); lineTo(78f, 60f); quadTo(100f, 70f, 122f, 60f); lineTo(122f, 49f)
        }
        canvas.drawPath(band, strokePaint)
        strokePaint.color = Color.parseColor("#E9C7F3")
        strokePaint.strokeWidth = 2.2f
        canvas.drawLine(132f, 43f, 139f, 59f, strokePaint)
        fillPaint.color = Color.parseColor("#F4C6E2")
        canvas.drawCircle(139f, 61f, 3.2f, fillPaint)
    }

    private fun drawWardrobeOutfit(canvas: Canvas) {
        when (wardrobeProfile.optString("outfit", "")) {
            "hoodie" -> {
                val p = Path().apply { moveTo(58f,116f); quadTo(100f,99f,142f,116f); lineTo(160f,168f); quadTo(100f,185f,40f,168f); close() }
                fillPaint.color = Color.parseColor("#B9A4E8"); strokePaint.color = inkColor; strokePaint.strokeWidth = 3f
                canvas.drawPath(p, fillPaint); canvas.drawPath(p, strokePaint)
                canvas.drawArc(RectF(79f,113f,121f,150f), 0f, 180f, false, strokePaint)
                canvas.drawLine(100f,137f,100f,163f,strokePaint)
            }
            "sweater" -> {
                val p = Path().apply { moveTo(49f,118f); quadTo(100f,102f,151f,118f); lineTo(158f,166f); quadTo(100f,180f,42f,166f); close() }
                fillPaint.color = Color.parseColor("#E9A7BD"); strokePaint.color = inkColor; strokePaint.strokeWidth = 3f
                canvas.drawPath(p, fillPaint); canvas.drawPath(p, strokePaint)
                strokePaint.color = Color.parseColor("#FFF2F3"); strokePaint.strokeWidth = 3f
                canvas.drawLine(51f,137f,149f,137f,strokePaint); canvas.drawLine(51f,145f,149f,145f,strokePaint)
            }
            "dress" -> {
                val p = Path().apply { moveTo(77f,113f); quadTo(100f,123f,123f,113f); lineTo(151f,169f); quadTo(100f,187f,49f,169f); close() }
                fillPaint.color = Color.parseColor("#F4B7C9"); strokePaint.color = inkColor; strokePaint.strokeWidth = 3f
                canvas.drawPath(p, fillPaint); canvas.drawPath(p, strokePaint)
            }
            "pajamas" -> {
                val p = Path().apply { moveTo(55f,117f); quadTo(100f,104f,145f,117f); lineTo(155f,168f); quadTo(100f,182f,45f,168f); close() }
                fillPaint.color = Color.parseColor("#A9C8E9"); strokePaint.color = inkColor; strokePaint.strokeWidth = 3f
                canvas.drawPath(p, fillPaint); canvas.drawPath(p, strokePaint)
                fillPaint.color = Color.WHITE
                canvas.drawCircle(76f,143f,3f,fillPaint); canvas.drawCircle(100f,151f,3f,fillPaint); canvas.drawCircle(124f,140f,3f,fillPaint)
            }
        }
    }

    private fun drawWardrobeHeadwear(canvas: Canvas) {
        when (wardrobeProfile.optString("headwear", "")) {
            "beanie" -> {
                val p = Path().apply { moveTo(43f,70f); quadTo(48f,23f,100f,23f); quadTo(152f,24f,157f,70f); quadTo(100f,59f,43f,70f); close() }
                fillPaint.color = Color.parseColor("#E99AB5"); strokePaint.color = inkColor; strokePaint.strokeWidth = 3f
                canvas.drawPath(p,fillPaint); canvas.drawPath(p,strokePaint)
                canvas.drawOval(RectF(47f,63f,153f,79f),fillPaint); canvas.drawOval(RectF(47f,63f,153f,79f),strokePaint)
                fillPaint.color = Color.WHITE; canvas.drawCircle(100f,23f,6f,fillPaint)
            }
            "cap" -> {
                val p = Path().apply { moveTo(48f,67f); quadTo(56f,30f,101f,31f); quadTo(139f,31f,151f,65f); quadTo(95f,58f,48f,67f); close() }
                fillPaint.color = Color.parseColor("#8FB9DC"); strokePaint.color = inkColor; strokePaint.strokeWidth = 3f
                canvas.drawPath(p,fillPaint); canvas.drawPath(p,strokePaint)
                canvas.drawOval(RectF(105f,60f,165f,83f),fillPaint); canvas.drawOval(RectF(105f,60f,165f,83f),strokePaint)
            }
            "bucket" -> {
                val p = Path().apply { moveTo(48f,65f); quadTo(52f,29f,100f,29f); quadTo(148f,29f,152f,65f); lineTo(166f,76f); quadTo(100f,91f,34f,76f); close() }
                fillPaint.color = Color.parseColor("#E8C6A4"); strokePaint.color = inkColor; strokePaint.strokeWidth = 3f
                canvas.drawPath(p,fillPaint); canvas.drawPath(p,strokePaint)
            }
        }
        when (wardrobeProfile.optString("hairpin", "")) {
            "clip" -> { strokePaint.color = Color.parseColor("#E98EAA"); strokePaint.strokeWidth = 5f; canvas.drawLine(130f,65f,148f,73f,strokePaint); canvas.drawLine(128f,72f,146f,80f,strokePaint) }
            "star" -> drawStar(canvas, 143f, 65f, 9f)
            "ribbon" -> drawCenteredPinkBow(canvas)
        }
    }

    private fun drawWardrobeHeadphones(canvas: Canvas) {
        if (wardrobeProfile.optString("headphones", "") !in setOf("headphones", "gaming")) return
        strokePaint.color = if (wardrobeProfile.optString("headphones") == "gaming") Color.parseColor("#8E7AD0") else Color.parseColor("#4A3A4D")
        strokePaint.strokeWidth = 8f
        canvas.drawArc(RectF(35f,32f,165f,151f),192f,156f,false,strokePaint)
        fillPaint.color = Color.parseColor("#D5B9ED"); strokePaint.color = inkColor; strokePaint.strokeWidth = 2.5f
        val left = RectF(31f,91f,53f,128f); val right = RectF(147f,91f,169f,128f)
        canvas.drawRoundRect(left,8f,8f,fillPaint); canvas.drawRoundRect(left,8f,8f,strokePaint)
        canvas.drawRoundRect(right,8f,8f,fillPaint); canvas.drawRoundRect(right,8f,8f,strokePaint)
    }

    private fun drawWardrobeGlasses(canvas: Canvas) {
        val style = wardrobeProfile.optString("glasses", "")
        if (style !in setOf("round", "square", "shades")) return
        strokePaint.color = inkColor; strokePaint.strokeWidth = 3.5f
        if (style == "round") {
            fillPaint.color = Color.TRANSPARENT
            canvas.drawCircle(73f,111f,13f,strokePaint); canvas.drawCircle(127f,111f,13f,strokePaint)
        } else {
            val left = RectF(57f,98f,89f,123f); val right = RectF(111f,98f,143f,123f)
            if (style == "shades") { fillPaint.color = Color.parseColor("#473D55"); canvas.drawRoundRect(left,8f,8f,fillPaint); canvas.drawRoundRect(right,8f,8f,fillPaint) }
            canvas.drawRoundRect(left,5f,5f,strokePaint); canvas.drawRoundRect(right,5f,5f,strokePaint)
        }
        canvas.drawLine(86f,108f,114f,108f,strokePaint)
    }

    private fun drawWardrobeNeck(canvas: Canvas) {
        when (wardrobeProfile.optString("neck", "")) {
            "scarf" -> {
                val p = Path().apply { moveTo(67f,145f); quadTo(100f,158f,133f,145f); lineTo(129f,158f); quadTo(100f,170f,71f,158f); close() }
                fillPaint.color = Color.parseColor("#E78DA9"); strokePaint.color = inkColor; strokePaint.strokeWidth = 2.5f
                canvas.drawPath(p,fillPaint); canvas.drawPath(p,strokePaint)
                val tail = Path().apply { moveTo(120f,155f); lineTo(132f,179f); lineTo(118f,175f); lineTo(114f,157f); close() }
                canvas.drawPath(tail,fillPaint); canvas.drawPath(tail,strokePaint)
            }
            "bandana" -> {
                val p = Path().apply { moveTo(70f,143f); quadTo(100f,156f,130f,143f); lineTo(100f,178f); close() }
                fillPaint.color = Color.parseColor("#9FC7DF"); strokePaint.color = inkColor; strokePaint.strokeWidth = 2.5f
                canvas.drawPath(p,fillPaint); canvas.drawPath(p,strokePaint)
            }
            "bow" -> drawCenteredPinkBow(canvas)
        }
    }

    private fun drawHeadphonesProp(canvas: Canvas) {
        strokePaint.color = Color.parseColor("#4A3A4D")
        strokePaint.strokeWidth = 6f
        canvas.drawArc(RectF(21f, 34f, 179f, 152f), 192f, 156f, false, strokePaint)
        strokePaint.color = Color.parseColor("#C7B8F3")
        strokePaint.strokeWidth = 3f
        canvas.drawArc(RectF(21f, 34f, 179f, 152f), 192f, 156f, false, strokePaint)

        // Cushioned earcups over side cheeks
        fillPaint.color = Color.parseColor("#8F7AE0")
        strokePaint.color = inkColor
        strokePaint.strokeWidth = 2.6f
        canvas.drawOval(RectF(12f, 88f, 32f, 126f), fillPaint)
        canvas.drawOval(RectF(12f, 88f, 32f, 126f), strokePaint)
        canvas.drawOval(RectF(168f, 88f, 188f, 126f), fillPaint)
        canvas.drawOval(RectF(168f, 88f, 188f, 126f), strokePaint)
    }

    private fun drawPopcornProp(canvas: Canvas) {
        // Red & white striped popcorn bucket in front
        val bucket = Path().apply {
            moveTo(74f, 146f)
            lineTo(126f, 146f)
            lineTo(118f, 184f)
            lineTo(82f, 184f)
            close()
        }
        fillPaint.color = Color.parseColor("#FFFDF9")
        strokePaint.color = inkColor
        strokePaint.strokeWidth = 2.4f
        canvas.drawPath(bucket, fillPaint)
        fillPaint.color = Color.parseColor("#EA5A67")
        canvas.drawRect(86f, 148f, 95f, 182f, fillPaint)
        canvas.drawRect(105f, 148f, 114f, 182f, fillPaint)
        canvas.drawPath(bucket, strokePaint)

        // Fluffy popcorn kernels on top
        fillPaint.color = Color.parseColor("#FFE799")
        val kernels = listOf(82f to 143f, 94f to 138f, 106f to 139f, 117f to 143f, 100f to 145f)
        kernels.forEach { (kx, ky) ->
            canvas.drawCircle(kx, ky, 7.5f, fillPaint)
            canvas.drawCircle(kx, ky, 7.5f, strokePaint)
        }
    }

    private fun drawBookProp(canvas: Canvas) {
        val leftPage = Path().apply {
            moveTo(100f, 150f)
            quadTo(82f, 143f, 68f, 149f)
            lineTo(68f, 178f)
            quadTo(84f, 172f, 100f, 178f)
            close()
        }
        val rightPage = Path().apply {
            moveTo(100f, 150f)
            quadTo(118f, 143f, 132f, 149f)
            lineTo(132f, 178f)
            quadTo(116f, 172f, 100f, 178f)
            close()
        }
        fillPaint.color = Color.parseColor("#FFFDF8")
        strokePaint.color = inkColor
        strokePaint.strokeWidth = 2.4f
        canvas.drawPath(leftPage, fillPaint)
        canvas.drawPath(leftPage, strokePaint)
        canvas.drawPath(rightPage, fillPaint)
        canvas.drawPath(rightPage, strokePaint)
    }

    private fun drawCozyProp(canvas: Canvas) {
        fillPaint.color = Color.parseColor("#C7B8F3")
        fillPaint.alpha = 210
        strokePaint.color = inkColor
        strokePaint.strokeWidth = 2.4f
        val scarf = RectF(56f, 148f, 144f, 168f)
        canvas.drawRoundRect(scarf, 10f, 10f, fillPaint)
        canvas.drawRoundRect(scarf, 10f, 10f, strokePaint)
        fillPaint.alpha = 255
    }

    private fun drawCameraProp(canvas: Canvas) {
        // Cute mini pastel/dark camera in front
        fillPaint.color = Color.parseColor("#2A2D3E")
        strokePaint.color = inkColor
        strokePaint.strokeWidth = 2.4f
        val body = RectF(70f, 144f, 130f, 180f)
        canvas.drawRoundRect(body, 9f, 9f, fillPaint)
        canvas.drawRoundRect(body, 9f, 9f, strokePaint)
        fillPaint.color = Color.parseColor("#7EB8F7")
        canvas.drawCircle(100f, 162f, 11f, fillPaint)
        canvas.drawCircle(100f, 162f, 11f, strokePaint)
        fillPaint.color = Color.parseColor("#FFE08A")
        canvas.drawCircle(120f, 151f, 3.5f, fillPaint)
    }

    private fun drawPencilProp(canvas: Canvas) {
        // Small notebook + pencil
        fillPaint.color = Color.parseColor("#FFF8E8")
        strokePaint.color = inkColor
        strokePaint.strokeWidth = 2.2f
        val pad = RectF(72f, 146f, 118f, 184f)
        canvas.drawRoundRect(pad, 6f, 6f, fillPaint)
        canvas.drawRoundRect(pad, 6f, 6f, strokePaint)
        // Diagonal golden pencil
        canvas.save()
        canvas.translate(122f, 156f)
        canvas.rotate(32f)
        fillPaint.color = Color.parseColor("#FFD77F")
        canvas.drawRoundRect(RectF(-4f, -18f, 4f, 16f), 2f, 2f, fillPaint)
        canvas.drawRoundRect(RectF(-4f, -18f, 4f, 16f), 2f, 2f, strokePaint)
        canvas.restore()
    }

    private fun drawLockProp(canvas: Canvas) {
        strokePaint.color = Color.parseColor("#C7B8F3")
        strokePaint.strokeWidth = 4f
        canvas.drawArc(RectF(86f, 136f, 114f, 164f), 180f, 180f, false, strokePaint)
        fillPaint.color = Color.parseColor("#E889B0")
        strokePaint.color = inkColor
        strokePaint.strokeWidth = 2.4f
        val body = RectF(80f, 152f, 120f, 182f)
        canvas.drawRoundRect(body, 8f, 8f, fillPaint)
        canvas.drawRoundRect(body, 8f, 8f, strokePaint)
        fillPaint.color = Color.WHITE
        canvas.drawCircle(100f, 167f, 4f, fillPaint)
    }

    private fun drawBackArrowProp(canvas: Canvas) {
        fillPaint.color = Color.parseColor("#C7B8F3")
        strokePaint.color = inkColor
        strokePaint.strokeWidth = 2.4f
        val badge = RectF(24f, 126f, 62f, 156f)
        canvas.drawRoundRect(badge, 12f, 12f, fillPaint)
        canvas.drawRoundRect(badge, 12f, 12f, strokePaint)
        strokePaint.color = Color.parseColor("#28243A")
        strokePaint.strokeWidth = 3f
        canvas.drawLine(50f, 141f, 34f, 141f, strokePaint)
        canvas.drawLine(41f, 134f, 34f, 141f, strokePaint)
        canvas.drawLine(41f, 148f, 34f, 141f, strokePaint)
    }

    private fun drawTorchProp(canvas: Canvas) {
        // Warm light glow + tiny lantern/torch
        val glowAlpha = (110 + 45 * sin(phase * 3f)).toInt().coerceIn(60, 180)
        fillPaint.color = Color.parseColor("#FFE08A")
        fillPaint.alpha = glowAlpha
        canvas.drawCircle(148f, 138f, 24f, fillPaint)
        fillPaint.alpha = 255
        strokePaint.color = inkColor
        strokePaint.strokeWidth = 2.2f
        val handle = RectF(138f, 146f, 154f, 180f)
        fillPaint.color = Color.parseColor("#4A4458")
        canvas.drawRoundRect(handle, 5f, 5f, fillPaint)
        canvas.drawRoundRect(handle, 5f, 5f, strokePaint)
        fillPaint.color = Color.parseColor("#FFE08A")
        canvas.drawCircle(146f, 142f, 9f, fillPaint)
        canvas.drawCircle(146f, 142f, 9f, strokePaint)
    }

    private fun drawEars(canvas: Canvas) {
        val outerL = Path().apply {
            moveTo(30f, 100f)
            cubicTo(23f, 78f, 25f, 56f, 32f, 38f)
            cubicTo(49f, 41f, 69f, 52f, 84f, 68f)
            close()
        }
        val innerL = Path().apply {
            moveTo(37f, 88f)
            cubicTo(33f, 74f, 34f, 60f, 38f, 48f)
            cubicTo(49f, 52f, 60f, 59f, 70f, 68f)
            close()
        }
        val outerR = Path().apply {
            moveTo(170f, 100f)
            cubicTo(177f, 78f, 175f, 56f, 168f, 38f)
            cubicTo(151f, 41f, 131f, 52f, 116f, 68f)
            close()
        }
        val innerR = Path().apply {
            moveTo(163f, 88f)
            cubicTo(167f, 74f, 166f, 60f, 162f, 48f)
            cubicTo(151f, 52f, 140f, 59f, 130f, 68f)
            close()
        }
        fillPaint.shader = earShader
        strokePaint.color = inkColor
        strokePaint.strokeWidth = 3.2f
        canvas.drawPath(outerL, fillPaint)
        canvas.drawPath(outerL, strokePaint)
        canvas.drawPath(outerR, fillPaint)
        canvas.drawPath(outerR, strokePaint)

        fillPaint.shader = null
        fillPaint.color = innerEarColor
        strokePaint.strokeWidth = 1.8f
        canvas.drawPath(innerL, fillPaint)
        canvas.drawPath(innerL, strokePaint)
        canvas.drawPath(innerR, fillPaint)
        canvas.drawPath(innerR, strokePaint)
    }

    private fun drawArm(canvas: Canvas, x: Float, y: Float, rotDeg: Float) {
        canvas.save()
        canvas.translate(x, y)
        canvas.rotate(rotDeg)
        val p = Path().apply {
            moveTo(0f, -3f)
            cubicTo(-9f, -3f, -12f, 9f, -10f, 22f)
            cubicTo(-8f, 33f, 8f, 33f, 10f, 22f)
            cubicTo(12f, 9f, 9f, -3f, 0f, -3f)
            close()
        }
        fillPaint.shader = bodyShader
        strokePaint.color = inkColor
        strokePaint.strokeWidth = 3f
        canvas.drawPath(p, fillPaint)
        canvas.drawPath(p, strokePaint)
        fillPaint.shader = null
        canvas.restore()
    }

    private fun drawForelock(canvas: Canvas) {
        val outer = Path().apply {
            moveTo(76f, 77f)
            cubicTo(70f, 57f, 84f, 42f, 102f, 44f)
            cubicTo(123f, 46f, 129f, 67f, 115f, 79f)
            cubicTo(104f, 87f, 83f, 86f, 76f, 77f)
            close()
        }
        fillPaint.shader = bodyShader
        strokePaint.color = inkColor
        strokePaint.strokeWidth = 3.2f
        canvas.drawPath(outer, fillPaint)
        canvas.drawPath(outer, strokePaint)
        fillPaint.shader = null

        val swirl = Path().apply {
            moveTo(112f, 70f)
            cubicTo(113f, 60f, 101f, 56f, 93f, 62f)
            cubicTo(85f, 69f, 89f, 81f, 100f, 81f)
            cubicTo(110f, 81f, 113f, 73f, 107f, 67f)
            cubicTo(102f, 63f, 95f, 67f, 98f, 72f)
        }
        strokePaint.strokeWidth = 2.6f
        canvas.drawPath(swirl, strokePaint)
    }

    private fun drawCenteredPinkBow(canvas: Canvas) {
        val leftLoop = Path().apply {
            moveTo(99f, 39f)
            cubicTo(88f, 26f, 69f, 28f, 69f, 39f)
            cubicTo(69f, 50f, 88f, 52f, 99f, 42f)
            close()
        }
        val rightLoop = Path().apply {
            moveTo(105f, 39f)
            cubicTo(116f, 26f, 135f, 28f, 135f, 39f)
            cubicTo(135f, 50f, 116f, 52f, 105f, 42f)
            close()
        }
        fillPaint.shader = bowShader
        strokePaint.color = inkColor
        strokePaint.strokeWidth = 2.6f
        canvas.drawPath(leftLoop, fillPaint)
        canvas.drawPath(leftLoop, strokePaint)
        canvas.drawPath(rightLoop, fillPaint)
        canvas.drawPath(rightLoop, strokePaint)
        fillPaint.shader = null

        fillPaint.color = bowKnotColor
        val knot = RectF(95.8f, 35f, 108.2f, 47f)
        canvas.drawOval(knot, fillPaint)
        canvas.drawOval(knot, strokePaint)
    }

    private fun drawEyesAndBrows(canvas: Canvas) {
        val blinking = sin(phase) > 0.96f && expression == "idle"
        strokePaint.color = inkColor
        when {
            blinking -> {
                strokePaint.strokeWidth = 3.4f
                canvas.drawArc(RectF(59f, 107f, 81f, 118f), 10f, 160f, false, strokePaint)
                canvas.drawArc(RectF(119f, 107f, 141f, 118f), 10f, 160f, false, strokePaint)
            }
            expression == "happy" || expression == "dance" -> {
                strokePaint.strokeWidth = 3.6f
                canvas.drawArc(RectF(59f, 104f, 81f, 122f), 190f, 160f, false, strokePaint)
                canvas.drawArc(RectF(119f, 104f, 141f, 122f), 190f, 160f, false, strokePaint)
            }
            expression == "mischievous" -> {
                fillPaint.color = eyeColor
                canvas.drawOval(RectF(63.7f, 105.8f, 76.3f, 120.2f), fillPaint)
                strokePaint.strokeWidth = 3.4f
                canvas.drawArc(RectF(120f, 106f, 141f, 118f), 190f, 160f, false, strokePaint)
            }
            expression == "love" -> {
                drawHeart(canvas, 70f, 112f, 0.95f)
                drawHeart(canvas, 130f, 112f, 0.95f)
            }
            expression == "sleepy" || expression == "yawn" -> {
                fillPaint.color = eyeColor
                canvas.drawOval(RectF(63.6f, 112.4f, 76.4f, 119.6f), fillPaint)
                canvas.drawOval(RectF(123.6f, 112.4f, 136.4f, 119.6f), fillPaint)
                strokePaint.strokeWidth = 3f
                canvas.drawArc(RectF(58f, 108f, 82f, 116f), 190f, 160f, false, strokePaint)
                canvas.drawArc(RectF(118f, 108f, 142f, 116f), 190f, 160f, false, strokePaint)
            }
            expression == "angry" -> {
                fillPaint.color = eyeColor
                canvas.drawOval(RectF(63.7f, 105.8f, 76.3f, 120.2f), fillPaint)
                canvas.drawOval(RectF(123.7f, 105.8f, 136.3f, 120.2f), fillPaint)
                strokePaint.strokeWidth = 3.6f
                canvas.drawLine(56f, 94f, 82f, 103f, strokePaint)
                canvas.drawLine(144f, 94f, 118f, 103f, strokePaint)
            }
            expression == "sad" -> {
                fillPaint.color = eyeColor
                canvas.drawOval(RectF(63.7f, 105.8f, 76.3f, 120.2f), fillPaint)
                canvas.drawOval(RectF(123.7f, 105.8f, 136.3f, 120.2f), fillPaint)
                strokePaint.strokeWidth = 3.2f
                canvas.drawLine(58f, 99f, 81f, 93f, strokePaint)
                canvas.drawLine(142f, 99f, 119f, 93f, strokePaint)
            }
            expression == "dizzy" -> {
                strokePaint.strokeWidth = 3f
                val spin = (phase * 180f) % 360f
                canvas.drawArc(RectF(60f, 103f, 80f, 123f), spin, 285f, false, strokePaint)
                canvas.drawArc(RectF(120f, 103f, 140f, 123f), -spin, 285f, false, strokePaint)
            }
            expression == "surprised" -> {
                fillPaint.color = Color.WHITE
                strokePaint.strokeWidth = 2.8f
                canvas.drawCircle(70f, 113f, 9.5f, fillPaint)
                canvas.drawCircle(70f, 113f, 9.5f, strokePaint)
                canvas.drawCircle(130f, 113f, 9.5f, fillPaint)
                canvas.drawCircle(130f, 113f, 9.5f, strokePaint)
                fillPaint.color = eyeColor
                canvas.drawCircle(70f, 113f, 2.5f, fillPaint)
                canvas.drawCircle(130f, 113f, 2.5f, fillPaint)
            }
            else -> {
                fillPaint.color = eyeColor
                canvas.drawOval(RectF(63.7f, 105.8f, 76.3f, 120.2f), fillPaint)
                canvas.drawOval(RectF(123.7f, 105.8f, 136.3f, 120.2f), fillPaint)
            }
        }
    }

    private fun drawMouth(canvas: Canvas) {
        strokePaint.color = inkColor
        when (expression) {
            "happy", "love", "eating", "dance" -> {
                strokePaint.strokeWidth = 2.6f
                val wPath = Path().apply {
                    moveTo(91f, 118f)
                    quadTo(95.5f, 124f, 100f, 118f)
                    quadTo(104.5f, 124f, 109f, 118f)
                }
                canvas.drawPath(wPath, strokePaint)
                val open = Path().apply {
                    moveTo(92f, 124f)
                    quadTo(100f, 126.5f, 108f, 124f)
                    quadTo(107f, 136f, 100f, 136f)
                    quadTo(93f, 136f, 92f, 124f)
                    close()
                }
                fillPaint.color = mouthFill
                strokePaint.strokeWidth = 2.4f
                canvas.drawPath(open, fillPaint)
                canvas.drawPath(open, strokePaint)
                fillPaint.color = tongueFill
                canvas.drawOval(RectF(95f, 129.4f, 105f, 134.6f), fillPaint)
            }
            "yawn" -> {
                val yawn = Path().apply {
                    moveTo(91f, 118f)
                    quadTo(100f, 114f, 109f, 118f)
                    quadTo(114f, 135f, 100f, 140f)
                    quadTo(86f, 135f, 91f, 118f)
                    close()
                }
                fillPaint.color = mouthFill
                strokePaint.strokeWidth = 2.6f
                canvas.drawPath(yawn, fillPaint)
                canvas.drawPath(yawn, strokePaint)
            }
            "dizzy" -> {
                fillPaint.color = mouthFill
                canvas.drawOval(RectF(95f, 122f, 105f, 132f), fillPaint)
            }
            "surprised" -> {
                fillPaint.color = mouthFill
                strokePaint.strokeWidth = 2.4f
                canvas.drawOval(RectF(95.4f, 121f, 104.6f, 133f), fillPaint)
                canvas.drawOval(RectF(95.4f, 121f, 104.6f, 133f), strokePaint)
            }
            "sad", "angry" -> {
                val sad = Path().apply {
                    moveTo(89f, 133f)
                    quadTo(93f, 121f, 100f, 126f)
                    quadTo(107f, 121f, 111f, 133f)
                    quadTo(100f, 127f, 89f, 133f)
                    close()
                }
                fillPaint.color = Color.parseColor("#E48A94")
                strokePaint.strokeWidth = 2.4f
                canvas.drawPath(sad, fillPaint)
                canvas.drawPath(sad, strokePaint)
            }
            "mischievous" -> {
                val smirk = Path().apply {
                    moveTo(90f, 124f)
                    quadTo(95f, 130f, 99f, 124f)
                    quadTo(104f, 130f, 113f, 119f)
                }
                strokePaint.strokeWidth = 2.9f
                canvas.drawPath(smirk, strokePaint)
            }
            else -> {
                val w = Path().apply {
                    moveTo(91f, 121f)
                    quadTo(95.5f, 128.5f, 100f, 121f)
                    quadTo(104.5f, 128.5f, 109f, 121f)
                }
                strokePaint.strokeWidth = 2.9f
                canvas.drawPath(w, strokePaint)
            }
        }
    }

    private fun drawHeart(canvas: Canvas, cx: Float, cy: Float, scale: Float) {
        canvas.save()
        canvas.translate(cx, cy)
        canvas.scale(scale, scale)
        val p = Path().apply {
            moveTo(0f, 11f)
            cubicTo(-14f, 1f, -12f, -11f, -4f, -11f)
            cubicTo(0f, -11f, 0f, -7f, 0f, -7f)
            cubicTo(0f, -7f, 0f, -11f, 4f, -11f)
            cubicTo(12f, -11f, 14f, 1f, 0f, 11f)
            close()
        }
        fillPaint.color = heartFill
        strokePaint.color = heartStroke
        strokePaint.strokeWidth = 2f
        canvas.drawPath(p, fillPaint)
        canvas.drawPath(p, strokePaint)
        canvas.restore()
    }

    private fun drawStar(canvas: Canvas, cx: Float, cy: Float, r: Float) {
        val s = r * 0.28f
        val p = Path().apply {
            moveTo(cx, cy - r)
            quadTo(cx + s, cy - s, cx + r, cy)
            quadTo(cx + s, cy + s, cx, cy + r)
            quadTo(cx - s, cy + s, cx - r, cy)
            quadTo(cx - s, cy - s, cx, cy - r)
            close()
        }
        fillPaint.color = starFill
        strokePaint.color = starStroke
        strokePaint.strokeWidth = 1.6f
        canvas.drawPath(p, fillPaint)
        canvas.drawPath(p, strokePaint)
    }

    private fun drawSleepingPod(canvas: Canvas, bobY: Float) {
        // Matches POD_SVG in web/js/companion.js (red/white sleep pod + Zzz)
        canvas.save()
        canvas.translate(0f, bobY + 10f)

        val podOutline = Color.parseColor("#4A3A3D")
        val bandColor = Color.parseColor("#3A2F33")

        // White bottom half
        fillPaint.color = Color.parseColor("#FBF8F8")
        strokePaint.color = podOutline
        strokePaint.strokeWidth = 5f
        val bot = RectF(32f, 34f, 168f, 170f)
        canvas.drawArc(bot, 0f, 180f, true, fillPaint)
        canvas.drawArc(bot, 0f, 180f, true, strokePaint)

        // Red top dome
        fillPaint.color = Color.parseColor("#EA4A4F")
        canvas.drawArc(bot, 180f, 180f, true, fillPaint)
        canvas.drawArc(bot, 180f, 180f, true, strokePaint)

        // Dome highlight
        strokePaint.color = Color.WHITE
        strokePaint.alpha = 115
        strokePaint.strokeWidth = 7f
        canvas.drawArc(RectF(46f, 48f, 154f, 156f), 198f, 48f, false, strokePaint)
        strokePaint.alpha = 255

        // Center dark band
        strokePaint.color = bandColor
        strokePaint.strokeWidth = 8.5f
        canvas.drawLine(32f, 102f, 168f, 102f, strokePaint)

        // Center button + glowing pink LED
        fillPaint.color = Color.WHITE
        strokePaint.strokeWidth = 5f
        canvas.drawCircle(100f, 114f, 15f, fillPaint)
        canvas.drawCircle(100f, 114f, 15f, strokePaint)

        val pulse = (0.5f + 0.5f * sin(phase * 1.5f))
        fillPaint.color = Color.rgb(255, (140 + 60 * pulse).toInt(), (180 + 40 * pulse).toInt())
        strokePaint.strokeWidth = 2.6f
        canvas.drawCircle(100f, 114f, 7.5f, fillPaint)
        canvas.drawCircle(100f, 114f, 7.5f, strokePaint)

        // Floating Zzz
        val zDrift = ((phase / (2f * PI.toFloat())) * 24f) % 24f
        textPaint.color = Color.parseColor("#EDE8FF")
        textPaint.textSize = 22f
        canvas.drawText("Z", 148f, 44f - zDrift, textPaint)
        textPaint.textSize = 16f
        canvas.drawText("z", 164f, 30f - zDrift * 0.8f, textPaint)
        canvas.restore()
    }
}
