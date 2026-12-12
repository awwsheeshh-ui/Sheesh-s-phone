package com.awwsheeshh.neetmare

import com.awwsheeshh.neetmare.nightmare.NightmareBank
import com.awwsheeshh.neetmare.nightmare.NightmareEngine
import com.awwsheeshh.neetmare.nightmare.NightmareKv
import com.awwsheeshh.neetmare.nightmare.NightmarePackUpdater
import com.awwsheeshh.neetmare.nightmare.NightmareStore
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Nightmare's rules, tested on the JVM: pack validation, marking (against the
 * same fixtures the web engine uses), per-app access, cooldowns and pack updates.
 * The Android-only parts (the accessibility service and the gate activity) are
 * compile-checked by CI and still need a physical device to be called reliable.
 */
class NightmareUnitTest {

    private class MapKv : NightmareKv {
        val data = mutableMapOf<String, String>()
        override fun get(key: String) = data[key]
        override fun put(key: String, value: String) { data[key] = value }
    }

    private fun repoFile(relative: String): File {
        var dir: File? = File("").absoluteFile
        repeat(6) {
            val candidate = File(dir, relative)
            if (candidate.exists()) return candidate
            dir = dir?.parentFile
        }
        throw IllegalStateException("Could not find $relative from ${File("").absolutePath}")
    }

    private val examplePack by lazy { repoFile("store/question-packs/example-pack.json").readText() }
    private val fixture by lazy { JSONObject(repoFile("tests/fixtures/nightmare-cases.json").readText()) }

    private fun singleQuestionPack(question: JSONObject): String = JSONObject()
        .put("schema_version", 1)
        .put("pack_id", "fixture-" + question.optString("id"))
        .put("pack_name", "Fixtures")
        .put("version", 1)
        .put("minimum_engine_version", NightmareBank.ENGINE_VERSION)
        .put("questions", JSONArray().put(question))
        .toString()

    /* --------------------------------------------------------------- packs --- */

    @Test
    fun examplePackCoversEveryTypeAndValidates() {
        val check = NightmareBank.validate(JSONObject(examplePack))
        assertTrue(check.errors.joinToString("; "), check.ok)
        val types = mutableSetOf<String>()
        val questions = check.pack!!.getJSONArray("questions")
        for (i in 0 until questions.length()) types.add(questions.getJSONObject(i).getString("type"))
        assertEquals(NightmareBank.TYPES, types)
    }

    @Test
    fun invalidPacksAreRejectedWithoutAPayload() {
        val base = JSONObject(examplePack)
        val broken = listOf(
            "schema_version" to 2,
            "pack_id" to "Bad ID!",
            "pack_name" to "",
            "version" to 0,
            "minimum_engine_version" to "9.9.9"
        )
        broken.forEach { (key, value) ->
            val copy = JSONObject(base.toString()).put(key, value)
            val check = NightmareBank.validate(copy)
            assertFalse("$key=$value should be rejected", check.ok)
            assertNull(check.pack)
            assertTrue(check.errors.isNotEmpty())
        }
        val empty = JSONObject(base.toString()).put("questions", JSONArray())
        assertFalse(NightmareBank.validate(empty).ok)
        val duplicate = JSONObject(base.toString())
        val questions = duplicate.getJSONArray("questions")
        duplicate.put("questions", JSONArray().put(questions.getJSONObject(0)).put(questions.getJSONObject(0)))
        val dupCheck = NightmareBank.validate(duplicate)
        assertFalse(dupCheck.ok)
        assertTrue(dupCheck.errors.any { it.contains("duplicate question id") })
    }

    @Test
    fun markingMatchesTheSharedFixtures() {
        val questions = fixture.getJSONArray("questions")
        var checked = 0
        for (i in 0 until questions.length()) {
            val question = questions.getJSONObject(i)
            val check = NightmareBank.validate(JSONObject(singleQuestionPack(question)))
            assertTrue(question.getString("id") + ": " + check.errors.joinToString("; "), check.ok)
            val stored = check.pack!!.getJSONArray("questions").getJSONObject(0)
            val cases = question.getJSONArray("cases")
            for (c in 0 until cases.length()) {
                val entry = cases.getJSONObject(c)
                val answer = entry.get("answer")
                val result = NightmareBank.evaluate(stored, answer)
                assertEquals(
                    question.getString("id") + " answer " + answer,
                    entry.getBoolean("correct"),
                    result.getBoolean("correct")
                )
                assertEquals(question.getString("id") + " expected text", entry.getString("expectedText"), result.getString("expectedText"))
                checked += 1
            }
        }
        assertTrue("fixtures cover every type", checked >= 15)
    }

