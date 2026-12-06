package com.awwsheeshh.sheeshsphone.backup

import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.UUID

/**
 * Google Sign-In / OAuth state abstraction for Google Drive appDataFolder access.
 * Auth tokens are NEVER persisted in plaintext JS or backup archives.
 */
data class DriveAuthStatus(
    val configured: Boolean,
    val connected: Boolean,
    val accountEmail: String? = null,
    val displayName: String? = null,
    val scopeGranted: Boolean = false,
    val message: String = ""
)

interface DriveAuthClient {
    fun getStatus(): DriveAuthStatus
    fun getAccessToken(): String
    fun disconnect()
}

data class DriveRemoteFile(
    val id: String,
    val name: String,
    val sizeBytes: Long,
    val createdTimeMillis: Long,
    val appProperties: Map<String, String>
)

interface DriveRestClient {
    fun listAppDataFiles(accessToken: String): List<DriveRemoteFile>
    fun uploadMultipartToAppData(
        accessToken: String,
        fileName: String,
        mimeType: String,
        appProperties: Map<String, String>,
        fileBytes: ByteArray
    ): DriveRemoteFile
    fun downloadFile(accessToken: String, fileId: String): ByteArray
    fun deleteFile(accessToken: String, fileId: String): Boolean
}

/**
 * Production Drive REST v3 client targeting ONLY the hidden private `appDataFolder`.
 */
class HttpUrlDriveRestClient : DriveRestClient {
    companion object {
        private const val FILES_URL = "https://www.googleapis.com/drive/v3/files"
        private const val UPLOAD_URL = "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,size,createdTime,appProperties"
        private const val CONNECT_TIMEOUT_MS = 15_000
        private const val READ_TIMEOUT_MS = 45_000
    }

    override fun listAppDataFiles(accessToken: String): List<DriveRemoteFile> {
        val q = URLEncoder.encode("trashed = false and 'appDataFolder' in parents", "UTF-8")
        val fields = URLEncoder.encode("files(id,name,size,createdTime,appProperties)", "UTF-8")
        val url = URL("$FILES_URL?spaces=appDataFolder&q=$q&fields=$fields&orderBy=createdTime%20desc&pageSize=100")
        val conn = (url.openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = CONNECT_TIMEOUT_MS
            readTimeout = READ_TIMEOUT_MS
            setRequestProperty("Authorization", "Bearer $accessToken")
        }
        val code = conn.responseCode
        val body = readStream(if (code in 200..299) conn.inputStream else conn.errorStream)
        if (code !in 200..299) {
            throw BackupProviderException("Google Drive list failed (HTTP $code): ${extractDriveError(body)}")
        }
        val json = JSONObject(body)
        val arr = json.optJSONArray("files") ?: JSONArray()
        val out = mutableListOf<DriveRemoteFile>()
        for (i in 0 until arr.length()) {
            val f = arr.getJSONObject(i)
            out.add(parseDriveFile(f))
        }
        return out
    }

    override fun uploadMultipartToAppData(
        accessToken: String,
        fileName: String,
        mimeType: String,
        appProperties: Map<String, String>,
        fileBytes: ByteArray
    ): DriveRemoteFile {
        val boundary = "sheesh_${UUID.randomUUID().toString().replace("-", "")}"
        val metadata = JSONObject().apply {
            put("name", fileName)
            put("parents", JSONArray(listOf("appDataFolder")))
            put("appProperties", JSONObject(appProperties))
        }.toString()

        val conn = (URL(UPLOAD_URL).openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            doOutput = true
            connectTimeout = CONNECT_TIMEOUT_MS
            readTimeout = READ_TIMEOUT_MS
            setRequestProperty("Authorization", "Bearer $accessToken")
            setRequestProperty("Content-Type", "multipart/related; boundary=$boundary")
        }

        conn.outputStream.use { out ->
            out.write("--$boundary\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n".toByteArray(Charsets.UTF_8))
            out.write(metadata.toByteArray(Charsets.UTF_8))
            out.write("\r\n--$boundary\r\nContent-Type: $mimeType\r\n\r\n".toByteArray(Charsets.UTF_8))
            out.write(fileBytes)
            out.write("\r\n--$boundary--\r\n".toByteArray(Charsets.UTF_8))
        }

        val code = conn.responseCode
        val body = readStream(if (code in 200..299) conn.inputStream else conn.errorStream)
        if (code !in 200..299) {
            throw BackupProviderException("Google Drive upload failed (HTTP $code): ${extractDriveError(body)}")
        }
        return parseDriveFile(JSONObject(body))
    }

    override fun downloadFile(accessToken: String, fileId: String): ByteArray {
        val safeId = URLEncoder.encode(fileId, "UTF-8")
        val conn = (URL("$FILES_URL/$safeId?alt=media").openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = CONNECT_TIMEOUT_MS
            readTimeout = READ_TIMEOUT_MS
            setRequestProperty("Authorization", "Bearer $accessToken")
        }
        val code = conn.responseCode
        if (code !in 200..299) {
            val err = readStream(conn.errorStream)
            throw BackupProviderException("Google Drive download failed (HTTP $code): ${extractDriveError(err)}")
        }
        return BufferedInputStream(conn.inputStream).use { it.readBytes() }
    }

