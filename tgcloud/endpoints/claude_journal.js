import { db, EndpointError } from 'sdk';
import { eq } from 'sdk/db';
import { userClaudeJournal } from '../schema.js';
import { requireUser } from '../lib/auth.js';
import { saveLegacy } from '../lib/legacy-sync.js';

// Claude Journal is its own app with its own snapshot table. It deliberately
// does not read or write `user_journal` (the Journal app), so the two can be
// used side by side without either overwriting the other.
//
// The payload contract matches the Journal endpoint: the client sends the full
// entry array plus the `updatedAt` it last saw, and a stale write is refused
// instead of clobbering a newer copy.
export default async function (input, ctx) {
  const userId = await requireUser(ctx);

  const action = input?.action || 'load';
  if (action === 'load') {
    const row = await db.select().from(userClaudeJournal)
      .where(eq(userClaudeJournal.userId, userId)).get();
    return {
      entries: Array.isArray(row?.entries) ? row.entries : [],
      updatedAt: row?.updatedAt || 0,
    };
  }

  if (action === 'save') {
    if (!Array.isArray(input?.entries) || input.entries.length > 500) {
      throw new EndpointError('Invalid Claude Journal payload.');
    }
    const entries = input.entries;
    const serialized = JSON.stringify(entries);
    if (serialized.length > 850000) {
      throw new EndpointError('Claude Journal is too large to sync. Remove a large attachment or sketch.');
    }
    for (const entry of entries) {
      if (!entry || typeof entry.id !== 'string' || entry.id.length > 100 ||
          typeof entry.title !== 'string' || typeof entry.content !== 'string' ||
          typeof entry.date !== 'string' || entry.title.length > 1000 ||
          entry.content.length > 50000 || (entry.attachment && String(entry.attachment.dataUrl || '').length > 450000) ||
          (entry.sketch && String(entry.sketch).length > 260000)) {
        throw new EndpointError('One Claude Journal page is too large or invalid.');
      }
    }
    if (input.expectedUpdatedAt !== undefined && (!Number.isSafeInteger(input.expectedUpdatedAt) || input.expectedUpdatedAt < 0)) {
      throw new EndpointError('Invalid sync version.');
    }
    const result = await saveLegacy(userClaudeJournal, 'entries', userId, entries, input.expectedUpdatedAt);
    return { ...result, count: entries.length };
  }

  throw new EndpointError('Unknown Claude Journal action.');
}
