package com.awwsheeshh.sheeshsphone

import android.content.Context
import androidx.work.Data
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import org.json.JSONArray
import org.json.JSONObject
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZonedDateTime
import java.util.concurrent.TimeUnit

/** Durable, account-scoped daily-report snapshots, due work, and Journal handoff ledger. */
internal object RumiDailyReportScheduler {
    private const val PREFS = "rumi_daily_reports_v1"
    private const val PREFIX = "account:"
    private const val INPUT_ACCOUNT = "report_account_hash"
    private const val INPUT_DATE = "report_local_date"
    private const val WORK_TAG = "rumi_daily_reports"
    private val lock = Any()

    fun accountHash(accountId: String): String = RumiReminderScheduler.stableHash(accountId)

    fun stableReportId(accountId: String, localDate: String): String =
        "rumi-report:${accountHash(accountId)}:$localDate"

    fun reportWorkName(accountHash: String, localDate: String): String =
        "rumi.report.$accountHash.$localDate"

    fun alreadyPrepared(status: String?): Boolean = status == "ready" || status == "saved"
    fun canRetryJournalHandoff(status: String?): Boolean = status == "ready"

    fun nextLocalAt(localDate: String, localTime: String, zoneId: String): Long? = runCatching {
        ZonedDateTime.of(LocalDate.parse(localDate), LocalTime.parse(localTime), ZoneId.of(zoneId))
            .toInstant().toEpochMilli()
    }.getOrNull()

    fun shouldProcess(
        enabled: Boolean,
        paused: Boolean,
        dueAt: Long,
        now: Long,
        capturedAt: Long
    ): Boolean = enabled && !paused && dueAt > 0L && now >= dueAt && capturedAt > 0L && capturedAt <= now

    fun sync(context: Context, accountId: String, config: JSONObject, snapshot: JSONObject?): Boolean {
        if (!validAccountId(accountId)) return false
        val app = context.applicationContext
        val account = accountHash(accountId)
        return synchronized(lock) {
            val prefs = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val key = PREFIX + account
            val old = objectFor(prefs.getString(key, null))
            val next = JSONObject(old.toString())
            val safeConfig = sanitizeConfig(config)
            val configChanged = old.optJSONObject("config")?.toString() != safeConfig.toString()
            val zone = zoneFor(safeConfig)
            val today = LocalDate.now(zone)
            val wasEnabled = old.optJSONObject("config")?.optBoolean("enabled", false) == true
            if (safeConfig.optBoolean("enabled", false) && !wasEnabled) next.put("trackingFrom", today.toString())
            next.put("config", safeConfig)
            val snapshots = objectFor(next.optString("snapshots", "{}"))
            val reports = objectFor(next.optString("reports", "{}"))
            var legacyImported = false
            val legacy = config.optJSONObject("legacyPendingReport")
            val legacyDate = legacy?.optString("date", "") ?: ""
            val legacyText = legacy?.optString("text", "")?.take(12_000).orEmpty()
            if (legacy != null && runCatching { LocalDate.parse(legacyDate) }.isSuccess && legacyText.isNotBlank()) {
                val existing = reports.optJSONObject(legacyDate)
                if (existing == null) {
                    reports.put(legacyDate, JSONObject()
                        .put("reportId", "rumi-report:$account:$legacyDate")
                        .put("date", legacyDate).put("accountHash", account)
                        .put("status", "needs_review")
                        .put("reason", "A pre-existing web report draft had no verifiable native timestamped snapshot, so it was retained for review and not filed automatically.")
                        .put("legacyContent", legacyText).put("updatedAt", System.currentTimeMillis()))
                } else if (!existing.has("legacyContent")) {
                    existing.put("legacyContent", legacyText)
                        .put("reason", (existing.optString("reason") + " A previous draft was also retained for review.").trim())
                }
                legacyImported = true
            }
            if (snapshot != null && validSnapshot(snapshot)) {
                val date = snapshot.getString("date")
                snapshots.put(date, JSONObject(snapshot.toString()))
            }
            val protectedDates = reports.keys().asSequence().filter { date ->
                reports.optJSONObject(date)?.optString("status") in setOf("ready", "needs_review", "deferred")
            }.toSet()
            trimSnapshots(snapshots, 14, protectedDates)
            next.put("snapshots", snapshots).put("reports", reports)
            if (!prefs.edit().putString(key, next.toString()).commit()) return@synchronized false

            if (!safeConfig.optBoolean("enabled", false) || safeConfig.optBoolean("paused", false)) {
                cancelFutureWork(app, account)
                return@synchronized legacyImported
            }
            val trackingFrom = runCatching { LocalDate.parse(next.optString("trackingFrom", today.toString())) }.getOrDefault(today)
            // Re-plan a bounded missed window. Unique names and the durable ledger make this idempotent.
            for (daysAgo in 30 downTo 0) {
                val date = today.minusDays(daysAgo.toLong()).toString()
                if (LocalDate.parse(date).isBefore(trackingFrom)) continue
                val existing = reports.optJSONObject(date)
                if (alreadyPrepared(existing?.optString("status"))) continue
                if (existing != null && existing.optString("status") == "deferred" && existing.optLong("processAfter", 0L) > System.currentTimeMillis()) {
                    if (configChanged) enqueueDeferred(app, account, date, existing.optLong("processAfter"))
                    continue
                }
                val dueAt = nextLocalAt(date, safeConfig.optString("reportTime", "21:00"), zone.id) ?: continue
                if (existing != null && existing.optString("status") == "needs_review") {
                    val storedSnapshot = snapshots.optJSONObject(date)
                    val priorCapture = existing.optLong("capturedAt", 0L)
                    val newCapture = storedSnapshot?.optLong("capturedAt", 0L) ?: 0L
                    if (dueAt <= System.currentTimeMillis() && newCapture > priorCapture) run(app, account, date)
                    continue
                }
                enqueue(app, account, date, dueAt, replace = configChanged)
            }
            val tomorrow = today.plusDays(1).toString()
            if (reports.optJSONObject(tomorrow)?.optString("status") !in setOf("ready", "saved", "needs_review")) {
                val dueAt = nextLocalAt(tomorrow, safeConfig.optString("reportTime", "21:00"), zone.id)
                if (dueAt != null) enqueue(app, account, tomorrow, dueAt, replace = configChanged)
            }
            legacyImported
        }
    }

