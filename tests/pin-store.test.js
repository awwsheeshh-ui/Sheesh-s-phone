import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { readFileSync } from 'node:fs';
import { pbkdf2Sync, randomBytes } from 'node:crypto';
import { hex, pbkdf2Sha256 } from '../tgcloud/lib/pbkdf2.js';

// --- a tiny in-memory stand-in for the tgcloud db builder -------------------
// Only what lib/pin.js touches: select().from().where().get() and
// insert().values().onConflictDoUpdate().run().
function fakeDb(seed = null) {
  const rows = new Map();
  if (seed) rows.set(1, { id: 1, ...seed });
  const state = { rows, writes: 0, failWrite: null };
  const db = {
    select() {
      return { from() { return { where() { return { async get() { return rows.get(1) ?? null; } }; } }; } };
    },
    insert() {
      return {
        values(payload) {
          return {
            onConflictDoUpdate({ target, set }) {
              return {
                async run() {
                  if (state.failWrite) throw state.failWrite;
                  const current = rows.get(target) ?? {};
                  const next = { ...current, ...payload, ...set };
                  rows.set(target, next);
                  state.writes += 1;
                  return { rowsAffected: 1, lastInsertRowid: 0, rows: [] };
                },
              };
            },
          };
        },
      };
    },
  };
  return { db, state };
}

// lib/pin.js imports from 'sdk', 'sdk/db' and '../schema.js'; rewrite the
// imports exactly like tests/endpoints.test.js does for other modules.
const source = readFileSync('tgcloud/lib/pin.js', 'utf8')
  .replace(/^import .*;\n/gm, '')
  .replaceAll('export const', 'const')
  .replaceAll('export function', 'function')
  .replaceAll('export async function', 'async function')
  .replaceAll('export class', 'class');

function loadPinModule({ db, crypto = globalThis.crypto }) {
  const exports = {};
  const wrapped = `${source}
  ;Object.assign(__out, { PIN_PATTERN, PinError, isValidPin, randomSalt, hashNewPin, hashPin, verifyPin, getSettings, savePin });`;
  const sandbox = {
    __out: exports,
    db,
    eq: () => 'id=1',
    appLockSettings: { id: 1 },
    pbkdf2Sha256,
    hex,
    fromHex: value => {
      if (typeof value !== 'string' || value.length % 2 || /[^0-9a-f]/.test(value)) throw new TypeError('bad hex');
      return Uint8Array.from(value.match(/.{2}/g) || [], part => parseInt(part, 16));
    },
    sameHex: (a, b) => a === b,
    DEFAULT_ITERATIONS: 50000,
    MAX_ITERATIONS: 500000,
    TextEncoder,
    Number,
    Date,
    console: { error() {}, log() {}, warn() {} },
    // Passing `crypto` (even as undefined) defines the global the module sees.
    crypto,
  };
  runInNewContext(wrapped, sandbox);
  Object.defineProperty(exports, '__sandbox', { value: sandbox, enumerable: false });
  return exports;
}

test('a saved code verifies and is stored only as salt + hash', async () => {
  const { db, state } = fakeDb();
  const pin = loadPinModule({ db });
  assert.equal(await pin.getSettings(), null);
  const result = await pin.savePin('2468');
  // Cross-realm objects (vm) fail deepEqual, so compare the fields directly.
  assert.equal(result.ok, true);
  assert.equal(result.configured, true);
  assert.equal(result.iterations, 50000);
  assert.equal(state.writes, 1);
  const row = await pin.getSettings();
  assert.equal(row.salt.length, 32);
  assert.equal(row.pinHash.length, 64);
  assert.equal(Object.hasOwn(row, 'pin'), false, 'the plaintext PIN has no database field');
  assert.equal(row.pinHash, pin.hashPin('2468', row.salt, row.iterations), 'only the derived hash is stored');
  assert.notEqual(row.salt, '2468');
  assert.notEqual(row.pinHash, '2468');
  assert.equal(pin.verifyPin('2468', row), true);
  assert.equal(pin.verifyPin('1357', row), false);
  assert.equal(pin.verifyPin('24680', row), false);
  assert.equal(pin.verifyPin('2468', null), false);
});

test('changing the code overwrites the single settings row atomically', async () => {
  const { db, state } = fakeDb();
  const pin = loadPinModule({ db });
  await pin.savePin('1111');
  const first = await pin.getSettings();
  await pin.savePin('2222');
  const second = await pin.getSettings();
  assert.equal(state.writes, 2);
  assert.equal(state.rows.size, 1, 'still one row');
  assert.notEqual(first.salt, second.salt, 'each save mints a fresh salt');
  assert.equal(pin.verifyPin('1111', second), false);
  assert.equal(pin.verifyPin('2222', second), true);
});

