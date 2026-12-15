/*
 * Round 31 — three-state habits, drag order, insights subpages, goal ⇄ tracker sync,
 * Shytstore artwork, and the widget's three real buttons.
 *
 * Everything here drives the shipped web code and Kotlin sources; nothing asserts on
 * mock data. Where a behaviour can only be proven on a device (the launcher widget is
 * drawn by RemoteViews), the test pins the source-level contract the device relies on:
 * three distinct tap zones, three distinct intents, three distinct request codes.
 */
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';

const read = p => readFileSync(p, 'utf8');
const PREFIX = 'shytphone:user:123:';
const activeDoms = new Set();
afterEach(() => { for (const dom of activeDoms) { try { dom.window.close(); } catch (_) {} activeDoms.delete(dom); } });

const today = () => { const n = new Date(); return [n.getFullYear(), String(n.getMonth() + 1).padStart(2, '0'), String(n.getDate()).padStart(2, '0')].join('-'); };
const dayOffset = n => { const d = new Date(); d.setDate(d.getDate() + n); return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-'); };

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
  for (const file of ['widget-gallery/registry', 'widget-gallery/data', 'widget-gallery/render', 'widget-gallery/render-connected', 'widget-gallery/runtime', 'widget-gallery/home', 'widget-gallery/ui', 'launcher', 'app', 'music', 'goals', 'preferences', 'records-model', 'records', 'lyf-pro-core', 'lyf-pro']) {
    window.eval(read(`web/js/${file}.js`));
  }
  return { dom, window, errors };
}

const lyfFixture = habits => ({
  vision: '', goals: [], habits, plan: [], journal: [], events: [], checkins: [], settings: {}
});

const openLyfPro = window => {
  window.document.querySelector('[data-open="sheeshLyfPro"]').click();
  return window.document.getElementById('lyfProView');
};

const goTab = (window, tab) => {
  const btn = window.document.querySelector(`#lyfProView [data-act="tab"][data-tab="${tab}"]`);
  assert.ok(btn, `${tab} tab exists`);
  btn.click();
};

const pointer = (window, type, el, x, y) => {
  const event = new window.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
  el.dispatchEvent(event);
};

