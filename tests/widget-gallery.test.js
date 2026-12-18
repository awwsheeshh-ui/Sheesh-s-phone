process.env.TZ = 'America/New_York';   // DST-sensitive assertions below
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';

const read = f => readFileSync(f, 'utf8');
const GALLERY_FILES = ['registry', 'data', 'render', 'render-connected', 'runtime', 'home', 'ui'].map(f => 'widget-gallery/' + f);
const PREFIX = 'shytphone:user:123:';
const activeDoms = new Set();
test.after(() => { for (const dom of activeDoms) try { dom.window.close(); } catch (_) {} });

function makeApp({ initial = {}, plugins = {} } = {}) {
  const errors = [];
  const virtualConsole = new VirtualConsole(); virtualConsole.on('jsdomError', e => errors.push(e));
  const dom = new JSDOM(read('web/index.html'), { url: 'https://shytphone.test/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole });
  activeDoms.add(dom);
  const { window } = dom;
  for (const [k, v] of Object.entries(initial)) window.localStorage.setItem(k, v);
  window.Telegram = { WebApp: { initDataUnsafe: { user: { id: 123 } }, ready() {}, expand() {}, BackButton: { show() {}, hide() {}, onClick() {} }, showAlert() {}, Serverless: { call: (n, i, cb) => cb(null, { goals: [], tasks: [], revision: 0, data: null, revision0: 0 }) } } };
  window.confirm = () => true; window.alert = () => {}; window.prompt = () => null; window.Capacitor = { Plugins: plugins };
  for (const f of [...GALLERY_FILES, 'launcher', 'app', 'music-pro-core','music-pro-visualizers','music-pro','music-pro-ui', 'goals', 'preferences']) window.eval(read(`web/js/${f}.js`));
  return { dom, window, errors, d: window.document };
}
const stored = (window, key) => JSON.parse(window.localStorage.getItem(PREFIX + key) || 'null');
const dump = window => Object.fromEntries(Array.from({ length: window.localStorage.length }, (_, i) => window.localStorage.key(i)).map(k => [k, window.localStorage.getItem(k)]));

/* -------------------------------------------------------------------------- removal */
test('the old Widgets and Widget Pro apps are gone and exactly one widget app exists', () => {
  for (const f of ['web/js/widget-pro.js', 'web/js/widget-pro-bootstrap.js', 'web/css/widget-pro.css', 'tests/widget-pro.test.js']) assert.equal(existsSync(f), false, f + ' removed');
  const html = read('web/index.html');
  assert.ok(!/data-open="widgets"|data-open="widgetPro"|widgetsView|widgetProView|homeTodoWidget|widget-pro/.test(html), 'no trace of the old apps in index.html');
  assert.equal(html.split('data-open="widgetGallery"').length - 1, 1, 'one Widget Gallery tile');
  assert.match(html, /css\/widget-gallery\.css/);
  for (const f of GALLERY_FILES) assert.ok(html.includes(`/js/${f}.js`), f + ' is loaded');
  assert.ok(html.indexOf('/js/widget-gallery/home.js') < html.indexOf('/js/launcher.js'), 'gallery loads before the launcher restores its layout');
  for (const f of readdirSync('web/js').filter(n => n.endsWith('.js'))) assert.ok(!/ShytphoneWidgetPro|ShytphoneHomeTodo|syncNativeTodoWidget/.test(read('web/js/' + f)), f + ' has no dependency on the retired widget code');
  const css = read('web/css/app.css');
  assert.ok(!/home-todo-widget|\.htw-|#widgetsView|\.widget-catalogue/.test(css), 'old widget CSS removed');
  assert.match(css, /#clockView \.clock-face-wrap/, 'the Clock app styles survived');
});

/* -------------------------------------------------------------------------- registry */
test('every widget type has at least four genuinely different designs', async () => {
  const WG = (await loadPure()).WidgetGallery, { registry, engine } = WG;
  assert.deepEqual(Array.from(registry.TYPE_IDS).sort(), ['analog', 'countdown', 'digital', 'goal', 'habit', 'quote', 'syllabus', 'timeprogress', 'todo']);
  const kinds = registry.TYPE_IDS.reduce((m, t) => (m[registry.TYPES[t].kind] = (m[registry.TYPES[t].kind] || 0) + 1, m), {});
  assert.deepEqual(kinds, { connected: 4, independent: 5 });
  const ids = new Set();
  for (const t of registry.TYPE_IDS) {
    const ds = registry.designsOf(t); assert.ok(ds.length >= 4, `${t} has ${ds.length} designs`);
    assert.equal(new Set(ds.map(d => d.name)).size, ds.length, t + ': names are unique');
    assert.ok(new Set(ds.map(d => d.tag)).size >= 3, t + ': spans several visual styles');
    assert.ok(new Set(ds.map(d => JSON.stringify([d.style.bg, d.style.font, d.style.accent]))).size === ds.length, t + ': designs differ in more than a background colour');
    ds.forEach(d => { assert.ok(!ids.has(d.id)); ids.add(d.id); engine.create(d.id); });
  }
  const find = q => registry.search(q).map(d => d.id);
  assert.ok(find('flip').includes('digital.flip') && find('ring').includes('todo.ring') && find('Editorial').length >= 5);
  assert.deepEqual(registry.search('', { kind: 'connected' }).every(d => registry.TYPES[d.type].kind === 'connected'), true);
});

test('customization engine clamps, preserves content and resets', async () => {
  const { engine, registry } = (await loadPure()).WidgetGallery;
  let cfg = engine.create('countdown.circle');
  cfg = engine.patch(cfg, 'style.radius', 999); assert.equal(cfg.style.radius, 32);
  cfg = engine.patch(cfg, 'style.accent', 'not-a-colour'); assert.equal(cfg.style.accent, registry.getDesign('countdown.circle').style.accent);
  cfg = engine.patch(cfg, 'style.bgOpacity', 40); assert.equal(cfg.style.bgOpacity, 40);
  assert.match(engine.cssVars(cfg), /--gw-bgop:0\.40/);
  cfg = engine.patch(cfg, 'opts.countdowns', [{ id: 'a', title: 'Exam', date: '2031-05-04T09:00' }]);
  cfg = engine.patch(cfg, 'style.accent', '#ff0000');
  const sw = engine.switchDesign(cfg, 'countdown.card');
  assert.equal(sw.opts.countdowns[0].title, 'Exam', 'content survives a design change');
  assert.equal(sw.style.accent, registry.getDesign('countdown.card').style.accent, 'styling follows the new design');
  const rs = engine.reset(cfg); assert.equal(rs.opts.countdowns[0].title, 'Exam'); assert.equal(rs.style.accent, registry.getDesign('countdown.circle').style.accent);
  assert.equal(engine.normalize({ designId: 'nope' }).designId, 'todo.clean', 'unknown designs never crash');
  assert.equal(engine.patch(engine.create('analog.classic'), 'size', 'large').size, 'large');
  assert.equal(engine.create('todo.ring').size, 'medium'); assert.equal(engine.patch(engine.create('todo.ring'), 'size', 'small').size, 'medium', 'unsupported sizes fall back');
});

/* -------------------------------------------------------------------------- time maths */
test('time progress uses the local calendar, including a 23-hour DST day', async () => {
  const { time } = (await loadPure()).WidgetGallery;
  const now = new Date(2025, 2, 9, 12, 0, 0);               // spring-forward day in America/New_York
  const p = time.timeProgress(now, 'monday');
  assert.ok(Math.abs(p.day.pct - 11 / 23 * 100) < 1e-6, 'day = 11h of 23h, got ' + p.day.pct);
  assert.ok(Math.abs(p.week.pct - 155 / 167 * 100) < 1e-6, 'week (Monday start) = 155h of 167h, got ' + p.week.pct);
  assert.ok(Math.abs(time.timeProgress(now, 'sunday').week.pct - 11 / 167 * 100) < 1e-6 || time.timeProgress(now, 'sunday').week.pct < 8, 'Sunday-start week has just begun');
  assert.ok(Math.abs(p.month.pct - (now - new Date(2025, 2, 1)) / (new Date(2025, 3, 1) - new Date(2025, 2, 1)) * 100) < 1e-9);
  const leap = time.timeProgress(new Date(2024, 1, 29, 12, 0, 0), 'monday');
  assert.ok(Math.abs(leap.month.pct - 28.5 / 29 * 100) < 1e-6, 'February 2024 has 29 days');
  assert.ok(Math.abs(time.timeProgress(new Date(2025, 11, 31, 23, 59, 0)).year.pct - 100) < 0.01);
  assert.equal(time.timeProgress(new Date(2025, 0, 1, 0, 0, 0)).year.pct, 0);
});

test('countdown counts calendar days across DST and reports the day itself', async () => {
  const { time } = (await loadPure()).WidgetGallery;
  assert.equal(time.countdown('2025-03-10T09:00', new Date(2025, 2, 8, 23, 30)).days, 2, 'DST does not eat a day');
  assert.equal(time.countdown('2025-03-10', new Date(2025, 2, 10, 20, 0)).today, true);
  const past = time.countdown('2025-03-01', new Date(2025, 2, 10)); assert.equal(past.past, true); assert.equal(past.days, 9);
  assert.equal(time.countdown('garbage', new Date()).valid, false);
  assert.equal(time.formatDate(new Date(2031, 2, 14), 'EEEE, d MMMM yyyy [on] dd/MM'), 'Friday, 14 March 2031 on 14/03');
});

test('quote rotation is deterministic and honours favourites', async () => {
  const { time } = (await loadPure()).WidgetGallery;
  const qs = [1, 2, 3, 4].map(i => ({ id: 'q' + i, text: 't' + i, fav: i === 3 }));
  const at = new Date(2025, 5, 1, 10, 5, 0);
  const a = time.pickQuote(qs, { rotate: '60', order: 'shuffle' }, at, 'seed'), b = time.pickQuote(qs, { rotate: '60', order: 'shuffle' }, new Date(2025, 5, 1, 10, 55, 0), 'seed');
  assert.equal(a.id, b.id, 'same hour, same quote');
  assert.equal(time.pickQuote(qs, { rotate: '60', favOnly: true }, at, 'x').id, 'q3');
  assert.equal(time.pickQuote(qs, { rotate: '0', order: 'sequential' }, at, 'x').id, 'q1');
  assert.notEqual(time.pickQuote(qs, { rotate: '1', order: 'sequential' }, at, 'x').id, time.pickQuote(qs, { rotate: '1', order: 'sequential' }, new Date(at.getTime() + 60000), 'x').id);
});

/* -------------------------------------------------------------------------- rendering */
test('every design renders in every supported size, each with its own structure', () => {
  const { window } = makeApp(); const WG = window.WidgetGallery; const seen = new Map();
  for (const d of WG.registry.DESIGNS) {
    for (const size of d.sizes) {
      const cfg = WG.engine.create(d.id, { size });
      const html = WG.render.html(cfg, { preview: true, id: 'test' });
      assert.ok(html.includes('data-design="' + d.id + '"'), d.id);
      assert.ok(!/Widget error|Design unavailable/.test(html), `${d.id}/${size}: ${html.match(/Widget error[^<]*/)}`);
      assert.ok(html.length > 400, d.id + ' draws content');
      if (size === d.defaultSize) {
        const shape = html.replace(/style="[^"]*"/g, '').replace(/>[^<]+</g, '><').replace(/\d+(\.\d+)?/g, '#');
        for (const [other, s] of seen) if (registry(other) === d.type) assert.notEqual(s, shape, `${d.id} is structurally the same as ${other}`);
        seen.set(d.id, shape);
      }
    }
  }
  function registry(id) { return WG.registry.getDesign(id).type; }
  // customisation reaches the output
  const cfg = WG.engine.patch(WG.engine.patch(WG.engine.create('quote.poster'), 'style.accent', '#12ab34'), 'style.bgOpacity', 25);
  const html = WG.render.html(cfg, { preview: true });
  assert.match(html, /--gw-accent:#12ab34/); assert.match(html, /--gw-bgop:0\.25/);
});

/* -------------------------------------------------------------------------- app integration */
const todoKey = PREFIX + 'shytphone-todos-v1';
const sampleTodos = [{ id: 't1', title: 'Revise optics', completed: false, listId: 'personal', subtasks: [], created: 1, updated: 1 }, { id: 't2', title: 'Chemistry PYQ', completed: false, listId: 'personal', subtasks: [], created: 2, updated: 2, priority: 'high' }];

test('Widget Gallery is registered, opens, and browsing lists every design', () => {
  const { window, d, errors } = makeApp();
  d.querySelector('[data-open="widgetGallery"]').click();
  const view = d.getElementById('widgetGalleryView'); assert.equal(view.classList.contains('hidden'), false);
  assert.ok(view.querySelectorAll('[data-open-design]').length >= 36, 'discover shows every design');
  assert.equal(view.querySelectorAll('.wgx-tabs-top [data-tab]').length, 4);
  assert.equal(view.querySelectorAll('.wgx-chips [data-cat]').length, 10, 'All + nine categories');
  view.querySelector('.wgx-chips [data-cat="countdown"]').click();
  assert.equal(view.querySelectorAll('[data-open-design]').length, window.WidgetGallery.registry.designsOf('countdown').length);
  const input = view.querySelector('[data-search]'); input.value = 'flip'; input.dispatchEvent(new window.Event('input', { bubbles: true }));
  window.WidgetGallery.ui._state.query = 'flip';
  assert.equal(window.WidgetGallery.registry.search('flip')[0].id, 'digital.flip');
  assert.equal(errors.length, 0, errors.map(e => e.message).join('; '));
  window.close();
});

test('customise → save → add to home: instances keep their own settings and survive a restart', async () => {
  const { window, d, errors } = makeApp({ initial: { [todoKey]: JSON.stringify(sampleTodos) } });
  const WG = window.WidgetGallery;
  d.querySelector('[data-open="widgetGallery"]').click();
  const view = d.getElementById('widgetGalleryView');
  view.querySelector('[data-open-design="todo.cards"]').click();
  assert.ok(view.querySelector('.wgx-studio'), 'studio opens');
  assert.match(view.querySelector('[data-live]').innerHTML, /Revise optics/, 'live preview shows the real tasks');
  // live customisation: colour + slider + toggle update the preview immediately
  const radius = view.querySelector('[data-path="style.radius"]'); radius.value = '5'; radius.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.match(view.querySelector('[data-live]').innerHTML, /--gw-r:calc\(1cqmin \* 5\)/);
  view.querySelector('[data-stab="colours"]').click();
  const accent = view.querySelector('[data-path="style.accent"]'); accent.value = '#00aa55'; accent.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.match(view.querySelector('[data-live]').innerHTML, /--gw-accent:#00aa55/);
  view.querySelector('.wgx-sizes [data-size="large"]').click();
  assert.equal(view.querySelector('.wgx-live').dataset.size, 'large');
  assert.equal(WG.ui._state.studio.cfg.size, 'large');
  // reset asks for confirmation (unsaved changes), then returns to defaults
  view.querySelector('[data-act="reset"]').click();
  assert.ok(view.querySelector('.wgx-sheet'), 'reset asks before discarding unsaved changes');
  view.querySelector('.wgx-sheet [data-v="1"]').click(); await new Promise(r => setTimeout(r, 0));
  assert.match(view.querySelector('[data-live]').innerHTML, new RegExp('--gw-accent:' + WG.registry.getDesign('todo.cards').style.accent));
  const accent2 = view.querySelector('[data-path="style.accent"]'); accent2.value = '#00aa55'; accent2.dispatchEvent(new window.Event('input', { bubbles: true }));
  // install the same design twice with different settings
  const base = WG.engine.clone(WG.ui._state.studio.cfg);
  const a = WG.home.install(base, 0);
  const b = WG.home.install(WG.engine.patch(base, 'style.accent', '#aa0055'), 0);
  assert.notEqual(a.id, b.id);
  const els = [...d.querySelectorAll('.app-grid > .home-gw-widget')]; assert.equal(els.length, 2, 'two instances on the home grid');
  assert.match(els[0].innerHTML, /#00aa55/); assert.match(els[1].innerHTML, /#aa0055/);
  const layout = stored(window, 'shytphone-launcher-layout-v3').flat();
  assert.ok(layout.includes('gw:' + a.id) && layout.includes('gw:' + b.id), 'launcher layout stores both widgets');
  // save design + favourite + duplicate + reopen
  const saved = WG.store.designs.save(base, 'My cards'); WG.store.designs.toggleFav(saved.id); const dup = WG.store.designs.duplicate(saved.id);
  assert.equal(WG.store.designs.list().length, 2); assert.equal(WG.store.designs.get(saved.id).cfg.style.accent, '#00aa55'); assert.equal(dup.name, 'My cards copy');
  WG.store.prefs.toggleFav('todo.cards'); assert.deepEqual(Array.from(WG.store.prefs.favs()), ['todo.cards']);
  // long-press menu: size change persists
  WG.home.menu(els[0]); d.querySelector('.gw-menu [data-size="small"]').click();
  assert.equal(WG.store.instances.get(a.id).cfg.size, 'small'); assert.equal(els[0].dataset.widgetSize, 'small'); assert.equal(els[0].style.gridColumn, 'span 2');
  assert.equal(errors.length, 0, errors.map(e => e.message).join('; '));

  // "restart": a fresh app on the same storage restores widgets, configuration and page
  const next = makeApp({ initial: dump(window) });
  const restored = [...next.d.querySelectorAll('.app-grid > .home-gw-widget')];
  assert.equal(restored.length, 2); assert.deepEqual(restored.map(e => e.dataset.launcherId).sort(), ['gw:' + a.id, 'gw:' + b.id].sort());
  assert.match(next.d.querySelector('[data-gw-id="' + b.id + '"], .home-gw-widget[data-gw-id="' + b.id + '"]').innerHTML, /#aa0055/);
  assert.equal(next.window.WidgetGallery.store.designs.list().length, 2);
  assert.equal(next.errors.length, 0, next.errors.map(e => e.message).join('; '));
  window.close(); next.window.close();
});

test('app-connected widgets read, change and never own the source data', () => {
  const lyf = { habits: [{ id: 'h1', title: 'Read', trackType: 'boolean', schedule: { repeat: 'daily' }, entries: [] }, { id: 'h2', title: 'Run', trackType: 'boolean', schedule: { repeat: 'daily' }, entries: [] }], goals: [], plan: [], journal: [], events: [], vision: '' };
  const goals = [{ id: 'g1', title: 'Finish biology', progress: 40, milestones: [{ id: 'm1', title: 'Cells', done: true }, { id: 'm2', title: 'Genetics', done: false }], achievements: [{ id: 'a1', title: 'Cells done' }], done: false }];
  const records = { schemaVersion: 3, trackers: [], syllabi: [{ id: 's1', mode: 'subjects', subjects: [{ id: 'b', name: 'Biology', chapters: [{ id: 'c1', name: 'Cell', subtasks: [{ id: 'k', name: 'PYQ', done: true }] }, { id: 'c2', name: 'Genes', subtasks: [{ id: 'k2', name: 'PYQ', done: false }] }] }, { id: 'p', name: 'Physics', chapters: [{ id: 'c3', name: 'Optics', subtasks: [{ id: 'k3', name: 'PYQ', done: true }] }] }] }], revisionItems: [], marksTests: [] };
  const { window, d, errors } = makeApp({ initial: { [todoKey]: JSON.stringify(sampleTodos), [PREFIX + 'shytphone-shyt-lyf-v1']: JSON.stringify(lyf), [PREFIX + 'shytphone-goals-v1']: JSON.stringify(goals), [PREFIX + 'progress-records-v1']: JSON.stringify(records) } });
  const WG = window.WidgetGallery, mk = id => WG.home.install(WG.engine.create(id), 0);
  const todo = mk('todo.checklist'), habit = mk('habit.streak'), goal = mk('goal.bars'), syl = mk('syllabus.bars');
  const html = id => d.querySelector(`[data-gw-id="${id}"]`).innerHTML;
  assert.match(html(todo.id), /Revise optics/); assert.match(html(habit.id), /Read/); assert.match(html(goal.id), /Finish biology/); assert.match(html(goal.id), /40%/);
  assert.match(html(syl.id), /Biology/); assert.match(html(syl.id), /50%/, 'biology: 1 of 2 chapters');
  // complete a task from the widget → the To-Do app's data changes
  d.querySelector(`[data-gw-id="${todo.id}"] [data-gw="todo-toggle"][data-id="t1"]`).click();
  assert.equal(JSON.parse(window.localStorage.getItem(todoKey)).find(t => t.id === 't1').completed, true);
  // add a task from the widget
  assert.equal(WG.data.act('todo', 'add', 'Added from widget', {}), true);
  assert.ok(JSON.parse(window.localStorage.getItem(todoKey)).some(t => t.title === 'Added from widget'));
  // mark a habit from the widget → Shyt Lyf data changes
  d.querySelector(`[data-gw-id="${habit.id}"] [data-gw="habit-toggle"][data-id="h1"]`).click();
  const today = new Date().toLocaleDateString('en-CA');
  assert.ok(JSON.parse(window.localStorage.getItem(PREFIX + 'shytphone-shyt-lyf-v1')).habits[0].entries.some(e => e.date === today && e.done));
  assert.equal(WG.data.adapters.habit.read({}).done, 1);
  // removing every widget deletes none of the source data
  [todo, habit, goal, syl].forEach(i => WG.store.instances.remove(i.id));
  assert.equal(d.querySelectorAll('.home-gw-widget').length, 0);
  assert.equal(JSON.parse(window.localStorage.getItem(todoKey)).length, 3, 'tasks untouched');
  assert.equal(JSON.parse(window.localStorage.getItem(PREFIX + 'shytphone-goals-v1')).length, 1);
  assert.equal(JSON.parse(window.localStorage.getItem(PREFIX + 'progress-records-v1')).syllabi.length, 1);
  assert.equal(errors.length, 0, errors.map(e => e.message).join('; '));
  window.close();
});

test('widgets from the retired apps are migrated onto the home screen', () => {
  const layout = [['app:todo', 'widget-todo', 'widget-countdown', 'widget-clock']];
  const { window, d } = makeApp({ initial: {
    [PREFIX + 'shytphone-launcher-layout-v3']: JSON.stringify(layout),
    [PREFIX + 'shytphone-widget-todo-v2']: JSON.stringify({ bg: '#112233', alpha: .5, size: 'small', radius: 12, layout: 'checklist' }),
    [PREFIX + 'shytphone-countdown-v1']: JSON.stringify({ title: 'NEET', date: '2031-05-04T09:00', style: 'ring', size: 'large' }),
    [PREFIX + 'shytphone-clock-widget-v1']: JSON.stringify({ type: 'analog', size: 'small' })
  } });
  const list = window.WidgetGallery.store.instances.list('home'); assert.equal(list.length, 3);
  const by = t => list.find(i => i.cfg.type === t);
  assert.equal(by('todo').cfg.designId, 'todo.checklist'); assert.equal(by('todo').cfg.style.accent, '#112233'); assert.equal(by('todo').cfg.style.bgOpacity, 50);
  assert.equal(by('countdown').cfg.designId, 'countdown.circle'); assert.equal(by('countdown').cfg.opts.countdowns[0].title, 'NEET');
  assert.equal(by('analog').cfg.designId, 'analog.classic');
  const saved = stored(window, 'shytphone-launcher-layout-v3').flat();
  assert.ok(!saved.some(id => /^widget-(todo|countdown|clock)$/.test(id)), 'legacy ids replaced'); assert.equal(saved.filter(id => id.startsWith('gw:')).length, 3);
  assert.equal(d.querySelectorAll('.app-grid > .home-gw-widget').length, 3);
  const again = makeApp({ initial: dump(window) }); assert.equal(again.window.WidgetGallery.store.instances.list('home').length, 3, 'migration runs once');
  window.close(); again.window.close();
});

/* -------------------------------------------------------------------------- Android */
test('native Android widget integration is declared, registered and backed up', () => {
  const dir = 'android/app/src/main/java/com/awwsheeshh/sheeshsphone/';
  const manifest = read('android/app/src/main/AndroidManifest.xml');
  for (const cls of ['GalleryWidgetSmall', 'GalleryWidgetMedium', 'GalleryWidgetLarge']) {
    assert.match(manifest, new RegExp(`android:name="\\.${cls}"[\\s\\S]{0,900}APPWIDGET_UPDATE[\\s\\S]{0,900}BOOT_COMPLETED`), cls + ' receives updates and boot');
    assert.ok(read(dir + 'GalleryWidgetProvider.kt').includes(`class ${cls} : GalleryWidgetProvider()`));
  }
  assert.match(manifest, /GalleryWidgetConfigActivity"[\s\S]{0,300}APPWIDGET_CONFIGURE/);
  assert.match(read('android/app/src/main/res/xml/gw_widget_medium_info.xml'), /resizeMode="horizontal\|vertical"[\s\S]*widgetCategory="home_screen"/);
  const provider = read(dir + 'GalleryWidgetProvider.kt');
  assert.match(provider, /class GalleryWidgetSmall[\s\S]*onDeleted|abstract class GalleryWidgetProvider : AppWidgetProvider\(\)/);
  for (const hook of ['onAppWidgetOptionsChanged', 'onDeleted', 'onRestored', 'ACTION_BOOT_COMPLETED', 'ACTION_TIMEZONE_CHANGED', 'scheduleTick', 'ACTION_TOGGLE']) assert.ok(provider.includes(hook), hook);
  const plugin = read(dir + 'SheeshWidgetPlugin.kt');
  for (const m of ['syncInstances', 'pinWidget', 'getBindings', 'drainActions', 'requestPinAppWidget']) assert.ok(plugin.includes(m), m);
  assert.match(read(dir + 'MainActivity.kt'), /sheeshWidgetRoute/);
  const renderer = read(dir + 'GalleryWidgetRenderer.kt');
  for (const type of ['todo', 'habit', 'goal', 'syllabus', 'countdown', 'analog', 'digital', 'quote', 'timeprogress']) assert.ok(renderer.includes(`"${type}" ->`), 'native renderer handles ' + type);
  assert.ok(!existsSync(dir + 'TodoWidgetProvider.kt') && !existsSync(dir + 'CountdownWidgetProvider.kt'), 'classic providers are now thin shims inside GalleryWidgetProvider.kt');
  // the web payload carries everything the native side reads
  assert.match(read('web/js/widget-gallery/runtime.js'), /syncInstances/);
  // AGENTS.md rule: new persistent data must be part of the backup
  assert.match(read(dir + 'backup/BackupModulesBuiltin.kt'), /"shytphone-widget-gallery"/);
  assert.match(read('docs/BACKUP_ARCHITECTURE.md'), /widget-gallery/i);
  for (const key of ['instances', 'designs', 'prefs']) for (const f of ['web/js/preferences.js', 'tgcloud/lib/preferences.js']) assert.ok(read(f).includes(`shytphone-widget-gallery-${key}-v1`), `${f} syncs ${key}`);
});

test('the Android bridge pushes instance snapshots with their data and pins a bound widget', async () => {
  const calls = [];
  const plugin = { syncInstances: async a => { calls.push(['sync', JSON.parse(a.payload)]); return {}; }, pinWidget: async a => { calls.push(['pin', a]); return { requested: true, supported: true }; }, getBindings: async () => ({ bindings: { 41: 'x' } }), drainActions: async () => ({ actions: [{ type: 'todo.toggle', id: 't2', completed: true }] }) };
  const { window, errors } = makeApp({ initial: { [todoKey]: JSON.stringify(sampleTodos) }, plugins: { SheeshWidgets: plugin } });
  window.Capacitor.isNativePlatform = () => true;
  const WG = window.WidgetGallery;
  assert.equal(WG.android.available(), true);
  const inst = WG.store.instances.add('android', WG.engine.create('todo.cards', { size: 'small' }));
  return WG.android.pin(inst.id).then(async res => {
    assert.equal(res.ok, true);
    const sync = calls.find(c => c[0] === 'sync')[1].instances[0];
    assert.equal(sync.id, inst.id); assert.equal(sync.designId, 'todo.cards'); assert.equal(sync.size, 'small'); assert.equal(sync.data.tasks.length, 2, 'connected data travels with the instance');
    assert.deepEqual(JSON.parse(JSON.stringify(calls.find(c => c[0] === 'pin')[1])), { instanceId: inst.id, size: 'small' });
    assert.equal(await WG.android.drain(), 1, 'a tap on the Android widget completes the real task');
    assert.equal(JSON.parse(window.localStorage.getItem(todoKey)).find(t => t.id === 't2').completed, true);
    assert.equal(errors.length, 0, errors.map(e => e.message).join('; '));
    window.close();
  });
});

/* -------------------------------------------------------------------------- helpers */
async function loadPure() {
  const vm = await import('node:vm');
  const ctx = vm.createContext({ console, Date, Math, JSON });
  for (const f of ['registry', 'data']) vm.runInContext(read(`web/js/widget-gallery/${f}.js`), ctx, { filename: f });
  return ctx;
}

test('To-Do widget action controls default to compact adjustable sizes and migrate old defaults',async()=>{
 const {registry,engine}= (await loadPure()).WidgetGallery;
 const fresh=engine.create('todo.clean');
 assert.equal(fresh.opts.actionButtonSize,6.4);
 const old={...fresh,v:2,opts:{...fresh.opts,actionButtonSize:10.4}};
 assert.equal(engine.normalize(old).opts.actionButtonSize,6.4);
 const custom={...old,opts:{...old.opts,actionButtonSize:8.4}};
 assert.equal(engine.normalize(custom).opts.actionButtonSize,8.4,'a user-selected icon size is preserved');
 const control=registry.optsFor('todo.clean').find(x=>x.k==='actionButtonSize');
 assert.equal(control.t,'range');assert.equal(control.min,4.5);assert.equal(control.max,10.4);
});
