package com.awwsheeshh.rumi.ai

import com.google.ai.edge.litertlm.OpenApiTool
import com.google.ai.edge.litertlm.ToolProvider
import com.google.ai.edge.litertlm.tool
import org.json.JSONObject

/**
 * Read-only tools Rumi's local model may call.
 *
 * Deliberately restricted to *reads*. Tool calling with a 2-bit/4-bit/8-bit
 * quantized on-device model has not been validated on the target hardware yet,
 * and a hallucinated argument to a write action (create a reminder, add a
 * to-do, toggle Study Mode) has real consequences. So this first integration
 * exposes only tools that cannot change anything, which is also enough to prove
 * the function-calling path end to end.
 *
 * Data is supplied by the host app through [DataProvider], so this module never
 * reaches into :app's internals and stays independently compilable.
 *
 * Tools are declared with [OpenApiTool] rather than `@Tool`-annotated Kotlin
 * functions on purpose: the annotation path resolves signatures through
 * kotlin-reflect, and this app's `minifyEnabled`/ProGuard posture makes an
 * explicit JSON schema the more auditable choice. Both are supported by
 * LiteRT-LM 0.18.0.
 */
class RumiAiTools(private val provider: DataProvider) {

    /** Host-app data source. Every method must be side-effect free. */
    interface DataProvider {
        /** ISO-8601 local date/time plus the device time zone id. */
        fun currentDateTime(): Map<String, String>

        /** Today's daily check-in state (done/missed, mood, last entry). */
        fun dailyCheckInState(): Map<String, Any?>

        /** Upcoming reminders: title, when, whether enabled. */
        fun reminders(): List<Map<String, Any?>>

        /** Study Mode / Re-Focus status. */
        fun focusStatus(): Map<String, Any?>

        /** Rumi companion status (running, hidden, sleeping, mood). */
        fun companionStatus(): Map<String, Any?>

        /** Device facts already collected for the verification report. */
        fun deviceInfo(): Map<String, Any?>
    }

    private val clock = object : OpenApiTool {
        override fun getToolDescriptionJsonString(): String = """
            {"name":"get_current_date_time",
             "description":"Read the current local date, time and time zone of this device. Use this whenever the user refers to today, tonight, a weekday or a relative time. Read-only.",
             "parameters":{"type":"object","properties":{},"required":[]}}
        """.trimIndent()

        override fun execute(paramsJsonString: String): String = json(provider.currentDateTime())
    }

    private val daily = object : OpenApiTool {
        override fun getToolDescriptionJsonString(): String = """
            {"name":"get_daily_checkin_state",
             "description":"Read the state of today's Rumi daily check-in: whether it was completed, the recorded mood and the last entry text. Read-only.",
             "parameters":{"type":"object","properties":{},"required":[]}}
        """.trimIndent()

        override fun execute(paramsJsonString: String): String = json(provider.dailyCheckInState())
    }

    private val reminders = object : OpenApiTool {
        override fun getToolDescriptionJsonString(): String = """
            {"name":"list_reminders",
             "description":"List the user's reminders with their titles, scheduled times and enabled state. Read-only: this cannot create, edit or delete a reminder.",
             "parameters":{"type":"object","properties":{
                "includeDisabled":{"type":"boolean","description":"Also return reminders the user turned off. Default: false."}},
                "required":[]}}
        """.trimIndent()

        override fun execute(paramsJsonString: String): String {
            val includeDisabled = readBoolean(paramsJsonString, "includeDisabled", false)
            val all = provider.reminders()
            val filtered = if (includeDisabled) all else all.filter { it["enabled"] != false }
            return json(mapOf("count" to filtered.size, "reminders" to filtered))
        }
    }

    private val focus = object : OpenApiTool {
        override fun getToolDescriptionJsonString(): String = """
            {"name":"get_focus_status",
             "description":"Read whether Study Mode / Re-Focus is currently active and its configuration. Read-only: this cannot change focus state.",
             "parameters":{"type":"object","properties":{},"required":[]}}
        """.trimIndent()

        override fun execute(paramsJsonString: String): String = json(provider.focusStatus())
    }

    private val companion = object : OpenApiTool {
        override fun getToolDescriptionJsonString(): String = """
            {"name":"get_companion_status",
             "description":"Read the Rumi companion overlay status: running, hidden, sleeping and current mood. Read-only: this cannot pet, feed or hide Rumi.",
             "parameters":{"type":"object","properties":{},"required":[]}}
        """.trimIndent()

        override fun execute(paramsJsonString: String): String = json(provider.companionStatus())
    }

    private val device = object : OpenApiTool {
        override fun getToolDescriptionJsonString(): String = """
            {"name":"get_device_info",
             "description":"Read this device's Android version, ABI, chipset and memory facts as detected locally. Read-only.",
             "parameters":{"type":"object","properties":{},"required":[]}}
        """.trimIndent()

        override fun execute(paramsJsonString: String): String = json(provider.deviceInfo())
    }