    override fun deleteFile(accessToken: String, fileId: String): Boolean {
        val safeId = URLEncoder.encode(fileId, "UTF-8")
        val conn = (URL("$FILES_URL/$safeId").openConnection() as HttpURLConnection).apply {
            requestMethod = "DELETE"
            connectTimeout = CONNECT_TIMEOUT_MS
            readTimeout = READ_TIMEOUT_MS
            setRequestProperty("Authorization", "Bearer $accessToken")
        }
        val code = conn.responseCode
        if (code in 200..299 || code == 204) return true
        val err = readStream(conn.errorStream)
        throw BackupProviderException("Google Drive delete failed (HTTP $code): ${extractDriveError(err)}")
    }

    private fun parseDriveFile(obj: JSONObject): DriveRemoteFile {
        val propsObj = obj.optJSONObject("appProperties") ?: JSONObject()
        val props = linkedMapOf<String, String>()
        val keys = propsObj.keys()
        while (keys.hasNext()) {
            val k = keys.next()
            props[k] = propsObj.optString(k, "")
        }
        val createdProp = props["created_at"]?.toLongOrNull() ?: 0L
        return DriveRemoteFile(
            id = obj.getString("id"),
            name = obj.optString("name", "backup${BackupFormat.FILE_EXTENSION}"),
            sizeBytes = obj.optString("size", "0").toLongOrNull() ?: 0L,
            createdTimeMillis = createdProp,
            appProperties = props
        )
    }

    private fun readStream(stream: InputStream?): String {
        if (stream == null) return ""
        return BufferedInputStream(stream).use { it.readBytes().toString(Charsets.UTF_8) }
    }

    private fun extractDriveError(body: String): String {
        return runCatching {
            JSONObject(body).optJSONObject("error")?.optString("message").orEmpty()
        }.getOrDefault("").ifBlank { body.take(200) }
    }
}

/**
 * Independent Google Drive backup storage provider using ONLY hidden `appDataFolder`.
 * Never fakes authentication/uploads and leaves local backups 100% functional if offline or unconfigured.
 */