    @Test
    fun webViewJsonStringAnswersAreDecodedBeforeMarking() {
        val question = JSONObject()
            .put("id", "bridge-single")
            .put("type", "single_select")
            .put("question", "Choose B")
            .put("explanation", "B is correct.")
            .put("options", JSONArray()
                .put(JSONObject().put("id", "A").put("text", "A"))
                .put(JSONObject().put("id", "B").put("text", "B")))
            .put("correct_answers", JSONArray().put("B"))
        val decoded = NightmareBank.parseSubmittedAnswer("\"B\"")
        assertEquals("B", decoded)
        assertTrue("a JSON.stringify option id must mark correctly", NightmareBank.evaluate(question, decoded).getBoolean("correct"))

        val numeric = JSONObject()
            .put("id", "bridge-number")
            .put("type", "numerical")
            .put("question", "Enter six")
            .put("explanation", "Six is correct.")
            .put("correct_answers", JSONArray().put("6"))
        val decodedNumber = NightmareBank.parseSubmittedAnswer("\"6\"")
        assertTrue("a JSON.stringify numeric string must not retain its quotes", NightmareBank.evaluate(numeric, decodedNumber).getBoolean("correct"))
    }

    /* ------------------------------------------------------------- access ---- */

    @Test
    fun accessIsPerAppAndExpiresOnWallClock() {
        val kv = MapKv()
        NightmareStore.saveSettings(kv, JSONObject()
            .put("enabled", true)
            .put("protectedApps", JSONArray().put("com.instagram.android").put("com.google.android.youtube")))
        val now = 1_700_000_000_000L
        assertEquals("question", NightmareEngine.decide(kv, "com.instagram.android", now).reason)

        val until = NightmareEngine.grant(kv, "com.instagram.android", 15, now)
        assertEquals(now + 15 * 60_000L, until)
        assertEquals("granted", NightmareEngine.decide(kv, "com.instagram.android", now + 60_000).reason)
        assertEquals(0L, NightmareEngine.unlockedUntil(kv, "com.google.android.youtube", now + 60_000))
        assertEquals("question", NightmareEngine.decide(kv, "com.google.android.youtube", now + 60_000).reason)
        // expiry needs no timer: the decision is recomputed from the stored time
        assertEquals("question", NightmareEngine.decide(kv, "com.instagram.android", until).reason)

        NightmareEngine.startCooldown(kv, "com.google.android.youtube", 10, now)
        val cool = NightmareEngine.decide(kv, "com.google.android.youtube", now + 60_000)
        assertTrue(cool.gate)
        assertEquals("cooldown", cool.reason)
        assertEquals(now + 10 * 60_000L, cool.cooldownUntil)

        // unprotected apps, and everything while Nightmare is off, are untouched
        assertEquals("unprotected", NightmareEngine.decide(kv, "com.example.notes", now).reason)
        NightmareStore.saveSettings(kv, NightmareStore.settings(kv).put("enabled", false))
        assertEquals("disabled", NightmareEngine.decide(kv, "com.google.android.youtube", now).reason)
    }

    @Test
    fun revokingEverythingLocksProtectedAppsAgainAndKeepsHistory() {
        val kv = MapKv()
        NightmareStore.saveSettings(kv, JSONObject().put("enabled", true).put("protectedApps", JSONArray().put("com.instagram.android")))
        NightmareEngine.grant(kv, "com.instagram.android", 30, 1000L)
        NightmareEngine.log(kv, "com.instagram.android", "Instagram", "granted", 1000L, 30)
        NightmareEngine.revokeAll(kv)
        assertEquals(0L, NightmareEngine.unlockedUntil(kv, "com.instagram.android", 1000L))
        assertEquals(1, NightmareStore.history(kv).length())
    }

    /* -------------------------------------------------------------- store ---- */

    @Test
    fun packsInstallOnceAndADownloadNeverOverwritesAManualPack() {
        val kv = MapKv()
        val now = 5_000L
        val first = NightmareStore.importPack(kv, examplePack, "manual", now)
        assertTrue(first.optBoolean("ok"))
        assertEquals(1, NightmareStore.packs(kv).size)
        assertTrue(NightmareStore.activeQuestions(kv).isNotEmpty())

        val newer = JSONObject(examplePack).put("version", 2)
        val download = NightmareStore.importPack(kv, newer.toString(), "shytstore", now)
        assertFalse(download.optBoolean("ok"))
        assertEquals(1, NightmareStore.packs(kv)[0].optInt("version"))

        val kv2 = MapKv()
        NightmareStore.importPack(kv2, examplePack, "shytstore", now)
        val upgrade = NightmareStore.importPack(kv2, newer.toString(), "shytstore", now)
        assertTrue(upgrade.optBoolean("ok"))
        assertEquals(2, NightmareStore.packs(kv2)[0].optInt("version"))

        val bad = NightmareStore.importPack(kv2, "{\"schema_version\":1}", "manual", now)
        assertFalse(bad.optBoolean("ok"))
        assertEquals("a bad pack changes nothing", 2, NightmareStore.packs(kv2)[0].optInt("version"))

        assertTrue(NightmareStore.setPackEnabled(kv2, "example-pack-template", false))
        assertTrue(NightmareStore.activeQuestions(kv2).isEmpty())
        assertTrue(NightmareStore.removePack(kv2, "example-pack-template"))
        assertTrue(NightmareStore.packs(kv2).isEmpty())
    }

