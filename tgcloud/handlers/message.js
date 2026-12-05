import { api, db } from 'sdk';
import { eq } from 'sdk/db';
import { galleryUploadSessions, galleryItems, musicUploadSessions, musicItems, appLockSettings } from '../schema.js';
import { APP_OWNER_ID } from '../lib/auth.js';

import { STORAGE_CHANNEL_ID, GALLERY_MAX_FILE_BYTES, MUSIC_MAX_FILE_BYTES } from '../lib/config.js';
import { isAppUserAllowedAndUnlocked } from '../lib/access.js';
import { stripOwnerMarkers, isAllowedImageSize } from '../lib/gallery.js';

export default async function (message) {
  const userId = Number(message?.from?.id);
  const chatId = Number(message?.chat?.id);
  if (!userId || !chatId || message?.chat?.type !== 'private') return;
  if (!(await isAppUserAllowedAndUnlocked(userId))) return;

  const text = String(message.text || '').trim();

  // Owner-only DM fallback for configuring the shared Omnitrix code.
  const setCodeMatch = text.match(/^\/setcode(?:@\w+)?\s+(\d{4})$/i);
  if (userId === APP_OWNER_ID && /^\/setcode(?:@\w+)?(?:\s|$)/i.test(text)) {
    if (!setCodeMatch) {
      await api.sendMessage({ chat_id: chatId, text: 'Use /setcode followed by exactly four digits. The command message is deleted before the code is saved.' });
      return;
    }
    // Delete the incoming command before handling the secret; fail closed if deletion fails.
    try {
      await api.deleteMessage({ chat_id: chatId, message_id: message.message_id });
    } catch (error) {
      console.error('Owner PIN DM command could not be deleted', { code: error?.code || null });
      await api.sendMessage({ chat_id: chatId, text: 'I could not securely remove that message, so the code was not changed. Please use Access Manager instead.' });
      return;
    }
    try {
      const pin = setCodeMatch[1];
      if (!globalThis.crypto?.getRandomValues || !globalThis.crypto?.subtle) throw new Error('Secure cryptography is unavailable');
      const saltBytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
      const salt = [...saltBytes].map(value => value.toString(16).padStart(2, '0')).join('');
      const key = await globalThis.crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
      const bits = await globalThis.crypto.subtle.deriveBits({ name: 'PBKDF2', salt: Uint8Array.from(salt.match(/.{2}/g), part => parseInt(part, 16)), iterations: 160000, hash: 'SHA-256' }, key, 256);
      const pinHash = [...new Uint8Array(bits)].map(value => value.toString(16).padStart(2, '0')).join('');
      const values = { salt, pinHash, iterations: 160000, updatedAt: Math.floor(Date.now() / 1000) };
      await db.insert(appLockSettings).values({ id: 1, ...values })
        .onConflictDoUpdate({ target: appLockSettings.id, set: values }).run();
      await api.sendMessage({ chat_id: chatId, text: 'Omnitrix code updated successfully. Your command message was deleted.' });
    } catch (error) {
      console.error('Owner PIN DM save failed', { message: String(error?.message || error), code: error?.code || null });
      await api.sendMessage({ chat_id: chatId, text: 'The Omnitrix code could not be saved. Please use Access Manager or try again.' });
    }
    return;
  }
  if (/^\/music(?:@\w+)?(?:\s|$)/i.test(text)) {
    await db.delete(galleryUploadSessions).where(eq(galleryUploadSessions.userId, userId)).run();
    await db.insert(musicUploadSessions).values({ userId, active: true, startedAt: Math.floor(Date.now() / 1000) }).onConflictDoUpdate({ target: musicUploadSessions.userId, set: { active: true, startedAt: Math.floor(Date.now() / 1000) } }).run();
    await api.sendMessage({ chat_id: chatId, text: 'Music upload is ready. Send audio files or music tracks here (up to 8 MB each). When finished, send /done.' });
    return;
  }

  if (/^\/gallery(?:@\w+)?(?:\s|$)/i.test(text)) {
    await db.insert(galleryUploadSessions).values({
      userId, active: true, startedAt: Math.floor(Date.now() / 1000),
    }).onConflictDoUpdate({
      target: galleryUploadSessions.userId,
      set: { active: true, startedAt: Math.floor(Date.now() / 1000) },
    }).run();
    await api.sendMessage({
      chat_id: chatId,
      text: 'Gallery upload is ready. Send one or more photos or image files here. When finished, send /done.',
    });
    return;
  }

  if (/^\/done(?:@\w+)?(?:\s|$)/i.test(text)) {
    await db.delete(galleryUploadSessions).where(eq(galleryUploadSessions.userId, userId)).run();
    await db.delete(musicUploadSessions).where(eq(musicUploadSessions.userId, userId)).run();
    await api.sendMessage({ chat_id: chatId, text: 'Upload session finished.' });
    return;
  }

  const musicSession = await db.select().from(musicUploadSessions).where(eq(musicUploadSessions.userId, userId)).get();
  if (musicSession?.active) {
    if (Math.floor(Date.now() / 1000) - Number(musicSession.startedAt || 0) > 1800) {
      await db.delete(musicUploadSessions).where(eq(musicUploadSessions.userId, userId)).run();
      await api.sendMessage({ chat_id: chatId, text: 'Music upload session expired. Send /music to start again.' });
      return;
    }
    const audio = message.audio;
    const doc = message.document;
    const mime = String(audio?.mime_type || doc?.mime_type || '').toLowerCase();
    const fileName = String(doc?.file_name || audio?.file_name || '');
    const isAudio = !!audio?.file_id || mime.startsWith('audio/') || /\.(mp3|m4a|aac|ogg|oga|opus|wav|flac|wma)$/i.test(fileName);
    if (!isAudio) {
      if (text) await api.sendMessage({ chat_id: chatId, text: 'Send an audio track or audio file, or /done when finished.' });
      return;
    }
    const media = audio || doc;
    const size = Number(media?.file_size || 0);
    if (!Number.isFinite(size) || size <= 0 || size > MUSIC_MAX_FILE_BYTES) {
      await api.sendMessage({ chat_id: chatId, text: 'That audio file is too large or its size is unavailable. Please send a track no larger than 8 MB.' });
      return;
    }
    const fileId = media.file_id, uniqueId = media.file_unique_id;
    const title = String(audio?.title || fileName.replace(/\.[^.]+$/, '') || 'Untitled track').slice(0, 180);
    const artist = String(audio?.performer || '').slice(0, 120);
    const duration = Math.max(0, Math.min(86400, Number(audio?.duration) || 0));
    try {
      const copied = await api.copyMessage({ chat_id: STORAGE_CHANNEL_ID, from_chat_id: chatId, message_id: message.message_id, caption: '[shytphone_music_user:' + userId + ']' });
      const copiedMessageId = Number(copied?.message_id);
      const storedMedia = copied?.audio || copied?.document || media;
      const storedFileId = storedMedia?.file_id || fileId;
      const storedUniqueId = storedMedia?.file_unique_id || uniqueId;
      if (!copiedMessageId || !storedFileId || !storedUniqueId) throw new Error('Telegram did not return a complete copied audio reference');
      await db.insert(musicItems).values({ channelId: STORAGE_CHANNEL_ID, messageId: copiedMessageId, fileId: storedFileId, fileUniqueId: storedUniqueId, userId, mimeType: String(storedMedia?.mime_type || mime || 'audio/mpeg'), fileName: fileName.slice(0, 240), title, artist, duration, fileSize: size, createdAt: Math.floor(Date.now() / 1000) }).onConflictDoUpdate({ target: [musicItems.channelId, musicItems.messageId, musicItems.fileUniqueId], set: { userId } }).run();
      await api.sendMessage({ chat_id: chatId, text: 'Saved “' + title + '” to your Shytphone Music library.' });
    } catch (error) {
      const code=String(error?.error_code||error?.code||'MUSIC_STORAGE_SAVE_FAILED');
      const detail=String(error?.description||error?.message||error||'Unknown Telegram storage error').slice(0,220);
      console.error('Music copy failed', {code,detail,userId,fileName});
      await api.sendMessage({ chat_id: chatId, text: 'Music save failed ['+code+']: '+detail+'\nCheck that the bot can post in its storage channel, then retry /music.' });
    }
    return;
  }

  const session = await db.select().from(galleryUploadSessions)
    .where(eq(galleryUploadSessions.userId, userId)).get();
  if (!session?.active) return;
  if (Math.floor(Date.now() / 1000) - Number(session.startedAt || 0) > 1800) {
    await db.delete(galleryUploadSessions).where(eq(galleryUploadSessions.userId, userId)).run();
    await api.sendMessage({ chat_id: chatId, text: 'Gallery upload session expired. Send /gallery to start again.' });
    return;
  }

  const isPhoto = Array.isArray(message.photo) && message.photo.length > 0;
  const isImageDocument = String(message.document?.mime_type || '').startsWith('image/');
  if (!isPhoto && !isImageDocument) {
    if (text) await api.sendMessage({
      chat_id: chatId,
      text: 'Send a photo or an image file, or /done when you are finished.',
    });
    return;
  }

  const mediaSize = isPhoto ? message.photo[message.photo.length - 1]?.file_size : message.document?.file_size;
  if (!isAllowedImageSize(mediaSize, GALLERY_MAX_FILE_BYTES)) {
    await api.sendMessage({ chat_id: chatId, text: 'That image is too large. Please send an image no larger than 8 MB.' });
    return;
  }
  const marker = '[shytphone_user:' + userId + ']';
  const originalCaption = stripOwnerMarkers(message.caption).slice(0, 850);
  const caption = (originalCaption ? originalCaption + '\n' : '') + marker;
  try {
    const copied = await api.copyMessage({
      chat_id: STORAGE_CHANNEL_ID,
      from_chat_id: chatId,
      message_id: message.message_id,
      caption,
    });
    const copiedMessageId = Number(copied?.message_id);
    const photoSizes = Array.isArray(message.photo) ? message.photo : [];
    const photo = photoSizes[photoSizes.length - 1];
    const doc = message.document;
    const media = photo?.file_id ? {
      fileId: photo.file_id,
      fileUniqueId: photo.file_unique_id,
      mediaType: 'photo',
      mimeType: 'image/jpeg',
    } : {
      fileId: doc.file_id,
      fileUniqueId: doc.file_unique_id,
      mediaType: 'image',
      mimeType: String(doc.mime_type || 'image/jpeg'),
    };
    if (!copiedMessageId || !media.fileId || !media.fileUniqueId) throw new Error('Telegram did not return a complete copied image reference');
    if (copiedMessageId && media.fileId && media.fileUniqueId) {
      await db.insert(galleryItems).values({
        channelId: STORAGE_CHANNEL_ID,
        messageId: copiedMessageId,
        fileId: media.fileId,
        fileUniqueId: media.fileUniqueId,
        userId,
        mediaType: media.mediaType,
        mimeType: media.mimeType,
        caption: originalCaption,
        createdAt: Math.floor(Date.now() / 1000),
      }).onConflictDoUpdate({
        target: [galleryItems.channelId, galleryItems.messageId, galleryItems.fileUniqueId],
        set: { userId },
      }).run();
    }
    await api.sendMessage({ chat_id: chatId, text: 'Saved to your Shytphone Gallery.' });
  } catch (error) {
    console.error('Gallery copy failed', error);
    await api.sendMessage({
      chat_id: chatId,
      text: 'I could not save that image. Please check that the bot can post in its storage channel and try again.',
    });
  }
}
