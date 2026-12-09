package com.awwsheeshh.sheeshsphone

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONObject

enum class RumiAppCategory(val key: String, val label: String) {
    MUSIC("MUSIC", "Music"),
    VIDEO("VIDEO", "Video"),
    MESSAGING("MESSAGING", "Messaging"),
    SOCIAL("SOCIAL", "Social"),
    BROWSER("BROWSER", "Browser"),
    READING("READING", "Reading"),
    GAMING("GAMING", "Gaming"),
    PRODUCTIVITY("PRODUCTIVITY", "Productivity"),
    OTHER("OTHER", "Other");

    companion object {
        fun fromKey(raw: String?): RumiAppCategory =
            values().firstOrNull { it.key.equals(raw, ignoreCase = true) } ?: OTHER
    }
}

data class RumiAppProfile(
    val packageName: String,
    val label: String,
    val category: RumiAppCategory,
    val enabled: Boolean = true,
    val preferredBehaviour: String = "auto", // auto | dance | watch | peek | read | cheer | quiet
    val intensity: String = "inherit",       // inherit | calm | normal | lively
    val hideInApp: Boolean = false,
    val quietMode: Boolean = false
) {
    fun toJson(): JSONObject = JSONObject()
        .put("packageName", packageName)
        .put("label", label)
        .put("category", category.key)
        .put("enabled", enabled)
        .put("preferredBehaviour", preferredBehaviour)
        .put("intensity", intensity)
        .put("hideInApp", hideInApp)
        .put("quietMode", quietMode)

    companion object {
        fun fromJson(obj: JSONObject): RumiAppProfile? {
            val pkg = obj.optString("packageName", "").trim()
            if (pkg.isEmpty()) return null
            return RumiAppProfile(
                packageName = pkg,
                label = obj.optString("label", pkg).ifBlank { pkg },
                category = RumiAppCategory.fromKey(obj.optString("category", "OTHER")),
                enabled = obj.optBoolean("enabled", true),
                preferredBehaviour = obj.optString("preferredBehaviour", "auto"),
                intensity = obj.optString("intensity", "inherit"),
                hideInApp = obj.optBoolean("hideInApp", false),
                quietMode = obj.optBoolean("quietMode", false)
            )
        }
    }
}

object RumiPreferences {
    private const val PREF_NAME = "rumi_overlay_prefs"

    private const val KEY_ENABLED = "enabled"
    private const val KEY_HIDDEN = "hidden"
    private const val KEY_X_FRAC = "x_frac"
    private const val KEY_Y_FRAC = "y_frac"
    private const val KEY_SIZE_DP = "size_dp"
    private const val KEY_OPACITY = "opacity"
    private const val KEY_BUBBLES = "speech_bubbles"
    private const val KEY_MOOD = "mood"
    private const val KEY_SLEEPING = "sleeping"
    private const val KEY_ACTIVE_MASCOT = "active_mascot"
    private const val KEY_MANUAL_STUDY_MODE = "manual_study_mode"
    private const val KEY_REFOCUS_STUDY_MODE = "refocus_study_mode"

    // Context 2.0 general settings
    private const val KEY_CONTEXT_ENABLED = "ctx_enabled"
    private const val KEY_INTENSITY = "ctx_intensity"
    private const val KEY_GLOBAL_QUIET = "ctx_global_quiet"
    private const val KEY_RANDOM_BEHAVIOUR = "ctx_random_behaviour"
    private const val KEY_BATTERY_FRIENDLY = "ctx_battery_friendly"
    private const val KEY_QUIET_START_HOUR = "ctx_quiet_start"
    private const val KEY_QUIET_END_HOUR = "ctx_quiet_end"

    // Activity toggles
    private const val KEY_ACT_MUSIC = "act_music"
    private const val KEY_ACT_VIDEO = "act_video"
    private const val KEY_ACT_TYPING = "act_typing"
    private const val KEY_ACT_BROWSING = "act_browsing"
    private const val KEY_ACT_GAMING = "act_gaming"
    private const val KEY_ACT_READING = "act_reading"
    private const val KEY_ACT_CHARGING = "act_charging"
    private const val KEY_ACT_NOTIF = "act_notif"
    private const val KEY_ACT_NIGHT = "act_night"

