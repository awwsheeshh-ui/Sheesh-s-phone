package com.awwsheeshh.sheeshsphone

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.ContextCompat
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback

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
    }

    override fun handleOnStart() {
        super.handleOnStart()
        RumiFloatingService.setAppForeground(context, true)
    }

    override fun handleOnResume() {
        super.handleOnResume()
        RumiFloatingService.setAppForeground(context, true)
        notifyListeners("rumiStatusChanged", buildStatusObject())
    }

    override fun handleOnStop() {
        RumiFloatingService.setAppForeground(context, false)
        super.handleOnStop()
    }

    override fun handleOnDestroy() {
        RumiFloatingService.setAppForeground(context, false)
        RumiFloatingService.stateListener = null
        super.handleOnDestroy()
    }

    private fun canDrawOverlays(): Boolean = Settings.canDrawOverlays(context)

    private fun notificationGranted(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return true
        return ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
    }

    private fun buildStatusObject(): JSObject {
        return JSObject()
            .put("supported", true)
            .put("canDrawOverlays", canDrawOverlays())
            .put("notificationGranted", notificationGranted())
            .put("running", RumiFloatingService.isRunning)
            .put("appInForeground", RumiFloatingService.appInForeground)
            .put("enabled", RumiPrefs.isEnabled(context))
            .put("hidden", RumiPrefs.isHidden(context))
            .put("sizeDp", RumiPrefs.getSizeDp(context))
            .put("opacity", RumiPrefs.getOpacity(context).toDouble())
            .put("speechBubbles", RumiPrefs.isSpeechBubbles(context))
            .put("mood", RumiPrefs.getMood(context))
            .put("sleeping", RumiPrefs.isSleeping(context))
            .put("sdkInt", Build.VERSION.SDK_INT)
    }

    @PluginMethod
    fun getStatus(call: PluginCall) {
        call.resolve(buildStatusObject())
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
    fun openInteractionPanel(call: PluginCall) {
        if (!canDrawOverlays()) {
            call.resolve(buildStatusObject().put("ok", false).put("needsOverlayPermission", true))
            return
        }
        val intent = Intent(context, RumiFloatingService::class.java).apply {
            action = RumiFloatingService.ACTION_OPEN_PANEL
        }
        if (RumiFloatingService.isRunning) {
            context.startService(intent)
        } else {
            ContextCompat.startForegroundService(context, intent)
        }
        call.resolve(buildStatusObject().put("ok", true))
    }
}
