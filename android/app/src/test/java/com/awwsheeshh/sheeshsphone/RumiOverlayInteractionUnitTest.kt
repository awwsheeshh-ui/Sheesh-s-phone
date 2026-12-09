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

/** Double tap must never reopen the removed interaction panel or utility ring. */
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
    fun `double tap has no menu or panel action`() {
        val service = source("RumiFloatingService.kt")
        val doubleTap = between(service, "if (now - lastTapAtMs in 1L..320L) {", "} else {\n                                // Single tap")
        assertFalse(doubleTap.contains("showInteractionPanel"))
        assertFalse(doubleTap.contains("openMainToolkit"))
        assertFalse(service.contains("private fun showInteractionPanel"))
        assertFalse(service.contains("private fun dismissInteractionPanel"))
        val longPress = between(service, "val lpRun = Runnable {", "longPressRunnable = lpRun")
        assertFalse(longPress.contains("showInteractionPanel"))
    }

    @Test
    fun `quick actions remain long press only and bridge has no panel route`() {
        val prefs = source("RumiToolkitPreferences.kt")
        assertTrue(prefs.contains("GESTURE_LONG_PRESS = \"long_press\""))
        val getter = between(prefs, "fun getOpenGesture", "fun setOpenGesture")
        assertTrue(getter.contains("return GESTURE_LONG_PRESS"))
        assertFalse(getter.contains("GESTURE_DOUBLE_TAP"))
        val setterStart = prefs.indexOf("fun setOpenGesture")
        val setter = prefs.substring(setterStart, prefs.indexOf("\n    }", setterStart))
        assertTrue(setter.contains("GESTURE_LONG_PRESS"))
        assertFalse(setter.contains("GESTURE_DOUBLE_TAP"))
        val service = source("RumiFloatingService.kt")
        val longPress = between(service, "val lpRun = Runnable {", "longPressRunnable = lpRun")
        assertTrue(longPress.contains("openMainToolkit()"))
        assertFalse(source("RumiPlugin.kt").contains("openInteractionPanel"))
    }
}

class OrbiInteractionPanelUnitTest {
    private fun source(name: String): String =
        File("src/main/java/com/awwsheeshh/sheeshsphone/$name").readText()

    @Test
    fun `panel is a fixed three by two grid and follows the active mascot theme`() {
        val controller = source("RumiToolkitController.kt")
        val start = controller.indexOf("private fun renderInteractionPanel")
        val end = controller.indexOf("private fun buildMainItems", start)
        assertTrue("panel renderer exists", start >= 0 && end > start)
        val renderer = controller.substring(start, end)
        assertTrue(renderer.contains("items.chunked(3)"))
        assertTrue(renderer.contains("MascotPrefs.get(context)"))
        assertFalse(renderer.contains("RumiRadialLayout.computeLayout"))
        assertTrue(controller.contains("ACTION_SCREENSHOT"))
        assertTrue(controller.contains("ACTION_TODO"))
        assertTrue(controller.contains("ACTION_HIDE"))
        assertTrue(controller.contains("ACTION_PAT"))
        assertTrue(controller.contains("ACTION_NOTE"))
        assertTrue(controller.contains("ACTION_QUICK_ACTION"))
        listOf("\"camera\" ->", "\"todo\" ->", "\"hide\" ->", "\"pat\" ->", "\"note\" ->", "\"quick\" ->").forEach { icon ->
            assertTrue("missing vector icon $icon", controller.contains(icon))
        }
        val service = source("RumiFloatingService.kt")
        assertTrue(service.contains("\"screenshot\" ->"))
        assertTrue(service.contains("setTemporaryMood(\"embarrassed\", 3000L)"))
        assertTrue(service.contains("Click! 📸"))
        assertTrue(service.contains("ACTION_TOGGLE_HIDE"))
        val mainActivity = source("MainActivity.kt")
        assertTrue(mainActivity.contains("open_app_route"))
        val webApp = File("src/main/assets/public/js/app.js").takeIf { it.exists() }
            ?: File("../web/js/app.js")
        if (webApp.exists()) {
            val appSource = webApp.readText()
            assertTrue(appSource.contains("window.ShytphoneOpenAppRoute"))
            assertTrue(appSource.contains("lyfTab = 'todo'"))
        }
    }
}
