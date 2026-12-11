package com.awwsheeshh.sheeshsphone.nightmare

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import android.view.View
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.webkit.WebViewClient
import com.awwsheeshh.sheeshsphone.RumiPreferences
import org.json.JSONArray
import org.json.JSONObject

/**
 * The gate itself: Orbie, one question, and the options, over whatever app was
 * opened. It is a real activity rather than a web overlay because the phone's
 * WebView loses the foreground the moment a protected app is opened.
 *
 * The page is a bundled asset (assets/public/nightmare-gate.html) so it works
 * offline and cannot be swapped from the network. It only renders; every
 * decision (which question, right or wrong, how long) comes from NightmareBank
 * and NightmareEngine through the small bridge below.
 *
 * Nothing here touches Rumi's floating window or its saved visibility. Orbie is
 * drawn inside this activity for the length of the interaction and disappears
 * with it, so her normal state is exactly what it was before.
 */
class NightmareGateActivity : Activity() {

    companion object {
        @Volatile var isShowing = false
        private const val X_PKG = "pkg"

        fun intentFor(ctx: Context, pkg: String): Intent =
            Intent(ctx, NightmareGateActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_NO_ANIMATION)
                .putExtra(X_PKG, pkg)
    }

    private lateinit var kv: NightmarePrefs
    private lateinit var targetPkg: String
    private lateinit var webView: WebView
    private var label = ""
    private var question: JSONObject? = null
    private var cooldownUntil = 0L
    private var finished = false

    private fun appLabel(pkg: String): String = try {
        packageManager.getApplicationLabel(packageManager.getApplicationInfo(pkg, 0)).toString()
    } catch (_: Exception) {
        pkg.substringAfterLast('.')
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        isShowing = true
        kv = NightmarePrefs(this)
        targetPkg = intent?.getStringExtra(X_PKG) ?: ""
        if (targetPkg.isEmpty()) { finishQuietly(); return }
        label = appLabel(targetPkg)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        val now = System.currentTimeMillis()
        val decision = NightmareEngine.decide(kv, targetPkg, now)
        cooldownUntil = decision.cooldownUntil
        if (decision.reason == "question") {
            question = NightmareBank.select(
                NightmareBank.activeQuestions(NightmareStore.packs(kv)),
                recent = NightmareStore.recentlySeen(kv)
            )
            question?.let { NightmareStore.markSeen(kv, it.optString("id"), now) }
        }

        webView = WebView(this).apply {
            setBackgroundColor(Color.parseColor("#0d0b14"))
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = false
            settings.allowFileAccess = true
            settings.allowContentAccess = false
            settings.blockNetworkLoads = true // the gate never needs the network
            addJavascriptInterface(Bridge(), "NightmareHost")
            webViewClient = WebViewClient()
            loadUrl("file:///android_asset/public/nightmare-gate.html")
        }
        setContentView(webView)
        webView.visibility = View.INVISIBLE
    }

    private fun finishQuietly() {
        finished = true
        isShowing = false
        finish()
        overridePendingTransition(0, 0)
    }

    /** Relaunches only the app that was being opened. */
    private fun openTarget() {
        val launch = packageManager.getLaunchIntentForPackage(targetPkg) ?: return
        NightmareService.instance?.let {
            it.suppressPkg = targetPkg
            it.suppressUntil = System.currentTimeMillis() + 4000
        }
        try {
            startActivity(launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        } catch (_: Exception) {
        }
    }

    @Deprecated("The system back gesture closes the gate without granting access.")
    override fun onBackPressed() {
        giveUp()
    }

    private fun giveUp() {
        if (finished) return
        NightmareEngine.log(kv, targetPkg, label, "gave-up", System.currentTimeMillis())
        finishQuietly()
    }

    override fun onDestroy() {
        isShowing = false
        try { webView.removeJavascriptInterface("NightmareHost") } catch (_: Exception) {}
        super.onDestroy()
    }

    inner class Bridge {

        @JavascriptInterface
        fun payload(): String {
            val settings = NightmareStore.settings(kv)
            val out = JSONObject()
                .put("appLabel", label)
                .put("packageName", targetPkg)
                .put("mascot", RumiPreferences.getActiveMascotId(this@NightmareGateActivity))
                .put("durations", settings.optJSONArray("durations") ?: JSONArray())
                .put("customDuration", settings.optBoolean("customDuration", true))
                .put("cooldownMinutes", settings.optInt("cooldownMinutes", 10))
                .put("cooldownUntil", cooldownUntil)
                .put("question", question ?: JSONObject.NULL)
            return out.toString()
        }

        /** Marks the answer. A wrong answer starts the cooldown right here. */
        @JavascriptInterface
        fun submit(answerJson: String): String {
            val q = question ?: return JSONObject().put("correct", false).put("explanation", "").toString()
            val answer: Any = try {
                val trimmed = answerJson.trim()
                when {
                    trimmed.startsWith("[") -> JSONArray(trimmed)
                    trimmed.startsWith("{") -> JSONObject(trimmed)
                    else -> JSONObject().put("value", trimmed)
                }
            } catch (_: Exception) {
                JSONObject().put("value", answerJson)
            }
            val result = NightmareBank.evaluate(q, answer)
            val now = System.currentTimeMillis()
            if (!result.optBoolean("correct", false)) {
                val minutes = NightmareStore.settings(kv).optInt("cooldownMinutes", 10)
                NightmareEngine.startCooldown(kv, targetPkg, minutes, now)
                NightmareEngine.log(kv, targetPkg, label, "wrong", now)
                result.put("cooldownMinutes", minutes)
            }
            return result.toString()
        }

        @JavascriptInterface
        fun grant(minutes: Int) {
            if (finished) return
            val now = System.currentTimeMillis()
            val safe = minutes.coerceIn(1, 240)
            NightmareEngine.grant(kv, targetPkg, safe, now)
            NightmareEngine.log(kv, targetPkg, label, "granted", now, safe)
            runOnUiThread {
                finished = true
                isShowing = false
                openTarget()
                finish()
                overridePendingTransition(0, 0)
            }
        }

        @JavascriptInterface
        fun giveUp() = runOnUiThread { this@NightmareGateActivity.giveUp() }

        @JavascriptInterface
        fun ready() = runOnUiThread { if (!finished) webView.visibility = View.VISIBLE }
    }
}
