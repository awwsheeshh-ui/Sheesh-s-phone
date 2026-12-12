package com.awwsheeshh.neetmare.nightmare

import org.json.JSONArray
import org.json.JSONObject
import java.security.MessageDigest
import java.security.SecureRandom

/**
 * Tiny key/value seam so the store runs on SharedPreferences on the phone and on
 * a map in unit tests (no Robolectric needed).
 */
interface NightmareKv {
    fun get(key: String): String?
    fun put(key: String, value: String)
}

/**
 * Everything Nightmare keeps: settings, question packs, per-app access, the
 * seen-question ring and the access history. One JSON blob per area, so a write
 * is atomic and a crash mid-write leaves the previous copy intact.
 */
object NightmareStore {

    const val KEY_SETTINGS = "nightmare.settings"
    const val KEY_PACKS = "nightmare.packs"
    const val KEY_ACCESS = "nightmare.access"
    const val KEY_HISTORY = "nightmare.history"
    const val KEY_SEEN = "nightmare.seen"
    const val KEY_STATS = "nightmare.stats"
    const val KEY_PASSCODE_SALT = "nightmare.passcode.salt"
    const val KEY_PASSCODE_HASH = "nightmare.passcode.hash"

    const val SETTINGS_VERSION = 1
    const val ACCESS_VERSION = 1

    val DEFAULT_DURATIONS = listOf(5, 10, 15, 30)
    private const val MAX_HISTORY = 400
    private const val MAX_SEEN = 300
    private const val MAX_RETRY_IDS = 400

    fun hasPasscode(kv: NightmareKv): Boolean = !kv.get(KEY_PASSCODE_HASH).isNullOrBlank()

    private fun digest(salt: String, passcode: String): String = MessageDigest.getInstance("SHA-256")
        .digest((salt + ":" + passcode).toByteArray(Charsets.UTF_8))
        .joinToString("") { "%02x".format(it) }

    fun setPasscode(kv: NightmareKv, passcode: String): Boolean {
        if (!passcode.matches(Regex("\\d{4,12}"))) return false
        val saltBytes = ByteArray(16).also { SecureRandom().nextBytes(it) }
        val salt = saltBytes.joinToString("") { "%02x".format(it) }
        kv.put(KEY_PASSCODE_SALT, salt)
        kv.put(KEY_PASSCODE_HASH, digest(salt, passcode))
        return true
    }

    fun verifyPasscode(kv: NightmareKv, passcode: String): Boolean {
        val salt = kv.get(KEY_PASSCODE_SALT) ?: return false
        val expected = kv.get(KEY_PASSCODE_HASH) ?: return false
        return MessageDigest.isEqual(expected.toByteArray(), digest(salt, passcode).toByteArray())
    }

    private fun read(kv: NightmareKv, key: String): JSONObject? = try {
        kv.get(key)?.let { JSONObject(it) }
    } catch (_: Exception) {
        null
    }

    /* ------------------------------------------------------------ settings --- */

    fun settings(kv: NightmareKv): JSONObject {
        val raw = read(kv, KEY_SETTINGS)
        val durations = mutableListOf<Int>()
        raw?.optJSONArray("durations")?.let { arr ->
            for (i in 0 until arr.length()) {
                val m = arr.optInt(i, 0)
                if (m in 1..240 && !durations.contains(m)) durations.add(m)
            }
        }
        if (durations.isEmpty()) durations.addAll(DEFAULT_DURATIONS)
        val apps = mutableListOf<String>()
        raw?.optJSONArray("protectedApps")?.let { arr ->
            for (i in 0 until arr.length()) {
                val pkg = arr.optString(i, "").trim()
                if (pkg.isNotEmpty() && !apps.contains(pkg)) apps.add(pkg)
            }
        }
        return JSONObject()
            .put("version", SETTINGS_VERSION)
            .put("enabled", raw?.optBoolean("enabled", false) ?: false)
            .put("protectedApps", JSONArray(apps))
            .put("durations", JSONArray(durations.sorted()))
            .put("customDuration", raw?.optBoolean("customDuration", true) ?: true)
            .put("cooldownMinutes", (raw?.optInt("cooldownMinutes", 10) ?: 10).coerceIn(1, 180))
            .put("autoUpdatePacks", raw?.optBoolean("autoUpdatePacks", true) ?: true)
    }

