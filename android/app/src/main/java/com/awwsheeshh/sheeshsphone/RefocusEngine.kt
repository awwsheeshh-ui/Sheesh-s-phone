package com.awwsheeshh.sheeshsphone

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import org.json.JSONArray
import org.json.JSONObject
import java.util.Calendar

/** What should be shown when something is blocked. */
data class RefocusDecision(
    val pkg: String,
    /** session | schedule | limit | home */
    val kind: String,
    val title: String,
    val strict: Boolean,
    val untilMs: Long,
    val emergencyLeft: Int = 0
)

/** Union of everything that is currently blocking apps (session + schedules). */
data class RefocusRules(
    val blocked: Set<String>,
    val strict: Boolean,
    val blockHome: Boolean,
    val blockNotifications: Boolean,
    val youtubeStudy: Boolean,
    val untilMs: Long,
    val kind: String,
    val title: String
)

data class RefocusFlags(
    val youtubeShorts: Boolean,
    val instagramReels: Boolean,
    val ytFirst: Boolean,
    val igFirst: Boolean,
    val sites: List<String>,
    /** Block adult keywords in browser URLs (only while a session/schedule is active). */
    val adult: Boolean,
    /** Study Mode: when non-null, browsers may only open these sites. */
    val studySites: List<String>?,
    /** Strict protections: block blocked apps in split-screen / floating windows. */
    val windowGuard: Boolean
)

/**
 * Pure-ish decision engine. The web UI (refocus.js) writes one JSON config via
 * RefocusPlugin.setConfig(); the accessibility service and notification hook only
 * ever read it. Times are epoch milliseconds, weekdays are 1=Mon..7=Sun and
 * schedule from/to are minutes after midnight.
 */
object RefocusEngine {
    const val YOUTUBE = "com.google.android.youtube"
    const val INSTAGRAM = "com.instagram.android"
    val BROWSERS = setOf(
        "com.android.chrome", "com.brave.browser", "com.microsoft.emmx", "com.vivaldi.browser", "com.opera.browser",
        "com.sec.android.app.sbrowser", "org.mozilla.firefox", "com.duckduckgo.mobile.android"
    )
    private const val PREFS = "refocus_native"
    private const val KEY_CONFIG = "config"
    private const val PASS_MS = 5 * 60_000L

    @Volatile private var cached: JSONObject? = null
    @Volatile private var usageCache: Map<String, Long> = emptyMap()
    @Volatile private var usageCacheAt = 0L
    @Volatile private var homePackages: Set<String>? = null

    private fun prefs(ctx: Context) =
        ctx.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun saveConfig(ctx: Context, json: String) {
        prefs(ctx).edit().putString(KEY_CONFIG, json).apply()
        cached = try { JSONObject(json) } catch (_: Exception) { null }
        usageCacheAt = 0L
    }

    fun config(ctx: Context): JSONObject {
        cached?.let { return it }
        val parsed = try {
            JSONObject(prefs(ctx).getString(KEY_CONFIG, null) ?: "{}")
        } catch (_: Exception) {
            JSONObject()
        }
        cached = parsed
        return parsed
    }

    private fun strings(arr: JSONArray?): Set<String> {
        if (arr == null) return emptySet()
        val out = HashSet<String>()
        for (i in 0 until arr.length()) arr.optString(i).takeIf { it.isNotEmpty() }?.let { out.add(it) }
        return out
    }

    // ---- active rules ---------------------------------------------------------

