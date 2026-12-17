/*
 * Sheesh's Lyf Pro — swipe gestures + reversible completion (To-do, Habits and Goals).
 * Exercises the real lyf-pro.js in jsdom: preference defaults/persistence, the swipe state machine
 * (right = complete, left = incomplete, custom mapping, disabled), undo, vertical-scroll safety,
 * and recalculation of linked goal progress (state based, never incremented).
 */
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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


const goal = (id, title) => ({ id, title, why: '', area: 'Academic', impact: 'High', startDate: '', targetDate: '', icon: '', banner: '', bannerPosition: '50% 50%', color: '#8b7cf6', progress: 0, done: false, created: Date.now(), milestones: [], subgoals: [], progressHistory: [], metric: null });
const PREFKEY = PREFIX + 'sheesh-lyf-pro-v1';

function ptr(window, type, el, x, y) {
  const e = new window.Event(type, { bubbles: true, cancelable: true });
  Object.assign(e, { clientX: x, clientY: y, pointerId: 1, isPrimary: true, pointerType: 'touch', button: 0 });
  el.dispatchEvent(e); return e;
}
function swipe(window, row, dx, dy = 0) {
  const fg = row.querySelector('.lp-row-main') || row;
  fg.setPointerCapture = () => {}; fg.releasePointerCapture = () => {};
  ptr(window, 'pointerdown', fg, 200, 300);
  for (let i = 1; i <= 6; i++) ptr(window, 'pointermove', fg, 200 + dx * i / 6, 300 + dy * i / 6);
  ptr(window, 'pointerup', fg, 200 + dx, 300 + dy);
}
function openTodo(initial) {
  const app = makeApp({ initial });
  const d = app.window.document;
  d.querySelector('[data-open="sheeshLyfPro"]').click();
  d.querySelector('#lyfProView .lp-dock [data-tab="todo"]').click();
  return { ...app, d };
}
const rowFor = (d, id) => d.querySelector(`#lyfProView .lp-swipe[data-sid="${id}"]`);

test('swipe defaults: right completes, left reopens, both persisted per user and undoable', () => {
  const { dom, window, d, errors } = openTodo({});
  try {
    const t = window.ShytphoneTodos.create({ title: 'Swipe me', due: new Date().toISOString().slice(0, 10) });
    d.querySelector('#lyfProView .lp-seg [data-v="upcoming"]')?.click(); d.querySelector('#lyfProView .lp-seg [data-v="today"]')?.click();
    let row = rowFor(d, t.id); assert.ok(row, 'to-do rows are swipe rows');
    assert.equal(row.dataset.done, '0');
    swipe(window, row, 160);                                            // right → complete
    assert.equal(window.ShytphoneTodos.list().find(x => x.id === t.id).completed, true, 'swipe right completes immediately');
    assert.ok(d.querySelector('#lyfProView .lp-toast .lp-toast-act'), 'undo is offered');
    d.querySelector('#lyfProView .lp-toast .lp-toast-act').click();
    assert.equal(window.ShytphoneTodos.list().find(x => x.id === t.id).completed, false, 'undo restores the item');
    window.ShytphoneTodos.setCompleted(t.id, true); window.SheeshLyfPro.show('todo');
    d.querySelector('#lyfProView .lp-seg [data-v="completed"]').click();
    row = rowFor(d, t.id); assert.equal(row.dataset.done, '1', 'completed items are swipe rows too');
    swipe(window, row, -160);                                           // left → incomplete
    const after = window.ShytphoneTodos.list().find(x => x.id === t.id);
    assert.equal(after.completed, false, 'swipe left reopens a completed to-do');
    assert.equal(after.title, 'Swipe me', 'information is preserved');
    assert.equal(errors.length, 0, errors.map(e => e.message).join('; '));
  } finally { dom.window.close(); }
});

