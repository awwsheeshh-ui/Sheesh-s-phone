package com.awwsheeshh.rumi.ai

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The gate's sequencing rules, tested on a JVM.
 *
 * These particular rules earned their tests by killing the app. Returning tool
 * results from inside the callback that reported the tool call put two native
 * calls on one `Conversation` handle, which is a segfault in
 * `liblitertlm_jni.so`: no exception, no stack trace, no report — the process
 * simply ended. Restoring the host callback from the holder instead of from the
 * value captured at attach time stacked one probe per phase and replayed every
 * event into all the earlier phases.
 *
 * Neither failure can be reproduced in a unit test, because neither needs the
 * native library to be *wrong* — only to be called in the wrong order. So the
 * order is what is asserted here.
 */
class RumiAiGateSequenceTest {

    private val ANSWER_NOW = RumiAiGateSequence.ToolTurn.Decision.ANSWER_NOW
    private val FINISHED = RumiAiGateSequence.ToolTurn.Decision.FINISHED
    private val RECORD = RumiAiGateSequence.ToolTurn.Decision.RECORD
    private val IGNORE = RumiAiGateSequence.ToolTurn.Decision.IGNORE

    // ------------------------------------------------------- tool turn order

    @Test
    fun aToolCallSeenMidStreamNeverAuthorizesSendingResults() {
        val turn = RumiAiGateSequence.ToolTurn()
        turn.begin()
        // This is the call that used to be answered immediately, mid-decode.
        assertEquals(RECORD, turn.noteToolCall(listOf("get_current_date_time")))
        assertFalse("the turn is still running; nothing may be sent yet", turn.awaitingFinalAnswer)
        assertEquals(RumiAiGateSequence.ToolTurn.State.AWAITING_TURN, turn.state)
    }

    @Test
    fun resultsAreAuthorizedOnlyOnceTheRequestingTurnEnds() {
        val turn = RumiAiGateSequence.ToolTurn()
        turn.begin()
        turn.noteToolCall(listOf("get_current_date_time"))
        assertEquals(ANSWER_NOW, turn.endTurn())
        assertTrue(turn.awaitingFinalAnswer)
        // The model's final answer ends the step; a third turn is never opened.
        assertEquals(FINISHED, turn.endTurn())
        assertEquals(RumiAiGateSequence.ToolTurn.State.COMPLETE, turn.state)
    }

    @Test
    fun aTurnThatAsksForNoToolFinishesImmediately() {
        val turn = RumiAiGateSequence.ToolTurn()
        turn.begin()
        turn.noteText("Hello! I am Rumi.")
        assertEquals(FINISHED, turn.endTurn())
        assertFalse(turn.sawToolCall)
        assertFalse(turn.awaitingFinalAnswer)
    }

    @Test
    fun eventsOutsideATurnAreIgnored() {
        val turn = RumiAiGateSequence.ToolTurn()
        assertEquals(IGNORE, turn.endTurn())
        assertEquals(IGNORE, turn.noteToolCall(listOf("get_device_info")))
        assertTrue("a tool call before begin() must not be recorded", turn.requestedTools.isEmpty())
    }

    @Test
    fun severalToolCallsInOneTurnAreAllRecordedInOrder() {
        val turn = RumiAiGateSequence.ToolTurn()
        turn.begin()
        turn.noteToolCall(listOf("get_current_date_time"))
        turn.noteToolCall(listOf("list_reminders", "get_focus_status"))
        assertEquals(
            listOf("get_current_date_time", "list_reminders", "get_focus_status"),
            turn.requestedTools
        )
        assertEquals(ANSWER_NOW, turn.endTurn())
    }

    @Test
    fun beginClearsThePreviousTurn() {
        val turn = RumiAiGateSequence.ToolTurn()
        turn.begin()
        turn.noteToolCall(listOf("get_device_info"))
        turn.noteText("first turn")
        turn.endTurn()
        turn.begin()
        assertTrue(turn.requestedTools.isEmpty())
        assertEquals("", turn.turnText)
        assertEquals(RumiAiGateSequence.ToolTurn.State.AWAITING_TURN, turn.state)
    }

    @Test
    fun textIsAttributedToWhicheverTurnIsOpen() {
        val turn = RumiAiGateSequence.ToolTurn()
        turn.begin()
        turn.noteText("let me check. ")
        turn.noteToolCall(listOf("get_current_date_time"))
        turn.endTurn()
        turn.noteText("It is 4 pm.")
        assertEquals("let me check. ", turn.turnText)
        assertEquals("It is 4 pm.", turn.finalText)
    }

    @Test
    fun aFailureEndsTheTurnWithoutAuthorizingAnything() {
        val turn = RumiAiGateSequence.ToolTurn()
        turn.begin()
        turn.noteToolCall(listOf("get_current_date_time"))
        turn.fail()
        assertEquals(IGNORE, turn.endTurn())
        assertFalse(turn.awaitingFinalAnswer)
    }

