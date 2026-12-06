import { db, EndpointError } from 'sdk';
import { eq } from 'sdk/db';
import { userSheeshLyf2 } from '../schema.js';
import { requireUser } from '../lib/auth.js';
import { saveLegacy } from '../lib/legacy-sync.js';

// Sheesh's Lyf 2 is its own app with its own table; it never writes Shyt Lyf or Sheesh's Lyf data.
// The client sends every record plus the `updatedAt` it last saw. A stale write
// is refused so the client can fetch, combine record by record and send again.
export default async function (input, ctx) {
  const userId = await requireUser(ctx);
  const action = input?.action || 'load';

  if (action === 'load') {
    const row = await db.select().from(userSheeshLyf2)
      .where(eq(userSheeshLyf2.userId, userId)).get();
    return { data: row?.data || null, updatedAt: row?.updatedAt || 0 };
  }

  if (action === 'save') {
    const records = input?.data?.records;
    if (!Array.isArray(records) || records.length > 6000) {
      throw new EndpointError("Invalid Sheesh's Lyf 2 data.");
    }
    if (JSON.stringify(records).length > 700000) {
      throw new EndpointError("Sheesh's Lyf 2 data is too large to sync.");
    }
    for (const record of records) {
      if (!record || typeof record.id !== 'string' || record.id.length > 160 ||
          typeof record.k !== 'string' || record.k.length > 12 || !Number.isSafeInteger(record.u)) {
        throw new EndpointError("Invalid Sheesh's Lyf 2 record.");
      }
    }
    if (!Number.isSafeInteger(input.expectedUpdatedAt) || input.expectedUpdatedAt < 0) {
      throw new EndpointError('Invalid sync version.');
    }
    return saveLegacy(userSheeshLyf2, 'data', userId, { v: 1, records }, input.expectedUpdatedAt);
  }

  throw new EndpointError("Unknown Sheesh's Lyf 2 action.");
}
