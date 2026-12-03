import { db, EndpointError } from 'sdk';
import { eq } from 'sdk/db';
import { userShytLyf } from '../schema.js';
import { saveLegacy } from '../lib/legacy-sync.js';
import { tryProjectSnapshot } from '../lib/projections.js';

export default async function (input, ctx) {
  const user = ctx?.initData?.user;
  if (!user || !Number.isSafeInteger(user.id) || user.id <= 0) {
    throw new EndpointError('Open Shytphone from Telegram to sync Shyt Lyf.');
  }
  const action = input?.action || 'load';
  if (action === 'load') {
    const row = await db.select().from(userShytLyf)
      .where(eq(userShytLyf.userId, user.id)).get();
    if (row) await tryProjectSnapshot('shytlyf', user.id, row.updatedAt, row.data);
    return { data: row?.data || null, updatedAt: row?.updatedAt || 0 };
  }
  if (action === 'save') {
    const data = input?.data;
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new EndpointError('Invalid Shyt Lyf data.');
    }
    const serialized = JSON.stringify(data);
    if (serialized.length > 700000) throw new EndpointError('Shyt Lyf data is too large to sync.');
    for (const key of ['goals','habits','plan','journal','events']) {
      if (!Array.isArray(data[key]) || data[key].length > 2000) {
        throw new EndpointError('Invalid Shyt Lyf ' + key + ' data.');
      }
    }
    if (input.expectedUpdatedAt !== undefined && (!Number.isSafeInteger(input.expectedUpdatedAt) || input.expectedUpdatedAt < 0)) throw new EndpointError('Invalid sync version.');
    const result = await saveLegacy(userShytLyf, 'data', user.id, data, input.expectedUpdatedAt);
    if (result.ok) await tryProjectSnapshot('shytlyf', user.id, result.updatedAt, data);
    return result;
  }
  throw new EndpointError('Unknown Shyt Lyf action.');
}
