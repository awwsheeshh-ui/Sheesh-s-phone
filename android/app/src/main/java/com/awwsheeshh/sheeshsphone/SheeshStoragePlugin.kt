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
    fun getNotePinState(call: PluginCall) {
        val scope = call.getString("scope") ?: "shytphone:user:1:"
        val state = db.getNotePinState(scope)
        call.resolve(
            JSObject()
                .put("configured", state.configured)
                .put("failedAttempts", state.failedAttempts)
                .put("lockedUntil", state.lockedUntil)
        )
    }

    @PluginMethod
    fun createNotePin(call: PluginCall) {
        val scope = call.getString("scope") ?: "shytphone:user:1:"
        val pin = call.getString("pin") ?: ""
        if (!Regex("^\\d{4}$").matches(pin)) {
            call.resolve(JSObject().put("ok", false).put("error", "Enter exactly 4 numeric digits."))
            return
        }
        val ok = db.createNotePin(scope, pin)
        call.resolve(JSObject().put("ok", ok).put("configured", ok))
    }

    @PluginMethod
    fun verifyNotePin(call: PluginCall) {
        val scope = call.getString("scope") ?: "shytphone:user:1:"
        val pin = call.getString("pin") ?: ""
        if (!Regex("^\\d{4}$").matches(pin)) {
            call.resolve(JSObject().put("ok", false).put("retryAfter", 0))
            return
        }
        val res = db.verifyNotePin(scope, pin)
        call.resolve(JSObject().put("ok", res.ok).put("retryAfter", res.retryAfter))
    }

    @PluginMethod
    fun changeNotePin(call: PluginCall) {
        val scope = call.getString("scope") ?: "shytphone:user:1:"
        val currentPin = call.getString("currentPin") ?: ""
        val newPin = call.getString("newPin") ?: ""
        if (!Regex("^\\d{4}$").matches(newPin)) {
            call.resolve(JSObject().put("ok", false).put("error", "New passcode must be 4 numeric digits."))
            return
        }
        val state = db.getNotePinState(scope)
        if (state.configured) {
            val verify = db.verifyNotePin(scope, currentPin)
            if (!verify.ok) {
                call.resolve(
                    JSObject()
                        .put("ok", false)
                        .put("retryAfter", verify.retryAfter)
                        .put("error", if (verify.retryAfter > 0) "Too many attempts. Try again in ${verify.retryAfter}s." else "Current passcode is incorrect.")
                )
                return
            }
        }
        val ok = db.createNotePin(scope, newPin)
        call.resolve(JSObject().put("ok", ok).put("configured", ok))
    }

    @PluginMethod
    fun resetNotePin(call: PluginCall) {
        val scope = call.getString("scope") ?: "shytphone:user:1:"
        db.resetNotePin(scope)
        call.resolve(JSObject().put("ok", true).put("configured", false))
    }

    @PluginMethod
    fun getNotePin(call: PluginCall) {
        val scope = call.getString("scope") ?: "shytphone:user:1:"
        val state = db.getNotePinState(scope)
        // Never leak salt or pinHash to the WebView.
        call.resolve(JSObject().put("configured", state.configured))
    }

    @PluginMethod
    fun saveNotePin(call: PluginCall) {
        call.resolve(JSObject().put("ok", false).put("error", "Use createNotePin instead."))
    }

    /**
     * Re-inserts a passcode row from the device's own durable mirror.
     *
     * The web layer keeps a PBKDF2 copy of the Secret Notes passcode in the
     * SQLite-backed key/value store; when the `note_pin_settings` row is lost
     * (app update gone wrong, storage reset), this puts the same hash back so
     * the passcode and the notes behind it are not silently lost.
     */
    @PluginMethod
    fun restoreNotePin(call: PluginCall) {
        val scope = call.getString("scope") ?: "shytphone:user:1:"
        val salt = call.getString("salt") ?: ""
        val pinHash = call.getString("pinHash") ?: ""
        val iterations = (call.getInt("iterations") ?: 120_000).coerceIn(10_000, 300_000)
        val validHash = pinHash.matches(Regex("^[0-9a-f]{64}$"))
        val validSalt = salt.matches(Regex("^[0-9a-f]{8,64}$"))
        if (!validHash || !validSalt) {
            call.resolve(JSObject().put("ok", false).put("error", "Invalid passcode record."))
            return
        }
        db.restoreNotePinFull(scope, salt, pinHash, iterations)
        call.resolve(JSObject().put("ok", true).put("configured", true))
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
