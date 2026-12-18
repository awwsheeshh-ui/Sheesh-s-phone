/*
 * Sheesh's Lyf Pro — Insights analytics.
 *
 * Part 1 exercises the pure engine in web/js/lyf-pro-core.js (date ranges, comparisons,
 * empty history, linked records, chart data). Part 2 drives the real Lyf Pro UI in jsdom
 * to check the dashboard renders real saved data, keeps every existing action reachable,
 * and honours reduced motion / does not replay animation on background refreshes.
 */
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';

const loadCore = () => { const mod = { exports: {} }; new Function('module', readFileSync('web/js/lyf-pro-core.js', 'utf8'))(mod); return mod.exports; };
const core = loadCore(), INS = core.insights;
const TODAY = '2026-03-31';
const at = (date, hour = 12, min = 0) => new Date(`${date}T${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}:00`).getTime();
const day = n => core.addDays(TODAY, n);
const build = (o = {}) => INS.buildInsights({ today: TODAY, range: 30, todos: [], habits: [], goals: [], goalTasks: [], trackerGroups: [], trackerEvents: new Map(), ...o });
const todo = (id, o = {}) => ({ id, title: id, completed: false, completedAt: 0, created: at(day(-100)), due: '', ...o });
const done = (id, date, o = {}) => todo(id, { completed: true, completedAt: at(date), ...o });
const habit = (id, entries, o = {}) => ({ id, title: id, schedule: { repeat: 'daily' }, startDate: day(-100), entries: entries.map(d => ({ date: d, done: true, value: 1 })), ...o });
const range = (a, b) => INS.eachDay(a, b);

/* ------------------------------------------------------------------ dates */
test('timestamps are placed on the LOCAL day, never sliced from UTC', () => {
  assert.equal(INS.dateOfStamp(at('2026-03-05', 23, 30)), '2026-03-05');
  assert.equal(INS.dateOfStamp(at('2026-03-05', 0, 15)), '2026-03-05');
  assert.equal(INS.dateOfStamp(new Date(at('2026-03-05', 23, 59)).toISOString()), '2026-03-05');
  assert.equal(INS.dateOfStamp(0), ''); assert.equal(INS.dateOfStamp(''), ''); assert.equal(INS.dateOfStamp('nonsense'), '');
});

test('ranges: 7/30/90 are inclusive of today and the previous period is the equally long window before it', () => {
  const r = INS.resolveRange(7, TODAY, day(-200));
  assert.deepEqual([r.from, r.to, r.days], [day(-6), TODAY, 7]);
  assert.deepEqual([r.prevFrom, r.prevTo], [day(-13), day(-7)]);
  assert.equal(r.hasPrev, true);
  const r30 = INS.resolveRange(30, TODAY, day(-200));
  assert.equal(core.daysBetween(r30.prevTo, r30.from), 1, 'previous period ends the day before the range starts');
  assert.equal(core.daysBetween(r30.prevFrom, r30.prevTo) + 1, 30);
});

test('ranges: comparison needs history that reaches the start of the previous period', () => {
  assert.equal(INS.resolveRange(30, TODAY, day(-59)).hasPrev, true);
  assert.equal(INS.resolveRange(30, TODAY, day(-58)).hasPrev, false, 'one day short is not enough');
  assert.equal(INS.resolveRange(30, TODAY, '').hasPrev, false, 'no history at all');
  const all = INS.resolveRange('all', TODAY, day(-40));
  assert.equal(all.all, true); assert.equal(all.from, day(-40)); assert.equal(all.hasPrev, false);
  const clipped = INS.resolveRange(90, TODAY, day(-10));
  assert.equal(clipped.clipped, true); assert.equal(clipped.from, day(-10), 'the window never starts before real history');
});

test('only ranges the history can fill are offered', () => {
  assert.deepEqual(INS.availableRanges(TODAY, ''), [7, 'all']);
  assert.deepEqual(INS.availableRanges(TODAY, day(-5)), [7, 'all']);
  assert.deepEqual(INS.availableRanges(TODAY, day(-20)), [7, 30, 'all']);
  assert.deepEqual(INS.availableRanges(TODAY, day(-80)), [7, 30, 90, 'all']);
});

test('buckets are daily up to 31 days and 7-day buckets aligned to today beyond that', () => {
  assert.equal(INS.bucketDays(day(-29), TODAY, 1).length, 30);
  const weekly = INS.bucketDays(day(-89), TODAY, 7);
  assert.equal(weekly[weekly.length - 1].to, TODAY);
  assert.equal(weekly[weekly.length - 1].days.length, 7);
  assert.equal(weekly.reduce((n, b) => n + b.days.length, 0), 90, 'every day is in exactly one bucket');
});

