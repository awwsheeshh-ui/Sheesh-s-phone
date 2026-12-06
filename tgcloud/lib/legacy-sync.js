import { db } from 'sdk';
import { and, eq, sql } from 'sdk/db';

// Opt-in compare-and-swap for the original snapshot tables. Older clients may
// omit expectedUpdatedAt; they retain the original last-writer-wins behavior.
export async function saveLegacy(table, columnName, userId, data, expectedUpdatedAt) {
  const now = Math.max(Date.now(), (expectedUpdatedAt || 0) + 1);
  const values = { userId, [columnName]: data, updatedAt: now };
  if (expectedUpdatedAt === undefined) {
    const rows = await db.insert(table).values(values).onConflictDoUpdate({ target: table.userId, set: { [columnName]: data, updatedAt: sql`max(${table.updatedAt} + 1, ${now})` } }).returning().run();
    return { ok: true, updatedAt: rows[0].updatedAt };
  }
  const rows = expectedUpdatedAt === 0
    ? await db.insert(table).values(values).onConflictDoNothing({ target: table.userId }).returning().run()
    : await db.update(table).set({ [columnName]: data, updatedAt: now }).where(and(eq(table.userId, userId), eq(table.updatedAt, expectedUpdatedAt))).returning().run();
  return rows.length ? { ok: true, updatedAt: now } : { ok: false, conflict: true };
}
