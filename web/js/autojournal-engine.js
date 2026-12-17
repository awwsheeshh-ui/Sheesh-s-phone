/*
 * Autonomous Journal - update engine (browser glue, loaded at app start).
 *
 * Responsibilities
 *  - read REAL records through the owning apps' public APIs (read-only); fall back to the
 *    owners' account-scoped storage keys; mark a source "unavailable" instead of inventing data
 *  - ingest idempotently into the journal's own namespace and renew weekly / monthly pages
 *  - run without the journal being open: app start, data-changed events, visibility, online,
 *    a midnight timer (user's timezone) and a low-rate day-change check
 *  - persist manual edits per page and sync them (merge, never overwrite)
 *  - host the Demo Studio sandbox, which only ever touches the demo namespace
 *
 * Storage namespaces (per account scope):
 *   real : <scope>shytphone-autojournal-v1:*      (covered by the "autonomous_journal" backup module)
 *   demo : <scope>shytphone-autojdemo-v1:*        (sandbox - never synced, never backed up, never read by real pages)
 */
(function () {
  'use strict';
  const C = window.AutoJournalCore;
  if (!C) return;
  const tg = window.Telegram && window.Telegram.WebApp;
  const userId = Number(tg && tg.initDataUnsafe && tg.initDataUnsafe.user && tg.initDataUnsafe.user.id) || 0;
  const scope = userId > 0 ? 'shytphone:user:' + userId + ':' : 'shytphone:guest:';
  const REAL_NS = scope + 'shytphone-autojournal-v1', DEMO_NS = scope + 'shytphone-autojdemo-v1';
  const ls = (() => { try { return window.localStorage; } catch (_) { return null; } })();
  const memory = (() => { const m = new Map(); return { get length() { return m.size; }, key: i => [...m.keys()][i] ?? null, getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; })();
  const storage = ls || memory;
  const stores = { real: C.makeStore(storage, REAL_NS), demo: C.makeStore(storage, DEMO_NS) };

  /* ----------------------------------------------------------- settings */
  const DEFAULT_SETTINGS = { tz: '', weekStart: 1, autoSync: true };
  function settings() { const s = Object.assign({}, DEFAULT_SETTINGS, stores.real.get('settings') || {}); if (!C.validTz(s.tz)) s.tz = C.deviceTz(); s.weekStart = s.weekStart === 0 ? 0 : 1; return s; }
  function saveSettings(patch) { const s = Object.assign(stores.real.get('settings') || {}, patch); stores.real.set('settings', s); schedule('settings'); return settings(); }
  const todayKey = (now) => C.dayKey(now || Date.now(), settings().tz);

  /* ------------------------------------------------------------ sources */
  const readJson = key => { try { const v = JSON.parse(storage.getItem(scope + key)); return v == null ? undefined : v; } catch (_) { return undefined; } };
  const arr = v => (Array.isArray(v) ? v : null);
  let goalsReadinessApi = null, goalsHydrated = false, goalsReadyPending = false;
  function requestGoalsHydration() {
    const api = window.ShytphoneGoals;
    if (!api || typeof api.whenReady !== 'function') {
      goalsReadinessApi = api || null; goalsHydrated = true; goalsReadyPending = false; return;
    }
    if (api !== goalsReadinessApi) { goalsReadinessApi = api; goalsHydrated = false; goalsReadyPending = false; }
    if (goalsHydrated || goalsReadyPending) return;
    goalsReadyPending = true;
    try {
      api.whenReady(ok => {
        if (api !== window.ShytphoneGoals) return;
        goalsReadyPending = false;
        if (ok && !goalsHydrated) { goalsHydrated = true; schedule('goals-hydrated', 0); }
      });
    } catch (_) { goalsReadyPending = false; }
  }
  /** Read-only snapshot of every source. `avail[x] === false` means the owner could not be read. */
  function collectSources() {
    requestGoalsHydration();
    const out = { avail: {}, habits: [], goals: [], todos: [], plans: [], sessions: [], tracker: null };
    const guard = (name, fn) => { try { const v = fn(); if (v) { out[name] = v.list; out.avail[name] = true; Object.assign(out, v.extra || {}); } else out.avail[name] = false; } catch (_) { out.avail[name] = false; } };
    const lyf = readJson('shytphone-shyt-lyf-v1');
    guard('habits', () => { const a = window.ShytphoneHabits && window.ShytphoneHabits.list && arr(window.ShytphoneHabits.list()); const l = a || (lyf && arr(lyf.habits)); return l ? { list: l } : null; });
    guard('goals', () => { if (!goalsHydrated) return null; const a = window.ShytphoneGoals && window.ShytphoneGoals.all && arr(window.ShytphoneGoals.all()); const l = a || arr(readJson('shytphone-goals-v1')); return l ? { list: l } : null; });
    guard('todos', () => { const a = window.ShytphoneTodos && window.ShytphoneTodos.list && arr(window.ShytphoneTodos.list()); const raw = readJson('shytphone-todos-v1'); const l = a || arr(raw) || (raw && arr(raw.todos)); return l ? { list: l } : null; });
    guard('plans', () => { const l = lyf && arr(lyf.plan); return l ? { list: l } : null; });
    guard('sessions', () => {
      const snap = window.ShytphoneRefocus && window.ShytphoneRefocus.snapshot && window.ShytphoneRefocus.snapshot();
      const raw = snap || readJson('shytphone-refocus-v1'); const l = raw && arr(raw.sessions);
      return l ? { list: l, extra: { studyGoalMin: raw.goalMin } } : null;
    });
    guard('tracker', () => { const db = readJson('progress-records-v1'); return db && typeof db === 'object' ? { list: [], extra: { tracker: db } } : null; });
    return out;
  }

  /* -------------------------------------------------------- update engine */
  let running = false, again = false, timer = 0, midnightTimer = 0, lastDay = '';
  const listeners = new Set();
  const status = { lastRun: 0, lastReason: '', lastResult: null, lastError: '' };
  function emit(detail) { listeners.forEach(f => { try { f(detail); } catch (_) {} }); try { window.dispatchEvent(new CustomEvent('shytphone-autojournal-updated', { detail })); } catch (_) {} }
  function runNow(reason, opts) {
    if (running) { again = true; return status.lastResult; }
    running = true;
    try {
      const s = settings(), now = (opts && opts.now) || Date.now(), today = C.dayKey(now, s.tz), raw = collectSources();
      const ing = C.ingest(stores.real, raw, { tz: s.tz, today, now });
      const pages = C.ensurePages(stores.real, { today, ws: s.weekStart, now });
      status.lastResult = { today, ingest: ing, createdPages: pages.created.length, newPageIds: pages.created.slice(0, 50) };
      status.lastRun = now; status.lastReason = reason || ''; status.lastError = '';
      lastDay = today;
      if (ing.upserts || ing.removed || pages.created.length) emit({ reason, ...status.lastResult });
    } catch (e) { status.lastError = String(e && e.message || e); }
    finally { running = false; if (again) { again = false; schedule('coalesced'); } }
    armMidnight();
    return status.lastResult;
  }
  function schedule(reason, delay) { clearTimeout(timer); timer = setTimeout(() => runNow(reason), delay == null ? 400 : delay); }
  /** Fire shortly after the next local midnight in the configured timezone. */
  function armMidnight() {
    clearTimeout(midnightTimer);
    const s = settings(), now = Date.now(), next = C.zonedToUtc(C.addDays(C.dayKey(now, s.tz), 1), 0, s.tz);
    midnightTimer = setTimeout(() => runNow('midnight'), Math.min(Math.max(next - now + 1500, 5000), 2147000000));
  }
  function start() {
    if (start.done) return; start.done = true;
    requestGoalsHydration();
    setTimeout(() => runNow('start'), 1200);
    window.addEventListener('shytphone-data-changed', () => schedule('data-changed'));
    window.addEventListener('shytphone-refocus-changed', () => schedule('refocus-changed'));
    window.addEventListener('online', () => { requestGoalsHydration(); schedule('online', 800); sync(); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { schedule('visible', 300); if (lastDay && lastDay !== todayKey()) runNow('day-changed'); } });
    setInterval(() => { if (lastDay && lastDay !== todayKey()) runNow('day-changed'); }, 5 * 60000);
  }

  /* --------------------------------------------------------------- pages */
  const pageCtx = mode => {
    const real = mode !== 'demo', s = settings();
    if (real) return { mode: 'real', store: stores.real, asOf: todayKey(), tz: s.tz, ws: s.weekStart };
    const d = stores.demo.get('demo') || null;
    return { mode: 'demo', store: stores.demo, asOf: d ? (d.asOf || d.end) : todayKey(), tz: d ? d.tz : s.tz, ws: 1, demo: d };
  };
  const view = ctx => C.makeView(ctx.store, ctx.asOf, ctx.tz);
  function build(ctx, header) { return window.AutoJournalPages.buildPage(header, view(ctx)); }
  /** Merge generated elements with the user's saved layer. Generated content is recomputed, never stored. */
  function pageModel(ctx, header) {
    const page = build(ctx, header), edit = getEdit(ctx, header.id), els = C.applyEdits(page.elements, edit);
    return { header, w: page.w, h: page.h, skin: page.skin, generated: page.elements, elements: els, edit, edited: C.isEdited(edit), stale: els.some(e => e.textDrift) };
  }
  /** Headers for the page index. Real: created by renewal. Demo: created during generation. */
  const pagesInMonth = (ctx, ym) => C.pagesInMonth(ctx.store, ym);
  function header(type, key, ctx) { return C.pageHeader(type, key, (ctx && ctx.ws) || 1); }

  /* --------------------------------------------------------------- edits */
  const editKey = id => 'edit:' + id;
  function getEdit(ctx, id) { return ctx.store.get(editKey(id)) || C.emptyEdit(id); }
  function putEdit(ctx, edit) {
    edit.rev = (edit.rev || 0) + 1; edit.u = Date.now();
    if (!Object.keys(edit.els).length && !Object.keys(edit.mods).length) { ctx.store.del(editKey(edit.id)); } else ctx.store.set(editKey(edit.id), edit);
    if (ctx.mode === 'real') { markDirty(edit.id); if (settings().autoSync) syncSoon(); }
    return edit;
  }
  /** Discard modifications of generated elements (and optionally the user's own elements). */
  function restoreGenerated(ctx, id, opts) {
    const edit = getEdit(ctx, id), next = C.emptyEdit(id); next.rev = edit.rev;
    // keep tombstones so other devices also drop what was removed
    const now = Date.now();
    if (opts && opts.keepOwn) next.els = JSON.parse(JSON.stringify(edit.els));
    else for (const [k, v] of Object.entries(edit.els)) next.els[k] = { deleted: true, u: now };
    for (const k of Object.keys(edit.mods)) next.mods[k] = { reset: true, u: now };
    putEdit(ctx, next);
    return next;
  }

  /* ---------------------------------------------------------------- sync */
  const syncState = () => stores.real.get('sync') || { since: 0, dirty: {} };
  function markDirty(id) { const s = syncState(); s.dirty[id] = 1; stores.real.set('sync', s); }
  let syncTimer = 0, syncing = false;
  function syncSoon() { clearTimeout(syncTimer); syncTimer = setTimeout(sync, 4000); }
  function call(payload) {
    return new Promise((resolve, reject) => {
      if (!tg || !tg.Serverless || !tg.Serverless.call) { reject(new Error('offline')); return; }
      try {
        tg.Serverless.call('autonomous_journal', payload, (error, response) => {
          if (response === undefined) { if (error instanceof Error || (error && (error.message || error.error))) { reject(error instanceof Error ? error : new Error(error.message || error.error)); return; } response = error; error = null; }
          if (error) { reject(error instanceof Error ? error : new Error(String(error))); return; }
          const result = response && response.result !== undefined ? response.result : response;
          if (result && result.error) reject(new Error(result.error)); else resolve(result);
        });
      } catch (e) { reject(e); }
    });
  }
  /** Push dirty page edits, pull newer ones. Same element edited on two devices -> newest edit wins per element; nothing else is lost. */
  async function sync() {
    if (syncing || !tg || !tg.Serverless) return { ok: false, offline: true };
    syncing = true; const result = { ok: true, pushed: 0, pulled: 0, merged: 0 };
    try {
      const st = syncState();
      for (const id of Object.keys(st.dirty)) {
        const local = stores.real.get(editKey(id)) || C.emptyEdit(id);
        let res = await call({ action: 'save', pages: [{ pageId: id, expectedRev: (stores.real.get('rev:' + id) || 0), data: local }] });
        let r = res && res.results && res.results[0];
        if (r && r.conflict) {
          const merged = C.mergeEdits(local, r.remote.data); merged.id = id;
          stores.real.set('conflict-backup:' + id, { at: Date.now(), local, remote: r.remote.data }); // recoverable copy of both sides
          stores.real.set(editKey(id), merged); result.merged++;
          res = await call({ action: 'save', pages: [{ pageId: id, expectedRev: r.remote.rev, data: merged }] }); r = res && res.results && res.results[0];
        }
        if (r && r.ok) { stores.real.set('rev:' + id, r.rev); delete st.dirty[id]; result.pushed++; }
      }
      const pulled = await call({ action: 'load', since: st.since || 0 });
      for (const p of (pulled && pulled.pages) || []) {
        const local = stores.real.get(editKey(p.pageId)), merged = local ? C.mergeEdits(local, p.data) : p.data;
        if (!local || merged.rev !== local.rev || JSON.stringify(merged) !== JSON.stringify(local)) { stores.real.set(editKey(p.pageId), merged); result.pulled++; }
        stores.real.set('rev:' + p.pageId, p.rev); st.since = Math.max(st.since || 0, p.updatedAt || 0);
      }
      stores.real.set('sync', st); if (result.pulled || result.merged) emit({ reason: 'sync', ...result });
    } catch (e) { result.ok = false; result.error = String(e && e.message || e); }
    finally { syncing = false; }
    return result;
  }

  /* ----------------------------------------------------------- Demo Studio */
  const demo = {
    info() { return stores.demo.get('demo'); },
    /** Generate a sandbox. Reads nothing from, and writes nothing to, any real store or any source app. */
    generate(opts) {
      const s = settings(), tz = s.tz, end = todayKey(), o = { days: Number(opts && opts.days) || 365, scenario: (opts && opts.scenario) || 'mixed', seed: (opts && opts.seed) || 1, tz, end };
      stores.demo.clearAll();
      const raw = C.demoSources(o);
      C.ingest(stores.demo, raw, { tz, today: end, now: Date.now() });
      C.ensurePages(stores.demo, { today: end, ws: 1, now: Date.now() });
      stores.demo.set('demo', { v: 1, days: raw.range.days, scenario: o.scenario, seed: o.seed, tz, start: raw.range.from, end, asOf: end, generatedAt: Date.now(), counts: { habits: raw.habits.length, goals: raw.goals.length, todos: raw.todos.length, plans: raw.plans.length, sessions: raw.sessions.length } });
      emit({ reason: 'demo-generated' }); return demo.info();
    },
    /** Time machine: look at the journal as of a simulated date. */
    setAsOf(day) { const d = demo.info(); if (!d || !C.isDay(day)) return null; d.asOf = day < d.start ? d.start : day > d.end ? d.end : day; stores.demo.set('demo', d); return d; },
    /** Remove ONLY the demo namespace (including edits made inside the sandbox). */
    reset() { const n = stores.demo.clearAll(); emit({ reason: 'demo-reset' }); return n; }
  };

  /* -------------------------------------------------------- export / backup */
  /** Portable JSON of the real journal (edits, settings, facts). Demo is intentionally excluded. */
  function exportJson() { const o = { app: 'autonomous-journal', v: 1, at: Date.now(), ns: 'real', keys: {} }; stores.real.keys('').forEach(k => { o.keys[k] = stores.real.get(k); }); return o; }
  function importJson(o) {
    if (!o || o.app !== 'autonomous-journal' || !o.keys || o.ns !== 'real') throw new Error('Not an Autonomous Journal backup.');
    let n = 0; for (const [k, v] of Object.entries(o.keys)) { if (!/^(meta|settings|facts:\d{4}-\d{2}|facts:undated|idx:\d{4}-\d{2}|edit:[a-z]+:[\d-]+|sync|rev:[a-z]+:[\d-]+)$/.test(k)) continue; stores.real.set(k, v); n++; }
    schedule('import'); return n;
  }

  window.ShytphoneAutoJournalEngine = { C, stores, REAL_NS, DEMO_NS, scope, settings, saveSettings, todayKey, collectSources, runNow, schedule, start, status, pageCtx, pageModel, pagesInMonth, header, build, view, getEdit, putEdit, restoreGenerated, sync, demo, exportJson, importJson, onUpdate: f => { listeners.add(f); return () => listeners.delete(f); }, integrity: mode => C.checkIntegrity(mode === 'demo' ? stores.demo : stores.real) };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
