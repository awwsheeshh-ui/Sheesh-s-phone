package com.awwsheeshh.sheeshsphone

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import org.json.JSONObject
import java.security.MessageDigest
import java.security.SecureRandom
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.PBEKeySpec

class SheeshDatabaseHelper private constructor(context: Context) :
    SQLiteOpenHelper(context.applicationContext, DB_NAME, null, DB_VERSION) {

    override fun onConfigure(db: SQLiteDatabase) {
        super.onConfigure(db)
        db.enableWriteAheadLogging()
        // Deleted Rumi memories must actually be overwritten inside the database pages, not just unlinked.
        runCatching { db.rawQuery("PRAGMA secure_delete = ON", null).use { it.moveToFirst() } }
    }

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(RumiSchema.CREATE_DOCS)
        db.execSQL(RumiSchema.CREATE_INDEX)
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS kv_store (
                scope TEXT NOT NULL,
                k TEXT NOT NULL,
                v TEXT NOT NULL,
                updated_at INTEGER NOT NULL,
                PRIMARY KEY (scope, k)
            )
            """.trimIndent()
        )
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS app_snapshots (
                scope TEXT NOT NULL,
                feature TEXT NOT NULL,
                data TEXT NOT NULL,
                revision INTEGER NOT NULL,
                updated_at INTEGER NOT NULL,
                PRIMARY KEY (scope, feature)
            )
            """.trimIndent()
        )
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS security_settings (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                lock_enabled INTEGER NOT NULL,
                salt TEXT NOT NULL,
                pin_hash TEXT NOT NULL,
                iterations INTEGER NOT NULL,
                failed_attempts INTEGER NOT NULL,
                locked_until INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
            )
            """.trimIndent()
        )
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS note_pin_settings (
                scope TEXT PRIMARY KEY,
                salt TEXT NOT NULL,
                pin_hash TEXT NOT NULL,
                iterations INTEGER NOT NULL DEFAULT 120000,
                failed_attempts INTEGER NOT NULL DEFAULT 0,
                locked_until INTEGER NOT NULL DEFAULT 0,
                updated_at INTEGER NOT NULL
            )
            """.trimIndent()
        )
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS media_items (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                kind TEXT NOT NULL,
                file_path TEXT NOT NULL,
                file_name TEXT NOT NULL,
                mime_type TEXT NOT NULL,
                file_size INTEGER NOT NULL,
                title TEXT NOT NULL,
                artist TEXT NOT NULL,
                duration INTEGER NOT NULL,
                caption TEXT NOT NULL,
                content_hash TEXT NOT NULL DEFAULT '',
                created_at INTEGER NOT NULL
            )
            """.trimIndent()
        )
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_media_kind_created ON media_items (kind, created_at DESC, id DESC)")
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_media_kind_hash ON media_items (kind, content_hash)")
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS journal_media (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                file_path TEXT NOT NULL,
                mime_type TEXT NOT NULL,
                file_size INTEGER NOT NULL,
                created_at INTEGER NOT NULL
            )
            """.trimIndent()
        )
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS backup_module_schemas (
                module_id TEXT PRIMARY KEY,
                module_version INTEGER NOT NULL,
                schema_version INTEGER NOT NULL,
                last_fingerprint TEXT NOT NULL DEFAULT '',
                updated_at INTEGER NOT NULL
            )
            """.trimIndent()
        )
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS backup_records (
                backup_id TEXT PRIMARY KEY,
                provider_id TEXT NOT NULL,
                backup_type TEXT NOT NULL,
                base_backup_id TEXT,
                parent_backup_id TEXT,
                sequence_number INTEGER NOT NULL DEFAULT 1,
                file_name TEXT NOT NULL,
                size_bytes INTEGER NOT NULL,
                sha256 TEXT NOT NULL,
                encrypted INTEGER NOT NULL,
                created_at INTEGER NOT NULL,
                status TEXT NOT NULL
            )
            """.trimIndent()
        )
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS preserved_unknown_modules (
                module_id TEXT PRIMARY KEY,
                schema_version INTEGER NOT NULL,
                payload_json TEXT NOT NULL,
                source_backup_id TEXT NOT NULL,
                preserved_at INTEGER NOT NULL
            )
            """.trimIndent()
        )
    }

    private fun hasColumn(db: SQLiteDatabase, table: String, column: String): Boolean {
        db.rawQuery("PRAGMA table_info($table)", null).use { c ->
            val nameIdx = c.getColumnIndex("name")
            while (c.moveToNext()) {
                if (nameIdx >= 0 && c.getString(nameIdx) == column) return true
            }
        }
        return false
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        onCreate(db)
        if (!hasColumn(db, "media_items", "content_hash")) {
            db.execSQL("ALTER TABLE media_items ADD COLUMN content_hash TEXT NOT NULL DEFAULT ''")
        }
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_media_kind_hash ON media_items (kind, content_hash)")
        if (!hasColumn(db, "note_pin_settings", "iterations")) {
            db.execSQL("ALTER TABLE note_pin_settings ADD COLUMN iterations INTEGER NOT NULL DEFAULT 0")
        }
        if (!hasColumn(db, "note_pin_settings", "failed_attempts")) {
            db.execSQL("ALTER TABLE note_pin_settings ADD COLUMN failed_attempts INTEGER NOT NULL DEFAULT 0")
        }
        if (!hasColumn(db, "note_pin_settings", "locked_until")) {
            db.execSQL("ALTER TABLE note_pin_settings ADD COLUMN locked_until INTEGER NOT NULL DEFAULT 0")
        }
    }

    /** Rumi document collections (backed-up partition only). See [RumiCollections]. */
    fun loadDocs(collection: String): String {
        require(collection in RumiCollections.DB_BACKED) { "not a database-backed collection" }
        val rows = ArrayList<String>()
        readableDatabase.rawQuery("SELECT json FROM rumi_docs WHERE collection = ? ORDER BY updated_at DESC", arrayOf(collection)).use { c -> while (c.moveToNext()) rows.add(c.getString(0)) }
        return RumiSchema.fromRows(collection, rows)
    }

    /** Replaces the collection atomically; rows that are no longer present are DELETEd (and overwritten by secure_delete). */
    fun replaceDocs(collection: String, json: String) {
        require(collection in RumiCollections.DB_BACKED) { "not a database-backed collection" }
        val rows = RumiSchema.toRows(collection, json)
        val db = writableDatabase
        db.beginTransaction()
        try {
            db.delete("rumi_docs", "collection = ?", arrayOf(collection))
            val now = System.currentTimeMillis()
            rows.forEachIndexed { i, (id, doc) ->
                val cv = ContentValues()
                cv.put("collection", collection); cv.put("id", id); cv.put("json", doc); cv.put("updated_at", now - i)
                db.insertWithOnConflict("rumi_docs", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
            }
            db.setTransactionSuccessful()
        } finally { db.endTransaction() }
    }

    fun getAllKvJson(scope: String): String {
        val obj = JSONObject()
        val db = readableDatabase
        db.rawQuery("SELECT k, v FROM kv_store WHERE scope = ?", arrayOf(scope)).use { cursor ->
            while (cursor.moveToNext()) {
                obj.put(cursor.getString(0), cursor.getString(1))
            }
        }
        return obj.toString()
    }

    fun setKv(scope: String, key: String, value: String) {
        val cv = ContentValues().apply {
            put("scope", scope)
            put("k", key)
            put("v", value)
            put("updated_at", System.currentTimeMillis() / 1000L)
        }
        writableDatabase.insertWithOnConflict("kv_store", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
    }

    fun removeKv(scope: String, key: String) {
        writableDatabase.delete("kv_store", "scope = ? AND k = ?", arrayOf(scope, key))
    }

    data class SnapshotRecord(val data: String?, val revision: Int, val updatedAt: Long)

    fun loadSnapshot(scope: String, feature: String): SnapshotRecord {
        readableDatabase.rawQuery(
            "SELECT data, revision, updated_at FROM app_snapshots WHERE scope = ? AND feature = ?",
            arrayOf(scope, feature)
        ).use { cursor ->
            if (cursor.moveToFirst()) {
                return SnapshotRecord(
                    data = cursor.getString(0),
                    revision = cursor.getInt(1),
                    updatedAt = cursor.getLong(2)
                )
            }
        }
        return SnapshotRecord(null, 0, 0L)
    }

    fun saveSnapshot(scope: String, feature: String, data: String, revision: Int, updatedAt: Long): SnapshotRecord {
        val cv = ContentValues().apply {
            put("scope", scope)
            put("feature", feature)
            put("data", data)
            put("revision", revision)
            put("updated_at", updatedAt)
        }
        writableDatabase.insertWithOnConflict("app_snapshots", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
        return SnapshotRecord(data, revision, updatedAt)
    }

    data class SecurityState(
        val configured: Boolean,
        val lockEnabled: Boolean,
        val failedAttempts: Int,
        val lockedUntil: Long
    )

    fun getSecurityState(): SecurityState {
        readableDatabase.rawQuery(
            "SELECT lock_enabled, salt, pin_hash, failed_attempts, locked_until FROM security_settings WHERE id = 1",
            null
        ).use { cursor ->
            if (cursor.moveToFirst()) {
                val lockEnabled = cursor.getInt(0) == 1
                val salt = cursor.getString(1) ?: ""
                val hash = cursor.getString(2) ?: ""
                return SecurityState(
                    configured = salt.isNotEmpty() && hash.isNotEmpty(),
                    lockEnabled = lockEnabled && salt.isNotEmpty() && hash.isNotEmpty(),
                    failedAttempts = cursor.getInt(3),
                    lockedUntil = cursor.getLong(4)
                )
            }
        }
        return SecurityState(configured = false, lockEnabled = false, failedAttempts = 0, lockedUntil = 0L)
    }

    fun savePin(pin: String, enableLock: Boolean) {
        val salt = randomHex(16)
        val iterations = 120000
        val hash = pbkdf2Hex(pin, salt, iterations)
        val cv = ContentValues().apply {
            put("id", 1)
            put("lock_enabled", if (enableLock) 1 else 0)
            put("salt", salt)
            put("pin_hash", hash)
            put("iterations", iterations)
            put("failed_attempts", 0)
            put("locked_until", 0L)
            put("updated_at", System.currentTimeMillis() / 1000L)
        }
        writableDatabase.insertWithOnConflict("security_settings", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
    }

    fun setLockEnabled(enabled: Boolean) {
        val cv = ContentValues().apply {
            put("lock_enabled", if (enabled) 1 else 0)
            put("updated_at", System.currentTimeMillis() / 1000L)
        }
        writableDatabase.update("security_settings", cv, "id = 1", null)
    }

    data class SecurityHashRecord(
        val salt: String,
        val pinHash: String,
        val iterations: Int,
        val lockEnabled: Boolean
    )

    fun getSecurityHashRecord(): SecurityHashRecord? {
        readableDatabase.rawQuery(
            "SELECT salt, pin_hash, iterations, lock_enabled FROM security_settings WHERE id = 1",
            null
        ).use { c ->
            if (c.moveToFirst()) {
                val salt = c.getString(0) ?: ""
                val hash = c.getString(1) ?: ""
                if (salt.isNotEmpty() && hash.isNotEmpty()) {
                    return SecurityHashRecord(salt, hash, c.getInt(2), c.getInt(3) == 1)
                }
            }
        }
        return null
    }

    fun restoreSecurityHashRecord(salt: String, pinHash: String, iterations: Int, lockEnabled: Boolean) {
        val cv = ContentValues().apply {
            put("id", 1)
            put("lock_enabled", if (lockEnabled) 1 else 0)
            put("salt", salt)
            put("pin_hash", pinHash)
            put("iterations", iterations)
            put("failed_attempts", 0)
            put("locked_until", 0L)
            put("updated_at", System.currentTimeMillis() / 1000L)
        }
        writableDatabase.insertWithOnConflict("security_settings", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
    }

    data class VerifyResult(val ok: Boolean, val retryAfter: Long)

    fun verifyPin(pin: String): VerifyResult {
        val nowSec = System.currentTimeMillis() / 1000L
        var salt = ""
        var storedHash = ""
        var iterations = 120000
        var failed = 0
        var lockedUntil = 0L
        readableDatabase.rawQuery(
            "SELECT salt, pin_hash, iterations, failed_attempts, locked_until FROM security_settings WHERE id = 1",
            null
        ).use { cursor ->
            if (!cursor.moveToFirst()) return VerifyResult(false, 0)
            salt = cursor.getString(0) ?: ""
            storedHash = cursor.getString(1) ?: ""
            iterations = cursor.getInt(2).coerceIn(10000, 300000)
            failed = cursor.getInt(3)
            lockedUntil = cursor.getLong(4)
        }
        if (lockedUntil > nowSec) {
            return VerifyResult(false, lockedUntil - nowSec)
        }
        if (salt.isEmpty() || storedHash.isEmpty()) return VerifyResult(false, 0)
        val candidate = pbkdf2Hex(pin, salt, iterations)
        if (MessageDigest.isEqual(candidate.toByteArray(), storedHash.toByteArray())) {
            val cv = ContentValues().apply {
                put("failed_attempts", 0)
                put("locked_until", 0L)
                put("updated_at", nowSec)
            }
            writableDatabase.update("security_settings", cv, "id = 1", null)
            return VerifyResult(true, 0)
        }
        val nextFailed = failed + 1
        val nextLockedUntil = if (nextFailed >= 5) nowSec + 60L else 0L
        val cv = ContentValues().apply {
            put("failed_attempts", if (nextFailed >= 5) 0 else nextFailed)
            put("locked_until", nextLockedUntil)
            put("updated_at", nowSec)
        }
        writableDatabase.update("security_settings", cv, "id = 1", null)
        return VerifyResult(false, if (nextLockedUntil > nowSec) 60L else 0L)
    }

    data class NotePinState(
        val configured: Boolean,
        val failedAttempts: Int,
        val lockedUntil: Long
    )

    fun getNotePinState(scope: String): NotePinState {
        readableDatabase.rawQuery(
            "SELECT salt, pin_hash, failed_attempts, locked_until FROM note_pin_settings WHERE scope = ?",
            arrayOf(scope)
        ).use { cursor ->
            if (cursor.moveToFirst()) {
                val salt = cursor.getString(0) ?: ""
                val hash = cursor.getString(1) ?: ""
                return NotePinState(
                    configured = salt.isNotEmpty() && hash.isNotEmpty(),
                    failedAttempts = cursor.getInt(2),
                    lockedUntil = cursor.getLong(3)
                )
            }
        }
        return NotePinState(configured = false, failedAttempts = 0, lockedUntil = 0L)
    }

    fun createNotePin(scope: String, pin: String): Boolean {
        if (!Regex("^\\d{4}$").matches(pin)) return false
        val salt = randomHex(16)
        val iterations = 120000
        val hash = pbkdf2Hex(pin, salt, iterations)
        val cv = ContentValues().apply {
            put("scope", scope)
            put("salt", salt)
            put("pin_hash", hash)
            put("iterations", iterations)
            put("failed_attempts", 0)
            put("locked_until", 0L)
            put("updated_at", System.currentTimeMillis() / 1000L)
        }
        writableDatabase.insertWithOnConflict("note_pin_settings", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
        return true
    }

    fun verifyNotePin(scope: String, pin: String): VerifyResult {
        val nowSec = System.currentTimeMillis() / 1000L
        var salt = ""
        var storedHash = ""
        var iterations = 120000
        var failed = 0
        var lockedUntil = 0L
        readableDatabase.rawQuery(
            "SELECT salt, pin_hash, iterations, failed_attempts, locked_until FROM note_pin_settings WHERE scope = ?",
            arrayOf(scope)
        ).use { cursor ->
            if (!cursor.moveToFirst()) return VerifyResult(false, 0L)
            salt = cursor.getString(0) ?: ""
            storedHash = cursor.getString(1) ?: ""
            iterations = cursor.getInt(2)
            failed = cursor.getInt(3)
            lockedUntil = cursor.getLong(4)
        }
        if (lockedUntil > nowSec) {
            return VerifyResult(false, lockedUntil - nowSec)
        }
        if (salt.isEmpty() || storedHash.isEmpty()) return VerifyResult(false, 0L)
        val matches = if (iterations <= 0) {
            // Legacy SHA-256(salt + ':' + pin) migration support
            val legacyDigest = MessageDigest.getInstance("SHA-256")
                .digest("$salt:$pin".toByteArray())
                .joinToString("") { "%02x".format(it) }
            val ok = MessageDigest.isEqual(legacyDigest.toByteArray(), storedHash.toByteArray())
            if (ok) createNotePin(scope, pin) // Upgrade legacy hash to PBKDF2-SHA256
            ok
        } else {
            val candidate = pbkdf2Hex(pin, salt, iterations.coerceIn(10000, 300000))
            MessageDigest.isEqual(candidate.toByteArray(), storedHash.toByteArray())
        }
        if (matches) {
            val cv = ContentValues().apply {
                put("failed_attempts", 0)
                put("locked_until", 0L)
                put("updated_at", nowSec)
            }
            writableDatabase.update("note_pin_settings", cv, "scope = ?", arrayOf(scope))
            return VerifyResult(true, 0L)
        }
        val nextFailed = failed + 1
        val nextLockedUntil = if (nextFailed >= 5) nowSec + 60L else 0L
        val cv = ContentValues().apply {
            put("failed_attempts", if (nextFailed >= 5) 0 else nextFailed)
            put("locked_until", nextLockedUntil)
            put("updated_at", nowSec)
        }
        writableDatabase.update("note_pin_settings", cv, "scope = ?", arrayOf(scope))
        return VerifyResult(false, if (nextLockedUntil > nowSec) 60L else 0L)
    }

    fun resetNotePin(scope: String) {
        writableDatabase.delete("note_pin_settings", "scope = ?", arrayOf(scope))
    }

    fun getNotePin(scope: String): Pair<String, String>? {
        readableDatabase.rawQuery(
            "SELECT salt, pin_hash FROM note_pin_settings WHERE scope = ?",
            arrayOf(scope)
        ).use { cursor ->
            if (cursor.moveToFirst()) {
                return Pair(cursor.getString(0), cursor.getString(1))
            }
        }
        return null
    }

    fun saveNotePin(scope: String, salt: String, pinHash: String) {
        val cv = ContentValues().apply {
            put("scope", scope)
            put("salt", salt)
            put("pin_hash", pinHash)
            put("iterations", 0)
            put("failed_attempts", 0)
            put("locked_until", 0L)
            put("updated_at", System.currentTimeMillis() / 1000L)
        }
        writableDatabase.insertWithOnConflict("note_pin_settings", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
    }

    data class MediaItem(
        val id: Long,
        val kind: String,
        val filePath: String,
        val fileName: String,
        val mimeType: String,
        val fileSize: Long,
        val title: String,
        val artist: String,
        val duration: Int,
        val caption: String,
        val createdAt: Long
    )

    fun findMediaByHash(kind: String, contentHash: String): MediaItem? {
        if (contentHash.isEmpty()) return null
        readableDatabase.rawQuery(
            """
            SELECT id, kind, file_path, file_name, mime_type, file_size, title, artist, duration, caption, created_at
            FROM media_items WHERE kind = ? AND content_hash = ?
            LIMIT 1
            """.trimIndent(),
            arrayOf(kind, contentHash)
        ).use { c ->
            if (c.moveToFirst()) {
                return MediaItem(
                    id = c.getLong(0),
                    kind = c.getString(1),
                    filePath = c.getString(2),
                    fileName = c.getString(3),
                    mimeType = c.getString(4),
                    fileSize = c.getLong(5),
                    title = c.getString(6),
                    artist = c.getString(7),
                    duration = c.getInt(8),
                    caption = c.getString(9),
                    createdAt = c.getLong(10)
                )
            }
        }
        return null
    }

    fun insertMediaItem(
        kind: String,
        filePath: String,
        fileName: String,
        mimeType: String,
        fileSize: Long,
        title: String,
        artist: String,
        duration: Int,
        caption: String,
        contentHash: String = ""
    ): Long {
        val cv = ContentValues().apply {
            put("kind", kind)
            put("file_path", filePath)
            put("file_name", fileName)
            put("mime_type", mimeType)
            put("file_size", fileSize)
            put("title", title)
            put("artist", artist)
            put("duration", duration)
            put("caption", caption)
            put("content_hash", contentHash)
            put("created_at", System.currentTimeMillis() / 1000L)
        }
        return writableDatabase.insert("media_items", null, cv)
    }

    fun countMedia(kind: String): Int {
        readableDatabase.rawQuery("SELECT COUNT(*) FROM media_items WHERE kind = ?", arrayOf(kind)).use { c ->
            return if (c.moveToFirst()) c.getInt(0) else 0
        }
    }

    fun listMedia(kind: String, offset: Int, limit: Int): List<MediaItem> {
        val out = mutableListOf<MediaItem>()
        readableDatabase.rawQuery(
            """
            SELECT id, kind, file_path, file_name, mime_type, file_size, title, artist, duration, caption, created_at
            FROM media_items WHERE kind = ?
            ORDER BY created_at DESC, id DESC
            LIMIT ? OFFSET ?
            """.trimIndent(),
            arrayOf(kind, limit.toString(), offset.toString())
        ).use { c ->
            while (c.moveToNext()) {
                out.add(
                    MediaItem(
                        id = c.getLong(0),
                        kind = c.getString(1),
                        filePath = c.getString(2),
                        fileName = c.getString(3),
                        mimeType = c.getString(4),
                        fileSize = c.getLong(5),
                        title = c.getString(6),
                        artist = c.getString(7),
                        duration = c.getInt(8),
                        caption = c.getString(9),
                        createdAt = c.getLong(10)
                    )
                )
            }
        }
        return out
    }

    fun getMediaById(id: Long): MediaItem? {
        readableDatabase.rawQuery(
            """
            SELECT id, kind, file_path, file_name, mime_type, file_size, title, artist, duration, caption, created_at
            FROM media_items WHERE id = ?
            """.trimIndent(),
            arrayOf(id.toString())
        ).use { c ->
            if (c.moveToFirst()) {
                return MediaItem(
                    id = c.getLong(0),
                    kind = c.getString(1),
                    filePath = c.getString(2),
                    fileName = c.getString(3),
                    mimeType = c.getString(4),
                    fileSize = c.getLong(5),
                    title = c.getString(6),
                    artist = c.getString(7),
                    duration = c.getInt(8),
                    caption = c.getString(9),
                    createdAt = c.getLong(10)
                )
            }
        }
        return null
    }

    fun deleteMediaById(id: Long): String? {
        var path: String? = null
        readableDatabase.rawQuery("SELECT file_path FROM media_items WHERE id = ?", arrayOf(id.toString())).use { c ->
            if (c.moveToFirst()) path = c.getString(0)
        }
        writableDatabase.delete("media_items", "id = ?", arrayOf(id.toString()))
        return path
    }

    fun insertJournalMedia(filePath: String, mimeType: String, fileSize: Long): Long {
        val cv = ContentValues().apply {
            put("file_path", filePath)
            put("mime_type", mimeType)
            put("file_size", fileSize)
            put("created_at", System.currentTimeMillis() / 1000L)
        }
        return writableDatabase.insert("journal_media", null, cv)
    }

    fun getJournalMedia(id: Long): Pair<String, String>? {
        readableDatabase.rawQuery("SELECT file_path, mime_type FROM journal_media WHERE id = ?", arrayOf(id.toString())).use { c ->
            if (c.moveToFirst()) return Pair(c.getString(0), c.getString(1))
        }
        return null
    }

    fun deleteJournalMedia(id: Long): String? {
        var path: String? = null
        readableDatabase.rawQuery("SELECT file_path FROM journal_media WHERE id = ?", arrayOf(id.toString())).use { c ->
            if (c.moveToFirst()) path = c.getString(0)
        }
        writableDatabase.delete("journal_media", "id = ?", arrayOf(id.toString()))
        return path
    }

    // ---- Backup Engine Support Helpers -------------------------------------
    data class MediaItemRecord(
        val id: Long,
        val kind: String,
        val filePath: String,
        val fileName: String,
        val mimeType: String,
        val fileSize: Long,
        val title: String,
        val artist: String,
        val duration: Int,
        val caption: String,
        val contentHash: String,
        val createdAt: Long
    )

    data class JournalMediaRecord(
        val id: Long,
        val filePath: String,
        val mimeType: String,
        val fileSize: Long,
        val createdAt: Long
    )

    data class PreservedUnknownModule(
        val moduleId: String,
        val schemaVersion: Int,
        val payloadJson: String,
        val sourceBackupId: String,
        val preservedAt: Long
    )

    fun runInTransaction(block: (SQLiteDatabase) -> Unit) {
        val db = writableDatabase
        db.beginTransaction()
        try {
            block(db)
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
    }

    fun listAllSnapshots(scope: String): Map<String, SnapshotRecord> {
        val out = linkedMapOf<String, SnapshotRecord>()
        readableDatabase.rawQuery(
            "SELECT feature, data, revision, updated_at FROM app_snapshots WHERE scope = ? ORDER BY feature ASC",
            arrayOf(scope)
        ).use { c ->
            while (c.moveToNext()) {
                out[c.getString(0)] = SnapshotRecord(
                    data = c.getString(1),
                    revision = c.getInt(2),
                    updatedAt = c.getLong(3)
                )
            }
        }
        return out
    }

    fun listAllMediaRecords(kind: String? = null): List<MediaItemRecord> {
        val out = mutableListOf<MediaItemRecord>()
        val sql = if (kind != null) {
            "SELECT id, kind, file_path, file_name, mime_type, file_size, title, artist, duration, caption, content_hash, created_at FROM media_items WHERE kind = ? ORDER BY id ASC"
        } else {
            "SELECT id, kind, file_path, file_name, mime_type, file_size, title, artist, duration, caption, content_hash, created_at FROM media_items ORDER BY id ASC"
        }
        val args = if (kind != null) arrayOf(kind) else null
        readableDatabase.rawQuery(sql, args).use { c ->
            while (c.moveToNext()) {
                out.add(
                    MediaItemRecord(
                        id = c.getLong(0),
                        kind = c.getString(1),
                        filePath = c.getString(2),
                        fileName = c.getString(3),
                        mimeType = c.getString(4),
                        fileSize = c.getLong(5),
                        title = c.getString(6),
                        artist = c.getString(7),
                        duration = c.getInt(8),
                        caption = c.getString(9),
                        contentHash = c.getString(10) ?: "",
                        createdAt = c.getLong(11)
                    )
                )
            }
        }
        return out
    }

    fun upsertMediaRecordFromBackup(rec: MediaItemRecord): Long {
        val existing = if (rec.contentHash.isNotEmpty()) findMediaByHash(rec.kind, rec.contentHash) else null
        if (existing != null) {
            val cv = ContentValues().apply {
                put("file_name", rec.fileName)
                put("mime_type", rec.mimeType)
                put("file_size", rec.fileSize)
                put("title", rec.title)
                put("artist", rec.artist)
                put("duration", rec.duration)
                put("caption", rec.caption)
                if (rec.filePath.isNotEmpty()) put("file_path", rec.filePath)
            }
            writableDatabase.update("media_items", cv, "id = ?", arrayOf(existing.id.toString()))
            return existing.id
        }
        val idExists = getMediaById(rec.id) != null
        val cv = ContentValues().apply {
            if (!idExists && rec.id > 0L) put("id", rec.id)
            put("kind", rec.kind)
            put("file_path", rec.filePath)
            put("file_name", rec.fileName)
            put("mime_type", rec.mimeType)
            put("file_size", rec.fileSize)
            put("title", rec.title)
            put("artist", rec.artist)
            put("duration", rec.duration)
            put("caption", rec.caption)
            put("content_hash", rec.contentHash)
            put("created_at", rec.createdAt)
        }
        return writableDatabase.insertWithOnConflict("media_items", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
    }

    fun listAllJournalMediaRecords(): List<JournalMediaRecord> {
        val out = mutableListOf<JournalMediaRecord>()
        readableDatabase.rawQuery(
            "SELECT id, file_path, mime_type, file_size, created_at FROM journal_media ORDER BY id ASC",
            null
        ).use { c ->
            while (c.moveToNext()) {
                out.add(
                    JournalMediaRecord(
                        id = c.getLong(0),
                        filePath = c.getString(1),
                        mimeType = c.getString(2),
                        fileSize = c.getLong(3),
                        createdAt = c.getLong(4)
                    )
                )
            }
        }
        return out
    }

    fun upsertJournalMediaFromBackup(rec: JournalMediaRecord): Long {
        val cv = ContentValues().apply {
            if (rec.id > 0L) put("id", rec.id)
            put("file_path", rec.filePath)
            put("mime_type", rec.mimeType)
            put("file_size", rec.fileSize)
            put("created_at", rec.createdAt)
        }
        return writableDatabase.insertWithOnConflict("journal_media", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
    }

    fun getModuleSchemaVersion(moduleId: String): Int? {
        readableDatabase.rawQuery(
            "SELECT schema_version FROM backup_module_schemas WHERE module_id = ?",
            arrayOf(moduleId)
        ).use { c ->
            if (c.moveToFirst()) return c.getInt(0)
        }
        return null
    }

    fun saveModuleSchemaState(moduleId: String, moduleVersion: Int, schemaVersion: Int, fingerprint: String) {
        val cv = ContentValues().apply {
            put("module_id", moduleId)
            put("module_version", moduleVersion)
            put("schema_version", schemaVersion)
            put("last_fingerprint", fingerprint)
            put("updated_at", System.currentTimeMillis() / 1000L)
        }
        writableDatabase.insertWithOnConflict("backup_module_schemas", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
    }

    fun savePreservedUnknownModule(moduleId: String, schemaVersion: Int, payloadJson: String, sourceBackupId: String) {
        val cv = ContentValues().apply {
            put("module_id", moduleId)
            put("schema_version", schemaVersion)
            put("payload_json", payloadJson)
            put("source_backup_id", sourceBackupId)
            put("preserved_at", System.currentTimeMillis() / 1000L)
        }
        writableDatabase.insertWithOnConflict("preserved_unknown_modules", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
    }

    fun listPreservedUnknownModules(): List<PreservedUnknownModule> {
        val out = mutableListOf<PreservedUnknownModule>()
        readableDatabase.rawQuery(
            "SELECT module_id, schema_version, payload_json, source_backup_id, preserved_at FROM preserved_unknown_modules ORDER BY module_id ASC",
            null
        ).use { c ->
            while (c.moveToNext()) {
                out.add(
                    PreservedUnknownModule(
                        moduleId = c.getString(0),
                        schemaVersion = c.getInt(1),
                        payloadJson = c.getString(2),
                        sourceBackupId = c.getString(3),
                        preservedAt = c.getLong(4)
                    )
                )
            }
        }
        return out
    }

    fun getNotePinFull(scope: String): Triple<String, String, Int>? {
        readableDatabase.rawQuery(
            "SELECT salt, pin_hash, iterations FROM note_pin_settings WHERE scope = ?",
            arrayOf(scope)
        ).use { cursor ->
            if (cursor.moveToFirst()) {
                return Triple(cursor.getString(0), cursor.getString(1), cursor.getInt(2))
            }
        }
        return null
    }

    fun restoreNotePinFull(scope: String, salt: String, pinHash: String, iterations: Int) {
        val cv = ContentValues().apply {
            put("scope", scope)
            put("salt", salt)
            put("pin_hash", pinHash)
            put("iterations", iterations)
            put("failed_attempts", 0)
            put("locked_until", 0L)
            put("updated_at", System.currentTimeMillis() / 1000L)
        }
        writableDatabase.insertWithOnConflict("note_pin_settings", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
    }

    private fun randomHex(byteCount: Int): String {
        val bytes = ByteArray(byteCount)
        SecureRandom().nextBytes(bytes)
        return bytes.joinToString("") { "%02x".format(it) }
    }

    private fun pbkdf2Hex(pin: String, saltHex: String, iterations: Int): String {
        val salt = ByteArray(saltHex.length / 2) { idx ->
            saltHex.substring(idx * 2, idx * 2 + 2).toInt(16).toByte()
        }
        val spec = PBEKeySpec(pin.toCharArray(), salt, iterations, 256)
        val factory = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256")
        val derived = factory.generateSecret(spec).encoded
        return derived.joinToString("") { "%02x".format(it) }
    }

    companion object {
        private const val DB_NAME = "sheesh_phone.db"
        private const val DB_VERSION = 4

        @Volatile
        private var instance: SheeshDatabaseHelper? = null

        fun getInstance(context: Context): SheeshDatabaseHelper {
            return instance ?: synchronized(this) {
                instance ?: SheeshDatabaseHelper(context).also { instance = it }
            }
        }
    }
}
