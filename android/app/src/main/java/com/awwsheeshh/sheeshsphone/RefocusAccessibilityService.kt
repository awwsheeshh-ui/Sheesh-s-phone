package com.awwsheeshh.sheeshsphone

import android.accessibilityservice.AccessibilityService
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityWindowInfo
import android.widget.Toast

/**
 * Re-Focus enforcement. It only looks at WHICH app is in front (package name), and, only when
 * you turn on Shorts/Reels or website blocking, at a few well-known view ids / the browser URL bar.
 * It never reads typed text, passwords or messages and stores nothing.
 */
class RefocusAccessibilityService : AccessibilityService() {

    companion object {
        @Volatile var instance: RefocusAccessibilityService? = null

        fun isEnabled(ctx: Context): Boolean {
            return try {
                val flat = Settings.Secure.getString(
                    ctx.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
                ) ?: return false
                val me = ComponentName(ctx, RefocusAccessibilityService::class.java)
                flat.split(':').any { ComponentName.unflattenFromString(it) == me }
            } catch (_: Exception) {
                false
            }
        }

        // View-id fragments that identify the full-screen Shorts / Reels player. These are
        // app-internal and can change when YouTube/Instagram update - adjust here if needed.
        private val YT_SHORTS_IDS = listOf("reel_recycler", "reel_player_page_container", "reel_watch_player")
        private val IG_REELS_IDS = listOf("clips_viewer_view_pager", "clips_viewer_container", "clips_swipe_refresh_container")

        private val BROWSER_URL_BARS = mapOf(
            "com.android.chrome" to "com.android.chrome:id/url_bar",
            "com.brave.browser" to "com.brave.browser:id/url_bar",
            "com.microsoft.emmx" to "com.microsoft.emmx:id/url_bar",
            "com.vivaldi.browser" to "com.vivaldi.browser:id/url_bar",
            "com.opera.browser" to "com.opera.browser:id/url_field",
            "com.sec.android.app.sbrowser" to "com.sec.android.app.sbrowser:id/location_bar_edit_text",
            "org.mozilla.firefox" to "org.mozilla.firefox:id/mozac_browser_toolbar_url_view",
            "com.duckduckgo.mobile.android" to "com.duckduckgo.mobile.android:id/omnibarTextInput"
        )
        private const val TICK_MS = 15_000L
    }

    private val handler = Handler(Looper.getMainLooper())
    private var lastPkg: String? = null
    private var lastBlockPkg: String? = null
    private var lastBlockAt = 0L
    private var lastInspectAt = 0L
    private var shortsSeen = false