    // App profiles & recently observed app packages (no usage history, package+label only)
    private const val KEY_APP_PROFILES = "ctx_app_profiles_json"
    private const val KEY_DETECTED_APPS = "ctx_detected_apps_json"
    private const val KEY_HOME_PROFILE = "home_profile_json"
    private const val KEY_ACTIVE_HOME_ACCOUNT = "home_profile_active_account"

    private fun prefs(ctx: Context): SharedPreferences =
        ctx.applicationContext.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)

    fun isEnabled(ctx: Context): Boolean = prefs(ctx).getBoolean(KEY_ENABLED, false)
    fun setEnabled(ctx: Context, value: Boolean) { prefs(ctx).edit().putBoolean(KEY_ENABLED, value).apply() }

    fun isHidden(ctx: Context): Boolean = prefs(ctx).getBoolean(KEY_HIDDEN, false)
    fun setHidden(ctx: Context, value: Boolean) { prefs(ctx).edit().putBoolean(KEY_HIDDEN, value).apply() }

    fun getXFraction(ctx: Context): Float = prefs(ctx).getFloat(KEY_X_FRAC, 0.92f).coerceIn(0f, 1f)
    fun getYFraction(ctx: Context): Float = prefs(ctx).getFloat(KEY_Y_FRAC, 0.56f).coerceIn(0f, 1f)
    fun setPositionFraction(ctx: Context, xf: Float, yf: Float) {
        prefs(ctx).edit()
            .putFloat(KEY_X_FRAC, xf.coerceIn(0f, 1f))
            .putFloat(KEY_Y_FRAC, yf.coerceIn(0f, 1f))
            .apply()
    }

    fun resetPosition(ctx: Context) {
        setPositionFraction(ctx, 0.92f, 0.56f)
    }

    fun getSizeDp(ctx: Context): Int = prefs(ctx).getInt(KEY_SIZE_DP, 88).coerceIn(64, 132)
    fun setSizeDp(ctx: Context, dp: Int) { prefs(ctx).edit().putInt(KEY_SIZE_DP, dp.coerceIn(64, 132)).apply() }

    fun getOpacity(ctx: Context): Float = prefs(ctx).getFloat(KEY_OPACITY, 1.0f).coerceIn(0.35f, 1.0f)
    fun setOpacity(ctx: Context, alpha: Float) { prefs(ctx).edit().putFloat(KEY_OPACITY, alpha.coerceIn(0.35f, 1.0f)).apply() }

    fun isSpeechBubbles(ctx: Context): Boolean = prefs(ctx).getBoolean(KEY_BUBBLES, true)
    fun setSpeechBubbles(ctx: Context, value: Boolean) { prefs(ctx).edit().putBoolean(KEY_BUBBLES, value).apply() }

    /** Raw id of the selected floating mascot ("rumi" | "blue" | "grey"); validated by [MascotPrefs]. Absent = Rumi. */
    fun getActiveMascotId(ctx: Context): String = prefs(ctx).getString(KEY_ACTIVE_MASCOT, null) ?: Mascot.DEFAULT.id
    fun setActiveMascotId(ctx: Context, id: String) {
        // commit(): the service is notified right after, and must read the new value, not the old one.
        prefs(ctx).edit().putString(KEY_ACTIVE_MASCOT, Mascot.fromId(id).id).commit()
    }

    fun getMood(ctx: Context): String = prefs(ctx).getString(KEY_MOOD, "idle") ?: "idle"
    fun setMood(ctx: Context, mood: String) { prefs(ctx).edit().putString(KEY_MOOD, mood).apply() }

    fun isSleeping(ctx: Context): Boolean = prefs(ctx).getBoolean(KEY_SLEEPING, false)
    fun setSleeping(ctx: Context, sleeping: Boolean) { prefs(ctx).edit().putBoolean(KEY_SLEEPING, sleeping).apply() }

    fun isManualStudyMode(ctx: Context): Boolean = prefs(ctx).getBoolean(KEY_MANUAL_STUDY_MODE, false)
    fun setManualStudyMode(ctx: Context, enabled: Boolean) {
        prefs(ctx).edit().putBoolean(KEY_MANUAL_STUDY_MODE, enabled).apply()
    }
    fun isRefocusStudyMode(ctx: Context): Boolean = prefs(ctx).getBoolean(KEY_REFOCUS_STUDY_MODE, false)
    fun setRefocusStudyMode(ctx: Context, enabled: Boolean) {
        prefs(ctx).edit().putBoolean(KEY_REFOCUS_STUDY_MODE, enabled).apply()
    }
    fun isStudyMode(ctx: Context): Boolean = isManualStudyMode(ctx) || isRefocusStudyMode(ctx)

    fun isContextAwarenessEnabled(ctx: Context): Boolean = prefs(ctx).getBoolean(KEY_CONTEXT_ENABLED, true)
    fun setContextAwarenessEnabled(ctx: Context, v: Boolean) { prefs(ctx).edit().putBoolean(KEY_CONTEXT_ENABLED, v).apply() }

    fun getAnimationIntensity(ctx: Context): String {
        val v = prefs(ctx).getString(KEY_INTENSITY, "normal") ?: "normal"
        return if (v in setOf("calm", "normal", "lively")) v else "normal"
    }
    fun setAnimationIntensity(ctx: Context, v: String) {
        val clean = if (v in setOf("calm", "normal", "lively")) v else "normal"
        prefs(ctx).edit().putString(KEY_INTENSITY, clean).apply()
    }

    fun isGlobalQuietMode(ctx: Context): Boolean = prefs(ctx).getBoolean(KEY_GLOBAL_QUIET, false)
    fun setGlobalQuietMode(ctx: Context, v: Boolean) { prefs(ctx).edit().putBoolean(KEY_GLOBAL_QUIET, v).apply() }

    /**
     * Idle spontaneity: moods, yawns and little surprises Rumi starts on her
     * own while nothing else is happening. Mirrors the "Random behaviour"
     * switch that used to belong to the separate in-app companion.
     */
    fun isRandomBehaviourEnabled(ctx: Context): Boolean = prefs(ctx).getBoolean(KEY_RANDOM_BEHAVIOUR, true)
    fun setRandomBehaviourEnabled(ctx: Context, v: Boolean) { prefs(ctx).edit().putBoolean(KEY_RANDOM_BEHAVIOUR, v).apply() }

    fun isBatteryFriendlyMode(ctx: Context): Boolean = prefs(ctx).getBoolean(KEY_BATTERY_FRIENDLY, false)
    fun setBatteryFriendlyMode(ctx: Context, v: Boolean) { prefs(ctx).edit().putBoolean(KEY_BATTERY_FRIENDLY, v).apply() }

    fun getQuietStartHour(ctx: Context): Int = prefs(ctx).getInt(KEY_QUIET_START_HOUR, 23).coerceIn(0, 23)
    fun setQuietStartHour(ctx: Context, hour: Int) { prefs(ctx).edit().putInt(KEY_QUIET_START_HOUR, hour.coerceIn(0, 23)).apply() }

    fun getQuietEndHour(ctx: Context): Int = prefs(ctx).getInt(KEY_QUIET_END_HOUR, 6).coerceIn(0, 23)
    fun setQuietEndHour(ctx: Context, hour: Int) { prefs(ctx).edit().putInt(KEY_QUIET_END_HOUR, hour.coerceIn(0, 23)).apply() }

    fun isMusicReactions(ctx: Context): Boolean = prefs(ctx).getBoolean(KEY_ACT_MUSIC, true)
    fun setMusicReactions(ctx: Context, v: Boolean) { prefs(ctx).edit().putBoolean(KEY_ACT_MUSIC, v).apply() }

    fun isVideoReactions(ctx: Context): Boolean = prefs(ctx).getBoolean(KEY_ACT_VIDEO, true)
    fun setVideoReactions(ctx: Context, v: Boolean) { prefs(ctx).edit().putBoolean(KEY_ACT_VIDEO, v).apply() }

    fun isTypingReactions(ctx: Context): Boolean = prefs(ctx).getBoolean(KEY_ACT_TYPING, true)
    fun setTypingReactions(ctx: Context, v: Boolean) { prefs(ctx).edit().putBoolean(KEY_ACT_TYPING, v).apply() }

    fun isBrowsingReactions(ctx: Context): Boolean = prefs(ctx).getBoolean(KEY_ACT_BROWSING, true)
    fun setBrowsingReactions(ctx: Context, v: Boolean) { prefs(ctx).edit().putBoolean(KEY_ACT_BROWSING, v).apply() }

    fun isGamingReactions(ctx: Context): Boolean = prefs(ctx).getBoolean(KEY_ACT_GAMING, true)
    fun setGamingReactions(ctx: Context, v: Boolean) { prefs(ctx).edit().putBoolean(KEY_ACT_GAMING, v).apply() }

    fun isReadingReactions(ctx: Context): Boolean = prefs(ctx).getBoolean(KEY_ACT_READING, true)
    fun setReadingReactions(ctx: Context, v: Boolean) { prefs(ctx).edit().putBoolean(KEY_ACT_READING, v).apply() }

    fun isChargingReactions(ctx: Context): Boolean = prefs(ctx).getBoolean(KEY_ACT_CHARGING, true)
    fun setChargingReactions(ctx: Context, v: Boolean) { prefs(ctx).edit().putBoolean(KEY_ACT_CHARGING, v).apply() }

    fun isNotificationReactions(ctx: Context): Boolean = prefs(ctx).getBoolean(KEY_ACT_NOTIF, true)
    fun setNotificationReactions(ctx: Context, v: Boolean) { prefs(ctx).edit().putBoolean(KEY_ACT_NOTIF, v).apply() }

    fun isNightBehaviour(ctx: Context): Boolean = prefs(ctx).getBoolean(KEY_ACT_NIGHT, true)
    fun setNightBehaviour(ctx: Context, v: Boolean) { prefs(ctx).edit().putBoolean(KEY_ACT_NIGHT, v).apply() }

    val defaultAppCatalog: Map<String, RumiAppProfile> = mapOf(
        "com.spotify.music" to RumiAppProfile("com.spotify.music", "Spotify", RumiAppCategory.MUSIC),
        "com.google.android.apps.youtube.music" to RumiAppProfile("com.google.android.apps.youtube.music", "YouTube Music", RumiAppCategory.MUSIC),
        "com.apple.android.music" to RumiAppProfile("com.apple.android.music", "Apple Music", RumiAppCategory.MUSIC),
        "com.amazon.mp3" to RumiAppProfile("com.amazon.mp3", "Amazon Music", RumiAppCategory.MUSIC),
        "org.videolan.vlc" to RumiAppProfile("org.videolan.vlc", "VLC", RumiAppCategory.VIDEO),
        "com.google.android.youtube" to RumiAppProfile("com.google.android.youtube", "YouTube", RumiAppCategory.VIDEO),
        "com.netflix.mediaclient" to RumiAppProfile("com.netflix.mediaclient", "Netflix", RumiAppCategory.VIDEO),
        "com.amazon.avod.thirdpartyclient" to RumiAppProfile("com.amazon.avod.thirdpartyclient", "Prime Video", RumiAppCategory.VIDEO),
        "com.mxtech.videoplayer.ad" to RumiAppProfile("com.mxtech.videoplayer.ad", "MX Player", RumiAppCategory.VIDEO),
        "com.whatsapp" to RumiAppProfile("com.whatsapp", "WhatsApp", RumiAppCategory.MESSAGING),
        "org.telegram.messenger" to RumiAppProfile("org.telegram.messenger", "Telegram", RumiAppCategory.MESSAGING),
        "com.google.android.apps.messaging" to RumiAppProfile("com.google.android.apps.messaging", "Messages", RumiAppCategory.MESSAGING),
        "com.facebook.orca" to RumiAppProfile("com.facebook.orca", "Messenger", RumiAppCategory.MESSAGING),
        "com.discord" to RumiAppProfile("com.discord", "Discord", RumiAppCategory.MESSAGING),
        "com.instagram.android" to RumiAppProfile("com.instagram.android", "Instagram", RumiAppCategory.SOCIAL),
        "com.snapchat.android" to RumiAppProfile("com.snapchat.android", "Snapchat", RumiAppCategory.SOCIAL),
        "com.android.chrome" to RumiAppProfile("com.android.chrome", "Chrome", RumiAppCategory.BROWSER),
        "org.mozilla.firefox" to RumiAppProfile("org.mozilla.firefox", "Firefox", RumiAppCategory.BROWSER),
        "com.amazon.kindle" to RumiAppProfile("com.amazon.kindle", "Kindle", RumiAppCategory.READING),
        "org.readera" to RumiAppProfile("org.readera", "ReadEra", RumiAppCategory.READING),
        "com.google.android.apps.books" to RumiAppProfile("com.google.android.apps.books", "Play Books", RumiAppCategory.READING),
        "com.roblox.client" to RumiAppProfile("com.roblox.client", "Roblox", RumiAppCategory.GAMING),
        "com.mojang.minecraftpe" to RumiAppProfile("com.mojang.minecraftpe", "Minecraft", RumiAppCategory.GAMING),
        "com.tencent.ig" to RumiAppProfile("com.tencent.ig", "BGMI / PUBG", RumiAppCategory.GAMING),
        "com.activision.callofduty.shooter" to RumiAppProfile("com.activision.callofduty.shooter", "Call of Duty", RumiAppCategory.GAMING),
        "com.miHoYo.GenshinImpact" to RumiAppProfile("com.miHoYo.GenshinImpact", "Genshin Impact", RumiAppCategory.GAMING)
    )

    fun getCustomAppProfiles(ctx: Context): Map<String, RumiAppProfile> {
        val raw = prefs(ctx).getString(KEY_APP_PROFILES, null) ?: return emptyMap()
        val out = linkedMapOf<String, RumiAppProfile>()
        try {
            val arr = JSONArray(raw)
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                val p = RumiAppProfile.fromJson(obj) ?: continue
                out[p.packageName] = p
            }
        } catch (_: Exception) {}
        return out
    }

    fun getMergedAppProfiles(ctx: Context): Map<String, RumiAppProfile> {
        val merged = LinkedHashMap<String, RumiAppProfile>(defaultAppCatalog)
        getDetectedApps(ctx).forEach { (pkg, label) ->
            if (!merged.containsKey(pkg)) {
                merged[pkg] = RumiAppProfile(pkg, label, inferCategoryFallback(pkg))
            }
        }
        getCustomAppProfiles(ctx).forEach { (pkg, profile) ->
            merged[pkg] = profile
        }
        return merged
    }

    fun saveAppProfile(ctx: Context, profile: RumiAppProfile) {
        val current = LinkedHashMap(getCustomAppProfiles(ctx))
        current[profile.packageName] = profile
        val arr = JSONArray()
        current.values.forEach { arr.put(it.toJson()) }
        prefs(ctx).edit().putString(KEY_APP_PROFILES, arr.toString()).apply()
    }

    fun removeAppProfile(ctx: Context, packageName: String) {
        val current = LinkedHashMap(getCustomAppProfiles(ctx))
        current.remove(packageName)
        val arr = JSONArray()
        current.values.forEach { arr.put(it.toJson()) }
        prefs(ctx).edit().putString(KEY_APP_PROFILES, arr.toString()).apply()
    }

    fun getProfileForPackage(ctx: Context, packageName: String?): RumiAppProfile? {
        if (packageName.isNullOrBlank()) return null
        getCustomAppProfiles(ctx)[packageName]?.let { return it }
        defaultAppCatalog[packageName]?.let { return it }
        return null
    }

    fun recordDetectedApp(ctx: Context, packageName: String, label: String) {
        if (packageName.isBlank() || packageName == ctx.packageName) return
        val map = LinkedHashMap(getDetectedApps(ctx))
        val cleanLabel = label.ifBlank { packageName }
        if (map[packageName] == cleanLabel) return
        map[packageName] = cleanLabel
        // Keep bounded list of up to 40 recognized apps
        while (map.size > 40) {
            val first = map.keys.firstOrNull() ?: break
            map.remove(first)
        }
        val obj = JSONObject()
        map.forEach { (k, v) -> obj.put(k, v) }
        prefs(ctx).edit().putString(KEY_DETECTED_APPS, obj.toString()).apply()
    }

    fun getDetectedApps(ctx: Context): Map<String, String> {
        val raw = prefs(ctx).getString(KEY_DETECTED_APPS, null) ?: return emptyMap()
        val out = linkedMapOf<String, String>()
        try {
            val obj = JSONObject(raw)
            val keys = obj.keys()
            while (keys.hasNext()) {
                val k = keys.next()
                out[k] = obj.optString(k, k)
            }
        } catch (_: Exception) {}
        return out
    }

    fun inferCategoryFallback(packageName: String): RumiAppCategory {
        val p = packageName.lowercase()
        return when {
            p.contains("music") || p.contains("spotify") || p.contains("audio") || p.contains("player") -> RumiAppCategory.MUSIC
            p.contains("youtube") || p.contains("video") || p.contains("netflix") || p.contains("stream") || p.contains("vlc") || p.contains("twitch") -> RumiAppCategory.VIDEO
            p.contains("whatsapp") || p.contains("telegram") || p.contains("messaging") || p.contains("discord") || p.contains("slack") -> RumiAppCategory.MESSAGING
            p.contains("instagram") || p.contains("snapchat") || p.contains("reddit") || p.contains("twitter") -> RumiAppCategory.SOCIAL
            p.contains("chrome") || p.contains("firefox") || p.contains("browser") || p.contains("edge") || p.contains("opera") -> RumiAppCategory.BROWSER
            p.contains("kindle") || p.contains("book") || p.contains("read") || p.contains("pdf") -> RumiAppCategory.READING
            p.contains("game") || p.contains("roblox") || p.contains("minecraft") || p.contains("pubg") -> RumiAppCategory.GAMING
            else -> RumiAppCategory.OTHER
        }
    }

    /** Raw value used only by backup import/export, including legacy unbound profiles. */
    fun getHomeProfile(ctx: Context): JSONObject {
        val raw = prefs(ctx).getString(KEY_HOME_PROFILE, null) ?: return JSONObject()
        return runCatching { JSONObject(raw) }.getOrDefault(JSONObject())
    }

    /**
     * Inspect the restored profile without ever handing another Telegram account's data
     * to this account. Legacy profiles remain untouched until their owner can be proven.
     */
    fun inspectHomeProfile(ctx: Context, accountId: String): JSONObject {
        if (!isValidHomeAccountId(accountId)) return JSONObject().put("status", "invalid_account")
        val store = prefs(ctx)
        store.edit().putString(KEY_ACTIVE_HOME_ACCOUNT, accountId).apply()
        val raw = store.getString(KEY_HOME_PROFILE, null) ?: return JSONObject().put("status", "empty")
        val profile = runCatching { JSONObject(raw) }.getOrNull()
            ?: return JSONObject().put("status", "malformed")
        val owner = profile.optString("ownerAccountId", "")
        return when {
            owner == accountId -> JSONObject().put("status", "owned").put("profile", profile)
            owner.isBlank() -> JSONObject().put("status", "legacy_unbound")
            else -> JSONObject().put("status", "other_account")
        }
    }

    /** Hide a previously active account's Home identity while a new WebView account is resolved. */
    fun clearActiveHomeAccount(ctx: Context) {
        prefs(ctx).edit().remove(KEY_ACTIVE_HOME_ACCOUNT).apply()
    }

    /**
     * What the floating surface should render for the current account.
     *
     * @param profile identity/personality fields that are always safe to read.
     * @param wardrobe non-null means "apply exactly this wardrobe" (an empty
     *   object clears it); null means "unknown" and the renderer must keep the
     *   wardrobe it already has, so appearance never flickers.
     */
    class ActiveHomeProfile(val profile: JSONObject, val wardrobe: JSONObject?)

    /**
     * Pure resolution policy for the profile the floating service may render.
     *
     * The device keeps a single stored Home profile.
     *  - Nothing stored yet (fresh install, or the web layer has not synced):
     *    unknown -> keep whatever the renderer currently shows.
     *  - No account bound (service restart before the Telegram account is
     *    resolved): the stored profile is used as-is so Rumi's wardrobe and
     *    identity survive launches and service restarts.
     *  - Account bound and owns the profile: apply it.
     *  - Account bound but the profile belongs to somebody else: render the
     *    neutral default rather than leaking another account's customisation.
     */
    fun resolveActiveHomeProfile(storedProfile: JSONObject, activeAccountId: String?): ActiveHomeProfile {
        if (storedProfile.length() == 0) return ActiveHomeProfile(JSONObject(), null)
        if (activeAccountId.isNullOrBlank()) {
            return ActiveHomeProfile(storedProfile, storedProfile.optJSONObject("wardrobe") ?: JSONObject())
        }
        val owner = storedProfile.optString("ownerAccountId", "")
        return if (owner.isBlank() || owner == activeAccountId) {
            ActiveHomeProfile(storedProfile, storedProfile.optJSONObject("wardrobe") ?: JSONObject())
        } else {
            ActiveHomeProfile(JSONObject(), JSONObject())
        }
    }

    /** Profile used by the floating service is always bound to the currently active account. */
    fun getActiveHomeProfile(ctx: Context): JSONObject {
        val store = prefs(ctx)
        val accountId = store.getString(KEY_ACTIVE_HOME_ACCOUNT, null)
        return resolveActiveHomeProfile(getHomeProfile(ctx), accountId).profile
    }

    /** Same resolution as [getActiveHomeProfile] plus the explicit wardrobe decision. */
    fun getActiveHomeProfileState(ctx: Context): ActiveHomeProfile {
        val store = prefs(ctx)
        val accountId = store.getString(KEY_ACTIVE_HOME_ACCOUNT, null)
        return resolveActiveHomeProfile(getHomeProfile(ctx), accountId)
    }

    fun setHomeProfile(ctx: Context, accountId: String, profile: JSONObject): Boolean {
        if (!isValidHomeAccountId(accountId)) return false
        // Bound storage and retain only a JSON object; UI fields are validated by the web layer.
        val scoped = JSONObject(profile.toString()).put("ownerAccountId", accountId)
        val raw = scoped.toString()
        if (raw.length > 32_768) return false
        prefs(ctx).edit()
            .putString(KEY_HOME_PROFILE, raw)
            .putString(KEY_ACTIVE_HOME_ACCOUNT, accountId)
            .apply()
        return true
    }

    /** Preserve unbound legacy/backup profiles exactly; never infer their Telegram owner. */
    fun setHomeProfile(ctx: Context, profile: JSONObject) {
        val raw = profile.toString()
        if (raw.length > 32_768) return
        prefs(ctx).edit().putString(KEY_HOME_PROFILE, raw).apply()
    }

    private fun isValidHomeAccountId(accountId: String): Boolean =
        accountId == "guest" || accountId.matches(Regex("[0-9]{1,24}"))

    fun toSettingsJson(ctx: Context): JSONObject = JSONObject()
        .put("contextAwarenessEnabled", isContextAwarenessEnabled(ctx))
        .put("animationIntensity", getAnimationIntensity(ctx))
        .put("globalQuietMode", isGlobalQuietMode(ctx))
        .put("randomBehaviour", isRandomBehaviourEnabled(ctx))
        .put("batteryFriendlyMode", isBatteryFriendlyMode(ctx))
        .put("quietStartHour", getQuietStartHour(ctx))
        .put("quietEndHour", getQuietEndHour(ctx))
        .put("musicReactions", isMusicReactions(ctx))
        .put("videoReactions", isVideoReactions(ctx))
        .put("typingReactions", isTypingReactions(ctx))
        .put("browsingReactions", isBrowsingReactions(ctx))
        .put("gamingReactions", isGamingReactions(ctx))
        .put("readingReactions", isReadingReactions(ctx))
        .put("chargingReactions", isChargingReactions(ctx))
        .put("notificationReactions", isNotificationReactions(ctx))
        .put("nightBehaviour", isNightBehaviour(ctx))
}
