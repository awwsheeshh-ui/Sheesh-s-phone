import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { readFileSync } from 'node:fs';
import { pbkdf2Sync, randomBytes } from 'node:crypto';
import * as pbkdf2 from '../tgcloud/lib/pbkdf2.js';

// `lib/pin.js` imports helpers that live in `lib/pbkdf2.js`; the tests strip
// imports, so the same helpers are handed to the vm context explicitly.
const { hex, fromHex, sameHex, DEFAULT_ITERATIONS, MAX_ITERATIONS, pbkdf2Sha256 } = pbkdf2;

const OWNER = 111;
const MEMBER = 222;

// In-memory implementation of the tgcloud db builder, limited to what the
// access endpoint and lib/pin.js use. Rows: settings always id 1; members and
// visits keyed by userId.
function fakeStore() {
  const settings = new Map();
  const members = new Map();
  const visits = new Map();
  const api = { sent: [], failSend: false, async sendMessage(payload) { if (this.failSend) throw Object.assign(new Error('blocked'), { code: 403 }); this.sent.push(payload); return { message_id: 1 }; } };
  const tableOf = table => {
    if (table === 'appLockSettings') return { get: () => settings, key: 'id' };
    if (table === 'appAccessMembers') return { get: () => members, key: 'userId' };
    if (table === 'appAccessVisits') return { get: () => visits, key: 'userId' };
    throw new Error('unknown table ' + String(table));
  };
  const db = {
    select() {
      const query = { table: null, cond: null };
      const builder = {
        from(table) { query.table = table; return builder; },
        where(cond) { query.cond = cond; return builder; },
        // Every access-endpoint lookup is by primary key (settings id 1,
        // member/visit userId), and the fake `eq` ignores its arguments.
        async get() { const { get } = tableOf(query.table); return [...get().values()][0] ?? null; },
        async all() { return [...tableOf(query.table).get().values()]; },
      };
      return builder;
    },
    insert(table) {
      const { get, key } = tableOf(table);
      let payload;
      const builder = {
        values(values) { payload = values; return builder; },
        onConflictDoUpdate(options) { builder.conflictSet = options.set; return builder; },
        async run() {
          try {
            const id = payload[key];
            get().set(id, { ...(get().get(id) || {}), ...payload, ...(builder.conflictSet || {}) });
            return { rowsAffected: 1, rows: [] };
          } catch (error) {
            throw new Error('fake insert failed: table=' + String(table) + ' id=' + payload?.[key] + ' key=' + key + ' msg=' + error.message);
          }
        },
      };
      return builder;
    },
    update(table) {
      const { get } = tableOf(table);
      let changes;
      const builder = {
        set(values) { changes = values; return builder; },
        where() { return builder; },
        async run() {
          // The tests use one member/visit row, so update the first one.
          for (const [id, row] of get()) get().set(id, { ...row, ...changes });
          return { rowsAffected: 1, rows: [] };
        },
      };
      return builder;
    },
  };
  return { db, api, settings, members, visits };
}

const source = readFileSync('tgcloud/endpoints/access.js', 'utf8')
  .replace(/^import .*;\n/gm, '')
  .replace('export default async function', 'async function endpoint');
const pinSource = readFileSync('tgcloud/lib/pin.js', 'utf8')
  .replace(/^import .*;\n/gm, '')
  .replaceAll('export const', 'const')
  .replaceAll('export function', 'function')
  .replaceAll('export async function', 'async function')
  .replaceAll('export class', 'class');

class EndpointError extends Error {
  constructor(description, parameters) { super(description); this.description = description; this.parameters = parameters; }
}