    fun run(context: Context, account: String, localDate: String): Boolean {
        val app = context.applicationContext
        synchronized(lock) {
            val prefs = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val key = PREFIX + account
            val root = objectFor(prefs.getString(key, null))
            val config = root.optJSONObject("config") ?: return false
            if (!config.optBoolean("enabled", false) || config.optBoolean("paused", false)) return false
            val date = runCatching { LocalDate.parse(localDate) }.getOrNull() ?: return false
            val zone = zoneFor(config)
            val now = System.currentTimeMillis()
            val scheduledAt = nextLocalAt(localDate, config.optString("reportTime", "21:00"), zone.id) ?: return false
            if (now < scheduledAt) {
                enqueue(app, account, localDate, scheduledAt, replace = true)
                return true
            }
            val reports = objectFor(root.optString("reports", "{}"))
            val current = reports.optJSONObject(localDate)
            if (alreadyPrepared(current?.optString("status"))) return true
            val quietUntil = RumiReminderScheduler.quietUntil(
                ZonedDateTime.now(zone),
                config.optBoolean("quietEnabled", false),
                config.optInt("quietStart", 23),
                config.optInt("quietEnd", 6)
            )
            if (quietUntil != null) {
                val processAfter = quietUntil.toInstant().toEpochMilli()
                if (current?.optString("status") == "needs_review") {
                    enqueueDeferred(app, account, localDate, processAfter)
                    return true
                }
                val reports = objectFor(root.optString("reports", "{}"))
                val deferred = JSONObject()
                    .put("reportId", "rumi-report:$account:$localDate")
                    .put("date", localDate)
                    .put("accountHash", account)
                    .put("status", "deferred")
                    .put("processAfter", processAfter)
                    .put("reason", "Deferred until quiet hours end.")
                    .put("updatedAt", now)
                reports.put(localDate, deferred)
                root.put("reports", reports)
                if (!prefs.edit().putString(key, root.toString()).commit()) return false
                enqueueDeferred(app, account, localDate, processAfter)
                return true
            }

            if (current != null && current.optString("status") == "deferred" && current.optLong("processAfter", 0L) > now) {
                enqueueDeferred(app, account, localDate, current.optLong("processAfter"))
                return true
            }
            val lastPreparedAt = maxOf(root.optLong("lastPreparedAt", 0L), root.optLong("lastSuccessfulAt", 0L))
            val cooldownUntil = lastPreparedAt + 20L * 60L * 60L * 1000L
            if (lastPreparedAt > 0L && now < cooldownUntil) {
                reports.put(localDate, JSONObject()
                    .put("reportId", "rumi-report:$account:$localDate")
                    .put("date", localDate)
                    .put("accountHash", account)
                    .put("status", "deferred")
                    .put("processAfter", cooldownUntil)
                    .put("reason", "Deferred to prevent a duplicate daily report after a timezone change.")
                    .put("updatedAt", now))
                root.put("reports", reports)
                if (!prefs.edit().putString(key, root.toString()).commit()) return false
                enqueueDeferred(app, account, localDate, cooldownUntil)
                return true
            }

            val snapshots = objectFor(root.optString("snapshots", "{}"))
            val storedSnapshot = snapshots.optJSONObject(localDate)
            val snapshot = storedSnapshot?.takeIf {
                shouldProcess(config.optBoolean("enabled", false), config.optBoolean("paused", false), scheduledAt, now, it.optLong("capturedAt", 0L))
            }
            val entry = buildReportEntry(account, localDate, snapshot, config, now, zone.id)
            reports.put(localDate, entry)
            if (entry.optString("status") == "ready") root.put("lastPreparedAt", now)
            root.put("reports", reports)
            if (!prefs.edit().putString(key, root.toString()).commit()) return false
            val tomorrow = date.plusDays(1).toString()
            val tomorrowAt = nextLocalAt(tomorrow, config.optString("reportTime", "21:00"), zone.id)
            if (tomorrowAt != null && reports.optJSONObject(tomorrow)?.optString("status") !in setOf("ready", "saved", "needs_review")) {
                enqueue(app, account, tomorrow, tomorrowAt, replace = false)
            }
            return true
        }
    }

