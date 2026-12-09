package com.awwsheeshh.sheeshsphone

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Rumi's appearance must be deterministic: the wardrobe survives launches and
 * service restarts, an unresolved account never strips it, and another
 * account's customisation is never shown.
 */
class RumiAppearanceUnitTest {

    private fun source(name: String): String =
        listOf(
            "src/main/java/com/awwsheeshh/sheeshsphone/$name",
            "app/src/main/java/com/awwsheeshh/sheeshsphone/$name",
            "android/app/src/main/java/com/awwsheeshh/sheeshsphone/$name"
        ).map(::File).firstOrNull { it.exists() }?.readText()
            ?: throw AssertionError("source file not found: $name")

    private fun profile(wardrobe: JSONObject?, owner: String = "123"): JSONObject {
        val obj = JSONObject().put("rumiName", "Rumi").put("ownerAccountId", owner)
        if (wardrobe != null) obj.put("wardrobe", wardrobe)
        return obj
    }

    @Test
    fun `stored wardrobe is applied when the account owns the profile`() {
        val wardrobe = JSONObject().put("headwear", "beanie")
        val resolved = RumiPreferences.resolveActiveHomeProfile(profile(wardrobe), "123")
        assertEquals("beanie", resolved.wardrobe!!.optString("headwear"))
        assertEquals("Rumi", resolved.profile.optString("rumiName"))
    }

    @Test
    fun `wardrobe survives a service restart before the account is resolved`() {
        val wardrobe = JSONObject().put("outfit", "hoodie")
        // No active account yet (fresh launch / service restarted by the system).
        val resolved = RumiPreferences.resolveActiveHomeProfile(profile(wardrobe), null)
        assertNotNull("the renderer must keep Rumi's outfit", resolved.wardrobe)
        assertEquals("hoodie", resolved.wardrobe!!.optString("outfit"))
    }

    @Test
    fun `nothing stored yet means unknown so the renderer keeps its wardrobe`() {
        val resolved = RumiPreferences.resolveActiveHomeProfile(JSONObject(), null)
        assertNull("unknown must not clear the current wardrobe", resolved.wardrobe)
        assertEquals(0, resolved.profile.length())
    }

    @Test
    fun `another account's profile is never rendered`() {
        val wardrobe = JSONObject().put("glasses", "shades")
        val resolved = RumiPreferences.resolveActiveHomeProfile(profile(wardrobe, owner = "123"), "456")
        assertEquals(0, resolved.profile.length())
        assertNotNull("an explicit empty wardrobe clears the other account's look", resolved.wardrobe)
        assertEquals(0, resolved.wardrobe!!.length())
    }

    @Test
    fun `legacy unbound profile is still usable`() {
        val stored = JSONObject().put("rumiName", "Legacy").put("wardrobe", JSONObject().put("neck", "scarf"))
        val resolved = RumiPreferences.resolveActiveHomeProfile(stored, "123")
        assertEquals("scarf", resolved.wardrobe!!.optString("neck"))
        assertEquals("Legacy", resolved.profile.optString("rumiName"))
    }

    @Test
    fun `profile without a wardrobe key resolves to an explicit empty wardrobe`() {
        val resolved = RumiPreferences.resolveActiveHomeProfile(profile(null), "123")
        assertNotNull(resolved.wardrobe)
        assertEquals(0, resolved.wardrobe!!.length())
    }

    @Test
    fun `resolution is pure and does not mutate the stored profile`() {
        val stored = profile(JSONObject().put("headwear", "cap"))
        val before = stored.toString()
        RumiPreferences.resolveActiveHomeProfile(stored, "123")
        RumiPreferences.resolveActiveHomeProfile(stored, "999")
        assertEquals(before, stored.toString())
    }

    @Test
    fun `the service and plugin never wipe the wardrobe with a null profile`() {
        val service = source("RumiFloatingService.kt")
        // every wardrobe application goes through the explicit tri-state resolver
        assertFalse(service.contains("getActiveHomeProfile(this).optJSONObject(\"wardrobe\")"))
        assertTrue(service.contains("getActiveHomeProfileState(this).wardrobe"))

        val shared = source("RumiSharedOverlayView.kt")
        assertTrue(shared.contains("if (profile == null) return"))
        val fallback = source("RumiOverlayView.kt")
        assertTrue(fallback.contains("if (profile == null) return"))
    }

    @Test
    fun `study mode suppresses temporary moods through one consistent guard`() {
        val service = source("RumiFloatingService.kt")
        // Two sequential guards (`mood != "focused"` then `mood != "study"`) made
        // the condition unsatisfiable, so Study Mode blocked the focused
        // expression along with every other mood.
        assertEquals(1, Regex("mood != \"focused\"").findAll(service).count())
        assertEquals(1, Regex("mood != \"study\"").findAll(service).count())
        val guard = service.lines().first { it.contains("mood != \"focused\"") }
        assertTrue("both exceptions belong to the same guard", guard.contains("mood != \"study\""))
        assertTrue(guard.trimStart().startsWith("if (RumiPrefs.isStudyMode(this)"))
    }

    @Test
    fun `appearance code contains no randomness`() {
        for (name in listOf("RumiOverlayView.kt", "RumiSharedOverlayView.kt", "RumiAnimationController.kt")) {
            val code = source(name)
            assertFalse("$name must not randomise appearance", code.contains("Random(") || code.contains("Math.random"))
        }
    }
}
