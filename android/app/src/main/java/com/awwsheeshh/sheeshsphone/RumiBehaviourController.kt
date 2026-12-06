package com.awwsheeshh.sheeshsphone

import android.content.Context
import android.os.Handler
import android.os.Looper
import org.json.JSONObject
import java.util.Calendar

/**
 * Central coordinator connecting Android monitors (Media, Usage/Battery/Screen,
 * NotificationListener, optional Typing Accessibility) to RumiContextEngine and RumiAnimationController.
 */
class RumiBehaviourController(
    private val context: Context,
    private val animationController: RumiAnimationController,
    private val onAppVisibilityChanged: (shouldHideForApp: Boolean) -> Unit,
    private val onStatusUpdated: () -> Unit
) {
    private val handler = Handler(Looper.getMainLooper())
    private var notificationPulseActive = false
    private var pulseClearRunnable: Runnable? = null
    private var lastTrackToken = 0
    private var lastDecision = RumiBehaviourDecision(
        state = RumiContextState.IDLE,
        expression = "idle",
        prop = "none",
        pose = "float",
        priority = RumiContextState.IDLE.priority,
        interruptible = true
    )

    private var typingActive = false
    private var typingDurationMs = 0L
    private var typingPackage: String? = null

    private val mediaMonitor = RumiMediaMonitor(context) { _ ->
        evaluateAndApply()
    }

    private val activityMonitor = RumiAppActivityMonitor(context) { devState ->
        typingMonitor.onForegroundAppChanged(devState.foregroundPackage)
        animationController.applyConfig(
            intensity = RumiPreferences.getAnimationIntensity(context),
            batteryFriendly = RumiPreferences.isBatteryFriendlyMode(context),
            screenOn = devState.screenOn
        )
        evaluateAndApply()
    }

    private val typingMonitor = RumiTypingMonitor(context) { active, durationMs, pkg ->
        typingActive = active
        typingDurationMs = durationMs
        typingPackage = pkg
        evaluateAndApply()
    }

    fun start() {
        RumiNotificationListenerService.listenerCallback = { eventType, pkg ->
            handler.post {
                if (eventType == "connected" || eventType == "disconnected") {
                    mediaMonitor.refreshPermissionsAndRebind()
                    evaluateAndApply()
                } else if (eventType == "posted" && pkg != null) {
                    triggerNotificationPulse()
                }
            }
        }
        activityMonitor.start()
        mediaMonitor.start()
        typingMonitor.start()
        evaluateAndApply()
    }

    fun stop() {
        pulseClearRunnable?.let { handler.removeCallbacks(it) }
        RumiNotificationListenerService.listenerCallback = null
        typingMonitor.stop()
        mediaMonitor.stop()
        activityMonitor.stop()
        animationController.release()
    }

    fun setSelfAppForeground(inSelfApp: Boolean) {
        activityMonitor.setSelfAppForeground(inSelfApp)
        if (!inSelfApp) {
            mediaMonitor.refreshPermissionsAndRebind()
            evaluateAndApply()
        }
    }

    fun refreshPreferences() {
        val dev = activityMonitor.getCurrentState()
        animationController.applyConfig(
            intensity = RumiPreferences.getAnimationIntensity(context),
            batteryFriendly = RumiPreferences.isBatteryFriendlyMode(context),
            screenOn = dev.screenOn
        )
        activityMonitor.scheduleNextUsageCheck(immediate = true)
        mediaMonitor.evaluateNow()
        evaluateAndApply()
    }

    fun reportInAppTyping(active: Boolean) {
        typingMonitor.handleFocusSignal(active, context.packageName)
    }

    fun triggerNotificationPulse() {
        if (!RumiPreferences.isNotificationReactions(context) || RumiPreferences.isGlobalQuietMode(context)) return
        notificationPulseActive = true
        pulseClearRunnable?.let { handler.removeCallbacks(it) }
        val clear = Runnable {
            notificationPulseActive = false
            evaluateAndApply()
        }
        pulseClearRunnable = clear
        handler.postDelayed(clear, 2600L)
        evaluateAndApply()
    }

    fun getCurrentDecision(): RumiBehaviourDecision = lastDecision

    fun buildContextStatusJson(): JSONObject {
        val dev = activityMonitor.getCurrentState()
        val media = mediaMonitor.getCurrentState()
        return JSONObject()
            .put("state", lastDecision.state.name)
            .put("expression", lastDecision.expression)
            .put("prop", lastDecision.prop)
            .put("pose", lastDecision.pose)
            .put("mediaKind", media.kind)
            .put("mediaPlaying", media.playing)
            .put("mediaPackage", media.packageName ?: "")
            .put("mediaTitle", media.trackTitle ?: "")
            .put("mediaArtist", media.trackArtist ?: "")
            .put("foregroundPackage", dev.foregroundPackage ?: "")
            .put("foregroundLabel", dev.foregroundLabel ?: "")
            .put("foregroundCategory", dev.foregroundCategory.key)
            .put("typingActive", typingActive)
            .put("charging", dev.charging)
            .put("lowBattery", dev.lowBattery)
            .put("screenOn", dev.screenOn)
    }

    fun evaluateAndApply() {
        val dev = activityMonitor.getCurrentState()
        val media = mediaMonitor.getCurrentState()
        val now = System.currentTimeMillis()
        val hour = Calendar.getInstance().get(Calendar.HOUR_OF_DAY)

        val activePkg = media.packageName?.takeIf { media.playing } ?: dev.foregroundPackage ?: typingPackage
        val profile = RumiPreferences.getProfileForPackage(context, activePkg)

        val snapshot = RumiContextSnapshot(
            mediaKind = media.kind,
            mediaPlaying = media.playing,
            mediaPausedRecently = media.pausedRecently,
            mediaPackage = media.packageName,
            mediaTitle = media.trackTitle,
            mediaArtist = media.trackArtist,
            foregroundPackage = dev.foregroundPackage,
            foregroundCategory = dev.foregroundCategory,
            appSwitchedRecently = dev.appSwitchedRecently,
            typingActive = typingActive,
            typingDurationMs = typingDurationMs,
            notificationPulseActive = notificationPulseActive,
            charging = dev.charging,
            lowBattery = dev.lowBattery,
            hourOfDay = hour,
            inactiveMs = now - dev.lastUserActivityAtMs,
            userSleeping = RumiPreferences.isSleeping(context),
            nowMs = now
        )

        val policy = RumiContextPolicy(
            contextAwarenessEnabled = RumiPreferences.isContextAwarenessEnabled(context),
            animationIntensity = RumiPreferences.getAnimationIntensity(context),
            globalQuietMode = RumiPreferences.isGlobalQuietMode(context),
            batteryFriendlyMode = RumiPreferences.isBatteryFriendlyMode(context),
            quietStartHour = RumiPreferences.getQuietStartHour(context),
            quietEndHour = RumiPreferences.getQuietEndHour(context),
            musicReactions = RumiPreferences.isMusicReactions(context),
            videoReactions = RumiPreferences.isVideoReactions(context),
            typingReactions = RumiPreferences.isTypingReactions(context),
            browsingReactions = RumiPreferences.isBrowsingReactions(context),
            gamingReactions = RumiPreferences.isGamingReactions(context),
            readingReactions = RumiPreferences.isReadingReactions(context),
            chargingReactions = RumiPreferences.isChargingReactions(context),
            notificationReactions = RumiPreferences.isNotificationReactions(context),
            nightBehaviour = RumiPreferences.isNightBehaviour(context),
            appProfile = profile
        )

        val decision = RumiContextEngine.evaluate(snapshot, policy)
        val hideChanged = decision.shouldHideForApp != lastDecision.shouldHideForApp
        val trackChanged = media.trackChangedToken != lastTrackToken
        lastTrackToken = media.trackChangedToken
        lastDecision = decision

        if (hideChanged) {
            onAppVisibilityChanged(decision.shouldHideForApp)
        }
        if (!decision.shouldHideForApp && dev.screenOn) {
            animationController.applyDecision(decision, trackChanged)
        }
        onStatusUpdated()
    }
}
