import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeServer } from './helpers/autojournal-server.js';

const edit = (id, n = 1) => ({ id, rev: n, els: { 'user:1': { id: 'user:1', t: 'text', text: 'hi', u: 1 } }, mods: {} });

test('autonomous_journal endpoint: create, compare-and-swap, conflict returns the remote copy', async () => {
  const s = makeServer(), id = 'overview:2025-03-10';
  assert.equal((await s.call(7, { action: 'load' })).pages.length, 0);
  const r1 = await s.call(7, { action: 'save', pages: [{ pageId: id, expectedRev: 0, data: edit(id) }] });
  assert.equal(JSON.stringify(r1.results[0]), JSON.stringify({ pageId: id, ok: true, rev: 1 }));
  const r2 = await s.call(7, { action: 'save', pages: [{ pageId: id, expectedRev: 1, data: edit(id, 2) }] }); assert.equal(r2.results[0].rev, 2);
  const stale = await s.call(7, { action: 'save', pages: [{ pageId: id, expectedRev: 1, data: edit(id, 9) }] });
  assert.equal(stale.results[0].conflict, true); assert.equal(stale.results[0].remote.rev, 2); assert.equal(stale.results[0].remote.data.rev, 2, 'stale write never overwrites');
  const dupNew = await s.call(7, { action: 'save', pages: [{ pageId: 'week:2025-03-03', expectedRev: 5, data: edit('week:2025-03-03') }] }); assert.equal(dupNew.results[0].conflict, true);
  const loaded = await s.call(7, { action: 'load', since: 0 }); assert.equal(loaded.pages.length, 1); assert.equal(loaded.pages[0].rev, 2);
  assert.equal((await s.call(7, { action: 'load', since: loaded.pages[0].updatedAt })).pages.length, 0);
});

test('autonomous_journal endpoint: simultaneous writes use atomic CAS, including first inserts', async () => {
  const s = makeServer(), id = 'overview:2025-03-11';
  await s.call(7, { action: 'save', pages: [{ pageId: id, expectedRev: 0, data: edit(id) }] });
  const writes = await Promise.all([
    s.call(7, { action: 'save', pages: [{ pageId: id, expectedRev: 1, data: edit(id, 2) }] }),
    s.call(7, { action: 'save', pages: [{ pageId: id, expectedRev: 1, data: { ...edit(id, 3), marker: 'racer' } }] })
  ]);
  assert.equal(writes.filter(r => r.results[0].ok).length, 1, 'exactly one writer advances the expected revision');
  assert.equal(writes.filter(r => r.results[0].conflict).length, 1, 'the loser gets a conflict, never a silent overwrite');
  assert.equal(s.rows.find(r => r.pageId === id).rev, 2);
  const createId = 'week:2025-03-10';
  const creates = await Promise.all([
    s.call(7, { action: 'save', pages: [{ pageId: createId, expectedRev: 0, data: edit(createId) }] }),
    s.call(7, { action: 'save', pages: [{ pageId: createId, expectedRev: 0, data: { ...edit(createId), marker: 'racer' } }] })
  ]);
  assert.equal(creates.filter(r => r.results[0].ok).length, 1, 'unique insert admits only one initial save');
  assert.equal(creates.filter(r => r.results[0].conflict).length, 1, 'the losing initial save receives the inserted row');
  assert.equal(s.rows.filter(r => r.pageId === createId).length, 1);
});

test('autonomous_journal endpoint: users are isolated and bad input is rejected', async () => {
  const s = makeServer(), id = 'habits:2025-03';
  await s.call(1, { action: 'save', pages: [{ pageId: id, expectedRev: 0, data: edit(id) }] });
  assert.equal((await s.call(2, { action: 'load' })).pages.length, 0);
  const other = await s.call(2, { action: 'save', pages: [{ pageId: id, expectedRev: 0, data: edit(id) }] }); assert.equal(other.results[0].ok, true, 'same page id, different user = different row');
  assert.equal(s.rows.length, 2); assert.equal((await s.call(1, { action: 'load' })).pages.length, 1);
  await assert.rejects(s.call(null, { action: 'load' }), /Telegram/);
  for (const bad of [{ action: 'save' }, { action: 'save', pages: [] }, { action: 'nope' }, { action: 'save', pages: [{ pageId: '../x', expectedRev: 0, data: edit('x') }] }, { action: 'save', pages: [{ pageId: id, expectedRev: -1, data: edit(id) }] }, { action: 'save', pages: [{ pageId: id, expectedRev: 0, data: edit('week:2025-03-03') }] }, { action: 'save', pages: [{ pageId: id, expectedRev: 0, data: { id, els: 'x' } }] }]) await assert.rejects(s.call(1, bad), /./, JSON.stringify(bad).slice(0, 60));
  const huge = { id, els: Object.fromEntries(Array.from({ length: 700 }, (_, i) => ['e' + i, { u: 1 }])), mods: {} };
  await assert.rejects(s.call(1, { action: 'save', pages: [{ pageId: id, expectedRev: 1, data: huge }] }), /Too many/);
});

test('autonomous_journal endpoint: enforces UTF-8 page and total request byte limits', async () => {
  const s = makeServer(), id = 'overview:2025-03-12';
  const multibyte = { id, els: { large: { id: 'large', t: 'text', text: '💥'.repeat(46000), u: 1 } }, mods: {} };
  assert.ok(JSON.stringify(multibyte).length < 180000, 'UTF-16 string length alone would miss the limit');
  await assert.rejects(s.call(1, { action: 'save', pages: [{ pageId: id, expectedRev: 0, data: multibyte }] }), /too many manual changes/);

  const pages = Array.from({ length: 7 }, (_, i) => {
    const pageId = 'overview:2025-04-' + String(i + 1).padStart(2, '0');
    return { pageId, expectedRev: 0, data: { id: pageId, els: { large: { text: 'x'.repeat(150000) } }, mods: {} } };
  });
  await assert.rejects(s.call(1, { action: 'save', pages }), /request is too large/);
  assert.equal(s.rows.length, 0, 'oversized payloads are rejected before any page is written');
});

test('schema and endpoint are additive and separate from Journal / Journal 2', () => {
  const schema = readFileSync('tgcloud/schema.js', 'utf8'), ep = readFileSync('tgcloud/endpoints/autonomous_journal.js', 'utf8');
  assert.match(schema, /table\('user_autonomous_journal_pages'/); assert.match(schema, /uniqueIndex\('uidx_autojournal_user_page'\)/);
  assert.doesNotMatch(ep, /userClaudeJournal|userJournal|user_claude_journal/, 'does not read or write the Personal Journal tables');
  assert.match(ep, /requireUser\(ctx\)/);
});