    private fun sessionRules(cfg: JSONObject, now: Long): RefocusRules? {
        val s = cfg.optJSONObject("session") ?: return null
        if (!s.optBoolean("active", false)) return null
        if (now < s.optLong("startedAt", 0L)) return null
        val endsAt = s.optLong("endsAt", 0L)
        if (endsAt in 1..now) return null
        if (now < s.optLong("breakUntil", 0L)) return null
        var until = endsAt
        val phases = s.optJSONArray("phases")
        if (phases != null && phases.length() > 0) {
            var inFocus = false
            for (i in 0 until phases.length()) {
                val p = phases.optJSONObject(i) ?: continue
                if (p.optBoolean("focus", true) && now >= p.optLong("s") && now < p.optLong("e")) {
                    inFocus = true
                    until = p.optLong("e")
                    break
                }
            }
            if (!inFocus) return null
        }
        return RefocusRules(
            blocked = strings(s.optJSONArray("blocked")),
            strict = s.optBoolean("strict", false),
            blockHome = s.optBoolean("blockHome", false),
            blockNotifications = s.optBoolean("blockNotifications", false),
            youtubeStudy = s.optBoolean("youtubeStudy", false),
            untilMs = until,
            kind = "session",
            title = "Focus session"
        )
    }

    /** Minutes after midnight and ISO weekday (1=Mon..7=Sun) for [ts]. */
    private fun minuteOfDay(ts: Long): Int {
        val c = Calendar.getInstance(); c.timeInMillis = ts
        return c.get(Calendar.HOUR_OF_DAY) * 60 + c.get(Calendar.MINUTE)
    }

    private fun isoDay(ts: Long): Int {
        val c = Calendar.getInstance(); c.timeInMillis = ts
        return ((c.get(Calendar.DAY_OF_WEEK) + 5) % 7) + 1
    }

    /** Returns the ms timestamp when an active schedule window ends, or 0 if not active. */
    fun scheduleWindowEnd(sch: JSONObject, now: Long): Long {
        if (!sch.optBoolean("enabled", false)) return 0L
        if (now < sch.optLong("pausedUntil", 0L)) return 0L
        if (now < sch.optLong("breakUntil", 0L)) return 0L
        val daysArr = sch.optJSONArray("days")
        val days = HashSet<Int>()
        if (daysArr != null) for (i in 0 until daysArr.length()) days.add(daysArr.optInt(i))
        val from = sch.optInt("from", 0)
        val to = sch.optInt("to", 0)
        if (from == to) return 0L
        val mod = minuteOfDay(now)
        val today = isoDay(now)
        val yesterday = if (today == 1) 7 else today - 1
        val crosses = from > to
        val active: Boolean
        val remainingMin: Int
        if (!crosses) {
            active = today in days && mod >= from && mod < to
            remainingMin = to - mod
        } else if (mod >= from) {
            active = today in days
            remainingMin = (24 * 60 - mod) + to
        } else {
            active = mod < to && yesterday in days
            remainingMin = to - mod
        }
        return if (active) now + remainingMin * 60_000L else 0L
    }

    private fun scheduleRules(cfg: JSONObject, now: Long): List<RefocusRules> {
        val arr = cfg.optJSONArray("schedules") ?: return emptyList()
        val out = ArrayList<RefocusRules>()
        for (i in 0 until arr.length()) {
            val sch = arr.optJSONObject(i) ?: continue
            val end = scheduleWindowEnd(sch, now)
            if (end == 0L) continue
            out.add(
                RefocusRules(
                    blocked = strings(sch.optJSONArray("blocked")),
                    strict = sch.optBoolean("strict", false),
                    blockHome = sch.optBoolean("blockHome", false),
                    blockNotifications = sch.optBoolean("blockNotifications", false),
                    youtubeStudy = sch.optBoolean("youtubeStudy", false),
                    untilMs = end,
                    kind = "schedule",
                    title = sch.optString("name", "Focus schedule")
                )
            )
        }
        return out
    }

