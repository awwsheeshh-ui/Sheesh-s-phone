package com.awwsheeshh.sheeshsphone

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.sql.DriverManager
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger

class RumiCompanionUnitTest {
    @get:Rule val tmp = TemporaryFolder()

    // ---- backup boundary --------------------------------------------------------------------
    @Test fun sensitiveCollectionsAreDeviceOnlyAndNeverDatabaseBacked() {
        for (n in listOf("private", "inbox", "chat", "outbox", "actions", "policy", "policystate", "chatmeta")) {
            assertTrue(n, RumiCollections.isDeviceOnly(n)); assertFalse(n, n in RumiCollections.DB_BACKED)
        }
        assertEquals(setOf("memories", "settings"), RumiCollections.DB_BACKED)
        assertFalse(RumiCollections.isAllowed("kv_store")); assertFalse(RumiCollections.isAllowed("../etc/passwd"))
    }

    @Test fun backupRulesExcludePrivateFolderFromCloudAndTransfer() {
        val dir = listOf("src/main/res/xml", "app/src/main/res/xml").map { File(it) }.first { it.exists() }
        val rules = File(dir, "rumi_ai_backup_rules.xml").readText()
        val full = File(dir, "rumi_ai_full_backup.xml").readText()
        /* The on-device AI model tree is gone with the AI module; the private
           companion folder still never leaves the phone through OS backup. */
        for (text in listOf(rules, full)) {
            assertTrue(text.contains("path=\"rumi-private/\""))
            assertTrue(text.contains("rumi-ai/").not())
        }
        val cloud = rules.substringAfter("<cloud-backup>").substringBefore("</cloud-backup>")
        val transfer = rules.substringAfter("<device-transfer>").substringBefore("</device-transfer>")
        assertTrue(cloud.contains("rumi-private/")); assertTrue(transfer.contains("rumi-private/"))
        assertEquals(RumiCollections.PRIVATE_DIR + "/", "rumi-private/")
    }

    @Test fun backupExportDropsPrivateItemsAndSuppressionText() {
        val settings = JSONObject().put("implicitLearning", true).put("allowSensitiveInPrompt", true)
            .put("categories", JSONObject().put("goal", "auto")).put("suppressed", JSONArray().put(JSONObject().put("text", "secret fact")))
        val safe = RumiCollections.backupSafeSettings(settings)
        assertFalse(safe.toString().contains("secret fact")); assertFalse(safe.getBoolean("allowSensitiveInPrompt"))
    }

    @Test fun restoreMergeIsIdempotentNewerWinsAndRejectsPrivateOrSensitive() {
        val existing = JSONArray().put(JSONObject().put("id", "a").put("text", "old").put("updatedAt", 1))
        val incoming = JSONArray()
            .put(JSONObject().put("id", "a").put("text", "new").put("updatedAt", 5))
            .put(JSONObject().put("id", "b").put("text", "kept").put("updatedAt", 2))
            .put(JSONObject().put("id", "c").put("text", "priv").put("private", true))
            .put(JSONObject().put("id", "d").put("text", "sens").put("sensitive", true))
            .put(JSONObject().put("id", "e").put("text", " "))
        val once = RumiSchema.mergeMemories(existing, incoming)
        val twice = RumiSchema.mergeMemories(once, incoming)
        assertEquals(once.toString(), twice.toString())
        val ids = (0 until once.length()).map { once.getJSONObject(it).getString("id") }.toSet()
        assertEquals(setOf("a", "b"), ids)
        assertEquals("new", (0 until once.length()).map { once.getJSONObject(it) }.first { it.getString("id") == "a" }.getString("text"))
    }

    // ---- private file store -----------------------------------------------------------------
    @Test fun privateStoreRoundTripsAtomicallyAndRefusesNonPrivateNames() {
        val store = RumiPrivateFileStore(File(tmp.root, "rumi-private"))
        assertEquals("[]", store.read("chat"))
        assertTrue(store.write("chat", """[{"id":"1","text":"hi"}]"""))
        assertTrue(store.read("chat").contains("\"hi\""))
        assertFalse(File(tmp.root, "rumi-private/chat.json.tmp").exists())
        assertThrows(IllegalArgumentException::class.java) { store.write("memories", "[]") }
        assertThrows(IllegalArgumentException::class.java) { store.read("../x") }
    }

    @Test fun wipeRemovesPrivateContent() {
        val dir = File(tmp.root, "rumi-private"); val store = RumiPrivateFileStore(dir)
        store.write("private", """[{"id":"1","text":"very private note"}]"""); store.write("chat", """[{"id":"2","text":"chat"}]""")
        store.wipeAll()
        assertFalse(store.exists("private")); assertFalse(store.exists("chat"))
        assertTrue(dir.listFiles()?.none { it.readText().contains("very private note") } ?: true)
    }

