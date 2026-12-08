# Rumi Local AI (LiteRT-LM, on-device)

Rumi can run a language model **entirely on the phone** — no cloud call, no API
key, no network during generation. This document records what is pinned, how it
is isolated from the rest of the build, and — most importantly — **what has and
has not been proven on real hardware**.

> **Status: device-verified on one handset — OPPO CPH2757, 2026-12-08.**
> The on-device acceptance gate reported `PASSED` twice on real hardware: the
> online plan (eight phases, 33.1 s) and the offline plan with airplane mode on
> (six phases, 17.4 s, `networkAvailable: false`). Both reports, their
> measurements and their limits are recorded below.
>
> What that does *not* establish: a Gradle build passing is still not the
> acceptance gate, and **one handset is not a fleet** — a pass on `SM7550` says
> nothing about other SoCs. Both runs happened in a process that had already
> loaded the model, so no cold-start figure exists yet. The in-app diagnostics
> screen shows the gate state from the last real run *on that device*; it never
> shows a green tick by default, and a report restored from backup is labelled
> `restored` rather than passed.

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

Target device: **OPPO CPH2757** — confirmed by a passing run as `OP5F15L1`,
board `crow`, Android 16 (API 36), SoC `QTI SM7550`, Adreno GPU, `arm64-v8a`
only, 11.76 GB RAM. The SoC and GPU are read from the platform
(`Build.SOC_MANUFACTURER` / `SOC_MODEL` on API 31+) — never guessed from
`Build.HARDWARE`, which here reports only `qcom`.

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

## First device result (OPPO CPH2757, 2026-12-08)

The online gate **PASSED** on real hardware — all eight phases, in 33.1 s with
the model already on disk. This is the first result this repository has ever
been able to record; until now every number below was a claim from a model card.

Device as detected: `OPPO CPH2757` / `OP5F15L1`, board `crow`, Android 16
(API 36), SoC `QTI SM7550`, `ro.hardware.egl=adreno`, ABI `arm64-v8a` (only),
11.76 GB RAM with 4.26 GB available, 85.8 GB free storage, thermal `light`,
battery 19 % before and after (delta 0).

| Phase | Result | Time |
| --- | --- | --- |
| `preflight_native_library` | PASS | 0 ms |
| `download_model` | SKIP — already present, verification still ran | — |
| `verify_checksum` | PASS — SHA-256 matched the pinned revision | 4.96 s |
| `model_info` | PASS | 2.01 s |
| `initialize_engine` | PASS — CPU, 4 threads | 771 ms |
| `conversation` | PASS — 149 characters | 10.08 s |
| `tool_call` | PASS — `get_current_date_time`, allow-listed | 10.09 s |
| `release_resources` | PASS — second close was a safe no-op | 200 ms |

Throughput against the model card's S26 Ultra CPU reference:

| Metric | This device | Reference | Note |
| --- | --- | --- | --- |
| Prefill | 79.5 tok/s | 557 tok/s | ~7x slower |
| Decode | 7.70 tok/s | 47 tok/s | ~6x slower |
| Time to first token | 6.30 s (library: 5.79 s) | 1.8 s | prompt prefill dominates |
| Peak RSS | 1.67 GiB | 1733 MB | matches: memory is model-size bound |

Memory tracks the reference almost exactly, which is what a 2.59 GB artifact
should do; throughput does not, because `SM7550` is a mid-range part. The
practical consequences are real and are why the UI streams: **6 s before the
first token** means a reply must not look hung, and **7.7 tok/s** is readable
but not conversational-snappy. Context stays capped at 4096 of the bundle's
32003 to bound KV-cache growth while the overlay service is also resident.

The tool phase is worth reading in full, because it is the evidence that
function calling works here: the model requested `get_current_date_time` with
`{}`, the gate waited for the turn to finish, executed it through the allow-list,
returned the result, and the model answered *"The exact current date and time on
this device is Tuesday, 8 December 2026 at 12:11 AM in the Asia/Kolkata time
zone."* — which matches the report's own window of 00:10:54 → 00:11:27 +05:30.
The model did not guess the time; it read it from the tool.

