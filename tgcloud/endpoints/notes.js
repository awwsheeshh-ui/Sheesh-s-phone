import { db, EndpointError } from 'sdk';
import { eq } from 'sdk/db';
import { userNotes } from '../schema.js';

export default async function (input, ctx) {
  const user = ctx?.initData?.user;
  if (!user || !Number.isSafeInteger(user.id) || user.id <= 0) {
    throw new EndpointError('Open Shytphone from Telegram to sync your notes.');
  }

  const action = input?.action || 'load';
  if (action === 'load') {
    const row = await db.select().from(userNotes)
      .where(eq(userNotes.userId, user.id)).get();
    return { notes: Array.isArray(row?.notes) ? row.notes : [] };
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
    await db.insert(userNotes).values({
      userId: user.id,
      notes,
      updatedAt: Date.now(),
    }).onConflictDoUpdate({
      target: userNotes.userId,
      set: { notes, updatedAt: Date.now() },
    }).run();
    return { ok: true, count: notes.length };
  }

  throw new EndpointError('Unknown notes action.');
}
