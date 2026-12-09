package com.awwsheeshh.rumi.ai;

import android.content.Context;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * Plain-Java facade over Rumi's on-device LiteRT-LM integration.
 *
 * <p><b>Why this class exists.</b> {@code litertlm-android:0.18.0} is compiled
 * with Kotlin 2.x, while {@code :app} still builds with Kotlin 1.9.22. A Kotlin
 * 1.9 compiler refuses to read Kotlin 2.x metadata on its compile path. Java
 * class files carry no Kotlin metadata, so {@code :app} can call this class
 * without {@code -Xskip-metadata-version-check} and without upgrading its own
 * toolchain.
 *
 * <p><b>The rule this file must not break:</b> no Kotlin type may appear in any
 * public signature here — not as a return type, not as a parameter, not as a
 * field. Everything crossing the boundary is a JDK type: {@code String},
 * {@code boolean}, {@code int}, {@code long}, {@code Map}, {@code List}, and the
 * Java interfaces declared below. {@link RumiAiController}, {@link
 * RumiAiRuntime}, {@link RumiAiTools} and every LiteRT-LM class stay inside this
 * module.
 *
 * <p><b>Threading.</b> Every operation is dispatched onto the module's single AI
 * thread; none of these methods block the caller. Results arrive on {@link
 * Callback}, invoked on that AI thread — never the caller's thread and not
 * guaranteed to be the main thread. Hosts must marshal to their own UI thread.
 *
 * <p><b>Single owner.</b> One controller exists per process, held privately
 * here. That is how LiteRT-LM's "one owner for Engine and Conversation, closed
 * exactly once" rule is enforced across the whole app: there is no way to obtain
 * a second handle on the engine.
 */
public final class RumiAiBridge {

    private RumiAiBridge() {}

    // ------------------------------------------------------------- events

    public static final String EVENT_STATE = "state";
    public static final String EVENT_DOWNLOAD_PROGRESS = "downloadProgress";
    public static final String EVENT_VERIFY = "verify";
    public static final String EVENT_MODEL_INFO = "modelInfo";
    public static final String EVENT_INITIALIZED = "initialized";
    public static final String EVENT_FIRST_TOKEN = "firstToken";
    public static final String EVENT_TOKEN = "token";
    public static final String EVENT_THOUGHT = "thought";
    public static final String EVENT_TOOL_CALL = "toolCall";
    public static final String EVENT_DONE = "done";
    public static final String EVENT_CANCELLED = "cancelled";
    public static final String EVENT_ERROR = "error";
    public static final String EVENT_CLOSED = "closed";
    public static final String EVENT_CONVERSATION_RESET = "conversationReset";
    public static final String EVENT_ACCEPTANCE = "acceptance";

    /**
     * Progress of a running acceptance gate: which phase is executing, its
     * index and total, and how each finished phase turned out.
     *
     * <p>Emitted before and after every phase, so a gate that runs for minutes
     * is never silent. Without it the screen had nothing to bind to and kept
     * showing {@code GATE: NOT RUN} while the run was in flight.
     */
    public static final String EVENT_GATE_PROGRESS = "gateProgress";

    // ------------------------------------------------------------- states

    public static final String STATE_IDLE = "idle";
    public static final String STATE_DOWNLOADING = "downloading";
    public static final String STATE_VERIFYING = "verifying";
    public static final String STATE_INITIALIZING = "initializing";
    public static final String STATE_READY = "ready";
    public static final String STATE_GENERATING = "generating";
    public static final String STATE_CLOSING = "closing";
    public static final String STATE_CLOSED = "closed";
    public static final String STATE_FAILED = "failed";

    // -------------------------------------------------------- gate states

    /** The acceptance gate has not run on this install. */
    public static final String GATE_NOT_RUN = "not_run";

    /** A gate run is in flight. */
    public static final String GATE_RUNNING = "running";

    /** The last gate run passed every phase. */
    public static final String GATE_PASSED = "passed";

    /** The last gate run did not pass. */
    public static final String GATE_FAILED = "failed";

    // ---------------------------------------------------------- interfaces

    /**
     * Receives bridge events. Implementations must be cheap: {@link
     * #EVENT_TOKEN} fires once per streamed token.
     */
    public interface Callback {
        /**
         * @param event   one of the {@code EVENT_*} constants
         * @param payload event data; never null
         */
        void onEvent(String event, Map<String, Object> payload);
    }

    /**
     * Supplies the read-only data the model's tools may return.
     *
     * <p>Every method must be side-effect free. The tool set is read-only by
     * design: an unvalidated quantized model must not be able to change app
     * state through a hallucinated argument.
     */
    public interface DataProvider {
        Map<String, String> currentDateTime();

        List<Map<String, Object>> openTasks();

        List<Map<String, Object>> goals();

        List<Map<String, Object>> habits();

        List<Map<String, Object>> publicMemories();

