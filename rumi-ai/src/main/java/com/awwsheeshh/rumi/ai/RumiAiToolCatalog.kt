package com.awwsheeshh.rumi.ai

import org.json.JSONArray
import org.json.JSONObject

/**
 * The read-only tool contract: what the model is offered, what may run, and what
 * comes back.
 *
 * Deliberately free of any LiteRT-LM type. [RumiAiTools] is the thin adapter that
 * binds this catalog to the runtime's `OpenApiTool` interface. Keeping the two
 * apart is what makes the contract testable on a plain JVM — and that is not a
 * stylistic preference: LiteRT-LM's classes are compiled to Java 21 bytecode, so
 * a unit test that merely loads them dies with `UnsupportedClassVersionError` on
 * a Java 17 test JVM without proving anything about the tools.
 *
 * Everything here is *reads*. Tool calling with a 2/4/8-bit quantized on-device
 * model has not been validated on the target hardware yet, and a hallucinated
 * argument to a write action (create a reminder, add a to-do, toggle Study Mode)
 * has real consequences. Read-only tools are also enough to prove the
 * function-calling path end to end.
 */
object RumiAiToolCatalog {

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

    /** Outcome of a validated tool call: either JSON for the model, or an error. */
    data class ToolResult(val ok: Boolean, val json: String, val error: String)

    /** The six tools, in the order the model sees them. */
    val NAMES: List<String> = listOf(
        "get_current_date_time",
        "get_daily_checkin_state",
        "list_reminders",
        "get_focus_status",
        "get_companion_status",
        "get_device_info"
    )

    /** Only these may ever be executed. Adding a name here is a design change. */
    val ALLOWED_TOOLS: Set<String> = NAMES.toSet()

    fun isAllowed(name: String): Boolean = ALLOWED_TOOLS.contains(name)

    /**
     * The schemas exactly as the model receives them.
     *
     * Explicit JSON rather than `@Tool`-annotated Kotlin functions on purpose:
     * the annotation path resolves signatures through kotlin-reflect, and this
     * app's minify/ProGuard posture makes an auditable schema the safer choice.
     * Both are supported by LiteRT-LM 0.18.0.
     */
    private val SCHEMAS: Map<String, String> = linkedMapOf(
        "get_current_date_time" to """
            {"name":"get_current_date_time",
             "description":"Read the current local date, time and time zone of this device. Use this whenever the user refers to today, tonight, a weekday or a relative time. Read-only.",
             "parameters":{"type":"object","properties":{},"required":[]}}
        """.trimIndent(),
        "get_daily_checkin_state" to """
            {"name":"get_daily_checkin_state",
             "description":"Read the state of today's Rumi daily check-in: whether it was completed, the recorded mood and the last entry text. Read-only.",
             "parameters":{"type":"object","properties":{},"required":[]}}
        """.trimIndent(),
        "list_reminders" to """
            {"name":"list_reminders",
             "description":"List the user's reminders with their titles, scheduled times and enabled state. Read-only: this cannot create, edit or delete a reminder.",
             "parameters":{"type":"object","properties":{
                "includeDisabled":{"type":"boolean","description":"Also return reminders the user turned off. Default: false."}},
                "required":[]}}
        """.trimIndent(),
        "get_focus_status" to """
            {"name":"get_focus_status",
             "description":"Read whether Study Mode / Re-Focus is currently active and its configuration. Read-only: this cannot change focus state.",
             "parameters":{"type":"object","properties":{},"required":[]}}
        """.trimIndent(),
        "get_companion_status" to """
            {"name":"get_companion_status",
             "description":"Read the Rumi companion overlay status: running, hidden, sleeping and current mood. Read-only: this cannot pet, feed or hide Rumi.",
             "parameters":{"type":"object","properties":{},"required":[]}}
        """.trimIndent(),
        "get_device_info" to """
            {"name":"get_device_info",
             "description":"Read this device's Android version, ABI, chipset and memory facts as detected locally. Read-only.",
             "parameters":{"type":"object","properties":{},"required":[]}}
        """.trimIndent()
    )

    /** Every schema, in [NAMES] order. */
    fun descriptions(): List<String> = NAMES.map { SCHEMAS.getValue(it) }

    /** One schema, for binding a single `OpenApiTool`. */
    fun descriptionFor(name: String): String = SCHEMAS.getValue(name)

    /**
     * Executes a validated tool call and returns its JSON result.
     *
     * An unknown or write-shaped name is refused rather than passed on: with
     * `automaticToolCalling = false` the app is the gatekeeper, so a model that
     * invents a tool gets an explicit error it can read, not a silent no-op.
     */
    fun execute(name: String, argumentsJson: String, provider: DataProvider): ToolResult {
        if (!isAllowed(name)) {
            return ToolResult(
                false,
                "",
                "Tool '$name' is not permitted. This integration exposes read-only tools: " +
                    NAMES.joinToString() + "."
            )
        }
        return try {
            val result = when (name) {
                "get_current_date_time" -> json(provider.currentDateTime())
                "get_daily_checkin_state" -> json(provider.dailyCheckInState())
                "list_reminders" -> {
                    val includeDisabled = parseBoolean(argumentsJson, "includeDisabled", false)
                    val all = provider.reminders()
                    val filtered = if (includeDisabled) all else all.filter { it["enabled"] != false }
                    json(mapOf("count" to filtered.size, "reminders" to filtered))
                }
                "get_focus_status" -> json(provider.focusStatus())
                "get_companion_status" -> json(provider.companionStatus())
                "get_device_info" -> json(provider.deviceInfo())
                else -> return ToolResult(
                    false,
                    "",
                    "Unknown tool '$name'. Available: ${NAMES.joinToString()}."
                )
            }
            ToolResult(true, result, "")
        } catch (t: Throwable) {
            // The model sees this text, so it must say what went wrong rather
            // than leaving the model to invent an answer for the user.
            ToolResult(false, "", "${t.javaClass.simpleName}: ${t.message ?: "tool execution failed"}")
        }
    }

    /** Reads a boolean argument, falling back to [default] on any bad input. */
    fun parseBoolean(paramsJson: String?, key: String, default: Boolean): Boolean {
        if (paramsJson.isNullOrBlank()) return default
        return try {
            val obj = JSONObject(paramsJson)
            if (obj.has(key)) obj.optBoolean(key, default) else default
        } catch (_: Throwable) {
            default
        }
    }

    /** Refusal payload for the rare case the runtime calls a tool itself. */
    fun errorJson(message: String): String = JSONObject().put("error", message).toString()

    private fun json(value: Any?): String = toJsonElement(value).toString()

    /**
     * Minimal Map/List/primitive -> JSON encoder.
     *
     * `org.json` is on the Android classpath already, and writing this out keeps
     * tool results independent of Gson's reflection over Kotlin data classes
     * (which ProGuard can break).
     */
    private fun toJsonElement(value: Any?): Any = when (value) {
        null -> JSONObject.NULL
        is Map<*, *> -> JSONObject().apply {
            for ((k, v) in value) put(k?.toString() ?: "null", wrap(toJsonElement(v)))
        }
        is List<*> -> JSONArray().apply {
            for (v in value) put(wrap(toJsonElement(v)))
        }
        is Boolean, is Int, is Long, is Double, is Float -> value
        is JSONObject, is JSONArray -> value
        else -> value.toString()
    }

    private fun wrap(value: Any?): Any = value ?: JSONObject.NULL
}
