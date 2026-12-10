import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';

const read = f => fs.readFileSync(f, 'utf8');
const activeDoms = new Set();
test.after(() => { for (const dom of activeDoms) { try { dom.window.close(); } catch (_) {} } });

function boot() {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', err => errors.push(err));
  const dom = new JSDOM(read('web/index.html'), { url: 'https://shytphone.test/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole });
  activeDoms.add(dom);
  const { window } = dom;
  const close = window.close.bind(window);
  window.close = () => { activeDoms.delete(dom); close(); };
  window.Telegram = { WebApp: { initDataUnsafe: { user: { id: 21 } }, ready() {}, expand() {}, BackButton: { show() {}, hide() {}, onClick() {} }, Serverless: { call(n, i, cb) { cb(null, { ok: true }); } } } };
  window.confirm = () => true;
  window.alert = () => {};
  window.HTMLElement.prototype.scrollIntoView = function () {};
  for (const file of ['launcher-edit', 'launcher', 'app', 'refocus', 'refocus-pro']) window.eval(read(`web/js/${file}.js`));
  return { dom, window, errors };
}

test('Re-Focus Pro is a second app, not a replacement for Re-Focus', () => {
  const html = read('web/index.html');
  assert.ok(html.includes('data-open="refocus"'), 'the original Re-Focus tile is still there');
  assert.ok(html.includes('data-open="refocusPro"'), 'Re-Focus Pro has its own tile');
  assert.ok(html.includes('id="refocusView"') && html.includes('id="refocusProView"'), 'both views exist');
  assert.ok(html.includes('/js/refocus.js') && html.includes('/js/refocus-pro.js'), 'both scripts load');
  assert.ok(html.includes('/css/refocus.css') && html.includes('/css/refocus-pro.css'), 'both stylesheets load');
  assert.ok(html.indexOf('/js/refocus.js') < html.indexOf('/js/refocus-pro.js'), 'Pro loads after the app it accompanies');

  const app = read('web/js/app.js');
  assert.ok(app.includes("if (name === 'refocus') {"), 'the original route still opens Re-Focus');
  assert.ok(app.includes("if (name === 'refocusPro') {"), 'and Pro has its own route');
  assert.ok(app.includes('window.ShytphoneRefocus?.close?.()') && app.includes('window.RefocusPro?.close?.()'), 'both are closed on app switch');
  assert.ok(app.includes("refocusPro:{category:'Productivity'"), 'Pro has a store entry');
  assert.ok(app.includes("refocus:{category:'Productivity'"), 'Re-Focus keeps its store entry');

  // The new app must not touch the existing one's storage.
  const pro = read('web/js/refocus-pro.js');
  assert.match(pro, /shytphone-refocus-pro-v1/, 'Pro keeps its own key');
  assert.ok(!pro.includes("'shytphone-refocus-v1'"), 'and never reads or writes the Re-Focus key');

  const css = read('web/css/refocus-pro.css');
  const stray = css.split('\n').filter(line => /^[^@\s#/*].*\{/.test(line.trim()) && !line.includes('#refocusProView') && !line.includes('body[data-theme'));
  assert.deepEqual(stray, [], 'every selector is scoped to the Pro view');
});

test('a deep-work block runs, scores and keeps its reflection', () => {
  const { window, dom, errors } = boot();
  const d = window.document;
  const T = window.RefocusPro._test;

  d.querySelector('[data-open="refocusPro"]').click();
  const view = d.getElementById('refocusProView');
  assert.equal(view.classList.contains('hidden'), false, 'the tile opens Pro');
  assert.equal(d.querySelectorAll('.rfp-preset').length, 4, 'four block presets');

  view.querySelector('[data-rfp-preset="classic"]').click();
  assert.equal(T.state().preset, 'classic');
  view.querySelector('[data-rfp-intention]').value = 'Write the changelog';
  view.querySelector('[data-rfp-start]').click();

  const active = T.state().active;
  assert.ok(active, 'the round starts');
  assert.equal(active.intention, 'Write the changelog');
  assert.equal(active.workMs, 25 * 60000, 'Classic is a 25 minute round');
  assert.match(view.querySelector('.rfp-ring-copy strong').textContent, /^(25:00|24:5\d)$/);

  view.querySelector('[data-rfp-distract]').click();
  view.querySelector('[data-rfp-distract]').click();
  assert.equal(T.state().active.distractions, 2);

  view.querySelector('[data-rfp-pause]').click();
  assert.ok(T.state().active.pausedAt, 'pause records the moment');
  assert.equal(view.querySelector('[data-rfp-pause] span').textContent, 'Resume');
  view.querySelector('[data-rfp-pause]').click();
  assert.equal(T.state().active.pausedAt, 0, 'resume clears it');

  view.querySelector('[data-rfp-finish]').click();
  const saved = T.state().sessions.at(-1);
  assert.equal(T.state().active, null, 'the round is closed out');
  assert.equal(saved.intention, 'Write the changelog');
  assert.equal(saved.distractions, 2);
  assert.ok(view.querySelector('.rfp-sheet'), 'the reflection sheet opens');

  view.querySelector('[data-rfp-reflection]').value = 'Drafted the headers';
  view.querySelector('[data-rfp-save-reflect]').click();
  assert.equal(T.state().sessions.at(-1).reflection, 'Drafted the headers');
  assert.equal(view.querySelector('.rfp-sheet'), null, 'and closes again');

  view.querySelector('[data-rfp-tab="history"]').click();
  assert.equal(view.querySelectorAll('.rfp-bar').length, 14, 'a 14-day chart');
  assert.equal(view.querySelectorAll('.rfp-log').length, 1, 'the round is in the log');

  const stored = JSON.parse(window.localStorage.getItem(T.key));
  assert.equal(stored.sessions.length, 1, 'Pro persists to its own key');
  assert.equal(window.localStorage.getItem('shytphone:user:21:shytphone-refocus-v1'), null, 'Re-Focus storage is untouched');
  assert.equal(errors.length, 0, errors.map(e => e.message).join('; '));
  dom.window.close();
});

test('Pro keeps a finished round and the goal survives a reload', () => {
  const { window, dom } = boot();
  const T = window.RefocusPro._test;
  window.ShytphoneOpenApp('refocusPro');
  const view = window.document.getElementById('refocusProView');

  const goal = view.querySelector('[data-rfp-goal]');
  goal.value = '180';
  goal.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.equal(T.state().goalMin, 180, 'the daily goal moves');
  assert.match(view.querySelector('.rfp-goalrow strong').textContent, /3h/, 'and is labelled in hours');

  assert.equal(T.scoreRound({ workedMs: 25 * 60000, plannedMs: 25 * 60000, distractions: 0 }), 100);
  assert.equal(T.scoreRound({ workedMs: 25 * 60000, plannedMs: 25 * 60000, distractions: 3 }), 82);
  assert.equal(T.scoreRound({ workedMs: 0, plannedMs: 25 * 60000, distractions: 0 }), 0);
  assert.equal(T.fmtClock(65 * 60000), '1:05:00');
  assert.equal(T.fmtClock(5 * 60000), '05:00');
  assert.equal(T.fmtClock(3725000), '1:02:05');
  assert.equal(T.fmtMin(95 * 60000), '1h 35m');

  const reload = JSON.parse(window.localStorage.getItem(T.key));
  assert.equal(reload.goalMin, 180, 'the goal is stored');
  dom.window.close();
});

test('back and close behave for Pro without disturbing Re-Focus', () => {
  const { window, dom } = boot();
  window.ShytphoneOpenApp('refocusPro');
  const view = window.document.getElementById('refocusProView');
  view.querySelector('[data-rfp-tab="history"]').click();
  assert.equal(window.RefocusPro.back(), true, 'back returns to the Focus tab first');
  assert.equal(window.RefocusPro._test.state().tab, 'focus');
  assert.equal(window.SheeshNavigateBack(), true, 'a second back closes the app');
  assert.equal(view.classList.contains('hidden'), true);

  window.ShytphoneOpenApp('refocus');
  assert.equal(window.document.getElementById('refocusView').classList.contains('hidden'), false, 'Re-Focus still opens');
  assert.equal(view.classList.contains('hidden'), true, 'and Pro is closed behind it');
  dom.window.close();
});