    fun pending(context: Context, accountId: String): JSONArray {
        if (!validAccountId(accountId)) return JSONArray()
        val account = accountHash(accountId)
        val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val root = objectFor(prefs.getString(PREFIX + account, null))
        val reports = objectFor(root.optString("reports", "{}"))
        val out = JSONArray()
        val keys = reports.keys().asSequence().toList().sorted()
        keys.forEach { date ->
            val item = reports.optJSONObject(date) ?: return@forEach
            if (item.optString("status") in setOf("ready", "needs_review")) out.put(JSONObject(item.toString()))
        }
        return out
    }

    /** Commit ack after Journal's stable-ID write; a crash before this point safely replays. */
    fun acknowledge(context: Context, accountId: String, reportId: String, localDate: String): Boolean {
        if (!validAccountId(accountId) || reportId != stableReportId(accountId, localDate)) return false
        val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        synchronized(lock) {
            val key = PREFIX + accountHash(accountId)
            val root = objectFor(prefs.getString(key, null))
            val reports = objectFor(root.optString("reports", "{}"))
            val item = reports.optJSONObject(localDate) ?: return false
            if (item.optString("reportId") != reportId || !canRetryJournalHandoff(item.optString("status"))) return false
            item.put("status", "saved").put("savedAt", System.currentTimeMillis()).remove("content")
            reports.put(localDate, item)
            root.put("reports", reports).put("lastSuccessfulAt", System.currentTimeMillis())
            return prefs.edit().putString(key, root.toString()).commit()
        }
    }