    @Test
    fun settingsAreCleanedAndHistoryKeepsTheNewestEntries() {
        val kv = MapKv()
        val saved = NightmareStore.saveSettings(kv, JSONObject()
            .put("enabled", true)
            .put("protectedApps", JSONArray().put("a.b.c").put("a.b.c").put(""))
            .put("durations", JSONArray().put(0).put(30).put(5).put(5))
            .put("cooldownMinutes", 500)
            .put("customDuration", false))
        assertEquals(1, saved.getJSONArray("protectedApps").length())
        assertEquals(JSONArray(listOf(5, 30)).toString(), saved.getJSONArray("durations").toString())
        assertEquals(180, saved.getInt("cooldownMinutes"))
        assertFalse(saved.getBoolean("customDuration"))

        repeat(5) { NightmareEngine.log(kv, "a.b.c", "App", "wrong", 1000L + it) }
        val history = NightmareStore.history(kv)
        assertEquals(5, history.length())
        assertEquals("newest first", 1004L, history.getJSONObject(0).getLong("at"))
    }

    @Test
    fun seenQuestionsAreRememberedNewestFirst() {
        val kv = MapKv()
        NightmareStore.markSeen(kv, "q1", 100)
        NightmareStore.markSeen(kv, "q2", 200)
        val recent = NightmareStore.recentlySeen(kv, 1)
        assertEquals(setOf("q2"), recent)
        assertEquals(2, NightmareStore.seen(kv).size)
    }

    @Test
    fun outcomesProduceTodayCountersAndRetryQuestions() {
        val kv = MapKv()
        NightmareStore.importPack(kv, examplePack, "manual", 1L)
        val question = NightmareStore.activeQuestions(kv).first()
        val id = question.getString("id")
        val now = 1_700_000_000_000L
        NightmareStore.recordOutcome(kv, id, "incorrect", now)
        NightmareStore.recordOutcome(kv, id, "gave-up", now)
        NightmareStore.recordOutcome(kv, id, "correct", now)
        val today = NightmareStore.todayStats(kv, now)
        assertEquals(1, today.getInt("correct"))
        assertEquals(1, today.getInt("incorrect"))
        assertEquals(1, today.getInt("gaveUp"))
        assertEquals(1, NightmareStore.questionStats(kv, id).getInt("correct"))
        assertTrue("latest non-success keeps a retry candidate", NightmareStore.retryQuestions(kv).length() == 0)
        NightmareStore.recordOutcome(kv, id, "incorrect", now + 1)
        assertEquals(1, NightmareStore.retryQuestions(kv).length())
        assertEquals(id, NightmareStore.retryQuestions(kv).getJSONObject(0).getString("id"))
    }

    @Test
    fun passcodeIsSaltedAndOnlyTheRightValueVerifies() {
        val kv = MapKv()
        assertFalse(NightmareStore.hasPasscode(kv))
        assertTrue(NightmareStore.setPasscode(kv, "2468"))
        assertTrue(NightmareStore.hasPasscode(kv))
        assertFalse(NightmareStore.verifyPasscode(kv, "0000"))
        assertTrue(NightmareStore.verifyPasscode(kv, "2468"))
        assertFalse(NightmareStore.setPasscode(kv, "12ab"))
        assertTrue(kv.get(NightmareStore.KEY_PASSCODE_HASH)!!.isNotEmpty())
        assertFalse(kv.get(NightmareStore.KEY_PASSCODE_HASH)!!.contains("2468"))
    }

    @Test
    fun questionChoiceAvoidsRecentIdsAndHonoursFilters() {
        val kv = MapKv()
        NightmareStore.importPack(kv, examplePack, "manual", 1)
        val all = NightmareStore.activeQuestions(kv)
        val first = NightmareBank.select(all, random = java.util.Random(1))
        assertNotNull(first)
        val next = NightmareBank.select(all, recent = setOf(first!!.getString("id")), random = java.util.Random(1))
        assertNotNull(next)
        assertTrue(next!!.getString("id") != first.getString("id"))
        val bio = NightmareBank.select(all, subject = "Biology", random = java.util.Random(1))
        assertEquals("Biology", bio!!.getString("subject"))
        assertNull(NightmareBank.select(all, subject = "Astrology"))
        assertEquals(all.size, NightmareStore.activeQuestions(kv).size)
    }