class GoogleDriveBackupProvider(
    private val authClient: DriveAuthClient,
    private val restClient: DriveRestClient = HttpUrlDriveRestClient()
) : BackupStorageProvider {

    companion object {
        const val DRIVE_APPDATA_SCOPE = "https://www.googleapis.com/auth/drive.appdata"
    }

    override val providerId: String = "google_drive"
    override val displayName: String = "Google Drive (App Data)"

    fun getAuthStatus(): DriveAuthStatus = authClient.getStatus()

    fun disconnect() = authClient.disconnect()

    override fun isAvailable(): Boolean {
        val st = authClient.getStatus()
        return st.configured && st.connected && st.scopeGranted
    }

    override fun listBackups(): List<BackupDescriptor> {
        val token = requireReadyToken()
        val files = restClient.listAppDataFiles(token)
        return files
            .filter { it.name.endsWith(BackupFormat.FILE_EXTENSION) || it.appProperties.containsKey("sheesh_backup_id") }
            .map { remote ->
                val p = remote.appProperties
                val encMode = EncryptionMode.fromWire(p["encryption_mode"])
                BackupDescriptor(
                    backupId = p["sheesh_backup_id"]?.takeIf { it.isNotBlank() } ?: remote.id,
                    providerId = providerId,
                    fileName = remote.name,
                    createdAt = p["created_at"]?.toLongOrNull() ?: remote.createdTimeMillis,
                    appVersion = p["app_version"] ?: "1.0.0",
                    formatVersion = p["format_version"]?.toIntOrNull() ?: 1,
                    backupType = BackupType.fromWire(p["backup_type"]),
                    baseBackupId = p["base_backup_id"]?.takeIf { it.isNotBlank() },
                    parentBackupId = p["parent_backup_id"]?.takeIf { it.isNotBlank() },
                    sequenceNumber = p["sequence_number"]?.toIntOrNull() ?: 1,
                    sizeBytes = remote.sizeBytes,
                    encrypted = encMode != EncryptionMode.NONE || p["encrypted"] == "true",
                    encryptionMode = encMode,
                    description = p["description"] ?: "",
                    moduleCount = p["module_count"]?.toIntOrNull() ?: 0,
                    recordCount = p["record_count"]?.toIntOrNull() ?: 0,
                    sha256 = p["sha256"] ?: "",
                    remoteId = remote.id
                )
            }
            .sortedByDescending { it.createdAt }
    }

    override fun saveBackup(manifest: BackupManifest, archiveFile: File): BackupDescriptor {
        val token = requireReadyToken()
        val bytes = archiveFile.readBytes()
        val fileSha = BackupEncryptionManager.sha256Hex(bytes)

        // Prevent duplicate uploads of the same backup_id
        val existing = restClient.listAppDataFiles(token)
            .firstOrNull { it.appProperties["sheesh_backup_id"] == manifest.backupId }
        if (existing != null) {
            return BackupDescriptor(
                backupId = manifest.backupId,
                providerId = providerId,
                fileName = existing.name,
                createdAt = manifest.createdAt,
                appVersion = manifest.appVersion,
                formatVersion = manifest.backupFormat,
                backupType = manifest.backupType,
                baseBackupId = manifest.baseBackupId,
                parentBackupId = manifest.parentBackupId,
                sequenceNumber = manifest.sequenceNumber,
                sizeBytes = existing.sizeBytes,
                encrypted = manifest.encryption.mode != EncryptionMode.NONE,
                encryptionMode = manifest.encryption.mode,
                description = manifest.description,
                moduleCount = manifest.modules.size,
                recordCount = manifest.totalRecordCount(),
                sha256 = fileSha,
                remoteId = existing.id
            )
        }

        val props = linkedMapOf(
            "sheesh_backup_id" to manifest.backupId,
            "backup_type" to manifest.backupType.wireValue,
            "base_backup_id" to (manifest.baseBackupId ?: ""),
            "parent_backup_id" to (manifest.parentBackupId ?: ""),
            "sequence_number" to manifest.sequenceNumber.toString(),
            "app_version" to manifest.appVersion,
            "format_version" to manifest.backupFormat.toString(),
            "encryption_mode" to manifest.encryption.mode.wireValue,
            "encrypted" to (manifest.encryption.mode != EncryptionMode.NONE).toString(),
            "sha256" to fileSha,
            "description" to manifest.description.take(110),
            "module_count" to manifest.modules.size.toString(),
            "record_count" to manifest.totalRecordCount().toString(),
            "created_at" to manifest.createdAt.toString()
        )

        val uploaded = restClient.uploadMultipartToAppData(
            accessToken = token,
            fileName = archiveFile.name,
            mimeType = BackupFormat.MIME_TYPE,
            appProperties = props,
            fileBytes = bytes
        )

        return BackupDescriptor(
            backupId = manifest.backupId,
            providerId = providerId,
            fileName = uploaded.name,
            createdAt = manifest.createdAt,
            appVersion = manifest.appVersion,
            formatVersion = manifest.backupFormat,
            backupType = manifest.backupType,
            baseBackupId = manifest.baseBackupId,
            parentBackupId = manifest.parentBackupId,
            sequenceNumber = manifest.sequenceNumber,
            sizeBytes = uploaded.sizeBytes.takeIf { it > 0L } ?: bytes.size.toLong(),
            encrypted = manifest.encryption.mode != EncryptionMode.NONE,
            encryptionMode = manifest.encryption.mode,
            description = manifest.description,
            moduleCount = manifest.modules.size,
            recordCount = manifest.totalRecordCount(),
            sha256 = fileSha,
            remoteId = uploaded.id
        )
    }

    override fun resolveBackupFile(backupId: String, workDir: File): File {
        val token = requireReadyToken()
        val remote = restClient.listAppDataFiles(token).firstOrNull {
            it.appProperties["sheesh_backup_id"] == backupId || it.id == backupId
        } ?: throw BackupProviderException("Backup '$backupId' not found in Google Drive appDataFolder.")

        val bytes = restClient.downloadFile(token, remote.id)
        val expectedSha = remote.appProperties["sha256"]
        if (!expectedSha.isNullOrBlank()) {
            val actualSha = BackupEncryptionManager.sha256Hex(bytes)
            if (!actualSha.equals(expectedSha, ignoreCase = true)) {
                throw BackupProviderException("Downloaded Google Drive backup failed SHA-256 verification.")
            }
        }
        workDir.mkdirs()
        val dest = File(workDir, remote.name.ifBlank { "drive_$backupId${BackupFormat.FILE_EXTENSION}" })
        dest.writeBytes(bytes)
        return dest
    }

    override fun deleteBackup(backupId: String, forceDeleteDependents: Boolean): Boolean {
        val token = requireReadyToken()
        val all = listBackups()
        val dependents = all.filter {
            it.backupId != backupId && (it.baseBackupId == backupId || it.parentBackupId == backupId)
        }
        if (dependents.isNotEmpty() && !forceDeleteDependents) {
            throw BackupProviderException(
                "Cannot delete Drive backup '$backupId' while ${dependents.size} incremental backup(s) depend on it."
            )
        }
        if (forceDeleteDependents) {
            dependents.forEach { dep ->
                dep.remoteId?.let { restClient.deleteFile(token, it) }
            }
        }
        val target = all.firstOrNull { it.backupId == backupId || it.remoteId == backupId } ?: return false
        val remoteId = target.remoteId ?: return false
        return restClient.deleteFile(token, remoteId)
    }

    private fun requireReadyToken(): String {
        val st = authClient.getStatus()
        if (!st.configured) {
            throw BackupProviderException(
                "Google Drive backup is not configured in this build yet. Add your Google OAuth Client ID (see docs/GOOGLE_DRIVE_SETUP.md)."
            )
        }
        if (!st.connected || !st.scopeGranted) {
            throw BackupProviderException("Google Drive account is not connected.")
        }
        return authClient.getAccessToken()
    }
}
