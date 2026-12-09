package com.awwsheeshh.sheeshsphone

import android.content.Context
import android.content.Intent
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat

/**
 * "Add to Home Screen" for Rumi.
 *
 * Uses Android's supported pinned-shortcut API (ShortcutManagerCompat), which
 * asks the launcher to place a shortcut icon. The shortcut is a plain
 * MainActivity launch with a route extra — it never starts a service and never
 * creates another floating companion, it only opens the existing Rumi
 * experience on the requested page.
 */
object RumiShortcut {

    const val PAGE_HOME = "home"
    const val PAGE_PERSONALITY = "personality"
    const val PAGE_WARDROBE = "wardrobe"
    const val PAGE_COMPANION = "companion"

    /** Pages a pinned shortcut may open. Anything else falls back to Home. */
    val PAGES = setOf(PAGE_HOME, PAGE_PERSONALITY, PAGE_WARDROBE, PAGE_COMPANION)

    const val EXTRA_OPEN_RUMI_HOME = "open_rumi_home"
    const val EXTRA_RUMI_HOME_PAGE = "rumi_home_page"
    private const val SHORTCUT_ID_PREFIX = "rumi_home_"

    data class PinResult(
        val ok: Boolean,
        val supported: Boolean,
        val requested: Boolean,
        val reason: String
    )

    fun isSupported(context: Context): Boolean =
        ShortcutManagerCompat.isRequestPinShortcutSupported(context)

    /** Shortcut id is stable per page so re-adding replaces instead of duplicating. */
    fun shortcutId(page: String): String = SHORTCUT_ID_PREFIX + page

    fun shortLabel(page: String): String = when (page) {
        PAGE_PERSONALITY -> "Orbie Personality"
        PAGE_WARDROBE -> "Orbie Wardrobe"
        PAGE_COMPANION -> "Orbie Settings"
        else -> "Orbies"
    }

    fun longLabel(page: String): String = when (page) {
        PAGE_PERSONALITY -> "Open Orbie personality settings"
        PAGE_WARDROBE -> "Open the equipped Orbie's wardrobe"
        PAGE_COMPANION -> "Open Orbie companion settings"
        else -> "Open Orbies"
    }

    const val APP_PACKAGE = "com.awwsheeshh.sheeshsphone"
    const val MAIN_ACTIVITY_CLASS = "com.awwsheeshh.sheeshsphone.MainActivity"

    // Intent.ACTION_MAIN / FLAG_ACTIVITY_NEW_TASK / FLAG_ACTIVITY_SINGLE_TOP,
    // repeated here so the routing logic stays a pure, unit-testable value.
    const val ROUTE_ACTION = "android.intent.action.MAIN"
    const val ROUTE_FLAGS = 0x30000000 // FLAG_ACTIVITY_NEW_TASK | FLAG_ACTIVITY_SINGLE_TOP

    /**
     * Pure routing description of a shortcut (no Android objects involved, so
     * it can be unit-tested). It always points at the existing MainActivity:
     * singleTask + SINGLE_TOP reuses the running task instead of stacking a
     * second copy of the app, and nothing here starts a service.
     */
    data class ShortcutRoute(
        val action: String,
        val packageName: String,
        val className: String,
        val flags: Int,
        val openRumiHome: Boolean,
        val page: String
    )

    fun routeFor(page: String): ShortcutRoute = ShortcutRoute(
        action = ROUTE_ACTION,
        packageName = APP_PACKAGE,
        className = MAIN_ACTIVITY_CLASS,
        flags = ROUTE_FLAGS,
        openRumiHome = true,
        page = if (page in PAGES) page else PAGE_HOME
    )

    fun buildIntent(page: String): Intent {
        val route = routeFor(page)
        return Intent(route.action).apply {
            setClassName(route.packageName, route.className)
            addFlags(route.flags)
            putExtra(EXTRA_OPEN_RUMI_HOME, route.openRumiHome)
            putExtra(EXTRA_RUMI_HOME_PAGE, route.page)
        }
    }

    fun requestPin(context: Context, page: String): PinResult {
        val safePage = if (page in PAGES) page else PAGE_HOME
        if (!isSupported(context)) {
            return PinResult(ok = false, supported = false, requested = false, reason = "unsupported_launcher")
        }
        return try {
            val icon = IconCompat.createWithResource(context, R.mipmap.ic_launcher)
            val info = ShortcutInfoCompat.Builder(context, shortcutId(safePage))
                .setShortLabel(shortLabel(safePage))
                .setLongLabel(longLabel(safePage))
                .setIcon(icon)
                .setIntent(buildIntent(safePage))
                .build()
            val requested = ShortcutManagerCompat.requestPinShortcut(context, info, null)
            PinResult(
                ok = requested,
                supported = true,
                requested = requested,
                reason = if (requested) "requested" else "launcher_declined"
            )
        } catch (e: Exception) {
            PinResult(ok = false, supported = true, requested = false, reason = e.message ?: "failed")
        }
    }
}