    fun exportBackup(context: Context, accountId: String): JSONObject {
        if (!validAccountId(accountId)) return JSONObject().put("version", 1)
        val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        return JSONObject(objectFor(prefs.getString(PREFIX + accountHash(accountId), null)).toString())
            .put("version", 1)
            .put("ownerAccountHash", accountHash(accountId))
    }

    fun importBackup(context: Context, accountId: String, payload: JSONObject): Boolean {
        if (!validAccountId(accountId) || payload.optInt("version", -1) != 1) return false
        val account = accountHash(accountId)
        if (payload.optString("ownerAccountHash") != account) return false
        val safe = sanitizeBackup(payload, account)
        val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        synchronized(lock) {
            if (!prefs.edit().putString(PREFIX + account, safe.toString()).commit()) return false
            val config = safe.optJSONObject("config") ?: return true
            if (config.optBoolean("enabled", false) && !config.optBoolean("paused", false)) {
                val zone = zoneFor(config)
                val today = LocalDate.now(zone)
                val trackingFrom = runCatching { LocalDate.parse(safe.optString("trackingFrom", today.toString())) }.getOrDefault(today)
                for (daysAgo in 30 downTo 0) {
                    val date = today.minusDays(daysAgo.toLong()).toString()
                    if (LocalDate.parse(date).isBefore(trackingFrom)) continue
                    val status = safe.optJSONObject("reports")?.optJSONObject(date)?.optString("status")
                    if (status in setOf("ready", "saved", "needs_review")) continue
                    val dueAt = nextLocalAt(date, config.optString("reportTime", "21:00"), zone.id) ?: continue
                    enqueue(context.applicationContext, account, date, dueAt, replace = false)
                }
                val tomorrow = today.plusDays(1).toString()
                nextLocalAt(tomorrow, config.optString("reportTime", "21:00"), zone.id)?.let {
                    enqueue(context.applicationContext, account, tomorrow, it, replace = true)
                }
            }
            return true
        }
    }

    fun restoreSaved(context: Context) {
        val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val all = prefs.all
        all.keys.filter { it.startsWith(PREFIX) }.forEach { key ->
            val account = key.removePrefix(PREFIX)
            val root = objectFor(prefs.getString(key, null))
            val config = root.optJSONObject("config") ?: return@forEach
            if (!config.optBoolean("enabled", false) || config.optBoolean("paused", false)) return@forEach
            val zone = zoneFor(config)
            val today = LocalDate.now(zone)
            val trackingFrom = runCatching { LocalDate.parse(root.optString("trackingFrom", today.toString())) }.getOrDefault(today)
            val reports = objectFor(root.optString("reports", "{}"))
            for (daysAgo in 30 downTo 0) {
                val date = today.minusDays(daysAgo.toLong()).toString()
                if (LocalDate.parse(date).isBefore(trackingFrom)) continue
                if (reports.optJSONObject(date)?.optString("status") in setOf("ready", "saved", "needs_review")) continue
                nextLocalAt(date, config.optString("reportTime", "21:00"), zone.id)?.let {
                    enqueue(context.applicationContext, account, date, it, replace = true)
                }
            }
            val tomorrow = today.plusDays(1).toString()
            nextLocalAt(tomorrow, config.optString("reportTime", "21:00"), zone.id)?.let {
                enqueue(context.applicationContext, account, tomorrow, it, replace = true)
            }
        }
    }

