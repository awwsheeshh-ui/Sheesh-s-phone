package com.awwsheeshh.sheeshsphone

import android.content.Context
import android.graphics.Color
import android.view.View
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import org.json.JSONObject

/**
 * The floating companion uses the exact same SVG body + wardrobe renderer as Rumi Home.
 * The native Canvas view remains a safe fallback if the local WebView asset cannot load.
 */
class RumiSharedOverlayView(context: Context) : FrameLayout(context), RumiCharacterView {
    private val fallback = RumiOverlayView(context)
    private val web = WebView(context)
    private var loaded = false
    private var webDestroyed = false

    /** True once the WebView render process has died: the window would keep
     *  showing Rumi's last frame forever unless the service rebuilds it. */
    override var rendererGone: Boolean = false
        private set

    /** Invoked on the main thread when the render process dies. */
    var onRendererGone: (() -> Unit)? = null
    private var wardrobe = JSONObject()
    private var currentExpression = "idle"
    private var currentProp = "none"
    private var currentPose = "float"
    private var currentIntensity = 1f
    override var studyMode: Boolean = false
        set(value) { field = value; fallback.studyMode = value; if (value) { currentExpression = "focused"; currentProp = "graduation_cap"; currentPose = "sit" }; renderState() }
    override var batteryFriendly: Boolean = false
        set(value) { field = value; fallback.batteryFriendly = value }
    override var intensityScale: Float
        get() = currentIntensity
        set(value) { currentIntensity = value; fallback.intensityScale = value; renderState() }
    override var expression: String
        get() = currentExpression
        set(value) { currentExpression = if (studyMode) "focused" else value; fallback.expression = currentExpression; renderState() }
    override var prop: String
        get() = currentProp
        set(value) { currentProp = if (studyMode) "graduation_cap" else value; fallback.prop = currentProp; renderState() }
    override var pose: String
        get() = currentPose
        set(value) { currentPose = if (studyMode) "sit" else value; fallback.pose = currentPose; renderState() }

    init {
        clipChildren = false
        clipToPadding = false
        setBackgroundColor(Color.TRANSPARENT)
        fallback.setBackgroundColor(Color.TRANSPARENT)
        addView(fallback, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
        web.setBackgroundColor(Color.TRANSPARENT)
        web.settings.javaScriptEnabled = true
        web.settings.allowFileAccess = true
        web.settings.domStorageEnabled = false
        web.isFocusable = false
        web.isFocusableInTouchMode = false
        web.isClickable = false
        web.isEnabled = false
        web.isLongClickable = false
        web.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
        web.setLayerType(View.LAYER_TYPE_HARDWARE, null)
        web.webViewClient = object : WebViewClient() {
            override fun onPageFinished(view: WebView?, url: String?) {
                loaded = true
                fallback.visibility = View.GONE
                web.alpha = 1f
                renderState()
            }

            override fun onRenderProcessGone(view: WebView?, detail: RenderProcessGoneDetail?): Boolean {
                // Returning false here would kill the whole app. Mark the
                // renderer dead, hand the screen back to the Canvas fallback
                // so Rumi keeps breathing, and ask the service to rebuild the
                // overlay through its bounded recovery path.
                rendererGone = true
                webDestroyed = true
                loaded = false
                fallback.visibility = View.VISIBLE
                fallback.startAnimation()
                post {
                    runCatching { view?.destroy() }
                    onRendererGone?.invoke()
                }
                return true
            }
        }
        web.alpha = 0f
        addView(web, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
        web.loadUrl("file:///android_asset/public/rumi-overlay.html")
    }

    override fun setWardrobeProfile(profile: JSONObject?) {
        // A null profile means "unknown" (e.g. the account is still resolving):
        // keep the last known wardrobe so expressions, animations and service
        // restarts can never accidentally strip Rumi's outfit. An explicit empty
        // object still clears the wardrobe, which is how "remove accessories"
        // is represented in the saved Home profile.
        if (profile == null) return
        wardrobe = profile
        fallback.setWardrobeProfile(wardrobe)
        renderState()
    }

    override fun startAnimation() {
        fallback.startAnimation()
        renderState()
    }

    override fun stopAnimation() {
        fallback.stopAnimation()
        if (loaded && !webDestroyed) web.evaluateJavascript("document.documentElement.classList.add('is-paused')", null)
    }

    override fun bounceOnImpact() {
        fallback.bounceOnImpact()
        if (loaded && !webDestroyed) web.evaluateJavascript("window.rumiOverlayImpact&&window.rumiOverlayImpact()", null)
    }

    private fun renderState() {
        if (!loaded || webDestroyed) return
        val state = JSONObject()
            .put("expression", currentExpression)
            .put("prop", currentProp)
            .put("pose", currentPose)
            .put("intensity", currentIntensity.toDouble())
            .put("studyMode", studyMode)
            .put("wardrobe", wardrobe)
        web.evaluateJavascript("document.documentElement.classList.remove('is-paused');window.setRumiOverlayState&&window.setRumiOverlayState($state)", null)
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        // Resume the renderer whenever the window comes back (toolkit
        // expansion, recovery re-attach) so Rumi never stays frozen.
        if (!webDestroyed) runCatching { web.onResume() }
    }

    override fun onDetachedFromWindow() {
        super.onDetachedFromWindow()
        // Only pause the renderer here. The WebView is destroyed in release()
        // when the service permanently discards this view, so a transient
        // detach (window re-attach, toolkit expansion) can never leave a
        // destroyed WebView behind that renders blank and ignores state.
        if (!webDestroyed) {
            runCatching { web.onPause() }
        }
    }

    /** Permanently release the WebView. Called by the service on teardown. */
    fun release() {
        if (webDestroyed) return
        webDestroyed = true
        runCatching { web.stopLoading(); web.onPause(); web.destroy() }
    }
}
