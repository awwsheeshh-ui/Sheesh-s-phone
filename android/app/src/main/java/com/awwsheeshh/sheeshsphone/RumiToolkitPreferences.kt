package com.awwsheeshh.sheeshsphone

import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONObject

data class RumiToolkitActionDef(
    val id: String,
    val label: String,
    val iconKey: String,
    val accentHex: String,
    val opensSubmenu: Boolean = false,
    val isDefault: Boolean = false,
    val description: String = ""
)

data class RumiToolkitSlotConfig(
    val actionId: String,
    val enabled: Boolean = true
) {
    fun toJson(): JSONObject = JSONObject()
        .put("actionId", actionId)
        .put("enabled", enabled)

    companion object {
        fun fromJson(obj: JSONObject): RumiToolkitSlotConfig? {
            val id = obj.optString("actionId", "").trim()
            if (id.isEmpty()) return null
            return RumiToolkitSlotConfig(
                actionId = id,
                enabled = obj.optBoolean("enabled", true)
            )
        }
    }
}

/**
 * Persistent configuration for the six-action Orbi interaction panel and its optional app shortcut.
 */
object RumiToolkitPreferences {
    private const val PREFS_NAME = "rumi_overlay_prefs"
    private const val KEY_TOOLKIT_SLOTS = "toolkit_slots_v1"
    private const val KEY_OPEN_GESTURE = "toolkit_open_gesture"
    private const val KEY_QUICK_ACTION_ENABLED = "quick_action_enabled"
    private const val KEY_QUICK_ACTION_APP = "quick_action_app"

    const val ACTION_SCREENSHOT = "screenshot"
    const val ACTION_TODO = "todo"
    const val ACTION_HIDE = "hide"
    const val ACTION_PAT = "pat"
    const val ACTION_NOTE = "note"
    const val ACTION_QUICK_ACTION = "quick_action"
    const val ACTION_QUICK_NOTE = "quick_note"
    const val ACTION_LOCK_PHONE = "lock_phone"
    const val ACTION_BACK = "back"
    const val ACTION_FLASHLIGHT = "flashlight"
    const val ACTION_MEDIA = "media"

    // Additional configurable actions (Phase 7 & 8)
    const val ACTION_RUMI_PLAY = "rumi_play"
    const val ACTION_HOME = "home"
    const val ACTION_TIMER = "timer"
    const val ACTION_CLIPBOARD = "clipboard"
    const val ACTION_VOLUME = "volume"
    const val ACTION_OPEN_APP = "open_app"
    const val ACTION_CONNECTIVITY = "connectivity"
    const val ACTION_OPEN_CAMERA = "open_camera"

    val ACTION_CATALOG: List<RumiToolkitActionDef> = listOf(
        RumiToolkitActionDef(ACTION_SCREENSHOT, "Screenshot", "camera", "#F2B96F", false, true, "Capture the current screen and show the Orbi camera reaction"),
        RumiToolkitActionDef(ACTION_TODO, "To-do", "todo", "#80D1B1", false, true, "Open To-do inside Shyt Lyf"),
        RumiToolkitActionDef(ACTION_HIDE, "Hide", "hide", "#A8B5D8", false, true, "Hide the floating Orbi"),
        RumiToolkitActionDef(ACTION_PAT, "Pat", "pat", "#F08DB4", false, true, "Give the selected Orbi a pat"),
        RumiToolkitActionDef(ACTION_NOTE, "Note", "note", "#B9A5F4", false, true, "Open Notes in Sheesh's Phone"),
        RumiToolkitActionDef(ACTION_QUICK_ACTION, "Quick action", "quick", "#F1D16F", false, true, "Launch the app selected in Orbies settings")
    )

    /** All launchable app routes exposed by the Sheesh's Phone launcher. */
    val QUICK_ACTION_APPS: List<Pair<String, String>> = listOf(
        "gallery" to "Gallery",
        "music" to "Music",
        "musicV2" to "Music v2",
        "appstore" to "Store",
        "toolbox" to "Toolbox",
        "notes" to "Notes",
        "journal" to "Journal",
        "sheeshLyf" to "Sheesh's Lyf",
        "sheeshLyf2" to "Sheesh's Lyf 2",
        "widgets" to "Widgets",
        "calculator" to "Calculator",
        "clock" to "Clock",
        "todo" to "To-do",
        "shytlyf" to "Shyt Lyf",
        "settings" to "Settings",
        "rumiHome" to "Orbies",
        "goals" to "Goals",
        "refocus" to "Re-Focus",
        "records" to "Records",
        "browser" to "Browser",
        "rumiDaily" to "Daily check-in",
        "rumiAi" to "Rumi AI",
        "geminiRumi" to "Gemini Rumi",
        "claudeRumi" to "Claude Rumi"
    )
    val DEFAULT_SLOT_IDS: List<String> = listOf(
        ACTION_SCREENSHOT,
        ACTION_TODO,
        ACTION_HIDE,
        ACTION_PAT,
        ACTION_NOTE,
        ACTION_QUICK_ACTION
    )