    internal fun buildReportEntry(
        accountHash: String,
        localDate: String,
        snapshot: JSONObject?,
        config: JSONObject,
        now: Long,
        fallbackZone: String
    ): JSONObject {
        val reportId = "rumi-report:$accountHash:$localDate"
        val capturedAt = snapshot?.optLong("capturedAt", 0L) ?: 0L
        val entry = JSONObject()
            .put("reportId", reportId)
            .put("date", localDate)
            .put("accountHash", accountHash)
            .put("capturedAt", capturedAt)
            .put("timeZone", snapshot?.optString("timeZone", fallbackZone) ?: fallbackZone)
            .put("updatedAt", now)
        if (snapshot == null || capturedAt <= 0L) {
            entry.put("status", "needs_review")
                .put("reason", "No timestamped Rumi data snapshot was saved for $localDate. The report was not generated.")
                .put("missingSources", JSONArray().put("snapshot"))
        } else {
            val selected = config.optJSONObject("integrations") ?: JSONObject()
            if (selected.keys().asSequence().none { selected.optBoolean(it, false) }) {
                entry.put("status", "needs_review")
                    .put("reason", "No report data integrations are enabled. Rumi kept the report pending and did not infer activity.")
                    .put("missingSources", JSONArray().put("enabled integration"))
                return entry
            }
            val missing = missingSources(snapshot, config)
            if (missing.isNotEmpty()) {
                entry.put("status", "needs_review")
                    .put("reason", "The report was not generated because these enabled sources were unavailable in the saved snapshot: ${missing.joinToString(", ")}.")
                    .put("missingSources", JSONArray(missing))
            } else {
                entry.put("status", "ready")
                    .put("content", formatReport(snapshot, localDate, config))
                    .put("title", "Rumi’s Report")
                    .put("snapshot", JSONObject(snapshot.toString()))
            }
        }
        return entry
    }

    internal fun formatReport(snapshot: JSONObject, localDate: String, config: JSONObject): String {
        val sources = snapshot.optJSONObject("sources") ?: JSONObject()
        val selected = config.optJSONObject("integrations") ?: JSONObject()
        val lines = mutableListOf("Daily facts from enabled integrations for $localDate:")
        val todo = sources.optJSONObject("todo")?.optJSONObject("data").takeIf { selected.optBoolean("todo", false) }
        if (todo != null) {
            lines += "To-do: ${todo.optInt("completed")}/${todo.optInt("total")} completed."
            val completed = todo.optJSONArray("completedTitles") ?: JSONArray()
            if (completed.length() > 0) lines += "Completed: ${joined(completed)}."
            val pending = todo.optJSONArray("pending") ?: JSONArray()
            if (pending.length() > 0) lines += "Still open: ${joined(pending)}."
        }
        val habits = sources.optJSONObject("habits")?.optJSONObject("data").takeIf { selected.optBoolean("habits", false) }
        if (habits != null) {
            lines += "Habits: ${habits.optInt("completed")}/${habits.optInt("total")} scheduled habits checked off."
            val items = habits.optJSONArray("items") ?: JSONArray()
            val done = (0 until items.length()).mapNotNull { items.optJSONObject(it) }.filter { it.optBoolean("done") }.map { it.optString("title") }
            if (done.isNotEmpty()) lines += "Checked off: ${done.joinToString(", ")}."
        }
        val goals = sources.optJSONObject("goals")?.optJSONObject("data")?.optJSONArray("items") ?: JSONArray()
        if (selected.optBoolean("goals", false)) {
            if (goals.length() == 0) lines += "Goals: no goal records were returned by the enabled Goals source."
            else lines += "Goals: " + (0 until goals.length()).mapNotNull { goals.optJSONObject(it) }
                .joinToString("; ") { "${it.optString("title")}: ${it.optDouble("progress", 0.0).toInt()}%" } + "."
        }
        val focus = sources.optJSONObject("study")?.optJSONObject("data").takeIf { selected.optBoolean("study", false) }
        if (focus != null) lines += "Study Mode: ${focus.optInt("sessions")} recorded focus sessions, ${focus.optInt("minutes")} minutes."
        val checkin = sources.optJSONObject("checkin")?.optJSONObject("data").takeIf { selected.optBoolean("checkin", false) }
        if (checkin != null) lines += if (checkin.optBoolean("checkedIn")) "Rumi check-in: completed at snapshot time." else "Rumi check-in: not recorded for this date at snapshot time."
        if (lines.size == 1) lines += "No tracked entries were present in the enabled sources at the saved snapshot time."
        return lines.joinToString("\n\n")
    }

    private fun missingSources(snapshot: JSONObject?, config: JSONObject): List<String> {
        if (snapshot == null) return listOf("snapshot")
        val sources = snapshot.optJSONObject("sources") ?: JSONObject()
        val selected = config.optJSONObject("integrations") ?: JSONObject()
        return selected.keys().asSequence().filter { selected.optBoolean(it, false) }
            .filter { name ->
                val source = sources.optJSONObject(name) ?: return@filter true
                source.optBoolean("available", false).not() || !validSourceData(name, source.optJSONObject("data"), snapshot.optString("date"))
            }
            .toList()
    }

