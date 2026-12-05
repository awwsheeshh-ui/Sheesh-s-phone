import { db } from 'sdk';
import { eq } from 'sdk/db';
import { appAccessMembers } from '../schema.js';
import { APP_OWNER_ID } from './auth.js';

export async function isAppUserAllowedAndUnlocked(userId) {
  if (Number(userId) === APP_OWNER_ID) return true;
  const member = await db.select().from(appAccessMembers).where(eq(appAccessMembers.userId, Number(userId))).get();
  return !!(member?.enabled && member?.unlocked);
}
