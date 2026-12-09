package com.awwsheeshh.sheeshsphone

import android.Manifest
import android.app.admin.DevicePolicyManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.ContextCompat
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import com.awwsheeshh.sheeshsphone.grey.GreyExpression

@CapacitorPlugin(
    name = "RumiOverlay",
    permissions = [
        Permission(strings = [Manifest.permission.POST_NOTIFICATIONS], alias = "notifications")
    ]
)
class RumiPlugin : Plugin() {

    override fun load() {
        RumiFloatingService.setAppForeground(context, true)
        RumiFloatingService.stateListener = {
            notifyListeners("rumiStatusChanged", buildStatusObject())
        }
        RumiFloatingService.quickNoteListener = {
            notifyListeners("rumiQuickNotesUpdated", JSObject().put("dirty", true))
        }
    }

    override fun handleOnStart() {
        super.handleOnStart()
        RumiFloatingService.setAppForeground(context, true)
    }

    override fun handleOnResume() {
        super.handleOnResume()
        RumiFloatingService.setAppForeground(context, true)
        if (RumiFloatingService.quickNoteDirty) {
            notifyListeners("rumiQuickNotesUpdated", JSObject().put("dirty", true))
        }
        notifyListeners("rumiStatusChanged", buildStatusObject())
    }

    override fun handleOnStop() {
        RumiFloatingService.setAppForeground(context, false)
        super.handleOnStop()
    }

    override fun handleOnDestroy() {
        RumiFloatingService.setAppForeground(context, false)
        RumiFloatingService.stateListener = null
        RumiFloatingService.quickNoteListener = null
        super.handleOnDestroy()
    }

    private fun canDrawOverlays(): Boolean = Settings.canDrawOverlays(context)

    private fun deviceAdminGranted(): Boolean {
        val dpm = context.getSystemService(Context.DEVICE_POLICY_SERVICE) as? DevicePolicyManager
        return dpm?.isAdminActive(RumiDeviceAdminReceiver.componentName(context)) == true
    }

    private fun notificationGranted(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return true
        return ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
    }

    private fun buildStatusObject(): JSObject {
        val ctxJson = RumiFloatingService.latestContextJson
        return JSObject()
            .put("supported", true)
            .put("canDrawOverlays", canDrawOverlays())
            .put("notificationGranted", notificationGranted())
            .put("notificationListenerGranted", RumiNotificationListenerService.isPermissionGranted(context))
            .put("usageAccessGranted", RumiAppActivityMonitor.hasUsageAccess(context))
            .put("accessibilityGranted", RumiTypingAccessibilityService.isAccessibilityEnabled(context))
            .put("deviceAdminGranted", deviceAdminGranted())
            .put("quickNoteDirty", RumiFloatingService.quickNoteDirty)
            .put("running", RumiFloatingService.isRunning)
            .put("appInForeground", RumiFloatingService.appInForeground)
            .put("enabled", RumiPrefs.isEnabled(context))
            .put("hidden", RumiPrefs.isHidden(context))
            .put("sizeDp", RumiPrefs.getSizeDp(context))
            .put("opacity", RumiPrefs.getOpacity(context).toDouble())
            .put("speechBubbles", RumiPrefs.isSpeechBubbles(context))
            .put("mood", RumiPrefs.getMood(context))
            .put("mascot", MascotPrefs.get(context).id)
            .put("sleeping", RumiPrefs.isSleeping(context))
            .put("contextState", ctxJson.optString("state", "IDLE"))
            .put("contextProp", ctxJson.optString("prop", "none"))
            .put("mediaKind", ctxJson.optString("mediaKind", "none"))
            .put("mediaPlaying", ctxJson.optBoolean("mediaPlaying", false))
            .put("foregroundLabel", ctxJson.optString("foregroundLabel", ""))
            .put("settings", JSObject(RumiPreferences.toSettingsJson(context).toString()))
            .put("toolkit", JSObject(RumiToolkitPreferences.toToolkitConfigJson(context).toString()))
            .put("sdkInt", Build.VERSION.SDK_INT)
    }

    @PluginMethod
    fun getStatus(call: PluginCall) {
        call.resolve(buildStatusObject())
    }

