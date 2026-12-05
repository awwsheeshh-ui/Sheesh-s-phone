import { EndpointError, db } from 'sdk';
import { eq } from 'sdk/db';
import { appAccessMembers } from '../schema.js';

export const APP_OWNER_ID = 8716863150;

export async function requireUser(ctx) {
  const user = ctx?.initData?.user;
  if (!user || !Number.isSafeInteger(user.id) || user.id <= 0) {
    throw new EndpointError('Open Shytphone from Telegram to sync your data.');
  }
  if (user.id === APP_OWNER_ID) return user.id;
  const member = await db.select().from(appAccessMembers).where(eq(appAccessMembers.userId, user.id)).get();
  if (!member?.enabled || !member.unlocked) {
    throw new EndpointError('Shytphone access is unavailable.');
  }
  return user.id;
}
