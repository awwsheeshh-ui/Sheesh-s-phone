package com.awwsheeshh.sheeshsphone.grey

/**
 * Physical interactions GREY's body understands. The floating service feeds
 * raw gesture data in; GREY decides how his jelly body and eyes react. Rumi's
 * view does not implement this, so a Rumi session is never affected.
 */
interface GreyInteractionTarget {
    /** A fingertip landed on GREY (picked up or tapped). */
    fun onGrab()

    /** The finger is dragging; velocity in pixels per second. GREY stretches toward the motion. */
    fun onDrag(vx: Float, vy: Float)

    /** Finger lifted without a throw: recover the natural shape (with a wobbly overshoot). */
    fun onRelease()

    /** A throw started: stretch hard along the launch velocity (px/s). */
    fun onThrown(vx: Float, vy: Float)

    /** Called every frame of a flight with the current velocity (px/s). */
    fun onFlight(vx: Float, vy: Float)

    /** A screen edge was hit during a throw. */
    fun onImpact(impact: GreyImpact)

    /** The flight stopped: wobble and settle. */
    fun onFlightEnd()

    /** A quick tap. */
    fun onPoke()

    /** The dizzy circular gesture. */
    fun onDizzy()

    /** Glance toward a normalised point (-1..1) for a moment. */
    fun lookAt(nx: Float, ny: Float, holdSeconds: Float)

    /** Hold a transient expression for [durationMs], then fall back to the contextual one. */
    fun showTransient(expression: GreyExpression, durationMs: Long)

    /** The expression GREY is currently showing (transient wins over contextual). */
    fun currentGreyExpression(): GreyExpression
}