    /** The persisted floating mascot and the choices Rumi Home may offer. */
    @PluginMethod
    fun getMascot(call: PluginCall) {
        call.resolve(
            JSObject()
                .put("mascot", MascotPrefs.get(context).id)
                .put("available", org.json.JSONArray(Mascot.values().map { it.id }))
        )
    }

    /**
     * Switch the single active mascot. The selection is persisted first; a running overlay is then
     * asked to rebuild itself (the service tears the old window down before attaching the new
     * one), so only one mascot can ever be on screen.
     */
    @PluginMethod
    fun setMascot(call: PluginCall) {
        val raw = call.getString("mascot")
        if (!Mascot.isValid(raw)) {
            call.reject("Unknown mascot")
            return
        }
        val changed = MascotPrefs.set(context, Mascot.fromId(raw))
        if (changed && RumiFloatingService.isRunning) {
            context.startService(Intent(context, RumiFloatingService::class.java).apply {
                action = RumiFloatingService.ACTION_MASCOT_CHANGED
            })
        }
        call.resolve(buildStatusObject().put("ok", true).put("changed", changed))
    }

    @PluginMethod
    fun openOverlaySettings(call: PluginCall) {
        val intent = Intent(
            Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
            Uri.parse("package:${context.packageName}")
        ).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        try {
            context.startActivity(intent)
            call.resolve(JSObject().put("opened", true))
        } catch (e: Exception) {
            call.reject("Could not open overlay permission settings: ${e.message}")
        }
    }

    @PluginMethod
    fun openNotificationListenerSettings(call: PluginCall) {
        val intent = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        try {
            context.startActivity(intent)
            call.resolve(JSObject().put("opened", true))
        } catch (e: Exception) {
            call.reject("Could not open notification access settings: ${e.message}")
        }
    }

    @PluginMethod
    fun openUsageAccessSettings(call: PluginCall) {
        val intent = Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        try {
            context.startActivity(intent)
            call.resolve(JSObject().put("opened", true))
        } catch (e: Exception) {
            call.reject("Could not open usage access settings: ${e.message}")
        }
    }

    @PluginMethod
    fun openAccessibilitySettings(call: PluginCall) {
        val intent = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        try {
            context.startActivity(intent)
            call.resolve(JSObject().put("opened", true))
        } catch (e: Exception) {
            call.reject("Could not open accessibility settings: ${e.message}")
        }
    }

    @PluginMethod
    fun getHomeProfile(call: PluginCall) {
        val accountId = call.getString("accountId")
        if (accountId.isNullOrBlank()) {
            call.reject("accountId is required")
            return
        }
        call.resolve(JSObject(RumiPreferences.inspectHomeProfile(context, accountId).toString()))
        refreshFloatingHomeProfile()
    }

    @PluginMethod
    fun saveHomeProfile(call: PluginCall) {
        val profile = call.getObject("profile")
        val accountId = call.getString("accountId")
        if (profile == null || accountId.isNullOrBlank()) {
            call.reject("profile and accountId are required")
            return
        }
        if (!RumiPreferences.setHomeProfile(context, accountId, org.json.JSONObject(profile.toString()))) {
            call.reject("Could not save account-scoped Rumi Home profile")
            return
        }
        refreshFloatingHomeProfile()
        call.resolve(JSObject().put("ok", true))
    }

    private fun refreshFloatingHomeProfile() {
        if (RumiFloatingService.isRunning) {
            context.startService(Intent(context, RumiFloatingService::class.java).apply {
                action = RumiFloatingService.ACTION_REFRESH
            })
        }
    }

    @PluginMethod
    fun getContextSettings(call: PluginCall) {
        call.resolve(JSObject(RumiPreferences.toSettingsJson(context).toString()))
    }

