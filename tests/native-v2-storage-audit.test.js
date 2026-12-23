import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';

// Synthetic fixture only: this checks the legacy WebView-to-plugin bridge in a
// simulated environment. It is not an Android upgrade or backup/restore test.
const bridge = readFileSync('web/js/platform-bridge.js', 'utf8');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const key = 'shytphone:manifest-it:data:v1';
const value = JSON.stringify({ intentions: [{ id: 'synthetic', title: 'Fixture' }] });

function fakeStorage() {
  const writes = [];
  return {
    writes,
    plugin: {
      async setKv(entry) { writes.push(entry); return { ok: true }; },
      async removeKv() { return { ok: true }; },
      async loadSnapshot() { return { data: null, revision: 0, updatedAt: 0 }; },
      async saveSnapshot() { return { ok: true }; }
    }
  };
}

function setup(storage, late = false, seed = null) {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', {
    url: 'https://localhost/', runScripts: 'outside-only'
  });
  const { window } = dom;
  if (seed) {
    if (seed.local != null) window.localStorage.setItem(key, seed.local);
    window.__SheeshNativeSync = { getAllKvJson: () => JSON.stringify({ [key]: seed.native }) };
  }
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: late ? {} : { SheeshStorage: storage.plugin } };
  vm.runInContext(bridge, dom.getInternalVMContext(), { filename: 'web/js/platform-bridge.js' });
  return dom;
}

test('synthetic local data is not overwritten by synchronous native hydration', () => {
  const storage = fakeStorage();
  const dom = setup(storage, false, { local: value, native: '{"different":true}' });
  try {
    assert.equal(dom.window.localStorage.getItem(key), value);
  } finally { dom.window.close(); }
});

test('synthetic Manifest It data written before plugin injection is adopted later', async () => {
  const storage = fakeStorage();
  const dom = setup(storage, true);
  try {
    dom.window.localStorage.setItem(key, value);
    dom.window.Capacitor.Plugins.SheeshStorage = storage.plugin;
    await wait(350);
    assert.ok(storage.writes.some(row => row.scope === 'shytphone:user:1:' && row.key === key && row.value === value));
  } finally { dom.window.close(); }
});
