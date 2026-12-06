import { db, EndpointError } from 'sdk';
import { eq } from 'sdk/db';
import { userNoteSettings } from '../schema.js';
import { requireUser } from '../lib/auth.js';

export default async function(input, ctx) {
  const userId = await requireUser(ctx);
  if (!input?.action || input.action === 'load') {
    const row = await db.select().from(userNoteSettings).where(eq(userNoteSettings.userId, userId)).get();
    return { settings: row ? { salt: row.salt, pinHash: row.pinHash } : null };
  }
  if (input.action !== 'create') throw new EndpointError('Unknown note settings action.');
  if (!/^[a-f0-9]{32}$/.test(input.salt || '') || !/^[a-f0-9]{64}$/.test(input.pinHash || '')) throw new EndpointError('Invalid PIN settings.');
  const rows = await db.insert(userNoteSettings).values({ userId, salt: input.salt, pinHash: input.pinHash, createdAt: Date.now() })
    .onConflictDoNothing({ target: userNoteSettings.userId }).returning().run();
  return rows.length ? { ok: true } : { ok: false, conflict: true };
}
