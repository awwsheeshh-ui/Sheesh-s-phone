/* BLUE mascot: expression library parity with the Android renderer, renderer output, and the Rumi Home
 * mascot switcher (single active mascot, persistence, native sync, rollback, design studio). */
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';

const active = new Set();
afterEach(() => { for (const d of active) { d.window.close(); active.delete(d); } });

const SCRIPTS = ['launcher', 'app', 'notification-shade', 'companion-art', 'rumi-wardrobe-art', 'companion-brain', 'companion', 'blue-art', 'mascot', 'rumi-home', 'rumi-daily-core', 'rumi-daily'];
const KT = readFileSync('android/app/src/main/java/com/awwsheeshh/sheeshsphone/blue/BlueExpressions.kt', 'utf8');
const KT_MODEL = readFileSync('android/app/src/main/java/com/awwsheeshh/sheeshsphone/blue/BlueJellyModel.kt', 'utf8');

function boot({ native = true, stored = null, nativeMascot = 'rumi', setMascot } = {}) {
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errors.push(e));
  const dom = new JSDOM(readFileSync('web/index.html', 'utf8'), { url: 'https://shytphone.test/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  active.add(dom);
  const { window } = dom;
  window.localStorage.setItem('shytphone-account-storage-migrated-v1', '1'); // as on any installed app
  if (stored != null) window.localStorage.setItem('sheesh-active-mascot-v1', stored);
  window.Telegram = { WebApp: { initDataUnsafe: { user: { id: 123 } }, ready() {}, expand() {}, BackButton: { show() {}, hide() {}, onClick() {} }, showAlert() {}, Serverless: { call: (n, i, cb) => cb(null, { ok: true }) } } };
  window.confirm = () => true; window.alert = () => {}; window.prompt = () => null;
  const calls = { setMascot: [], performAction: [] };
  const store = { mascot: nativeMascot };
  window.SheeshPlatform = {
    isNativeAndroid: native,
    rumiOverlay: {
      isSupported: () => native,
      getStatus: async () => ({ running: true, hidden: false, canDrawOverlays: true, speechBubbles: true }),
      getContextSettings: async () => ({}), getHomeProfile: async () => ({ status: 'empty' }), saveHomeProfile: async () => ({ ok: true }),
      react: async () => ({ ok: true }), performAction: async a => { calls.performAction.push(a); return { ok: true }; },
      getMascot: async () => ({ mascot: store.mascot }),
      setMascot: setMascot || (async m => { calls.setMascot.push(m); store.mascot = m; return { ok: true, changed: true }; }),
      getShortcutSupport: async () => ({ supported: true, pages: [] }), addStatusListener: () => () => {},
      getToolkitConfig: async () => ({ openGesture: 'double_tap', slots: [], catalog: [] }), getAppProfiles: async () => ({ profiles: [] })
    }
  };
  for (const f of SCRIPTS) window.eval(readFileSync(`web/js/${f}.js`, 'utf8'));
  return { dom, window, errors, calls, store, d: window.document };
}
const tick = (ms = 0) => new Promise(r => setTimeout(r, ms));
const stage = d => d.querySelector('#rhHomeCharacter');
const choose = (d, id) => d.querySelector(`[data-mascot-choice="${id}"]`).click();

/* ----------------------------------------------------------- library parity */
test('Kotlin and JS expression libraries list the same ids and body colours', () => {
  const { window } = new JSDOM('', { runScripts: 'outside-only' });
  window.eval(readFileSync('web/js/blue-art.js', 'utf8'));
  const js = JSON.parse(JSON.stringify(window.BlueArt.EXPRESSIONS));
  const kt = [...KT.matchAll(/^\s*x\("([a-z]+)",\s*"[^"]+".*?color = 0xFF([0-9A-F]{6})/gm)].map(m => [m[1], '#' + m[2]]);
  assert.deepEqual(kt.map(e => e[0]), js.map(e => e.id), 'same ids, same order');
  assert.deepEqual(kt.map(e => e[1]), js.map(e => e.color.toUpperCase()), 'same colours');
  const required = ['idle', 'confused', 'curious', 'nervous', 'surprised', 'happy', 'excited', 'sad', 'sleepy', 'angry', 'embarrassed', 'playful', 'focused', 'watching', 'music', 'video'];
  for (const id of required) assert.ok(js.some(e => e.id === id), id);
  const ktPresets = [...KT_MODEL.matchAll(/^\s*[A-Z]+\("([a-z]+)", "[^"]+"\) \{/gm)].map(m => m[1]);
  assert.deepEqual(ktPresets, [...window.BlueArt.presetIds()], 'animation presets match');
});

test('every expression renders valid SVG with two eyes and BLUE-only art', () => {
  const { window } = new JSDOM('', { runScripts: 'outside-only' });
  window.eval(readFileSync('web/js/blue-art.js', 'utf8'));
  const A = window.BlueArt, seen = new Set();
  for (const id of A.expressionIds()) {
    const markup = A.svg({ expression: id });
    const doc = new window.DOMParser().parseFromString(markup, 'image/svg+xml');
    assert.equal(doc.getElementsByTagName('parsererror').length, 0, id + ' is well-formed');
    assert.equal(doc.querySelectorAll('mask').length, 2, id + ' has two eye masks');
    assert.equal(doc.documentElement.getAttribute('data-expr'), id);
    assert.ok(!/companion-art|sc-art|rumi/i.test(markup));
    seen.add(doc.querySelectorAll('mask')[0].innerHTML + doc.querySelectorAll('mask')[1].innerHTML);
  }
  assert.ok(seen.size >= A.expressionIds().length - 3, 'eye geometry differs between expressions');
  assert.notEqual(A.svg({ expression: 'angry' }), A.svg({ expression: 'idle' }));
});

test('companion vocabulary maps onto BLUE expressions like the native resolver', () => {
  const { window } = new JSDOM('', { runScripts: 'outside-only' });
  window.eval(readFileSync('web/js/blue-art.js', 'utf8'));
  const r = window.BlueArt.resolve;
  assert.equal(r('dance', 'headphones'), 'music');
  assert.equal(r('happy', 'popcorn'), 'video');
  assert.equal(r('idle', 'book'), 'focused');
  assert.equal(r('happy', 'none', 'float', true), 'focused');
  assert.equal(r('mischievous'), 'playful');
  assert.equal(r('yawn'), 'sleepy');
  assert.equal(r('nonsense'), 'idle');
});

/* ------------------------------------------------------------- switching UI */
test('Rumi Home offers Rumi, BLUE and GREY, defaulting to Rumi (existing installs unchanged)', async () => {
  const { window, d, errors } = boot();
  const radios = [...d.querySelectorAll('.mascot-card [role="radio"]')];
  assert.deepEqual(radios.map(r => r.dataset.mascotChoice), ['rumi', 'blue', 'grey']);
  assert.deepEqual(radios.map(r => r.getAttribute('aria-checked')), ['true', 'false', 'false']);
  assert.equal(window.SheeshMascot.active(), 'rumi');
  assert.equal(stage(d).querySelectorAll('.blue-art').length, 0);
  assert.ok(stage(d).querySelector('.sc-art'), "Rumi's art is shown");
  assert.equal(d.querySelectorAll('.rh-tab').length, 4, 'Rumi Home keeps its four pages');
  assert.equal(errors.length, 0, errors.map(e => e.message).join('; '));
});

test('selecting BLUE swaps the character everywhere, persists, and tells the native overlay once', async () => {
  const { window, d, calls, errors } = boot();
  choose(d, 'blue'); await tick(5);
  assert.deepEqual(calls.setMascot, ['blue']);
  assert.equal(window.localStorage.getItem('sheesh-active-mascot-v1'), 'blue');
  assert.equal(d.documentElement.dataset.mascot, 'blue');
  assert.equal(stage(d).querySelectorAll('.blue-art').length, 1, 'exactly one BLUE in the hero');
  assert.equal(stage(d).querySelectorAll('.sc-art').length, 0, 'Rumi is gone from the hero');
  assert.equal(d.querySelector('#rhHeroName').textContent, 'BLUE');
  assert.equal(d.querySelector('[data-open-blue-studio]').hidden, false);
  assert.equal(d.querySelector('[data-mascot-choice="blue"]').getAttribute('aria-checked'), 'true');
  assert.equal(d.querySelector('[data-mascot-choice="rumi"]').getAttribute('aria-checked'), 'false');
  assert.equal(errors.length, 0, errors.map(e => e.message).join('; '));
});

test('selecting GREY adds the renamed second-agent mascot without changing its artwork', async () => {
  const { window, d, calls, errors } = boot();
  choose(d, 'grey'); await tick(5);
  assert.deepEqual(calls.setMascot, ['grey']);
  assert.equal(window.localStorage.getItem('sheesh-active-mascot-v1'), 'grey');
  assert.equal(d.documentElement.dataset.mascot, 'grey');
  assert.equal(window.SheeshMascot.active(), 'grey');
  assert.equal(stage(d).querySelectorAll('.blue-art').length, 1, 'GREY reuses the existing design unchanged');
  assert.equal(stage(d).querySelectorAll('.sc-art').length, 0);
  assert.equal(d.querySelector('#rhHeroName').textContent, 'GREY');
  assert.equal(d.querySelector('[data-mascot-choice="grey"]').getAttribute('aria-checked'), 'true');
  assert.equal(d.querySelector('[data-open-blue-studio]').hidden, true);
  assert.equal(errors.length, 0, errors.map(e => e.message).join('; '));
});

test('switching back restores Rumi and stops every BLUE animation loop', async () => {
  const { window, d, calls } = boot();
  choose(d, 'blue'); await tick(5);
  assert.ok(window.SheeshMascot.liveCount() >= 1);
  choose(d, 'rumi'); await tick(5);
  assert.deepEqual(calls.setMascot, ['blue', 'rumi']);
  assert.equal(window.SheeshMascot.liveCount(), 0, 'no BLUE loop survives');
  assert.equal(stage(d).querySelectorAll('.blue-art').length, 0);
  assert.ok(stage(d).querySelector('.sc-art'));
  assert.equal(d.querySelector('[data-open-blue-studio]').hidden, true);
});

test('mashing the switcher never leaves two mascots on one stage', async () => {
  const { window, d } = boot();
  const ids = ['rumi', 'blue', 'grey'];
  for (let i = 0; i < 9; i++) choose(d, ids[i % ids.length]);
  await tick(10);
  assert.equal(window.SheeshMascot.active(), 'grey');
  for (const s of d.querySelectorAll('.rh-character-stage')) {
    assert.ok(s.querySelectorAll('.blue-art').length + s.querySelectorAll('.sc-art').length <= 1, 'one mascot per stage');
    assert.ok(!(s.querySelector('.blue-art') && s.querySelector('.sc-art')));
  }
  assert.ok(window.SheeshMascot.liveCount() <= d.querySelectorAll('.rh-character-stage').length);
});

test('selection survives a restart; native storage wins; junk falls back to Rumi', async () => {
  const a = boot({ stored: 'blue', nativeMascot: 'blue' });
  assert.equal(a.window.SheeshMascot.active(), 'blue', 'browser persistence');
  assert.equal(stage(a.d).querySelectorAll('.blue-art').length, 1);
  const b = boot({ stored: 'rumi', nativeMascot: 'blue' });
  await b.window.SheeshMascot.reconcile(); await tick(5);
  assert.equal(b.window.SheeshMascot.active(), 'blue', 'native is authoritative');
  assert.equal(b.window.localStorage.getItem('sheesh-active-mascot-v1'), 'blue');
  const c = boot({ stored: '<script>both</script>' });
  assert.equal(c.window.SheeshMascot.active(), 'rumi');
  const res = await c.window.SheeshMascot.set('claude');
  assert.equal(res.ok, false);
  assert.equal(c.window.SheeshMascot.active(), 'rumi');
});

test('a refused native switch rolls the UI back so it never lies about who is floating', async () => {
  const { window, d } = boot({ setMascot: async () => { throw new Error('boom'); } });
  const res = await window.SheeshMascot.set('blue');
  assert.equal(res.ok, false);
  assert.equal(window.SheeshMascot.active(), 'rumi');
  assert.equal(window.localStorage.getItem('sheesh-active-mascot-v1'), 'rumi');
  assert.equal(stage(d).querySelectorAll('.blue-art').length, 0);
  assert.match(d.querySelector('#mascotFeedback').textContent, /Could not switch/);
});

test('works in a plain browser (no native plugin)', async () => {
  const { window, d } = boot({ native: false });
  window.SheeshPlatform.rumiOverlay = undefined;
  choose(d, 'blue'); await tick(5);
  assert.equal(window.SheeshMascot.active(), 'blue');
});

test('chat avatars follow the selected mascot', async () => {
  const { window, d } = boot();
  const el = d.createElement('span'); el.className = 'rd-rumi-avatar'; d.body.appendChild(el);
  choose(d, 'blue'); await tick(5);
  assert.ok(el.querySelector('.blue-art'));
  choose(d, 'rumi'); await tick(5);
  assert.ok(!el.querySelector('.blue-art'));
});

test("BLUE's design studio exposes the whole expression library and releases its loop on close", async () => {
  const { window, d } = boot();
  window.SheeshMascot.openStudio();
  assert.equal(d.querySelector('.blue-studio'), null, 'studio only opens for BLUE');
  choose(d, 'blue'); await tick(5);
  d.querySelector('[data-open-blue-studio]').click();
  const studio = d.querySelector('.blue-studio');
  assert.equal(studio.hidden, false);
  assert.equal(studio.querySelectorAll('.bs-chip[data-expr]').length, window.BlueArt.expressionIds().length);
  assert.equal(studio.querySelectorAll('[data-preset]').length, window.BlueArt.presetIds().length);
  const before = window.SheeshMascot.liveCount();
  studio.querySelector('[data-expr="angry"]').click();
  assert.equal(studio.querySelector('[data-expr="angry"]').getAttribute('aria-pressed'), 'true');
  studio.querySelector('[data-preset="bounce"]').click();
  studio.querySelector('[data-prop="headphones"]').click();
  studio.querySelector('[data-bs-close]').click();
  assert.equal(studio.hidden, true);
  assert.equal(window.SheeshMascot.liveCount(), before - 1);
});

test('Android guard: the mascot choice never creates a second overlay service or manifest entry', () => {
  const manifest = readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8');
  assert.ok(!/Blue(Floating|Overlay)/i.test(manifest), 'BLUE reuses RumiFloatingService');
  const plugin = readFileSync('android/app/src/main/java/com/awwsheeshh/sheeshsphone/RumiPlugin.kt', 'utf8');
  assert.match(plugin, /fun setMascot/);
  assert.match(plugin, /fun getMascot/);
});
