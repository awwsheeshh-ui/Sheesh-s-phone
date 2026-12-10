package com.awwsheeshh.sheeshsphone

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONObject
import java.io.File
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Per-provider credentials encrypted with a non-exportable Android Keystore key.
 * Ciphertext lives under noBackupFilesDir and never enters app preferences or exports. */
internal class OrbiSecretStore(context: Context) {
    private val file = File(context.noBackupFilesDir, "orbi-provider-secrets-v1.json")
    private val providers = setOf("openai", "anthropic", "google", "xai", "deepseek", "compatible")
    private val alias = "sheeshphone.orbi.provider-secrets.v1"

    @Synchronized fun has(provider: String): Boolean = providers.contains(provider) && read().has(provider)

    @Synchronized fun save(provider: String, secret: String): Boolean {
        require(providers.contains(provider)) { "unsupported_provider" }
        require(secret.isNotBlank() && secret.length <= 512 && !secret.contains('\n') && !secret.contains('\r')) { "invalid_secret" }
        val json = read()
        json.put(provider, encrypt(secret))
        file.parentFile?.mkdirs()
        persist(json)
        return true
    }

    @Synchronized fun get(provider: String): String? {
        if (!providers.contains(provider)) return null
        val item = read().optJSONObject(provider) ?: return null
        return decrypt(item.optString("iv"), item.optString("data"))
    }

    @Synchronized fun delete(provider: String): Boolean {
        if (!providers.contains(provider)) return false
        val json = read(); val existed = json.has(provider); json.remove(provider)
        if (json.length() == 0) file.delete() else persist(json)
        return existed
    }

    private fun read() = runCatching { JSONObject(file.readText(Charsets.UTF_8)) }.getOrElse { JSONObject() }
    private fun persist(json: JSONObject) {
        val temp = File(file.parentFile, file.name + ".tmp")
        temp.writeText(json.toString(), Charsets.UTF_8)
        if (!temp.renameTo(file)) { temp.delete(); throw IllegalStateException("secret_store_write_failed") }
    }
    private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(alias, null) as? SecretKey)?.let { return it }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setRandomizedEncryptionRequired(true).build())
        return generator.generateKey()
    }
    private fun encrypt(value: String): JSONObject {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding"); cipher.init(Cipher.ENCRYPT_MODE, key())
        return JSONObject().put("iv", Base64.encodeToString(cipher.iv, Base64.NO_WRAP))
            .put("data", Base64.encodeToString(cipher.doFinal(value.toByteArray(Charsets.UTF_8)), Base64.NO_WRAP))
    }
    private fun decrypt(iv: String, data: String): String? = runCatching {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, Base64.decode(iv, Base64.NO_WRAP)))
        String(cipher.doFinal(Base64.decode(data, Base64.NO_WRAP)), Charsets.UTF_8)
    }.getOrNull()
}
