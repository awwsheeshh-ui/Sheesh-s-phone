// Autonomous Journal - core logic, page builders, renewal, edit preservation, demo isolation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadAutoJournal, MemoryStorage } from './helpers/autojournal-load.js';

const ctx = loadAutoJournal(['autojournal-core.js', 'autojournal-pages.js', 'lyf-pro-core.js']);
const C = ctx.AutoJournalCore, P = ctx.AutoJournalPages, LYF = ctx.SheeshLyfProCore;
const TZ = 'Asia/Kolkata';
const fresh = (ns = 'real') => { const st = new MemoryStorage(); return { st, store: C.makeStore(st, ns) }; };
const avail = (o = {}) => ({ habits: true, goals: true, todos: true, plans: true, sessions: true, tracker: true, ...o });
const ing = (store, raw, today, extra = {}) => C.ingest(store, { avail: avail(), habits: [], goals: [], todos: [], plans: [], sessions: [], tracker: null, ...raw }, { tz: TZ, today, now: 1, ...extra });
const habit = (over = {}) => ({ id: 'h1', title: 'Read', schedule: { repeat: 'daily' }, startDate: '2025-03-01', entries: [], ...over });
const ids = els => els.map(e => e.id);

test('dates: month lengths, leap years and week boundaries', () => {
  assert.equal(C.monthLength('2025-02'), 28); assert.equal(C.monthLength('2024-02'), 29);
  assert.equal(C.monthLength('2100-02'), 28); assert.equal(C.monthLength('2000-02'), 29);
  assert.deepEqual([1, 3, 4, 6, 8, 12].map(m => C.monthLength('2025-' + String(m).padStart(2, '0'))), [31, 31, 30, 30, 31, 31]);
  assert.equal(C.eachDay('2024-02-01', '2024-02-29').length, 29);
  assert.equal(C.addDays('2024-02-28', 1), '2024-02-29'); assert.equal(C.addDays('2025-02-28', 1), '2025-03-01'); assert.equal(C.addDays('2024-12-31', 1), '2025-01-01');
  assert.equal(C.weekStartOf('2025-03-05'), '2025-03-03'); assert.equal(C.weekStartOf('2025-03-09'), '2025-03-03'); assert.equal(C.weekStartOf('2025-03-09', 0), '2025-03-09');
  assert.equal(C.weekStartOf('2025-01-01'), '2024-12-30', 'a week can span two years');
  assert.equal(C.addMonths('2025-11', 3), '2026-02'); assert.equal(C.addMonths('2025-01', -1), '2024-12');
  const h = C.pageHeader('week', '2025-03-05', 1);
  assert.deepEqual([h.from, h.to, h.id], ['2025-03-03', '2025-03-09', 'week:2025-03-03']);
  assert.match(h.label, /Mon 3 Mar - Sun 9 Mar 2025/, 'weeks carry an explicit date range');
  assert.equal(C.pageHeader('overview', '2025-03-05').label, 'Wednesday, 5 March 2025');
});

test('timezone: midnight transitions follow the configured timezone, not the device', () => {
  const t = Date.UTC(2025, 2, 1, 18, 29, 59); // 23:59:59 IST on 1 Mar
  assert.equal(C.dayKey(t, TZ), '2025-03-01'); assert.equal(C.dayKey(t + 1000, TZ), '2025-03-02');
  assert.equal(C.dayKey(t + 1000, 'UTC'), '2025-03-01'); assert.equal(C.dayKey(t + 1000, 'America/Los_Angeles'), '2025-03-01');
  assert.equal(C.dayKey(Date.UTC(2025, 5, 30, 23, 0), 'Pacific/Auckland'), '2025-07-01');
  const ms = C.zonedToUtc('2025-03-02', 0, TZ); assert.equal(C.dayKey(ms, TZ), '2025-03-02'); assert.equal(C.dayKey(ms - 1, TZ), '2025-03-01');
  assert.equal(C.validTz('Not/AZone'), false);
});

