package com.awwsheeshh.sheeshsphone

import android.Manifest
import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.pm.PackageManager
import android.hardware.camera2.CameraManager
import android.net.Uri
import android.content.Intent
import android.content.pm.ServiceInfo
import android.content.res.Configuration
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import org.json.JSONArray
import org.json.JSONObject
import android.graphics.PixelFormat
import android.graphics.RectF
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.StateListDrawable
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.provider.Settings
import android.util.TypedValue
import android.view.Choreographer
import android.view.Gravity
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.VelocityTracker
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.hypot
import kotlin.math.min
import com.awwsheeshh.sheeshsphone.blue.BlueBubbleStyle
import com.awwsheeshh.sheeshsphone.blue.BlueExpressions
import com.awwsheeshh.sheeshsphone.blue.BlueIconView
import com.awwsheeshh.sheeshsphone.blue.BlueJellyView
import com.awwsheeshh.sheeshsphone.blue.BluePalette
import com.awwsheeshh.sheeshsphone.blue.BlueThrowPhysics
import com.awwsheeshh.sheeshsphone.blue.BlueVoice
import com.awwsheeshh.sheeshsphone.grey.GreyBubbleStyle
import com.awwsheeshh.sheeshsphone.grey.GreyExpression
import com.awwsheeshh.sheeshsphone.grey.GreyOverlayView
import com.awwsheeshh.sheeshsphone.grey.GreyVoice
import kotlin.math.roundToInt

class RumiFloatingService : Service() {

    private var windowManager: WindowManager? = null
    private var rootContainer: FrameLayout? = null
    private var rumiAnchorWrap: FrameLayout? = null
    /** The one character currently on screen: Rumi's shared renderer or BLUE's jelly view. */
    private var rumiView: RumiCharacterView? = null

    /** Which mascot [rumiView] was built for; null whenever no window is attached. */
    private var attachedMascot: Mascot? = null
    private val isBlue: Boolean get() = attachedMascot == Mascot.BLUE
    private val isGrey: Boolean get() = attachedMascot == Mascot.GREY
    private val isJelly: Boolean get() = isBlue || isGrey
    private val blueView: BlueJellyView? get() = rumiView as? BlueJellyView
    private val greyView: GreyOverlayView? get() = rumiView as? GreyOverlayView
    private var tapCount = 0

    // BLUE's thrown-jelly physics (one instance, cancelled on every teardown / mascot switch).
    private var throwPhysics: BlueThrowPhysics? = null
    private var lastThrowNanos = 0L
    private val throwCallback = object : Choreographer.FrameCallback {
        override fun doFrame(frameTimeNanos: Long) {
            val phys = throwPhysics ?: return
            val wm = windowManager
            val params = overlayParams
            val container = rootContainer
            val blue = blueView
            if (wm == null || params == null || container == null || blue == null || !lifecycle.attached) { stopThrow(); return }
            val dt = if (lastThrowNanos == 0L) 0.016f else min(0.04f, (frameTimeNanos - lastThrowNanos) / 1e9f)
            lastThrowNanos = frameTimeNanos
            val impact = phys.step(dt)
            params.x = phys.x.roundToInt()
            params.y = phys.y.roundToInt()
            try { wm.updateViewLayout(container, params) } catch (_: Exception) { stopThrow(); return }
            updateBubblePosition()
            blue.setMotion(phys.vx, phys.vy)
            if (impact != null) blue.onThrowImpact(impact.nx, impact.ny, impact.intensity)
            if (phys.active) {
                Choreographer.getInstance().postFrameCallback(this)
            } else {
                throwPhysics = null
                blue.setMotion(0f, 0f)
                val (sw, sh) = screenMetrics()
                RumiPrefs.setPositionFraction(this@RumiFloatingService, params.x.toFloat() / maxOf(1, sw - params.width), params.y.toFloat() / maxOf(1, sh - params.height))
            }
        }
    }
    private var bubbleText: TextView? = null
    private var bubbleContainer: LinearLayout? = null
    private var bubbleParams: WindowManager.LayoutParams? = null
    private var panelContainer: LinearLayout? = null
    private var overlayParams: WindowManager.LayoutParams? = null
    private var panelParams: WindowManager.LayoutParams? = null

    /**
     * Single source of truth for "is Rumi on screen". View references are
     * published only after a successful addView and cleared on every teardown,
     * so the service can never believe a detached window is still alive (stuck
     * overlay) or attach a second one (duplicate Rumi).
     */
    private val lifecycle = RumiOverlayLifecycle()

    private val handler = Handler(Looper.getMainLooper())
    private var bubbleHideRunnable: Runnable? = null
    private var moodResetRunnable: Runnable? = null
    private var randomBehaviorRunnable: Runnable? = null
    private var animationController: RumiAnimationController? = null
    private var behaviourController: RumiBehaviourController? = null
    private var toolkitController: RumiToolkitController? = null
    private var hiddenForCurrentApp: Boolean = false
    private var hiddenForCapture: Boolean = false
    private var lastUserInteractionAtMs: Long = android.os.SystemClock.uptimeMillis()
    private var lastTapAtMs: Long = 0L
    private var torchEnabled: Boolean = false
    private var velocityTracker: VelocityTracker? = null

    companion object {
        const val CHANNEL_ID = "rumi_overlay_channel"
        const val NOTIFICATION_ID = 7071
        const val ACTION_START = "com.awwsheeshh.sheeshsphone.RUMI_START"
        const val ACTION_STOP = "com.awwsheeshh.sheeshsphone.RUMI_STOP"
        const val ACTION_TOGGLE_HIDE = "com.awwsheeshh.sheeshsphone.RUMI_TOGGLE_HIDE"
        const val ACTION_REFRESH = "com.awwsheeshh.sheeshsphone.RUMI_REFRESH"
        /** Sent by Rumi Home (via the plugin) after the active mascot changed; the overlay rebuilds itself. */
        const val ACTION_MASCOT_CHANGED = "com.awwsheeshh.sheeshsphone.MASCOT_CHANGED"
        const val ACTION_RESET_POSITION = "com.awwsheeshh.sheeshsphone.RUMI_RESET_POS"
        const val ACTION_OPEN_PANEL = "com.awwsheeshh.sheeshsphone.RUMI_OPEN_PANEL"
        const val ACTION_OPEN_RADIAL_TOOLKIT = "com.awwsheeshh.sheeshsphone.RUMI_OPEN_RADIAL_TOOLKIT"
        const val ACTION_SCREENSHOT_RESULT = "com.awwsheeshh.sheeshsphone.RUMI_SCREENSHOT_RESULT"
        const val ACTION_SET_APP_FOREGROUND = "com.awwsheeshh.sheeshsphone.RUMI_APP_FOREGROUND"
        const val ACTION_IN_APP_TYPING = "com.awwsheeshh.sheeshsphone.RUMI_IN_APP_TYPING"
        const val ACTION_DAILY_REMINDER = "com.awwsheeshh.sheeshsphone.RUMI_DAILY_REMINDER"
        const val ACTION_HOME_ACTION = "com.awwsheeshh.sheeshsphone.RUMI_HOME_ACTION"
        const val EXTRA_HOME_ACTION = "rumi_home_action"
        const val ACTION_REACT = "com.awwsheeshh.sheeshsphone.RUMI_REACT"
        const val EXTRA_REACT_MOOD = "rumi_react_mood"
        const val EXTRA_REACT_MESSAGE = "rumi_react_message"
        const val EXTRA_REACT_DURATION = "rumi_react_duration"
        /** Expressions the in-app layer may request; anything else is ignored. */
        val REACTABLE_MOODS = setOf(
            "idle", "happy", "angry", "sad", "sleepy", "sleeping", "surprised",
            "mischievous", "love", "bored", "sassy", "yawn", "eating", "dance", "focused"
        )
        const val EXTRA_DAILY_MESSAGE = "rumi_daily_message"

        /** JSON array of {id,label,...} quick actions drawn under a bubble. */
        const val EXTRA_ACTIONS = "rumi_bubble_actions"

        /**
         * Bubble quick actions that open a page of the phone. PR #26 shipped the
         * allow-list and the outbox but never drew the buttons; these are the
         * routes each one takes, dispatched through the existing rumi_route
         * plumbing so the web layer stays the single owner of navigation.
         */
        val BUBBLE_ROUTES = mapOf(
            "open_chat" to "rumi-chat",
            "open_tasks" to "todo",
            "open_memory" to "memory",
            "start_study" to "study",
            "pause_nudges" to "nudges"
        )
        val ALLOWED_BUBBLE_ACTIONS: Set<String> = BUBBLE_ROUTES.keys + setOf("dismiss", "snooze_reminder")
        const val ACTION_UPDATE_DISCOVERED = "com.awwsheeshh.sheeshsphone.RUMI_UPDATE_DISCOVERED"
        const val ACTION_UPDATE_PROGRESS = "com.awwsheeshh.sheeshsphone.RUMI_UPDATE_PROGRESS"
        const val ACTION_UPDATE_READY = "com.awwsheeshh.sheeshsphone.RUMI_UPDATE_READY"
        const val ACTION_UPDATE_INSTALLED = "com.awwsheeshh.sheeshsphone.RUMI_UPDATE_INSTALLED"
        const val EXTRA_UPDATE_MESSAGE = "update_message"
        const val EXTRA_IN_FOREGROUND = "in_foreground"
        const val EXTRA_TYPING_ACTIVE = "typing_active"
        const val EXTRA_RESULT_CODE = "result_code"
        const val EXTRA_RESULT_DATA = "result_data"

        private const val RECOVERY_DELAY_MS = 1200L

        @Volatile
        var isRunning: Boolean = false
            private set

        @Volatile
        var appInForeground: Boolean = false
            private set

        @Volatile
        var quickNoteDirty: Boolean = false

        @Volatile
        var latestContextJson: org.json.JSONObject = org.json.JSONObject()
            private set

        @Volatile
        var stateListener: (() -> Unit)? = null
        @Volatile
        var quickNoteListener: (() -> Unit)? = null

        fun setAppForeground(ctx: Context, inForeground: Boolean) {
            appInForeground = inForeground
            if (isRunning) {
                val intent = Intent(ctx.applicationContext, RumiFloatingService::class.java).apply {
                    action = ACTION_SET_APP_FOREGROUND
                    putExtra(EXTRA_IN_FOREGROUND, inForeground)
                }
                try {
                    ctx.applicationContext.startService(intent)
                } catch (_: Exception) {}
            }
        }

        private val IDLE_LINES = listOf(
            "Hi! Still watching over your screen ♡",
            "Need a tiny break? Stretch your shoulders!",
            "Mrrp~ everything looks cozy here.",
            "Boop me whenever you want a smile!",
            "Psst… you're doing great today."
        )
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        windowManager = getSystemService(Context.WINDOW_SERVICE) as WindowManager
        ensureNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            RumiPrefs.setEnabled(this, false)
            stopSelfGracefully()
            return START_NOT_STICKY
        }

