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
    if (h.trackType && h.trackType !== 'boolean') {
      const v = Number(e.value != null ? e.value : (e.done ? 1 : 0)) || 0;
      return v >= Number(h.target || 1) ? 'complete' : v > 0 ? 'incomplete' : 'unmarked';
    }
    return e.done ? 'complete' : (Number(e.value) > 0 ? 'incomplete' : 'unmarked');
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

  return { SCHEMA_VERSION, REPEATS, ENTRY_STATES, ymd, isDate, addDays, daysBetween, normalizeSchedule, habitScheduled, habitValue, habitState, habitDone, habitIncomplete, habitUnmarked, habitStats, habitHistory, withEntry, withStatus, goalBreakdown, planMigration, newOnly };
});
