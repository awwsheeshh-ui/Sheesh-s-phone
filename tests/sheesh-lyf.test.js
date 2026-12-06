import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const core = readFileSync('web/js/sheesh-lyf-core.js', 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));

// A phone: its own storage, talking to a shared fake cloud.
function phone(cloud, stored = new Map()) {
  const localStorage = { getItem: k => stored.get(k) ?? null, setItem: (k, v) => stored.set(k, String(v)), removeItem: k => stored.delete(k) };
  const Serverless = { call(name, input, callback) {
    if (cloud.offline) return callback(new Error('offline'));
    if (name !== 'sheeshlyf') return callback(null, { data: cloud[name] ?? null, updatedAt: 1 });
    if (input.action === 'load') return callback(null, plain({ data: cloud.data ?? null, updatedAt: cloud.version || 0 }));
    if (input.expectedUpdatedAt !== (cloud.version || 0)) return callback(null, { ok: false, conflict: true });
    cloud.data = plain(input.data); cloud.version = (cloud.version || 0) + 1;
    callback(null, { ok: true, updatedAt: cloud.version });
  } };
  const window = { Telegram: { WebApp: { initDataUnsafe: { user: { id: 7 } }, Serverless } } };
  runInNewContext(core, { window, localStorage, setTimeout: () => 0, clearTimeout: () => {} });
  return { C: window.SheeshCore, stored };
}
const habit = (id, extra = {}) => ({ id, k: 'h', title: id, days: [], target: 1, start: '2026-01-01', ...extra });

test("Sheesh's Lyf plants grow with kept days and streaks skip days off", () => {
  const { C } = phone({});
  C.put(habit('h:a', { days: [1, 2, 3, 4, 5] }));
  const h = C.get('h:a');
  // Thu, Fri, then Monday: the weekend was not due.
  for (const day of ['2026-12-03', '2026-12-04', '2026-12-07']) C.setLog(h.id, day, 1);
  assert.equal(C.streak(h, '2026-12-07'), 3);
  assert.equal(C.streak(h, '2026-12-08'), 3);
  assert.equal(C.streak(h, '2026-12-09'), 0);
  assert.equal(C.bestStreak(h), 3);
  assert.equal(C.growth(h).name, 'Leaves');
  assert.equal(C.thirsty(h, '2026-12-10'), true);
});

test("Sheesh's Lyf combines two phones without losing either one's changes", () => {
  const cloud = {};
  const a = phone(cloud), b = phone(cloud);
  a.C.put(habit('h:a')); a.C.sync();
  b.C.refresh();
  a.C.setLog('h:a', '2026-12-01', 1); a.C.sync();
  b.C.setLog('h:a', '2026-12-02', 1); b.C.put(habit('h:b')); b.C.sync(); // stale: refused, combined, resent
  a.C.refresh();
  for (const { C } of [a, b]) {
    assert.deepEqual(plain(C.list('h').map(h => h.id).sort()), ['h:a', 'h:b']);
    assert.equal(C.doneDates(C.get('h:a')).length, 2);
  }
  a.C.remove('h:b'); a.C.sync(); b.C.refresh();
  assert.equal(b.C.get('h:b'), null);
});

test("Sheesh's Lyf keeps work done offline and sends it later", () => {
  const cloud = { offline: true };
  const first = phone(cloud);
  first.C.put({ id: 't:1', k: 't', title: 'Offline task' }); first.C.sync();
  assert.equal(first.C.status(), 'local');
  cloud.offline = false;
  const reopened = phone(cloud, first.stored); reopened.C.refresh();
  assert.equal(reopened.C.status(), 'synced');
  assert.equal(cloud.data.records[0].title, 'Offline task');
});

test("Sheesh's Lyf copies from Shyt Lyf once and never over newer changes", () => {
  const lyf = {
    habits: [{ id: 'x', title: 'Read', schedule: { repeat: 'weekdays' }, entries: [{ date: '2026-11-30', done: true }] }],
    plan: [{ id: 'p', title: 'Revise', date: '2026-12-01', time: '09:00', done: false }],
    goals: [], checkins: [{ date: '2026-12-01', intensity: 3, note: 'Good' }], journal: [],
  };
  const { C } = phone({ shytlyf: lyf });
  let added; C.importShytLyf(n => added = n);
  assert.equal(added, 3);
  assert.deepEqual(plain(C.get('h:lyf:x').days), [1, 2, 3, 4, 5]);
  assert.equal(C.logValue('h:lyf:x', '2026-11-30'), 1);
  C.put({ ...C.get('t:lyf:p'), done: true });
  C.importShytLyf(n => added = n);
  assert.equal(added, 0);
  assert.equal(C.get('t:lyf:p').done, true);
});

// ---- endpoint --------------------------------------------------------------
test("Sheesh's Lyf endpoint validates and saves to its own table", async () => {
  const source = readFileSync('tgcloud/endpoints/sheeshlyf.js', 'utf8').replace(/^import .*;\n/gm, '').replace('export default async function', 'globalThis.endpoint = async function');
  class EndpointError extends Error {}
  const saved = [];
  const context = {
    EndpointError, userSheeshLyf: 'user_sheesh_lyf', eq: () => ({}), requireUser: async () => 7,
    db: { select: () => ({ from: () => ({ where: () => ({ get: async () => null }) }) }) },
    saveLegacy: async (...args) => { saved.push(args); return { ok: true, updatedAt: 5 }; },
  };
  runInNewContext(source, context);
  assert.deepEqual(plain(await context.endpoint({ action: 'load' })), { data: null, updatedAt: 0 });
  await assert.rejects(context.endpoint({ action: 'save', data: { records: [{ id: 1 }] }, expectedUpdatedAt: 0 }), EndpointError);
  await assert.rejects(context.endpoint({ action: 'save', data: { records: [] } }), EndpointError);
  assert.equal((await context.endpoint({ action: 'save', data: { records: [{ id: 'a', k: 't', u: 1 }] }, expectedUpdatedAt: 0 })).ok, true);
  assert.equal(saved[0][0], 'user_sheesh_lyf');
});