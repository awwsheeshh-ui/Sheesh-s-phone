package com.awwsheeshh.sheeshsphone

import android.app.admin.DevicePolicyManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.drawable.Drawable
import android.net.Uri
import android.provider.Settings
import android.util.Base64
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.ByteArrayOutputStream

/**
 * Bridge between the Re-Focus web UI and Android. The UI owns all data; this plugin only
 * (1) reports which permissions are granted, (2) opens the right system settings screens,
 * (3) lists launchable apps, (4) reads usage stats, and (5) hands the blocking config to
 * RefocusEngine, which RefocusAccessibilityService enforces.
 */
@CapacitorPlugin(name = "Refocus")
class RefocusPlugin : Plugin() {

    private fun adminActive(): Boolean {
        val dpm = context.getSystemService(Context.DEVICE_POLICY_SERVICE) as? DevicePolicyManager
        return dpm?.isAdminActive(RefocusDeviceAdminReceiver.componentName(context)) == true
    }

    private fun status(): JSObject = JSObject()
        .put("native", true)
        .put("usageAccess", RumiAppActivityMonitor.hasUsageAccess(context))
        .put("accessibility", RefocusAccessibilityService.isEnabled(context))
        .put("notificationListener", RumiNotificationListenerService.isPermissionGranted(context))
        .put("deviceAdmin", adminActive())
        .put("sdk", android.os.Build.VERSION.SDK_INT)

    private fun openSettings(call: PluginCall, action: String) {
        try {
            context.startActivity(Intent(action).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            call.resolve(JSObject().put("opened", true))
        } catch (e: Exception) {
            call.reject("Could not open settings: ${e.message}")
        }
    }

    @PluginMethod
    fun getStatus(call: PluginCall) = call.resolve(status())

    @PluginMethod
    fun openUsageAccessSettings(call: PluginCall) = openSettings(call, Settings.ACTION_USAGE_ACCESS_SETTINGS)

    @PluginMethod
    fun openAccessibilitySettings(call: PluginCall) = openSettings(call, Settings.ACTION_ACCESSIBILITY_SETTINGS)

    @PluginMethod
    fun openNotificationListenerSettings(call: PluginCall) =
        openSettings(call, Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)

    @PluginMethod
    fun requestDeviceAdmin(call: PluginCall) {
        try {
            val i = Intent(DevicePolicyManager.ACTION_ADD_DEVICE_ADMIN)
                .putExtra(DevicePolicyManager.EXTRA_DEVICE_ADMIN, RefocusDeviceAdminReceiver.componentName(context))
                .putExtra(
                    DevicePolicyManager.EXTRA_ADD_EXPLANATION,
                    "Stops Re-Focus (Sheesh's Phone) from being uninstalled while you are focusing."
                )
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(i)
            call.resolve(JSObject().put("opened", true))
        } catch (e: Exception) {
            call.reject("Could not open device admin screen: ${e.message}")
        }
    }

    @PluginMethod
    fun removeDeviceAdmin(call: PluginCall) {
        try {
            val dpm = context.getSystemService(Context.DEVICE_POLICY_SERVICE) as DevicePolicyManager
            dpm.removeActiveAdmin(RefocusDeviceAdminReceiver.componentName(context))
            call.resolve(status())
        } catch (e: Exception) {
            call.reject("Could not remove device admin: ${e.message}")
        }
    }

    @PluginMethod
    fun openAppSettings(call: PluginCall) {
        try {
            val i = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + context.packageName))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(i)
            call.resolve(JSObject().put("opened", true))
        } catch (e: Exception) {
            call.reject("Could not open app info: ${e.message}")
        }
    }

    @PluginMethod
    fun launchApp(call: PluginCall) {
        val pkg = call.getString("pkg")
        val intent = if (pkg.isNullOrEmpty()) null else context.packageManager.getLaunchIntentForPackage(pkg)
        if (intent == null) {
            call.reject("App not found")
            return
        }
        try {
            context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            call.resolve(JSObject().put("opened", true))
        } catch (e: Exception) {
            call.reject("Could not open app: ${e.message}")
        }
    }

    @PluginMethod
    fun setConfig(call: PluginCall) {
        val cfg = call.getObject("config")
        if (cfg == null) {
            call.reject("config is required")
            return
        }
        RefocusEngine.saveConfig(context, cfg.toString())
        // Rumi follows Re-Focus sessions and active focus schedules without needing
        // the Rumi app/WebView to remain open.
        RumiPreferences.setRefocusStudyMode(context, RefocusEngine.activeRules(context) != null)
        if (RumiFloatingService.isRunning) {
            context.startService(Intent(context, RumiFloatingService::class.java).apply {
                action = RumiFloatingService.ACTION_REFRESH
            })
        }
        call.resolve(JSObject().put("saved", true))
    }

    @PluginMethod
    fun getUsage(call: PluginCall) {
        val start = call.data.optLong("start", 0L)
        val end = call.data.optLong("end", System.currentTimeMillis())
        if (start <= 0L || end <= start) {
            call.reject("start and end are required")
            return
        }
        if (!RumiAppActivityMonitor.hasUsageAccess(context)) {
            call.resolve(JSObject().put("granted", false).put("days", JSArray()))
            return
        }
        val days = JSArray()
        for ((day, apps) in RefocusUsage.perDay(context, start, end).toSortedMap()) {
            val o = JSObject()
            for ((pkg, ms) in apps) o.put(pkg, ms)
            days.put(JSObject().put("day", day).put("apps", o))
        }
        call.resolve(JSObject().put("granted", true).put("days", days))
    }

    @PluginMethod
    fun getApps(call: PluginCall) {
        val pm = context.packageManager
        val launch = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        val infos = try {
            pm.queryIntentActivities(launch, PackageManager.MATCH_ALL)
        } catch (e: Exception) {
            call.reject("Could not list apps: ${e.message}")
            return
        }
        val seen = HashSet<String>()
        val rows = ArrayList<Triple<String, String, Drawable?>>()
        for (info in infos) {
            val pkg = info.activityInfo?.packageName ?: continue
            if (pkg == context.packageName || !seen.add(pkg)) continue
            val label = try { info.loadLabel(pm).toString() } catch (_: Exception) { pkg }
            val icon = try { info.loadIcon(pm) } catch (_: Exception) { null }
            rows.add(Triple(pkg, label, icon))
        }
        rows.sortBy { it.second.lowercase() }
        val out = JSArray()
        for ((pkg, label, icon) in rows) {
            out.put(JSObject().put("pkg", pkg).put("label", label).put("icon", iconToBase64(icon)))
        }
        call.resolve(JSObject().put("apps", out))
    }

    private fun iconToBase64(d: Drawable?): String {
        if (d == null) return ""
        return try {
            val size = 72
            val bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
            val canvas = Canvas(bmp)
            d.setBounds(0, 0, size, size)
            d.draw(canvas)
            val bos = ByteArrayOutputStream()
            bmp.compress(Bitmap.CompressFormat.PNG, 90, bos)
            bmp.recycle()
            Base64.encodeToString(bos.toByteArray(), Base64.NO_WRAP)
        } catch (_: Exception) {
            ""
        }
    }
}