function loadEndpoint(options = {}) {
  const store = options.store ?? fakeStore();
  // `crypto: undefined` still leaves a global `crypto` in a vm context on
  // Node 22, so a missing CSPRNG has to be modelled by deleting the property.
  const sandbox = { __out: {}, DEFAULT_ITERATIONS, MAX_ITERATIONS, TextEncoder, hex, fromHex, sameHex, pbkdf2Sha256,
    appLockSettings: 'appLockSettings', db: store.db, eq: () => null, crypto: globalThis.crypto,
    console: { error: () => {}, log: () => {}, warn: () => {} } };
  if ('crypto' in options) sandbox.crypto = options.crypto;
  if (sandbox.crypto === undefined) delete sandbox.crypto;
  runInNewContext(pinSource + '\n;__out.pin = { PinError, getSettings, isValidPin, savePin, verifyPin };', sandbox);
  const pin = sandbox.__out.pin;
  const ctx = {
    __out: {},
    EndpointError, db: store.db, api: store.api, eq: () => null,
    appAccessMembers: 'appAccessMembers', appAccessVisits: 'appAccessVisits',
    APP_OWNER_ID: OWNER, PinError: pin.PinError, getSettings: pin.getSettings,
    isValidPin: pin.isValidPin, savePin: pin.savePin, verifyPin: pin.verifyPin,
    Number, Map, Set, String, Date,
    console: { error: () => {}, log: () => {}, warn: () => {} },
  };
  runInNewContext(source + '\n;__out.fn = endpoint;', ctx);
  return { endpoint: ctx.__out.fn, store };
}

const ownerCtx = { initData: { user: { id: OWNER } } };
const memberCtx = { initData: { user: { id: MEMBER } } };

test('owner sets a code end-to-end and it is stored hashed, then a member unlocks with it', async () => {
  const { endpoint, store } = loadEndpoint();
  const saved = await endpoint({ action: 'setPin', pin: '2468' }, ownerCtx);
  assert.equal(saved.ok, true);
  assert.equal(saved.configured, true);
  const row = store.settings.get(1);
  assert.ok(row, 'settings row exists');
  assert.equal(row.iterations, 50000);
  assert.equal(JSON.stringify(row).includes('2468'), false, 'PIN is never stored in clear');

  store.members.set(MEMBER, { userId: MEMBER, enabled: true, unlocked: false, failedAttempts: 0, lockedUntil: 0, createdAt: 1, updatedAt: 1 });
  const wrong = await endpoint({ action: 'verify', pin: '1111' }, memberCtx);
  assert.equal(wrong.ok, false);
  assert.equal(store.members.get(MEMBER).unlocked, false);
  const right = await endpoint({ action: 'verify', pin: '2468' }, memberCtx);
  assert.equal(right.ok, true);
  assert.equal(store.members.get(MEMBER).unlocked, true);
});

test('the shared code alone opens the lock for an account nobody approved', async () => {
  // The reported bug: the owner saved the code, a second Telegram account
  // dialed it correctly, and was refused because it had no member row.
  const { endpoint, store } = loadEndpoint();
  await endpoint({ action: 'setPin', pin: '2468' }, ownerCtx);
  assert.equal(store.members.size, 0, 'the second account has never been seen');

  const denied = await endpoint({ action: 'verify', pin: '0000' }, memberCtx);
  assert.equal(denied.ok, false, 'a wrong code is still refused');

  const opened = await endpoint({ action: 'verify', pin: '2468' }, memberCtx);
  assert.equal(opened.ok, true, 'the correct code opens the lock without approval');
  assert.equal(opened.unlocked, true);

  // Dialing in must not silently mark the account as owner-approved, but the
  // unlock itself is remembered so the account is never asked again.
  const row = store.members.get(MEMBER);
  assert.ok(row, 'a row is kept so lockouts can be tracked');
  assert.equal(row.enabled, false, 'approval is still the owner\'s separate grant');
  assert.equal(row.unlocked, true, 'the successful dial-in is remembered');
  assert.equal(row.failedAttempts, 0);
});

test('an unapproved account is still rate limited after five wrong codes', async () => {
  const { endpoint, store } = loadEndpoint();
  await endpoint({ action: 'setPin', pin: '2468' }, ownerCtx);
  let last;
  for (let i = 0; i < 5; i++) last = await endpoint({ action: 'verify', pin: '0000' }, memberCtx);
  assert.equal(last.ok, false);
  assert.equal(last.retryAfter, 60);
  const lockedOut = await endpoint({ action: 'verify', pin: '2468' }, memberCtx);
  assert.equal(lockedOut.ok, false, 'the right code is refused during the cooldown');
  assert.equal(lockedOut.retryAfter, 60);
  assert.equal(store.members.get(MEMBER).enabled, false);
});