    // ------------------------------------------------------- probe restoration

    /** Stand-in for the controller's single callback slot. */
    private class Slot {
        var current: Any? = null
        val installs = mutableListOf<Any?>()
        fun set(value: Any?) {
            current = value
            installs += value
        }
    }

    @Test
    fun detachRestoresTheHostCapturedAtAttachNotTheProbeItInstalled() {
        val slot = Slot()
        val host = Any()
        slot.set(host)
        val scope = RumiAiGateSequence.ProbeScope<Any>(current = { slot.current }, install = { slot.set(it) })
        val probe = Any()
        assertTrue(scope.attach { probe })
        assertSame(probe, slot.current)
        scope.detach()
        // The bug: restoring `current()` here would hand back the probe itself,
        // leaving the phase permanently installed over the host.
        assertSame(host, slot.current)
    }

    @Test
    fun eightPhasesLeaveTheHostCallbackNotAStackOfProbes() {
        val slot = Slot()
        val host = Any()
        slot.set(host)
        val scope = RumiAiGateSequence.ProbeScope<Any>(current = { slot.current }, install = { slot.set(it) })
        repeat(8) { phase ->
            assertTrue("phase $phase must be able to attach", scope.attach { "probe$phase" })
            scope.detach()
        }
        assertSame(host, slot.current)
        // One install per attach plus one per detach, and nothing left behind.
        assertEquals(17, slot.installs.size)
    }

    @Test
    fun aSecondAttachIsRefusedRatherThanNested() {
        val slot = Slot()
        val host = Any()
        slot.set(host)
        val scope = RumiAiGateSequence.ProbeScope<Any>(current = { slot.current }, install = { slot.set(it) })
        assertTrue(scope.attach { "outer" })
        assertFalse("nesting would leave a stale phase reacting to later events", scope.attach { "inner" })
        assertEquals("outer", slot.current)
        scope.detach()
        assertSame(host, slot.current)
    }

    @Test
    fun scopedRestoresTheHostEvenWhenThePhaseThrows() {
        val slot = Slot()
        val host = Any()
        slot.set(host)
        val scope = RumiAiGateSequence.ProbeScope<Any>(current = { slot.current }, install = { slot.set(it) })
        val thrown = try {
            scope.scoped({ "probe" }) { throw IllegalStateException("phase blew up") }
            null
        } catch (t: Throwable) {
            t
        }
        assertTrue(thrown is IllegalStateException)
        assertSame("a throwing phase must not leave its probe installed", host, slot.current)
        assertFalse(scope.isAttached)
    }

    @Test
    fun scopedReturnsThePhaseResult() {
        val slot = Slot()
        val scope = RumiAiGateSequence.ProbeScope<Any>(current = { slot.current }, install = { slot.set(it) })
        assertEquals(true, scope.scoped({ "probe" }) { true })
        assertEquals(false, scope.scoped({ "probe" }) { false })
    }

    // --------------------------------------------------------------- verdict

    @Test
    fun passingRequiresEveryPhaseAndATeardownThatRan() {
        val ok = listOf(true, true, true, true, true, true, true, true)
        val skipped = List(8) { false }
        assertTrue(RumiAiGateSequence.verdict(ok, skipped, releaseRan = true))
    }

    @Test
    fun aGateThatDiedBeforeTeardownNeverPasses() {
        // Seven green phases and then the process ended: that is not a pass.
        val ok = listOf(true, true, true, true, true, true, true)
        val skipped = List(7) { false }
        assertFalse(RumiAiGateSequence.verdict(ok, skipped, releaseRan = false))
    }

    @Test
    fun oneFailedPhaseFailsTheRun() {
        val ok = listOf(true, true, false, true, true, true, true, true)
        val skipped = List(8) { false }
        assertFalse(RumiAiGateSequence.verdict(ok, skipped, releaseRan = true))
    }

    @Test
    fun aSkippedDownloadCountsAsSuccessButAFailedTeardownDoesNot() {
        val ok = listOf(true, false, true, true, true, true, true, false)
        val skipped = listOf(false, true, false, false, false, false, false, false)
        // The download was skipped (the model was already present), and the
        // teardown failed: not a pass.
        assertFalse(RumiAiGateSequence.verdict(ok, skipped, releaseRan = false))
    }

    @Test
    fun aRunWithNoPhasesAtAllIsAFailure() {
        assertFalse(RumiAiGateSequence.verdict(emptyList(), emptyList(), releaseRan = false))
    }

    // ----------------------------------------------------------------- plans

