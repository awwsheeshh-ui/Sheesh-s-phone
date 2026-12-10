/* Rumi Daily routing regressions: the daily check-in is its own screen.
 *
 * It used to be a floating panel that appeared on top of whatever view was
 * open (usually Sheesh's Lyf), which read as "Lyf opened, then a panel popped
 * over it". Opening Rumi Daily — from a reminder route, the toolkit action or
 * the companion — must show the dedicated #rumiDailyView directly, with a
 * working compose row.
 */
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';

const active = new Set();
afterEach(() => { for (const d of active) d.window.close(); active.clear(); });

const SCRIPTS = ['launcher', 'app', 'notification-shade', 'companion-art', 'rumi-wardrobe-art', 'companion-brain', 'companion', 'rumi-home', 'rumi-daily-core', 'rumi-daily'];

function boot({ native = false, userId = 123, pendingRoute = null } = {}) {
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errors.push(e));
  const dom = new JSDOM(readFileSync('web/index.html', 'utf8'), { url: 'https://shytphone.test/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  active.add(dom);
  const { window } = dom;
  window.Telegram = { WebApp: { initDataUnsafe: { user: { id: userId } }, ready() {}, expand() {}, BackButton: { show() {}, hide() {}, onClick() {} }, showAlert() {}, Serverless: { call: (n, i, cb) => cb(null, { ok: true }) } } };
  window.confirm = () => true; window.alert = () => {}; window.prompt = () => null;
  window.SheeshPlatform = {
    isNativeAndroid: native,
    syncRumiReminders: async () => ({ ok: true }),
    getRumiReminderStatus: async () => ({ supported: true, notificationsEnabled: true }),
    requestRumiReminderPermission: async () => ({ granted: true }),
    syncRumiDailyReport: async () => ({ ok: true }),
    getPendingRumiDailyReports: async () => ({ reports: [] }),
    acknowledgeRumiDailyReport: async () => ({ ok: true }),
    notifyNative: async () => ({ ok: true }),
    rumiOverlay: {
      isSupported: () => native,
      getStatus: async () => ({ running: true, hidden: false, sleeping: false, speechBubbles: true, canDrawOverlays: true }),
      getContextSettings: async () => ({ randomBehaviour: true, animationIntensity: 'normal' }),
      getHomeProfile: async () => ({ status: 'empty' }),
      saveHomeProfile: async () => ({ ok: true }),
      react: async () => ({ ok: true }),
      performAction: async () => ({ ok: true }),
      setHidden: async () => ({ ok: true }),
      updateConfig: async () => ({ ok: true }),
      updateContextSettings: async () => ({ ok: true }),
      startFloating: async () => ({ ok: true }),
      openOverlaySettings: async () => ({ opened: true }),
      resetPosition: async () => ({ ok: true }),
      stopFloating: async () => ({ ok: true }),
      openAppInfo: async () => ({ opened: true }),
      openAccessibilitySettings: async () => ({ opened: true }),
      openDeviceAdminSettings: async () => ({ opened: true }),
      openNotificationListenerSettings: async () => ({ opened: true }),
      openUsageAccessSettings: async () => ({ opened: true }),
      requestNotificationPermission: async () => ({ granted: true }),
      getAppProfiles: async () => ({ profiles: [] }),
      saveAppProfile: async () => ({ ok: true }),
      getToolkitConfig: async () => ({ openGesture: 'long_press', slots: [], catalog: [] }),
      saveToolkitSlots: async () => ({ ok: true }),
      restoreToolkitDefaults: async () => ({ ok: true }),
      createHomeShortcut: async () => ({ ok: true, supported: true }),
      getShortcutSupport: async () => ({ supported: true, pages: ['home'] }),
      addStatusListener: () => () => {},
    },
  };
  if (pendingRoute) window.eval(`window.__pendingRumiRoute=${JSON.stringify(pendingRoute)}`);
  for (const f of SCRIPTS) window.eval(readFileSync(`web/js/${f}.js`, 'utf8'));
  return { dom, window, errors };
}

const shown = (window, id) => {
  const el = window.document.getElementById(id);
  return !!el && !el.classList.contains('hidden');
};

test('opening the daily check-in shows its own screen, never Sheesh\'s Lyf', async () => {
  const { window, errors } = boot();
  const d = window.document;
  await window.RumiIntegration.openView();
  assert.equal(shown(window, 'rumiDailyView'), true, 'the daily view is the screen');
  assert.equal(shown(window, 'sheeshLyfView'), false, "Sheesh's Lyf must stay closed");
  assert.equal(shown(window, 'rumiDailyChat'), true, 'the conversation fills the view');
  const chat = d.getElementById('rumiDailyChat');
  assert.ok(chat.closest('#rumiDailyView'), 'the conversation lives inside its own view');
  assert.equal(errors.length, 0, errors.map(e => e.message).join('; '));
});

test('reminder and toolkit routes land on the daily screen', async () => {
  const { window } = boot();
  window.dispatchEvent(new window.CustomEvent('rumi:open-daily', { detail: { route: 'checkin' } }));
  assert.equal(shown(window, 'rumiDailyView'), true, 'check-in route opens the daily view');
  assert.equal(shown(window, 'sheeshLyfView'), false, 'no Lyf detour');
  assert.equal(shown(window, 'rumiDailyChat'), true, 'the check-in conversation is up');
});

test('the pending native route opens the daily screen on cold start', async () => {
  const { window, errors } = boot({ native: true, pendingRoute: 'checkin' });
  assert.equal(window.__pendingRumiRoute, undefined, 'the pending route is consumed');
  assert.equal(shown(window, 'rumiDailyView'), true, 'cold start lands on the daily view');
  assert.equal(shown(window, 'sheeshLyfView'), false, 'no Lyf detour on cold start');
  assert.equal(errors.length, 0, errors.map(e => e.message).join('; '));
});

test('the daily screen has a working compose row', async () => {
  const { window } = boot();
  await window.RumiIntegration.openView();
  const d = window.document;
  const input = d.getElementById('rdInput');
  const send = d.getElementById('rdSend');
  assert.ok(input && send, 'compose row exists');
  input.value = 'what’s next?';
  send.click();
  const bubbles = [...d.querySelectorAll('#rdMessages .rd-bubble')].map(b => b.textContent);
  assert.ok(bubbles.some(t => t.includes('what’s next?')), 'the typed message appears in the conversation');
});

test('closing the daily screen returns to the home screen', async () => {
  const { window } = boot();
  await window.RumiIntegration.openView();
  assert.equal(shown(window, 'rumiDailyView'), true);
  window.document.querySelector('#rumiDailyChat [data-rd-close]').click();
  assert.equal(shown(window, 'rumiDailyChat'), false, 'the conversation closes');
  assert.equal(shown(window, 'rumiDailyView'), false, 'and its screen closes with it');
});

/* Bubble quick-action buttons deep-link with the rumi_route extra, so the route
 * handler is the web half of that feature: a button must land on the page it is
 * labelled with, and the AI routes must land inside the single Rumi AI app
 * rather than resurrecting a loose view. */
test('bubble routes land on the page they are labelled with', async () => {
  const { window, errors } = boot();
  const opened = []; const pages = [];
  const real = window.ShytphoneOpenApp;
  window.ShytphoneOpenApp = id => { opened.push(id); return real?.(id); };
  window.RumiAiHub = { show: p => pages.push(p), open: () => {}, page: () => pages.at(-1) };
  const go = async route => {
    window.dispatchEvent(new window.CustomEvent('rumi:open-daily', { detail: { route } }));
    await new Promise(r => setTimeout(r, 10));
  };

  await go('rumi-chat');
  assert.deepEqual(opened.at(-1), 'rumiAiHub', 'the chat button opens the Orbi AI app');
  assert.deepEqual(pages.at(-1), 'chat', 'on its chat page');

  await go('memory');
  assert.deepEqual(opened.at(-1), 'rumiAiHub'); assert.deepEqual(pages.at(-1), 'memory', 'memory management is a hub page');

  await go('nudges');
  assert.deepEqual(pages.at(-1), 'nudges', 'and so are the nudge controls');

  await go('todo');
  assert.deepEqual(opened.at(-1), 'todo', 'tasks still go to the todo app');
  assert.equal(shown(window, 'rumiDailyView'), false, 'no daily-screen detour');

  await go('study');
  assert.ok(window.RumiIntegration.getState().focus.active, 'the study button actually starts a focus session');
  assert.equal(errors.length, 0, errors.map(e => e.message).join('; '));
});

test('an unknown bubble route falls back to the daily check-in instead of doing nothing', async () => {
  const { window } = boot();
  window.dispatchEvent(new window.CustomEvent('rumi:open-daily', { detail: { route: 'something-invented' } }));
  assert.equal(shown(window, 'rumiDailyView'), true, 'the default is a real screen');
});
