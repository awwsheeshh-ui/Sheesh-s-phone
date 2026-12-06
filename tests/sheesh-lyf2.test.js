import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const core = readFileSync('web/js/sheesh-lyf2-core.js', 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));

function phone(cloud, stored = new Map()) {
  const localStorage = { getItem: k => stored.get(k) ?? null, setItem: (k, v) => stored.set(k, String(v)), removeItem: k => stored.delete(k) };
  const Serverless = { call(name, input, callback) {
    if (cloud.offline) return callback(new Error('offline'));
    if (name !== 'sheeshlyf2') return callback(null, { data: cloud[name] ?? null, updatedAt: 1 });
    if (input.action === 'load') return callback(null, plain({ data: cloud.data ?? null, updatedAt: cloud.version || 0 }));
    if (input.expectedUpdatedAt !== (cloud.version || 0)) return callback(null, { ok: false, conflict: true });
    cloud.data = plain(input.data); cloud.version = (cloud.version || 0) + 1;
    callback(null, { ok: true, updatedAt: cloud.version });
  } };
  const window = { Telegram: { WebApp: { initDataUnsafe: { user: { id: 7 } }, Serverless } } };
  runInNewContext(core, { window, localStorage, setTimeout: () => 0, clearTimeout: () => {} });
  return { C: window.SheeshCore2, stored };
}
const habit = (id, extra = {}) => ({ id, k: 'h', title: id, days: [], target: 1, start: '2026-01-01', tags: [], goal: '', ...extra });
const task = (id, extra = {}) => ({ id, k: 'task', title: id, tags: [], goal: '', plan: '', done: false, ...extra });
const plan = (id, extra = {}) => ({ id, k: 'p', title: id, parent: '', tags: [], goal: '', ...extra });

test('goal progress counts linked tasks and items, including those inside linked plans and subpages', () => {
  const { C } = phone({});
  C.put({ id: 'goal:1', k: 'goal', title: 'Japan', tags: [], done: false });
  C.put(plan('p:trip', { goal: 'goal:1' })); C.put(plan('p:sub', { parent: 'p:trip' }));
  C.put({ id: 'pi:1', k: 'pi', plan: 'p:sub', title: 'Book flights', done: false });
  C.put({ id: 'pi:2', k: 'pi', plan: 'p:trip', title: 'Visa', done: true });
  C.put(task('task:1', { goal: 'goal:1' })); C.put(task('task:2', { plan: 'p:sub', done: true })); C.put(task('task:3'));
  C.put(habit('h:1', { goal: 'goal:1' }));
  const p = C.progress(C.get('goal:1'));
  assert.equal(p.total, 4); assert.equal(p.done, 2); assert.equal(p.pct, 50); assert.equal(p.habits, 1);
  assert.deepEqual(plain(C.planCount('p:trip')), { done: 1, total: 2, pages: 1 });
  assert.deepEqual(plain(C.planPath('p:sub')), ['p:trip', 'p:sub'].map(id => C.get(id).title));
  C.finish(C.get('task:1'), true);
  assert.equal(C.progress(C.get('goal:1')).pct, 75);
});

test('deleting cascades: plans take subpages and items, goals unlink, tags are removed everywhere', () => {
  const { C } = phone({});
  C.put({ id: 'tag:a', k: 'tag', name: 'work', color: '#000000' });
  C.put({ id: 'goal:1', k: 'goal', title: 'G', tags: ['tag:a'] });
  C.put(plan('p:1', { tags: ['tag:a'], goal: 'goal:1' })); C.put(plan('p:2', { parent: 'p:1' }));
  C.put({ id: 'pi:1', k: 'pi', plan: 'p:2', title: 'x', done: false });
  C.put(task('task:1', { plan: 'p:2', goal: 'goal:1', tags: ['tag:a'] }));
  C.put(habit('h:1', { goal: 'goal:1' })); C.setLog('h:1', '2026-12-01', 1);
  C.drop('tag:a');
  assert.deepEqual(plain(C.get('task:1').tags), []); assert.deepEqual(plain(C.get('goal:1').tags), []);
  C.drop('goal:1');
  assert.equal(C.get('goal:1'), null); assert.equal(C.get('task:1').goal, ''); assert.equal(C.get('h:1').goal, '');
  C.drop('p:1');
  assert.equal(C.get('p:2'), null); assert.equal(C.get('pi:1'), null); assert.equal(C.get('task:1').plan, '');
  C.drop('h:1');
  assert.equal(C.logValue('h:1', '2026-12-01'), 0);
});

