/*
 * Sheesh's Lyf Pro consolidation — regressions for the goal that would not open.
 *
 * Root cause: goal ids came from three places (this build → strings, older builds
 * and the Goals cloud function → numbers, Lyf Pro migration → strings) and every
 * lookup compared them with ===. A goal stored with a numeric id therefore
 * rendered in the list but could never be opened, edited or deleted. Ids are now
 * normalised to strings on every read path and the API compares loosely.
 */
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';

const PREFIX = 'shytphone:user:123:';
const activeDoms = new Set();
afterEach(() => { for (const dom of activeDoms) { try { dom.window.close(); } catch (_) {} activeDoms.delete(dom); } });

const latestSheet = d => [...d.querySelectorAll('#lyfProView form.lp-sheet')].pop();

function makeApp({ initial = {}, call } = {}) {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', err => errors.push(err));
  const dom = new JSDOM(readFileSync('web/index.html', 'utf8'), { url: 'https://shytphone.test/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole });
  const { window } = dom;
  activeDoms.add(dom);
  const close = window.close.bind(window);
  window.close = () => { activeDoms.delete(dom); close(); };
  for (const [k, v] of Object.entries(initial)) window.localStorage.setItem(k, v);
  window.Telegram = { WebApp: { initDataUnsafe: { user: { id: 123 } }, ready() {}, expand() {}, BackButton: { show() {}, hide() {}, onClick() {} }, showAlert() {}, Serverless: { call: call || ((name, input, cb) => {
    const defaults = { preferences: { data: null, revision: 0 }, goals: { goals: [], tasks: [], revision: 0 }, todos: { data: null, revision: 0 }, notes: { notes: [], updatedAt: 0 }, journal: { entries: [], updatedAt: 0 }, shytlyf: { data: null, updatedAt: 0 } };
    cb(null, defaults[name] || { ok: true });
  }) } } };
  window.confirm = () => true; window.alert = () => {}; window.prompt = () => null; window.Capacitor = { Plugins: {} };
  for (const file of ['widget-gallery/registry', 'widget-gallery/data', 'widget-gallery/render', 'widget-gallery/render-connected', 'widget-gallery/runtime', 'widget-gallery/home', 'widget-gallery/ui', 'launcher', 'app', 'music-pro-core', 'music-pro-visualizers', 'music-pro', 'music-pro-ui', 'goals', 'preferences', 'records-model', 'records', 'lyf-pro-core', 'lyf-pro']) {
    window.eval(readFileSync(`web/js/${file}.js`, 'utf8'));
  }
  return { dom, window, errors };
}

const goal = (id, title) => ({
  id, title, why: '', area: 'Academic', impact: 'High', startDate: '', targetDate: '', icon: '', banner: '', bannerPosition: '50% 50%',
  color: '#8b7cf6', progress: 0, done: false, created: Date.now(), milestones: [], subgoals: [], progressHistory: [], metric: null
});

const seed = (goals, tasks = []) => ({ [PREFIX + 'shytphone-goals-v1']: JSON.stringify(goals), [PREFIX + 'shytphone-goal-tasks-v1']: JSON.stringify(tasks) });

test('numeric goal ids from older builds and the cloud stay openable, editable and deletable', () => {
  const numeric = 1755000000000;
  const { dom, window, errors } = makeApp({ initial: seed([goal(numeric, 'Numeric goal'), goal('str-goal', 'String goal')]) });
  const d = window.document;
  try {
    assert.ok(window.ShytphoneGoals.get(numeric), 'numeric id resolves');
    assert.ok(window.ShytphoneGoals.get(String(numeric)), 'string form of a numeric id resolves');
    assert.deepEqual([...new Set(window.ShytphoneGoals.list().map(g => typeof g.id))], ['string'], 'ids are normalised to strings on load');

    // The Goals app lists both and opens the numeric one.
    d.querySelector('[data-open="goals"]').click();
    const cards = [...d.querySelectorAll('#goalsView [data-goal-open]')];
    assert.equal(cards.length, 2, 'both goals render');
    cards.find(card => card.dataset.goalOpen === String(numeric)).click();
    assert.match(d.getElementById('goalsView').textContent, /Numeric goal/, 'numeric goal detail opened');
    assert.equal(window.SheeshNavigateBack(), true);

    // Edit and delete are ID lookups too, so they must work for the same record.
    assert.equal(window.ShytphoneGoals.upsert({ id: String(numeric), title: 'Numeric goal', why: 'Edited' }).why, 'Edited', 'edit works for a numeric-origin goal');
    assert.equal(window.ShytphoneGoals.upsertMilestone(String(numeric), { title: 'Milestone' }).title, 'Milestone');
    assert.equal(window.ShytphoneGoals.remove(numeric), true, 'delete works for a numeric-origin goal');
    assert.equal(window.ShytphoneGoals.get('str-goal').title, 'String goal', 'the other goal survives');
    assert.equal(errors.length, 0, errors.map(e => e.message).join('; '));
  } finally { dom.window.close(); }
});

test('goals loaded from the cloud with numeric ids still open in Lyf Pro', () => {
  const numeric = 1755000999000;
  const cloud = { goals: [goal(numeric, 'Cloud goal')], tasks: [{ id: 900, goalId: numeric, title: 'Cloud task', done: false, subtasks: [] }], revision: 1 };
  const { dom, window, errors } = makeApp({
    call: (name, input, cb) => {
      if (name === 'goals' && input.action === 'load') cb(null, cloud);
      else if (name === 'goals') cb(null, { ...cloud, revision: 2 });
      else if (name === 'preferences') cb(null, { data: null, revision: 0 });
      else if (name === 'todos') cb(null, { data: null, revision: 0 });
      else if (name === 'shytlyf') cb(null, { data: null, updatedAt: 0 });
      else cb(null, { ok: true });
    }
  });
  const d = window.document;
  try {
    window.ShytphoneGoals.whenReady(ok => assert.equal(ok, true));
    assert.ok(window.ShytphoneGoals.get(numeric), 'cloud-loaded numeric goal resolves');
    assert.equal(window.ShytphoneGoals.listTasks(numeric).length, 1, 'numeric task links resolve');
    d.querySelector('[data-open="sheeshLyfPro"]').click();
    d.querySelector('#lyfProView .lp-dock [data-tab="goals"]').click();
    d.querySelector('#lyfProView [data-act="open-goal"][data-id="' + numeric + '"]').click();
    const detail = d.getElementById('lyfProView');
    assert.match(detail.querySelector('.lp-goal-intro h1').textContent, /Cloud goal/, 'cloud goal detail opened in Pro');
    assert.match(detail.textContent, /Cloud task/, 'linked task shown on the goal');
    assert.equal(errors.length, 0, errors.map(e => e.message).join('; '));
  } finally { dom.window.close(); }
});

test('a goal created inside Lyf Pro opens immediately and can be edited and deleted', () => {
  const { dom, window, errors } = makeApp();
  const d = window.document;
  try {
    d.querySelector('[data-open="sheeshLyfPro"]').click();
    d.querySelector('#lyfProView .lp-dock [data-tab="goals"]').click();
    d.querySelector('#lyfProView [data-act="new-goal"]').click();
    let form = latestSheet(d);
    form.elements.title.value = 'Fresh goal';
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    const created = window.ShytphoneGoals.all().find(g => g.title === 'Fresh goal');
    assert.ok(created, 'goal saved');
    assert.match(d.getElementById('lyfProView').querySelector('.lp-goal-intro h1').textContent, /Fresh goal/, 'new goal opens straight away');

    // edit
    d.querySelector('#lyfProView [data-act="edit-goal"]').click();
    form = latestSheet(d);
    form.elements.title.value = 'Renamed goal';
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    assert.equal(window.ShytphoneGoals.get(created.id).title, 'Renamed goal');

    // success metric round-trip
    d.querySelector('#lyfProView [data-act="edit-metric"]').click();
    form = latestSheet(d);
    form.elements.label.value = 'Chapters';
    form.elements.current.value = '3';
    form.elements.target.value = '12';
    form.elements.unit.value = 'chapters';
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    const metric = window.ShytphoneGoals.get(created.id).metric;
    assert.deepEqual({ label: metric.label, current: metric.current, target: metric.target, unit: metric.unit }, { label: 'Chapters', current: 3, target: 12, unit: 'chapters' });
    assert.match(d.getElementById('lyfProView').querySelector('.lp-metric').textContent, /3 \/ 12 chapters/);

    // delete
    const goalId = created.id;
    d.querySelector('#lyfProView [data-act="del-goal"]').click();
    assert.equal(window.ShytphoneGoals.get(goalId), null, 'goal deleted');
    assert.equal(errors.length, 0, errors.map(e => e.message).join('; '));
  } finally { dom.window.close(); }
});

test('Lyf Pro exposes To-do, Calendar, Habits, Goals and Insights and each one renders', () => {
  const { dom, window, errors } = makeApp({ initial: seed([goal('g-cal', 'Calendar goal')]) });
  const d = window.document;
  try {
    d.querySelector('[data-open="sheeshLyfPro"]').click();
    const dock = [...d.querySelectorAll('#lyfProView .lp-dock button')];
    assert.deepEqual(dock.map(b => b.textContent.trim()), ['To-do', 'Calendar', 'Habits', 'Goals', 'Insights']);
    for (const [tab, heading] of [['todo', 'To-do'], ['calendar', 'Calendar'], ['habits', 'Habits'], ['goals', 'Goals'], ['insights', 'Insights']]) {
      d.querySelector(`#lyfProView .lp-dock [data-tab="${tab}"]`).click();
      assert.equal(d.querySelector('#lyfProView .lp-head h1').textContent.trim(), heading, tab + ' section renders its own heading');
    }
    // calendar day sheet opens with the day's items
    d.querySelector('#lyfProView .lp-dock [data-tab="calendar"]').click();
    d.querySelector('#lyfProView .lp-cal-cell[data-date]').click();
    assert.ok(d.querySelector('#lyfProView .lp-sheet'), 'calendar day opens a sheet');
    assert.equal(errors.length, 0, errors.map(e => e.message).join('; '));
  } finally { dom.window.close(); }
});

test('the retired Sheesh Lyf apps leave no files, tiles, views, scripts or store listings behind', () => {
  for (const file of ['web/js/sheesh-lyf.js', 'web/js/sheesh-lyf-core.js', 'web/js/sheesh-lyf2.js', 'web/js/sheesh-lyf2-core.js', 'web/css/sheesh-lyf.css', 'web/css/sheesh-lyf2.css']) {
    assert.equal(existsSync(file), false, file + ' removed');
  }
  const html = readFileSync('web/index.html', 'utf8');
  assert.doesNotMatch(html, /js\/sheesh-lyf|css\/sheesh-lyf|sheeshLyfView|sheeshLyf2View|data-open="sheeshLyf"/);
  const manifest = JSON.parse(readFileSync('store/manifest.json', 'utf8'));
  const lyfEntries = (manifest.apps || []).filter(app => /lyf/i.test(String(app.id || '') + String(app.route || '') + String(app.name || '')));
  assert.equal(lyfEntries.length, 1, 'exactly one Lyf listing in Shytstore');
  assert.equal(lyfEntries[0].id, 'lyf-pro');
});

/* --------------------------------------------------- duplicate / stale-module */
test('a double-tapped Save creates exactly one goal and opens it', () => {
  const { dom, window, errors } = makeApp();
  const d = window.document;
  try {
    d.querySelector('[data-open="sheeshLyfPro"]').click();
    d.querySelector('#lyfProView .lp-dock [data-tab="goals"]').click();
    d.querySelector('#lyfProView [data-act="new-goal"]').click();
    const form = latestSheet(d);
    form.elements.title.value = 'hi';
    const submit = () => form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    submit(); submit(); submit();                       // three taps, one goal
    const saved = window.ShytphoneGoals.all().filter(g => g.title === 'hi');
    assert.equal(saved.length, 1, 'one goal despite repeated taps');
    assert.equal(typeof saved[0].id, 'string');
    assert.equal(saved[0].id.length > 0, true, 'the saved goal has a usable id');
    assert.match(d.getElementById('lyfProView').querySelector('.lp-goal-intro h1').textContent, /hi/, 'the new goal opens');
    assert.equal(errors.length, 0, errors.map(e => e.message).join('; '));
  } finally { dom.window.close(); }
});

test('goal creation survives a Goals module that drops the generated id (stale cache)', () => {
  const { dom, window, errors } = makeApp();
  const d = window.document;
  try {
    const realUpsert = window.ShytphoneGoals.upsert.bind(window.ShytphoneGoals);
    // Old cached modules returned the goal with id: undefined while still saving it.
    window.ShytphoneGoals.upsert = partial => { realUpsert(partial); return { ...partial, id: undefined }; };
    d.querySelector('[data-open="sheeshLyfPro"]').click();
    d.querySelector('#lyfProView .lp-dock [data-tab="goals"]').click();
    d.querySelector('#lyfProView [data-act="new-goal"]').click();
    const form = latestSheet(d);
    form.elements.title.value = 'Survives stale cache';
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    const saved = window.ShytphoneGoals.all().find(g => g.title === 'Survives stale cache');
    assert.ok(saved && saved.id, 'goal saved with its own id');
    assert.match(d.getElementById('lyfProView').querySelector('.lp-goal-intro h1').textContent, /Survives stale cache/, 'the goal still opens');
    assert.doesNotMatch(d.getElementById('lyfProView').textContent, /Could not save that goal/);
    assert.equal(errors.length, 0, errors.map(e => e.message).join('; '));
  } finally { dom.window.close(); }
});

test('goals saved without an id, and accidental double-submit copies, are repaired on load', () => {
  const created = 1765000000000;
  const broken = [
    { ...goal(undefined, 'hi'), why: 'bi', created },
    { ...goal(undefined, 'hi'), why: 'bi', created },
    { ...goal(undefined, 'hi'), why: 'bi', created: created + 1200 },
    { ...goal(undefined, 'hi'), why: 'bi', created: created + 600000 },   // a separate goal, much later
    { ...goal('kept-id', 'Kept'), created: created + 900000 }
  ].map(({ id, ...rest }) => (id === undefined ? rest : { id, ...rest }));
  const { dom, window, errors } = makeApp({ initial: seed(broken) });
  try {
    const listed = window.ShytphoneGoals.all();
    assert.equal(listed.every(g => typeof g.id === 'string' && g.id.length > 0), true, 'every goal now has an id');
    const his = listed.filter(g => g.title === 'hi');
    assert.equal(his.length, 2, 'three accidental copies collapse to one, the later separate goal survives');
    assert.ok(listed.some(g => g.id === 'kept-id'), 'untouched goals keep their id');
    // and they open
    const d = window.document;
    d.querySelector('[data-open="goals"]').click();
    const card = [...d.querySelectorAll('#goalsView [data-goal-open]')].find(c => c.dataset.goalOpen === his[0].id);
    assert.ok(card, 'repaired goal is listed');
    card.click();
    assert.match(d.getElementById('goalsView').textContent, /hi/);
    assert.equal(errors.length, 0, errors.map(e => e.message).join('; '));
  } finally { dom.window.close(); }
});

test('every Shytstore module script advertises the packaged version, so a stale cache cannot win', () => {
  const html = readFileSync('web/index.html', 'utf8');
  const manifest = JSON.parse(readFileSync('store/manifest.json', 'utf8'));
  const tags = [...html.matchAll(/data-module-id="([^"]+)"\s+data-bundled-version="([^"]+)"/g)];
  assert.ok(tags.length >= 3, 'module script tags are present');
  for (const [, id, version] of tags) {
    const app = manifest.apps.find(item => item.id === id);
    assert.ok(app, id + ' is in the catalog');
    assert.equal(version, app.platforms.internal.module.version, id + ' bundled version matches the packaged module (bump both together)');
  }
});