    @Test fun normaliseValidatesShapeAndSize() {
        assertNotNull(RumiCollections.normalise("memories", """[{"id":"1","text":"x"}]"""))
        assertNull(RumiCollections.normalise("memories", """["not an object"]"""))
        assertNull(RumiCollections.normalise("settings", "[]")); assertNull(RumiCollections.normalise("nope", "[]"))
        assertNull(RumiCollections.normalise("chat", "x".repeat(RumiCollections.MAX_JSON_CHARS + 1)))
    }

    // ---- database migration (real SQLite via sqlite-jdbc) ------------------------------------
    @Test fun migrationAddsRumiDocsWithoutTouchingExistingRowsAndIsRepeatable() {
        val file = tmp.newFile("sheesh_phone.db")
        DriverManager.getConnection("jdbc:sqlite:${file.path}").use { c ->
            c.createStatement().use { s ->
                s.execute("CREATE TABLE kv_store (scope TEXT NOT NULL, k TEXT NOT NULL, v TEXT NOT NULL, updated_at INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(scope,k))")
                s.execute("INSERT INTO kv_store VALUES ('s','todos','[1,2,3]',1)")
                s.execute("PRAGMA user_version = 3")
                repeat(2) { s.execute(RumiSchema.CREATE_DOCS); s.execute(RumiSchema.CREATE_INDEX) } // upgrade path runs onCreate(IF NOT EXISTS)
                s.execute("PRAGMA user_version = ${RumiSchema.DB_VERSION}")
            }
            c.createStatement().use { s ->
                s.executeQuery("SELECT v FROM kv_store WHERE k='todos'").use { assertTrue(it.next()); assertEquals("[1,2,3]", it.getString(1)) }
                s.executeQuery("SELECT count(*) FROM rumi_docs").use { assertTrue(it.next()); assertEquals(0, it.getInt(1)) }
            }
        }
    }

    @Test fun deletedMemoryTextIsOverwrittenInTheDatabaseFile() {
        val file = tmp.newFile("sheesh2.db"); val secret = "UNIQUE-SECRET-MEMORY-TEXT-8472"
        DriverManager.getConnection("jdbc:sqlite:${file.path}").use { c ->
            c.createStatement().use { s ->
                s.execute("PRAGMA journal_mode = DELETE"); s.execute("PRAGMA secure_delete = ON"); s.execute(RumiSchema.CREATE_DOCS)
                for ((id, json) in RumiSchema.toRows("memories", """[{"id":"m1","text":"$secret"}]""")) s.execute("INSERT INTO rumi_docs VALUES ('memories','$id','${json.replace("'", "''")}',1)")
                assertTrue(String(file.readBytes(), Charsets.ISO_8859_1).contains(secret))
                s.execute("DELETE FROM rumi_docs WHERE collection='memories'")
            }
        }
        assertFalse("deleted content must not remain in the db file", String(file.readBytes(), Charsets.ISO_8859_1).contains(secret))
    }

    // ---- exact alarms / duplicate delivery ---------------------------------------------------
    @Test fun alarmPolicyFallsBackWhenExactIsDeniedOnAndroid12Plus() {
        assertEquals(RumiExactAlarmPolicy.Mode.EXACT, RumiExactAlarmPolicy.decide(34, true))
        assertEquals(RumiExactAlarmPolicy.Mode.INEXACT_FALLBACK, RumiExactAlarmPolicy.decide(34, false))
        assertEquals(RumiExactAlarmPolicy.Mode.EXACT, RumiExactAlarmPolicy.decide(30, false))
        val d = RumiExactAlarmPolicy.describe(34, false)
        assertTrue(d.getBoolean("needsSettingsGrant")); assertFalse(d.getBoolean("exactAlarms")); assertTrue(d.getBoolean("bestEffort"))
        assertTrue(d.getJSONArray("caveats").toString().contains("force-stop"))
    }

    @Test fun deliveryLedgerClaimsExactlyOnceUnderConcurrentAlarmAndWorkerPaths() {
        val seen = HashSet<String>()
        val ledger = RumiDeliveryLedger(object : RumiClaimStore { @Synchronized override fun putIfAbsent(key: String) = seen.add(key) })
        val wins = AtomicInteger(0); val pool = Executors.newFixedThreadPool(8); val go = CountDownLatch(1)
        repeat(8) { pool.execute { go.await(); if (ledger.claim("acct", "task:1", 3)) wins.incrementAndGet() } }
        go.countDown(); pool.shutdown(); pool.awaitTermination(5, java.util.concurrent.TimeUnit.SECONDS)
        assertEquals(1, wins.get())
        assertTrue("a rescheduled generation is a new delivery", ledger.claim("acct", "task:1", 4))
        assertTrue(ledger.claim("acct", "task:2", 3))
    }

    @Test fun manifestDeclaresExactAlarmPermissionAndReceiver() {
        val m = listOf("src/main/AndroidManifest.xml", "app/src/main/AndroidManifest.xml").map { File(it) }.first { it.exists() }.readText()
        assertTrue(m.contains("android.permission.SCHEDULE_EXACT_ALARM")); assertTrue(m.contains(".RumiAlarmReceiver"))
        assertTrue(m.contains("SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED"))
    }
}