test('habit streaks skip days off and track the best run', () => {
  const { C } = phone({});
  C.put(habit('h:a', { days: [1, 2, 3, 4, 5] }));
  const h = C.get('h:a');
  for (const day of ['2026-12-03', '2026-12-04', '2026-12-07']) C.setLog(h.id, day, 1);
  assert.equal(C.streak(h, '2026-12-07'), 3);
  assert.equal(C.streak(h, '2026-12-08'), 3);
  assert.equal(C.streak(h, '2026-12-09'), 0);
  assert.equal(C.bestStreak(h), 3);
  C.put(habit('h:b', { target: 3 }));
  C.setLog('h:b', '2026-12-07', 2); assert.equal(C.done(C.get('h:b'), '2026-12-07'), false);
  C.setLog('h:b', '2026-12-07', 3); assert.equal(C.done(C.get('h:b'), '2026-12-07'), true);
});

test('two phones combine changes record by record without losing either', () => {
  const cloud = {}, a = phone(cloud), b = phone(cloud);
  a.C.put(habit('h:a')); a.C.sync(); b.C.refresh();
  a.C.setLog('h:a', '2026-12-01', 1); a.C.sync();
  b.C.setLog('h:a', '2026-12-02', 1); b.C.put(task('task:b')); b.C.sync();
  a.C.refresh();
  for (const { C } of [a, b]) {
    assert.ok(C.get('h:a') && C.get('task:b'));
    assert.equal(C.logValue('h:a', '2026-12-01') + C.logValue('h:a', '2026-12-02'), 2);
  }
  a.C.drop('task:b'); a.C.sync(); b.C.refresh();
  assert.equal(b.C.get('task:b'), null);
});

test('work done offline is kept and sent later', () => {
  const cloud = { offline: true }, p = phone(cloud);
  p.C.put(task('task:1')); p.C.sync();
  assert.equal(p.C.status(), 'local');
  cloud.offline = false; p.C.sync();
  assert.equal(cloud.data.records.some(r => r.id === 'task:1'), true);
});

test('importing from Shyt Lyf converts habits, plan items and goal milestones without touching the source', () => {
  const { C } = phone({});
  const shyt = { habits: [{ id: 'a', title: 'Run', schedule: { repeat: 'weekdays' }, checkins: ['2026-12-01'] }],
    plan: [{ id: 'p1', title: 'Call mum', date: '2026-12-08', goalId: 'g1' }],
    goals: [{ id: 'g1', title: 'Fitness', milestones: [{ id: 'm1', title: 'First 5k', done: true }] }] };
  const before = JSON.stringify(shyt);
  const out = C.convert(shyt, [], []);
  assert.equal(JSON.stringify(shyt), before);
  assert.deepEqual(plain(out.map(r => r.id).sort()), ['goal:lyf:g1', 'h:lyf:a', 'm:h:lyf:a:2026-12', 'task:lyf:ms:g1:m1', 'task:lyf:p1'].sort());
  assert.deepEqual(plain(out.find(r => r.id === 'h:lyf:a').days), [1, 2, 3, 4, 5]);
  C.restore(out);
  const g = C.get('goal:lyf:g1');
  assert.equal(C.progress(g).total, 2); assert.equal(C.progress(g).done, 1);
  assert.equal(C.logValue('h:lyf:a', '2026-12-01'), 1);
});

test("Sheesh's Lyf 2 endpoint validates and saves to its own table", async () => {
  const source = readFileSync('tgcloud/endpoints/sheeshlyf2.js', 'utf8').replace(/^import .*;\n/gm, '').replace('export default async function', 'globalThis.endpoint = async function');
  class EndpointError extends Error {}
  const saved = [];
  const context = {
    EndpointError, userSheeshLyf2: 'user_sheesh_lyf2', eq: () => ({}), requireUser: async () => 7,
    db: { select: () => ({ from: () => ({ where: () => ({ get: async () => null }) }) }) },
    saveLegacy: async (...args) => { saved.push(args); return { ok: true, updatedAt: 5 }; },
  };
  runInNewContext(source, context);
  assert.deepEqual(plain(await context.endpoint({ action: 'load' })), { data: null, updatedAt: 0 });
  await assert.rejects(context.endpoint({ action: 'save', data: { records: [{ id: 1 }] }, expectedUpdatedAt: 0 }), EndpointError);
  await assert.rejects(context.endpoint({ action: 'save', data: { records: [] } }), EndpointError);
  assert.equal((await context.endpoint({ action: 'save', data: { records: [{ id: 'a', k: 'task', u: 1 }] }, expectedUpdatedAt: 0 })).ok, true);
  assert.equal(saved[0][0], 'user_sheesh_lyf2');
});

=================== PATCH: lyf2-existing-files.patch ===================
