package com.awwsheeshh.sheeshsphone.backup

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.nio.ByteBuffer
import java.security.KeyStore
import java.security.MessageDigest
import java.security.SecureRandom
import javax.crypto.AEADBadTagException
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec

/**
 * Provides device-local AES-256 keys without touching plaintext user passwords.
 */
interface DeviceKeyProvider {
    fun getOrCreateKey(alias: String): SecretKey
    fun getExistingKey(alias: String): SecretKey?
}

/**
 * Android Keystore implementation for production builds.
 */
class AndroidKeystoreDeviceKeyProvider : DeviceKeyProvider {
    override fun getOrCreateKey(alias: String): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val existing = ks.getKey(alias, null) as? SecretKey
        if (existing != null) return existing
        val spec = KeyGenParameterSpec.Builder(
            alias,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .setRandomizedEncryptionRequired(true)
            .build()
        val keyGen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        keyGen.init(spec)
        return keyGen.generateKey()
    }

    override fun getExistingKey(alias: String): SecretKey? {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        return ks.getKey(alias, null) as? SecretKey
    }
}

/**
 * Deterministic-or-random in-memory KeyProvider for unit tests / JVM verification.
 */
class InMemoryDeviceKeyProvider : DeviceKeyProvider {
    private val keys = linkedMapOf<String, SecretKey>()
    private val rng = SecureRandom()

    override fun getOrCreateKey(alias: String): SecretKey {
        return keys.getOrPut(alias) {
            val bytes = ByteArray(32)
            rng.nextBytes(bytes)
            SecretKeySpec(bytes, "AES")
        }
    }

    override fun getExistingKey(alias: String): SecretKey? = keys[alias]
}

class BackupEncryptionException(message: String, cause: Throwable? = null) : Exception(message, cause)

/**
 * Handles AES-256-GCM encryption/decryption for backup payloads and attachments.
 * Never stores plaintext passwords or logs sensitive key material.
 */
