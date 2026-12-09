import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const read = path => readFileSync(path, 'utf8');

/* A bug shipped in v1.1.358: `refresh()` called a renderer that no longer
 * existed, so every refresh rejected. The download bar never moved, the label
 * beside it never filled in, and nothing said why — the bridge's event dispatch
 * swallowed the error. These tests drive the real screen with a fake plugin so
 * the panel's behaviour is checked end to end, not just its syntax. */

const STATUS = {
  ok: true,
  state: 'downloading',
  initialized: false,
  generating: false,
  backend: 'CPU',
  downloaded: false,
  modelBytesOnDisk: 0,
  expectedBytes: 2588147712,
  availableBytes: 90_000_000_000,
  requiredFreeBytes: 2667839488,
  nativeLibraryAvailable: true,
  primaryAbi: 'arm64-v8a',
  abis: ['arm64-v8a', 'armeabi-v7a'],
  tools: ['get_current_date_time', 'get_device_info'],
  runtimeVersion: '0.18.0',
  repoId: 'litert-community/gemma-4-E2B-it-litert-lm',
  revision: '2e12bfd869b2962984f97a1f2a26807316d534cc',
  fileName: 'gemma-4-E2B-it.litertlm',
  sizeBytes: 2588147712,
  sha256: '181938105e0eefd105961417e8da75903eacda102c4fce9ce90f50b97139a63c',
  license: 'apache-2.0',
  storagePath: '/data/user/0/com.awwsheeshh.sheeshsphone/files/rumi-ai/gemma-4-E2B-it.litertlm'
};

async function openScreen(overrides = {}) {
  const dom = new JSDOM(read('web/index.html'), {
    runScripts: 'outside-only',
    url: 'https://local.test/',
    pretendToBeVisual: true
  });
  const { window } = dom;
  const listeners = {};
  const calls = [];
  window.SheeshPlatform = {
    rumiAi: {
      isSupported: () => true,
      getStatus: async () => ({ ...STATUS, ...(overrides.status || {}) }),
      isAvailable: async () => ({ supported: true, nativeLibraryAvailable: true }),
      getAcceptanceReport: async () => overrides.report || { ok: false, code: 'no_report' },
      downloadModel: async () => { calls.push('downloadModel'); return { ok: true, started: true }; },
      cancelDownload: async () => { calls.push('cancelDownload'); return { ok: true }; },
      runAcceptanceTest: async () => { calls.push('runAcceptanceTest'); return { ok: true, started: true }; },
      on(handler) {
        listeners.emit = (name, data) => handler(name, data);
        return () => {};
      }
    }
  };
  window.eval(read('web/js/rumi-ai.js'));
  window.RumiAi.open();
  // Let the async status fetch settle.
  await new Promise(resolve => setTimeout(resolve, 40));
  const el = id => window.document.getElementById(id);
  return { window, el, emit: (name, data) => listeners.emit?.(name, data), calls };
}

test('the screen draws its status as soon as it opens', async () => {
  const { el } = await openScreen();
  assert.ok(el('raiManifest').children.length >= 8, 'pinned artifact rows are drawn');
  assert.ok(el('raiDevice').children.length >= 8, 'detected device rows are drawn');
  assert.match(el('raiManifest').textContent, /0\.18\.0/, 'the pinned runtime version is shown');
  assert.match(el('raiManifest').textContent, /gemma-4-E2B-it\.litertlm/, 'the pinned artifact is shown');
  assert.match(el('raiDevice').textContent, /arm64-v8a/, 'the ABI is shown');
});

test('the download bar and its label show real numbers before any event', async () => {
  const { el } = await openScreen();
  const label = el('raiProgress').textContent;
  assert.notEqual(label, 'not downloaded', 'the placeholder is replaced once status arrives');
  assert.match(label, /0%/, 'percentage is shown');
  assert.match(label, /2\.41 GiB|2468 MiB/, 'the full artifact size is shown');
  assert.equal(el('raiBar').style.width, '0%', 'the bar starts at zero rather than blank');
});

