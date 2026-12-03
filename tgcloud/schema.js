import { table, integer, text, index, uniqueIndex, sql } from 'sdk/db';

export const galleryItems = table('gallery_items', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  channelId: integer('channel_id').notNull(),
  messageId: integer('message_id').notNull(),
  fileId: text('file_id').notNull(),
  fileUniqueId: text('file_unique_id').notNull(),
  mediaType: text('media_type').notNull(),
  mimeType: text('mime_type'),
  caption: text('caption'),
  createdAt: integer('created_at').notNull().default(sql`(unixepoch())`),
}, (t) => ({
  uniqueMedia: uniqueIndex('uidx_gallery_media').on(t.channelId, t.messageId, t.fileUniqueId),
  newest: index('idx_gallery_newest').on(t.createdAt),
}));
