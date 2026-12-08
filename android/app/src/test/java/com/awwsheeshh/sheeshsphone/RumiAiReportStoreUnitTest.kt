package com.awwsheeshh.sheeshsphone

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The acceptance report is the evidence for Rumi's local-AI gate, so the rules
 * around it are tested directly: the verdict is derived from the phases, an
 * import can never manufacture a pass, and malformed payloads are rejected
 * rather than half-applied.
 */
class RumiAiReportStoreUnitTest {

    private fun phase(name: String, ok: Boolean, skipped: Boolean = false): JSONObject =
        JSONObject().put("name", name).put("ok", ok).put("skipped", skipped)

    private fun phases(vararg p: JSONObject) = JSONArray().apply { p.forEach { put(it) } }

    /** A complete successful run, as the on-device gate produces it. */
    private fun passingReport(): JSONObject = JSONObject().put(
        "phases",
        phases(
            phase("preflight_native_library", true),
            phase("download_model", true, skipped = true),
            phase("verify_checksum", true),
            phase("model_info", true),
            phase("initialize_engine", true),
            phase("conversation", true),
            phase("tool_call", true),
            phase("release_resources", true)
        )
    ).put("passed", true).put("device", JSONObject().put("model", "CPH2757"))

    // ------------------------------------------------------------- verdict

    @Test
    fun aFullRunPasses() {
        assertTrue(RumiAiReportStore.verdict(passingReport().getJSONArray("phases")))
    }

    @Test
    fun anyFailedPhaseFailsTheGate() {
        val broken = passingReport()
        broken.getJSONArray("phases").getJSONObject(5).put("ok", false) // conversation
        assertFalse(RumiAiReportStore.verdict(broken.getJSONArray("phases")))
    }

    @Test
    fun aRunWithoutResourceReleaseNeverPasses() {
        // Crashing on release is exactly what the gate exists to catch, so a
        // report whose phases simply stop early must not be green.
        val incomplete = phases(
            phase("preflight_native_library", true),
            phase("verify_checksum", true),
            phase("initialize_engine", true),
            phase("conversation", true),
            phase("tool_call", true)
        )
        assertFalse(RumiAiReportStore.verdict(incomplete))
    }

    @Test
    fun aSkippedReleasePhaseIsNotAPass() {
        val skipped = phases(
            phase("initialize_engine", true),
            phase("conversation", true),
            phase("tool_call", true),
            phase("release_resources", false, skipped = true)
        )
        assertFalse(RumiAiReportStore.verdict(skipped))
    }

    @Test
    fun anEmptyPhaseListFails() {
        assertFalse(RumiAiReportStore.verdict(JSONArray()))
    }

    @Test
    fun aStoredPassedBooleanCannotOverrideThePhases() {
        // A hand-edited backup claiming "passed": true must be corrected.
        val faked = passingReport()
        faked.getJSONArray("phases").getJSONObject(6).put("ok", false) // tool_call
        faked.put("passed", true)
        val normalized = RumiAiReportStore.normalizeForSave(faked)
        assertFalse("A faked verdict must be recomputed to false.", normalized!!.getBoolean("passed"))
    }

    @Test
    fun aGenuinePassSurvivesNormalization() {
        val normalized = RumiAiReportStore.normalizeForSave(passingReport())!!
        assertTrue(normalized.getBoolean("passed"))
        assertEquals(RumiAiReportStore.SCHEMA_VERSION, normalized.getInt("schemaVersion"))
        assertEquals("CPH2757", normalized.getJSONObject("device").getString("model"))
    }

    @Test
    fun somethingThatIsNotAReportIsRejected() {
        assertNull(RumiAiReportStore.normalizeForSave(null))
        assertNull(RumiAiReportStore.normalizeForSave(JSONObject().put("passed", true)))
        assertNull(RumiAiReportStore.normalizeForSave(JSONObject().put("phases", "not a list")))
    }

    // -------------------------------------------------------------- decode

    @Test
    fun decodeRejectsGarbageAndAcceptsAStoredReport() {
        assertNull(RumiAiReportStore.decode(null))
        assertNull(RumiAiReportStore.decode(""))
        assertNull(RumiAiReportStore.decode("not json"))
        assertNull(RumiAiReportStore.decode("[1,2,3]"))
        assertNull(RumiAiReportStore.decode("""{"passed":true}"""))
        val decoded = RumiAiReportStore.decode(passingReport().toString())
        assertTrue(decoded!!.getBoolean("passed"))
    }

    // -------------------------------------------------------------- backup

    @Test
    fun anEmptyExportIsValidAndCarriesTheSchemaVersion() {
        val payload = JSONObject().put("version", RumiAiReportStore.SCHEMA_VERSION)
        assertTrue(RumiAiReportStore.isValidPayload(payload))
        assertNull(payload.optJSONObject("report"))
    }

    @Test
    fun payloadValidationRejectsUnknownAndMalformedShapes() {
        assertFalse(RumiAiReportStore.isValidPayload(null))
        assertFalse(RumiAiReportStore.isValidPayload(JSONObject()))
        assertFalse(
            "A payload from a future schema must not be imported by this build.",
            RumiAiReportStore.isValidPayload(
                JSONObject().put("version", RumiAiReportStore.SCHEMA_VERSION + 1)
            )
        )
        assertFalse(RumiAiReportStore.isValidPayload(JSONObject().put("version", 0)))
        assertFalse(
            RumiAiReportStore.isValidPayload(
                JSONObject().put("version", 1).put("report", JSONObject().put("passed", true))
            )
        )
        assertTrue(
            RumiAiReportStore.isValidPayload(
                JSONObject().put("version", 1).put("report", passingReport())
            )
        )
    }
}