    fun saveSettings(kv: NightmareKv, incoming: JSONObject): JSONObject {
        kv.put(KEY_SETTINGS, incoming.toString())
        return settings(kv)
    }

    fun isProtected(kv: NightmareKv, pkg: String): Boolean {
        val arr = settings(kv).optJSONArray("protectedApps") ?: return false
        for (i in 0 until arr.length()) if (arr.optString(i) == pkg) return true
        return false
    }

    /* --------------------------------------------------------------- packs --- */

    fun packs(kv: NightmareKv): MutableList<JSONObject> {
        val out = mutableListOf<JSONObject>()
        val arr = try { kv.get(KEY_PACKS)?.let { JSONArray(it) } } catch (_: Exception) { null } ?: return out
        for (i in 0 until arr.length()) arr.optJSONObject(i)?.let { out.add(it) }
        return out
    }

    private fun savePacks(kv: NightmareKv, packs: List<JSONObject>) {
        kv.put(KEY_PACKS, JSONArray().apply { packs.forEach { put(it) } }.toString())
    }

    fun activeQuestions(kv: NightmareKv): List<JSONObject> = NightmareBank.activeQuestions(packs(kv))

    /**
     * Validates and installs one pack. A rejected pack writes nothing, and an
     * older or manually-imported copy is never replaced by a download.
     */
    fun importPack(kv: NightmareKv, rawJson: String, source: String, now: Long): JSONObject {
        val raw = try { JSONObject(rawJson) } catch (_: Exception) { null }
        val check = NightmareBank.validate(raw)
        if (!check.ok || check.pack == null) {
            return JSONObject()
                .put("ok", false)
                .put("errors", JSONArray(check.errors))
                .put("warnings", JSONArray(check.warnings))
        }
        val pack = check.pack
        val current = packs(kv)
        val index = current.indexOfFirst { it.optString("pack_id") == pack.optString("pack_id") }
        if (index >= 0) {
            val existing = current[index]
            val existingSource = existing.optString("source", "manual")
            if (source == "shytstore" && existingSource == "manual") {
                return JSONObject().put("ok", false)
                    .put("errors", JSONArray(listOf("That pack was imported by hand, so Shytstore will not replace it.")))
            }
            if (pack.optInt("version", 0) < existing.optInt("version", 0)) {
                return JSONObject().put("ok", false)
                    .put("errors", JSONArray(listOf("A newer version is already installed.")))
            }
            pack.put("enabled", existing.optBoolean("enabled", true))
            pack.put("installedAt", existing.optLong("installedAt", now))
            current[index] = pack.put("source", source)
        } else {
            current.add(pack.put("enabled", true).put("installedAt", now).put("source", source))
        }
        savePacks(kv, current)
        return JSONObject()
            .put("ok", true)
            .put("pack", pack)
            .put("warnings", JSONArray(check.warnings))
    }

    fun removePack(kv: NightmareKv, packId: String): Boolean {
        val current = packs(kv)
        val kept = current.filter { it.optString("pack_id") != packId }
        if (kept.size == current.size) return false
        savePacks(kv, kept)
        return true
    }

    fun setPackEnabled(kv: NightmareKv, packId: String, enabled: Boolean): Boolean {
        val current = packs(kv)
        var changed = false
        current.forEach { if (it.optString("pack_id") == packId) { it.put("enabled", enabled); changed = true } }
        if (changed) savePacks(kv, current)
        return changed
    }

    /* -------------------------------------------------------------- access --- */

    fun access(kv: NightmareKv): JSONObject {
        val raw = read(kv, KEY_ACCESS)
        return JSONObject()
            .put("version", ACCESS_VERSION)
            .put("grants", raw?.optJSONObject("grants") ?: JSONObject())
            .put("cooldowns", raw?.optJSONObject("cooldowns") ?: JSONObject())
    }

    fun saveAccess(kv: NightmareKv, access: JSONObject) {
        kv.put(KEY_ACCESS, access.toString())
    }

    /* ------------------------------------------------------------- history --- */

    fun history(kv: NightmareKv): JSONArray {
        val raw = try { kv.get(KEY_HISTORY)?.let { JSONArray(it) } } catch (_: Exception) { null }
        return raw ?: JSONArray()
    }

    fun record(kv: NightmareKv, entry: JSONObject) {
        val list = history(kv)
        val out = JSONArray()
        out.put(entry)
        for (i in 0 until list.length()) {
            if (out.length() >= MAX_HISTORY) break
            out.put(list.opt(i))
        }
        kv.put(KEY_HISTORY, out.toString())
    }

