package com.awwsheeshh.sheeshsphone.rumi2

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import com.awwsheeshh.rumi2.ai.Rumi2Bridge
import com.awwsheeshh.sheeshsphone.RumiFloatingService
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import org.json.JSONObject

@CapacitorPlugin(name = "Rumi2")
class Rumi2Plugin : Plugin() {

    override fun load() {
        super.load()
        Rumi2Bridge.setEventListener(context) { eventName, payloadJson ->
            val obj = runCatching { JSObject(payloadJson) }.getOrElse { JSObject() }
            notifyListeners(eventName, obj)
        }
        Rumi2ProactiveWorker.ensureScheduled(context)
    }

    override fun handleOnDestroy() {
        Rumi2Bridge.setEventListener(context, null)
        super.handleOnDestroy()
    }

    // ---- AI Runtime ----
    @PluginMethod
    fun getStatus(call: PluginCall) {
        val json = Rumi2Bridge.getStatusJson(context)
        call.resolve(JSObject(json))
    }

    @PluginMethod
    fun selectProfile(call: PluginCall) {
        val id = call.getString("profileId") ?: ""
        call.resolve(JSObject(Rumi2Bridge.selectProfile(context, id)))
    }

    @PluginMethod
    fun setBackend(call: PluginCall) {
        val backend = call.getString("backend") ?: "cpu"
        call.resolve(JSObject(Rumi2Bridge.setBackend(context, backend)))
    }

    @PluginMethod
    fun startDownload(call: PluginCall) {
        call.resolve(JSObject(Rumi2Bridge.startDownload(context)))
    }

    @PluginMethod
    fun cancelDownload(call: PluginCall) {
        call.resolve(JSObject(Rumi2Bridge.cancelDownload(context)))
    }

    @PluginMethod
    fun deleteModel(call: PluginCall) {
        val id = call.getString("profileId")
        call.resolve(JSObject(Rumi2Bridge.deleteModel(context, id)))
    }

    @PluginMethod
    fun ensureLoaded(call: PluginCall) {
        val sys = call.getString("systemInstruction") ?: ""
        call.resolve(JSObject(Rumi2Bridge.ensureLoaded(context, sys)))
    }

    @PluginMethod
    fun unload(call: PluginCall) {
        call.resolve(JSObject(Rumi2Bridge.unload(context)))
    }

    @PluginMethod
    fun generate(call: PluginCall) {
        val turnId = call.getString("turnId") ?: System.currentTimeMillis().toString()
        val prompt = call.getString("prompt") ?: ""
        val sys = call.getString("systemInstruction") ?: ""
        call.resolve(JSObject(Rumi2Bridge.generate(context, turnId, prompt, sys)))
    }

    @PluginMethod
    fun resetConversation(call: PluginCall) {
        val sys = call.getString("systemInstruction") ?: ""
        call.resolve(JSObject(Rumi2Bridge.resetConversation(context, sys)))
    }

    @PluginMethod
    fun runBenchmark(call: PluginCall) {
        Thread {
            val res = Rumi2Bridge.runBenchmark(context)
            call.resolve(JSObject(res))
        }.start()
    }

