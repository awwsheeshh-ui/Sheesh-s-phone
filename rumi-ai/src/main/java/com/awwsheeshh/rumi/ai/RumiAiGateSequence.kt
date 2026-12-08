package com.awwsheeshh.rumi.ai

/**
 * The gate's sequencing rules, kept free of Android and LiteRT-LM types.
 *
 * These live apart from [RumiAiAcceptanceTest] because two of them, once broken,
 * did not throw — they killed the process:
 *
 *  - returning tool results while the previous turn was still decoding put two
 *    native calls on one `Conversation` handle, which is a segfault in
 *    `liblitertlm_jni.so` rather than a catchable exception;
 *  - restoring the host callback from `controller.currentCallback()` handed back
 *    the wrapper that had just been installed, so every phase left another layer
 *    behind and replayed each event into all the earlier phases' probes.
 *
 * A crash leaves no stack trace in a JVM test, so the ordering itself is what
 * gets tested. Nothing here imports `android.*` or `com.google.ai.edge.*`.
 */
object RumiAiGateSequence {

    /** One gate step, with the label the screen shows while it runs. */
    data class Phase(val name: String, val label: String)

    /**
     * The online gate, in execution order.
     *
     * The order is load-bearing: verifying the checksum before initializing
     * means a corrupt artifact is reported as a checksum failure instead of a
     * native crash, and releasing resources last is the phase that proves the
     * teardown path works.
     */
    val ONLINE_PHASES: List<Phase> = listOf(
        Phase("preflight_native_library", "Checking the native library"),
        Phase("download_model", "Downloading the pinned model"),
        Phase("verify_checksum", "Verifying checksum"),
        Phase("model_info", "Reading model capabilities"),
        Phase("initialize_engine", "Initializing the CPU engine"),
        Phase("conversation", "Running the test prompt"),
        Phase("tool_call", "Testing the read-only tool call"),
        Phase("release_resources", "Releasing resources")
    )

    /** The offline gate. It cannot download, so it proves inference with no network. */
    val OFFLINE_PHASES: List<Phase> = listOf(
        Phase("preflight_native_library", "Checking the native library"),
        Phase("offline_assertion", "Checking that the network is really down"),
        Phase("initialize_engine", "Initializing the CPU engine"),
        Phase("offline_conversation", "Running the test prompt offline"),
        Phase("offline_tool_call", "Testing the read-only tool call offline"),
        Phase("offline_release", "Releasing resources")
    )

    fun phasesFor(offline: Boolean): List<Phase> = if (offline) OFFLINE_PHASES else ONLINE_PHASES

    /** The label for a phase name, including ones only a partial run can produce. */
    fun labelFor(name: String): String = labelFor(name, null)

    /**
     * The same label, naming the backend the run actually asked for.
     *
     * The static plan says "CPU" because CPU is the default and the only proven
     * path. A run with GPU selected must not be narrated as a CPU run - and must
     * not promise acceleration either, because the engine may fall back. So the
     * GPU wording states the fallback in the same breath.
     */
    fun labelFor(name: String, backendPref: String?): String {
        val base = (ONLINE_PHASES + OFFLINE_PHASES).firstOrNull { it.name == name }?.label ?: name
        if (name != "initialize_engine" || backendPref != "gpu") return base
        return "Initializing the GPU engine (falls back to CPU if it cannot start)"
    }

    /**
     * Where a phase sits in its run, or -1 when it is not part of it.
     *
     * `run()` stops early on a hard failure, so a short run is normal and the
     * progress bar must not claim more steps than the run will reach.
     */
    fun indexOf(name: String, offline: Boolean): Int = phasesFor(offline).indexOfFirst { it.name == name }

    /**
     * Decides when tool results may go back to the model.
     *
     * `Conversation.sendMessageAsync` returns immediately and the native decode
     * continues on the library's own thread, so the conversation stays busy
     * until `onDone` arrives. With `automaticToolCalling = false` the library
     * forwards the tool-call message to the app callback and then ends the turn
     * — the response is the *next* message, never something sent from inside the
     * callback that reported the call.
     *
     * [Decision.ANSWER_NOW] is therefore handed out exactly once, from [endTurn]
     * and never from [noteToolCall].
     */
    class ToolTurn {

