import { api, db, EndpointError } from 'sdk';
import { desc, eq } from 'sdk/db';
import { galleryItems } from '../schema.js';

const STORAGE_CHANNEL_ID = -1006010068271;
const MAX_ITEMS = 24;

function toBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

export default async function (_input, ctx) {
  const user = ctx?.initData?.user;
  if (!user || !Number.isSafeInteger(user.id) || user.id <= 0) {
    throw new EndpointError('Open Shytphone from Telegram to view your gallery.');
  }
  const rows = await db.select().from(galleryItems)
    .where(eq(galleryItems.channelId, STORAGE_CHANNEL_ID))
    .orderBy(desc(galleryItems.createdAt), desc(galleryItems.id))
    .limit(MAX_ITEMS).all();

  const items = [];
  for (const row of rows) {
    try {
      const bytes = await api.getFileContent(row.fileId);
      items.push({
        id: row.id, type: row.mediaType, mimeType: row.mimeType || 'image/jpeg',
        dataUrl: 'data:' + (row.mimeType || 'image/jpeg') + ';base64,' + toBase64(bytes),
        caption: row.caption || '', date: row.createdAt, messageId: row.messageId,
      });
    } catch (error) {
      console.warn('Gallery media could not be loaded', row.id, error);
    }
  }
  return { items, count: items.length, channelId: STORAGE_CHANNEL_ID };
}