    @PluginMethod
    fun getBatteryOptimizationStatus(call: PluginCall) {
        val pm = context.getSystemService(android.content.Context.POWER_SERVICE) as? android.os.PowerManager
        val ignoring = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            pm?.isIgnoringBatteryOptimizations(context.packageName) ?: false
        } else true
        call.resolve(JSObject().put("ignoringBatteryOptimizations", ignoring))
    }

    @PluginMethod
    fun cancelGeneration(call: PluginCall) {
        call.resolve(JSObject(Rumi2Bridge.cancelGeneration(context)))
    }

    // ---- Independent SQLite Memory, Sessions, Activity ----
    @PluginMethod
    fun dbListMemories(call: PluginCall) {
        val includePrivate = call.getBoolean("includePrivate", true) ?: true
        val arr = Rumi2Database.getInstance(context).listMemories(includePrivate)
        call.resolve(JSObject().put("memories", JSArray(arr.toString())))
    }

    @PluginMethod
    fun dbUpsertMemory(call: PluginCall) {
        val mem = call.getObject("memory") ?: run { call.reject("missing memory"); return }
        Rumi2Database.getInstance(context).upsertMemory(JSONObject(mem.toString()))
        call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun dbDeleteMemory(call: PluginCall) {
        val id = call.getString("id") ?: run { call.reject("missing id"); return }
        val deleted = Rumi2Database.getInstance(context).deleteMemory(id)
        call.resolve(JSObject().put("deleted", deleted))
    }

    @PluginMethod
    fun dbSaveSession(call: PluginCall) {
        val session = call.getObject("session") ?: run { call.reject("missing session"); return }
        Rumi2Database.getInstance(context).upsertSession(JSONObject(session.toString()))
        call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun dbListSessions(call: PluginCall) {
        val limit = call.getInt("limit", 30) ?: 30
        val arr = Rumi2Database.getInstance(context).listSessions(limit)
        call.resolve(JSObject().put("sessions", JSArray(arr.toString())))
    }

    @PluginMethod
    fun dbSaveMessage(call: PluginCall) {
        val msg = call.getObject("message") ?: run { call.reject("missing message"); return }
        Rumi2Database.getInstance(context).saveMessage(JSONObject(msg.toString()))
        call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun dbListMessages(call: PluginCall) {
        val sessionId = call.getString("sessionId") ?: run { call.reject("missing sessionId"); return }
        val limit = call.getInt("limit", 100) ?: 100
        val arr = Rumi2Database.getInstance(context).listMessages(sessionId, limit)
        call.resolve(JSObject().put("messages", JSArray(arr.toString())))
    }

    @PluginMethod
    fun dbLogActivity(call: PluginCall) {
        val entry = call.getObject("entry") ?: run { call.reject("missing entry"); return }
        Rumi2Database.getInstance(context).logActivity(JSONObject(entry.toString()))
        call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun dbListActivity(call: PluginCall) {
        val limit = call.getInt("limit", 50) ?: 50
        val arr = Rumi2Database.getInstance(context).listActivity(limit)
        call.resolve(JSObject().put("entries", JSArray(arr.toString())))
    }

    @PluginMethod
    fun dbMarkUndone(call: PluginCall) {
        val id = call.getString("id") ?: run { call.reject("missing id"); return }
        val ok = Rumi2Database.getInstance(context).markActivityUndone(id)
        call.resolve(JSObject().put("ok", ok))
    }

    @PluginMethod
    fun getSetting(call: PluginCall) {
        val key = call.getString("key") ?: ""
        val def = call.getString("defaultValue") ?: ""
        call.resolve(JSObject().put("value", Rumi2Database.getInstance(context).getSetting(key, def)))
    }

    @PluginMethod
    fun setSetting(call: PluginCall) {
        val key = call.getString("key") ?: run { call.reject("missing key"); return }
        val value = call.getString("value") ?: ""
        Rumi2Database.getInstance(context).setSetting(key, value)
        call.resolve(JSObject().put("ok", true))
    }

    // ---- Alarms ----
    @PluginMethod
    fun scheduleAlarm(call: PluginCall) {
        val alarm = call.getObject("alarm") ?: run { call.reject("missing alarm"); return }
        val res = Rumi2AlarmManager.schedule(context, JSONObject(alarm.toString()))
        if (call.getBoolean("syncSystemClock", false) == true && alarm.optString("kind", "alarm") == "alarm") {
            Rumi2AlarmManager.launchSystemClockAlarm(
                context,
                alarm.optInt("hour", 7),
                alarm.optInt("minute", 0),
                alarm.optString("label", "Rumi 2.0 Alarm")
            )
        }
        call.resolve(JSObject(res.toString()))
    }

    @PluginMethod
    fun cancelAlarm(call: PluginCall) {
        val id = call.getString("id") ?: run { call.reject("missing id"); return }
        val cancelled = Rumi2AlarmManager.cancel(context, id)
        call.resolve(JSObject().put("cancelled", cancelled))
    }

    @PluginMethod
    fun snoozeAlarm(call: PluginCall) {
        val id = call.getString("id") ?: run { call.reject("missing id"); return }
        val mins = call.getInt("minutes", 10) ?: 10
        val res = Rumi2AlarmManager.snooze(context, id, mins)
        call.resolve(JSObject(res.toString()))
    }

    @PluginMethod
    fun listAlarms(call: PluginCall) {
        val arr = Rumi2Database.getInstance(context).listAlarms()
        call.resolve(JSObject().put("alarms", JSArray(arr.toString())))
    }

    @PluginMethod
    fun getAlarmCapability(call: PluginCall) {
        call.resolve(JSObject(Rumi2AlarmManager.capabilityJson(context).toString()))
    }

    @PluginMethod
    fun openExactAlarmSettings(call: PluginCall) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            runCatching {
                val intent = Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM).apply {
                    data = Uri.parse("package:${context.packageName}")
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                context.startActivity(intent)
            }
        }
        call.resolve(JSObject().put("opened", true))
    }

    // ---- Floating Companion Bubble ----
    @PluginMethod
    fun checkOverlayPermission(call: PluginCall) {
        call.resolve(JSObject().put("granted", Settings.canDrawOverlays(context)))
    }

    @PluginMethod
    fun requestOverlayPermission(call: PluginCall) {
        runCatching {
            val intent = Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:${context.packageName}")
            ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent)
        }
        call.resolve(JSObject().put("opened", true))
    }

    @PluginMethod
    fun startBubble(call: PluginCall) {
        if (!Settings.canDrawOverlays(context)) {
            call.resolve(JSObject().put("started", false).put("reason", "overlay_permission_required").put("unified", true))
            return
        }
        val intent = Intent(context, RumiFloatingService::class.java).apply {
            action = RumiFloatingService.ACTION_START
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(intent) else context.startService(intent)
        call.resolve(JSObject().put("started", true).put("unified", true))
    }

    @PluginMethod
    fun stopBubble(call: PluginCall) {
        context.startService(Intent(context, RumiFloatingService::class.java).apply {
            action = RumiFloatingService.ACTION_STOP
        })
        call.resolve(JSObject().put("stopped", true).put("unified", true))
    }

    @PluginMethod
    fun updateBubbleState(call: PluginCall) {
        val mood = call.getString("mood") ?: "idle"
        val message = call.getString("message") ?: ""
        if (RumiFloatingService.isRunning) {
            context.startService(Intent(context, RumiFloatingService::class.java).apply {
                action = RumiFloatingService.ACTION_REACT
                putExtra("mood", mood)
                putExtra("message", message)
            })
        }
        call.resolve(JSObject().put("updated", RumiFloatingService.isRunning).put("unified", true))
    }

    @PluginMethod
    fun getBubbleStatus(call: PluginCall) {
        call.resolve(JSObject()
            .put("running", RumiFloatingService.isRunning)
            .put("overlayGranted", Settings.canDrawOverlays(context))
            .put("unified", true))
    }
}
