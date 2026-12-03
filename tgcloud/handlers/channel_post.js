import { db } from 'sdk';
import { galleryItems } from '../schema.js';

const STORAGE_CHANNEL_ID = -1006010068271;

export default async function (message) {
  if (Number(message?.chat?.id) !== STORAGE_CHANNEL_ID) return;
  const caption = String(message.caption || '').slice(0, 1000);
  const createdAt = Number(message.date) || Math.floor(Date.now() / 1000);
  const records = [];

  for (const photo of (message.photo || [])) {
    if (!photo?.file_id || !photo?.file_unique_id) continue;
    records.push({
      channelId: STORAGE_CHANNEL_ID, messageId: Number(message.message_id),
      fileId: photo.file_id, fileUniqueId: photo.file_unique_id,
      mediaType: 'photo', mimeType: 'image/jpeg', caption, createdAt,
    });
  }

  const doc = message.document;
  if (doc?.file_id && doc?.file_unique_id && String(doc.mime_type || '').startsWith('image/')) {
    records.push({
      channelId: STORAGE_CHANNEL_ID, messageId: Number(message.message_id),
      fileId: doc.file_id, fileUniqueId: doc.file_unique_id,
      mediaType: 'image', mimeType: String(doc.mime_type), caption, createdAt,
    });
  }

  for (const record of records) {
    await db.insert(galleryItems).values(record)
      .onConflictDoNothing({ target: [galleryItems.channelId, galleryItems.messageId, galleryItems.fileUniqueId] }).run();
  }
}
