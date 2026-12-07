# Rumi Local AI (LiteRT-LM, on-device)

Rumi can run a language model **entirely on the phone** — no cloud call, no API
key, no network during generation. This document records what is pinned, how it
is isolated from the rest of the build, and — most importantly — **what has and
has not been proven on real hardware**.

> **Status: implemented, NOT device-verified.**
> A Gradle build passing is not the acceptance gate. The gate is the on-device
> acceptance test described below, and until it reports `PASSED` on the target
> handset, local AI must be treated as unverified. The in-app diagnostics screen
> says exactly this; it never shows a green tick by default.

## Pinned facts

Everything here is a constant in
`rumi-ai/src/main/java/com/awwsheeshh/rumi/ai/RumiAiModel.kt`, and
`tests/rumi-local-ai.test.js` fails if any of it drifts.

| Item | Value |
| --- | --- |
| Runtime library | `com.google.ai.edge.litertlm:litertlm-android:0.18.0` |
| Version policy | pinned exactly — never `latest.release`, never a `+` range |
| Transitive pins (from the 0.18.0 POM) | `gson 2.14.0`, `kotlin-reflect 2.4.0`, `kotlinx-coroutines-android 1.11.0` |
| Model repository | `litert-community/gemma-4-E2B-it-litert-lm` |
| Pinned revision | `2e12bfd869b2962984f97a1f2a26807316d534cc` |
| Artifact | `gemma-4-E2B-it.litertlm` (CPU-compatible bundle) |
| Size | 2,588,147,712 bytes (~2468 MiB) |
| SHA-256 | `181938105e0eefd105961417e8da75903eacda102c4fce9ce90f50b97139a63c` |
| Licence | Apache 2.0 |
| Backend | `Backend.CPU(threadCount = 4)` — the model card's XNNPACK benchmark config |
| Storage | `filesDir/rumi-ai/` (app-private, outside the APK, outside backups) |

Artifacts deliberately **not** used: `gemma-4-E2B-it-gpu.litertlm`, `-web`, and
every vendor-specific bundle (`_Google_Tensor_G5/G6`, `_NPU_Uncompiled`,
`_Qualcomm_QCS8275`, `_intel_LNL/PTL`). A GPU delegate cannot be assumed to
support an arbitrary Gemma bundle, so GPU is out of scope until it is measured
on the device — and if it fails, the CPU path stays and no GPU claim is made.

## Module isolation

`:app` builds with Kotlin 1.9.22 / AGP 8.2.1. LiteRT-LM's Kotlin API is
published against Kotlin 2.x metadata. Rather than upgrading the whole app, the
AI code lives in its own module:

```
rumi-ai/                         com.android.library, own buildscript:
                                 Kotlin 2.2.21, AGP 8.2.1, Java 17
  RumiAiModel.kt                 the pinned facts above
  RumiAiModelStore.kt            resumable download, checksum gate, storage
  RumiAiRuntime.kt               single owner of Engine + Conversation
  RumiAiToolCatalog.kt           six read-only tools: schemas, allow-list, JSON
  RumiAiTools.kt                 thin adapter binding the catalog to OpenApiTool
  RumiAiController.kt            singleton lifecycle + event translation
  RumiAiAcceptanceTest.kt        the on-device gate
  RumiAiBridge.java              plain-Java facade — the ONLY type :app sees
```

`android/app/.../RumiAiPlugin.kt` imports `RumiAiBridge` and nothing else from
the module. No LiteRT-LM type and no Kotlin-2.x-compiled type crosses into
`:app`, which is what keeps the older compiler out of the newer metadata. A test
asserts this, so it cannot regress quietly.

## Build notes learned from CI

Two facts about the dependency only showed up once a real compiler and a real
JVM met it, and both are now handled explicitly:

* **LiteRT-LM's classes are Java 21 bytecode.** A unit test that loads them dies
  with `UnsupportedClassVersionError` on a Java 17 test JVM — it does not fail
  meaningfully, it simply cannot run. So the tool contract lives in
  `RumiAiToolCatalog` (no LiteRT-LM types) and `RumiAiTools` is only the adapter
  that binds it to `OpenApiTool`. The catalog is what the tests exercise.
