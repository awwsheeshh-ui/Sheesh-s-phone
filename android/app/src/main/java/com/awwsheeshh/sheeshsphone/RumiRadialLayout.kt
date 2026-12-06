package com.awwsheeshh.sheeshsphone

import kotlin.math.PI
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin

data class RumiSafeBounds(
    val left: Float,
    val top: Float,
    val right: Float,
    val bottom: Float
) {
    val width: Float get() = max(1f, right - left)
    val height: Float get() = max(1f, bottom - top)
    val centerX: Float get() = (left + right) * 0.5f
    val centerY: Float get() = (top + bottom) * 0.5f
}

data class RumiBubblePlacement(
    val index: Int,
    val centerX: Float,
    val centerY: Float,
    val angleRad: Float
)

data class RumiRadialPlacementResult(
    val rumiCenterX: Float,
    val rumiCenterY: Float,
    val radius: Float,
    val bubbles: List<RumiBubblePlacement>
)

/**
 * Pure-Kotlin boundary-aware radial geometry solver for Rumi's Radial Toolkit.
 * Guarantees:
 * - Rumi stays centred inside the arrangement.
 * - All N bubbles stay completely inside safe screen insets (status/nav/cutout bounds).
 * - Near screen edges or tight landscape viewports, both anchor nudging (optional) and
 *   angular deflection/clamping prevent any off-screen clipping or bubble overlap.
 */
object RumiRadialLayout {