    @Test
    fun theOnlinePlanRunsInTheDocumentedOrder() {
        assertEquals(
            listOf(
                "preflight_native_library",
                "download_model",
                "verify_checksum",
                "model_info",
                "initialize_engine",
                "conversation",
                "tool_call",
                "release_resources"
            ),
            RumiAiGateSequence.ONLINE_PHASES.map { it.name }
        )
    }

    @Test
    fun theOfflinePlanCannotDownloadAndAssertsTheNetworkIsDown() {
        val names = RumiAiGateSequence.OFFLINE_PHASES.map { it.name }
        assertFalse("the offline plan must not download", names.contains("download_model"))
        assertTrue(names.contains("offline_assertion"))
        assertTrue(names.contains("offline_release"))
        // The assertion has to come before anything that could use the network.
        assertTrue(names.indexOf("offline_assertion") < names.indexOf("initialize_engine"))
    }

    @Test
    fun everyPhaseHasALabelTheScreenCanShow() {
        for (phase in RumiAiGateSequence.ONLINE_PHASES + RumiAiGateSequence.OFFLINE_PHASES) {
            val label = RumiAiGateSequence.labelFor(phase.name)
            assertTrue("$label is not a human-readable label", label.isNotBlank())
            assertFalse("the label must not be the raw phase name: $label", label == phase.name)
            assertFalse("the label must not contain an underscore: $label", label.contains('_'))
        }
    }

    @Test
    fun anUnknownPhaseStillGetsAUsableLabelAndNoIndex() {
        assertEquals("gate_aborted", RumiAiGateSequence.labelFor("gate_aborted"))
        assertEquals(-1, RumiAiGateSequence.indexOf("gate_aborted", offline = false))
    }

    @Test
    fun phaseIndexesMatchTheirPlan() {
        assertEquals(0, RumiAiGateSequence.indexOf("preflight_native_library", offline = false))
        assertEquals(4, RumiAiGateSequence.indexOf("initialize_engine", offline = false))
        assertEquals(7, RumiAiGateSequence.indexOf("release_resources", offline = false))
        assertEquals(1, RumiAiGateSequence.indexOf("offline_assertion", offline = true))
        assertEquals(5, RumiAiGateSequence.indexOf("offline_release", offline = true))
    }

    @Test
    fun plansForPicksTheRightPlan() {
        assertSame(RumiAiGateSequence.ONLINE_PHASES, RumiAiGateSequence.phasesFor(offline = false))
        assertSame(RumiAiGateSequence.OFFLINE_PHASES, RumiAiGateSequence.phasesFor(offline = true))
    }

    @Test
    fun phaseNamesAreUniqueWithinEachPlan() {
        for (plan in listOf(RumiAiGateSequence.ONLINE_PHASES, RumiAiGateSequence.OFFLINE_PHASES)) {
            assertEquals(plan.size, plan.map { it.name }.distinct().size)
        }
    }

    /**
     * The screen narrates the run the operator is watching. A GPU gate run must
     * not be described as a CPU run, and must not promise acceleration the
     * engine may not deliver - it can fall back. Every other phase is unaffected
     * by the backend choice, and an unknown phase still falls back to its name
     * rather than inventing a label.
     */
    @Test
    fun initializeLabelNamesTheSelectedBackendWithoutPromisingIt() {
        assertEquals(
            "Initializing the CPU engine",
            RumiAiGateSequence.labelFor("initialize_engine", "cpu")
        )
        assertEquals(
            "Initializing the CPU engine",
            RumiAiGateSequence.labelFor("initialize_engine", null)
        )
        val gpu = RumiAiGateSequence.labelFor("initialize_engine", "gpu")
        assertTrue("a GPU run is narrated as GPU: $gpu", gpu.startsWith("Initializing the GPU engine"))
        assertTrue("and states the fallback: $gpu", gpu.contains("falls back to CPU"))
        assertFalse("no promise of acceleration: $gpu", gpu.contains("accelerat"))
    }

    @Test
    fun backendPreferenceOnlyChangesTheInitializeLabel() {
        for (phase in RumiAiGateSequence.ONLINE_PHASES + RumiAiGateSequence.OFFLINE_PHASES) {
            if (phase.name == "initialize_engine") continue
            assertEquals(
                "phase ${phase.name} must not depend on the backend choice",
                RumiAiGateSequence.labelFor(phase.name),
                RumiAiGateSequence.labelFor(phase.name, "gpu")
            )
        }
        // A known phase keeps the label the screen shows, whatever the backend.
        assertEquals("Verifying checksum", RumiAiGateSequence.labelFor("verify_checksum", "gpu"))
        // A phase only a partial run can produce has no entry in either plan, so
        // its name is the label rather than an invented sentence.
        assertEquals("invented_phase", RumiAiGateSequence.labelFor("invented_phase", "gpu"))
        assertEquals("invented_phase", RumiAiGateSequence.labelFor("invented_phase"))
    }
}
