import { db, EndpointError } from 'sdk';
import { and, eq } from 'sdk/db';
import { userGoals } from '../schema.js';
import { requireUser } from '../lib/auth.js';
import { validateGoals } from '../lib/validation.js';
import { tryProjectSnapshot } from '../lib/projections.js';

export default async function (input, ctx) {
  const userId = await requireUser(ctx);
  const action = input?.action || 'load';
  if (action === 'load') {
    const row = await db.select().from(userGoals).where(eq(userGoals.userId, userId)).get();
    if (row) await tryProjectSnapshot('goals', userId, row.revision, {goals:row.goals,tasks:row.tasks});
    return row ? { goals: row.goals, tasks: row.tasks, revision: row.revision } : { goals: [], tasks: [], revision: 0 };
  }
  if (action !== 'save') throw new EndpointError('Unknown Goals action.');
  const { goals, tasks, revision } = input;
  if (!Number.isSafeInteger(revision) || revision < 0 || !validateGoals(goals, tasks)) {
    throw new EndpointError('Invalid or oversized Goals data.');
  }
  // The revision predicate makes the write atomic: stale clients cannot erase
  // changes from another device. A new user's initial insert is atomic too.
  const values = { userId, goals, tasks, revision: revision + 1, updatedAt: Date.now() };
  const changed = revision === 0
    ? await db.insert(userGoals).values(values).onConflictDoNothing({ target: userGoals.userId }).returning().run()
    : await db.update(userGoals).set(values).where(and(eq(userGoals.userId, userId), eq(userGoals.revision, revision))).returning().run();
  if (!changed.length) return { ok: false, conflict: true };
  await tryProjectSnapshot('goals', userId, revision + 1, {goals,tasks});
  return { ok: true, revision: revision + 1 };
}