test('habits support complete, explicit incomplete and unmarked states through swipes', () => {
  const { dom, window, d, errors } = openTodo({});
  try {
    const h = window.ShytphoneHabits.upsert({ title: 'Daily habit', schedule: { repeat: 'daily', days: [] }, trackType: 'boolean', entries: [] });
    const date = window.ShytphoneHabits.ymd();
    window.SheeshLyfPro.show('habits');
    const row = d.querySelector(`#lyfProView .lp-swipe[data-swipe="habit"][data-sid="${h.id}"]`);
    assert.ok(row, 'habit rows are swipe rows');
    assert.equal(window.ShytphoneHabits.done(h.id, date), false, 'an unmarked habit is incomplete for progress');
    assert.equal(window.ShytphoneHabits.get(h.id).entries.length, 0, 'unmarked stays distinct from an explicit incomplete mark');
    swipe(window, row, 160);
    assert.equal(window.ShytphoneHabits.done(h.id, date), true, 'swipe right completes the habit');
    d.querySelector('#lyfProView .lp-toast .lp-toast-act').click();
    assert.equal(window.ShytphoneHabits.get(h.id).entries.length, 0, 'undo restores the original unmarked state');
    const restored = d.querySelector(`#lyfProView .lp-swipe[data-swipe="habit"][data-sid="${h.id}"]`);
    swipe(window, restored, 160);
    const completed = d.querySelector(`#lyfProView .lp-swipe[data-swipe="habit"][data-sid="${h.id}"]`);
    swipe(window, completed, -160);
    const reopened = window.ShytphoneHabits.get(h.id);
    assert.equal(window.ShytphoneHabits.done(h.id, date), false, 'swipe left marks the habit incomplete');
    assert.equal(reopened.entries.find(x => x.date === date)?.done, false, 'incomplete is stored separately from unmarked');
    assert.equal(errors.length, 0, errors.map(e => e.message).join('; '));
  } finally { dom.window.close(); }
});

test('a short drag or a vertical scroll never changes anything', () => {
  const { dom, window, d } = openTodo({});
  try {
    const t = window.ShytphoneTodos.create({ title: 'Careful', due: new Date().toISOString().slice(0, 10) });
    window.SheeshLyfPro.show('todo');
    swipe(window, rowFor(d, t.id), 30);                // under the threshold
    swipe(window, rowFor(d, t.id), 40, 120);           // mostly vertical = scrolling
    assert.equal(window.ShytphoneTodos.list().find(x => x.id === t.id).completed, false);
  } finally { dom.window.close(); }
});

test('settings: gestures can be disabled or remapped and the choice survives a restart', () => {
  const { dom, window, d } = openTodo({});
  let saved;
  try {
    const t = window.ShytphoneTodos.create({ title: 'Mapped', due: new Date().toISOString().slice(0, 10) });
    d.querySelector('#lyfProView [data-act="settings"]').click();
    const sheet = d.querySelector('#lyfProView form.lp-sheet');
    assert.match(sheet.textContent, /Swipe Gestures/); assert.match(sheet.textContent, /Interaction Preferences/);
    assert.equal(sheet.querySelector('[name="right"]').value, 'complete'); assert.equal(sheet.querySelector('[name="left"]').value, 'incomplete');
    sheet.querySelector('[name="right"]').value = 'none'; sheet.querySelector('[name="left"]').value = 'toggle';
    sheet.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    saved = JSON.parse(window.localStorage.getItem(PREFKEY));
    assert.deepEqual(saved.swipe, { todo: true, habit: true, goal: true, right: 'none', left: 'toggle' }, 'persisted under the user scope');
    swipe(window, rowFor(d, t.id), 160);
    assert.equal(window.ShytphoneTodos.list().find(x => x.id === t.id).completed, false, 'right = do nothing');
    swipe(window, rowFor(d, t.id), -160);
    assert.equal(window.ShytphoneTodos.list().find(x => x.id === t.id).completed, true, 'left = toggle');
  } finally { dom.window.close(); }
  // "restart": a fresh app boots from the stored preferences
  const again = openTodo({ [PREFKEY]: JSON.stringify({ ...saved, swipe: { todo: false, goal: true, right: 'complete', left: 'incomplete' } }) });
  try {
    const t = again.window.ShytphoneTodos.create({ title: 'Plain', due: new Date().toISOString().slice(0, 10) });
    again.window.SheeshLyfPro.show('todo');
    assert.equal(rowFor(again.d, t.id), null, 'swipe disabled for To-dos: plain rows, check buttons still present');
    assert.ok(again.d.querySelector('#lyfProView [data-act="todo-toggle"]'), 'accessible toggle remains');
  } finally { again.dom.window.close(); }
});

