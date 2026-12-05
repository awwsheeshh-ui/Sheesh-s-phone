const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export const JOURNAL_MEDIA_MAX_BYTES = 900 * 1024;

export function decodeJournalImage(value) {
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([\s\S]+)$/.exec(String(value || ''));
  if (!match) throw new Error('Only JPEG, PNG or WebP journal images are supported.');
  const raw = match[2];
  if (raw.length > Math.ceil(JOURNAL_MEDIA_MAX_BYTES * 4 / 3) + 8) throw new Error('Image is too large.');
  const out = new Uint8Array(Math.floor(raw.length * 3 / 4));
  let buffer = 0, bits = 0, offset = 0;
  for (const ch of raw) {
    if (ch === '=') break;
    const n = CHARS.indexOf(ch);
    if (n < 0) throw new Error('Invalid image data.');
    buffer = (buffer << 6) | n;
    bits += 6;
    if (bits >= 8) { bits -= 8; out[offset++] = (buffer >> bits) & 255; }
  }
  const bytes = out.slice(0, offset);
  if (!bytes.length || bytes.length > JOURNAL_MEDIA_MAX_BYTES) throw new Error('Image is empty or too large.');
  return { bytes, mimeType: match[1] };
}

export function encodeJournalImage(bytes, mimeType) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i], hasB = i + 1 < bytes.length, hasC = i + 2 < bytes.length;
    const b = hasB ? bytes[i + 1] : 0, c = hasC ? bytes[i + 2] : 0;
    out += CHARS[a >> 2];
    out += CHARS[((a & 3) << 4) | (b >> 4)];
    out += hasB ? CHARS[((b & 15) << 2) | (c >> 6)] : '=';
    out += hasC ? CHARS[c & 63] : '=';
  }
  return 'data:' + mimeType + ';base64,' + out;
}