/* ------------------------------------------------------------------ empty */
test('no records → nothing is invented', () => {
  const m = build();
  assert.equal(m.hasAnyData, false);
  assert.deepEqual(m.activity.cats, []); assert.equal(m.activity.total, 0);
  assert.equal(m.metrics.goals.value, null); assert.equal(m.metrics.habits.value, null); assert.equal(m.metrics.syllabus.value, null);
  for (const key of ['goals', 'habits', 'tasks', 'syllabus']) assert.equal(m.metrics[key].delta.available, false, key + ' has no comparison');
  assert.equal(m.heat.activeDays, 0); assert.ok(m.heat.cells.every(c => c.total === 0 && c.level === 0));
  assert.equal(m.weekdays.ready, false); assert.equal(m.weekdays.busiest, null);
  assert.equal(m.habits.best, null);
});

/* ------------------------------------------------------------------ tasks */
test('tasks: counted on the local completion day, reopened and undated To-Dos are not placed on the timeline', () => {
  const m = build({ todos: [
    done('a', day(-1)), done('b', day(-1)), done('late-night', day(-2), { completedAt: at(day(-2), 23, 50) }),
    todo('reopened', { completed: false, completedAt: at(day(-3)) }), done('undated', day(-4), { completedAt: 0 }),
    todo('open-1', { due: day(3) })
  ] });
  const byDay = Object.fromEntries(m.activity.buckets.map(b => [b.from, b.task]));
  assert.equal(byDay[day(-1)], 2); assert.equal(byDay[day(-2)], 1); assert.equal(byDay[day(-3)], 0, 'reopened To-Do is not activity');
  assert.equal(m.metrics.tasks.value, 3); assert.equal(m.tasks.undated, 1, 'undated is reported, not guessed');
});

test('tasks: To-Dos linked to a Tracker chapter are counted under Syllabus only (no double counting)', () => {
  const groups = [{ syllabusName: 'NEET', subject: { name: 'Biology', todo: null }, done: 1, total: 1, chapters: [{ id: 'c1', name: 'Cell', done: true, todo: { id: 'linked-todo' }, tasks: [] }] }];
  const events = new Map([['c1', [{ done: true, at: new Date(at(day(-1))).toISOString(), source: 'todo:linked-todo' }]]]);
  const m = build({ todos: [done('linked-todo', day(-1)), done('plain', day(-1))], trackerGroups: groups, trackerEvents: events });
  assert.equal(m.metrics.tasks.value, 1); assert.equal(m.metrics.syllabus.inRange, 1);
  assert.equal(m.activity.total, 2, 'one task + one chapter, not three');
  assert.equal(m.tasks.linkedToTracker, 1);
});

test('tasks: comparison shows only when To-Dos exist from before the previous period', () => {
  const recent = build({ todos: [done('x', day(-2), { created: at(day(-20)) })] });
  assert.equal(recent.metrics.tasks.delta.available, false); assert.match(recent.metrics.tasks.delta.reason, /older/);
  const old = build({ todos: [done('x', day(-2), { created: at(day(-90)) }), done('y', day(-3)), done('p1', day(-40)), done('p2', day(-45)), done('p3', day(-50))] });
  const d = old.metrics.tasks.delta;
  assert.equal(d.available, true); assert.equal(d.current, 2); assert.equal(d.previous, 3); assert.equal(d.diff, -1); assert.equal(d.direction, 'down');
  assert.deepEqual([old.prevPeriod.from, old.prevPeriod.to], [day(-59), day(-30)]);
});

test('tasks: status now and due-in-range outcomes use real due dates and completion days', () => {
  const m = build({ range: 7, todos: [
    done('on-time', day(-2), { due: day(-1) }), done('late', day(-1), { due: day(-3) }), done('no-date', day(-1), { due: day(-2), completedAt: 0 }),
    todo('overdue', { due: day(-4) }), todo('today', { due: TODAY }), todo('later', { due: day(5) }), todo('none')
  ] });
  assert.deepEqual(m.tasks.timing, { onTime: 1, late: 1, doneUndated: 1, overdue: 1, upcoming: 1 });
  assert.equal(m.tasks.dueInRange, 5); assert.equal(m.tasks.rate, 60);
  assert.equal(m.tasks.overdue, 1); assert.equal(m.tasks.dueToday, 1); assert.equal(m.tasks.upcoming, 2); assert.equal(m.tasks.completedNow, 3);
});