    @PluginMethod
    fun updateContextSettings(call: PluginCall) {
        call.getBoolean("contextAwarenessEnabled")?.let { RumiPreferences.setContextAwarenessEnabled(context, it) }
        call.getString("animationIntensity")?.let { RumiPreferences.setAnimationIntensity(context, it) }
        call.getBoolean("globalQuietMode")?.let { RumiPreferences.setGlobalQuietMode(context, it) }
        call.getBoolean("randomBehaviour")?.let { RumiPreferences.setRandomBehaviourEnabled(context, it) }
        call.getBoolean("batteryFriendlyMode")?.let { RumiPreferences.setBatteryFriendlyMode(context, it) }
        call.getInt("quietStartHour")?.let { RumiPreferences.setQuietStartHour(context, it) }
        call.getInt("quietEndHour")?.let { RumiPreferences.setQuietEndHour(context, it) }
        call.getBoolean("musicReactions")?.let { RumiPreferences.setMusicReactions(context, it) }
        call.getBoolean("videoReactions")?.let { RumiPreferences.setVideoReactions(context, it) }
        call.getBoolean("typingReactions")?.let { RumiPreferences.setTypingReactions(context, it) }
        call.getBoolean("browsingReactions")?.let { RumiPreferences.setBrowsingReactions(context, it) }
        call.getBoolean("gamingReactions")?.let { RumiPreferences.setGamingReactions(context, it) }
        call.getBoolean("readingReactions")?.let { RumiPreferences.setReadingReactions(context, it) }
        call.getBoolean("chargingReactions")?.let { RumiPreferences.setChargingReactions(context, it) }
        call.getBoolean("notificationReactions")?.let { RumiPreferences.setNotificationReactions(context, it) }
        call.getBoolean("nightBehaviour")?.let { RumiPreferences.setNightBehaviour(context, it) }
        if (RumiFloatingService.isRunning) {
            val intent = Intent(context, RumiFloatingService::class.java).apply {
                action = RumiFloatingService.ACTION_REFRESH
            }
            context.startService(intent)
        }
        call.resolve(buildStatusObject().put("ok", true))
    }

    @PluginMethod
    fun getAppProfiles(call: PluginCall) {
        val merged = RumiPreferences.getMergedAppProfiles(context)
        val arr = com.getcapacitor.JSArray()
        merged.values.forEach { arr.put(JSObject(it.toJson().toString())) }
        call.resolve(JSObject().put("profiles", arr))
    }

    @PluginMethod
    fun saveAppProfile(call: PluginCall) {
        val pkg = call.getString("packageName")?.trim().orEmpty()
        if (pkg.isEmpty()) {
            call.reject("packageName is required")
            return
        }
        val existing = RumiPreferences.getMergedAppProfiles(context)[pkg]
        val profile = RumiAppProfile(
            packageName = pkg,
            label = call.getString("label") ?: existing?.label ?: pkg,
            category = RumiAppCategory.fromKey(call.getString("category") ?: existing?.category?.key),
            enabled = call.getBoolean("enabled") ?: existing?.enabled ?: true,
            preferredBehaviour = call.getString("preferredBehaviour") ?: existing?.preferredBehaviour ?: "auto",
            intensity = call.getString("intensity") ?: existing?.intensity ?: "inherit",
            hideInApp = call.getBoolean("hideInApp") ?: existing?.hideInApp ?: false,
            quietMode = call.getBoolean("quietMode") ?: existing?.quietMode ?: false
        )
        RumiPreferences.saveAppProfile(context, profile)
        if (RumiFloatingService.isRunning) {
            context.startService(Intent(context, RumiFloatingService::class.java).apply {
                action = RumiFloatingService.ACTION_REFRESH
            })
        }
        call.resolve(JSObject().put("ok", true).put("profile", JSObject(profile.toJson().toString())))
    }