    private fun validSourceData(name: String, data: JSONObject?, date: String): Boolean {
        if (data == null) return false
        return when (name) {
            "todo" -> data.has("completed") && data.has("total") && data.optJSONArray("pending") != null && data.optJSONArray("completedTitles") != null
            "habits" -> data.has("completed") && data.has("total") && data.optJSONArray("items") != null
            "goals" -> data.optJSONArray("items") != null
            "study" -> data.has("sessions") && data.has("minutes")
            "checkin" -> data.optString("date") == date && data.has("checkedIn") && data.has("at")
            else -> false
        }
    }

    private fun validSnapshot(snapshot: JSONObject): Boolean {
        val date = snapshot.optString("date")
        val capturedAt = snapshot.optLong("capturedAt", 0L)
        val timeZone = snapshot.optString("timeZone", "")
        return snapshot.optInt("schema", -1) == 1 && date.matches(Regex("\\d{4}-\\d{2}-\\d{2}")) &&
            capturedAt > 0L && capturedAt <= System.currentTimeMillis() + 60_000L &&
            runCatching { LocalDate.parse(date); ZoneId.of(timeZone) }.isSuccess &&
            snapshot.optJSONObject("sources") != null && snapshot.toString().length <= 250_000
    }

    private fun sanitizeConfig(config: JSONObject): JSONObject = JSONObject().apply {
        put("enabled", config.optBoolean("enabled", false))
        put("paused", config.optBoolean("paused", false))
        put("reportTime", config.optString("reportTime", "21:00").takeIf { it.matches(Regex("(?:[01]\\d|2[0-3]):[0-5]\\d")) } ?: "21:00")
        put("timeZone", config.optString("timeZone", "").take(80))
        put("useDeviceZone", config.optBoolean("useDeviceZone", false))
        put("quietEnabled", config.optBoolean("quietEnabled", false))
        put("quietStart", config.optInt("quietStart", 23).coerceIn(0, 23))
        put("quietEnd", config.optInt("quietEnd", 6).coerceIn(0, 23))
        val integrations = config.optJSONObject("integrations") ?: JSONObject()
        put("integrations", JSONObject().apply {
            listOf("todo", "habits", "goals", "study", "checkin").forEach { put(it, integrations.optBoolean(it, false)) }
        })
    }

    private fun sanitizeBackup(payload: JSONObject, account: String): JSONObject {
        val config = payload.optJSONObject("config")?.let(::sanitizeConfig) ?: JSONObject()
        val snapshots = JSONObject()
        val incoming = payload.optJSONObject("snapshots") ?: JSONObject()
        incoming.keys().forEach { date ->
            val candidate = incoming.optJSONObject(date) ?: return@forEach
            if (candidate.optString("date") == date && validSnapshot(candidate)) snapshots.put(date, JSONObject(candidate.toString()))
        }
        val reports = JSONObject()
        val pending = payload.optJSONObject("reports") ?: JSONObject()
        pending.keys().forEach { date ->
            val item = pending.optJSONObject(date) ?: return@forEach
            if (runCatching { LocalDate.parse(date) }.isFailure) return@forEach
            val requestedStatus = item.optString("status")
            if (requestedStatus !in setOf("ready", "needs_review", "saved", "deferred")) return@forEach
            val safe = JSONObject(item.toString())
                .put("reportId", "rumi-report:$account:$date")
                .put("accountHash", account)
                .put("date", date)
            if (requestedStatus == "needs_review" && item.optString("legacyContent", "").isNotBlank()) {
                safe.put("legacyContent", item.optString("legacyContent").take(12_000))
            }
            if (requestedStatus == "ready") {
                val sourceSnapshot = snapshots.optJSONObject(date)
                val content = item.optString("content", "").take(12_000)
                if (sourceSnapshot == null || content.isBlank() || missingSources(sourceSnapshot, config).isNotEmpty()) {
                    safe.put("status", "needs_review")
                        .put("reason", "The restored report is missing its valid timestamped source snapshot. It was retained for review, not regenerated.")
                        .remove("content")
                } else {
                    safe.put("status", "ready").put("content", content).put("snapshot", JSONObject(sourceSnapshot.toString()))
                }
            }
            reports.put(date, safe)
        }
        val trackingFrom = runCatching { LocalDate.parse(payload.optString("trackingFrom", "")) }.getOrNull()
        return JSONObject().put("config", config).put("snapshots", snapshots).put("reports", reports)
            .put("trackingFrom", trackingFrom?.toString() ?: LocalDate.now(zoneFor(config)).toString())
            .put("lastPreparedAt", payload.optLong("lastPreparedAt", 0L))
            .put("lastSuccessfulAt", payload.optLong("lastSuccessfulAt", 0L))
            .put("version", 1)
    }

