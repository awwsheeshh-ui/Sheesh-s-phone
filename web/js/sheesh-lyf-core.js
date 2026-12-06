// Sheesh's Lyf: data, habit rules and cloud sync. No page markup lives here.
//
// Everything is a flat list of records. Each record carries `u`, the time it was
// last changed, so two devices can be combined record by record instead of one
// snapshot replacing the other. Deletions stay behind as small `del` markers.
(() => {
  'use strict';
  const tg = window.Telegram?.WebApp;
  const userId = Number(tg?.initDataUnsafe?.user?.id) || 0;
  const scope = userId > 0 ? 'shytphone:user:' + userId + ':' : 'shytphone:guest:';
  const KEY = 'sheesh-lyf-v1', DIRTY = 'sheesh-lyf-dirty-v1', TIMER = 'sheesh-lyf-timer-v1';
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
    // Habit logs are kept a month at a time, so they are combined day by day.
    if (a.k === 'm' && b.k === 'm' && !a.del && !b.del) {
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
  const same = (a, b) => { const f = list => list.map(stable).sort().join(); return f(a) === f(b); };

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
  function remove(id) {
    const prev = records.get(id); if (!prev) return;
    records.set(id, {id, k: prev.k, u: stamp(prev.u), del: true}); touched();
  }

  // ---- habits --------------------------------------------------------------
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
    const first = [...hit].sort()[0];
    let n = 0;
    for (let day = today; day >= first; day = addDays(day, -1)) {
      if (hit.has(day)) n++;
      else if (day !== today && scheduled(h, day)) break;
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
  // A plant grows with the total number of days it was looked after.
  const STAGES = [[0, 'Seed'], [1, 'Sprout'], [3, 'Leaves'], [7, 'Bud'], [14, 'Bloom'], [30, 'Full bloom']];
  function growth(h) {
    const days = doneDates(h).length;
    let stage = 0; while (stage + 1 < STAGES.length && days >= STAGES[stage + 1][0]) stage++;
    const next = STAGES[stage + 1];
    return {days, stage, name: STAGES[stage][1], next: next ? {name: next[1], left: next[0] - days} : null};
  }
  // Droops after the last two days it was due were both missed.
  function thirsty(h, today = ymd()) {
    if (done(h, today) || !doneDates(h).length) return false;
    let missed = 0, seen = 0;
    for (let i = 1; i <= 30 && seen < 2; i++) { const day = addDays(today, -i); if (day < (h.start || '')) break; if (scheduled(h, day)) { seen++; if (!done(h, day)) missed++; } }
    return missed === 2;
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
      call('sheeshlyf', {action: 'load'}, (error, result) => {
        busy = false;
        if (error || !result || !(result.data === null || Array.isArray(result.data?.records))) { setStatus('local'); return; }
        const snapshotBefore = all(), cloud = merge(result.data?.records), combined = merge(cloud, all());
        records = new Map(combined.map(r => [r.id, r])); version = Number(result.updatedAt) || 0; fetched = true;
        saveDisk();
        const changed = !same(combined, snapshotBefore);
        if (same(combined, cloud)) { disk.del(DIRTY); setStatus('synced'); } else disk.set(DIRTY, '1');
        if (changed) emit('cloud');
        if (disk.get(DIRTY) || again) { again = false; sync(); }
      });
      return;
    }
    if (!disk.get(DIRTY)) { setStatus('synced'); return; }
    const snapshot = all(), sent = generation;
    if (snapshot.length > LIMIT_RECORDS || JSON.stringify(snapshot).length > LIMIT_CHARS) { setStatus('toobig'); return; }
    busy = true; setStatus('syncing');
    call('sheeshlyf', {action: 'save', data: {v: 1, records: snapshot}, expectedUpdatedAt: version}, (error, result) => {
      busy = false;
      if (!error && result?.ok) {
        version = result.updatedAt; conflicts = 0;
        if (generation === sent) { disk.del(DIRTY); setStatus('synced'); }
        if (again || generation !== sent) { again = false; sync(); }
      } else if (!error && result?.conflict && conflicts++ < 3) { fetched = false; sync(); }
      else { again = false; setStatus('local'); }
    });
  }
  // Fetch again so changes made on another device show up.
  function refresh() { if (!busy) { fetched = false; conflicts = 0; } sync(); }

  // ---- bringing things over from Shyt Lyf and Goals (read only) -------------
  function convert(lyf, goals, goalTasks) {
    const out = [], today = ymd(), text = (s, n) => String(s || '').slice(0, n);
    const colors = ['#E8487C', '#FFAE1F', '#7A5CFF', '#2F86E0', '#F26B3A'];
    (lyf?.habits || []).forEach((h, i) => {
      if (!h?.id || !h.title || h.archived) return;
      const id = 'h:lyf:' + h.id, repeat = h.schedule?.repeat;
      const days = repeat === 'weekdays' ? [1, 2, 3, 4, 5] : repeat === 'weekends' ? [0, 6] : repeat === 'weekly' || repeat === 'custom' ? (h.schedule.days || []).map(Number) : [];
      const entries = [...(h.entries || []), ...(h.checkins || []).map(date => ({date, done: true}))].filter(e => isDate(e?.date));
      const first = entries.map(e => e.date).sort()[0];
      const goal = Math.max(1, h.trackType === 'boolean' || !h.trackType ? 1 : Number(h.target) || 1);
      out.push({id, k: 'h', title: text(h.title, 80), plant: i % 5, color: colors[i % 5], days, target: goal, unit: text(h.unit, 16), start: [h.startDate, first, today].filter(isDate).sort()[0], order: i});
      const months = {};
      for (const e of entries) {
        const value = goal === 1 ? (e.done === false ? 0 : 1) : Number(e.value ?? (e.done ? goal : 0)) || 0;
        if (!value) continue;
        const mid = monthId(id, e.date);
        (months[mid] ||= {id: mid, k: 'm', habit: id, d: {}}).d[e.date.slice(8)] = [value, 1];
      }
      out.push(...Object.values(months));
    });
    for (const p of lyf?.plan || []) if (p?.id && p.title) out.push({id: 't:lyf:' + p.id, k: 't', title: text(p.title, 140), date: isDate(p.date) ? p.date : '', time: /^\d\d:\d\d$/.test(p.time) ? p.time : '', minutes: Number(p.minutes) || 0, done: !!p.done});
    const seenGoals = new Set();
    for (const g of [...(goals || []), ...(lyf?.goals || [])]) {
      if (!g?.id || !g.title || seenGoals.has(g.id)) continue;
      seenGoals.add(g.id);
      const steps = [...(g.milestones || []), ...(goalTasks || []).filter(t => t?.goalId === g.id)].filter(s => s?.title || s?.text).map((s, i) => ({id: String(s.id || i), title: text(s.title || s.text, 120), done: !!s.done}));
      out.push({id: 'g:lyf:' + g.id, k: 'g', title: text(g.title, 100), why: text(g.why, 400), due: [g.targetDate, g.deadline].find(isDate) || '', done: !!g.done, steps});
    }
    const notes = {};
    for (const c of lyf?.checkins || []) if (isDate(c?.date)) notes[c.date] = {mood: Math.min(5, Math.max(1, (Number(c.intensity) || 1) + 2)), note: text(c.note, 400)};
    for (const j of lyf?.journal || []) if (isDate(j?.date) && j.text) notes[j.date] = {mood: notes[j.date]?.mood || 0, note: text(j.text, 2000)};
    for (const [date, v] of Object.entries(notes)) out.push({id: 'd:' + date, k: 'd', date, ...v});
    // `u: 1` means anything already changed here always wins over an import.
    return out.map(r => ({...r, u: 1}));
  }
  function importRecords(incoming) {
    const fresh = merge(incoming).filter(r => !records.has(r.id));
    for (const r of fresh) records.set(r.id, r);
    if (fresh.length) touched();
    return fresh.filter(r => r.k !== 'm').length;
  }
  function importShytLyf(callback) {
    const finish = cloud => {
      const lyf = cloud || disk.json('shytphone-shyt-lyf-v1', null);
      const goals = disk.json('shytphone-goals-v1', []), goalTasks = disk.json('shytphone-goal-tasks-v1', []);
      callback(importRecords(convert(lyf, Array.isArray(goals) ? goals : [], Array.isArray(goalTasks) ? goalTasks : [])));
    };
    // Unsynced Shyt Lyf changes on this device are newer than its cloud copy.
    if (disk.json('shytphone-shyt-lyf-sync-v1', null)?.dirty) finish(null);
    else call('shytlyf', {action: 'load'}, (error, result) => finish(!error && result?.data && typeof result.data === 'object' ? result.data : null));
  }
  // Restoring a backup brings those records back, even ones deleted since.
  function restore(incoming) {
    const good = merge(incoming);
    for (const r of good) if (!r.del) records.set(r.id, {...r, u: stamp(records.get(r.id)?.u), ...(r.k === 'm' ? {d: Object.fromEntries(Object.entries(r.d || {}).map(([k, v]) => [k, [v[0], Date.now()]]))} : {})});
    if (good.length) touched();
    return good.length;
  }
  function wipe() { for (const r of all()) if (!r.del) records.set(r.id, {id: r.id, k: r.k, u: stamp(r.u), del: true}); touched(); }

  window.SheeshCore = {
    TIMER, disk, ymd, at, addDays, uid, merge, get, list, put, remove, all,
    logValue, setLog, target, scheduled, done, doneDates, streak, bestStreak, growth, thirsty,
    sync, refresh, convert, importShytLyf, restore, wipe,
    on: fn => listeners.add(fn), status: () => status,
  };
})();