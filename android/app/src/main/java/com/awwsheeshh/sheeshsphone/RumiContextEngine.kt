package com.awwsheeshh.sheeshsphone

enum class RumiContextState(val priority: Int) {
    NOTIFICATION_RECEIVED(95),
    TYPING(85),
    VIDEO_PLAYING(80),
    VIDEO_PAUSED(75),
    MUSIC_PLAYING(70),
    MUSIC_PAUSED(65),
    GAMING(55),
    READING(50),
    MESSAGING(45),
    BROWSING(40),
    APP_SWITCHING(35),
    LOW_BATTERY(30),
    CHARGING(25),
    NIGHT_IDLE(20),
    IDLE(10)
}

data class RumiContextSnapshot(
    val mediaKind: String = "none", // "none" | "music" | "video"
    val mediaPlaying: Boolean = false,
    val mediaPausedRecently: Boolean = false,
    val mediaPackage: String? = null,
    val mediaTitle: String? = null,
    val mediaArtist: String? = null,
    val foregroundPackage: String? = null,
    val foregroundCategory: RumiAppCategory = RumiAppCategory.OTHER,
    val appSwitchedRecently: Boolean = false,
    val typingActive: Boolean = false,
    val typingDurationMs: Long = 0L,
    val notificationPulseActive: Boolean = false,
    val charging: Boolean = false,
    val lowBattery: Boolean = false,
    val hourOfDay: Int = 12,
    val inactiveMs: Long = 0L,
    val userSleeping: Boolean = false,
    val manualReactionUntilMs: Long = 0L,
    val nowMs: Long = 0L
)

data class RumiContextPolicy(
    val contextAwarenessEnabled: Boolean = true,
    val animationIntensity: String = "normal",
    val globalQuietMode: Boolean = false,
    val batteryFriendlyMode: Boolean = false,
    val quietStartHour: Int = 23,
    val quietEndHour: Int = 6,
    val musicReactions: Boolean = true,
    val videoReactions: Boolean = true,
    val typingReactions: Boolean = true,
    val browsingReactions: Boolean = true,
    val gamingReactions: Boolean = true,
    val readingReactions: Boolean = true,
    val chargingReactions: Boolean = true,
    val notificationReactions: Boolean = true,
    val nightBehaviour: Boolean = true,
    val appProfile: RumiAppProfile? = null
)

data class RumiBehaviourDecision(
    val state: RumiContextState,
    val expression: String,
    val prop: String, // "none" | "headphones" | "popcorn" | "book" | "cheer" | "cozy"
    val pose: String, // "float" | "sit" | "peek" | "cheer" | "curl"
    val priority: Int,
    val interruptible: Boolean,
    val shouldHideForApp: Boolean = false,
    val quietApplied: Boolean = false
)

object RumiContextEngine {

    fun isWithinNightHours(hour: Int, startHour: Int, endHour: Int): Boolean {
        val h = ((hour % 24) + 24) % 24
        val s = ((startHour % 24) + 24) % 24
        val e = ((endHour % 24) + 24) % 24
        return if (s == e) false
        else if (s < e) h in s until e
        else h >= s || h < e
    }

