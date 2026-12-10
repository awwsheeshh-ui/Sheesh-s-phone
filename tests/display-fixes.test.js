import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';

const read = f => fs.readFileSync(f, 'utf8');
const activeDoms = new Set();
test.after(() => { for (const dom of activeDoms) { try { dom.window.close(); } catch (_) {} } });

function launcherDom({ removed = [], uninstalled = [] } = {}) {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', err => errors.push(err));
  const dom = new JSDOM(read('web/index.html'), { url: 'https://shytphone.test/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole });
  activeDoms.add(dom);
  const { window } = dom;
  const close = window.close.bind(window);
  window.close = () => { activeDoms.delete(dom); close(); };
  window.Telegram = { WebApp: { initDataUnsafe: { user: { id: 11 } }, ready() {}, expand() {}, BackButton: { show() {}, hide() {}, onClick() {} }, Serverless: { call(n, i, cb) { cb(null, { ok: true }); } } } };
  window.confirm = () => true;
  window.alert = () => {};
  window.HTMLElement.prototype.scrollIntoView = function () {};
  const scope = 'shytphone:user:11:';
  window.localStorage.setItem(scope + 'shytphone-removed-home-apps-v1', JSON.stringify(removed));
  window.localStorage.setItem(scope + 'shytphone-uninstalled-apps-v1', JSON.stringify(uninstalled));
  for (const file of ['launcher-edit', 'launcher', 'app']) window.eval(read(`web/js/${file}.js`));
  return { dom, window, errors };
}

test('the shell height module loads before the launcher and owns the viewport height', () => {
  const html = read('web/index.html');
  const shell = html.indexOf('/js/keyboard-shell.js');
  assert.ok(shell > 0, 'keyboard-shell.js is loaded');
  assert.ok(shell < html.indexOf('/js/launcher.js'), 'before the launcher');

  const config = JSON.parse(read('capacitor.config.json'));
  assert.equal(config.plugins.Keyboard.resize, 'native', 'Android adjustResize owns the WebView height again');

  const dom = new JSDOM('<!doctype html><body><input id="f"></body>', { url: 'https://shytphone.test/', runScripts: 'outside-only', pretendToBeVisual: true });
  activeDoms.add(dom);
  const { window } = dom;
  window.eval(read('web/js/keyboard-shell.js'));
  assert.equal(typeof window.ShytphoneShell.refresh, 'function', 'the module exposes an API');

  // A keyboard resize left a shortened body behind; the shell must clear it.
  window.document.body.style.height = '560px';
  window.document.body.style.minHeight = '560px';
  window.ShytphoneShell.release();
  assert.equal(window.document.body.style.height, '', 'the stale height is dropped');
  assert.equal(window.document.body.style.minHeight, '');
  assert.match(window.document.documentElement.style.getPropertyValue('--shyt-vh'), /px$/, 'the real height is published for CSS');
  dom.window.close();
});

test('Journal 2 never collapses the page when the canvas is still measuring', () => {
  const editor = read('web/js/journal2-editor.js');
  assert.match(editor, /if \(aw < 60 \|\| ah < 60\) return;/, 'degenerate canvas measurements are ignored');
  assert.match(editor, /Math\.max\(\.2, Math\.min\(aw \/ w, ah \/ h\)\)/, 'the page never scales below a fifth');
  assert.match(editor, /new ResizeObserver\(\(\) => refit\(\)\)/, 'the canvas box is observed');
  assert.match(editor, /observeCanvas\(\);/, 'and the observer is attached when the canvas is built');
  assert.match(editor, /const revealCaret = \(\) => \{/, 'the caret reveal is a real function');
  assert.match(editor, /area\.scrollTop \+=/, 'it scrolls the canvas to the caret');
  assert.ok(!/E\.scale = Math\.max\(\.05/.test(editor), 'the old 0.05 collapse is gone');

  const css = read('web/css/journal2.css');
  assert.match(css, /#journal2View \.jr-canvas\{flex:1 1 auto;min-height:0/, 'the paper fills the view');
  assert.match(css, /#journal2View \.jr-pager\{flex:none;margin-top:auto\}/, 'the pager and trays stay on the bottom edge');
});

test('the goals action menu uses real icons and cannot slide off screen', () => {
  const goals = read('web/js/goals.js');
  for (const glyph of ['\u270e', '\u2659', '\u25a3', '\u232b', '\u22ee']) {
    assert.equal(goals.includes(glyph), false, `glyph ${glyph} should be replaced by an icon`);
  }
  assert.match(goals, /const ICO = \{/, 'an icon set is defined');
  for (const name of ['rename', 'area', 'duplicate', 'complete', 'delete', 'dots', 'bolt', 'flag']) {
    assert.match(goals, new RegExp(`${name}: '<`), `${name} icon exists`);
  }
  assert.match(goals, /if\(goalMenu&&goalMenu\.parentElement!==root\)root\.appendChild\(goalMenu\);/, 'the menu is anchored to the goals view');
  assert.match(goals, /gicon\('rename'\)/, 'menu items render icons');

  const css = read('web/css/goals.css');
  assert.match(css, /#goalsView \.lg-goal-menu\{position:absolute;top:calc\(env\(safe-area-inset-top\) \+ 66px\);right:16px/, 'menu sits under the ⋮ button');
  assert.match(css, /#goalsView:after\{content:'';position:fixed/, 'a scrim keeps cards from reading as overlapping the pill');
  assert.match(css, /#goalsView \.lg-floating-nav\{width:min\(calc\(100% - 26px\),400px\)/, 'the pill is no longer squeezed to a sliver');
  const squeezed = css.match(/#goalsView \.lg-floating-nav\{width:min\(70%,270px\)/g) || [];
  assert.equal(squeezed.length, 1, 'the old narrow rule is overridden, not duplicated');
});

test('Shyt Lyf is a protected app and cannot go missing', () => {
  const { window, dom } = launcherDom({ removed: ['app:shytlyf'], uninstalled: ['app:shytlyf'] });
  const d = window.document;
  const tile = d.querySelector('.app-grid>[data-open="shytlyf"]');
  assert.ok(tile, 'the Shyt Lyf tile ships on the home grid');
  assert.equal(tile.hidden, false, 'a stale removal entry does not hide it');
  assert.notEqual(tile.style.display, 'none');
  const scope = 'shytphone:user:11:';
  assert.deepEqual(JSON.parse(window.localStorage.getItem(scope + 'shytphone-removed-home-apps-v1')), [], 'the stale entry is cleaned up');
  assert.deepEqual(JSON.parse(window.localStorage.getItem(scope + 'shytphone-uninstalled-apps-v1')), []);

  const api = window.ShytphoneLauncher;
  const entry = api.apps().find(a => a.route === 'shytlyf');
  assert.equal(entry.protected, true);
  assert.equal(entry.onHome, true);
  assert.equal(api.remove(entry.id), false, 'it cannot be removed from the home screen');
  assert.equal(api.uninstall(entry.id), false, 'and cannot be uninstalled');

  tile.click();
  assert.equal(window.ShytphoneActiveApp, 'shytlyf', 'tapping it opens Shyt Lyf');
  assert.equal(d.getElementById('shytLyfView').classList.contains('hidden'), false);
  dom.window.close();
});

test('the PR #63 work ships alongside these fixes', () => {
  // Centred, scrollable update dialog.
  const css = read('web/css/app.css');
  assert.match(css, /#updateDetailsDialog\.updater-dialog\.ud-dialog\{/, 'the update dialog is positioned deliberately');
  // Home pages never scroll vertically.
  assert.match(css, /\.pages>\.page\{overflow:hidden!important;overscroll-behavior:none\}/);
  // Toolbox shows one tool as its own page.
  const toolbox = read('web/css/toolbox.css');
  assert.match(toolbox, /#toolboxWork\{\s*position:absolute/, 'an open tool becomes its own page');
  // And the launcher pagination helpers that reflow shortcuts.
  const launcher = read('web/js/launcher.js');
  assert.match(launcher, /rebalanceOverflowPages/, 'overflow reflow is wired into the launcher');
});