        // Every other entry point — a fresh start, an action intent, or a
        // system restart with a null intent — must end up with exactly one
        // healthy overlay before anything else touches the views. onServiceStart
        // also clears a previous shutdown latch, because a new start intent can
        // arrive before an earlier stopSelf() finished destroying this instance.
        val startAction = lifecycle.onServiceStart()
        if (!Settings.canDrawOverlays(this)) {
            RumiPrefs.setEnabled(this, false)
            stopSelfGracefully()
            return START_NOT_STICKY
        }
        // Promote before attaching so an action intent that arrives on a
        // freshly (re)started instance cannot be killed for running a
        // background service. A refused promotion is non-fatal: the overlay
        // still attaches and the next regular start retries.
        runCatching { startInForeground() }
        if (startAction == RumiOverlayLifecycle.Action.ATTACH) {
            attachOverlay()
            // Arm the watchdog here too: an action intent can be the first
            // thing this instance ever sees, and recovery must not depend on
            // reaching the regular start path below.
            scheduleRandomBehavior()
        } else if (rootContainer?.isAttachedToWindow != true) {
            // The service believes Rumi is attached but the window is gone.
            ensureOverlayHealthy()
        }
        // Every intent verifies that the window shows the *selected* mascot (cheap no-op normally).
        syncMascot()
        isRunning = !lifecycle.stopping
        if (intent?.action != ACTION_DAILY_REMINDER && !RumiPrefs.isHidden(this)) {
            RumiReminderScheduler.consumePendingBubble(this)?.let { pending ->
                showBubble(pending, 6500L)
            }
        }