### What the artifact's own metadata says

`ModelInfo` for this exact bundle reports: type `LLM`, `maxContextTokens` 32003,
`isDynamicContext` true, `supportedTextBackends` **[CPU, GPU]**,
`supportsFunctionCalling` **false**, `supportsThinking` false,
`supportsSpeculativeDecoding` true, `inputModalities` [text, vision, audio],
`minRuntimeVersion` **absent**.

Two of those contradict what was observed, and the gate now records both rather
than letting a reader trust either number alone:

* **`supportsFunctionCalling: false` while the tool phase passed.** The flag is
  advisory metadata, not a capability test — on this artifact it understates
  what works. Tools are wired on the strength of the phase, not the flag.
* **`supportedTextBackends` includes GPU for this same file.** The CPU-only
  choice is therefore a *verification* decision, not an artifact limitation, and
  the earlier assumption that GPU needs the separate `-gpu` bundle is wrong for
  this model. Enabling it would still require declaring `libOpenCL.so` via
  `<uses-native-library>`, its own on-device gate, and keeping the CPU path —
  but it is the obvious next step, since the reference GPU numbers (3808 tok/s
  prefill, 52 tok/s decode, 0.3 s TTFT) are an order of magnitude beyond what
  this device reaches on CPU.

`minRuntimeVersion` being empty means the pinned-runtime gate could not check
this bundle; runtime 0.18.0 loaded and ran it regardless, and the report says so.

### Phase 5: the offline run (same device, 00:42 IST)

Airplane mode on, then the offline plan: **PASSED**, six phases in 17.4 s, with
`offline_assertion` recording *"Network confirmed unavailable (airplane mode or
no connectivity)"* and `device.networkAvailable: false`. **On-device inference
with no network is now proven on this device**, including the tool call — the
model asked for `get_current_date_time` and answered *"Tuesday, 8 December 2026
at 12:42 AM in the Asia/Kolkata time zone"* against a window of 00:42:01 →
00:42:19. No tool in the catalogue reaches the network, so nothing was silently
served from connectivity.

| Metric | Offline run | Online run 31 min earlier |
| --- | --- | --- |
| Initialize | 368 ms | 771 ms |
| Prefill | 128.9 tok/s | 79.5 tok/s |
| Decode | 8.95 tok/s | 7.70 tok/s |
| Time to first token | 4.04 s (library 3.60 s) | 6.30 s (library 5.79 s) |
| Thermal | `none` | `light` |
| Battery | 15 % → 15 %, delta 0 | 19 % → 19 %, delta 0 |

The second run is faster everywhere, most sharply on prefill (+62 %). The likely
cause is warm state — the 2.59 GB artifact was already in the page cache after
the first run, and prefill is dominated by reading weights. Treat neither pair
of numbers as precise: **run-to-run variance on this device is tens of percent**,
so the honest summary is "roughly 80–130 tok/s prefill, 8–9 tok/s decode, 4–6 s
to first token". Decode barely moved, which fits: decoding is compute and
memory-bandwidth bound per token, not file-read bound.

Two things this report also demonstrates, because it was produced by v1.1.361:

* `nativeLibDir` is filled — `/data/app/…/com.awwsheeshh.sheeshsphone-…/lib/arm64`.
* `peakRssKbAtStart` appears next to `peakRssKb`, and **both read 1692272 kB**.
  That equality is the tell: `VmHWM` is a process-lifetime high-water mark, so a
  second gate in the same process cannot report a lower peak than the first. This
  figure was inherited from the online run thirty minutes earlier and is *not* a
  measurement of the offline phases. The gate now writes that into the report
  notes instead of letting the number masquerade as this run's own. Measuring one
  run in isolation means restarting the app first.

Two later runs on v1.1.362 (02:28 and 02:29 IST) repeated both plans and added a
caution the first pair could not show: sustained decode heats the handset.
Thermal went `light` then `moderate` within ninety seconds, and throughput fell
with it — decode 6.6 tok/s and TTFT 7.9 s on the warm-online run, against 8.95
and 4.04 s half an hour earlier. **Treat every figure in this document as a
thermal-state-dependent range**, and expect the third consecutive run to be the
slowest. Battery stayed flat to the percent across each run (11 % → 11 %),
which says nothing precise at that resolution.