        Map<String, Object> studyToday();

        Map<String, Object> dailyCheckInState();

        List<Map<String, Object>> reminders();

        Map<String, Object> focusStatus();

        Map<String, Object> companionStatus();

        Map<String, Object> deviceInfo();
    }

    /** Result of a validated tool execution, as JSON text. */
    public static final class ToolOutcome {
        public final boolean ok;
        public final String json;
        public final String error;

        public ToolOutcome(boolean ok, String json, String error) {
            this.ok = ok;
            this.json = json == null ? "" : json;
            this.error = error == null ? "" : error;
        }
    }

    // ------------------------------------------------------------ lifecycle

    /** Registers the single event callback. Pass null to unregister. */
    public static void setCallback(Context context, Callback callback) {
        internal(context).setCallback(callback);
    }

    /** Registers the host's read-only data source for tool calls. */
    public static void setDataProvider(Context context, DataProvider provider) {
        internal(context).setDataProvider(provider);
    }

    /**
     * State, pinned model manifest, storage and ABI facts.
     *
     * <p>Keys include {@code state}, {@code initialized}, {@code generating},
     * {@code backend}, {@code downloaded}, {@code modelBytesOnDisk},
     * {@code expectedBytes}, {@code availableBytes}, {@code requiredFreeBytes},
     * {@code nativeLibraryAvailable}, {@code primaryAbi}, {@code abis},
     * {@code tools}, every key from {@link #gateStatus}, plus every key from
     * {@link #modelManifest}.
     */
    public static Map<String, Object> status(Context context) {
        return internal(context).status();
    }

    /**
     * Where the acceptance gate is right now.
     *
     * <p>Keys: {@code gate} (one of {@link #GATE_NOT_RUN}, {@link #GATE_RUNNING},
     * {@link #GATE_PASSED}, {@link #GATE_FAILED}), {@code gatePhase},
     * {@code gatePhaseLabel}, {@code gatePhaseIndex}, {@code gatePhaseCount},
     * {@code gateOffline}, {@code gateElapsedMillis}.
     *
     * <p>A screen that reopens mid-run reads this to put itself back into the
     * running state instead of offering a second, refused run.
     */
    public static Map<String, Object> gateStatus(Context context) {
        return internal(context).gateStatus();
    }

    /** The pinned artifact facts: runtime version, repo, revision, size, SHA-256. */
    public static Map<String, Object> modelManifest(Context context) {
        return internal(context).manifest();
    }

    /** Detected device facts. The SoC is read, never inferred. */
    public static Map<String, String> deviceFacts() {
        return RumiAiRuntime.Companion.deviceFacts();
    }

    /**
     * Whether the pinned LiteRT-LM JNI library loads on this device's ABI.
     *
     * <p>False means unsupported here (for example an ABI the artifact does not
     * ship). Check this before downloading 2.59 GB.
     */
    public static boolean isNativeLibraryAvailable(Context context) {
        return internal(context).nativeLibraryAvailable();
    }

    // ------------------------------------------------------------- download

    /** Starts or resumes the pinned, checksum-verified model download. */
    public static void downloadModel(Context context) {
        internal(context).downloadModel();
    }

    /** Cancels an in-flight download. The partial file is kept for resuming. */
    public static void cancelDownload(Context context) {
        internal(context).cancelDownload();
    }

    /** Re-verifies the stored artifact against the pinned SHA-256 and size. */
    public static void verifyModel(Context context) {
        internal(context).verifyModel();
    }

    /** Reads model capabilities (function calling, context, min runtime). */
    public static void inspectModel(Context context) {
        internal(context).inspectModel();
    }

    /** Closes the engine and deletes the model. Returns true on success. */
    public static boolean deleteModel(Context context) {
        return internal(context).deleteModel();
    }

    // --------------------------------------------------------------- engine

    /**
     * Initializes Engine + Conversation on the CPU backend.
     *
     * <p>GPU is deliberately not attempted: a generic GPU delegate does not
     * support every Gemma bundle, and the GPU artifact is a different file. The
     * CPU path is the one that must keep working.
     *
     * @param maxNumTokens KV-cache/context cap; 0 or less uses the default
     * @param threadCount  CPU threads; 0 or less uses the documented default
     */
    public static void initialize(Context context, int maxNumTokens, int threadCount) {
        internal(context).initialize(maxNumTokens, threadCount);
    }

    /** Closes Conversation then Engine, exactly once. Safe to call repeatedly. */
    public static void close(Context context) {
        internal(context).close();
    }

    // ----------------------------------------------------------- generation

    /**
     * Sends one user turn. Tokens stream as {@link #EVENT_TOKEN}; completion
     * arrives as {@link #EVENT_DONE}; a requested tool call arrives as {@link
     * #EVENT_TOOL_CALL} and is <em>not</em> executed automatically.
     */
    public static void send(Context context, String text, int maxOutputTokens) {
        internal(context).send(text, maxOutputTokens);
    }

