package com.awwsheeshh.sheeshsphone

import android.app.Activity
import android.content.Intent
import android.util.Base64
import androidx.activity.result.ActivityResult
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import org.json.JSONObject

@CapacitorPlugin(name = "SheeshStorage")
class SheeshStoragePlugin : Plugin() {

    private val db: SheeshDatabaseHelper by lazy { SheeshDatabaseHelper.getInstance(context) }

    @PluginMethod
    fun getAllKv(call: PluginCall) {
        val scope = call.getString("scope") ?: "shytphone:user:1:"
        val itemsJson = JSONObject(db.getAllKvJson(scope))
        val items = JSObject()
        val keys = itemsJson.keys()
        while (keys.hasNext()) {
            val k = keys.next()
            items.put(k, itemsJson.getString(k))
        }
        val ret = JSObject()
        ret.put("items", items)
        call.resolve(ret)
    }

    @PluginMethod
    fun setKv(call: PluginCall) {
        val scope = call.getString("scope") ?: "shytphone:user:1:"
        val key = call.getString("key") ?: return call.reject("Missing key")
        val value = call.getString("value") ?: ""
        db.setKv(scope, key, value)
        call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun removeKv(call: PluginCall) {
        val scope = call.getString("scope") ?: "shytphone:user:1:"
        val key = call.getString("key") ?: return call.reject("Missing key")
        db.removeKv(scope, key)
        call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun loadSnapshot(call: PluginCall) {
        val scope = call.getString("scope") ?: "shytphone:user:1:"
        val feature = call.getString("feature") ?: return call.reject("Missing feature")
        val snap = db.loadSnapshot(scope, feature)
        val ret = JSObject()
        if (snap.data != null) ret.put("data", snap.data) else ret.put("data", JSONObject.NULL)
        ret.put("revision", snap.revision)
        ret.put("updatedAt", snap.updatedAt)
        call.resolve(ret)
    }

    @PluginMethod
    fun saveSnapshot(call: PluginCall) {
        val scope = call.getString("scope") ?: "shytphone:user:1:"
        val feature = call.getString("feature") ?: return call.reject("Missing feature")
        val data = call.getString("data") ?: return call.reject("Missing data")
        val revision = call.getInt("revision") ?: 1
        val updatedAt = call.getLong("updatedAt") ?: (System.currentTimeMillis() / 1000L)
        val saved = db.saveSnapshot(scope, feature, data, revision, updatedAt)
        val ret = JSObject()
        ret.put("ok", true)
        ret.put("revision", saved.revision)
        ret.put("updatedAt", saved.updatedAt)
        call.resolve(ret)
    }

    @PluginMethod
    fun getSecurityState(call: PluginCall) {
        val state = db.getSecurityState()
        val ret = JSObject()
        ret.put("configured", state.configured)
        ret.put("lockEnabled", state.lockEnabled)
        ret.put("failedAttempts", state.failedAttempts)
        ret.put("lockedUntil", state.lockedUntil)
        call.resolve(ret)
    }

    @PluginMethod
    fun savePin(call: PluginCall) {
        val pin = call.getString("pin") ?: ""
        if (!Regex("^\\d{4}$").matches(pin)) {
            call.resolve(JSObject().put("ok", false).put("error", "Enter exactly four digits."))
            return
        }
        val enableLock = call.getBoolean("enableLock", true) ?: true
        db.savePin(pin, enableLock)
        call.resolve(JSObject().put("ok", true).put("configured", true).put("lockEnabled", enableLock))
    }

    @PluginMethod
    fun setLockEnabled(call: PluginCall) {
        val enabled = call.getBoolean("enabled", false) ?: false
        db.setLockEnabled(enabled)
        call.resolve(JSObject().put("ok", true).put("lockEnabled", enabled))
    }

    @PluginMethod
    fun verifyPin(call: PluginCall) {
        val pin = call.getString("pin") ?: ""
        val res = db.verifyPin(pin)
        call.resolve(JSObject().put("ok", res.ok).put("retryAfter", res.retryAfter))
    }

    @PluginMethod
    fun getNotePin(call: PluginCall) {
        val scope = call.getString("scope") ?: "shytphone:user:1:"
        val pair = db.getNotePin(scope)
        val ret = JSObject()
        if (pair != null) {
            ret.put("settings", JSObject().put("salt", pair.first).put("pinHash", pair.second))
        } else {
            ret.put("settings", JSONObject.NULL)
        }
        call.resolve(ret)
    }

    @PluginMethod
    fun saveNotePin(call: PluginCall) {
        val scope = call.getString("scope") ?: "shytphone:user:1:"
        val salt = call.getString("salt") ?: ""
        val pinHash = call.getString("pinHash") ?: ""
        if (salt.isEmpty() || pinHash.isEmpty()) {
            call.resolve(JSObject().put("ok", false))
            return
        }
        db.saveNotePin(scope, salt, pinHash)
        call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun exportFile(call: PluginCall) {
        val filename = call.getString("filename") ?: "sheeshs-phone-export.json"
        val mimeType = call.getString("mimeType") ?: "application/json"
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = mimeType
            putExtra(Intent.EXTRA_TITLE, filename)
        }
        startActivityForResult(call, intent, "onExportFileResult")
    }

    @ActivityCallback
    private fun onExportFileResult(call: PluginCall, result: ActivityResult) {
        if (result.resultCode != Activity.RESULT_OK || result.data?.data == null) {
            call.resolve(JSObject().put("ok", false).put("cancelled", true))
            return
        }
        val uri = result.data!!.data!!
        val contentBase64 = call.getString("contentBase64") ?: ""
        try {
            val bytes = Base64.decode(contentBase64, Base64.DEFAULT)
            context.contentResolver.openOutputStream(uri)?.use { out ->
                out.write(bytes)
                out.flush()
            }
            call.resolve(JSObject().put("ok", true).put("uri", uri.toString()))
        } catch (e: Exception) {
            call.reject("Could not write export file: ${e.message}")
        }
    }

    @PluginMethod
    fun pickJsonFile(call: PluginCall) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "*/*"
            putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("application/json", "text/plain"))
        }
        startActivityForResult(call, intent, "onPickJsonResult")
    }

    @ActivityCallback
    private fun onPickJsonResult(call: PluginCall, result: ActivityResult) {
        if (result.resultCode != Activity.RESULT_OK || result.data?.data == null) {
            call.resolve(JSObject().put("cancelled", true))
            return
        }
        val uri = result.data!!.data!!
        try {
            val text = context.contentResolver.openInputStream(uri)?.bufferedReader()?.use { it.readText() } ?: ""
            call.resolve(JSObject().put("cancelled", false).put("text", text))
        } catch (e: Exception) {
            call.reject("Could not read backup file: ${e.message}")
        }
    }
}
