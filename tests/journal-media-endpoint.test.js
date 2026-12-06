import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { decodeJournalImage, encodeJournalImage, JOURNAL_MEDIA_MAX_BYTES } from '../tgcloud/lib/journal-media.js';

const source = readFileSync('tgcloud/endpoints/journal_media.js', 'utf8')
  .replace(/^import .*;\n/gm, '')
  .replace('export default async function', 'async function endpoint') + '\n;endpoint';
const journalMedia = { id: 'id', userId: 'userId', fileId: 'fileId', messageId: 'messageId' };
class EndpointError extends Error {}
class InputFile {
  constructor(bytes, name, options) { this.bytes = bytes; this.name = name; this.options = options; }
}
function makeEndpoint({ row = null, userId = 22 } = {}) {
  const inserted = [], filters = [], uploaded = [];
  const bytes = Uint8Array.from([1, 2, 3, 4]);
  const api = {
    async sendPhoto(params) { uploaded.push(params); return { message_id: 55, photo: [{ file_id: 'tg-file' }] }; },
    async getFileContent(fileId) { assert.equal(fileId, 'tg-file'); return bytes; },
    async deleteMessage(params) { assert.equal(params.chat_id, -1006010068271); return true; },
  };
  const db = {
    async $count() { return 0; },
    select() { return { from() { return { where(condition) { filters.push(condition); return { async get() {
      const owner = Array.isArray(condition) ? condition.find(x => x.column === 'userId') : null;
      return row && owner?.value === row.userId ? row : null;
    } }; } }; } }; },
    insert() { return { values(value) { inserted.push(value); return { returning() { return { async run() { return [{ id: 7 }]; } }; } }; } }; },
    delete() { return { where(condition) { filters.push(condition); return { async run() {} }; } }; },
  };
  const endpoint = runInNewContext(source, {
    api, db, EndpointError, InputFile, journalMedia,
    async requireUser(ctx) { const id = ctx?.initData?.user?.id; if (!Number.isSafeInteger(id) || id <= 0) throw new EndpointError('Open Shytphone from Telegram'); return id; },
    and: (...conditions) => conditions,
    eq: (column, value) => ({ column, value }),
    decodeJournalImage, encodeJournalImage, JOURNAL_MEDIA_MAX_BYTES, Uint8Array,
    STORAGE_CHANNEL_ID: -1006010068271,
    console,
  });
  return { endpoint, inserted, filters, uploaded, bytes };
}

test('Journal media endpoint requires verified Telegram identity', async () => {
  const { endpoint } = makeEndpoint();
  await assert.rejects(endpoint({ action: 'get', ids: [7] }, {}), /Open Shytphone from Telegram/);
});

test('Journal media upload stores a Telegram file reference owned by the caller', async () => {
  const { endpoint, inserted, uploaded } = makeEndpoint();
  const dataUrl = encodeJournalImage(Uint8Array.from([9, 8, 7]), 'image/jpeg');
  const result = await endpoint({ action: 'upload', dataUrl }, { initData: { user: { id: 22 } } });
  assert.equal(result.id, 7);
  assert.equal(inserted[0].userId, 22);
  assert.equal(inserted[0].fileId, 'tg-file');
  assert.equal(uploaded[0].chat_id, -1006010068271);
  assert.ok(uploaded[0].photo instanceof InputFile);
});

test('Journal media reads are scoped to the verified owner', async () => {
  const row = { id: 7, userId: 22, fileId: 'tg-file', mimeType: 'image/jpeg' };
  const { endpoint } = makeEndpoint({ row });
  const denied = await endpoint({ action: 'get', ids: [7] }, { initData: { user: { id: 33 } } });
  assert.equal(denied.items.length, 0);
  const allowed = await endpoint({ action: 'get', ids: [7] }, { initData: { user: { id: 22 } } });
  assert.equal(decodeJournalImage(allowed.items[0].dataUrl).bytes.length, 4);
});
