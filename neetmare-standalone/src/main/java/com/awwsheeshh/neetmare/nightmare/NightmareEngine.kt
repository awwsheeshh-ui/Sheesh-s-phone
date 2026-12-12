package com.awwsheeshh.neetmare.nightmare

import org.json.JSONObject

/**
 * The access decision. Times are wall-clock epoch millis stored on disk, never a
 * countdown held in memory: an unlock keeps running while the app is in the
 * background, the screen is off or the process is killed, and it still expires
 * correctly after a reboot.
 *
 * This standalone engine only evaluates its own protected-app list and access
 * records; it is isolated from the in-phone NEETMARE and Re-Focus stores.
 */
object NightmareEngine {

    data class Decision(
        val gate: Boolean,
        val reason: String,
        val until: Long = 0L,
        val cooldownUntil: Long = 0L
    )

    fun unlockedUntil(kv: NightmareKv, pkg: String, now: Long): Long {
        val until = NightmareStore.access(kv).optJSONObject("grants")?.optLong(pkg, 0L) ?: 0L
        return if (until > now) until else 0L
    }

    fun cooldownUntil(kv: NightmareKv, pkg: String, now: Long): Long {
        val until = NightmareStore.access(kv).optJSONObject("cooldowns")?.optLong(pkg, 0L) ?: 0L
        return if (until > now) until else 0L
    }

    /** Should this package be intercepted right now, and why? */
    fun decide(kv: NightmareKv, pkg: String, now: Long): Decision {
        val settings = NightmareStore.settings(kv)
        if (!settings.optBoolean("enabled", false)) return Decision(false, "disabled")
        if (!NightmareStore.isProtected(kv, pkg)) return Decision(false, "unprotected")
        unlockedUntil(kv, pkg, now).let { if (it > 0) return Decision(false, "granted", until = it) }
        cooldownUntil(kv, pkg, now).let { if (it > 0) return Decision(true, "cooldown", cooldownUntil = it) }
        return Decision(true, "question")
    }

    /** Grants access to one package only, for the chosen number of minutes. */
    fun grant(kv: NightmareKv, pkg: String, minutes: Int, now: Long): Long {
        val access = NightmareStore.access(kv)
        val grants = access.optJSONObject("grants") ?: JSONObject()
        val until = now + minutes.coerceIn(1, 240) * 60_000L
        grants.put(pkg, until)
        access.put("grants", grants)
        NightmareStore.saveAccess(kv, access)
        return until
    }

    fun startCooldown(kv: NightmareKv, pkg: String, minutes: Int, now: Long): Long {
        val access = NightmareStore.access(kv)
        val cooldowns = access.optJSONObject("cooldowns") ?: JSONObject()
        val until = now + minutes.coerceIn(1, 180) * 60_000L
        cooldowns.put(pkg, until)
        access.put("cooldowns", cooldowns)
        NightmareStore.saveAccess(kv, access)
        return until
    }

    fun revokeAll(kv: NightmareKv) {
        NightmareStore.saveAccess(kv, JSONObject().put("version", NightmareStore.ACCESS_VERSION).put("grants", JSONObject()).put("cooldowns", JSONObject()))
    }

    /** Drops expired grants and cooldowns so the store cannot grow forever. */
    fun purge(kv: NightmareKv, now: Long) {
        val access = NightmareStore.access(kv)
        val grants = access.optJSONObject("grants") ?: JSONObject()
        val cooldowns = access.optJSONObject("cooldowns") ?: JSONObject()
        fun fresh(src: JSONObject): JSONObject {
            val out = JSONObject()
            src.keys().forEach { key -> if (src.optLong(key, 0L) > now) out.put(key, src.optLong(key, 0L)) }
            return out
        }
        access.put("grants", fresh(grants))
        access.put("cooldowns", fresh(cooldowns))
        NightmareStore.saveAccess(kv, access)
    }

    fun log(kv: NightmareKv, pkg: String, label: String, result: String, at: Long, minutes: Int = 0, questionId: String = "") {
        NightmareStore.record(kv, JSONObject()
            .put("pkg", pkg)
            .put("label", label)
            .put("result", result)
            .put("at", at)
            .put("minutes", minutes)
            .put("questionId", questionId))
        val outcome = when (result) {
            "wrong" -> "incorrect"
            "gave-up" -> "gave-up"
            "correct" -> "correct"
            else -> ""
        }
        if (outcome.isNotEmpty()) NightmareStore.recordOutcome(kv, questionId, outcome, at)
    }
}
