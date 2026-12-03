import { db } from 'sdk';
import { and, eq } from 'sdk/db';
import { galleryItems } from '../schema.js';

const STORAGE_CHANNEL_ID = -1006010068271;

export default async function (message) {
  if (Number(message?.chat?.id) !== STORAGE_CHANNEL_ID) return;

  const rawCaption = String(message.caption || '');
  const ownerMatch = rawCaption.match(/\[shytphone_user:(\d+)\]/);
  const parsedOwner = ownerMatch ? Number(ownerMatch[1]) : null;
  const userId = Number.isSafeInteger(parsedOwner) && parsedOwner > 0 ? parsedOwner : null;
  const caption = rawCaption.replace(/\n?\[shytphone_user:\d+\]/g, '').trim().slice(0, 1000);
  const createdAt = Number(message.date) || Math.floor(Date.now() / 1000);
  const messageId = Number(message.message_id);
  const records = [];

  // Telegram sends multiple size variants for one photo. Keep one preview
  // variant per post instead of saving each size as a separate gallery item.
  const photoSizes = Array.isArray(message.photo) ? message.photo : [];
  const photo = photoSizes.length > 1 ? photoSizes[photoSizes.length - 2] : photoSizes[0];
  if (photo?.file_id && photo?.file_unique_id) {
    records.push({
      channelId: STORAGE_CHANNEL_ID,
      messageId,
      fileId: photo.file_id,
      fileUniqueId: photo.file_unique_id,
      userId,
      mediaType: 'photo',
      mimeType: 'image/jpeg',
      caption,
      createdAt,
    });
  }

  const doc = message.document;
  if (
    doc?.file_id &&
    doc?.file_unique_id &&
    String(doc.mime_type || '').startsWith('image/') &&
    (!doc.file_size || Number(doc.file_size) <= 8 * 1024 * 1024)
  ) {
    records.push({
      channelId: STORAGE_CHANNEL_ID,
      messageId,
      fileId: doc.file_id,
      fileUniqueId: doc.file_unique_id,
      userId,
      mediaType: 'image',
      mimeType: String(doc.mime_type),
      caption,
      createdAt,
    });
  }

  for (const record of records) {
    const where = and(
      eq(galleryItems.channelId, record.channelId),
      eq(galleryItems.messageId, record.messageId),
    );
    const existing = await db.select().from(galleryItems).where(where).get();
    if (existing) {
      await db.update(galleryItems).set({
        fileId: record.fileId,
        fileUniqueId: record.fileUniqueId,
        userId: record.userId || existing.userId,
        mediaType: record.mediaType,
        mimeType: record.mimeType,
        caption: record.caption,
        createdAt: record.createdAt,
      }).where(where).run();
    } else {
      await db.insert(galleryItems).values(record).run();
    }
  }
}
