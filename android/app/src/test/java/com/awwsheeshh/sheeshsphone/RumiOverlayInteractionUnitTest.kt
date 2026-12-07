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
