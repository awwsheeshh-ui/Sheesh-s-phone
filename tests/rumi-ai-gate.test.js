import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const read = path => readFileSync(path, 'utf8');

/* The acceptance gate used to run for minutes with nothing on screen: the badge
 * stayed `GATE: NOT RUN`, "This device" stayed `not read yet`, the report box
 * stayed empty, and a second tap was refused with `already_running` for no
 * visible reason. These tests drive the real screen against a fake plugin that
 * emits the same event sequence the native gate emits, so the binding is checked
 * end to end rather than asserted from source text. */

const PHASES = [
  ['preflight_native_library', 'Checking the native library'],
  ['download_model', 'Downloading the pinned model'],
  ['verify_checksum', 'Verifying checksum'],
  ['model_info', 'Reading model capabilities'],
  ['initialize_engine', 'Initializing the CPU engine'],
  ['conversation', 'Running the test prompt'],
  ['tool_call', 'Testing the read-only tool call'],
  ['release_resources', 'Releasing resources']
];

const DEVICE = {
  manufacturer: 'OPPO',
  model: 'CPH2757',
  androidVersion: '15',
  sdkInt: 35,
  socManufacturer: 'Qualcomm',
  socModel: 'SM7675',
  gpuRenderer: 'ro.hardware.egl=adreno; ro.board.platform=taro',
  thermalStatus: 'light',
  totalRamBytes: 8_000_000_000,
  availRamBytes: 2_400_000_000,
  peakRssKb: 1_812_000,
  primaryAbi: 'arm64-v8a'
};

const baseStatus = {
  ok: true,
  state: 'idle',
  initialized: false,
  generating: false,
  backend: 'CPU',
  downloaded: true,
  modelBytesOnDisk: 2588147712,
  expectedBytes: 2588147712,
  availableBytes: 60_000_000_000,
  requiredFreeBytes: 2667839488,
  nativeLibraryAvailable: true,
  primaryAbi: 'arm64-v8a',
  abis: ['arm64-v8a', 'armeabi-v7a'],
  tools: ['get_current_date_time', 'list_reminders', 'get_device_info'],
  runtimeVersion: '0.18.0',
  repoId: 'litert-community/gemma-4-E2B-it-litert-lm',
  revision: '2e12bfd869b2962984f97a1f2a26807316d534cc',
  fileName: 'gemma-4-E2B-it.litertlm',
  sizeBytes: 2588147712,
  sha256: '181938105e0eefd105961417e8da75903eacda102c4fce9ce90f50b97139a63c',
  license: 'apache-2.0',
  storagePath: '/data/user/0/com.awwsheeshh.sheeshsphone/files/rumi-ai/gemma-4-E2B-it.litertlm',
  gate: 'not_run',
  gatePhase: '',
  gatePhaseLabel: '',
  gatePhaseIndex: -1,
  gatePhaseCount: 0,
  gateOffline: false,
  gateElapsedMillis: 0
};

/** Lets every pending promise and microtask from an event burst settle. */
const settle = async (rounds = 6) => {
  for (let i = 0; i < rounds; i++) await new Promise(resolve => setTimeout(resolve, 0));
};

