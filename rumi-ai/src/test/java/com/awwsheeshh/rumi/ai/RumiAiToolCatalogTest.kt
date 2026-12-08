package com.awwsheeshh.rumi.ai

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Tool-contract tests.
 *
 * Requirement: the model's function-calling behaviour must be validated before
 * Rumi's application tools are wired in, and the shipped tool set must be
 * read-only. These tests pin both halves: the schemas are exactly the JSON the
 * model receives, execution is gated by an allow-list, and every result is valid
 * JSON built from host data.
 *
 * They run against [RumiAiToolCatalog], which has no LiteRT-LM types. That is a
 * hard requirement, not tidiness: the LiteRT-LM classes are Java 21 bytecode, so
 * a test that loaded `RumiAiTools` failed with UnsupportedClassVersionError on
 * the Java 17 unit-test JVM while proving nothing about the tools.
 */
class RumiAiToolCatalogTest {

    // open: two tests subclass it to inject a throwing provider and a null value.
    private open class FakeProvider(
        val reminders: List<Map<String, Any?>> = listOf(
            mapOf("title" to "Drink water", "when" to "09:00", "enabled" to true),
            mapOf("title" to "Old habit", "when" to "07:00", "enabled" to false)
        )
    ) : RumiAiToolCatalog.DataProvider {
        var calls = mutableListOf<String>()

        override fun currentDateTime(): Map<String, String> {
            calls += "currentDateTime"
            return linkedMapOf("iso" to "2026-12-07T21:15:00", "timeZone" to "Asia/Kolkata", "dayOfWeek" to "Sunday")
        }

        override fun dailyCheckInState(): Map<String, Any?> {
            calls += "dailyCheckInState"
            return linkedMapOf("source" to "native_scheduler", "today" to "2026-12-07", "pendingReportCount" to 0)
        }

        override fun reminders(): List<Map<String, Any?>> {
            calls += "reminders"
            return reminders
        }

        // Round-14 snapshot-backed providers: the fake mirrors the contract the
        // plugin implements over the synced SharedPreferences snapshot.
        val openTasks: List<Map<String, Any?>> = listOf(
            mapOf("title" to "buy oats", "due" to null),
            mapOf("title" to "call mum", "due" to "2026-12-08")
        )
        val goals: List<Map<String, Any?>> = listOf(mapOf("title" to "NEET prep", "done" to false))
        val habits: List<Map<String, Any?>> = listOf(mapOf("title" to "water", "doneToday" to true, "streak" to 4))
        val memories: List<Map<String, Any?>> = listOf(mapOf("text" to "im neet aspirant", "pinned" to true))

        override fun openTasks(): List<Map<String, Any?>> {
            calls += "openTasks"
            return openTasks
        }

        override fun goals(): List<Map<String, Any?>> {
            calls += "goals"
            return goals
        }

        override fun habits(): List<Map<String, Any?>> {
            calls += "habits"
            return habits
        }

        override fun publicMemories(): List<Map<String, Any?>> {
            calls += "publicMemories"
            return memories
        }

        override fun studyToday(): Map<String, Any?> {
            calls += "studyToday"
            return linkedMapOf("sessionsToday" to 1, "minutesToday" to 25, "focusActive" to false)
        }

        override fun focusStatus(): Map<String, Any?> {
            calls += "focusStatus"
            return linkedMapOf("studyMode" to true, "manualStudyMode" to false)
        }

        override fun companionStatus(): Map<String, Any?> {
            calls += "companionStatus"
            return linkedMapOf("enabled" to true, "hidden" to false, "sleeping" to false, "mood" to "love")
        }

        override fun deviceInfo(): Map<String, Any?> {
            calls += "deviceInfo"
            return linkedMapOf("model" to "CPH2757", "primaryAbi" to "arm64-v8a", "processors" to 8)
        }
    }

    /**
     * Executes through the catalog, exactly as RumiAiTools' OpenApiTool binding
     * does, so the tests cover the same code path the model triggers.
     */
    private class Bound(val provider: RumiAiToolCatalog.DataProvider = FakeProvider()) {
        fun descriptions(): List<String> = RumiAiToolCatalog.descriptions()
        fun names(): List<String> = RumiAiToolCatalog.NAMES
        fun execute(name: String, argumentsJson: String) = RumiAiToolCatalog.execute(name, argumentsJson, provider)
    }

    private fun tools(provider: RumiAiToolCatalog.DataProvider = FakeProvider()) = Bound(provider)

    // ------------------------------------------------------------- schemas

