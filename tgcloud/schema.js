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

// Claude Journal is a separate app from Journal (user_journal). It keeps its own
// snapshot so the two can never overwrite each other's pages.
export const userClaudeJournal = table('user_claude_journal', {
  userId: integer('user_id').primaryKey(),
  entries: json('entries').notNull(),
  updatedAt: integer('updated_at').notNull().default(sql`(unixepoch())`),
});

// Journal 2 is a separate app from Journal and Claude Journal. It keeps its own
// snapshot so none of them can overwrite another's pages.
export const userClaudeJournal2 = table('user_claude_journal2', {
  userId: integer('user_id').primaryKey(),
  entries: json('entries').notNull(),
  updatedAt: integer('updated_at').notNull().default(sql`(unixepoch())`),
});

// Sheesh's Lyf 2 is a separate app from Sheesh's Lyf and Shyt Lyf.
export const userSheeshLyf2 = table('user_sheesh_lyf2', {
  userId: integer('user_id').primaryKey(),
  data: json('data').notNull(),
  updatedAt: integer('updated_at').notNull().default(sql`(unixepoch())`),
});

// Sheesh's Lyf is a separate app from Shyt Lyf (user_shyt_lyf).
export const userSheeshLyf = table('user_sheesh_lyf', {
  userId: integer('user_id').primaryKey(),
  data: json('data').notNull(),
  updatedAt: integer('updated_at').notNull().default(sql`(unixepoch())`),
});