test('a download progress event moves the bar and updates the label', async () => {
  const { el, emit } = await openScreen();
  emit('aiDownloadProgress', { bytes: 104857600, total: 2588147712, percent: 4 });
  assert.equal(el('raiBar').style.width, '4%', 'bar follows the reported percent');
  assert.match(el('raiProgress').textContent, /^4%/, 'label leads with the percentage');
  assert.match(el('raiProgress').textContent, /100 MiB/, 'label shows bytes fetched so far');

  emit('aiDownloadProgress', { bytes: 1294073856, total: 2588147712, percent: 50 });
  assert.equal(el('raiBar').style.width, '50%');
  assert.match(el('raiProgress').textContent, /1\.21 GiB/, 'larger amounts switch to GiB');

  // A payload without a percent must still work, derived from the byte counts.
  emit('aiDownloadProgress', { bytes: 1941110784, total: 2588147712 });
  assert.equal(el('raiBar').style.width, '75%', 'percent is derived when absent');
});

test('a completed download says it was verified against the pinned checksum', async () => {
  const { el, emit } = await openScreen();
  emit('aiDownloadProgress', { bytes: 2588147712, total: 2588147712, percent: 100 });
  assert.equal(el('raiBar').style.width, '100%');
  assert.match(el('raiProgress').textContent, /verified against pinned SHA-256/);
});

test('progress keeps working when another renderer is handed bad data', async () => {
  // Whatever a future payload looks like, one broken renderer must not blank the
  // download bar again — and the fault has to be visible in the on-screen log.
  const { el, emit } = await openScreen({ status: { abis: 'arm64-v8a', tools: null, device: null } });
  emit('aiDownloadProgress', { bytes: 524288000, total: 2588147712, percent: 20 });
  assert.equal(el('raiBar').style.width, '20%', 'the bar still moves');
  assert.match(el('raiProgress').textContent, /20%/);
});

test('state, verify and engine events reach the screen', async () => {
  const { el, emit } = await openScreen();
  emit('aiState', { state: 'downloading' });
  assert.match(el('raiSubtitle').textContent, /downloading/);

  emit('aiVerify', { ok: true, status: 'verified', bytes: 2588147712, detail: '' });
  assert.match(el('raiModelInfo').textContent, /MATCHES the pinned SHA-256/);

  emit('aiInitialized', {
    backend: 'CPU', threadCount: 4, initMillis: 8200, modelBytes: 2588147712,
    toolCount: 6, automaticToolCalling: false, peakRssKb: 1774000
  });
  assert.match(el('raiEngine').textContent, /CPU/, 'backend shown');
  assert.match(el('raiEngine').textContent, /8200 ms/, 'init time shown');

  emit('aiToken', { text: 'Hehe' });
  emit('aiToken', { text: ' ♡' });
  assert.equal(el('raiStream').textContent, 'Hehe ♡', 'tokens stream into the reply pane');
  assert.ok(el('raiLog').textContent.includes('state → downloading'), 'events are logged on screen');
});

test('an unsupported device is offered no download and no gate', async () => {
  const { window, el } = await openScreen({ status: { nativeLibraryAvailable: false, downloaded: false } });
  const doc = window.document;
  assert.ok(el('raiManifest').children.length >= 8, 'the panel still renders fully');
  assert.equal(doc.querySelector('[data-rai-download]').disabled, true, 'download refused on an unsupported ABI');
  assert.equal(doc.querySelector('[data-rai-init]').disabled, true, 'initialize refused without a verified model');
  assert.equal(doc.querySelector('[data-rai-gate]').disabled, true, 'the acceptance gate is refused too');
});

test('every renderer the screen calls actually exists', async () => {
  // Static guard for the exact defect that shipped: a call to a renderer that no
  // longer had a definition, which rejected every refresh and blanked the panel.
  const source = read('web/js/rumi-ai.js');
  const called = new Set([...source.matchAll(/\b(render[A-Za-z]+|refresh|logLine|safe|mb|pct|esc)\s*\(/g)].map(m => m[1]));
  const declared = new Set([...source.matchAll(/function\s+([A-Za-z0-9_]+)\s*\(/g)].map(m => m[1]));
  const missing = [...called].filter(name => !declared.has(name));
  assert.deepEqual(missing, [], `called but never defined: ${missing.join(', ')}`);
});