    fun activeRules(ctx: Context, now: Long = System.currentTimeMillis()): RefocusRules? {
        val cfg = config(ctx)
        val all = ArrayList<RefocusRules>()
        sessionRules(cfg, now)?.let { all.add(it) }
        all.addAll(scheduleRules(cfg, now))
        if (all.isEmpty()) return null
        val first = all.first()
        val blocked = HashSet<String>()
        all.forEach { blocked.addAll(it.blocked) }
        val study = all.any { it.youtubeStudy }
        // YouTube Study Mode keeps YouTube usable (Shorts get blocked separately).
        if (study) blocked.remove(YOUTUBE)
        // "Browser apps" toggle in the app picker: block all browsers (Study Mode keeps them usable).
        val web = cfg.optJSONObject("web")
        if (web != null && web.optBoolean("browsers", false) && !web.optBoolean("study", false)) blocked.addAll(BROWSERS)
        return RefocusRules(
            blocked = blocked,
            strict = all.any { it.strict },
            blockHome = all.any { it.blockHome },
            blockNotifications = all.any { it.blockNotifications },
            youtubeStudy = study,
            untilMs = all.maxOf { it.untilMs },
            kind = first.kind,
            title = first.title
        )
    }

    // ---- limits & emergency passes -------------------------------------------

    private fun dayCode(now: Long): String {
        val c = Calendar.getInstance(); c.timeInMillis = now
        return "${c.get(Calendar.YEAR)}${c.get(Calendar.DAY_OF_YEAR)}"
    }

    private fun limitFor(cfg: JSONObject, pkg: String): JSONObject? {
        val arr = cfg.optJSONArray("limits") ?: return null
        for (i in 0 until arr.length()) {
            val o = arr.optJSONObject(i) ?: continue
            if (o.optString("pkg") == pkg) return o
        }
        return null
    }

    private fun usedToday(ctx: Context, pkg: String, now: Long): Long {
        if (now - usageCacheAt > 15_000L) {
            usageCache = try { RefocusUsage.todayByPackage(ctx, now) } catch (_: Exception) { emptyMap() }
            usageCacheAt = now
        }
        return usageCache[pkg] ?: 0L
    }

    fun emergencyLeft(ctx: Context, pkg: String, now: Long = System.currentTimeMillis()): Int {
        val limit = limitFor(config(ctx), pkg) ?: return 0
        val total = limit.optInt("emergency", 0)
        val used = prefs(ctx).getInt("emerg_${dayCode(now)}_$pkg", 0)
        return (total - used).coerceAtLeast(0)
    }

    /** Spends one emergency use (if any are left) and opens a 5 minute pass. */
    fun useEmergency(ctx: Context, pkg: String, now: Long = System.currentTimeMillis()): Boolean {
        if (emergencyLeft(ctx, pkg, now) <= 0) return false
        val key = "emerg_${dayCode(now)}_$pkg"
        prefs(ctx).edit().putInt(key, prefs(ctx).getInt(key, 0) + 1).apply()
        grantPass(ctx, pkg, now)
        return true
    }

    fun grantPass(ctx: Context, pkg: String, now: Long = System.currentTimeMillis()) {
        prefs(ctx).edit().putLong("pass_$pkg", now + PASS_MS).apply()
    }

    private fun hasPass(ctx: Context, pkg: String, now: Long): Boolean =
        prefs(ctx).getLong("pass_$pkg", 0L) > now

    // ---- decisions ------------------------------------------------------------

    private fun launcherPackages(ctx: Context): Set<String> {
        homePackages?.let { return it }
        val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
        val found = try {
            ctx.packageManager.queryIntentActivities(intent, PackageManager.MATCH_DEFAULT_ONLY)
                .mapNotNull { it.activityInfo?.packageName }
                .filter { it != ctx.packageName }
                .toSet()
        } catch (_: Exception) {
            emptySet()
        }
        homePackages = found
        return found
    }