    @Test
    fun everyToolDescriptionIsValidOpenApiStyleJson() {
        val descriptions = tools().descriptions()
        assertEquals("One schema per tool.", 11, descriptions.size)
        descriptions.forEach { raw ->
            val schema = JSONObject(raw)
            val name = schema.optString("name")
            assertTrue("Schema name must be snake_case: '$name'", name.matches(Regex("[a-z][a-z0-9_]*")))
            assertTrue("Schema '$name' needs a description.", schema.optString("description").isNotBlank())
            val params = schema.optJSONObject("parameters")
            assertNotNull("Schema '$name' needs a parameters object.", params)
            assertEquals("object", params?.optString("type"))
            assertNotNull("Schema '$name' needs properties.", params?.optJSONObject("properties"))
            assertNotNull("Schema '$name' needs a required array.", params?.optJSONArray("required"))
        }
    }

    @Test
    fun schemasDeclareTheSameNamesAsTheAllowList() {
        val declared = tools().descriptions().map { JSONObject(it).getString("name") }
        assertEquals(declared.sorted(), RumiAiToolCatalog.ALLOWED_TOOLS.sorted())
        assertEquals(declared.sorted(), tools().names().sorted())
        assertEquals(declared.sorted(), RumiAiToolCatalog.NAMES.sorted())
    }

    @Test
    fun onlyTwoReadOnlyToolsTakeAParameterAndBothAreBounded() {
        // list_reminders' includeDisabled and search_memories' query are the
        // only knobs a model gets; everything else is a plain read.
        val withParams = tools().descriptions()
            .map { JSONObject(it) }
            .filter { it.getJSONObject("parameters").getJSONObject("properties").length() > 0 }
            .map { it.getString("name") }
        assertEquals(listOf("list_reminders", "search_memories"), withParams.sorted())
    }

    @Test
    fun everyDescriptionStatesThatTheToolIsReadOnly() {
        tools().descriptions().forEach { raw ->
            val schema = JSONObject(raw)
            assertTrue(
                "Tool '${schema.optString("name")}' must say it cannot change anything, " +
                    "so the model does not promise the user an action it cannot perform.",
                schema.optString("description").contains("Read", ignoreCase = true)
            )
        }
    }

    // -------------------------------------------------------- allow-listing

    @Test
    fun sideEffectingNamesAreRefused() {
        val provider = FakeProvider()
        val t = tools(provider)
        listOf(
            "set_mood",
            "delete_all_data",
            "send_message",
            "create_reminder",
            "toggle_study_mode",
            "hide_companion",
            "get_current_date_time ", // a padded name is not the same tool
            "GET_CURRENT_DATE_TIME",
            ""
        ).forEach { name ->
            val result = t.execute(name, "{}")
            assertFalse("'$name' must be refused.", result.ok)
            assertEquals("", result.json)
            assertTrue(result.error.contains(name.trim().ifEmpty { "''" }) || result.error.isNotBlank())
        }
        assertTrue("Refusing must not read any host data.", provider.calls.isEmpty())
    }

    @Test
    fun allowListContainsNoWriteShapedTool() {
        val verbs = listOf("set", "create", "delete", "update", "send", "toggle", "hide", "start", "stop", "open")
        RumiAiToolCatalog.ALLOWED_TOOLS.forEach { name ->
            verbs.forEach { verb ->
                assertFalse(
                    "Read-only tool set must not expose '$name' (starts with the write verb '$verb').",
                    name.startsWith("${verb}_")
                )
            }
        }
        assertEquals("Exactly the eleven read-only tools.", 11, RumiAiToolCatalog.ALLOWED_TOOLS.size)
    }

    // ----------------------------------------------------------- execution

    @Test
    fun eachAllowedToolReturnsHostDataAsJson() {
        val provider = FakeProvider()
        val t = tools(provider)
        val expectations = mapOf(
            "get_current_date_time" to "Asia/Kolkata",
            "get_daily_checkin_state" to "native_scheduler",
            "get_focus_status" to "studyMode",
            "get_companion_status" to "love",
            "get_device_info" to "CPH2757"
        )
        expectations.forEach { (name, needle) ->
            val result = t.execute(name, "{}")
            assertTrue("$name failed: ${result.error}", result.ok)
            val parsed = JSONObject(result.json) // throws if the payload is not JSON
            assertTrue("$name result must contain '$needle'", result.json.contains(needle))
            assertNotNull(parsed)
        }
        assertTrue(t.execute("list_reminders", "{}").ok)
        assertEquals(6, provider.calls.size)
    }

    @Test
    fun remindersHideDisabledEntriesUnlessAsked() {
        val t = tools(FakeProvider())

        val defaultPayload = JSONObject(t.execute("list_reminders", "{}").json)
        assertEquals(1, defaultPayload.getInt("count"))
        assertEquals("Drink water", defaultPayload.getJSONArray("reminders").getJSONObject(0).getString("title"))

        val explicitFalse = JSONObject(t.execute("list_reminders", """{"includeDisabled":false}""").json)
        assertEquals(1, explicitFalse.getInt("count"))

        val withDisabled = JSONObject(t.execute("list_reminders", """{"includeDisabled":true}""").json)
        assertEquals(2, withDisabled.getInt("count"))
        val titles = withDisabled.getJSONArray("reminders").let { arr: JSONArray ->
            (0 until arr.length()).map { arr.getJSONObject(it).getString("title") }
        }
        assertEquals(listOf("Drink water", "Old habit"), titles)
    }