    private val tick = object : Runnable {
        override fun run() {
            val pkg = lastPkg
            val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager
            if (pm?.isInteractive != false) {
                val now = System.currentTimeMillis()
                if (pkg != null) {
                    enforce(pkg)
                    RefocusEngine.limitWarning(this@RefocusAccessibilityService, pkg, now)?.let {
                        Toast.makeText(this@RefocusAccessibilityService, "$it min left on ${appLabel(pkg)}", Toast.LENGTH_LONG).show()
                    }
                }
                RefocusEngine.dueReminder(this@RefocusAccessibilityService, now)?.let { (name, poster) ->
                    try { startActivity(RefocusReminderActivity.intentFor(this@RefocusAccessibilityService, name, poster, RefocusEngine.config(this@RefocusAccessibilityService).optBoolean("alarmSound", true))) } catch (_: Exception) {}
                }
            }
            handler.postDelayed(this, TICK_MS)
        }
    }

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
        handler.removeCallbacks(tick)
        handler.postDelayed(tick, TICK_MS)
    }

    override fun onInterrupt() {}

    override fun onUnbind(intent: Intent?): Boolean {
        instance = null
        handler.removeCallbacks(tick)
        return super.onUnbind(intent)
    }

    override fun onDestroy() {
        instance = null
        handler.removeCallbacksAndMessages(null)
        super.onDestroy()
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        val e = event ?: return
        val pkg = e.packageName?.toString() ?: return
        when (e.eventType) {
            AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED -> {
                if (pkg == "com.android.systemui") return
                if (pkg != lastPkg) ProNudge.onApp(this, pkg)
                lastPkg = pkg
                enforce(pkg)
            }
            AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED -> inspect(pkg)
            AccessibilityEvent.TYPE_VIEW_SCROLLED -> onScrolled(pkg)
        }
    }

    // ---- app blocking ---------------------------------------------------------

    private fun enforce(pkg: String) {
        val decision = RefocusEngine.evaluate(this, pkg) ?: guardWindows() ?: return
        val now = System.currentTimeMillis()
        if (pkg == lastBlockPkg && now - lastBlockAt < 1200L) return
        lastBlockPkg = pkg
        lastBlockAt = now
        if (decision.kind == "home") {
            // "Block home screen": bring the focus screen (this app) back instead of the launcher.
            val i = Intent(this, MainActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            try { startActivity(i) } catch (_: Exception) {}
            return
        }
        performGlobalAction(GLOBAL_ACTION_HOME)
        handler.postDelayed({
            try { startActivity(RefocusBlockActivity.intentFor(this, decision)) } catch (_: Exception) {}
        }, 150L)
    }

    private fun appLabel(pkg: String): String = try {
        packageManager.getApplicationLabel(packageManager.getApplicationInfo(pkg, 0)).toString()
    } catch (_: Exception) { pkg }

    /** Strict protection: a blocked app showing in a split-screen or floating window. */
    private fun guardWindows(): RefocusDecision? {
        if (!RefocusEngine.flags(this).windowGuard) return null
        return try {
            for (w in windows) {
                if (w.type != AccessibilityWindowInfo.TYPE_APPLICATION) continue
                val p = w.root?.packageName?.toString() ?: continue
                val d = RefocusEngine.evaluate(this, p)
                if (d != null && d.kind != "home") return d
            }
            null
        } catch (_: Exception) {
            null
        }
    }

    // ---- Shorts / Reels / websites (best effort) ------------------------------

    private fun inspect(pkg: String) {
        val now = System.currentTimeMillis()
        if (now - lastInspectAt < 500L) return
        val flags = RefocusEngine.flags(this)
        val isYt = pkg == RefocusEngine.YOUTUBE && flags.youtubeShorts
        val isIg = pkg == RefocusEngine.INSTAGRAM && flags.instagramReels
        val isBrowser = BROWSER_URL_BARS.containsKey(pkg) && (flags.sites.isNotEmpty() || flags.adult || flags.studySites != null)
        if (!isYt && !isIg && !isBrowser) return
        lastInspectAt = now
        val root = rootInActiveWindow ?: return
        when {
            isYt -> handleShorts(root, pkg, YT_SHORTS_IDS, flags.ytFirst, "Shorts")
            isIg -> handleShorts(root, pkg, IG_REELS_IDS, flags.igFirst, "Reels")
            isBrowser -> handleUrl(root, pkg, flags)
        }
    }

    private fun inShorts(root: AccessibilityNodeInfo, pkg: String, ids: List<String>): Boolean =
        ids.any { !root.findAccessibilityNodeInfosByViewId("$pkg:id/$it").isNullOrEmpty() }

    private fun handleShorts(root: AccessibilityNodeInfo, pkg: String, ids: List<String>, allowFirst: Boolean, label: String) {
        if (!inShorts(root, pkg, ids)) {
            shortsSeen = false
            return
        }
        if (allowFirst && !shortsSeen) {
            shortsSeen = true // let the first one play; the first swipe is blocked in onScrolled()
            return
        }
        if (!allowFirst) {
            performGlobalAction(GLOBAL_ACTION_BACK)
            Toast.makeText(this, "$label blocked by Re-Focus", Toast.LENGTH_SHORT).show()
        }
    }

    private fun onScrolled(pkg: String) {
        if (!shortsSeen) return
        if (pkg != RefocusEngine.YOUTUBE && pkg != RefocusEngine.INSTAGRAM) return
        val root = rootInActiveWindow ?: return
        val ids = if (pkg == RefocusEngine.YOUTUBE) YT_SHORTS_IDS else IG_REELS_IDS
        if (inShorts(root, pkg, ids)) {
            performGlobalAction(GLOBAL_ACTION_BACK)
            shortsSeen = false
            Toast.makeText(this, "That was your one. Blocked by Re-Focus", Toast.LENGTH_SHORT).show()
        }
    }

    private val ADULT_WORDS = listOf("porn", "xxx", "xvideos", "xnxx", "xhamster", "redtube", "youporn", "brazzers", "onlyfans", "hentai", "nsfw")

    private fun handleUrl(root: AccessibilityNodeInfo, pkg: String, flags: RefocusFlags) {
        val id = BROWSER_URL_BARS[pkg] ?: return
        val node = root.findAccessibilityNodeInfosByViewId(id)?.firstOrNull() ?: return
        val url = node.text?.toString()?.trim()?.lowercase() ?: return
        // Empty text or text with spaces is the hint / a search query, not an address.
        if (url.isEmpty() || url.contains(' ')) return
        val blocked = flags.sites.any { url.contains(it) } ||
            (flags.adult && ADULT_WORDS.any { url.contains(it) }) ||
            (flags.studySites != null && url.contains('.') && flags.studySites.none { url.contains(it) })
        if (blocked) {
            performGlobalAction(GLOBAL_ACTION_HOME)
            Toast.makeText(this, "Website blocked by Re-Focus", Toast.LENGTH_SHORT).show()
        }
    }
}
