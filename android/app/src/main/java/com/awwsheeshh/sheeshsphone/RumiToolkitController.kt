package com.awwsheeshh.sheeshsphone

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.LayerDrawable
import android.graphics.drawable.StateListDrawable
import android.media.AudioManager
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.ImageReader
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.text.InputType
import android.util.TypedValue
import android.view.Gravity
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.WindowInsets
import android.view.WindowManager
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import kotlin.math.roundToInt

/**
 * Controls the mascot-themed six-action Orbi panel inside RumiFloatingService's WindowManager container.
 * Handles the fixed 3 × 2 panel, smooth transitions, quick app routing,
 * MediaProjection screenshot capture + preview, permission guidance cards, and unit repositioning.
 */
class RumiToolkitController(
    private val context: Context,
    private val windowManager: WindowManager,
    private val animController: RumiToolkitAnimationController,
    private val rumiAnimController: () -> RumiAnimationController?,
    private val getRootContainer: () -> FrameLayout?,
    private val getRumiAnchorWrap: () -> View?,
    private val getOverlayParams: () -> WindowManager.LayoutParams?,
    private val onShowBubble: (String, Long) -> Unit,
    private val onRequestScreenshotConsent: () -> Unit,
    private val onRequestDeviceAdminConsent: () -> Unit,
    private val onQuickNoteSaved: () -> Unit,
    private val onRestoreCompactOverlay: (finalRumiCenterX: Float?, finalRumiCenterY: Float?, anchorWasDragged: Boolean) -> Unit,
    private val onSetOverlayHiddenForCapture: (hidden: Boolean) -> Unit,
    private val onPromoteForegroundForProjection: (mediaProjectionActive: Boolean) -> Unit
) {

    enum class Mode {
        CLOSED,
        MAIN,
        MEDIA_SUBMENU,
        VOLUME_SUBMENU,
        QUICK_NOTE,
        INFO_CARD
    }

    private data class PanelItem(
        val id: String,
        val label: String,
        val iconKey: String,
        val accentColor: Int,
        val active: Boolean = false,
        val disabledLook: Boolean = false,
        val onSelect: () -> Unit
    )

    private val handler = Handler(Looper.getMainLooper())
        private var toolkitLayer: FrameLayout? = null
    private var toolkitPanel: View? = null
    private var backdropView: View? = null
    private var nowPlayingPill: TextView? = null
    private var editorCard: LinearLayout? = null
    private var infoCard: LinearLayout? = null
    private var screenshotPreviewCard: LinearLayout? = null
    private var previewDismissRunnable: Runnable? = null

    private val bubbleViews = mutableListOf<View>()
    private var currentPlacements: List<RumiBubblePlacement> = emptyList()
    private var currentMode: Mode = Mode.CLOSED
    private var isExpandedWindow: Boolean = false
    private var anchorDraggedDuringOpen: Boolean = false

    private var hubCenterX: Float = 0f
    private var hubCenterY: Float = 0f
    private var preOpenRumiCenterX: Float = 0f
    private var preOpenRumiCenterY: Float = 0f
    private var rootScreenLeft: Int = 0
    private var rootScreenTop: Int = 0
    private var imeBottomInsetPx: Int = 0

    // Active MediaProjection capture guard
    private var activeProjection: MediaProjection? = null
    private var activeVirtualDisplay: VirtualDisplay? = null
    private var activeImageReader: ImageReader? = null

    val isOpen: Boolean
        get() = currentMode != Mode.CLOSED

    fun start() {
        // The old torch/media radial toolkit has been replaced by the six-action Orbi panel.
    }

    fun stop() {
        previewDismissRunnable?.let { handler.removeCallbacks(it) }
        releaseProjectionResources()
        forceCloseImmediate()
    }

    fun onConfigurationChanged() {
        if (!isOpen) return
        handler.post {
            if (isOpen) {
                when (currentMode) {
                    Mode.MAIN -> renderInteractionPanel(animateOpen = false)
                    Mode.MEDIA_SUBMENU, Mode.VOLUME_SUBMENU -> renderInteractionPanel(animateOpen = false)
                    Mode.QUICK_NOTE -> repositionOverlayCard(editorCard)
                    Mode.INFO_CARD -> repositionOverlayCard(infoCard)
                    Mode.CLOSED -> {}
                }
            }
        }
    }

    /** Capture a still screenshot through the explicitly enabled AccessibilityService. */
    fun requestScreenshotCapture() {
        // The native overlay is restored after capture, then the active Orbi plays its own camera reaction.
        // Hide the companion overlay before taking the still so the Orbi is not captured over the user's screen.
        onSetOverlayHiddenForCapture(true)
        handler.postDelayed({
            val started = RumiTypingAccessibilityService.requestScreenshot(context) { bitmap ->
                if (bitmap == null) {
                    onSetOverlayHiddenForCapture(false)
                    rumiAnimController()?.clearToolkitOverride()
                    onShowBubble("I couldn't capture the screen. Check Android's Screenshot accessibility permission.", 3600L)
                } else {
                    val uri = RumiToolkitActions.ScreenshotSaver.saveBitmap(context, bitmap)
                    if (uri != null) {
                        finishCaptureCleanup(uri, bitmap)
                    } else {
                        bitmap.recycle()
                        onSetOverlayHiddenForCapture(false)
                        rumiAnimController()?.clearToolkitOverride()
                        onShowBubble("I couldn't save that screenshot.", 2600L)
                    }
                }
            }
            if (!started) {
                onSetOverlayHiddenForCapture(false)
                rumiAnimController()?.clearToolkitOverride()
                onShowBubble("Enable Rumi's Screenshot access in Android Accessibility settings first.", 4200L)
                try {
                    context.startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                } catch (_: Exception) {}
            }
        }, 450L)
    }

    fun openMainToolkit() {
        if (isOpen || animController.isOpeningOrClosing) return
        val root = getRootContainer() ?: return
        val rumiWrap = getRumiAnchorWrap() ?: return
        val baseParams = getOverlayParams() ?: return

        // Capture Rumi's exact screen center BEFORE expanding window
        val rumiLoc = IntArray(2)
        rumiWrap.getLocationOnScreen(rumiLoc)
        val rumiHalfW = rumiWrap.width * 0.5f
        val rumiHalfH = rumiWrap.height * 0.5f
        preOpenRumiCenterX = if (rumiLoc[0] != 0 || rumiWrap.width > 0) rumiLoc[0] + rumiHalfW else baseParams.x + baseParams.width * 0.5f
        preOpenRumiCenterY = if (rumiLoc[1] != 0 || rumiWrap.height > 0) rumiLoc[1] + rumiHalfH else baseParams.y + baseParams.height * 0.5f
        anchorDraggedDuringOpen = false

        // Phase 5: Opening personality reaction
        rumiAnimController()?.setToolkitOverride(
            expression = "surprised",
            prop = "none",
            pose = "float",
            bubble = null
        )
        handler.postDelayed({
            if (currentMode == Mode.MAIN) {
                rumiAnimController()?.setToolkitOverride("happy", "none", "cheer")
            }
        }, 260L)

        expandRootWindowToFullscreen(root, baseParams, needsIme = false) {
            currentMode = Mode.MAIN
            renderInteractionPanel(animateOpen = true)
        }
    }

    fun closeToolkit(animated: Boolean = true) {
        if (!isOpen && !isExpandedWindow) return
        hideIme()
        removeSubCards()
        nowPlayingPill?.let { toolkitLayer?.removeView(it) }
        nowPlayingPill = null

        val finalizeClose = {
            clearBubblesOnly()
            detachToolkitLayer()
            currentMode = Mode.CLOSED
            rumiAnimController()?.clearToolkitOverride()
            val finalX = if (anchorDraggedDuringOpen) hubCenterX + rootScreenLeft else null
            val finalY = if (anchorDraggedDuringOpen) hubCenterY + rootScreenTop else null
            isExpandedWindow = false
            onRestoreCompactOverlay(finalX, finalY, anchorDraggedDuringOpen)
        }

        val panel = toolkitPanel
        if (animated && panel != null) {
            currentMode = Mode.CLOSED
            panel.animate().alpha(0f).scaleX(0.94f).scaleY(0.94f)
                .setDuration(155L).withEndAction { finalizeClose() }.start()
        } else {
            finalizeClose()
        }
    }

    fun forceCloseImmediate() {
        hideIme()
        removeSubCards()
        clearBubblesOnly()
        detachToolkitLayer()
        currentMode = Mode.CLOSED
        isExpandedWindow = false
        rumiAnimController()?.clearToolkitOverride()
    }

    fun handleBackKey(): Boolean {
        if (!isOpen) return false
        return when (currentMode) {
            Mode.INFO_CARD -> {
                removeSubCards()
                currentMode = Mode.MAIN
                renderInteractionPanel(animateOpen = false)
                true
            }
            Mode.QUICK_NOTE -> {
                hideIme()
                removeSubCards()
                updateWindowSoftInput(needsIme = false)
                currentMode = Mode.MAIN
                rumiAnimController()?.setToolkitOverride("happy", "none", "float")
                renderInteractionPanel(animateOpen = false)
                true
            }
            Mode.MEDIA_SUBMENU, Mode.VOLUME_SUBMENU -> {
                currentMode = Mode.MAIN
                rumiAnimController()?.setToolkitOverride("happy", "none", "float")
                renderInteractionPanel(animateOpen = true)
                true
            }
            Mode.MAIN -> {
                closeToolkit(animated = true)
                true
            }
            Mode.CLOSED -> false
        }
    }

    /**
     * Moves the selected Orbi and its rectangular action panel together when dragged while open.
     */
    fun onRumiDraggedToScreenCenter(screenCenterX: Float, screenCenterY: Float) {
        if (!isOpen || !isExpandedWindow) return
        anchorDraggedDuringOpen = true
        val bounds = computeSafeBounds()
        val rumiWrap = getRumiAnchorWrap() ?: return
        val rumiHalf = maxOf(rumiWrap.width, rumiWrap.height) * 0.5f
        val localX = (screenCenterX - rootScreenLeft).coerceIn(bounds.left + rumiHalf, maxOf(bounds.left + rumiHalf, bounds.right - rumiHalf))
        val localY = (screenCenterY - rootScreenTop).coerceIn(bounds.top + rumiHalf, maxOf(bounds.top + rumiHalf, bounds.bottom - rumiHalf))
        hubCenterX = localX
        hubCenterY = localY
        positionRumiWrapAt(hubCenterX, hubCenterY)

        if (currentMode == Mode.MAIN) renderInteractionPanel(animateOpen = false)
    }

    // ---- Screenshot Consent & MediaProjection Capture ----------------------
    fun handleScreenshotConsentResult(resultCode: Int, data: Intent?) {
        if (resultCode != Activity.RESULT_OK || data == null) {
            onSetOverlayHiddenForCapture(false)
            rumiAnimController()?.clearToolkitOverride()
            onShowBubble("Screenshot cancelled — no capture taken.", 2200L)
            return
        }

        // Temporarily tuck Rumi & overlay while consent dialog finishes dismissing
        onSetOverlayHiddenForCapture(true)
        onPromoteForegroundForProjection(true)

        handler.postDelayed({
            performMediaProjectionCapture(resultCode, data)
        }, 320L)
    }

    private fun performMediaProjectionCapture(resultCode: Int, data: Intent) {
        val mpm = context.getSystemService(Context.MEDIA_PROJECTION_SERVICE) as? MediaProjectionManager
        val projection = try {
            mpm?.getMediaProjection(resultCode, data)
        } catch (_: Exception) {
            null
        }
        if (projection == null) {
            finishCaptureCleanup(null)
            return
        }
        activeProjection = projection

        val dm = context.resources.displayMetrics
        val width = dm.widthPixels.coerceAtLeast(1)
        val height = dm.heightPixels.coerceAtLeast(1)
        val density = dm.densityDpi

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            try {
                projection.registerCallback(object : MediaProjection.Callback() {
                    override fun onStop() {
                        releaseProjectionResources()
                    }
                }, handler)
            } catch (_: Exception) {}
        }

        val reader = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 2)
        activeImageReader = reader
        var captured = false

        reader.setOnImageAvailableListener({ r ->
            if (captured) return@setOnImageAvailableListener
            val image = try { r.acquireLatestImage() } catch (_: Exception) { null } ?: return@setOnImageAvailableListener
            captured = true
            try {
                val plane = image.planes[0]
                val buffer = plane.buffer
                val pixelStride = plane.pixelStride
                val rowStride = plane.rowStride
                val rowPadding = rowStride - pixelStride * width
                val fullBmp = Bitmap.createBitmap(
                    width + rowPadding / pixelStride,
                    height,
                    Bitmap.Config.ARGB_8888
                )
                fullBmp.copyPixelsFromBuffer(buffer)
                val cropped = Bitmap.createBitmap(fullBmp, 0, 0, width, height)
                if (cropped !== fullBmp) fullBmp.recycle()
                val savedUri = RumiToolkitActions.ScreenshotSaver.saveBitmap(context, cropped)
                handler.post {
                    finishCaptureCleanup(savedUri, cropped)
                }
            } catch (_: Exception) {
                handler.post { finishCaptureCleanup(null, null) }
            } finally {
                try { image.close() } catch (_: Exception) {}
            }
        }, handler)

        try {
            activeVirtualDisplay = projection.createVirtualDisplay(
                "RumiScreenshot",
                width,
                height,
                density,
                DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
                reader.surface,
                null,
                handler
            )
        } catch (_: Exception) {
            finishCaptureCleanup(null)
            return
        }

        // Safety timeout in case no frame arrives
        handler.postDelayed({
            if (!captured) {
                captured = true
                finishCaptureCleanup(null)
            }
        }, 1800L)
    }

    private fun finishCaptureCleanup(savedUri: Uri?, previewBitmap: Bitmap? = null) {
        releaseProjectionResources()
        onPromoteForegroundForProjection(false)
        onSetOverlayHiddenForCapture(false)

        if (savedUri != null) {
            try {
                context.startService(Intent(context, RumiFloatingService::class.java).apply {
                    action = RumiFloatingService.ACTION_HOME_ACTION
                    putExtra(RumiFloatingService.EXTRA_HOME_ACTION, "screenshot")
                })
            } catch (_: Exception) {
                onShowBubble("Snap! Saved screenshot ♪", 2200L)
            }
            showScreenshotPreviewCard(savedUri, previewBitmap)
        } else {
            previewBitmap?.recycle()
            rumiAnimController()?.clearToolkitOverride()
            onShowBubble("Could not capture screen right now.", 2400L)
        }
    }

    private fun releaseProjectionResources() {
        try { activeVirtualDisplay?.release() } catch (_: Exception) {}
        activeVirtualDisplay = null
        try { activeImageReader?.setOnImageAvailableListener(null, null); activeImageReader?.close() } catch (_: Exception) {}
        activeImageReader = null
        try { activeProjection?.stop() } catch (_: Exception) {}
        activeProjection = null
    }

    // ---- Fullscreen Single-Window Expansion --------------------------------
    private fun expandRootWindowToFullscreen(
        root: FrameLayout,
        baseParams: WindowManager.LayoutParams,
        needsIme: Boolean,
        onReady: () -> Unit
    ) {
        ensureToolkitLayer(root)
        val dm = context.resources.displayMetrics
        baseParams.x = 0
        baseParams.y = 0
        baseParams.width = dm.widthPixels
        baseParams.height = dm.heightPixels
        baseParams.flags = WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
        baseParams.softInputMode = if (needsIme) {
            WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE or WindowManager.LayoutParams.SOFT_INPUT_STATE_VISIBLE
        } else {
            WindowManager.LayoutParams.SOFT_INPUT_ADJUST_NOTHING
        }
        isExpandedWindow = true

        root.setOnApplyWindowInsetsListener { v, insets ->
            imeBottomInsetPx = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                insets.getInsets(WindowInsets.Type.ime()).bottom
            } else {
                @Suppress("DEPRECATION")
                insets.systemWindowInsetBottom
            }
            if (currentMode == Mode.QUICK_NOTE) {
                repositionOverlayCard(editorCard)
            }
            v.onApplyWindowInsets(insets)
        }

        try {
            windowManager.updateViewLayout(root, baseParams)
        } catch (_: Exception) {}

        root.post {
            val rootLoc = IntArray(2)
            root.getLocationOnScreen(rootLoc)
            rootScreenLeft = rootLoc[0]
            rootScreenTop = rootLoc[1]
            hubCenterX = preOpenRumiCenterX - rootScreenLeft
            hubCenterY = preOpenRumiCenterY - rootScreenTop
            positionRumiWrapAt(hubCenterX, hubCenterY)
            root.requestFocus()
            onReady()
        }
    }

    private fun updateWindowSoftInput(needsIme: Boolean) {
        val root = getRootContainer() ?: return
        val params = getOverlayParams() ?: return
        params.softInputMode = if (needsIme) {
            WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE or WindowManager.LayoutParams.SOFT_INPUT_STATE_VISIBLE
        } else {
            WindowManager.LayoutParams.SOFT_INPUT_ADJUST_NOTHING
        }
        try { windowManager.updateViewLayout(root, params) } catch (_: Exception) {}
    }

    private fun ensureToolkitLayer(root: FrameLayout) {
        if (toolkitLayer != null) return
        val layer = FrameLayout(context).apply {
            clipChildren = false
            clipToPadding = false
            isFocusable = true
            isFocusableInTouchMode = true
        }
        val backdrop = View(context).apply {
            setBackgroundColor(Color.TRANSPARENT)
            setOnClickListener {
                if (currentMode == Mode.QUICK_NOTE || currentMode == Mode.INFO_CARD) {
                    handleBackKey()
                } else {
                    closeToolkit(animated = true)
                }
            }
        }
        layer.addView(backdrop, FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT
        ))
        // Insert behind Rumi so Rumi remains clickable in front as the visual centre
        root.addView(layer, 0, FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT
        ))
        toolkitLayer = layer
        backdropView = backdrop
    }

    private fun detachToolkitLayer() {
        val root = getRootContainer()
        val layer = toolkitLayer
        if (root != null && layer != null) {
            try { root.removeView(layer) } catch (_: Exception) {}
        }
        toolkitLayer = null
        backdropView = null
        nowPlayingPill = null
        toolkitPanel = null
    }

    private fun positionRumiWrapAt(centerX: Float, centerY: Float) {
        val rumiWrap = getRumiAnchorWrap() ?: return
        val lp = (rumiWrap.layoutParams as? FrameLayout.LayoutParams) ?: return
        val w = if (rumiWrap.width > 0) rumiWrap.width else dp(88)
        val h = if (rumiWrap.height > 0) rumiWrap.height else dp(88)
        lp.gravity = Gravity.TOP or Gravity.START
        lp.leftMargin = (centerX - w * 0.5f).roundToInt()
        lp.topMargin = (centerY - h * 0.5f).roundToInt()
        rumiWrap.layoutParams = lp
    }

    private fun animateRumiWrapTo(centerX: Float, centerY: Float) {
        val rumiWrap = getRumiAnchorWrap() ?: return
        val w = if (rumiWrap.width > 0) rumiWrap.width else dp(88)
        val h = if (rumiWrap.height > 0) rumiWrap.height else dp(88)
        val lp = (rumiWrap.layoutParams as? FrameLayout.LayoutParams) ?: return
        val oldLeft = lp.leftMargin
        val oldTop = lp.topMargin
        val newLeft = (centerX - w * 0.5f).roundToInt()
        val newTop = (centerY - h * 0.5f).roundToInt()
        if (oldLeft == newLeft && oldTop == newTop) return
        lp.gravity = Gravity.TOP or Gravity.START
        lp.leftMargin = newLeft
        lp.topMargin = newTop
        rumiWrap.layoutParams = lp
        rumiWrap.translationX = (oldLeft - newLeft).toFloat()
        rumiWrap.translationY = (oldTop - newTop).toFloat()
        rumiWrap.animate().translationX(0f).translationY(0f).setDuration(210L).start()
    }

    // ---- Orbi Interaction Panel: fixed 3 × 2 rectangular layout ----------
    private data class OrbiPanelTheme(
        val backgroundTop: Int,
        val backgroundBottom: Int,
        val tile: Int,
        val tilePressed: Int,
        val border: Int,
        val accent: Int,
        val text: Int,
        val muted: Int,
        val panelRadiusDp: Int,
        val tileRadiusDp: Int,
        val strokeWidthDp: Int
    )

    private fun currentOrbiPanelTheme(): OrbiPanelTheme = when (MascotPrefs.get(context)) {
        Mascot.BLUE -> OrbiPanelTheme(
            Color.parseColor("#182D43"), Color.parseColor("#102235"),
            Color.parseColor("#24445D"), Color.parseColor("#315D78"),
            Color.parseColor("#527F9A"), Color.parseColor("#82DFFF"),
            Color.parseColor("#F1FAFF"), Color.parseColor("#A9C8D9"),
            18, 12, 2
        )
        Mascot.GREY -> OrbiPanelTheme(
            Color.parseColor("#303640"), Color.parseColor("#222831"),
            Color.parseColor("#414A56"), Color.parseColor("#515D6A"),
            Color.parseColor("#66717D"), Color.parseColor("#D3D9E2"),
            Color.parseColor("#F5F7FA"), Color.parseColor("#BBC2CC"),
            20, 12, 1
        )
        else -> OrbiPanelTheme(
            Color.parseColor("#35263E"), Color.parseColor("#211C30"),
            Color.parseColor("#49334F"), Color.parseColor("#5D4164"),
            Color.parseColor("#80536D"), Color.parseColor("#F4A9C8"),
            Color.parseColor("#FFF4F8"), Color.parseColor("#D6B9CC"),
            24, 16, 1
        )
    }

    private fun renderInteractionPanel(animateOpen: Boolean) {
        val layer = toolkitLayer ?: return
        clearBubblesOnly()
        nowPlayingPill?.let { layer.removeView(it) }
        nowPlayingPill = null
        toolkitPanel?.let { layer.removeView(it) }
        toolkitPanel = null

        val theme = currentOrbiPanelTheme()
        val mascot = MascotPrefs.get(context)
        val panel = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            clipChildren = false
            clipToPadding = false
            setPadding(dp(12), dp(11), dp(12), dp(12))
            background = GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                intArrayOf(theme.backgroundTop, theme.backgroundBottom)
            ).apply {
                cornerRadius = dp(theme.panelRadiusDp).toFloat()
                setStroke(dp(theme.strokeWidthDp), theme.border)
            }
            elevation = dp(18).toFloat()
            alpha = if (animateOpen) 0f else 1f
            scaleX = if (animateOpen) 0.94f else 1f
            scaleY = if (animateOpen) 0.94f else 1f
        }

        val header = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        val dot = View(context).apply {
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(theme.accent)
            }
        }
        header.addView(dot, LinearLayout.LayoutParams(dp(8), dp(8)).apply { marginEnd = dp(8) })
        val title = TextView(context).apply {
            text = mascot.displayName + "  ·  QUICK ACTIONS"
            setTextColor(theme.accent)
            textSize = 10f
            letterSpacing = 0.09f
            paint.isFakeBoldText = true
            maxLines = 1
        }
        header.addView(title, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        val close = TextView(context).apply {
            text = "×"
            gravity = Gravity.CENTER
            setTextColor(theme.text)
            textSize = 19f
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(Color.argb(28, 255, 255, 255))
                setStroke(dp(1), theme.border)
            }
            setOnClickListener { closeToolkit(animated = true) }
        }
        header.addView(close, LinearLayout.LayoutParams(dp(29), dp(29)))
        panel.addView(header, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, dp(31)
        ))

        val grid = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
        }
        val items = buildMainItems()
        items.chunked(3).forEachIndexed { rowIndex, rowItems ->
            val row = LinearLayout(context).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER
            }
            rowItems.forEachIndexed { colIndex, item ->
                val tile = createPanelActionView(item, theme)
                row.addView(tile, LinearLayout.LayoutParams(0, dp(72), 1f).apply {
                    if (colIndex > 0) marginStart = dp(5)
                    if (colIndex < 2) marginEnd = dp(5)
                })
            }
            grid.addView(row, LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(72)
            ).apply {
                if (rowIndex > 0) topMargin = dp(7)
            })
        }
        panel.addView(grid, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT
        ).apply { topMargin = dp(5) })

        val bounds = computeSafeBounds()
        val maxWidth = minOf(dp(340), (bounds.width - dp(20)).roundToInt()).coerceAtLeast(dp(220))
        panel.measure(
            View.MeasureSpec.makeMeasureSpec(maxWidth, View.MeasureSpec.EXACTLY),
            View.MeasureSpec.makeMeasureSpec((bounds.bottom - bounds.top).roundToInt(), View.MeasureSpec.AT_MOST)
        )
        val panelW = panel.measuredWidth.coerceAtMost(maxWidth)
        val panelH = panel.measuredHeight
        val left = (hubCenterX - panelW * 0.5f).coerceIn(
            bounds.left, maxOf(bounds.left, bounds.right - panelW)
        )
        val below = hubCenterY + dp(61)
        val above = hubCenterY - dp(61) - panelH
        val top = if (below + panelH <= bounds.bottom) below else above.coerceIn(
            bounds.top, maxOf(bounds.top, bounds.bottom - panelH)
        )
        layer.addView(panel, FrameLayout.LayoutParams(panelW, panelH, Gravity.TOP or Gravity.START).apply {
            leftMargin = left.roundToInt()
            topMargin = top.roundToInt()
        })
        toolkitPanel = panel
        if (animateOpen) {
            panel.animate().alpha(1f).scaleX(1f).scaleY(1f).setDuration(205L).start()
        }
    }

    private fun buildMainItems(): List<PanelItem> {
        val quickEnabled = RumiToolkitPreferences.isQuickActionEnabled(context)
        return RumiToolkitPreferences.DEFAULT_SLOT_IDS.mapNotNull { id ->
            val def = RumiToolkitPreferences.getActionDef(id) ?: return@mapNotNull null
            PanelItem(
                id = def.id,
                label = def.label,
                iconKey = def.iconKey,
                accentColor = Color.parseColor(def.accentHex),
                active = false,
                disabledLook = def.id == RumiToolkitPreferences.ACTION_QUICK_ACTION && !quickEnabled,
                onSelect = { executeMainAction(def.id) }
            )
        }
    }

    private fun createPanelActionView(item: PanelItem, theme: OrbiPanelTheme): View {
        val tile = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            isClickable = true
            isFocusable = true
            alpha = if (item.disabledLook) 0.42f else 1f
            background = StateListDrawable().apply {
                fun tileDrawable(color: Int) = GradientDrawable().apply {
                    setColor(color)
                    cornerRadius = dp(theme.tileRadiusDp).toFloat()
                    setStroke(dp(1), Color.argb(115, Color.red(item.accentColor), Color.green(item.accentColor), Color.blue(item.accentColor)))
                }
                addState(intArrayOf(android.R.attr.state_pressed), tileDrawable(theme.tilePressed))
                addState(intArrayOf(), tileDrawable(theme.tile))
            }
            elevation = dp(2).toFloat()
        }
        val icon = OrbiActionIconView(context, item.iconKey, item.accentColor, item.disabledLook)
        tile.addView(icon, LinearLayout.LayoutParams(dp(25), dp(25)))
        val label = TextView(context).apply {
            text = item.label
            setTextColor(if (item.disabledLook) theme.muted else theme.text)
            textSize = 11f
            paint.isFakeBoldText = true
            gravity = Gravity.CENTER
            maxLines = 1
        }
        tile.addView(label, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT
        ).apply { topMargin = dp(6) })
        tile.setOnTouchListener { view, event ->
            if (event.actionMasked == MotionEvent.ACTION_DOWN) {
                view.animate().scaleX(0.96f).scaleY(0.96f).setDuration(85L).start()
            } else if (event.actionMasked == MotionEvent.ACTION_UP || event.actionMasked == MotionEvent.ACTION_CANCEL) {
                view.animate().scaleX(1f).scaleY(1f).setDuration(125L).start()
            }
            false
        }
        tile.setOnClickListener { item.onSelect() }
        return tile
    }

    private fun refreshActiveRingVisuals() {
        if (currentMode == Mode.MAIN) renderInteractionPanel(animateOpen = false)
    }

    private fun buildMediaSubmenuItems(): List<PanelItem> {
        val summary = RumiToolkitActions.MediaControlHelper.getSummary(context)
        val playLabel = if (summary.isPlaying) "Pause" else "Play"
        val playIcon = if (summary.isPlaying) "pause" else "play_arrow"
        return listOf(
            PanelItem("media_prev", "Previous", "skip_prev", Color.parseColor("#C7B8F3")) {
                val res = RumiToolkitActions.MediaControlHelper.previous(context)
                rumiAnimController()?.setToolkitOverride("dance", "headphones", "float", res.message, 1500L)
                handler.postDelayed({ refreshActiveRingVisuals() }, 220L)
            },
            PanelItem("media_play", playLabel, playIcon, Color.parseColor("#8FD4A8"), active = summary.isPlaying) {
                val res = RumiToolkitActions.MediaControlHelper.playPause(context)
                rumiAnimController()?.setToolkitOverride("dance", "headphones", "float", res.message, 1500L)
                handler.postDelayed({ refreshActiveRingVisuals() }, 220L)
            },
            PanelItem("media_next", "Next", "skip_next", Color.parseColor("#C7B8F3")) {
                val res = RumiToolkitActions.MediaControlHelper.next(context)
                rumiAnimController()?.setToolkitOverride("dance", "headphones", "float", res.message, 1500L)
                handler.postDelayed({ refreshActiveRingVisuals() }, 220L)
            },
            PanelItem("media_vol_up", "Vol +", "vol_up", Color.parseColor("#7EB8F7")) {
                val res = RumiToolkitActions.MediaControlHelper.adjustVolume(context, AudioManager.ADJUST_RAISE)
                onShowBubble(res.message, 1200L)
                repositionNowPlayingPill()
            },
            PanelItem("media_vol_down", "Vol −", "vol_down", Color.parseColor("#7EB8F7")) {
                val res = RumiToolkitActions.MediaControlHelper.adjustVolume(context, AudioManager.ADJUST_LOWER)
                onShowBubble(res.message, 1200L)
                repositionNowPlayingPill()
            },
            PanelItem("media_return", "Return", "return_menu", Color.parseColor("#E889B0")) {
                currentMode = Mode.MAIN
                rumiAnimController()?.setToolkitOverride("happy", "none", "float")
                renderInteractionPanel(animateOpen = true)
            }
        )
    }

    private fun buildVolumeSubmenuItems(): List<PanelItem> {
        return listOf(
            PanelItem("vol_up", "Vol +", "vol_up", Color.parseColor("#A9E0B8")) {
                val res = RumiToolkitActions.MediaControlHelper.adjustVolume(context, AudioManager.ADJUST_RAISE)
                onShowBubble(res.message, 1200L)
            },
            PanelItem("vol_mute", "Mute", "vol_mute", Color.parseColor("#F5B88E")) {
                val res = RumiToolkitActions.MediaControlHelper.adjustVolume(context, AudioManager.ADJUST_TOGGLE_MUTE)
                onShowBubble(res.message, 1200L)
            },
            PanelItem("vol_down", "Vol −", "vol_down", Color.parseColor("#A9E0B8")) {
                val res = RumiToolkitActions.MediaControlHelper.adjustVolume(context, AudioManager.ADJUST_LOWER)
                onShowBubble(res.message, 1200L)
            },
            PanelItem("vol_panel", "System", "settings", Color.parseColor("#7EB8F7")) {
                closeToolkit(animated = false)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    try {
                        context.startActivity(Intent(Settings.Panel.ACTION_VOLUME).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                    } catch (_: Exception) {}
                }
            },
            PanelItem("vol_return", "Return", "return_menu", Color.parseColor("#E889B0")) {
                currentMode = Mode.MAIN
                renderInteractionPanel(animateOpen = true)
            }
        )
    }

    private fun attachNowPlayingPill(layer: FrameLayout) {
        val summary = RumiToolkitActions.MediaControlHelper.getSummary(context)
        val textStr = when {
            !summary.title.isNullOrBlank() ->
                if (!summary.artist.isNullOrBlank()) "♪ ${summary.title} · ${summary.artist} (${summary.volumePercent}%)"
                else "♪ ${summary.title} (${summary.volumePercent}%)"
            !summary.hasNotificationAccess ->
                "Vol ${summary.volumePercent}% · Tap for Notification Access (live track info)"
            summary.isPlaying ->
                "♪ Media playing · Vol ${summary.volumePercent}%"
            else ->
                "Media controls · Vol ${summary.volumePercent}%"
        }
        val tv = TextView(context).apply {
            text = textStr
            setTextColor(Color.parseColor("#EDEBF7"))
            textSize = 11f
            paint.isFakeBoldText = true
            maxWidth = dp(240)
            maxLines = 1
            ellipsize = android.text.TextUtils.TruncateAt.END
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#EE1E1C2D"))
                cornerRadius = dp(14).toFloat()
                setStroke(dp(1), Color.parseColor("#30FFFFFF"))
            }
            setPadding(dp(12), dp(6), dp(12), dp(6))
            if (!summary.hasNotificationAccess) {
                setOnClickListener {
                    showPermissionCard(
                        title = "Notification & Media Access",
                        body = "Optional permission lets Rumi see active Spotify / YouTube Music track info and playback state directly. Notification text and sender names are never read.",
                        buttonLabel = "Open Notification Access",
                        onAuthorize = {
                            closeToolkit(animated = false)
                            try {
                                context.startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                            } catch (_: Exception) {}
                        }
                    )
                }
            }
        }
        nowPlayingPill = tv
        layer.addView(tv, FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.WRAP_CONTENT,
            FrameLayout.LayoutParams.WRAP_CONTENT,
            Gravity.TOP or Gravity.START
        ))
        repositionNowPlayingPill()
    }

    private fun repositionNowPlayingPill() {
        val tv = nowPlayingPill ?: return
        val summary = RumiToolkitActions.MediaControlHelper.getSummary(context)
        if (summary.title.isNullOrBlank()) {
            tv.text = if (!summary.hasNotificationAccess) {
                "Vol ${summary.volumePercent}% · Tap for Notification Access"
            } else {
                "Media controls · Vol ${summary.volumePercent}%"
            }
        }
        tv.measure(
            View.MeasureSpec.makeMeasureSpec(dp(250), View.MeasureSpec.AT_MOST),
            View.MeasureSpec.makeMeasureSpec(dp(48), View.MeasureSpec.AT_MOST)
        )
        val bounds = computeSafeBounds()
        val pw = tv.measuredWidth.coerceAtLeast(dp(120))
        val ph = tv.measuredHeight.coerceAtLeast(dp(28))
        val left = (hubCenterX - pw * 0.5f).coerceIn(bounds.left, maxOf(bounds.left, bounds.right - pw))
        val prefBottom = hubCenterY + preferredRingRadius() + dp(52)
        val top = if (prefBottom + ph <= bounds.bottom) prefBottom else (bounds.top + dp(4))
        (tv.layoutParams as? FrameLayout.LayoutParams)?.let { lp ->
            lp.leftMargin = left.roundToInt()
            lp.topMargin = top.roundToInt()
            tv.layoutParams = lp
        }
    }

    // ---- Six Orbi Panel Actions -------------------------------------------
    private fun executeMainAction(actionId: String) {
        if (animController.isOpeningOrClosing) return
        when (actionId) {
            RumiToolkitPreferences.ACTION_SCREENSHOT -> {
                closeToolkit(animated = true)
                handler.postDelayed({ onRequestScreenshotConsent() }, 180L)
            }
            RumiToolkitPreferences.ACTION_TODO -> launchAppRoute("shytlyf", "todo")
            RumiToolkitPreferences.ACTION_HIDE -> {
                closeToolkit(animated = false)
                try {
                    context.startService(Intent(context, RumiFloatingService::class.java).apply {
                        action = RumiFloatingService.ACTION_TOGGLE_HIDE
                    })
                } catch (_: Exception) {
                    onShowBubble("Could not hide your Orbi right now.", 1800L)
                }
            }
            RumiToolkitPreferences.ACTION_PAT -> {
                closeToolkit(animated = false)
                try {
                    context.startService(Intent(context, RumiFloatingService::class.java).apply {
                        action = RumiFloatingService.ACTION_HOME_ACTION
                        putExtra(RumiFloatingService.EXTRA_HOME_ACTION, "pet")
                    })
                } catch (_: Exception) {
                    onShowBubble("Your Orbi couldn't feel that pat.", 1800L)
                }
            }
            RumiToolkitPreferences.ACTION_NOTE -> launchAppRoute("notes")
            RumiToolkitPreferences.ACTION_QUICK_ACTION -> {
                if (!RumiToolkitPreferences.isQuickActionEnabled(context)) {
                    onShowBubble("Quick action is turned off in Orbies settings.", 2200L)
                } else {
                    launchQuickAction(RumiToolkitPreferences.getQuickActionApp(context))
                }
            }
        }
    }

    private fun launchQuickAction(appId: String) {
        if (!appId.startsWith("package:")) {
            launchAppRoute(appId)
            return
        }
        val packageName = appId.removePrefix("package:").trim()
        val launch = try { context.packageManager.getLaunchIntentForPackage(packageName) } catch (_: Exception) { null }
        if (launch == null) {
            onShowBubble("That app is no longer installed.", 2200L)
            return
        }
        closeToolkit(animated = false)
        try {
            launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(launch)
        } catch (_: Exception) {
            onShowBubble("Couldn't launch that app.", 2200L)
        }
    }

    private fun launchAppRoute(route: String, section: String = "") {
        closeToolkit(animated = false)
        val intent = Intent(context, MainActivity::class.java).apply {
            putExtra("open_app_route", route)
            if (section.isNotBlank()) putExtra("open_app_section", section)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        }
        try {
            context.startActivity(intent)
        } catch (_: Exception) {
            onShowBubble("Couldn't open that app right now.", 2200L)
        }
    }

    // ---- Floating Quick Note Editor (Phase 6) ------------------------------
    private fun openQuickNoteEditor() {
        val layer = toolkitLayer ?: return
        clearBubblesOnly()
        nowPlayingPill?.let { layer.removeView(it) }
        nowPlayingPill = null
        removeSubCards()
        currentMode = Mode.QUICK_NOTE
        updateWindowSoftInput(needsIme = true)

        val card = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            background = GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                intArrayOf(Color.parseColor("#F7262238"), Color.parseColor("#F7191C28"))
            ).apply {
                cornerRadius = dp(22).toFloat()
                setStroke(dp(1), Color.parseColor("#33FFFFFF"))
            }
            elevation = dp(10).toFloat()
            setPadding(dp(16), dp(14), dp(16), dp(14))
        }

        val headerRow = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        val titleBadge = TextView(context).apply {
            text = "QUICK NOTE · SAVES TO NOTES"
            setTextColor(Color.parseColor("#FFD77F"))
            textSize = 10.5f
            letterSpacing = 0.12f
            paint.isFakeBoldText = true
        }
        headerRow.addView(titleBadge, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        card.addView(headerRow)

        val titleEt = EditText(context).apply {
            hint = "Title (optional)"
            setHintTextColor(Color.parseColor("#7D7A90"))
            setTextColor(Color.parseColor("#F2F0FA"))
            textSize = 14.5f
            paint.isFakeBoldText = true
            isSingleLine = true
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#18FFFFFF"))
                cornerRadius = dp(12).toFloat()
            }
            setPadding(dp(12), dp(9), dp(12), dp(9))
        }
        card.addView(titleEt, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ).apply { topMargin = dp(10) })

        val bodyEt = EditText(context).apply {
            hint = "Jot down a thought without leaving this app…"
            setHintTextColor(Color.parseColor("#7D7A90"))
            setTextColor(Color.parseColor("#E9E6F4"))
            textSize = 13.5f
            minLines = 3
            maxLines = 6
            gravity = Gravity.TOP or Gravity.START
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#18FFFFFF"))
                cornerRadius = dp(12).toFloat()
            }
            setPadding(dp(12), dp(10), dp(12), dp(10))
        }
        card.addView(bodyEt, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ).apply { topMargin = dp(8) })

        val btnRow = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.END
        }
        val cancelBtn = TextView(context).apply {
            text = "Cancel"
            setTextColor(Color.parseColor("#C2BED6"))
            textSize = 13f
            paint.isFakeBoldText = true
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#1EFFFFFF"))
                cornerRadius = dp(12).toFloat()
            }
            setPadding(dp(16), dp(9), dp(16), dp(9))
            setOnClickListener {
                handleBackKey()
            }
        }
        val saveBtn = TextView(context).apply {
            text = "Save Note"
            setTextColor(Color.parseColor("#1F192E"))
            textSize = 13f
            paint.isFakeBoldText = true
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#FFD77F"))
                cornerRadius = dp(12).toFloat()
            }
            setPadding(dp(16), dp(9), dp(16), dp(9))
            setOnClickListener {
                val res = RumiToolkitActions.QuickNoteRepository.saveQuickNote(
                    context,
                    titleEt.text?.toString() ?: "",
                    bodyEt.text?.toString() ?: ""
                )
                if (res.ok) {
                    onQuickNoteSaved()
                    hideIme()
                    removeSubCards()
                    updateWindowSoftInput(needsIme = false)
                    currentMode = Mode.MAIN
                    rumiAnimController()?.setToolkitOverride("happy", "pencil", "float", res.message, 2200L)
                    renderInteractionPanel(animateOpen = true)
                } else {
                    onShowBubble(res.message, 2000L)
                }
            }
        }
        btnRow.addView(cancelBtn)
        btnRow.addView(saveBtn, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ).apply { marginStart = dp(8) })
        card.addView(btnRow, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ).apply { topMargin = dp(12) })

        editorCard = card
        val cardW = minOf(dp(300), (computeSafeBounds().width - dp(16)).roundToInt().coerceAtLeast(dp(220)))
        layer.addView(card, FrameLayout.LayoutParams(cardW, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.TOP or Gravity.START))
        repositionOverlayCard(card)

        bodyEt.postDelayed({
            bodyEt.requestFocus()
            val imm = context.getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager
            imm?.showSoftInput(bodyEt, InputMethodManager.SHOW_IMPLICIT)
        }, 120L)
    }

    // ---- Permission / Setup Guidance Card (Phase 11) -----------------------
    private fun showPermissionCard(
        title: String,
        body: String,
        buttonLabel: String,
        onAuthorize: () -> Unit
    ) {
        val layer = toolkitLayer ?: return
        clearBubblesOnly()
        nowPlayingPill?.let { layer.removeView(it) }
        nowPlayingPill = null
        removeSubCards()
        currentMode = Mode.INFO_CARD

        val card = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            background = GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                intArrayOf(Color.parseColor("#F7262238"), Color.parseColor("#F7191C28"))
            ).apply {
                cornerRadius = dp(20).toFloat()
                setStroke(dp(1), Color.parseColor("#33FFFFFF"))
            }
            elevation = dp(10).toFloat()
            setPadding(dp(16), dp(14), dp(16), dp(14))
        }

        val titleTv = TextView(context).apply {
            text = title
            setTextColor(Color.parseColor("#F3F1FA"))
            textSize = 14.5f
            paint.isFakeBoldText = true
        }
        val bodyTv = TextView(context).apply {
            text = body
            setTextColor(Color.parseColor("#C2BED6"))
            textSize = 12.5f
        }
        val btnRow = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.END
        }
        val backBtn = TextView(context).apply {
            text = "Back"
            setTextColor(Color.parseColor("#C2BED6"))
            textSize = 12.5f
            paint.isFakeBoldText = true
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#1EFFFFFF"))
                cornerRadius = dp(11).toFloat()
            }
            setPadding(dp(14), dp(8), dp(14), dp(8))
            setOnClickListener { handleBackKey() }
        }
        val authBtn = TextView(context).apply {
            text = buttonLabel
            setTextColor(Color.parseColor("#1E1A2B"))
            textSize = 12.5f
            paint.isFakeBoldText = true
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#E889B0"))
                cornerRadius = dp(11).toFloat()
            }
            setPadding(dp(14), dp(8), dp(14), dp(8))
            setOnClickListener { onAuthorize() }
        }
        btnRow.addView(backBtn)
        btnRow.addView(authBtn, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ).apply { marginStart = dp(8) })

        card.addView(titleTv)
        card.addView(bodyTv, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ).apply { topMargin = dp(6) })
        card.addView(btnRow, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ).apply { topMargin = dp(12) })

        infoCard = card
        val cardW = minOf(dp(292), (computeSafeBounds().width - dp(16)).roundToInt().coerceAtLeast(dp(220)))
        layer.addView(card, FrameLayout.LayoutParams(cardW, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.TOP or Gravity.START))
        repositionOverlayCard(card)
    }

    // ---- Screenshot Preview Confirmation Chip ------------------------------
    private fun showScreenshotPreviewCard(uri: Uri, thumb: Bitmap?) {
        val root = getRootContainer() ?: return
        previewDismissRunnable?.let { handler.removeCallbacks(it) }
        screenshotPreviewCard?.let {
            try { root.removeView(it) } catch (_: Exception) {}
        }

        // Only attach inside compact root when closed, or keep brief in-service banner if compact fits
        val card = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#F5222030"))
                cornerRadius = dp(16).toFloat()
                setStroke(dp(1), Color.parseColor("#35FFFFFF"))
            }
            setPadding(dp(8), dp(6), dp(10), dp(6))
        }
        if (thumb != null) {
            val iv = ImageView(context).apply {
                setImageBitmap(thumb)
                scaleType = ImageView.ScaleType.CENTER_CROP
            }
            card.addView(iv, LinearLayout.LayoutParams(dp(34), dp(34)).apply { marginEnd = dp(8) })
        }
        val label = TextView(context).apply {
            text = "Saved!\nTap to view"
            setTextColor(Color.parseColor("#F2F0FA"))
            textSize = 11f
            paint.isFakeBoldText = true
        }
        card.addView(label)
        card.setOnClickListener {
            try {
                val viewIntent = Intent(Intent.ACTION_VIEW).apply {
                    setDataAndType(uri, "image/png")
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }
                context.startActivity(viewIntent)
            } catch (_: Exception) {}
            try { root.removeView(card) } catch (_: Exception) {}
            screenshotPreviewCard = null
        }

        screenshotPreviewCard = card
        root.addView(card, FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.WRAP_CONTENT,
            FrameLayout.LayoutParams.WRAP_CONTENT,
            Gravity.TOP or Gravity.CENTER_HORIZONTAL
        ))
        val dismiss = Runnable {
            try { root.removeView(card) } catch (_: Exception) {}
            screenshotPreviewCard = null
            thumb?.recycle()
        }
        previewDismissRunnable = dismiss
        handler.postDelayed(dismiss, 4500L)
    }

    private fun repositionOverlayCard(card: LinearLayout?) {
        if (card == null) return
        val bounds = computeSafeBounds()
        val effectiveBottom = maxOf(bounds.top + dp(120), bounds.bottom - imeBottomInsetPx)
        card.measure(
            View.MeasureSpec.makeMeasureSpec(dp(300), View.MeasureSpec.AT_MOST),
            View.MeasureSpec.makeMeasureSpec((effectiveBottom - bounds.top).roundToInt().coerceAtLeast(dp(100)), View.MeasureSpec.AT_MOST)
        )
        val cw = card.measuredWidth.coerceAtLeast(dp(220))
        val ch = card.measuredHeight.coerceAtLeast(dp(120))
        val left = (bounds.centerX - cw * 0.5f).coerceIn(bounds.left, maxOf(bounds.left, bounds.right - cw))
        val top = (effectiveBottom - ch - dp(14)).coerceIn(bounds.top, maxOf(bounds.top, effectiveBottom - ch))
        (card.layoutParams as? FrameLayout.LayoutParams)?.let { lp ->
            lp.leftMargin = left.roundToInt()
            lp.topMargin = top.roundToInt()
            card.layoutParams = lp
        }
        // Keep Rumi sitting cutely just above the card without being covered by keyboard
        val rumiHalf = dp(44).toFloat()
        val rumiTopCenter = (top - rumiHalf - dp(6)).coerceAtLeast(bounds.top + rumiHalf)
        animateRumiWrapTo(bounds.centerX, rumiTopCenter)
    }

    private fun removeSubCards() {
        val layer = toolkitLayer
        editorCard?.let {
            if (layer != null) try { layer.removeView(it) } catch (_: Exception) {}
        }
        infoCard?.let {
            if (layer != null) try { layer.removeView(it) } catch (_: Exception) {}
        }
        editorCard = null
        infoCard = null
    }

    private fun hideIme() {
        val imm = context.getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager
        val token = editorCard?.windowToken ?: toolkitLayer?.windowToken
        if (token != null) {
            try { imm?.hideSoftInputFromWindow(token, 0) } catch (_: Exception) {}
        }
    }

    // ---- Visual Bubble Builder (Phase 4) -----------------------------------
    private fun createBubbleView(item: PanelItem): View {
        val container = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            clipChildren = false
            clipToPadding = false
            isClickable = true
            isFocusable = true
        }

        val circleSize = dp(52)
        val circleFrame = FrameLayout(context).apply {
            val normalBg = createGlassCircleDrawable(item.accentColor, active = item.active, pressed = false, disabled = item.disabledLook)
            val pressedBg = createGlassCircleDrawable(item.accentColor, active = true, pressed = true, disabled = item.disabledLook)
            background = StateListDrawable().apply {
                addState(intArrayOf(android.R.attr.state_pressed), pressedBg)
                addState(intArrayOf(), normalBg)
            }
            elevation = dp(6).toFloat()
        }

        val iconView = OrbiActionIconView(
            context = context,
            iconKey = item.iconKey,
            accentColor = item.accentColor,
            muted = item.disabledLook
        )
        circleFrame.addView(iconView, FrameLayout.LayoutParams(dp(26), dp(26), Gravity.CENTER))

        if (item.disabledLook) {
            val badge = View(context).apply {
                background = GradientDrawable().apply {
                    shape = GradientDrawable.OVAL
                    setColor(Color.parseColor("#FFD77F"))
                    setStroke(dp(1), Color.parseColor("#1E1C2D"))
                }
            }
            circleFrame.addView(badge, FrameLayout.LayoutParams(dp(9), dp(9), Gravity.TOP or Gravity.END).apply {
                topMargin = dp(4)
                marginEnd = dp(4)
            })
        }

        container.addView(circleFrame, LinearLayout.LayoutParams(circleSize, circleSize))

        val labelTv = TextView(context).apply {
            text = item.label
            setTextColor(if (item.disabledLook) Color.parseColor("#AEA9C4") else Color.parseColor("#F5F3FC"))
            textSize = 10f
            paint.isFakeBoldText = true
            gravity = Gravity.CENTER
            maxLines = 1
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#CC191A28"))
                cornerRadius = dp(8).toFloat()
            }
            setPadding(dp(5), dp(1), dp(5), dp(1))
        }
        container.addView(labelTv, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ).apply { topMargin = dp(3) })

        container.setOnTouchListener { v, ev ->
            when (ev.actionMasked) {
                MotionEvent.ACTION_DOWN -> animController.animatePress(v, true)
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> animController.animatePress(v, false)
            }
            false
        }
        container.setOnClickListener {
            item.onSelect()
        }

        return container
    }

    private fun createGlassCircleDrawable(accentColor: Int, active: Boolean, pressed: Boolean, disabled: Boolean): LayerDrawable {
        val glowAlpha = when {
            disabled -> 22
            active || pressed -> 108
            else -> 58
        }
        val glowColor = Color.argb(glowAlpha, Color.red(accentColor), Color.green(accentColor), Color.blue(accentColor))
        val glowLayer = GradientDrawable().apply {
            shape = GradientDrawable.OVAL
            gradientType = GradientDrawable.RADIAL_GRADIENT
            gradientRadius = dp(28).toFloat()
            colors = intArrayOf(glowColor, Color.TRANSPARENT)
        }
        val baseColor = when {
            pressed -> Color.parseColor("#F5312D48")
            active -> Color.parseColor("#F02A2840")
            else -> Color.parseColor("#E61C1B2B")
        }
        val strokeColor = when {
            active || pressed -> Color.argb(215, Color.red(accentColor), Color.green(accentColor), Color.blue(accentColor))
            disabled -> Color.parseColor("#2AFFFFFF")
            else -> Color.parseColor("#44FFFFFF")
        }
        val glassLayer = GradientDrawable().apply {
            shape = GradientDrawable.OVAL
            setColor(baseColor)
            setStroke(dp(if (active) 2 else 1), strokeColor)
        }
        return LayerDrawable(arrayOf(glassLayer, glowLayer))
    }

    // ---- Safe Screen Insets & Metrics --------------------------------------
    private fun computeSafeBounds(): RumiSafeBounds {
        val dm = context.resources.displayMetrics
        val sw = dm.widthPixels.toFloat()
        val sh = dm.heightPixels.toFloat()
        var insetLeft = 0
        var insetTop = 0
        var insetRight = 0
        var insetBottom = 0

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            try {
                val wmInsets = windowManager.currentWindowMetrics.windowInsets
                    .getInsetsIgnoringVisibility(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
                insetLeft = wmInsets.left
                insetTop = wmInsets.top
                insetRight = wmInsets.right
                insetBottom = wmInsets.bottom
            } catch (_: Exception) {}
        } else {
            insetTop = getStatusBarHeightPx()
            insetBottom = getNavBarHeightPx()
        }

        val pad = dp(10).toFloat()
        return RumiSafeBounds(
            left = maxOf(0f, (insetLeft - rootScreenLeft).toFloat()) + pad,
            top = maxOf(0f, (insetTop - rootScreenTop).toFloat()) + pad,
            right = (sw - insetRight - rootScreenLeft) - pad,
            bottom = (sh - insetBottom - rootScreenTop) - pad
        )
    }

    private fun preferredRingRadius(): Float {
        val dm = context.resources.displayMetrics
        val minDim = minOf(dm.widthPixels, dm.heightPixels)
        return minOf(dp(106).toFloat(), minDim * 0.29f).coerceAtLeast(dp(84).toFloat())
    }

    private fun getStatusBarHeightPx(): Int {
        val id = context.resources.getIdentifier("status_bar_height", "dimen", "android")
        return if (id > 0) context.resources.getDimensionPixelSize(id) else dp(28)
    }

    private fun getNavBarHeightPx(): Int {
        val id = context.resources.getIdentifier("navigation_bar_height", "dimen", "android")
        return if (id > 0) context.resources.getDimensionPixelSize(id) else dp(24)
    }

    private fun dp(value: Int): Int =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value.toFloat(), context.resources.displayMetrics).roundToInt()

    // ---- Vector-style Canvas Icons for Radial Bubbles ----------------------
    private class OrbiActionIconView(
        context: Context,
        private val iconKey: String,
        private val accentColor: Int,
        private val muted: Boolean
    ) : View(context) {
        private val strokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeCap = Paint.Cap.ROUND
            strokeJoin = Paint.Join.ROUND
        }
        private val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.FILL
        }

        override fun onDraw(canvas: Canvas) {
            super.onDraw(canvas)
            val s = minOf(width, height) / 24f
            if (s <= 0f) return
            val mainColor = if (muted) Color.parseColor("#8A85A0") else Color.WHITE
            val glow = Color.argb(if (muted) 35 else 85, Color.red(accentColor), Color.green(accentColor), Color.blue(accentColor))

            canvas.save()
            // Subtle inner glow halo
            fillPaint.shader = RadialGradient(width * 0.5f, height * 0.5f, minOf(width, height) * 0.5f, glow, Color.TRANSPARENT, Shader.TileMode.CLAMP)
            canvas.drawCircle(width * 0.5f, height * 0.5f, minOf(width, height) * 0.5f, fillPaint)
            fillPaint.shader = null

            canvas.scale(s, s)
            strokePaint.color = mainColor
            strokePaint.strokeWidth = 2f
            fillPaint.color = mainColor

            when (iconKey) {
                "camera", "open_camera" -> {
                    canvas.drawRoundRect(RectF(3f, 7f, 21f, 19f), 2.5f, 2.5f, strokePaint)
                    val top = Path().apply { moveTo(8f, 7f); lineTo(10f, 4f); lineTo(14f, 4f); lineTo(16f, 7f) }
                    canvas.drawPath(top, strokePaint)
                    canvas.drawCircle(12f, 13f, 3.3f, strokePaint)
                }
                "note" -> {
                    canvas.drawRoundRect(RectF(5f, 4f, 19f, 20f), 2f, 2f, strokePaint)
                    canvas.drawLine(8.5f, 9f, 15.5f, 9f, strokePaint)
                    canvas.drawLine(8.5f, 13f, 15.5f, 13f, strokePaint)
                    canvas.drawLine(8.5f, 17f, 12.5f, 17f, strokePaint)
                }
                "todo" -> {
                    canvas.drawRoundRect(RectF(4f, 3f, 20f, 21f), 2.5f, 2.5f, strokePaint)
                    val check = Path().apply { moveTo(7f, 9f); lineTo(9f, 11f); lineTo(12f, 7f) }
                    canvas.drawPath(check, strokePaint)
                    canvas.drawLine(14f, 9f, 17f, 9f, strokePaint)
                    canvas.drawLine(7f, 16f, 9f, 18f, strokePaint)
                    canvas.drawLine(9f, 18f, 12f, 14f, strokePaint)
                    canvas.drawLine(14f, 16f, 17f, 16f, strokePaint)
                }
                "hide" -> {
                    val eye = Path().apply {
                        moveTo(2.5f, 12f)
                        cubicTo(5.5f, 5.5f, 18.5f, 5.5f, 21.5f, 12f)
                        cubicTo(18.5f, 18.5f, 5.5f, 18.5f, 2.5f, 12f)
                    }
                    canvas.drawPath(eye, strokePaint)
                    canvas.drawCircle(12f, 12f, 2.6f, strokePaint)
                    canvas.drawLine(4f, 4f, 20f, 20f, strokePaint)
                }
                "pat" -> {
                    canvas.drawOval(RectF(7f, 12f, 17f, 20f), strokePaint)
                    canvas.drawCircle(5.5f, 10f, 1.9f, strokePaint)
                    canvas.drawCircle(9.2f, 6.2f, 1.9f, strokePaint)
                    canvas.drawCircle(14.8f, 6.2f, 1.9f, strokePaint)
                    canvas.drawCircle(18.5f, 10f, 1.9f, strokePaint)
                }
                "quick" -> {
                    val app = Path().apply {
                        moveTo(4f, 8f); lineTo(4f, 20f); lineTo(16f, 20f)
                        moveTo(9f, 15f); lineTo(20f, 4f); lineTo(13f, 4f)
                        moveTo(20f, 4f); lineTo(20f, 11f)
                    }
                    canvas.drawPath(app, strokePaint)
                }
                "lock" -> {
                    canvas.drawRoundRect(RectF(5f, 11f, 19f, 20f), 2.5f, 2.5f, strokePaint)
                    canvas.drawArc(RectF(8f, 4.5f, 16f, 13.5f), 180f, 180f, false, strokePaint)
                    canvas.drawCircle(12f, 15.5f, 1.3f, fillPaint)
                }
                "back", "return_menu" -> {
                    canvas.drawLine(19f, 12f, 5f, 12f, strokePaint)
                    canvas.drawLine(11f, 6f, 5f, 12f, strokePaint)
                    canvas.drawLine(11f, 18f, 5f, 12f, strokePaint)
                }
                "flashlight" -> {
                    val body = Path().apply {
                        moveTo(8f, 3f); lineTo(16f, 3f); lineTo(16f, 7f)
                        lineTo(14f, 10f); lineTo(14f, 21f); lineTo(10f, 21f)
                        lineTo(10f, 10f); lineTo(8f, 7f); close()
                    }
                    canvas.drawPath(body, strokePaint)
                    canvas.drawLine(10f, 7f, 14f, 7f, strokePaint)
                }
                "music" -> {
                    val stem = Path().apply { moveTo(9f, 18f); lineTo(9f, 6f); lineTo(19f, 4f); lineTo(19f, 16f) }
                    canvas.drawPath(stem, strokePaint)
                    canvas.drawCircle(6.5f, 18f, 2.4f, strokePaint)
                    canvas.drawCircle(16.5f, 16f, 2.4f, strokePaint)
                }
                "skip_prev" -> {
                    canvas.drawLine(6f, 6f, 6f, 18f, strokePaint)
                    val tri = Path().apply { moveTo(18f, 6f); lineTo(9f, 12f); lineTo(18f, 18f); close() }
                    canvas.drawPath(tri, strokePaint)
                }
                "skip_next" -> {
                    canvas.drawLine(18f, 6f, 18f, 18f, strokePaint)
                    val tri = Path().apply { moveTo(6f, 6f); lineTo(15f, 12f); lineTo(6f, 18f); close() }
                    canvas.drawPath(tri, strokePaint)
                }
                "play_arrow" -> {
                    val tri = Path().apply { moveTo(7f, 5f); lineTo(19f, 12f); lineTo(7f, 19f); close() }
                    canvas.drawPath(tri, strokePaint)
                }
                "pause" -> {
                    canvas.drawLine(8.5f, 6f, 8.5f, 18f, strokePaint)
                    canvas.drawLine(15.5f, 6f, 15.5f, 18f, strokePaint)
                }
                "vol_up", "volume" -> {
                    val spk = Path().apply { moveTo(4f, 10f); lineTo(8f, 10f); lineTo(13f, 5f); lineTo(13f, 19f); lineTo(8f, 14f); lineTo(4f, 14f); close() }
                    canvas.drawPath(spk, strokePaint)
                    canvas.drawLine(16f, 12f, 21f, 12f, strokePaint)
                    canvas.drawLine(18.5f, 9.5f, 18.5f, 14.5f, strokePaint)
                }
                "vol_down" -> {
                    val spk = Path().apply { moveTo(4f, 10f); lineTo(8f, 10f); lineTo(13f, 5f); lineTo(13f, 19f); lineTo(8f, 14f); lineTo(4f, 14f); close() }
                    canvas.drawPath(spk, strokePaint)
                    canvas.drawLine(16f, 12f, 21f, 12f, strokePaint)
                }
                "vol_mute" -> {
                    val spk = Path().apply { moveTo(4f, 10f); lineTo(8f, 10f); lineTo(13f, 5f); lineTo(13f, 19f); lineTo(8f, 14f); lineTo(4f, 14f); close() }
                    canvas.drawPath(spk, strokePaint)
                    canvas.drawLine(16f, 9f, 21f, 15f, strokePaint)
                    canvas.drawLine(21f, 9f, 16f, 15f, strokePaint)
                }
                "home" -> {
                    val house = Path().apply { moveTo(4f, 11f); lineTo(12f, 4f); lineTo(20f, 11f); lineTo(20f, 20f); lineTo(4f, 20f); close() }
                    canvas.drawPath(house, strokePaint)
                }
                "timer" -> {
                    canvas.drawCircle(12f, 13f, 7.5f, strokePaint)
                    canvas.drawLine(12f, 9f, 12f, 13f, strokePaint)
                    canvas.drawLine(12f, 13f, 15f, 15f, strokePaint)
                    canvas.drawLine(10f, 3.5f, 14f, 3.5f, strokePaint)
                }
                "clipboard" -> {
                    canvas.drawRoundRect(RectF(5f, 5f, 19f, 20f), 2f, 2f, strokePaint)
                    canvas.drawRoundRect(RectF(9f, 3f, 15f, 7f), 1.5f, 1.5f, strokePaint)
                }
                "wifi" -> {
                    canvas.drawArc(RectF(3f, 6f, 21f, 22f), 225f, 90f, false, strokePaint)
                    canvas.drawArc(RectF(7f, 10f, 17f, 20f), 225f, 90f, false, strokePaint)
                    canvas.drawCircle(12f, 18f, 1.5f, fillPaint)
                }
                "play" -> {
                    canvas.drawCircle(12f, 12f, 7.5f, strokePaint)
                    canvas.drawCircle(9.5f, 10.5f, 1f, fillPaint)
                    canvas.drawCircle(14.5f, 10.5f, 1f, fillPaint)
                    canvas.drawArc(RectF(8.5f, 11f, 15.5f, 16f), 10f, 160f, false, strokePaint)
                }
                else -> {
                    canvas.drawCircle(12f, 12f, 7f, strokePaint)
                    canvas.drawCircle(12f, 12f, 2f, fillPaint)
                }
            }
            canvas.restore()
        }
    }
}
