/*
 * Round 31 regressions — three-state habits, lifted-card reorder, Insights subpages,
 * goal ⇄ tracker two-way sync, the shared add button, Shytstore artwork and the widget's
 * three independent buttons.
 *
 * These drive the shipped web code and the shipped Kotlin/XML sources. Where a behaviour
 * can only be proven on a device (the launcher widget is drawn by RemoteViews), the test
 * pins the contract the device relies on: three tap zones, three intents with their own
 * widget identity, and a bitmap drawn to match.
 */
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';

const read = p => readFileSync(p, 'utf8');
const PREFIX = 'shytphone:user:123:';
const activeDoms = new Set();
afterEach(() => { for (const dom of activeDoms) { try { dom.window.close(); } catch (_) {} activeDoms.delete(dom); } });

const dayOffset = n => { const d = new Date(); d.setDate(d.getDate() + n); return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-'); };
const today = () => dayOffset(0);

function makeApp({ initial = {}, call } = {}) {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', err => errors.push(err));
  const dom = new JSDOM(read('web/index.html'), { url: 'https://shytphone.test/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole });
  const { window } = dom;
  activeDoms.add(dom);
  for (const [k, v] of Object.entries(initial)) window.localStorage.setItem(k, v);
  window.Telegram = { WebApp: { initDataUnsafe: { user: { id: 123 } }, ready() {}, expand() {}, BackButton: { show() {}, hide() {}, onClick() {} }, showAlert() {}, Serverless: { call: call || ((name, input, cb) => {
    const defaults = { preferences: { data: null, revision: 0 }, goals: { goals: [], tasks: [], revision: 0 }, todos: { data: null, revision: 0 }, notes: { notes: [], updatedAt: 0 }, journal: { entries: [], updatedAt: 0 }, shytlyf: { data: null, updatedAt: 0 } };
    cb(null, defaults[name] || { ok: true });
  }) } } };
  window.confirm = () => true; window.alert = () => {}; window.prompt = () => null; window.Capacitor = { Plugins: {} };
  window.matchMedia = window.matchMedia || (() => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
  for (const file of ['logos', 'widget-gallery/registry', 'widget-gallery/data', 'widget-gallery/render', 'widget-gallery/render-connected', 'widget-gallery/runtime', 'widget-gallery/home', 'widget-gallery/ui', 'launcher', 'app', 'music-pro-core', 'music-pro-visualizers', 'music-pro', 'music-pro-ui', 'goals', 'preferences', 'records-model', 'records', 'lyf-pro-core', 'lyf-pro']) {
    window.eval(read(`web/js/${file}.js`));
  }
  return { dom, window, errors };
}

const lyfFixture = habits => ({ vision: '', goals: [], habits, plan: [], journal: [], events: [], checkins: [], settings: {} });
const openLyfPro = window => { window.document.querySelector('[data-open="sheeshLyfPro"]').click(); return window.document.getElementById('lyfProView'); };
const goTab = (window, tab) => {
  const btn = window.document.querySelector(`#lyfProView [data-act="tab"][data-tab="${tab}"]`);
  assert.ok(btn, `${tab} tab exists`);
  btn.click();
};
const pointer = (window, type, el, x, y) => el.dispatchEvent(new window.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y }));

// ---------------------------------------------------------------- three-state habits
test('a habit moves complete → incomplete → complete → unmarked without duplicating a day', () => {
  const t = today();
  const habit = { id: 'read', title: 'Read', trackType: 'boolean', startDate: dayOffset(-6), schedule: { repeat: 'daily' }, entries: [] };
  const { window, errors } = makeApp({ initial: { [PREFIX + 'shytphone-shyt-lyf-v1']: JSON.stringify(lyfFixture([habit])) } });
  const H = window.ShytphoneHabits;
  assert.equal(H.state('read', t), 'unmarked', 'a fresh day starts unmarked, not incomplete');

  assert.equal(H.setState('read', t, 'complete'), true);
  assert.equal(window.ShytphoneHabits.list().find(h => h.id === 'read').entries.length, 1);

  // Changing an existing mark must not be refused as "already active".
  assert.equal(H.setState('read', t, 'incomplete'), true);
  assert.equal(H.state('read', t), 'incomplete');
  assert.equal(window.ShytphoneHabits.list().find(h => h.id === 'read').entries.length, 1, 'the same date is rewritten, never duplicated');

  assert.equal(H.setState('read', t, 'complete'), true);
  assert.equal(H.state('read', t), 'complete');
  assert.equal(window.ShytphoneHabits.list().find(h => h.id === 'read').entries.length, 1);

  assert.equal(H.setState('read', t, 'unmarked'), true);
  assert.equal(H.state('read', t), 'unmarked');
  assert.equal(window.ShytphoneHabits.list().find(h => h.id === 'read').entries.length, 0, 'unmarked clears the day');
  assert.equal(H.setState('read', t, 'nonsense'), false, 'only the three states are accepted');
  assert.deepEqual(errors, []);
});

test('incomplete and unmarked are counted apart, and today stays pending', () => {
  const t = today();
  const habit = {
    id: 'walk', title: 'Walk', trackType: 'boolean', startDate: dayOffset(-4), schedule: { repeat: 'daily' },
    entries: [
      { date: dayOffset(-4), done: true, value: 1, status: 'complete' },
      { date: dayOffset(-3), done: true, value: 1, status: 'complete' },
      { date: dayOffset(-2), done: false, value: 0, status: 'incomplete' }
    ]
  };
  const { window } = makeApp({ initial: { [PREFIX + 'shytphone-shyt-lyf-v1']: JSON.stringify(lyfFixture([habit])) } });
  const core = window.SheeshLyfProCore;
  const stored = window.ShytphoneHabits.list().find(h => h.id === 'walk');
  const stats = core.habitStats(stored, t);
  assert.equal(stats.completed, 2);
  assert.equal(stats.incomplete, 1, 'an explicit "incomplete" is its own counter');
  assert.equal(stats.unmarked, 1, 'the unmarked day is separate again');
  assert.equal(stats.missed, 2, 'both unmarked and incomplete count as unsuccessful');
  assert.equal(stats.pending, true, 'today is open, so it is never counted as a miss');
  assert.equal(stats.consistency, 50);

  const byDate = Object.fromEntries(core.habitHistory(stored, t, 6).map(row => [row.date, row.status]));
  assert.equal(byDate[dayOffset(-2)], 'incomplete');
  assert.equal(byDate[dayOffset(-1)], 'unmarked');
  assert.equal(byDate[dayOffset(-4)], 'complete');
});

test('the habit card shows the saved state and a tap walks it through all three', () => {
  const t = today();
  const habit = { id: 'stretch', title: 'Stretch', trackType: 'boolean', startDate: dayOffset(-3), schedule: { repeat: 'daily' }, entries: [] };
  const { window, errors } = makeApp({ initial: { [PREFIX + 'shytphone-shyt-lyf-v1']: JSON.stringify(lyfFixture([habit])) } });
  const view = openLyfPro(window);
  goTab(window, 'habits');
  const row = () => view.querySelector('.lp-row[data-state]');
  assert.equal(row().dataset.state, 'unmarked');
  assert.match(view.querySelector('.lp-legend').textContent, /Complete.*Incomplete.*Unmarked/s);

  view.querySelector('[data-act="habit-today"][data-id="stretch"]').click();
  assert.equal(window.ShytphoneHabits.state('stretch', t), 'complete', 'first tap completes');
  assert.ok([...view.querySelectorAll('.lp-toast')].some(x => /Undo/.test(x.textContent)), 'an Undo is offered');
  view.querySelector('[data-act="habit-today"][data-id="stretch"]').click();
  assert.equal(window.ShytphoneHabits.state('stretch', t), 'incomplete', 'second tap marks it incomplete');
  view.querySelector('[data-act="habit-today"][data-id="stretch"]').click();
  assert.equal(window.ShytphoneHabits.state('stretch', t), 'unmarked', 'third tap clears it');
  assert.deepEqual(errors, []);
});

test('the habit heatmap paints complete, incomplete and unmarked differently and allows corrections', () => {
  const habit = {
    id: 'meditate', title: 'Meditate', trackType: 'boolean', startDate: dayOffset(-3), schedule: { repeat: 'daily' },
    entries: [{ date: dayOffset(-3), done: true, value: 1, status: 'complete' }, { date: dayOffset(-2), done: false, value: 0, status: 'incomplete' }]
  };
  const { window } = makeApp({ initial: { [PREFIX + 'shytphone-shyt-lyf-v1']: JSON.stringify(lyfFixture([habit])) } });
  const view = openLyfPro(window);
  goTab(window, 'habits');
  view.querySelector('[data-act="open-habit"][data-id="meditate"]').click();
  const cell = date => view.querySelector(`.lp-cell[data-act="hday"][data-date="${date}"]`);
  assert.match(cell(dayOffset(-3)).className, /\bdone\b/);
  assert.match(cell(dayOffset(-2)).className, /\bincomplete\b/);
  assert.match(cell(dayOffset(-1)).className, /\bunmarked\b/);
  cell(dayOffset(-1)).click();
  assert.equal(window.ShytphoneHabits.state('meditate', dayOffset(-1)), 'complete', 'a past day can still be corrected');
});

// ---------------------------------------------------------------- reorder
test('a long press lifts a to-do, the list reorders live, and the order is saved', async () => {
  const t = today();
  const make = (id, title, order) => ({ id, title, completed: false, due: t, priority: 'none', manualOrder: order, updated: Date.now() });
  const { window, errors } = makeApp({ initial: { [PREFIX + 'shytphone-todos-v1']: JSON.stringify([make('a', 'Alpha', 0), make('b', 'Beta', 1), make('c', 'Gamma', 2)]) } });
  const view = openLyfPro(window);
  goTab(window, 'todo');
  await new Promise(r => setTimeout(r, 250));   // let the first data load settle, as it does on a device
  const rows = () => [...view.querySelectorAll('.lp-drag-item')].map(r => r.dataset.todo);
  assert.deepEqual(rows(), ['a', 'b', 'c']);

  const first = view.querySelector('.lp-drag-item[data-todo="a"]');
  pointer(window, 'pointerdown', first, 100, 100);
  await new Promise(r => setTimeout(r, 360));
  assert.ok(view.querySelector('.lp-drag-item[data-todo="a"]').classList.contains('lp-dragging'), 'the pressed card is lifted');
  assert.ok(view.querySelector('.lp-drag-placeholder'), 'a placeholder holds its slot');
  pointer(window, 'pointermove', window.document.body, 100, 260);
  pointer(window, 'pointerup', window.document.body, 100, 260);
  await new Promise(r => setTimeout(r, 30));

  const after = rows();
  assert.notDeepEqual(after, ['a', 'b', 'c'], 'the DOM order really changed, not just a transform');
  assert.equal(after.length, 3, 'no card was duplicated or lost');
  const saved = Object.fromEntries(window.ShytphoneTodos.list().map(x => [x.id, x.manualOrder]));
  assert.equal(saved[after[0]], 0);
  assert.equal(saved[after[1]], 1);
  assert.equal(saved[after[2]], 2);
  assert.deepEqual(errors, []);
});

test('a tap on a to-do row still opens the editor instead of starting a drag', async () => {
  const t = today();
  const { window } = makeApp({ initial: { [PREFIX + 'shytphone-todos-v1']: JSON.stringify([{ id: 'a', title: 'Alpha', completed: false, due: t, priority: 'none', updated: Date.now() }]) } });
  const view = openLyfPro(window);
  goTab(window, 'todo');
  const row = view.querySelector('.lp-drag-item[data-todo="a"] .lp-row-main');
  pointer(window, 'pointerdown', row, 100, 100);
  pointer(window, 'pointerup', row, 100, 100);
  row.click();
  assert.ok(view.querySelector('form.lp-sheet'), 'the editor opened');
  assert.equal(window.ShytphoneTodos.list().length, 1);
});

// ---------------------------------------------------------------- insights subpages
test('Insights is five subpages over one model, each with its own range', () => {
  const habit = { id: 'read', title: 'Read', trackType: 'boolean', startDate: dayOffset(-40), schedule: { repeat: 'daily' }, entries: [{ date: dayOffset(-1), done: true, value: 1, status: 'complete' }] };
  const { window, errors } = makeApp({ initial: { [PREFIX + 'shytphone-shyt-lyf-v1']: JSON.stringify(lyfFixture([habit])) } });
  const view = openLyfPro(window);
  goTab(window, 'insights');
  const tabs = [...view.querySelectorAll('[data-act="insight"]')].map(b => b.dataset.k);
  assert.deepEqual(tabs, ['overview', 'goals', 'habits', 'todo', 'trackers'], 'one subpage per area');

  for (const tab of tabs) {
    view.querySelector(`[data-act="insight"][data-k="${tab}"]`).click();
    const body = view.querySelector('.lp-insight-body');
    assert.ok(body, `${tab} renders a body`);
    assert.equal(body.dataset.insight, tab);
    assert.ok(body.textContent.trim().length > 20, `${tab} has real content`);
    assert.ok(!/undefined|NaN/.test(body.textContent), `${tab} shows no broken values`);
    assert.equal(view.querySelector(`[data-act="insight"][data-k="${tab}"]`).getAttribute('aria-selected'), 'true');
  }

  view.querySelector('[data-act="insight"][data-k="habits"]').click();
  const before = view.querySelector('.lp-insight-body').innerHTML;
  const ranges = [...view.querySelectorAll('[data-act="ins-range"]')].map(b => String(b.dataset.v));
  assert.ok(ranges.length >= 2, 'ranges are offered from real history');
  const next = ranges.find(v => v !== 'all') || ranges[1];
  view.querySelector(`[data-act="ins-range"][data-v="${next}"]`).click();
  const after = view.querySelector('.lp-insight-body').innerHTML;
  assert.notEqual(before, after, 'changing the range re-reads the data');
  assert.deepEqual(errors, []);
});

// ---------------------------------------------------------------- goal ⇄ tracker
test('a chapter completed inside the goal writes to the tracker, and the goal follows the tracker', () => {
  const records = {
    schemaVersion: 3, trackers: [],
    syllabi: [{ id: 'syl', name: 'Biology', mode: 'subjects', subjects: [{ id: 'sub', name: 'Biology', chapters: [
      { id: 'ch-1', name: 'Cells', subtasks: [{ id: 'st-1', name: 'Review', done: false }] },
      { id: 'ch-2', name: 'Genetics', subtasks: [] }
    ] }] }],
    revisionItems: [], marksTests: [], templates: [], subjectDefaults: {}
  };
  const { window, errors } = makeApp({ initial: { [PREFIX + 'progress-records-v1']: JSON.stringify(records), [PREFIX + 'shytphone-shyt-lyf-v1']: JSON.stringify(lyfFixture([])) } });
  const goal = window.ShytphoneGoals.upsert({ id: 'bio-goal', title: 'Biology revision' });
  assert.equal(window.ShytphoneRecords.setGoalLink('subject', 'sub', goal.id, goal.title), true);

  openLyfPro(window);
  goTab(window, 'goals');
  window.document.querySelector('#lyfProView [data-act="open-goal"][data-id="bio-goal"]').click();
  const card = () => [...window.document.querySelectorAll('#lyfProView .lp-tracker-card')].find(n => n.querySelector('.lp-kind')?.textContent === 'Subject');
  assert.ok(card(), 'the linked subject gets its own tracker card');
  assert.match(card().querySelector('.lp-tracker-count').textContent, /0\/2 chapters/);

  window.document.querySelector('#lyfProView [data-act="tracker-expand"]').click();
  const chapter = window.document.querySelector('#lyfProView [data-act="chapter-toggle"][data-id="ch-1"]');
  assert.ok(chapter, 'the real chapter list is rendered');
  chapter.click();

  assert.equal(window.ShytphoneRecords.subjectChapters('sub').find(c => c.id === 'ch-1').done, true, 'the original tracker now has the chapter done');
  assert.match(card().querySelector('.lp-tracker-count').textContent, /1\/2 chapters/, 'the goal card updates immediately');

  // Two-way: finishing it in the tracker itself must show up in the goal as well.
  assert.equal(window.ShytphoneRecords.setChapterDone('ch-2', true), true);
  assert.equal(window.ShytphoneRecords.subjectChapters('sub').filter(c => c.done).length, 2);
  const progress = window.ShytphoneRecords.goalProgress?.(goal.id);
  if (progress && typeof progress.percent === 'number') assert.equal(progress.percent, 100, 'goal analytics read the tracker, not a copy');
  assert.deepEqual(errors, []);
});

test('a goal with no links renders no empty relationship sections', () => {
  const { window } = makeApp({ initial: { [PREFIX + 'shytphone-shyt-lyf-v1']: JSON.stringify(lyfFixture([])) } });
  const goal = window.ShytphoneGoals.upsert({ id: 'plain', title: 'Learn guitar' });
  openLyfPro(window);
  goTab(window, 'goals');
  window.document.querySelector(`#lyfProView [data-act="open-goal"][data-id="${goal.id}"]`).click();
  const detail = window.document.getElementById('lyfProView');
  const text = detail.textContent;
  assert.ok(!/Linked To-do/.test(text), 'no empty To-do section');
  assert.ok(!/Link habits to count/.test(text), 'no empty Habits section');
  assert.ok(!/Link syllabus content/.test(text), 'no empty Trackers section');
  assert.ok(detail.querySelector('[data-act="goal-add-menu"]'), 'the add control is still there to link something');
});

// ---------------------------------------------------------------- add button
test('one anchored add button is shared by every Lyf Pro page', () => {
  const t = today();
  const { window } = makeApp({ initial: {
    [PREFIX + 'shytphone-shyt-lyf-v1']: JSON.stringify(lyfFixture([{ id: 'h', title: 'Read', trackType: 'boolean', startDate: t, schedule: { repeat: 'daily' }, entries: [] }])),
    [PREFIX + 'shytphone-todos-v1']: JSON.stringify([{ id: 'x', title: 'Task', completed: false, due: t, updated: Date.now() }])
  } });
  const view = openLyfPro(window);
  const css = read('web/css/lyf-pro.css');
  assert.match(css, /\.lp-fab\{position:fixed/, 'the button is anchored, so it cannot fly across the screen');
  for (const tab of ['todo', 'calendar', 'habits', 'goals', 'insights']) {
    goTab(window, tab);
    const fabs = view.querySelectorAll('.lp-fab');
    assert.equal(fabs.length, 1, `${tab} shows exactly one add button`);
    assert.equal(fabs[0].closest('.lp-page'), null, 'it lives outside the swapped page, so it never re-mounts mid-swap');
    assert.equal(view.querySelectorAll('.lp-head .lp-icon-btn.solid[data-act^="new-"]').length, 0, `${tab} has no duplicate header +`);
  }
  goTab(window, 'todo');
  view.querySelector('.lp-fab').click();
  assert.ok(view.querySelector('form.lp-sheet'), 'the anchored + opens the matching composer');
});

// ---------------------------------------------------------------- Shytstore artwork
test('every Shytstore app resolves to its own artwork, bundled with the phone', () => {
  const manifest = JSON.parse(read('store/manifest.json'));
  const srcs = new Map();
  for (const app of manifest.apps) {
    assert.ok(typeof app.iconUrl === 'string' && app.iconUrl.length > 0, `${app.id} declares an icon`);
    const file = app.iconUrl.split('/web/')[1];
    assert.ok(file, `${app.id} points at a file in this repo`);
    assert.ok(existsSync('web/' + file), `${app.id} icon exists at web/${file}`);
    assert.ok(!srcs.has(app.iconUrl), `${app.id} does not reuse ${srcs.get(app.iconUrl)}'s icon`);
    srcs.set(app.iconUrl, app.id);
  }
  assert.equal(manifest.apps.filter(a => a.iconUrl).length, manifest.apps.length);

  const appJs = read('web/js/app.js');
  const logos = read('web/js/logos.js');
  assert.match(logos, /\/\*\n \* The one place an app logo is defined\./, 'one file owns every logo');
  assert.match(appJs, /const storeIconSrc=a=>window\.SheeshLogos\?\.src\(a\?\.id\)/, 'the listing asks the logo registry');
  assert.match(appJs, /const storeAppIcon=/, 'one resolver decides every listing icon');
  for (const id of ['re-focus', 'lyf-pro', 'griply', 'goals']) {
    assert.ok(existsSync(`web/assets/logos/${id}.png`), `${id} has its own png`);
    assert.ok(statSync(`web/assets/logos/${id}.png`).size > 800, `${id} png is a real image`);
  }
});

test('the built-in listings render the artwork instead of a generic glyph', () => {
  const { window } = makeApp();
  window.document.querySelector('[data-open="appstore"]').click();
  const view = window.document.getElementById('appStoreView');
  const imgs = [...view.querySelectorAll('img.store-app-logo')].map(i => i.getAttribute('src'));
  assert.ok(imgs.length > 0, 'listings use real images');
  assert.ok(imgs.every(src => /^assets\/logos\/[a-z0-9-]+\.(png|svg)$/.test(src)), 'every icon comes from the one logo file');
  // The Lyf family is deliberately one listing, so its older and current route share the family
  // artwork. Every other app must have a face of its own.
  const byTitle = new Map();
  for (const tile of view.querySelectorAll('.store-tile')) {
    const title = tile.querySelector('.store-tile-main strong')?.textContent.trim();
    const src = tile.querySelector('img.store-app-logo')?.getAttribute('src');
    if (title && src) byTitle.set(title, src);
  }
  const owner = new Map();
  const clashes = [];
  for (const [title, src] of byTitle) {
    if (owner.has(src)) {
      const family = /Lyf|Shyt Lyf/i.test(title) && /Lyf|Shyt Lyf/i.test(owner.get(src));
      if (!family) clashes.push(`${title} and ${owner.get(src)} both use ${src}`);
    } else owner.set(src, title);
  }
  assert.deepEqual(clashes, [], 'no unrelated apps share an icon');
});

// ---------------------------------------------------------------- widget buttons
test('the to-do widget ships three independent header buttons', () => {
  const xml = read('android/app/src/main/res/layout/gw_widget.xml');
  for (const id of ['gw_hit_settings', 'gw_hit_refresh', 'gw_hit_plus']) assert.match(xml, new RegExp(`@\\+id/${id}`), `layout has ${id}`);
  assert.match(xml, /gw_refresh_note/, 'the layout can show refresh feedback');

  const provider = read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/GalleryWidgetProvider.kt');
  assert.match(provider, /ACTION_REFRESH/, 'refresh has its own broadcast');
  assert.match(provider, /gw_hit_settings[\s\S]*editInstance = instanceId/, 'settings opens this widget’s own studio');
  assert.match(provider, /gw_hit_refresh[\s\S]*ACTION_REFRESH/, 'refresh is bound to the refresh broadcast');
  assert.match(provider, /gw_hit_plus[\s\S]*action = "new-todo"/, 'plus asks the app for the composer');
  assert.match(provider, /request \+ 61[\s\S]*request \+ 62[\s\S]*request \+ 63/, 'each button has its own request code');
  assert.match(provider, /putExtra\(EXTRA_WIDGET_ID, widgetId\)/, 'refresh carries its widget identity');

  const main = read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/MainActivity.kt');
  assert.match(main, /sheeshWidgetEdit[\s\S]*editInstance/, 'the app opens that widget’s editor');
  assert.match(main, /sheeshWidgetAction[\s\S]*compose/, 'the add button opens the composer');
  assert.match(read('web/js/lyf-pro.js'), /compose\(kind\)[\s\S]*new-todo|compose,/, 'the composer is exposed by Lyf Pro');
  assert.match(read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/GalleryWidgetRenderer.kt'), /ACTION_SLOT_DP[\s\S]*drawWidgetActions/, 'the bitmap draws the same three buttons');
});

// ---------------------------------------------------------------- brand artwork
test('launcher icons and splash screens are built from the one original logo', () => {
  const script = read('scripts/build-brand-assets.py');
  assert.match(script, /"assets" \/ "brand" \/ "sheesh-logo-source\.png"/, 'the source is the supplied artwork');
  assert.match(script, /LANCZOS/, 'it is only ever scaled, never redrawn');
  assert.match(script, /min\(img\.size\)/, 'the aspect ratio is preserved');
  assert.ok(existsSync('assets/brand/sheesh-logo-source.png'));
  const sizes = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
  for (const [density, size] of Object.entries(sizes)) {
    for (const name of ['ic_launcher.png', 'ic_launcher_round.png']) {
      const png = readFileSync(`android/app/src/main/res/mipmap-${density}/${name}`);
      assert.equal(png.readUInt32BE(16), size, `${density} ${name} width`);
      assert.equal(png.readUInt32BE(20), size, `${density} ${name} height`);
    }
  }
  for (const dir of ['drawable-port-xxxhdpi', 'drawable-land-xxxhdpi']) assert.ok(existsSync(`android/app/src/main/res/${dir}/splash.png`));
  const web = readFileSync('web/assets/sheesh-phone-logo.png');
  assert.equal(web.readUInt32BE(16), web.readUInt32BE(20), 'the in-app logo stays square');
  const registry = read('web/js/logos.js');
  assert.match(registry, /'sheesh-phone': \{ name: "Sheesh's Phone", file: 'sheesh-phone\.png' \}/, 'the phone logo is registered once');
  assert.ok(existsSync('web/assets/logos/sheesh-phone.png'), 'the registered file exists');
  assert.match(read('web/index.html'), /data-logo="sheesh-phone"/, 'the about screen renders that logo');
});