    fun evaluate(ctx: Context, pkg: String, now: Long = System.currentTimeMillis()): RefocusDecision? {
        if (pkg == ctx.packageName || pkg == "com.android.systemui") return null
        val rules = activeRules(ctx, now)
        if (rules != null) {
            if (pkg in rules.blocked) {
                return RefocusDecision(pkg, rules.kind, rules.title, rules.strict, rules.untilMs)
            }
            if (rules.blockHome && pkg in launcherPackages(ctx)) {
                return RefocusDecision(pkg, "home", rules.title, rules.strict, rules.untilMs)
            }
        }
        val limit = limitFor(config(ctx), pkg)
        if (limit != null && !hasPass(ctx, pkg, now)) {
            val cap = limit.optLong("limitMs", 0L)
            if (cap > 0 && usedToday(ctx, pkg, now) >= cap) {
                return RefocusDecision(
                    pkg, "limit", "Daily limit reached", limit.optBoolean("strict", false), 0L,
                    emergencyLeft(ctx, pkg, now)
                )
            }
        }
        return null
    }

    fun shouldBlockNotification(ctx: Context, pkg: String): Boolean {
        if (pkg == ctx.packageName) return false
        val rules = activeRules(ctx) ?: return false
        return rules.blockNotifications && pkg in rules.blocked
    }

    fun flags(ctx: Context): RefocusFlags {
        val cfg = config(ctx)
        val shorts = cfg.optJSONObject("shorts")
        val web = cfg.optJSONObject("web")
        val protect = cfg.optJSONObject("protect")
        val rules = activeRules(ctx)
        val study = rules?.youtubeStudy == true
        fun list(arr: JSONArray?): List<String> {
            val out = ArrayList<String>()
            if (arr != null) for (i in 0 until arr.length()) {
                val v = arr.optString(i).trim().lowercase()
                if (v.isNotEmpty()) out.add(v)
            }
            return out
        }
        return RefocusFlags(
            youtubeShorts = (shorts?.optBoolean("youtube", false) == true) || study,
            instagramReels = shorts?.optBoolean("instagram", false) == true,
            ytFirst = shorts?.optBoolean("ytFirst", true) != false,
            igFirst = shorts?.optBoolean("igFirst", true) != false,
            sites = list(cfg.optJSONArray("sites")),
            adult = rules != null && web?.optBoolean("adult", false) == true,
            studySites = if (rules != null && web?.optBoolean("study", false) == true) list(web?.optJSONArray("allowed")) else null,
            windowGuard = rules != null && (protect?.optBoolean("split", false) == true || protect?.optBoolean("floating", false) == true)
        )
    }

    /** One-shot (per day) alarm reminder when an alarm-enabled schedule has just started. */
    fun dueReminder(ctx: Context, now: Long = System.currentTimeMillis()): Pair<String, Int>? {
        val arr = config(ctx).optJSONArray("schedules") ?: return null
        for (i in 0 until arr.length()) {
            val sch = arr.optJSONObject(i) ?: continue
            val alarm = sch.optJSONObject("alarm") ?: continue
            if (!alarm.optBoolean("on", false)) continue
            if (scheduleWindowEnd(sch, now) == 0L) continue
            val sinceStart = (minuteOfDay(now) - sch.optInt("from", 0) + 1440) % 1440
            if (sinceStart > 10) continue
            val key = "remind_${sch.optString("id")}_${dayCode(now)}"
            if (prefs(ctx).getBoolean(key, false)) continue
            prefs(ctx).edit().putBoolean(key, true).apply()
            return Pair(sch.optString("name", "Focus schedule"), alarm.optInt("poster", 0))
        }
        return null
    }

    /** Minutes left (<= 5) before a daily limit is hit; returns each warning once per day. */
    fun limitWarning(ctx: Context, pkg: String, now: Long = System.currentTimeMillis()): Int? {
        val limit = limitFor(config(ctx), pkg) ?: return null
        if (!limit.optBoolean("remind", true)) return null
        val cap = limit.optLong("limitMs", 0L)
        if (cap <= 0L) return null
        val left = cap - usedToday(ctx, pkg, now)
        if (left <= 0L || left > 5 * 60_000L) return null
        val key = "warn_${dayCode(now)}_$pkg"
        if (prefs(ctx).getBoolean(key, false)) return null
        prefs(ctx).edit().putBoolean(key, true).apply()
        return ((left + 59_999L) / 60_000L).toInt()
    }
}
