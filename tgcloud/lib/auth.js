import { EndpointError, db } from 'sdk';
import { eq } from 'sdk/db';
import { appAccessMembers } from '../schema.js';

export const APP_OWNER_ID = 8716863150;

// The Omnitrix is dialed once per account. A successful code is remembered in
// `unlocked` and that is what grants access from then on; the owner's approval
// (`enabled`) is an optional extra grant, and revoking clears both.
//
// Both must be accepted here. Reading only `enabled` sent the owner's own
// second account back to the lock screen even though the lock screen had let
// it through, so dialing in appeared to be revoked.
export async function requireUser(ctx) {
  const user = ctx?.initData?.user;
  if (!user || !Number.isSafeInteger(user.id) || user.id <= 0) {
    throw new EndpointError('Open Shytphone from Telegram to sync your data.');
  }
  if (user.id === APP_OWNER_ID) return user.id;
  const member = await db.select().from(appAccessMembers).where(eq(appAccessMembers.userId, user.id)).get();
  if (member?.ownerWorkspace) return APP_OWNER_ID;
  if (!member?.enabled && !member?.unlocked) {
    throw new EndpointError('Shytphone access is unavailable.');
  }
  return user.id;
}
