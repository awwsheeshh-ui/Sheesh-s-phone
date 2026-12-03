import { db, EndpointError } from 'sdk';
import { eq } from 'sdk/db';
import { userShytLyf } from '../schema.js';

export default async function (input, ctx) {
  const user = ctx?.initData?.user;
  if (!user || !Number.isSafeInteger(user.id) || user.id <= 0) {
    throw new EndpointError('Open Shytphone from Telegram to sync Shyt Lyf.');
  }
  const action = input?.action || 'load';
  if (action === 'load') {
    const row = await db.select().from(userShytLyf)
      .where(eq(userShytLyf.userId, user.id)).get();
    return { data: row?.data || null };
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
    await db.insert(userShytLyf).values({
      userId: user.id, data, updatedAt: Date.now(),
    }).onConflictDoUpdate({
      target: userShytLyf.userId,
      set: { data, updatedAt: Date.now() },
    }).run();
    return { ok: true, updatedAt: Date.now() };
  }
  throw new EndpointError('Unknown Shyt Lyf action.');
}