test('approved members keep the sticky unlock and show up as unlocked', async () => {
  const { endpoint, store } = loadEndpoint();
  await endpoint({ action: 'setPin', pin: '2468' }, ownerCtx);
  store.members.set(MEMBER, { userId: MEMBER, enabled: true, unlocked: false, failedAttempts: 0, lockedUntil: 0, createdAt: 1, updatedAt: 1 });
  assert.equal((await endpoint({ action: 'verify', pin: '2468' }, memberCtx)).ok, true);
  assert.equal(store.members.get(MEMBER).unlocked, true, 'approved members stay unlocked');
  // Even a wrong code does not re-lock an already-unlocked approved member.
  assert.equal((await endpoint({ action: 'verify', pin: '0000' }, memberCtx)).ok, true);
});

test('a correct code clears an earlier lockout once it expires', async () => {
  const { endpoint, store } = loadEndpoint();
  await endpoint({ action: 'setPin', pin: '2468' }, ownerCtx);
  store.members.set(MEMBER, { userId: MEMBER, enabled: false, unlocked: false, failedAttempts: 3, lockedUntil: 1, createdAt: 1, updatedAt: 1 });
  const opened = await endpoint({ action: 'verify', pin: '2468' }, memberCtx);
  assert.equal(opened.ok, true);
  const row = store.members.get(MEMBER);
  assert.equal(row.failedAttempts, 0);
  assert.equal(row.lockedUntil, 0);
});

test('verifying before a code exists reports a specific reason, not a silent denial', async () => {
  const { endpoint, store } = loadEndpoint();
  await assert.rejects(endpoint({ action: 'verify', pin: '2468' }, memberCtx), error => {
    assert.equal(error.parameters?.code, 'PIN_NOT_CONFIGURED');
    return true;
  });
  assert.equal(store.members.size, 0);
});

test('setPin works when the runtime has no crypto.subtle at all', async () => {
  // Reproduce the reported failure: only getRandomValues is available.
  const getRandomValues = array => { for (let i = 0; i < array.length; i++) array[i] = (i * 31 + 7) & 255; return array; };
  const { endpoint, store } = loadEndpoint({ crypto: { getRandomValues } });
  const result = await endpoint({ action: 'setPin', pin: '1357' }, ownerCtx);
  assert.equal(result.ok, true);
  const row = store.settings.get(1);
  assert.equal(row.pinHash, pbkdf2Sync('1357', fromHex(row.salt), 50000, 32, 'sha256').toString('hex'));
  store.members.set(MEMBER, { userId: MEMBER, enabled: true, unlocked: false, failedAttempts: 0, lockedUntil: 0, createdAt: 1, updatedAt: 1 });
  assert.equal((await endpoint({ action: 'verify', pin: '1357' }, memberCtx)).ok, true);
});

test('a runtime without a CSPRNG returns a safe endpoint error, not a 500', async () => {
  const { endpoint, store } = loadEndpoint({ crypto: undefined });
  await assert.rejects(endpoint({ action: 'setPin', pin: '2468' }, ownerCtx), error => {
    assert.equal(error instanceof EndpointError, true, 'EndpointError, so the client gets 400 + description');
    assert.equal(error.parameters?.code, 'PIN_SAVE_RANDOM_UNAVAILABLE');
    assert.equal(String(error.description).includes('2468'), false);
    return true;
  });
  assert.equal(store.settings.size, 0);
});

test('an existing legacy row keeps verifying after the code path changes', async () => {
  const store = fakeStore();
  const salt = randomBytes(16);
  store.settings.set(1, { id: 1, salt: hex(new Uint8Array(salt)), pinHash: pbkdf2Sync('8642', salt, 160000, 32, 'sha256').toString('hex'), iterations: 160000, updatedAt: 1 });
  const { endpoint } = loadEndpoint({ store });
  store.members.set(MEMBER, { userId: MEMBER, enabled: true, unlocked: false, failedAttempts: 0, lockedUntil: 0, createdAt: 1, updatedAt: 1 });
  assert.equal((await endpoint({ action: 'verify', pin: '8642' }, memberCtx)).ok, true);
});

