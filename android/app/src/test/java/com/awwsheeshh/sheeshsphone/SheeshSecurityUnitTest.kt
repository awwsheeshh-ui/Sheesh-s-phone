package com.awwsheeshh.sheeshsphone

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.security.MessageDigest
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.PBEKeySpec

class SheeshSecurityUnitTest {

    @Test
    fun pbkdf2Sha256ProducesDeterministic256BitHex() {
        val salt = ByteArray(16) { it.toByte() }
        val spec = PBEKeySpec("4829".toCharArray(), salt, 120000, 256)
        val factory = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256")
        val hex1 = factory.generateSecret(spec).encoded.joinToString("") { "%02x".format(it) }
        val hex2 = factory.generateSecret(PBEKeySpec("4829".toCharArray(), salt, 120000, 256)).encoded.joinToString("") { "%02x".format(it) }
        val wrong = factory.generateSecret(PBEKeySpec("0000".toCharArray(), salt, 120000, 256)).encoded.joinToString("") { "%02x".format(it) }

        assertEquals(64, hex1.length)
        assertEquals(hex1, hex2)
        assertNotEquals(hex1, wrong)
    }

    @Test
    fun sha256DeduplicationDigestIsDeterministic() {
        val a = "queen-and-joker-audio-bytes".toByteArray()
        val b = "queen-and-joker-audio-bytes-2".toByteArray()
        val ha1 = MessageDigest.getInstance("SHA-256").digest(a).joinToString("") { "%02x".format(it) }
        val ha2 = MessageDigest.getInstance("SHA-256").digest(a).joinToString("") { "%02x".format(it) }
        val hb = MessageDigest.getInstance("SHA-256").digest(b).joinToString("") { "%02x".format(it) }
        assertEquals(64, ha1.length)
        assertEquals(ha1, ha2)
        assertNotEquals(ha1, hb)
    }

    @Test
    fun constantTimeComparisonRejectsMismatchesAndDifferingLengths() {
        val equal = MessageDigest.isEqual("abcdef".toByteArray(), "abcdef".toByteArray())
        val diff = MessageDigest.isEqual("abcdef".toByteArray(), "abcdeg".toByteArray())
        val shortLen = MessageDigest.isEqual("abcdef".toByteArray(), "abc".toByteArray())
        assertTrue(equal)
        assertFalse(diff)
        assertFalse(shortLen)
    }

    @Test
    fun applicationIdAndNativeClassesMatchExpectedNamespace() {
        val expected = "com.awwsheeshh.sheeshsphone"
        val classes = listOf(
            MainActivity::class.java,
            SheeshDatabaseHelper::class.java,
            SheeshStoragePlugin::class.java,
            SheeshMediaPlugin::class.java,
            SheeshNativePlugin::class.java,
            RumiPlugin::class.java,
            RumiPrefs::class.java,
            RumiOverlayView::class.java,
            RumiFloatingService::class.java
        )
        for (cls in classes) {
            assertEquals(expected, cls.`package`?.name)
        }
    }
}
