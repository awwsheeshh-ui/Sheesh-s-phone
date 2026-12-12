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

test('the branch brought no junk files and both Gallery apps are back', () => {
  for (const junk of ['WIDGET_PRO_COMPLETE.txt', 'patches', 'web/js/launcher-full.js']) {
    assert.equal(existsSync(junk), false, `${junk} should not be shipped`);
  }
  const html = read('web/index.html');
  assert.ok(html.includes('id="galleryView"'), 'the refreshed Gallery stays');
  assert.ok(html.includes('id="galleryProView"'), 'Gallery Pro is restored alongside it');
  assert.equal(html.split('data-open="galleryPro"').length - 1, 1, 'Gallery Pro has its own tile');
  assert.ok(html.includes('/js/gallery-pro-app.js') && html.includes('/css/gallery-pro-app.css'));
  const app = read('web/js/app.js');
  assert.ok(app.includes("name === 'galleryPro'"), 'app.js routes to Gallery Pro');
  assert.ok(app.includes('GalleryProApp?.back()'), 'and back leaves Gallery Pro before closing it');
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

function makeLauncher({ readyMs = 500 } = {}) {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', err => errors.push(err));
  const dom = new JSDOM(read('web/index.html'), { url: 'https://shytphone.test/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole });
  const { window } = dom;
  activeDoms.add(dom);
  const closeWindow = window.close.bind(window);
  window.close = () => { activeDoms.delete(dom); closeWindow(); };
  const calls = { saveState: [], pin: [] };
  window.Capacitor = {
    isNativePlatform: () => true,
    Plugins: {
      SheeshWidgets: {
        async saveState(payload) { calls.saveState.push(payload); return { ok: true }; },
        async pin(payload) { calls.pin.push(payload); return { requested: true, supported: true }; }
      }
    }
  };
  window.Telegram = {
    WebApp: {
      initDataUnsafe: { user: { id: 123 } }, ready() {}, expand() {},
      BackButton: { show() {}, hide() {}, onClick() {} }, showAlert() {},
      Serverless: { call(name, input, cb) { cb(null, { ok: true }); } }
    }
  };
  window.confirm = () => true; window.alert = () => {};
  window.HTMLElement.prototype.scrollIntoView = function () {};
  for (const file of ['launcher-edit', 'launcher', 'app', 'widget-pro', 'widget-pro-bootstrap']) window.eval(read(`web/js/${file}.js`));
  return { dom, window, errors, calls, ready: () => new Promise(resolve => setTimeout(resolve, readyMs)) };
}

test('Widget Pro opens from its launcher icon and can be left again', async () => {
  const { dom, window, errors, ready } = makeLauncher();
  const d = window.document;

  // The bootstrap retries after app.js finishes loading (readyState is still
  // "loading" while a jsdom page is parsed), so give it one retry tick.
  await ready();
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

test('two apps dropped together become one folder', async () => {
  const { window, dom } = makeLauncher({ readyMs: 20 });
  const d = window.document;
  const icons = [...d.querySelectorAll('.app-grid > .app-icon')].slice(0, 2);
  const [first, second] = icons;
  assert.ok(window.ShytphoneLauncherEdit.groupApps(second, first), 'grouping succeeds');

  const folder = d.querySelector('.launcher-folder');
  assert.ok(folder, 'a folder tile appears on the grid');
  assert.equal(folder.dataset.launcherId.startsWith('folder-'), true);
  assert.ok(first.classList.contains('in-folder') && second.classList.contains('in-folder'), 'both apps move inside');
  const stored = JSON.parse(window.localStorage.getItem(Object.keys(window.localStorage).find(k => k.endsWith('shytphone-launcher-folders-v1'))));
  const entry = Object.values(stored)[0];
  assert.equal(entry.members.length, 2, 'the folder remembers both apps');
  dom.window.close();
});

test('Widget Pro puts the widget back on the home screen and reports it honestly', async () => {
  const { window, dom, calls } = makeLauncher();
  const d = window.document;
  window.ShytphoneWidgetPro.open();
  d.getElementById('homeTodoWidget').remove();          // the state the user hit          // the state the user hit
  d.querySelector('#wpApply').click();

  assert.ok(d.getElementById('homeTodoWidget'), 'the widget is restored instead of only restyled');
  assert.match(d.querySelector('.wp-footer-status').textContent, /added to your home screen/i);
  assert.equal(d.querySelector('#wpApply').textContent, 'Added ✓');
  assert.ok(calls.saveState.length >= 1, 'the native widget gets the new state');
  const pushed = JSON.parse(calls.saveState[calls.saveState.length - 1].data);
  assert.equal(Array.isArray(pushed.items), true);
  assert.ok(pushed.color, 'the design colour travels with it');
  dom.window.close();
});

test('Widget Pro can pin the widget to the real Android home screen', async () => {
  const { window, dom, calls } = makeLauncher();
  const d = window.document;
  window.ShytphoneWidgetPro.open();
  d.querySelector('#wpPin').click();
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(calls.pin.length, 1, 'the pin request reaches the native plugin');
  assert.match(d.querySelector('.wp-footer-status').textContent, /home screen/i);
  dom.window.close();
});

test('the Android side ships a real home-screen AppWidget', () => {
  const provider = read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/TodoWidgetProvider.kt');
  assert.match(provider, /class TodoWidgetProvider : AppWidgetProvider\(\)/);
  assert.match(provider, /RemoteViews/);
  const plugin = read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/SheeshWidgetPlugin.kt');
  assert.match(plugin, /@CapacitorPlugin\(name = "SheeshWidgets"\)/);
  assert.match(plugin, /requestPinAppWidget/);
  assert.match(plugin, /fun saveState/);
  const manifest = read('android/app/src/main/AndroidManifest.xml');
  assert.match(manifest, /android:name="\.TodoWidgetProvider"[\s\S]{0,400}APPWIDGET_UPDATE/);
  assert.match(manifest, /android:resource="@xml\/widget_todo_info"/);
  const activity = read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/MainActivity.kt');
  assert.ok(activity.includes('registerPlugin(SheeshWidgetPlugin::class.java)'));
  assert.ok(existsSync('android/app/src/main/res/layout/widget_todo.xml'));
  assert.ok(existsSync('android/app/src/main/res/xml/widget_todo_info.xml'));
  assert.match(read('android/app/src/main/res/xml/widget_todo_info.xml'), /android:widgetCategory="home_screen"/);
});

test('the countdown panel pins a countdown widget with its own item id', async () => {
  const { window, dom, calls } = makeLauncher();
  const d = window.document;
  window.ShytphoneWidgetPro.open();
  const button = d.querySelector('#wpPinCountdown');
  assert.ok(button, 'the countdown panel offers a pin button');
  button.click();
  await new Promise(resolve => setTimeout(resolve, 20));

  assert.equal(calls.pin.length, 1, 'the pin request reaches the native plugin');
  assert.equal(calls.pin[0].type, 'countdown', 'it asks for the countdown widget, not the To-Do one');
  assert.equal(calls.pin[0].item, 'countdown-main', 'the widget is bound to the id of the countdown');
  const snapshot = calls.saveState[calls.saveState.length - 1];
  assert.ok(snapshot.countdown, 'the countdown snapshot travels with the To-Do one');
  const parsed = JSON.parse(snapshot.countdown);
  assert.equal(parsed.items[0].id, 'countdown-main');
  assert.ok(parsed.items[0].date, 'the date the widget counts down to is included');
  dom.window.close();
});

test('the countdown widget is a real, wired-up AppWidget', () => {
  const java = file => read(`android/app/src/main/java/com/awwsheeshh/sheeshsphone/${file}`);
  const math = java('CountdownMath.kt');
  assert.ok(!/placeholder/i.test(math), 'CountdownMath is arithmetic, not a stub');
  assert.match(math, /fun target\(/, 'a date string becomes an instant');
  assert.match(math, /fun remaining\(/, 'the time left is computed');

  const provider = java('CountdownWidgetProvider.kt');
  assert.match(provider, /class CountdownWidgetProvider : AppWidgetProvider\(\)/);
  assert.match(provider, /fun bind\(context: Context, widgetId: Int, itemId: String\)/, 'one widget can be bound to one countdown');
  assert.match(provider, /R\.layout\.widget_countdown/);
  assert.match(provider, /CountdownMath\.remaining\(/);

  // Every id the provider writes exists in the layout it inflates.
  const layout = read('android/app/src/main/res/layout/widget_countdown.xml');
  for (const id of new Set([...provider.matchAll(/R\.id\.(\w+)/g)].map(match => match[1]))) {
    assert.ok(layout.includes(`@+id/${id}`), `widget_countdown.xml is missing ${id}`);
  }
  // Every string the layout, provider and provider-info ask for is declared.
  const strings = read('android/app/src/main/res/values/strings.xml');
  const info = read('android/app/src/main/res/xml/widget_countdown_info.xml');
  const referenced = new Set([...(layout + provider + info).matchAll(/@string\/(\w+)|R\.string\.(\w+)/g)].map(match => match[1] || match[2]));
  for (const name of referenced) {
    assert.ok(strings.includes(`name="${name}"`), `strings.xml is missing ${name}`);
  }
  for (const drawable of new Set([...layout.matchAll(/@drawable\/(\w+)/g)].map(match => match[1]))) {
    assert.ok(existsSync(`android/app/src/main/res/drawable/${drawable}.xml`), `drawable ${drawable} is missing`);
  }

  const manifest = read('android/app/src/main/AndroidManifest.xml');
  assert.match(manifest, /android:name="\.CountdownWidgetProvider"[\s\S]{0,400}APPWIDGET_UPDATE/, 'the launcher can find the countdown widget');
  assert.match(manifest, /android:resource="@xml\/widget_countdown_info"/);
  assert.match(manifest, /android:name="\.WidgetPinReceiver"/, 'the pin callback has a receiver');

  const plugin = java('SheeshWidgetPlugin.kt');
  assert.match(plugin, /CountdownWidgetProvider::class\.java/, 'the plugin can pin the countdown widget');
  assert.match(plugin, /WidgetPinReceiver\.EXTRA_ITEM/, 'the picked countdown travels with the pin request');
  assert.match(plugin, /CountdownWidgetProvider\.KEY_STATE/, 'the countdown snapshot is stored where the provider reads it');
  assert.match(java('WidgetPinReceiver.kt'), /CountdownWidgetProvider\.bind/, 'placing the widget binds it to its countdown');

  // The break this repair fixed: providers must not call a renderer that is
  // not in the tree.
  const sources = ['TodoWidgetProvider.kt', 'CountdownWidgetProvider.kt', 'WidgetPinReceiver.kt']
    .map(file => [file, java(file)]);
  for (const [file, source] of sources) {
    for (const match of source.matchAll(/\b([A-Z]\w*(?:Painter|Renderer|Factory|Manager))\b/g)) {
      const symbol = match[1];
      if (['AppWidgetManager', 'PendingIntent'].includes(symbol)) continue;
      const declared = existsSync(`android/app/src/main/java/com/awwsheeshh/sheeshsphone/${symbol}.kt`)
        || sources.some(([, text]) => new RegExp(`(?:object|class|interface) ${symbol}\\b`).test(text));
      assert.ok(declared, `${file} uses ${symbol}, which does not exist`);
    }
  }
  assert.ok(!read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/TodoWidgetProvider.kt').includes('WidgetPainter'),
    'the To-Do provider renders with the layout it ships');
});

test('Widget Pro is reachable from the home grid and draws its gallery', () => {
  const html = read('web/index.html');
  const app = read('web/js/app.js');

  // Static wiring: the tile is in the grid, the CSS and the script are in the page.
  assert.equal(html.split('data-open="widgetPro"').length - 1, 1, 'one Widget Pro tile on the home grid');
  assert.ok(/<link rel="stylesheet" href="\/css\/widget-pro\.css">/.test(html), 'widget-pro.css is linked');
  assert.ok(/<script src="\/js\/widget-pro\.js"><\/script>/.test(html), 'widget-pro.js is loaded up front');
  const widgetsAt = html.indexOf('data-open="widgets"');
  const wpAt = html.indexOf('data-open="widgetPro"');
  assert.ok(wpAt > widgetsAt && wpAt - widgetsAt < 1400, 'it sits next to Widgets in the grid');
  // Clicks are delegated, so a tile added after app.js booted still opens.
  assert.ok(!/querySelectorAll\('\[data-open\]'\)\.forEach/.test(app), 'no one-shot binding that misses late tiles');
  assert.match(app, /addEventListener\('click', \(event\) => \{\s*\n?\s*const btn = event\.target\.closest\?\.\('\[data-open\]'\)/);

  // Behaviour: opening it paints the gallery of designs.
  const dom = new JSDOM('<!doctype html><body></body>', { url: 'https://shytphone.test/', runScripts: 'outside-only', pretendToBeVisual: true });
  activeDoms.add(dom);
  const { window } = dom;
  window.eval(read('web/js/widget-pro.js'));
  assert.ok(window.ShytphoneWidgetPro, 'the screen registers itself');
  window.ShytphoneWidgetPro.open();
  const view = window.document.getElementById('widgetProView');
  assert.ok(view, 'opening it creates the screen');
  assert.equal(view.classList.contains('hidden'), false, 'and shows it');
  assert.equal(view.querySelectorAll('[data-todo-design]').length, 8, 'eight to-do designs');
  assert.equal(view.querySelectorAll('[data-cd-design]').length, 5, 'five countdown designs');
  assert.ok(view.querySelector('#wpApply'), 'with an Apply to Home Screen action');
  assert.ok(view.textContent.includes('Widget Pro'), 'and the screen is branded');
});
