package com.awwsheeshh.sheeshsphone.grey

import android.view.Choreographer

/**
 * Runs a [GreyThrowSimulator] on the display's frame clock and reports the
 * result through callbacks, so the floating service only has to move a window.
 *
 *  - exactly one flight at a time: [launch] cancels any flight in progress;
 *  - [cancel] is idempotent and is called on touch-down, overlay teardown,
 *    service shutdown and toolkit open, so a stale frame callback can never
 *    move a window that no longer exists;
 *  - no work is scheduled while idle.
 */
class GreyThrowDriver(
    private val choreographer: Choreographer = Choreographer.getInstance(),
    private val simulator: GreyThrowSimulator = GreyThrowSimulator(),
    private val onFrame: (x: Int, y: Int, vx: Float, vy: Float) -> Unit,
    private val onImpact: (GreyImpact) -> Unit,
    private val onFinished: (x: Int, y: Int) -> Unit
) {
    private var running = false
    private var lastFrameNanos = 0L

    private val callback = object : Choreographer.FrameCallback {
        override fun doFrame(frameTimeNanos: Long) {
            if (!running) return
            val dt = if (lastFrameNanos == 0L) 1f / 60f else (frameTimeNanos - lastFrameNanos) / 1e9f
            lastFrameNanos = frameTimeNanos
            val impact = simulator.step(dt)
            onFrame(simulator.x.toInt(), simulator.y.toInt(), simulator.vx, simulator.vy)
            if (impact != null) onImpact(impact)
            if (simulator.active) {
                choreographer.postFrameCallback(this)
            } else {
                running = false
                lastFrameNanos = 0L
                onFinished(simulator.x.toInt(), simulator.y.toInt())
            }
        }
    }

    val isRunning: Boolean get() = running

    /** Start a flight. Returns false (and does nothing) if the velocity is too small to be a throw. */
    fun launch(x: Float, y: Float, vx: Float, vy: Float, bounds: GreyBounds): Boolean {
        cancel()
        simulator.launch(x, y, vx, vy, bounds)
        if (!simulator.active) return false
        running = true
        lastFrameNanos = 0L
        choreographer.postFrameCallback(callback)
        return true
    }

    fun setBounds(bounds: GreyBounds) = simulator.setBounds(bounds)

    /** Stop immediately without reporting a finish. */
    fun cancel() {
        if (!running) return
        running = false
        lastFrameNanos = 0L
        simulator.cancel()
        choreographer.removeFrameCallback(callback)
    }
}