test('habit statuses: green / red / brown map exactly like Sheesh\'s Lyf Pro and unmarked is never "incomplete"', () => {
  const matrix = [
    [habit({ entries: [{ date: '2025-03-02', done: true }] }), 'complete'],
    [habit({ entries: [{ date: '2025-03-02', done: false }] }), 'incomplete'],
    [habit({ entries: [{ date: '2025-03-02', status: 'unmarked' }] }), 'unmarked'],
    [habit({ entries: [{ date: '2025-03-02', status: 'incomplete', done: true }] }), 'incomplete'],
    [habit({ entries: [] }), 'unmarked'],
    [habit({ trackType: 'count', target: 3, entries: [{ date: '2025-03-02', value: 3 }] }), 'complete'],
    [habit({ trackType: 'count', target: 3, entries: [{ date: '2025-03-02', value: 1 }] }), 'incomplete'],
  ];
  for (const [h, expected] of matrix) {
    assert.equal(LYF.habitState(h, '2025-03-02'), expected, 'reference implementation sanity');
    const { store } = fresh(); ing(store, { habits: [h] }, '2025-03-10');
    assert.equal(C.makeView(store, '2025-03-10', TZ).habitState(C.getMeta(store).habits.h1, '2025-03-02'), expected);
  }
  for (const repeat of ['daily', 'weekly', 'weekdays', 'weekends', 'monthly', 'custom']) for (const startDate of ['', '2025-02-10']) for (let d = 0; d < 70; d++) {
    const h = habit({ schedule: { repeat, days: [1, 4], monthDays: [31, 15] }, startDate, deadline: d % 2 ? '2025-03-20' : '' }), date = C.addDays('2025-01-25', d);
    h.schedule = C.normalizeSchedule(h.schedule);
    assert.equal(C.habitScheduled(h, date), LYF.habitScheduled(h, date), repeat + ' ' + date);
  }
});

test('ingest is idempotent, handles edits, deletions and unavailable sources without inventing records', () => {
  const { store } = fresh();
  const raw = { habits: [habit({ entries: [{ date: '2025-03-02', done: true }, { date: '2025-03-03', done: false }] })], todos: [{ id: 't1', title: 'A', created: Date.UTC(2025, 2, 2), due: '2025-03-03', completed: false }], sessions: [{ id: 's1', start: Date.UTC(2025, 2, 2, 20, 0), end: Date.UTC(2025, 2, 2, 21, 0), tag: 'Biology', focusMs: 3600000, completed: true }] };
  const a = ing(store, raw, '2025-03-10'); assert.ok(a.upserts >= 3);
  const before = JSON.stringify([...store.storage.m]);
  const b = ing(store, raw, '2025-03-10'); assert.equal(b.upserts + b.removed, 0); assert.equal(JSON.stringify([...store.storage.m]), before, 'second pass writes nothing');
  // duplicated source ids collapse
  ing(store, { ...raw, todos: [...raw.todos, ...raw.todos] }, '2025-03-10'); assert.equal(Object.keys(C.getChunk(store, '2025-03').td).length, 1);
  // edit: status flips on the right date only
  raw.habits[0].entries[1] = { date: '2025-03-03', done: true };
  const c = ing(store, raw, '2025-03-10'); assert.equal(c.upserts, 1);
  const v = C.makeView(store, '2025-03-10', TZ), h = C.getMeta(store).habits.h1;
  assert.deepEqual(['2025-03-02', '2025-03-03', '2025-03-04'].map(d => v.habitState(h, d)), ['complete', 'complete', 'unmarked']);
  // cleared entry becomes unmarked again (not red)
  raw.habits[0].entries.pop(); ing(store, raw, '2025-03-10'); assert.equal(C.makeView(store, '2025-03-10', TZ).habitState(h, '2025-03-03'), 'unmarked');
  // source unavailable -> nothing changes, flagged
  const snapshot = JSON.stringify([...store.storage.m].filter(([k]) => k.includes(':facts:')));
  ing(store, { avail: avail({ habits: false, todos: false, sessions: false }), habits: [], todos: [], sessions: [] }, '2025-03-11');
  assert.equal(JSON.stringify([...store.storage.m].filter(([k]) => k.includes(':facts:'))), snapshot, 'facts untouched while sources are down');
  assert.equal(C.getMeta(store).sources.habits.ok, false);
  assert.equal(C.makeView(store, '2025-03-11', TZ).source('habits'), false);
  // deletion in an available source keeps history, flagged removed
  ing(store, { habits: [], todos: [], sessions: [] }, '2025-03-12');
  const m = C.getMeta(store); assert.equal(m.habits.h1.removed, true);
  assert.equal(C.makeView(store, '2025-03-12', TZ).habitState(m.habits.h1, '2025-03-02'), 'complete', 'history stays');
  assert.equal(C.makeView(store, '2025-03-12', TZ).todosOn('2025-03-03').pending.length + C.makeView(store, '2025-03-12', TZ).todosOn('2025-03-03').missed.length, 0, 'removed tasks are not shown as open');
  assert.equal(C.checkIntegrity(store).ok, true);
});