Those runs also exposed that the *gate* was never the whole product. The
diagnostics conversation box and Chat with Rumi both looked dead on a device
whose gate was green, for three separate reasons, all now fixed and tested:

* The web bridge's `send`, `executeTool` and `sendToolResults` only understood
  positional arguments, while the diagnostics screen passes one options object.
  The model received the literal string `[object Object]`, the tool catalogue
  refused the name `[object Object]`, and `sendToolResults` got an empty list
  that the runtime rejected in silence — hence an Execute button that did
  nothing and no error anywhere. The gate never touches those paths, which is
  why it stayed green throughout.
* The chat treated an idle engine as a dead end and refused conversation, even
  though the verified model sat on disk. It now loads it on demand.
* Nothing executed a tool the model requested mid-chat, so the turn closed on
  the request. The chat now runs the same allow-listed execute-and-return loop
  as the gate.

A green gate proves the engine; it does not prove the conversation UI. Both
need tests, and both now have them (`tests/rumi-bridge-args.test.js` drives the
real bridge against a recording plugin in both call shapes).

### One app, and who owns a tool call

Everything the model backs is now a single in-app **Rumi AI** app with four
pages — Chat, Memory, Nudges, Model & gate — instead of a chatbox view and a
diagnostics view reached from different corners of the phone. Old route names
(`rumiAi`, `rumiChat`) still work and choose the page, so every existing entry
point lands where it used to.

The consolidation started as ergonomics and became a correctness fix. The
v1.1.363 screenshots showed follow-up chat messages degrading into `…(no reply)`
plus a repeated tail of an earlier answer, while the diagnostics screen showed
the same tool call still unexecuted. The mechanism: the diagnostics screen
subscribed to native events on open and **never unsubscribed on close**, so an
operator moving between the two screens left two live subscribers; both
executed the same requested tool call and both sent results, and the
conversation absorbed a second, bogus tool turn. KV-cache desync followed, and
it presented as a model that had stopped listening.

Two guards, because either screen alone cannot be trusted to be single-owner:

* The runtime accepts tool results only for a turn that actually requested them
  (`toolTurnPending`, refused as `no_pending_tool_turn`). A duplicate executor
  is now refused loudly instead of corrupting state silently.
* `RumiAi.close()` drops the event subscription, navigation drops it, and the
  hub opens it exactly while the Model page is live.

The chat also gained honest recovery: a 1.2 s grace window before declaring a
turn empty (tokens have arrived after `aiDone` on device), a visible
"🔧 asked for: …" line when the model reaches for a tool, and a ⟳ header action
that reloads the model with a clean conversation context — because repeated
tails are KV-cache state, not a broken model, and the operator deserves a cure
on screen rather than an app restart.

One defect this report exposed: its last phase is printed as `release_resources`
— the *online* plan's name — inside an offline report. `releasePhase()` hardcoded
it while every other phase honoured the name the plan declared, so the one
durable artifact the gate produces disagreed with the plan it ran. `phase()` now
renames any result to the declared name, and `RumiAiReportStore` keeps accepting
both spellings so reports already saved on devices still verify.

## Backend choice: CPU by default, GPU opt-in

Earlier revisions of this document said "no GPU acceleration" as a rule. The
owner asked for the GPU path in round 12, so it exists now — but only as a
choice, never as a default, and never as a claim.

* **Selection.** `RumiAiRuntime.initialize(…, backendPref)` builds
  `EngineConfig(backend = …)`. `Backend.GPU()` takes no arguments in LiteRT-LM
  0.18.0 (it is declared in `Config.kt`, not a `Backend.kt`); CPU takes an
  optional `threadCount`.
