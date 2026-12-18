// Engine + UI in jsdom: source reads, midnight renewal, isolation of the Demo Studio, manual edits, multi-device sync.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeApp } from './helpers/autojournal-app.js';
import { makeServer } from './helpers/autojournal-server.js';

const TZ = 'Asia/Kolkata';
const ms = (d, m = 600) => Date.parse(d + 'T00:00:00+05:30') + m * 60000;
const habits = () => [{ id: 'h1', title: 'Read', schedule: { repeat: 'daily' }, startDate: '2025-03-25', entries: [{ date: '2025-03-26', done: true }, { date: '2025-03-27', done: false }] }];
const goals = () => [{ id: 'g1', title: 'Goal', created: ms('2025-03-20'), progress: 40, milestones: [], subgoals: [], progressHistory: [] }];
const todos = () => [{ id: 't1', title: 'Task', created: ms('2025-03-26'), due: '2025-03-28', completed: false }];
const refocus = () => ({ goalMin: 120, sessions: [{ id: 's1', start: ms('2025-03-26', 540), end: ms('2025-03-26', 600), tag: 'Biology', focusMs: 3600000, completed: true, offMs: 300000, breaks: 1 }] });
const SRC = { habits, goals, todos, refocus };
const SEED = { 'shytphone-journal2-local-v1': '{"entries":[{"id":"p1","title":"My diary","content":"private words","date":"2025-03-01"}]}', 'shytphone-shyt-lyf-v1': { plan: [{ id: 'p1', title: 'Step', date: '2025-03-26', time: '08:00', minutes: 30, done: true }], habits: [] }, 'shytphone-todos-v1': [{ id: 'old', title: 'unrelated' }] };

function boot(over = {}) { const a = makeApp({ sources: SRC, seed: SEED, ...over }); a.E.saveSettings({ tz: TZ }); return a; }

test('engine reads real source records read-only and builds pages without the journal being open', () => {
  const a = boot(); const before = a.nonJournalKeys();
  const r = a.E.runNow('test', { now: ms('2025-03-28', 700) });
  assert.equal(r.today, '2025-03-28'); assert.ok(r.createdPages > 20);
  const meta = a.C.getMeta(a.E.stores.real);
  assert.equal(meta.sources.habits.ok, true); assert.equal(meta.sources.sessions.ok, true); assert.equal(meta.sources.plans.ok, true);
  assert.equal(meta.sources.tracker.ok, false, 'no Syllabus Tracker store -> unavailable, not empty-and-fine');
  assert.equal(Object.keys(meta.loc.sessions).length, 1); assert.equal(Object.keys(meta.loc.plans).length, 1);
  assert.deepEqual(a.writes, [], 'no source API write method was ever called');
  assert.deepEqual(a.nonJournalKeys(), before, 'no non-journal storage key changed (Personal Journal and source stores untouched)');
  const again = a.E.runNow('again', { now: ms('2025-03-28', 710) }); assert.equal(again.ingest.upserts, 0); assert.equal(again.createdPages, 0);
  const v = a.E.view(a.E.pageCtx('real')); assert.equal(v.study('2025-03-26', '2025-03-26').achievedMin, 60);
  a.close();
});

test('Goals stay unavailable until hydration completes; an empty hydrated result can then tombstone facts', async () => {
  const first = boot(); first.E.runNow('seed-goals', { now: ms('2025-03-28', 700) });
  const seed = {}, realPrefix = first.E.REAL_NS + ':';
  for (let i = 0; i < first.w.localStorage.length; i++) {
    const key = first.w.localStorage.key(i);
    if (key.startsWith(realPrefix)) seed[key.slice(first.scope.length)] = first.w.localStorage.getItem(key);
  }
  assert.ok(JSON.parse(seed['shytphone-autojournal-v1:meta']).goals.g1, 'the saved journal contains an existing Goal fact');
  first.close();

  let ready;
  const a = makeApp({ sources: { ...SRC, goals: () => [] }, seed, goalWhenReady: done => { ready = done; } });
  a.E.saveSettings({ tz: TZ });
  a.E.runNow('goals-not-hydrated', { now: ms('2025-03-28', 710) });
  let meta = a.C.getMeta(a.E.stores.real);
  assert.equal(meta.sources.goals.ok, false, 'empty Goals are not treated as authoritative before readiness');
  assert.equal(meta.goals.g1.removed, false, 'existing Goal facts are preserved while the API hydrates');
  assert.equal(typeof ready, 'function', 'the engine waits through the owner API readiness hook');

  ready(true);
  await new Promise(resolve => setTimeout(resolve, 0));
  meta = a.C.getMeta(a.E.stores.real);
  assert.equal(meta.sources.goals.ok, true);
  assert.equal(meta.goals.g1.removed, true, 'the now-authoritative empty result is ingested after hydration');
  assert.equal(a.E.status.lastReason, 'goals-hydrated', 'hydration automatically schedules a fresh ingestion');
  a.close();
});

