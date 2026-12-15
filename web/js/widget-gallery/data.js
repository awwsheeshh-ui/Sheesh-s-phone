/*
 * Widget Gallery — pure time maths + Existing App Data Adapters.
 *
 * The adapters never own data. To-do, Habits, Goals and Syllabus Tracker keep
 * their own stores; widgets read them (or call the apps' public APIs to
 * change them), so removing a widget can never delete source data.
 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) { root.WidgetGallery = root.WidgetGallery || {}; Object.assign(root.WidgetGallery, api); }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  /* =================================================================== time */
  const p2 = n => String(n).padStart(2, '0');
  const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  /** Local date → 'YYYY-MM-DD' (the format the to-do / habit apps store). */
  const ymd = d => d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());

  /** Custom date format: EEEE EEE d dd MMMM MMM MM M yyyy yy. Text in [brackets] is literal. */
  function formatDate(date, pattern) {
    const tokens = { EEEE: DAY_NAMES[date.getDay()], EEE: DAY_NAMES[date.getDay()].slice(0, 3), MMMM: MONTH_NAMES[date.getMonth()], MMM: MONTH_NAMES[date.getMonth()].slice(0, 3), yyyy: String(date.getFullYear()), yy: String(date.getFullYear()).slice(2), MM: p2(date.getMonth() + 1), M: String(date.getMonth() + 1), dd: p2(date.getDate()), d: String(date.getDate()) };
    return String(pattern || '').replace(/\[([^\]]*)\]|EEEE|EEE|MMMM|MMM|yyyy|yy|MM|M|dd|d/g, (m, lit) => lit !== undefined ? lit : tokens[m]);
  }
  const DATE_PRESETS = { short: 'EEE d', long: 'EEE, d MMM', day: 'd', iso: 'yyyy-MM-dd' };
  const COUNTDOWN_DATE = { long: 'EEE, d MMM yyyy', short: 'd MMM', numeric: 'dd/MM/yyyy', iso: 'yyyy-MM-dd' };

  function timeParts(date, hour12) {
    const h = date.getHours();
    const hh = hour12 ? (h % 12 || 12) : h;
    return { h: hh, hh: hour12 ? String(hh) : p2(hh), mm: p2(date.getMinutes()), ss: p2(date.getSeconds()), ampm: h < 12 ? 'AM' : 'PM' };
  }

  /** Percent of the local day / week / month / year that has elapsed, on the user's own calendar. */
  function timeProgress(now, weekStart) {
    now = now || new Date();
    const wsDay = { sunday: 0, monday: 1, saturday: 6 }[weekStart || 'monday'];
    const mk = (start, end, label) => {
      const total = end - start, el = Math.min(Math.max(now - start, 0), total);
      return { label, pct: total ? el / total * 100 : 0, elapsed: el, remaining: total - el, start, end };
    };
    // new Date(y,m,d) is local midnight, so DST days (23/25 h) are measured correctly.
    const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const dayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const back = (dayStart.getDay() - wsDay + 7) % 7;
    const weekStartD = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back);
    const weekEndD = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back + 7);
    return {
      day: mk(dayStart, dayEnd, 'Day'),
      week: mk(weekStartD, weekEndD, 'Week'),
      month: mk(new Date(now.getFullYear(), now.getMonth(), 1), new Date(now.getFullYear(), now.getMonth() + 1, 1), MONTH_NAMES[now.getMonth()]),
      year: mk(new Date(now.getFullYear(), 0, 1), new Date(now.getFullYear() + 1, 0, 1), String(now.getFullYear()))
    };
  }
  function humanRemaining(ms) {
    const m = Math.max(0, Math.floor(ms / 60000)), d = Math.floor(m / 1440), h = Math.floor(m % 1440 / 60), mi = m % 60;
    return d >= 1 ? d + 'd ' + h + 'h' : h >= 1 ? h + 'h ' + p2(mi) + 'm' : mi + 'm';
  }

  /** Parse the date-picker value as local time ('YYYY-MM-DD' or 'YYYY-MM-DDTHH:mm'). */
  function parseLocal(text) {
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(String(text || '').trim());
    if (!m) { const t = Date.parse(text); return Number.isNaN(t) ? null : new Date(t); }
    return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
  }
  /** Calendar days between today and the target day (DST-safe: counts local calendar dates, not 24 h blocks). */
  function calendarDays(now, target) {
    return Math.round((Date.UTC(target.getFullYear(), target.getMonth(), target.getDate()) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
  }
  function countdown(dateText, now, startText) {
    now = now || new Date();
    const target = parseLocal(dateText);
    if (!target) return { valid: false, days: 0, weeks: 0, rest: 0, past: false, today: false, pct: 0 };
    const days = calendarDays(now, target);
    const ms = target - now;
    const start = parseLocal(startText) || null;
    let pct = 0;
    if (start && target > start) pct = Math.min(1, Math.max(0, (now - start) / (target - start)));
    return { valid: true, target, ms, days: Math.abs(days), signed: days, weeks: Math.floor(Math.abs(days) / 7), rest: Math.abs(days) % 7, past: days < 0, today: days === 0, hours: Math.max(0, Math.floor(ms / 3600000)), pct };
  }

  /* ----------------------------------------------------------- quote rotation */
  function hash32(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  /** Same input → same quote, on the home screen, in the preview and in the Android widget. */
  function pickQuote(quotes, opts, now, seed) {
    let pool = quotes || [];
    if (opts.favOnly && pool.some(q => q.fav)) pool = pool.filter(q => q.fav);
    if (!pool.length) return null;
    const mins = Number(opts.rotate) || 0;
    const slot = mins ? Math.floor((now.getTime() - now.getTimezoneOffset() * 60000) / (mins * 60000)) : 0;
    const idx = opts.order === 'sequential' ? slot % pool.length : (Math.imul((slot + 1) >>> 0, 2654435761) ^ hash32(String(seed || ''))) >>> 0;
    return pool[(opts.order === 'sequential' ? idx : idx % pool.length)];
  }

  /* ================================================================ adapters */
  const hasDom = typeof document !== 'undefined' && root && root.localStorage;
  function scopePrefix() {
    const id = Number(root && root.Telegram && root.Telegram.WebApp && root.Telegram.WebApp.initDataUnsafe && root.Telegram.WebApp.initDataUnsafe.user && root.Telegram.WebApp.initDataUnsafe.user.id) || 0;
    return id > 0 ? 'shytphone:user:' + id + ':' : 'shytphone:guest:';
  }
  const rawGet = (key) => { try { return root.localStorage.getItem(scopePrefix() + key); } catch (_) { return null; } };
  const readJson = (key, fallback) => { try { const v = JSON.parse(rawGet(key)); return v == null ? fallback : v; } catch (_) { return fallback; } };

  const SOURCE_KEYS = ['shytphone-todos-v1', 'shytphone-todo-lists-v1', 'shytphone-shyt-lyf-v1', 'shytphone-goals-v1', 'shytphone-goal-tasks-v1', 'progress-records-v1'];
  const listeners = new Set();
  let watchTimer = 0, lastSig = '';
  function signature() { return SOURCE_KEYS.map(k => { const v = rawGet(k) || ''; return v.length + ':' + hash32(v); }).join('|'); }
  function notify(source) { listeners.forEach(fn => { try { fn(source || 'any'); } catch (_) {} }); }
  /** Subscribe to changes made by the source apps (event hook + a cheap storage fingerprint poll). */
  function onDataChange(fn) {
    listeners.add(fn);
    if (!watchTimer && hasDom) {
      lastSig = signature();
      watchTimer = root.setInterval(() => { const s = signature(); if (s !== lastSig) { lastSig = s; notify('storage'); } }, 1500);
      root.addEventListener('shytphone-data-changed', () => { lastSig = signature(); notify('event'); });
      root.addEventListener('storage', () => { const s = signature(); if (s !== lastSig) { lastSig = s; notify('storage'); } });
    }
    return () => listeners.delete(fn);
  }

  const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
  const dueDate = (t) => { if (!t.due) return null; const d = parseLocal(String(t.due).length <= 10 ? t.due + 'T00:00' : t.due); return d; };

  /* ---------------------------------------------------------------- to-do */
  const todo = {
    lists() { return readJson('shytphone-todo-lists-v1', [{ id: 'personal', name: 'Personal', color: '#c7b8f3' }]).filter(l => l && l.id); },
    all() {
      const api = root.ShytphoneTodos;
      const raw = api && api.list ? api.list() : readJson('shytphone-todos-v1', []);
      return Array.isArray(raw) ? raw : [];
    },
    read(opts) {
      opts = opts || {};
      const today = startOfToday(), tomorrow = new Date(today.getTime() + 86400000);
      const all = this.all().filter(t => t && (opts.listId === 'all' || !opts.listId || t.listId === opts.listId));
      const open = all.filter(t => !t.completed);
      const pick = {
        today: t => { const d = dueDate(t); return !d || d < tomorrow; },
        overdue: t => { const d = dueDate(t); return !!d && d < today; },
        upcoming: t => { const d = dueDate(t); return d && d >= tomorrow; },
        starred: t => !!t.starred,
        all: () => true
      }[opts.filter || 'all'] || (() => true);
      const rank = { high: 0, medium: 1, low: 2, none: 3 };
      const byDue = (a, b) => ((dueDate(a) || 9e15) - (dueDate(b) || 9e15));
      const sorter = opts.sort === 'alpha' ? (a, b) => String(a.title || '').localeCompare(String(b.title || ''))
        : opts.sort === 'due' ? byDue : (a, b) => byDue(a, b) || (rank[a.priority || 'none'] - rank[b.priority || 'none']);
      const tasks = open.filter(pick).sort(sorter);
      const doneToday = all.filter(t => t.completed && Number(t.completedAt) >= today.getTime()).length;
      const lists = this.lists();
      const listOf = t => lists.find(l => l.id === t.listId) || {};
      const groupOf = t => { const d = dueDate(t); return !d ? 'No date' : d < today ? 'Previous' : d < tomorrow ? 'Today' : 'Upcoming'; };
      const mapped = tasks.map(t => ({
        id: t.id, title: String(t.title || 'Untitled'), due: t.due || '', dueISO: dueDate(t) ? dueDate(t).getTime() : 0,
        overdue: !!(dueDate(t) && dueDate(t) < today), priority: t.priority || 'none', starred: !!t.starred,
        color: listOf(t).color || '', listName: listOf(t).name || '', group: groupOf(t),
        subs: (Array.isArray(t.subtasks) ? t.subtasks : []).slice(0, 12).map(x => ({ text: String(x.text || x.title || ''), done: !!x.done })).filter(x => x.text)
      }));
      const justDone = opts.doneStyle === 'hide' ? [] : all.filter(t => t.completed && Number(t.completedAt) >= today.getTime()).slice(0, 3).map(t => ({ id: t.id, title: String(t.title || 'Untitled'), done: true, due: t.due || '', subs: [], group: 'Today' }));
      return { tasks: mapped, justDone, remaining: tasks.length, doneToday, total: tasks.length + doneToday, empty: !all.length, readAt: Date.now() };
    },
    toggle(id) {
      const api = root.ShytphoneTodos; if (!api) return false;
      const t = api.list().find(x => x.id === id); if (!t) return false;
      if (api.setCompleted) return api.setCompleted(id, !t.completed);
      api.update(id, { completed: !t.completed, completedAt: !t.completed ? Date.now() : 0 }); return true;
    },
    add(title, opts) {
      const api = root.ShytphoneTodos; title = String(title || '').trim();
      if (!api || !title) return false;
      opts = opts || {};
      const partial = { title, due: /^\d{4}-\d{2}-\d{2}$/.test(opts.due || '') ? opts.due : (opts.due === '' ? '' : ymd(new Date())) };
      if (opts.listId && opts.listId !== 'all') partial.listId = opts.listId;
      if (['high', 'medium', 'low'].includes(opts.priority)) partial.priority = opts.priority;
      if (opts.notes) partial.notes = String(opts.notes).slice(0, 500);
      api.create(partial); return true;
    },
    /** Pull the latest tasks from the To-Do app's own storage (cloud sync when available). */
    refresh(done) {
      const api = root.ShytphoneTodos; let called = false;
      const finish = ok => { if (called) return; called = true; try { notify('todo'); } catch (_) {} done && done(ok); };
      if (api && typeof api.ensureLoaded === 'function') {
        try { api.ensureLoaded(() => finish(true)); } catch (_) { finish(false); }
        root.setTimeout(() => finish(true), 4000);   // offline: the local copy is already current
      } else finish(!!api);
    }
  };

  /* --------------------------------------------------------------- habits */
  function habitScheduled(h, date) {
    const schedule = h.schedule || { repeat: 'daily', days: [] }, wd = new Date(date + 'T12:00:00').getDay();
    if (h.startDate && date < h.startDate || h.deadline && date > h.deadline) return false;
    if (schedule.repeat === 'weekly' || schedule.repeat === 'custom') return (schedule.days || []).includes(wd);
    if (schedule.repeat === 'weekdays') return wd > 0 && wd < 6;
    if (schedule.repeat === 'weekends') return wd === 0 || wd === 6;
    return true;
  }
  const habitValue = (h, date) => { const e = (h.entries || []).find(x => x.date === date); return Number(e && (e.value != null ? e.value : (e.done ? 1 : 0))) || 0; };
  const habitDone = (h, date) => h.trackType === 'boolean' || !h.trackType ? !!(h.entries || []).find(x => x.date === date && x.done) : habitValue(h, date) >= Number(h.target || 1);
  function habitStreak(h) {
    let count = 0; const d = new Date();
    for (let i = 0; i < 366; i++, d.setDate(d.getDate() - 1)) {
      const key = ymd(d); if (!habitScheduled(h, key)) continue;
      if (habitDone(h, key)) count++; else if (i > 0) break;
    }
    return count;
  }
  const habit = {
    all() { const api = root.ShytphoneHabits; if (api && api.list) return api.list(); const d = readJson('shytphone-shyt-lyf-v1', {}); return Array.isArray(d.habits) ? d.habits : []; },
    read(opts) {
      opts = opts || {}; const today = ymd(new Date());
      let hs = this.all().filter(h => h && !h.archived && habitScheduled(h, today));
      if (opts.habitIds && opts.habitIds.length) hs = hs.filter(h => opts.habitIds.includes(h.id));
      const week = []; for (let i = 6; i >= 0; i--) { const d = new Date(); d.setDate(d.getDate() - i); week.push(ymd(d)); }
      const habits = hs.map(h => ({
        id: h.id, title: String(h.title || 'Habit'), color: /^#[0-9a-f]{3,8}$/i.test(h.color || '') ? h.color : '', done: habitDone(h, today),
        value: habitValue(h, today), target: Number(h.target || 1), unit: h.unit || '', numeric: !!h.trackType && h.trackType !== 'boolean', streak: habitStreak(h),
        week: week.map(d => habitScheduled(h, d) ? (habitDone(h, d) ? 1 : 0) : -1)
      }));
      return { habits, done: habits.filter(h => h.done).length, total: habits.length, weekDays: week.map(d => new Date(d + 'T12:00:00').getDay()) };
    },
    list() { return this.all().filter(h => h && !h.archived).map(h => ({ id: h.id, title: String(h.title || 'Habit') })); },
    toggle(id) { const api = root.ShytphoneHabits; return !!(api && api.toggleToday && api.toggleToday(id)); }
  };

  /* ---------------------------------------------------------------- goals */
  const goal = {
    all() { const g = readJson('shytphone-goals-v1', []); return Array.isArray(g) ? g : []; },
    list() { return this.all().map(g => ({ id: g.id, title: String(g.title || 'Goal') })); },
    read(opts) {
      opts = opts || {};
      let gs = this.all();
      if (opts.goalIds && opts.goalIds.length) gs = gs.filter(g => opts.goalIds.includes(g.id));
      else gs = gs.filter(g => !g.done).concat(gs.filter(g => g.done)).slice(0, 6);
      const goals = gs.map(g => {
        const ms = Array.isArray(g.milestones) ? g.milestones : [];
        const next = ms.find(m => !m.done);
        return {
          id: g.id, title: String(g.title || 'Goal'), progress: Math.max(0, Math.min(100, Math.round(Number(g.progress) || 0))), done: !!g.done,
          color: /^#[0-9a-f]{3,8}$/i.test(g.color || '') ? g.color : '', target: g.targetDate || '',
          milestones: { done: ms.filter(m => m.done).length, total: ms.length, steps: ms.slice(0, 8).map(m => ({ title: String(m.title || ''), done: !!m.done })), next: next ? String(next.title || '') : '' },
          banner: /^data:image\/(?:png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(String(g.banner || '')) ? g.banner : '', icon: String(g.icon || '').slice(0, 4),
          achievements: (Array.isArray(g.achievements) ? g.achievements : []).slice(-4).reverse().map(a => ({ title: String(a.title || ''), at: a.at || '' }))
        };
      });
      return { goals, total: this.all().length };
    }
  };

  /* ------------------------------------------------------------- syllabus */
  const SUBJECT_LABEL = { biology: 'Biology', physics: 'Physics', chemistry: 'Chemistry' };
  const syllabus = {
    db() {
      const raw = readJson('progress-records-v1', null); if (!raw) return { syllabi: [] };
      const M = root.ShytphoneRecordsModel; try { return M && M.normalizeDb ? M.normalizeDb(raw) : raw; } catch (_) { return raw; }
    },
    read(opts) {
      opts = opts || {}; const M = root.ShytphoneRecordsModel; const db = this.db();
      const keyFor = (n) => { if (M && M.subjectKeyFor) return M.subjectKeyFor(n); const s = String(n).toLowerCase(); return s.includes('bio') ? 'biology' : s.includes('phys') ? 'physics' : s.includes('chem') ? 'chemistry' : 'custom'; };
      const complete = (c) => M && M.chapterComplete ? M.chapterComplete(c) : !!c.manualComplete || ((c.subtasks || []).length > 0 && c.subtasks.every(t => t.done));
      const agg = {};
      (db.syllabi || []).forEach(s => {
        const subjects = s.mode === 'subjects' ? (s.subjects || []) : [];
        subjects.forEach(sub => {
          const key = keyFor(sub.name || ''); if (!SUBJECT_LABEL[key]) return;
          const a = agg[key] || (agg[key] = { chapters: 0, chaptersDone: 0, tasks: 0, tasksDone: 0 });
          (sub.chapters || []).forEach(c => { a.chapters++; if (complete(c)) a.chaptersDone++; (c.subtasks || []).forEach(t => { a.tasks++; if (t.done) a.tasksDone++; }); });
        });
      });
      const wanted = (opts.subjects && opts.subjects.length ? opts.subjects : ['biology', 'physics', 'chemistry']).filter(k => SUBJECT_LABEL[k]);
      const byTasks = opts.metric === 'tasks';
      const subjects = wanted.map(key => {
        const a = agg[key] || { chapters: 0, chaptersDone: 0, tasks: 0, tasksDone: 0 };
        const done = byTasks ? a.tasksDone : a.chaptersDone, total = byTasks ? a.tasks : a.chapters;
        return { key, name: SUBJECT_LABEL[key], done, total, pct: total ? Math.round(done / total * 100) : 0, tracked: !!agg[key] };
      });
      const sumD = subjects.reduce((n, s) => n + s.done, 0), sumT = subjects.reduce((n, s) => n + s.total, 0);
      return { subjects, overall: sumT ? Math.round(sumD / sumT * 100) : 0, unit: byTasks ? 'tasks' : 'chapters', empty: !Object.keys(agg).length };
    }
  };

  /* --------------------------------------------------------------- samples */
  const samples = {
    todo: () => {
      const day = n => { const d = new Date(); d.setDate(d.getDate() + n); d.setHours(0, 0, 0, 0); return d; };
      const iso = d => ymd(d), mk = (id, title, n, extra) => Object.assign({ id, title, due: iso(day(n)), dueISO: day(n).getTime(), overdue: n < 0, priority: 'none', starred: false, color: '', listName: 'Study', subs: [], group: n < 0 ? 'Previous' : n === 0 ? 'Today' : 'Upcoming' }, extra || {});
      return { tasks: [
        mk('s1', 'Tissue', -3, { priority: 'high', subs: [{ text: 'Filling', done: false }, { text: 'Topic', done: false }] }),
        mk('s2', 'Cell cycle Q', -3),
        mk('s3', 'Physics PYQ set 4', 0, { subs: [{ text: 'Kinematics', done: true }, { text: 'Laws of motion', done: false }] }),
        mk('s4', 'Reply to Aarav', 0, { listName: 'Personal' }),
        mk('s5', 'Revise Genetics notes', 1),
        mk('s6', 'Plan weekend trip', 3, { listName: 'Personal' }),
        mk('s7', 'Chemistry mock test', 5, { priority: 'medium' })
      ], justDone: [{ id: 's0', title: 'Morning walk', done: true, subs: [], group: 'Today' }], remaining: 7, doneToday: 2, total: 9, sample: true };
    },    habit: () => ({ habits: [{ id: 'h1', title: 'Read 20 pages', done: true, streak: 12, week: [1, 1, 0, 1, 1, 1, 1], target: 1 }, { id: 'h2', title: 'Workout', done: false, streak: 3, week: [1, 0, 1, 1, 0, 1, 0], target: 1 }, { id: 'h3', title: 'Drink water', done: true, streak: 31, week: [1, 1, 1, 1, 1, 1, 1], target: 1 }, { id: 'h4', title: 'Meditate', done: false, streak: 0, week: [0, 1, 0, 0, 1, 0, 0], target: 1 }], done: 2, total: 4, weekDays: [1, 2, 3, 4, 5, 6, 0], sample: true }),
    goal: () => ({ goals: [{ id: 'g1', title: 'Finish NCERT Biology', progress: 64, milestones: { done: 4, total: 7, next: 'Genetics revision', steps: [{ title: 'Cell', done: true }, { title: 'Plant', done: true }, { title: 'Human', done: true }, { title: 'Genetics', done: true }, { title: 'Ecology', done: false }, { title: 'Evolution', done: false }, { title: 'Mock', done: false }] }, achievements: [{ title: 'Completed Human Physiology' }, { title: '7-day study streak' }], target: '' }, { id: 'g2', title: 'Run 10 km', progress: 40, milestones: { done: 2, total: 5, next: '7 km run', steps: [] }, achievements: [], target: '' }, { id: 'g3', title: 'Read 12 books', progress: 25, milestones: { done: 3, total: 12, next: '', steps: [] }, achievements: [], target: '' }], total: 3, sample: true }),
    syllabus: () => ({ subjects: [{ key: 'biology', name: 'Biology', done: 31, total: 38, pct: 82 }, { key: 'physics', name: 'Physics', done: 19, total: 30, pct: 63 }, { key: 'chemistry', name: 'Chemistry', done: 14, total: 33, pct: 42 }], overall: 62, unit: 'chapters', sample: true })
  };
  const adapters = { todo, habit, goal, syllabus };

  /** Data for one widget. `preview` falls back to sample data when the source app is still empty. */
  function dataFor(cfg, preview) {
    const a = adapters[cfg.type]; if (!a) return null;
    const merged = Object.assign({}, cfg.opts);
    let d = a.read(merged);
    const isEmpty = cfg.type === 'todo' ? d.empty && !d.tasks.length : cfg.type === 'habit' ? !d.habits.length : cfg.type === 'goal' ? !d.goals.length : d.empty;
    if (preview && isEmpty) d = samples[cfg.type]();
    return d;
  }
  /** Perform an interactive action coming from a widget. Returns true when the source app changed. */
  function act(type, action, id, extra) {
    if (type === 'todo' && action === 'refresh') return todo.refresh(id);
    if (type === 'todo' && action === 'toggle') return todo.toggle(id);
    if (type === 'todo' && action === 'add') return todo.add(id, extra);
    if (type === 'habit' && action === 'toggle') return habit.toggle(id);
    return false;
  }
  function openSource(type) {
    const route = { todo: 'todo', habit: 'sheeshLyfPro', goal: 'goals', syllabus: 'records' }[type];
    if (route && root.ShytphoneOpenApp) { root.ShytphoneOpenApp(route); return true; }
    return false;
  }

  return {
    time: { ymd, formatDate, timeParts, timeProgress, humanRemaining, parseLocal, calendarDays, countdown, pickQuote, hash32, DATE_PRESETS, COUNTDOWN_DATE, DAY_NAMES, MONTH_NAMES },
    data: { adapters, samples, dataFor, act, openSource, onDataChange, notify, scopePrefix, habitScheduled, habitDone, habitStreak }
  };
});
