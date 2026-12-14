package com.awwsheeshh.sheeshsphone.rumi2

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import org.json.JSONArray
import org.json.JSONObject

/**
 * Independent SQLite persistence for Rumi 2.0 (`rumi2.db`).
 * Completely separate from Rumi 1.0's SharedPreferences and `sheesh_phone.db`.
 */
class Rumi2Database(context: Context) : SQLiteOpenHelper(
    context.applicationContext,
    DB_NAME,
    null,
    DB_VERSION
) {
    companion object {
        private const val DB_NAME = "rumi2.db"
        private const val DB_VERSION = 1

        @Volatile private var instance: Rumi2Database? = null

        fun getInstance(context: Context): Rumi2Database =
            instance ?: synchronized(this) {
                instance ?: Rumi2Database(context.applicationContext).also { instance = it }
            }
    }

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL("""
            CREATE TABLE IF NOT EXISTS memories (
                id TEXT PRIMARY KEY,
                category TEXT NOT NULL DEFAULT 'general',
                content TEXT NOT NULL,
                importance REAL NOT NULL DEFAULT 0.5,
                pinned INTEGER NOT NULL DEFAULT 0,
                privacy TEXT NOT NULL DEFAULT 'normal',
                tags_json TEXT NOT NULL DEFAULT '[]',
                access_count INTEGER NOT NULL DEFAULT 0,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL,
                last_accessed_at INTEGER NOT NULL
            )
        """.trimIndent())

        db.execSQL("""
            CREATE TABLE IF NOT EXISTS sessions (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                summary TEXT NOT NULL DEFAULT '',
                message_count INTEGER NOT NULL DEFAULT 0,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
            )
        """.trimIndent())

        db.execSQL("""
            CREATE TABLE IF NOT EXISTS messages (
                id TEXT PRIMARY KEY,
                session_id TEXT NOT NULL,
                role TEXT NOT NULL,
                text TEXT NOT NULL,
                intent TEXT NOT NULL DEFAULT '',
                tool_calls_json TEXT NOT NULL DEFAULT '[]',
                verified INTEGER NOT NULL DEFAULT 1,
                created_at INTEGER NOT NULL
            )
        """.trimIndent())
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_rumi2_msg_session ON messages(session_id, created_at)")

        db.execSQL("""
            CREATE TABLE IF NOT EXISTS alarms (
                id TEXT PRIMARY KEY,
                label TEXT NOT NULL,
                trigger_at INTEGER NOT NULL,
                hour INTEGER NOT NULL DEFAULT 0,
                minute INTEGER NOT NULL DEFAULT 0,
                repeat_days_json TEXT NOT NULL DEFAULT '[]',
                enabled INTEGER NOT NULL DEFAULT 1,
                kind TEXT NOT NULL DEFAULT 'alarm',
                snoozed_until INTEGER NOT NULL DEFAULT 0,
                created_at INTEGER NOT NULL
            )
        """.trimIndent())

        db.execSQL("""
            CREATE TABLE IF NOT EXISTS activity_log (
                id TEXT PRIMARY KEY,
                kind TEXT NOT NULL,
                summary TEXT NOT NULL,
                detail_json TEXT NOT NULL DEFAULT '{}',
                undo_json TEXT NOT NULL DEFAULT '{}',
                undone INTEGER NOT NULL DEFAULT 0,
                created_at INTEGER NOT NULL
            )
        """.trimIndent())

        db.execSQL("""
            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            )
        """.trimIndent())

        db.execSQL("""
            CREATE TABLE IF NOT EXISTS nudge_history (
                id TEXT PRIMARY KEY,
                category TEXT NOT NULL,
                message TEXT NOT NULL,
                reason TEXT NOT NULL DEFAULT '',
                action_taken TEXT NOT NULL DEFAULT '',
                created_at INTEGER NOT NULL
            )
        """.trimIndent())
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        // Non-destructive future migrations go here
    }

    // ---- Memories ----
    fun upsertMemory(m: JSONObject) {
        val now = System.currentTimeMillis()
        val cv = ContentValues().apply {
            put("id", m.getString("id"))
            put("category", m.optString("category", "general"))
            put("content", m.getString("content"))
            put("importance", m.optDouble("importance", 0.5))
            put("pinned", if (m.optBoolean("pinned", false)) 1 else 0)
            put("privacy", m.optString("privacy", "normal"))
            put("tags_json", m.optJSONArray("tags")?.toString() ?: m.optString("tagsJson", "[]"))
            put("access_count", m.optInt("accessCount", 0))
            put("created_at", m.optLong("createdAt", now))
            put("updated_at", m.optLong("updatedAt", now))
            put("last_accessed_at", m.optLong("lastAccessedAt", now))
        }
        writableDatabase.insertWithOnConflict("memories", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
    }

    fun deleteMemory(id: String): Boolean =
        writableDatabase.delete("memories", "id = ?", arrayOf(id)) > 0

    fun listMemories(includePrivate: Boolean = true): JSONArray {
        val arr = JSONArray()
        val where = if (includePrivate) null else "privacy != 'private'"
        readableDatabase.query(
            "memories", null, where, null, null, null,
            "pinned DESC, importance DESC, updated_at DESC"
        ).use { c ->
            while (c.moveToNext()) {
                arr.put(JSONObject().apply {
                    put("id", c.getString(c.getColumnIndexOrThrow("id")))
                    put("category", c.getString(c.getColumnIndexOrThrow("category")))
                    put("content", c.getString(c.getColumnIndexOrThrow("content")))
                    put("importance", c.getDouble(c.getColumnIndexOrThrow("importance")))
                    put("pinned", c.getInt(c.getColumnIndexOrThrow("pinned")) == 1)
                    put("privacy", c.getString(c.getColumnIndexOrThrow("privacy")))
                    put("tags", runCatching { JSONArray(c.getString(c.getColumnIndexOrThrow("tags_json"))) }.getOrElse { JSONArray() })
                    put("accessCount", c.getInt(c.getColumnIndexOrThrow("access_count")))
                    put("createdAt", c.getLong(c.getColumnIndexOrThrow("created_at")))
                    put("updatedAt", c.getLong(c.getColumnIndexOrThrow("updated_at")))
                    put("lastAccessedAt", c.getLong(c.getColumnIndexOrThrow("last_accessed_at")))
                })
            }
        }
        return arr
    }

    // ---- Sessions & Messages ----
    fun upsertSession(s: JSONObject) {
        val now = System.currentTimeMillis()
        val cv = ContentValues().apply {
            put("id", s.getString("id"))
            put("title", s.optString("title", "Conversation"))
            put("summary", s.optString("summary", ""))
            put("message_count", s.optInt("messageCount", 0))
            put("created_at", s.optLong("createdAt", now))
            put("updated_at", s.optLong("updatedAt", now))
        }
        writableDatabase.insertWithOnConflict("sessions", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
    }

    fun listSessions(limit: Int = Int.MAX_VALUE): JSONArray {
        val arr = JSONArray()
        readableDatabase.query("sessions", null, null, null, null, null, "updated_at DESC", "$limit").use { c ->
            while (c.moveToNext()) {
                arr.put(JSONObject().apply {
                    put("id", c.getString(c.getColumnIndexOrThrow("id")))
                    put("title", c.getString(c.getColumnIndexOrThrow("title")))
                    put("summary", c.getString(c.getColumnIndexOrThrow("summary")))
                    put("messageCount", c.getInt(c.getColumnIndexOrThrow("message_count")))
                    put("createdAt", c.getLong(c.getColumnIndexOrThrow("created_at")))
                    put("updatedAt", c.getLong(c.getColumnIndexOrThrow("updated_at")))
                })
            }
        }
        return arr
    }

    fun saveMessage(m: JSONObject) {
        val cv = ContentValues().apply {
            put("id", m.getString("id"))
            put("session_id", m.getString("sessionId"))
            put("role", m.getString("role"))
            put("text", m.getString("text"))
            put("intent", m.optString("intent", ""))
            put("tool_calls_json", m.optJSONArray("toolCalls")?.toString() ?: "[]")
            put("verified", if (m.optBoolean("verified", true)) 1 else 0)
            put("created_at", m.optLong("createdAt", System.currentTimeMillis()))
        }
        writableDatabase.insertWithOnConflict("messages", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
    }

    fun listMessages(sessionId: String, limit: Int = 100): JSONArray {
        val arr = JSONArray()
        readableDatabase.query(
            "messages", null, "session_id = ?", arrayOf(sessionId),
            null, null, "created_at ASC", "$limit"
        ).use { c ->
            while (c.moveToNext()) {
                arr.put(JSONObject().apply {
                    put("id", c.getString(c.getColumnIndexOrThrow("id")))
                    put("sessionId", c.getString(c.getColumnIndexOrThrow("session_id")))
                    put("role", c.getString(c.getColumnIndexOrThrow("role")))
                    put("text", c.getString(c.getColumnIndexOrThrow("text")))
                    put("intent", c.getString(c.getColumnIndexOrThrow("intent")))
                    put("toolCalls", runCatching { JSONArray(c.getString(c.getColumnIndexOrThrow("tool_calls_json"))) }.getOrElse { JSONArray() })
                    put("verified", c.getInt(c.getColumnIndexOrThrow("verified")) == 1)
                    put("createdAt", c.getLong(c.getColumnIndexOrThrow("created_at")))
                })
            }
        }
        return arr
    }

    /** Export every message, without the UI's per-session history pagination limit. */
    fun listAllMessages(): JSONArray {
        val arr = JSONArray()
        readableDatabase.query("messages", null, null, null, null, null, "created_at ASC").use { c ->
            while (c.moveToNext()) arr.put(JSONObject().apply {
                put("id", c.getString(c.getColumnIndexOrThrow("id")))
                put("sessionId", c.getString(c.getColumnIndexOrThrow("session_id")))
                put("role", c.getString(c.getColumnIndexOrThrow("role")))
                put("text", c.getString(c.getColumnIndexOrThrow("text")))
                put("intent", c.getString(c.getColumnIndexOrThrow("intent")))
                put("toolCalls", runCatching { JSONArray(c.getString(c.getColumnIndexOrThrow("tool_calls_json"))) }.getOrElse { JSONArray() })
                put("verified", c.getInt(c.getColumnIndexOrThrow("verified")) == 1)
                put("createdAt", c.getLong(c.getColumnIndexOrThrow("created_at")))
            })
        }
        return arr
    }

    // ---- Alarms ----
    fun upsertAlarm(a: JSONObject) {
        val cv = ContentValues().apply {
            put("id", a.getString("id"))
            put("label", a.optString("label", "Rumi Alarm"))
            put("trigger_at", a.getLong("triggerAt"))
            put("hour", a.optInt("hour", 0))
            put("minute", a.optInt("minute", 0))
            put("repeat_days_json", a.optJSONArray("repeatDays")?.toString() ?: "[]")
            put("enabled", if (a.optBoolean("enabled", true)) 1 else 0)
            put("kind", a.optString("kind", "alarm"))
            put("snoozed_until", a.optLong("snoozedUntil", 0L))
            put("created_at", a.optLong("createdAt", System.currentTimeMillis()))
        }
        writableDatabase.insertWithOnConflict("alarms", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
    }

    fun deleteAlarm(id: String): Boolean =
        writableDatabase.delete("alarms", "id = ?", arrayOf(id)) > 0

    fun getAlarm(id: String): JSONObject? {
        readableDatabase.query("alarms", null, "id = ?", arrayOf(id), null, null, null).use { c ->
            if (!c.moveToFirst()) return null
            return cursorToAlarm(c)
        }
    }

    fun listAlarms(): JSONArray {
        val arr = JSONArray()
        readableDatabase.query("alarms", null, null, null, null, null, "trigger_at ASC").use { c ->
            while (c.moveToNext()) arr.put(cursorToAlarm(c))
        }
        return arr
    }

    private fun cursorToAlarm(c: android.database.Cursor): JSONObject = JSONObject().apply {
        put("id", c.getString(c.getColumnIndexOrThrow("id")))
        put("label", c.getString(c.getColumnIndexOrThrow("label")))
        put("triggerAt", c.getLong(c.getColumnIndexOrThrow("trigger_at")))
        put("hour", c.getInt(c.getColumnIndexOrThrow("hour")))
        put("minute", c.getInt(c.getColumnIndexOrThrow("minute")))
        put("repeatDays", runCatching { JSONArray(c.getString(c.getColumnIndexOrThrow("repeat_days_json"))) }.getOrElse { JSONArray() })
        put("enabled", c.getInt(c.getColumnIndexOrThrow("enabled")) == 1)
        put("kind", c.getString(c.getColumnIndexOrThrow("kind")))
        put("snoozedUntil", c.getLong(c.getColumnIndexOrThrow("snoozed_until")))
        put("createdAt", c.getLong(c.getColumnIndexOrThrow("created_at")))
    }

    // ---- Activity & Undo Log ----
    fun logActivity(entry: JSONObject) {
        val cv = ContentValues().apply {
            put("id", entry.getString("id"))
            put("kind", entry.optString("kind", "action"))
            put("summary", entry.optString("summary", ""))
            put("detail_json", entry.optJSONObject("detail")?.toString() ?: "{}")
            put("undo_json", entry.optJSONObject("undo")?.toString() ?: "{}")
            put("undone", if (entry.optBoolean("undone", false)) 1 else 0)
            put("created_at", entry.optLong("createdAt", System.currentTimeMillis()))
        }
        writableDatabase.insertWithOnConflict("activity_log", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
    }

    fun markActivityUndone(id: String): Boolean {
        val cv = ContentValues().apply { put("undone", 1) }
        return writableDatabase.update("activity_log", cv, "id = ?", arrayOf(id)) > 0
    }

    fun listActivity(limit: Int = 50): JSONArray {
        val arr = JSONArray()
        readableDatabase.query("activity_log", null, null, null, null, null, "created_at DESC", "$limit").use { c ->
            while (c.moveToNext()) {
                arr.put(JSONObject().apply {
                    put("id", c.getString(c.getColumnIndexOrThrow("id")))
                    put("kind", c.getString(c.getColumnIndexOrThrow("kind")))
                    put("summary", c.getString(c.getColumnIndexOrThrow("summary")))
                    put("detail", runCatching { JSONObject(c.getString(c.getColumnIndexOrThrow("detail_json"))) }.getOrElse { JSONObject() })
                    put("undo", runCatching { JSONObject(c.getString(c.getColumnIndexOrThrow("undo_json"))) }.getOrElse { JSONObject() })
                    put("undone", c.getInt(c.getColumnIndexOrThrow("undone")) == 1)
                    put("createdAt", c.getLong(c.getColumnIndexOrThrow("created_at")))
                })
            }
        }
        return arr
    }

    fun listNudgeHistory(): JSONArray {
        val arr = JSONArray()
        readableDatabase.query("nudge_history", null, null, null, null, null, "created_at ASC").use { c ->
            while (c.moveToNext()) arr.put(JSONObject().apply {
                put("id", c.getString(c.getColumnIndexOrThrow("id")))
                put("category", c.getString(c.getColumnIndexOrThrow("category")))
                put("message", c.getString(c.getColumnIndexOrThrow("message")))
                put("reason", c.getString(c.getColumnIndexOrThrow("reason")))
                put("actionTaken", c.getString(c.getColumnIndexOrThrow("action_taken")))
                put("createdAt", c.getLong(c.getColumnIndexOrThrow("created_at")))
            })
        }
        return arr
    }

    private fun upsertNudge(entry: JSONObject) {
        val cv = ContentValues().apply {
            put("id", entry.getString("id"))
            put("category", entry.optString("category", "general"))
            put("message", entry.optString("message", ""))
            put("reason", entry.optString("reason", ""))
            put("action_taken", entry.optString("actionTaken", ""))
            put("created_at", entry.optLong("createdAt", System.currentTimeMillis()))
        }
        writableDatabase.insertWithOnConflict("nudge_history", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
    }

    // ---- Settings ----
    fun getSetting(key: String, defaultValue: String = ""): String {
        readableDatabase.query("settings", arrayOf("value"), "key = ?", arrayOf(key), null, null, null).use { c ->
            return if (c.moveToFirst()) c.getString(0) else defaultValue
        }
    }

    fun setSetting(key: String, value: String) {
        val cv = ContentValues().apply {
            put("key", key)
            put("value", value)
        }
        writableDatabase.insertWithOnConflict("settings", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
    }

    fun allSettingsJson(): JSONObject {
        val obj = JSONObject()
        readableDatabase.query("settings", null, null, null, null, null, null).use { c ->
            while (c.moveToNext()) {
                obj.put(c.getString(0), c.getString(1))
            }
        }
        return obj
    }

    // ---- Nudges ----
    fun logNudge(id: String, category: String, message: String, reason: String) {
        val cv = ContentValues().apply {
            put("id", id)
            put("category", category)
            put("message", message)
            put("reason", reason)
            put("action_taken", "")
            put("created_at", System.currentTimeMillis())
        }
        writableDatabase.insertWithOnConflict("nudge_history", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
    }

    // ---- Backup Export / Import ----
    fun exportForBackup(): JSONObject = JSONObject().apply {
        put("schemaVersion", 1)
        put("memories", listMemories(includePrivate = true))
        put("sessions", listSessions())
        put("messages", listAllMessages())
        put("alarms", listAlarms())
        put("activityLog", listActivity(Int.MAX_VALUE))
        put("nudgeHistory", listNudgeHistory())
        put("settings", allSettingsJson())
    }

    fun validateBackupJson(obj: JSONObject): List<String> {
        val errors = mutableListOf<String>()
        if (obj.optInt("schemaVersion", 0) < 1) {
            errors.add("Missing or invalid schemaVersion")
        }
        if (obj.has("memories") && obj.optJSONArray("memories") == null) errors.add("memories must be a JSON array")
        if (obj.has("sessions") && obj.optJSONArray("sessions") == null) errors.add("sessions must be a JSON array")
        if (obj.has("messages") && obj.optJSONArray("messages") == null) errors.add("messages must be a JSON array")
        if (obj.has("alarms") && obj.optJSONArray("alarms") == null) errors.add("alarms must be a JSON array")
        if (obj.has("activityLog") && obj.optJSONArray("activityLog") == null) errors.add("activityLog must be a JSON array")
        if (obj.has("nudgeHistory") && obj.optJSONArray("nudgeHistory") == null) errors.add("nudgeHistory must be a JSON array")
        if (obj.has("settings") && obj.optJSONObject("settings") == null) errors.add("settings must be a JSON object")
        val mems = obj.optJSONArray("memories")
        if (mems != null) {
            for (i in 0 until mems.length()) {
                val m = mems.optJSONObject(i)
                if (m == null || m.optString("id").isBlank() || m.optString("content").isBlank()) {
                    errors.add("Invalid memory entry at index $i")
                    break
                }
            }
        }
        return errors
    }

    /**
     * Transactional restore of Rumi 2.0 state.
     * - Validates payload before touching the database.
     * - Full restore replaces all persisted Rumi 2.0 tables, including private memories,
     *   messages, activity, nudges, alarms, and settings.
     * - `replaceMode = false` (Merge): upserts backup records while retaining existing records.
     */
    fun importFromBackup(obj: JSONObject, replaceMode: Boolean = false): Int {
        val errors = validateBackupJson(obj)
        if (errors.isNotEmpty()) {
            throw IllegalArgumentException("Invalid Rumi 2.0 backup: ${errors.joinToString("; ")}")
        }
        val db = writableDatabase
        var count = 0
        db.beginTransaction()
        try {
            if (replaceMode) {
                db.delete("memories", null, null)
                db.delete("sessions", null, null)
                db.delete("messages", null, null)
                db.delete("alarms", null, null)
                db.delete("activity_log", null, null)
                db.delete("nudge_history", null, null)
                db.delete("settings", null, null)
            }
            val mems = obj.optJSONArray("memories") ?: JSONArray()
            for (i in 0 until mems.length()) {
                val m = mems.optJSONObject(i) ?: continue
                // Private memories are included in the encrypted archive.
                upsertMemory(m)
                count++
            }
            val sess = obj.optJSONArray("sessions") ?: JSONArray()
            for (i in 0 until sess.length()) {
                sess.optJSONObject(i)?.let { upsertSession(it); count++ }
            }
            val messages = obj.optJSONArray("messages") ?: JSONArray()
            for (i in 0 until messages.length()) messages.optJSONObject(i)?.let { saveMessage(it); count++ }
            val alarms = obj.optJSONArray("alarms") ?: JSONArray()
            for (i in 0 until alarms.length()) alarms.optJSONObject(i)?.let { upsertAlarm(it); count++ }
            val activity = obj.optJSONArray("activityLog") ?: JSONArray()
            for (i in 0 until activity.length()) activity.optJSONObject(i)?.let { logActivity(it); count++ }
            val nudges = obj.optJSONArray("nudgeHistory") ?: JSONArray()
            for (i in 0 until nudges.length()) nudges.optJSONObject(i)?.let { upsertNudge(it); count++ }
            val settings = obj.optJSONObject("settings") ?: JSONObject()
            val keys = settings.keys()
            while (keys.hasNext()) {
                val k = keys.next()
                setSetting(k, settings.optString(k, ""))
                count++
            }
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
        return count
    }
}
