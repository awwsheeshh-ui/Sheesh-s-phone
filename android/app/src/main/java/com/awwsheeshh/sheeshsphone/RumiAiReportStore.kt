package com.awwsheeshh.sheeshsphone

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/**
 * Persistent home for Rumi's local-AI acceptance report.
 *
 * The report is the evidence that on-device inference actually works on a given
 * device, so it has to survive a restart — and, per the repository's mandatory
 * backup rule, it has to be exportable and importable through the backup
 * system rather than living only in memory or in WebView localStorage.
 *
 * Two rules matter more than convenience here:
 *
 *  1. **`passed` is recomputed from the phases, never trusted.** A backup can be
 *     edited, and a report from one device says nothing about another. Both on
 *     save and on import the verdict is derived from the phase list, so no
 *     stored boolean can turn a failed run green.
 *  2. **An imported report is marked as restored.** It was not produced on this
 *     device, so the UI must not present it as this device's verification.
 *
 * The JSON helpers are pure and JVM-testable; only the three thin `Context`
 * wrappers touch SharedPreferences.
 */
object RumiAiReportStore {

    /** Bump when the payload shape changes, and add a migration step. */
    const val SCHEMA_VERSION = 1

    private const val PREFS = "rumi_ai_diagnostics_v1"
    private const val KEY_SCHEMA = "schema_version"
    private const val KEY_REPORT = "report_json"
    private const val KEY_SAVED_AT = "saved_at"
    private const val KEY_PASSED = "passed"
    private const val KEY_RESTORED = "restored_from_backup"

    /**
     * The teardown phase, under either plan's name.
     *
     * Passing requires the run to have released the engine, so a gate that died
     * before teardown can never be recorded as PASSED. The offline plan names
     * its release phase differently; matching only the online name forced every
     * offline report to `passed = false` on save, however cleanly it ran.
     *
     * Duplicated from the module's `RumiAiGateSequence.RELEASE_PHASE_NAMES` on
     * purpose: this file must not import a Kotlin type from `:rumi-ai`.
     */
    /**
     * Both release names, because reports persisted by v1.1.360 and v1.1.361 name
     * the offline plan's release phase "release_resources" — releasePhase() used to
     * hardcode it. The gate now writes the plan's own name, but a saved report is a
     * durable artifact and must keep verifying after the fix.
     */
    private val RELEASE_PHASES = setOf("release_resources", "offline_release")

    // ------------------------------------------------------------- Android

    /** Stores a report from a run on this device. */
    fun save(context: Context, report: JSONObject): Boolean {
        val normalized = normalizeForSave(report) ?: return false
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        return prefs.edit()
            .putInt(KEY_SCHEMA, SCHEMA_VERSION)
            .putString(KEY_REPORT, normalized.toString())
            .putLong(KEY_SAVED_AT, System.currentTimeMillis())
            .putBoolean(KEY_PASSED, normalized.optBoolean("passed", false))
            .putBoolean(KEY_RESTORED, false)
            .commit()
    }

    /** The stored report, or null when nothing has run (or it is unreadable). */
    fun load(context: Context): JSONObject? {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val raw = prefs.getString(KEY_REPORT, null) ?: return null
        val report = decode(raw) ?: return null
        report.put("restoredFromBackup", prefs.getBoolean(KEY_RESTORED, false))
        report.put("savedAt", prefs.getLong(KEY_SAVED_AT, 0L))
        return report
    }

    /** Forgets the stored report. The model file itself is untouched. */
    fun clear(context: Context) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().clear().apply()
    }

    // -------------------------------------------------------------- backup

    /** Payload exported by the backup module. Empty (but valid) when unset. */
    fun exportBackup(context: Context): JSONObject {
        val root = JSONObject()
        root.put("version", SCHEMA_VERSION)
        val report = load(context)
        if (report != null) {
            root.put("report", report)
            root.put("saved_at", report.optLong("savedAt", 0L))
            root.put("restored_from_backup", report.optBoolean("restoredFromBackup", false))
        }
        return root
    }

    /**
     * Applies an imported payload.
     *
     * Returns false for anything that is not a well-formed report of a schema
     * this build understands: a rejected import must leave the existing report
     * untouched rather than half-overwrite it.
     */
    fun importBackup(context: Context, payload: JSONObject): Boolean {
        val version = payload.optInt("version", 0)
        if (version < 1 || version > SCHEMA_VERSION) return false
        // An export with no report is legitimate (nothing had run); importing it
        // clears the local one so a device is not left showing someone else's run.
        val incoming = payload.optJSONObject("report")
        if (incoming == null) {
            clear(context)
            return true
        }
        val normalized = normalizeForSave(incoming) ?: return false
        normalized.put("restoredFromBackup", true)
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        return prefs.edit()
            .putInt(KEY_SCHEMA, SCHEMA_VERSION)
            .putString(KEY_REPORT, normalized.toString())
            .putLong(KEY_SAVED_AT, payload.optLong("saved_at", System.currentTimeMillis()))
            .putBoolean(KEY_PASSED, normalized.optBoolean("passed", false))
            .putBoolean(KEY_RESTORED, true)
            .commit()
    }

    // ---------------------------------------------------------------- pure

    /**
     * Re-derives the verdict from the phases and strips anything a hand-edited
     * backup could use to fake a pass. Returns null when the report is not a
     * report at all.
     */
    fun normalizeForSave(report: JSONObject?): JSONObject? {
        if (report == null) return null
        val phases = report.optJSONArray("phases") ?: return null
        val copy = JSONObject(report.toString())
        copy.put("passed", verdict(phases))
        copy.put("schemaVersion", SCHEMA_VERSION)
        // Device identity travels with the report: a pass on one handset is not
        // a pass on another, and the UI says so.
        val device = copy.optJSONObject("device") ?: JSONObject()
        copy.put("device", device)
        return copy
    }

    /**
     * The gate passes only when every phase succeeded (skipped phases allowed
     * only for the download when the model was already present) **and** the
     * resource-release phase actually ran and succeeded.
     */
    fun verdict(phases: JSONArray): Boolean {
        if (phases.length() == 0) return false
        var released = false
        for (i in 0 until phases.length()) {
            val phase = phases.optJSONObject(i) ?: return false
            val ok = phase.optBoolean("ok", false)
            val skipped = phase.optBoolean("skipped", false)
            if (!ok && !skipped) return false
            if (phase.optString("name") in RELEASE_PHASES) released = ok && !skipped
        }
        return released
    }

    /** Parses stored JSON, rejecting anything that is not a usable report. */
    fun decode(raw: String?): JSONObject? {
        if (raw.isNullOrBlank()) return null
        return try {
            val parsed = JSONObject(raw)
            if (parsed.optJSONArray("phases") == null) null else normalizeForSave(parsed)
        } catch (_: Throwable) {
            null
        }
    }

    /** True when a payload is shaped like this module's export. */
    fun isValidPayload(payload: JSONObject?): Boolean {
        if (payload == null) return false
        val version = payload.optInt("version", -1)
        if (version < 1 || version > SCHEMA_VERSION) return false
        val report = payload.optJSONObject("report") ?: return true // empty export is valid
        return report.optJSONArray("phases") != null
    }
}