* **Kotlin 1.9.22 cannot read the metadata the module drags in.** Gradle's
  conflict resolution lifts kotlin-stdlib 2.4.0 and coroutines 1.11.0 onto
  `:app`'s compile classpath, where the older compiler refuses them
  ("Incompatible classes were found in dependencies"). `:app` therefore pins
  those artifacts back **on its compile classpath only**, and excludes the
  LiteRT-LM artifact from it entirely. The packaged APK still ships the newer
  stdlib and coroutines the module needs at runtime; both are backward
  compatible with code compiled against the older ones, which is what `:app` is.

## Screen notes learned from a shipped bug

v1.1.358 drew a blank progress bar during a real download. The bytes were
arriving and the native side was emitting every event; `refresh()` in
`web/js/rumi-ai.js` was calling `renderAvailability`, whose definition an earlier
edit had removed, so every refresh rejected before it set the bar width or the
label. Two things hid it: the renderers all ran in sequence inside one promise,
so one failure aborted all of them, and the bridge's listener dispatch caught
handler errors and threw them away.

* Each renderer now runs through `safe()`, which logs the fault to the on-screen
  log instead of letting it take the rest of the screen down.
* The bridge's `on()` logs a handler failure to the console rather than
  swallowing it, because a swallowed handler is indistinguishable from "native
  stopped sending events".
* `tests/rumi-ai-progress.test.js` drives the real screen in JSDOM with a fake
  plugin: it asserts the bar width and label after open and after synthesized
  progress events, and it fails if any called `renderX` has no definition.
  Syntax checking cannot see this class of bug — only executing the file can.

## Runtime rules

* **One owner.** `RumiAiRuntime` holds the `Engine` and the `Conversation` in
  `AtomicReference`s; `close()` is guarded by an `AtomicBoolean` and closes the
  conversation before the engine, exactly once.
* **Dedicated thread.** Model init and inference run on a single-thread executor
  named `rumi-ai`. Never on the main thread: init alone can take ~10 s.
* **Streaming.** `sendMessageAsync` with a `MessageCallback`; tokens are relayed
  as `aiToken` events. Text is extracted from `message.contents` — `Message`
  has no `.text` property in 0.18.0.
* **Cancellation.** `cancelProcess()` delivers a `CancellationException` to the
  in-flight callback; that is recognised and reported as `aiCancelled`, never as
  an error. A cancelled conversation is discarded and recreated from the
  still-valid engine (LiteRT-LM documents that cancelled sessions must not be
  reused).
* **Tool calls.** `automaticToolCalling = false`. The app inspects
  `message.toolCalls`, validates the name against `RumiAiTools.Policy.ALLOWED_TOOLS`,
  executes it, and returns the JSON via `Content.ToolResponse`. A model that
  invents a tool gets an explicit error it can read.
* **Metrics.** `ExperimentalFlags.enableBenchmark` is set before `initialize()`,
  then `getBenchmarkInfo()` supplies TTFT and prefill/decode tokens-per-second.
  Peak memory is read from `/proc/self/status` (`VmHWM`), not estimated.
* **Pre-flight.** `ModelInfo.from(path)` reports whether the artifact actually
  supports function calling, its context limit and its minimum runtime version.
  `runtimeSatisfies()` refuses a bundle compiled for a newer runtime instead of
  failing opaquely inside JNI.

## Tool set (read-only)

`get_current_date_time`, `get_daily_checkin_state`, `list_reminders`,
`get_focus_status`, `get_companion_status`, `get_device_info`.

Nothing in this set can change anything: no messaging, no reminder writes, no
petting Rumi, no file access. Side-effecting tools are out of scope until the
gate has passed on hardware. Note that the daily check-in conversation lives in
the web layer's `localStorage`, which native code cannot read; the tool reports
the native scheduler's state and says so explicitly rather than inventing keys.

## Backup

Per the repository's mandatory backup rule, the acceptance report is a
`BackupModule`: `rumi_ai_diagnostics` (priority 90) in
`backup/BackupModulesBuiltin.kt`, persisted natively by `RumiAiReportStore.kt`.

Two integrity rules are enforced and unit-tested
(`RumiAiReportStoreUnitTest.kt`):

