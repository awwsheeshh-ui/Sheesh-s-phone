import { api, db, EndpointError, InputFile } from 'sdk';
import { and, eq } from 'sdk/db';
import { journalMedia } from '../schema.js';
import { decodeJournalImage, encodeJournalImage, JOURNAL_MEDIA_MAX_BYTES } from '../lib/journal-media.js';
import { STORAGE_CHANNEL_ID } from '../lib/config.js';


const MAX_BYTES = JOURNAL_MEDIA_MAX_BYTES;
const MAX_IDS = 20;

export default async function (input, ctx) {
  const user = ctx?.initData?.user;
  if (!user || !Number.isSafeInteger(user.id) || user.id <= 0) {
    throw new EndpointError('Open Shytphone from Telegram to manage Journal images.');
  }

  const action = input?.action || 'get';
  if (action === 'upload') {
    let decoded;
    try { decoded = decodeJournalImage(input.dataUrl); }
    catch (error) { throw new EndpointError(String(error?.message || 'Invalid image.')); }
    const { bytes, mimeType } = decoded;
    const existingCount = await db.$count(journalMedia, eq(journalMedia.userId, user.id));
    if (existingCount >= 300) throw new EndpointError('Journal image limit reached. Remove unused images before adding more.');
    const ext = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
    const message = await api.sendPhoto({
      chat_id: STORAGE_CHANNEL_ID,
      photo: new InputFile(bytes, 'journal-image.' + ext, { type: mimeType }),
      caption: 'Private Shytphone Journal media',
    });
    const photo = Array.isArray(message?.photo) ? message.photo[message.photo.length - 1] : null;
    if (!message?.message_id || !photo?.file_id) throw new EndpointError('Telegram did not confirm the image upload.');
    const rows = await db.insert(journalMedia).values({
      userId: user.id,
      fileId: photo.file_id,
      messageId: message.message_id,
      mimeType,
      size: bytes.length,
      createdAt: Math.floor(Date.now() / 1000),
    }).returning().run();
    return { id: rows[0].id, mimeType, size: bytes.length };
  }

  if (action === 'get') {
    const ids = [...new Set((Array.isArray(input?.ids) ? input.ids : [])
      .map(Number).filter(id => Number.isSafeInteger(id) && id > 0))].slice(0, MAX_IDS);
    const items = [];
    for (const id of ids) {
      const row = await db.select().from(journalMedia)
        .where(and(eq(journalMedia.id, id), eq(journalMedia.userId, user.id))).get();
      if (!row) continue;
      try {
        const bytes = await api.getFileContent(row.fileId);
        if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > MAX_BYTES) continue;
        items.push({ id: row.id, dataUrl: encodeJournalImage(bytes, row.mimeType) });
      } catch (error) {
        console.warn('Journal media load failed', row.id, error);
      }
    }
    return { items };
  }

  if (action === 'delete') {
    const id = Number(input?.id);
    if (!Number.isSafeInteger(id) || id <= 0) throw new EndpointError('Select a valid Journal image.');
    const where = and(eq(journalMedia.id, id), eq(journalMedia.userId, user.id));
    const row = await db.select().from(journalMedia).where(where).get();
    if (!row) throw new EndpointError('Journal image not found.');
    const result = await api.deleteMessage({ chat_id: STORAGE_CHANNEL_ID, message_id: row.messageId });
    if (result === false || result?.ok === false) throw new EndpointError('Telegram did not confirm image deletion.');
    await db.delete(journalMedia).where(where).run();
    return { ok: true, id };
  }

  throw new EndpointError('Unknown Journal media action.');
}