    @PluginMethod
    fun removeAppProfile(call: PluginCall) {
        val pkg = call.getString("packageName")?.trim().orEmpty()
        if (pkg.isNotEmpty()) {
            RumiPreferences.removeAppProfile(context, pkg)
            if (RumiFloatingService.isRunning) {
                context.startService(Intent(context, RumiFloatingService::class.java).apply {
                    action = RumiFloatingService.ACTION_REFRESH
                })
            }
        }
        call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun getContextState(call: PluginCall) {
        call.resolve(JSObject(RumiFloatingService.latestContextJson.toString()))
    }

    @PluginMethod
    fun reportInAppTyping(call: PluginCall) {
        val active = call.getBoolean("active", false) ?: false
        if (RumiFloatingService.isRunning) {
            val intent = Intent(context, RumiFloatingService::class.java).apply {
                action = RumiFloatingService.ACTION_IN_APP_TYPING
                putExtra(RumiFloatingService.EXTRA_TYPING_ACTIVE, active)
            }
            context.startService(intent)
        }
        call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun openAppInfo(call: PluginCall) {
        val intent = Intent(
            Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
            Uri.parse("package:${context.packageName}")
        ).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        try {
            context.startActivity(intent)
            call.resolve(JSObject().put("opened", true))
        } catch (e: Exception) {
            call.reject("Could not open app info settings: ${e.message}")
        }
    }

    @PluginMethod
    fun syncState(call: PluginCall) {
        call.getString("mood")?.let { RumiPrefs.setMood(context, it) }
        call.getBoolean("sleeping")?.let { RumiPrefs.setSleeping(context, it) }
        val xf = call.getDouble("xFraction")
        val yf = call.getDouble("yFraction")
        if (xf != null && yf != null) {
            RumiPrefs.setPositionFraction(context, xf.toFloat(), yf.toFloat())
        }
        if (RumiFloatingService.isRunning) {
            val intent = Intent(context, RumiFloatingService::class.java).apply {
                action = RumiFloatingService.ACTION_REFRESH
            }
            context.startService(intent)
        }
        call.resolve(buildStatusObject().put("ok", true))
    }

    @PluginMethod
    fun requestNotificationPermission(call: PluginCall) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || getPermissionState("notifications") == PermissionState.GRANTED) {
            call.resolve(JSObject().put("granted", true))
            return
        }
        requestPermissionForAlias("notifications", call, "onNotificationPermResult")
    }

    @PermissionCallback
    private fun onNotificationPermResult(call: PluginCall) {
        call.resolve(JSObject().put("granted", notificationGranted()))
    }

    @PluginMethod
    fun startFloating(call: PluginCall) {
        if (!canDrawOverlays()) {
            call.resolve(
                buildStatusObject()
                    .put("ok", false)
                    .put("needsOverlayPermission", true)
            )
            return
        }
        RumiPrefs.setHidden(context, false)
        RumiPrefs.setEnabled(context, true)
        RumiFloatingService.setAppForeground(context, true)
        val intent = Intent(context, RumiFloatingService::class.java).apply {
            action = RumiFloatingService.ACTION_START
        }
        ContextCompat.startForegroundService(context, intent)
        call.resolve(buildStatusObject().put("ok", true))
    }

    @PluginMethod
    fun stopFloating(call: PluginCall) {
        RumiPrefs.setEnabled(context, false)
        val intent = Intent(context, RumiFloatingService::class.java).apply {
            action = RumiFloatingService.ACTION_STOP
        }
        context.startService(intent)
        call.resolve(buildStatusObject().put("ok", true))
    }

    @PluginMethod
    fun setHidden(call: PluginCall) {
        val hidden = call.getBoolean("hidden", false) ?: false
        RumiPrefs.setHidden(context, hidden)
        if (RumiFloatingService.isRunning) {
            val intent = Intent(context, RumiFloatingService::class.java).apply {
                action = RumiFloatingService.ACTION_REFRESH
            }
            context.startService(intent)
        }
        call.resolve(buildStatusObject().put("ok", true))
    }

    @PluginMethod
    fun resetPosition(call: PluginCall) {
        RumiPrefs.resetPosition(context)
        if (RumiFloatingService.isRunning) {
            val intent = Intent(context, RumiFloatingService::class.java).apply {
                action = RumiFloatingService.ACTION_RESET_POSITION
            }
            context.startService(intent)
        }
        call.resolve(buildStatusObject().put("ok", true))
    }

    @PluginMethod
    fun updateConfig(call: PluginCall) {
        call.getInt("sizeDp")?.let { RumiPrefs.setSizeDp(context, it) }
        call.getDouble("opacity")?.let { RumiPrefs.setOpacity(context, it.toFloat()) }
        call.getBoolean("speechBubbles")?.let { RumiPrefs.setSpeechBubbles(context, it) }
        if (RumiFloatingService.isRunning) {
            val intent = Intent(context, RumiFloatingService::class.java).apply {
                action = RumiFloatingService.ACTION_REFRESH
            }
            context.startService(intent)
        }
        call.resolve(buildStatusObject().put("ok", true))
    }

