package com.awwsheeshh.sheeshsphone.rumi2

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.RectF
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.provider.Settings
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.app.NotificationCompat
import com.awwsheeshh.sheeshsphone.MainActivity
import kotlin.math.abs
import kotlin.math.sin

/**
 * Independent floating interactive companion bubble for Rumi 2.0.
 *
 * Key architectural fix over Rumi 1.0:
 * - Never uses `FLAG_NOT_TOUCHABLE` on the bubble or speech card window.
 * - Keeps the animated orb AND the interactive message/button card inside a single
 *   `FLAG_NOT_FOCUSABLE | FLAG_LAYOUT_NO_LIMITS` WindowManager container so every button
 *   (`Open Rumi 2.0`, `Done`, `Snooze 15m`, `Dismiss`) receives real touch events.
 */
class Rumi2BubbleService : Service() {
    companion object {
        const val ACTION_START = "com.awwsheeshh.sheeshsphone.RUMI2_BUBBLE_START"
        const val ACTION_STOP = "com.awwsheeshh.sheeshsphone.RUMI2_BUBBLE_STOP"
        const val ACTION_UPDATE = "com.awwsheeshh.sheeshsphone.RUMI2_BUBBLE_UPDATE"
        const val ACTION_NUDGE = "com.awwsheeshh.sheeshsphone.RUMI2_BUBBLE_NUDGE"
        const val EXTRA_MOOD = "mood"
        const val EXTRA_MESSAGE = "message"
        const val EXTRA_KIND = "kind"
        const val EXTRA_ALARM_ID = "alarm_id"

        private const val CHANNEL_ID = "rumi2_bubble_service"
        private const val NOTIF_ID = 20420

        @Volatile var isRunning: Boolean = false
            private set

        fun start(context: Context, mood: String = "idle", message: String = "") {
            if (!Settings.canDrawOverlays(context)) return
            val intent = Intent(context.applicationContext, Rumi2BubbleService::class.java).apply {
                action = ACTION_START
                putExtra(EXTRA_MOOD, mood)
                putExtra(EXTRA_MESSAGE, message)
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.applicationContext.startForegroundService(intent)
            } else {
                context.applicationContext.startService(intent)
            }
        }

        fun stop(context: Context) {
            context.applicationContext.stopService(Intent(context.applicationContext, Rumi2BubbleService::class.java))
        }

        fun postNudgeIfRunning(context: Context, message: String, kind: String = "nudge", alarmId: String = "") {
            if (!isRunning) return
            val intent = Intent(context.applicationContext, Rumi2BubbleService::class.java).apply {
                action = ACTION_NUDGE
                putExtra(EXTRA_MESSAGE, message)
                putExtra(EXTRA_KIND, kind)
                putExtra(EXTRA_ALARM_ID, alarmId)
            }
            runCatching { context.applicationContext.startService(intent) }
        }
    }