async function openScreen(opts = {}) {
  const dom = new JSDOM(read('web/index.html'), {
    runScripts: 'outside-only',
    url: 'https://local.test/',
    pretendToBeVisual: true
  });
  const { window } = dom;
  window.confirm = () => opts.confirm !== false;
  const listeners = {};
  const calls = [];

  // Mirrors RumiAiController's gate state: the screen treats the native side as
  // the authority, so the fake has to keep `getStatus` and the events in step.
  const counters = { getStatus: 0 };
  const native = {
    gate: opts.gate || 'not_run',
    gatePhase: '',
    gatePhaseLabel: '',
    gatePhaseIndex: -1,
    gatePhaseCount: opts.gatePhaseCount || 0,
    gateOffline: false,
    downloaded: opts.downloaded !== false,
    report: opts.report || null
  };

  const emit = (name, data) => listeners.emit?.(name, data);

  function gateEvent(kind, extra = {}) {
    emit('aiGateProgress', {
      kind,
      gate: native.gate,
      gatePhase: native.gatePhase,
      gatePhaseLabel: native.gatePhaseLabel,
      gatePhaseIndex: native.gatePhaseIndex,
      gatePhaseCount: native.gatePhaseCount,
      gateOffline: native.gateOffline,
      gateElapsedMillis: 1500,
      ...extra
    });
  }

  /**
   * Runs the gate the way the native side does: announce the run, announce each
   * phase before and after it, then leave the running state and hand over the
   * report. `stopAfter` leaves a run in flight so mid-run state can be asserted.
   */
  function runGate({ offline = false, stopAfter = null, fail = null } = {}) {
    const plan = offline
      ? [['preflight_native_library', 'Checking the native library'], ['offline_assertion', 'Checking that the network is really down'],
         ['initialize_engine', 'Initializing the CPU engine'], ['offline_conversation', 'Running the test prompt offline'],
         ['offline_tool_call', 'Testing the read-only tool call offline'], ['offline_release', 'Releasing resources']]
      : PHASES;
    native.gate = 'running';
    native.gateOffline = offline;
    native.gatePhaseCount = plan.length;
    native.gatePhaseIndex = -1;
    gateEvent('started');
    const phases = [];
    for (let i = 0; i < plan.length; i++) {
      if (stopAfter !== null && i >= stopAfter) return phases;
      const [name, label] = plan[i];
      native.gatePhase = name;
      native.gatePhaseLabel = label;
      native.gatePhaseIndex = i;
      gateEvent('phase');
      const ok = fail !== name;
      const result = { name, ok, skipped: name === 'download_model', detail: ok ? 'done' : 'refused', durationMillis: 1200 + i };
      phases.push(result);
      gateEvent('phase_result', { ok: result.ok, skipped: result.skipped, detail: result.detail, durationMillis: result.durationMillis });
    }
    const passed = fail === null;
    native.gate = passed ? 'passed' : 'failed';
    native.gatePhase = '';
    native.gatePhaseLabel = '';
    native.gatePhaseIndex = -1;
    gateEvent('finished', { passed });
    const report = {
      ok: true,
      passed,
      startedAt: '2026-12-07T18:02:11+00:00',
      finishedAt: '2026-12-07T18:11:47+00:00',
      phases,
      device: { ...DEVICE, batteryBefore: { percent: 81 }, batteryAfter: { percent: 78 }, batteryDeltaPercent: -3 },
      model: { fileName: baseStatus.fileName, sha256: baseStatus.sha256, sizeBytes: baseStatus.sizeBytes },
      notes: ['Phase 5 (offline re-run) is separate.'],
      formatted: `Rumi local AI acceptance test\nresult: ${passed ? 'PASSED' : 'DID NOT PASS'}\n`,
      persisted: true
    };
    native.report = report;
    emit('aiAcceptance', report);
    return phases;
  }

  window.SheeshPlatform = {
    rumiAi: {
      isSupported: () => true,
      getStatus: async () => {
        counters.getStatus++;
        return {
        ...baseStatus,
        downloaded: native.downloaded,
        modelBytesOnDisk: native.downloaded ? baseStatus.expectedBytes : 0,
        gate: native.gate,
        gatePhase: native.gatePhase,
        gatePhaseLabel: native.gatePhaseLabel,
        gatePhaseIndex: native.gatePhaseIndex,
        gatePhaseCount: native.gatePhaseCount,
        gateOffline: native.gateOffline
        };
      },
      isAvailable: async () => ({ supported: true, nativeLibraryAvailable: true }),
      getAcceptanceReport: async () => native.report || { ok: false, code: 'no_report' },
      downloadModel: async () => { calls.push('downloadModel'); return { ok: true, started: true }; },
      cancelDownload: async () => { calls.push('cancelDownload'); return { ok: true }; },
      verifyModel: async () => { calls.push('verifyModel'); return { ok: true }; },
      inspectModel: async () => { calls.push('inspectModel'); return { ok: true }; },
      deleteModel: async () => {
        calls.push('deleteModel');
        native.downloaded = false;
        return { ok: true, deleted: true };
      },
      initialize: async () => { calls.push('initialize'); return { ok: true, started: true }; },
      close: async () => { calls.push('close'); return { ok: true }; },
      send: async () => { calls.push('send'); return { ok: true, started: true }; },
      cancel: async () => { calls.push('cancel'); return { ok: true }; },
      executeTool: async a => { calls.push('executeTool'); return { ok: true, name: a?.name, toolOk: true, json: '{"iso":"2026-12-07T18:05:00"}' }; },
      sendToolResults: async () => { calls.push('sendToolResults'); return { ok: true, started: true }; },
      runAcceptanceTest: async a => {
        calls.push('runAcceptanceTest');
        runGate({ offline: !!a?.offline, stopAfter: opts.stopAfter ?? null, fail: opts.failPhase ?? null });
        return { ok: true, started: true, offline: !!a?.offline };
      },
      on(handler) {
        listeners.emit = (name, data) => handler(name, data);
        return () => {};
      }
    }
  };

  window.eval(read('web/js/rumi-ai.js'));
  window.RumiAi.open();
  await settle();
  const doc = window.document;
  const el = id => doc.getElementById(id);
  const btn = sel => doc.querySelector(sel);
  const log = () => el('raiLog').textContent;
  return {
    window, doc, el, btn, log, calls, native, emit, runGate, counters,
    click: async sel => { btn(sel).dispatchEvent(new window.MouseEvent('click', { bubbles: true })); await settle(); }
  };
}