/* ----------------------------------------------------------------- habits */
test('habits: daily consistency per habit equals the existing habitStats engine', () => {
  const h = habit('run', [day(-1), day(-2), day(-4), day(-9), day(-10)], { schedule: { repeat: 'weekdays' }, startDate: day(-20) });
  const win = INS.habitDaily(h, day(-13), TODAY, TODAY).filter(x => x.scheduled);
  const stats = core.habitStats(h, TODAY, 14);
  assert.equal(win.length, stats.scheduled); assert.equal(win.filter(x => x.done).length, stats.completed);
  const m = build({ range: 7, habits: [h] });
  const row = m.habits.rows[0], s7 = core.habitStats(h, TODAY, 7);
  assert.equal(row.consistency, s7.consistency); assert.equal(row.streak, s7.streak);
});

test('habits: today is pending (not missed) until done; future and unscheduled days never count', () => {
  const h = habit('read', [day(-1)], { startDate: day(-1) });
  const pending = build({ range: 7, habits: [h] }).habits;
  assert.equal(pending.scheduled, 1, 'only yesterday is eligible'); assert.equal(pending.consistency, 100);
  const doneToday = build({ range: 7, habits: [habit('read', [day(-1), TODAY], { startDate: day(-1) })] }).habits;
  assert.equal(doneToday.scheduled, 2); assert.equal(doneToday.completed, 2);
  const weekendOnly = build({ range: 7, habits: [habit('w', [], { schedule: { repeat: 'weekends' } })] }).habits;
  assert.ok(weekendOnly.scheduled <= 2);
});

test('habits: comparison compares occurrence-weighted consistency of two equal periods', () => {
  const cur = range(day(-29), day(-15)), prev = range(day(-59), day(-45));
  const m = build({ habits: [habit('h', [...cur, ...prev.slice(0, 5)], { startDate: day(-70) })] });
  const d = m.metrics.habits.delta;
  assert.equal(d.available, true);
  assert.equal(d.previous, Math.round(5 / 30 * 100)); assert.equal(d.current, Math.round(15 / 29 * 100), 'today is still pending, so 29 eligible days');
  const fresh = build({ habits: [habit('h', [day(-1)], { startDate: day(-5) })] });
  assert.equal(fresh.metrics.habits.delta.available, false, 'a 5-day-old habit cannot be compared with last month');
});

test('habits: most consistent / least consistent need ≥2 habits with ≥7 scheduled days', () => {
  const one = build({ range: 30, habits: [habit('a', range(day(-9), TODAY))] });
  assert.equal(one.habits.best, null);
  const two = build({ range: 30, habits: [habit('a', range(day(-9), TODAY)), habit('b', [day(-1), day(-5)])] });
  assert.equal(two.habits.best.id, 'a'); assert.equal(two.habits.weakest.id, 'b');
  const brief = build({ range: 30, habits: [habit('a', [TODAY], { startDate: day(-2) }), habit('b', [], { startDate: day(-2) })] });
  assert.equal(brief.habits.best, null, 'too few scheduled days to call a winner');
});

test('habits: streak context comes from the existing streak engine', () => {
  const h = habit('s', range(day(-4), TODAY), { startDate: day(-10) });
  const m = build({ habits: [h] });
  assert.equal(m.habits.topStreak.streak, core.habitStats(h, TODAY).streak); assert.equal(m.habits.topStreak.streak, 5);
  assert.equal(m.metrics.streaks.habit.id, 's');
});

/* ------------------------------------------------------------------ goals */
test('goals: progress is a step function over recorded history, closed by the real current value', () => {
  const g = { id: 'g1', title: 'G', progress: 60, achievements: [], progressHistory: [{ date: day(-20), value: 10 }, { date: day(-10), value: 30 }, { date: day(-10), value: 40 }] };
  const pts = INS.goalPoints(g, TODAY);
  assert.deepEqual(pts.map(p => [p.date, p.value]), [[day(-20), 10], [day(-10), 40], [TODAY, 60]], 'last value per day wins; today uses the live value');
  assert.equal(INS.goalValueAt(pts, day(-21)), null, 'before the first record there is no value, not zero');
  assert.equal(INS.goalValueAt(pts, day(-15)), 10); assert.equal(INS.goalValueAt(pts, day(-1)), 40);
});

