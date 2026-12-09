package com.awwsheeshh.sheeshsphone

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Regressions for "Rumi is visible but cannot be touched, moved or tapped".
 *
 * Two device-only failure modes lived here:
 *  1. The gesture listener sat on the wrapper *around* the WebView. A WebView
 *     consumes touch gestures in onTouchEvent even when disabled and not
 *     clickable, so the wrapper's listener never fired on a real device —
 *     drag, tap and double-tap were dead while Rumi kept rendering.
 *  2. When the WebView render process died, the window stayed attached and
 *     kept showing Rumi's last frame forever: a frozen, lifeless overlay that
 *     no health check noticed.
 */
class RumiOverlayInteractionUnitTest {

    private fun source(name: String): String =
        listOf(
            "src/main/java/com/awwsheeshh/sheeshsphone/$name",
            "app/src/main/java/com/awwsheeshh/sheeshsphone/$name",
            "android/app/src/main/java/com/awwsheeshh/sheeshsphone/$name"
        ).map(::File).firstOrNull { it.exists() }?.readText()
            ?: throw AssertionError("source file not found: $name")

    @Test
    fun `gestures belong to a capture layer above the renderer`() {
        val service = source("RumiFloatingService.kt")
        assertTrue("a dedicated touch layer exists", service.contains("val touchLayer = View(this)"))
        assertTrue("the layer covers the overlay window", service.contains("anchorWrap.addView(touchLayer"))
        assertTrue("drag/tap/double-tap bind to the layer", service.contains("bindDragAndTap(touchLayer)"))
        assertFalse(
            "the wrapper around the WebView must not own the gestures",
            service.contains("bindDragAndTap(anchorWrap)")
        )
        assertTrue("the layer is invisible", service.contains("val touchLayer = View(this).apply {\n            setBackgroundColor(Color.TRANSPARENT)"))
    }

    @Test
    fun `the renderer cannot consume the gestures`() {
        val shared = source("RumiSharedOverlayView.kt")
        for (guard in listOf("web.isClickable = false", "web.isLongClickable = false", "web.isFocusable = false")) {
            assertTrue(shared.contains(guard))
        }
    }

    @Test
    fun `a dead render process is detected and rebuilds the overlay`() {
        val shared = source("RumiSharedOverlayView.kt")
        assertTrue(shared.contains("override fun onRenderProcessGone"))
        assertTrue("the app must survive the crash", shared.contains("return true"))
        assertTrue(shared.contains("var rendererGone: Boolean = false"))
        assertTrue(shared.contains("var onRendererGone: (() -> Unit)? = null"))
        assertTrue("the Canvas fallback takes over until the rebuild", shared.contains("fallback.visibility = View.VISIBLE"))

        val service = source("RumiFloatingService.kt")
        assertTrue("the service wires the callback", service.contains("onRendererGone = {"))
        assertTrue("recovery goes through the bounded lifecycle", service.contains("lifecycle.onWindowLost() == RumiOverlayLifecycle.Action.REBUILD"))
        assertTrue("the watchdog treats a dead renderer as unhealthy", service.contains("rumiView?.rendererGone != true"))
    }
}

/**
 * Gesture-map regressions: a double tap must open Rumi's interaction panel
 * (pet / feed / hug / play), not the radial utility ring. The ring moved to
 * long press (configurable through the toolkit open-gesture pref), and the
 * interaction panel is the affection panel users remember from single tap.
 */
class RumiGestureMapUnitTest {

    private fun source(name: String): String =
        listOf(
            "src/main/java/com/awwsheeshh/sheeshsphone/$name",
            "app/src/main/java/com/awwsheeshh/sheeshsphone/$name",
            "android/app/src/main/java/com/awwsheeshh/sheeshsphone/$name"
        ).map(::File).firstOrNull { it.exists() }?.readText()
            ?: throw AssertionError("source file not found: $name")

    private fun between(text: String, start: String, end: String): String {
        val a = text.indexOf(start)
        val b = text.indexOf(end, a)
        assertTrue("markers exist", a >= 0 && b > a)
        return text.substring(a, b)
    }

    @Test
    fun `double tap opens the interaction panel by default`() {
        val service = source("RumiFloatingService.kt")
        val doubleTap = between(service, "if (now - lastTapAtMs in 1L..320L) {", "} else {\n                                // Single tap")
        assertTrue("double tap toggles the interaction panel", doubleTap.contains("showInteractionPanel()"))
        assertTrue("only when the toolkit gesture is configured to double tap", doubleTap.contains("GESTURE_DOUBLE_TAP"))
        val longPress = between(service, "val lpRun = Runnable {", "longPressRunnable = lpRun")
        assertTrue("long press opens the radial toolkit by default", longPress.contains("openMainToolkit()"))
        assertTrue("long press falls back to the panel when configured", longPress.contains("showInteractionPanel()"))
    }

    @Test
    fun `the toolkit open gesture defaults to long press and stays configurable`() {
        val prefs = source("RumiToolkitPreferences.kt")
        assertTrue(prefs.contains("GESTURE_LONG_PRESS = \"long_press\""))
        assertTrue(prefs.contains("GESTURE_DOUBLE_TAP = \"double_tap\""))
        val getter = between(prefs, "fun getOpenGesture", "fun setOpenGesture")
        assertTrue("unknown/legacy values fall back to long press", getter.contains("else GESTURE_LONG_PRESS"))
        val setterStart = prefs.indexOf("fun setOpenGesture")
        val setter = prefs.substring(setterStart, prefs.indexOf("\n    }", setterStart))
        assertTrue("both gestures can be stored", setter.contains("GESTURE_DOUBLE_TAP") && setter.contains("GESTURE_LONG_PRESS"))
    }

    @Test
    fun `the interaction panel leads with affections, not utilities`() {
        val service = source("RumiFloatingService.kt")
        val panel = between(service, "private fun showInteractionPanel()", "private fun dismissInteractionPanel")
        val actions = listOf("pet", "feed", "hug", "play", "daily", "home", "gallery", "study", "hide")
        for (action in actions) {
            assertTrue("panel offers $action", panel.contains("Triple(\"$action\""))
        }
        assertTrue(
            "affections lead the panel",
            panel.indexOf("Triple(\"pet\"") < panel.indexOf("Triple(\"daily\"")
        )
        for (utility in listOf("torch", "screenshot", "music", "quick_note")) {
            assertFalse("radial-only utilities stay out of the panel", panel.contains("Triple(\"$utility\""))
        }
        assertTrue("the radial ring stays reachable from the panel", panel.contains("addHeaderChip(\"Toolkit\")"))
        val prefs = source("RumiToolkitPreferences.kt")
        assertTrue("the toolkit catalog keeps those utilities", prefs.contains("ACTION_SCREENSHOT") && prefs.contains("ACTION_FLASHLIGHT"))
    }
}
