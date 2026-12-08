package com.awwsheeshh.sheeshsphone

import org.json.JSONObject

/** Common contract for the in-app art renderer and the system-wide companion surface. */
interface RumiCharacterView {
    var expression: String
    var prop: String
    var pose: String
    var intensityScale: Float
    var studyMode: Boolean
    var batteryFriendly: Boolean
    fun setWardrobeProfile(profile: JSONObject?)
    fun startAnimation()
    fun stopAnimation()
    fun bounceOnImpact()

    /** True when the renderer died and the window must be rebuilt. Only Rumi's WebView renderer can die. */
    val rendererGone: Boolean get() = false
}
