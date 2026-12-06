import { db } from 'sdk';
import { and, eq } from 'sdk/db';
import { galleryItems } from '../schema.js';

import { STORAGE_CHANNEL_ID, GALLERY_MAX_FILE_BYTES } from '../lib/config.js';
import { stripOwnerMarkers, isAllowedImageSize } from '../lib/gallery.js';

export default async function (message) {
  if (Number(message?.chat?.id) !== STORAGE_CHANNEL_ID) return;

  const rawCaption = String(message.caption || '');
  // Captions on channel posts are not proof of ownership. The private-message
  // handler assigns ownership only after the bot copies a verified user's media.
  const userId = null;
  const caption = stripOwnerMarkers(rawCaption).slice(0, 1000);
  const createdAt = Number(message.date) || Math.floor(Date.now() / 1000);
  const messageId = Number(message.message_id);
  const records = [];

  // Telegram sends multiple size variants for one photo. Keep one preview
  // variant per post instead of saving each size as a separate gallery item.
  const photoSizes = Array.isArray(message.photo) ? message.photo : [];
  const photo = photoSizes[photoSizes.length - 1];
  if (photo?.file_id && photo?.file_unique_id && isAllowedImageSize(photo.file_size, GALLERY_MAX_FILE_BYTES)) {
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
    isAllowedImageSize(doc.file_size, GALLERY_MAX_FILE_BYTES)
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