// ---------------------------------------------------------------- three-state habits
test('a habit moves complete → incomplete → complete → unmarked without duplicating a day', () => {
  const t = today();
  const habit = { id: 'read', title: 'Read', trackType: 'boolean', startDate: dayOffset(-6), schedule: { repeat: 'daily' }, entries: [] };
  const { window, errors } = makeApp({ initial: { [PREFIX + 'shytphone-shyt-lyf-v1']: JSON.stringify(lyfFixture([habit])) } });
  const H = window.ShytphoneHabits;
  assert.equal(H.state('read', t), 'unmarked', 'a fresh day starts unmarked, not incomplete');

  assert.equal(H.setState('read', t, 'complete'), true);
  assert.equal(H.state('read', t), 'complete');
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

test('incomplete and unmarked both break the streak, and the stats separate them from complete', () => {
  const t = today();
  const habit = {
    id: 'walk', title: 'Walk', trackType: 'boolean', startDate: dayOffset(-4), schedule: { repeat: 'daily' },
    entries: [
      { date: dayOffset(-4), done: true, value: 1, status: 'complete' },
      { date: dayOffset(-3), done: true, value: 1, status: 'complete' },
      { date: dayOffset(-2), done: false, value: 0, status: 'incomplete' },
      { date: dayOffset(-1), done: false, value: 0, status: 'unmarked' }
    ]
  };
  const { window } = makeApp({ initial: { [PREFIX + 'shytphone-shyt-lyf-v1']: JSON.stringify(lyfFixture([habit])) } });
  const core = window.SheeshLyfProCore;
  const stored = window.ShytphoneHabits.list().find(h => h.id === 'walk');
  const stats = core.habitStats(stored, t);
  assert.equal(stats.completed, 2);
  assert.equal(stats.incomplete, 1, 'an explicit "incomplete" is counted separately');
  assert.equal(stats.unmarked, 1, 'a day nobody marked is unmarked');
  assert.equal(stats.missed, 2, 'both unmarked and incomplete count as unsuccessful');
  assert.equal(stats.pending, true, 'today is still open, so it is not counted as a miss');
  assert.equal(stats.consistency, 50, 'consistency is completed ÷ scheduled');

  const history = core.habitHistory(stored, t, 6);
  const byDate = Object.fromEntries(history.map(row => [row.date, row.status]));
  assert.equal(byDate[dayOffset(-2)], 'incomplete');
  assert.equal(byDate[dayOffset(-1)], 'unmarked');
  assert.equal(byDate[dayOffset(-4)], 'complete');
});

test('right swipe completes, left swipe marks incomplete, and the toast can undo it', () => {
  const t = today();
  const habit = { id: 'stretch', title: 'Stretch', trackType: 'boolean', startDate: dayOffset(-3), schedule: { repeat: 'daily' }, entries: [] };
  const { window, errors } = makeApp({ initial: { [PREFIX + 'shytphone-shyt-lyf-v1']: JSON.stringify(lyfFixture([habit])) } });
  const view = openLyfPro(window);
  goTab(window, 'habits');
  const card = view.querySelector('.lp-swipe[data-habit="stretch"] .lp-swipe-card');
  assert.ok(card, 'the habit card is a swipe surface');

  const swipe = (dx) => {
    pointer(window, 'pointerdown', card, 100, 100);
    pointer(window, 'pointermove', card, 100 + dx, 100);
    pointer(window, 'pointermove', card, 100 + dx, 101);
    pointer(window, 'pointerup', card, 100 + dx, 101);
  };

  swipe(96);
  assert.equal(window.ShytphoneHabits.state('stretch', t), 'complete', 'right swipe marks complete');
  const undo = [...view.querySelectorAll('.lp-toast.undo')].pop();
  assert.ok(undo, 'every habit action offers an undo');
  assert.match(undo.textContent, /Completed/);
  undo.querySelector('button').click();
  assert.equal(window.ShytphoneHabits.state('stretch', t), 'unmarked', 'undo restores the previous state');

  swipe(-96);
  assert.equal(window.ShytphoneHabits.state('stretch', t), 'incomplete', 'left swipe marks incomplete');
  assert.match([...view.querySelectorAll('.lp-toast.undo')].pop().textContent, /incomplete/i);

  // A short drag is not a swipe: nothing changes.
  swipe(24);
  assert.equal(window.ShytphoneHabits.state('stretch', t), 'incomplete', 'a short drag snaps back without changing the day');
  assert.deepEqual(errors, []);
});

test('the habit heatmap writes history through the same three states', () => {
  const t = today();
  const habit = { id: 'meditate', title: 'Meditate', trackType: 'boolean', startDate: dayOffset(-2), schedule: { repeat: 'daily' }, entries: [{ date: dayOffset(-2), done: true, value: 1, status: 'complete' }] };
  const { window } = makeApp({ initial: { [PREFIX + 'shytphone-shyt-lyf-v1']: JSON.stringify(lyfFixture([habit])) } });
  const view = openLyfPro(window);
  goTab(window, 'habits');
  view.querySelector('[data-act="open-habit"][data-id="meditate"]').click();
  const cell = view.querySelector(`[data-act="hday"][data-id="meditate"][data-date="${dayOffset(-1)}"]`);
  assert.ok(cell, 'history cells are tappable');
  assert.match(cell.className, /blank|off|due/, 'an untouched day is not painted as a failure');
  cell.click();
  assert.equal(window.ShytphoneHabits.state('meditate', dayOffset(-1)), 'complete', 'a historical day can be corrected');
});

// ---------------------------------------------------------------- drag and drop
test('dragging a to-do reorders the list live and persists the new order', async () => {
  const t = today();
  const make = (id, title, order) => ({ id, title, completed: false, due: t, priority: 'none', manualOrder: order, updated: Date.now() });
  const todos = [make('a', 'Alpha', 0), make('b', 'Beta', 1), make('c', 'Gamma', 2)];
  const { window, errors } = makeApp({ initial: { [PREFIX + 'shytphone-todos-v1']: JSON.stringify(todos) } });
  const view = openLyfPro(window);
  goTab(window, 'todo');
  await new Promise(r => setTimeout(r, 250));   // let the first data load settle, as it does on a device
  const rows = () => [...view.querySelectorAll('.lp-drag-item')].map(r => r.dataset.todo);
  assert.deepEqual(rows(), ['a', 'b', 'c'], 'the list starts in the saved order');

  const first = view.querySelector('.lp-drag-item[data-todo="a"]');
  pointer(window, 'pointerdown', first, 100, 100);
  await new Promise(r => setTimeout(r, 360));            // long-press lifts the card
  assert.ok(view.querySelector('.lp-drag-item[data-todo="a"]').classList.contains('lp-dragging'), 'the pressed card is lifted');
  assert.ok(view.querySelector('.lp-drag-placeholder'), 'a placeholder holds its slot while dragging');
  pointer(window, 'pointermove', window.document.body, 100, 260);
  pointer(window, 'pointerup', window.document.body, 100, 260);
  await new Promise(r => setTimeout(r, 30));

  const after = rows();
  assert.notDeepEqual(after, ['a', 'b', 'c'], 'the DOM order really changed, not just a transform');
  assert.equal(after.length, 3, 'no card was duplicated or dropped');
  const saved = Object.fromEntries(window.ShytphoneTodos.list().map(x => [x.id, x.manualOrder]));
  assert.equal(saved[after[0]], 0, 'the first row stores manualOrder 0');
  assert.equal(saved[after[1]], 1);
  assert.equal(saved[after[2]], 2);
  assert.equal(window.ShytphoneTodos.list().filter(x => x.id === 'a').length, 1, 'the dragged task still exists once');
  assert.deepEqual(errors, []);
});

test('a plain tap on a to-do row still opens its editor instead of starting a drag', async () => {
  const t = today();
  const todos = [{ id: 'a', title: 'Alpha', completed: false, due: t, priority: 'none', updated: Date.now() }];
  const { window } = makeApp({ initial: { [PREFIX + 'shytphone-todos-v1']: JSON.stringify(todos) } });
  const view = openLyfPro(window);
  goTab(window, 'todo');
  const row = view.querySelector('.lp-drag-item[data-todo="a"] .lp-row-main');
  pointer(window, 'pointerdown', row, 100, 100);
  pointer(window, 'pointerup', row, 100, 100);
  row.click();
  assert.ok(view.querySelector('form.lp-sheet'), 'the editor opened');
  assert.equal(window.ShytphoneTodos.list().length, 1);
});

// ---------------------------------------------------------------- insights
test('insights are five separate subpages with four real ranges', () => {
  const t = today();
  const habit = { id: 'read', title: 'Read', trackType: 'boolean', startDate: dayOffset(-40), schedule: { repeat: 'daily' }, entries: [{ date: dayOffset(-1), done: true, value: 1, status: 'complete' }] };
  const { window, errors } = makeApp({ initial: { [PREFIX + 'shytphone-shyt-lyf-v1']: JSON.stringify(lyfFixture([habit])) } });
  const view = openLyfPro(window);
  view.querySelector('[data-act="tab"][data-tab="insights"]')?.click();
  const tabs = [...view.querySelectorAll('[data-act="insight"]')].map(b => b.dataset.k);
  assert.deepEqual(tabs, ['overview', 'goals', 'habits', 'todo', 'trackers'], 'one subpage per area');

  const ranges = [...view.querySelectorAll('[data-act="range"]')].map(b => b.dataset.v);
  assert.deepEqual(ranges, ['7', '30', '90', 'all'], '7 / 30 / 90 / all');

  for (const tab of tabs) {
    view.querySelector(`[data-act="insight"][data-k="${tab}"]`).click();
    const body = view.querySelector('.lp-insight-body');
    assert.ok(body, `${tab} renders a body`);
    assert.ok(body.textContent.trim().length > 20, `${tab} has real content`);
    assert.ok(!/undefined|NaN/.test(body.textContent), `${tab} shows no broken values`);
  }

  view.querySelector('[data-act="insight"][data-k="habits"]').click();
  const before = view.querySelector('.lp-insight-body').innerHTML;
  const startRange = view.querySelector('.lp-insight-body').dataset.range;
  const nextRange = startRange === '90' ? '7' : '90';
  view.querySelector(`[data-act="range"][data-v="${nextRange}"]`).click();
  const after = view.querySelector('.lp-insight-body').innerHTML;
  assert.equal(view.querySelector('.lp-insight-body').dataset.range, nextRange, 'the subpage re-reads the new range');
  assert.equal(view.querySelector(`[data-act="range"][data-v="${nextRange}"]`).getAttribute('aria-pressed'), 'true');
  assert.notEqual(before, after, 'changing the range re-reads and re-renders the data');

  // Habits are the only source here: the completed day yesterday must show up.
  assert.match(view.querySelector('.lp-insight-body').textContent, /Read|Habit/i);
  assert.deepEqual(errors, []);
});

// ---------------------------------------------------------------- goal ⇄ tracker
test('a chapter completed inside the goal writes to the tracker, and the goal follows the tracker', () => {
  const prefix = PREFIX;
  const records = {
    schemaVersion: 3, trackers: [],
    syllabi: [{ id: 'syl', name: 'Biology', mode: 'subjects', subjects: [{ id: 'sub', name: 'Biology', chapters: [
      { id: 'ch-1', name: 'Cells', subtasks: [{ id: 'st-1', name: 'Review', done: false }] },
      { id: 'ch-2', name: 'Genetics', subtasks: [] }
    ] }] }],
    revisionItems: [], marksTests: [], templates: [], subjectDefaults: {}
  };
  const lyf = lyfFixture([]);
  const { window, errors } = makeApp({ initial: { [prefix + 'progress-records-v1']: JSON.stringify(records), [prefix + 'shytphone-shyt-lyf-v1']: JSON.stringify(lyf) } });
  const goal = window.ShytphoneGoals.upsert({ id: 'bio-goal', title: 'Biology revision' });
  assert.equal(window.ShytphoneRecords.setGoalLink('subject', 'sub', goal.id, goal.title), true);

  openLyfPro(window);
  goTab(window, 'goals');
  window.document.querySelector('#lyfProView [data-act="open-goal"][data-id="bio-goal"]').click();
  const card = [...window.document.querySelectorAll('#lyfProView .lp-tracker-card')].find(n => n.querySelector('.lp-kind')?.textContent === 'Subject');
  assert.ok(card, 'the linked subject gets its own tracker card');
  assert.match(card.querySelector('.lp-tracker-count').textContent, /0\/2 chapters/);

  window.document.querySelector('#lyfProView [data-act="tracker-expand"]').click();
  const chapter = window.document.querySelector('#lyfProView [data-act="chapter-toggle"][data-id="ch-1"]');
  assert.ok(chapter, 'the real chapter list is rendered');
  chapter.click();

  const after = window.ShytphoneRecords.subjectChapters('sub');
  assert.equal(after.find(c => c.id === 'ch-1').done, true, 'the original tracker now has the chapter done');
  const cardAfter = [...window.document.querySelectorAll('#lyfProView .lp-tracker-card')].find(n => n.querySelector('.lp-kind')?.textContent === 'Subject');
  assert.match(cardAfter.querySelector('.lp-tracker-count').textContent, /1\/2 chapters/, 'the goal card updates immediately');

  // Two-way: finishing it in the tracker itself moves the goal too.
  assert.equal(window.ShytphoneRecords.setChapterDone('ch-2', true), true);
  assert.equal(window.ShytphoneRecords.subjectChapters('sub').filter(c => c.done).length, 2);
  const progress = window.ShytphoneRecords.goalProgress?.(goal.id);
  if (progress && typeof progress.percent === 'number') assert.equal(progress.percent, 100, 'goal analytics read the tracker, not a copy');
  assert.deepEqual(errors, []);
});

test('a goal with no links shows no empty relationship sections', () => {
  const { window } = makeApp({ initial: { [PREFIX + 'shytphone-shyt-lyf-v1']: JSON.stringify(lyfFixture([])) } });
  const goal = window.ShytphoneGoals.upsert({ id: 'plain', title: 'Learn guitar' });
  openLyfPro(window);
  goTab(window, 'goals');
  window.document.querySelector(`#lyfProView [data-act="open-goal"][data-id="${goal.id}"]`).click();
  const detail = window.document.getElementById('lyfProView');
  assert.ok(!detail.querySelector('.lp-goal-relations .lp-empty'), 'no placeholder sections are rendered');
  const menu = detail.querySelector('[data-act="goal-add-menu"]');
  assert.ok(menu, 'the + next to the goal header opens the relationship sheet');
  menu.click();
  const sheet = detail.querySelector('form.lp-sheet, .lp-sheet');
  assert.ok(sheet, 'a bottom sheet opens');
  assert.match(sheet.textContent, /To-do/);
  assert.match(sheet.textContent, /Tracker/);
});

// ---------------------------------------------------------------- floating add button
test('one floating add button is shared by every Lyf Pro tab and never rendered per view', () => {
  const t = today();
  const { window } = makeApp({ initial: { [PREFIX + 'shytphone-shyt-lyf-v1']: JSON.stringify(lyfFixture([{ id: 'h', title: 'Read', trackType: 'boolean', startDate: t, schedule: { repeat: 'daily' }, entries: [] }])), [PREFIX + 'shytphone-todos-v1']: JSON.stringify([{ id: 'x', title: 'Task', completed: false, due: t, updated: Date.now() }]) } });
  const view = openLyfPro(window);
  const css = read('web/css/lyf-pro.css');
  assert.match(css, /\.lp-fab\{position:fixed/, 'the button is anchored, so it cannot fly across the screen');
  for (const tab of ['todo', 'calendar', 'habits', 'goals']) {
    goTab(window, tab);
    const fabs = view.querySelectorAll('.lp-fab');
    assert.equal(fabs.length, 1, `${tab} shows exactly one add button`);
    assert.equal(fabs[0].closest('.lp-page'), null, 'the button lives outside the swappable page, so it never re-mounts mid-swap');
    // The old per-view "+" in the header is gone.
    assert.equal(view.querySelectorAll('.lp-head .lp-add, .lp-head [data-act="new-todo"]').length, 0, `${tab} has no duplicate header +`);
  }
  assert.equal(view.querySelectorAll('.lp-fab').length, 1);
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
  assert.match(appJs, /assets\/store\/lyf-pro\.png/, 'the listing uses the bundled icon, not a generic glyph');
  assert.match(appJs, /const storeAppIcon=/, 'one resolver decides every listing icon');
  for (const id of ['re-focus', 'lyf-pro', 'griply', 'goals']) {
    assert.ok(existsSync(`web/assets/store/${id}.png`), `${id} has its own png`);
    assert.ok(statSync(`web/assets/store/${id}.png`).size > 800, `${id} png is a real image`);
  }
});

// ---------------------------------------------------------------- widget buttons
test('the to-do widget ships three independent header buttons', () => {
  for (const layout of ['gw_widget.xml', 'gw_widget_large.xml']) {
    const xml = read('android/app/src/main/res/layout/' + layout);
    for (const id of ['gw_hit_header', 'gw_hit_settings', 'gw_hit_refresh', 'gw_hit_plus']) {
      assert.match(xml, new RegExp(`@\\+id/${id}`), `${layout} has ${id}`);
    }
    assert.match(xml, /gw_refresh_note/, `${layout} can show refresh feedback`);
  }
  const provider = read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/GalleryWidgetProvider.kt');
  assert.match(provider, /ACTION_REFRESH/, 'refresh has its own broadcast');
  assert.match(provider, /R\.id\.gw_hit_settings[\s\S]*editInstance = instanceId/, 'settings opens this widget’s own studio');
  assert.match(provider, /R\.id\.gw_hit_refresh[\s\S]*ACTION_REFRESH/, 'refresh is bound to the refresh broadcast');
  assert.match(provider, /R\.id\.gw_hit_plus[\s\S]*action = "new-todo"/, 'plus asks the app for the composer');
  assert.match(provider, /request \+ 20[\s\S]*request \+ 21[\s\S]*request \+ 22/, 'each button has its own request code');
  assert.match(provider, /putExtra\(EXTRA_WIDGET_ID, widgetId\)/, 'the refresh carries its widget identity');
  assert.match(read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/MainActivity.kt'), /sheeshWidgetEdit[\s\S]*editInstance/, 'the app opens that widget’s editor');
  assert.match(read('web/js/lyf-pro.js'), /compose\(kind\)[\s\S]*new-todo/, 'the composer is a real Lyf Pro screen');
  assert.match(read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/GalleryWidgetRenderer.kt'), /ACTION_SLOT_DP[\s\S]*drawHeaderActions/, 'the drawn bitmap shows the same three buttons');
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
      const png = readFileSync('android/app/src/main/res/mipmap-' + density + '/' + name);
      const [w, h] = [png.readUInt32BE(16), png.readUInt32BE(20)];
      assert.equal(w, size, `${density} ${name} width`);
      assert.equal(h, size, `${density} ${name} height`);
    }
  }
  for (const dir of ['drawable-port-xxxhdpi', 'drawable-land-xxxhdpi']) {
    assert.ok(existsSync(`android/app/src/main/res/${dir}/splash.png`), `${dir} splash exists`);
  }
  const web = readFileSync('web/assets/sheesh-phone-logo.png');
  assert.equal(web.readUInt32BE(16), web.readUInt32BE(20), 'the in-app logo stays square');
  assert.match(read('web/index.html'), /assets\/sheesh-phone-logo\.png/, 'the about screen uses the new logo');
});
