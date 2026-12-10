import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';

/* Widget Pro arrives as its own screen, but the home screen it edits belongs to
   launcher.js. These tests pin the seam: one Gallery, no junk, a launcher that
   keeps its widget studio and clock faces, and edit mode still hooked in. */

const activeDoms = new Set();
afterEach(() => { for (const dom of activeDoms) { dom.window.close(); activeDoms.delete(dom); } });

const read = file => readFileSync(file, 'utf8');

test('the branch brought no junk files and only one Gallery', () => {
  for (const junk of ['WIDGET_PRO_COMPLETE.txt', 'patches', 'web/js/launcher-full.js', 'web/js/gallery-pro-app.js', 'web/css/gallery-pro-app.css']) {
    assert.equal(existsSync(junk), false, `${junk} should not be shipped`);
  }
  const html = read('web/index.html');
  assert.equal(html.includes('galleryProView'), false, 'the duplicate Gallery Pro app is gone');
  assert.equal(html.includes('data-open="galleryPro"'), false, 'and so is its home-screen icon');
  assert.ok(html.includes('id="galleryView"'), 'the single, refreshed Gallery stays');
  assert.ok(html.includes('/js/widget-pro.js') === false, 'Widget Pro is lazy-loaded, not an extra script tag');
  assert.match(read('web/js/gallery-pro.js'), /inject\('\/js\/widget-pro\.js'/, 'the media bridge loads Widget Pro on demand');
});

test('the launcher keeps its widget studio and clock faces instead of the cut-down copy', () => {
  const launcher = read('web/js/launcher.js');
  for (const feature of ['function openManager(', 'function renderManager(', 'function openWidgetEditor(',
    'ornate-wall', 'station-wall', 'modern-wall', 'minimal-wall', 'hcw-watch-date', 'clockCfg.font',
    'function refreshWidgetEditorPreview(']) {
    assert.ok(launcher.includes(feature), `launcher.js lost ${feature}`);
  }
  // Widget Pro designs hook into the real To-Do widget.
  for (const hook of ['wp-glass', 'wp-modern-dark', 'wp-soft-gradient']) assert.ok(launcher.includes(hook), hook);
  assert.match(launcher, /addEventListener\('shytphone-widget-style-changed'/, 'design changes re-style the home widget live');
  assert.ok(!launcher.includes("\\\\'"), 'no over-escaped quotes left behind');
});

test('Widget Pro opens from its launcher icon and can be left again', async () => {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', err => errors.push(err));
  const dom = new JSDOM(read('web/index.html'), { url: 'https://shytphone.test/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole });
  const { window } = dom;
  activeDoms.add(dom);
  const closeWindow = window.close.bind(window);
  window.close = () => { activeDoms.delete(dom); closeWindow(); };
  window.Telegram = {
    WebApp: {
      initDataUnsafe: { user: { id: 123 } }, ready() {}, expand() {},
      BackButton: { show() {}, hide() {}, onClick() {} }, showAlert() {},
      Serverless: { call(name, input, cb) { cb(null, { ok: true }); } }
    }
  };
  window.confirm = () => true; window.alert = () => {};
  window.HTMLElement.prototype.scrollIntoView = function () {};
  for (const file of ['launcher', 'app', 'widget-pro', 'widget-pro-bootstrap']) window.eval(read(`web/js/${file}.js`));
  const d = window.document;

  // The bootstrap retries after app.js finishes loading (readyState is still
  // "loading" while a jsdom page is parsed), so give it one retry tick.
  await new Promise(resolve => setTimeout(resolve, 500));
  const icon = d.querySelector('[data-open="widgetPro"]');
  assert.ok(icon, 'the bootstrap added a Widget Pro icon to the home grid');
  icon.click();
  const view = d.getElementById('widgetProView');
  assert.ok(view && !view.classList.contains('hidden'), 'Widget Pro opened');
  assert.ok(view.querySelector('[data-wp-close]'), 'it has a back control');

  assert.equal(window.SheeshNavigateBack(), true, 'system back closes Widget Pro instead of leaving the app');
  assert.equal(view.classList.contains('hidden'), true);
  assert.equal(errors.length, 0, errors.map(e => e.message).join('; '));
  dom.window.close();
});
