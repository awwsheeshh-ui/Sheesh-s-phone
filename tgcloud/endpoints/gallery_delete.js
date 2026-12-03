import { api, db, EndpointError } from 'sdk';
import { and, eq } from 'sdk/db';
import { galleryItems } from '../schema.js';

import { STORAGE_CHANNEL_ID } from '../lib/config.js';

export default async function (input, ctx) {
  const user = ctx?.initData?.user;
  if (!user || !Number.isSafeInteger(user.id) || user.id <= 0) {
    throw new EndpointError('Open Shytphone from Telegram to manage your Gallery.');
  }

  const ids = [...new Set((Array.isArray(input?.ids) ? input.ids : [])
    .map(Number).filter(id => Number.isSafeInteger(id) && id > 0))].slice(0, 30);
  if (!ids.length) throw new EndpointError('Select at least one photo.');

  const deleted = [];
  const failed = [];
  for (const id of ids) {
    const where = and(
      eq(galleryItems.id, id),
      eq(galleryItems.channelId, STORAGE_CHANNEL_ID),
      eq(galleryItems.userId, user.id),
    );
    const row = await db.select().from(galleryItems).where(where).get();
    if (!row) {
      failed.push({ id, error: 'Photo not found in your personal Gallery.' });
      continue;
    }
    try {
      const result = await api.deleteMessage({
        chat_id: STORAGE_CHANNEL_ID,
        message_id: row.messageId,
      });
      if (result === false || result?.ok === false) {
        throw new Error(result?.description || 'Telegram did not confirm deletion.');
      }
      await db.delete(galleryItems).where(where).run();
      deleted.push(id);
    } catch (error) {
      failed.push({ id, error: String(error?.description || error?.message || error).slice(0, 180) });
    }
  }

  return { deleted, failed, deletedCount: deleted.length, failedCount: failed.length };
}