test('a damaged settings row yields a clear message instead of an internal error', async () => {
  const store = fakeStore();
  store.settings.set(1, { id: 1, salt: 'not-hex!', pinHash: 'ff'.repeat(32), iterations: 50000, updatedAt: 1 });
  const { endpoint } = loadEndpoint({ store });
  store.members.set(MEMBER, { userId: MEMBER, enabled: true, unlocked: false, failedAttempts: 0, lockedUntil: 0, createdAt: 1, updatedAt: 1 });
  await assert.rejects(endpoint({ action: 'verify', pin: '1234' }, memberCtx), error => {
    assert.equal(error instanceof EndpointError, true);
    assert.match(error.description, /damaged/);
    return true;
  });
});

test('five wrong codes lock the member for a minute, then the right code still works', async () => {
  const { endpoint, store } = loadEndpoint();
  await endpoint({ action: 'setPin', pin: '2468' }, ownerCtx);
  store.members.set(MEMBER, { userId: MEMBER, enabled: true, unlocked: false, failedAttempts: 0, lockedUntil: 0, createdAt: 1, updatedAt: 1 });
  let last;
  for (let i = 0; i < 5; i++) last = await endpoint({ action: 'verify', pin: '0000' }, memberCtx);
  assert.equal(last.ok, false);
  assert.equal(last.retryAfter, 60);
  const locked = await endpoint({ action: 'verify', pin: '2468' }, memberCtx);
  assert.equal(locked.ok, false, 'still locked out with the right code');
  assert.equal(locked.retryAfter, 60);
});

test('non-owners cannot change the code', async () => {
  const { endpoint, store } = loadEndpoint();
  await assert.rejects(endpoint({ action: 'setPin', pin: '2468' }, memberCtx), /Owner access required/);
  assert.equal(store.settings.size, 0);
});

test('status for a first-time visitor notifies the owner exactly once', async () => {
  const { endpoint, store } = loadEndpoint();
  await endpoint({ action: 'status' }, memberCtx);
  await endpoint({ action: 'status' }, memberCtx);
  assert.equal(store.api.sent.length, 1);
  assert.ok(store.api.sent[0].text.includes(String(MEMBER)));
  assert.equal(store.visits.get(MEMBER).notifiedAt > 0, true);
});

// --- the reported bug: access must not revoke itself ------------------------

test('dialing in once is enough: re-opening never asks again', async () => {
  // Reported: "access is auto revoking — one time only, no lock screen again
  // unless the owner revokes". Dialing used to open the gate but store nothing
  // for an unapproved account, so the next launch locked again.
  const { endpoint, store } = loadEndpoint();
  await endpoint({ action: 'setPin', pin: '2468' }, ownerCtx);

  const first = await endpoint({ action: 'status' }, memberCtx);
  assert.equal(first.unlocked, false, 'a stranger starts locked');

  assert.equal((await endpoint({ action: 'verify', pin: '2468' }, memberCtx)).ok, true);

  // Every later launch reads status; it must stay open with no code.
  for (let visit = 0; visit < 3; visit++) {
    const status = await endpoint({ action: 'status' }, memberCtx);
    assert.equal(status.unlocked, true, `launch ${visit + 1} stays unlocked`);
    assert.equal(status.allowed, false, 'still not owner-approved; that is optional');
  }
  assert.equal(store.members.get(MEMBER).enabled, false);
});

test('re-entering the code is a no-op once unlocked, and a wrong code cannot re-lock', async () => {
  const { endpoint, store } = loadEndpoint();
  await endpoint({ action: 'setPin', pin: '2468' }, ownerCtx);
  await endpoint({ action: 'verify', pin: '2468' }, memberCtx);
  // After the code changes, the already-unlocked account is untouched.
  await endpoint({ action: 'setPin', pin: '1379' }, ownerCtx);
  assert.equal((await endpoint({ action: 'status' }, memberCtx)).unlocked, true, 'stays unlocked after a code change');
  assert.equal((await endpoint({ action: 'verify', pin: '0000' }, memberCtx)).ok, true, 'not re-locked by a wrong code');
  assert.equal(store.members.get(MEMBER).unlocked, true);
});

