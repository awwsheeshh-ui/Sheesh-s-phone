import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeJournalImage, encodeJournalImage, JOURNAL_MEDIA_MAX_BYTES } from '../tgcloud/lib/journal-media.js';

test('Journal media library round-trips image bytes', () => {
  const bytes = Uint8Array.from([0, 1, 2, 3, 127, 128, 254, 255]);
  const dataUrl = encodeJournalImage(bytes, 'image/jpeg');
  const decoded = decodeJournalImage(dataUrl);
  assert.equal(decoded.mimeType, 'image/jpeg');
  assert.deepEqual([...decoded.bytes], [...bytes]);
});

test('Journal media library rejects unsupported types and malformed payloads', () => {
  assert.throws(() => decodeJournalImage('data:text/plain;base64,SGk='), /Only JPEG/);
  assert.throws(() => decodeJournalImage('data:image/jpeg;base64,not valid!'), /Invalid image data/);
});

test('Journal media library enforces the upload size limit', () => {
  const tooLarge = 'A'.repeat(Math.ceil((JOURNAL_MEDIA_MAX_BYTES + 1) * 4 / 3) + 12);
  assert.throws(() => decodeJournalImage('data:image/jpeg;base64,' + tooLarge), /too large/);
});
