package com.awwsheeshh.sheeshsphone.nightmare

import org.json.JSONArray
import org.json.JSONObject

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

    const val SETTINGS_VERSION = 1
    const val ACCESS_VERSION = 1

    val DEFAULT_DURATIONS = listOf(5, 10, 15, 30)
    private const val MAX_HISTORY = 400
    private const val MAX_SEEN = 300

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