    fun defaultSlots(): List<RumiToolkitSlotConfig> =
        DEFAULT_SLOT_IDS.map { RumiToolkitSlotConfig(actionId = it, enabled = true) }

    fun getActionDef(actionId: String): RumiToolkitActionDef? =
        ACTION_CATALOG.firstOrNull { it.id == actionId }

    fun isKnownAction(actionId: String): Boolean = getActionDef(actionId) != null

    fun parseSlotsJson(raw: String?): List<RumiToolkitSlotConfig> {
        if (raw.isNullOrBlank()) return defaultSlots()
        val trimmed = raw.trim()
        if (!trimmed.startsWith("[") || !trimmed.endsWith("]")) return defaultSlots()
        val parsed = mutableListOf<RumiToolkitSlotConfig>()
        val objRegex = Regex("""\{[^{}]*\}""")
        val idRegex = Regex(""""actionId"\s*:\s*"([^"]+)"""")
        val enRegex = Regex(""""enabled"\s*:\s*(true|false)""")
        for (match in objRegex.findAll(trimmed)) {
            val block = match.value
            val id = idRegex.find(block)?.groupValues?.getOrNull(1)?.trim() ?: continue
            if (!isKnownAction(id)) continue
            val enabled = enRegex.find(block)?.groupValues?.getOrNull(1)?.toBooleanStrictOrNull() ?: true
            parsed.add(RumiToolkitSlotConfig(actionId = id, enabled = enabled))
        }
        val required = DEFAULT_SLOT_IDS.toSet()
        val complete = parsed.size == DEFAULT_SLOT_IDS.size && parsed.map { it.actionId }.toSet() == required
        return if (!complete) defaultSlots() else DEFAULT_SLOT_IDS.map { id -> parsed.first { it.actionId == id } }
    }

    fun serializeSlotsJson(slots: List<RumiToolkitSlotConfig>): String {
        return slots.joinToString(prefix = "[", postfix = "]", separator = ",") { slot ->
            val safeId = slot.actionId.replace("\"", "")
            """{"actionId":"$safeId","enabled":${slot.enabled}}"""
        }
    }

    fun reorderSlots(slots: List<RumiToolkitSlotConfig>, fromIndex: Int, toIndex: Int): List<RumiToolkitSlotConfig> {
        if (fromIndex !in slots.indices || toIndex !in slots.indices || fromIndex == toIndex) return slots
        val copy = slots.toMutableList()
        val item = copy.removeAt(fromIndex)
        copy.add(toIndex, item)
        return copy
    }

    fun assignSlot(slots: List<RumiToolkitSlotConfig>, index: Int, actionId: String): List<RumiToolkitSlotConfig> {
        if (index !in slots.indices || !isKnownAction(actionId)) return slots
        return slots.mapIndexed { i, slot ->
            if (i == index) slot.copy(actionId = actionId) else slot
        }
    }

    fun setSlotEnabled(slots: List<RumiToolkitSlotConfig>, index: Int, enabled: Boolean): List<RumiToolkitSlotConfig> {
        if (index !in slots.indices) return slots
        return slots.mapIndexed { i, slot ->
            if (i == index) slot.copy(enabled = enabled) else slot
        }
    }

    private fun prefs(ctx: Context): SharedPreferences =
        ctx.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun getSlots(ctx: Context): List<RumiToolkitSlotConfig> {
        val stored = parseSlotsJson(prefs(ctx).getString(KEY_TOOLKIT_SLOTS, null))
        val required = DEFAULT_SLOT_IDS.toSet()
        val valid = stored.size == DEFAULT_SLOT_IDS.size && stored.map { it.actionId }.toSet() == required
        if (!valid) {
            val defaults = defaultSlots()
            saveSlots(ctx, defaults)
            return defaults
        }
        return DEFAULT_SLOT_IDS.map { id -> stored.first { it.actionId == id } }
    }

    fun getActiveSlots(ctx: Context): List<RumiToolkitSlotConfig> {
        val all = getSlots(ctx).filter { it.enabled && isKnownAction(it.actionId) }
        return if (all.isEmpty()) defaultSlots() else all
    }

    fun saveSlots(ctx: Context, slots: List<RumiToolkitSlotConfig>) {
        val sanitized = slots.filter { isKnownAction(it.actionId) }
        val toSave = if (sanitized.isEmpty()) defaultSlots() else sanitized
        prefs(ctx).edit().putString(KEY_TOOLKIT_SLOTS, serializeSlotsJson(toSave)).apply()
    }

    fun isQuickActionEnabled(ctx: Context): Boolean =
        prefs(ctx).getBoolean(KEY_QUICK_ACTION_ENABLED, true)

    fun getQuickActionApp(ctx: Context): String {
        val stored = prefs(ctx).getString(KEY_QUICK_ACTION_APP, "gallery") ?: "gallery"
        return if (isValidQuickActionApp(ctx, stored)) stored else "gallery"
    }

    fun isValidQuickActionApp(appId: String): Boolean =
        QUICK_ACTION_APPS.any { it.first == appId }

    fun isValidQuickActionApp(ctx: Context, appId: String): Boolean {
        if (isValidQuickActionApp(appId)) return true
        if (!appId.startsWith("package:")) return false
        val packageName = appId.removePrefix("package:").trim()
        if (packageName.isEmpty() || packageName == ctx.packageName) return false
        return try { ctx.packageManager.getLaunchIntentForPackage(packageName) != null } catch (_: Exception) { false }
    }

    fun getQuickActionApps(ctx: Context): JSONArray {
        val apps = JSONArray()
        QUICK_ACTION_APPS.forEach { (id, label) ->
            apps.put(JSONObject().put("id", id).put("label", label).put("source", "phone"))
        }
        val launcherIntent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        val external = try {
            @Suppress("DEPRECATION")
            ctx.packageManager.queryIntentActivities(launcherIntent, 0)
                .mapNotNull { info ->
                    val pkg = info.activityInfo?.packageName ?: return@mapNotNull null
                    if (pkg == ctx.packageName) return@mapNotNull null
                    val label = info.loadLabel(ctx.packageManager)?.toString()?.trim().orEmpty()
                    if (label.isEmpty()) return@mapNotNull null
                    "package:$pkg" to label
                }
                .distinctBy { it.first }
                .sortedBy { it.second.lowercase() }
        } catch (_: Exception) { emptyList() }
        external.forEach { (id, label) ->
            apps.put(JSONObject().put("id", id).put("label", label).put("source", "device"))
        }
        return apps
    }

    fun saveQuickActionConfig(ctx: Context, enabled: Boolean, appId: String): Boolean {
        if (!isValidQuickActionApp(ctx, appId)) return false
        prefs(ctx).edit()
            .putBoolean(KEY_QUICK_ACTION_ENABLED, enabled)
            .putString(KEY_QUICK_ACTION_APP, appId)
            .apply()
        return true
    }

    fun restoreDefaults(ctx: Context): List<RumiToolkitSlotConfig> {
        val defs = defaultSlots()
        saveSlots(ctx, defs)
        return defs
    }

    const val GESTURE_LONG_PRESS = "long_press"
    const val GESTURE_DOUBLE_TAP = "double_tap"

    /** The Orbi interaction panel is available only by long press; double-tap never opens it. */
    fun getOpenGesture(ctx: Context): String {
        return GESTURE_LONG_PRESS
    }

    fun setOpenGesture(ctx: Context, gesture: String) {
        prefs(ctx).edit().putString(KEY_OPEN_GESTURE, GESTURE_LONG_PRESS).apply()
    }

    fun toToolkitConfigJson(ctx: Context): JSONObject {
        val slotsArr = JSONArray()
        getSlots(ctx).forEach { slotsArr.put(it.toJson()) }
        val catalogArr = JSONArray()
        ACTION_CATALOG.forEach { def ->
            catalogArr.put(
                JSONObject()
                    .put("id", def.id)
                    .put("label", def.label)
                    .put("iconKey", def.iconKey)
                    .put("accentHex", def.accentHex)
                    .put("opensSubmenu", def.opensSubmenu)
                    .put("isDefault", def.isDefault)
                    .put("description", def.description)
            )
        }
        return JSONObject()
            .put("openGesture", getOpenGesture(ctx))
            .put("slots", slotsArr)
            .put("catalog", catalogArr)
            .put("quickActionEnabled", isQuickActionEnabled(ctx))
            .put("quickActionApp", getQuickActionApp(ctx))
            .put("quickActionApps", getQuickActionApps(ctx))
    }
}