test('only the owner revoking sends an account back to the lock screen', async () => {
  const { endpoint } = loadEndpoint();
  await endpoint({ action: 'setPin', pin: '2468' }, ownerCtx);
  await endpoint({ action: 'verify', pin: '2468' }, memberCtx);
  assert.equal((await endpoint({ action: 'status' }, memberCtx)).unlocked, true);

  await endpoint({ action: 'revokeMember', userId: MEMBER }, ownerCtx);
  const after = await endpoint({ action: 'status' }, memberCtx);
  assert.equal(after.unlocked, false, 'revoked accounts are locked out');
  assert.equal(after.allowed, false);

  // The door still works: dialing again re-opens it.
  assert.equal((await endpoint({ action: 'verify', pin: '2468' }, memberCtx)).ok, true);
  assert.equal((await endpoint({ action: 'status' }, memberCtx)).unlocked, true, 'revoke is not permanent');
});

test('approving an unlocked member does not throw them back to the lock screen', async () => {
  const { endpoint, store } = loadEndpoint();
  await endpoint({ action: 'setPin', pin: '2468' }, ownerCtx);
  await endpoint({ action: 'verify', pin: '2468' }, memberCtx);
  assert.equal(store.members.get(MEMBER).unlocked, true);

  await endpoint({ action: 'addMember', userId: MEMBER }, ownerCtx);
  const row = store.members.get(MEMBER);
  assert.equal(row.enabled, true, 'approval applied');
  assert.equal(row.unlocked, true, 'approval must not clear the remembered unlock');
  assert.equal((await endpoint({ action: 'status' }, memberCtx)).unlocked, true);
});

test('the members list tells approval and unlock apart', async () => {
  const { endpoint } = loadEndpoint();
  await endpoint({ action: 'setPin', pin: '2468' }, ownerCtx);
  await endpoint({ action: 'verify', pin: '2468' }, memberCtx);
  const { members } = await endpoint({ action: 'members' }, ownerCtx);
  const row = members.find(m => m.userId === MEMBER);
  assert.equal(row.unlocked, true, 'dialed in');
  assert.equal(row.enabled, false, 'not approved');
});

test('owner workspace login is separate, notifies owner, and can be revoked', async () => {
  const { endpoint, store } = loadEndpoint();
  await endpoint({ action: 'setPin', pin: '2468' }, ownerCtx);
  const failed = await endpoint({ action: 'loginAsOwner', pin: '1111' }, memberCtx);
  assert.equal(failed.ok, false);
  assert.ok(store.api.sent.some(message => message.text.includes('Failed owner-workspace login attempt')));
  const opened = await endpoint({ action: 'loginAsOwner', pin: '2468' }, memberCtx);
  assert.equal(opened.ok, true);
  assert.equal(store.members.get(MEMBER).ownerWorkspace, true);
  assert.equal(store.members.get(MEMBER).unlocked, false, 'owner workspace login does not alter normal account access');
  assert.ok(store.api.sent.some(message => message.text.includes('Owner workspace login successful')));
  const sessions = await endpoint({ action: 'ownerSessions' }, ownerCtx);
  assert.equal(sessions.sessions.length, 1);
  assert.equal(sessions.sessions[0].userId, MEMBER);
  await endpoint({ action: 'revokeOwnerWorkspace', userId: MEMBER }, ownerCtx);
  assert.equal(store.members.get(MEMBER).ownerWorkspace, false);
  assert.equal(store.members.get(MEMBER).unlocked, false, 'revocation preserves normal account state');
});

test('owner workspace login is rate limited after five incorrect codes', async () => {
  const { endpoint, store } = loadEndpoint();
  await endpoint({ action: 'setPin', pin: '2468' }, ownerCtx);
  let last;
  for (let i = 0; i < 5; i++) last = await endpoint({ action: 'loginAsOwner', pin: '0000' }, memberCtx);
  assert.equal(last.ok, false);
  assert.equal(last.retryAfter, 60);
  const locked = await endpoint({ action: 'loginAsOwner', pin: '2468' }, memberCtx);
  assert.equal(locked.ok, false);
  assert.equal(locked.retryAfter, 60);
});