test('a legacy 160000-iteration row written by crypto.subtle still verifies', async () => {
  const salt = randomBytes(16);
  const iterations = 160000;
  const pinHash = pbkdf2Sync('9876', salt, iterations, 32, 'sha256').toString('hex');
  const { db } = fakeDb({ salt: salt.toString('hex'), pinHash, iterations, updatedAt: 1 });
  const pin = loadPinModule({ db });
  const row = await pin.getSettings();
  assert.equal(pin.verifyPin('9876', row), true);
  assert.equal(pin.verifyPin('1111', row), false);
});

test('a save works without crypto.subtle and reports a missing CSPRNG safely', async () => {
  // The isolate only needs getRandomValues; hashing must not require subtle.
  const getRandomValues = array => { for (let i = 0; i < array.length; i++) array[i] = i * 7 + 3; return array; };
  const withoutSubtle = { getRandomValues };
  const { db } = fakeDb();
  const pin = loadPinModule({ db, crypto: withoutSubtle });
  const saved = await pin.savePin('4321');
  assert.equal(saved.ok, true);
  assert.equal(pin.verifyPin('4321', await pin.getSettings()), true);

  // `crypto: undefined` still leaves a global behind in vm (a fresh context
  // exposes an undefined `crypto`), so clear it explicitly.
  const noCrypto = loadPinModule({ db, crypto: undefined });
  delete noCrypto.__sandbox.crypto;
  await assert.rejects(noCrypto.savePin('4321'), error => {
    assert.equal(error instanceof noCrypto.PinError, true);
    assert.equal(error.code, 'PIN_SAVE_RANDOM_UNAVAILABLE');
    assert.equal(String(error.message).includes('4321'), false);
    return true;
  });
});

test('a database failure is reported as PIN_SAVE_DATABASE_FAILED without leaking the PIN', async () => {
  const { db, state } = fakeDb();
  state.failWrite = Object.assign(new Error('SQLITE_BUSY: database is locked'), { code: 'SQLITE_BUSY' });
  const pin = loadPinModule({ db });
  await assert.rejects(pin.savePin('5555'), error => {
    assert.equal(error.code, 'PIN_SAVE_DATABASE_FAILED');
    assert.equal(String(error.message).includes('5555'), false);
    return true;
  });
  assert.equal(await pin.getSettings(), null, 'a failed save leaves no partial row');
});

test('invalid codes are rejected before any hashing or write', async () => {
  const { db, state } = fakeDb();
  const pin = loadPinModule({ db });
  for (const bad of ['123', '12345', 'abcd', '12 4', '', null, undefined]) {
    await assert.rejects(pin.savePin(bad), error => error.code === 'PIN_INVALID', String(bad));
  }
  assert.equal(state.writes, 0);
  assert.equal(pin.isValidPin('0000'), true);
  // The endpoint passes String(input.pin), so a numeric body coerces.
  assert.equal(pin.isValidPin(1234), true);
  assert.equal(pin.isValidPin(12345), false);
});

test('a damaged stored salt surfaces as a safe row error, not a crash', () => {
  const pin = loadPinModule({ db: fakeDb().db });
  assert.throws(() => pin.verifyPin('1234', { salt: 'zz', pinHash: 'ff'.repeat(32), iterations: 50000 }), error => {
    assert.equal(error.code, 'PIN_ROW_INVALID');
    return true;
  });
});

test('the endpoint used to gate on crypto.subtle, which some isolates lack', () => {
  const endpoint = readFileSync('tgcloud/endpoints/access.js', 'utf8');
  const handler = readFileSync('tgcloud/handlers/message.js', 'utf8');
  assert.equal(endpoint.includes('crypto.subtle'), false, 'endpoint no longer needs crypto.subtle');
  assert.equal(handler.includes('crypto.subtle'), false, 'DM command no longer needs crypto.subtle');
  assert.ok(endpoint.includes("from '../lib/pin.js'"));
  assert.ok(handler.includes("from '../lib/pin.js'"));
  assert.ok(endpoint.includes('savePin(pin)'));
  assert.ok(endpoint.includes('verifyPin(pin, settings)'));
  assert.ok(handler.includes('savePin(setCodeMatch[1])'));
});