    @PluginMethod
    fun performAction(call: PluginCall) {
        val action = call.getString("action")?.takeIf { it in setOf("pet", "feed", "play", "sleep", "wake") }
        if (action == null) {
            call.reject("A supported Rumi action is required")
            return
        }
        val intent = Intent(context, RumiFloatingService::class.java).apply {
            this.action = RumiFloatingService.ACTION_HOME_ACTION
            putExtra(RumiFloatingService.EXTRA_HOME_ACTION, action)
        }
        if (RumiFloatingService.isRunning) {
            context.startService(intent)
        } else if (canDrawOverlays()) {
            ContextCompat.startForegroundService(context, Intent(context, RumiFloatingService::class.java).apply {
                this.action = RumiFloatingService.ACTION_START
            })
            android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({ runCatching { context.startService(intent) } }, 500L)
        } else {
            call.resolve(JSObject().put("ok", false).put("needsOverlayPermission", true))
            return
        }
        call.resolve(JSObject().put("ok", true))
    }

    /**
     * Ask the single floating companion to show a mood and/or a speech bubble.
     * The web layer used to animate its own in-app Rumi for this; now it drives
     * the canonical overlay instead, so reactions are never duplicated.
     */
    @PluginMethod
    fun react(call: PluginCall) {
        val mood = call.getString("mood")?.takeIf {
            it in RumiFloatingService.REACTABLE_MOODS ||
                (MascotPrefs.get(context) == Mascot.BLUE && com.awwsheeshh.sheeshsphone.blue.BlueExpressions.has(it)) ||
                (MascotPrefs.get(context) == Mascot.GREY && GreyExpression.fromId(it) != null)
        }
        val message = call.getString("message")?.trim()?.take(220).orEmpty()
        val durationMs = (call.getInt("durationMs") ?: 2800).toLong().coerceIn(600L, 8000L)
        if (mood == null && message.isBlank()) {
            call.reject("mood or message is required")
            return
        }
        if (!RumiFloatingService.isRunning) {
            if (!canDrawOverlays()) {
                call.resolve(JSObject().put("ok", false).put("needsOverlayPermission", true))
                return
            }
            ContextCompat.startForegroundService(context, Intent(context, RumiFloatingService::class.java).apply {
                action = RumiFloatingService.ACTION_START
            })
        }
        val intent = Intent(context, RumiFloatingService::class.java).apply {
            action = RumiFloatingService.ACTION_REACT
            if (mood != null) putExtra(RumiFloatingService.EXTRA_REACT_MOOD, mood)
            if (message.isNotBlank()) putExtra(RumiFloatingService.EXTRA_REACT_MESSAGE, message)
            putExtra(RumiFloatingService.EXTRA_REACT_DURATION, durationMs)
            // Quick actions travel with the bubble; the service drops any id it
            // does not know, so a crafted payload cannot invent a button effect.
            call.getArray("actions")?.let { arr ->
                val out = org.json.JSONArray()
                for (i in 0 until minOf(arr.length(), 3)) {
                    val o = arr.optJSONObject(i) ?: continue
                    val id = o.optString("id")
                    if (id !in RumiFloatingService.ALLOWED_BUBBLE_ACTIONS) continue
                    out.put(org.json.JSONObject().put("id", id).put("label", o.optString("label", id).take(24)))
                }
                if (out.length() > 0) putExtra(RumiFloatingService.EXTRA_ACTIONS, out.toString())
            }
        }
        val deliver = {
            try {
                context.startService(intent)
                call.resolve(JSObject().put("ok", true))
            } catch (e: Exception) {
                call.reject("Could not reach the floating companion: ${e.message}")
            }
        }
        if (RumiFloatingService.isRunning) {
            deliver()
        } else {
            // The service is still starting up: deliver once it has attached.
            android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({ deliver() }, 600L)
        }
    }

    /**
     * Add a Rumi shortcut to the launcher using Android's own pinned-shortcut
     * API ([ShortcutManagerCompat]). The shortcut only launches MainActivity
     * with a route extra, so it can never start a second floating companion.
     */
    @PluginMethod
    fun createHomeShortcut(call: PluginCall) {
        val page = call.getString("page")?.takeIf { it in RumiShortcut.PAGES } ?: RumiShortcut.PAGE_HOME
        val result = RumiShortcut.requestPin(context, page)
        call.resolve(JSObject()
            .put("ok", result.ok)
            .put("supported", result.supported)
            .put("requested", result.requested)
            .put("page", page)
            .put("reason", result.reason))
    }

