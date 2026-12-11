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
  assert.doesNotMatch(pro, /setItem\([^)]*refocus-v1/, 'and never writes the Re-Focus key');

  const css = read('web/css/refocus-pro.css');
  const stray = css.split('\n').filter(line => /^[^@\s#/*].*\{/.test(line.trim()) && !line.includes('#refocusProView') && !line.includes('body[data-theme'));
  assert.deepEqual(stray, [], 'every selector is scoped to the Pro view');
});

test('Pro logs a finished session, keeps it across reload, and leaves Re-Focus data alone', () => {
  const { window, errors } = boot();
  const doc = window.document;
  window.RefocusPro.open();
  const before = window.localStorage.getItem('shytphone:user:21:shytphone-refocus-v1');
  doc.querySelector('#refocusProView [data-act="mode"][data-val="stopwatch"]').click();
  let now = Date.now();
  window.Date.now = () => now;
  doc.querySelector('#refocusProView [data-act="start"]').click();
  now += 5 * 60000;
  doc.querySelector('#refocusProView [data-act="finish"]').click();
  const state = JSON.parse(window.localStorage.getItem('shytphone:user:21:shytphone-refocus-pro-v1'));
  assert.equal(state.log.length, 1);
  assert.equal(state.run, null);
  assert.equal(window.localStorage.getItem('shytphone:user:21:shytphone-refocus-v1'), before);
  doc.querySelector('#refocusProView [data-act="skip"]').click();
  doc.querySelector('#refocusProView [data-act="journal"]').click();
  assert.equal(window.RefocusPro.back(), true);
  assert.equal(window.RefocusPro.back(), false);
  assert.deepEqual(errors, []);
  window.close();
});
