package com.awwsheeshh.sheeshsphone

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.provider.Settings
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.WindowManager
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.app.NotificationCompat
import kotlin.math.abs
import kotlin.math.roundToInt

class RumiFloatingService : Service() {

    private var windowManager: WindowManager? = null
    private var rootContainer: FrameLayout? = null
    private var rumiView: RumiOverlayView? = null
    private var bubbleText: TextView? = null
    private var bubbleContainer: LinearLayout? = null
    private var panelContainer: LinearLayout? = null
    private var overlayParams: WindowManager.LayoutParams? = null
    private var panelParams: WindowManager.LayoutParams? = null

    private val handler = Handler(Looper.getMainLooper())
    private var bubbleHideRunnable: Runnable? = null
    private var moodResetRunnable: Runnable? = null
    private var randomBehaviorRunnable: Runnable? = null

    companion object {
        const val CHANNEL_ID = "rumi_overlay_channel"
        const val NOTIFICATION_ID = 7071
        const val ACTION_START = "com.awwsheeshh.sheeshsphone.RUMI_START"
        const val ACTION_STOP = "com.awwsheeshh.sheeshsphone.RUMI_STOP"
        const val ACTION_TOGGLE_HIDE = "com.awwsheeshh.sheeshsphone.RUMI_TOGGLE_HIDE"
        const val ACTION_REFRESH = "com.awwsheeshh.sheeshsphone.RUMI_REFRESH"
        const val ACTION_RESET_POSITION = "com.awwsheeshh.sheeshsphone.RUMI_RESET_POS"
        const val ACTION_OPEN_PANEL = "com.awwsheeshh.sheeshsphone.RUMI_OPEN_PANEL"
        const val ACTION_SET_APP_FOREGROUND = "com.awwsheeshh.sheeshsphone.RUMI_APP_FOREGROUND"
        const val EXTRA_IN_FOREGROUND = "in_foreground"

        @Volatile
        var isRunning: Boolean = false
            private set

        @Volatile
        var appInForeground: Boolean = false
            private set

        @Volatile
        var stateListener: (() -> Unit)? = null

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
        when (intent?.action) {
            ACTION_STOP -> {
                RumiPrefs.setEnabled(this, false)
                stopSelfGracefully()
                return START_NOT_STICKY
            }
            ACTION_TOGGLE_HIDE -> {
                val nextHidden = !RumiPrefs.isHidden(this)
                RumiPrefs.setHidden(this, nextHidden)
                applyOverlayVisibility()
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
            ACTION_REFRESH -> {
                applyConfigFromPrefs()
                updateNotification()
                stateListener?.invoke()
                return START_STICKY
            }
            ACTION_SET_APP_FOREGROUND -> {
                appInForeground = intent.getBooleanExtra(EXTRA_IN_FOREGROUND, appInForeground)
                applyOverlayVisibility()
                updateNotification()
                stateListener?.invoke()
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
        if (rootContainer == null) {
            attachOverlay()
        } else {
            applyConfigFromPrefs()
        }
        scheduleRandomBehavior()
        updateNotification()
        stateListener?.invoke()
        return START_STICKY
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        repositionFromPrefs()
        if (panelContainer != null) {
            dismissInteractionPanel()
        }
    }

    override fun onDestroy() {
        isRunning = false
        handler.removeCallbacksAndMessages(null)
        removeOverlayViews()
        stateListener?.invoke()
        super.onDestroy()
    }

    private fun stopSelfGracefully() {
        isRunning = false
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

        val statusText = when {
            hidden -> "Rumi is tucked away. Tap Show to bring her back."
            appInForeground -> "Inside Sheesh's Phone · Rumi steps out when you leave the app"
            else -> "Drag to move · Tap Rumi for actions"
        }

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle("Rumi companion active")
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
        removeOverlayViews()
        val wm = windowManager ?: return

        val container = FrameLayout(this).apply {
            clipChildren = false
            clipToPadding = false
        }

        val sizePx = dp(RumiPrefs.getSizeDp(this))
        val pet = RumiOverlayView(this).apply {
            expression = if (RumiPrefs.isSleeping(this@RumiFloatingService)) "sleeping" else RumiPrefs.getMood(this@RumiFloatingService)
            startAnimation()
        }
        val petLp = FrameLayout.LayoutParams(sizePx, sizePx, Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL)
        container.addView(pet, petLp)

        val bubbleWrap = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            visibility = View.GONE
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#EE1D1A2B"))
                cornerRadius = dp(14).toFloat()
                setStroke(dp(1), Color.parseColor("#66C7B8F3"))
            }
            setPadding(dp(10), dp(6), dp(10), dp(6))
        }
        val bubbleTv = TextView(this).apply {
            setTextColor(Color.parseColor("#F5F2FF"))
            textSize = 11.5f
            maxWidth = dp(168)
        }
        bubbleWrap.addView(bubbleTv)
        val bubbleLp = FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.WRAP_CONTENT,
            FrameLayout.LayoutParams.WRAP_CONTENT,
            Gravity.TOP or Gravity.CENTER_HORIZONTAL
        )
        container.addView(bubbleWrap, bubbleLp)

        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }

