import test from 'node:test';
import assert from 'node:assert/strict';
import { loadRumi, memoryPersistence } from './rumi-load.mjs';
const Core = loadRumi('rumi-memory-core.js'), I = loadRumi('rumi-intents.js'), Act = loadRumi('rumi-actions.js');
const NOW = new Date(2026, 11, 6, 10, 0, 0);

function world() {
  let id = 0, mem = 0, clock = NOW.getTime();
  const todos = []; const goals = []; const logs = {}; const habitsList = []; let journal = []; const calls = [];
  const memory = Core.createMemoryStore({ persistence: memoryPersistence(), uid: () => 'mem' + (++mem) });
  const adapters = {
    memory,
    todos: {
      list: () => todos.map(t => ({ ...t })),
      createFromRumi(p, rid) { calls.push(['create', rid]); const ex = todos.find(t => t.rumiRequestId === rid); if (ex) return { ok: true, created: false, task: { ...ex } }; const t = { id: 't' + (++id), ...p, rumiRequestId: rid }; todos.unshift(t); return { ok: true, created: true, task: { ...t } }; },
      update(tid, ch) { const t = todos.find(x => x.id === tid); if (!t) return null; Object.assign(t, ch); return t; },
      removeFromRumi(tid) { const i = todos.findIndex(x => x.id === tid); if (i < 0) return { ok: false }; const [t] = todos.splice(i, 1); return { ok: true, task: { ...t } }; },
      restoreFromRumi(t) { if (!todos.some(x => x.id === t.id)) todos.unshift({ ...t }); return { ok: true }; }
    },
    goals: { createFromRumi(p, rid) { const ex = goals.find(g => g.rid === rid); if (ex) return { ok: true, created: false, goal: ex }; const g = { id: 'g' + (++id), title: p.title, rid, progress: 0, done: false }; goals.push(g); return { ok: true, created: true, goal: g }; },
      removeFromRumi(gid) { const i = goals.findIndex(g => g.id === gid); if (i < 0) return { ok: false }; goals.splice(i, 1); return { ok: true }; },
      setProgressFromRumi(gid, p) { const g = goals.find(x => x.id === gid); const previous = g.progress; g.progress = p; return { ok: true, previous, progress: p }; },
      dailySnapshot: () => goals.map(g => ({ ...g })) },
    habits: { ymd: () => '2026-12-06', list: () => habitsList.map(h => ({ ...h })), get: hid => habitsList.find(h => h.id === hid), put: r => habitsList.push(r), remove: hid => habitsList.splice(habitsList.findIndex(h => h.id === hid), 1),
      target: () => 1, logValue: (hid, d) => logs[hid + d] || 0, setLog: (hid, d, v) => { logs[hid + d] = v; }, done: (h, d) => (logs[h.id + d] || 0) >= 1 },
    journal: { createRumiNote(text, { requestId }) { const ex = journal.find(j => j.id === requestId); if (ex) return { ok: true, created: false }; journal.push({ id: requestId, text }); return { ok: true, created: true }; }, removeRumiNote(rid) { journal = journal.filter(j => j.id !== rid); return { ok: true }; } },
    study: { sessions: [], active() { return this.sessions[0] || null; }, start(m) { this.sessions.unshift({ endsAt: clock + m * 60000 }); }, stop() { this.sessions = []; } },
    nudges: { until: 0, getPausedUntil() { return this.until; }, pause(m) { this.until = clock + m * 60000; }, setPausedUntil(v) { this.until = v; }, resume() { this.until = 0; } },
    reminderCapability: async () => ({ exactAlarms: false })
  };
  const persistence = memoryPersistence();
  const engine = Act.createActionEngine({ adapters, persistence, now: () => clock, uid: () => 'u' + (++id) });
  const run = async (text, messageId) => engine.handle(I.parse(text, NOW), { messageId });
  return { engine, adapters, todos, goals, habitsList, run, calls, persistence, tick: ms => { clock += ms; } };
}
const plain = x => JSON.parse(JSON.stringify(x));

