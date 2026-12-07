package com.awwsheeshh.sheeshsphone

import android.accessibilityservice.AccessibilityService
import android.content.ComponentName
import android.graphics.Bitmap
import android.view.Display
import java.util.concurrent.Executor
import android.content.Context
import android.provider.Settings
import android.os.Build
import android.view.accessibility.AccessibilityEvent

/**
 * Optional, opt-in AccessibilityService for detecting ONLY whether an editable text field
 * has gained/lost focus.
 *
 * STRICT PRIVACY GUARANTEES:
 * - canRetrieveWindowContent is false in XML.
 * - Never reads event.text, node text, contentDescription, notifications, or passwords.
 * - Never logs, persists, or transmits any user text.
 */
class RumiTypingAccessibilityService : AccessibilityService() {

    companion object {
        @Volatile
        var isServiceRunning: Boolean = false
            private set

        @Volatile
        private var activeInstance: RumiTypingAccessibilityService? = null

        @Volatile
        var typingFocusCallback: ((focused: Boolean, packageName: String?) -> Unit)? = null

        fun requestScreenshot(ctx: Context, onResult: (Bitmap?) -> Unit): Boolean {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R || !isAccessibilityEnabled(ctx)) return false
            val service = activeInstance ?: return false
            service.captureScreenshot(onResult)
            return true
        }

        fun performGlobalBack(): Boolean {
            return try {
                activeInstance?.performGlobalAction(GLOBAL_ACTION_BACK) == true
            } catch (_: Exception) {
                false
            }
        }

        fun performGlobalLockScreen(): Boolean {
            if (android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.P) return false
            return try {
                activeInstance?.performGlobalAction(GLOBAL_ACTION_LOCK_SCREEN) == true
            } catch (_: Exception) {
                false
            }
        }

        fun isAccessibilityEnabled(ctx: Context): Boolean {
            return try {
                val enabled = Settings.Secure.getInt(ctx.contentResolver, Settings.Secure.ACCESSIBILITY_ENABLED, 0)
                if (enabled != 1) return false
                val list = Settings.Secure.getString(ctx.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: return false
                val flat = ComponentName(ctx, RumiTypingAccessibilityService::class.java).flattenToString()
                list.split(':').any { it.equals(flat, ignoreCase = true) }
            } catch (_: Exception) {
                false
            }
        }
    }

    private fun captureScreenshot(onResult: (Bitmap?) -> Unit) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
            onResult(null)
            return
        }
        val mainExecutor = Executor { command -> android.os.Handler(mainLooper).post(command) }
        try {
            takeScreenshot(Display.DEFAULT_DISPLAY, mainExecutor, object : TakeScreenshotCallback() {
                override fun onSuccess(screenshot: ScreenshotResult) {
                    val bitmap = try {
                        Bitmap.wrapHardwareBuffer(screenshot.hardwareBuffer, screenshot.colorSpace)
                            ?.copy(Bitmap.Config.ARGB_8888, false)
                    } catch (_: Exception) {
                        null
                    } finally {
                        try { screenshot.hardwareBuffer.close() } catch (_: Exception) {}
                    }
                    onResult(bitmap)
                }

                override fun onFailure(errorCode: Int) {
                    onResult(null)
                }
            })
        } catch (_: Exception) {
            onResult(null)
        }
    }

    override fun onServiceConnected() {
        super.onServiceConnected()
        isServiceRunning = true
        activeInstance = this
    }

    override fun onDestroy() {
        isServiceRunning = false
        if (activeInstance === this) activeInstance = null
        typingFocusCallback?.invoke(false, null)
        super.onDestroy()
    }

    override fun onInterrupt() {
        typingFocusCallback?.invoke(false, null)
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (event == null) return
        if (event.isPassword) {
            typingFocusCallback?.invoke(false, null)
            return
        }
        val pkg = event.packageName?.toString()
        if (pkg == packageName) return

        val className = event.className?.toString().orEmpty()
        val isEditableClass = className.contains("EditText", ignoreCase = true) ||
            className.contains("SearchView", ignoreCase = true) ||
            className.contains("AutoComplete", ignoreCase = true)

        when (event.eventType) {
            AccessibilityEvent.TYPE_VIEW_FOCUSED,
            AccessibilityEvent.TYPE_VIEW_CLICKED -> {
                if (isEditableClass) {
                    typingFocusCallback?.invoke(true, pkg)
                } else {
                    typingFocusCallback?.invoke(false, pkg)
                }
            }
            AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED -> {
                // Window transitions without an editable focus signal reset typing state cleanly
                if (!isEditableClass) {
                    typingFocusCallback?.invoke(false, pkg)
                }
            }
        }
    }
}