test('midnight and month renewal create fresh pages once; missed days are recovered on the next launch', () => {
  const a = boot();
  a.E.runNow('t1', { now: ms('2025-03-31', 23 * 60 + 59) });
  const ids = () => new Set(a.C.pagesInMonth(a.E.stores.real, '2025-04').map(p => p.id));
  assert.ok(!ids().has('overview:2025-04-01') && !ids().has('habits:2025-04'));
  const r = a.E.runNow('t2', { now: ms('2025-04-01', 0) + 30000 });
  assert.ok(ids().has('overview:2025-04-01') && ids().has('habits:2025-04') && ids().has('study:2025-04') && ids().has('monthrev:2025-04') && ids().has('week:2025-03-31') === false);
  assert.ok(a.C.pagesInMonth(a.E.stores.real, '2025-03').some(p => p.id === 'week:2025-03-31'), 'the week starting 31 Mar lives with March');
  assert.equal(a.E.runNow('t3', { now: ms('2025-04-01', 5) }).createdPages, 0, 'no duplicate page after a second midnight check');
  a.E.runNow('t4', { now: ms('2025-04-20', 900) }); // launched after 19 days
  const created = a.C.pagesInMonth(a.E.stores.real, '2025-04').filter(p => p.type === 'overview').length; assert.equal(created, 20);
  assert.ok(a.C.pagesInMonth(a.E.stores.real, '2025-03').length > 30, 'March pages preserved');
  a.close();
});

test('Demo Studio is sandboxed: generate, regenerate and reset never touch real data, sources or storage', () => {
  const a = boot(); a.E.runNow('real', { now: ms('2025-03-28', 700) });
  const realBefore = JSON.stringify([...Array(a.w.localStorage.length).keys()].map(i => a.w.localStorage.key(i)).filter(k => k.includes('shytphone-autojournal-v1:')).sort().map(k => [k, a.w.localStorage.getItem(k)]));
  const others = a.nonJournalKeys();
  const info = a.E.demo.generate({ days: 365, scenario: 'mixed' });
  assert.equal(info.days, 365);
  const keys = [...Array(a.w.localStorage.length).keys()].map(i => a.w.localStorage.key(i));
  const demoKeys = keys.filter(k => k.includes('shytphone-autojdemo-v1:')); assert.ok(demoKeys.length > 20);
  assert.ok(demoKeys.every(k => k.startsWith(a.E.DEMO_NS + ':')), 'demo data lives only under its own namespace');
  const realAfter = JSON.stringify(keys.filter(k => k.includes('shytphone-autojournal-v1:')).sort().map(k => [k, a.w.localStorage.getItem(k)]));
  assert.equal(realAfter, realBefore, 'real journal facts, pages and edits are byte-identical');
  assert.deepEqual(a.nonJournalKeys(), others, 'habits / goals / tasks / Re-Focus / Personal Journal storage untouched');
  assert.deepEqual(a.writes, []);
  assert.ok(!a.E.exportJson().keys['meta'].habits.demo, 'export is real only'); assert.ok(!JSON.stringify(a.E.exportJson()).includes('demo-h0'), 'demo records never appear in a real backup');
  assert.ok(!demoKeys.some(k => /shytphone-autojournal-v1/.test(k)), 'demo keys do not match the backup module prefix');
  // an edit inside the sandbox is stored in the sandbox only
  const ctx = a.E.pageCtx('demo'), h = a.E.header('overview', ctx.asOf, ctx), id = a.E.pageModel(ctx, h).generated[0].id;
  const e = a.E.getEdit(ctx, h.id); e.mods[id] = { hidden: true, u: 1 }; a.E.putEdit(ctx, e);
  assert.ok(a.w.localStorage.getItem(a.E.DEMO_NS + ':edit:' + h.id)); assert.equal(a.w.localStorage.getItem(a.E.REAL_NS + ':edit:' + h.id), null);
  assert.equal(JSON.parse(a.w.localStorage.getItem(a.E.REAL_NS + ':sync') || '{"dirty":{}}').dirty[h.id], undefined, 'demo edits never queue cloud sync');
  // regenerate + time machine + reset
  a.E.demo.generate({ days: 90, scenario: 'slump' }); assert.equal(a.E.demo.info().days, 90);
  const moved = a.E.demo.setAsOf(a.C.addDays(a.E.demo.info().end, -30)); assert.equal(moved.asOf, a.C.addDays(moved.end, -30)); assert.equal(a.E.demo.setAsOf('1999-01-01').asOf, moved.start, 'clamped to the simulated range');
  const removed = a.E.demo.reset(); assert.ok(removed > 5);
  const left = [...Array(a.w.localStorage.length).keys()].map(i => a.w.localStorage.key(i));
  assert.equal(left.filter(k => k.includes('autojdemo')).length, 0);
  assert.equal(JSON.stringify(left.filter(k => k.includes('shytphone-autojournal-v1:')).sort().map(k => [k, a.w.localStorage.getItem(k)])), realBefore, 'reset left the real journal exactly as it was');
  assert.deepEqual(a.nonJournalKeys(), others); assert.deepEqual(a.writes, []);
  a.close();
});