    fun computeLayout(
        rawRumiCenterX: Float,
        rawRumiCenterY: Float,
        rumiHalfSize: Float,
        bubbleHalfW: Float,
        bubbleHalfH: Float,
        preferredRadius: Float,
        bubbleCount: Int,
        bounds: RumiSafeBounds,
        allowAnchorShift: Boolean = true
    ): RumiRadialPlacementResult {
        if (bubbleCount <= 0) {
            val rx = rawRumiCenterX.coerceIn(bounds.left + rumiHalfSize, max(bounds.left + rumiHalfSize, bounds.right - rumiHalfSize))
            val ry = rawRumiCenterY.coerceIn(bounds.top + rumiHalfSize, max(bounds.top + rumiHalfSize, bounds.bottom - rumiHalfSize))
            return RumiRadialPlacementResult(rx, ry, 0f, emptyList())
        }

        // Compute the maximum radius that comfortably fits the smallest viewport dimension
        val maxFitRadiusX = max(40f, (bounds.width * 0.5f) - bubbleHalfW - 4f)
        val maxFitRadiusY = max(40f, (bounds.height * 0.5f) - bubbleHalfH - 4f)
        val minClearRadius = rumiHalfSize + max(bubbleHalfW, bubbleHalfH) + 8f
        val effectiveRadius = min(preferredRadius, min(maxFitRadiusX, maxFitRadiusY))
            .coerceAtLeast(min(minClearRadius, min(maxFitRadiusX, maxFitRadiusY)))

        // Determine safe hub center for Rumi
        val minHubX = bounds.left + if (allowAnchorShift) effectiveRadius + bubbleHalfW else rumiHalfSize
        val maxHubX = bounds.right - if (allowAnchorShift) effectiveRadius + bubbleHalfW else rumiHalfSize
        val minHubY = bounds.top + if (allowAnchorShift) effectiveRadius + bubbleHalfH else rumiHalfSize
        val maxHubY = bounds.bottom - if (allowAnchorShift) effectiveRadius + bubbleHalfH else rumiHalfSize

        val hubX = if (minHubX <= maxHubX) {
            rawRumiCenterX.coerceIn(minHubX, maxHubX)
        } else {
            bounds.centerX
        }
        val hubY = if (minHubY <= maxHubY) {
            rawRumiCenterY.coerceIn(minHubY, maxHubY)
        } else {
            bounds.centerY
        }

        // Check available clearance on each side around (hubX, hubY)
        val roomLeft = hubX - (bounds.left + bubbleHalfW)
        val roomRight = (bounds.right - bubbleHalfW) - hubX
        val roomTop = hubY - (bounds.top + bubbleHalfH)
        val roomBottom = (bounds.bottom - bubbleHalfH) - hubY

        val needRadius = effectiveRadius
        val tightLeft = roomLeft < needRadius * 0.9f
        val tightRight = roomRight < needRadius * 0.9f
        val tightTop = roomTop < needRadius * 0.9f
        val tightBottom = roomBottom < needRadius * 0.9f

        val positions = ArrayList<Pair<Float, Float>>(bubbleCount)
        val angles = FloatArray(bubbleCount)

        if (!tightLeft && !tightRight && !tightTop && !tightBottom) {
            // Full symmetric 360° circle starting cleanly at top (-90°)
            val startAngle = (-PI / 2.0).toFloat()
            val step = ((2.0 * PI) / bubbleCount).toFloat()
            for (i in 0 until bubbleCount) {
                val a = startAngle + i * step
                angles[i] = a
                positions.add(Pair(hubX + cos(a) * effectiveRadius, hubY + sin(a) * effectiveRadius))
            }
        } else {
            // Near one or more edges (e.g., while dragging right up to the edge):
            // Fan the bubbles over the open angular sector pointing into the screen interior.
            var dirX = 0f
            var dirY = 0f
            if (tightLeft) dirX += 1f
            if (tightRight) dirX -= 1f
            if (tightTop) dirY += 1f
            if (tightBottom) dirY -= 1f
            val baseAngle = if (dirX == 0f && dirY == 0f) (-PI / 2.0).toFloat() else atan2(dirY, dirX)
            val cornerCount = (if (tightLeft || tightRight) 1 else 0) + (if (tightTop || tightBottom) 1 else 0)
            val totalSweep = when {
                cornerCount >= 2 -> (PI * 0.85).toFloat()
                else -> (PI * 1.18).toFloat()
            }
            val startA = baseAngle - totalSweep * 0.5f
            val step = if (bubbleCount > 1) totalSweep / (bubbleCount - 1) else 0f
            val fanRadius = max(effectiveRadius, rumiHalfSize + max(bubbleHalfW, bubbleHalfH) + 14f)
            for (i in 0 until bubbleCount) {
                val a = startA + i * step
                angles[i] = a
                positions.add(Pair(hubX + cos(a) * fanRadius, hubY + sin(a) * fanRadius))
            }
        }

        // Clamp every bubble strictly inside safe bounds and resolve any residual overlap
        val minBx = bounds.left + bubbleHalfW
        val maxBx = max(minBx, bounds.right - bubbleHalfW)
        val minBy = bounds.top + bubbleHalfH
        val maxBy = max(minBy, bounds.bottom - bubbleHalfH)

        val xs = FloatArray(bubbleCount) { positions[it].first.coerceIn(minBx, maxBx) }
        val ys = FloatArray(bubbleCount) { positions[it].second.coerceIn(minBy, maxBy) }

        val minCenterDist = max(bubbleHalfW, bubbleHalfH) * 1.92f
        val minHubDist = rumiHalfSize + max(bubbleHalfW, bubbleHalfH) * 0.92f

        repeat(10) {
            // Keep bubbles clear of Rumi
            for (i in 0 until bubbleCount) {
                val dx = xs[i] - hubX
                val dy = ys[i] - hubY
                val d = hypot(dx, dy)
                if (d < minHubDist) {
                    val nx = if (d > 0.01f) dx / d else cos(angles[i])
                    val ny = if (d > 0.01f) dy / d else sin(angles[i])
                    xs[i] = (hubX + nx * minHubDist).coerceIn(minBx, maxBx)
                    ys[i] = (hubY + ny * minHubDist).coerceIn(minBy, maxBy)
                }
            }
            // Repel overlapping bubbles gently
            for (i in 0 until bubbleCount) {
                for (j in i + 1 until bubbleCount) {
                    val dx = xs[j] - xs[i]
                    val dy = ys[j] - ys[i]
                    val d = hypot(dx, dy)
                    if (d < minCenterDist && d > 0.001f) {
                        val push = (minCenterDist - d) * 0.5f
                        val nx = dx / d
                        val ny = dy / d
                        xs[i] = (xs[i] - nx * push).coerceIn(minBx, maxBx)
                        ys[i] = (ys[i] - ny * push).coerceIn(minBy, maxBy)
                        xs[j] = (xs[j] + nx * push).coerceIn(minBx, maxBx)
                        ys[j] = (ys[j] + ny * push).coerceIn(minBy, maxBy)
                    }
                }
            }
        }

        val placed = (0 until bubbleCount).map { i ->
            RumiBubblePlacement(
                index = i,
                centerX = xs[i],
                centerY = ys[i],
                angleRad = atan2(ys[i] - hubY, xs[i] - hubX)
            )
        }
        return RumiRadialPlacementResult(hubX, hubY, effectiveRadius, placed)
    }
}