test('task creation is immediate, idempotent per message id, and undoable', async () => {
  const w = world();
  const r1 = await w.run('add task buy milk tomorrow', 'm1'); assert.equal(r1.status, 'done'); assert.equal(w.todos.length, 1);
  const r2 = await w.run('add task buy milk tomorrow', 'm1'); assert.equal(r2.duplicate, true); assert.equal(w.todos.length, 1, 'same message id must not create twice');
  assert.equal((await w.engine.undo()).status, 'done'); assert.equal(w.todos.length, 0);
  assert.equal((await w.engine.undo()).status, 'error', 'nothing left to undo');
});

test('completion needs confirmation, can be cancelled, confirmed once, and undone', async () => {
  const w = world(); await w.run('add task chemistry homework', 'a');
  const ask = await w.run('mark chemistry homework as done', 'b');
  assert.equal(ask.status, 'confirm'); assert.ok(!w.todos[0].completed, 'must not mutate before confirmation');
  assert.equal((await w.engine.cancel(ask.actionId)).status, 'cancelled'); assert.ok(!w.todos[0].completed);
  const again = await w.run('mark chemistry homework as done', 'c');
  const done = await w.engine.confirm(again.actionId); assert.equal(done.status, 'done'); assert.equal(w.todos[0].completed, true);
  const dup = await w.engine.confirm(again.actionId); assert.equal(dup.duplicate, true);
  await w.engine.undo(); assert.equal(w.todos[0].completed, false);
});

test('confirmation expires', async () => {
  const w = world(); await w.run('add task buy milk', 'a');
  const ask = await w.run('complete buy milk', 'b'); w.tick(6 * 60000);
  const r = await w.engine.confirm(ask.actionId); assert.equal(r.status, 'error'); assert.ok(!w.todos[0].completed);
});

test('delete task → undo restores the exact task', async () => {
  const w = world(); await w.run('add task read paper high priority', 'a');
  const before = plain(w.todos[0]);
  const ask = await w.run('delete task read paper', 'b'); await w.engine.confirm(ask.actionId);
  assert.equal(w.todos.length, 0); await w.engine.undo(); assert.deepEqual(plain(w.todos[0]), before);
});

test('ambiguous targets ask which one instead of guessing', async () => {
  const w = world(); await w.run('add task read chapter one', 'a'); await w.run('add task read chapter two', 'b');
  const r = await w.run('complete read chapter', 'c'); assert.equal(r.status, 'clarify');
  assert.equal((await w.run('complete nonexistent thing', 'd')).status, 'info');
});

test('reminder: creates an explicit-time reminder task, notes best-effort when exact alarms are unavailable, can be cancelled and undone', async () => {
  const w = world();
  const r = await w.run('remind me to call mum tomorrow at 9am', 'm1');
  assert.equal(r.status, 'done'); assert.match(r.message, /best-effort/);
  assert.ok(w.todos[0].remindAt && w.todos[0].isReminder);
  const ask = await w.run('cancel reminder call mum', 'm2'); await w.engine.confirm(ask.actionId);
  assert.equal(w.todos[0].rumiReminderEnabled, false);
  await w.engine.undo(); assert.equal(w.todos[0].rumiReminderEnabled, true);
});

test('memory: remember immediately, forget needs confirmation and deletes content; undo re-saves', async () => {
  const w = world();
  assert.equal((await w.run('remember that I like jasmine tea', 'a')).status, 'done');
  assert.equal(w.adapters.memory.list().length, 1);
  const ask = await w.run('forget that I like jasmine tea', 'b'); assert.equal(ask.status, 'confirm');
  assert.equal(w.adapters.memory.list().length, 1);
  await w.engine.confirm(ask.actionId); assert.equal(w.adapters.memory.list().length, 0);
  await w.engine.undo(); assert.equal(w.adapters.memory.list()[0].text, 'I like jasmine tea');
  const pw = await w.run('remember that my password is abc123', 'c'); assert.equal(pw.status, 'error');
});

