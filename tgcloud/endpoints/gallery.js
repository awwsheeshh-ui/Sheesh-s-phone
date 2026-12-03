import { api, db, EndpointError } from 'sdk';
import { desc, eq, and } from 'sdk/db';
import { galleryItems } from '../schema.js';

const STORAGE_CHANNEL_ID = -1006010068271;
const MAX_ITEMS = 18;

function normalizeBytes(value) {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  if (Array.isArray(value)) return Uint8Array.from(value);
  if (value?.data !== undefined) return normalizeBytes(value.data);
  if (value?.bytes !== undefined) return normalizeBytes(value.bytes);
  throw new TypeError('Telegram returned an unsupported image byte format');
}

function toBase64(value) {
  const bytes = normalizeBytes(value);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x6000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x6000));
  }
  return btoa(binary);
}

export default async function (_input, ctx) {
  const user = ctx?.initData?.user;
  if (!user || !Number.isSafeInteger(user.id) || user.id <= 0) {
    throw new EndpointError('Open Shytphone from Telegram to view your gallery.');
  }

  let isAdmin = false;
  let channelStatus = null;
  let channelError = null;
  try {
    const bot = await api.getMe();
    const member = await api.getChatMember({
      chat_id: STORAGE_CHANNEL_ID,
      user_id: bot.id,
    });
    channelStatus = member.status;
    isAdmin = member.status === 'administrator' || member.status === 'creator';
  } catch (error) {
    channelError = String(error?.description || error?.message || 'Channel access check failed').slice(0, 240);
  }

  const rows = await db.select().from(galleryItems)
    .where(and(eq(galleryItems.channelId, STORAGE_CHANNEL_ID), eq(galleryItems.userId, user.id)))
    .orderBy(desc(galleryItems.createdAt), desc(galleryItems.id))
    .limit(MAX_ITEMS)
    .all();

  const items = [];
  let failedCount = 0;
  for (const row of rows) {
    try {
      const bytes = await api.getFileContent(row.fileId);
      const base64 = toBase64(bytes);
      items.push({
        id: row.id,
        type: row.mediaType,
        mimeType: row.mimeType || 'image/jpeg',
        dataUrl: 'data:' + (row.mimeType || 'image/jpeg') + ';base64,' + base64,
        caption: row.caption || '',
        date: row.createdAt,
        messageId: row.messageId,
      });
    } catch (error) {
      failedCount++;
      console.warn('Gallery media could not be loaded', row.id, error);
    }
  }

  return {
    items,
    count: items.length,
    indexedCount: rows.length,
    failedCount,
    isAdmin,
    channelStatus,
    channelError,
    channelId: STORAGE_CHANNEL_ID,
  };
}
