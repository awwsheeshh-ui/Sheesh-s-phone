package com.awwsheeshh.sheeshsphone

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * "Add to Home Screen" regressions.
 *
 * A pinned shortcut must be a plain MainActivity launch with a route extra: it
 * may open Rumi's Home on a page, but it must never start a service (that
 * would create a second floating companion).
 */
class RumiShortcutUnitTest {

    private fun readAny(vararg paths: String): String =
        paths.map(::File).firstOrNull { it.exists() }?.readText()
            ?: throw AssertionError("none of these files exist: " + paths.joinToString())

    private fun source(name: String): String {
        if (name == "AndroidManifest.xml") {
            return readAny(
                "src/main/AndroidManifest.xml",
                "app/src/main/AndroidManifest.xml",
                "android/app/src/main/AndroidManifest.xml"
            )
        }
        return readAny(
            "src/main/java/com/awwsheeshh/sheeshsphone/$name",
            "app/src/main/java/com/awwsheeshh/sheeshsphone/$name",
            "android/app/src/main/java/com/awwsheeshh/sheeshsphone/$name"
        )
    }

    @Test
    fun `shortcut targets the existing activity`() {
        val route = RumiShortcut.routeFor(RumiShortcut.PAGE_HOME)
        assertEquals("android.intent.action.MAIN", route.action)
        assertEquals(RumiShortcut.APP_PACKAGE, route.packageName)
        assertEquals(RumiShortcut.MAIN_ACTIVITY_CLASS, route.className)
        assertTrue("NEW_TASK", route.flags and 0x10000000 != 0)
        assertTrue("SINGLE_TOP", route.flags and 0x20000000 != 0)
        assertTrue(route.openRumiHome)
    }

    @Test
    fun `shortcut carries the requested page`() {
        for (page in RumiShortcut.PAGES) {
            val route = RumiShortcut.routeFor(page)
            assertTrue(route.openRumiHome)
            assertEquals(page, route.page)
        }
    }

    @Test
    fun `unknown pages fall back to home`() {
        assertEquals(RumiShortcut.PAGE_HOME, RumiShortcut.routeFor("does-not-exist").page)
        assertEquals(RumiShortcut.PAGE_HOME, RumiShortcut.routeFor("").page)
    }

    @Test
    fun `shortcut route never targets a service`() {
        for (page in RumiShortcut.PAGES) {
            val route = RumiShortcut.routeFor(page)
            assertFalse(route.className.endsWith("Service"))
            assertFalse(route.action.endsWith("RUMI_START"))
            assertEquals(RumiShortcut.MAIN_ACTIVITY_CLASS, route.className)
        }
    }

    @Test
    fun `ids are stable per page so re-adding replaces instead of duplicating`() {
        val ids = RumiShortcut.PAGES.map { RumiShortcut.shortcutId(it) }
        assertEquals(ids.size, ids.toSet().size)
        assertEquals(RumiShortcut.shortcutId(RumiShortcut.PAGE_HOME), RumiShortcut.shortcutId("home"))
        assertTrue(RumiShortcut.shortcutId(RumiShortcut.PAGE_WARDROBE).startsWith("rumi_home_"))
    }

    @Test
    fun `labels are human readable and page specific`() {
        assertEquals("Rumi's Home", RumiShortcut.shortLabel(RumiShortcut.PAGE_HOME))
        assertEquals("Rumi's Wardrobe", RumiShortcut.shortLabel(RumiShortcut.PAGE_WARDROBE))
        assertEquals("Rumi's Companion", RumiShortcut.shortLabel(RumiShortcut.PAGE_COMPANION))
        assertEquals("Rumi's Personality", RumiShortcut.shortLabel(RumiShortcut.PAGE_PERSONALITY))
        for (page in RumiShortcut.PAGES) {
            assertTrue(RumiShortcut.shortLabel(page).isNotBlank())
            assertTrue(RumiShortcut.longLabel(page).length > RumiShortcut.shortLabel(page).length)
        }
    }

    @Test
    fun `the activity routes the shortcut into Rumi's Home`() {
        val activity = source("MainActivity.kt")
        assertTrue(activity.contains("dispatchRumiHomeShortcut"))
        assertTrue(activity.contains("RumiShortcut.EXTRA_OPEN_RUMI_HOME"))
        assertTrue(activity.contains("rumi:open-home"))
        // the shortcut path must not start the floating service
        assertFalse(activity.contains("startService"))
        assertFalse(activity.contains("startForegroundService"))
    }

    @Test
    fun `the plugin exposes shortcut creation through the supported Android API`() {
        val plugin = source("RumiPlugin.kt")
        assertTrue(plugin.contains("fun createHomeShortcut"))
        assertTrue(plugin.contains("fun getShortcutSupport"))
        val shortcut = source("RumiShortcut.kt")
        assertTrue(shortcut.contains("ShortcutManagerCompat.requestPinShortcut"))
        assertTrue(shortcut.contains("isRequestPinShortcutSupported"))
        // pinned shortcuts need no permission
        val manifest = source("AndroidManifest.xml")
        assertFalse(manifest.contains("com.android.launcher.permission.INSTALL_SHORTCUT"))
    }

    @Test
    fun `the web layer asks for the page that is currently open`() {
        // Capacitor syncs web/ into the Android assets before the unit tests run.
        val bridge = readAny(
            "src/main/assets/public/js/platform-bridge.js",
            "app/src/main/assets/public/js/platform-bridge.js",
            "../../web/js/platform-bridge.js"
        )
        assertTrue(bridge.contains("createHomeShortcut"))
        val home = readAny(
            "src/main/assets/public/js/rumi-home.js",
            "app/src/main/assets/public/js/rumi-home.js",
            "../../web/js/rumi-home.js"
        )
        assertTrue(home.contains("rumi:open-home"))
        assertTrue(home.contains("createHomeShortcut(activePage)"))
    }
}
