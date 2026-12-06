// Sheesh's Lyf 2: data, links between things, and cloud sync. No markup here.
//
// Everything is a flat record: { id, k: kind, u: last changed, ...fields }.
//   task  title, note, date, time, high, tags[], goal, plan, done, doneAt
//   h     habit: title, color, days[], target, unit, start, tags[], goal
//   m     one month of habit logs: habit, d: { "05": [value, changedAt] }
//   goal  title, why, due, tags[], done
//   p     plan page: title, note, color, parent (another plan), tags[], goal
//   pi    plan item: plan, title, note, date, done, doneAt
//   tag   name, color
// Records are combined one by one, so two phones never overwrite each other,
// and a deleted record stays behind as { del: true } until every phone knows.
(() => {
  'use strict';
  const tg = window.Telegram?.WebApp;
  const userId = Number(tg?.initDataUnsafe?.user?.id) || 0;
  const scope = userId > 0 ? 'shytphone:user:' + userId + ':' : 'shytphone:guest:';
  const KEY = 'sheesh-lyf2-v1', DIRTY = 'sheesh-lyf2-dirty-v1';
  const LIMIT_CHARS = 700000, LIMIT_RECORDS = 6000;

  const disk = {
    get: k => { try { return localStorage.getItem(scope + k); } catch (_) { return null; } },
    set: (k, v) => { try { localStorage.setItem(scope + k, v); return true; } catch (_) { return false; } },
    del: k => { try { localStorage.removeItem(scope + k); } catch (_) {} },
    json: (k, fallback) => { try { return JSON.parse(disk.get(k)) ?? fallback; } catch (_) { return fallback; } },
  };

  // ---- dates ---------------------------------------------------------------
  const pad = n => String(n).padStart(2, '0');
  const ymd = (d = new Date()) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const at = key => new Date(key + 'T12:00:00');
  const addDays = (key, n) => { const d = at(key); d.setDate(d.getDate() + n); return ymd(d); };
  const isDate = s => /^\d{4}-\d\d-\d\d$/.test(String(s || ''));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  // ---- records -------------------------------------------------------------
  const valid = r => !!r && typeof r.id === 'string' && typeof r.k === 'string' && Number.isFinite(r.u);
  function combine(a, b) {
    if (a.k === 'm' && b.k === 'm' && !a.del && !b.del) {   // habit logs merge day by day
      const d = {...a.d};
      for (const [day, entry] of Object.entries(b.d || {})) if (!d[day] || entry[1] > d[day][1]) d[day] = entry;
      return {...a, d, u: Math.max(a.u, b.u)};
    }
    return b.u > a.u ? b : a;
  }
  function merge(...lists) {
    const out = new Map();
    for (const list of lists) for (const r of Array.isArray(list) ? list : []) if (valid(r)) out.set(r.id, out.has(r.id) ? combine(out.get(r.id), r) : r);
    return [...out.values()];
  }
  const stable = v => Array.isArray(v) ? '[' + v.map(stable).join(',') + ']' : v && typeof v === 'object' ? '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}' : JSON.stringify(v);
  const same = (a, b) => { const f = list => list.map(stable).sort().join('|'); return f(a) === f(b); };

  let records = new Map(merge(disk.json(KEY, [])).map(r => [r.id, r]));
  let generation = 0;
  const listeners = new Set();
  const emit = what => listeners.forEach(fn => fn(what));
  const all = () => [...records.values()];
  const saveDisk = () => { if (!disk.set(KEY, JSON.stringify(all()))) emit('full'); };
  const stamp = prev => Math.max(Date.now(), (prev || 0) + 1);
  const get = id => { const r = records.get(id); return r && !r.del ? r : null; };
  const list = k => all().filter(r => r.k === k && !r.del);

  function touched() { generation++; disk.set(DIRTY, '1'); saveDisk(); schedule(); }
  function put(record) {
    const r = {...record, u: stamp(records.get(record.id)?.u)};
    delete r.del; records.set(r.id, r); touched(); return r;
  }
  function tomb(id) { const prev = records.get(id); if (prev && !prev.del) records.set(id, {id, k: prev.k, u: stamp(prev.u), del: true}); }
  const update = (id, patch) => { const r = get(id); return r ? put({...r, ...patch}) : null; };

  // ---- tasks and plan items: things that can be finished --------------------
  const finish = (r, done) => put({...r, done, doneAt: done ? Date.now() : 0});

  // ---- plans ----------------------------------------------------------------
  const plansIn = parent => list('p').filter(p => (p.parent || '') === (parent || ''));
  const itemsOf = plan => list('pi').filter(i => i.plan === plan);
  function subtree(plan) {
    const ids = [plan];
    for (let i = 0; i < ids.length && ids.length < 400; i++) for (const p of plansIn(ids[i])) if (!ids.includes(p.id)) ids.push(p.id);
    return ids;
  }
  function planCount(plan) {
    const ids = new Set(subtree(plan)), items = list('pi').filter(i => ids.has(i.plan));
    return {done: items.filter(i => i.done).length, total: items.length, pages: ids.size - 1};
  }
  const planPath = id => { const out = []; for (let p = get(id), n = 0; p && n < 20; p = get(p.parent), n++) out.unshift(p.title); return out; };

  // ---- habits ---------------------------------------------------------------
  const monthId = (habit, date) => 'm:' + habit + ':' + date.slice(0, 7);
  const logValue = (habit, date) => Number(get(monthId(habit, date))?.d?.[date.slice(8)]?.[0]) || 0;
  function setLog(habit, date, value) {
    const id = monthId(habit, date), month = get(id) || {id, k: 'm', habit, d: {}};
    const prev = month.d[date.slice(8)];
    put({...month, d: {...month.d, [date.slice(8)]: [Math.max(0, Math.min(100000, value)), stamp(prev?.[1])]}});
  }
  const target = h => Math.max(1, Number(h.target) || 1);
  const scheduled = (h, date) => date >= (h.start || '') && (!h.days?.length || h.days.includes(at(date).getDay()));
  const done = (h, date) => logValue(h.id, date) >= target(h);
  function doneDates(h) {
    const out = [];
    for (const r of list('m')) if (r.habit === h.id) for (const [day, entry] of Object.entries(r.d)) if (entry[0] >= target(h)) out.push(r.id.slice(-7) + '-' + day);
    return out.sort();
  }
  function streak(h, today = ymd()) {
    const hit = new Set(doneDates(h)); if (!hit.size) return 0;
    const first = [...hit][0];
    let n = 0;
    for (let day = today; day >= first; day = addDays(day, -1)) {
      if (hit.has(day)) n++;
      else if (day !== today && scheduled(h, day)) break;   // today is still open
    }
    return n;
  }
  function bestStreak(h) {
    const dates = doneDates(h); if (!dates.length) return 0;
    const hit = new Set(dates), last = dates[dates.length - 1];
    let best = 0, run = 0;
    for (let day = dates[0]; day <= last; day = addDays(day, 1)) {
      if (hit.has(day)) best = Math.max(best, ++run);
      else if (scheduled(h, day)) run = 0;
    }
    return best;
  }
  // Share of due days kept over the last `days` days (today counts only once done).
  function rate(h, days = 30, today = ymd()) {
    let due = 0, kept = 0;
    for (let i = 0; i < days; i++) {
      const day = addDays(today, -i);
      if (day < (h.start || '') || !scheduled(h, day)) continue;
      if (done(h, day)) { due++; kept++; } else if (day !== today) due++;
    }
    return due ? Math.round(kept / due * 100) : null;
  }
  function week(h, today = ymd()) {
    return Array.from({length: 7}, (_, i) => { const date = addDays(today, i - 6); return {date, due: scheduled(h, date), done: done(h, date), some: logValue(h.id, date) > 0}; });
  }

  // ---- goals: progress comes from everything linked to the goal -------------
  function goalLinks(g) {
    const plans = new Set(list('p').filter(p => p.goal === g.id).flatMap(p => subtree(p.id)));
    const tasks = list('task').filter(t => t.goal === g.id || plans.has(t.plan));
    const items = list('pi').filter(i => plans.has(i.plan));
    const habits = list('h').filter(h => h.goal === g.id);
    return {tasks, items, habits, plans: list('p').filter(p => p.goal === g.id)};
  }
  function progress(g) {
    const {tasks, items, habits} = goalLinks(g), parts = [...tasks, ...items];
    const d = parts.filter(x => x.done).length;
    return {done: d, total: parts.length, tasks: tasks.length, tasksDone: tasks.filter(t => t.done).length, items: items.length, itemsDone: items.filter(i => i.done).length, habits: habits.length, pct: g.done ? 100 : parts.length ? Math.round(d / parts.length * 100) : 0};
  }

  // ---- removing things without leaving dangling links ----------------------
  function drop(id) {
    const r = get(id); if (!r) return;
    if (r.k === 'h') for (const m of list('m')) if (m.habit === id) tomb(m.id);
    if (r.k === 'goal') for (const x of all()) if (!x.del && x.goal === id) records.set(x.id, {...x, goal: '', u: stamp(x.u)});
    if (r.k === 'tag') for (const x of all()) if (!x.del && x.tags?.includes(id)) records.set(x.id, {...x, tags: x.tags.filter(t => t !== id), u: stamp(x.u)});
    if (r.k === 'p') {
      const ids = new Set(subtree(id));
      for (const i of list('pi')) if (ids.has(i.plan)) tomb(i.id);
      for (const t of list('task')) if (ids.has(t.plan)) records.set(t.id, {...t, plan: '', u: stamp(t.u)});
      ids.forEach(tomb); touched(); return;
    }
    tomb(id); touched();
  }

  // ---- cloud ---------------------------------------------------------------
  let version = 0, fetched = false, busy = false, again = false, conflicts = 0, timer = null, status = 'local';
  const setStatus = s => { status = s; emit('status'); };
  function call(name, input, callback) {
    if (!tg?.Serverless?.call) { callback(new Error('Open Shytphone inside Telegram to sync.')); return; }
    try {
      tg.Serverless.call(name, input, (error, response) => {
        if (response === undefined && error && !(error instanceof Error) && !error.message && !error.error) callback(null, error?.result ?? error);
        else if (error) callback(error);
        else callback(null, response?.result ?? response);
      });
    } catch (error) { callback(error); }
  }
  function schedule() { clearTimeout(timer); timer = setTimeout(sync, 700); }
  function sync() {
    clearTimeout(timer); timer = null;
    if (busy) { again = true; return; }
    if (!fetched) {
      busy = true; setStatus('syncing');
      call('sheeshlyf2', {action: 'load'}, (error, result) => {
        busy = false;
        if (error || !result || !(result.data === null || Array.isArray(result.data?.records))) { setStatus('local'); return; }
        const before = all(), cloud = merge(result.data?.records), combined = merge(cloud, before);
        records = new Map(combined.map(r => [r.id, r])); version = Number(result.updatedAt) || 0; fetched = true;
        saveDisk();
        if (same(combined, cloud)) { disk.del(DIRTY); setStatus('synced'); } else disk.set(DIRTY, '1');
        if (!same(combined, before)) emit('cloud');
        if (disk.get(DIRTY) || again) { again = false; sync(); }
      });
      return;
    }
    if (!disk.get(DIRTY)) { setStatus('synced'); return; }
    const snapshot = all(), sent = generation;
    if (snapshot.length > LIMIT_RECORDS || JSON.stringify(snapshot).length > LIMIT_CHARS) { setStatus('toobig'); return; }
    busy = true; setStatus('syncing');
    call('sheeshlyf2', {action: 'save', data: {v: 1, records: snapshot}, expectedUpdatedAt: version}, (error, result) => {
      busy = false;
      if (!error && result?.ok) {
        version = result.updatedAt; conflicts = 0;
        if (generation === sent) { disk.del(DIRTY); setStatus('synced'); }
        if (again || generation !== sent) { again = false; sync(); }
      } else if (!error && result?.conflict && conflicts++ < 3) { fetched = false; sync(); }
      else { again = false; setStatus('local'); }
    });
  }
  function refresh() { if (!busy) { fetched = false; conflicts = 0; } sync(); }

  // ---- bringing things over from Shyt Lyf and Goals (read only) -------------
  const COLORS = ['#0D7C7A', '#5B5BD6', '#C77D0A', '#2F6FDE', '#D6455D', '#7A8A1F', '#8A4FBF', '#475569'];
  function convert(lyf, goals, goalTasks) {
    const out = [], today = ymd(), text = (s, n) => String(s || '').slice(0, n);
    (lyf?.habits || []).forEach((h, i) => {
      if (!h?.id || !h.title || h.archived) return;
      const id = 'h:lyf:' + h.id, repeat = h.schedule?.repeat;
      const days = repeat === 'weekdays' ? [1, 2, 3, 4, 5] : repeat === 'weekends' ? [0, 6] : repeat === 'weekly' || repeat === 'custom' ? (h.schedule.days || []).map(Number) : [];
      const entries = [...(h.entries || []), ...(h.checkins || []).map(date => ({date, done: true}))].filter(e => isDate(e?.date));
      const first = entries.map(e => e.date).sort()[0];
      const goal = Math.max(1, !h.trackType || h.trackType === 'boolean' ? 1 : Number(h.target) || 1);
      out.push({id, k: 'h', title: text(h.title, 80), color: COLORS[i % COLORS.length], days, target: goal, unit: text(h.unit, 16), start: [h.startDate, first, today].filter(isDate).sort()[0], tags: [], goal: ''});
      const months = {};
      for (const e of entries) {
        const value = goal === 1 ? (e.done === false ? 0 : 1) : Number(e.value ?? (e.done ? goal : 0)) || 0;
        if (!value) continue;
        const mid = monthId(id, e.date);
        (months[mid] ||= {id: mid, k: 'm', habit: id, d: {}}).d[e.date.slice(8)] = [value, 1];
      }
      out.push(...Object.values(months));
    });
    for (const p of lyf?.plan || []) if (p?.id && p.title) out.push({id: 'task:lyf:' + p.id, k: 'task', title: text(p.title, 140), note: text(p.note, 2000), date: isDate(p.date) ? p.date : '', time: /^\d\d:\d\d$/.test(p.time) ? p.time : '', high: false, tags: [], goal: p.goalId ? 'goal:lyf:' + p.goalId : '', plan: '', done: !!p.done, doneAt: p.done ? 1 : 0});
    const seen = new Set();
    for (const g of [...(goals || []), ...(lyf?.goals || [])]) {
      if (!g?.id || !g.title || seen.has(g.id)) continue;
      seen.add(g.id);
      const gid = 'goal:lyf:' + g.id;
      out.push({id: gid, k: 'goal', title: text(g.title, 100), why: text(g.why, 400), due: [g.targetDate, g.deadline].find(isDate) || '', tags: [], done: !!g.done});
      [...(g.milestones || []), ...(goalTasks || []).filter(t => t?.goalId === g.id)].filter(s => s?.title || s?.text).forEach((s, i) => out.push({id: 'task:lyf:ms:' + g.id + ':' + String(s.id || i), k: 'task', title: text(s.title || s.text, 140), note: '', date: '', time: '', high: false, tags: [], goal: gid, plan: '', done: !!s.done, doneAt: s.done ? 1 : 0}));
    }
    return out.map(r => ({...r, u: 1}));   // u: 1 means anything changed here always wins
  }
  function importRecords(incoming) {
    const fresh = merge(incoming).filter(r => !records.has(r.id));
    for (const r of fresh) records.set(r.id, r);
    if (fresh.length) touched();
    return fresh.filter(r => r.k !== 'm').length;
  }
  function importShytLyf(callback) {
    const finishImport = cloud => {
      const lyf = cloud || disk.json('shytphone-shyt-lyf-v1', null);
      const goals = disk.json('shytphone-goals-v1', []), goalTasks = disk.json('shytphone-goal-tasks-v1', []);
      callback(importRecords(convert(lyf, Array.isArray(goals) ? goals : [], Array.isArray(goalTasks) ? goalTasks : [])));
    };
    // Unsynced Shyt Lyf changes on this phone are newer than its cloud copy.
    if (disk.json('shytphone-shyt-lyf-sync-v1', null)?.dirty) finishImport(null);
    else call('shytlyf', {action: 'load'}, (error, result) => finishImport(!error && result?.data && typeof result.data === 'object' ? result.data : null));
  }
  function restore(incoming) {
    const good = merge(incoming).filter(r => !r.del);
    for (const r of good) records.set(r.id, {...r, u: stamp(records.get(r.id)?.u), ...(r.k === 'm' ? {d: Object.fromEntries(Object.entries(r.d || {}).map(([k, v]) => [k, [v[0], Date.now()]]))} : {})});
    if (good.length) touched();
    return good.length;
  }
  function wipe() { for (const r of all()) tomb(r.id); touched(); }

  window.SheeshCore2 = {
    COLORS, disk, ymd, at, addDays, uid, merge, get, list, put, update, finish, drop, all,
    plansIn, itemsOf, subtree, planCount, planPath,
    logValue, setLog, target, scheduled, done, streak, bestStreak, rate, week,
    goalLinks, progress, sync, refresh, convert, importShytLyf, restore, wipe,
    on: fn => listeners.add(fn), status: () => status,
  };
})();