    /* ------------------------------------------------------------- Shytstore -- */

    @Test
    fun onlyAllowListedHttpsHostsCanServePacks() {
        assertTrue(NightmarePackUpdater.hostAllowed("https://raw.githubusercontent.com/awwsheeshh-ui/Sheesh-s-phone/main/store/question-packs/manifest.json"))
        assertFalse(NightmarePackUpdater.hostAllowed("http://raw.githubusercontent.com/x"))
        assertFalse(NightmarePackUpdater.hostAllowed("https://example.com/pack.json"))
        assertFalse(NightmarePackUpdater.hostAllowed("file:///etc/passwd"))
    }

    @Test
    fun manifestEntriesWithoutARealDigestAreIgnored() {
        val manifest = JSONObject()
            .put("schema_version", 1)
            .put("packs", JSONArray()
                .put(JSONObject().put("pack_id", "ok-pack").put("version", 2)
                    .put("url", "https://raw.githubusercontent.com/x/ok.json")
                    .put("sha256", "a".repeat(64)))
                .put(JSONObject().put("pack_id", "short-digest").put("version", 2)
                    .put("url", "https://raw.githubusercontent.com/x/x.json")
                    .put("sha256", "abc"))
                .put(JSONObject().put("pack_id", "bad-host").put("version", 2)
                    .put("url", "https://example.com/x.json")
                    .put("sha256", "b".repeat(64))))
        val refs = NightmarePackUpdater.parseManifest(manifest.toString())
        assertEquals(1, refs.size)
        assertEquals("ok-pack", refs[0].packId)
    }

    @Test
    fun anUpdateInstallsOnlyWhenTheChecksumAndTheSchemaAgree() {
        val kv = MapKv()
        val packBytes = examplePack.toByteArray()
        val correct = NightmarePackUpdater.sha256(packBytes)
        val manifest = JSONObject().put("schema_version", 1).put("packs", JSONArray()
            .put(JSONObject().put("pack_id", "example-pack-template").put("pack_name", "Example")
                .put("version", 1)
                .put("url", "https://raw.githubusercontent.com/x/pack.json")
                .put("sha256", correct))).toString().toByteArray()

        val good = NightmarePackUpdater.check(kv, 10L, "https://raw.githubusercontent.com/x/manifest.json") { url ->
            if (url.endsWith("manifest.json")) manifest else packBytes
        }
        assertEquals(1, good.getJSONArray("installed").length())
        assertEquals(1, NightmareStore.packs(kv).size)

        // A tampered download is refused and the installed copy is untouched.
        val kv2 = MapKv()
        val tampered = NightmarePackUpdater.check(kv2, 10L, "https://raw.githubusercontent.com/x/manifest.json") { url ->
            if (url.endsWith("manifest.json")) manifest else String(packBytes).replace("Mitochondrion", "Ribosome").toByteArray()
        }
        assertEquals(0, tampered.getJSONArray("installed").length())
        assertTrue(tampered.getJSONArray("errors").length() > 0)
        assertTrue(NightmareStore.packs(kv2).isEmpty())

        // Offline is an error, not a crash and not a partial install.
        val kv3 = MapKv()
        val offline = NightmarePackUpdater.check(kv3, 10L, "https://raw.githubusercontent.com/x/manifest.json") {
            throw IllegalStateException("offline")
        }
        assertTrue(offline.getJSONArray("errors").length() > 0)
        assertTrue(NightmareStore.packs(kv3).isEmpty())
    }

    @Test
    fun aDownloadedPackIsSkippedWhenItIsAlreadyCurrent() {
        val kv = MapKv()
        val bytes = JSONObject(examplePack).put("version", 2).toString().toByteArray()
        val sha = NightmarePackUpdater.sha256(bytes)
        val manifest = JSONObject().put("schema_version", 1).put("packs", JSONArray()
            .put(JSONObject().put("pack_id", "example-pack-template").put("pack_name", "Example")
                .put("version", 2).put("url", "https://raw.githubusercontent.com/x/pack.json").put("sha256", sha)))
            .toString().toByteArray()

        val fetch: (String) -> ByteArray = { url -> if (url.endsWith("manifest.json")) manifest else bytes }
        val first = NightmarePackUpdater.check(kv, 1L, "https://raw.githubusercontent.com/x/manifest.json", fetch)
        assertEquals(1, first.getJSONArray("installed").length())
        assertEquals(2, NightmareStore.packs(kv)[0].optInt("version"))

        val again = NightmarePackUpdater.check(kv, 2L, "https://raw.githubusercontent.com/x/manifest.json", fetch)
        assertEquals(0, again.getJSONArray("installed").length())
        assertEquals(1, again.getJSONArray("skipped").length())
        assertEquals(1, NightmareStore.packs(kv).size)
    }
}