test('todo semantics: completed, not-finished, pending and overdue are distinct', () => {
  const { store } = fresh(); const t = (id, o) => ({ id, title: id, created: Date.UTC(2025, 2, 1), completed: false, ...o });
  ing(store, { todos: [t('done', { due: '2025-03-05', completed: true, completedAt: Date.UTC(2025, 2, 5, 6) }), t('late', { due: '2025-03-05' }), t('today', { due: '2025-03-10' }), t('over', { due: '2025-03-04' }), t('later', { completed: true, completedAt: Date.UTC(2025, 2, 9, 6), due: '2025-03-05' })] }, '2025-03-10');
  const v = C.makeView(store, '2025-03-10', TZ), d5 = v.todosOn('2025-03-05');
  assert.deepEqual([...d5.completed.map(x => x.id)], ['done']);
  assert.deepEqual([...d5.missed.map(x => x.id).sort()], ['late', 'later'], 'due that day, not finished by the end of it');
  assert.deepEqual([...d5.overdue.map(x => x.id)], ['over']);
  const d10 = v.todosOn('2025-03-10'); assert.ok(d10.pending.some(x => x.id === 'today')); assert.ok(d10.overdue.some(x => x.id === 'late'));
  assert.deepEqual([...v.todosOn('2025-03-09').completed.map(x => x.id)], ['later']);
});

test('study: correct date in the user\'s timezone, target vs achieved, subjects and breaks', () => {
  const { store } = fresh();
  const s = (id, start, min, tag, extra = {}) => ({ id, start, end: start + min * 60000, tag, focusMs: min * 60000, completed: true, ...extra });
  const late = Date.UTC(2025, 2, 4, 19, 0); // 00:30 IST on 5 Mar
  ing(store, { sessions: [s('a', Date.UTC(2025, 2, 4, 4, 0), 90, 'Biology', { offMs: 10 * 60000, breaks: 2 }), s('b', late, 45, 'Physics', { offMs: 5 * 60000, breaks: 1 }), s('c', Date.UTC(2025, 2, 4, 5, 0), 30, 'Chemistry')], studyGoalMin: 120 }, '2025-03-10');
  const v = C.makeView(store, '2025-03-10', TZ), d4 = v.study('2025-03-04', '2025-03-04'), d5 = v.study('2025-03-05', '2025-03-05');
  assert.equal(d4.achievedMin, 120); assert.equal(d5.achievedMin, 45, 'a 00:30 IST session belongs to 5 Mar');
  assert.deepEqual([...Object.keys(d4.bySubject).sort()], ['Biology', 'Chemistry']);
  assert.equal(d4.offMs, 10 * 60000); assert.equal(d4.breaks, 2, 'sessions without break data are not counted as zero breaks');
  const wk = v.study('2025-03-03', '2025-03-09'); assert.equal(wk.achievedMin, 165); assert.equal(wk.targetMin, 120 * 7); assert.equal(wk.sessions, 3);
  assert.equal(C.pct(wk.achievedMin, wk.targetMin), 20);
  const none = fresh(); ing(none.store, { sessions: [s('x', Date.UTC(2025, 2, 4, 4), 30, 'Study')] }, '2025-03-10');
  const nv = C.makeView(none.store, '2025-03-10', TZ).study('2025-03-04', '2025-03-04');
  assert.equal(nv.breaks, null); assert.equal(nv.offMs, null); assert.equal(nv.targetMin, null, 'no recorded target -> unknown, not zero');
  // a session added later lands on the right date and updates the page elements
  const page = h => P.buildPage(C.pageHeader('study', '2025-03-01'), C.makeView(store, '2025-03-10', TZ));
  const n0 = page().elements.filter(e => e.id.includes('#tl')).length;
  ing(store, { sessions: [s('a', Date.UTC(2025, 2, 4, 4, 0), 90, 'Biology', { offMs: 600000, breaks: 2 }), s('b', late, 45, 'Physics'), s('c', Date.UTC(2025, 2, 4, 5, 0), 30, 'Chemistry'), s('d', Date.UTC(2025, 2, 6, 5, 0), 60, 'Physics')] }, '2025-03-10');
  assert.equal(page().elements.filter(e => e.id.includes('#tl')).length, n0 + 1);
});

