/*
 * Sheesh's Lyf Pro — pure business logic.
 *
 * No DOM, no storage, no network. Loaded in the browser as
 * `window.SheeshLyfProCore` (before app.js, so the habit engine in app.js and
 * the Pro UI share ONE implementation of schedules / streaks) and in Node for
 * tests via module.exports.
 *
 *  - habit schedules, occurrences, streaks and consistency
 *  - blended Goal progress (task units vs habit consistency vs streak)
 *  - one-time, idempotent planner that maps the retired Sheesh's Lyf /
 *    Sheesh's Lyf 2 record stores onto the shared Goals / Habits / To-Do stores
 */
(function (global, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (global) global.SheeshLyfProCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const SCHEMA_VERSION = 1;
  const MAX_SCAN_DAYS = 1100;

  /* ------------------------------------------------------------------ dates */
  const pad = n => String(n).padStart(2, '0');
  const ymd = (d = new Date()) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
  const atNoon = key => new Date(key + 'T12:00:00');
  const addDays = (key, n) => { const d = atNoon(key); d.setDate(d.getDate() + n); return ymd(d); };
  const daysBetween = (a, b) => Math.round((atNoon(b) - atNoon(a)) / 86400000);
  const text = v => String(v == null ? '' : v).trim();
  const list = v => (Array.isArray(v) ? v : []);

  /* ----------------------------------------------------------------- habits */
  const REPEATS = ['daily', 'weekly', 'weekdays', 'weekends', 'monthly', 'custom'];

  function normalizeSchedule(schedule, startDate) {
    const s = schedule && typeof schedule === 'object' ? schedule : {};
    const repeat = REPEATS.includes(s.repeat) ? s.repeat : 'daily';
    const days = [...new Set(list(s.days).map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 6))].sort();
    let monthDays = [...new Set(list(s.monthDays).map(Number).filter(n => Number.isInteger(n) && n >= 1 && n <= 31))].sort((a, b) => a - b);
    if (repeat === 'monthly' && !monthDays.length) monthDays = [isDate(startDate) ? Number(startDate.slice(8)) : 1];
    return { repeat, days, monthDays };
  }

  /** Is the habit expected on this calendar date? Honors start date, deadline and schedule. */
  function habitScheduled(h, date) {
    if (!h || !isDate(date)) return false;
    if (h.startDate && date < h.startDate) return false;
    if (h.deadline && date > h.deadline) return false;
    const schedule = h.schedule || { repeat: 'daily', days: [] };
    const weekday = atNoon(date).getDay();
    switch (schedule.repeat) {
      case 'weekly':
      case 'custom': return list(schedule.days).includes(weekday);
      case 'weekdays': return weekday > 0 && weekday < 6;
      case 'weekends': return weekday === 0 || weekday === 6;
      case 'monthly': {
        const dom = Number(date.slice(8));
        const wanted = list(schedule.monthDays).length ? list(schedule.monthDays).map(Number) : [isDate(h.startDate) ? Number(h.startDate.slice(8)) : 1];
        // A "31st" habit falls on the last day of shorter months instead of vanishing.
        const last = new Date(Number(date.slice(0, 4)), Number(date.slice(5, 7)), 0).getDate();
        return wanted.some(d => d === dom || (d > last && dom === last));
      }
      default: return true;
    }
  }

  const habitValue = (h, date) => {
    const e = list(h && h.entries).find(x => x.date === date);
    return Number(e && (e.value != null ? e.value : (e.done ? 1 : 0))) || 0;
  };

  /**
   * Three distinct states per scheduled occurrence:
   *   complete   - the user did it                      (green)
   *   incomplete - the user explicitly said "did not"   (red)
   *   unmarked   - no decision was ever recorded        (brown)
   * Unmarked and incomplete both count as unsuccessful for consistency; only the
   * stored state tells them apart. Records written before this existed have no
   * `status`; they are read through the same legacy rules the app always used
   * (done -> complete, a partial amount -> incomplete, otherwise unmarked), so
   * nothing needs to be rewritten and no history is lost.
   */
  const ENTRY_STATES = new Set(['complete', 'incomplete', 'unmarked']);
  function habitState(h, date) {
    if (!h) return 'unmarked';
    const e = list(h.entries).find(x => x.date === date);
    if (!e) return 'unmarked';
    if (ENTRY_STATES.has(e.status)) return e.status;
    /* An entry that exists is an explicit answer: it is either complete or, when it
       does not reach the target, incomplete. Only a day with no entry is unmarked. */
    if (h.trackType && h.trackType !== 'boolean') {
      const v = Number(e.value != null ? e.value : (e.done ? 1 : 0)) || 0;
      return v >= Number(h.target || 1) ? 'complete' : 'incomplete';
    }
    return e.done ? 'complete' : 'incomplete';
  }
  const habitDone = (h, date) => habitState(h, date) === 'complete';
  const habitIncomplete = (h, date) => habitState(h, date) === 'incomplete';
  const habitUnmarked = (h, date) => habitState(h, date) === 'unmarked';

  /**
   * Occurrence-based statistics.
   *  - eligible  = scheduled days from the start (or first entry) up to today
   *  - today is "pending" until done: it is never counted as missed
   *  - future days are never penalised
   *  - period: 'all' | number of trailing days (7 / 30 / 90)
   */
  function habitStats(h, today = ymd(), period = 'all') {
    const empty = { scheduled: 0, completed: 0, missed: 0, incomplete: 0, unmarked: 0, pending: false, consistency: null, streak: 0, bestStreak: 0, extra: 0, from: '', first: '' };
    if (!h) return empty;
    const entryDates = list(h.entries).filter(e => isDate(e.date)).map(e => e.date).sort();
    let first = h.startDate && isDate(h.startDate) ? h.startDate : (entryDates[0] || today);
    if (entryDates[0] && entryDates[0] < first) first = entryDates[0];
    let from = first;
    if (typeof period === 'number' && period > 0) { const p = addDays(today, -(period - 1)); if (p > from) from = p; }
    const to = h.deadline && isDate(h.deadline) && h.deadline < today ? h.deadline : today;
    if (from > to) return { ...empty, first, from };
    const span = Math.min(daysBetween(from, to), MAX_SCAN_DAYS);
    const start = addDays(to, -span);
    let scheduled = 0, completed = 0, incomplete = 0, unmarked = 0, extra = 0, pending = false;
    for (let i = 0; i <= span; i++) {
      const date = addDays(start, i);
      const sched = habitScheduled(h, date), state = habitState(h, date), done = state === 'complete';
      if (sched) {
        if (date === today && !done) { pending = true; continue; }
        scheduled++; if (done) completed++; else if (state === 'incomplete') incomplete++; else unmarked++;
      } else if (done) extra++;
    }
    // Streaks always look at the whole history, not just the selected period.
    const hist = Math.min(daysBetween(first, to), MAX_SCAN_DAYS);
    const histStart = addDays(to, -hist);
    let run = 0, best = 0;
    for (let i = 0; i <= hist; i++) {
      const date = addDays(histStart, i);
      if (!habitScheduled(h, date)) continue;
      if (habitDone(h, date)) { run++; if (run > best) best = run; }
      else if (date !== today) run = 0;
    }
    let streak = 0;
    for (let i = 0; i <= hist; i++) {
      const date = addDays(to, -i);
      if (!habitScheduled(h, date)) continue;
      if (habitDone(h, date)) streak++;
      else if (date === today) continue;
      else break;
    }
    return { scheduled, completed, incomplete, unmarked, missed: scheduled - completed, pending, extra, first, from,
      consistency: scheduled ? Math.round(completed / scheduled * 100) : null, streak, bestStreak: best };
  }

  /** Trailing calendar for heatmaps: oldest → newest. */
  function habitHistory(h, today = ymd(), days = 84) {
    const out = [];
    for (let i = days - 1; i >= 0; i--) {
      const date = addDays(today, -i);
      out.push({ date, scheduled: habitScheduled(h, date), done: habitDone(h, date), status: habitState(h, date), value: habitValue(h, date) });
    }
    return out;
  }

  /** Set or clear one day of numeric/boolean history. Returns a new entries array (pure). */
  function withEntry(h, date, done, value) {
    return withStatus(h, date, done ? 'complete' : (value != null && Number(value) > 0 ? 'incomplete' : 'unmarked'), value);
  }

  /** Set one day of history to complete / incomplete / unmarked. Pure: returns a new entries array. */
  function withStatus(h, date, status, value) {
    const entries = list(h.entries).filter(e => e.date !== date).map(e => ({ ...e }));
    const target = Number(h.target || 1);
    const state = ENTRY_STATES.has(status) ? status : 'unmarked';
    if (state === 'complete') entries.push({ date, done: true, value: value != null ? Math.max(0, Number(value) || 0) : target, status: 'complete' });
    else if (state === 'incomplete') entries.push({ date, done: false, value: Math.max(0, Number(value) || 0), status: 'incomplete' });
    return entries.sort((a, b) => (a.date < b.date ? -1 : 1));
  }

  /* ------------------------------------------------------------------ goals */
  /**
   * Goal progress is intentionally split into three honest signals:
   *   tasks       completion of finite units (milestones, subgoals, tasks, Tracker chapters)
   *   consistency completed ÷ eligible scheduled occurrences of linked habits
   *   streak      best current streak across linked habits (not a percentage)
   * `overall` averages the components that actually exist.
   */
  function goalBreakdown(taskUnits, habitStatsList) {
    const units = taskUnits && taskUnits.total ? taskUnits : { done: 0, total: 0 };
    const tasks = units.total ? Math.round(units.done / units.total * 100) : null;
    const all = list(habitStatsList);
    const measurable = all.filter(s => s && s.consistency != null);
    const consistency = measurable.length ? Math.round(measurable.reduce((n, s) => n + s.consistency, 0) / measurable.length) : null;
    const streak = all.reduce((n, s) => Math.max(n, (s && s.streak) || 0), 0);
    const parts = [tasks, consistency].filter(v => v != null);
    return {
      tasks, consistency, streak, unitsDone: units.done, unitsTotal: units.total,
      habitCount: all.length,
      scheduled: all.reduce((n, s) => n + ((s && s.scheduled) || 0), 0),
      completed: all.reduce((n, s) => n + ((s && s.completed) || 0), 0),
      missed: all.reduce((n, s) => n + ((s && s.missed) || 0), 0),
      overall: parts.length ? Math.round(parts.reduce((a, b) => a + b, 0) / parts.length) : null
    };
  }

  /* -------------------------------------------------------------- migration */
  const clamp = (s, n) => text(s).slice(0, n);
  const isMirror = id => String(id || '').includes(':lyf:');   // seeded copies of Shyt Lyf data, never user-owned
  const COLORS = ['#0f766e', '#c2410c', '#4338ca', '#b45309', '#be123c', '#0369a1'];

  function monthLogs(records) {
    const logs = new Map();
    for (const r of records) {
      if (!r || r.del || r.k !== 'm' || !r.habit || !r.d) continue;
      const month = String(r.id).slice(-7);
      if (!/^\d{4}-\d{2}$/.test(month)) continue;
      for (const [day, entry] of Object.entries(r.d)) {
        const value = Number(Array.isArray(entry) ? entry[0] : entry) || 0;
        if (!logs.has(r.habit)) logs.set(r.habit, []);
        logs.get(r.habit).push({ date: month + '-' + String(day).padStart(2, '0'), value });
      }
    }
    return logs;
  }

  function mapHabit(r, logs, goalMap, source, index) {
    const days = list(r.days).map(Number).filter(n => n >= 0 && n <= 6);
    const target = Math.max(1, Number(r.target) || 1);
    const start = isDate(r.start) ? r.start : ymd();
    const entries = list(logs.get(r.id)).filter(e => isDate(e.date) && e.value > 0)
      .map(e => ({ date: e.date, done: e.value >= target, value: e.value })).sort((a, b) => (a.date < b.date ? -1 : 1));
    return {
      id: 'mig-' + source + '-' + r.id, title: clamp(r.title, 80) || 'Habit',
      schedule: { repeat: days.length && days.length < 7 ? 'custom' : 'daily', days: days.length < 7 ? days : [], monthDays: [] },
      startDate: start, deadline: '', priority: 'Normal', tag: clamp(list(r.tags)[0], 30),
      trackType: target > 1 || clamp(r.unit, 16) ? 'count' : 'boolean', target, unit: clamp(r.unit, 16),
      icon: '✦', color: r.color || COLORS[index % COLORS.length], entries,
      goalId: r.goal && goalMap.has(r.goal) ? goalMap.get(r.goal) : '', migratedFrom: source
    };
  }

  /**
   * Map old store records to shared-store records. Pure + deterministic:
   * every produced id is `mig-<source>-<oldId>`, so running it twice, or
   * against a partly migrated account, can only ever produce the same ids and
   * callers simply skip ids that already exist (see newOnly).
   */
  function planMigration(lyf1, lyf2) {
    const plan = { habits: [], todos: [], goals: [], goalTasks: [], skipped: 0 };
    const sources = [['l1', list(lyf1)], ['l2', list(lyf2)]];
    for (const [source, all] of sources) {
      const live = all.filter(r => r && typeof r.id === 'string' && !r.del);
      const logs = monthLogs(live);
      const goalMap = new Map();
      const goalKind = source === 'l1' ? 'g' : 'goal';
      for (const g of live.filter(r => r.k === goalKind)) {
        if (isMirror(g.id)) { plan.skipped++; continue; }
        const id = 'mig-' + source + '-' + g.id;
        goalMap.set(g.id, id);
        const steps = list(g.steps).filter(s => s && s.title);
        plan.goals.push({
          id, title: clamp(g.title, 140) || 'Goal', why: clamp(g.why, 400), area: 'Personal development', impact: 'Medium',
          startDate: '', targetDate: isDate(g.due) ? g.due : '', icon: '', banner: '', bannerPosition: 50, color: '#0f766e',
          progress: g.done ? 100 : 0, done: !!g.done, created: Date.now(), subgoals: [], progressHistory: [],
          milestones: steps.map((s, i) => ({ id: 'mig-' + source + '-' + g.id + '-s' + i, title: clamp(s.title, 120), done: !!s.done })),
          migratedFrom: source
        });
      }
      live.filter(r => r.k === 'h' && !isMirror(r.id)).forEach((r, i) => plan.habits.push(mapHabit(r, logs, goalMap, source, i)));
      const taskKind = source === 'l1' ? 't' : 'task';
      for (const t of live.filter(r => r.k === taskKind)) {
        if (isMirror(t.id)) { plan.skipped++; continue; }
        const goalId = t.goal && goalMap.get(t.goal);
        const base = { title: clamp(t.title, 140) || 'Task', notes: clamp(t.note, 2000), due: isDate(t.date) ? t.date : '', dueTime: /^\d\d:\d\d$/.test(t.time || '') ? t.time : '', completed: !!t.done, migratedFrom: source };
        if (goalId) plan.goalTasks.push({ id: 'mig-' + source + '-' + t.id, title: base.title, description: base.notes, date: base.due, done: !!t.done, goalId, subtasks: [], migratedFrom: source });
        else plan.todos.push({ ...base, id: 'mig-' + source + '-' + t.id, priority: t.high ? 'high' : 'none', starred: !!t.high });
      }
      // Sheesh's Lyf 2 plan pages: keep every item as a To-Do carrying its page path.
      const pages = new Map(live.filter(r => r.k === 'p').map(p => [p.id, p]));
      const pathOf = id => { const out = []; for (let p = pages.get(id), n = 0; p && n < 20; p = pages.get(p.parent), n++) out.unshift(p.title); return out.join(' › '); };
      for (const item of live.filter(r => r.k === 'pi' && !isMirror(r.id))) {
        const page = pathOf(item.plan);
        plan.todos.push({ id: 'mig-' + source + '-' + item.id, title: clamp(item.title, 140) || 'Plan item', notes: (page ? 'Plan: ' + page + '\n' : '') + clamp(item.note, 1800),
          due: isDate(item.date) ? item.date : '', dueTime: '', completed: !!item.done, priority: 'none', starred: false, migratedFrom: source });
      }
    }
    return plan;
  }

  /** Keep only items whose ids are not already present. */
  function newOnly(items, existingIds) {
    const have = new Set(existingIds);
    return items.filter(x => !have.has(x.id));
  }

  /* --------------------------------------------------------------- insights */
  /*
   * Insights analytics — pure functions over plain records (no DOM, no storage).
   * Every number the Insights page shows comes from here, so it is testable.
   *
   * Date convention: everything is a LOCAL calendar day ("YYYY-MM-DD", the same
   * convention as ymd()). Timestamps (todo.completedAt, achievement.at, Tracker
   * event.at) are converted with the device's local time — never sliced from an
   * ISO/UTC string — so an evening completion is not shifted to another day.
   *
   * Sources (see docs/LYF_PRO_INSIGHTS_METRICS.md for the full audit):
   *   tasks     To-Dos with completed && completedAt > 0 (not linked to the Tracker)
   *   habits    active (non-archived) habits' dated entries via habitDone()
   *   syllabus  Tracker chapters: last "done" completion event of chapters that are done now
   *   goals     milestone / subgoal / goal-task achievements (goal-tasks that mirror a To-Do
   *             or a habit are skipped: those are already counted as tasks / habits)
   * Nothing is estimated: records without a date are reported as "undated".
   */
  const RANGES = [7, 30, 90];
  const CATS = ['task', 'habit', 'syllabus', 'goal'];
  const CAT_LABEL = { task: 'Tasks', habit: 'Habits', syllabus: 'Syllabus', goal: 'Goal milestones' };
  const dateOfStamp = v => {
    if (v == null || v === '' || v === 0) return '';
    const ms = typeof v === 'number' ? v : Date.parse(v);
    if (!Number.isFinite(ms) || ms <= 0) return '';
    return ymd(new Date(ms));
  };
  const minDate = (a, b) => (!a ? b : !b ? a : a < b ? a : b);
  const eachDay = (from, to) => { const out = []; if (!isDate(from) || !isDate(to) || from > to) return out; for (let d = from, n = 0; d <= to && n < 4000; d = addDays(d, 1), n++) out.push(d); return out; };
  const pct = (a, b) => (b ? Math.round(a / b * 100) : null);
  const clampPct = v => Math.max(0, Math.min(100, Number(v) || 0));

  /** Chapter completion events keyed by chapter id, read from a Progress Records db. */
  function trackerEventsFromDb(db) {
    const map = new Map();
    for (const syllabus of list(db && db.syllabi)) {
      const chapters = syllabus && syllabus.mode === 'subjects' ? list(syllabus.subjects).flatMap(s => list(s && s.chapters)) : list(syllabus && syllabus.chapters);
      for (const c of chapters) if (c && c.id != null) map.set(String(c.id), list(c.events).filter(e => e && typeof e.done === 'boolean'));
    }
    return map;
  }

  /** Window for a selected range. `dataStart` is the first day with any real record. */
  function resolveRange(range, today, dataStart) {
    const all = range === 'all' || !RANGES.includes(Number(range));
    const days = all ? null : Number(range);
    const requested = all ? (dataStart || today) : addDays(today, -(days - 1));
    const from = dataStart && dataStart > requested && dataStart <= today ? dataStart : requested;
    const clipped = from !== requested;
    const out = { key: all ? 'all' : days, all, days: daysBetween(from, today) + 1, requestedDays: days, from, to: today, clipped, prevFrom: '', prevTo: '', hasPrev: false };
    if (!all) { out.prevTo = addDays(requested, -1); out.prevFrom = addDays(requested, -days); out.hasPrev = !!dataStart && dataStart <= out.prevFrom; }
    return out;
  }
  /** Only offer ranges the history can fill: 30d needs >7 days of records, 90d >30. */
  function availableRanges(today, dataStart) {
    const span = dataStart ? daysBetween(dataStart, today) + 1 : 0;
    return [7, ...(span > 7 ? [30] : []), ...(span > 30 ? [90] : []), 'all'];
  }

  /** Split a window into buckets (1 day, or 7-day buckets aligned to the window's end). */
  function bucketDays(from, to, size) {
    const days = eachDay(from, to);
    if (size <= 1) return days.map(d => ({ from: d, to: d, days: [d] }));
    const out = [];
    for (let end = days.length; end > 0; end -= size) out.unshift({ days: days.slice(Math.max(0, end - size), end) });
    return out.map(b => ({ ...b, from: b.days[0], to: b.days[b.days.length - 1] }));
  }

  /** Per-habit eligible days, identical rules to habitStats (today pending ≠ missed). */
  function habitDaily(h, from, to, today = ymd()) {
    if (!h) return [];
    const entryDates = list(h.entries).filter(e => e && isDate(e.date)).map(e => e.date).sort();
    let first = isDate(h.startDate) ? h.startDate : (entryDates[0] || today);
    if (entryDates[0] && entryDates[0] < first) first = entryDates[0];
    const last = isDate(h.deadline) && h.deadline < today ? h.deadline : today;
    const out = [];
    for (const date of eachDay(first > from ? first : from, last < to ? last : to)) {
      const scheduled = habitScheduled(h, date), done = habitDone(h, date);
      if (scheduled && date === today && !done) continue;
      if (scheduled || done) out.push({ date, scheduled, done });
    }
    return out;
  }
  const habitFirst = (h, today) => {
    const entryDates = list(h && h.entries).filter(e => e && isDate(e.date)).map(e => e.date).sort();
    let first = isDate(h && h.startDate) ? h.startDate : (entryDates[0] || '');
    if (entryDates[0] && (!first || entryDates[0] < first)) first = entryDates[0];
    return first && first <= today ? first : '';
  };

  /** Goal progress as a step function over recorded history. */
  function goalValueAt(points, date) {
    let v = null;
    for (const p of points) { if (p.date <= date) v = p.value; else break; }
    return v;
  }
  function goalPoints(g, today) {
    const byDate = new Map();
    for (const x of list(g && g.progressHistory)) if (x && isDate(x.date) && Number.isFinite(Number(x.value)) && x.date <= today) byDate.set(x.date, clampPct(x.value));
    const pts = [...byDate].map(([date, value]) => ({ date, value })).sort((a, b) => (a.date < b.date ? -1 : 1));
    // The goal's real current value closes the series — only when there is recorded history to extend.
    if (pts.length && g && Number.isFinite(Number(g.progress))) { const cur = clampPct(g.progress); const last = pts[pts.length - 1]; if (last.date === today) last.value = cur; else pts.push({ date: today, value: cur, synthetic: true }); }
    return pts;
  }

  const delta = (current, previous, ok, unit = '', unavailable = 'Not enough history yet') => {
    if (!ok || current == null || previous == null) return { available: false, current, previous: null, diff: null, direction: 'none', reason: unavailable };
    const diff = Math.round((current - previous) * 10) / 10;
    return { available: true, current, previous, diff, unit, direction: diff > 0 ? 'up' : diff < 0 ? 'down' : 'flat', reason: '' };
  };

  /**
   * One model for the whole Insights page.
   * input: { today, range, todos, habits(active), goals, goalTasks(by goalId map or array), trackerGroups, trackerEvents(Map) }
   */
  function buildInsights(input) {
    const today = isDate(input.today) ? input.today : ymd();
    const todos = list(input.todos), habits = list(input.habits), goals = list(input.goals), groups = list(input.trackerGroups);
    const events = input.trackerEvents && typeof input.trackerEvents.get === 'function' ? input.trackerEvents : new Map();
    const goalTasks = Array.isArray(input.goalTasks) ? input.goalTasks : [];
    const trackerTodoIds = new Set();
    for (const g of groups) { if (g.subject && g.subject.todo && g.subject.todo.id) trackerTodoIds.add(String(g.subject.todo.id)); for (const c of list(g.chapters)) { if (c.todo && c.todo.id) trackerTodoIds.add(String(c.todo.id)); for (const t of list(c.tasks)) if (t.todo && t.todo.id) trackerTodoIds.add(String(t.todo.id)); } }
    const countedTodos = todos.filter(t => t && !trackerTodoIds.has(String(t.id)));

    /* ---- dated event stream: date -> {task,habit,syllabus,goal} ---- */
    const daily = new Map();
    const bump = (date, cat) => { if (!isDate(date) || date > today) return; let r = daily.get(date); if (!r) daily.set(date, r = { task: 0, habit: 0, syllabus: 0, goal: 0 }); r[cat]++; };
    const start = { task: '', habit: '', syllabus: '', goal: '' };
    let tasksUndated = 0, chaptersUndated = 0;
    for (const t of countedTodos) {
      start.task = minDate(start.task, dateOfStamp(t.created)); start.task = minDate(start.task, dateOfStamp(t.completedAt));
      if (t.completed) { const d = dateOfStamp(t.completedAt); if (d) bump(d, 'task'); else tasksUndated++; }
    }
    for (const h of habits) {
      start.habit = minDate(start.habit, habitFirst(h, today));
      const seen = new Set();
      for (const e of list(h.entries)) if (e && isDate(e.date) && !seen.has(e.date) && habitDone(h, e.date)) { seen.add(e.date); bump(e.date, 'habit'); }
    }
    let chaptersDone = 0, chaptersTotal = 0;
    const subjects = groups.map(g => {
      chaptersDone += g.done || 0; chaptersTotal += g.total || 0;
      let dated = 0;
      for (const c of list(g.chapters)) {
        const evs = events.get(String(c.id)) || [];
        for (const e of evs) start.syllabus = minDate(start.syllabus, dateOfStamp(e.at));
        if (!c.done) continue;
        const lastDone = evs.filter(e => e.done).map(e => dateOfStamp(e.at)).filter(Boolean).sort().pop();
        if (lastDone) { bump(lastDone, 'syllabus'); dated++; } else chaptersUndated++;
      }
      return { name: (g.subject && g.subject.name) || g.syllabusName || 'Syllabus', syllabus: g.syllabusName || '', done: g.done || 0, total: g.total || 0, pct: pct(g.done || 0, g.total || 0), dated };
    });
    const taskById = new Map(goalTasks.map(t => [String(t.id), t]));
    let achievementsTotal = 0; const achievementDates = [];
    for (const g of goals) {
      for (const a of list(g.achievements)) {
        achievementsTotal++;
        const d = dateOfStamp(a && a.at); if (d) { achievementDates.push(d); start.goal = minDate(start.goal, d); }
      }
      const seen = new Set();
      for (const a of list(g.achievements)) {
        if (!a || !['milestone-completion', 'subgoal-completion', 'goal-task-completion'].includes(a.kind) || seen.has(a.id)) continue;
        seen.add(a.id);
        if (a.kind === 'goal-task-completion') { const t = taskById.get(String(a.id).replace(/^complete:goal-task:/, '')); if (t && (t.todoId || t.habitId)) continue; }
        bump(dateOfStamp(a.at), 'goal');
      }
    }
    const dataStart = [start.task, start.habit, start.syllabus, start.goal].reduce(minDate, '');
    const range = resolveRange(input.range, today, dataStart);
    const sumIn = (from, to, cat) => { let n = 0; for (const [d, r] of daily) if (d >= from && d <= to) n += cat ? r[cat] : r.task + r.habit + r.syllabus + r.goal; return n; };
    const prevOk = cat => range.hasPrev && (cat ? !!start[cat] && start[cat] <= range.prevFrom : true);

    /* ---- activity series ---- */
    const size = range.days > 31 ? 7 : 1;
    const buckets = bucketDays(range.from, range.to, size).map(b => {
      const row = { task: 0, habit: 0, syllabus: 0, goal: 0 };
      for (const d of b.days) { const r = daily.get(d); if (r) for (const c of CATS) row[c] += r[c]; }
      return { from: b.from, to: b.to, days: b.days.length, ...row, total: row.task + row.habit + row.syllabus + row.goal };
    });
    const activeCats = CATS.filter(c => sumIn('0000-01-01', today, c) > 0);
    const activity = { bucketSize: size, buckets, cats: activeCats, totals: Object.fromEntries(CATS.map(c => [c, sumIn(range.from, range.to, c)])), total: sumIn(range.from, range.to) };

    /* ---- heatmap (whole weeks, Sunday first, matches the Calendar) ---- */
    const heatDays = Math.min(26 * 7, Math.max(range.days, 28));
    let heatFrom = addDays(today, -(heatDays - 1)); if (range.all && range.from > heatFrom) heatFrom = addDays(today, -27);
    if (range.from < heatFrom) heatFrom = range.from < addDays(today, -(26 * 7 - 1)) ? addDays(today, -(26 * 7 - 1)) : range.from;
    heatFrom = addDays(heatFrom, -atNoon(heatFrom).getDay());
    const cells = eachDay(heatFrom, today).map(date => { const r = daily.get(date) || { task: 0, habit: 0, syllabus: 0, goal: 0 }; const total = r.task + r.habit + r.syllabus + r.goal; return { date, ...r, total, inRange: date >= range.from, weekday: atNoon(date).getDay() }; });
    const maxCell = cells.reduce((n, c) => Math.max(n, c.total), 0);
    const level = n => (!n ? 0 : maxCell <= 4 ? Math.min(4, n) : Math.min(4, Math.max(1, Math.ceil(n / maxCell * 4))));
    cells.forEach(c => { c.level = level(c.total); });
    const heat = { from: heatFrom, to: today, cells, max: maxCell, activeDays: cells.filter(c => c.inRange && c.total > 0).length,
      thresholds: [0, 1, 2, 3, 4].map(l => { const m = cells.filter(c => c.level === l).map(c => c.total); return { level: l, min: m.length ? Math.min(...m) : null, max: m.length ? Math.max(...m) : null }; }) };

    /* ---- habits ---- */
    const habitRows = habits.map(h => {
      const win = habitDaily(h, range.from, range.to, today), prev = range.hasPrev ? habitDaily(h, range.prevFrom, range.prevTo, today) : [];
      const sch = win.filter(x => x.scheduled), done = sch.filter(x => x.done).length;
      const all = habitStats(h, today, 'all');
      const spark = bucketDays(range.from, range.to, range.days > 14 ? 7 : 1).map(b => {
        const set = new Set(b.days), rows = win.filter(x => set.has(x.date) && x.scheduled);
        return { from: b.from, to: b.to, scheduled: rows.length, completed: rows.filter(x => x.done).length, consistency: pct(rows.filter(x => x.done).length, rows.length) };
      });
      const ps = prev.filter(x => x.scheduled);
      return { id: h.id, title: h.title, icon: h.icon || '', color: h.color || '', goalId: h.goalId || '', scheduled: sch.length, completed: done, consistency: pct(done, sch.length),
        prevConsistency: ps.length ? pct(ps.filter(x => x.done).length, ps.length) : null, streak: all.streak, bestStreak: all.bestStreak, spark };
    });
    const habitSched = habitRows.reduce((n, r) => n + r.scheduled, 0), habitDoneN = habitRows.reduce((n, r) => n + r.completed, 0);
    const prevHab = habits.flatMap(h => habitDaily(h, range.prevFrom || '9999-01-01', range.prevTo || '0000-01-01', today)).filter(x => x.scheduled);
    const consBuckets = bucketDays(range.from, range.to, size).map(b => {
      const set = new Set(b.days); let scheduled = 0, completed = 0, perfect = 0;
      const perDay = new Map();
      for (const h of habits) for (const x of habitDaily(h, b.from, b.to, today)) if (x.scheduled && set.has(x.date)) { scheduled++; if (x.done) completed++; const r = perDay.get(x.date) || [0, 0]; r[0]++; if (x.done) r[1]++; perDay.set(x.date, r); }
      for (const r of perDay.values()) if (r[0] && r[0] === r[1]) perfect++;
      return { from: b.from, to: b.to, days: b.days.length, scheduled, completed, perfectDays: perfect, consistency: pct(completed, scheduled) };
    });
    const eligible = habitRows.filter(r => r.scheduled >= 7);
    const bestHabit = eligible.length >= 2 ? eligible.slice().sort((a, b) => b.consistency - a.consistency || b.streak - a.streak)[0] : null;
    const weakHabit = eligible.length >= 2 ? eligible.slice().sort((a, b) => a.consistency - b.consistency)[0] : null;
    const topStreak = habitRows.slice().sort((a, b) => b.streak - a.streak)[0] || null;
    const bestEver = habitRows.reduce((n, r) => Math.max(n, r.bestStreak), 0);
    const habitInfo = { rows: habitRows, buckets: consBuckets, scheduled: habitSched, completed: habitDoneN, consistency: pct(habitDoneN, habitSched),
      prevConsistency: pct(prevHab.filter(x => x.done).length, prevHab.length), best: bestHabit && bestHabit.id !== (weakHabit && weakHabit.id) ? bestHabit : null, weakest: weakHabit && bestHabit && weakHabit.id !== bestHabit.id ? weakHabit : null, topStreak: topStreak && topStreak.streak ? topStreak : null, bestEver };

    /* ---- goals ---- */
    const goalRows = goals.map(g => {
      const pts = goalPoints(g, today), startVal = pts.length ? goalValueAt(pts, addDays(range.from, -1)) : null;
      const recorded = pts.filter(x => !x.synthetic).length;   // the live value closing the series is not a record
      const series = bucketDays(range.from, range.to, size).map(b => ({ from: b.from, to: b.to, value: recorded >= 2 ? goalValueAt(pts, b.to) : null }));
      const cur = clampPct(g.progress);
      const atPrevEnd = range.hasPrev && pts.length ? goalValueAt(pts, range.prevTo) : null;
      return { id: g.id, title: g.title, color: g.color || '', icon: g.icon || '', area: g.area || '', progress: cur, points: recorded, series,
        change: startVal != null && !range.all ? Math.round((cur - startVal) * 10) / 10 : null, hasTrend: recorded >= 2, prevEnd: atPrevEnd,
        achievements: list(g.achievements).filter(a => { const d = dateOfStamp(a && a.at); return d && d >= range.from && d <= range.to; }).length };
    });
    const goalAvg = goals.length ? Math.round(goalRows.reduce((n, r) => n + r.progress, 0) / goals.length) : null;
    const comparable = goalRows.filter(r => r.prevEnd != null);
    const goalInfo = { rows: goalRows, average: goalAvg, comparable: comparable.length,
      prevAverage: comparable.length ? Math.round(comparable.reduce((n, r) => n + r.prevEnd, 0) / comparable.length) : null,
      currentOfComparable: comparable.length ? Math.round(comparable.reduce((n, r) => n + r.progress, 0) / comparable.length) : null,
      withTrend: goalRows.filter(r => r.hasTrend).length };

    /* ---- tasks ---- */
    const open = countedTodos.filter(t => !t.completed), doneAll = countedTodos.filter(t => t.completed);
    const inWin = countedTodos.filter(t => isDate(t.due) && t.due >= range.from && t.due <= range.to);
    const timing = { onTime: 0, late: 0, doneUndated: 0, overdue: 0, upcoming: 0 };
    for (const t of inWin) {
      if (t.completed) { const d = dateOfStamp(t.completedAt); if (!d) timing.doneUndated++; else if (d <= t.due) timing.onTime++; else timing.late++; }
      else if (t.due < today) timing.overdue++; else timing.upcoming++;
    }
    const taskInfo = { completedNow: doneAll.length, open: open.length, overdue: open.filter(t => isDate(t.due) && t.due < today).length, dueToday: open.filter(t => t.due === today).length,
      upcoming: open.filter(t => !(isDate(t.due) && t.due <= today)).length, total: countedTodos.length, dueInRange: inWin.length, timing, undated: tasksUndated,
      completedInRange: activity.totals.task, rate: pct(timing.onTime + timing.late + timing.doneUndated, inWin.length), buckets: buckets.map(b => ({ from: b.from, to: b.to, days: b.days, completed: b.task })),
      linkedToTracker: todos.length - countedTodos.length };

    /* ---- syllabus ---- */
    const sylBuckets = bucketDays(range.from, range.to, size);
    let running = sumIn('0000-01-01', addDays(range.from, -1), 'syllabus');
    const sylCum = sylBuckets.map(b => { for (const d of b.days) running += (daily.get(d) || {}).syllabus || 0; return { from: b.from, to: b.to, cumulative: running }; });
    const syllabusInfo = { done: chaptersDone, total: chaptersTotal, pct: pct(chaptersDone, chaptersTotal), subjects, undated: chaptersUndated, cumulative: sylCum, completedInRange: activity.totals.syllabus, datedTotal: sumIn('0000-01-01', today, 'syllabus') };

    /* ---- weekday pattern (average activity per occurrence of that weekday in the window) ---- */
    const wd = Array.from({ length: 7 }, (_, i) => ({ weekday: i, total: 0, occurrences: 0 }));
    for (const d of eachDay(range.from, range.to)) { const w = wd[atNoon(d).getDay()]; w.occurrences++; const r = daily.get(d); if (r) w.total += r.task + r.habit + r.syllabus + r.goal; }
    wd.forEach(w => { w.average = w.occurrences ? Math.round(w.total / w.occurrences * 10) / 10 : 0; });
    const wdTotal = wd.reduce((n, w) => n + w.total, 0), wdReady = range.days >= 14 && wdTotal >= 10;
    const busiest = wdReady ? wd.slice().sort((a, b) => b.average - a.average)[0] : null;
    const weekdays = { rows: wd, ready: wdReady, busiest: busiest && busiest.average > 0 && wd.filter(w => w.average === busiest.average).length === 1 ? busiest : null };

    /* ---- headline metrics with honest comparisons ---- */
    const prevPeriod = range.hasPrev ? { from: range.prevFrom, to: range.prevTo } : null;
    const metrics = {
      goals: { value: goalAvg, count: goals.length, delta: delta(goalInfo.currentOfComparable, goalInfo.prevAverage, range.hasPrev && comparable.length > 0, ' pts', 'Needs recorded goal progress from before this period'),
        note: comparable.length ? comparable.length + ' of ' + goals.length + ' goals have history for this comparison' : '' },
      habits: { value: habitInfo.consistency, scheduled: habitSched, completed: habitDoneN,
        delta: delta(habitInfo.consistency, habitInfo.prevConsistency, range.hasPrev && start.habit && start.habit <= range.prevFrom && prevHab.length > 0, ' pts', 'Habits need scheduled days in the previous period') },
      tasks: { value: activity.totals.task, delta: delta(activity.totals.task, sumIn(range.prevFrom || '9999-01-01', range.prevTo || '0000-01-01', 'task'), prevOk('task'), '', 'To-Dos older than the previous period are needed') },
      syllabus: { value: syllabusInfo.pct, done: chaptersDone, total: chaptersTotal, inRange: activity.totals.syllabus,
        delta: delta(activity.totals.syllabus, sumIn(range.prevFrom || '9999-01-01', range.prevTo || '0000-01-01', 'syllabus'), prevOk('syllabus'), '', 'Tracker completions are dated only from when they were recorded') },
      streaks: { habit: habitInfo.topStreak, bestEver: habitInfo.bestEver, achievements: achievementDates.filter(d => d >= range.from && d <= range.to).length, achievementsTotal,
        achievementsPrev: range.hasPrev ? achievementDates.filter(d => d >= range.prevFrom && d <= range.prevTo).length : null,
        achievementsDelta: delta(achievementDates.filter(d => d >= range.from && d <= range.to).length, range.hasPrev ? achievementDates.filter(d => d >= range.prevFrom && d <= range.prevTo).length : null, prevOk('goal'), '', 'Achievements are dated only from when they were unlocked') }
    };
    return { today, range, prevPeriod, dataStart, hasAnyData: !!dataStart || goals.length > 0 || habits.length > 0 || todos.length > 0 || chaptersTotal > 0,
      ranges: availableRanges(today, dataStart), activity, heat, habits: habitInfo, goals: goalInfo, tasks: taskInfo, syllabus: syllabusInfo, weekdays, metrics, starts: start };
  }

  return { SCHEMA_VERSION, REPEATS, ENTRY_STATES, ymd, isDate, addDays, daysBetween, normalizeSchedule, habitScheduled, habitValue, habitState, habitDone, habitIncomplete, habitUnmarked, habitStats, habitHistory, withEntry, withStatus, goalBreakdown, planMigration, newOnly,
    insights: { RANGES, CATS, CAT_LABEL, dateOfStamp, eachDay, resolveRange, availableRanges, bucketDays, habitDaily, goalPoints, goalValueAt, trackerEventsFromDb, buildInsights } };
});