test('tapping Run acceptance test shows live step progress and locks the buttons', async () => {
  const s = await openScreen({ stopAfter: 3 });
  await s.click('[data-rai-gate]');
  assert.equal(s.el('raiGate').textContent, 'gate: RUNNING');
  assert.match(s.el('raiGateStep').textContent, /Step 3 of 8/);
  // stopAfter: 3 means phases 0..2 were announced, so the third is the checksum.
  assert.match(s.el('raiGateStep').textContent, /Verifying checksum/);
  assert.equal(s.el('raiGateProgress').hidden, false, 'the progress box is shown during a run');
  assert.ok(Number(s.el('raiGateBar').style.width.replace('%', '')) > 0, 'the bar has fill');
  // A second tap would be refused natively with already_running, so the button
  // must not offer one.
  assert.equal(s.btn('[data-rai-gate]').disabled, true, 'Run acceptance test is disabled mid-run');
  assert.equal(s.btn('[data-rai-gate-offline]').disabled, true, 'Run offline phase is disabled mid-run');
  assert.equal(s.btn('[data-rai-delete]').disabled, true, 'the gate owns the engine, so Delete is disabled');
  assert.equal(s.btn('[data-rai-init]').disabled, true, 'Initialize is disabled mid-run');
  assert.equal(s.btn('[data-rai-send]').disabled, true, 'Send is disabled mid-run');
  assert.match(s.log(), /acceptance gate started · 8 phases/);
  assert.match(s.log(), /gate 3\/8: Verifying checksum/);
});

test('each finished phase is listed with its verdict', async () => {
  const s = await openScreen({ stopAfter: 3 });
  await s.click('[data-rai-gate]');
  const items = [...s.el('raiGateSteps').children];
  assert.equal(items.length, 3, 'three phases recorded');
  assert.match(items[0].textContent, /Checking the native library/);
  assert.match(items[1].textContent, /Downloading the pinned model/);
  assert.match(items[2].textContent, /Verifying checksum/);
  assert.equal(items[0].className, 'pass');
  assert.equal(items[1].className, 'skip', 'an already-downloaded model is a skip, not a pass or a fail');
  assert.match(items[0].textContent, /1\.2 s/, 'the phase duration is shown');
});

test('a completed run flips the badge, fills This device, renders the report and enables Copy', async () => {
  const s = await openScreen();
  assert.equal(s.btn('[data-rai-copy]').disabled, true, 'Copy report needs a report');
  assert.match(s.el('raiDevice').textContent, /not read yet/);
  await s.click('[data-rai-gate]');

  assert.equal(s.el('raiGate').textContent, 'gate: PASSED');
  assert.equal(s.el('raiGate').className, 'rai-pill pass');
  assert.match(s.el('raiReport').textContent, /result: PASSED/, 'the formatted report is rendered');
  assert.equal(s.btn('[data-rai-copy]').disabled, false, 'Copy report is enabled once a report exists');
  assert.equal(s.btn('[data-rai-gate]').disabled, false, 'the buttons come back after the run');

  // The telemetry that only a real run can produce.
  const device = s.el('raiDevice').textContent;
  assert.match(device, /OPPO CPH2757/, 'Device is filled from the report');
  assert.match(device, /15 \(API 35\)/, 'Android version is filled');
  assert.match(device, /Qualcomm SM7675/, 'SoC is filled from what the platform reported');
  assert.match(device, /adreno/, 'GPU renderer is filled, not "not read yet"');
  assert.match(device, /light/, 'Thermal is filled');
  assert.match(device, /1812000 kB/, 'Peak RSS during run is filled');
  assert.doesNotMatch(device, /not read yet/);
  assert.match(s.el('raiNotice').textContent, /Acceptance gate passed on this device/);
});

