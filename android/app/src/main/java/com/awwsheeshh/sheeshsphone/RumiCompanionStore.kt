package com.awwsheeshh.sheeshsphone

import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream

/**
 * Where each Rumi collection lives, and therefore what Android backs up.
 *
 * Android Auto Backup works on FILES and whole DATABASE FILES. It cannot exclude one table
 * inside `sheesh_phone.db`. So the boundary is drawn between two storage locations, not two tables:
 *
 *  - DB_BACKED   -> table `rumi_docs` inside `sheesh_phone.db`. Included in Auto Backup together with
 *                   the rest of the app database, and exported by the in-app backup module
 *                   `rumi_memory`. Holds ordinary, non-sensitive memories + consent settings.
 *  - DEVICE_ONLY -> JSON files under `noBackupFilesDir/rumi-private/`. Android never backs up
 *                   `noBackupFilesDir` (cloud or device transfer), and `rumi_ai_backup_rules.xml`
 *                   also lists the folder explicitly. Holds sensitive/private memories, the
 *                   review inbox, chat history, the outbox, the action ledger and nudge state.
 *
 * Nothing sensitive may be routed to DB_BACKED. The JS memory store already puts sensitive
 * items in the `private` collection; the router below is the second line of defence.
 */
object RumiCollections {
    val DB_BACKED: Set<String> = setOf("memories", "settings")
    val DEVICE_ONLY: Set<String> = setOf("private", "inbox", "chat", "chatmeta", "outbox", "actions", "policy", "policystate")
    /** Collections stored as one JSON object rather than an array of documents. */
    val OBJECT_COLLECTIONS: Set<String> = setOf("settings", "chatmeta", "policy", "policystate")
    const val MAX_JSON_CHARS = 1_500_000
    const val PRIVATE_DIR = "rumi-private"

    fun isAllowed(name: String): Boolean = name in DB_BACKED || name in DEVICE_ONLY
    fun isDeviceOnly(name: String): Boolean = name in DEVICE_ONLY

    /** Validates a payload for [name]. Returns the normalised JSON string or null if invalid. */
    fun normalise(name: String, json: String): String? {
        if (!isAllowed(name) || json.length > MAX_JSON_CHARS) return null
        return try {
            if (name in OBJECT_COLLECTIONS) JSONObject(json).toString() else {
                val arr = JSONArray(json)
                for (i in 0 until arr.length()) { if (arr.optJSONObject(i) == null) return null }
                arr.toString()
            }
        } catch (_: Exception) { null }
    }

    fun empty(name: String): String = if (name in OBJECT_COLLECTIONS) "{}" else "[]"

    /** Backup export contains ONLY ordinary memories and consent switches, never suppression text. */
    fun backupSafeSettings(settings: JSONObject): JSONObject {
        val out = JSONObject()
        out.put("implicitLearning", settings.optBoolean("implicitLearning", false))
        out.put("allowSensitiveInPrompt", false)
        settings.optJSONObject("categories")?.let { out.put("categories", it) }
        return out
    }
}

/** Atomic JSON file store for DEVICE_ONLY collections. Pure java.io so it is unit-testable on a JVM. */
class RumiPrivateFileStore(private val dir: File) {
    private fun file(name: String): File {
        require(name in RumiCollections.DEVICE_ONLY) { "not a device-only collection: $name" }
        return File(dir, "$name.json")
    }

    fun read(name: String): String {
        val f = file(name)
        if (!f.exists()) return RumiCollections.empty(name)
        return runCatching { f.readText(Charsets.UTF_8) }.getOrDefault(RumiCollections.empty(name))
            .ifBlank { RumiCollections.empty(name) }
    }

    /** Write to a temp file, fsync, then rename over the target: a crash leaves the old or new file, never half of one. */
    fun write(name: String, json: String): Boolean {
        val target = file(name)
        return try {
            if (!dir.exists() && !dir.mkdirs()) return false
            val tmp = File(dir, "$name.json.tmp")
            FileOutputStream(tmp).use { out -> out.write(json.toByteArray(Charsets.UTF_8)); out.flush(); out.fd.sync() }
            if (!tmp.renameTo(target)) { target.delete(); tmp.renameTo(target) } else true
        } catch (_: Exception) { false }
    }

    /** Overwrite then delete (best effort; flash wear levelling means this cannot be a forensic guarantee). */
    fun wipe(name: String) {
        val f = file(name)
        if (f.exists()) { runCatching { FileOutputStream(f).use { it.write(ByteArray(f.length().toInt().coerceAtMost(4_000_000))) } }; f.delete() }
    }

    fun wipeAll() { RumiCollections.DEVICE_ONLY.forEach { wipe(it) } }
    fun exists(name: String): Boolean = file(name).exists()
}

/** SQL for the backed-up document table. Kept as constants so a JVM test can execute the real statements. */
object RumiSchema {
    const val TABLE = "rumi_docs"
    const val CREATE_DOCS = """CREATE TABLE IF NOT EXISTS rumi_docs (
        collection TEXT NOT NULL,
        id TEXT NOT NULL,
        json TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (collection, id)
    )"""
    const val CREATE_INDEX = "CREATE INDEX IF NOT EXISTS idx_rumi_docs_updated ON rumi_docs (collection, updated_at)"
    const val DB_VERSION = 4

    /** Splits a collection payload into (id, json) rows. Object collections use the fixed id "_". */
    fun toRows(name: String, normalisedJson: String): List<Pair<String, String>> =
        if (name in RumiCollections.OBJECT_COLLECTIONS) listOf("_" to normalisedJson)
        else JSONArray(normalisedJson).let { arr -> (0 until arr.length()).mapNotNull { i -> arr.getJSONObject(i).let { o -> o.optString("id").takeIf { it.isNotBlank() }?.take(64)?.let { id -> id to o.toString() } } } }

    fun fromRows(name: String, rows: List<String>): String =
        if (name in RumiCollections.OBJECT_COLLECTIONS) rows.firstOrNull() ?: "{}"
        else JSONArray().also { a -> rows.forEach { r -> runCatching { a.put(JSONObject(r)) } } }.toString()

    /** Merge for restore: same id => newer updatedAt wins; private memories are never accepted. */
    fun mergeMemories(existing: JSONArray, incoming: JSONArray): JSONArray {
        val byId = LinkedHashMap<String, JSONObject>()
        for (i in 0 until existing.length()) existing.optJSONObject(i)?.let { byId[it.optString("id")] = it }
        for (i in 0 until incoming.length()) {
            val m = incoming.optJSONObject(i) ?: continue
            val id = m.optString("id").takeIf { it.isNotBlank() } ?: continue
            if (m.optBoolean("private", false) || m.optBoolean("sensitive", false)) continue
            if (m.optString("text").isBlank()) continue
            val old = byId[id]
            if (old == null || m.optLong("updatedAt") > old.optLong("updatedAt")) byId[id] = m
        }
        return JSONArray().also { a -> byId.values.take(500).forEach { a.put(it) } }
    }
}
