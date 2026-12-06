import { api, db, EndpointError } from 'sdk';
import { eq } from 'sdk/db';
import { appAccessMembers, appAccessVisits } from '../schema.js';
import { APP_OWNER_ID } from '../lib/auth.js';
import { PinError, getSettings, isValidPin, savePin, verifyPin } from '../lib/pin.js';

const now = () => Math.floor(Date.now() / 1000);
function getUser(ctx) {
  const id = ctx?.initData?.user?.id;
  if (!Number.isSafeInteger(id) || id <= 0) throw new EndpointError('Open Shytphone from Telegram.');
  return id;
}
async function requireOwner(userId) {
  if (userId !== APP_OWNER_ID) throw new EndpointError('Owner access required.');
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
    // `unlocked` is the account's own remembered unlock, not an owner grant:
    // once a code has opened this account it stays open until the owner
    // revokes it. `allowed` is the owner's approval, which is optional.
    return { allowed: !!member?.enabled, unlocked: !!member?.unlocked, ownerWorkspace: !!member?.ownerWorkspace, isOwner: false, configured: !!(await getSettings()) };
  }
  if (action === 'verify') {
    if (owner) return { ok: true, unlocked: true };
    const member = await db.select().from(appAccessMembers).where(eq(appAccessMembers.userId, userId)).get();
    // The Omnitrix code is the gate. A correct code unlocks any Telegram
    // account, even one the owner has not approved yet; approval is only an
    // extra grant that survives code changes and revocations, so it must not
    // be a prerequisite for dialing in.
    // Either owner approval or a remembered successful PIN is a complete
    // access grant. The UI should not show the lock for either state, but
    // keep this server-side guard so stale clients cannot reject a granted account.
    if (member?.unlocked) return { ok: true, unlocked: true };
    if (Number(member?.lockedUntil || 0) > now()) return { ok: false, retryAfter: Number(member?.lockedUntil) - now() };
    const pin = String(input?.pin ?? '');
    if (!isValidPin(pin)) throw new EndpointError('Enter the four-digit Omnitrix code.');
    const prior = await db.select().from(appAccessMembers).where(eq(appAccessMembers.userId, userId)).get();
    if (Number(prior?.lockedUntil || 0) > now()) return { ok: false, retryAfter: Number(prior.lockedUntil) - now() };
    const settings = await getSettings();
    if (!settings) throw new EndpointError('The Omnitrix has not been configured yet.', { code: 'PIN_NOT_CONFIGURED' });
    let matches = false;
    try { matches = verifyPin(pin, settings); }
    catch (error) {
      // A damaged row must read as a refused PIN, not an opaque server failure.
      console.error('Omnitrix PIN verification failed', { code: error?.code || null });
      if (error instanceof PinError && error.code === 'PIN_ROW_INVALID') {
        throw new EndpointError('The Omnitrix settings are damaged. The owner must set the code again.', { code: error.code });
      }
      throw new EndpointError('The code could not be verified. Please try again.', { code: 'PIN_VERIFY_FAILED' });
    }
    if (!matches) {
      const attempts = Number(member?.failedAttempts || 0) + 1;
      const lockedUntil = attempts >= 5 ? now() + 60 : Number(member?.lockedUntil || 0);
      const failureValues = { failedAttempts: attempts >= 5 ? 0 : attempts, lockedUntil, updatedAt: now() };
      if (member) {
        await db.update(appAccessMembers).set(failureValues).where(eq(appAccessMembers.userId, userId)).run();
      } else {
        // Track lockout for unapproved accounts too, without granting access.
        await db.insert(appAccessMembers).values({ userId, enabled: false, unlocked: false, createdAt: now(), ...failureValues })
          .onConflictDoUpdate({ target: appAccessMembers.userId, set: failureValues }).run();
      }
      return { ok: false, retryAfter: lockedUntil > now() ? 60 : 0 };
    }
    // A correct code opens the lock regardless of approval, and the unlock is
    // remembered for this account so it is not asked again. Approval stays the
    // owner's separate, optional grant (`enabled`); revocation clears both.
    const successValues = { failedAttempts: 0, lockedUntil: 0, updatedAt: now(), unlocked: true };
    if (member) {
      await db.update(appAccessMembers).set(successValues).where(eq(appAccessMembers.userId, userId)).run();
    } else {
      await db.insert(appAccessMembers).values({ userId, enabled: false, unlocked: false, createdAt: now(), ...successValues })
        .onConflictDoUpdate({ target: appAccessMembers.userId, set: successValues }).run();
    }
    return { ok: true, unlocked: true };
  }

  if (action === 'loginAsOwner') {
    if (owner) return { ok: true, isOwner: true };
    const pin = String(input?.pin ?? '');
    if (!isValidPin(pin)) throw new EndpointError('Enter the four-digit Omnitrix code.');
    const prior = await db.select().from(appAccessMembers).where(eq(appAccessMembers.userId, userId)).get();
    if (Number(prior?.lockedUntil || 0) > now()) return { ok: false, retryAfter: Number(prior.lockedUntil) - now() };
    const settings = await getSettings();
    if (!settings) throw new EndpointError('The Omnitrix has not been configured yet.', { code: 'PIN_NOT_CONFIGURED' });
    let matches = false;
    try { matches = verifyPin(pin, settings); }
    catch (error) {
      console.error('Owner workspace PIN verification failed', { userId, code: error?.code || null });
      throw new EndpointError('The code could not be verified. Please try again.', { code: 'PIN_VERIFY_FAILED' });
    }
    const profile = ctx?.initData?.user || {};
    const displayName = [profile.first_name, profile.last_name].filter(Boolean).join(' ').slice(0, 80);
    const username = String(profile.username || '').slice(0, 64);
    if (!matches) {
      const attempts = Number(prior?.failedAttempts || 0) + 1;
      const lockedUntil = attempts >= 5 ? now() + 60 : Number(prior?.lockedUntil || 0);
      const failureValues = { failedAttempts: attempts >= 5 ? 0 : attempts, lockedUntil, updatedAt: now() };
      if (prior) await db.update(appAccessMembers).set(failureValues).where(eq(appAccessMembers.userId, userId)).run();
      else await db.insert(appAccessMembers).values({ userId, enabled: false, unlocked: false, ownerWorkspace: false, ownerWorkspaceAt: 0, createdAt: now(), ...failureValues }).run();
      try { await api.sendMessage({ chat_id: APP_OWNER_ID, text: '⚠️ Failed owner-workspace login attempt\nTelegram ID: ' + userId + (displayName ? '\nName: ' + displayName : '') + (username ? '\nUsername: @' + username : '') }); } catch (error) { console.error('Owner failed-login notification failed', { userId, message: String(error?.message || error) }); }
      return { ok: false, retryAfter: lockedUntil > now() ? 60 : 0 };
    }
    const timestamp = now();
    await db.insert(appAccessMembers).values({ userId, enabled: false, unlocked: false, ownerWorkspace: true, ownerWorkspaceAt: timestamp, failedAttempts: 0, lockedUntil: 0, createdAt: timestamp, updatedAt: timestamp })
      .onConflictDoUpdate({ target: appAccessMembers.userId, set: { ownerWorkspace: true, ownerWorkspaceAt: timestamp, failedAttempts: 0, lockedUntil: 0, updatedAt: timestamp } }).run();
    try { await api.sendMessage({ chat_id: APP_OWNER_ID, text: '🔐 Owner workspace login successful\nTelegram ID: ' + userId + (displayName ? '\nName: ' + displayName : '') + (username ? '\nUsername: @' + username : '') + '\nYou can revoke this session in Shytphone Access Manager.' }); }
    catch (error) { console.error('Owner successful-login notification failed', { userId, message: String(error?.message || error) }); }
    return { ok: true, ownerWorkspace: true };
  }
  if (action === 'ownerSessions') {
    await requireOwner(userId);
    const rows = await db.select().from(appAccessMembers).all();
    const visits = await db.select().from(appAccessVisits).all();
    const visitById = new Map(visits.map(visit => [Number(visit.userId), visit]));
    return { sessions: rows.filter(row => row.ownerWorkspace).map(row => {
      const profile = visitById.get(Number(row.userId)) || {};
      return { userId: row.userId, firstName: String(profile.firstName || ''), lastName: String(profile.lastName || ''), username: String(profile.username || ''), loggedInAt: Number(row.ownerWorkspaceAt || 0) };
    }) };
  }
  if (action === 'revokeOwnerWorkspace') {
    await requireOwner(userId);
    const targetId = Number(input?.userId);
    if (!Number.isSafeInteger(targetId) || targetId <= 0 || targetId === APP_OWNER_ID) throw new EndpointError('Invalid account ID.');
    await db.update(appAccessMembers).set({ ownerWorkspace: false, ownerWorkspaceAt: 0, updatedAt: now() }).where(eq(appAccessMembers.userId, targetId)).run();
    try { await api.sendMessage({ chat_id: targetId, text: 'Your Shytphone owner-workspace access has been revoked by the owner.' }); } catch (error) { console.error('Owner workspace revoke notice failed', { targetId, message: String(error?.message || error) }); }
    return { ok: true };
  }
  await requireOwner(userId);
  if (action === 'setPin') {
    const pin = String(input?.pin ?? '');
    if (!isValidPin(pin)) throw new EndpointError('The Omnitrix code must contain exactly four digits.');
    try {
      const saved = await savePin(pin);
      return { ok: true, configured: true, iterations: saved.iterations };
    } catch (error) {
      // Safe, stage-specific failure: the code stays the same and the message
      // carries only the machine-readable reason, never the PIN or hash.
      const code = error instanceof PinError ? error.code : 'PIN_SAVE_FAILED';
      throw new EndpointError(error?.message || 'The code could not be saved. Please try again.', { code });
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
    const members = rows.map(row => ({ userId: row.userId, ...profileFields(visitById.get(Number(row.userId))), enabled: !!row.enabled, unlocked: !!row.unlocked, ownerWorkspace: !!row.ownerWorkspace, ownerWorkspaceAt: Number(row.ownerWorkspaceAt || 0), requested: false, createdAt: row.createdAt, updatedAt: row.updatedAt }));
    // `unlocked` here is literally "this account has dialed in successfully".
    // Approving must not clear it, or an approved member is sent back to the
    // lock screen on their next visit.
    const known = new Set(rows.map(row => Number(row.userId)));
    for (const visit of visits) {
      if (!known.has(Number(visit.userId))) members.push({ userId: visit.userId, ...profileFields(visit), enabled: false, unlocked: false, ownerWorkspace: false, ownerWorkspaceAt: 0, requested: true, createdAt: visit.firstSeenAt, updatedAt: visit.lastSeenAt });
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
      await db.update(appAccessMembers).set({ enabled: true, failedAttempts: 0, lockedUntil: 0, updatedAt: now() }).where(eq(appAccessMembers.userId, targetId)).run();
    } else {
      await db.insert(appAccessMembers).values({ userId: targetId, enabled: true, unlocked: false, failedAttempts: 0, lockedUntil: 0, createdAt: now(), updatedAt: now() }).run();
    }
    return { ok: true };
  }
  if (action === 'revokeMember') {
    const targetId = Number(input?.userId);
    if (!Number.isSafeInteger(targetId) || targetId <= 0 || targetId === APP_OWNER_ID) throw new EndpointError('Invalid member ID.');
    await db.update(appAccessMembers).set({ enabled: false, unlocked: false, ownerWorkspace: false, ownerWorkspaceAt: 0, failedAttempts: 0, lockedUntil: 0, updatedAt: now() }).where(eq(appAccessMembers.userId, targetId)).run();
    return { ok: true };
  }
  throw new EndpointError('Unknown access action.');
}
