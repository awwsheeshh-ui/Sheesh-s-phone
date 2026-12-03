import { db } from 'sdk';
import { and, eq } from 'sdk/db';

// Atomic compare-and-swap for account-scoped JSON snapshots. A missing row has
// revision zero. Callers must validate input and authorize the user first.
export async function loadSnapshot(table, userId) {
  const row = await db.select().from(table).where(eq(table.userId, userId)).get();
  return row ? { data: row.data, revision: row.revision } : { data: null, revision: 0 };
}
export async function saveSnapshot(table, userId, data, revision) {
  const values = { userId, data, revision: revision + 1, updatedAt: Date.now() };
  const changed = revision === 0
    ? await db.insert(table).values(values).onConflictDoNothing({ target: table.userId }).returning().run()
    : await db.update(table).set(values).where(and(eq(table.userId, userId), eq(table.revision, revision))).returning().run();
  return changed.length ? { ok: true, revision: revision + 1 } : { ok: false, conflict: true };
}