test('multi-user: another account\'s journal, demo and edits are invisible', () => {
  const a = boot({ userId: 1 }), b = makeApp({ userId: 2, sources: {}, seed: {} });
  a.E.runNow('a', { now: ms('2025-03-28', 700) }); a.E.demo.generate({ days: 30 });
  assert.notEqual(a.E.REAL_NS, b.E.REAL_NS); assert.ok(a.E.REAL_NS.includes('user:1:') && b.E.REAL_NS.includes('user:2:'));
  b.E.runNow('b', { now: ms('2025-03-28', 700) });
  assert.equal(Object.keys(b.C.getMeta(b.E.stores.real).habits).length, 0); assert.equal(b.C.getMeta(b.E.stores.real).sources.habits.ok, false, 'no source for user 2 -> unavailable');
  assert.equal(b.E.demo.info(), null);
  a.close(); b.close();
});

test('notebook UI: tabs, explicit dates, edit tools, undo / redo and a confirmed restore', t => {
  const a = boot();
  // Always stop jsdom animation frames, including when an assertion fails.
  t.after(() => a.close());
  a.E.runNow('ui', { now: Date.now() }); const doc = a.w.document;
  a.E.demo.generate({ days: 365, scenario: 'mixed' });
  a.UI.open('daily'); const root = doc.getElementById('autoJournalView');
  assert.ok(root && !root.classList.contains('hidden')); assert.ok(a.UI.isOpen());
  const labels = [...root.querySelectorAll('.aj-tabs button')].map(b => b.textContent);
  for (const l of ['Daily', 'Weekly', 'Monthly', 'Year', 'Habits', 'Goals', 'To-do', 'Study', 'Plans', 'Demo Studio', 'Settings']) assert.ok(labels.includes(l), l);
  const tab = k => root.querySelector('.aj-tabs [data-v="' + k + '"]').click();
  // real journal first: explicit date, auto badge
  assert.match(root.querySelector('.aj-when b').textContent, /\d{4}/); assert.match(root.querySelector('.aj-badge').textContent, /auto-maintained/);
  // switch to the demo sandbox
  tab('demo'); root.querySelector('[data-a="demo-use"][data-v="demo"]').click();
  assert.match(root.querySelector('.aj-brand small').textContent, /DEMO SANDBOX/);
  for (const k of ['daily', 'weekly', 'monthly', 'year', 'habits', 'goals', 'todo', 'study', 'plans']) {
    tab(k); const svg = root.querySelector('.aj-svg'); assert.ok(svg, k + ' renders an svg');
    const elements = [...svg.querySelectorAll('.aj-el')];
    assert.ok(elements.length > 1, k + ' has independent elements, even on an empty page');
    assert.ok(elements.every(el => el.dataset.id && el.querySelector('.aj-hit')), k + ' elements are individually selectable');
    assert.equal(new Set(elements.map(el => el.dataset.id)).size, elements.length, k + ' elements have unique IDs');
    assert.match(root.querySelector('.aj-when b').textContent, /(20\d\d)/, k + ' shows its actual period');
  }
  // navigation steps back through weeks and months with explicit labels
  tab('weekly'); const w0 = root.querySelector('.aj-when b').textContent; root.querySelector('[data-a="step"][data-v="-1"]').click(); const w1 = root.querySelector('.aj-when b').textContent; assert.notEqual(w0, w1); assert.match(w1, /Mon \d+ \w+ .*Sun \d+ \w+ \d{4}/);
  tab('monthly'); root.querySelector('[data-a="yr"][data-v="-1"]').click(); assert.match(root.querySelector('.aj-when b').textContent, /(January|February|March|April|May|June|July|August|September|October|November|December) \d{4}/);
  // edit: select + delete + undo + redo + restore
  tab('daily'); root.querySelector('[data-a="toggleedit"]').click(); assert.ok(root.querySelector('.aj-tools'));
  const S = a.UI._state, first = S.model.elements.find(e => e.id.endsWith('#title')); S.sel = first.id;
  root.querySelector('[data-a="tool"][data-v="select"]').click(); S.sel = first.id; // tool click re-renders; keep selection
  root.querySelector('[data-a="delete"]').click();
  assert.ok(!S.model.elements.some(e => e.id === first.id)); assert.match(root.querySelector('.aj-badge').textContent, /manually edited/);
  root.querySelector('[data-a="undo"]').click(); assert.ok(S.model.elements.some(e => e.id === first.id)); assert.match(root.querySelector('.aj-badge').textContent, /auto-maintained/);
  root.querySelector('[data-a="redo"]').click(); assert.ok(!S.model.elements.some(e => e.id === first.id));
  root.querySelector('[data-a="restore"]').click(); assert.ok(root.querySelector('.aj-sheet'), 'restore asks for confirmation first'); assert.ok(!S.model.elements.some(e => e.id === first.id), 'nothing restored before confirming');
  root.querySelector('[data-a="sheetact"][data-v="0"]').click(); assert.ok(S.model.elements.some(e => e.id === first.id)); assert.match(root.querySelector('.aj-badge').textContent, /auto-maintained/);
  // the back button closes in layers: edit mode, then the journal
  assert.equal(a.UI.back(), true); assert.ok(!root.querySelector('.aj-tools')); assert.equal(a.UI.back(), true); assert.ok(root.classList.contains('hidden'));
  assert.deepEqual(a.writes, []); a.close();
});

