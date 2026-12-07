package com.awwsheeshh.sheeshsphone

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Regressions for the stuck / duplicated overlay.
 *
 * The service used to publish its view references before `addView` succeeded
 * and never cleared them on teardown, so a failed attach was never retried
 * (stuck, un-movable Rumi) and a second attach could stack on a stale window.
 */
class RumiOverlayLifecycleUnitTest {

    @Test
    fun `fresh service is not attached and asks for an attach`() {
        val lifecycle = RumiOverlayLifecycle()
        assertFalse(lifecycle.attached)
        assertEquals(RumiOverlayLifecycle.Action.ATTACH, lifecycle.onServiceStart())
    }

    @Test
    fun `failed attach never reports an attached overlay`() {
        val lifecycle = RumiOverlayLifecycle()
        lifecycle.onAttachStarted()
        assertFalse(lifecycle.attached)
        assertEquals(RumiOverlayLifecycle.Action.REBUILD, lifecycle.onAttachFailed())
        assertFalse("a failed addView must not leave the service believing Rumi exists", lifecycle.attached)
    }

    @Test
    fun `successful attach is the only way to become attached`() {
        val lifecycle = RumiOverlayLifecycle()
        lifecycle.onAttachStarted()
        lifecycle.onAttachSucceeded()
        assertTrue(lifecycle.attached)
        assertEquals(RumiOverlayLifecycle.Action.NONE, lifecycle.onServiceStart())
        assertEquals(RumiOverlayLifecycle.Action.NONE, lifecycle.healthCheck())
    }

    @Test
    fun `re-attach always starts from a clean slate so two Rumis cannot coexist`() {
        val lifecycle = RumiOverlayLifecycle()
        lifecycle.onAttachStarted()
        lifecycle.onAttachSucceeded()
        // attachOverlay() tears the old window down first
        lifecycle.onDetached()
        assertFalse(lifecycle.attached)
        lifecycle.onAttachStarted()
        lifecycle.onAttachSucceeded()
        assertTrue(lifecycle.attached)
        assertEquals(0, lifecycle.recoveryAttempts)
    }

    @Test
    fun `stale window detected by a touch schedules a rebuild`() {
        val lifecycle = RumiOverlayLifecycle()
        lifecycle.onAttachStarted()
        lifecycle.onAttachSucceeded()
        assertEquals(RumiOverlayLifecycle.Action.REBUILD, lifecycle.onWindowLost())
        assertFalse(lifecycle.attached)
        assertEquals(1, lifecycle.recoveryAttempts)
        assertTrue(lifecycle.pendingRebuild)
    }

    @Test
    fun `repeated detections while a rebuild is queued do not consume the budget`() {
        val lifecycle = RumiOverlayLifecycle(maxRecoveryAttempts = 2)
        repeat(10) { assertEquals(RumiOverlayLifecycle.Action.REBUILD, lifecycle.onWindowLost()) }
        assertEquals(1, lifecycle.recoveryAttempts)
        assertEquals("the watchdog must not queue a second rebuild", RumiOverlayLifecycle.Action.WAIT, lifecycle.healthCheck())
    }

    @Test
    fun `recovery gives up after the configured number of attempts`() {
        val lifecycle = RumiOverlayLifecycle(maxRecoveryAttempts = 3)
        // attempt 1: the lost window asks for a rebuild
        assertEquals(RumiOverlayLifecycle.Action.REBUILD, lifecycle.onWindowLost())
        // attempts 2 and 3: each failed rebuild asks for the next one
        lifecycle.onAttachStarted()
        assertEquals(RumiOverlayLifecycle.Action.REBUILD, lifecycle.onAttachFailed())
        lifecycle.onAttachStarted()
        assertEquals(RumiOverlayLifecycle.Action.REBUILD, lifecycle.onAttachFailed())
        // the budget is spent: no further rebuild may be queued, so a revoked
        // permission can never turn into an endless add/remove loop
        lifecycle.onAttachStarted()
        assertEquals(RumiOverlayLifecycle.Action.GIVE_UP, lifecycle.onAttachFailed())
        assertEquals(RumiOverlayLifecycle.Action.GIVE_UP, lifecycle.onWindowLost())
        assertEquals(RumiOverlayLifecycle.Action.GIVE_UP, lifecycle.healthCheck())
    }

    @Test
    fun `a successful rebuild restores a healthy overlay and resets the budget`() {
        val lifecycle = RumiOverlayLifecycle(maxRecoveryAttempts = 1)
        assertEquals(RumiOverlayLifecycle.Action.REBUILD, lifecycle.onWindowLost())
        lifecycle.onAttachStarted()
        lifecycle.onAttachSucceeded()
        assertTrue(lifecycle.attached)
        assertFalse(lifecycle.pendingRebuild)
        assertEquals(0, lifecycle.recoveryAttempts)
        assertEquals(RumiOverlayLifecycle.Action.NONE, lifecycle.healthCheck())
        // and it can recover again later
        assertEquals(RumiOverlayLifecycle.Action.REBUILD, lifecycle.onWindowLost())
    }

    @Test
    fun `shutdown stops queued tasks from reviving the overlay`() {
        val lifecycle = RumiOverlayLifecycle()
        lifecycle.onAttachStarted()
        lifecycle.onAttachSucceeded()
        lifecycle.onShutdown()
        assertTrue(lifecycle.stopping)
        assertFalse(lifecycle.attached)
        assertEquals(RumiOverlayLifecycle.Action.GIVE_UP, lifecycle.onWindowLost())
        assertEquals(RumiOverlayLifecycle.Action.GIVE_UP, lifecycle.onAttachFailed())
        assertEquals(RumiOverlayLifecycle.Action.GIVE_UP, lifecycle.healthCheck())
    }

    @Test
    fun `a new start intent after a stopSelf clears the shutdown latch`() {
        val lifecycle = RumiOverlayLifecycle()
        lifecycle.onShutdown()
        assertEquals(RumiOverlayLifecycle.Action.ATTACH, lifecycle.onServiceStart())
        assertFalse(lifecycle.stopping)
        lifecycle.onAttachStarted()
        lifecycle.onAttachSucceeded()
        assertTrue(lifecycle.attached)
    }

    @Test
    fun `service restart rebuilds exactly one overlay`() {
        // process death / START_STICKY restart: a brand new instance
        val restarted = RumiOverlayLifecycle()
        assertEquals(RumiOverlayLifecycle.Action.ATTACH, restarted.onServiceStart())
        restarted.onAttachStarted()
        restarted.onAttachSucceeded()
        assertTrue(restarted.attached)
        assertEquals(RumiOverlayLifecycle.Action.NONE, restarted.onServiceStart())
        assertEquals(RumiOverlayLifecycle.Action.NONE, restarted.healthCheck())
    }
}