        val (sw, sh) = screenMetrics()
        val winW = maxOf(sizePx, dp(168))
        val winH = sizePx + dp(46)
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

        rootContainer = container
        rumiView = pet
        bubbleContainer = bubbleWrap
        bubbleText = bubbleTv
        overlayParams = params

        bindDragAndTap(container)
        applyOverlayVisibility()
        applyOpacity()

        try {
            wm.addView(container, params)
        } catch (_: Exception) {
            stopSelfGracefully()
        }
    }

    private fun bindDragAndTap(view: View) {
        val touchSlop = ViewConfiguration.get(this).scaledTouchSlop
        var startRawX = 0f
        var startRawY = 0f
        var startX = 0
        var startY = 0
        var moved = false

        view.setOnTouchListener { _, event ->
            val params = overlayParams ?: return@setOnTouchListener false
            val wm = windowManager ?: return@setOnTouchListener false
            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    startRawX = event.rawX
                    startRawY = event.rawY
                    startX = params.x
                    startY = params.y
                    moved = false
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = (event.rawX - startRawX).roundToInt()
                    val dy = (event.rawY - startRawY).roundToInt()
                    if (!moved && (abs(dx) > touchSlop || abs(dy) > touchSlop)) {
                        moved = true
                        dismissInteractionPanel()
                    }
                    if (moved) {
                        val (sw, sh) = screenMetrics()
                        params.x = (startX + dx).coerceIn(0, maxOf(0, sw - params.width))
                        params.y = (startY + dy).coerceIn(dp(16), maxOf(dp(16), sh - params.height - dp(16)))
                        try { wm.updateViewLayout(view, params) } catch (_: Exception) {}
                    }
                    true
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    if (moved) {
                        val (sw, sh) = screenMetrics()
                        val maxX = maxOf(1, sw - params.width)
                        val maxY = maxOf(1, sh - params.height)
                        // Snap horizontally toward nearest screen edge for neatness
                        val snappedX = if (params.x + params.width / 2 < sw / 2) 0 else maxX
                        params.x = snappedX
                        try { wm.updateViewLayout(view, params) } catch (_: Exception) {}
                        RumiPrefs.setPositionFraction(this, params.x.toFloat() / maxX, params.y.toFloat() / maxY)
                    } else if (event.actionMasked == MotionEvent.ACTION_UP) {
                        if (RumiPrefs.isSleeping(this)) {
                            wakeRumi()
                        } else {
                            if (panelContainer != null) dismissInteractionPanel() else showInteractionPanel()
                        }
                    }
                    true
                }
                else -> false
            }
        }
    }

    private fun applyConfigFromPrefs() {
        val pet = rumiView ?: return
        val container = rootContainer ?: return
        val params = overlayParams ?: return
        val sizePx = dp(RumiPrefs.getSizeDp(this))
        (pet.layoutParams as? FrameLayout.LayoutParams)?.let {
            it.width = sizePx
            it.height = sizePx
            pet.layoutParams = it
        }
        params.width = maxOf(sizePx, dp(168))
        params.height = sizePx + dp(46)
        repositionFromPrefs()
        applyOpacity()
        applyOverlayVisibility()
        pet.expression = if (RumiPrefs.isSleeping(this)) "sleeping" else RumiPrefs.getMood(this)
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
    }

    private fun applyOpacity() {
        rootContainer?.alpha = RumiPrefs.getOpacity(this)
    }

    private fun applyOverlayVisibility() {
        val hidden = RumiPrefs.isHidden(this) || appInForeground
        rootContainer?.visibility = if (hidden) View.GONE else View.VISIBLE
        if (hidden) {
            rumiView?.stopAnimation()
            dismissInteractionPanel()
        } else {
            rumiView?.expression = if (RumiPrefs.isSleeping(this)) "sleeping" else RumiPrefs.getMood(this)
            rumiView?.startAnimation()
        }
    }

    private fun showBubble(text: String, durationMs: Long = 3400L) {
        if (!RumiPrefs.isSpeechBubbles(this) || RumiPrefs.isHidden(this)) return
        val wrap = bubbleContainer ?: return
        val tv = bubbleText ?: return
        tv.text = text
        wrap.visibility = View.VISIBLE
        bubbleHideRunnable?.let { handler.removeCallbacks(it) }
        val r = Runnable { wrap.visibility = View.GONE }
        bubbleHideRunnable = r
        handler.postDelayed(r, durationMs)
    }

    private fun setTemporaryMood(mood: String, durationMs: Long = 3500L) {
        RumiPrefs.setMood(this, mood)
        rumiView?.expression = mood
        moodResetRunnable?.let { handler.removeCallbacks(it) }
        val r = Runnable {
            if (!RumiPrefs.isSleeping(this)) {
                RumiPrefs.setMood(this, "idle")
                rumiView?.expression = "idle"
            }
        }
        moodResetRunnable = r
        handler.postDelayed(r, durationMs)
    }

    private fun wakeRumi() {
        RumiPrefs.setSleeping(this, false)
        setTemporaryMood("happy", 3000L)
        showBubble("Mrrp~ I'm awake!")
        stateListener?.invoke()
    }

    private fun showInteractionPanel() {
        dismissInteractionPanel()
        val wm = windowManager ?: return
        val baseParams = overlayParams ?: return

        val panel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#F5171422"))
                cornerRadius = dp(18).toFloat()
                setStroke(dp(1), Color.parseColor("#55C7B8F3"))
            }
            setPadding(dp(12), dp(10), dp(12), dp(10))
        }

        val header = TextView(this).apply {
            text = "Rumi"
            setTextColor(Color.parseColor("#FFDCE2"))
            textSize = 13.5f
            paint.isFakeBoldText = true
            setPadding(dp(4), 0, dp(4), dp(6))
        }
        panel.addView(header)

        fun addActionRow(items: List<Pair<String, () -> Unit>>) {
            val row = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
            }
            items.forEachIndexed { idx, (label, onClick) ->
                val btn = Button(this).apply {
                    text = label
                    isAllCaps = false
                    textSize = 11.5f
                    setTextColor(Color.parseColor("#F3F0FF"))
                    background = GradientDrawable().apply {
                        setColor(Color.parseColor("#2A2540"))
                        cornerRadius = dp(10).toFloat()
                    }
                    setPadding(dp(8), dp(4), dp(8), dp(4))
                    minimumHeight = dp(34)
                    minHeight = dp(34)
                    setOnClickListener {
                        dismissInteractionPanel()
                        onClick()
                    }
                }
                val lp = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
                    if (idx > 0) marginStart = dp(6)
                }
                row.addView(btn, lp)
            }
            val rowLp = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = dp(6)
            }
            panel.addView(row, rowLp)
        }

        addActionRow(listOf(
            "Pet" to { setTemporaryMood("love"); showBubble("Purr~ ♡") },
            "Play" to { setTemporaryMood("mischievous"); showBubble("Catch me if you can!") },
            "Hug" to { setTemporaryMood("love"); showBubble("Warmest hug!") }
        ))
        addActionRow(listOf(
            "Feed" to { setTemporaryMood("eating"); showBubble("Nom nom~ strawberry!") },
            "Talk" to { setTemporaryMood("happy"); showBubble(IDLE_LINES.random()) },
            (if (RumiPrefs.isSleeping(this)) "Wake" else "Sleep") to {
                if (RumiPrefs.isSleeping(this)) wakeRumi()
                else {
                    RumiPrefs.setSleeping(this, true)
                    rumiView?.expression = "sleeping"
                    showBubble("Zzz… goodnight")
                    stateListener?.invoke()
                }
            }
        ))
        addActionRow(listOf(
            "Hide" to {
                RumiPrefs.setHidden(this, true)
                applyOverlayVisibility()
                updateNotification()
                stateListener?.invoke()
            },
            "Open App" to {
                val launch = Intent(this, MainActivity::class.java).apply {
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
                }
                startActivity(launch)
            },
            "Stop" to {
                RumiPrefs.setEnabled(this, false)
                stopSelfGracefully()
            }
        ))

        val panelW = dp(224)
        val panelH = dp(176)
        val (sw, sh) = screenMetrics()
        val px = (baseParams.x + (baseParams.width - panelW) / 2).coerceIn(dp(12), maxOf(dp(12), sw - panelW - dp(12)))
        val aboveY = baseParams.y - panelH - dp(8)
        val py = if (aboveY >= dp(28)) aboveY else (baseParams.y + baseParams.height + dp(8)).coerceAtMost(maxOf(dp(28), sh - panelH - dp(24)))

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

        panelContainer = panel
        panelParams = pParams
        try { wm.addView(panel, pParams) } catch (_: Exception) {}
    }

    private fun dismissInteractionPanel() {
        val panel = panelContainer ?: return
        panelContainer = null
        panelParams = null
        try { windowManager?.removeViewImmediate(panel) } catch (_: Exception) {}
    }

    private fun removeOverlayViews() {
        dismissInteractionPanel()
        rumiView?.stopAnimation()
        val container = rootContainer ?: return
        rootContainer = null
        rumiView = null
        bubbleContainer = null
        bubbleText = null
        overlayParams = null
        try { windowManager?.removeViewImmediate(container) } catch (_: Exception) {}
    }

    private fun scheduleRandomBehavior() {
        randomBehaviorRunnable?.let { handler.removeCallbacks(it) }
        val r = object : Runnable {
            override fun run() {
                if (isRunning && !appInForeground && !RumiPrefs.isHidden(this@RumiFloatingService) && !RumiPrefs.isSleeping(this@RumiFloatingService)) {
                    val moods = listOf("happy", "idle", "mischievous", "sleepy", "love")
                    setTemporaryMood(moods.random(), 2800L)
                    if (RumiPrefs.isSpeechBubbles(this@RumiFloatingService) && Math.random() < 0.65) {
                        showBubble(IDLE_LINES.random(), 3200L)
                    }
                }
                handler.postDelayed(this, 26000L)
            }
        }
        randomBehaviorRunnable = r
        handler.postDelayed(r, 26000L)
    }
}
