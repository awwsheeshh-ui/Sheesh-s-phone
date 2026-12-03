import { api, db, EndpointError } from 'sdk';
import { desc, eq, and } from 'sdk/db';
import { galleryItems } from '../schema.js';

const STORAGE_CHANNEL_ID = -1006010068271;
const MAX_ITEMS = 8;

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function decodeBase64(raw) {
  const clean=String(raw).replace(/[^A-Za-z0-9+/=]/g,'');
  const out=[];
  let buffer=0,bits=0;
  for(const ch of clean){
    if(ch==='=')break;
    const value=BASE64_CHARS.indexOf(ch);if(value<0)continue;
    buffer=(buffer<<6)|value;bits+=6;
    if(bits>=8){bits-=8;out.push((buffer>>bits)&255)}
  }
  return Uint8Array.from(out);
}
function normalizeBytes(value) {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  if (Array.isArray(value)) return Uint8Array.from(value);
  if (typeof value === 'string') {
    const raw = value.replace(/^data:[^,]+;base64,/, '');
    return decodeBase64(raw);
  }
  if (value?.arrayBuffer && typeof value.arrayBuffer === 'function') return value.arrayBuffer();
  if (value?.data !== undefined) return normalizeBytes(value.data);
  if (value?.bytes !== undefined) return normalizeBytes(value.bytes);
  if (value?.content !== undefined) return normalizeBytes(value.content);
  if (value?.buffer instanceof ArrayBuffer) return new Uint8Array(value.buffer);
  throw new TypeError('Telegram returned an unsupported image byte format');
}
async function resolveBytes(value) {
  const normalized = normalizeBytes(value);
  return normalized instanceof Promise ? new Uint8Array(await normalized) : normalized;
}

function toBase64(value) {
  const bytes=normalizeBytes(value);
  let out='';
  for(let i=0;i<bytes.length;i+=3){
    const a=bytes[i],hasB=i+1<bytes.length,hasC=i+2<bytes.length;
    const b=hasB?bytes[i+1]:0,c=hasC?bytes[i+2]:0;
    out+=BASE64_CHARS[a>>2];
    out+=BASE64_CHARS[((a&3)<<4)|(b>>4)];
    out+=hasB?BASE64_CHARS[((b&15)<<2)|(c>>6)]:'=';
    out+=hasC?BASE64_CHARS[c&63]:'=';
  }
  return out;
}

export default async function (_input, ctx) {
  const user = ctx?.initData?.user;
  if (!user || !Number.isSafeInteger(user.id) || user.id <= 0) {
    throw new EndpointError('Open Shytphone from Telegram to view your gallery.');
  }

  let isAdmin = false;
  let channelStatus = null;
  let channelError = null;
  try {
    const bot = await api.getMe();
    const member = await api.getChatMember({
      chat_id: STORAGE_CHANNEL_ID,
      user_id: bot.id,
    });
    channelStatus = member.status;
    isAdmin = member.status === 'administrator' || member.status === 'creator';
  } catch (error) {
    channelError = String(error?.description || error?.message || 'Channel access check failed').slice(0, 240);
  }

  const rows = await db.select().from(galleryItems)
    .where(and(eq(galleryItems.channelId, STORAGE_CHANNEL_ID), eq(galleryItems.userId, user.id)))
    .orderBy(desc(galleryItems.createdAt), desc(galleryItems.id))
    .limit(MAX_ITEMS)
    .all();

  const loaded = await Promise.all(rows.map(async row => {
    try {
      // TGCloud's getFileContent returns the file bytes as a Uint8Array.
      const bytes = await api.getFileContent(row.fileId);
      if (!(bytes instanceof Uint8Array) || !bytes.length) {
        throw new Error('Telegram returned empty or invalid image bytes');
      }
      const base64 = toBase64(bytes);
      return {
        ok: true,
        item: {
          id: row.id,
          type: row.mediaType,
          mimeType: row.mimeType || 'image/jpeg',
          dataUrl: 'data:' + (row.mimeType || 'image/jpeg') + ';base64,' + base64,
          caption: row.caption || '',
          date: row.createdAt,
          messageId: row.messageId,
        },
      };
    } catch (error) {
      console.warn('Gallery media could not be loaded', row.id, error);
      return {
        ok: false,
        failed: { id: row.id, messageId: row.messageId, error: String(error?.message || error).slice(0, 180) },
      };
    }
  }));
  const items = loaded.filter(x => x.ok).map(x => x.item);
  const failedItems = loaded.filter(x => !x.ok).map(x => x.failed);
  const failedCount = failedItems.length;

  return {
    items,
    count: items.length,
    indexedCount: rows.length,
    failedCount,
    failedItems,
    isAdmin,
    channelStatus,
    channelError,
    channelId: STORAGE_CHANNEL_ID,
  };
}
