import { EndpointError } from 'sdk';
import { userPreferences } from '../schema.js';
import { requireUser } from '../lib/auth.js';
import { loadSnapshot, saveSnapshot } from '../lib/versioned.js';
import { tryProjectSnapshot } from '../lib/projections.js';
import { validatePreferences } from '../lib/preferences.js';

export default async function(input, ctx) {
  const userId = await requireUser(ctx);
  if (!input?.action || input.action === 'load') {
    const snapshot=await loadSnapshot(userPreferences, userId);
    if (snapshot.data !== null) await tryProjectSnapshot('preferences', userId, snapshot.revision, snapshot.data);
    return snapshot;
  }
  if (input.action !== 'save') throw new EndpointError('Unknown preferences action.');
  if (!Number.isSafeInteger(input.revision) || input.revision < 0 || !validatePreferences(input.data)) {
    throw new EndpointError('Invalid or oversized preferences.');
  }
  const result=await saveSnapshot(userPreferences, userId, input.data, input.revision);
  if (result.ok) await tryProjectSnapshot('preferences', userId, result.revision, input.data);
  return result;
}
