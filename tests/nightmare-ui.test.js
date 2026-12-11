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
    ] }; }
  } } };
  window.eval(read('web/js/nightmare-core.js'));
  window.eval(read('web/js/nightmare.js'));
  await window.NightmareApp.open();

  const master = window.document.querySelector('[data-toggle-enable]');
  assert.ok(master);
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

  const css = read('web/css/nightmare.css');
  assert.match(css, /#nightmareView\s*\{[^}]*overflow-y:\s*auto/s, 'the NEETMARE screen itself scrolls');
  assert.match(css, /#nightmareView\s*\{[^}]*touch-action:\s*pan-y/s, 'vertical touch scrolling is allowed');
});
