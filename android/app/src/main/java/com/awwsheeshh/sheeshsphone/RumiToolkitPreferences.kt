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

    val ACTION_CATALOG: List<RumiToolkitActionDef> = listOf(
        RumiToolkitActionDef(ACTION_SCREENSHOT, "Screenshot", "camera", "#7EB8F7", false, true, "Capture screen with Android MediaProjection consent"),
        RumiToolkitActionDef(ACTION_QUICK_NOTE, "Quick Note", "note", "#FFD77F", false, true, "Floating note saved locally in Sheesh's Phone"),
        RumiToolkitActionDef(ACTION_LOCK_PHONE, "Lock", "lock", "#E889B0", false, true, "Lock device screen (Device Admin or Accessibility)"),
        RumiToolkitActionDef(ACTION_BACK, "Back", "back", "#C7B8F3", false, true, "Perform Android Back (requires optional Accessibility)"),
        RumiToolkitActionDef(ACTION_FLASHLIGHT, "Flashlight", "flashlight", "#FFE08A", false, true, "Toggle rear camera torch"),
        RumiToolkitActionDef(ACTION_MEDIA, "Media", "music", "#8FD4A8", true, true, "Open media controls submenu"),
        RumiToolkitActionDef(ACTION_RUMI_PLAY, "Rumi Play", "play", "#F47D9C", false, false, "Playful random Rumi animation and reaction"),
        RumiToolkitActionDef(ACTION_HOME, "Home", "home", "#9BE3D6", false, false, "Return to Android home screen"),
        RumiToolkitActionDef(ACTION_TIMER, "Timer", "timer", "#F5B88E", false, false, "Open Clock / Timers"),
        RumiToolkitActionDef(ACTION_CLIPBOARD, "Clipboard", "clipboard", "#B6C9F0", false, false, "View or clear current clipboard text"),
        RumiToolkitActionDef(ACTION_VOLUME, "Volume", "volume", "#A9E0B8", true, false, "Open radial media volume controls"),
        RumiToolkitActionDef(ACTION_OPEN_APP, "Sheesh App", "app", "#D5C6FF", false, false, "Open Sheesh's Phone launcher"),
        RumiToolkitActionDef(ACTION_CONNECTIVITY, "Network", "wifi", "#86D4F5", false, false, "Open Wi-Fi & internet quick panel"),
        RumiToolkitActionDef(ACTION_OPEN_CAMERA, "Camera", "open_camera", "#F7A5AA", false, false, "Launch system camera app")
    )

    val DEFAULT_SLOT_IDS: List<String> = listOf(
        ACTION_SCREENSHOT,
        ACTION_QUICK_NOTE,
        ACTION_LOCK_PHONE,
        ACTION_BACK,
        ACTION_FLASHLIGHT,
        ACTION_MEDIA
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

    /** Which gesture opens the radial toolkit; the other one opens Rumi's
     *  interaction panel. Long press is the default so a double tap stays a
     *  quick way to reach pet / feed / hug. */
    fun getOpenGesture(ctx: Context): String {
        val stored = prefs(ctx).getString(KEY_OPEN_GESTURE, null)
        return if (stored == GESTURE_DOUBLE_TAP || stored == GESTURE_LONG_PRESS) stored else GESTURE_LONG_PRESS
    }

    fun setOpenGesture(ctx: Context, gesture: String) {
        val clean = if (gesture == GESTURE_DOUBLE_TAP) GESTURE_DOUBLE_TAP else GESTURE_LONG_PRESS
        prefs(ctx).edit().putString(KEY_OPEN_GESTURE, clean).apply()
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
    }
}