1. **`passed` is recomputed from the phases** on both save and import. A
   hand-edited `"passed": true` cannot turn a failed run green, and a report
   missing a teardown phase (`release_resources`, or `offline_release` for the
   offline plan) never passes.
2. **An imported report is flagged `restoredFromBackup`**, and the UI refuses to
   present it as this device's verification — it proves something about whatever
   handset produced it, not about the one it was restored onto.

The 2.59 GB model file itself is **not** backed up: it is re-downloadable and
checksum-verified, and it is excluded from Android's own backup/transfer via
`res/xml/rumi_ai_backup_rules.xml` and `res/xml/rumi_ai_full_backup.xml`.

## Running the acceptance gate

Target device: **OPPO CPH2757** (12 GB RAM, 256 GB storage). The SoC and GPU
are read from the platform (`Build.SOC_MANUFACTURER` / `SOC_MODEL` on API 31+) —
never guessed from `Build.HARDWARE`.

1. Install a build that includes the `:rumi-ai` module.
2. Open **Rumi's Home → Companion tab → Rumi Local AI → Open diagnostics**.
3. Check the device card: Android version, ABIs, whether the JNI library loads
   on this ABI, free storage. If `JNI library loads: NO`, stop — this ABI is
   unsupported and the model is not offered for download.
4. **Download model** (2.6 GB; resumable, checksum-verified before rename).
5. **Run acceptance test**. Phases, in order:
   `preflight_native_library`, `download_model`, `verify_checksum`, `model_info`,
   `initialize_engine`, `conversation`, `tool_call`, `release_resources`. Each
   phase is announced on screen before and after it runs — the badge reads
   `gate: RUNNING`, a bar and a step label show where the run is, finished phases
   are listed with `✓` / `–` (skipped) / `✗`, and every other control that could
   touch the engine is disabled until the run ends.
6. Enable airplane mode, then **Run offline phase**. The report records whether
   the network really was down, so a connected run cannot be mistaken for
   offline proof.
7. **Copy report** and attach it to the issue/PR.

The report contains: every phase with its duration and detail, init time,
first-token latency, prefill/decode tokens-per-second, token count, peak RSS,
SoC/GPU/ABI/Android version, thermal status, RAM, storage, battery before and
after with the delta, and whether the network was available during the offline
phase.