    @Test
    fun malformedArgumentsFallBackToTheDefaultInsteadOfThrowing() {
        val t = tools(FakeProvider())
        listOf("", "not json", "{", """{"includeDisabled":"yes"}""", "null").forEach { args ->
            val result = t.execute("list_reminders", args)
            assertTrue("Arguments '$args' must not break the tool: ${result.error}", result.ok)
            assertTrue(result.json.contains("\"count\""))
        }
    }

    @Test
    fun theSnapshotToolsAnswerFromSyncedDataAndSaySoWhenThereIsNone() {
        val r = tools(FakeProvider()).execute("list_open_tasks", "{}")
        assertTrue(r.ok)
        val tasks = JSONObject(r.json)
        assertEquals(2, tasks.getInt("count"))
        assertEquals("buy oats", tasks.getJSONArray("openTasks").getJSONObject(0).getString("title"))

        val overview = JSONObject(tools(FakeProvider()).execute("get_today_overview", "{}").json)
        assertEquals(2, overview.getInt("openTaskCount"))
        assertEquals(1, overview.getInt("habitsDoneToday"))
        assertEquals(25, overview.getJSONObject("studyToday").getInt("minutesToday"))

        val habits = JSONObject(tools(FakeProvider()).execute("get_habit_status", "{}").json)
        assertEquals(4, habits.getJSONArray("habits").getJSONObject(0).getInt("streak"))

        val goals = JSONObject(tools(FakeProvider()).execute("get_goal_progress", "{}").json)
        assertEquals("NEET prep", goals.getJSONArray("goals").getJSONObject(0).getString("title"))

        val hit = JSONObject(tools(FakeProvider()).execute("search_memories", "{\"query\": \"aspirant\"}").json)
        assertEquals(1, hit.getInt("count"))
        assertEquals("im neet aspirant", hit.getJSONArray("memories").getJSONObject(0).getString("text"))

        val blank = tools(FakeProvider()).execute("search_memories", "{\"query\": \" \"}")
        assertFalse("A blank query must be refused, not answered with everything.", blank.ok)

        val empty = tools(object : FakeProvider() {
            override fun openTasks() = emptyList<Map<String, Any?>>()
            override fun goals() = emptyList<Map<String, Any?>>()
            override fun habits() = emptyList<Map<String, Any?>>()
            override fun publicMemories() = emptyList<Map<String, Any?>>()
        }).execute("get_today_overview", "{}")
        assertTrue("No snapshot data must still be a successful, honest zero.", empty.ok)
        assertEquals(0, JSONObject(empty.json).getInt("openTaskCount"))
    }

    @Test
    fun aProviderFailureIsReportedAsAToolErrorTheModelCanRead() {
        val broken = object : FakeProvider() {
            override fun deviceInfo(): Map<String, Any?> = throw IllegalStateException("host data unavailable")
        }
        val result = tools(broken).execute("get_device_info", "{}")
        assertFalse(result.ok)
        assertEquals("", result.json)
        assertTrue(
            "The error must name the failure so the model can tell the user " +
                "instead of inventing an answer: ${result.error}",
            result.error.contains("IllegalStateException") && result.error.contains("host data unavailable")
        )
    }

    @Test
    fun nullValuesAreEncodedAsJsonNullRatherThanDropped() {
        val provider = object : FakeProvider() {
            override fun companionStatus(): Map<String, Any?> = linkedMapOf("mood" to null, "enabled" to true)
        }
        val json = JSONObject(tools(provider).execute("get_companion_status", "{}").json)
        assertTrue("mood must be present.", json.has("mood"))
        assertTrue("mood must be JSON null.", json.isNull("mood"))
        assertTrue(json.getBoolean("enabled"))
    }

    @Test
    fun parseBooleanFallsBackToTheDefaultForMissingOrBlankInput() {
        assertTrue(RumiAiToolCatalog.parseBoolean(null, "includeDisabled", true))
        assertTrue(RumiAiToolCatalog.parseBoolean("", "includeDisabled", true))
        assertFalse(RumiAiToolCatalog.parseBoolean("   ", "includeDisabled", false))
        assertTrue(
            "A present key must win over the default (real org.json is on the " +
                "unit-test classpath, so this parses rather than stubbing out).",
            RumiAiToolCatalog.parseBoolean("""{"includeDisabled":true}""", "includeDisabled", false)
        )
        assertFalse(RumiAiToolCatalog.parseBoolean("""{"other":true}""", "includeDisabled", false))
    }
}
