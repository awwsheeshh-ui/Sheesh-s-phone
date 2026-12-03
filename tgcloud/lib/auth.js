import { EndpointError } from 'sdk';

export function requireUser(ctx) {
  const user = ctx?.initData?.user;
  if (!user || !Number.isSafeInteger(user.id) || user.id <= 0) {
    throw new EndpointError('Open Shytphone from Telegram to sync your data.');
  }
  return user.id;
}