* **Preference is persisted** in the `rumi_ai_backend` SharedPreferences file
  (`cpu` | `gpu`, anything else refused), so a choice that survives a restart is
  the choice the operator made. Path: diagnostics **BACKEND** card →
  `rumiAi.setBackend({backend})` → `RumiAiPlugin.setBackend` →
  `RumiAiBridge.setBackendPreference` → controller → runtime.
* **Fallback is the safety net.** A GPU engine that throws during construction
  or `initialize()` is caught, the reason is written to `backendNote` and
  `Log.w`, and the CPU engine is started instead. Only if *that* also fails does
  the run report an error. `activeBackend` and `InitReport.backend` say `GPU`
  only when the GPU engine actually started (`chosenBackend`), so a silent
  fallback can never be reported as GPU success.
* **Manifest.** `<uses-native-library android:name="libOpenCL.so"
  android:required="false" />` — optional, so handsets without an OpenCL driver
  still install and still run on CPU.
* **What is expected, and what is not.** This SoC (`SM7550`) is decode-bound on
  CPU (~7–9 tok/s). The published reference handset gains most from GPU on
  *prefill* and time-to-first-token (CPU 557 tok/s prefill / 1.8 s TTFT vs GPU
  3808 / 0.3 s), with decode barely moving (47 → 52 tok/s). So the plausible win
  here is a faster first token, not faster streaming.
* **The gate narrates the choice.** `RumiAiGateSequence.labelFor(name, pref)`
  returns "Initializing the GPU engine (falls back to CPU if it cannot start)"
  for a GPU run and the usual CPU wording otherwise; the acceptance runner
  passes `controller.backendPreference()` in. No other phase label depends on the
  backend. Two JVM tests in `RumiAiGateSequenceTest.kt` pin this, including that
  the GPU wording never contains "accelerat" — a fallback is possible, so the
  label must not promise what the run may not deliver.
* **Output can differ.** GPU backends default to `ActivationDataType.FLOAT16`
  where CPU defaults to `FLOAT32`; we do not set `activationDataType`, so a GPU
  run may phrase answers differently. That is another reason a GPU gate run has
  to be read as its own result rather than as "the same thing, faster".

**Unverified.** No handset has run the GPU path. Until a gate run reports
`PASSED` with `backend: GPU`, the diagnostics card keeps saying so, and CPU
remains what a fresh install uses.

## The leak that executed one tool call twice (round 13)

A device report arrived showing the chat half-broken while the engine was
healthy: log lines duplicated ×2, ×3, ×5; a `no_pending_tool_turn` error bubble
on top of a perfectly good answer; the NEXT send answering "Model failed to
start." on a running engine; and a gate run that failed in 1 ms with
`already_initialized` while its note claimed "the CPU path is not usable on
this device" — on a device that had been conversing minutes earlier.

**Root cause: `SheeshPlatform.rumiAi.on()` raced its own unsubscribe.**
`addListener` resolves asynchronously. The unsubscribe closure removed whatever
handles had landed by then — so an unsubscribe that arrived *first* removed
nothing, and the handles landed afterwards and stayed registered forever. Every
quick open/close or short turn leaked a whole generation of listeners, and each
leaked generation re-ran its handler on every later event. A leaked *chat*
generation executed `answerToolCalls` on every subsequent `aiToolCall`, so one
model tool request produced two or three `sendToolResults`; the runtime's
`toolTurnPending` guard refused the duplicates (correctly); the refusal arrived
as `aiError`, which (a) finished the live turn as an error bubble and (b) moved
the controller state to `failed` through `fail()`, so the next send's health
check read `failed` and served the "Model failed to start." fallback.

**Fixes, each with a regression test:**

* the bridge marks the subscription `closed`, removes late handles on arrival
  and stops feeding the handler immediately;
* the chat turn handler returns early once its turn has settled, so a listener
  that outlives its turn can never act again;
* the chat ignores `aiError` with code `no_pending_tool_turn` — a guard doing
  its job is not this turn failing;
* the controller keeps the engine state for guard refusals
  (`NON_FATAL_ERRORS`: `no_pending_tool_turn`, `no_tool_results`, `busy`,
  `already_initialized`, `not_initialized`) while still emitting the error
  event, so logs stay honest but "failed" means the engine failed;
