import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto';
import { Sha256, sha256, hmacSha256, pbkdf2Sha256, fromHex, hex, sameHex, MAX_ITERATIONS } from '../tgcloud/lib/pbkdf2.js';

const bytes = value => new TextEncoder().encode(value);
const utf8 = value => Buffer.from(value, 'utf8');

test('portable SHA-256 matches node:crypto at every padding boundary', () => {
  for (const size of [0, 1, 55, 56, 57, 63, 64, 65, 119, 120, 127, 128, 129, 1000, 4096]) {
    const data = randomBytes(size);
    const expected = createHash('sha256').update(data).digest('hex');
    assert.equal(hex(sha256(new Uint8Array(data))), expected, `one-shot ${size}`);
    const streamed = new Sha256();
    const split = Math.floor(size / 3);
    for (const part of [data.subarray(0, split), data.subarray(split, split * 2), data.subarray(split * 2)]) {
      streamed.update(new Uint8Array(part));
    }
    assert.equal(hex(streamed.digest()), expected, `chunked ${size}`);
  }
});

test('portable HMAC-SHA256 matches node:crypto for short, block-sized and long keys', () => {
  for (const keySize of [0, 1, 32, 63, 64, 65, 100, 200]) {
    const key = randomBytes(keySize);
    const message = randomBytes(77);
    assert.equal(
      hex(hmacSha256(new Uint8Array(key), new Uint8Array(message))),
      createHmac('sha256', key).update(message).digest('hex'),
      `key ${keySize}`,
    );
  }
  // RFC 4231 test case 2.
  assert.equal(
    hex(hmacSha256(bytes('Jefe'), bytes('what do ya want for nothing?'))),
    '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843',
  );
});

test('portable PBKDF2-HMAC-SHA256 matches node:crypto and the RFC 7914 vectors', () => {
  // RFC 7914 §11: PBKDF2-HMAC-SHA256("passwd", "salt", 1, 64) prefix.
  assert.equal(
    hex(pbkdf2Sha256(bytes('passwd'), bytes('salt'), 1)),
    '55ac046e56e3089fec1691c22544b605f94185216dde0465e68b9d57c20dacbc',
  );
  for (const iterations of [1, 2, 999, 10000, 50000]) {
    const salt = randomBytes(16);
    const expected = pbkdf2Sync('1234', salt, iterations, 32, 'sha256').toString('hex');
    assert.equal(hex(pbkdf2Sha256(bytes('1234'), new Uint8Array(salt), iterations)), expected, `${iterations} iterations`);
  }
});

test('PBKDF2 caps a corrupted stored iteration count and rejects bad input', () => {
  const salt = randomBytes(16);
  // A row claiming an absurd count must not hang the isolate: it is capped.
  assert.equal(
    hex(pbkdf2Sha256(bytes('1234'), new Uint8Array(salt), MAX_ITERATIONS * 10)),
    pbkdf2Sync('1234', salt, MAX_ITERATIONS, 32, 'sha256').toString('hex'),
  );
  assert.throws(() => pbkdf2Sha256(bytes('1234'), new Uint8Array(salt), 0), /positive integer/);
  assert.throws(() => pbkdf2Sha256(bytes('1234'), new Uint8Array(salt), 1.5), /positive integer/);
  assert.throws(() => pbkdf2Sha256("1234", new Uint8Array(salt), 1), /must be bytes/);
});

test('hex and sameHex round-trip and compare in constant shape', () => {
  const raw = randomBytes(16);
  assert.equal(hex(fromHex(hex(new Uint8Array(raw)))), raw.toString('hex'));
  assert.throws(() => fromHex('abc'), /Odd-length/);
  assert.throws(() => fromHex('zz'), /Invalid hex/);
  assert.equal(sameHex('aabb', 'aabb'), true);
  assert.equal(sameHex('aabb', 'aabc'), false);
  assert.equal(sameHex('aabb', 'aabbcc'), false);
  assert.equal(sameHex(null, null), false);
});

test('PBKDF2 output is stable for a stored salt so old rows still verify', () => {
  // A row written by the previous crypto.subtle path stores salt, pinHash and
  // its own iteration count; the portable implementation must reproduce it.
  const salt = randomBytes(16);
  const legacyIterations = 160000;
  const stored = pbkdf2Sync('4321', salt, legacyIterations, 32, 'sha256').toString('hex');
  assert.equal(hex(pbkdf2Sha256(bytes('4321'), new Uint8Array(salt), legacyIterations)), stored);
  assert.notEqual(hex(pbkdf2Sha256(bytes('1234'), new Uint8Array(salt), legacyIterations)), stored);
});

test('the portable implementation is fast enough to run inside one invocation', () => {
  const salt = randomBytes(16);
  const started = process.hrtime.bigint();
  pbkdf2Sha256(bytes('1234'), new Uint8Array(salt), 50000);
  const ms = Number(process.hrtime.bigint() - started) / 1e6;
  // Generous ceiling; local runs are ~250 ms. Guards against an accidental
  // 100x slowdown (e.g. re-deriving HMAC pads inside the round loop).
  assert.ok(ms < 5000, `50000 iterations took ${ms.toFixed(0)} ms`);
});