// Standalone Goals sync state. Legacy tables above are intentionally retained.
export const userGoals = table('user_goals', {
  userId: integer('user_id').primaryKey(),
  goals: json('goals').notNull(),
  tasks: json('tasks').notNull(),
  revision: integer('revision').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export const userTodos = table('user_todos', {
  userId: integer('user_id').primaryKey(),
  data: json('data').notNull(),
  revision: integer('revision').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

// A PIN is an interface lock, not encryption of the notes themselves.
export const userNoteSettings = table('user_note_settings', {
  userId: integer('user_id').primaryKey(),
  salt: text('salt').notNull(),
  pinHash: text('pin_hash').notNull(),
  createdAt: integer('created_at').notNull(),
});

export const userPreferences = table('user_preferences', {
  userId: integer('user_id').primaryKey(),
  data: json('data').notNull(),
  revision: integer('revision').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

// Derived, per-record projections of the authoritative legacy/snapshot rows.
// Versions make multi-call backfills safe: incomplete generations are ignored.
export const normalizedSnapshots = table('normalized_snapshots', {
  userId: integer('user_id').notNull(),
  feature: text('feature').notNull(),
  version: integer('version').notNull(),
  counts: json('counts').notNull(),
  completedAt: integer('completed_at').notNull(),
}, t => ({ uniqueSnapshot: uniqueIndex('uidx_normalized_snapshot').on(t.userId, t.feature, t.version) }));

export const noteItems = table('note_items', {
  userId: integer('user_id').notNull(),
  version: integer('version').notNull(),
  position: integer('position').notNull(),
  itemId: text('item_id').notNull(),
  data: json('data').notNull(),
}, t => ({ uniqueItem: uniqueIndex('uidx_note_items_snapshot').on(t.userId, t.version, t.position) }));

export const journalEntries = table('journal_entries', {
  userId: integer('user_id').notNull(),
  version: integer('version').notNull(),
  position: integer('position').notNull(),
  itemId: text('item_id').notNull(),
  data: json('data').notNull(),
}, t => ({ uniqueItem: uniqueIndex('uidx_journal_entries_snapshot').on(t.userId, t.version, t.position) }));

export const todoItems = table('todo_items', {
  userId: integer('user_id').notNull(),
  version: integer('version').notNull(),
  position: integer('position').notNull(),
  itemId: text('item_id').notNull(),
  data: json('data').notNull(),
}, t => ({ uniqueItem: uniqueIndex('uidx_todo_items_snapshot').on(t.userId, t.version, t.position) }));

export const todoLists = table('todo_lists', {
  userId: integer('user_id').notNull(),
  version: integer('version').notNull(),
  position: integer('position').notNull(),
  itemId: text('item_id').notNull(),
  data: json('data').notNull(),
}, t => ({ uniqueItem: uniqueIndex('uidx_todo_lists_snapshot').on(t.userId, t.version, t.position) }));

export const goalItems = table('goal_items', {
  userId: integer('user_id').notNull(),
  version: integer('version').notNull(),
  position: integer('position').notNull(),
  itemId: text('item_id').notNull(),
  data: json('data').notNull(),
}, t => ({ uniqueItem: uniqueIndex('uidx_goal_items_snapshot').on(t.userId, t.version, t.position) }));

export const goalTasks = table('goal_tasks', {
  userId: integer('user_id').notNull(),
  version: integer('version').notNull(),
  position: integer('position').notNull(),
  itemId: text('item_id').notNull(),
  data: json('data').notNull(),
}, t => ({ uniqueItem: uniqueIndex('uidx_goal_tasks_snapshot').on(t.userId, t.version, t.position) }));

export const shytLyfGoals = table('shyt_lyf_goals', {
  userId: integer('user_id').notNull(),
  version: integer('version').notNull(),
  position: integer('position').notNull(),
  itemId: text('item_id').notNull(),
  data: json('data').notNull(),
}, t => ({ uniqueItem: uniqueIndex('uidx_shyt_lyf_goals_snapshot').on(t.userId, t.version, t.position) }));

export const shytLyfHabits = table('shyt_lyf_habits', {
  userId: integer('user_id').notNull(),
  version: integer('version').notNull(),
  position: integer('position').notNull(),
  itemId: text('item_id').notNull(),
  data: json('data').notNull(),
}, t => ({ uniqueItem: uniqueIndex('uidx_shyt_lyf_habits_snapshot').on(t.userId, t.version, t.position) }));

export const shytLyfPlan = table('shyt_lyf_plan', {
  userId: integer('user_id').notNull(),
  version: integer('version').notNull(),
  position: integer('position').notNull(),
  itemId: text('item_id').notNull(),
  data: json('data').notNull(),
}, t => ({ uniqueItem: uniqueIndex('uidx_shyt_lyf_plan_snapshot').on(t.userId, t.version, t.position) }));

export const shytLyfCheckins = table('shyt_lyf_checkins', {
  userId: integer('user_id').notNull(),
  version: integer('version').notNull(),
  position: integer('position').notNull(),
  itemId: text('item_id').notNull(),
  data: json('data').notNull(),
}, t => ({ uniqueItem: uniqueIndex('uidx_shyt_lyf_checkins_snapshot').on(t.userId, t.version, t.position) }));

export const shytLyfJournal = table('shyt_lyf_journal', {
  userId: integer('user_id').notNull(),
  version: integer('version').notNull(),
  position: integer('position').notNull(),
  itemId: text('item_id').notNull(),
  data: json('data').notNull(),
}, t => ({ uniqueItem: uniqueIndex('uidx_shyt_lyf_journal_snapshot').on(t.userId, t.version, t.position) }));

export const shytLyfEvents = table('shyt_lyf_events', {
  userId: integer('user_id').notNull(),
  version: integer('version').notNull(),
  position: integer('position').notNull(),
  itemId: text('item_id').notNull(),
  data: json('data').notNull(),
}, t => ({ uniqueItem: uniqueIndex('uidx_shyt_lyf_events_snapshot').on(t.userId, t.version, t.position) }));

export const userBookmarks = table('user_bookmarks', {
  userId: integer('user_id').notNull(),
  version: integer('version').notNull(),
  position: integer('position').notNull(),
  itemId: text('item_id').notNull(),
  data: json('data').notNull(),
}, t => ({ uniqueItem: uniqueIndex('uidx_user_bookmarks_snapshot').on(t.userId, t.version, t.position) }));

export const userWidgets = table('user_widgets', {
  userId: integer('user_id').notNull(),
  version: integer('version').notNull(),
  position: integer('position').notNull(),
  itemId: text('item_id').notNull(),
  data: json('data').notNull(),
}, t => ({ uniqueItem: uniqueIndex('uidx_user_widgets_snapshot').on(t.userId, t.version, t.position) }));


// Journal page media is stored as Telegram file references, not base64 blobs
// inside the JSON snapshot. Ownership is bound to the verified Mini App user.
export const journalMedia = table('journal_media', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: integer('user_id').notNull(),
  fileId: text('file_id').notNull(),
  messageId: integer('message_id').notNull(),
  mimeType: text('mime_type').notNull(),
  size: integer('size').notNull(),
  createdAt: integer('created_at').notNull().default(sql`(unixepoch())`),
}, t => ({
  ownerNewest: index('idx_journal_media_owner_newest').on(t.userId, t.createdAt),
  uniqueMessage: uniqueIndex('uidx_journal_media_message').on(t.messageId),
}));


// Audio library items are indexed per verified Telegram owner; media bytes stay in Telegram storage.
export const musicItems = table('music_items', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  channelId: integer('channel_id').notNull(),
  messageId: integer('message_id').notNull(),
  fileId: text('file_id').notNull(),
  fileUniqueId: text('file_unique_id').notNull(),
  userId: integer('user_id').notNull(),
  mimeType: text('mime_type').notNull(),
  fileName: text('file_name'),
  title: text('title'),
  artist: text('artist'),
  duration: integer('duration').notNull().default(0),
  fileSize: integer('file_size').notNull().default(0),
  createdAt: integer('created_at').notNull().default(sql`(unixepoch())`),
}, t => ({
  uniqueMedia: uniqueIndex('uidx_music_media').on(t.channelId, t.messageId, t.fileUniqueId),
  ownerNewest: index('idx_music_owner_newest').on(t.userId, t.createdAt),
}));

export const musicUploadSessions = table('music_upload_sessions', {
  userId: integer('user_id').primaryKey(),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
  startedAt: integer('started_at').notNull().default(sql`(unixepoch())`),
});


// Per-owner playlist snapshot; track bytes remain in Telegram storage.
export const musicPlaylists = table('music_playlists', {
  userId: integer('user_id').primaryKey(),
  data: json('data').notNull(),
  revision: integer('revision').notNull().default(0),
  updatedAt: integer('updated_at').notNull().default(0),
});


// Shared Omnitrix gate. The PIN hash is global; unlock state is per Telegram user.
export const appAccessMembers = table('app_access_members', {
  userId: integer('user_id').primaryKey(),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(false),
  unlocked: integer('unlocked', { mode: 'boolean' }).notNull().default(false),
  ownerWorkspace: integer('owner_workspace', { mode: 'boolean' }).notNull().default(false),
  ownerWorkspaceAt: integer('owner_workspace_at').notNull().default(0),
  failedAttempts: integer('failed_attempts').notNull().default(0),
  lockedUntil: integer('locked_until').notNull().default(0),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export const appLockSettings = table('app_lock_settings', {
  id: integer('id').primaryKey(),
  salt: text('salt').notNull(),
  pinHash: text('pin_hash').notNull(),
  iterations: integer('iterations').notNull(),
  updatedAt: integer('updated_at').notNull(),
});


// Records first lock-screen visits so the owner is notified once per Telegram account.
export const appAccessVisits = table('app_access_visits', {
  userId: integer('user_id').primaryKey(),
  firstSeenAt: integer('first_seen_at').notNull(),
  lastSeenAt: integer('last_seen_at').notNull(),
  notifiedAt: integer('notified_at').notNull().default(0),
  firstName: text('first_name'),
  lastName: text('last_name'),
  username: text('username'),
});


// Autonomous Journal manual edits, one row per user and page. Purely additive: it never touches
// Journal / Journal 2 tables. Generated page content is not stored - only the user's own layer.
export const userAutonomousJournalPages = table('user_autonomous_journal_pages', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: integer('user_id').notNull(),
  pageId: text('page_id').notNull(),
  rev: integer('rev').notNull().default(1),
  data: json('data').notNull(),
  updatedAt: integer('updated_at').notNull(),
}, (t) => ({
  uniquePage: uniqueIndex('uidx_autojournal_user_page').on(t.userId, t.pageId),
  byUpdated: index('idx_autojournal_user_updated').on(t.userId, t.updatedAt),
}));