        when (intent?.action) {
            ACTION_TOGGLE_HIDE -> {
                val nextHidden = !RumiPrefs.isHidden(this)
                RumiPrefs.setHidden(this, nextHidden)
                applyOverlayVisibility()
                updateNotification()
                stateListener?.invoke()
                return START_STICKY
            }
            ACTION_MASCOT_CHANGED -> {
                // syncMascot() above already swapped the window if the selection changed.
                return START_STICKY
            }
            ACTION_REFRESH -> {
                applyConfigFromPrefs()
                behaviourController?.refreshPreferences()
                syncRefocusStudyMode()
                updateNotification()
                stateListener?.invoke()
                return START_STICKY
            }
            ACTION_RESET_POSITION -> {
                RumiPrefs.resetPosition(this)
                repositionFromPrefs()
                stateListener?.invoke()
                return START_STICKY
            }
            ACTION_OPEN_PANEL -> {
                if (RumiPrefs.isHidden(this)) {
                    RumiPrefs.setHidden(this, false)
                    applyOverlayVisibility()
                }
                showInteractionPanel()
                return START_STICKY
            }
            ACTION_OPEN_RADIAL_TOOLKIT -> {
                // Backwards-compatible action route now opens the compact rectangular panel.
                if (RumiPrefs.isHidden(this)) {
                    RumiPrefs.setHidden(this, false)
                    applyOverlayVisibility()
                }
                showInteractionPanel()
                return START_STICKY
            }
            ACTION_SCREENSHOT_RESULT -> {
                val code = intent.getIntExtra(EXTRA_RESULT_CODE, Activity.RESULT_CANCELED)
                @Suppress("DEPRECATION")
                val data: Intent? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    intent.getParcelableExtra(EXTRA_RESULT_DATA, Intent::class.java)
                } else {
                    intent.getParcelableExtra(EXTRA_RESULT_DATA)
                }
                toolkitController?.handleScreenshotConsentResult(code, data)
                return START_STICKY
            }
            ACTION_SET_APP_FOREGROUND -> {
                appInForeground = intent.getBooleanExtra(EXTRA_IN_FOREGROUND, appInForeground)
                behaviourController?.setSelfAppForeground(appInForeground)
                applyOverlayVisibility()
                updateNotification()
                stateListener?.invoke()
                return START_STICKY
            }
            ACTION_IN_APP_TYPING -> {
                val active = intent.getBooleanExtra(EXTRA_TYPING_ACTIVE, false)
                behaviourController?.reportInAppTyping(active)
                return START_STICKY
            }
            ACTION_DAILY_REMINDER -> {
                val message = intent.getStringExtra(EXTRA_DAILY_MESSAGE).orEmpty()
                // Actions are queued only for a bubble that will actually show:
                // parsing them while the companion is hidden left stale quick
                // actions attached to some later, unrelated bubble.
                if (message.isNotBlank() && !RumiPrefs.isHidden(this)) {
                    pendingBubbleActions = parseBubbleActions(intent.getStringExtra(EXTRA_ACTIONS))
                    showBubble(message.take(300), 6500L)
                    setTemporaryMood("happy", 2400L)
                } else {
                    pendingBubbleActions = emptyList()
                }
                return START_STICKY
            }
            ACTION_HOME_ACTION -> {
                performHomeAction(intent.getStringExtra(EXTRA_HOME_ACTION).orEmpty())
                return START_STICKY
            }
            ACTION_REACT -> {
                // The in-app layer no longer draws its own Rumi: it asks the
                // single floating companion to show a mood and/or a bubble.
                val mood = intent.getStringExtra(EXTRA_REACT_MOOD)?.takeIf {
                    it in REACTABLE_MOODS || (isBlue && BlueExpressions.has(it)) || (isGrey && GreyExpression.fromId(it) != null)
                }
                val message = intent.getStringExtra(EXTRA_REACT_MESSAGE)?.trim()?.take(220).orEmpty()
                val durationMs = intent.getLongExtra(EXTRA_REACT_DURATION, 2800L).coerceIn(600L, 8000L)
                pendingBubbleActions = if (message.isNotBlank()) parseBubbleActions(intent.getStringExtra(EXTRA_ACTIONS)) else emptyList()
                if (mood != null) setTemporaryMood(mood, durationMs)
                if (message.isNotBlank()) showBubble(message, durationMs)
                return START_STICKY
            }
            ACTION_UPDATE_DISCOVERED, ACTION_UPDATE_PROGRESS, ACTION_UPDATE_READY, ACTION_UPDATE_INSTALLED -> {
                if (isRunning && RumiPrefs.isEnabled(this) && Settings.canDrawOverlays(this)) {
                    val isReady = intent.action == ACTION_UPDATE_READY
                    val isCelebration = intent.action == ACTION_UPDATE_INSTALLED || intent.action == ACTION_UPDATE_DISCOVERED
                    setTemporaryMood(if (isCelebration) "dance" else if (isReady) "love" else "happy", 5000L)
                    showBubble(intent.getStringExtra(EXTRA_UPDATE_MESSAGE).orEmpty().ifBlank { "A Sheesh's Phone update is here! ✨" }, 5200L)
                }
                return START_STICKY
            }
        }

        if (!Settings.canDrawOverlays(this)) {
            RumiPrefs.setEnabled(this, false)
            stopSelfGracefully()
            return START_NOT_STICKY
        }

        startInForeground()
        isRunning = true
        RumiPrefs.setEnabled(this, true)
        if (!lifecycle.attached) {
            attachOverlay()
        } else {
            applyConfigFromPrefs()
        }
        if (behaviourController == null) {
            val anim = RumiAnimationController(
                viewProvider = { rumiView },
                bubbleCallback = { text, durationMs -> showBubble(text, durationMs) }
            )
            animationController = anim
            val beh = RumiBehaviourController(
                context = this,
                animationController = anim,
                onAppVisibilityChanged = { shouldHide ->
                    hiddenForCurrentApp = shouldHide
                    applyOverlayVisibility()
                },
                onStatusUpdated = {
                    behaviourController?.let { latestContextJson = it.buildContextStatusJson() }
                    stateListener?.invoke()
                }
            )
            behaviourController = beh
            beh.setSelfAppForeground(appInForeground)
            beh.start()
            latestContextJson = beh.buildContextStatusJson()
        } else {
            behaviourController?.refreshPreferences()
        }
        if (toolkitController == null && windowManager != null) {
            toolkitController = RumiToolkitController(
                context = this,
                windowManager = windowManager!!,
                animController = RumiToolkitAnimationController(),
                rumiAnimController = { animationController },
                getRootContainer = { rootContainer },
                getRumiAnchorWrap = { rumiAnchorWrap },
                getOverlayParams = { overlayParams },
                onShowBubble = { text, ms -> showBubble(text, ms) },
                onRequestScreenshotConsent = {
                    val consent = Intent(this, RumiScreenshotConsentActivity::class.java).apply {
                        putExtra(RumiScreenshotConsentActivity.EXTRA_MODE, RumiScreenshotConsentActivity.MODE_SCREENSHOT)
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION)
                    }
                    try { startActivity(consent) } catch (_: Exception) {}
                },
                onRequestDeviceAdminConsent = {
                    val adminIntent = Intent(this, RumiScreenshotConsentActivity::class.java).apply {
                        putExtra(RumiScreenshotConsentActivity.EXTRA_MODE, RumiScreenshotConsentActivity.MODE_DEVICE_ADMIN)
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    try { startActivity(adminIntent) } catch (_: Exception) {}
                },
                onQuickNoteSaved = {
                    quickNoteDirty = true
                    quickNoteListener?.invoke()
                },
                onRestoreCompactOverlay = { finalCx, finalCy, wasDragged ->
                    restoreCompactOverlayAfterToolkit(finalCx, finalCy, wasDragged)
                },
                onSetOverlayHiddenForCapture = { hidden ->
                    hiddenForCapture = hidden
                    applyOverlayVisibility()
                },
                onPromoteForegroundForProjection = { active ->
                    promoteForegroundServiceType(active)
                }
            ).apply { start() }
        }
        syncRefocusStudyMode()
        scheduleRandomBehavior()
        updateNotification()
        stateListener?.invoke()
        return START_STICKY
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        // A configuration change (rotation, font scale, locale) can invalidate the
        // window that the service is holding. Verify it is still attached and
        // rebuild it exactly once if it is not.
        ensureOverlayHealthy()
        if (toolkitController?.isOpen == true) {
            toolkitController?.onConfigurationChanged()
        } else {
            repositionFromPrefs()
        }
        if (panelContainer != null) {
            dismissInteractionPanel()
        }
    }

    override fun onDestroy() {
        isRunning = false
        lifecycle.onShutdown()
        handler.removeCallbacksAndMessages(null)
        toolkitController?.stop()
        toolkitController = null
        behaviourController?.stop()
        behaviourController = null
        animationController = null
        removeOverlayViews()
        stateListener?.invoke()
        super.onDestroy()
    }

    private fun stopSelfGracefully() {
        isRunning = false
        lifecycle.onShutdown()
        // Drop every pending task before tearing the views down so a queued
        // recovery or mood reset can never re-create the overlay we just removed.
        handler.removeCallbacksAndMessages(null)
        toolkitController?.stop()
        toolkitController = null
        behaviourController?.stop()
        behaviourController = null
        animationController = null
        removeOverlayViews()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE)
        } else {
            @Suppress("DEPRECATION")
            stopForeground(true)
        }
        stopSelf()
        stateListener?.invoke()
    }

    private fun startInForeground() {
        val notification = buildNotification()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
    }

    private fun promoteForegroundServiceType(mediaProjectionActive: Boolean) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val notification = buildNotification()
            try {
                val type = if (mediaProjectionActive) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE or ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
                    } else {
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
                    }
                } else {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
                    } else {
                        0
                    }
                }
                startForeground(NOTIFICATION_ID, notification, type)
            } catch (_: Exception) {}
        }
    }

    private fun ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val ch = NotificationChannel(
                CHANNEL_ID,
                "Rumi Floating Companion",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Keeps Rumi floating across your apps with quick Hide and Stop controls."
                setShowBadge(false)
            }
            nm.createNotificationChannel(ch)
        }
    }

    private fun buildNotification(): Notification {
        val hidden = RumiPrefs.isHidden(this)
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
        }
        val openPi = PendingIntent.getActivity(
            this, 1, openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val toggleIntent = Intent(this, RumiFloatingService::class.java).apply { action = ACTION_TOGGLE_HIDE }
        val togglePi = PendingIntent.getService(
            this, 2, toggleIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val stopIntent = Intent(this, RumiFloatingService::class.java).apply { action = ACTION_STOP }
        val stopPi = PendingIntent.getService(
            this, 3, stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val statusText = when (MascotPrefs.get(this)) {
            Mascot.BLUE -> when {
                hidden -> "BLUE is hiding. Tap Show to bring him back."
                appInForeground -> "Inside Sheesh's Phone · BLUE bounces out when you leave the app"
                else -> "Tap BLUE for his panel · Drag or throw him around"
            }
            Mascot.GREY -> when {
                hidden -> "GREY is hiding. Tap Show to bring them back."
                appInForeground -> "Inside Sheesh's Phone · GREY bounces out when you leave the app"
                else -> "Tap GREY for the companion panel · Drag to move"
            }
            Mascot.RUMI -> when {
                hidden -> "Rumi is tucked away. Tap Show to bring her back."
                appInForeground -> "Inside Sheesh's Phone · Rumi steps out when you leave the app"
                else -> "Tap Rumi for her companion panel · Drag to move"
            }
        }

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle("${MascotPrefs.get(this).displayName} companion active")
            .setContentText(statusText)
            .setOngoing(true)
            .setSilent(true)
            .setContentIntent(openPi)
            .addAction(0, if (hidden) "Show" else "Hide", togglePi)
            .addAction(0, "Stop", stopPi)
            .build()
    }

    private fun updateNotification() {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.notify(NOTIFICATION_ID, buildNotification())
    }

    private fun dp(value: Int): Int =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value.toFloat(), resources.displayMetrics).roundToInt()

    private fun screenMetrics(): Pair<Int, Int> {
        val dm = resources.displayMetrics
        return Pair(dm.widthPixels, dm.heightPixels)
    }

    private fun attachOverlay() {
        // Always start from a clean slate: any previously attached window (or a
        // half-attached one whose addView failed) is torn down first, so there
        // can never be two Rumis on screen.
        removeOverlayViews()
        lifecycle.onAttachStarted()
        val wm = windowManager ?: return

        val container = object : FrameLayout(this) {
            override fun dispatchKeyEvent(event: KeyEvent): Boolean {
                if (event.keyCode == KeyEvent.KEYCODE_BACK && toolkitController?.isOpen == true) {
                    if (event.action == KeyEvent.ACTION_UP) {
                        toolkitController?.handleBackKey()
                    }
                    return true
                }
                return super.dispatchKeyEvent(event)
            }
        }.apply {
            clipChildren = false
            clipToPadding = false
        }

        val sizePx = dp(RumiPrefs.getSizeDp(this))
        val winW = sizePx
        val winH = sizePx

        val anchorWrap = FrameLayout(this).apply {
            clipChildren = false
            clipToPadding = false
        }

        val mascot = MascotPrefs.get(this)
        val pet: RumiCharacterView = when (mascot) {
            Mascot.BLUE -> BlueJellyView(this).apply {
                expression = if (RumiPrefs.isSleeping(this@RumiFloatingService)) "sleeping" else RumiPrefs.getMood(this@RumiFloatingService)
                startAnimation()
            }
            Mascot.GREY -> GreyOverlayView(this).apply {
                expression = if (RumiPrefs.isSleeping(this@RumiFloatingService)) "sleeping" else RumiPrefs.getMood(this@RumiFloatingService)
                startAnimation()
            }
            Mascot.RUMI -> RumiSharedOverlayView(this).apply {
                expression = if (RumiPrefs.isSleeping(this@RumiFloatingService)) "sleeping" else RumiPrefs.getMood(this@RumiFloatingService)
                setWardrobeProfile(RumiPreferences.getActiveHomeProfileState(this@RumiFloatingService).wardrobe)
                startAnimation()
                // If the WebView render process dies (memory pressure) the window
                // stays attached showing Rumi's last frame forever — a frozen,
                // lifeless overlay. Rebuild it through the bounded recovery path.
                onRendererGone = {
                    if (lifecycle.onWindowLost() == RumiOverlayLifecycle.Action.REBUILD) {
                        scheduleOverlayRecovery()
                    }
                }
            }
        }
        val petLp = FrameLayout.LayoutParams(sizePx, sizePx, Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL)
        anchorWrap.addView(pet as View, petLp)

        // A WebView consumes touch gestures in onTouchEvent even when it is
        // disabled and not clickable, so a listener on the wrapper around it
        // never fired on a real device: Rumi looked stuck — she could not be
        // dragged, tapped or double-tapped. This transparent layer sits above
        // the renderer and owns every gesture; the character view underneath
        // is display-only.
        val touchLayer = View(this).apply {
            setBackgroundColor(Color.TRANSPARENT)
        }
        anchorWrap.addView(touchLayer, FrameLayout.LayoutParams(winW, winH, Gravity.TOP or Gravity.START))

        val bubbleWrap = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            visibility = View.GONE
            // Keep speech in a real card above Rumi, never squeezed into her body width.
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#24212C"))
                cornerRadius = dp(17).toFloat()
                setStroke(dp(1), Color.parseColor("#FFFFFF1F"))
            }
            setPadding(dp(12), dp(7), dp(12), dp(7))
            elevation = dp(8).toFloat()
            clipChildren = false
            clipToPadding = false
        }
        val bubbleTv = TextView(this).apply {
            setTextColor(Color.parseColor("#F7F3FF"))
            textSize = 13f
            paint.isFakeBoldText = true
            maxWidth = dp(196)
            minWidth = dp(92)
            setLineSpacing(dp(2).toFloat(), 1f)
            gravity = Gravity.CENTER
        }
        bubbleWrap.addView(bubbleTv, LinearLayout.LayoutParams(
            dp(196), LinearLayout.LayoutParams.WRAP_CONTENT
        ))
        when (mascot) {
            Mascot.BLUE -> BlueBubbleStyle.apply(bubbleWrap, bubbleTv, ::dp, resources.displayMetrics.density)
            Mascot.GREY -> GreyBubbleStyle.apply(bubbleWrap, bubbleTv, resources.displayMetrics.density)
            Mascot.RUMI -> Unit
        }
        container.addView(anchorWrap, FrameLayout.LayoutParams(winW, winH, Gravity.TOP or Gravity.START))

        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }

        val (sw, sh) = screenMetrics()
        val x = ((sw - winW) * RumiPrefs.getXFraction(this)).roundToInt().coerceIn(0, maxOf(0, sw - winW))
        val y = ((sh - winH) * RumiPrefs.getYFraction(this)).roundToInt().coerceIn(dp(24), maxOf(dp(24), sh - winH - dp(24)))

        val params = WindowManager.LayoutParams(
            winW,
            winH,
            x,
            y,
            type,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.START
        }

        bindDragAndTap(touchLayer)

        // Publish the view references only after the window is really attached.
        // If addView throws (overlay permission revoked, window token gone,
        // WindowManager restarted) the service must not believe Rumi exists,
        // otherwise it would skip re-attaching and leave a dead, frozen overlay.
        try {
            wm.addView(container, params)
        } catch (_: Exception) {
            releaseCharacter(pet)
            if (lifecycle.onAttachFailed() == RumiOverlayLifecycle.Action.REBUILD) {
                scheduleOverlayRecovery()
            }
            return
        }
        lifecycle.onAttachSucceeded()

        rootContainer = container
        rumiAnchorWrap = anchorWrap
        rumiView = pet
        attachedMascot = mascot
        bubbleContainer = bubbleWrap
        bubbleText = bubbleTv
        overlayParams = params

        applyOverlayVisibility()
        applyOpacity()

        // The speech bubble is a separate, non-touchable window. Its failure must
        // never take the character window down with it.
        try {
            val bubbleType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
            } else {
                @Suppress("DEPRECATION")
                WindowManager.LayoutParams.TYPE_PHONE
            }
            val bParams = WindowManager.LayoutParams(
                dp(220), WindowManager.LayoutParams.WRAP_CONTENT, 0, 0, bubbleType,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
                PixelFormat.TRANSLUCENT
            ).apply { gravity = Gravity.TOP or Gravity.START }
            wm.addView(bubbleWrap, bParams)
            bubbleParams = bParams
            updateBubblePosition()
        } catch (_: Exception) {
            bubbleParams = null
        }
    }

    private fun bindDragAndTap(view: View) {
        val touchSlop = ViewConfiguration.get(this).scaledTouchSlop
        val longPressTimeout = ViewConfiguration.getLongPressTimeout().toLong()

        var startRawX = 0f
        var startRawY = 0f
        var startX = 0
        var startY = 0
        var dragStartCenterX = 0f
        var dragStartCenterY = 0f
        var moved = false
        var longPressed = false
        var lastGestureAngle: Float? = null
        var gestureRotation = 0f
        var gestureRadius = 0f
        var dizzyTriggered = false
        var longPressRunnable: Runnable? = null
        velocityTracker?.recycle()
        val tracker = VelocityTracker.obtain().also { velocityTracker = it }

        view.setOnTouchListener { _, event ->
            // If the window was lost (WindowManager restart, permission change,
            // process-level view replacement) the old view can still receive
            // touches while being completely detached. Rebuild the overlay
            // instead of silently swallowing the gesture: this is what makes a
            // "stuck" Rumi recover on the very next tap.
            if (!lifecycle.attached || rootContainer?.isAttachedToWindow != true) {
                if (event.actionMasked == MotionEvent.ACTION_DOWN) {
                    longPressRunnable?.let { handler.removeCallbacks(it) }
                    longPressRunnable = null
                    if (lifecycle.onWindowLost() == RumiOverlayLifecycle.Action.REBUILD) {
                        scheduleOverlayRecovery()
                    }
                }
                return@setOnTouchListener true
            }
            val params = overlayParams ?: return@setOnTouchListener false
            val wm = windowManager ?: return@setOnTouchListener false
            val container = rootContainer ?: return@setOnTouchListener false
            val toolkitOpen = toolkitController?.isOpen == true

            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    tracker.clear()
                    tracker.addMovement(event)
                    val hitRadius = minOf(view.width, view.height) * 0.46f
                    val hitDx = event.x - view.width * 0.5f
                    val hitDy = event.y - view.height * 0.5f
                    if (hitDx * hitDx + hitDy * hitDy > hitRadius * hitRadius) return@setOnTouchListener false
                    lastUserInteractionAtMs = android.os.SystemClock.uptimeMillis()
                    // Grabbing BLUE mid-throw catches him; he squishes where the finger lands.
                    stopThrow()
                    if (isBlue) blueView?.poke(event.x / view.width.coerceAtLeast(1), event.y / view.height.coerceAtLeast(1))
                    else if (isGrey) { greyView?.onGrab(); greyView?.onPoke() }
                    startRawX = event.rawX
                    startRawY = event.rawY
                    startX = params.x
                    startY = params.y
                    val loc = IntArray(2)
                    view.getLocationOnScreen(loc)
                    dragStartCenterX = loc[0] + view.width * 0.5f
                    dragStartCenterY = loc[1] + view.height * 0.5f
                    moved = false
                    longPressed = false
                    lastGestureAngle = null
                    gestureRotation = 0f
                    gestureRadius = 0f
                    dizzyTriggered = false

                    longPressRunnable?.let { handler.removeCallbacks(it) }
                    if (!toolkitOpen) {
                        val lpRun = Runnable {
                            if (!moved && toolkitController?.isOpen != true) {
                                longPressed = true
                                if (RumiToolkitPreferences.getOpenGesture(this) == RumiToolkitPreferences.GESTURE_LONG_PRESS) {
                                    showBubble("Opening Rumi controls…", 1400L)
                                    toolkitController?.openMainToolkit()
                                } else if (panelContainer != null) dismissInteractionPanel() else showInteractionPanel()
                            }
                        }
                        longPressRunnable = lpRun
                        handler.postDelayed(lpRun, longPressTimeout)
                    }
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    tracker.addMovement(event)
                    val dx = (event.rawX - startRawX).roundToInt()
                    val dy = (event.rawY - startRawY).roundToInt()
                    if (!dizzyTriggered) {
                        val vx = event.rawX - startRawX
                        val vy = event.rawY - startRawY
                        val radius = kotlin.math.sqrt(vx * vx + vy * vy)
                        gestureRadius = maxOf(gestureRadius, radius)
                        if (radius > dp(12)) {
                            val angle = kotlin.math.atan2(vy, vx)
                            val previous = lastGestureAngle
                            if (previous != null) {
                                var delta = angle - previous
                                while (delta > 3.14159f) delta -= 6.28318f
                                while (delta < -3.14159f) delta += 6.28318f
                                gestureRotation += delta
                            }
                            lastGestureAngle = angle
                            if (gestureRadius > dp(18) && abs(gestureRotation) >= 5.2f) {
                                dizzyTriggered = true
                                moved = true
                                longPressRunnable?.let { handler.removeCallbacks(it) }
                                dismissInteractionPanel()
                                greyView?.onDizzy()
                                rumiView?.expression = "dizzy"
                                rumiView?.bounceOnImpact()
                                handler.postDelayed({ rumiView?.expression = "sleepy" }, 900L)
                                handler.postDelayed({ behaviourController?.evaluateAndApply() }, 2600L)
                            }
                        }
                    }
                    if (!moved && (abs(dx) > touchSlop || abs(dy) > touchSlop)) {
                        moved = true
                        longPressRunnable?.let { handler.removeCallbacks(it) }
                        dismissInteractionPanel()
                    }
                    if (moved && !dizzyTriggered) {
                        if (toolkitController?.isOpen == true) {
                            toolkitController?.onRumiDraggedToScreenCenter(
                                dragStartCenterX + dx,
                                dragStartCenterY + dy
                            )
                        } else {
                            val (sw, sh) = screenMetrics()
                            params.x = (startX + dx).coerceIn(0, maxOf(0, sw - params.width))
                            params.y = (startY + dy).coerceIn(dp(16), maxOf(dp(16), sh - params.height - dp(16)))
                            try {
                                wm.updateViewLayout(container, params)
                            } catch (_: Exception) {
                                // The window is gone: rebuild it rather than
                                // letting the drag appear frozen.
                                if (lifecycle.onWindowLost() == RumiOverlayLifecycle.Action.REBUILD) {
                                    scheduleOverlayRecovery()
                                }
                                return@setOnTouchListener true
                            }
                            updateBubblePosition()
                            // BLUE stretches toward the direction of movement and eases back on release.
                            tracker.computeCurrentVelocity(1000)
                            blueView?.setMotion(tracker.xVelocity * 0.6f, tracker.yVelocity * 0.6f)
                            greyView?.onDrag(tracker.xVelocity * 0.6f, tracker.yVelocity * 0.6f)
                        }
                    }
                    true
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    tracker.addMovement(event)
                    tracker.computeCurrentVelocity(1000)
                    val flingX = tracker.xVelocity
                    longPressRunnable?.let { handler.removeCallbacks(it) }
                    if (moved) {
                        if (toolkitController?.isOpen != true) {
                            val (sw, sh) = screenMetrics()
                            val maxX = maxOf(1, sw - params.width)
                            val maxY = maxOf(1, sh - params.height)
                            // Keep Rumi exactly where released. A fast throw carries her
                            // a little farther, then the elastic impact animation rebounds at the edge.
                            val momentum = if (blueView != null) 0 else (flingX * 0.10f).roundToInt()
                            val attemptedX = params.x + momentum
                            params.x = when {
                                attemptedX < 0 -> minOf(maxX, dp(28))
                                attemptedX > maxX -> maxOf(0, maxX - dp(28))
                                else -> attemptedX
                            }
                            if (abs(flingX) > dp(220).toFloat()) rumiView?.bounceOnImpact()
                            try { wm.updateViewLayout(container, params) } catch (_: Exception) {}
                            RumiPrefs.setPositionFraction(this, params.x.toFloat() / maxX, params.y.toFloat() / maxY)
                            updateBubblePosition()
                            blueView?.let { releaseBlue(it, tracker.xVelocity, tracker.yVelocity) }
                            greyView?.onRelease()
                        }
                    } else if (dizzyTriggered) {
                        // Dizzy recovery is scheduled above; do not treat the circular gesture as a tap.
                    } else if (event.actionMasked == MotionEvent.ACTION_UP && !longPressed) {
                        if (toolkitController?.isOpen == true) {
                            toolkitController?.closeToolkit(animated = true)
                        } else if (RumiPrefs.isSleeping(this)) {
                            wakeRumi()
                        } else {
                            val now = android.os.SystemClock.uptimeMillis()
                            if (now - lastTapAtMs in 1L..320L) {
                                // Double tap opens Rumi's interaction panel
                                // (pet / feed / hug / play) unless the user
                                // configured the radial toolkit on double tap;
                                // the two gestures simply swap roles.
                                lastTapAtMs = 0L
                                if (RumiToolkitPreferences.getOpenGesture(this) == RumiToolkitPreferences.GESTURE_DOUBLE_TAP) {
                                    dismissInteractionPanel()
                                    rumiView?.expression = "surprised"
                                    toolkitController?.openMainToolkit()
                                } else if (panelContainer != null) dismissInteractionPanel() else showInteractionPanel()
                            } else {
                                // Single tap is a quick affectionate reaction.
                                lastTapAtMs = now
                                if (panelContainer != null) {
                                    dismissInteractionPanel()
                                } else {
                                    if (isJelly) {
                                        tapCount++
                                        setTemporaryMood(if (tapCount % 3 == 0) "embarrassed" else "surprised", 1800L)
                                        if (isBlue) blueView?.playPreset("boing")
                                        else greyView?.showTransient(if (tapCount % 3 == 0) GreyExpression.EMBARRASSED else GreyExpression.SURPRISED, 1800L)
                                        showBubble(if (isBlue) BlueVoice.tap(tapCount) else GreyVoice.line("tap"), 1800L)
                                    } else {
                                        setTemporaryMood("love", 2200L)
                                        showBubble("Hehe~ ♡", 1800L)
                                    }
                                }
                            }
                        }
                    } else {
                        // Cancelled touch does not trigger a tap action.
                    }
                    true
                }
                else -> false
            }
        }
    }

    private fun restoreCompactOverlayAfterToolkit(finalCenterX: Float?, finalCenterY: Float?, anchorWasDragged: Boolean) {
        val container = rootContainer ?: return
        val anchor = rumiAnchorWrap ?: return
        val params = overlayParams ?: return
        val sizePx = dp(RumiPrefs.getSizeDp(this))
        val winW = sizePx
        val winH = sizePx

        anchor.animate().cancel()
        anchor.translationX = 0f
        anchor.translationY = 0f
        anchor.layoutParams = FrameLayout.LayoutParams(winW, winH, Gravity.TOP or Gravity.START)

        params.width = winW
        params.height = winH
        params.flags = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS
        params.softInputMode = WindowManager.LayoutParams.SOFT_INPUT_ADJUST_NOTHING

        if (anchorWasDragged && finalCenterX != null && finalCenterY != null) {
            val (sw, sh) = screenMetrics()
            val maxX = maxOf(1, sw - winW)
            val maxY = maxOf(1, sh - winH)
            val freeX = (finalCenterX - winW * 0.5f).roundToInt().coerceIn(0, maxX)
            val clampedY = (finalCenterY - winH * 0.5f).roundToInt().coerceIn(dp(24), maxOf(dp(24), sh - winH - dp(24)))
            params.x = freeX
            params.y = clampedY
            RumiPrefs.setPositionFraction(this, freeX.toFloat() / maxX, clampedY.toFloat() / maxY)
            try { windowManager?.updateViewLayout(container, params) } catch (_: Exception) {}
        } else {
            repositionFromPrefs()
        }
    }

    private fun applyConfigFromPrefs() {
        val pet = rumiView ?: return
        val anchor = rumiAnchorWrap ?: return
        val container = rootContainer ?: return
        val params = overlayParams ?: return
        val sizePx = dp(RumiPrefs.getSizeDp(this))
        val winW = sizePx
        val winH = sizePx
        val petView = pet as? View ?: return
        (petView.layoutParams as? FrameLayout.LayoutParams)?.let {
            it.width = sizePx
            it.height = sizePx
            petView.layoutParams = it
        }
        if (toolkitController?.isOpen != true) {
            (anchor.layoutParams as? FrameLayout.LayoutParams)?.let {
                it.width = winW
                it.height = winH
                anchor.layoutParams = it
            }
            params.width = winW
            params.height = winH
            repositionFromPrefs()
        }
        rumiView?.setWardrobeProfile(RumiPreferences.getActiveHomeProfileState(this).wardrobe)
        applyOpacity()
        applyOverlayVisibility()
        if (toolkitController?.isOpen != true) {
            pet.expression = if (RumiPrefs.isSleeping(this)) "sleeping" else RumiPrefs.getMood(this)
        }
        try { windowManager?.updateViewLayout(container, params) } catch (_: Exception) {}
    }

    private fun repositionFromPrefs() {
        val container = rootContainer ?: return
        val params = overlayParams ?: return
        val (sw, sh) = screenMetrics()
        val maxX = maxOf(0, sw - params.width)
        val maxY = maxOf(dp(24), sh - params.height - dp(24))
        params.x = (maxX * RumiPrefs.getXFraction(this)).roundToInt().coerceIn(0, maxX)
        params.y = (sh * RumiPrefs.getYFraction(this)).roundToInt().coerceIn(dp(24), maxY)
        try { windowManager?.updateViewLayout(container, params) } catch (_: Exception) {}
        updateBubblePosition()
    }

    private fun applyOpacity() {
        rootContainer?.alpha = RumiPrefs.getOpacity(this)
    }

    private fun applyOverlayVisibility() {
        val homeState = RumiPreferences.getActiveHomeProfileState(this)
        val homeProfile = homeState.profile
        val study = RumiPrefs.isStudyMode(this)
        rumiView?.studyMode = study
        // Wardrobe is appearance, not visibility: it is applied through the
        // explicit resolver so an unresolved account can never strip it.
        rumiView?.setWardrobeProfile(homeState.wardrobe)
        val personalityIntensity = homeProfile.optInt("intensity", 3).coerceIn(1, 5)
        rumiView?.intensityScale = 0.65f + ((personalityIntensity - 1) * 0.15f)
        (rumiView as? View)?.contentDescription = when {
            isBlue -> "BLUE floating companion"
            isGrey -> "GREY floating companion"
            else -> (homeProfile.optString("rumiName", "Rumi").ifBlank { "Rumi" }) + " floating companion"
        }
        // Rumi is the canonical companion: the same overlay floats over other
        // apps AND over Sheesh's Phone itself (launcher, Sheesh's Lyf, Rumi's
        // Home). It is only hidden by explicit user/permission decisions, never
        // merely because the app is in the foreground — that used to swap in a
        // second, separately rendered Rumi inside the app.
        val hidden = RumiPrefs.isHidden(this) || hiddenForCurrentApp || hiddenForCapture
        rootContainer?.visibility = if (hidden) View.GONE else View.VISIBLE
        bubbleContainer?.visibility = if (hidden || study) View.GONE else bubbleContainer?.visibility ?: View.GONE
        if (hidden) {
            rumiView?.stopAnimation()
            dismissInteractionPanel()
            if (!hiddenForCapture && toolkitController?.isOpen == true) toolkitController?.forceCloseImmediate()
        } else {
            if (toolkitController?.isOpen != true) {
                val dec = behaviourController?.getCurrentDecision()
                rumiView?.expression = when {
                    study -> "focused"
                    RumiPrefs.isSleeping(this) -> "sleeping"
                    dec != null -> dec.expression
                    else -> RumiPrefs.getMood(this)
                }
                rumiView?.prop = when {
                    study -> "graduation_cap"
                    RumiPrefs.isSleeping(this) -> "none"
                    else -> dec?.prop ?: "none"
                }
                rumiView?.pose = when {
                    study -> "sit"
                    RumiPrefs.isSleeping(this) -> "curl"
                    else -> dec?.pose ?: "float"
                }
            }
            rumiView?.startAnimation()
        }
    }

    private fun updateBubblePosition() {
        val wrap = bubbleContainer ?: return
        val wm = windowManager ?: return
        val overlay = overlayParams ?: return
        val bubble = bubbleParams ?: return
        if (wrap.visibility != View.VISIBLE) return
        if (isBlue) BlueBubbleStyle.setTail(wrap, overlay.y - dp(70) >= dp(24), ::dp)
        else if (isGrey) GreyBubbleStyle.setTail(wrap, overlay.y - dp(70) >= dp(24))
        val (sw, sh) = screenMetrics()
        wrap.measure(
            View.MeasureSpec.makeMeasureSpec(dp(220), View.MeasureSpec.AT_MOST),
            View.MeasureSpec.makeMeasureSpec(sh, View.MeasureSpec.AT_MOST)
        )
        val height = wrap.measuredHeight.coerceAtLeast(dp(38))
        bubble.width = dp(220)
        bubble.height = height
        bubble.x = (overlay.x + overlay.width / 2 - dp(110)).coerceIn(dp(8), maxOf(dp(8), sw - dp(228)))
        val above = overlay.y - height - dp(8)
        bubble.y = if (above >= dp(24)) above else (overlay.y + overlay.height + dp(8)).coerceIn(dp(24), maxOf(dp(24), sh - height - dp(24)))
        runCatching { wm.updateViewLayout(wrap, bubble) }
    }

    private var pendingBubbleActions: List<JSONObject> = emptyList()
    private var bubbleActionsRow: LinearLayout? = null

    /**
     * A plain remark bubble stays transparent to touch so Rumi underneath keeps
     * her gestures; a bubble carrying answer buttons MUST accept taps or the
     * buttons are decoration - which is exactly what a device run caught: the
     * quick actions rendered, and every tap fell through to the cat below.
     * The flag flips with the content, and back when the bubble hides.
     */
    private fun applyBubbleTouchability(touchable: Boolean) {
        val p = bubbleParams ?: return
        val wrap = bubbleContainer ?: return
        val flags = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
            WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS or
            if (touchable) 0 else WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
        if (p.flags == flags) return
        p.flags = flags
        runCatching { windowManager?.updateViewLayout(wrap, p) }
    }

    private fun showBubble(text: String, durationMs: Long = 3400L) {
        if (!RumiPrefs.isSpeechBubbles(this) || RumiPrefs.isHidden(this) || RumiPrefs.isStudyMode(this) || hiddenForCurrentApp || hiddenForCapture) return
        val wrap = bubbleContainer ?: return
        val tv = bubbleText ?: return
        val homeProfile = RumiPreferences.getActiveHomeProfile(this)
        val personalityIntensity = homeProfile.optInt("intensity", 3).coerceIn(1, 5)
        val userName = homeProfile.optString("userName", "").trim()
        var message = when {
            isBlue -> BlueVoice.revoice(text)
            isGrey -> GreyVoice.translateContextLine(text)
            else -> text
        }
        if (!isJelly && userName.isNotBlank() && homeProfile.optBoolean("useUserName", true) && kotlin.random.Random.nextFloat() < 0.22f && !message.contains(userName, ignoreCase = true)) {
            message = "Hey $userName, " + message.replaceFirstChar { it.lowercase() }
        }
        val traits = homeProfile.optJSONArray("personalities")
        val activeTraits = (0 until (traits?.length() ?: 0)).mapNotNull { traits?.optString(it) }.toSet()
        val traitChance = (0.04f + personalityIntensity.coerceIn(1, 5) * 0.025f)
        if (!isJelly && kotlin.random.Random.nextFloat() < traitChance) {
            val flavour = when (activeTraits.randomOrNull()) {
                "sweet" -> " ♡"
                "playful" -> " Hehe!"
                "chaotic" -> " CHAOS!!"
                "sassy" -> " Hmph. 😼"
                "shy" -> " ...♡"
                "sleepy" -> " zzz…"
                "curious" -> " Ooh? 👀"
                "dramatic" -> " THE DRAMA!!"
                else -> ""
            }
            message += flavour
        }
        tv.text = message
        drawBubbleActions()
        if (isBlue) BlueBubbleStyle.popIn(wrap)
        wrap.visibility = View.VISIBLE
        updateBubblePosition()
        bubbleHideRunnable?.let { handler.removeCallbacks(it) }
        // A bubble with buttons is a question, not a remark: give it time to be
        // answered instead of vanishing mid-reach.
        val shown = if (bubbleActionsRow != null) maxOf(durationMs, 12000L) else durationMs
        val r = Runnable {
            wrap.visibility = View.GONE
            applyBubbleTouchability(false)
        }
        bubbleHideRunnable = r
        handler.postDelayed(r, shown)
    }

    /** Buttons under the speech card, or nothing. Never more than three. */
    private fun drawBubbleActions() {
        bubbleActionsRow?.let { bubbleContainer?.removeView(it) }
        bubbleActionsRow = null
        val actions = pendingBubbleActions
        pendingBubbleActions = emptyList()
        val wrap = bubbleContainer ?: return
        if (actions.isEmpty()) return
        val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        for (a in actions.take(3)) {
            val id = a.optString("id")
            val label = a.optString("label").ifBlank { id }.take(24)
            val button = TextView(this).apply {
                text = label
                setTextColor(Color.parseColor("#E7DFFF"))
                textSize = 12f
                gravity = Gravity.CENTER
                setPadding(dp(8), dp(6), dp(8), dp(6))
                background = GradientDrawable().apply {
                    setColor(Color.parseColor("#3A3350"))
                    cornerRadius = dp(12).toFloat()
                }
                val lp = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
                lp.marginEnd = dp(6)
                layoutParams = lp
                setOnClickListener { onBubbleAction(a) }
            }
            if (isBlue) BlueBubbleStyle.styleActionButton(button, ::dp)
            else if (isGrey) GreyBubbleStyle.styleActionButton(button, resources.displayMetrics.density)
            row.addView(button)
        }
        wrap.addView(row, LinearLayout.LayoutParams(dp(196), LinearLayout.LayoutParams.WRAP_CONTENT))
        bubbleActionsRow = row
        applyBubbleTouchability(true)
    }

    /**
     * One tap, one honest effect. dismiss hides; snooze goes through the same
     * receiver path as the notification action so a snoozed reminder is snoozed
     * everywhere; the rest open the page they name. Anything else is ignored -
     * a bubble button is not a general-purpose remote.
     */
    private fun onBubbleAction(a: JSONObject) {
        bubbleContainer?.visibility = View.GONE
        applyBubbleTouchability(false)
        bubbleHideRunnable?.let { handler.removeCallbacks(it) }
        when (val id = a.optString("id")) {
            "dismiss" -> Unit
            "snooze_reminder" -> {
                // Same path the notification action uses, so a snooze from the
                // bubble is a snooze everywhere - and if there is nothing left to
                // snooze the tap says so instead of pretending it worked.
                val applied = runCatching {
                    RumiReminderScheduler.handleAction(
                        this,
                        a.optString("accountHash"),
                        a.optString("reminderId"),
                        a.optInt("generation", 0),
                        RumiReminderActionReceiver.ACTION_SNOOZE
                    )
                }.getOrDefault(false)
                if (!applied) showBubble("Nothing to snooze — that one already moved on.", 3400L)
            }
            else -> {
                val route = BUBBLE_ROUTES[id] ?: return
                runCatching {
                    startActivity(
                        Intent(this, MainActivity::class.java)
                            .putExtra("rumi_route", route)
                            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    )
                }
            }
        }
    }

    private fun parseBubbleActions(raw: String?): List<JSONObject> {
        if (raw.isNullOrBlank()) return emptyList()
        return runCatching {
            val arr = JSONArray(raw)
            (0 until arr.length()).mapNotNull { i ->
                val o = arr.optJSONObject(i) ?: return@mapNotNull null
                if (o.optString("id") !in ALLOWED_BUBBLE_ACTIONS) null else o
            }.take(3)
        }.getOrDefault(emptyList())
    }

    private fun personalityTalkLine(): String {
        val profile = RumiPreferences.getActiveHomeProfile(this)
        val traits = profile.optJSONArray("personalities")
        val lines = mutableListOf<String>()
        for (i in 0 until (traits?.length() ?: 0)) {
            when (traits?.optString(i)) {
                "sweet" -> lines += listOf("You’re doing lovely, one little step at a time. ♡", "Sending you a pocket-sized hug!")
                "playful" -> lines += listOf("Boop! What shall we do next?", "Tiny chaos is ready for an adventure!")
                "sassy" -> lines += listOf("Need anything, bestie? I’m listening. 👀", "We can do it your way. Obviously.")
                "sleepy" -> lines += listOf("Let’s keep it cozy and take one thing at a time. 🌙")
                "curious" -> lines += listOf("Ooh, what are you thinking about?", "Tell me what you’d like to explore!")
                "shy" -> lines += listOf("I’m right here if you need me. ♡")
                "chaotic" -> lines += listOf("Tiny chaos reporting for duty! 🌀")
                "dramatic" -> lines += listOf("I’m all ears. The plot thickens! 🎭")
            }
        }
        return lines.randomOrNull() ?: IDLE_LINES.random()
    }

    private fun toggleTorch() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            showBubble("To use my torch, allow Camera permission in Sheesh's Phone app settings. 🔦", 3600L)
            val settings = Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName"))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            runCatching { startActivity(settings) }
            return
        }
        try {
            val manager = getSystemService(Context.CAMERA_SERVICE) as CameraManager
            val cameraId = manager.cameraIdList.firstOrNull { id ->
                manager.getCameraCharacteristics(id).get(android.hardware.camera2.CameraCharacteristics.FLASH_INFO_AVAILABLE) == true
            } ?: run { showBubble("This device doesn't expose a torch."); return }
            torchEnabled = !torchEnabled
            manager.setTorchMode(cameraId, torchEnabled)
            showBubble(if (torchEnabled) "Torch on! 🔦" else "Torch off.")
        } catch (_: Exception) {
            torchEnabled = false
            showBubble("I couldn't switch the torch. Check Camera permission.")
        }
    }

    private fun syncRefocusStudyMode() {
        val active = runCatching { RefocusEngine.activeRules(this) != null }.getOrDefault(false)
        if (RumiPrefs.isRefocusStudyMode(this) != active) {
            RumiPrefs.setRefocusStudyMode(this, active)
            applyOverlayVisibility()
        }
    }

    /**
     * Affection actions shared by the in-app home profile, the overlay
     * interaction panel and native intents, so petting Rumi behaves the same
     * everywhere and the three call sites cannot drift apart.
     */
    private fun performHomeAction(action: String) {
        // Study Mode keeps Rumi calm: affection actions are ignored while it is
        // on, exactly as the native home-action intent behaved before this was
        // shared with the interaction panel.
        if (RumiPrefs.isStudyMode(this)) return
        if (isGrey) {
            when (action) {
                "pet" -> if (RumiPrefs.isSleeping(this)) wakeRumi() else { setTemporaryMood("embarrassed", 3000L); showBubble(GreyVoice.line("pet")) }
                "feed" -> { setTemporaryMood("eating", 4200L); showBubble(GreyVoice.line("feed"), 3000L) }
                "hug" -> { setTemporaryMood("love", 3400L); showBubble(GreyVoice.line("hug"), 2800L) }
                "play" -> { setTemporaryMood("excited", 5200L); showBubble(GreyVoice.line("play"), 2400L) }
                "sleep" -> { RumiPrefs.setSleeping(this, true); RumiPrefs.setMood(this, "sleeping"); applyOverlayVisibility(); showBubble(GreyVoice.line("sleep")) }
                "wake" -> wakeRumi()
            }
            return
        }
        if (isBlue) {
            // BLUE's own reactions: he is startled, blushes, bounces — he does not purr.
            when (action) {
                "pet" -> if (RumiPrefs.isSleeping(this)) wakeRumi() else { setTemporaryMood("embarrassed", 3000L); blueView?.playPreset("wobble"); showBubble(BlueVoice.pet()) }
                "feed" -> { setTemporaryMood("eating", 4200L); showBubble(BlueVoice.feed(), 3000L) }
                "hug" -> { setTemporaryMood("love", 3400L); blueView?.playPreset("boing"); showBubble(BlueVoice.hug(), 2800L) }
                "play" -> { setTemporaryMood("excited", 5200L); blueView?.playPreset("bounce"); showBubble(BlueVoice.play(), 2400L) }
                "sleep" -> { RumiPrefs.setSleeping(this, true); RumiPrefs.setMood(this, "sleeping"); applyOverlayVisibility(); showBubble(BlueVoice.sleep()) }
                "wake" -> wakeRumi()
            }
            return
        }
        when (action) {
            "pet" -> if (RumiPrefs.isSleeping(this)) wakeRumi() else { setTemporaryMood("love", 2800L); showBubble("Prrrr~ that tickles! ♡") }
            "feed" -> { setTemporaryMood("eating", 4200L); showBubble("Nom nom nom! Thank you! 🍓", 3000L) }
            "hug" -> { setTemporaryMood("love", 3400L); showBubble("Squeeeze~ you're my favourite human ♡", 2800L) }
            "play" -> if (!RumiPrefs.isStudyMode(this)) { setTemporaryMood("dance", 5200L); showBubble("Wheee! Let's play!", 2400L) }
            "sleep" -> { RumiPrefs.setSleeping(this, true); RumiPrefs.setMood(this, "sleeping"); applyOverlayVisibility(); showBubble("Goodnight… zzz") }
            "wake" -> wakeRumi()
        }
    }

    private fun setTemporaryMood(mood: String, durationMs: Long = 3500L) {
        // Study Mode keeps Rumi calm, so a temporary mood may only override it
        // with the focused expression. This used to be two sequential guards —
        // one exception for the focused mood, one for the old study mood name —
        // which no mood could ever satisfy, so the focused expression was
        // blocked along with everything else. Automatic reactions stay
        // suppressed while studying, exactly as the toolkit/home actions and
        // speech bubbles already are.
        if (RumiPrefs.isStudyMode(this) && mood != "focused" && mood != "study") return
        RumiPrefs.setMood(this, mood)
        animationController?.applyManualReaction(
            expression = mood,
            prop = if (mood == "dance") "headphones" else "none",
            durationMs = durationMs
        ) ?: run {
            rumiView?.expression = mood
        }
        moodResetRunnable?.let { handler.removeCallbacks(it) }
        val r = Runnable {
            if (!RumiPrefs.isSleeping(this)) {
                RumiPrefs.setMood(this, "idle")
                animationController?.clearManualLock()
                behaviourController?.evaluateAndApply() ?: run {
                    rumiView?.expression = "idle"
                }
            }
        }
        moodResetRunnable = r
        handler.postDelayed(r, durationMs)
    }

    private fun wakeRumi() {
        RumiPrefs.setSleeping(this, false)
        animationController?.clearManualLock()
        setTemporaryMood("happy", 3000L)
        showBubble("Mrrp~ I'm awake!")
        behaviourController?.evaluateAndApply()
        stateListener?.invoke()
    }

    private class CompanionIconView(
        context: Context,
        private val iconId: String,
        strokeColor: Int
    ) : View(context) {
        private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            color = strokeColor
            strokeCap = Paint.Cap.ROUND
            strokeJoin = Paint.Join.ROUND
        }

        override fun onDraw(canvas: Canvas) {
            super.onDraw(canvas)
            val s = minOf(width, height) / 24f
            if (s <= 0f) return
            canvas.save()
            canvas.scale(s, s)
            paint.strokeWidth = 1.85f
            when (iconId) {
                "torch" -> {
                    canvas.drawRoundRect(RectF(9f, 2f, 15f, 14f), 2f, 2f, paint)
                    canvas.drawLine(9f, 14f, 15f, 14f, paint)
                    canvas.drawLine(10f, 17f, 14f, 17f, paint)
                    canvas.drawLine(10f, 20f, 14f, 20f, paint)
                }
                "gallery", "music" -> {
                    canvas.drawRoundRect(RectF(3f, 4f, 21f, 20f), 3f, 3f, paint)
                    canvas.drawCircle(12f, 12f, 4f, paint)
                }
                "study" -> {
                    canvas.drawLine(3f, 8f, 21f, 8f, paint)
                    canvas.drawLine(12f, 8f, 12f, 20f, paint)
                    canvas.drawLine(5f, 20f, 19f, 20f, paint)
                    canvas.drawLine(6f, 8f, 3f, 17f, paint)
                    canvas.drawLine(18f, 8f, 21f, 17f, paint)
                }
                "daily" -> {
                    canvas.drawRoundRect(RectF(3f, 4f, 21f, 21f), 3f, 3f, paint)
                    canvas.drawLine(3f, 9f, 21f, 9f, paint)
                    canvas.drawLine(8f, 2.5f, 8f, 6f, paint)
                    canvas.drawLine(16f, 2.5f, 16f, 6f, paint)
                    val check = Path().apply { moveTo(7f, 14f); lineTo(10f, 17f); lineTo(17f, 12f) }
                    canvas.drawPath(check, paint)
                }
                "screenshot" -> {
                    canvas.drawRoundRect(RectF(3f, 6f, 21f, 20f), 3f, 3f, paint)
                    canvas.drawCircle(12f, 13f, 4f, paint)
                    canvas.drawRoundRect(RectF(7f, 3f, 13f, 7f), 1f, 1f, paint)
                }
                "home" -> {
                    val roof = Path().apply {
                        moveTo(3f, 11f)
                        lineTo(12f, 3f)
                        lineTo(21f, 11f)
                        moveTo(5.5f, 10f)
                        lineTo(5.5f, 21f)
                        lineTo(18.5f, 21f)
                        lineTo(18.5f, 10f)
                    }
                    canvas.drawPath(roof, paint)
                    canvas.drawRoundRect(RectF(10f, 14f, 14f, 21f), 1f, 1f, paint)
                }
                "tools" -> {
                    canvas.drawCircle(12f, 12f, 3f, paint)
                    for (angle in 0 until 360 step 60) {
                        val radians = Math.toRadians(angle.toDouble())
                        val x1 = 12f + kotlin.math.cos(radians).toFloat() * 6f
                        val y1 = 12f + kotlin.math.sin(radians).toFloat() * 6f
                        val x2 = 12f + kotlin.math.cos(radians).toFloat() * 10f
                        val y2 = 12f + kotlin.math.sin(radians).toFloat() * 10f
                        canvas.drawLine(x1, y1, x2, y2, paint)
                    }
                }
                "dance" -> {
                    val stem = Path().apply {
                        moveTo(9f, 18f)
                        lineTo(9f, 6f)
                        lineTo(19f, 4f)
                        lineTo(19f, 16f)
                    }
                    canvas.drawPath(stem, paint)
                    canvas.drawCircle(6.5f, 18f, 2.5f, paint)
                    canvas.drawCircle(16.5f, 16f, 2.5f, paint)
                }
                "play" -> {
                    canvas.drawCircle(12f, 12f, 8f, paint)
                    val seam1 = Path().apply {
                        moveTo(4.6f, 9.5f)
                        cubicTo(9f, 10f, 14f, 14f, 15f, 19.6f)
                    }
                    val seam2 = Path().apply {
                        moveTo(8f, 4.6f)
                        cubicTo(8.5f, 8.6f, 11.5f, 12.6f, 19.4f, 13.6f)
                    }
                    canvas.drawPath(seam1, paint)
                    canvas.drawPath(seam2, paint)
                }
                "pet" -> {
                    canvas.drawOval(RectF(7f, 12.7f, 17f, 20.3f), paint)
                    canvas.drawCircle(5.5f, 11f, 1.9f, paint)
                    canvas.drawCircle(9.5f, 6.8f, 1.9f, paint)
                    canvas.drawCircle(14.5f, 6.8f, 1.9f, paint)
                    canvas.drawCircle(18.5f, 11f, 1.9f, paint)
                }
                "hug" -> {
                    val heart = Path().apply {
                        moveTo(12f, 20f)
                        cubicTo(12f, 20f, 5f, 15.4f, 5f, 10f)
                        cubicTo(5f, 6.5f, 9.2f, 5.2f, 12f, 7.4f)
                        cubicTo(14.8f, 5.2f, 19f, 6.5f, 19f, 10f)
                        cubicTo(19f, 15.4f, 12f, 20f, 12f, 20f)
                        close()
                    }
                    canvas.drawPath(heart, paint)
                }
                "feed" -> {
                    val berry = Path().apply {
                        moveTo(12f, 21f)
                        cubicTo(8f, 19f, 5.8f, 15f, 6f, 12f)
                        cubicTo(6.1f, 10f, 8.2f, 9f, 12f, 9f)
                        cubicTo(15.8f, 9f, 17.9f, 10f, 18f, 12f)
                        cubicTo(18.2f, 15f, 16f, 19f, 12f, 21f)
                        close()
                    }
                    val leaf = Path().apply {
                        moveTo(8.5f, 8.5f)
                        lineTo(12f, 5f)
                        lineTo(15.5f, 8.5f)
                        moveTo(12f, 5f)
                        lineTo(12f, 3f)
                    }
                    canvas.drawPath(berry, paint)
                    canvas.drawPath(leaf, paint)
                }
                "sleep" -> {
                    val moon = Path().apply {
                        addArc(RectF(4f, 4f, 20f, 20f), 15f, 255f)
                        quadTo(12.2f, 14.5f, 20f, 14.5f)
                    }
                    canvas.drawPath(moon, paint)
                }
                "talk" -> {
                    val msg = Path().apply {
                        moveTo(4f, 5f)
                        lineTo(20f, 5f)
                        lineTo(20f, 16f)
                        lineTo(10.5f, 16f)
                        lineTo(6f, 20f)
                        lineTo(6f, 16f)
                        lineTo(4f, 16f)
                        close()
                    }
                    canvas.drawPath(msg, paint)
                }
                "hide" -> {
                    val eye = Path().apply {
                        moveTo(3f, 12f)
                        quadTo(12f, 3.5f, 21f, 12f)
                        quadTo(12f, 20.5f, 3f, 12f)
                        close()
                    }
                    canvas.drawPath(eye, paint)
                    canvas.drawCircle(12f, 12f, 2.6f, paint)
                    canvas.drawLine(4f, 4f, 20f, 20f, paint)
                }
            }
            canvas.restore()
        }
    }

    private fun tileBackground(): StateListDrawable {
        val pressed = GradientDrawable().apply {
            setColor(if (isJelly) BluePalette.PRESSED else Color.parseColor("#33E889B0"))
            cornerRadius = dp(14).toFloat()
        }
        val normal = GradientDrawable().apply {
            setColor(Color.TRANSPARENT)
            cornerRadius = dp(14).toFloat()
        }
        return StateListDrawable().apply {
            addState(intArrayOf(android.R.attr.state_pressed), pressed)
            addState(intArrayOf(), normal)
        }
    }

    private fun showInteractionPanel() {
        dismissInteractionPanel()
        val wm = windowManager ?: return
        val baseParams = overlayParams ?: return

        val panel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                if (isJelly) intArrayOf(BluePalette.PANEL_TOP, BluePalette.PANEL_BOTTOM) else intArrayOf(Color.parseColor("#F728243A"), Color.parseColor("#F71A1E28"))
            ).apply {
                cornerRadius = dp(22).toFloat()
                setStroke(dp(1), if (isJelly) BluePalette.PANEL_STROKE else Color.parseColor("#24FFFFFF"))
            }
            setPadding(dp(10), dp(10), dp(10), dp(10))
        }

        val titleRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(4), 0, dp(4), dp(6))
        }
        val pinkDot = View(this).apply {
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(if (isJelly) BluePalette.ACCENT else Color.parseColor("#E889B0"))
            }
        }
        titleRow.addView(pinkDot, LinearLayout.LayoutParams(dp(8), dp(8)).apply {
            marginEnd = dp(6)
        })
        val header = TextView(this).apply {
            text = when {
                isBlue -> "BLUE · SQUISH PANEL"
                isGrey -> "GREY · SQUISH PANEL"
                else -> "${RumiPreferences.getActiveHomeProfile(this@RumiFloatingService).optString("rumiName", "Rumi").ifBlank { "Rumi" }} · COMPANION"
            }
            setTextColor(if (isJelly) BluePalette.TEXT_SOFT else Color.parseColor("#8A889C"))
            textSize = 10f
            letterSpacing = 0.14f
        }
        titleRow.addView(header, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))

        fun addHeaderChip(label: String, onClick: () -> Unit) {
            val chip = TextView(this).apply {
                text = label
                setTextColor(if (isJelly) BluePalette.ACCENT else Color.parseColor("#B5B1C8"))
                textSize = 9.5f
                paint.isFakeBoldText = true
                background = GradientDrawable().apply {
                    setColor(if (isJelly) Color.parseColor("#1F4F7CE8") else Color.parseColor("#18FFFFFF"))
                    cornerRadius = dp(8).toFloat()
                }
                setPadding(dp(7), dp(2), dp(7), dp(2))
                setOnClickListener {
                    dismissInteractionPanel()
                    onClick()
                }
            }
            titleRow.addView(chip, LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { marginStart = dp(5) })
        }
        addHeaderChip("App") {
            val launch = Intent(this, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            }
            startActivity(launch)
        }
        addHeaderChip("Toolkit") {
            dismissInteractionPanel()
            toolkitController?.openMainToolkit()
        }
        addHeaderChip("Stop") {
            RumiPrefs.setEnabled(this, false)
            stopSelfGracefully()
        }
        panel.addView(titleRow)

        val lavender = Color.parseColor("#C7B8F3")
        val pink = Color.parseColor("#E889B0")
        val actions: List<Triple<String, String, () -> Unit>> = listOf(
            Triple("pet", "Pet") { performHomeAction("pet") },
            Triple("feed", "Feed") { performHomeAction("feed") },
            Triple("hug", "Hug") { performHomeAction("hug") },
            Triple("play", "Play") { performHomeAction("play") },
            Triple("daily", "Daily check-in") {
                showBubble("Let's check in together. ♡", 2600L)
                val launch = Intent(this, MainActivity::class.java).apply {
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
                    putExtra("open_rumi_daily", true)
                    putExtra("rumi_route", "checkin")
                }
                startActivity(launch)
            },
            Triple("home", "Home") {
                val home = Intent(Intent.ACTION_MAIN).apply {
                    addCategory(Intent.CATEGORY_HOME)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                try { startActivity(home) } catch (_: Exception) { showBubble("Couldn't open Android Home.") }
            },
            Triple("gallery", "Gallery") {
                val pick = Intent(Intent.ACTION_GET_CONTENT).apply {
                    type = "image/*"
                    addCategory(Intent.CATEGORY_OPENABLE)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                try { startActivity(Intent.createChooser(pick, "Open Gallery")) } catch (_: Exception) { showBubble("I couldn't open Gallery.") }
            },
            Triple("study", if (RumiPrefs.isStudyMode(this)) "Study: ON" else "Study mode") {
                val next = !RumiPrefs.isManualStudyMode(this)
                RumiPrefs.setManualStudyMode(this, next)
                applyOverlayVisibility()
                showBubble(if (RumiPrefs.isStudyMode(this)) "Study mode on. I'll stay focused with you. 🎓" else "Study mode off. Play time? ♡", 2600L)
                stateListener?.invoke()
            },
            Triple("hide", "Hide") {
                RumiPrefs.setHidden(this, true)
                applyOverlayVisibility()
                updateNotification()
                stateListener?.invoke()
            }
        )

        val columns = 3
        for (rowIdx in actions.indices step columns) {
            val row = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
            }
            for (colIdx in 0 until columns) {
                val itemIdx = rowIdx + colIdx
                if (itemIdx >= actions.size) break
                val (iconId, label, onClick) = actions[itemIdx]
                val iconColor = if (isJelly) (if (itemIdx % 2 == 0) BluePalette.ACCENT else BluePalette.ACCENT_ALT) else if (itemIdx % 2 == 0) lavender else pink

                val tile = LinearLayout(this).apply {
                    orientation = LinearLayout.VERTICAL
                    gravity = Gravity.CENTER
                    minimumHeight = dp(42)
                    background = tileBackground()
                    setPadding(dp(1), dp(3), dp(1), dp(3))
                    isClickable = true
                    isFocusable = true
                    setOnClickListener {
                        dismissInteractionPanel()
                        onClick()
                    }
                }
                val iconView: View = if (isJelly) BlueIconView(this, iconId, iconColor) else CompanionIconView(this, iconId, iconColor)
                val iconSize = if (isJelly) dp(24) else dp(19)
                tile.addView(iconView, LinearLayout.LayoutParams(iconSize, iconSize))

                val labelTv = TextView(this).apply {
                    text = label
                    setTextColor(if (isJelly) BluePalette.TEXT else Color.parseColor("#E8E6F0"))
                    textSize = 9.2f
                    paint.isFakeBoldText = true
                    gravity = Gravity.CENTER
                    maxLines = 1
                }
                tile.addView(labelTv, LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { topMargin = dp(2) })

                row.addView(tile, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
                    if (colIdx > 0) marginStart = dp(2)
                })
            }
            panel.addView(row, LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                if (rowIdx + columns < actions.size) bottomMargin = dp(2)
            })
        }

        val panelW = dp(232)
        val panelH = dp(126)
        val sizePx = dp(RumiPrefs.getSizeDp(this))
        val (sw, sh) = screenMetrics()
        val isLeftEdge = baseParams.x + baseParams.width / 2 < sw / 2
        val rumiLeft = baseParams.x + (baseParams.width - sizePx) / 2
        val rumiRight = baseParams.x + (baseParams.width + sizePx) / 2
        val rawPx = if (isLeftEdge) rumiLeft else (rumiRight - panelW)
        val px = rawPx.coerceIn(dp(12), maxOf(dp(12), sw - panelW - dp(12)))
        val aboveY = baseParams.y + baseParams.height - sizePx - panelH - dp(2)
        val py = if (aboveY >= dp(28)) aboveY else (baseParams.y + baseParams.height + dp(4)).coerceAtMost(maxOf(dp(28), sh - panelH - dp(24)))

        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }

        val pParams = WindowManager.LayoutParams(
            panelW,
            WindowManager.LayoutParams.WRAP_CONTENT,
            px,
            py,
            type,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.START
        }

        panel.setOnTouchListener { _, ev ->
            if (ev.action == MotionEvent.ACTION_OUTSIDE) {
                dismissInteractionPanel()
                true
            } else false
        }

        // Publish the panel only once it is really attached, so a failed add
        // cannot leave the service thinking a panel is open (which would make
        // the next tap "dismiss" a window that was never shown).
        try {
            wm.addView(panel, pParams)
        } catch (_: Exception) {
            return
        }
        panelContainer = panel
        panelParams = pParams
    }

    private fun dismissInteractionPanel() {
        val panel = panelContainer ?: return
        panelContainer = null
        panelParams = null
        try { windowManager?.removeViewImmediate(panel) } catch (_: Exception) {}
    }

    private fun releaseCharacter(view: RumiCharacterView?) {
        when (view) {
            is RumiSharedOverlayView -> runCatching { view.release() }
            is BlueJellyView -> runCatching { view.release() }
            is GreyOverlayView -> runCatching { view.release() }
            else -> Unit
        }
    }

    private fun stopThrow() {
        throwPhysics?.stop()
        throwPhysics = null
        lastThrowNanos = 0L
        Choreographer.getInstance().removeFrameCallback(throwCallback)
    }

    /**
     * BLUE leaves the finger: a gentle release just lets the jelly ease back into shape; a real
     * throw hands over to [BlueThrowPhysics] (air drag, elastic edges, impact reactions).
     */
    private fun releaseBlue(blue: BlueJellyView, vx: Float, vy: Float) {
        val params = overlayParams ?: return
        if (hypot(vx, vy) < dp(260)) { blue.setMotion(0f, 0f); return }
        val (sw, sh) = screenMetrics()
        val phys = BlueThrowPhysics(0f, maxOf(0, sw - params.width).toFloat(), dp(16).toFloat(), maxOf(dp(16), sh - params.height - dp(16)).toFloat())
        phys.launch(params.x.toFloat(), params.y.toFloat(), vx * 0.9f, vy * 0.9f)
        stopThrow()
        throwPhysics = phys
        Choreographer.getInstance().postFrameCallback(throwCallback)
    }

    /** If the persisted selection differs from the mascot on screen, swap windows (old one removed first). */
    private fun syncMascot() {
        if (lifecycle.stopping || !lifecycle.attached) return
        if (MascotPrefs.get(this) == attachedMascot) return
        if (toolkitController?.isOpen == true) toolkitController?.forceCloseImmediate()
        attachOverlay()
        behaviourController?.evaluateAndApply()
        updateNotification()
        stateListener?.invoke()
    }

    private fun removeOverlayViews() {
        dismissInteractionPanel()
        // Clear the published state first so a re-entrant call (or a recovery
        // scheduled while tearing down) can never operate on half-removed views.
        val container = rootContainer
        val bubble = bubbleContainer
        val pet = rumiView
        stopThrow()
        attachedMascot = null
        rootContainer = null
        rumiAnchorWrap = null
        rumiView = null
        bubbleContainer = null
        bubbleText = null
        bubbleActionsRow = null
        bubbleParams = null
        overlayParams = null
        lifecycle.onDetached()
        bubbleHideRunnable?.let { handler.removeCallbacks(it) }
        bubbleHideRunnable = null
        velocityTracker?.recycle()
        velocityTracker = null

        pet?.stopAnimation()
        if (bubble != null) try { windowManager?.removeViewImmediate(bubble) } catch (_: Exception) {}
        if (container != null) try { windowManager?.removeViewImmediate(container) } catch (_: Exception) {}
        // Destroy the WebView only now that nothing references it. Destroying it
        // in onDetachedFromWindow used to leave a dead renderer behind whenever
        // the window was re-attached, which is what froze Rumi on screen.
        pet?.let { releaseCharacter(it) }
    }

    /**
     * Queue a rebuild after a failed attach or a lost window. The lifecycle
     * bounds the number of attempts, so a permanent failure (for example the
     * overlay permission being revoked) can never become an endless
     * add/remove loop. Callers must already have reported the loss through
     * [RumiOverlayLifecycle.onWindowLost] / [RumiOverlayLifecycle.onAttachFailed].
     */
    private fun scheduleOverlayRecovery() {
        if (lifecycle.stopping || lifecycle.attached) return
        handler.postDelayed({
            if (lifecycle.stopping || lifecycle.attached) return@postDelayed
            if (!Settings.canDrawOverlays(this)) {
                RumiPrefs.setEnabled(this, false)
                stopSelfGracefully()
                return@postDelayed
            }
            attachOverlay()
        }, RECOVERY_DELAY_MS)
    }

    /** Single entry point for "the window may be stale": verify and self-heal. */
    private fun ensureOverlayHealthy() {
        // Covers "never attached", "reference exists but the window was
        // detached by the system" and "window attached but the renderer died".
        if (lifecycle.attached && rootContainer?.isAttachedToWindow == true && rumiView?.rendererGone != true) return
        if (lifecycle.onWindowLost() != RumiOverlayLifecycle.Action.REBUILD) return
        if (!Settings.canDrawOverlays(this)) {
            RumiPrefs.setEnabled(this, false)
            stopSelfGracefully()
            return
        }
        attachOverlay()
    }

    private fun scheduleRandomBehavior() {
        randomBehaviorRunnable?.let { handler.removeCallbacks(it) }
        val r = object : Runnable {
            override fun run() {
                // Cheap periodic watchdog: after a process death, a service
                // restart, an app update or a permission change the window may
                // be missing while the service still believes it is running.
                // Re-attach it (bounded) or shut down cleanly if the permission
                // is gone — never leave a frozen or duplicated Rumi behind.
                if (isRunning) {
                    if (!Settings.canDrawOverlays(this@RumiFloatingService)) {
                        RumiPrefs.setEnabled(this@RumiFloatingService, false)
                        stopSelfGracefully()
                        return
                    }
                    ensureOverlayHealthy()
                    lifecycle.healthCheck()
                }
                syncRefocusStudyMode()
                val curState = behaviourController?.getCurrentDecision()?.state ?: RumiContextState.IDLE
                val quiet = RumiPreferences.isGlobalQuietMode(this@RumiFloatingService)
                val untouchedFor = android.os.SystemClock.uptimeMillis() - lastUserInteractionAtMs
                if (isRunning && !appInForeground && !hiddenForCurrentApp && !hiddenForCapture && toolkitController?.isOpen != true && !RumiPrefs.isHidden(this@RumiFloatingService) && !RumiPrefs.isSleeping(this@RumiFloatingService) && !RumiPrefs.isStudyMode(this@RumiFloatingService) && !quiet && curState == RumiContextState.IDLE && untouchedFor >= 90_000L) {
                    setTemporaryMood("yawn", 3600L)
                    if (RumiPrefs.isSpeechBubbles(this@RumiFloatingService) && Math.random() < 0.22) {
                        showBubble("Aaaah… getting a little bored over here 🥱", 3200L)
                    }
                }
                val intervalMs = if (RumiPreferences.isBatteryFriendlyMode(this@RumiFloatingService)) 42000L else 28000L
                handler.postDelayed(this, intervalMs)
            }
        }
        randomBehaviorRunnable = r
        handler.postDelayed(r, 28000L)
    }
}