    private var wm: WindowManager? = null
    private var rootLayout: LinearLayout? = null
    private var orbView: Rumi2OrbView? = null
    private var cardLayout: LinearLayout? = null
    private var messageText: TextView? = null
    private var layoutParams: WindowManager.LayoutParams? = null
    private val mainHandler = Handler(Looper.getMainLooper())
    private var currentMood: String = "idle"
    private var currentAlarmId: String = ""
    private var cardVisible: Boolean = false

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        isRunning = true
        ensureChannel()
        startForeground(NOTIF_ID, buildNotification())
        attachOverlay()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                stopSelf()
                return START_NOT_STICKY
            }
            ACTION_UPDATE, ACTION_START -> {
                val mood = intent.getStringExtra(EXTRA_MOOD)
                val msg = intent.getStringExtra(EXTRA_MESSAGE)
                if (!mood.isNullOrBlank()) setMood(mood)
                if (!msg.isNullOrBlank()) showCard(msg, "")
            }
            ACTION_NUDGE -> {
                val msg = intent.getStringExtra(EXTRA_MESSAGE) ?: ""
                val alarmId = intent.getStringExtra(EXTRA_ALARM_ID) ?: ""
                setMood("reminding")
                if (msg.isNotBlank()) showCard(msg, alarmId)
            }
        }
        return START_STICKY
    }

    override fun onDestroy() {
        isRunning = false
        detachOverlay()
        super.onDestroy()
    }

    private fun ensureChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
        if (nm.getNotificationChannel(CHANNEL_ID) == null) {
            nm.createNotificationChannel(
                NotificationChannel(CHANNEL_ID, "Rumi 2.0 Companion Bubble", NotificationManager.IMPORTANCE_LOW)
            )
        }
    }

    private fun buildNotification(): Notification {
        val openPi = PendingIntent.getActivity(
            this, 0,
            Intent(this, MainActivity::class.java).putExtra("open_rumi2", true),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val stopPi = PendingIntent.getService(
            this, 1,
            Intent(this, Rumi2BubbleService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle("Rumi 2.0 is active")
            .setContentText("Tap to open your local AI companion")
            .setContentIntent(openPi)
            .addAction(0, "Stop", stopPi)
            .setOngoing(true)
            .build()
    }

    private fun attachOverlay() {
        if (!Settings.canDrawOverlays(this)) return
        wm = getSystemService(Context.WINDOW_SERVICE) as? WindowManager ?: return
        val density = resources.displayMetrics.density
        val dp = { v: Int -> (v * density).toInt() }

        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }

        val prefs = getSharedPreferences("rumi2_bubble_prefs", Context.MODE_PRIVATE)
        val lp = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            type,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            x = prefs.getInt("x", dp(24))
            y = prefs.getInt("y", dp(180))
        }
        layoutParams = lp

        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.START
        }

        val orb = Rumi2OrbView(this).apply {
            layoutParams = LinearLayout.LayoutParams(dp(64), dp(64))
        }
        orbView = orb

        val card = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            visibility = View.GONE
            setPadding(dp(12), dp(10), dp(12), dp(10))
            background = GradientDrawable().apply {
                setColor(0xF2121826.toInt())
                cornerRadius = dp(16).toFloat()
                setStroke(dp(1), 0xFF38BDF8.toInt())
            }
            layoutParams = LinearLayout.LayoutParams(dp(240), LinearLayout.LayoutParams.WRAP_CONTENT).apply {
                topMargin = dp(8)
            }
        }

        val msgView = TextView(this).apply {
            text = "Hey! Ready when you are."
            textSize = 13f
            setTextColor(0xFFF1F5F9.toInt())
        }
        messageText = msgView
        card.addView(msgView)

        val btnRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = dp(8) }
        }

        fun makeBtn(label: String, bgColor: Int, onTap: () -> Unit): Button = Button(this).apply {
            text = label
            textSize = 11f
            isAllCaps = false
            isClickable = true
            isFocusable = false
            setTextColor(0xFFFFFFFF.toInt())
            background = GradientDrawable().apply {
                setColor(bgColor)
                cornerRadius = dp(10).toFloat()
            }
            setPadding(dp(8), dp(4), dp(8), dp(4))
            layoutParams = LinearLayout.LayoutParams(0, dp(34), 1f).apply {
                marginEnd = dp(4)
            }
            setOnClickListener { onTap() }
        }

        val openBtn = makeBtn("Open", 0xFF0284C7.toInt()) {
            val openIntent = Intent(this, MainActivity::class.java).apply {
                putExtra("open_rumi2", true)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            }
            startActivity(openIntent)
            hideCard()
        }
        val snoozeBtn = makeBtn("Snooze", 0xFF475569.toInt()) {
            if (currentAlarmId.isNotBlank()) {
                Rumi2AlarmManager.snooze(this, currentAlarmId, 15)
            }
            hideCard()
        }
        val dismissBtn = makeBtn("Done", 0xFF0F766E.toInt()) {
            setMood("happy")
            hideCard()
        }
        btnRow.addView(openBtn)
        btnRow.addView(snoozeBtn)
        btnRow.addView(dismissBtn)
        card.addView(btnRow)
        cardLayout = card

        // Drag + tap handling on the orb only, so card buttons never compete with drag
        val slop = ViewConfiguration.get(this).scaledTouchSlop
        var downX = 0f
        var downY = 0f
        var startX = 0
        var startY = 0
        var dragging = false
        orb.setOnTouchListener { _, ev ->
            when (ev.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    downX = ev.rawX
                    downY = ev.rawY
                    startX = lp.x
                    startY = lp.y
                    dragging = false
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = ev.rawX - downX
                    val dy = ev.rawY - downY
                    if (!dragging && (abs(dx) > slop || abs(dy) > slop)) dragging = true
                    if (dragging) {
                        val maxX = (resources.displayMetrics.widthPixels - dp(64)).coerceAtLeast(0)
                        val maxY = (resources.displayMetrics.heightPixels - dp(64)).coerceAtLeast(0)
                        lp.x = (startX + dx.toInt()).coerceIn(0, maxX)
                        lp.y = (startY + dy.toInt()).coerceIn(0, maxY)
                        runCatching { wm?.updateViewLayout(container, lp) }
                    }
                    true
                }
                MotionEvent.ACTION_UP -> {
                    if (dragging) {
                        prefs.edit().putInt("x", lp.x).putInt("y", lp.y).apply()
                    } else {
                        toggleCard()
                    }
                    true
                }
                else -> false
            }
        }

        container.addView(orb)
        container.addView(card)
        rootLayout = container
        runCatching { wm?.addView(container, lp) }
    }

    private fun detachOverlay() {
        val root = rootLayout ?: return
        runCatching { wm?.removeView(root) }
        rootLayout = null
        orbView = null
        cardLayout = null
    }

    private fun setMood(mood: String) {
        currentMood = mood
        mainHandler.post { orbView?.setMood(mood) }
    }

    private fun showCard(message: String, alarmId: String) {
        currentAlarmId = alarmId
        cardVisible = true
        mainHandler.post {
            messageText?.text = message
            cardLayout?.visibility = View.VISIBLE
        }
    }

    private fun hideCard() {
        cardVisible = false
        mainHandler.post { cardLayout?.visibility = View.GONE }
    }

    private fun toggleCard() {
        if (cardVisible) {
            hideCard()
        } else {
            val msg = messageText?.text?.toString()?.takeIf { it.isNotBlank() }
                ?: "Rumi 2.0 is ready. Tap Open to chat or check your tasks."
            showCard(msg, currentAlarmId)
        }
    }
}

