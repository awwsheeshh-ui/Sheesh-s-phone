package com.awwsheeshh.sheeshsphone.nightmare

import com.awwsheeshh.sheeshsphone.RumiPreferences
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import org.json.JSONArray
import org.json.JSONObject

/**
 * The phone's side of Nightmare's settings screen: settings, protected apps,
 * packs, history and the permission state. All decisions stay in Kotlin; the web
 * layer only shows what this returns.
 */
@CapacitorPlugin(name = "Nightmare")
class NightmarePlugin : Plugin() {

    private val kv get() = NightmarePrefs(context)

    @PluginMethod
    fun getStatus(call: PluginCall) {
        try {
            val settings = NightmareStore.settings(kv)
            val packs = JSONArray()
            NightmareStore.packs(kv).forEach { packs.put(it) }
            val result = JSObject()
            result.put("settings", settings)
            result.put("packs", packs)
            result.put("access", NightmareStore.access(kv))
            result.put("history", NightmareStore.history(kv))
            result.put("mascot", RumiPreferences.getActiveMascotId(context))
            val permission = JSObject()
            permission.put("accessibility", NightmareService.isEnabled(context))
            result.put("permission", permission)
            result.put("engineVersion", NightmareBank.ENGINE_VERSION)
            result.put("available", true)
            call.resolve(result)
        } catch (e: Exception) {
            call.reject(e.message ?: "Nightmare settings could not be read.")
        }
    }

    @PluginMethod
    fun saveSettings(call: PluginCall) {
        val incoming = call.getObject("settings") ?: run { call.reject("settings are required"); return }
        try {
            val saved = NightmareStore.saveSettings(kv, JSONObject(incoming.toString()))
            call.resolve(JSObject().put("settings", saved))
        } catch (e: Exception) {
            call.reject(e.message ?: "Nightmare settings could not be saved.")
        }
    }

    @PluginMethod
    fun revokeAll(call: PluginCall) {
        NightmareEngine.revokeAll(kv)
        call.resolve()
    }

    @PluginMethod
    fun listInstalledApps(call: PluginCall) {
        try {
            val pm = context.packageManager
            val launcher = android.content.Intent(android.content.Intent.ACTION_MAIN).addCategory(android.content.Intent.CATEGORY_LAUNCHER)
            val apps = JSONArray()
            pm.queryIntentActivities(launcher, 0)
                .map { it.activityInfo.applicationInfo }
                .distinctBy { it.packageName }
                .sortedBy { pm.getApplicationLabel(it).toString().lowercase() }
                .forEach { info ->
                    if (info.packageName == context.packageName) return@forEach
                    apps.put(JSObject().apply {
                        put("packageName", info.packageName)
                        put("label", pm.getApplicationLabel(info).toString())
                    })
                }
            call.resolve(JSObject().put("apps", apps))
        } catch (e: Exception) {
            call.reject(e.message ?: "The installed apps could not be listed.")
        }
    }

    @PluginMethod
    fun importPack(call: PluginCall) {
        val json = call.getString("json") ?: run { call.reject("json is required"); return }
        try {
            val result = NightmareStore.importPack(kv, json, "manual", System.currentTimeMillis())
            val out = JSObject()
            out.put("ok", result.optBoolean("ok", false))
            result.optJSONObject("pack")?.let { out.put("pack", it) }
            result.optJSONArray("errors")?.let { out.put("errors", it) }
            result.optJSONArray("warnings")?.let { out.put("warnings", it) }
            call.resolve(out)
        } catch (e: Exception) {
            call.reject(e.message ?: "The pack could not be imported.")
        }
    }

    @PluginMethod
    fun removePack(call: PluginCall) {
        val packId = call.getString("packId") ?: run { call.reject("packId is required"); return }
        call.resolve(JSObject().put("removed", NightmareStore.removePack(kv, packId)))
    }

    @PluginMethod
    fun setPackEnabled(call: PluginCall) {
        val packId = call.getString("packId") ?: run { call.reject("packId is required"); return }
        val enabled = call.getBoolean("enabled", true) ?: true
        call.resolve(JSObject().put("changed", NightmareStore.setPackEnabled(kv, packId, enabled)))
    }

    @PluginMethod
    fun checkPackUpdates(call: PluginCall) {
        val autoOnly = call.getBoolean("autoOnly", false) ?: false
        if (autoOnly && !NightmareStore.settings(kv).optBoolean("autoUpdatePacks", true)) {
            call.resolve(JSObject().put("installed", JSONArray()).put("skipped", JSONArray()))
            return
        }
        // Network work must not run on the WebView/UI thread.
        Thread {
            val result = try {
                NightmarePackUpdater.check(kv, System.currentTimeMillis())
            } catch (e: Exception) {
                JSONObject().put("installed", JSONArray()).put("skipped", JSONArray())
                    .put("errors", JSONArray(listOf(e.message ?: "Shytstore could not be reached.")))
            }
            getActivity().runOnUiThread { call.resolve(JSObject().put("result", result).also { it.put("ok", result.optBoolean("ok", false)) }) }
        }.start()
    }

    @PluginMethod
    fun openAccessibilitySettings(call: PluginCall) {
        try {
            val intent = android.content.Intent(android.provider.Settings.ACTION_ACCESSIBILITY_SETTINGS)
                .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent)
            call.resolve()
        } catch (e: Exception) {
            call.reject(e.message ?: "Android did not open its accessibility settings.")
        }
    }
}
