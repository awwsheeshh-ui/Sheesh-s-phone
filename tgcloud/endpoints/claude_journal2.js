import { db, EndpointError } from 'sdk';
import { eq } from 'sdk/db';
import { userClaudeJournal2 } from '../schema.js';
import { requireUser } from '../lib/auth.js';
import { saveLegacy } from '../lib/legacy-sync.js';

// Journal 2 is its own app with its own snapshot table. It never reads or
// writes `user_claude_journal` (Journal), so both can be used side by side.
// Journal 2 books and pages carry a few extra fields (cover text, a default
// page, a day per page); they live inside the same `entries` array.
//
// The payload contract matches the Journal endpoint: the client sends the full
// entry array plus the `updatedAt` it last saw, and a stale write is refused
// instead of clobbering a newer copy.
export default async function (input, ctx) {
  const userId = await requireUser(ctx);

  const action = input?.action || 'load';
  if (action === 'load') {
    const row = await db.select().from(userClaudeJournal2)
      .where(eq(userClaudeJournal2.userId, userId)).get();
    return {
      entries: Array.isArray(row?.entries) ? row.entries : [],
      updatedAt: row?.updatedAt || 0,
    };
  }

  if (action === 'save') {
    if (!Array.isArray(input?.entries) || input.entries.length > 500) {
      throw new EndpointError('Invalid Journal 2 payload.');
    }
    const entries = input.entries;
    const serialized = JSON.stringify(entries);
    if (serialized.length > 850000) {
      throw new EndpointError('Journal 2 is too large to sync. Remove a large attachment or sketch.');
    }
    for (const entry of entries) {
      if (!entry || typeof entry.id !== 'string' || entry.id.length > 100 ||
          typeof entry.title !== 'string' || typeof entry.content !== 'string' ||
          typeof entry.date !== 'string' || entry.title.length > 1000 ||
          entry.content.length > 50000 || (entry.attachment && String(entry.attachment.dataUrl || '').length > 450000) ||
          (entry.sketch && String(entry.sketch).length > 260000) ||
          (entry.coverText !== undefined && (typeof entry.coverText !== 'string' || entry.coverText.length > 40)) ||
          (entry.day !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(String(entry.day)))) {
        throw new EndpointError('One Journal 2 page is too large or invalid.');
      }
    }
    if (input.expectedUpdatedAt !== undefined && (!Number.isSafeInteger(input.expectedUpdatedAt) || input.expectedUpdatedAt < 0)) {
      throw new EndpointError('Invalid sync version.');
    }
    const result = await saveLegacy(userClaudeJournal2, 'entries', userId, entries, input.expectedUpdatedAt);
    return { ...result, count: entries.length };
  }

  throw new EndpointError('Unknown Journal 2 action.');
}
