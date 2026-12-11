package com.awwsheeshh.sheeshsphone.nightmare

import android.app.Activity
import android.content.Context
import android.content.Intent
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
        window.setBackgroundDrawableResource(android.R.color.transparent)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON or WindowManager.LayoutParams.FLAG_DIM_BEHIND)
        window.setDimAmount(0.18f)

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
            setBackgroundColor(android.graphics.Color.TRANSPARENT)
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
        finish()
        overridePendingTransition(0, 0)
    }

    /** Return to the launcher so closing a denied gate never reveals the app underneath. */
    private fun finishToHome() {
        if (finished) return
        finished = true
        // Keep isShowing latched until onDestroy so the app's last foreground
        // event cannot race another gate on top of this one.
        val returnedHome = NightmareService.instance?.sendUserHome() == true
        if (!returnedHome) {
            try {
                startActivity(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME))
            } catch (_: Exception) {}
        }
        finish()
        overridePendingTransition(0, 0)
    }

    @Deprecated("The system back gesture cannot bypass the gate.")
    override fun onBackPressed() {
        if (question == null) finishToHome() else giveUp()
    }

    private fun giveUp() {
        if (finished) return
        NightmareEngine.log(kv, targetPkg, label, "gave-up", System.currentTimeMillis())
        finishToHome()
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
            val answer = NightmareBank.parseSubmittedAnswer(answerJson)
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
            // The protected app stayed underneath the translucent gate; revealing
            // it is immediate and avoids relaunching it (which caused the delay).
            runOnUiThread { finishQuietly() }
        }

        /** Called after wrong-answer feedback: the cooldown remains stored and we leave the blocked app. */
        @JavascriptInterface
        fun deny() = runOnUiThread { finishToHome() }

        /** The cooldown/no-pack screen must not reveal its protected app when dismissed. */
        @JavascriptInterface
        fun dismiss() = runOnUiThread { finishToHome() }

        @JavascriptInterface
        fun giveUp() = runOnUiThread { this@NightmareGateActivity.giveUp() }

        @JavascriptInterface
        fun ready() = runOnUiThread { if (!finished) webView.visibility = View.VISIBLE }
    }
}
