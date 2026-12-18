import { db, EndpointError } from 'sdk';
import { and, eq } from 'sdk/db';
import { userAutonomousJournalPages } from '../schema.js';
import { requireUser } from '../lib/auth.js';

// Autonomous Journal sync. One row per (user, page) holding ONLY the user's manual layer
// (their own elements and modifications of generated elements). Generated content is rebuilt on
// each device from the source apps, so it is never stored here. Separate from Journal / Journal 2.
//
// Writes are compare-and-swap on `rev`. A stale writer gets the remote copy back and merges
// element by element on the client - nothing is overwritten silently.
const PAGE_ID = /^(overview|todo|habits|goals|plans|study|week|monthrev|year):\d{4}(-\d{2}(-\d{2})?)?$/;
const MAX_PAGES_PER_CALL = 20;
const MAX_PAGE_BYTES = 180000;
const MAX_REQUEST_BYTES = 1000000;
const MAX_ELEMENTS = 600;

function utf8Bytes(value) {
  return new TextEncoder().encode(value).byteLength;
}

function emptyRemote(pageId) {
  return { rev: 0, data: { id: pageId, rev: 0, els: {}, mods: {} } };
}

function conflict(pageId, row) {
  return { pageId, conflict: true, remote: row ? { rev: row.rev, data: row.data } : emptyRemote(pageId) };
}

function validateEdit(data, pageId) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new EndpointError('Invalid page edit.');
  if (data.id !== undefined && data.id !== pageId) throw new EndpointError('Page edit does not match its page.');
  for (const key of ['els', 'mods']) {
    const part = data[key];
    if (part !== undefined && (!part || typeof part !== 'object' || Array.isArray(part))) throw new EndpointError('Invalid page edit.');
    if (part && Object.keys(part).length > MAX_ELEMENTS) throw new EndpointError('Too many edited elements on one page.');
  }
  if (utf8Bytes(JSON.stringify(data)) > MAX_PAGE_BYTES) throw new EndpointError('This page has too many manual changes to sync.');
}

export default async function (input, ctx) {
  const userId = await requireUser(ctx);
  const action = input?.action || 'load';

  if (action === 'load') {
    const since = Number.isSafeInteger(input?.since) && input.since >= 0 ? input.since : 0;
    const rows = await db.select().from(userAutonomousJournalPages)
      .where(eq(userAutonomousJournalPages.userId, userId)).all();
    const pages = rows
      .filter(row => row.userId === userId && row.updatedAt > since)
      .sort((a, b) => a.updatedAt - b.updatedAt)
      .slice(0, 200)
      .map(row => ({ pageId: row.pageId, rev: row.rev, updatedAt: row.updatedAt, data: row.data }));
    return { pages };
  }

  if (action === 'save') {
    const pages = input?.pages;
    if (!Array.isArray(pages) || !pages.length || pages.length > MAX_PAGES_PER_CALL) throw new EndpointError('Invalid Autonomous Journal payload.');
    if (utf8Bytes(JSON.stringify(input)) > MAX_REQUEST_BYTES) throw new EndpointError('Autonomous Journal request is too large.');
    const results = [];
    for (const page of pages) {
      if (!page || typeof page.pageId !== 'string' || !PAGE_ID.test(page.pageId)) throw new EndpointError('Invalid page id.');
      if (!Number.isSafeInteger(page.expectedRev) || page.expectedRev < 0) throw new EndpointError('Invalid sync version.');
      validateEdit(page.data, page.pageId);
      const where = and(eq(userAutonomousJournalPages.userId, userId), eq(userAutonomousJournalPages.pageId, page.pageId));
      const row = await db.select().from(userAutonomousJournalPages).where(where).get();
      const now = Math.max(Date.now(), (row?.updatedAt || 0) + 1);

      if (!row) {
        if (page.expectedRev !== 0) { results.push(conflict(page.pageId, null)); continue; }
        // A unique-key insert with DO NOTHING makes two simultaneous first saves safe.
        const inserted = await db.insert(userAutonomousJournalPages)
          .values({ userId, pageId: page.pageId, rev: 1, data: page.data, updatedAt: now })
          .onConflictDoNothing({ target: [userAutonomousJournalPages.userId, userAutonomousJournalPages.pageId] })
          .returning().run();
        if (!inserted.length) {
          const latest = await db.select().from(userAutonomousJournalPages).where(where).get();
          results.push(conflict(page.pageId, latest));
        } else {
          results.push({ pageId: page.pageId, ok: true, rev: 1 });
        }
      } else if (row.rev !== page.expectedRev) {
        results.push(conflict(page.pageId, row));
      } else {
        const nextRev = row.rev + 1;
        // The revision predicate is in the UPDATE itself, not only in the earlier read.
        const changed = await db.update(userAutonomousJournalPages)
          .set({ rev: nextRev, data: page.data, updatedAt: now })
          .where(and(where, eq(userAutonomousJournalPages.rev, page.expectedRev)))
          .returning().run();
        if (!changed.length) {
          const latest = await db.select().from(userAutonomousJournalPages).where(where).get();
          results.push(conflict(page.pageId, latest));
        } else {
          results.push({ pageId: page.pageId, ok: true, rev: nextRev });
        }
      }
    }
    return { results };
  }

  throw new EndpointError('Unknown Autonomous Journal action.');
}