test('a failed phase is reported as NOT PASSED and the run still unlocks the screen', async () => {
  const s = await openScreen({ failPhase: 'tool_call' });
  await s.click('[data-rai-gate]');
  assert.equal(s.el('raiGate').textContent, 'gate: NOT PASSED');
  assert.equal(s.el('raiGate').className, 'rai-pill fail');
  assert.equal(s.btn('[data-rai-gate]').disabled, false, 'a failed run must leave the button usable');
  assert.equal(s.btn('[data-rai-copy]').disabled, false, 'a failed report is still copyable evidence');
  assert.match(s.el('raiNotice').textContent, /not verified yet/i);
  const failed = [...s.el('raiGateSteps').children].filter(li => li.className === 'fail');
  assert.equal(failed.length, 1);
  assert.match(failed[0].textContent, /Testing the read-only tool call/);
});

test('reopening the screen mid-run shows the run in progress', async () => {
  // The gate thread outlives the screen, so a reopened screen must not look idle
  // and offer a tap that native will refuse.
  const s = await openScreen({ gate: 'running', gatePhaseCount: 8 });
  s.native.gatePhase = 'conversation';
  s.native.gatePhaseLabel = 'Running the test prompt';
  s.native.gatePhaseIndex = 5;
  await s.window.RumiAi.refresh();
  await settle();
  assert.equal(s.el('raiGate').textContent, 'gate: RUNNING');
  assert.match(s.el('raiGateStep').textContent, /Step 6 of 8/);
  assert.match(s.el('raiGateStep').textContent, /Running the test prompt/);
  assert.equal(s.btn('[data-rai-gate]').disabled, true);
  assert.match(s.el('raiNotice').textContent, /acceptance gate is running/i);
});

test('the offline phase runs its own plan and asserts the network is down', async () => {
  const s = await openScreen();
  await s.click('[data-rai-gate-offline]');
  assert.ok(s.calls.includes('runAcceptanceTest'));
  const labels = [...s.el('raiGateSteps').children].map(li => li.textContent);
  assert.equal(labels.length, 6, 'the offline plan has six phases');
  assert.ok(labels.some(t => /network is really down/i.test(t)), 'the offline assertion is shown');
  assert.ok(labels.some(t => /offline/i.test(t)), 'offline phases are labelled as offline');
  assert.match(s.log(), /offline/, 'the run is logged as offline');
  assert.equal(s.el('raiGate').textContent, 'gate: PASSED');
});

test('deleting the model does not throw and clears what the model backed', async () => {
  const s = await openScreen();
  await s.emit('aiModelInfo', { modelType: 'LLM', maxContextTokens: 32768, supportsFunctionCalling: true });
  await settle();
  assert.ok(s.el('raiModelInfo').textContent.length > 0, 'model info is shown before the delete');
  await s.click('[data-rai-delete]');

  assert.ok(s.calls.includes('deleteModel'), 'the delete reached the plugin');
  // The v1.1.358 defect: `renderAvailability is not defined` surfaced here as a
  // failed action in the event log, and the refresh it aborted left the screen
  // describing a model that was no longer on disk.
  assert.doesNotMatch(s.log(), /action delete failed/);
  assert.doesNotMatch(s.log(), /renderAvailability/);
  assert.doesNotMatch(s.log(), /could not draw/);
  assert.equal(s.el('raiModelInfo').textContent, '', 'model info is cleared');
  assert.match(s.log(), /model deleted; storage reclaimed/);
  await settle();
  assert.match(s.el('raiProgress').textContent, /0 MiB of 2\.41 GiB/, 'the bar reflects an absent model');
});

test('a restored report is never shown as this device passing', async () => {
  const s = await openScreen();
  s.native.report = {
    ok: true, passed: true, restoredFromBackup: true, phases: [{ name: 'release_resources', ok: true, skipped: false }],
    device: DEVICE, formatted: 'Rumi local AI acceptance test\nresult: PASSED\n'
  };
  await s.window.RumiAi.refresh();
  await settle();
  assert.equal(s.el('raiGate').textContent, 'gate: restored');
  assert.equal(s.el('raiGate').className, 'rai-pill warn');
  assert.match(s.el('raiNotice').textContent, /restored from a backup/i);
  assert.doesNotMatch(s.el('raiNotice').textContent, /verified here/i);
});