    /** Whether the launcher supports pinning shortcuts on this device. */
    @PluginMethod
    fun getShortcutSupport(call: PluginCall) {
        val pages = JSArray()
        RumiShortcut.PAGES.forEach { pages.put(it) }
        call.resolve(JSObject()
            .put("supported", RumiShortcut.isSupported(context))
            .put("pages", pages))
    }

    @PluginMethod
    fun getToolkitConfig(call: PluginCall) {
        call.resolve(JSObject(RumiToolkitPreferences.toToolkitConfigJson(context).toString()))
    }

    @PluginMethod
    fun saveToolkitSlots(call: PluginCall) {
        val rawArr: JSArray = call.getArray("slots") ?: run {
            call.reject("slots array is required")
            return
        }
        val parsed = RumiToolkitPreferences.parseSlotsJson(rawArr.toString())
        RumiToolkitPreferences.saveSlots(context, parsed)
        if (RumiFloatingService.isRunning) {
            context.startService(Intent(context, RumiFloatingService::class.java).apply {
                action = RumiFloatingService.ACTION_REFRESH
            })
        }
        call.resolve(buildStatusObject().put("ok", true))
    }


    @PluginMethod
    fun getQuickActionApps(call: PluginCall) {
        val launcher = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        val apps = context.packageManager.queryIntentActivities(launcher, 0)
            .filter { it.activityInfo.packageName != context.packageName }
            .distinctBy { it.activityInfo.packageName }
            .sortedBy { it.loadLabel(context.packageManager).toString().lowercase() }
        val arr = JSArray()
        apps.forEach { info ->
            arr.put(JSObject()
                .put("packageName", info.activityInfo.packageName)
                .put("label", info.loadLabel(context.packageManager).toString()))
        }
        call.resolve(JSObject().put("apps", arr))
    }

    @PluginMethod
    fun saveQuickActionSettings(call: PluginCall) {
        call.getBoolean("enabled")?.let { RumiToolkitPreferences.setQuickActionEnabled(context, it) }
        call.getString("packageName")?.let { RumiToolkitPreferences.setQuickActionPackage(context, it) }
        if (RumiFloatingService.isRunning) {
            context.startService(Intent(context, RumiFloatingService::class.java).apply {
                action = RumiFloatingService.ACTION_REFRESH
            })
        }
        call.resolve(buildStatusObject().put("ok", true))
    }

    @PluginMethod
    fun restoreToolkitDefaults(call: PluginCall) {
        RumiToolkitPreferences.restoreDefaults(context)
        if (RumiFloatingService.isRunning) {
            context.startService(Intent(context, RumiFloatingService::class.java).apply {
                action = RumiFloatingService.ACTION_REFRESH
            })
        }
        call.resolve(buildStatusObject().put("ok", true))
    }

    @PluginMethod
    fun openDeviceAdminSettings(call: PluginCall) {
        val dpm = context.getSystemService(Context.DEVICE_POLICY_SERVICE) as? DevicePolicyManager
        val active = dpm?.isAdminActive(RumiDeviceAdminReceiver.componentName(context)) == true
        val intent = if (!active) {
            Intent(DevicePolicyManager.ACTION_ADD_DEVICE_ADMIN).apply {
                putExtra(DevicePolicyManager.EXTRA_DEVICE_ADMIN, RumiDeviceAdminReceiver.componentName(context))
                putExtra(DevicePolicyManager.EXTRA_ADD_EXPLANATION, context.getString(R.string.rumi_device_admin_description))
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
        } else {
            Intent(Settings.ACTION_SECURITY_SETTINGS).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
        }
        try {
            context.startActivity(intent)
            call.resolve(JSObject().put("opened", true))
        } catch (e: Exception) {
            call.reject("Could not open device admin settings: ${e.message}")
        }
    }

    @PluginMethod
    fun consumeQuickNoteDirty(call: PluginCall) {
        val wasDirty = RumiFloatingService.quickNoteDirty
        RumiFloatingService.quickNoteDirty = false
        call.resolve(JSObject().put("dirty", wasDirty))
    }
}