    fun evaluate(snapshot: RumiContextSnapshot, policy: RumiContextPolicy): RumiBehaviourDecision {
        val profile = policy.appProfile
        if (profile != null && profile.hideInApp) {
            return RumiBehaviourDecision(
                state = RumiContextState.IDLE,
                expression = "idle",
                prop = "none",
                pose = "float",
                priority = 0,
                interruptible = true,
                shouldHideForApp = true
            )
        }

        if (snapshot.userSleeping) {
            return RumiBehaviourDecision(
                state = RumiContextState.NIGHT_IDLE,
                expression = "sleeping",
                prop = "none",
                pose = "curl",
                priority = 100,
                interruptible = false,
                quietApplied = true
            )
        }

        val quiet = policy.globalQuietMode || (profile?.quietMode == true)
        val nightNow = policy.nightBehaviour && isWithinNightHours(snapshot.hourOfDay, policy.quietStartHour, policy.quietEndHour)

        if (!policy.contextAwarenessEnabled || (profile != null && !profile.enabled)) {
            return RumiBehaviourDecision(
                state = if (nightNow) RumiContextState.NIGHT_IDLE else RumiContextState.IDLE,
                expression = if (nightNow) "sleepy" else "idle",
                prop = "none",
                pose = if (nightNow) "sit" else "float",
                priority = RumiContextState.IDLE.priority,
                interruptible = true,
                quietApplied = quiet
            )
        }

        // Explicit per-app preferred behaviour override (when user customized a specific app)
        if (profile != null && profile.preferredBehaviour != "auto") {
            when (profile.preferredBehaviour) {
                "dance" -> if (policy.musicReactions) {
                    return RumiBehaviourDecision(RumiContextState.MUSIC_PLAYING, if (quiet) "happy" else "dance", "headphones", "float", 72, true, quietApplied = quiet)
                }
                "watch" -> if (policy.videoReactions) {
                    return RumiBehaviourDecision(RumiContextState.VIDEO_PLAYING, "happy", "popcorn", "sit", 72, true, quietApplied = quiet)
                }
                "peek" -> if (policy.typingReactions) {
                    return RumiBehaviourDecision(RumiContextState.TYPING, "mischievous", "none", "peek", 72, true, quietApplied = quiet)
                }
                "read" -> if (policy.readingReactions) {
                    return RumiBehaviourDecision(RumiContextState.READING, "idle", "book", "sit", 72, true, quietApplied = true)
                }
                "cheer" -> if (policy.gamingReactions) {
                    return RumiBehaviourDecision(RumiContextState.GAMING, if (quiet) "happy" else "happy", "cheer", "cheer", 72, true, quietApplied = quiet)
                }
                "quiet" -> {
                    return RumiBehaviourDecision(RumiContextState.IDLE, if (nightNow) "sleepy" else "idle", "none", "sit", 72, true, quietApplied = true)
                }
            }
        }

        // 1. Notification arrival pulse
        if (policy.notificationReactions && snapshot.notificationPulseActive && !quiet) {
            return RumiBehaviourDecision(
                state = RumiContextState.NOTIFICATION_RECEIVED,
                expression = "surprised",
                prop = "none",
                pose = "peek",
                priority = RumiContextState.NOTIFICATION_RECEIVED.priority,
                interruptible = true
            )
        }

        // 2. Typing detection (privacy-first focus state only)
        if (policy.typingReactions && snapshot.typingActive) {
            val expr = when {
                snapshot.typingDurationMs > 30_000L -> "sleepy"
                snapshot.typingDurationMs > 16_000L -> "bored"
                else -> "mischievous"
            }
            return RumiBehaviourDecision(
                state = RumiContextState.TYPING,
                expression = expr,
                prop = "none",
                pose = "peek",
                priority = RumiContextState.TYPING.priority,
                interruptible = true,
                quietApplied = quiet
            )
        }

        // 3. Video playback (MediaSession / video app)
        if (policy.videoReactions && snapshot.mediaKind == "video") {
            if (snapshot.mediaPlaying) {
                return RumiBehaviourDecision(
                    state = RumiContextState.VIDEO_PLAYING,
                    expression = if (quiet) "idle" else "happy",
                    prop = "popcorn",
                    pose = "sit",
                    priority = RumiContextState.VIDEO_PLAYING.priority,
                    interruptible = true,
                    quietApplied = quiet
                )
            }
            if (snapshot.mediaPausedRecently) {
                return RumiBehaviourDecision(
                    state = RumiContextState.VIDEO_PAUSED,
                    expression = "bored",
                    prop = "popcorn",
                    pose = "sit",
                    priority = RumiContextState.VIDEO_PAUSED.priority,
                    interruptible = true,
                    quietApplied = quiet
                )
            }
        }

        // 4. Music playback (any MediaSession or AudioManager fallback)
        if (policy.musicReactions && snapshot.mediaKind == "music") {
            if (snapshot.mediaPlaying) {
                return RumiBehaviourDecision(
                    state = RumiContextState.MUSIC_PLAYING,
                    expression = if (quiet) "happy" else "dance",
                    prop = "headphones",
                    pose = "float",
                    priority = RumiContextState.MUSIC_PLAYING.priority,
                    interruptible = true,
                    quietApplied = quiet
                )
            }
            if (snapshot.mediaPausedRecently) {
                return RumiBehaviourDecision(
                    state = RumiContextState.MUSIC_PAUSED,
                    expression = "surprised",
                    prop = "none",
                    pose = "float",
                    priority = RumiContextState.MUSIC_PAUSED.priority,
                    interruptible = true,
                    quietApplied = quiet
                )
            }
        }

        // 5. Foreground application category
        val effectiveCat = profile?.category ?: snapshot.foregroundCategory
        when (effectiveCat) {
            RumiAppCategory.GAMING -> if (policy.gamingReactions) {
                val inactiveGame = snapshot.inactiveMs > 45_000L
                return RumiBehaviourDecision(
                    state = RumiContextState.GAMING,
                    expression = if (inactiveGame) "bored" else if (quiet) "idle" else "happy",
                    prop = if (inactiveGame || quiet) "none" else "cheer",
                    pose = if (inactiveGame || quiet) "sit" else "cheer",
                    priority = RumiContextState.GAMING.priority,
                    interruptible = true,
                    quietApplied = quiet
                )
            }
            RumiAppCategory.READING -> if (policy.readingReactions) {
                return RumiBehaviourDecision(
                    state = RumiContextState.READING,
                    expression = if (nightNow) "sleepy" else "idle",
                    prop = "book",
                    pose = "sit",
                    priority = RumiContextState.READING.priority,
                    interruptible = true,
                    quietApplied = true
                )
            }
            RumiAppCategory.MESSAGING, RumiAppCategory.SOCIAL -> if (policy.typingReactions) {
                return RumiBehaviourDecision(
                    state = RumiContextState.MESSAGING,
                    expression = "mischievous",
                    prop = "none",
                    pose = "peek",
                    priority = RumiContextState.MESSAGING.priority,
                    interruptible = true,
                    quietApplied = quiet
                )
            }
            RumiAppCategory.BROWSER -> if (policy.browsingReactions) {
                return RumiBehaviourDecision(
                    state = RumiContextState.BROWSING,
                    expression = "idle",
                    prop = "book",
                    pose = "sit",
                    priority = RumiContextState.BROWSING.priority,
                    interruptible = true,
                    quietApplied = quiet
                )
            }
            else -> {}
        }

        // 6. App switching bounce
        if (snapshot.appSwitchedRecently && !quiet) {
            return RumiBehaviourDecision(
                state = RumiContextState.APP_SWITCHING,
                expression = "happy",
                prop = "none",
                pose = "float",
                priority = RumiContextState.APP_SWITCHING.priority,
                interruptible = true
            )
        }

        // 7. Battery & charging
        if (policy.chargingReactions && snapshot.lowBattery) {
            return RumiBehaviourDecision(
                state = RumiContextState.LOW_BATTERY,
                expression = "sad",
                prop = "none",
                pose = "sit",
                priority = RumiContextState.LOW_BATTERY.priority,
                interruptible = true,
                quietApplied = quiet
            )
        }
        if (policy.chargingReactions && snapshot.charging) {
            return RumiBehaviourDecision(
                state = RumiContextState.CHARGING,
                expression = if (nightNow) "sleepy" else "love",
                prop = "cozy",
                pose = "sit",
                priority = RumiContextState.CHARGING.priority,
                interruptible = true,
                quietApplied = quiet
            )
        }

        // 8. Night quiet idle
        if (nightNow) {
            return RumiBehaviourDecision(
                state = RumiContextState.NIGHT_IDLE,
                expression = "sleepy",
                prop = "none",
                pose = "sit",
                priority = RumiContextState.NIGHT_IDLE.priority,
                interruptible = true,
                quietApplied = true
            )
        }

        return RumiBehaviourDecision(
            state = RumiContextState.IDLE,
            expression = "idle",
            prop = "none",
            pose = "float",
            priority = RumiContextState.IDLE.priority,
            interruptible = true,
            quietApplied = quiet
        )
    }
}