Reference numbers to compare against (Samsung S26 Ultra, Gemma-4-E2B, from the
LiteRT-LM overview): CPU prefill 557 tok/s, decode 47 tok/s, TTFT 1.8 s, peak
1733 MB. A 12 GB device should host that CPU peak comfortably; the app caps
context at 4096 tokens (well below the bundle's 32k) to bound KV-cache memory
while the floating overlay service is also running.

## Concurrency rules that keep the process alive

A first device run of the gate killed the app outright: the log showed the
engine initializing, a reply streaming, `tool call requested:
get_current_date_time`, and then nothing — no report, no exception, no stack
trace. That silence is the signature of a native crash, and there were two.

**`sendMessageAsync` returns before the decode does.** It calls
`LiteRtLmJni.nativeSendMessageAsync(...)` and returns immediately; generation
continues on LiteRT-LM's own thread. A single-thread executor therefore
serializes nothing on its own. The gate answered the tool call from *inside* the
callback that reported it — mid-decode — which put
`nativeSendMessage` and `nativeSendMessageAsync` on the same conversation handle
at the same time. Rules now enforced in `RumiAiRuntime`:

* `send()` holds the AI thread on a latch until `onDone`/`onError` arrives, so
  the executor's queue genuinely means "one native operation at a time".
* `sendToolResults()` additionally waits for an idle conversation and refuses
  with `busy` rather than racing a decode.
* `cancel()` is *not* dispatched through the executor — it would queue behind the
  very generation it has to interrupt. `cancelProcess()` is the one native call
  the library documents as safe from another thread during generation; the
  conversation rebuild that follows is queued, because a cancelled conversation
  must not be reused (b/450903294).
* `close()` queues the release of both handles on the AI thread instead of
  freeing them on the caller's. `handleOnDestroy()` reaches it from the main
  thread while a decode may still be running, and freeing a handle from a
  foreign thread at that moment is the second crash. The wait is bounded (3 s) so
  the main thread cannot ANR; on timeout the release is left to the AI thread
  rather than done inline. `shutdownNow()` is never called, because interrupting
  a thread inside JNI can abort the native runtime.

**The tool turn is two turns, strictly ordered.** With
`automaticToolCalling = false` the library forwards the tool-call message to the
app and then ends the turn — the response is the *next* message. The gate now
waits for turn 1's `done`, executes the allow-listed tools on its own thread,
returns them as a JSON **object** (a raw string would serialize as an escaped
primitive, unlike the library's own tool path), and waits for turn 2's `done`.
`RumiAiGateSequence.ToolTurn` encodes the ordering and is unit tested without
the native library, because a crash of this kind leaves nothing to assert on.

**A phase probe must restore what it captured.** The gate wrapped the host
callback per phase and restored it by reading `controller.currentCallback()` —
which returned the wrapper it had just installed. Detach was a no-op, so every
phase stacked another layer and each event was replayed into all the earlier
phases' probes and reached the host several times. `ProbeScope` captures the host
at attach time and refuses to nest.

**Progress is emitted, and the running state always ends.** `EVENT_GATE_PROGRESS`
fires before and after every phase; `status()` carries `gate`, `gatePhase`,
`gatePhaseLabel`, `gatePhaseIndex` and `gatePhaseCount` so a screen reopened
mid-run rejoins it instead of offering a tap that native refuses with
`already_running`. A run that aborts still commits a report with the phases it
reached, `endGate()` always leaves the `running` state, and the plugin's run lock
is released in a `finally` block.

**A dead host gets no new engine.** This app keeps its process alive with a
floating overlay service, so destroying the Activity does not end the process.
`handleOnDestroy` therefore calls `retire()` rather than `close()`: it releases
the engine and refuses to build another until a callback is registered again, so
a gate still running in the background cannot initialize a 2.59 GB model for a
WebView that no longer exists. `handleOnPause` deliberately does nothing —
closing there would abort a legitimate run every time the operator switched on
airplane mode, which the offline phase requires.

Two further correctness bugs found in the same pass: the offline plan scored
`offline_assertion` as passing when the network was **up** (`ok = online`), so a
connected run could report PASSED without ever proving offline operation; and
`RumiAiReportStore` only recognised `release_resources` as a teardown phase, so
every offline report was forced to `passed = false` on save however cleanly it
ran.

## What is not claimed

* No GPU acceleration. `Backend.GPU` is not referenced in code and no `libOpenCL.so`
  is declared in the manifest.
* No NPU/vendor bundle.
* No device results until a real run reports `PASSED` — nothing in this
  repository fabricates them.
* No silently swapped model: the artifact, revision and checksum are pinned and
  test-guarded.

## Tests

* `tests/rumi-local-ai.test.js` — pinning, isolation, storage/backup exclusion,
  CPU-only backend, read-only tools, acceptance-gate coverage, plugin
  registration, web-layer behaviour.
* `tests/rumi-ai-progress.test.js` — executes the screen in JSDOM: status
  render, download bar/label movement from real events, verification wording,
  button gating on an unsupported ABI, and that every called renderer exists.
* `tests/rumi-ai-gate.test.js` — drives a full simulated gate against the real
  screen: live step progress and button locking mid-run, per-phase verdicts,
  badge/report/telemetry/Copy after completion, a failed phase, reopening
  mid-run, the offline plan, model deletion, a restored report, and that a burst
  of streamed tokens costs no native round trips.
* `rumi-ai/src/test/…/RumiAiGateSequenceTest.kt` — the ordering rules whose
  violation segfaults: tool results are authorized only by an ended turn, a
  phase probe restores the host it captured, the verdict requires a teardown
  phase, and both plans are shaped as documented.
* `rumi-ai/src/test/…/RumiAiModelPinningTest.kt` — the pinned constants.
* `rumi-ai/src/test/…/RumiAiPolicyTest.kt` — download/resume/checksum policy and
  the runtime-version gate.
* `rumi-ai/src/test/…/RumiAiToolCatalogTest.kt` — schemas, allow-listing,
  execution, error handling (real `org.json` on the test classpath so the
  assertions mean something, and no LiteRT-LM class is loaded).
* `android/app/src/test/…/RumiAiReportStoreUnitTest.kt` — verdict derivation and
  import validation.
