import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';

const read = path => readFileSync(path, 'utf8');

/**
 * Code without comments.
 *
 * Several files explain *why* a GPU bundle or a dynamic version must not be
 * used; those explanations mention the forbidden token deliberately. Only the
 * code is checked, so a comment can never satisfy or break an assertion.
 */
const code = source => source
  .replace(/\/\*[\s\S]*?\*\//g, ' ')
  .replace(/(^|[^:])\/\/.*$/gm, '$1')
  .replace(/<!--[\s\S]*?-->/g, ' ');

const MODULE_DIR = 'rumi-ai/src/main/java/com/awwsheeshh/rumi/ai';
const model = read(`${MODULE_DIR}/RumiAiModel.kt`);
const store = read(`${MODULE_DIR}/RumiAiModelStore.kt`);
const runtime = read(`${MODULE_DIR}/RumiAiRuntime.kt`);
const tools = read(`${MODULE_DIR}/RumiAiTools.kt`);
const catalog = read(`${MODULE_DIR}/RumiAiToolCatalog.kt`);
const controller = read(`${MODULE_DIR}/RumiAiController.kt`);
const acceptance = read(`${MODULE_DIR}/RumiAiAcceptanceTest.kt`);
const bridge = read(`${MODULE_DIR}/RumiAiBridge.java`);
const gateSeq = read(`${MODULE_DIR}/RumiAiGateSequence.kt`);
const chatJs = read('web/js/rumi-chat.js');
const chatUi = read('web/js/rumi-chat-ui.js');
const persona = read(`${MODULE_DIR}/RumiPersona.kt`);
const plugin = read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/RumiAiPlugin.kt');
const webAi = read('web/js/rumi-ai.js');
const bridgeJs = read('web/js/platform-bridge.js');
const indexHtml = read('web/index.html');
const appJs = read('web/js/app.js');

test('LiteRT-LM runtime is pinned to 0.18.0 and never resolved dynamically', () => {
  const variables = read('android/variables.gradle');
  assert.ok(variables.includes("litertLmVersion = '0.18.0'"), 'runtime version pinned');
  assert.ok(variables.includes("litertLmGsonVersion = '2.14.0'"), 'gson pin from the 0.18.0 POM');
  assert.ok(variables.includes("litertLmKotlinReflectVersion = '2.4.0'"), 'kotlin-reflect pin from the 0.18.0 POM');
  assert.ok(variables.includes("litertLmCoroutinesVersion = '1.11.0'"), 'coroutines pin from the 0.18.0 POM');

  const moduleGradle = read('rumi-ai/build.gradle');
  assert.ok(moduleGradle.includes('com.google.ai.edge.litertlm:litertlm-android:$litertLmVersion'), 'dependency declared in the isolated module');
  // `api` would put LiteRT-LM's Kotlin 2.x metadata on :app's compile classpath
  // and :app's Kotlin 1.9.22 compiler would have to read it.
  assert.ok(
    moduleGradle.includes('implementation "com.google.ai.edge.litertlm:litertlm-android:$litertLmVersion"'),
    'the runtime dependency does not leak into :app'
  );
  assert.equal(/^\s*api\s/m.test(moduleGradle), false, 'no api dependency in the AI module');

  // A dynamic version would silently move the API out from under the code.
  for (const file of ['android/variables.gradle', 'android/app/build.gradle', 'android/build.gradle', 'rumi-ai/build.gradle']) {
    const src = code(read(file));
    assert.equal(src.includes('latest.release'), false, `${file} must not resolve latest.release`);
    assert.equal(/['"][^'"]*\+['"]/.test(src), false, `${file} must not use a dynamic version suffix`);
    assert.equal(/litertlm[^'"]*['"]?\s*:\s*\+/.test(src), false, `${file} must not use a + range`);
  }
});

test('the CPU-compatible artifact is the only one offered', () => {
  assert.ok(model.includes('const val FILE_NAME: String = "gemma-4-E2B-it.litertlm"'), 'CPU bundle pinned');
  assert.ok(model.includes('const val SIZE_BYTES: Long = 2_588_147_712L'), 'byte size pinned from the repository listing');
  assert.ok(
    model.includes('const val SHA256: String = "181938105e0eefd105961417e8da75903eacda102c4fce9ce90f50b97139a63c"'),
    'SHA-256 pinned for verification'
  );
  assert.ok(model.includes('const val REVISION: String = "2e12bfd869b2962984f97a1f2a26807316d534cc"'), 'download revision pinned');
  assert.ok(model.includes('const val LICENSE: String = "apache-2.0"'), 'licence recorded');
  assert.equal(/gpu|npu|tensor_g|qcs8|lnl|ptl/i.test(code(model)), false, 'no GPU, NPU or vendor-specific bundle is referenced in code');
});

test('the AI module is isolated from :app and only a Java facade crosses the boundary', () => {
  const settings = read('android/settings.gradle');
  assert.ok(settings.includes("include ':rumi-ai'"), 'module included in the build');
  assert.ok(read('android/app/build.gradle').includes("implementation project(':rumi-ai')"), ':app depends on the module');

  const moduleGradle = read('rumi-ai/build.gradle');
  assert.ok(moduleGradle.includes("rumiAiKotlinVersion = '2.2.21'"), 'module carries its own Kotlin 2.x toolchain');
  assert.ok(moduleGradle.includes("rumiAiAgpVersion = '8.2.1'"), 'module pins AGP to match the app');
  assert.ok(moduleGradle.includes('-Xskip-metadata-version-check'), 'metadata check skipped only inside the module');
  assert.ok(moduleGradle.includes('liblitertlm_jni.so'), 'JNI duplicate handled');

  // The app module still builds with Kotlin 1.9.22, so it must never see a
  // Kotlin type from the module: only RumiAiBridge (plain Java, JDK types).
  const imports = plugin.split('\n').filter(l => l.startsWith('import com.awwsheeshh.rumi.ai'));
  assert.deepEqual(imports, ['import com.awwsheeshh.rumi.ai.RumiAiBridge'], 'plugin imports the Java facade only');
  assert.equal(plugin.includes('com.google.ai.edge.litertlm'), false, 'no LiteRT-LM type reaches :app');
  assert.equal(/RumiAiController|RumiAiRuntime|RumiAiTools|RumiAiModelStore|RumiAiAcceptanceTest/.test(plugin), false, 'no Kotlin module type reaches :app');

  // And the facade itself must not leak one.
  const publicSignatures = bridge.split('\n')
    .filter(l => l.includes('public static') || l.includes('public interface') || l.includes('public final class'))
    .join('\n');
  assert.equal(/RumiAiController|RumiAiRuntime|RumiAiTools|RumiAiModelStore|RumiAiAcceptanceTest/.test(publicSignatures), false, 'facade exposes JDK types only');
  assert.ok(bridge.includes('private static RumiAiController internal(Context context)'), 'the Kotlin controller is reachable only inside the facade');
  assert.ok(bridge.includes('public static Map<String, Object> status(Context context)'), 'every entry point takes a Context');
});

test('the model lives in app-private storage outside the APK and outside backups', () => {
  assert.ok(store.includes('File(context.filesDir, "rumi-ai")'), 'stored under filesDir');
  assert.equal(/File\(context\.cacheDir/.test(store), false, 'cacheDir must not hold the model: the OS may evict it');
  assert.ok(store.includes('".part"') || store.includes('.part'), 'resumable partial download');
  assert.ok(store.includes('fd.sync()'), 'bytes are forced to disk before renaming');
  assert.ok(store.includes('MessageDigest.getInstance("SHA-256")'), 'checksum computed');
  assert.ok(store.includes('StatFs'), 'free space checked before downloading');

  const manifest = read('android/app/src/main/AndroidManifest.xml');
  assert.ok(manifest.includes('android:dataExtractionRules="@xml/rumi_ai_backup_rules"'), 'API 31+ backup rule wired');
  assert.ok(manifest.includes('android:fullBackupContent="@xml/rumi_ai_full_backup"'), 'pre-31 backup rule wired');
  assert.ok(existsSync('android/app/src/main/res/xml/rumi_ai_backup_rules.xml'), 'backup rules exist');
  assert.ok(existsSync('android/app/src/main/res/xml/rumi_ai_full_backup.xml'), 'full backup rules exist');
  // OS-level Auto Backup is not password-encrypted, so it keeps excluding the model tree;
  // the workspace backup reaches those bytes as encrypted, checksummed attachments instead.
  for (const file of ['android/app/src/main/res/xml/rumi_ai_backup_rules.xml', 'android/app/src/main/res/xml/rumi_ai_full_backup.xml']) {
    assert.ok(read(file).includes('rumi-ai'), `${file} excludes the model directory`);
  }
  const backupGateway = read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/backup/AndroidBackupGateway.kt');
  assert.ok(backupGateway.includes('File(context.filesDir, "rumi-ai")'), 'workspace backup captures the Rumi 1.0 model/runtime directory');
});

test('inference runs on a dedicated background thread with a single resource owner', () => {
  assert.ok(runtime.includes('Executors.newSingleThreadExecutor'), 'one dedicated executor');
  assert.ok(runtime.includes('Thread(r, "rumi-ai")'), 'the thread is named for crash reports');
  assert.ok(runtime.includes('private val closed = AtomicBoolean(false)'), 'close is idempotent');
  assert.ok(runtime.includes('private val generating = AtomicBoolean(false)'), 'only one generation in flight');
  assert.ok(controller.includes('INSTANCE'), 'one controller owns the runtime');
});

// Round 12 reverses the earlier 'no GPU' rule at the owner's instruction, but
// keeps the half that mattered: CPU stays the default and a GPU attempt must
// fall back to it rather than leave the device without local AI.
test('GPU is opt-in, CPU stays the default, and a failed GPU engine falls back', () => {
  assert.ok(runtime.includes('Backend.CPU('), 'the CPU backend is still constructed');
  assert.ok(code(runtime).includes('Backend.GPU()'), 'the GPU backend is reachable');
  assert.equal(runtime.includes('Backend.NPU'), false, 'NPU is still not attempted');
  assert.ok(runtime.includes('var backendPreference: String = "cpu"'), 'CPU is the default preference');
  assert.ok(runtime.includes('wantGpu'), 'the choice is made explicitly at initialize time');
  assert.ok(
    /if \(wantGpu\) startWith\(Backend\.GPU\(\)\) else startWith\(cpu\)/.test(code(runtime)),
    'a CPU-only device never constructs the GPU engine'
  );
  // The fallback is the whole point: an unsupported or refusing OpenCL driver
  // must not surface as 'local AI is broken'.
  assert.ok(code(runtime).includes('backendNote = "GPU engine failed'), 'a GPU failure is explained, not swallowed');
  assert.ok(/catch \(t2: Throwable\) \{\s*report\(t2, phase = "initialize", backend = "CPU"\)/.test(code(runtime)), 'a failed CPU retry still reports honestly');
  assert.ok(
    runtime.includes('val chosenBackend = if (wantGpu && backendNote.isEmpty()) "GPU" else "CPU"'),
    'the report says GPU only when the GPU engine actually started'
  );
  assert.ok(runtime.includes('activeBackend = chosenBackend'), 'status reflects what is really running');

  const appManifest = read('android/app/src/main/AndroidManifest.xml');
  const openCl = '<uses-native-library android:name="libOpenCL.so" android:required="false" />';
  assert.ok(appManifest.includes(openCl), 'OpenCL is declared optional: devices without it still install and run on CPU');
  // AAPT rejects <uses-native-library> at manifest level - it must be a child of
  // <application>. CI caught this once already, so the placement is asserted.
  assert.ok(
    appManifest.indexOf(openCl) > appManifest.indexOf('<application'),
    'the declaration sits inside <application>, where AAPT accepts it'
  );
  assert.ok(
    appManifest.indexOf(openCl) < appManifest.indexOf('</application>'),
    'and before that element closes'
  );

  // The preference has to survive a restart, or a verified GPU choice silently
  // reverts to CPU on the next cold start.
  assert.ok(controller.includes('backendPreference(): String ='), 'the preference is persisted');
  assert.ok(controller.includes('"rumi_ai_backend"'), 'in its own preferences file');
  assert.ok(controller.includes('if (pref != "cpu" && pref != "gpu") return false'), 'unknown backends are refused');
  assert.ok(bridge.includes('setBackendPreference'), 'the Java bridge exposes it');
  assert.ok(plugin.includes('fun setBackend(call: PluginCall)'), 'and the Capacitor plugin binds it');
  assert.ok(bridgeJs.includes('setBackend({ backend:'), 'the web layer can call it');

  // A GPU gate run is how this gets verified, so the run has to be narrated as
  // the backend it asked for - and the wording has to carry the fallback.
  assert.ok(acceptance.includes('labelFor(name, controller.backendPreference())'), 'the gate names the selected backend');
  assert.ok(gateSeq.includes('falls back to CPU if it cannot start'), 'without promising acceleration');
  assert.ok(gateSeq.includes('if (name != "initialize_engine" || backendPref != "gpu") return base'), 'no other phase label depends on the choice');
});

// Round 13 came from a device report, not a hypothesis: one tool call executed
// two or three times, every log line multiplied, a guard refusal surfaced as an
// error bubble and then as "Model failed to start" on a running engine, and a
// gate run on a device that had been conversing minutes earlier failed with
// already_initialized while its note blamed the CPU path. Each fix is pinned.
test('the round-13 device-report fixes: listener leak, guard refusals, gate vs live engine', () => {
  // The leak: addListener resolves asynchronously, so an early unsubscribe saw
  // an empty handle list and leaked a whole listener generation.
  assert.ok(bridgeJs.includes('let closed = false'), 'the subscription knows it is closed');
  assert.ok(
    bridgeJs.includes('if (closed) { try { h.remove(); } catch (_) {} } else handles.push(h);'),
    'handles that arrive after the unsubscribe are removed on arrival'
  );
  assert.ok(bridgeJs.includes('if (closed) return;'), 'and a closed subscription stops feeding its handler');
  // A turn that ended must never act again, even from a lingering listener.
  assert.ok(chatJs.includes('if (settled) return;'), 'a finished chat turn ignores every later event');
  assert.ok(
    chatJs.includes("if (String(data.code || '') === 'no_pending_tool_turn') return;"),
    'a refused duplicate send is not presented as this turn failing'
  );
  // Guard refusals are not engine failures: state stays, the event still flows.
  assert.ok(controller.includes('private val NON_FATAL_ERRORS = setOf('), 'the controller names the guard refusals');
  assert.ok(controller.includes('"no_pending_tool_turn", "no_tool_results", "busy", "already_initialized", "not_initialized"'));
  assert.ok(controller.includes('if (code in NON_FATAL_ERRORS)'), 'and refuses to fail the engine state for them');
  // Real native failures keep their phase:type codes, so the set cannot swallow them.
  assert.ok(runtime.includes('if (phase.isEmpty()) type else "${phase}:${type}"'), 'genuine failures stay fatal');
  // The gate needs the engine to itself, and its stop note quotes the refusal.
  assert.equal(
    (acceptance.match(/the gate released it before initializing its own/g) || []).length, 2,
    'both gate plans release a live engine first'
  );
  // Comment-stripped: the fix's own comment quotes the old lie to explain it.
  assert.equal(code(acceptance).includes('the CPU path is not usable'), false, 'no blanket hardware verdict from a scheduling conflict');
  assert.ok(acceptance.includes('initResult.detail.takeIf { it.isNotBlank() }'), 'the online note quotes the actual error');
  assert.ok(acceptance.includes('init.detail.takeIf { it.isNotBlank() }'), 'and so does the offline one');
  // The pill tracks state events instead of waiting for a poll.
  assert.ok(chatUi.includes('function subscribeHealth()'), 'the chat subscribes to state events for its status pill');
  // Replies lead with the answer: the device showed poetic walls where answers belonged.
  assert.ok(persona.includes('Keep replies to a few sentences'), 'the persona is steered to answer-first brevity');
  assert.ok(persona.includes('state that fact in one'), 'and to state a tool result plainly');
});

test('the diagnostics screen offers GPU without claiming it works', () => {
  assert.ok(webAi.includes('data-rai-backend="cpu"'), 'CPU is selectable');
  assert.ok(webAi.includes('data-rai-backend="gpu"'), 'GPU is selectable');
  assert.ok(webAi.includes('CPU · proven'), 'CPU is labelled proven');
  assert.ok(webAi.includes('GPU · experimental'), 'GPU is labelled experimental');
  assert.ok(webAi.includes('No handset has verified the GPU path yet'), 'the screen states the truth about verification');
  assert.ok(webAi.includes('function backendLine(s)'), 'the backend row is derived from real state');
  assert.ok(webAi.includes("'GPU (selected; not verified on this handset)'"), 'a running GPU engine is still called unverified');
  assert.ok(webAi.includes('backendNote'), 'a fallback reason reaches the screen');
  assert.equal(/GPU (deliberately )?not attempted/.test(webAi), false, 'the old "never attempted" claims are gone');
});

test('tool calls are gated by the app and the shipped tool set is read-only', () => {
  assert.ok(runtime.includes('automaticToolCalling = false'), 'the model cannot execute tools by itself');
  assert.ok(catalog.includes('val ALLOWED_TOOLS: Set<String>'), 'an allow-list decides what runs');
  for (const name of ['get_current_date_time', 'get_daily_checkin_state', 'list_reminders', 'get_focus_status', 'get_companion_status', 'get_device_info']) {
    assert.ok(catalog.includes(`"${name}"`), `${name} is declared`);
  }
  for (const forbidden of ['set_', 'create_', 'delete_', 'update_', 'send_', 'toggle_', 'hide_', 'start_', 'stop_']) {
    assert.equal(catalog.includes(`"${forbidden}`), false, `no write-shaped tool '${forbidden}…' is exposed`);
  }
  assert.ok(tools.includes('OpenApiTool'), 'the adapter binds the catalog to the runtime interface');
  assert.ok(catalog.includes('fun descriptions()'), 'schemas are inspectable and unit-tested');
  assert.ok(catalog.includes('fun descriptionFor('), 'each binding serves the schema the tests assert');
  // The contract lives apart from the runtime binding on purpose: LiteRT-LM's
  // classes are Java 21 bytecode, so a test that loaded them died with
  // UnsupportedClassVersionError on CI's Java 17 test JVM.
  assert.equal(catalog.includes('com.google.ai.edge.litertlm'), false, 'the catalog is free of LiteRT-LM types');
});

test('streaming, cancellation and errors use the runtime APIs that 0.18.0 actually provides', () => {
  assert.ok(runtime.includes('sendMessageAsync'), 'streaming via the async API');
  assert.ok(runtime.includes('cancelProcess'), 'cancellation via the runtime');
  assert.ok(runtime.includes('isCancellation'), 'a cancelled generation is recognised');
  assert.ok(runtime.includes('cancelRequested'), 'a deliberate Stop is not reported as an error');
  assert.equal(/Message\.text\b|message\.text\b/.test(code(runtime)), false, 'Message has no .text in 0.18.0 — text is extracted from contents');
  assert.ok(runtime.includes('Content.Text'), 'text is read out of the contents list');
  assert.ok(runtime.includes('ToolResponse'), 'tool results are returned as content');
  assert.ok(runtime.includes('ModelInfo.from'), 'capabilities are read before initializing');
  // Advisory metadata only: the first device run reported
  // supportsFunctionCalling=false and the tool phase passed anyway, so the gate
  // has to record the disagreement instead of trusting the flag.
  assert.ok(runtime.includes('supportsFunctionCalling'), 'the bundle function-calling flag is reported');
  assert.ok(
    acceptance.includes('noteMetadataDisagreements('),
    'metadata that contradicts an observed result is written into the report notes'
  );
  assert.ok(
    acceptance.includes('!info.supportsFunctionCalling && toolPhase.ok'),
    'a false flag alongside a passing tool phase is called out'
  );
  assert.ok(runtime.includes('runtimeSatisfies'), 'a model needing a newer runtime is refused early');
  assert.ok(runtime.includes('ExperimentalFlags.enableBenchmark'), 'metrics come from the runtime, not estimates');
});

test('the acceptance gate covers every required step and cannot be passed by a build', () => {
  for (const phase of ['preflight_native_library', 'download_model', 'verify_checksum', 'model_info', 'initialize_engine', 'conversation', 'tool_call', 'release_resources']) {
    assert.ok(acceptance.includes(`"${phase}"`), `phase ${phase} exists`);
  }
  assert.ok(acceptance.includes('fun runOfflinePhase'), 'the offline re-run is a separate phase');
  assert.ok(acceptance.includes('airplane mode'), 'offline proof requires the network to really be down');
  // The verdict moved into RumiAiGateSequence.verdict so it could be unit
  // tested; the requirement is unchanged and now covers the offline plan's
  // differently-named teardown phase too.
  assert.ok(
    acceptance.includes('val releaseRan = phases.any { it.name in RELEASE_PHASE_NAMES && it.ok }'),
    'the gate fails unless a teardown phase actually ran'
  );
  assert.ok(acceptance.includes('RumiAiGateSequence.verdict('), 'the verdict comes from the tested rule');
  assert.ok(
    acceptance.includes('"release_resources", "offline_release"'),
    'both plans name their teardown phase'
  );
  assert.ok(acceptance.includes('batteryBefore'), 'battery impact recorded');
  assert.ok(acceptance.includes('SOC_MODEL') || controller.includes('SOC_MODEL') || runtime.includes('SOC_MODEL'), 'the SoC is read, never guessed');
  assert.ok(acceptance.includes('thermal'), 'thermal state recorded');
  assert.ok(acceptance.includes('VmHWM') || controller.includes('VmHWM'), 'peak memory read from /proc/self/status');
  // VmHWM is monotonic, so the run peak has to be read at the end; the value
  // captured before the first phase is only the watermark the process arrived
  // with, and it understated the first device run by 5.6x.
  assert.ok(
    acceptance.includes('"peakRssKb" to maxOf(peakAtStart, peakAtEnd)'),
    'the reported device peak covers the whole run'
  );
  assert.ok(webAi.includes('function peakRssKb('), 'the screen takes the peak across the whole report');
  // VmHWM is a process-lifetime watermark: the offline run read 1692272 kB at
  // both start and end because the online run had already peaked there. A run
  // that did not move the watermark must say the figure is inherited.
  assert.ok(
    acceptance.includes('peakAtStart > 0 && peakAtEnd == peakAtStart'),
    'an inherited memory watermark is detected'
  );
  assert.ok(
    acceptance.includes('inherited from an earlier gate in the same process'),
    'and reported as inherited, not as this run\'s own measurement'
  );
  // The offline run of 2026-12-08 persisted its last phase as "release_resources",
  // the online plan's name, because releasePhase() hardcoded it while every other
  // phase honoured the name the plan declared.
  assert.ok(
    acceptance.includes('measured.copy(name = name)'),
    'a phase result carries the name the plan declared for it'
  );
  assert.ok(
    !/"nativeLibDir"\] = ""/.test(runtime),
    'no report key that can only ever print empty'
  );
});

/* A green Gradle build never caught any of these: each one is an ordering rule
 * whose violation segfaults inside liblitertlm_jni.so instead of throwing, so
 * the app just ended with no report and no stack trace. They are asserted as
 * structure here and as behaviour in RumiAiGateSequenceTest.kt and
 * tests/rumi-ai-gate.test.js. */
test('the runtime never puts two native calls on one conversation handle', () => {
  // sendMessageAsync returns as soon as the JNI call is queued, so a
  // single-thread executor serializes nothing on its own.
  assert.ok(runtime.includes('val finished = CountDownLatch(1)'), 'a generation is tracked to completion');
  assert.ok(
    runtime.indexOf('finished.await(GENERATION_BACKSTOP_SECONDS') > runtime.indexOf('fun send('),
    'send() holds the AI thread until the decode reports completion'
  );
  assert.ok(runtime.includes('fun awaitIdle('), 'tool results wait for an idle conversation');
  assert.ok(
    /if \(!awaitIdle\(TOOL_RESULT_WAIT_SECONDS\)\)/.test(runtime),
    'sendToolResults refuses to run against a busy conversation'
  );
  // cancelProcess() is the one call documented as safe from another thread
  // during generation; queuing it would put it behind the send it must interrupt.
  assert.ok(!/fun cancel\(\) = submit/.test(runtime), 'cancel is not queued behind the generation it cancels');
  assert.ok(
    runtime.indexOf('conversation.cancelProcess()') < runtime.indexOf('submit {\n            generating.set(false)'),
    'cancelProcess runs before the rebuild is queued'
  );
});

test('native teardown happens on the thread that owns the handles', () => {
  assert.ok(runtime.includes('val teardown = Runnable {'), 'teardown is a queued task');
  assert.ok(runtime.includes('executor.submit(teardown)'), 'teardown runs on the AI thread');
  // The handles must be freed *inside* the queued task, not before it.
  const closeBody = runtime.slice(runtime.indexOf('fun close() {'));
  const queuedAt = closeBody.indexOf('val teardown = Runnable {');
  const freeConvAt = closeBody.indexOf('conversationRef.getAndSet(null)');
  const freeEngineAt = closeBody.indexOf('engineRef.getAndSet(null)');
  assert.ok(queuedAt > 0, 'close() builds a teardown task');
  assert.ok(freeConvAt > queuedAt, 'the conversation is freed inside the queued task, not on the caller thread');
  assert.ok(freeEngineAt > freeConvAt, 'the engine is freed after the conversation that points into it');
  assert.ok(
    closeBody.indexOf('executor.submit(teardown)') > freeEngineAt,
    'the task is submitted rather than run inline'
  );
  // code() strips comments: the only mention of shutdownNow left in this file is
  // the comment saying never to call it.
  assert.ok(!code(runtime).includes('shutdownNow'), 'a thread inside JNI is never interrupted');
  assert.ok(runtime.includes('TEARDOWN_TIMEOUT_SECONDS'), 'the wait is bounded so the main thread cannot ANR');
});

test('the gate returns tool results only after the requesting turn finishes', () => {
  assert.ok(acceptance.includes('val turn = RumiAiGateSequence.ToolTurn()'), 'the tool step uses the tested turn rule');
  assert.ok(acceptance.includes('turn.noteToolCall(names)'), 'a mid-stream tool call is recorded');
  assert.ok(acceptance.includes('when (turn.endTurn())'), 'and answered only when the turn ends');
  assert.ok(
    acceptance.indexOf('ANSWER_NOW ->') < acceptance.indexOf('controller.sendToolResults("acceptance", results)'),
    'results are sent from the ANSWER_NOW branch, not from the tool-call event'
  );
  assert.ok(
    acceptance.indexOf('finalTurn.await(') > acceptance.indexOf('controller.sendToolResults('),
    'the step then waits for the model final answer'
  );
  assert.ok(acceptance.includes('executeAllowListed('), 'only allow-listed tools are executed');
  assert.ok(acceptance.includes('refusing non-allow-listed tool call'), 'a refusal is logged, not silent');
});

test('tool results are sent as a JSON object, matching the library own tool path', () => {
  assert.ok(runtime.includes('private fun toolPayload('), 'the JSON text is parsed before it is sent');
  assert.ok(runtime.includes('Content.ToolResponse(name, toolPayload(json))'), 'ToolResponse carries the parsed value');
  assert.ok(
    !/Content\.ToolResponse\(name, json\)/.test(runtime),
    'a raw string would serialize as an escaped primitive, not an object'
  );
});

test('the gate reports progress and always leaves the running state', () => {
  assert.ok(controller.includes('fun beginGate('), 'a run announces itself');
  assert.ok(controller.includes('fun gatePhase('), 'each phase is announced before it runs');
  assert.ok(controller.includes('fun gatePhaseResult('), 'and after it finishes');
  assert.ok(controller.includes('fun endGate('), 'the verdict leaves the running state');
  assert.ok(controller.includes('fun abandonGate('), 'a run with no report still unlocks the screen');
  assert.ok(controller.includes('EVENT_GATE_PROGRESS'), 'progress is an event the bridge names');
  assert.ok(controller.includes(') + gateStatus() + manifest()'), 'status() carries the gate so a reopened screen can rejoin');
  assert.ok(bridge.includes('EVENT_GATE_PROGRESS = "gateProgress"'), 'the bridge exposes the event');
  assert.ok(plugin.includes('RumiAiBridge.EVENT_GATE_PROGRESS -> "aiGateProgress"'), 'the plugin forwards it to the web layer');
  assert.ok(acceptance.includes('controller.endGate(passed)'), 'the gate commits its verdict');
  assert.ok(
    /catch \(t: Throwable\) \{[\s\S]{0,600}gate_aborted/.test(acceptance),
    'an aborting run still produces a report'
  );
});

test('the phase probe restores the host callback it captured', () => {
  assert.ok(acceptance.includes('RumiAiGateSequence.ProbeScope<RumiAiBridge.Callback>'), 'probing goes through the tested scope');
  assert.ok(acceptance.includes('current = { controller.currentCallback() }'), 'the host is read at attach time');
  assert.ok(
    !/private fun detach\(\)[\s\S]{0,120}currentCallback\(\)/.test(acceptance),
    'detach must not read the callback back from the holder, which returns the probe'
  );
  assert.ok(!acceptance.includes('private val hostCallbackRef'), 'the self-referencing restore is gone');
});

test('a failed gate run cannot hide a report that did persist', () => {
  assert.ok(plugin.includes('lastReport?.takeIf { it.has("phases") }'), 'only a real report is served from memory');
  assert.ok(plugin.includes('acceptanceRunning = false'), 'the run lock is released');
  assert.ok(
    /finally \{[\s\S]{0,400}acceptanceRunning = false/.test(plugin),
    'the lock is released in a finally block'
  );
  assert.ok(plugin.includes('abandonGate(context, "gate ended without a report")'), 'and the gate state is cleared');
  assert.ok(plugin.includes('@Volatile\n    private var destroyed'), 'delivery stops once the bridge is gone');
  assert.ok(!/fun handleOnPause\(\) \{\s*runCatching \{ RumiAiBridge\.close/.test(plugin), 'backgrounding does not tear the engine down mid-run');
});

test('the offline plan scores a connected run as a failed assertion', () => {
  assert.ok(
    acceptance.includes('"offline_assertion", !online'),
    'the network being UP must fail the offline assertion'
  );
  assert.ok(!/"offline_assertion", online,/.test(acceptance), 'a connected run is not a passing offline phase');
});

test('device facts are detected rather than assumed for the OPPO CPH2757', () => {
  assert.ok(runtime.includes('Build.SUPPORTED_ABIS'), 'ABIs reported');
  assert.ok(runtime.includes('Build.SOC_MODEL'), 'SoC read from the platform on API 31+');
  assert.ok(runtime.includes('SDK_INT >= 31'), 'the SoC lookup is version-guarded');
  assert.equal(/HARDWARE.*(snapdragon|dimensity|tensor|exynos)/i.test(runtime), false, 'the chipset is never inferred from Build.HARDWARE');
});

test('the Capacitor plugin is registered and every method resolves instead of throwing', () => {
  const activity = read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/MainActivity.kt');
  assert.ok(activity.includes('registerPlugin(RumiAiPlugin::class.java)'), 'plugin registered');
  assert.ok(plugin.includes('@CapacitorPlugin(name = "RumiAi")'), 'plugin name matches the web accessor');
  for (const method of ['getStatus', 'isSupported', 'downloadModel', 'cancelDownload', 'verifyModel', 'inspectModel', 'deleteModel', 'initialize', 'close', 'send', 'cancel', 'sendToolResults', 'listTools', 'executeTool', 'runAcceptanceTest', 'getAcceptanceReport']) {
    assert.ok(plugin.includes(`fun ${method}(`), `plugin exposes ${method}`);
  }
  assert.ok(plugin.includes('Handler(Looper.getMainLooper())'), 'events are marshalled to the main thread');
  assert.ok(plugin.includes('RumiFloatingService.isRunning'), 'the overlay flag is read as a property, not called as a function');
});

test('the web layer exposes the AI API and never blocks when the module is absent', () => {
  assert.ok(bridgeJs.includes('const rumiAi = {'), 'rumiAi section exists');
  assert.ok(bridgeJs.includes('    rumiAi,'), 'rumiAi is exported on SheeshPlatform');
  for (const method of ['getStatus', 'isAvailable', 'downloadModel', 'cancelDownload', 'verifyModel', 'inspectModel', 'deleteModel', 'initialize', 'close', 'send', 'cancel', 'listTools', 'executeTool', 'sendToolResults', 'runAcceptanceTest', 'getAcceptanceReport', 'on']) {
    assert.ok(bridgeJs.includes(method), `bridge exposes ${method}`);
  }
  assert.ok(bridgeJs.includes("code: 'plugin_absent'"), 'a web-only install degrades instead of throwing');
  assert.ok(bridgeJs.includes('getRumiPluginSafe'), 'plugin access is guarded');
});

test('the diagnostics screen is reachable and states honestly whether the gate passed', () => {
  assert.ok(indexHtml.includes('id="rumiAiView"'), 'view exists');
  assert.ok(indexHtml.includes('/js/rumi-ai.js'), 'script loaded');
  assert.ok(indexHtml.includes('/css/rumi-ai.css'), 'stylesheet loaded');
  assert.ok(existsSync('web/css/rumi-ai.css'), 'stylesheet exists');
  // The chatbox and the diagnostics became pages of one app; the old route
  // names must still land where they used to, or every existing entry point
  // (home button, settings card, chat back) would silently strand the operator.
  assert.ok(
    appJs.includes("if (name === 'orbiAi')"),
    'openApp routes Orbi into the hub'
  );
  assert.ok(appJs.includes("window.RumiAiHub?.open?.({ page: 'chat' })"), 'and opens Orbi directly in chat');
  assert.ok(indexHtml.includes('id="rumiHubView"'), 'the hub view exists');
  assert.ok(
    indexHtml.indexOf('id="rumiChatView"') > indexHtml.indexOf('id="rumiHubView"')
      && indexHtml.indexOf('id="rumiAiView"') > indexHtml.indexOf('id="rumiHubView"'),
    'both screens are pages inside the hub, not loose views'
  );
  assert.ok(
    (indexHtml.match(/id="rumiChatView"/g) || []).length === 1
      && (indexHtml.match(/id="rumiAiView"/g) || []).length === 1,
    'exactly one mount point each, so no duplicate ids'
  );
  assert.ok(appJs.includes('renderRumiAiCard'), 'the companion settings tab has an entry point');
  assert.ok(indexHtml.includes('id="rumiAiOpenBtn"'), 'settings card opens the diagnostics');

  assert.ok(webAi.includes("report.passed ? 'gate: PASSED' : 'gate: NOT PASSED'"), 'the banner follows the real report');
  assert.ok(webAi.includes('Local AI is not verified yet.'), 'the unverified state is stated plainly');
  assert.ok(webAi.includes('A Gradle build passing does not prove on-device inference.'), 'a green build is not presented as proof');
  assert.ok(webAi.includes('state.report = data'), 'the report is stored so it can be re-read');
  assert.ok(webAi.includes('REFUSED'), 'a tool outside the allow-list is shown as refused');
  assert.ok(webAi.includes('window.RumiAi'), 'the screen exposes an API for the settings card');

  // The card is rendered on a cold start too, when window.RumiAi holds no report
  // in memory: without the persisted copy, a device that had passed the gate
  // twice was still told "Not verified yet". Asserting the call and the
  // definition together also guards the v1.1.359 bug class - a helper that is
  // called but was never defined, which node --check cannot see.
  assert.ok(appJs.includes('async function gateReport('), 'the persisted report is readable from the settings card');
  assert.ok(appJs.includes('await gateReport(ai)'), 'and the card reads it');
  assert.ok(appJs.includes('function gatePassedText('), 'the passing wording is derived, not fixed');
  assert.ok(appJs.includes('gatePassedText(report)'), 'and used');
  assert.ok(
    appJs.includes("names.includes('offline_assertion')"),
    'an offline pass does not claim download and checksum phases it never ran'
  );
});

test('unit tests exist for the pure policy logic on both sides', () => {
  const kotlinTests = readdirSync('rumi-ai/src/test/java/com/awwsheeshh/rumi/ai');
  for (const name of ['RumiAiModelPinningTest.kt', 'RumiAiPolicyTest.kt', 'RumiAiToolCatalogTest.kt']) {
    assert.ok(kotlinTests.includes(name), `${name} exists`);
  }
  assert.ok(read('rumi-ai/build.gradle').includes('testImplementation "org.json:json:20240303"'), 'real org.json so tool-JSON assertions are not vacuous');
});

test(':app compiles against its own Kotlin while the module keeps the newer one', () => {
  const appGradle = read('android/app/build.gradle');
  const variables = read('android/variables.gradle');
  // Kotlin 1.9.22 cannot read the metadata of stdlib 2.4.0 / coroutines 1.11.0,
  // which conflict resolution lifts onto :app's compile classpath from :rumi-ai.
  assert.ok(appGradle.includes("configurations.matching { it.name.endsWith('CompileClasspath') }"), 'compile classpaths are pinned');
  assert.ok(appGradle.includes('"org.jetbrains.kotlin:kotlin-stdlib:$kotlin_version"'), 'stdlib pinned back to :app Kotlin');
  assert.ok(appGradle.includes('kotlinx-coroutines-core-jvm:$rumiAiAppCoroutinesVersion'), 'coroutines pinned back too');
  assert.ok(variables.includes("rumiAiAppCoroutinesVersion = '1.7.3'"), 'the coroutines pin is a named constant');
  assert.ok(appGradle.includes("exclude group: 'com.google.ai.edge.litertlm'"), 'the runtime is not on :app compile classpath');
  // The pins are compile-only: the APK still ships what the module needs.
  assert.equal(appGradle.includes("configurations.all {"), false, 'runtime classpath is left alone');
});

test('the acceptance report is backed up and a backup cannot fake a pass', () => {
  const registrar = read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/backup/BackupModulesBuiltin.kt');
  const gateway = read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/backup/AndroidBackupGateway.kt');
  const store = read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/RumiAiReportStore.kt');

  // The repository's mandatory backup rule: a new persistent store registers a
  // BackupModule, versions its schema and validates payloads.
  assert.ok(registrar.includes('registry.register(RumiAiDiagnosticsBackupModule(gateway))'), 'module registered');
  assert.ok(registrar.includes('override val moduleId = "rumi_ai_diagnostics"'), 'module id declared');
  assert.ok(registrar.includes('RumiAiReportStore.SCHEMA_VERSION'), 'schema version comes from the store');
  // Both release spellings, because reports persisted by v1.1.360/361 name the
  // offline plan's teardown phase after the online plan. A saved report is a
  // durable artifact and has to keep verifying after the naming fix.
  assert.ok(
    store.includes('setOf("release_resources", "offline_release")'),
    'a report saved under either release name still verifies'
  );
  assert.ok(registrar.includes('override fun validatePayload'), 'payloads are validated');
  assert.ok(registrar.includes('exportRumiAiDiagnosticsJson'), 'gateway interface declares export');
  assert.ok(gateway.includes('RumiAiReportStore.exportBackup'), 'gateway exports through the store');
  assert.ok(gateway.includes('RumiAiReportStore.importBackup'), 'gateway imports through the store');

  // The verdict is derived, never trusted, and an import is marked as restored.
  assert.ok(store.includes('fun verdict(phases: JSONArray)'), 'verdict is recomputed from phases');
  assert.ok(store.includes('copy.put("passed", verdict(phases))'), 'a stored boolean cannot override the phases');
  assert.ok(store.includes('release_resources'), 'releasing resources is required for a pass');
  assert.ok(store.includes('normalized.put("restoredFromBackup", true)'), 'an imported report is flagged as restored');
  assert.ok(store.includes('if (version < 1 || version > SCHEMA_VERSION) return false'), 'a newer schema is refused');
  assert.ok(plugin.includes('RumiAiReportStore.save'), 'the plugin persists each run');
  assert.ok(plugin.includes('RumiAiReportStore.load'), 'a stored report is readable after a restart');

  // The 2.6 GB model is re-downloadable, so it is never part of a backup.
  assert.equal(store.includes('litertlm'), false, 'the model file itself is not backed up');
  assert.ok(read('docs/BACKUP_ARCHITECTURE.md').includes('`rumi_ai_diagnostics` | 90'), 'documented in the module table');
  // The status banner has to match the evidence. It said "NOT device-verified"
  // while two PASSED device runs were recorded further down the same document,
  // which is its own kind of dishonesty - a stale caveat reads as authority.
  const aiDocs = read('docs/RUMI_LOCAL_AI.md');
  assert.ok(aiDocs.includes('device-verified on one handset'), 'docs state the honest status');
  assert.ok(aiDocs.includes('CPH2757'), 'the handset that passed is named');
  assert.ok(!aiDocs.includes('NOT device-verified'), 'the stale unverified banner is gone');
  assert.ok(aiDocs.includes('one handset is not a fleet'), 'and the result is not generalised to other devices');
  assert.ok(existsSync('android/app/src/test/java/com/awwsheeshh/sheeshsphone/RumiAiReportStoreUnitTest.kt'), 'store rules are unit-tested');
  const engineTest = read('android/app/src/test/java/com/awwsheeshh/sheeshsphone/SheeshBackupEngineUnitTest.kt');
  // Derived from the registrar rather than hardcoded. The literal 15 broke the
  // moment rumi_memory was registered as the 16th module, and a magic number
  // here fails every time any future store adds one.
  const registered = (registrar.match(/registry\.register\(/g) || []).length;
  assert.ok(registered >= 16, 'every persistent store registers a module');
  assert.ok(
    engineTest.includes(`assertEquals(${registered}, createRes.manifest!!.modules.size)`),
    'the engine test counts every registered module'
  );
  assert.ok(engineTest.includes('importRumiAiDiagnosticsJson'), 'the round trip is covered');
});

test('a report restored from a backup never presents as this device passing', () => {
  assert.ok(webAi.includes("report.restoredFromBackup"), 'the web layer checks the flag');
  assert.ok(webAi.includes("'gate: restored'"), 'a restored report gets its own banner state');
  assert.ok(webAi.includes('report.passed && !report.restoredFromBackup'), 'only a local run counts as verified');
  assert.ok(webAi.includes('it did not run here'), 'the UI says the report is not from this device');
  assert.ok(appJs.includes('report?.restoredFromBackup'), 'the settings card says the same');
});