test('goals: a goal with a single record has no trend; change needs a recorded value before the range', () => {
  const single = { id: 's', title: 'S', progress: 50, achievements: [], progressHistory: [{ date: day(-2), value: 50 }] };
  const none = { id: 'n', title: 'N', progress: 0, achievements: [], progressHistory: [] };
  const trended = { id: 't', title: 'T', progress: 70, achievements: [], progressHistory: [{ date: day(-50), value: 20 }, { date: day(-5), value: 70 }] };
  const m = build({ range: 30, goals: [single, none, trended] });
  const row = id => m.goals.rows.find(r => r.id === id);
  assert.equal(row('s').hasTrend, false); assert.equal(row('n').hasTrend, false); assert.equal(row('n').series.every(s => s.value == null), true);
  assert.equal(row('t').hasTrend, true); assert.equal(row('t').change, 50, '70 now vs 20 recorded before the range');
  assert.equal(m.goals.withTrend, 1);
  assert.equal(row('s').change, null, 'no value before the range → no change claimed');
});

test('goals: average comparison uses only goals whose history covers the previous period', () => {
  const g1 = { id: 'a', title: 'A', progress: 80, achievements: [], progressHistory: [{ date: day(-100), value: 20 }, { date: day(-10), value: 80 }] };
  const g2 = { id: 'b', title: 'B', progress: 10, achievements: [], progressHistory: [{ date: day(-3), value: 10 }] };
  const m = build({ range: 30, goals: [g1, g2], todos: [todo('old', { created: at(day(-100)) })] });
  assert.equal(m.metrics.goals.value, 45, 'headline is the live average of all goals');
  const d = m.metrics.goals.delta;
  assert.equal(d.available, true); assert.equal(d.previous, 20); assert.equal(d.current, 80); assert.equal(m.goals.comparable, 1);
  assert.equal(build({ range: 'all', goals: [g1] }).metrics.goals.delta.available, false);
});

/* --------------------------------------------------------------- syllabus */
test('syllabus: chapters are dated by their latest completion event; reopened and undated ones are not invented', () => {
  const groups = [{ syllabusName: 'NEET', subject: { name: 'Biology' }, done: 3, total: 5, chapters: [
    { id: 'c1', done: true, tasks: [] }, { id: 'c2', done: true, tasks: [] }, { id: 'c3', done: true, tasks: [] }, { id: 'c4', done: false, tasks: [] }, { id: 'c5', done: false, tasks: [] }] }];
  const events = new Map([
    ['c1', [{ done: true, at: at(day(-3)) }]],
    ['c2', [{ done: true, at: at(day(-9)) }, { done: false, at: at(day(-8)) }, { done: true, at: at(day(-2)) }]],
    ['c4', [{ done: true, at: at(day(-6)) }, { done: false, at: at(day(-5)) }]]
  ]);
  const m = build({ range: 30, trackerGroups: groups, trackerEvents: events });
  assert.equal(m.syllabus.done, 3); assert.equal(m.syllabus.total, 5); assert.equal(m.syllabus.pct, 60);
  assert.equal(m.syllabus.undated, 1, 'c3 is done but has no event');
  assert.equal(m.syllabus.datedTotal, 2); assert.equal(m.syllabus.completedInRange, 2);
  const last = m.syllabus.cumulative[m.syllabus.cumulative.length - 1];
  assert.equal(last.cumulative, 2, 'cumulative counts dated completions only');
  assert.deepEqual(m.syllabus.subjects.map(s => [s.name, s.done, s.total, s.pct]), [['Biology', 3, 5, 60]]);
});

test('syllabus: events are read from the Progress Records store for both syllabus modes', () => {
  const map = INS.trackerEventsFromDb({ syllabi: [
    { mode: 'subjects', subjects: [{ chapters: [{ id: 1, events: [{ done: true, at: 'x' }, { nonsense: 1 }] }] }] },
    { chapters: [{ id: 'z', events: [{ done: false, at: 'y' }] }, { id: 'none' }] }] });
  assert.equal(map.get('1').length, 1); assert.equal(map.get('z').length, 1); assert.equal(map.get('none').length, 0);
  assert.equal(INS.trackerEventsFromDb(null).size, 0);
});