test('goal tasks and milestones swipe; linked To-do and goal progress are recalculated, never incremented', async () => {
  const { dom, window, d, errors } = openTodo({ [PREFIX + 'shytphone-goals-v1']: JSON.stringify([goal('g1', 'Linked goal'), goal('g2', 'Manual goal')]), [PREFIX + 'shytphone-goal-tasks-v1']: '[]' });
  try {
    const G = window.ShytphoneGoals, T = window.ShytphoneTodos;
    const todo = T.create({ title: 'Linked todo', due: new Date().toISOString().slice(0, 10) });
    G.linkTodo(todo.id, 'g1');
    const plain = G.upsertTask('g1', { title: 'Plain goal task' });
    G.upsertMilestone('g1', { title: 'Milestone A' });
    window.SheeshLyfPro.show('goals'); d.querySelector('#lyfProView .lp-swipe[data-swipe="goal"] [data-act="open-goal"]').click();
    const linked = G.listTasks('g1').find(x => x.todoId === todo.id);
    swipe(window, rowFor(d, linked.id), 160);
    assert.equal(T.list().find(x => x.id === todo.id).completed, true, 'linked To-do follows the goal task');
    assert.equal(G.listTasks('g1').find(x => x.id === linked.id).done, true);
    swipe(window, rowFor(d, linked.id), 160);                            // already complete → idempotent
    assert.equal(G.listTasks('g1').filter(x => x.todoId === todo.id).length, 1, 'no duplicate completion records');
    swipe(window, rowFor(d, linked.id), -160);
    assert.equal(T.list().find(x => x.id === todo.id).completed, false, 'reopened both ways');
    assert.equal(G.listTasks('g1').find(x => x.id === linked.id).done, false);
    swipe(window, rowFor(d, plain.id), 160); assert.equal(G.listTasks('g1').find(x => x.id === plain.id).done, true);
    swipe(window, rowFor(d, plain.id), -160); assert.equal(G.listTasks('g1').find(x => x.id === plain.id).done, false);
    const ms = G.get('g1').milestones[0];
    swipe(window, rowFor(d, ms.id), 160); assert.equal(G.get('g1').milestones[0].done, true);
    swipe(window, rowFor(d, ms.id), -160); assert.equal(G.get('g1').milestones[0].done, false);
    // goal-level: a goal whose progress is derived from its items explains itself instead of faking completion
    d.querySelector('#lyfProView [data-act="goal-complete"]').click();
    assert.equal(G.get('g1').done, false, 'derived goals are not force-completed');
    assert.match(d.querySelector('#lyfProView .lp-toast.warn').textContent, /progress comes from/);
    // a manual goal can be completed and reopened, by swipe and from its screen
    window.SheeshLyfPro.show('goals');
    assert.ok(rowFor(d, 'g2'), 'goal cards are swipe rows in the Goals list');
    swipe(window, rowFor(d, 'g2'), 160); assert.equal(G.get('g2').done, true, 'swipe right completes a manual goal');
    swipe(window, rowFor(d, 'g2'), -160); assert.equal(G.get('g2').done, false, 'swipe left reopens it');
    await new Promise(r => setTimeout(r, 500));   // the tap that ends a drag is swallowed for 450 ms; a deliberate tap is not
    d.querySelector('#lyfProView [data-act="open-goal"][data-id="g2"]').click();
    d.querySelector('#lyfProView [data-act="goal-complete"]').click(); assert.equal(G.get('g2').done, true);
    d.querySelector('#lyfProView [data-act="goal-complete"]').click(); assert.equal(G.get('g2').done, false, 'a completed goal can be reopened');
    assert.equal(errors.length, 0, errors.map(e => e.message).join('; '));
  } finally { dom.window.close(); }
});

test('swipe preferences are stored with the Lyf Pro prefs key that backups already cover', () => {
  const src = readFileSync('web/js/lyf-pro.js', 'utf8');
  assert.match(src, /PREF_KEY = scope \+ 'sheesh-lyf-pro-v1'/);
  assert.match(src, /prefs\.swipe = /);
  assert.doesNotMatch(readFileSync('web/js/app.js', 'utf8'), /lp-swipe/, 'older apps are untouched');
});