    /**
     * The six tool schemas exactly as the model receives them.
     *
     * Exposed so the schemas can be shown in the diagnostics screen and, more
     * importantly, asserted by unit tests without loading any LiteRT-LM type.
     */
    fun descriptions(): List<String> = listOf(
        clock.getToolDescriptionJsonString(),
        daily.getToolDescriptionJsonString(),
        reminders.getToolDescriptionJsonString(),
        focus.getToolDescriptionJsonString(),
        companion.getToolDescriptionJsonString(),
        device.getToolDescriptionJsonString()
    )

    /** The registered tool set, in the order the model sees them. */
    fun providers(): List<ToolProvider> = listOf(
        tool(clock), tool(daily), tool(reminders), tool(focus), tool(companion), tool(device)
    )

    /** Names, for the UI and for validating a tool call before executing it. */
    fun names(): List<String> = listOf(
        "get_current_date_time",
        "get_daily_checkin_state",
        "list_reminders",
        "get_focus_status",
        "get_companion_status",
        "get_device_info"
    )

    /**
     * Executes a validated tool call and returns its JSON result.
     *
     * An unknown name is refused rather than passed on: with
     * `automaticToolCalling = false` the app is the gatekeeper, so a model that
     * invents a tool (or a write action that does not exist here) gets an
     * explicit error the model can see, not a silent no-op.
     */
    fun execute(name: String, argumentsJson: String): ToolResult {
        if (!Policy.isAllowed(name)) {
            return ToolResult(
                false,
                "",
                "Tool '$name' is not permitted. This integration exposes read-only tools: " +
                    names().joinToString() + "."
            )
        }
        return try {
            val result = when (name) {
                "get_current_date_time" -> clock.execute(argumentsJson)
                "get_daily_checkin_state" -> daily.execute(argumentsJson)
                "list_reminders" -> reminders.execute(argumentsJson)
                "get_focus_status" -> focus.execute(argumentsJson)
                "get_companion_status" -> companion.execute(argumentsJson)
                "get_device_info" -> device.execute(argumentsJson)
                else -> return ToolResult(
                    false,
                    "",
                    "Unknown tool '$name'. Available: ${names().joinToString()}."
                )
            }
            ToolResult(true, result, "")
        } catch (t: Throwable) {
            ToolResult(false, "", "${t.javaClass.simpleName}: ${t.message ?: "tool execution failed"}")
        }
    }

    data class ToolResult(val ok: Boolean, val json: String, val error: String)

    private fun readBoolean(paramsJson: String, key: String, default: Boolean): Boolean = try {
        val obj = JSONObject(paramsJson.ifBlank { "{}" })
        if (obj.has(key)) obj.optBoolean(key, default) else default
    } catch (_: Throwable) {
        default
    }

    private fun json(value: Any?): String = toJsonElement(value).toString()

    /**
     * Minimal Map/List/primitive -> JSON encoder.
     *
     * `org.json` is on the Android classpath already, and writing this out keeps
     * the tool results independent of Gson's reflection over Kotlin data classes
     * (which ProGuard can break).
     */
    private fun toJsonElement(value: Any?): Any = when (value) {
        null -> JSONObject.NULL
        is Map<*, *> -> JSONObject().apply {
            for ((k, v) in value) put(k?.toString() ?: "null", wrap(toJsonElement(v)))
        }
        is List<*> -> org.json.JSONArray().apply {
            for (v in value) put(wrap(toJsonElement(v)))
        }
        is Boolean, is Int, is Long, is Double, is Float -> value
        is JSONObject, is org.json.JSONArray -> value
        else -> value.toString()
    }

    private fun wrap(value: Any?): Any = value ?: JSONObject.NULL

    companion object {
        /** Tool names, available before a runtime exists (for status()). */
        val EMPTY_NAMES: List<String> = listOf(
            "get_current_date_time",
            "get_daily_checkin_state",
            "list_reminders",
            "get_focus_status",
            "get_companion_status",
            "get_device_info"
        )

        /**
         * Pure argument-parsing helpers, unit-testable without Android.
         */
        object Policy {
            /** Only these tools may ever be executed; writes are out of scope. */
            val ALLOWED_TOOLS: Set<String> = setOf(
                "get_current_date_time",
                "get_daily_checkin_state",
                "list_reminders",
                "get_focus_status",
                "get_companion_status",
                "get_device_info"
            )

            fun isAllowed(name: String): Boolean = ALLOWED_TOOLS.contains(name)

            fun parseBoolean(paramsJson: String?, key: String, default: Boolean): Boolean {
                if (paramsJson.isNullOrBlank()) return default
                return try {
                    val obj = JSONObject(paramsJson)
                    if (obj.has(key)) obj.optBoolean(key, default) else default
                } catch (_: Throwable) {
                    default
                }
            }
        }
    }
}
