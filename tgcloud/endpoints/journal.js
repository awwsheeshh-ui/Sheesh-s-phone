import { db, EndpointError } from 'sdk';
import { eq } from 'sdk/db';
import { userJournal } from '../schema.js';
import { saveLegacy } from '../lib/legacy-sync.js';
import { tryProjectSnapshot } from '../lib/projections.js';

export default async function (input, ctx) {
  const user = ctx?.initData?.user;
  if (!user || !Number.isSafeInteger(user.id) || user.id <= 0) {
    throw new EndpointError('Open Shytphone from Telegram to sync your private Journal.');
  }

  const action = input?.action || 'load';
  if (action === 'load') {
    const row = await db.select().from(userJournal)
      .where(eq(userJournal.userId, user.id)).get();
    const entries = Array.isArray(row?.entries) ? row.entries : [];
    if (row) await tryProjectSnapshot('journal', user.id, row.updatedAt, entries);
    return { entries, updatedAt: row?.updatedAt || 0 };
  }

  if (action === 'save') {
    if (!Array.isArray(input?.entries) || input.entries.length > 500) {
      throw new EndpointError('Invalid Journal payload.');
    }
    const entries = input.entries;
    const serialized = JSON.stringify(entries);
    if (serialized.length > 850000) {
      throw new EndpointError('Journal is too large to sync. Remove a large attachment or sketch.');
    }
    for (const entry of entries) {
      if (!entry || typeof entry.id !== 'string' || entry.id.length > 100 ||
          typeof entry.title !== 'string' || typeof entry.content !== 'string' ||
          typeof entry.date !== 'string' || entry.title.length > 1000 ||
          entry.content.length > 50000 || (entry.attachment && String(entry.attachment.dataUrl || '').length > 450000) ||
          (entry.sketch && String(entry.sketch).length > 260000)) {
        throw new EndpointError('One Journal page is too large or invalid.');
      }
    }
    if (input.expectedUpdatedAt !== undefined && (!Number.isSafeInteger(input.expectedUpdatedAt) || input.expectedUpdatedAt < 0)) throw new EndpointError('Invalid sync version.');
    const result = await saveLegacy(userJournal, 'entries', user.id, entries, input.expectedUpdatedAt);
    if (result.ok) await tryProjectSnapshot('journal', user.id, result.updatedAt, entries);
    return { ...result, count: entries.length };
  }

  throw new EndpointError('Unknown Journal action.');
}