class BackupEncryptionManager(
    private val deviceKeyProvider: DeviceKeyProvider
) {
    private val random = SecureRandom()

    companion object {
        const val DEFAULT_DEVICE_KEY_ALIAS = "sheesh_backup_master_v1"
        private const val GCM_TAG_BITS = 128
        private const val IV_BYTES = 12
        private const val SALT_BYTES = 16
        private const val PBKDF2_ITERATIONS = 150_000
        private const val VERIFY_CONST = "SHEESH_BACKUP_KEY_VERIFY_V1"

        fun sha256Hex(bytes: ByteArray): String {
            val digest = MessageDigest.getInstance("SHA-256").digest(bytes)
            return digest.joinToString("") { "%02x".format(it) }
        }

        fun sha256Hex(text: String): String = sha256Hex(text.toByteArray(Charsets.UTF_8))
    }

    data class EncryptionSession(
        val metadata: BackupEncryptionMetadata,
        val secretKey: SecretKey?
    )

    fun createEncryptionSession(
        backupId: String,
        password: String?,
        useDeviceEncryption: Boolean
    ): EncryptionSession {
        if (!password.isNullOrEmpty()) {
            val salt = ByteArray(SALT_BYTES).also { random.nextBytes(it) }
            val key = deriveKeyFromPassword(password, salt, PBKDF2_ITERATIONS)
            val verifyCipher = encryptBytes(
                plaintext = VERIFY_CONST.toByteArray(Charsets.UTF_8),
                key = key,
                aad = "verify:$backupId".toByteArray(Charsets.UTF_8)
            )
            val metadata = BackupEncryptionMetadata(
                mode = EncryptionMode.PASSWORD,
                algorithm = "AES/GCM/NoPadding",
                kdf = "PBKDF2WithHmacSHA256",
                kdfIterations = PBKDF2_ITERATIONS,
                saltBase64 = BackupBase64.encode(salt),
                keyAlias = "",
                verificationTagBase64 = BackupBase64.encode(verifyCipher)
            )
            return EncryptionSession(metadata, key)
        }

        if (useDeviceEncryption) {
            val key = deviceKeyProvider.getOrCreateKey(DEFAULT_DEVICE_KEY_ALIAS)
            val verifyCipher = encryptBytes(
                plaintext = VERIFY_CONST.toByteArray(Charsets.UTF_8),
                key = key,
                aad = "verify:$backupId".toByteArray(Charsets.UTF_8)
            )
            val metadata = BackupEncryptionMetadata(
                mode = EncryptionMode.DEVICE_KEY,
                algorithm = "AES/GCM/NoPadding",
                kdf = "AndroidKeyStore",
                kdfIterations = 0,
                saltBase64 = "",
                keyAlias = DEFAULT_DEVICE_KEY_ALIAS,
                verificationTagBase64 = BackupBase64.encode(verifyCipher)
            )
            return EncryptionSession(metadata, key)
        }

        return EncryptionSession(BackupEncryptionMetadata(mode = EncryptionMode.NONE), null)
    }

    fun openDecryptionSession(
        backupId: String,
        metadata: BackupEncryptionMetadata,
        password: String?
    ): SecretKey? {
        return when (metadata.mode) {
            EncryptionMode.NONE -> null
            EncryptionMode.PASSWORD -> {
                if (password.isNullOrEmpty()) {
                    throw BackupEncryptionException("Password is required to decrypt this backup.")
                }
                val salt = BackupBase64.decode(metadata.saltBase64)
                val iterations = if (metadata.kdfIterations > 0) metadata.kdfIterations else PBKDF2_ITERATIONS
                val key = deriveKeyFromPassword(password, salt, iterations)
                if (metadata.verificationTagBase64.isNotEmpty()) {
                    try {
                        val verifyBytes = decryptBytes(
                            ciphertext = BackupBase64.decode(metadata.verificationTagBase64),
                            key = key,
                            aad = "verify:$backupId".toByteArray(Charsets.UTF_8)
                        )
                        if (String(verifyBytes, Charsets.UTF_8) != VERIFY_CONST) {
                            throw BackupEncryptionException("Incorrect backup password.")
                        }
                    } catch (e: AEADBadTagException) {
                        throw BackupEncryptionException("Incorrect backup password or tampered header.", e)
                    }
                }
                key
            }
            EncryptionMode.DEVICE_KEY -> {
                val alias = metadata.keyAlias.ifBlank { DEFAULT_DEVICE_KEY_ALIAS }
                val key = deviceKeyProvider.getExistingKey(alias)
                    ?: throw BackupEncryptionException(
                        "Device backup key '$alias' is unavailable on this installation. Use password-protected backups to restore across devices or reinstalls."
                    )
                if (metadata.verificationTagBase64.isNotEmpty()) {
                    try {
                        val verifyBytes = decryptBytes(
                            ciphertext = BackupBase64.decode(metadata.verificationTagBase64),
                            key = key,
                            aad = "verify:$backupId".toByteArray(Charsets.UTF_8)
                        )
                        if (String(verifyBytes, Charsets.UTF_8) != VERIFY_CONST) {
                            throw BackupEncryptionException("Device backup key verification failed.")
                        }
                    } catch (e: AEADBadTagException) {
                        throw BackupEncryptionException("Device backup key does not match this backup.", e)
                    }
                }
                key
            }
        }
    }

    fun encryptBytes(plaintext: ByteArray, key: SecretKey, aad: ByteArray? = null): ByteArray {
        val iv = ByteArray(IV_BYTES).also { random.nextBytes(it) }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key, GCMParameterSpec(GCM_TAG_BITS, iv))
        if (aad != null && aad.isNotEmpty()) {
            cipher.updateAAD(aad)
        }
        val encrypted = cipher.doFinal(plaintext)
        return ByteBuffer.allocate(4 + iv.size + encrypted.size)
            .putInt(iv.size)
            .put(iv)
            .put(encrypted)
            .array()
    }

    fun decryptBytes(ciphertext: ByteArray, key: SecretKey, aad: ByteArray? = null): ByteArray {
        if (ciphertext.size < 8) {
            throw BackupEncryptionException("Encrypted entry is truncated or corrupted.")
        }
        val buf = ByteBuffer.wrap(ciphertext)
        val ivLen = buf.int
        if (ivLen <= 0 || ivLen > 32 || ciphertext.size < 4 + ivLen + 16) {
            throw BackupEncryptionException("Encrypted entry has an invalid IV header.")
        }
        val iv = ByteArray(ivLen)
        buf.get(iv)
        val body = ByteArray(buf.remaining())
        buf.get(body)

        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(GCM_TAG_BITS, iv))
        if (aad != null && aad.isNotEmpty()) {
            cipher.updateAAD(aad)
        }
        return try {
            cipher.doFinal(body)
        } catch (e: AEADBadTagException) {
            throw BackupEncryptionException("Decryption authentication failed: wrong key/password or corrupted backup.", e)
        }
    }

    private fun deriveKeyFromPassword(password: String, salt: ByteArray, iterations: Int): SecretKey {
        val factory = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256")
        val chars = password.toCharArray()
        return try {
            val spec = PBEKeySpec(chars, salt, iterations, 256)
            val encoded = factory.generateSecret(spec).encoded
            spec.clearPassword()
            SecretKeySpec(encoded, "AES")
        } finally {
            chars.fill('\u0000')
        }
    }
}

