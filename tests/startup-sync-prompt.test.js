import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';

/*
 * Regression tests for the startup dialog
 *   "Apply synced preferences from your Telegram account? ... Shytphone will reload."
 * that appeared on every app launch after PR #52 (stable launcher IDs).
 *
 * Root cause: launcher.js rewrote the launcher layout during start-up (ID migration) BEFORE preferences.js
 * existed, so the write was never tracked as a local change. preferences.js then saw "local != synced snapshot"
 * and asked the user to replace their settings - forever, because applying the old snapshot re-triggered
 * the same migration on the next launch.
 */

const doms = new Set();
afterEach(() => { for (const d of doms) { d.window.close(); doms.delete(d); } });

const PREFIX = 'shytphone:user:123:';
const LAYOUT = 'shytphone-launcher-layout-v3';

/** Layout exactly as it was saved before PR #52: positional IDs like "notes-0-3". */
function legacyLayout() {
  const dom = new JSDOM(readFileSync('web/index.html', 'utf8'));
  const grids = [...dom.window.document.querySelectorAll('.app-grid')];
  const layout = grids.map((g, gi) => [...g.children].map((el, i) =>
    el.dataset.launcherId || el.id || ((el.dataset.open || 'item') + '-' + gi + '-' + i)));
  dom.window.close();
  return layout;
}

function boot({ shim = false, remote, local }) {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', (e) => errors.push(e));
  const dom = new JSDOM(readFileSync('web/index.html', 'utf8'), {
    url: 'https://shytphone.test/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole,
  });
  const { window } = dom; doms.add(dom);
  for (const [k, v] of Object.entries(local)) window.localStorage.setItem(PREFIX + k, v);
  let confirms = 0;
  window.confirm = () => { confirms++; return true; };
  window.alert = () => {};
  window.Telegram = { WebApp: {
    __isSheeshShim: shim || undefined,
    initDataUnsafe: { user: { id: 123 } }, ready() {}, expand() {}, showAlert() {},
    BackButton: { show() {}, hide() {}, onClick() {} },
    Serverless: { call(name, input, cb) {
      if (name !== 'preferences') return cb(null, { ok: true });
      if (input.action === 'load') return cb(null, { data: remote, revision: 1 });
      return cb(null, { ok: true, revision: 2 });
    } },
  } };
  // Same order as index.html: launcher.js and app.js run before preferences.js.
  for (const f of ['launcher', 'app', 'preferences']) window.eval(readFileSync(`web/js/${f}.js`, 'utf8'));
  return { window, errors, confirms: () => confirms };
}

test('legacy launcher layout migration does not trigger the "apply synced preferences" prompt', () => {
  const legacy = JSON.stringify(legacyLayout());
  const { window, errors, confirms } = boot({ local: { [LAYOUT]: legacy }, remote: { [LAYOUT]: legacy } });
  assert.equal(confirms(), 0, 'no confirm() dialog may appear at startup');
  assert.equal(errors.length, 0, errors.map((e) => e.message).join('; '));
  const migrated = JSON.parse(window.localStorage.getItem(PREFIX + LAYOUT));
  assert.ok(migrated.flat().some((id) => String(id).startsWith('app:')), 'layout migrated to stable IDs');
  const meta = JSON.parse(window.localStorage.getItem(PREFIX + 'shytphone-preferences-sync-v1'));
  assert.equal(meta.dirty, true, 'migration write is tracked as a local change so it is uploaded, not treated as foreign');
});

test('an already-stable layout is not rewritten or marked dirty at startup', () => {
  const first = boot({ local: {}, remote: null });
  const stable = first.window.localStorage.getItem(PREFIX + LAYOUT);
  first.window.close();
  const second = boot({ local: stable ? { [LAYOUT]: stable } : {}, remote: stable ? { [LAYOUT]: stable } : null });
  assert.equal(second.confirms(), 0);
  const meta = JSON.parse(second.window.localStorage.getItem(PREFIX + 'shytphone-preferences-sync-v1') || '{}');
  assert.notEqual(meta.dirty, true);
});

test('local Telegram shim (Android / standalone) never asks to apply Telegram-synced preferences', () => {
  const { confirms, errors } = boot({
    shim: true,
    local: { [LAYOUT]: JSON.stringify([['a']]) },
    remote: { [LAYOUT]: JSON.stringify([['totally-different']]) },
  });
  assert.equal(confirms(), 0);
  assert.equal(errors.length, 0);
});

test('a genuine Telegram session with a really different cloud copy still asks before replacing', () => {
  const first = boot({ local: {}, remote: null });
  const stable = first.window.localStorage.getItem(PREFIX + LAYOUT);
  const local = { 'shytphone-recent-apps-v1': '["notes"]' };
  const remote = { 'shytphone-recent-apps-v1': '["music"]' };
  if (stable) { local[LAYOUT] = stable; remote[LAYOUT] = stable; }
  const { confirms } = boot({ local, remote });
  assert.equal(confirms(), 1, 'real cross-device differences are still confirmed by the user');
});
