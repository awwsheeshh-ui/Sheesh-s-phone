package com.awwsheeshh.sheeshsphone.backup

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.TimeUnit
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Supabase REST/Storage provider. The archive is already encrypted by BackupEngine
 * before this provider receives it. Only a publishable key and a short-lived user
 * access token are sent; the service-role key must never be shipped in the app.
 */
class SupabaseBackupProvider(
    private val context: Context,
    private val serializer: BackupSerializer
) : BackupStorageProvider {
    override val providerId = "supabase"
    override val displayName = "Supabase Cloud"

    data class Session(
        val accessToken: String,
        val refreshToken: String,
        val userId: String,
        val email: String,
        val expiresAt: Long
    )

    private val prefs = context.getSharedPreferences("sheesh_supabase_session", Context.MODE_PRIVATE)
    @Volatile private var session: Session? = loadEncryptedSession()

    fun signIn(email: String, password: String): Session {
        require(email.isNotBlank() && password.isNotEmpty()) { "Email and password are required." }
        val response = requestObject(
            "POST", "/auth/v1/token?grant_type=password",
            JSONObject().put("email", email.trim()).put("password", password),
            authenticated = false
        )
        return acceptSession(response)
    }

    fun signUp(email: String, password: String): Session {
        require(email.isNotBlank() && password.length >= 8) { "Use a valid email and a password of at least 8 characters." }
        val response = requestObject(
            "POST", "/auth/v1/signup",
            JSONObject().put("email", email.trim()).put("password", password),
            authenticated = false
        )
        if (!response.has("access_token")) {
            throw BackupProviderException("Account created. Check your email to confirm the account, then sign in.")
        }
        return acceptSession(response)
    }

    fun signOut() {
        val current = session
        if (current != null) runCatching { request("POST", "/auth/v1/logout", null, true) }
        session = null
        prefs.edit().clear().apply()
    }

    fun currentEmail(): String = session?.email.orEmpty()
    fun isSignedIn(): Boolean = runCatching { requireSession(); true }.getOrDefault(false)

    private fun acceptSession(json: JSONObject): Session {
        val user = json.optJSONObject("user") ?: throw BackupProviderException("Supabase did not return a user.")
        val token = json.optString("access_token")
        val refresh = json.optString("refresh_token")
        val userId = user.optString("id")
        if (token.isBlank() || refresh.isBlank() || userId.isBlank()) {
            throw BackupProviderException("Sign-in response was incomplete. Confirm your email if required, then try again.")
        }
        return Session(
            token, refresh, userId, user.optString("email"),
            System.currentTimeMillis() + json.optLong("expires_in", 3600L) * 1000L
        ).also { session = it; saveEncryptedSession(it) }
    }

    override fun isAvailable(): Boolean = isSignedIn()

    override fun saveBackup(manifest: BackupManifest, archiveFile: File): BackupDescriptor {
        val user = requireSession()
        if (manifest.encryption.mode != EncryptionMode.PASSWORD) {
            throw BackupProviderException("Cloud backups require a portable password-encrypted archive. Device-only encryption is not supported.")
        }
        val fileName = "sheesh_${manifest.backupType.wireValue}_${manifest.createdAt}_${manifest.backupId.take(10)}${BackupFormat.FILE_EXTENSION}"
        val storagePath = "${user.userId}/${manifest.backupId}.sheeshbackup"
        val bytes = archiveFile.readBytes()
        val sha = BackupEncryptionManager.sha256Hex(bytes)
        requestBytes(
            "POST", "/storage/v1/object/${SupabaseBackupConfig.STORAGE_BUCKET}/$storagePath",
            bytes, "application/octet-stream", upsert = false
        )
        try {
            val row = JSONObject().apply {
                put("owner_id", user.userId)
                put("backup_id", manifest.backupId)
                put("file_name", fileName)
                put("storage_path", storagePath)
                put("app_version", manifest.appVersion)
                put("format_version", manifest.backupFormat)
                put("backup_type", manifest.backupType.wireValue)
                put("base_backup_id", manifest.baseBackupId ?: JSONObject.NULL)
                put("parent_backup_id", manifest.parentBackupId ?: JSONObject.NULL)
                put("sequence_number", manifest.sequenceNumber)
                put("size_bytes", bytes.size)
                put("sha256", sha)
                put("encrypted", true)
                put("encryption_mode", manifest.encryption.mode.wireValue)
                put("module_count", manifest.modules.size)
                put("record_count", manifest.totalRecordCount())
                put("description", manifest.description)
            }
            request("POST", "/rest/v1/${SupabaseBackupConfig.METADATA_TABLE}", JSONArray().put(row), true,
                mapOf("Prefer" to "return=minimal"))
        } catch (t: Throwable) {
            runCatching { request("DELETE", "/storage/v1/object/${SupabaseBackupConfig.STORAGE_BUCKET}", JSONObject().put("prefixes", JSONArray().put(storagePath)), true) }
            throw t
        }
        return descriptor(manifest, fileName, bytes.size.toLong(), sha, storagePath)
    }

    override fun listBackups(): List<BackupDescriptor> {
        val user = requireSession()
        val rows = request(
            "GET", "/rest/v1/${SupabaseBackupConfig.METADATA_TABLE}?select=*&owner_id=eq.${user.userId}&order=created_at.desc",
            null, true
        ) as? JSONArray ?: JSONArray()
        return (0 until rows.length()).mapNotNull { i ->
            runCatching { descriptorFromRow(rows.getJSONObject(i)) }.getOrNull()
        }
    }

    override fun resolveBackupFile(backupId: String, workDir: File): File {
        val row = metadataRow(backupId)
        val path = validatedStoragePath(row, backupId)
        val bytes = requestBytes("GET", "/storage/v1/object/${SupabaseBackupConfig.STORAGE_BUCKET}/$path", null, null)
        val expected = row.getString("sha256")
        if (!expected.matches(Regex("^[a-fA-F0-9]{64}$")) || BackupEncryptionManager.sha256Hex(bytes) != expected) {
            throw BackupProviderException("Cloud backup checksum verification failed.")
        }
        val fileName = row.optString("file_name")
        if (!fileName.matches(Regex("^sheesh_(full|incremental)_[0-9]+_[A-Za-z0-9_-]+\\.sheeshbackup$"))) {
            throw BackupProviderException("Cloud backup metadata contains an invalid file name.")
        }
        val file = File(workDir.canonicalFile, fileName)
        if (file.parentFile?.canonicalPath != workDir.canonicalPath) {
            throw BackupProviderException("Cloud backup file path is invalid.")
        }
        file.parentFile?.mkdirs()
        file.writeBytes(bytes)
        val (manifest, _) = serializer.inspectManifestOnly(file)
        if (manifest.backupId != backupId) throw BackupProviderException("Cloud backup ID does not match its metadata.")
        return file
    }

    override fun deleteBackup(backupId: String, forceDeleteDependents: Boolean): Boolean {
        val row = metadataRow(backupId)
        val dependents = getDependentBackupIds(backupId)
        if (dependents.isNotEmpty() && !forceDeleteDependents) {
            throw BackupProviderException("This backup is required by ${dependents.size} incremental backup(s). Delete the chain together.")
        }
        if (forceDeleteDependents) dependents.forEach { deleteBackup(it, true) }
        val path = validatedStoragePath(row, backupId)
        request("DELETE", "/storage/v1/object/${SupabaseBackupConfig.STORAGE_BUCKET}", JSONObject().put("prefixes", JSONArray().put(path)), true)
        request("DELETE", "/rest/v1/${SupabaseBackupConfig.METADATA_TABLE}?backup_id=eq.$backupId", null, true)
        return true
    }

    override fun getDependentBackupIds(backupId: String): List<String> =
        listBackups().filter { it.backupId != backupId && (it.baseBackupId == backupId || it.parentBackupId == backupId) }.map { it.backupId }

    private fun validatedStoragePath(row: JSONObject, backupId: String): String {
        if (!backupId.matches(Regex("^bk_[0-9]+_[A-Za-z0-9_-]+$"))) {
            throw BackupProviderException("Cloud backup ID is invalid.")
        }
        val userId = requireSession().userId
        val expected = "$userId/$backupId.sheeshbackup"
        val actual = row.optString("storage_path")
        if (actual != expected) {
            throw BackupProviderException("Cloud backup metadata points outside your account's backup folder.")
        }
        return expected
    }

    private fun metadataRow(id: String): JSONObject {
        val user = requireSession()
        val rows = request("GET", "/rest/v1/${SupabaseBackupConfig.METADATA_TABLE}?select=*&owner_id=eq.${user.userId}&backup_id=eq.$id&limit=1", null, true) as? JSONArray
            ?: throw BackupProviderException("Cloud backup metadata is unavailable.")
        return rows.optJSONObject(0) ?: throw BackupProviderException("Cloud backup '$id' was not found.")
    }

    private fun descriptorFromRow(row: JSONObject): BackupDescriptor {
        val mode = EncryptionMode.fromWire(row.optString("encryption_mode"))
        return BackupDescriptor(
            backupId = row.getString("backup_id"), providerId = providerId,
            fileName = row.getString("file_name"),
            createdAt = runCatching { java.time.Instant.parse(row.getString("created_at")).toEpochMilli() }.getOrDefault(0L),
            appVersion = row.optString("app_version"), formatVersion = row.optInt("format_version"),
            backupType = BackupType.fromWire(row.optString("backup_type")),
            baseBackupId = row.optString("base_backup_id").takeIf { it.isNotBlank() && it != "null" },
            parentBackupId = row.optString("parent_backup_id").takeIf { it.isNotBlank() && it != "null" },
            sequenceNumber = row.optInt("sequence_number", 1), sizeBytes = row.optLong("size_bytes"),
            encrypted = row.optBoolean("encrypted"), encryptionMode = mode,
            description = row.optString("description"), moduleCount = row.optInt("module_count"),
            recordCount = row.optInt("record_count"), sha256 = row.optString("sha256"),
            remoteId = row.optString("storage_path")
        )
    }

    private fun descriptor(m: BackupManifest, name: String, size: Long, sha: String, path: String) = BackupDescriptor(
        backupId = m.backupId, providerId = providerId, fileName = name, createdAt = m.createdAt,
        appVersion = m.appVersion, formatVersion = m.backupFormat, backupType = m.backupType,
        baseBackupId = m.baseBackupId, parentBackupId = m.parentBackupId, sequenceNumber = m.sequenceNumber,
        sizeBytes = size, encrypted = true, encryptionMode = m.encryption.mode, description = m.description,
        moduleCount = m.modules.size, recordCount = m.totalRecordCount(), sha256 = sha, remoteId = path
    )

    private fun requireSession(): Session {
        val current = session ?: throw BackupProviderException("Sign in to your Supabase account to use cloud backups.")
        if (current.expiresAt > System.currentTimeMillis() + TimeUnit.SECONDS.toMillis(45)) return current
        return try {
            acceptSession(requestObject(
                "POST", "/auth/v1/token?grant_type=refresh_token",
                JSONObject().put("refresh_token", current.refreshToken), authenticated = false
            ))
        } catch (t: Throwable) {
            session = null
            prefs.edit().remove("session").apply()
            throw BackupProviderException("Your cloud session expired. Sign in again to continue.", t)
        }
    }

    private fun loadEncryptedSession(): Session? = runCatching {
        val packed = prefs.getString("session", null) ?: return null
        val bytes = Base64.decode(packed, Base64.NO_WRAP)
        val iv = bytes.copyOfRange(0, 12)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), GCMParameterSpec(128, iv))
        val json = JSONObject(String(cipher.doFinal(bytes.copyOfRange(12, bytes.size)), Charsets.UTF_8))
        Session(json.getString("access"), json.getString("refresh"), json.getString("user"),
            json.optString("email"), json.getLong("expires"))
    }.getOrNull()

    private fun saveEncryptedSession(value: Session) {
        val json = JSONObject().put("access", value.accessToken).put("refresh", value.refreshToken)
            .put("user", value.userId).put("email", value.email).put("expires", value.expiresAt)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey())
        val encrypted = cipher.iv + cipher.doFinal(json.toString().toByteArray(Charsets.UTF_8))
        prefs.edit().putString("session", Base64.encodeToString(encrypted, Base64.NO_WRAP)).apply()
    }

    private fun getOrCreateKey(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey("sheesh_supabase_session_v1", null) as? SecretKey)?.let { return it }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(KeyGenParameterSpec.Builder(
            "sheesh_supabase_session_v1",
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        ).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setRandomizedEncryptionRequired(true).build())
        return generator.generateKey()
    }

    private fun request(
        method: String, path: String, body: Any?, authenticated: Boolean,
        extraHeaders: Map<String, String> = emptyMap()
    ): Any {
        val conn = (URL(SupabaseBackupConfig.PROJECT_URL + path).openConnection() as HttpURLConnection).apply {
            requestMethod = method
            connectTimeout = 20000
            readTimeout = 60000
            setRequestProperty("apikey", SupabaseBackupConfig.PUBLISHABLE_KEY)
            setRequestProperty("Accept", "application/json")
            if (authenticated) setRequestProperty("Authorization", "Bearer ${requireSession().accessToken}")
            extraHeaders.forEach { (k, v) -> setRequestProperty(k, v) }
            if (body != null) {
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
                outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            }
        }
        return conn.useResponse()
    }

    private fun requestObject(
        method: String, path: String, body: Any?, authenticated: Boolean,
        extraHeaders: Map<String, String> = emptyMap()
    ): JSONObject = request(method, path, body, authenticated, extraHeaders) as? JSONObject
        ?: throw BackupProviderException("Supabase returned an unexpected response.")

    private fun requestBytes(method: String, path: String, body: ByteArray?, contentType: String?, upsert: Boolean = false): ByteArray {
        val conn = (URL(SupabaseBackupConfig.PROJECT_URL + path).openConnection() as HttpURLConnection).apply {
            requestMethod = method
            connectTimeout = 20000
            readTimeout = 120000
            setRequestProperty("apikey", SupabaseBackupConfig.PUBLISHABLE_KEY)
            setRequestProperty("Authorization", "Bearer ${requireSession().accessToken}")
            if (contentType != null) setRequestProperty("Content-Type", contentType)
            if (upsert) setRequestProperty("x-upsert", "true")
            if (body != null) { doOutput = true; outputStream.use { it.write(body) } }
        }
        return conn.useBytes()
    }

    private fun HttpURLConnection.useResponse(): Any {
        val code = responseCode
        val stream = if (code in 200..299) inputStream else errorStream
        val raw = stream?.bufferedReader()?.use { it.readText() }.orEmpty()
        disconnect()
        if (code !in 200..299) {
            val message = runCatching { JSONObject(raw).optString("message").ifBlank { JSONObject(raw).optString("error_description") } }.getOrDefault(raw)
            throw BackupProviderException("Supabase request failed ($code): ${message.ifBlank { "Unknown error" }}")
        }
        if (raw.isBlank()) return JSONObject()
        return if (raw.trimStart().startsWith("[")) JSONArray(raw) else JSONObject(raw)
    }

    private fun HttpURLConnection.useBytes(): ByteArray {
        val code = responseCode
        val bytes = (if (code in 200..299) inputStream else errorStream)?.use { it.readBytes() } ?: ByteArray(0)
        disconnect()
        if (code !in 200..299) throw BackupProviderException("Supabase Storage request failed ($code).")
        return bytes
    }
}
