/*
 * Autonomous Journal - pure logic (no DOM, no network, no global state).
 *
 * Loaded in the browser as `window.AutoJournalCore` and in Node for tests.
 *  - timezone-aware date and period maths (weeks, months, leap years)
 *  - normalisation of REAL source records into journal "facts" (idempotent ingest)
 *  - three-state habit mapping that mirrors Sheesh's Lyf Pro
 *  - day / week / month statistics (study target vs achieved, breaks, tasks, goals)
 *  - period renewal (page headers created only when absent)
 *  - manual-edit layer (user elements + modifications of generated elements) and merge
 *  - seeded demo generator (never touches real data; it only produces a source-shaped object)
 *
 * Nothing here writes journal prose. Every number comes from a source record.
 */
(function (global, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (global) global.AutoJournalCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const SCHEMA = 1;
  const MAX_BACKFILL_DAYS = 1830;
  const MIN = 60000;
  const pad = n => String(n).padStart(2, '0');
  const list = v => (Array.isArray(v) ? v : []);
  const text = v => String(v == null ? '' : v).trim();
  const isDay = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
  const isMonth = s => /^\d{4}-\d{2}$/.test(String(s || ''));

  /* ------------------------------------------------------------------ dates */
  const fmtCache = new Map();
  function validTz(tz) { try { new Intl.DateTimeFormat('en-CA', { timeZone: tz }); return !!tz; } catch (_) { return false; } }
  function deviceTz() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch (_) { return 'UTC'; } }
  function parts(ts, tz) {
    let f = fmtCache.get(tz);
    if (!f) { f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }); fmtCache.set(tz, f); }
    const o = {}; for (const p of f.formatToParts(new Date(ts))) o[p.type] = p.value;
    return o;
  }
  /** Calendar date (YYYY-MM-DD) of an instant in the user's timezone. */
  function dayKey(ts, tz) { const p = parts(ts, validTz(tz) ? tz : deviceTz()); return p.year + '-' + p.month + '-' + p.day; }
  function minuteOfDay(ts, tz) { const p = parts(ts, validTz(tz) ? tz : deviceTz()); return Number(p.hour) * 60 + Number(p.minute); }
  const utc = key => { const [y, m, d] = key.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  const fromUtc = ms => { const d = new Date(ms); return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()); };
  const addDays = (key, n) => fromUtc(utc(key) + n * 86400000);
  const daysBetween = (a, b) => Math.round((utc(b) - utc(a)) / 86400000);
  const weekday = key => new Date(utc(key)).getUTCDay(); // 0 = Sunday
  const monthOf = key => key.slice(0, 7);
  const isLeap = y => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const monthLength = ym => { const y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7)); return [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]; };
  const monthStart = ym => ym + '-01';
  const monthEnd = ym => ym + '-' + pad(monthLength(ym));
  const addMonths = (ym, n) => { const y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7)) - 1 + n; const yy = y + Math.floor(m / 12); return yy + '-' + pad(((m % 12) + 12) % 12 + 1); };
  /** First day of the week containing `key`. weekStart: 1 = Monday (default), 0 = Sunday. */
  const weekStartOf = (key, ws = 1) => addDays(key, -((weekday(key) - ws + 7) % 7));
  const eachDay = (from, to) => { const out = []; if (!isDay(from) || !isDay(to) || from > to) return out; for (let d = from, n = 0; d <= to && n < 5000; d = addDays(d, 1), n++) out.push(d); return out; };
  const eachMonth = (from, to) => { const out = []; for (let m = from, n = 0; m <= to && n < 400; m = addMonths(m, 1), n++) out.push(m); return out; };
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const dayLong = key => DOW[weekday(key)] + ', ' + Number(key.slice(8)) + ' ' + MONTHS[Number(key.slice(5, 7)) - 1] + ' ' + key.slice(0, 4);
  const dayShort = key => Number(key.slice(8)) + ' ' + MONTHS[Number(key.slice(5, 7)) - 1].slice(0, 3);
  const rangeLabel = (from, to) => DOW[weekday(from)].slice(0, 3) + ' ' + dayShort(from) + (from.slice(0, 4) !== to.slice(0, 4) ? ' ' + from.slice(0, 4) : '') + ' - ' + DOW[weekday(to)].slice(0, 3) + ' ' + dayShort(to) + ' ' + to.slice(0, 4);
  const monthLabel = ym => MONTHS[Number(ym.slice(5, 7)) - 1] + ' ' + ym.slice(0, 4);
  /** UTC instant for a wall-clock minute-of-day in a timezone (used by the demo generator and tests). */
  function zonedToUtc(key, minute, tz) {
    const guess = utc(key) + minute * MIN;
    const p = parts(guess, validTz(tz) ? tz : deviceTz());
    const asIfUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
    return guess - (asIfUtc - guess);
  }

  /* ------------------------------------------------------------------ misc */
  function hash(v) { const s = typeof v === 'string' ? v : JSON.stringify(v); let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }
  function rng(seed) { let a = typeof seed === 'number' ? seed >>> 0 : parseInt(hash(String(seed)), 36) >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const pct = (a, b) => (b > 0 ? Math.round(a / b * 100) : null);
  const clone = v => JSON.parse(JSON.stringify(v));

  /* ----------------------------------------------------------------- habits
   * Mirrors SheeshLyfProCore (tested against it): green = complete, red =
   * incomplete (explicit), brown = unmarked (no decision). Unmarked is never
   * counted as an explicit "incomplete". */
  const ENTRY_STATES = new Set(['complete', 'incomplete', 'unmarked']);
  function entryState(h, e) {
    if (ENTRY_STATES.has(e && e.status)) return e.status;
    if (h && h.trackType && h.trackType !== 'boolean') {
      const v = Number(e.value != null ? e.value : (e.done ? 1 : 0)) || 0;
      return v >= Number(h.target || 1) ? 'complete' : 'incomplete';
    }
    return e && e.done ? 'complete' : 'incomplete';
  }
  const CODE = { complete: 'c', incomplete: 'i', unmarked: 'u' };
  const STATE = { c: 'complete', i: 'incomplete', u: 'unmarked' };
  function normalizeSchedule(s) {
    const o = s && typeof s === 'object' ? s : {};
    return { repeat: ['daily', 'weekly', 'weekdays', 'weekends', 'monthly', 'custom'].includes(o.repeat) ? o.repeat : 'daily', days: list(o.days).map(Number).filter(n => n >= 0 && n <= 6), monthDays: list(o.monthDays).map(Number).filter(n => n >= 1 && n <= 31) };
  }
  function habitScheduled(h, date) {
    if (!h || !isDay(date)) return false;
    if (h.startDate && date < h.startDate) return false;
    if (h.deadline && date > h.deadline) return false;
    const s = h.schedule || { repeat: 'daily', days: [] }, wd = weekday(date);
    switch (s.repeat) {
      case 'weekly': case 'custom': return list(s.days).includes(wd);
      case 'weekdays': return wd > 0 && wd < 6;
      case 'weekends': return wd === 0 || wd === 6;
      case 'monthly': {
        const dom = Number(date.slice(8)), last = monthLength(monthOf(date));
        const wanted = list(s.monthDays).length ? s.monthDays : [isDay(h.startDate) ? Number(h.startDate.slice(8)) : 1];
        return wanted.some(d => d === dom || (d > last && dom === last));
      }
      default: return true;
    }
  }

  /* ------------------------------------------------------------ subjects */
  const SUBJECT_COLORS = { Biology: '#9db69a', Physics: '#7d9ec0', Chemistry: '#e3a06b', Maths: '#b7a6d4', Mathematics: '#b7a6d4' };
  const FALLBACK_COLORS = ['#d99a9f', '#5b9a9a', '#c9b27c', '#a98f7a', '#8aa7a0'];
  const subjectColor = name => SUBJECT_COLORS[name] || FALLBACK_COLORS[parseInt(hash(name), 36) % FALLBACK_COLORS.length];
  const SUBJECT_ORDER = ['Biology', 'Physics', 'Chemistry'];

  /* ----------------------------------------------------------- normalisers */
  function normHabit(h) {
    const entries = list(h.entries).filter(e => e && isDay(e.date));
    const days = {};
    for (const e of entries) days[e.date] = CODE[entryState(h, e)];
    return {
      meta: { id: String(h.id), title: text(h.title).slice(0, 80) || 'Habit', color: h.color || '', schedule: normalizeSchedule(h.schedule), startDate: isDay(h.startDate) ? h.startDate : '', deadline: isDay(h.deadline) ? h.deadline : '', trackType: h.trackType || 'boolean', target: Number(h.target) || 1, unit: text(h.unit).slice(0, 16), goalId: h.goalId ? String(h.goalId) : '' },
      days
    };
  }
  const toDay = (v, tz) => { if (!v) return ''; if (isDay(v)) return v; const t = typeof v === 'number' ? v : Date.parse(v); return Number.isFinite(t) && t > 0 ? dayKey(t, tz) : ''; };
  function normTodo(t, tz) {
    const completed = !!t.completed;
    const ca = completed ? toDay(t.completedAt, tz) || toDay(t.updated, tz) : '';
    return { id: String(t.id), title: text(t.title).slice(0, 140) || 'Task', created: toDay(t.created, tz), due: isDay(t.due) ? t.due : '', completed, completedAt: ca, priority: t.priority || 'none', sub: [list(t.subtasks).length, list(t.subtasks).filter(x => x && x.done).length] };
  }
  function normPlan(p) { return { id: String(p.id), title: text(p.title).slice(0, 140) || 'Plan', date: isDay(p.date) ? p.date : '', time: /^\d{1,2}:\d{2}$/.test(String(p.time || '')) ? p.time : '', minutes: Number(p.minutes) || 0, done: !!p.done }; }
  function normSession(s, tz) {
    const start = Number(s.start) || 0, focusMs = Math.max(0, Number(s.focusMs) || 0);
    return { id: String(s.id), start, end: Number(s.end) || start + focusMs, tag: text(s.tag).slice(0, 40) || 'Focus', focusMs, offMs: Number.isFinite(Number(s.offMs)) && s.offMs != null ? Math.max(0, Number(s.offMs)) : null, breaks: s.breaks != null && Number.isFinite(Number(s.breaks)) ? Number(s.breaks) : null, completed: s.completed !== false, day: dayKey(start, tz), min: minuteOfDay(start, tz) };
  }
  function normGoal(g, tz) {
    const hist = list(g.progressHistory).filter(p => p && isDay(p.date) && Number.isFinite(Number(p.value))).map(p => ({ d: p.date, v: clamp(Number(p.value), 0, 100) }));
    return {
      id: String(g.id), title: text(g.title).slice(0, 140) || 'Goal', created: toDay(g.created, tz), startDate: isDay(g.startDate) ? g.startDate : '', targetDate: isDay(g.targetDate) ? g.targetDate : '', color: g.color || '',
      done: !!g.done, doneDate: toDay(g.completedAt || g.doneAt, tz), progress: clamp(Number(g.progress) || 0, 0, 100),
      milestones: list(g.milestones).map(m => ({ id: String(m.id), title: text(m.title).slice(0, 100), done: !!m.done, date: toDay(m.completedAt || m.doneAt, tz) })),
      subgoals: list(g.subgoals).map(s => ({ id: String(s.id), title: text(s.title).slice(0, 100), done: !!s.done })),
      hist
    };
  }
  function normTracker(db) {
    const out = [], summary = { chapters: 0, done: 0 };
    for (const syl of list(db && db.syllabi)) {
      const chapters = syl && syl.mode === 'subjects' ? list(syl.subjects).flatMap(s => list(s && s.chapters).map(c => ({ c, subject: text(s.name) }))) : list(syl && syl.chapters).map(c => ({ c, subject: '' }));
      for (const { c, subject } of chapters) {
        if (!c || c.id == null || c.demo) continue; // seeded sample chapters are not real records
        summary.chapters++;
        const evs = list(c.events).filter(e => e && typeof e.done === 'boolean' && e.at);
        if (evs.length ? evs[evs.length - 1].done : c.manualComplete) summary.done++;
        for (const e of evs) out.push({ id: String(c.id) + '@' + e.at, chapter: text(c.name).slice(0, 80), subject, done: !!e.done, at: e.at });
      }
    }
    return { events: out, summary };
  }

  /* ------------------------------------------------------------------ store */
  /** Namespaced key/value store over any Storage-like object. One key per month chunk / page edit. */
  function makeStore(storage, ns) {
    const k = s => ns + ':' + s;
    const cache = new Map();
    return {
      ns, storage,
      get(key) { const kk = k(key); if (cache.has(kk)) return cache.get(kk); let v = null; try { const raw = storage.getItem(kk); v = raw ? JSON.parse(raw) : null; } catch (_) { v = null; } cache.set(kk, v); return v; },
      set(key, value) { const kk = k(key); const s = JSON.stringify(value); storage.setItem(kk, s); cache.set(kk, value); return s.length; },
      del(key) { const kk = k(key); storage.removeItem(kk); cache.set(kk, null); },
      keys(prefix) { const out = [], full = k(prefix || ''); for (let i = 0; i < (storage.length || 0); i++) { const kk = storage.key(i); if (kk && kk.startsWith(full)) out.push(kk.slice(ns.length + 1)); } return out; },
      clearAll() { const ks = this.keys(''); ks.forEach(x => this.del(x)); cache.clear(); return ks.length; },
      forget() { cache.clear(); }
    };
  }
  const newMeta = () => ({ v: SCHEMA, habits: {}, goals: {}, loc: { todos: {}, plans: {}, sessions: {}, tracker: {} }, sources: {}, studyTarget: [], tracker: { chapters: 0, done: 0 }, anchor: '', created: 0 });
  const newChunk = () => ({ v: SCHEMA, hd: {}, td: {}, pl: {}, ss: {}, tr: {} });
  const getMeta = store => { const m = store.get('meta'); return m && m.v ? m : newMeta(); };
  const getChunk = (store, ym) => store.get('facts:' + ym) || newChunk();

  /* ----------------------------------------------------------------- ingest
   * raw = { avail: {habits,goals,todos,plans,sessions,tracker: boolean}, habits, goals, todos, plans, sessions, tracker(db), studyGoalMin }
   * Idempotent: records are keyed by source id and re-written only when their
   * content hash changed. A source that is unavailable is left untouched and
   * flagged; a record that vanished from an available source is flagged removed
   * (never silently deleted from history). */
  function ingest(store, raw, opts) {
    const tz = opts.tz, today = opts.today, nowMs = opts.now || Date.now();
    const meta = getMeta(store), chunks = {}, dirty = new Set();
    const stats = { written: 0, upserts: 0, removed: 0, unchanged: 0 };
    const chunk = ym => chunks[ym] || (chunks[ym] = getChunk(store, ym));
    const touch = ym => dirty.add(ym);
    const avail = raw.avail || {};
    const mark = (src, ok) => { const was = meta.sources[src]; if (!was || was.ok !== ok) { meta.sources[src] = { ok, at: nowMs }; stats.written++; } else if (ok) was.at = was.at; };
    if (!meta.created) { meta.created = nowMs; stats.written++; }

    // habits ---------------------------------------------------------------
    mark('habits', !!avail.habits);
    if (avail.habits) {
      const seen = new Set();
      for (const h of list(raw.habits)) {
        if (!h || h.id == null) continue;
        const n = normHabit(h); seen.add(n.meta.id);
        const dh = hash([n.meta, n.days]), old = meta.habits[n.meta.id];
        if (old && old.dh === dh && !old.removed) { stats.unchanged++; continue; }
        const byMonth = {};
        for (const [d, c] of Object.entries(n.days)) (byMonth[monthOf(d)] = byMonth[monthOf(d)] || {})[d] = c;
        for (const ym of new Set([...(old ? old.months : []), ...Object.keys(byMonth)])) { const c = chunk(ym); if (byMonth[ym]) c.hd[n.meta.id] = byMonth[ym]; else delete c.hd[n.meta.id]; touch(ym); }
        meta.habits[n.meta.id] = { ...n.meta, months: Object.keys(byMonth).sort(), dh, removed: false, seenAt: nowMs };
        stats.upserts++;
      }
      for (const [id, m] of Object.entries(meta.habits)) if (!seen.has(id) && !m.removed) { m.removed = true; m.removedAt = nowMs; stats.removed++; }
    }

    // goals ----------------------------------------------------------------
    mark('goals', !!avail.goals);
    if (avail.goals) {
      const seen = new Set();
      for (const g of list(raw.goals)) {
        if (!g || g.id == null) continue;
        const n = normGoal(g, tz); seen.add(n.id);
        const old = meta.goals[n.id], obs = old ? old.obs : [];
        const prevObs = obs.length ? obs[obs.length - 1].v : null;
        const nextObs = prevObs !== n.progress && (n.hist.length === 0 || n.hist[n.hist.length - 1].v !== n.progress || n.hist[n.hist.length - 1].d !== today) ? obs.concat([{ d: today, v: n.progress }]) : obs;
        const doneObs = old && old.doneObs ? old.doneObs : (n.done ? today : '');
        const rec = { ...n, obs: nextObs, doneObs: n.done ? doneObs : '', removed: false };
        const h = hash(rec);
        if (old && old.h === h) { stats.unchanged++; continue; }
        meta.goals[n.id] = { ...rec, h }; stats.upserts++;
      }
      for (const [id, g] of Object.entries(meta.goals)) if (!seen.has(id) && !g.removed) { g.removed = true; g.h = hash(g); stats.removed++; }
    }

    // generic chunked collections (todos, plans, sessions, tracker) ---------------
    const collection = (src, key, items, anchor, norm) => {
      mark(src, !!avail[src]);
      if (!avail[src]) return;
      const loc = meta.loc[src], seen = new Set();
      for (const it of items) {
        const n = norm(it); if (!n) continue; seen.add(n.id);
        const ym = anchor(n), old = loc[n.id];
        const c = chunk(ym), cur = c[key][n.id];
        if (cur && !cur.rm && old === ym && cur.h === hash({ ...n, h: undefined, rm: undefined })) { stats.unchanged++; continue; }
        if (old && old !== ym) { const oc = chunk(old); delete oc[key][n.id]; touch(old); }
        c[key][n.id] = { ...n, h: hash(n) }; loc[n.id] = ym; touch(ym); stats.upserts++;
      }
      for (const [id, ym] of Object.entries(loc)) {
        if (seen.has(id)) continue;
        const c = chunk(ym), cur = c[key][id];
        if (cur && !cur.rm) { cur.rm = 1; touch(ym); stats.removed++; }
      }
    };
    const anchorOf = d => monthOf(d) || 'undated';
    collection('todos', 'td', list(raw.todos).filter(t => t && t.id != null), n => anchorOf(n.due || n.created || today), t => normTodo(t, tz));
    collection('plans', 'pl', list(raw.plans).filter(p => p && p.id != null), n => anchorOf(n.date || today), normPlan);
    collection('sessions', 'ss', list(raw.sessions).filter(s => s && s.id != null && Number(s.start) > 0), n => anchorOf(n.day), s => normSession(s, tz));
    const tr = avail.tracker ? normTracker(raw.tracker) : { events: [], summary: meta.tracker };
    collection('tracker', 'tr', tr.events, n => anchorOf(toDay(n.at, tz)), e => ({ ...e, day: toDay(e.at, tz) }));
    if (avail.tracker) meta.tracker = tr.summary;

    // study target observations (Re-Focus keeps only the current daily goal) -------
    const gm = raw.studyGoalMin;
    const hist = list(raw.studyGoalHistory);
    if (hist.length && !meta.studyTarget.length) meta.studyTarget = hist.map(x => ({ d: x.d, min: Number(x.min) }));
    if (Number.isFinite(Number(gm)) && Number(gm) > 0) {
      const last = meta.studyTarget[meta.studyTarget.length - 1];
      if (!last || last.min !== Number(gm)) { meta.studyTarget.push({ d: today, min: Number(gm) }); }
    }

    // anchor ----------------------------------------------------------------------
    let first = today;
    const lo = d => { if (isDay(d) && d < first) first = d; };
    Object.values(meta.habits).forEach(h => { lo(h.startDate); (h.months || []).forEach(ym => { const c = chunks[ym] || getChunk(store, ym); Object.keys(c.hd[h.id] || {}).forEach(lo); }); });
    Object.values(meta.goals).forEach(g => { lo(g.created); lo(g.startDate); });
    for (const [ym, c] of Object.entries(chunks)) { Object.values(c.td).forEach(t => lo(t.created)); Object.values(c.pl).forEach(p => lo(p.date)); Object.values(c.ss).forEach(s => lo(s.day)); }
    const floor = addDays(today, -MAX_BACKFILL_DAYS);
    if (first < floor) first = floor;
    if (!meta.anchor || first < meta.anchor) { meta.anchor = first; }

    for (const ym of dirty) { store.set('facts:' + ym, chunks[ym]); stats.written++; }
    const before = store.get('meta');
    if (!before || stats.upserts || stats.removed || stats.written || hash(before) !== hash(meta)) { if (!before || hash(before) !== hash(meta)) { store.set('meta', meta); } }
    stats.written += 0;
    return stats;
  }

  /* ---------------------------------------------------------------- renewal */
  /** Page identities. One page per type and reporting period; ids are deterministic so a page can never be created twice. */
  const PAGE_TYPES = {
    overview: { label: 'Daily overview', period: 'day' }, todo: { label: 'To-do record', period: 'day' },
    habits: { label: 'Habit tracker', period: 'month' }, goals: { label: 'Goals', period: 'month' }, plans: { label: 'Plans & tracker', period: 'month' }, study: { label: 'Study journal', period: 'month' },
    week: { label: 'Weekly review', period: 'week' }, monthrev: { label: 'Monthly review', period: 'month' }, year: { label: 'Yearly overview', period: 'year' }
  };
  function pageHeader(type, key, ws) {
    const per = PAGE_TYPES[type].period;
    let from, to;
    if (per === 'day') { from = to = key; } else if (per === 'week') { from = weekStartOf(key, ws); to = addDays(from, 6); } else if (per === 'month') { from = monthStart(key.slice(0, 7)); to = monthEnd(key.slice(0, 7)); } else { from = key.slice(0, 4) + '-01-01'; to = key.slice(0, 4) + '-12-31'; }
    const pk = per === 'day' ? from : per === 'week' ? from : per === 'month' ? from.slice(0, 7) : from.slice(0, 4);
    return { id: type + ':' + pk, type, key: pk, from, to, label: per === 'day' ? dayLong(from) : per === 'week' ? rangeLabel(from, to) : per === 'month' ? monthLabel(pk) : pk };
  }
  /** Create any missing page headers from the anchor to `today` (inclusive). Idempotent; recovers missed launches. */
  function ensurePages(store, opts) {
    const { today, ws = 1 } = opts, meta = getMeta(store);
    const from = meta.anchor && meta.anchor <= today ? meta.anchor : today;
    const wanted = [];
    for (const d of eachDay(from, today)) { wanted.push(pageHeader('overview', d, ws), pageHeader('todo', d, ws)); }
    for (let w = weekStartOf(from, ws); w <= today; w = addDays(w, 7)) wanted.push(pageHeader('week', w, ws));
    for (const ym of eachMonth(monthOf(from), monthOf(today))) for (const t of ['habits', 'goals', 'plans', 'study', 'monthrev']) wanted.push(pageHeader(t, ym + '-01', ws));
    for (let y = Number(from.slice(0, 4)); y <= Number(today.slice(0, 4)); y++) wanted.push(pageHeader('year', y + '-01-01', ws));
    const byIdx = {}, created = [];
    for (const h of wanted) { const ym = monthOf(h.from); (byIdx[ym] = byIdx[ym] || []).push(h); }
    for (const [ym, hs] of Object.entries(byIdx)) {
      const idx = store.get('idx:' + ym) || { v: SCHEMA, pages: {} };
      let changed = false;
      for (const h of hs) if (!idx.pages[h.id]) { idx.pages[h.id] = { id: h.id, type: h.type, from: h.from, to: h.to, ca: opts.now || Date.now() }; created.push(h.id); changed = true; }
      if (changed) store.set('idx:' + ym, idx);
    }
    return { created };
  }
  /** All page headers of one month index (cheap; used for lazy navigation). */
  function pagesInMonth(store, ym) { const idx = store.get('idx:' + ym); return idx ? Object.values(idx.pages).sort((a, b) => a.from.localeCompare(b.from) || a.id.localeCompare(b.id)) : []; }

  /* ------------------------------------------------------------------- view */
  /** Read-only view over stored facts, as of a given day (the real "today" or a simulated date). */
  function makeView(store, asOf, tz) {
    const meta = getMeta(store), cache = {};
    const chunk = ym => cache[ym] || (cache[ym] = getChunk(store, ym));
    const live = (o) => Object.values(o).filter(x => !x.rm);
    const v = {
      meta, asOf, tz, store,
      source: name => (meta.sources[name] ? !!meta.sources[name].ok : null), // null = never connected
      habitsIn(ym) {
        const a = monthStart(ym), b = monthEnd(ym);
        return Object.values(meta.habits).filter(h => {
          const has = (chunk(ym).hd[h.id] && Object.keys(chunk(ym).hd[h.id]).length) > 0;
          if (has) return true;
          if (h.removed) return false;
          if (h.startDate && h.startDate > b) return false;
          if (h.deadline && h.deadline < a) return false;
          return true;
        });
      },
      habitState(h, date) { const c = chunk(monthOf(date)).hd[h.id]; return STATE[c && c[date]] || 'unmarked'; },
      habitCell(h, date) {
        if (date > asOf) return 'future';
        if (!habitScheduled(h, date)) { const s = this.habitState(h, date); return s === 'complete' ? 'extra' : 'off'; }
        return this.habitState(h, date);
      },
      /** Counts for scheduled days in [from,to] up to asOf. Today is "pending" until done, never a miss. */
      habitStats(h, from, to) {
        let scheduled = 0, complete = 0, incomplete = 0, unmarked = 0, pending = 0;
        for (const d of eachDay(from, to < asOf ? to : asOf)) {
          if (!habitScheduled(h, d)) continue;
          const s = this.habitState(h, d);
          if (d === asOf && s !== 'complete') { pending++; continue; }
          scheduled++; if (s === 'complete') complete++; else if (s === 'incomplete') incomplete++; else unmarked++;
        }
        return { scheduled, complete, incomplete, unmarked, pending, pct: pct(complete, scheduled) };
      },
      todosInMonths(from, to) { const o = []; for (const ym of eachMonth(monthOf(from), monthOf(to))) o.push(...live(chunk(ym).td)); return o; },
      todosOn(day) {
        const tasks = this.todosInMonths(addDays(day, -92), addDays(day, 31)), ids = new Set();
        const rows = { completed: [], missed: [], pending: [], overdue: [], removedCount: 0 };
        for (const t of tasks) {
          if (ids.has(t.id)) continue; ids.add(t.id);
          if (t.created && t.created > day) continue;
          const doneBy = t.completed && t.completedAt && t.completedAt <= day;
          if (t.completed && t.completedAt === day) rows.completed.push(t);
          else if (!doneBy) {
            if (t.due && t.due < day) rows.overdue.push(t);
            else if (t.due === day && day < asOf) rows.missed.push(t);
            else if (t.due === day || !t.due || t.due > day) { if (t.due === day || day === asOf) rows.pending.push(t); }
          }
        }
        return rows;
      },
      dueCountOn(day) { return this.todosInMonths(day, day).filter(t => t.due === day).length; },
      plansOn(day) { return live(chunk(monthOf(day)).pl).filter(p => p.date === day).sort((a, b) => a.time.localeCompare(b.time)); },
      plansIn(ym) { return live(chunk(ym).pl).filter(p => p.date).sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time)); },
      sessionsOn(day) { return live(chunk(monthOf(day)).ss).filter(s => s.day === day).sort((a, b) => a.start - b.start); },
      trackerIn(ym) { return live(chunk(ym).tr).filter(e => e.day).sort((a, b) => a.at.localeCompare(b.at)); },
      targetMinOn(day) { const t = meta.studyTarget; if (!t.length) return null; let cur = t[0].min; for (const x of t) if (x.d <= day) cur = x.min; return cur; },
      goalsAsOf(day) {
        return Object.values(meta.goals).filter(g => !(g.removed && !(g.hist.length || g.obs.length)) && (!g.created || g.created <= day || (g.startDate && g.startDate <= day))).map(g => this.goalOn(g, day));
      },
      goalOn(g, day) {
        const pts = [...g.hist, ...g.obs].sort((a, b) => a.d.localeCompare(b.d));
        let p = null; for (const x of pts) if (x.d <= day) p = x.v;
        const doneDate = g.doneDate || g.doneObs || '';
        const done = g.done && (doneDate ? doneDate <= day : day >= asOf);
        if (done) p = 100;
        else if (p == null && day >= asOf) p = g.progress;
        const ms = g.milestones.map(m => ({ ...m, done: m.done && (m.date ? m.date <= day : day >= asOf) }));
        const delayed = !done && !!g.targetDate && g.targetDate < day;
        return { ...g, asOfProgress: p, asOfDone: done, delayed, milestonesAsOf: ms, history: pts };
      },
      /** Study numbers for any inclusive range of days. */
      study(from, to) {
        const days = {}, bySubject = {}; let totalMs = 0, sessions = 0, offMs = 0, offKnown = 0, breaks = 0, breaksKnown = 0, targetMin = 0, activeDays = 0;
        for (const d of eachDay(from, to > asOf ? asOf : to)) {
          const ss = this.sessionsOn(d), ms = ss.reduce((t, s) => t + s.focusMs, 0), tm = this.targetMinOn(d);
          const subj = {}; ss.forEach(s => { subj[s.tag] = (subj[s.tag] || 0) + s.focusMs; bySubject[s.tag] = (bySubject[s.tag] || 0) + s.focusMs; });
          let off = 0, bk = 0, offOk = false, bkOk = false;
          ss.forEach(s => { if (s.offMs != null) { off += s.offMs; offOk = true; } if (s.breaks != null) { bk += s.breaks; bkOk = true; } });
          days[d] = { day: d, ms, sessions: ss.length, subj, targetMin: tm, offMs: offOk ? off : null, breaks: bkOk ? bk : null, list: ss };
          totalMs += ms; sessions += ss.length; if (ms > 0) activeDays++;
          if (offOk) { offMs += off; offKnown++; } if (bkOk) { breaks += bk; breaksKnown++; }
          if (tm != null) targetMin += tm;
        }
        const targetKnown = Object.values(days).some(x => x.targetMin != null);
        return { days, bySubject, totalMs, sessions, activeDays, offMs: offKnown ? offMs : null, breaks: breaksKnown ? breaks : null, targetMin: targetKnown ? targetMin : null, achievedMin: Math.round(totalMs / MIN), dayCount: Object.keys(days).length };
      },
      dayCounts(day) {
        const t = this.todosOn(day), s = this.study(day, day);
        return { tasksDone: t.completed.length, tasksPending: t.pending.length + t.missed.length, overdue: t.overdue.length, studyMs: s.totalMs };
      }
    };
    return v;
  }

  /** Counts of source records tracked per month (cheap "is anything there?" check). */
  const hasAnyData = meta => Object.keys(meta.habits).length + Object.keys(meta.goals).length + Object.values(meta.loc).reduce((n, o) => n + Object.keys(o).length, 0) > 0;

  /* -------------------------------------------------------------- manual edits
   * Generated elements are NEVER persisted. A page's stored edit record holds only
   *   els  : elements the user created        { id: {...element, u:ts} | {deleted:true,u} }
   *   mods : changes to generated elements    { id: {dx,dy,sx,sy,color,text,hidden,u} }
   * so data refreshes can never erase a user's work, and "restore generated" is
   * simply discarding `mods` (and optionally `els`). */
  const emptyEdit = id => ({ v: SCHEMA, id, rev: 0, u: 0, els: {}, mods: {} });
  const isEdited = e => !!e && (Object.values(e.els || {}).some(x => !x.deleted) || Object.values(e.mods || {}).some(m => m && !m.reset));
  function applyEdits(generated, edit) {
    const mods = (edit && edit.mods) || {}, els = (edit && edit.els) || {}, out = [];
    for (const g of generated) {
      const m = mods[g.id];
      if (!m || m.reset) { out.push(g); continue; }
      if (m.hidden) continue;
      const e = { ...g, userMod: true };
      e.x = g.x + (m.dx || 0); e.y = g.y + (m.dy || 0);
      if (m.sx != null && g.w != null) e.w = g.w * m.sx;
      if (m.sy != null && g.h != null) e.h = g.h * m.sy;
      if (m.color) e.color = m.color;
      if (m.fill) e.fill = m.fill;
      if (m.text != null) { e.text = m.text; e.textDrift = g.text !== m.genText; }
      if (m.size) e.size = m.size;
      out.push(e);
    }
    for (const e of Object.values(els)) if (!e.deleted) out.push({ ...e, user: true });
    return out;
  }
  /** Last-writer-wins per element, so two devices that edited the same page never lose each other's work. */
  function mergeEdits(a, b) {
    if (!a) return b ? clone(b) : null; if (!b) return clone(a);
    const out = emptyEdit(a.id || b.id);
    for (const key of ['els', 'mods']) {
      const ids = new Set([...Object.keys(a[key] || {}), ...Object.keys(b[key] || {})]);
      for (const id of ids) { const x = (a[key] || {})[id], y = (b[key] || {})[id]; out[key][id] = !x ? y : !y ? x : ((x.u || 0) >= (y.u || 0) ? x : y); }
    }
    out.rev = Math.max(a.rev || 0, b.rev || 0) + 1; out.u = Math.max(a.u || 0, b.u || 0);
    return clone(out);
  }

  /* --------------------------------------------------------------- integrity */
  function checkIntegrity(store) {
    const problems = [], meta = store.get('meta');
    if (!meta) return { ok: true, problems, pages: 0, chunks: 0, note: 'empty' };
    if (meta.v !== SCHEMA) problems.push('meta schema ' + meta.v);
    let pages = 0, chunks = 0;
    for (const key of store.keys('idx:')) { const idx = store.get(key); if (!idx || !idx.pages) { problems.push('bad index ' + key); continue; } for (const [id, p] of Object.entries(idx.pages)) { pages++; if (p.id !== id) problems.push('id mismatch ' + id); if (!isDay(p.from) || !isDay(p.to) || p.from > p.to) problems.push('bad range ' + id); } }
    for (const key of store.keys('facts:')) { chunks++; const c = store.get(key); if (!c || typeof c.hd !== 'object') problems.push('bad chunk ' + key); }
    for (const [id, m] of Object.entries(meta.habits)) for (const ym of m.months || []) { const c = store.get('facts:' + ym); if (!c || !c.hd[id]) problems.push('habit days missing ' + id + ' ' + ym); }
    for (const [src, loc] of Object.entries(meta.loc)) { const key = { todos: 'td', plans: 'pl', sessions: 'ss', tracker: 'tr' }[src]; for (const [id, ym] of Object.entries(loc)) { const c = store.get('facts:' + ym); if (!c || !c[key][id]) problems.push(src + ' record missing ' + id); } }
    return { ok: problems.length === 0, problems, pages, chunks };
  }

  /* --------------------------------------------------------- demo generator */
  const DEMO_SCENARIOS = {
    mixed: { label: 'Mixed', base: 0.62, swing: 0.22, slump: 0.18, empty: 0.07, busy: 0.14, quiet: 0.12 },
    steady: { label: 'Steady', base: 0.78, swing: 0.08, slump: 0.04, empty: 0.02, busy: 0.08, quiet: 0.05 },
    slump: { label: 'Slump & recovery', base: 0.42, swing: 0.3, slump: 0.35, empty: 0.14, busy: 0.08, quiet: 0.2 },
    exams: { label: 'Exam crunch', base: 0.68, swing: 0.2, slump: 0.1, empty: 0.04, busy: 0.3, quiet: 0.06 }
  };
  const DEMO_DURATIONS = [30, 90, 180, 365, 730];
  function demoSources(opts) {
    const days = DEMO_DURATIONS.includes(opts.days) ? opts.days : clamp(Number(opts.days) || 365, 7, 730), sc = DEMO_SCENARIOS[opts.scenario] || DEMO_SCENARIOS.mixed;
    const tz = opts.tz, end = opts.end, start = addDays(end, -(days - 1)), r = rng('demo|' + (opts.seed || 1) + '|' + days + '|' + (opts.scenario || 'mixed'));
    const dayList = eachDay(start, end);
    // productivity curve: slow oscillation + slumps + weekly rhythm + gradual change
    const slumps = []; for (let i = 0; i < Math.max(1, Math.round(days / 70)); i++) { const s = Math.floor(r() * days); slumps.push([s, s + 6 + Math.floor(r() * 12)]); }
    const prod = i => { const wd = weekday(dayList[i]); let p = sc.base + sc.swing * Math.sin(i / 23) + 0.1 * (i / days) * (sc.slump > 0.3 ? 1 : 0.6) - (wd === 0 ? 0.14 : wd === 6 ? 0.06 : 0); for (const [a, b] of slumps) if (i >= a && i <= b) p -= sc.slump; return clamp(p, 0.03, 0.97); };
    const weekMul = {}; for (const d of dayList) { const w = weekStartOf(d); if (weekMul[w] == null) { const x = r(); weekMul[w] = x < sc.busy ? 1.55 : x < sc.busy + sc.quiet ? 0.3 : 1; } }
    const emptyDay = {}; dayList.forEach((d, i) => { emptyDay[d] = r() < sc.empty; });

    const habitDefs = [['Wake up by 6:00', 'daily'], ['Revise notes', 'daily'], ['Workout', 'weekly', [1, 3, 5, 6]], ['Read 20 pages', 'weekdays'], ['Drink 2L water', 'daily'], ['Sleep before 11', 'daily'], ['Mock test', 'weekly', [0]], ['Meditate', 'daily'], ['No social media', 'weekdays'], ['Plan tomorrow', 'daily']];
    const habits = habitDefs.map((def, hi) => {
      const first = Math.min(days - 1, hi < 5 ? 0 : Math.floor(r() * days * 0.4)), sd = dayList[first];
      const h = { id: 'demo-h' + hi, title: def[0], schedule: { repeat: def[1], days: def[2] || [] }, startDate: sd, color: '', entries: [] };
      if (hi === 8 && days > 120) h.deadline = dayList[Math.floor(days * 0.7)];
      for (let i = first; i < days; i++) {
        const d = dayList[i]; if (!habitScheduled({ ...h, schedule: normalizeSchedule(h.schedule) }, d)) continue;
        if (emptyDay[d]) continue; // nothing was marked at all
        const x = r(), p = prod(i) * (0.85 + 0.03 * (hi % 4));
        if (x < p) h.entries.push({ date: d, done: true, status: 'complete' });
        else if (x < p + (1 - p) * 0.45) h.entries.push({ date: d, done: false, status: 'incomplete' });
        // else: left unmarked (no entry)
      }
      return h;
    });

    const goalTitles = ['Finish Biology syllabus', 'Physics numericals - 500', 'Chemistry revision round 1', 'Score 600+ in mock', 'Run 5 km', 'Read 12 books', 'Organic reactions sheet', 'Sleep schedule reset', 'Finish PYQ papers', 'Portfolio website'];
    const nGoals = clamp(Math.round(days / 45) + 3, 3, 10);
    const goals = [];
    for (let gi = 0; gi < nGoals; gi++) {
      const c = Math.floor(r() * days * 0.8), createdDay = dayList[c], span = 20 + Math.floor(r() * 140), target = addDays(createdDay, span), roll = r();
      const finishAfter = roll < 0.45 ? Math.floor(span * (0.6 + r() * 0.35)) : roll < 0.65 ? Math.floor(span * (1.1 + r() * 0.5)) : -1; // on time / delayed / never
      const hist = [], steps = 4 + Math.floor(r() * 6); let v = 0, doneDay = '';
      for (let s = 1; s <= steps; s++) {
        const d = addDays(createdDay, Math.floor((finishAfter > 0 ? finishAfter : span * 0.9) * s / steps)); if (d > end) break;
        v = finishAfter > 0 && s === steps ? 100 : Math.min(finishAfter > 0 ? 99 : 90, v + Math.round(100 / steps * (0.5 + r()))); hist.push({ date: d, value: v });
        if (v === 100) doneDay = d;
      }
      const ms = [0, 1, 2, 3].map(k => ({ id: 'm' + k, title: ['Plan', 'Phase 1', 'Phase 2', 'Final push'][k], done: (hist.length ? hist[hist.length - 1].value : 0) >= (k + 1) * 25 - 5, completedAt: undefined }));
      goals.push({ id: 'demo-g' + gi, title: goalTitles[gi % goalTitles.length], created: zonedToUtc(createdDay, 600, tz), startDate: createdDay, targetDate: target, color: '', done: !!doneDay, completedAt: doneDay ? zonedToUtc(doneDay, 1200, tz) : 0, progress: hist.length ? hist[hist.length - 1].value : 0, milestones: ms, subgoals: [0, 1, 2].map(k => ({ id: 's' + k, title: 'Part ' + (k + 1), done: (hist.length ? hist[hist.length - 1].value : 0) > (k + 1) * 30 })), progressHistory: hist });
    }

    const todos = []; let tn = 0;
    dayList.forEach((d, i) => {
      if (emptyDay[d] && r() < 0.8) return;
      const n = Math.round((2 + r() * 4) * (weekMul[weekStartOf(d)] > 1 ? 1.3 : weekMul[weekStartOf(d)] < 1 ? 0.5 : 1));
      for (let k = 0; k < n; k++) {
        const done = r() < prod(i), late = done && r() < 0.18 ? 1 + Math.floor(r() * 4) : 0, cd = addDays(d, late);
        todos.push({ id: 'demo-t' + (tn++), title: ['Solve 30 MCQs', 'Revise chapter notes', 'Submit assignment', 'Call home', 'Clean desk', 'Watch lecture', 'Flashcards', 'Buy stationery', 'Practice diagrams'][Math.floor(r() * 9)], created: zonedToUtc(addDays(d, -Math.floor(r() * 2)), 480, tz), due: d, completed: done && cd <= end, completedAt: done && cd <= end ? zonedToUtc(cd, 900 + Math.floor(r() * 400), tz) : 0, updated: 0, priority: 'none', subtasks: [] });
      }
    });
    const plans = []; let pn = 0;
    dayList.forEach((d, i) => { if (r() < 0.5) { const n = 1 + Math.floor(r() * 3); for (let k = 0; k < n; k++) plans.push({ id: 'demo-p' + (pn++), title: ['Chemistry lab revision', 'Physics test series', 'Biology diagrams', 'Gym', 'Family dinner', 'Library visit'][Math.floor(r() * 6)], date: d, time: pad(7 + Math.floor(r() * 13)) + ':' + (r() < 0.5 ? '00' : '30'), minutes: [30, 45, 60, 90, 120][Math.floor(r() * 5)], done: r() < prod(i) + 0.05 }); } });

    // study: subject mix shifts across the span (phases), different break habits, busy / quiet weeks
    const sessions = []; let sn = 0; const goalHist = []; let goalMin = 120;
    const mix = i => { const ph = Math.floor(i / Math.max(20, days / 5)) % 4; return [[0.6, 0.2, 0.2], [0.2, 0.55, 0.25], [0.2, 0.25, 0.55], [0.34, 0.33, 0.33]][ph]; };
    dayList.forEach((d, i) => {
      if (i % Math.max(30, Math.floor(days / 6)) === 0) { goalMin = clamp(goalMin + (r() < 0.7 ? 30 : -30), 60, 360); goalHist.push({ d, min: goalMin }); }
      if (emptyDay[d]) return;
      const wm = weekMul[weekStartOf(d)], n = Math.round(clamp((prod(i) * 4.2 + r() * 1.2 - 0.6) * wm, 0, 7));
      let cursor = 6 * 60 + Math.floor(r() * 120);
      for (let k = 0; k < n; k++) {
        const m = mix(i), x = r(), subj = x < m[0] ? 'Biology' : x < m[0] + m[1] ? 'Physics' : 'Chemistry', tag = r() < 0.07 ? 'Revision' : subj;
        const focus = 25 + Math.floor(r() * 5) * 15 + (r() < 0.2 ? 30 : 0), breaks = focus >= 60 ? 1 + Math.floor(r() * 3) : Math.floor(r() * 2), brkMin = breaks * [5, 5, 10, 15][Math.floor(r() * 4)];
        if (cursor + focus + brkMin > 23 * 60) break;
        const start = zonedToUtc(d, cursor, tz);
        sessions.push({ id: 'demo-s' + (sn++), start, end: start + (focus + brkMin) * MIN, tag, mode: 'timer', focusMs: focus * MIN, offMs: brkMin * MIN, breaks, completed: r() > 0.08 });
        cursor += focus + brkMin + 10 + Math.floor(r() * 90);
      }
    });
    const tracker = { syllabi: [{ id: 'demo-syl', mode: 'subjects', subjects: ['Biology', 'Physics', 'Chemistry'].map((name, si) => ({ id: 'ds' + si, name, chapters: Array.from({ length: Math.max(3, Math.floor(days / 40)) }, (_, ci) => { const at = dayList[Math.min(days - 1, Math.floor((ci + 1) * days / (Math.max(3, Math.floor(days / 40)) + 1) + si * 3))]; const fin = r() < 0.8; return { id: 'dc' + si + '-' + ci, name: 'Chapter ' + (ci + 1), events: fin ? [{ done: true, at: at + 'T12:00:00.000Z' }] : [], manualComplete: fin }; }) })) }] };
    return { avail: { habits: true, goals: true, todos: true, plans: true, sessions: true, tracker: true }, habits, goals, todos, plans, sessions, tracker, studyGoalMin: goalMin, studyGoalHistory: goalHist, range: { from: start, to: end, days } };
  }

  return {
    SCHEMA, MAX_BACKFILL_DAYS, PAGE_TYPES, DEMO_SCENARIOS, DEMO_DURATIONS, MONTHS, DOW, SUBJECT_ORDER,
    validTz, deviceTz, dayKey, minuteOfDay, addDays, daysBetween, weekday, monthOf, isLeap, monthLength, monthStart, monthEnd, addMonths, weekStartOf, eachDay, eachMonth, dayLong, dayShort, rangeLabel, monthLabel, zonedToUtc, isDay, isMonth,
    hash, rng, clamp, pct, clone, subjectColor,
    entryState, habitScheduled, normalizeSchedule, normHabit, normTodo, normPlan, normSession, normGoal, normTracker,
    makeStore, getMeta, getChunk, ingest, pageHeader, ensurePages, pagesInMonth, makeView, hasAnyData,
    emptyEdit, isEdited, applyEdits, mergeEdits, checkIntegrity, demoSources
  };
});