    /** Compact counters used by the home screen and retry list. */
    fun stats(kv: NightmareKv): JSONObject = read(kv, KEY_STATS) ?: JSONObject()
        .put("version", 1)
        .put("days", JSONObject())
        .put("questions", JSONObject())

    fun recordOutcome(kv: NightmareKv, questionId: String, outcome: String, at: Long) {
        if (questionId.isBlank() || outcome !in setOf("correct", "incorrect", "gave-up")) return
        val root = stats(kv)
        val dayKey = java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.US).format(java.util.Date(at))
        val days = root.optJSONObject("days") ?: JSONObject()
        val day = days.optJSONObject(dayKey) ?: JSONObject().put("correct", 0).put("incorrect", 0).put("gave-up", 0)
        day.put(outcome, day.optInt(outcome, 0) + 1)
        days.put(dayKey, day)
        val questions = root.optJSONObject("questions") ?: JSONObject()
        val q = questions.optJSONObject(questionId) ?: JSONObject().put("correct", 0).put("incorrect", 0).put("gave-up", 0)
        q.put(outcome, q.optInt(outcome, 0) + 1).put("lastOutcome", outcome).put("lastAt", at)
        questions.put(questionId, q)
        val keys = questions.keys().asSequence().toList()
        if (keys.size > MAX_RETRY_IDS) {
            keys.sortedByDescending { questions.optJSONObject(it)?.optLong("lastAt", 0L) ?: 0L }
                .drop(MAX_RETRY_IDS).forEach { questions.remove(it) }
        }
        root.put("days", days).put("questions", questions)
        kv.put(KEY_STATS, root.toString())
    }

    fun todayStats(kv: NightmareKv, now: Long): JSONObject {
        val key = java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.US).format(java.util.Date(now))
        val day = stats(kv).optJSONObject("days")?.optJSONObject(key) ?: JSONObject()
        return JSONObject().put("date", key).put("correct", day.optInt("correct", 0))
            .put("incorrect", day.optInt("incorrect", 0)).put("gaveUp", day.optInt("gave-up", 0))
    }

    fun questionStats(kv: NightmareKv, questionId: String): JSONObject {
        val q = stats(kv).optJSONObject("questions")?.optJSONObject(questionId) ?: JSONObject()
        return JSONObject().put("correct", q.optInt("correct", 0))
            .put("incorrect", q.optInt("incorrect", 0)).put("gaveUp", q.optInt("gave-up", 0))
            .put("lastOutcome", q.optString("lastOutcome", "")).put("lastAt", q.optLong("lastAt", 0L))
    }

    fun retryQuestions(kv: NightmareKv): JSONArray {
        val root = stats(kv).optJSONObject("questions") ?: return JSONArray()
        val all = activeQuestions(kv).associateBy { it.optString("id") }
        val out = JSONArray()
        root.keys().asSequence().mapNotNull { id ->
            val stat = root.optJSONObject(id) ?: return@mapNotNull null
            if (stat.optString("lastOutcome") !in setOf("incorrect", "gave-up")) return@mapNotNull null
            all[id]?.let { JSONObject(it.toString()).put("stats", questionStats(kv, id)) }
        }.sortedByDescending { it.optJSONObject("stats")?.optLong("lastAt", 0L) ?: 0L }
            .forEach { out.put(it) }
        return out
    }

    /* -------------------------------------------------- seen question ring ---- */

    fun seen(kv: NightmareKv): Map<String, Long> {
        val raw = read(kv, KEY_SEEN) ?: return emptyMap()
        val out = mutableMapOf<String, Long>()
        raw.keys().forEach { k -> out[k] = raw.optLong(k, 0L) }
        return out
    }

    fun markSeen(kv: NightmareKv, questionId: String, now: Long) {
        val current = seen(kv).toMutableMap()
        current[questionId] = now
        val trimmed = current.entries.sortedByDescending { it.value }.take(MAX_SEEN)
        kv.put(KEY_SEEN, JSONObject().apply { trimmed.forEach { put(it.key, it.value) } }.toString())
    }

    /** Recent ids, newest first — used so the same question does not repeat. */
    fun recentlySeen(kv: NightmareKv, limit: Int = 40): Set<String> =
        seen(kv).entries.sortedByDescending { it.value }.take(limit).map { it.key }.toSet()
}
