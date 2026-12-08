package com.awwsheeshh.sheeshsphone

/** A point reflected back into the screen after crossing one or more bounds. */
data class ScreenPoint(val x: Float, val y: Float)

/**
 * Pure screen-space rebound math shared by direct dragging. Each axis is
 * reflected independently, so a corner hit rebounds on both axes in the same
 * update. Higher restitution carries the mascot farther back from the edge.
 */
object ScreenSpaceBounce {
    const val RUMI_RESTITUTION = 0.24f
    const val BLUE_RESTITUTION = 0.82f
    const val GREY_RESTITUTION = 0.86f

    fun reflect(
        x: Float,
        y: Float,
        minX: Float,
        maxX: Float,
        minY: Float,
        maxY: Float,
        restitution: Float
    ): ScreenPoint {
        require(maxX >= minX && maxY >= minY) { "Bounds must not be inverted" }
        val elasticity = restitution.coerceIn(0f, 1f)
        return ScreenPoint(
            reflectAxis(x, minX, maxX, elasticity),
            reflectAxis(y, minY, maxY, elasticity)
        )
    }

    private fun reflectAxis(value: Float, low: Float, high: Float, elasticity: Float): Float {
        if (high == low) return low
        var reflected = value
        // Large pointer deltas can cross more than one screen width. Bound the
        // loop while retaining a final in-range clamp for pathological inputs.
        repeat(8) {
            if (reflected < low) reflected = low + (low - reflected) * elasticity
            else if (reflected > high) reflected = high - (reflected - high) * elasticity
            else return reflected
        }
        return reflected.coerceIn(low, high)
    }
}
