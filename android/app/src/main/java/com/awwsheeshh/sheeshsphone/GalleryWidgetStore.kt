package com.awwsheeshh.sheeshsphone

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Persistent state behind the Android home-screen Widget Gallery widgets.
 *
 * The WebView owns the real data (tasks, habits, goals, syllabus) and the widget
 * configurations. It pushes one JSON snapshot ({"instances":[{id,type,designId,size,
 * style,opts,data}]}) here; native widgets render from it even while the app is closed.
 * Each placed launcher widget is bound to exactly one instance id, which is what lets two
 * widgets of the same design carry different configurations.
 *
 * Taps on to-do / habit rows are applied to the snapshot immediately (so the widget responds)
 * and queued as actions; the WebView applies them to the real apps the next time it runs.
 */
object GalleryWidgetStore {
    const val PREFS = "sheesh_gallery_widgets"
    private const val KEY_INSTANCES = "instances"
    private const val KEY_BINDS = "binds"
    private const val KEY_ACTIONS = "actions"
    private const val KEY_PENDING = "pending"
    private const val MAX_ACTIONS = 200

    private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    // ---------------------------------------------------------------- instances
    @Synchronized
    fun saveInstances(context: Context, payload: String): Boolean {
        val root = try { JSONObject(payload) } catch (_: Exception) { return false }
        if (root.optJSONArray("instances") == null) return false
        prefs(context).edit().putString(KEY_INSTANCES, root.toString()).apply()
        return true
    }

    @Synchronized
    fun instances(context: Context): JSONArray {
        val raw = prefs(context).getString(KEY_INSTANCES, null) ?: return JSONArray()
        return try { JSONObject(raw).optJSONArray("instances") ?: JSONArray() } catch (_: Exception) { JSONArray() }
    }

    fun instance(context: Context, id: String?): JSONObject? {
        if (id.isNullOrEmpty()) return null
        val list = instances(context)
        for (i in 0 until list.length()) {
            val item = list.optJSONObject(i) ?: continue
            if (item.optString("id") == id) return item
        }
        return null
    }

    // ------------------------------------------------------------------- binds
    @Synchronized
    fun binds(context: Context): JSONObject = try {
        JSONObject(prefs(context).getString(KEY_BINDS, null) ?: "{}")
    } catch (_: Exception) { JSONObject() }

    @Synchronized
    fun bind(context: Context, widgetId: Int, instanceId: String) {
        prefs(context).edit().putString(KEY_BINDS, binds(context).put(widgetId.toString(), instanceId).toString()).apply()
    }

    @Synchronized
    fun unbind(context: Context, widgetId: Int) {
        val b = binds(context); b.remove(widgetId.toString())
        prefs(context).edit().putString(KEY_BINDS, b.toString()).apply()
    }

    fun instanceIdFor(context: Context, widgetId: Int): String? =
        binds(context).optString(widgetId.toString(), "").ifEmpty { null }

    // -------------------------------------------------- pending pin (FIFO of instance ids)
    @Synchronized
    fun addPending(context: Context, instanceId: String) {
        val arr = try { JSONArray(prefs(context).getString(KEY_PENDING, "[]")) } catch (_: Exception) { JSONArray() }
        arr.put(JSONObject().put("id", instanceId).put("t", System.currentTimeMillis()))
        prefs(context).edit().putString(KEY_PENDING, arr.toString()).apply()
    }

    @Synchronized
    fun takePending(context: Context): String? {
        val arr = try { JSONArray(prefs(context).getString(KEY_PENDING, "[]")) } catch (_: Exception) { JSONArray() }
        // Requests older than 10 minutes were never completed; ignore them.
        val fresh = JSONArray()
        for (i in 0 until arr.length()) { val o = arr.optJSONObject(i) ?: continue; if (System.currentTimeMillis() - o.optLong("t") < 600_000L) fresh.put(o) }
        if (fresh.length() == 0) { prefs(context).edit().putString(KEY_PENDING, "[]").apply(); return null }
        val first = fresh.optJSONObject(0)?.optString("id")
        val rest = JSONArray()
        for (i in 1 until fresh.length()) rest.put(fresh.opt(i))
        prefs(context).edit().putString(KEY_PENDING, rest.toString()).apply()
        return first?.ifEmpty { null }
    }

    // ----------------------------------------------------------------- actions
    @Synchronized
    fun enqueue(context: Context, action: JSONObject) {
        val arr = try { JSONArray(prefs(context).getString(KEY_ACTIONS, "[]")) } catch (_: Exception) { JSONArray() }
        val trimmed = JSONArray()
        val start = maxOf(0, arr.length() - MAX_ACTIONS + 1)
        for (i in start until arr.length()) trimmed.put(arr.opt(i))
        trimmed.put(action)
        prefs(context).edit().putString(KEY_ACTIONS, trimmed.toString()).apply()
    }

    @Synchronized
    fun drain(context: Context): JSONArray {
        val arr = try { JSONArray(prefs(context).getString(KEY_ACTIONS, "[]")) } catch (_: Exception) { JSONArray() }
        prefs(context).edit().putString(KEY_ACTIONS, "[]").apply()
        return arr
    }

    /**
     * Flip one to-do task / habit in the stored snapshot so the widget redraws at once, and queue
     * the action for the real app. Returns false when the item is not in the snapshot.
     */
    @Synchronized
    fun toggleLocal(context: Context, instanceId: String, itemId: String): Boolean {
        val raw = prefs(context).getString(KEY_INSTANCES, null) ?: return false
        val root = try { JSONObject(raw) } catch (_: Exception) { return false }
        val list = root.optJSONArray("instances") ?: return false
        for (i in 0 until list.length()) {
            val inst = list.optJSONObject(i) ?: continue
            if (inst.optString("id") != instanceId) continue
            val data = inst.optJSONObject("data") ?: return false
            when (inst.optString("type")) {
                "todo" -> {
                    val tasks = data.optJSONArray("tasks") ?: return false
                    for (j in 0 until tasks.length()) {
                        val t = tasks.optJSONObject(j) ?: continue
                        if (t.optString("id") != itemId) continue
                        val done = !t.optBoolean("done", false)
                        t.put("done", done)
                        enqueue(context, JSONObject().put("type", "todo.toggle").put("id", itemId).put("completed", done))
                        prefs(context).edit().putString(KEY_INSTANCES, root.toString()).apply()
                        return true
                    }
                }
                "habit" -> {
                    val habits = data.optJSONArray("habits") ?: return false
                    for (j in 0 until habits.length()) {
                        val h = habits.optJSONObject(j) ?: continue
                        if (h.optString("id") != itemId) continue
                        val done = !h.optBoolean("done", false)
                        h.put("done", done)
                        data.put("done", maxOf(0, data.optInt("done") + if (done) 1 else -1))
                        val date = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())
                        enqueue(context, JSONObject().put("type", "habit.toggle").put("id", itemId).put("date", date).put("done", done))
                        prefs(context).edit().putString(KEY_INSTANCES, root.toString()).apply()
                        return true
                    }
                }
            }
        }
        return false
    }
}