/* ------------------------------------------------- linked records / goals */
test('goal milestones: tasks that mirror a To-Do or a habit are not counted a second time', () => {
  const g = { id: 'g', title: 'G', progress: 0, progressHistory: [], achievements: [
    { id: 'complete:milestone:m1', kind: 'milestone-completion', title: 'm', at: new Date(at(day(-1))).toISOString() },
    { id: 'complete:subgoal:s1', kind: 'subgoal-completion', title: 's', at: new Date(at(day(-1))).toISOString() },
    { id: 'complete:goal-task:t-own', kind: 'goal-task-completion', title: 't', at: new Date(at(day(-1))).toISOString() },
    { id: 'complete:goal-task:t-todo', kind: 'goal-task-completion', title: 't', at: new Date(at(day(-1))).toISOString() },
    { id: 'complete:goal-task:t-habit', kind: 'goal-task-completion', title: 't', at: new Date(at(day(-1))).toISOString() },
    { id: 'complete:tracker:chapter:c1', kind: 'tracker-completion', title: 'c', at: new Date(at(day(-1))).toISOString() }
  ] };
  const m = build({ goals: [g], goalTasks: [{ id: 't-own', goalId: 'g' }, { id: 't-todo', goalId: 'g', todoId: 'x' }, { id: 't-habit', goalId: 'g', habitId: 'h' }] });
  assert.equal(m.activity.totals.goal, 3, 'milestone + subgoal + own goal-task only');
  assert.equal(m.metrics.streaks.achievementsTotal, 6, 'the achievements tally still counts every unlock');
  assert.equal(m.metrics.streaks.achievements, 6);
});

/* ---------------------------------------------------------------- heatmap */
test('heatmap: intensity follows real daily totals and the legend thresholds describe them', () => {
  const todos = [done('a', day(-1)), done('b', day(-1)), done('c', day(-1)), done('d', day(-1)), done('e', day(-1)), done('f', day(-3))];
  const m = build({ range: 30, todos, habits: [habit('h', [day(-1)], { startDate: day(-5) })] });
  const cell = d => m.heat.cells.find(c => c.date === d);
  assert.equal(cell(day(-1)).total, 6); assert.equal(cell(day(-1)).level, 4);
  assert.equal(cell(day(-3)).total, 1); assert.ok(cell(day(-3)).level >= 1 && cell(day(-3)).level < 4);
  assert.equal(cell(day(-2)).level, 0);
  assert.equal(m.heat.max, 6); assert.equal(m.heat.activeDays, 2);
  assert.equal(core.addDays(m.heat.from, 0), m.heat.from); assert.equal(new Date(m.heat.from + 'T12:00:00').getDay(), 0, 'weeks start on Sunday like the Calendar');
  assert.ok(m.heat.cells.length >= 30 && m.heat.cells.length < 37, 'covers the range plus the rest of its first week');
  assert.equal(cell(day(-35)) ? cell(day(-35)).inRange : false, false, 'days outside the selected range are flagged');
});

test('heatmap: with few events each recorded item is its own level (small numbers are not exaggerated)', () => {
  const m = build({ todos: [done('a', day(-1)), done('b', day(-2)), done('c', day(-2))] });
  const c = d => m.heat.cells.find(x => x.date === d);
  assert.equal(c(day(-1)).level, 1); assert.equal(c(day(-2)).level, 2);
});

/* --------------------------------------------------------------- patterns */
test('weekday pattern appears only with ≥14 days of range and ≥10 completions', () => {
  const few = build({ range: 30, todos: [done('a', day(-1)), done('b', day(-2))] });
  assert.equal(few.weekdays.ready, false);
  const mondays = range(day(-27), TODAY).filter(d => new Date(d + 'T12:00:00').getDay() === 1);
  const many = build({ range: 30, todos: [...mondays.flatMap((d, i) => [done('m' + i + 'a', d), done('m' + i + 'b', d), done('m' + i + 'c', d)]), done('x', day(-1))] });
  assert.equal(many.weekdays.ready, true); assert.equal(many.weekdays.busiest.weekday, 1);
  const occurrences = range(day(-29), TODAY).filter(d => new Date(d + 'T12:00:00').getDay() === 1).length;
  assert.equal(many.weekdays.busiest.average, Math.round((3 * mondays.length + 1) / occurrences * 10) / 10, 'total on that weekday ÷ number of those weekdays in range');
});

test('activity buckets add up to the headline totals and never include future or undated records', () => {
  const m = build({ range: 90, todos: [done('a', day(-1)), done('b', day(-45)), done('future', day(3))], habits: [habit('h', range(day(-6), TODAY), { startDate: day(-10) })] });
  assert.equal(m.activity.bucketSize, 7);
  assert.equal(m.activity.buckets.reduce((n, b) => n + b.total, 0), m.activity.total);
  assert.equal(m.activity.totals.task, 2, 'the future-dated completion is ignored'); assert.equal(m.activity.totals.habit, 7);
  assert.deepEqual(m.activity.cats, ['task', 'habit']);
});