* the gate releases a live engine before its initialize phase (both plans,
  queued on the runtime's single executor so the order is safe) and notes that
  it did; its stop notes now quote the actual refusal instead of issuing a
  hardware verdict;
* the chat pill subscribes to state events (one permanent listener, health
  only — it can never execute a tool) instead of waiting for open/send/60 s
  poll;
* inside the hub the chat's own back button and tab row are hidden: the hub
  already owns navigation, and two stacked nav bars read as a broken screen.

**Why round 11's hub test did not catch it:** its fake `on()` unsubscribe
cleared *all* subscriptions, so a leaked generation looked exactly like a clean
teardown. The fake now removes per handler, like Capacitor's real listeners,
and the hub tests assert the new ownership: one health listener on chat pages,
plus the diagnostics listener only while the Model page is live, and nothing on
a chat page executing a tool call from a native event.

Replies also led with poetry where answers belonged; the persona instruction
now says to answer or confirm first and keep it to a few sentences. That is a
prompting change on a 2 B model: expect improvement, not transformation, and
judge it on device.

### The 08:05 IST gate attempt (2026-12-08): DID NOT PASS

Recorded as run, not as rumour: `preflight` PASS, `download_model` SKIP (model
present), `verify_checksum` PASS (3089 ms), `model_info` PASS
(`supportedTextBackends: [CPU, GPU]`), `initialize_engine` FAIL in 1 ms with
`already_initialized` — the chat was holding the engine. Total 6072 ms, peak RSS
1 520 316 kB against 769 388 kB at start. The report's note then said the CPU
path was unusable, which this section exists to contradict: the same log shows
prefill 41–83 tok/s and decode 3.6–9.5 tok/s across that morning's
conversations. With the gate releasing the live engine first, a re-run on the
next build is the first gate attempt that can pass on a device that has been
chatting.

## Round 14: conversation reset, context sync and native nudges

**`resetConversation()`** — web `clearHistory`, the "wipe Rumi data" button and
forgetting a model-provided memory all call through
`platform-bridge → RumiAiPlugin → RumiAiBridge → RumiAiRuntime`. The runtime closes
the `Conversation` handle and opens a new one on the **same engine**: the model
stays loaded, the KV cache does not survive. Guards: `not_initialized` and `busy`
are refused without side effects; a failed re-open marks the runtime
uninitialised and reports honestly. Event `conversationReset` reaches JS as
`aiConversationReset`.

**`syncContext(snapshot)`** — the chat UI pushes a read-only snapshot (open tasks,
habits, goals, public memories, study state, nudge policy; private notes never
travel) into SharedPreferences (`rumi_ai_context`/`snapshot`). The native
`DataProvider` reads it back, which powers five new tools —
`get_today_overview`, `list_open_tasks`, `get_goal_progress`, `get_habit_status`,
`search_memories` — bringing the catalog to **11 read-only tools**. No snapshot yet
means the tools say so; they never invent data. Writes remain behind the
deterministic action engine with confirmation and Undo.

**`RumiNudgeWorker`** — see `docs/RUMI_MEMORY.md` (Proactive nudges). Policy port
lives in `RumiNudgePolicy.kt` (pure Kotlin, JVM-testable, no Android imports);
`RumiNudgePolicyTest` mirrors the web policy tests: OFF by default, neutral on
unlabelled apps, labelled-over-threshold inside a window nudges, cooldown /
daily cap / quiet hours / outside-window refuse.

**Empty tool turns and tool discipline (device round)** — the composed context
carries answering rules (notes that answer are used; tasks ≠ reminders; tools
only for live data), and a tool turn the model leaves empty now shows the raw
tool data, labelled as such, instead of "…(no reply)". Prompt logic only: the
model, runtime and artifact stay pinned.

**Bubble action hygiene** — `ACTION_DAILY_REMINDER` no longer queues quick actions
for a bubble that won't show (companion hidden), which previously left stale
buttons attached to the next unrelated bubble.

## What is not claimed

* No verified GPU run. The GPU backend is reachable and opt-in (above), but no
  device has executed it, so no speed, stability or output-quality claim is
  made for it. CPU is still the default and still the only proven path.
* No NPU/vendor bundle. `Backend.NPU` and `Backend.GOOGLE_TENSOR` are not
  referenced.
* Nothing is proven on a cold process. Both passing runs above happened in a
  process that had already loaded the model once, so the memory figure is
  inherited and the timings are warm-state timings. A cold-start run — first
  launch after a reboot, model read from flash — has not been measured, and it
  will be slower than either table above.
* No generalisation from one handset. A pass on `SM7550` says nothing about
  other SoCs, and the throughput above is that device's, not a floor.
* No silently swapped model: the artifact, revision and checksum are pinned and
  test-guarded — and the run above verified all 2588147712 bytes against the
  pinned SHA-256 before initializing.

## Tests

* `tests/rumi-local-ai.test.js` — pinning, isolation, storage/backup exclusion,
  the backend contract (CPU default, GPU opt-in, fallback reporting, optional
  `libOpenCL.so`, and a diagnostics card that offers GPU without claiming it
  works), read-only tools, acceptance-gate coverage, plugin registration,
  web-layer behaviour.
* `tests/rumi-ai-progress.test.js` — executes the screen in JSDOM: status
  render, download bar/label movement from real events, verification wording,
  button gating on an unsupported ABI, and that every called renderer exists.
* `tests/rumi-ai-gate.test.js` — drives a full simulated gate against the real
  screen: live step progress and button locking mid-run, per-phase verdicts,
  badge/report/telemetry/Copy after completion, a failed phase, reopening
  mid-run, the offline plan, model deletion, a restored report, the run peak
  against the pre-run memory watermark, and that a burst of streamed tokens
  costs no native round trips.
* `rumi-ai/src/test/.../RumiAiGateSequenceTest.kt` — plan ordering, phase
  indices, tool-turn sequencing and the pass/skip/release verdict, on the JVM.
* `tests/rumi-chat-core.test.js` (round 14) — session summary written/persisted/
  restored/composed, summary budget, `providedEver` record-and-forget,
  `clearHistory` resetting the native conversation exactly once, compaction
  announced in-prompt.
* `app/src/test/.../RumiNudgePolicyTest.kt` (round 14) — the native policy port:
  defaults OFF, refusal order, honesty sentence, dedupe key.
* Device-round regressions: task phrasings parse deterministically; generic
  completion targets resolve-or-ask without mutating; the empty tool turn shows
  labelled raw data; the bubble window's touch flag flips with its buttons
  (static check on the service source).
* `tests/rumi-bridge-args.test.js` — the real platform bridge against a
  recording plugin: both call shapes for send/executeTool/sendToolResults, and
  that a stringified object can never reach the model as text.
* `tests/rumi-hub.test.js` — the Rumi AI app: pages mount inside one view, the
  native subscription exists exactly while the Model page is live and not on
  chat pages, the runtime refuses a second tool-result send, and the BACKEND
  card renders both choices, sends the click to the plugin and shows a GPU
  fallback note (executed in JSDOM, because a rendered-card bug is invisible to
  `node --check`).
* `tests/rumi-companion.test.js` — bubble quick actions: the native allow-list
  is exactly the web `BUBBLE_ACTIONS` list, unknown ids never become buttons,
  the row is capped at three and kept up long enough to tap, snooze goes through
  the shared `handleAction` and reports when it did nothing, and outbox actions
  reach the overlay with human labels.
* `tests/rumi-bridge-args.test.js` also pins the round-13 listener-leak fix: an
  unsubscribe that races `addListener` still removes every handle, late handles
  are removed on arrival, and a closed subscription is never fed again.
* `tests/rumi-chat-ui.test.js` — a refused duplicate send no longer kills the
  turn it lands in, and a settled turn executes no tool call however loud the
  event.
* `tests/rumi-daily-routing.test.js` — the routes those buttons deep-link with
  land on the page they are labelled with, AI routes land inside the single Rumi
  AI app, and an invented route still lands somewhere real.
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