test('an unsupported device is offered no gate run', async () => {
  const dom = new JSDOM(read('web/index.html'), { runScripts: 'outside-only', url: 'https://local.test/', pretendToBeVisual: true });
  dom.window.SheeshPlatform = {
    rumiAi: {
      isSupported: () => true,
      getStatus: async () => ({ ...baseStatus, nativeLibraryAvailable: false, downloaded: false, modelBytesOnDisk: 0 }),
      getAcceptanceReport: async () => ({ ok: false, code: 'no_report' }),
      runAcceptanceTest: async () => ({ ok: false, code: 'refused', error: 'native unavailable' }),
      on(handler) { return () => {}; }
    }
  };
  dom.window.eval(read('web/js/rumi-ai.js'));
  dom.window.RumiAi.open();
  await settle();
  const doc = dom.window.document;
  assert.equal(doc.querySelector('[data-rai-gate]').disabled, true);
  assert.equal(doc.querySelector('[data-rai-gate-offline]').disabled, true);
  assert.equal(doc.querySelector('[data-rai-download]').disabled, true);
  assert.equal(doc.querySelector('[data-rai-init]').disabled, true);
  assert.match(doc.getElementById('raiDevice').textContent, /NO — this ABI is unsupported/);
});

test('a native refusal is logged and leaves the screen usable', async () => {
  const s = await openScreen();
  s.window.SheeshPlatform.rumiAi.runAcceptanceTest = async () => ({ ok: false, code: 'already_running', error: 'An acceptance test is already running.' });
  await s.click('[data-rai-gate]');
  assert.match(s.log(), /runAcceptanceTest refused: already_running/);
  assert.equal(s.btn('[data-rai-gate]').disabled, false, 'a refusal must not lock the screen');
  assert.equal(s.el('raiGate').textContent, 'gate: not run');
});

test('the device card shows the run peak, not the watermark the process arrived with', async () => {
  // The real OPPO CPH2757 report: device.peakRssKb was sampled before the first
  // phase, so it held 303692 kB while the run actually peaked at 1706712 kB.
  // VmHWM only rises, so the largest figure in the report is the honest one.
  const report = {
    ok: true,
    passed: true,
    phases: [
      { name: 'initialize_engine', ok: true, skipped: false, metrics: { peakRssKb: 1361688 } },
      { name: 'conversation', ok: true, skipped: false, metrics: { peakRssKb: 1672424 } },
      { name: 'release_resources', ok: true, skipped: false, metrics: { peakRssKb: 1706712 } }
    ],
    device: { ...DEVICE, peakRssKb: 303692 },
    formatted: 'Rumi local AI acceptance test\nresult: PASSED\n'
  };
  const s = await openScreen({ report });
  await s.window.RumiAi.refresh();
  await settle();
  const device = s.el('raiDevice').textContent;
  assert.match(device, /1706712 kB/, 'the peak from the phases is shown');
  assert.match(device, /1\.63 GiB/, 'and rendered in units a person can compare to RAM');
  assert.doesNotMatch(device, /303692/, 'the pre-run watermark is not presented as the run peak');
});

test('a burst of streamed tokens does not ask native for status per token', async () => {
  const s = await openScreen();
  const afterOpen = s.counters.getStatus;
  assert.ok(afterOpen >= 1, 'opening the screen reads status at least once');
  for (let i = 0; i < 60; i++) s.emit('aiToken', { text: `token${i} ` });
  await settle();
  // getStatus() stats the model file and runs a StatFs; sixty of those a second
  // competes with the inference that is producing the tokens.
  assert.equal(
    s.counters.getStatus, afterOpen,
    'streamed tokens render from the event payload without a native round trip'
  );
  assert.match(s.el('raiStream').textContent, /token0 token1 /, 'the tokens still reach the screen');

  // State changes do refresh — once for the burst, not once per event.
  s.emit('aiState', { state: 'generating' });
  s.emit('aiState', { state: 'ready' });
  await settle();
  assert.equal(s.counters.getStatus, afterOpen, 'coalesced, so nothing has fired yet');
  await new Promise(resolve => setTimeout(resolve, 500));
  await settle();
  assert.equal(s.counters.getStatus, afterOpen + 1, 'a burst of state events costs exactly one refresh');
});

test('every renderer the screen calls actually exists', async () => {
  // The defect that shipped in v1.1.358: a call to a renderer whose definition an
  // earlier edit had removed, which rejected every refresh and blanked the panel.
  const source = read('web/js/rumi-ai.js');
  const called = new Set([...source.matchAll(/\b(render[A-Za-z]+|syncControls|onGateProgress|onReport|refresh|logLine|safe|mb|pct|esc|stepNo)\s*\(/g)].map(m => m[1]));
  const declared = new Set([...source.matchAll(/function\s+([A-Za-z0-9_]+)\s*\(/g)].map(m => m[1]));
  const missing = [...called].filter(name => !declared.has(name));
  assert.deepEqual(missing, [], `called but never defined: ${missing.join(', ')}`);
});
