import { table, integer, text, json, index, uniqueIndex, sql } from 'sdk/db';

export const galleryItems = table('gallery_items', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  channelId: integer('channel_id').notNull(),
  messageId: integer('message_id').notNull(),
  fileId: text('file_id').notNull(),
  fileUniqueId: text('file_unique_id').notNull(),
  userId: integer('user_id'),
  mediaType: text('media_type').notNull(),
  mimeType: text('mime_type'),
  caption: text('caption'),
  createdAt: integer('created_at').notNull().default(sql`(unixepoch())`),
}, (t) => ({
  uniqueMedia: uniqueIndex('uidx_gallery_media').on(t.channelId, t.messageId, t.fileUniqueId),
  newest: index('idx_gallery_newest').on(t.createdAt),
  ownerNewest: index('idx_gallery_owner_newest').on(t.userId, t.createdAt),
}));


export const userNotes = table('user_notes', {
  userId: integer('user_id').primaryKey(),
  notes: json('notes').notNull(),
  updatedAt: integer('updated_at').notNull().default(sql`(unixepoch())`),
});

export const galleryUploadSessions = table('gallery_upload_sessions', {
  userId: integer('user_id').primaryKey(),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
  startedAt: integer('started_at').notNull().default(sql`(unixepoch())`),
});


export const userShytLyf = table('user_shyt_lyf', {
  userId: integer('user_id').primaryKey(),
  data: json('data').notNull(),
  updatedAt: integer('updated_at').notNull().default(sql`(unixepoch())`),
});
export const userJournal = table('user_journal', {
  userId: integer('user_id').primaryKey(),
  entries: json('entries').notNull(),
  updatedAt: integer('updated_at').notNull().default(sql`(unixepoch())`),
});
