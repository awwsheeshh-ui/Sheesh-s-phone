import { db, EndpointError } from 'sdk';
import { eq } from 'sdk/db';
import { userNotes } from '../schema.js';
import { saveLegacy } from '../lib/legacy-sync.js';
import { tryProjectSnapshot } from '../lib/projections.js';
import { sanitizeRichHtml } from '../lib/sanitize.js';

export default async function (input, ctx) {
  const user = ctx?.initData?.user;
  if (!user || !Number.isSafeInteger(user.id) || user.id <= 0) {
    throw new EndpointError('Open Shytphone from Telegram to sync your notes.');
  }

  const action = input?.action || 'load';
  if (action === 'load') {
    const row = await db.select().from(userNotes)
      .where(eq(userNotes.userId, user.id)).get();
    const notes = Array.isArray(row?.notes) ? row.notes.map(note => note && typeof note.content === 'string' ? { ...note, content: sanitizeRichHtml(note.content) } : note) : [];
    if (row) await tryProjectSnapshot('notes', user.id, row.updatedAt, notes);
    return { notes, updatedAt: row?.updatedAt || 0 };
  }

  if (action === 'save') {
    if (!Array.isArray(input?.notes) || input.notes.length > 500) {
      throw new EndpointError('Invalid notes payload.');
    }
    const notes = input.notes;
    const serialized = JSON.stringify(notes);
    if (serialized.length > 700000) {
      throw new EndpointError('Notes are too large to sync. Try smaller images.');
    }
    for (const note of notes) {
      if (!note || typeof note.id !== 'string' || note.id.length > 100 ||
          typeof note.title !== 'string' || typeof note.content !== 'string' ||
          note.title.length > 5000 || note.content.length > 400000) {
        throw new EndpointError('One of your notes is too large or invalid.');
      }
    }
    if (input.expectedUpdatedAt !== undefined && (!Number.isSafeInteger(input.expectedUpdatedAt) || input.expectedUpdatedAt < 0)) throw new EndpointError('Invalid sync version.');
    const sanitized = notes.map(note => ({ ...note, content: sanitizeRichHtml(note.content) }));
    const result = await saveLegacy(userNotes, 'notes', user.id, sanitized, input.expectedUpdatedAt);
    if (result.ok) await tryProjectSnapshot('notes', user.id, result.updatedAt, sanitized);
    return { ...result, count: notes.length };
  }

  throw new EndpointError('Unknown notes action.');
}
