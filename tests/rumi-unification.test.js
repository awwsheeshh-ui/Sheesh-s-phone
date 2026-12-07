/* Rumi unification regressions: one canonical Rumi, functional Rumi Home
 * pages, Add to Home Screen, and deterministic appearance. */
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';

const active = new Set();
afterEach(() => { for (const d of active) { d.window.close(); active.delete(d); } });

const SCRIPTS = ['launcher', 'app', 'notification-shade', 'companion-art', 'rumi-wardrobe-art', 'companion-brain', 'companion', 'rumi-home', 'rumi-daily-core', 'rumi-daily'];

/** Boots the real index.html. `native: true` simulates the Android app. */
function boot({ native = false, userId = 123, shortcut = { ok: true, supported: true }, status = {} } = {}) {
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errors.push(e));
  const dom = new JSDOM(readFileSync('web/index.html', 'utf8'), { url: 'https://shytphone.test/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  active.add(dom);
  const { window } = dom;
  window.Telegram = { WebApp: { initDataUnsafe: { user: { id: userId } }, ready() {}, expand() {}, BackButton: { show() {}, hide() {}, onClick() {} }, showAlert() {}, Serverless: { call: (n, i, cb) => cb(null, { ok: true }) } } };
  window.confirm = () => true; window.alert = () => {}; window.prompt = () => null;
  const calls = { react: [], performAction: [], setHidden: [], updateConfig: [], updateContextSettings: [], startFloating: [], shortcuts: [], openOverlaySettings: 0 };
  const nativeStatus = { running: true, hidden: false, sleeping: false, speechBubbles: true, canDrawOverlays: true, ...status };
  const nativeSettings = { randomBehaviour: true, animationIntensity: 'normal' };
  window.SheeshPlatform = {
    isNativeAndroid: native,
    rumiOverlay: {
      isSupported: () => native,
      getStatus: async () => ({ ...nativeStatus }),
      getContextSettings: async () => ({ ...nativeSettings }),
      getHomeProfile: async () => ({ status: 'empty' }),
      saveHomeProfile: async () => ({ ok: true }),
      react: async o => { calls.react.push(o); return { ok: true }; },
      performAction: async a => { calls.performAction.push(a); return { ok: true }; },
      setHidden: async h => { calls.setHidden.push(h); nativeStatus.hidden = h; return { ok: true }; },
      updateConfig: async c => { calls.updateConfig.push(c); Object.assign(nativeStatus, c); return { ok: true }; },
      updateContextSettings: async c => { calls.updateContextSettings.push(c); Object.assign(nativeSettings, c); return { ok: true }; },
      startFloating: async () => { calls.startFloating.push(true); nativeStatus.running = true; return { ok: true }; },
      openOverlaySettings: async () => { calls.openOverlaySettings++; return { opened: true }; },
      resetPosition: async () => ({ ok: true }),
      stopFloating: async () => { nativeStatus.running = false; return { ok: true }; },
      openAppInfo: async () => ({ opened: true }),
      openAccessibilitySettings: async () => ({ opened: true }),
      openDeviceAdminSettings: async () => ({ opened: true }),
      openNotificationListenerSettings: async () => ({ opened: true }),
      openUsageAccessSettings: async () => ({ opened: true }),
      requestNotificationPermission: async () => ({ granted: true }),
      getAppProfiles: async () => ({ profiles: [] }),
      saveAppProfile: async () => ({ ok: true }),
      getToolkitConfig: async () => ({ openGesture: 'double_tap', slots: [], catalog: [] }),
      saveToolkitSlots: async () => ({ ok: true }),
      restoreToolkitDefaults: async () => ({ ok: true }),
      createHomeShortcut: async page => { calls.shortcuts.push(page); return typeof shortcut === 'function' ? shortcut(page) : shortcut; },
      getShortcutSupport: async () => ({ supported: true, pages: ['home', 'personality', 'wardrobe', 'companion'] }),
      addStatusListener: () => () => {},
    },
  };
  for (const f of SCRIPTS) window.eval(readFileSync(`web/js/${f}.js`, 'utf8'));
  return { dom, window, errors, calls, nativeStatus };
}

const visiblePanels = window => [...window.document.querySelectorAll('#rumiHomeView [data-rh-panel]')]
  .filter(p => !p.hasAttribute('hidden') && !p.classList.contains('hidden'))
  .map(p => p.dataset.rhPanel);

test('Android: the floating Rumi is the only Rumi — no in-app character is rendered', async () => {
  const { window, errors } = boot({ native: true });
  const d = window.document;
  assert.equal(d.getElementById('shy-companion'), null, 'no second renderer inside the app');
  assert.equal(d.querySelectorAll('.sc-character, .sc-float, .sc-travel').length, 0, 'no floating in-app character is mounted');
  // The only character art left is static: Rumi Home's preview and the daily-chat avatar.
  for (const art of d.querySelectorAll('.sc-art')) assert.ok(art.closest('#rumiHomeView, #rumiDailyChat'), 'character art only appears in static previews');
  assert.equal(window.ShytphoneCompanion.native, true, 'the controller is a thin proxy for the native overlay');
  assert.equal(errors.length, 0, errors.map(e => e.message).join('; '));
  await window.RumiHome.ready();
});

test('opening and closing Sheesh\'s Lyf never spawns another Rumi', async () => {
  const { window, errors } = boot({ native: true });
  const d = window.document;
  const countRumi = () => d.querySelectorAll('#shy-companion, [id^="shy-companion"], .sc-character').length;
  d.querySelector('[data-open="sheeshLyf"]').click();
  assert.equal(d.getElementById('sheeshLyfView').classList.contains('hidden'), false, 'Sheesh\'s Lyf opened');
  assert.equal(countRumi(), 0, 'no Rumi is created inside Sheesh\'s Lyf');
  window.SheeshCloseApp();
  assert.equal(countRumi(), 0, 'closing Sheesh\'s Lyf does not leave a Rumi behind');
  d.querySelector('[data-open="sheeshLyf2"]').click();
  window.SheeshCloseApp();
  d.querySelector('[data-open="rumiHome"]').click();
  window.SheeshCloseApp();
  assert.equal(countRumi(), 0, 'no view ever spawns a second Rumi');
  assert.equal(errors.length, 0, errors.map(e => e.message).join('; '));
  await window.RumiHome.ready();
});

test('the app drives the single floating companion instead of animating its own', async () => {
  const { window, calls } = boot({ native: true });
  const C = window.ShytphoneCompanion;
  await C.reactToDailyEvent('happy', 'Task done!');
  assert.deepEqual({ ...calls.react.at(-1) }, { mood: 'happy', message: 'Task done!', durationMs: 2600 });
  await C.say('Hi there', 1800);
  assert.deepEqual({ ...calls.react.at(-1) }, { mood: undefined, message: 'Hi there', durationMs: 1800 });
  await C.setMood('sleepy');
  assert.equal(calls.react.at(-1).mood, 'sleepy');
  await C.sleep();
  assert.equal(calls.performAction.at(-1), 'sleep');
  await C.wake();
  assert.equal(calls.performAction.at(-1), 'wake');
  await C.hide();
  assert.equal(calls.setHidden.at(-1), true);
  // appearance is owned by the native Home profile, never by a DOM overlay
  C.setWardrobeOverlay('<svg></svg>');
  C.configureProfile({ rumiName: 'Mochi' });
  assert.equal(calls.react.length, 3, 'wardrobe/profile calls never touch the renderer');
  await window.RumiHome.ready();
});

test('Rumi Home companion controls map onto the native companion preferences', async () => {
  const { window, calls } = boot({ native: true });
  const d = window.document;
  d.querySelector('[data-open="rumiHome"]').click();
  await window.RumiHome.open();
  d.querySelector('.rh-tab[data-rh-tab="companion"]').click();
  await new Promise(r => setTimeout(r, 30)); // initial status refresh
  d.getElementById('scBubbles').click();
  await new Promise(r => setTimeout(r, 10));
  assert.deepEqual({ ...calls.updateConfig.at(-1) }, { speechBubbles: false });
  d.getElementById('scRandom').click();
  await new Promise(r => setTimeout(r, 10));
  assert.deepEqual({ ...calls.updateContextSettings.at(-1) }, { randomBehaviour: false });
  d.querySelector('[data-sc-freq="chatty"]').click();
  await new Promise(r => setTimeout(r, 10));
  assert.deepEqual({ ...calls.updateContextSettings.at(-1) }, { animationIntensity: 'lively' });
  d.getElementById('scEnabled').click();
  await new Promise(r => setTimeout(r, 10));
  assert.equal(calls.setHidden.at(-1), true, '"Show companion" hides the floating Rumi');
  d.getElementById('scEnabled').click();
  await new Promise(r => setTimeout(r, 10));
  assert.equal(calls.setHidden.at(-1), false, 'and brings the same Rumi back');
  assert.equal(d.getElementById('shy-companion'), null);
  await window.RumiHome.ready();
});

test('Rumi Home has four genuinely separate pages with working navigation', async () => {
  const { window } = boot();
  const d = window.document;
  d.querySelector('[data-open="rumiHome"]').click();
  await window.RumiHome.open();
  const tabs = [...d.querySelectorAll('#rumiHomeView .rh-tab')];
  assert.deepEqual(tabs.map(t => t.dataset.rhTab), ['home', 'personality', 'wardrobe', 'companion']);
  for (const tab of tabs) {
    tab.click();
    assert.deepEqual(visiblePanels(window), [tab.dataset.rhTab], 'only the selected page is in the layout');
    for (const other of tabs) {
      assert.equal(other.classList.contains('is-active'), other === tab, 'active-page indication follows the selection');
      assert.equal(other.getAttribute('aria-selected'), String(other === tab));
    }
    // each page really carries its own content
    const panel = d.querySelector(`#rumiHomeView [data-rh-panel="${tab.dataset.rhTab}"]`);
    assert.ok(panel.querySelector('h1, h2, h3, strong'), tab.dataset.rhTab + ' page has content');
  }
  // cross-page link and unknown page fall back safely
  d.querySelector('.rh-tab[data-rh-tab="home"]').click();
  d.querySelector('.rh-dress-link').click();
  assert.deepEqual(visiblePanels(window), ['wardrobe']);
  assert.equal(window.RumiHome.showTab('nope'), 'home');
  assert.deepEqual(visiblePanels(window), ['home']);
  await window.RumiHome.ready();
});

test('page panels are removed from the layout by CSS, not just flagged', async () => {
  const css = readFileSync('web/css/rumi-home.css', 'utf8');
  assert.match(css, /\.rh-panel\[hidden\][^{]*\{[^}]*display:none/, 'hidden pages must be display:none');
  const html = readFileSync('web/index.html', 'utf8');
  const panels = [...html.matchAll(/<section class="rh-panel[^"]*"[^>]*data-rh-panel="([a-z]+)"/g)].map(m => m[1]);
  assert.deepEqual(panels, ['home', 'personality', 'wardrobe', 'companion']);
});

test('Add to Home Screen pins the open page through the native shortcut API', async () => {
  const { window, calls } = boot();
  const d = window.document;
  d.querySelector('[data-open="rumiHome"]').click();
  await window.RumiHome.open();
  d.querySelector('.rh-tab[data-rh-tab="wardrobe"]').click();
  d.getElementById('rhAddShortcut').click();
  await new Promise(r => setTimeout(r, 20));
  assert.deepEqual(calls.shortcuts, ['wardrobe'], 'the shortcut targets the page that is open');
  assert.match(d.getElementById('rhShortcutFeedback').textContent, /Shortcut requested/);
  await window.RumiHome.ready();
});

test('Add to Home Screen reports unsupported launchers instead of failing silently', async () => {
  const { window } = boot({ shortcut: { ok: false, supported: false, reason: 'unsupported_launcher' } });
  const d = window.document;
  d.querySelector('[data-open="rumiHome"]').click();
  await window.RumiHome.open();
  d.getElementById('rhAddShortcut').click();
  await new Promise(r => setTimeout(r, 20));
  assert.match(d.getElementById('rhShortcutFeedback').textContent, /does not support pinned shortcuts/);
  await window.RumiHome.ready();
});

test('the launcher shortcut opens the right Rumi page without creating another companion', async () => {
  const { window } = boot({ native: true });
  const d = window.document;
  window.dispatchEvent(new window.CustomEvent('rumi:open-home', { detail: { page: 'personality' } }));
  await window.RumiHome.ready();
  await new Promise(r => setTimeout(r, 0));
  assert.equal(d.getElementById('rumiHomeView').classList.contains('hidden'), false, 'the shortcut opens Rumi\'s Home');
  assert.deepEqual(visiblePanels(window), ['personality'], 'on the requested page');
  assert.equal(d.getElementById('shy-companion'), null, 'and never spawns a second floating companion');
  await window.RumiHome.ready();
});

test('appearance is deterministic: one shared renderer, fixed colours, no colour-shifting filters', async () => {
  const overlay = readFileSync('web/rumi-overlay.html', 'utf8');
  const art = readFileSync('web/js/companion-art.js', 'utf8');
  const css = readFileSync('web/css/companion.css', 'utf8');
  // the floating overlay and the in-app preview draw Rumi with the same modules
  assert.match(overlay, /js\/companion-art\.js/);
  assert.match(overlay, /js\/rumi-wardrobe-art\.js/);
  assert.equal(/<script[^>]*src="js\/rumi-home\.js"/.test(overlay), false, 'the overlay does not load the in-app controller');
  // one body, fixed palette: expressions only switch face layers
  assert.equal((art.match(/class="sc-body"/g) || []).length, 1);
  for (const colour of ['#ffdce2', '#6b463f', '#4a2a24']) assert.ok(art.includes(colour), 'palette ' + colour);
  assert.equal(/(hue-rotate|brightness|saturate|sepia|invert)\s*\(/.test(css), false, 'no filter may recolour Rumi');
  assert.equal(/Math\.random/.test(readFileSync('web/js/companion-brain.js', 'utf8').replace(/options\.rng \|\| Math\.random/, '')), false, 'randomness is limited to behaviour timing');
  // expressions never write colours
  assert.equal(/(fill|stroke|color)\s*[:=]\s*[^;]*Math\.random/.test(art), false);
});

test('web-only builds keep the in-app companion as their single Rumi', async () => {
  const { window } = boot({ native: false });
  const d = window.document;
  assert.equal(d.querySelectorAll('#shy-companion').length, 1);
  assert.equal(window.ShytphoneCompanion.native, undefined);
  d.querySelector('[data-open="sheeshLyf"]').click();
  assert.equal(d.querySelectorAll('#shy-companion').length, 1, 'still exactly one Rumi with Sheesh\'s Lyf open');
  await window.RumiHome.ready();
});