/**
 * Pure Kotlin RFC-4648 Base64 codec (API 24+ and JVM-test compatible without android.util.Base64).
 */
internal object BackupBase64 {
    private const val ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
    private val DECODE = IntArray(256) { -1 }.apply {
        for (i in ALPHABET.indices) this[ALPHABET[i].code] = i
    }

    fun encode(data: ByteArray): String {
        val sb = StringBuilder(((data.size + 2) / 3) * 4)
        var i = 0
        while (i < data.size) {
            val b0 = data[i].toInt() and 0xFF
            val hasB1 = i + 1 < data.size
            val hasB2 = i + 2 < data.size
            val b1 = if (hasB1) data[i + 1].toInt() and 0xFF else 0
            val b2 = if (hasB2) data[i + 2].toInt() and 0xFF else 0
            val triple = (b0 shl 16) or (b1 shl 8) or b2
            sb.append(ALPHABET[(triple ushr 18) and 0x3F])
            sb.append(ALPHABET[(triple ushr 12) and 0x3F])
            sb.append(if (hasB1) ALPHABET[(triple ushr 6) and 0x3F] else '=')
            sb.append(if (hasB2) ALPHABET[triple and 0x3F] else '=')
            i += 3
        }
        return sb.toString()
    }

    fun decode(input: String): ByteArray {
        val clean = input.trim().filterNot { it == '\n' || it == '\r' || it == ' ' }
        if (clean.isEmpty()) return ByteArray(0)
        require(clean.length % 4 == 0) { "Invalid Base64 length" }
        var padding = 0
        if (clean.endsWith("==")) padding = 2 else if (clean.endsWith("=")) padding = 1
        val out = ByteArray((clean.length / 4) * 3 - padding)
        var outIdx = 0
        var i = 0
        while (i < clean.length) {
            val c0 = DECODE[clean[i].code]
            val c1 = DECODE[clean[i + 1].code]
            val c2 = if (clean[i + 2] == '=') 0 else DECODE[clean[i + 2].code]
            val c3 = if (clean[i + 3] == '=') 0 else DECODE[clean[i + 3].code]
            require(c0 >= 0 && c1 >= 0 && c2 >= 0 && c3 >= 0) { "Invalid Base64 character" }
            val triple = (c0 shl 18) or (c1 shl 12) or (c2 shl 6) or c3
            out[outIdx++] = ((triple ushr 16) and 0xFF).toByte()
            if (clean[i + 2] != '=' && outIdx < out.size) out[outIdx++] = ((triple ushr 8) and 0xFF).toByte()
            if (clean[i + 3] != '=' && outIdx < out.size) out[outIdx++] = (triple and 0xFF).toByte()
            i += 4
        }
        return out
    }
}
