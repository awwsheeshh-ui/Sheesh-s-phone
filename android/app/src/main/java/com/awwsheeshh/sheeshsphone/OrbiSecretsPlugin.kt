package com.awwsheeshh.sheeshsphone

import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/** Keystore-backed provider credential vault, independent of every inference runtime. */
@CapacitorPlugin(name = "OrbiSecrets")
class OrbiSecretsPlugin : Plugin() {
    private val store by lazy { OrbiSecretStore(context) }

    @PluginMethod fun save(call: PluginCall) {
        try { store.save(call.getString("provider") ?: "", call.getString("secret") ?: ""); call.resolve(JSObject().put("ok", true)) }
        catch (_: Throwable) { call.resolve(JSObject().put("ok", false).put("error", "secret_save_failed")) }
    }
    @PluginMethod fun has(call: PluginCall) {
        call.resolve(JSObject().put("ok", true).put("present", store.has(call.getString("provider") ?: "")))
    }
    @PluginMethod fun get(call: PluginCall) {
        call.resolve(JSObject().put("ok", true).put("secret", store.get(call.getString("provider") ?: "") ?: ""))
    }
    @PluginMethod fun remove(call: PluginCall) {
        call.resolve(JSObject().put("ok", true).put("deleted", store.delete(call.getString("provider") ?: "")))
    }
}
