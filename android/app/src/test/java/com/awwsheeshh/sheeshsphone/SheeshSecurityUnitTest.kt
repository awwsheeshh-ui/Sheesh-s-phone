package com.awwsheeshh.sheeshsphone

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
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
    fun applicationIdMatchesExpectedNamespace() {
        assertTrue(MainActivity::class.java.`package`?.name == "com.awwsheeshh.sheeshsphone")
    }
}