/** Animated expressive orb for Rumi 2.0. */
class Rumi2OrbView(context: Context) : View(context) {
    private val bgPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val ringPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = 5f
    }
    private val eyePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE }
    private var mood: String = "idle"
    private var phase: Float = 0f
    private val tick = object : Runnable {
        override fun run() {
            phase += 0.12f
            invalidate()
            postDelayed(this, 45L)
        }
    }

    init {
        post(tick)
    }

    override fun onDetachedFromWindow() {
        removeCallbacks(tick)
        super.onDetachedFromWindow()
    }

    fun setMood(nextMood: String) {
        mood = nextMood
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val cx = width / 2f
        val cy = height / 2f + (sin(phase.toDouble()) * 3.0).toFloat()
        val r = (minOf(width, height) * 0.40f)

        bgPaint.color = when (mood) {
            "happy", "proud" -> 0xFF0F766E.toInt()
            "thinking" -> 0xFF4338CA.toInt()
            "reminding" -> 0xFFB45309.toInt()
            "studying" -> 0xFF0369A1.toInt()
            "sleeping" -> 0xFF334155.toInt()
            else -> 0xFF0F172A.toInt()
        }
        ringPaint.color = when (mood) {
            "reminding" -> 0xFFFBBF24.toInt()
            "happy", "proud" -> 0xFF34D399.toInt()
            else -> 0xFF38BDF8.toInt()
        }

        canvas.drawCircle(cx, cy, r, bgPaint)
        canvas.drawCircle(cx, cy, r, ringPaint)

        // Blink every ~4s
        val blinking = (phase % 10f) > 9.6f || mood == "sleeping"
        val eyeOffsetX = r * 0.34f
        val eyeY = cy - r * 0.08f
        if (blinking) {
            eyePaint.strokeWidth = 4f
            canvas.drawLine(cx - eyeOffsetX - 6f, eyeY, cx - eyeOffsetX + 6f, eyeY, eyePaint)
            canvas.drawLine(cx + eyeOffsetX - 6f, eyeY, cx + eyeOffsetX + 6f, eyeY, eyePaint)
        } else {
            canvas.drawCircle(cx - eyeOffsetX, eyeY, 5.5f, eyePaint)
            canvas.drawCircle(cx + eyeOffsetX, eyeY, 5.5f, eyePaint)
        }

        // Smile / mouth
        val mouthPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.WHITE
            style = Paint.Style.STROKE
            strokeWidth = 4f
            strokeCap = Paint.Cap.ROUND
        }
        val mouthRect = RectF(cx - r * 0.25f, cy + r * 0.05f, cx + r * 0.25f, cy + r * 0.36f)
        if (mood == "thinking") {
            canvas.drawLine(cx - 8f, cy + r * 0.24f, cx + 8f, cy + r * 0.24f, mouthPaint)
        } else {
            canvas.drawArc(mouthRect, 15f, 150f, false, mouthPaint)
        }
    }
}