test('delayed sync: two devices edit the same page offline; the merge keeps both and nothing is overwritten', async () => {
  const server = makeServer();
  const dev1 = boot({ userId: 9, serverless: server.serverless(9) }), dev2 = boot({ userId: 9, serverless: server.serverless(9) });
  for (const d of [dev1, dev2]) d.E.saveSettings({ autoSync: false });
  const ctx1 = dev1.E.pageCtx('real'), ctx2 = dev2.E.pageCtx('real'), id = 'overview:' + ctx1.asOf;
  const e1 = dev1.E.getEdit(ctx1, id); e1.els['user:a'] = { id: 'user:a', t: 'text', x: 10, y: 10, text: 'from phone', u: 100 }; dev1.E.putEdit(ctx1, e1);
  const e2 = dev2.E.getEdit(ctx2, id); e2.els['user:b'] = { id: 'user:b', t: 'text', x: 20, y: 20, text: 'from tablet', u: 200 }; e2.mods['x'] = { hidden: true, u: 150 }; dev2.E.putEdit(ctx2, e2);
  const r1 = await dev1.E.sync(); assert.equal(r1.ok, true); assert.equal(r1.pushed, 1);
  const r2 = await dev2.E.sync(); assert.equal(r2.ok, true); assert.equal(r2.merged, 1, 'stale write detected and merged');
  const m2 = dev2.E.getEdit(ctx2, id); assert.ok(m2.els['user:a'] && m2.els['user:b'] && m2.mods.x);
  assert.ok(dev2.E.stores.real.get('conflict-backup:' + id), 'both sides are kept as a recoverable backup');
  await dev1.E.sync(); const m1 = dev1.E.getEdit(ctx1, id); assert.ok(m1.els['user:b'], 'first device receives the second device\'s work');
  assert.equal(server.rows.length, 1); assert.equal(dev1.E.demo.info(), null);
  // offline: sync fails soft, edits stay local and dirty
  const off = boot({ userId: 5 }); const c = off.E.pageCtx('real'); const e = off.E.getEdit(c, 'overview:' + c.asOf); e.els.z = { id: 'z', t: 'text', text: 'z', u: 1 }; off.E.putEdit(c, e);
  const r = await off.E.sync(); assert.equal(r.offline, true); assert.ok(off.E.getEdit(c, 'overview:' + c.asOf).els.z);
  [dev1, dev2, off].forEach(d => d.close());
});

test('backup / restore JSON round-trips the real journal and refuses foreign files', () => {
  const a = boot(); a.E.runNow('x', { now: ms('2025-03-28', 700) }); a.E.demo.generate({ days: 30 });
  const dump = JSON.parse(JSON.stringify(a.E.exportJson())); assert.ok(Object.keys(dump.keys).every(k => !k.includes('demo')));
  const b = boot({ seed: {} }); const n = b.E.importJson(dump); assert.ok(n >= 3);
  assert.equal(a.C.hash(a.C.getMeta(a.E.stores.real)), b.C.hash(b.C.getMeta(b.E.stores.real)));
  assert.throws(() => b.E.importJson({ app: 'other' }), /Not an Autonomous Journal backup/);
  b.E.importJson({ app: 'autonomous-journal', ns: 'real', keys: { 'evil': { a: 1 }, 'settings': { tz: 'UTC' } } }); assert.equal(b.w.localStorage.getItem(b.E.REAL_NS + ':evil'), null, 'unknown keys are ignored');
  a.close(); b.close();
});
