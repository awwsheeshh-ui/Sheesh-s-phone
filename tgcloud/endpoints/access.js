import { api, db, EndpointError } from 'sdk';
import { eq } from 'sdk/db';
import { appAccessMembers, appLockSettings, appAccessVisits } from '../schema.js';
import { APP_OWNER_ID } from '../lib/auth.js';

const ITERATIONS = 160000;
const now = () => Math.floor(Date.now() / 1000);
function hex(bytes) { return [...new Uint8Array(bytes)].map(v => v.toString(16).padStart(2, '0')).join(''); }
function fromHex(value) { return Uint8Array.from(String(value).match(/.{2}/g) || [], part => parseInt(part, 16)); }
async function hashPin(pin, salt, iterations = ITERATIONS) {
  if (!globalThis.crypto?.subtle) throw new EndpointError('Secure PIN verification is unavailable.');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: fromHex(salt), iterations, hash: 'SHA-256' }, key, 256);
  return hex(bits);
}
function sameHash(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0; for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
function getUser(ctx) {
  const id = ctx?.initData?.user?.id;
  if (!Number.isSafeInteger(id) || id <= 0) throw new EndpointError('Open Shytphone from Telegram.');
  return id;
}
async function requireOwner(userId) {
  if (userId !== APP_OWNER_ID) throw new EndpointError('Owner access required.');
}
async function getSettings() {
  return db.select().from(appLockSettings).where(eq(appLockSettings.id, 1)).get();
}

export default async function(input, ctx) {
  const userId = getUser(ctx);
  const action = String(input?.action || 'status');
  const owner = userId === APP_OWNER_ID;
  if (action === 'status') {
    if (owner) return { allowed: true, unlocked: true, isOwner: true, configured: !!(await getSettings()) };
    const member = await db.select().from(appAccessMembers).where(eq(appAccessMembers.userId, userId)).get();
    const visit = await db.select().from(appAccessVisits).where(eq(appAccessVisits.userId, userId)).get();
    if (!visit) {
      const timestamp = now();
      const profile = ctx?.initData?.user || {};
      const displayName = [profile.first_name, profile.last_name].filter(Boolean).join(' ').slice(0, 80);
      const username = String(profile.username || '').slice(0, 64);
      try {
        await api.sendMessage({
          chat_id: APP_OWNER_ID,
          text: '❄️ Shytphone lock screen opened\nTelegram ID: ' + userId +
            (displayName ? '\nName: ' + displayName : '') +
            (username ? '\nUsername: @' + username : '') +
            '\nAccess: ' + (member?.enabled ? 'Approved, not yet unlocked' : 'Not approved'),
        });
        await db.insert(appAccessVisits).values({ userId, firstSeenAt: timestamp, lastSeenAt: timestamp, notifiedAt: timestamp, firstName: String(profile.first_name || '').slice(0, 64), lastName: String(profile.last_name || '').slice(0, 64), username }).run();
      } catch (error) {
        console.error('Owner lock-screen visit notification failed', { userId, message: String(error?.message || error) });
        await db.insert(appAccessVisits).values({ userId, firstSeenAt: timestamp, lastSeenAt: timestamp, notifiedAt: 0, firstName: String(profile.first_name || '').slice(0, 64), lastName: String(profile.last_name || '').slice(0, 64), username }).run();
      }
    } else {
      const profile = ctx?.initData?.user || {};
      const displayName = [profile.first_name, profile.last_name].filter(Boolean).join(' ').slice(0, 80);
      const username = String(profile.username || '').slice(0, 64);
      await db.update(appAccessVisits).set({
        lastSeenAt: now(),
        firstName: String(profile.first_name || '').slice(0, 64),
        lastName: String(profile.last_name || '').slice(0, 64),
        username,
      }).where(eq(appAccessVisits.userId, userId)).run();
      if (!Number(visit.notifiedAt || 0)) {
        const profile = ctx?.initData?.user || {};
        const displayName = [profile.first_name, profile.last_name].filter(Boolean).join(' ').slice(0, 80);
        const username = String(profile.username || '').slice(0, 64);
        try {
          await api.sendMessage({
            chat_id: APP_OWNER_ID,
            text: '❄️ Shytphone lock screen opened\nTelegram ID: ' + userId +
              (displayName ? '\nName: ' + displayName : '') +
              (username ? '\nUsername: @' + username : '') +
              '\nAccess: ' + (member?.enabled ? 'Approved, not yet unlocked' : 'Not approved'),
          });
          await db.update(appAccessVisits).set({ notifiedAt: now() }).where(eq(appAccessVisits.userId, userId)).run();
        } catch (error) {
          console.error('Owner lock-screen visit notification failed', { userId, message: String(error?.message || error) });
        }
      }
    }
    return { allowed: !!member?.enabled, unlocked: !!member?.enabled && !!member?.unlocked, isOwner: false, configured: !!(await getSettings()) };
  }
  if (action === 'verify') {
    if (owner) return { ok: true, unlocked: true };
    const member = await db.select().from(appAccessMembers).where(eq(appAccessMembers.userId, userId)).get();
    if (!member?.enabled) throw new EndpointError('Shytphone access is unavailable.');
    if (member.unlocked) return { ok: true, unlocked: true };
    if (Number(member.lockedUntil || 0) > now()) return { ok: false, retryAfter: Number(member.lockedUntil) - now() };
    const pin = String(input?.pin ?? '');
    if (!/^\d{4}$/.test(pin)) throw new EndpointError('Enter the four-digit Omnitrix code.');
    const settings = await getSettings();
    if (!settings) throw new EndpointError('The Omnitrix has not been configured yet.');
    const candidate = await hashPin(pin, settings.salt, settings.iterations);
    if (!sameHash(candidate, settings.pinHash)) {
      const attempts = Number(member.failedAttempts || 0) + 1;
      const lockedUntil = attempts >= 5 ? now() + 60 : Number(member.lockedUntil || 0);
      await db.update(appAccessMembers).set({ failedAttempts: attempts >= 5 ? 0 : attempts, lockedUntil, updatedAt: now() }).where(eq(appAccessMembers.userId, userId)).run();
      return { ok: false, retryAfter: lockedUntil > now() ? 60 : 0 };
    }
    await db.update(appAccessMembers).set({ unlocked: true, failedAttempts: 0, lockedUntil: 0, updatedAt: now() }).where(eq(appAccessMembers.userId, userId)).run();
    return { ok: true, unlocked: true };
  }

  await requireOwner(userId);
  if (action === 'setPin') {
    const pin = String(input?.pin ?? '');
    if (!/^\d{4}$/.test(pin)) throw new EndpointError('The Omnitrix code must contain exactly four digits.');
    if (!globalThis.crypto?.getRandomValues) throw new EndpointError('Secure PIN setup is unavailable.');
    let stage = 'secure-random';
    try {
      const saltBytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
      const salt = hex(saltBytes);
      stage = 'hash';
      const pinHash = await hashPin(pin, salt, ITERATIONS);
      stage = 'database-write';
      const values = { salt, pinHash, iterations: ITERATIONS, updatedAt: now() };
      // Atomic upsert avoids a read-then-write race and handles both initial setup and changes.
      await db.insert(appLockSettings).values({ id: 1, ...values })
        .onConflictDoUpdate({ target: appLockSettings.id, set: values }).run();
      return { ok: true, configured: true };
    } catch (error) {
      console.error('Omnitrix owner PIN save failed', {
        stage,
        message: String(error?.message || error),
        code: error?.code || null,
      });
      const stageMessages = {
        'secure-random': 'PIN setup failed: secure random generation is unavailable.',
        hash: 'PIN setup failed: secure hashing is unavailable.',
        'database-write': 'PIN generated securely, but the database could not save it.',
      };
      const code = 'PIN_SAVE_' + stage.toUpperCase().replace(/-/g, '_');
      throw new EndpointError((stageMessages[stage] || 'The code could not be saved. Please try again.') + ' [' + code + ']');
    }
  }
  if (action === 'members') {
    const rows = await db.select().from(appAccessMembers).all();
    const visits = await db.select().from(appAccessVisits).all();
    const visitById = new Map(visits.map(visit => [Number(visit.userId), visit]));
    const profileFields = visit => ({
      firstName: String(visit?.firstName || ''),
      lastName: String(visit?.lastName || ''),
      username: String(visit?.username || ''),
    });
    const members = rows.map(row => ({ userId: row.userId, ...profileFields(visitById.get(Number(row.userId))), enabled: !!row.enabled, unlocked: !!row.unlocked, requested: false, createdAt: row.createdAt, updatedAt: row.updatedAt }));
    const known = new Set(rows.map(row => Number(row.userId)));
    for (const visit of visits) {
      if (!known.has(Number(visit.userId))) members.push({ userId: visit.userId, ...profileFields(visit), enabled: false, unlocked: false, requested: true, createdAt: visit.firstSeenAt, updatedAt: visit.lastSeenAt });
    }
    return { members };
  }
  if (action === 'addMember') {
    if (!(await getSettings())) throw new EndpointError('Set the Omnitrix code before approving members.');
    const targetId = Number(input?.userId);
    if (!Number.isSafeInteger(targetId) || targetId <= 0 || targetId === APP_OWNER_ID) throw new EndpointError('Enter a valid Telegram user ID.');
    const existing = await db.select().from(appAccessMembers).where(eq(appAccessMembers.userId, targetId)).get();
    if (existing?.enabled) return { ok: true, alreadyAllowed: true };
    if (existing) {
      await db.update(appAccessMembers).set({ enabled: true, unlocked: false, failedAttempts: 0, lockedUntil: 0, updatedAt: now() }).where(eq(appAccessMembers.userId, targetId)).run();
    } else {
      await db.insert(appAccessMembers).values({ userId: targetId, enabled: true, unlocked: false, failedAttempts: 0, lockedUntil: 0, createdAt: now(), updatedAt: now() }).run();
    }
    return { ok: true };
  }
  if (action === 'revokeMember') {
    const targetId = Number(input?.userId);
    if (!Number.isSafeInteger(targetId) || targetId <= 0 || targetId === APP_OWNER_ID) throw new EndpointError('Invalid member ID.');
    await db.update(appAccessMembers).set({ enabled: false, unlocked: false, failedAttempts: 0, lockedUntil: 0, updatedAt: now() }).where(eq(appAccessMembers.userId, targetId)).run();
    return { ok: true };
  }
  throw new EndpointError('Unknown access action.');
}