        enum class State { IDLE, AWAITING_TURN, AWAITING_FINAL_ANSWER, COMPLETE }

        enum class Decision {
            /** A tool call was seen mid-stream. Record it; the turn is still running. */
            RECORD,

            /** The turn ended asking for tools. They may now be executed and returned. */
            ANSWER_NOW,

            /** The step is over: either the final answer arrived, or no tool was requested. */
            FINISHED,

            /** An event arrived outside any turn. */
            IGNORE
        }

        var state: State = State.IDLE
            private set

        /** Tools the model asked for, in the order it asked. */
        val requestedTools: MutableList<String> = mutableListOf()

        /** Text from the turn that requested the tools. */
        var turnText: String = ""
            private set

        /** Text from the turn that answered them. */
        var finalText: String = ""
            private set

        fun begin() {
            state = State.AWAITING_TURN
            requestedTools.clear()
            turnText = ""
            finalText = ""
        }

        /**
         * Records a requested tool call without acting on it.
         *
         * Deliberately returns nothing actionable: acting here is what crashed
         * the app, because the decode that produced this call is still running.
         */
        fun noteToolCall(names: List<String>): Decision {
            if (state != State.AWAITING_TURN) return Decision.IGNORE
            requestedTools += names
            return Decision.RECORD
        }

        /** Accumulates streamed text into whichever turn is open. */
        fun noteText(text: String) {
            when (state) {
                State.AWAITING_TURN -> turnText += text
                State.AWAITING_FINAL_ANSWER -> finalText += text
                else -> Unit
            }
        }

        /** Ends the open turn and says what may happen next. */
        fun endTurn(): Decision = when (state) {
            State.AWAITING_TURN ->
                if (requestedTools.isEmpty()) {
                    state = State.COMPLETE
                    Decision.FINISHED
                } else {
                    state = State.AWAITING_FINAL_ANSWER
                    Decision.ANSWER_NOW
                }
            State.AWAITING_FINAL_ANSWER -> {
                state = State.COMPLETE
                Decision.FINISHED
            }
            else -> Decision.IGNORE
        }

        /** True only while the model owes a final answer to returned tool results. */
        val awaitingFinalAnswer: Boolean get() = state == State.AWAITING_FINAL_ANSWER

        /** True once the model asked for at least one tool. */
        val sawToolCall: Boolean get() = requestedTools.isNotEmpty()

        fun fail() {
            state = State.COMPLETE
        }
    }

    /**
     * Installs a phase probe over the host callback and restores the host
     * afterwards.
     *
     * The restore value is captured at attach time. Reading it back from the
     * holder at detach time returns the probe itself, which is how the old code
     * stacked one wrapper per phase and never unwound them.
     *
     * A second attach while one is active is refused rather than nested: phases
     * run one at a time, and a stack of live probes means stale phases react to
     * events they no longer own.
     */
    class ProbeScope<C>(
        private val current: () -> C?,
        private val install: (C?) -> Unit
    ) {
        private var saved: C? = null
        private var attached = false

        val isAttached: Boolean get() = attached

        fun attach(wrap: (C?) -> C): Boolean {
            if (attached) return false
            saved = current()
            attached = true
            install(wrap(saved))
            return true
        }

        /** Restores exactly what was current when [attach] ran. Idempotent. */
        fun detach() {
            if (!attached) return
            attached = false
            val restore = saved
            saved = null
            install(restore)
        }

        /** Runs [body] with a probe attached, always restoring afterwards. */
        fun <T> scoped(wrap: (C?) -> C, body: () -> T): T {
            val mine = attach(wrap)
            try {
                return body()
            } finally {
                if (mine) detach()
            }
        }
    }

    /**
     * Derives the gate verdict from its phases.
     *
     * Passing requires every phase to have succeeded (skipped counts as
     * succeeded — an already-downloaded model is not a failure) *and* the
     * release phase to have run, so a gate that died before teardown can never
     * report PASSED. A run with no phases at all is a failure, not a pass.
     */
    fun verdict(phaseOk: List<Boolean>, phaseSkipped: List<Boolean>, releaseRan: Boolean): Boolean {
        if (phaseOk.isEmpty()) return false
        for (i in phaseOk.indices) {
            if (!phaseOk[i] && !phaseSkipped.getOrElse(i) { false }) return false
        }
        return releaseRan
    }
}
