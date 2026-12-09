package com.awwsheeshh.sheeshsphone

import android.content.Context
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
 * Persistent configuration store for Rumi's Radial Toolkit slots, opening gesture,
 * and extensible action catalog.
 */
object RumiToolkitPreferences {
    private const val PREFS_NAME = "rumi_overlay_prefs"
    private const val KEY_TOOLKIT_SLOTS = "toolkit_slots_v1"
    private const val KEY_OPEN_GESTURE = "toolkit_open_gesture"
    private const val KEY_QUICK_ACTION_ENABLED = "quick_action_enabled"
    private const val KEY_QUICK_ACTION_PACKAGE = "quick_action_package"

    const val ACTION_SCREENSHOT = "screenshot"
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
    const val ACTION_TODO = "todo"
    const val ACTION_HIDE = "hide"
    const val ACTION_PAT = "pat"
    const val ACTION_NOTE = "note"
    const val ACTION_QUICK = "quick"

    val ACTION_CATALOG: List<RumiToolkitActionDef> = listOf(
        RumiToolkitActionDef(ACTION_SCREENSHOT, "Screenshot", "camera", "#F3B96F", false, true, "Capture the current screen"),
        RumiToolkitActionDef(ACTION_TODO, "To-do", "todo", "#75CDB0", false, true, "Open Shyt Lyf To-do"),
        RumiToolkitActionDef(ACTION_HIDE, "Hide", "hide", "#9DA9D8", false, true, "Hide the floating Orbie"),
        RumiToolkitActionDef(ACTION_PAT, "Pat", "pat", "#F28FB5", false, true, "Give your Orbie a gentle pat"),
        RumiToolkitActionDef(ACTION_NOTE, "Note", "note", "#B9A1F1", false, true, "Open Notes in Sheesh's Phone"),
        RumiToolkitActionDef(ACTION_QUICK, "Quick action", "quick", "#E8C76E", false, true, "Launch your chosen app")
    )

    val DEFAULT_SLOT_IDS: List<String> = listOf(
        ACTION_SCREENSHOT, ACTION_TODO, ACTION_HIDE, ACTION_PAT, ACTION_NOTE, ACTION_QUICK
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
        return if (parsed.isEmpty()) defaultSlots() else parsed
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

    fun isQuickActionEnabled(ctx: Context): Boolean =
        prefs(ctx).getBoolean(KEY_QUICK_ACTION_ENABLED, true)

    fun setQuickActionEnabled(ctx: Context, enabled: Boolean) {
        prefs(ctx).edit().putBoolean(KEY_QUICK_ACTION_ENABLED, enabled).apply()
    }

    fun getQuickActionPackage(ctx: Context): String =
        prefs(ctx).getString(KEY_QUICK_ACTION_PACKAGE, "")?.trim().orEmpty()

    fun setQuickActionPackage(ctx: Context, packageName: String) {
        prefs(ctx).edit().putString(KEY_QUICK_ACTION_PACKAGE, packageName.trim()).apply()
    }

    fun getSlots(ctx: Context): List<RumiToolkitSlotConfig> =
        parseSlotsJson(prefs(ctx).getString(KEY_TOOLKIT_SLOTS, null))

    fun getActiveSlots(ctx: Context): List<RumiToolkitSlotConfig> {
        val all = getSlots(ctx).filter { it.enabled && isKnownAction(it.actionId) }
        return if (all.isEmpty()) defaultSlots() else all
    }

    fun saveSlots(ctx: Context, slots: List<RumiToolkitSlotConfig>) {
        val sanitized = slots.filter { isKnownAction(it.actionId) }
        val toSave = if (sanitized.isEmpty()) defaultSlots() else sanitized
        prefs(ctx).edit().putString(KEY_TOOLKIT_SLOTS, serializeSlotsJson(toSave)).apply()
    }

    fun restoreDefaults(ctx: Context): List<RumiToolkitSlotConfig> {
        val defs = defaultSlots()
        saveSlots(ctx, defs)
        return defs
    }

    const val GESTURE_LONG_PRESS = "long_press"
    const val GESTURE_DOUBLE_TAP = "double_tap"

    /** The quick-action ring is available only by long press; legacy double-tap
     *  settings are intentionally normalized to this gesture. */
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
            .put("quickActionEnabled", isQuickActionEnabled(ctx))
            .put("quickActionPackage", getQuickActionPackage(ctx))
            .put("slots", slotsArr)
            .put("catalog", catalogArr)
    }
}
