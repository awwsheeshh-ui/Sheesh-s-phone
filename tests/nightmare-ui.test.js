import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

const read = file => fs.readFileSync(file, 'utf8');

test('NEETMARE screens scroll and both switches save and respond to taps', async t => {
  const dom = new JSDOM('<!doctype html><html><body><section id="nightmareView" class="app-view hidden"></section></body></html>', {
    url: 'https://neetmare.test/', runScripts: 'outside-only', pretendToBeVisual: true
  });
  t.after(() => dom.window.close());
  const { window } = dom;
  let savedSettings = null;
  window.Capacitor = { Plugins: { Nightmare: {
    async getStatus() {
      return { settings: { enabled: false, protectedApps: [], durations: [5, 10, 15, 30], cooldownMinutes: 10 },
        packs: [], access: { grants: {}, cooldowns: {} }, history: [], permission: { accessibility: true }, available: true };
    },
    async saveSettings({ settings }) { savedSettings = JSON.parse(JSON.stringify(settings)); return { settings }; },
    async listInstalledApps() { return { apps: [
      { packageName: 'com.example.study', label: 'Study app' },
      { packageName: 'com.example.scroll', label: 'Endless Scroll' }
    ] }; },
    async checkPackUpdates() { return { result: { installed: ['neet-biology-starter'], skipped: [], errors: [] } }; }
  } } };
  window.eval(read('web/js/nightmare-core.js'));
  window.eval(read('web/js/nightmare.js'));
  await window.NightmareApp.open();

  const master = window.document.querySelector('[data-toggle-enable]');
  assert.ok(master);
  assert.ok(window.document.querySelector('.nm-status-row strong')?.textContent.includes('NEETMARE master switch'), 'master status is visibly rendered with the settings rows');
  assert.ok([...window.document.querySelectorAll('.nm-status-row strong')].some(el => el.textContent.includes('Android app access · Granted')), 'Android permission status is always visible');
  master.click();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(window.NightmareApp.state.settings.enabled, true, 'master switch turns NEETMARE on');
  assert.equal(savedSettings.enabled, true, 'master switch persists the new state');

  window.document.querySelector('[data-goto="apps"]').click();
  await new Promise(resolve => setTimeout(resolve, 0));
  const appSwitch = window.document.querySelector('[data-app="com.example.scroll"]');
  assert.ok(appSwitch, 'installed apps render with an app-level switch');
  appSwitch.click();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(Array.from(window.NightmareApp.state.settings.protectedApps), ['com.example.scroll']);
  assert.equal(appSwitch.getAttribute('aria-checked'), 'true');
  assert.equal(appSwitch.closest('.nm-app-row').querySelector('.nm-app-state').textContent, 'Questions on · selected');
  assert.deepEqual(Array.from(savedSettings.protectedApps), ['com.example.scroll']);

  appSwitch.click();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(Array.from(window.NightmareApp.state.settings.protectedApps), [], 'switching off leaves the app unselected');
  assert.equal(appSwitch.getAttribute('aria-checked'), 'false');
  assert.equal(appSwitch.closest('.nm-app-row').querySelector('.nm-app-state').textContent, 'Questions off · untouched');

  window.document.querySelector('[data-back]').click();
  window.document.querySelector('[data-goto="packs"]').click();
  window.document.querySelector('[data-check]').click();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(window.document.getElementById('nightmareToast').textContent, 'Installed 1 pack update.', 'nested Android plugin results report successful Shytstore installs');

  window.document.querySelector('[data-import]').click();
  let chooserWasAttached = false;
  window.HTMLInputElement.prototype.click = function () {
    if (this.type === 'file') chooserWasAttached = this.isConnected;
  };
  window.document.querySelector('[data-file]').click();
  const chooser = window.document.querySelector('.nm-form input[type="file"]');
  assert.ok(chooser && chooser.isConnected, 'file picker input is mounted in the import form');
  assert.equal(chooserWasAttached, true, 'native file picker is opened from an attached input');
  window.document.querySelector('[data-save]').click();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.match(window.document.querySelector('[data-result]').textContent, /Choose a JSON file or paste/, 'empty import explains what to do instead of silently doing nothing');

  const css = read('web/css/nightmare.css');
  assert.match(css, /#nightmareView\s*\{[^}]*overflow-y:\s*auto/s, 'the NEETMARE screen itself scrolls');
  assert.match(css, /#nightmareView\s*\{[^}]*touch-action:\s*pan-y/s, 'vertical touch scrolling is allowed');
});
