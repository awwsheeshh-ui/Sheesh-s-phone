package com.awwsheeshh.sheeshsphone

/**
 * Pure state machine for the floating overlay's lifecycle.
 *
 * The service used to infer "is Rumi on screen?" from non-null view fields.
 * That produced stuck overlays (fields were published before `addView`
 * succeeded, so a failed attach was never retried and the dead window kept
 * swallowing touches) and duplicate Rumis (a second attach on top of a
 * half-removed window). This class makes the invariants explicit and
 * unit-testable:
 *
 *  - [attached] becomes true only after a successful attach;
 *  - every teardown clears it, so a stale window can never look alive;
 *  - recovery is bounded and counted per attempt, not per detection, so a
 *    permanently broken window cannot loop;
 *  - a shutdown latch stops any queued task from reviving the overlay.
 */
class RumiOverlayLifecycle(val maxRecoveryAttempts: Int = DEFAULT_MAX_RECOVERY_ATTEMPTS) {

    enum class Action {
        /** The overlay is healthy: nothing to do. */
        NONE,

        /** Build the overlay now (fresh start, system restart, config change). */
        ATTACH,

        /** The window was lost or an attach failed: rebuild it (bounded). */
        REBUILD,

        /** A rebuild is already queued: do not queue another one. */
        WAIT,

        /** Recovery budget exhausted, or the service is shutting down. */
        GIVE_UP
    }

    var attached: Boolean = false
        private set

    var stopping: Boolean = false
        private set

    var recoveryAttempts: Int = 0
        private set

    var pendingRebuild: Boolean = false
        private set

    /** Called once per attach attempt, before any view is created. */
    fun onAttachStarted() {
        // A new attempt always starts from "not attached": the previous window
        // (if any) is removed first, so there is never more than one Rumi.
        attached = false
        pendingRebuild = false
    }

    /** The window was really added to the WindowManager. */
    fun onAttachSucceeded() {
        attached = true
        pendingRebuild = false
        recoveryAttempts = 0
    }

    /** `addView` threw: the service must not believe Rumi exists. */
    fun onAttachFailed(): Action {
        attached = false
        return requestRebuild()
    }

    /** Every teardown path (destroy, stop, re-attach) clears the attachment. */
    fun onDetached() {
        attached = false
    }

    /** A start intent arrived, possibly before a previous stopSelf finished. */
    fun onServiceStart(): Action {
        stopping = false
        pendingRebuild = false
        return if (attached) Action.NONE else Action.ATTACH
    }

    /**
     * The window reference exists but is no longer attached to a window, a
     * touch arrived on a dead view, or a layout update failed. Repeated
     * detections while a rebuild is queued do not consume the budget.
     */
    fun onWindowLost(): Action {
        attached = false
        return requestRebuild()
    }

    /** Periodic watchdog / configuration change check. */
    fun healthCheck(): Action {
        if (stopping) return Action.GIVE_UP
        if (attached) {
            recoveryAttempts = 0
            pendingRebuild = false
            return Action.NONE
        }
        if (pendingRebuild) return Action.WAIT
        return if (recoveryAttempts >= maxRecoveryAttempts) Action.GIVE_UP else Action.ATTACH
    }

    /** The service is being destroyed or stopped: nothing may revive the overlay. */
    fun onShutdown() {
        stopping = true
        attached = false
        pendingRebuild = false
    }

    private fun requestRebuild(): Action {
        if (stopping) return Action.GIVE_UP
        if (pendingRebuild) return Action.REBUILD
        if (recoveryAttempts >= maxRecoveryAttempts) return Action.GIVE_UP
        recoveryAttempts++
        pendingRebuild = true
        return Action.REBUILD
    }

    companion object {
        const val DEFAULT_MAX_RECOVERY_ATTEMPTS = 5
    }
}