test('renewal: weekly and monthly pages are created once, in order, and missed periods are recovered', () => {
  const { store } = fresh(); ing(store, { habits: [habit({ startDate: '2025-02-20' })] }, '2025-02-25');
  const first = C.ensurePages(store, { today: '2025-02-25', now: 10 });
  assert.ok(first.created.includes('week:2025-02-24') && first.created.includes('habits:2025-02') && first.created.includes('study:2025-02') && first.created.includes('monthrev:2025-02') && first.created.includes('goals:2025-02'));
  assert.ok(!first.created.includes('habits:2025-03'));
  assert.equal(C.ensurePages(store, { today: '2025-02-25', now: 20 }).created.length, 0, 'no duplicates');
  const old = JSON.stringify(C.pagesInMonth(store, '2025-02'));
  // app not opened for six weeks
  const next = C.ensurePages(store, { today: '2025-04-07', now: 30 });
  for (const id of ['week:2025-03-03', 'week:2025-04-07', 'habits:2025-03', 'habits:2025-04', 'monthrev:2025-03', 'overview:2025-04-07', 'todo:2025-03-31']) assert.ok(next.created.includes(id), id);
  assert.ok(!next.created.some(id => id === 'habits:2025-02'), 'existing pages are not re-created');
  assert.equal(JSON.stringify(C.pagesInMonth(store, '2025-02').filter(p => p.from <= '2025-02-25')), JSON.stringify(JSON.parse(old).filter(p => p.from <= '2025-02-25')), 'earlier pages are untouched');
  assert.equal(C.pagesInMonth(store, '2025-04').filter(p => p.type === 'overview').length, 7);
  // a week spanning two months is stored once, under the month of its first day
  assert.equal(C.pagesInMonth(store, '2025-03').filter(p => p.id === 'week:2025-03-31').length, 1);
  // leap year: 29 date columns, plain year: 28
  const leap = fresh(); ing(leap.store, { habits: [habit({ startDate: '2024-02-01' })] }, '2024-03-01'); C.ensurePages(leap.store, { today: '2024-03-01' });
  const cols = (st, ym, today) => P.buildPage(C.pageHeader('habits', ym + '-01'), C.makeView(st, today, TZ)).elements.filter(e => /#dn\d+$/.test(e.id)).length;
  assert.equal(cols(leap.store, '2024-02', '2024-03-01'), 29);
  const plain = fresh(); ing(plain.store, { habits: [habit({ startDate: '2025-02-01' })] }, '2025-03-01'); assert.equal(cols(plain.store, '2025-02', '2025-03-01'), 28);
  assert.equal(cols(plain.store, '2025-03', '2025-03-01'), 31);
  assert.deepEqual(C.pageHeader('monthrev', '2024-02-10').to, '2024-02-29');
});

test('habit tracker page: one row per habit, circle per date, correct colours, scales to many habits', () => {
  const mk = n => Array.from({ length: n }, (_, i) => habit({ id: 'h' + i, title: 'Habit ' + i, entries: [{ date: '2025-03-02', done: true }, { date: '2025-03-03', done: false }, { date: '2025-03-04', status: 'unmarked' }] }));
  const run = n => { const { store } = fresh(); ing(store, { habits: mk(n) }, '2025-03-10'); return P.buildPage(C.pageHeader('habits', '2025-03-01'), C.makeView(store, '2025-03-10', TZ)); };
  const p = run(3), circles = p.elements.filter(e => /#c-h\d-\d+$/.test(e.id));
  assert.equal(circles.length, 3 * 31);
  const at = d => circles.find(e => e.id.endsWith('#c-h0-' + d));
  assert.equal(at(2).fill, '#6fa86f'); assert.equal(at(3).fill, '#c8584f'); assert.equal(at(4).fill, '#8b6347'); assert.equal(at(5).fill, '#8b6347', 'scheduled day with no decision is brown (unmarked)');
  assert.equal(at(3).mark, 'x'); assert.ok(at(20).dashed, 'future days are not marked');
  assert.equal(new Set(p.elements.map(e => e.id)).size, p.elements.length, 'stable unique ids');
  const big = run(120); assert.equal(big.elements.filter(e => /#c-h\d+-\d+$/.test(e.id)).length, 120 * 31);
  assert.ok(big.h > p.h + 119 * 26, 'page grows with the number of habits instead of overflowing');
  for (const e of big.elements) assert.ok(e.y <= big.h, 'every element stays inside the page');
});

test('goals page: progress, milestones, subgoals, history; unknown progress is not invented', () => {
  const { store } = fresh();
  ing(store, { goals: [{ id: 'g1', title: 'Finish Biology', created: Date.UTC(2025, 1, 10), startDate: '2025-02-10', targetDate: '2025-03-20', progress: 60, done: false, milestones: [{ id: 'm1', title: 'Plan', done: true }, { id: 'm2', title: 'Revise', done: false }], subgoals: [{ id: 's1', title: 'Cell', done: true }, { id: 's2', title: 'Genetics', done: false }], progressHistory: [{ date: '2025-02-15', value: 20 }, { date: '2025-03-01', value: 45 }] }] }, '2025-03-10');
  const v = C.makeView(store, '2025-03-10', TZ), g = v.goalsAsOf('2025-02-20')[0];
  assert.equal(g.asOfProgress, 20); assert.equal(v.goalsAsOf('2025-03-05')[0].asOfProgress, 45); assert.equal(v.goalsAsOf('2025-03-10')[0].asOfProgress, 60);
  assert.equal(v.goalsAsOf('2025-02-12')[0].asOfProgress, null, 'no recorded value yet -> unknown');
  assert.equal(v.goalsAsOf('2025-03-25').length, 1); assert.equal(v.goalsAsOf('2025-03-25')[0].delayed, true);
  const page = P.buildPage(C.pageHeader('goals', '2025-03-01'), v), text = page.elements.filter(e => e.t === 'text').map(e => e.text).join('|');
  assert.match(text, /Finish Biology/); assert.match(text, /Started 2025-02-10/); assert.match(text, /Target 2025-03-20/); assert.match(text, /60%/);
  assert.ok(page.elements.some(e => e.t === 'graph'), 'progress history chart');
  // goal changes update the goals page and nothing about other months
  const g2 = [{ id: 'g1', title: 'Finish Biology', created: Date.UTC(2025, 1, 10), startDate: '2025-02-10', targetDate: '2025-03-20', progress: 100, done: true, completedAt: Date.UTC(2025, 2, 10, 5), milestones: [{ id: 'm1', title: 'Plan', done: true }, { id: 'm2', title: 'Revise', done: true }], subgoals: [], progressHistory: [] }];
  ing(store, { goals: g2 }, '2025-03-10');
  const v2 = C.makeView(store, '2025-03-10', TZ); assert.equal(v2.goalsAsOf('2025-03-10')[0].asOfDone, true);
  assert.equal(P.aggregates.goalAgg(v2, '2025-03-01', '2025-03-31').done, 1); assert.equal(P.aggregates.goalAgg(v2, '2025-02-01', '2025-02-28').done, 0);
});

test('weekly and monthly review pages carry explicit dates and totals from the source records', () => {
  const { store } = fresh(); const days = C.eachDay('2025-03-03', '2025-03-09');
  const sessions = days.map((d, i) => ({ id: 's' + i, start: C.zonedToUtc(d, 600, TZ), end: C.zonedToUtc(d, 660, TZ), tag: 'Physics', focusMs: 3600000, completed: true }));
  ing(store, { sessions, studyGoalMin: 90, habits: [habit({ startDate: '2025-03-03', entries: days.slice(0, 5).map(date => ({ date, done: true })) })], todos: days.map((d, i) => ({ id: 't' + i, title: 'T' + i, created: C.zonedToUtc(d, 300, TZ), due: d, completed: i < 4, completedAt: i < 4 ? C.zonedToUtc(d, 900, TZ) : 0 })) }, '2025-03-31');
  const v = C.makeView(store, '2025-03-31', TZ), wk = P.buildPage(C.pageHeader('week', '2025-03-05'), v), txt = wk.elements.filter(e => e.t === 'text').map(e => e.text).join('|');
  assert.match(txt, /Mon 3 Mar - Sun 9 Mar 2025/); assert.equal(wk.elements.filter(e => /#d\d-box$/.test(e.id)).length, 7, 'seven daily records');
  assert.match(txt, /7h 00m studied/); assert.match(txt, /target 10h 30m \(67%\)/); assert.match(txt, /4 tasks completed/); assert.match(txt, /71% \(5 of 7 scheduled\)/);
  const mr = P.buildPage(C.pageHeader('monthrev', '2025-03-01'), v), mt = mr.elements.filter(e => e.t === 'text').map(e => e.text).join('|');
  assert.match(mt, /March/); assert.match(mt, /Sat 1 Mar - Mon 31 Mar 2025/); assert.match(mt, /7h 00m/);
  for (const t of ['overview', 'todo', 'plans', 'study', 'year']) assert.ok(P.buildPage(C.pageHeader(t, '2025-03-05'), v).elements.length > 10, t);
  // sources that are unavailable are named, never silently empty
  const down = fresh(); ing(down.store, { avail: avail({ sessions: false, habits: false }) }, '2025-03-10');
  const dv = C.makeView(down.store, '2025-03-10', TZ);
  assert.match(P.buildPage(C.pageHeader('study', '2025-03-01'), dv).elements.map(e => e.text).join('|'), /unavailable/);
  assert.match(P.buildPage(C.pageHeader('habits', '2025-03-01'), dv).elements.map(e => e.text).join('|'), /unavailable/);
});

test('manual edits survive automatic updates; restore requires an explicit action; merge keeps both devices\' work', () => {
  const { store } = fresh();
  const raw = n => ({ habits: [habit({ entries: [{ date: '2025-03-02', done: true }] })], goals: [{ id: 'g1', title: 'Goal', created: Date.UTC(2025, 1, 1), progress: n, milestones: [], subgoals: [], progressHistory: [] }] });
  ing(store, raw(10), '2025-03-10');
  const build = () => P.buildPage(C.pageHeader('overview', '2025-03-10'), C.makeView(store, '2025-03-10', TZ));
  const gen = build(); const title = gen.elements.find(e => e.id.endsWith('#title')), bar = gen.elements.find(e => /#g.*-p$/.test(e.id)), hl = gen.elements.find(e => e.id.endsWith('#titlehl'));
  let edit = C.emptyEdit('overview:2025-03-10');
  edit.mods[title.id] = { text: 'My Tuesday', genText: title.text, dx: 12, dy: 3, color: '#d99a9f', u: 5 }; edit.mods[bar.id] = { dx: 7, sx: 0.5, u: 5 }; edit.mods[hl.id] = { hidden: true, u: 5 };
  edit.els['user:1'] = { id: 'user:1', t: 'text', x: 50, y: 700, text: 'felt great', u: 6 };
  const editsJson = JSON.stringify(edit);
  ing(store, raw(80), '2025-03-10'); // source data changed
  const merged = C.applyEdits(build().elements, edit);
  const t2 = merged.find(e => e.id === title.id), b2 = merged.find(e => e.id === bar.id);
  assert.equal(t2.text, 'My Tuesday'); assert.equal(t2.x, title.x + 12); assert.equal(t2.color, '#d99a9f'); assert.equal(t2.userMod, true);
  assert.equal(b2.pct, 80, 'generated value updated from the source'); assert.equal(b2.w, bar.w * 0.5, 'user resize kept as a scale on top of regenerated geometry');
  assert.ok(!merged.some(e => e.id === hl.id), 'user-removed element stays removed'); assert.ok(merged.some(e => e.id === 'user:1' && e.user));
  assert.equal(JSON.stringify(edit), editsJson, 'applying edits never mutates the stored layer');
  assert.equal(C.isEdited(edit), true);
  // retitled heading is flagged when the generated text later differs
  const drift = C.applyEdits([{ ...title, text: 'Wednesday' }], edit)[0]; assert.equal(drift.textDrift, true);
  // restore: mods reset, own elements optional
  const reset = C.emptyEdit(edit.id); for (const k of Object.keys(edit.mods)) reset.mods[k] = { reset: true, u: 9 };
  assert.equal(C.isEdited(reset), false); assert.equal(C.applyEdits(build().elements, reset).length, build().elements.length);
  // two devices edit the same page: newest per element wins, nothing else is lost
  const a = C.emptyEdit('p'); a.els.x = { id: 'x', t: 'text', text: 'A', u: 10 }; a.mods.m1 = { dx: 1, u: 10 };
  const b = C.emptyEdit('p'); b.els.x = { id: 'x', t: 'text', text: 'B', u: 20 }; b.els.y = { id: 'y', t: 'text', text: 'Y', u: 1 }; b.mods.m2 = { hidden: true, u: 2 };
  const m = C.mergeEdits(a, b); assert.equal(m.els.x.text, 'B'); assert.ok(m.els.y); assert.ok(m.mods.m1 && m.mods.m2);
  assert.equal(C.mergeEdits(b, a).els.x.text, 'B', 'merge is order independent');
  const del = C.mergeEdits({ ...C.emptyEdit('p'), els: { y: { deleted: true, u: 50 } } }, b); assert.equal(C.applyEdits([], del).length, 1, 'tombstone removes y; x remains');
});

test('demo generator: all durations and scenarios, realistic variety, deterministic', () => {
  for (const days of C.DEMO_DURATIONS) {
    const raw = C.demoSources({ days, scenario: 'mixed', seed: 7, tz: TZ, end: '2025-06-15' });
    assert.equal(raw.range.days, days); assert.equal(raw.range.to, '2025-06-15'); assert.equal(C.daysBetween(raw.range.from, raw.range.to), days - 1);
    assert.ok(raw.habits.length >= 8 && raw.goals.length >= 3 && raw.todos.length > days && raw.sessions.length > days / 3);
  }
  const raw = C.demoSources({ days: 365, scenario: 'mixed', seed: 3, tz: TZ, end: '2025-06-15' });
  const again = C.demoSources({ days: 365, scenario: 'mixed', seed: 3, tz: TZ, end: '2025-06-15' }); assert.equal(C.hash(raw), C.hash(again), 'same seed, same simulation');
  assert.notEqual(C.hash(raw), C.hash(C.demoSources({ days: 365, scenario: 'mixed', seed: 4, tz: TZ, end: '2025-06-15' })));
  const st = new Set(raw.habits.flatMap(h => h.entries.map(e => e.status))); assert.ok(st.has('complete') && st.has('incomplete'));
  const total = raw.habits.reduce((n, h) => n + C.eachDay(h.startDate, h.deadline && h.deadline < '2025-06-15' ? h.deadline : '2025-06-15').filter(d => C.habitScheduled({ ...h, schedule: C.normalizeSchedule(h.schedule) }, d)).length, 0);
  assert.ok(raw.habits.reduce((n, h) => n + h.entries.length, 0) < total, 'some scheduled habit days are left unmarked');
  assert.ok(raw.goals.some(g => g.done) && raw.goals.some(g => !g.done && g.targetDate < '2025-06-15'), 'completed and delayed goals');
  const byDay = {}; raw.sessions.forEach(s => { const d = C.dayKey(s.start, TZ); byDay[d] = (byDay[d] || 0) + s.focusMs; });
  const hours = Object.values(byDay).map(x => x / 3600000); assert.ok(Math.max(...hours) > 4 && Math.min(...hours) < 1.5, 'productive and quiet days');
  assert.ok(C.eachDay(raw.range.from, raw.range.to).some(d => !byDay[d]), 'empty days exist');
  assert.ok(new Set(raw.sessions.map(s => s.tag)).size >= 3); assert.ok(new Set(raw.sessions.map(s => s.offMs)).size > 4, 'varied break lengths');
  assert.ok(raw.studyGoalHistory.length >= 3 && new Set(raw.studyGoalHistory.map(x => x.min)).size >= 2, 'study target changes over time');
  for (const sc of Object.keys(C.DEMO_SCENARIOS)) assert.ok(C.demoSources({ days: 90, scenario: sc, seed: 1, tz: TZ, end: '2025-06-15' }).sessions.length > 0);
});

test('time machine: pages only show what had happened by the simulated date', () => {
  const { store } = fresh('demo'); const raw = C.demoSources({ days: 365, scenario: 'mixed', seed: 1, tz: TZ, end: '2025-06-15' });
  C.ingest(store, raw, { tz: TZ, today: '2025-06-15', now: 1 }); C.ensurePages(store, { today: '2025-06-15' });
  const past = C.makeView(store, '2024-09-10', TZ), now = C.makeView(store, '2025-06-15', TZ);
  const later = C.makeView(store, '2024-10-05', TZ);
  assert.equal(later.study('2024-09-01', '2024-09-30').achievedMin, now.study('2024-09-01', '2024-09-30').achievedMin, 'a closed month looks the same later');
  assert.equal(past.study('2024-09-01', '2024-09-30').dayCount, 10, 'days after the simulated date are excluded');
  assert.ok(past.study('2024-09-01', '2024-09-30').achievedMin < now.study('2024-09-01', '2024-09-30').achievedMin);
  const hs = past.habitsIn('2024-09')[0]; assert.equal(past.habitCell(hs, '2024-09-20'), 'future');
  const pgPast = P.buildPage(C.pageHeader('habits', '2024-09-01'), past), cir = pgPast.elements.filter(e => /#c-/.test(e.id) && e.dashed).length; assert.ok(cir > 0);
  assert.ok(past.goalsAsOf('2024-09-10').every(g => !g.created || g.created <= '2024-09-10'));
  assert.ok(C.pagesInMonth(store, '2024-09').length > 30, 'pages exist for the whole simulated range');
});

test('long history: 730 days ingest, integrity and lazy page rendering stay fast and compact', () => {
  const { st, store } = fresh('demo'); const raw = C.demoSources({ days: 730, scenario: 'mixed', seed: 5, tz: TZ, end: '2025-06-15' });
  let t = Date.now(); C.ingest(store, raw, { tz: TZ, today: '2025-06-15', now: 1 }); C.ensurePages(store, { today: '2025-06-15' }); const ingestMs = Date.now() - t;
  assert.ok(ingestMs < 8000, 'ingest ' + ingestMs + 'ms');
  const sizes = [...st.m].map(([k, v]) => [k, v.length]); const biggest = Math.max(...sizes.map(x => x[1]));
  assert.ok(biggest < 250000, 'no giant document: biggest key ' + biggest + ' bytes'); assert.ok(sizes.length > 50, 'many small keys (' + sizes.length + ')');
  assert.equal(C.checkIntegrity(store).ok, true);
  t = Date.now(); const v = C.makeView(store, '2025-06-15', TZ); let n = 0;
  for (const h of C.pagesInMonth(store, '2024-03')) { n += P.buildPage(C.pageHeader(h.type, h.from), v).elements.length; }
  assert.ok(Date.now() - t < 3000 && n > 500, 'one month of pages built in ' + (Date.now() - t) + 'ms');
  assert.equal(C.ensurePages(store, { today: '2025-06-15' }).created.length, 0);
  // integrity check detects damage
  const key = [...st.m.keys()].find(k => k.includes(':facts:2025-01')); st.m.delete(key); store.forget();
  assert.equal(C.checkIntegrity(store).ok, false);
});

test('per-user isolation: separate namespaces never see each other\'s facts, pages or edits', () => {
  const st = new MemoryStorage(); const a = C.makeStore(st, 'shytphone:user:1:shytphone-autojournal-v1'), b = C.makeStore(st, 'shytphone:user:2:shytphone-autojournal-v1');
  ing(a, { habits: [habit({ title: 'Mine', entries: [{ date: '2025-03-02', done: true }] })] }, '2025-03-10'); C.ensurePages(a, { today: '2025-03-10' }); a.set('edit:overview:2025-03-10', { id: 'x', els: {}, mods: { z: { hidden: true } } });
  assert.equal(b.keys('').length, 0); assert.equal(Object.keys(C.getMeta(b).habits).length, 0); assert.equal(C.pagesInMonth(b, '2025-03').length, 0);
  ing(b, { habits: [habit({ id: 'h9', title: 'Theirs' })] }, '2025-03-10');
  assert.deepEqual([...Object.keys(C.getMeta(a).habits)], ['h1']); assert.deepEqual([...Object.keys(C.getMeta(b).habits)], ['h9']);
  a.clearAll(); assert.ok(b.keys('').length > 0, 'clearing one user does not touch another');
});

test('pages for an in-progress week or month render without data for future days', () => {
  const { store } = fresh(); ing(store, { sessions: [{ id: 's', start: C.zonedToUtc('2025-03-04', 600, TZ), end: C.zonedToUtc('2025-03-04', 660, TZ), tag: 'Study', focusMs: 3600000 }], studyGoalMin: 60, habits: [habit()] }, '2025-03-05');
  const v = C.makeView(store, '2025-03-05', TZ);
  for (const [type, day] of [['week', '2025-03-03'], ['monthrev', '2025-03-01'], ['study', '2025-03-01'], ['year', '2025-01-01'], ['habits', '2025-03-01'], ['overview', '2025-03-05'], ['todo', '2025-03-05'], ['goals', '2025-03-01'], ['plans', '2025-03-01']]) {
    const page = P.buildPage(C.pageHeader(type, day), v); assert.ok(page.elements.length > 5, type);
    for (const e of page.elements) for (const k of ['x', 'y']) assert.ok(Number.isFinite(e[k]), type + ' ' + e.id + ' ' + k);
  }
  // an empty journal (no sources connected at all) still renders every page type, with explicit empty states
  const e = fresh(); const ev = C.makeView(e.store, '2025-03-05', TZ);
  for (const type of Object.keys(C.PAGE_TYPES)) assert.ok(P.buildPage(C.pageHeader(type, '2025-03-05'), ev).elements.length > 5, 'empty ' + type);
});
