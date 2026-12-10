import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const read = path => readFileSync(path, 'utf8');

// --- the Journal 2 endpoint, driven against an in-memory store ---------
const endpointSource = read('tgcloud/endpoints/claude_journal2.js')
  .replace(/^import .*;\n/gm, '')
  .replace('export default async function', 'async function endpoint');

class EndpointError extends Error {
  constructor(description) { super(description); this.description = description; }
}

function makeStore() {
  const rows = new Map(); // table -> Map(userId -> row)
  const tableOf = name => {
    if (!rows.has(name)) rows.set(name, new Map());
    return rows.get(name);
  };
  const db = {
    select() {
      const q = {};
      const b = {
        from(t) { q.t = t; return b; },
        // `eq()` is stubbed to carry the userId so this fake can filter like
        // the real builder instead of returning an arbitrary row.
        where(cond) { q.userId = cond?.userId; return b; },
        async get() {
          const rows = [...tableOf(q.t).values()];
          if (q.userId === undefined) return rows[0] ?? null;
          return rows.find(row => row.userId === q.userId) ?? null;
        },
      };
      return b;
    },
    insert(t) {
      const store = tableOf(t);
      const b = {};
      b.values = v => { b.v = v; return b; };
      b.onConflictDoNothing = () => b;
      b.onConflictDoUpdate = o => { b.upd = o.set ?? o; return b; };
      b.returning = () => b;
      b.run = async () => {
        const existing = store.get(b.v.userId);
        if (existing) store.set(b.v.userId, { ...existing, ...(b.upd || {}), ...b.v });
        else store.set(b.v.userId, { ...b.v });
        return [{ ...store.get(b.v.userId) }];
      };
      return b;
    },
    update(t) {
      const store = tableOf(t);
      const b = {};
      b.set = v => { b.v = v; return b; };
      b.where = () => b;
      b.returning = () => b;
      b.run = async () => {
        const [id, row] = [...store.entries()][0] ?? [];
        if (!row) return [];
        store.set(id, { ...row, ...b.v });
        return [{ ...store.get(id) }];
      };
      return b;
    },
  };
  // saveLegacy compares against a known `updatedAt`
  const sandbox = {
    __out: {}, db, EndpointError,
    and: () => ({}), eq: (column, userId) => ({ userId }), sql: () => ({}),
    requireUser: ctx => ctx?.initData?.user?.id,
    userClaudeJournal2: 'user_claude_journal2',
    saveLegacy: async (table, column, userId, data, expected) => {
      const store = tableOf(table);
      const row = store.get(userId);
      if (expected === 0 && row) return { ok: false, conflict: true };
      if (typeof expected === 'number' && expected !== 0 && row && row.updatedAt !== expected) {
        return { ok: false, conflict: true };
      }
      const updatedAt = Math.max(Date.now(), (expected || 0) + 1);
      store.set(userId, { userId, [column]: data, updatedAt });
      return { ok: true, updatedAt };
    },
    Number, Array, JSON, String, Date,
  };
  runInNewContext(`${endpointSource}\n;__out.fn = endpoint;`, sandbox);
  return { endpoint: sandbox.__out.fn, rows, store: tableOf };
}

const as = id => ({ initData: { user: { id } } });
const page = (id, title, extra = {}) => ({ id, title, content: 'body', date: '2026-12-07', ...extra });

test('Journal 2 saves and loads its own books and day pages', async () => {
  const { endpoint, store } = makeStore();
  const empty = await endpoint({ action: 'load' }, as(7));
  assert.equal(empty.updatedAt, 0);
  assert.equal(empty.entries.length, 0);
  const book = page('b1', '2027', { kind: 'book', coverText: '2027', cover: 9, daily: true, startDay: '2026-12-07', defaultPage: { paper: 'dots' } });
  const day = page('p1', '', { kind: 'page', bookId: 'b1', day: '2026-12-07' });
  const saved = await endpoint({ action: 'save', entries: [book, day], expectedUpdatedAt: 0 }, as(7));
  assert.equal(saved.ok, true);
  assert.equal(saved.count, 2);
  const loaded = await endpoint({ action: 'load' }, as(7));
  assert.equal(loaded.entries[0].coverText, '2027');
  assert.equal(loaded.entries[1].day, '2026-12-07');
  assert.equal(store('user_claude_journal2').size, 1);
});

test('Journal 2 never touches the Journal or Claude Journal snapshots', async () => {
  const { endpoint, store } = makeStore();
  store('user_claude_journal').set(7, { userId: 7, entries: [page('c', 'Journal page')], updatedAt: 5 });
  store('user_journal').set(7, { userId: 7, entries: [page('s', 'Studio page')], updatedAt: 6 });
  await endpoint({ action: 'save', entries: [page('j2', 'Journal 2 page')], expectedUpdatedAt: 0 }, as(7));
  assert.equal(store('user_claude_journal').get(7).entries[0].title, 'Journal page');
  assert.equal(store('user_claude_journal').get(7).updatedAt, 5);
  assert.equal(store('user_journal').get(7).entries[0].title, 'Studio page');
  assert.equal(store('user_claude_journal2').get(7).entries[0].title, 'Journal 2 page');
  const loaded = await endpoint({ action: 'load' }, as(7));
  assert.equal(loaded.entries.length, 1);
  assert.equal(loaded.entries[0].title, 'Journal 2 page');
});

test('a stale Journal 2 write is refused instead of overwriting a newer copy', async () => {
  const { endpoint } = makeStore();
  await endpoint({ action: 'save', entries: [page('p1', 'First')], expectedUpdatedAt: 0 }, as(7));
  const { updatedAt } = await endpoint({ action: 'load' }, as(7));
  await endpoint({ action: 'save', entries: [page('p1', 'Second')], expectedUpdatedAt: updatedAt }, as(7));
  const stale = await endpoint({ action: 'save', entries: [page('p1', 'Stale')], expectedUpdatedAt: updatedAt }, as(7));
  assert.equal(stale.ok, false);
  assert.equal(stale.conflict, true);
});

test('Journal 2 rejects a bad day or an oversized cover text', async () => {
  const { endpoint } = makeStore();
  await assert.rejects(() => endpoint({ action: 'save', entries: [page('p1', '', { kind: 'page', day: 'tomorrow' })] }, as(7)), /too large or invalid/);
  await assert.rejects(() => endpoint({ action: 'save', entries: [page('b1', 'x', { kind: 'book', coverText: 'x'.repeat(41) })] }, as(7)), /too large or invalid/);
  await assert.rejects(() => endpoint({ action: 'save', entries: 'nope' }, as(7)), /Invalid Journal 2 payload/);
  await assert.rejects(() => endpoint({ action: 'wat' }, as(7)), /Unknown Journal 2 action/);
});
