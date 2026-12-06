import { EndpointError } from 'sdk';
import { userTodos } from '../schema.js';
import { requireUser } from '../lib/auth.js';
import { loadSnapshot, saveSnapshot } from '../lib/versioned.js';
import { tryProjectSnapshot } from '../lib/projections.js';
import { validateTodos } from '../lib/validation.js';

export default async function (input, ctx) {
  const userId = await requireUser(ctx);
  if (!input?.action || input.action === 'load') {
    const snapshot=await loadSnapshot(userTodos, userId);
    if (snapshot.data !== null) await tryProjectSnapshot('todos', userId, snapshot.revision, snapshot.data);
    return snapshot;
  }
  if (input.action !== 'save') throw new EndpointError('Unknown To-Do action.');
  if (!Number.isSafeInteger(input.revision) || input.revision < 0 || !validateTodos(input.data)) throw new EndpointError('Invalid or oversized To-Do data.');
  const result=await saveSnapshot(userTodos, userId, input.data, input.revision);
  if (result.ok) await tryProjectSnapshot('todos', userId, result.revision, input.data);
  return result;
}
