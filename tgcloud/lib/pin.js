// Shared Omnitrix PIN storage.
//
// One module, used by the Access Manager endpoint, the `/setcode` bot DM
// command and PIN verification, so every writer produces a row the others can
// read. Hashing goes through the portable implementation in `./pbkdf2.js`,
// which needs no `crypto.subtle` from the isolate.
//
// Failures are classified into a machine-readable code instead of surfacing an
// opaque 500: the front-end maps `PIN_SAVE_*` codes to actionable copy and the
// raw error is summarised to the owner's DM.

import { db } from 'sdk';
import { eq } from 'sdk/db';
import { appLockSettings } from '../schema.js';
import { DEFAULT_ITERATIONS, MAX_ITERATIONS, pbkdf2Sha256, hex, fromHex, sameHex } from './pbkdf2.js';

export const PIN_PATTERN = /^\d{4}$/;

export function isValidPin(value) { return PIN_PATTERN.test(String(value ?? '')); }

export function randomSalt() {
  // Without getRandomValues we must not mint a guessable salt.
  if (!globalThis.crypto?.getRandomValues) {
    throw new PinError('PIN_SAVE_RANDOM_UNAVAILABLE', 'Secure random generation is unavailable in this runtime.');
  }
  return hex(globalThis.crypto.getRandomValues(new Uint8Array(16)));
}

export class PinError extends Error {
  constructor(code, message, cause) {
    super(message);
    this.name = 'PinError';
    this.code = code;
    this.cause = cause;
  }
}

/** Hash a PIN with a fresh salt. Returns the full row payload. */
export function hashNewPin(pin, iterations = DEFAULT_ITERATIONS) {
  if (!isValidPin(pin)) throw new PinError('PIN_INVALID', 'The Omnitrix code must contain exactly four digits.');
  const salt = randomSalt();
  const pinHash = hashPin(pin, salt, iterations);
  return { salt, pinHash, iterations };
}

/** Hex SHA-256 digest of PBKDF2(PIN, salt) — no DB, no globals. */
export function hashPin(pin, salt, iterations = DEFAULT_ITERATIONS) {
  if (!isValidPin(pin)) throw new PinError('PIN_INVALID', 'The Omnitrix code must contain exactly four digits.');
  let saltBytes;
  try { saltBytes = fromHex(salt); } catch {
    throw new PinError('PIN_ROW_INVALID', 'The stored Omnitrix settings are damaged. Set the code again.');
  }
  if (!saltBytes.length || saltBytes.length > 64) throw new PinError('PIN_ROW_INVALID', 'The stored Omnitrix settings are damaged. Set the code again.');
  const rounds = Number(iterations);
  const count = Number.isSafeInteger(rounds) && rounds >= 1 ? Math.min(rounds, MAX_ITERATIONS) : DEFAULT_ITERATIONS;
  return hex(pbkdf2Sha256(new TextEncoder().encode(String(pin)), saltBytes, count));
}

/** Verify a PIN against a stored row. Constant-time over the hex digests. */
export function verifyPin(pin, row) {
  if (!row) return false;
  if (!isValidPin(pin)) return false;
  return sameHex(hashPin(pin, row.salt, row.iterations), String(row.pinHash || ''));
}

export function getSettings() {
  return db.select().from(appLockSettings).where(eq(appLockSettings.id, 1)).get();
}

function classify(error) {
  if (error instanceof PinError) return error;
  const message = String(error?.message || error || '');
  const code = String(error?.code || '');
  if (/random|getRandomValues/i.test(message) || code === 'PIN_SAVE_RANDOM_UNAVAILABLE') {
    return new PinError('PIN_SAVE_RANDOM_UNAVAILABLE', 'Secure random generation is unavailable in this runtime.', error);
  }
  if (/subtle|crypto|hash|pbkdf2/i.test(message)) {
    return new PinError('PIN_SAVE_HASH_FAILED', 'Secure hashing failed in this runtime.', error);
  }
  return new PinError('PIN_SAVE_DATABASE_FAILED', 'The code was hashed, but the database could not store it.', error);
}

/**
 * Persist a new PIN atomically (first setup and later changes are the same
 * upsert). Returns `{ ok, configured, iterations }`; throws PinError with a
 * `PIN_SAVE_*` or `PIN_*` code on failure. Never logs the PIN or its hash.
 */
export async function savePin(pin, { iterations = DEFAULT_ITERATIONS } = {}) {
  if (!isValidPin(pin)) throw new PinError('PIN_INVALID', 'The Omnitrix code must contain exactly four digits.');
  let values;
  try { values = hashNewPin(pin, iterations); }
  catch (error) { throw classify(error); }
  try {
    const payload = { ...values, updatedAt: Math.floor(Date.now() / 1000) };
    // Atomic upsert: no read-then-write race between owner devices, and the
    // same statement covers first-time setup and subsequent changes.
    await db.insert(appLockSettings).values({ id: 1, ...payload })
      .onConflictDoUpdate({ target: appLockSettings.id, set: payload }).run();
    return { ok: true, configured: true, iterations: payload.iterations };
  } catch (error) {
    const wrapped = classify(error);
    console.error('Omnitrix PIN save failed', { code: wrapped.code, cause: String(error?.message || error), dbCode: error?.code || null });
    throw wrapped;
  }
}
