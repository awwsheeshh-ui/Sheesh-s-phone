import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';

const read = f => fs.readFileSync(f, 'utf8');
const activeDoms = new Set();
test.after(() => { for (const dom of activeDoms) { try { dom.window.close(); } catch (_) {} } });

const SCOPE = 'shytphone:user:31:';
const LAYOUT_KEY = SCOPE + 'shytphone-launcher-layout-v3';

function boot({ layout = null, user = 31 } = {}) {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', err => errors.push(err));
  const dom = new JSDOM(read('web/index.html'), { url: 'https://shytphone.test/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole });
  activeDoms.add(dom);
  const { window } = dom;
  const close = window.close.bind(window);
  window.close = () => { activeDoms.delete(dom); close(); };
  window.Telegram = { WebApp: { initDataUnsafe: { user: { id: user } }, ready() {}, expand() {}, BackButton: { show() {}, hide() {}, onClick() {} }, Serverless: { call(n, i, cb) { cb(null, { ok: true }); } } } };
  window.confirm = () => true;
  window.alert = () => {};
  window.HTMLElement.prototype.scrollIntoView = function () {};
  if (layout) window.localStorage.setItem('shytphone:user:31:shytphone-launcher-layout-v3', JSON.stringify(layout));
  for (const file of ['keyboard-shell', 'launcher-edit', 'launcher', 'app', 'goals', 'journal2']) {
    try { window.eval(read(`web/js/${file}.js`)); } catch (_) {}
  }
  return { window, dom, errors };
}

/* jsdom has no layout engine, so page/grid metrics are stubbed per element. */
function stubOverflow(window, { pageHeight = 600, gridHeight = null, perItem = 90, padding = [8, 90] } = {}) {
  const page = window.document.querySelector('.pages > .page');
  const grid = page.querySelector('.app-grid');
  Object.defineProperty(page, 'clientHeight', { value: pageHeight, configurable: true });
  Object.defineProperty(page, 'scrollHeight', { value: pageHeight + padding[0] + padding[1] + gridHeight, configurable: true });
  const measure = () => gridHeight == null ? [...grid.children].length * perItem : gridHeight;
  Object.defineProperty(grid, 'scrollHeight', { get: measure, configurable: true });
  grid.getBoundingClientRect = () => ({ height: measure(), top: 0, bottom: measure(), left: 0, right: 0, width: 300 });
  window.getComputedStyle = () => ({ paddingTop: padding[0] + 'px', paddingBottom: padding[1] + 'px' });
  return { page, grid };
}

const ids = grid => [...grid.children].map(el => el.dataset.launcherId || el.id);

test('an empty or correctly sized home page never counts as overflow', () => {
  const { window, dom } = boot();
  const { grid } = stubOverflow(window, { gridHeight: 200 });  // fits comfortably
  const before = ids(grid);
  const moved = window.ShytphoneLauncher.rebalance();
  assert.equal(moved, 0, 'nothing is moved');
  assert.deepEqual(ids(grid), before, 'the page keeps its order');
  const stored = JSON.parse(window.localStorage.getItem(LAYOUT_KEY) || 'null');
  assert.ok(stored === null || stored.length === 2, 'no extra page is written');

  // The old measurement (page.scrollHeight vs clientHeight) counted the page
  // padding ~98px and always reported overflow — the grid itself fits here.
  const launcher = read('web/js/launcher.js');
  assert.match(launcher, /const measured=grid\.scrollHeight/, 'overflow is measured on the grid');
  assert.match(launcher, /page\.clientHeight<120\)return false/, 'un-laid-out pages are not overflow');
  dom.window.close();
});

test('saved app positions and page assignment survive a restart', () => {
  const first = boot();
  const { window: w1, dom: d1 } = first;
  const grid0 = w1.document.querySelectorAll('.app-grid')[0];
  const saved = [...grid0.children].map(el => el.dataset.launcherId);
  w1.ShytphoneLauncher.rebalance();
  const persisted = JSON.parse(w1.localStorage.getItem(LAYOUT_KEY));
  const stored = w1.localStorage;
  const layout = persisted;
  d1.window.close();

  // "Restart": the same stored layout is loaded into a fresh page.
  const { window: w2, dom: d2 } = boot({ layout });
  const after0 = w2.document.querySelectorAll('.app-grid')[0];
  assert.deepEqual([...after0.children].map(el => el.dataset.launcherId), saved, 'page 0 order is identical after restart');
  assert.deepEqual(JSON.parse(w2.localStorage.getItem(LAYOUT_KEY)), layout, 'and the stored layout is untouched');
  assert.ok(stored);
  d2.window.close();
});

test('widgets and folders take part in overflow recovery, in order', () => {
  const { window, dom } = boot();
  const { grid } = stubOverflow(window, { perItem: 90 });
  const widget = window.document.createElement('div');
  widget.className = 'home-todo-widget';
  widget.dataset.launcherId = 'widget-todo';
  grid.appendChild(widget);
  const folder = window.document.createElement('button');
  folder.className = 'app-icon launcher-folder';
  folder.dataset.launcherId = 'folder-x';
  folder.innerHTML = '<span class="app-art folder-art"></span><b>Folder</b>';
  grid.appendChild(folder);

  const grid1 = window.document.querySelectorAll('.app-grid')[1];
  const moved = window.ShytphoneLauncher.rebalance();
  assert.ok(moved >= 2, 'the widget and the folder are movable, not skipped');
  assert.ok(ids(grid1).includes('folder-x'), 'the folder moved to the next page');
  assert.ok(ids(grid1).includes('widget-todo'), 'so did the widget');

  const transferred = ids(grid1).filter(id => id === 'folder-x');
  assert.equal(transferred.length, 1, 'nothing is duplicated');
  dom.window.close();
});

test('overflow transfer keeps the original order', () => {
  const { window, dom } = boot();
  const { grid } = stubOverflow(window, { perItem: 90 });
  const grid1 = window.document.querySelectorAll('.app-grid')[1];
  const original0 = ids(grid), original1 = ids(grid1);
  window.ShytphoneLauncher.rebalance();
  const moved = ids(grid1).filter(id => !original1.includes(id));
  const expected = original0.slice(original0.length - moved.length);
  assert.ok(moved.length > 0, 'something was transferred');
  assert.deepEqual(moved, expected, 'the transferred icons keep their relative order');
  assert.equal(new Set(moved).size, moved.length, 'and none is duplicated');
  assert.deepEqual(ids(grid), original0.slice(0, original0.length - moved.length), 'what stayed keeps its order');
  dom.window.close();
});

test('a keyboard-shrunk viewport never persists a reduced-height layout', () => {
  const { window, dom } = boot();
  const { grid } = stubOverflow(window, { perItem: 90 });
  window.document.documentElement.dataset.shytKeyboard = '1';
  const before = ids(grid);
  assert.equal(window.ShytphoneLauncher.rebalance(), 0, 'no recovery while the keyboard is up');
  assert.deepEqual(ids(grid), before, 'and the page is untouched');

  window.document.documentElement.dataset.shytKeyboard = '0';
  const moved = window.ShytphoneLauncher.rebalance();
  assert.ok(moved > 0, 'once the keyboard is gone the real overflow is recovered');
  const stored = JSON.parse(window.localStorage.getItem(LAYOUT_KEY));
  assert.ok(stored[1].length > 0, 'and that healthy layout is what gets saved');
  dom.window.close();
});

test('the shell marks keyboard state and does not re-schedule its own resize', async () => {
  const { window, dom } = boot();
  assert.equal(window.document.documentElement.dataset.shytKeyboard, '0', 'idle shell is marked as keyboard-free');

  const shell = read('web/js/keyboard-shell.js');
  assert.match(shell, /if \(selfDispatch\) return;/, 'its own resize dispatch is ignored');
  assert.match(shell, /selfDispatch = true;[\s\S]{0,200}finally \{ selfDispatch = false; \}/, 'the flag is cleared around the dispatch');

  let dispatched = 0;
  window.addEventListener('resize', () => { dispatched++; });
  for (let i = 0; i < 5; i++) window.ShytphoneShell.refresh(true);
  await new Promise(r => setTimeout(r, 260));
  assert.ok(dispatched <= 6, `resize notifications stay bounded (saw ${dispatched})`);
  dom.window.close();
});

test('launcher edits run overflow recovery and keep the user order', () => {
  const edit = read('web/js/launcher-edit.js');
  assert.match(edit, /function saveAndRecover\(\)[\s\S]{0,220}core\.rebalance\?\.\(\)/, 'one helper saves then recovers');
  assert.match(edit, /core\.write\(SIZES_KEY, sizes\); saveAndRecover\(\);/, 'icon size changes recover overflow');
  assert.match(edit, /trim\(\);\s*\n\s*saveAndRecover\(\);/, 'leaving edit mode recovers before scrolling is restored');
  assert.match(edit, /trim\(\); saveAndRecover\(\);\n  \}/, 'dropping an item recovers too');

  const { window, dom } = boot();
  const { grid } = stubOverflow(window, { perItem: 90 });
  const first = grid.children[0];
  const before = ids(grid);
  window.ShytphoneLauncherEdit?.enter?.();
  window.ShytphoneLauncherEdit.afterMove?.(first);
  const grid1 = window.document.querySelectorAll('.app-grid')[1];
  assert.ok(ids(grid1).length > 0, 'the drop triggered a recovery move');
  const remaining = ids(grid);
  assert.deepEqual(remaining, before.filter(id => remaining.includes(id)), 'order of what stayed is preserved');
  window.ShytphoneLauncherEdit?.exit?.();
  dom.window.close();
});