/* -------------------------------------------------------------------- UI */
const PREFIX = 'shytphone:user:123:';
const activeDoms = new Set();
afterEach(() => { for (const dom of activeDoms) { try { dom.window.close(); } catch (_) {} activeDoms.delete(dom); } });
const sleep = ms => new Promise(r => setTimeout(r, ms));

function makeApp({ initial = {}, reduced = false } = {}) {
  const errors = [];
  const virtualConsole = new VirtualConsole(); virtualConsole.on('jsdomError', e => errors.push(e));
  const dom = new JSDOM(readFileSync('web/index.html', 'utf8'), { url: 'https://shytphone.test/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole });
  const { window } = dom; activeDoms.add(dom);
  for (const [k, v] of Object.entries(initial)) window.localStorage.setItem(k, v);
  window.matchMedia = q => ({ matches: reduced && /reduced-motion/.test(q), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  window.Telegram = { WebApp: { initDataUnsafe: { user: { id: 123 } }, ready() {}, expand() {}, BackButton: { show() {}, hide() {}, onClick() {} }, showAlert() {}, Serverless: { call: (name, input, cb) => cb(null, ({ preferences: { data: null, revision: 0 }, goals: { goals: [], tasks: [], revision: 0 }, todos: { data: null, revision: 0 }, notes: { notes: [], updatedAt: 0 }, journal: { entries: [], updatedAt: 0 }, shytlyf: { data: null, updatedAt: 0 } })[name] || { ok: true }) } } };
  window.confirm = () => true; window.alert = () => {}; window.prompt = () => null; window.Capacitor = { Plugins: {} };
  for (const file of ['widget-gallery/registry', 'widget-gallery/data', 'widget-gallery/render', 'widget-gallery/render-connected', 'widget-gallery/runtime', 'widget-gallery/home', 'widget-gallery/ui', 'launcher', 'app', 'music-pro-core', 'music-pro-visualizers', 'music-pro', 'music-pro-ui', 'goals', 'preferences', 'records-model', 'records', 'lyf-pro-core', 'lyf-pro']) window.eval(readFileSync(`web/js/${file}.js`, 'utf8'));
  return { dom, window, errors };
}
const ymdAgo = n => core.addDays(core.ymd(), -n);
const seedStores = () => {
  const goal = { id: 'g-ins', title: 'Learn Physics', why: '', area: 'Academic', impact: 'High', startDate: '', targetDate: '', icon: '⚛', banner: '', bannerPosition: '50% 50%', color: '#4338ca', progress: 60, done: false, created: Date.now() - 90 * 864e5,
    milestones: [], subgoals: [], metric: null, progressHistory: [{ date: ymdAgo(40), value: 10 }, { date: ymdAgo(12), value: 35 }, { date: ymdAgo(3), value: 60 }],
    achievements: [{ id: 'complete:milestone:m1', title: 'Completed m1', kind: 'milestone-completion', at: new Date(Date.now() - 2 * 864e5).toISOString() }] };
  const habitEntries = Array.from({ length: 20 }, (_, i) => ({ date: ymdAgo(i * 2 + 1), done: true, value: 1 }));
  const todos = [{ id: 't1', title: 'Old done', completed: true, completedAt: Date.now() - 864e5, created: Date.now() - 70 * 864e5, due: ymdAgo(2), priority: 'none', subtasks: [], listId: 'personal' },
    { id: 't2', title: 'Overdue', completed: false, completedAt: 0, created: Date.now() - 5 * 864e5, due: ymdAgo(1), priority: 'none', subtasks: [], listId: 'personal' }];
  return {
    [PREFIX + 'shytphone-goals-v1']: JSON.stringify([goal]), [PREFIX + 'shytphone-goal-tasks-v1']: '[]',
    [PREFIX + 'shytphone-todos-v1']: JSON.stringify(todos),
    [PREFIX + 'shytphone-shyt-lyf-v1']: JSON.stringify({ habits: [{ id: 'h-ins', title: 'Stretch', icon: '🧘', color: '#0f766e', schedule: { repeat: 'daily' }, startDate: ymdAgo(60), entries: habitEntries, trackType: 'boolean', target: 1 }] })
  };
};
const openInsights = (d) => { d.querySelector('[data-open="sheeshLyfPro"]').click(); d.querySelector('#lyfProView .lp-dock [data-tab="insights"]').click(); };

test('Insights renders an analytics dashboard from saved data and keeps every existing action', async () => {
  const { window, errors } = makeApp({ initial: seedStores() }); const d = window.document;
  openInsights(d); await sleep(30);
  const q = s => [...d.querySelectorAll('#lyfProView ' + s)];
  assert.equal(q('.lp-head h1')[0].textContent.trim(), 'Insights');
  for (const key of ['activity', 'heat', 'goals', 'habits', 'tasks', 'syllabus', 'patterns']) assert.ok(q(`[data-ins="${key}"]`).length, key + ' section renders');
  assert.ok(q('.ins-svg').length >= 3, 'multiple real charts');
  assert.ok(q('.ins-hc[data-date]').length >= 28, 'heatmap days');
  assert.ok(q('.ins-heat-wrap + .ins-legend .ins-hc').length === 5, 'heatmap legend');
  assert.ok(q('.ins-metric').length === 5);
  // existing actions survive
  const acts = new Set(q('[data-act]').map(b => b.dataset.act + (b.dataset.tab ? ':' + b.dataset.tab : '')));
  for (const a of ['tab:goals', 'tab:habits', 'tab:plans', 'open-tracker', 'link-tracker', 'open-goal', 'open-habit']) assert.ok(acts.has(a), a + ' is still reachable');
  assert.equal(q('.lp-dock button').map(b => b.textContent.trim()).join(), 'To-do,Calendar,Habits,Goals,Insights');
  assert.match(q('[data-ins="goals"]')[0].textContent, /Learn Physics/);
  assert.equal(q('[data-ins="goals"] .ins-row .ins-bar i')[0].style.getPropertyValue('--w'), '60%');
  assert.equal(errors.length, 0, errors.map(e => e.message).join('; '));
});

test('range and category switches update the charts; point selection updates the tooltip without re-rendering', async () => {
  const { window, errors } = makeApp({ initial: seedStores() }); const d = window.document;
  openInsights(d); await sleep(30);
  const q = s => [...d.querySelectorAll('#lyfProView ' + s)];
  const period = () => q('.ins-period')[0].textContent;
  assert.match(period(), /30 days/);
  const bars30 = q('[data-chart="activity"]').length;
  q('[data-act="ins-range"][data-v="7"]')[0].click();
  assert.match(period(), /7 days/); assert.ok(q('[data-chart="activity"]').length < bars30, 'fewer points for a shorter range');
  assert.ok(q('.ins-play').length > 0, 'a range change plays the chart transition');
  assert.equal(q('[data-act="ins-range"][aria-pressed="true"]')[0].dataset.v, '7');
  q('[data-act="ins-cat"][data-v="habit"]')[0].click();
  assert.equal(q('[data-ins="activity"] .ins-line.c-habit').length, 1, 'single category draws an area/line chart');
  const point = q('[data-chart="activity"]')[3]; const sameNode = point;
  point.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  assert.ok(d.querySelector('#lyfProView .ins-tip[data-tip="activity"]').textContent.match(/Habits/));
  assert.ok(sameNode.isConnected && sameNode.classList.contains('sel'), 'selection highlights in place');
  q('[data-act="ins-goal"][data-id="g-ins"]')[0].click();
  assert.ok(q('[data-chart="goals"]').length >= 3, 'inspect one goal: its recorded points');
  q('[data-chart="goals"]')[0].dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  assert.match(q('.ins-tip[data-tip="goals"]')[0].textContent, /Learn Physics/);
  const cell = q('.ins-hc[data-date]').find(c => /[1-9]/.test(c.getAttribute('aria-label').split(': ')[1]));
  cell.click(); assert.match(q('.ins-tip[data-tip="day"]')[0].textContent, /Habits|Tasks/);
  assert.equal(errors.length, 0, errors.map(e => e.message).join('; '));
});

test('goal rows, habit rows, task shortcuts and the tracker link open the existing screens', async () => {
  const { window, errors } = makeApp({ initial: seedStores() }); const d = window.document;
  const go = tabSel => { openInsights(d); return d.querySelector('#lyfProView ' + tabSel); };
  go('[data-ins="goals"] .ins-row[data-act="open-goal"]').click();
  assert.ok(d.querySelector('#lyfProView .lp-goal-dock'), 'goal detail screen opened');
  assert.match(d.querySelector('#lyfProView .lp-page h1').textContent, /Learn Physics/);
  window.SheeshLyfPro.back();
  d.querySelector('#lyfProView [data-ins="habits"] .ins-row[data-act="open-habit"]').click();
  assert.match(d.querySelector('#lyfProView .lp-page h1').textContent, /Stretch/);
  window.SheeshLyfPro.back();
  d.querySelector('#lyfProView .ins-inline [data-act="ins-todo"][data-v="today"]').click();
  assert.equal(d.querySelector('#lyfProView .lp-head h1').textContent.trim(), 'To-do');
  assert.ok(d.querySelector('#lyfProView [data-act="todo-view"][data-v="today"].on'), 'lands on the existing Overdue/Today filter');
  d.querySelector('#lyfProView .lp-dock [data-tab="insights"]').click();
  d.querySelector('#lyfProView [data-act="link-tracker"]').click();
  assert.ok(d.querySelector('#lyfProView .lp-sheet [data-act="link-tracker-goal"]'), '"Link to a goal" now lets you pick the goal from Insights');
  assert.equal(errors.length, 0, errors.map(e => e.message).join('; '));
});

test('count-up settles on the real value; reduced motion shows final values immediately', async () => {
  const motion = makeApp({ initial: seedStores() }); let d = motion.window.document;
  openInsights(d);
  const first = d.querySelector('#lyfProView .ins-metric [data-count]');
  const target = first.dataset.count + first.dataset.suffix;
  await sleep(1000);
  assert.equal(first.isConnected ? first.textContent : d.querySelector('#lyfProView .ins-metric [data-count]').textContent, target, 'animation ends on the true value');
  const calm = makeApp({ initial: seedStores(), reduced: true }); d = calm.window.document;
  openInsights(d);
  for (const el of d.querySelectorAll('#lyfProView .ins-metric [data-count]')) assert.equal(el.textContent, el.dataset.count + el.dataset.suffix, 'no counting animation under reduced motion');
});

test('background data refreshes never replay the animation or move the page', async () => {
  const { window } = makeApp({ initial: seedStores() }); const d = window.document;
  openInsights(d); await sleep(30);
  const page = () => d.querySelector('#lyfProView .lp-page');
  assert.ok(d.querySelectorAll('#lyfProView .ins-play').length > 0, 'entering Insights plays once');
  const before = page();
  window.dispatchEvent(new window.Event('shytphone-data-changed')); await sleep(60);
  assert.equal(page(), before, 'identical data → the DOM is untouched, so running animations are not restarted');
  await sleep(900);   // past the short settle window after entering
  window.ShytphoneTodos.setCompleted(window.ShytphoneTodos.list().find(t => !t.completed).id, true); await sleep(80);
  assert.notEqual(page(), before, 'changed data re-renders');
  assert.equal(d.querySelectorAll('#lyfProView .ins-play').length, 0, 'a data refresh paints the final state only');
  assert.ok(d.querySelectorAll('#lyfProView .ins-svg').length >= 3, 'content is still there');
});

test('empty account: an honest empty state, no charts, nothing fabricated', async () => {
  const { window, errors } = makeApp(); const d = window.document;
  openInsights(d); await sleep(30);
  const text = d.querySelector('#lyfProView .lp-page').textContent;
  assert.match(text, /Nothing to chart yet/);
  assert.equal(d.querySelectorAll('#lyfProView .ins-svg').length, 0); assert.equal(d.querySelectorAll('#lyfProView [data-count]').length, 0);
  for (const a of ['open-tracker']) assert.ok(d.querySelector(`#lyfProView [data-act="${a}"]`));
  assert.ok([...d.querySelectorAll('#lyfProView [data-act="tab"]')].some(b => b.dataset.tab === 'plans'), 'Open Plans remains');
  assert.equal(errors.length, 0, errors.map(e => e.message).join('; '));
});

test('Insights keeps responsive, safe-area and reduced-motion hooks in its stylesheet', () => {
  const css = readFileSync('web/css/lyf-pro.css', 'utf8');
  assert.match(css, /@media\(prefers-reduced-motion:reduce\)\{#lyfProView \.ins-play/);
  assert.match(css, /@media\(max-width:360px\)\{#lyfProView \.ins-metrics/);
  assert.match(css, /#lyfProView \.ins-play \.ins-bar-g/); assert.match(css, /#lyfProView \.ins-play \.ins-line:not\(\.dashed\)/);
  assert.doesNotMatch(css.slice(css.indexOf('Insights analytics dashboard')), /infinite/, 'no battery-draining infinite loops');
});

test('release metadata: module version, loader bundle version and catalog agree', () => {
  const manifest = JSON.parse(readFileSync('store/manifest.json', 'utf8')), app = manifest.apps.find(a => a.id === 'lyf-pro');
  const html = readFileSync('web/index.html', 'utf8');
  assert.equal(app.version, app.platforms.internal.module.version);
  assert.match(html, new RegExp(`data-module-id="lyf-pro" data-bundled-version="${app.version.replace(/\./g, '\\.')}"`));
  assert.ok(app.changelog.some(x => /Insights/.test(x)));
});