    /** Cancels an in-flight generation. The conversation is rebuilt afterwards. */
    public static void cancel(Context context) {
        internal(context).cancel();
    }

    /**
     * Returns executed tool results to the model so it can answer.
     *
     * @param results entries with keys {@code name} and {@code json}
     */
    /** Starts a clean conversation thread on the already-loaded engine. */
    public static void resetConversation(Context context) {
        internal(context).resetConversation();
    }

    /**
     * Stores a read-only snapshot of the phone's own state (open tasks, habits,
     * goals, public memories, study totals, nudge policy) for the model's
     * read-only tools. Written by the web layer, read by the tool provider.
     */
    public static void syncContext(Context context, String json) {
        if (json == null) return;
        context.getSharedPreferences("rumi_ai_context", Context.MODE_PRIVATE)
            .edit().putString("snapshot", json).apply();
    }

    public static String contextSnapshot(Context context) {
        return context.getSharedPreferences("rumi_ai_context", Context.MODE_PRIVATE)
            .getString("snapshot", null);
    }

    /**
     * Chooses the backend for the next initialize: "cpu" (default, proven) or
     * "gpu" (opt-in; the runtime falls back to CPU with a note if it fails).
     */
    public static void setBackendPreference(Context context, String pref) {
        internal(context).setBackendPreference(pref == null ? "cpu" : pref);
    }

    public static void sendToolResults(Context context, String callId, List<Map<String, String>> results) {
        internal(context).sendToolResults(callId, results);
    }

    // ---------------------------------------------------------------- tools

    /** The read-only tool names the model may call. */
    public static List<String> toolNames() {
        return new ArrayList<>(RumiAiToolCatalog.INSTANCE.getNAMES());
    }

    /**
     * Executes one allow-listed read-only tool with the host's data.
     *
     * <p>Any name outside the allow-list is refused with {@code ok=false}, so an
     * invented tool — or a write action — can never cause a side effect.
     */
    public static ToolOutcome executeTool(Context context, String name, String argumentsJson) {
        RumiAiToolCatalog.ToolResult result = internal(context).executeTool(name, argumentsJson);
        return new ToolOutcome(result.getOk(), result.getJson(), result.getError());
    }

    // ------------------------------------------------------ acceptance gate

    /**
     * Runs the on-device acceptance gate and returns its report.
     *
     * <p>Phases: preflight (ABI/JNI) &rarr; download the exact pinned model
     * &rarr; verify checksum &rarr; read ModelInfo &rarr; initialize the CPU
     * engine &rarr; complete a conversation &rarr; execute a validated tool call
     * &rarr; release resources. Phase 5 (offline) is a separate call, because
     * the network must be disabled by the operator first.
     *
     * <p><b>Blocking for minutes.</b> Call from a background thread only. The
     * report is also emitted as {@link #EVENT_ACCEPTANCE}.
     *
     * @param offline               run the offline phase instead
     * @param skipDownloadIfPresent skip downloading when the model already verifies
     */
    public static Map<String, Object> runAcceptanceTest(
            Context context, boolean offline, boolean skipDownloadIfPresent) {
        RumiAiController controller = internal(context);
        RumiAiAcceptanceTest test = new RumiAiAcceptanceTest(context, controller);
        test.setSkipDownloadIfPresent(skipDownloadIfPresent);
        RumiAiAcceptanceTest.Report report = offline ? test.runOfflinePhase() : test.run();
        return RumiAiAcceptanceTest.Companion.reportMap(report);
    }

    /**
     * Releases the engine and refuses to build another until a host returns.
     *
     * <p>For the plugin's destroy path. Distinct from {@link #close}, which is a
     * normal user-facing release and stays reversible: an app that keeps its
     * process alive with an overlay service would otherwise let a still-running
     * gate initialize a 2.59 GB model for a WebView that no longer exists.
     */
    public static void retire(Context context) {
        internal(context).retire();
    }

    /**
     * Leaves the running gate state without a verdict.
     *
     * <p>Call when a gate produced no report — the run threw before it started,
     * or the host was destroyed mid-run. Otherwise the screen keeps reporting
     * {@link #GATE_RUNNING} and its buttons stay disabled with no way to retry.
     */
    public static void abandonGate(Context context, String reason) {
        internal(context).abandonGate(reason == null ? "" : reason);
    }

    /** Human-readable form of a report from {@link #runAcceptanceTest}. */
    public static String formatAcceptanceReport(Map<String, Object> report) {
        return RumiAiAcceptanceTest.Companion.formatReportMap(report);
    }

    /**
     * The single controller instance.
     *
     * <p>Private on purpose: exposing it would put a Kotlin type in this file's
     * API and defeat the isolation this class provides.
     */
    private static RumiAiController internal(Context context) {
        return RumiAiController.INSTANCE.get(context.getApplicationContext());
    }
}