test('Toolbox keeps the .app-view containing block', () => {
  const css = read('web/css/toolbox.css');
  assert.ok(!/#toolboxView\{[^}]*position:relative/.test(css), 'no relative positioning on #toolboxView');
  assert.match(css, /#toolboxWork\{\s*position:absolute;\s*inset:0;/, 'the tool page fills the absolute view');
  assert.match(css, /#toolboxHome\.hidden\{display:none!important\}/, 'the catalogue hides while a tool is open');
  assert.match(css, /#toolboxWork\.hidden\{display:none!important\}/, 'and the tool page hides again on back');
  const app = read('web/css/app.css');
  assert.match(app, /\.app-view\{position:absolute;inset:0;/, 'the base view positioning is intact');
});

test('goals life-area icons render as icons, labels stay escaped', async () => {
  const goals = read('web/js/goals.js');
  assert.ok(!goals.includes("esc(areaIcons"), 'the icon markup is not escaped into text');
  assert.ok(/areaIcons\[a\][^<]*areaIcons\[[^\]]*Custom/.test(goals), 'the icon map is used as markup');
  assert.ok(!/esc\(\s*areaIcons/.test(goals), 'nothing escapes it');

  const { window, dom } = boot();
  const d = window.document;
  d.querySelector('[data-open="goals"]')?.click();
  const view = d.getElementById('goalsView');
  const add = view.querySelector('.lg-add');
  add?.click();
  await new Promise(r => setTimeout(r, 80));
  const buttons = view.querySelectorAll('[data-area]');
  assert.ok(buttons.length >= 5, 'the life-area list renders');
  assert.ok(buttons[0].querySelector('svg'), 'each entry carries a real icon');
  assert.ok(!/&lt;svg|<svg/.test(buttons[0].textContent || ''), 'no escaped SVG source text is visible');
  assert.ok(!view.innerHTML.includes('&lt;svg'), 'and none leaks anywhere in the view');
  dom.window.close();
});

test('the Journal observer attaches after build() and can be replaced', () => {
  const editor = read('web/js/journal2-editor.js');
  assert.match(editor, /function observeCanvas\(\)/, 'the observer has its own attach function');
  assert.match(editor, /paint\(\);\s*\n\s*observeCanvas\(\);/, 'it runs after build() paints the canvas');
  assert.match(editor, /if \(fitObserver\) \{ try \{ fitObserver\.disconnect\(\); \} catch \(_\) \{\} fitObserver = null; fitTarget = null; \}/, 'the previous observer is disconnected');
  assert.match(editor, /window\.addEventListener\('resize', refit\)/, 'the window resize fallback stays');
  assert.ok(!/^if \(typeof ResizeObserver === 'function'\) \{/m.test(editor.split('function build()')[0]), 'no observer at module scope before the canvas exists');
});

test('the Journal caret is revealed without hijacking the page', () => {
  const editor = read('web/js/journal2-editor.js');
  assert.match(editor, /const fits = box\.height <= view\.height - 8;/, 'centring is conditional on fitting');
  assert.match(editor, /if \(fits\) \{[\s\S]{0,220}return;/, 'a fitting box is left alone unless clipped');
  assert.match(editor, /Taller than the visible area/, 'a tall box scrolls to the caret line instead');
  assert.match(editor, /area\.scrollTop \+= offset - \(view\.height \/ 2 - line \/ 2\);/, 'the caret line is centred, not the whole box');
  assert.match(editor, /input\.addEventListener\('focus', revealCaret, \{ once: true \}\)/, 'focus still triggers the reveal');
  assert.match(editor, /setTimeout\(revealCaret, 260\)/, 'the delayed pass is kept');
});