    private fun trimSnapshots(snapshots: JSONObject, limit: Int, protectedDates: Set<String>) {
        val dates = snapshots.keys().asSequence().toList().sorted()
        dates.filterNot { it in protectedDates }.take((dates.size - limit).coerceAtLeast(0)).forEach(snapshots::remove)
    }

    private fun zoneFor(config: JSONObject): ZoneId = if (config.optBoolean("useDeviceZone", false)) ZoneId.systemDefault()
    else runCatching { ZoneId.of(config.optString("timeZone", "")) }.getOrDefault(ZoneId.systemDefault())

    private fun enqueue(context: Context, account: String, date: String, at: Long, replace: Boolean) {
        val delay = (at - System.currentTimeMillis()).coerceAtLeast(0L)
        val request = OneTimeWorkRequestBuilder<RumiDailyReportWorker>()
            .setInputData(Data.Builder().putString(INPUT_ACCOUNT, account).putString(INPUT_DATE, date).build())
            .setInitialDelay(delay, TimeUnit.MILLISECONDS)
            .addTag(WORK_TAG)
            .addTag("$WORK_TAG.$account")
            .build()
        WorkManager.getInstance(context).enqueueUniqueWork(
            reportWorkName(account, date), if (replace) ExistingWorkPolicy.REPLACE else ExistingWorkPolicy.KEEP, request
        )
    }

    private fun enqueueDeferred(context: Context, account: String, date: String, at: Long) {
        val name = "${reportWorkName(account, date)}.quiet.$at"
        val delay = (at - System.currentTimeMillis()).coerceAtLeast(0L)
        val request = OneTimeWorkRequestBuilder<RumiDailyReportWorker>()
            .setInputData(Data.Builder().putString(INPUT_ACCOUNT, account).putString(INPUT_DATE, date).build())
            .setInitialDelay(delay, TimeUnit.MILLISECONDS).addTag(WORK_TAG).addTag("$WORK_TAG.$account").build()
        WorkManager.getInstance(context).enqueueUniqueWork(name, ExistingWorkPolicy.KEEP, request)
    }

    private fun cancelFutureWork(context: Context, account: String) {
        WorkManager.getInstance(context).cancelAllWorkByTag("$WORK_TAG.$account")
    }

    private fun validAccountId(accountId: String): Boolean = accountId.length <= 100 && accountId.isNotBlank()
    private fun joined(array: JSONArray): String = (0 until array.length()).joinToString(", ") { array.optString(it) }.take(1000)
    private fun objectFor(raw: String?): JSONObject = runCatching { JSONObject(raw ?: "{}") }.getOrDefault(JSONObject())
}

class RumiDailyReportWorker(context: Context, params: androidx.work.WorkerParameters) : androidx.work.Worker(context, params) {
    override fun doWork(): Result {
        val account = inputData.getString("report_account_hash") ?: return Result.failure()
        val date = inputData.getString("report_local_date") ?: return Result.failure()
        return try {
            if (RumiDailyReportScheduler.run(applicationContext, account, date)) Result.success() else Result.retry()
        } catch (_: Exception) {
            Result.retry()
        }
    }
}