test('goal, habit, journal, study and nudge actions work and undo', async () => {
  const w = world();
  await w.run('add goal learn guitar', 'g'); assert.equal(w.goals.length, 1);
  const p = await w.run('update goal learn guitar to 50%', 'gp'); await w.engine.confirm(p.actionId); assert.equal(w.goals[0].progress, 50);
  await w.engine.undo(); assert.equal(w.goals[0].progress, 0);
  await w.run('add habit drink water', 'h'); assert.equal(w.habitsList.length, 1);
  const c = await w.run('I did my drink water habit', 'hc'); assert.equal(c.status, 'done'); assert.equal(w.adapters.habits.done(w.habitsList[0], '2026-12-06'), true);
  await w.engine.undo(); assert.equal(w.adapters.habits.done(w.habitsList[0], '2026-12-06'), false);
  assert.equal((await w.run('journal: a calm day', 'j')).status, 'done');
  await w.engine.undo();
  await w.run('start a 20 minute study session', 's'); assert.ok(w.adapters.study.active());
  await w.engine.undo(); assert.equal(w.adapters.study.active(), null);
  const pn = await w.run('pause nudges for 1 hour', 'n'); await w.engine.confirm?.(pn.actionId).catch?.(() => {});
  assert.ok(w.adapters.nudges.until > 0); await w.engine.undo(); assert.equal(w.adapters.nudges.until, 0);
});

test('idempotency survives a restart via the persisted ledger', async () => {
  const w = world(); await w.run('add task buy milk', 'same');
  const engine2 = Act.createActionEngine({ adapters: w.adapters, persistence: w.persistence, now: () => NOW.getTime() });
  const r = await engine2.handle(I.parse('add task buy milk', NOW), { messageId: 'same' });
  assert.equal(r.duplicate, true); assert.equal(w.todos.length, 1);
});

test('unknown or hostile intents cannot execute; only handler types run', async () => {
  const w = world();
  for (const type of ['shell.exec', 'sql.run', '__proto__', 'constructor', 'toString']) assert.equal((await w.engine.handle({ type, args: {} }, { messageId: 'x' })).status, 'error');
  assert.ok(w.engine.handlerTypes().every(t => !/shell|sql|exec|eval/.test(t)));
});

test('missing adapters degrade to a clear message, never a crash', async () => {
  const engine = Act.createActionEngine({ adapters: {} });
  assert.equal((await engine.handle(I.parse('add task x', NOW), { messageId: 'm' })).status, 'error');
});

test('a generic completion target resolves to the single open task, or asks when several', async () => {
  // "makr hi todo as complete" (straight from the device transcript) names no
  // task. With exactly one open task that is obviously the one - and the write
  // still waits for confirmation. With several, the engine lists them instead
  // of guessing.
  const w = world();
  await w.run('add task buy oats', 'm1');
  const ask = await w.run('makr hi todo as complete', 'm2');
  assert.equal(ask.status, 'confirm');
  assert.match(String(ask.message || ask.summary || ''), /buy oats/);
  assert.ok(!w.todos[0].completed, 'confirmation still guards the write');
  const done = await w.engine.confirm(ask.actionId);
  assert.equal(done.status, 'done');
  assert.equal(w.todos[0].completed, true);

  const w2 = world();
  await w2.run('add task buy oats', 'm1');
  await w2.run('add task call mum', 'm2');
  const ask2 = await w2.run('mark my todo as complete', 'm3');
  assert.equal(ask2.status, 'clarify');
  assert.match(String(ask2.message || ''), /Which one/);
  assert.ok(w2.todos.every(t => !t.completed), 'nothing mutated while asking');
});
