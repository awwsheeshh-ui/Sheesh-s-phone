// Portable PBKDF2-HMAC-SHA256.
//
// TGCloud modules run in a bare V8 isolate: no Node built-ins, no npm at
// runtime, and `crypto.subtle` is not guaranteed to be exposed to every
// invocation (an Omnitrix save could fail with "Secure PIN verification is
// unavailable." while status/members calls in the same isolate worked). This
// module is pure JavaScript with no globals, so it behaves identically in the
// isolate, under `node --test`, and against the FIPS/RFC reference vectors.
//
// Security notes:
// - SHA-256 / HMAC / PBKDF2 are standard (FIPS 180-4, RFC 2104, RFC 8018).
// - Not constant-time internally; it runs server-side over a random salt with
//   a 5-attempt/60 s lockout, the same threat model as the previous
//   crypto.subtle path. The final digest comparison is constant-time.
// - Always verify with the iteration count stored on the row
//   (`app_lock_settings.iterations`), so changing DEFAULT_ITERATIONS never
//   invalidates an existing code.

export const DEFAULT_ITERATIONS = 50000;
export const MAX_ITERATIONS = 500000;

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export class Sha256 {
  constructor() {
    this.h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
    this.w = new Uint32Array(64);
    this.buffer = new Uint8Array(64);
    this.used = 0;
    this.length = 0;
  }
  update(data) {
    let i = 0;
    const n = data.length;
    this.length += n;
    if (this.used) {
      while (this.used < 64 && i < n) this.buffer[this.used++] = data[i++];
      if (this.used < 64) return this;
      this.compress(this.buffer, 0);
      this.used = 0;
    }
    while (i + 64 <= n) { this.compress(data, i); i += 64; }
    while (i < n) this.buffer[this.used++] = data[i++];
    return this;
  }
  digest() {
    const bits = this.length * 8;
    this.buffer[this.used++] = 0x80;
    if (this.used > 56) {
      while (this.used < 64) this.buffer[this.used++] = 0;
      this.compress(this.buffer, 0);
      this.used = 0;
    }
    while (this.used < 56) this.buffer[this.used++] = 0;
    const hi = Math.floor(bits / 0x100000000), lo = bits >>> 0;
    this.buffer[56] = hi >>> 24; this.buffer[57] = hi >>> 16; this.buffer[58] = hi >>> 8; this.buffer[59] = hi;
    this.buffer[60] = lo >>> 24; this.buffer[61] = lo >>> 16; this.buffer[62] = lo >>> 8; this.buffer[63] = lo;
    this.compress(this.buffer, 0);
    const out = new Uint8Array(32);
    for (let j = 0; j < 8; j++) {
      const v = this.h[j];
      out[j * 4] = v >>> 24; out[j * 4 + 1] = v >>> 16; out[j * 4 + 2] = v >>> 8; out[j * 4 + 3] = v;
    }
    return out;
  }
  compress(p, off) {
    const w = this.w, h = this.h;
    for (let j = 0; j < 16; j++, off += 4) w[j] = (p[off] << 24) | (p[off + 1] << 16) | (p[off + 2] << 8) | p[off + 3];
    for (let j = 16; j < 64; j++) {
      const x = w[j - 15], y = w[j - 2];
      w[j] = (w[j - 16] + w[j - 7] +
        (((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3)) +
        (((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10))) | 0;
    }
    let a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], k = h[7];
    for (let j = 0; j < 64; j++) {
      const t1 = (k +
        (((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))) +
        ((e & f) ^ (~e & g)) + K[j] + w[j]) | 0;
      const t2 = ((((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))) +
        ((a & b) ^ (a & c) ^ (b & c))) | 0;
      k = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    h[0] = (h[0] + a) | 0; h[1] = (h[1] + b) | 0; h[2] = (h[2] + c) | 0; h[3] = (h[3] + d) | 0;
    h[4] = (h[4] + e) | 0; h[5] = (h[5] + f) | 0; h[6] = (h[6] + g) | 0; h[7] = (h[7] + k) | 0;
  }
}

export function sha256(bytes) { return new Sha256().update(bytes).digest(); }

function keyedSandwich(key) {
  // HMAC pads, computed once and reused for every PBKDF2 round.
  const block = new Uint8Array(64);
  block.set(key.length > 64 ? sha256(key) : key);
  const inner = new Uint8Array(64), outer = new Uint8Array(64);
  for (let i = 0; i < 64; i++) { inner[i] = block[i] ^ 0x36; outer[i] = block[i] ^ 0x5c; }
  return { inner, outer };
}

export function hmacSha256(key, message) {
  const { inner, outer } = keyedSandwich(key);
  const ih = new Sha256().update(inner).update(message).digest();
  return new Sha256().update(outer).update(ih).digest();
}

/**
 * PBKDF2-HMAC-SHA256 → 32-byte Uint8Array (one block: we never need more).
 * `iterations` is capped at MAX_ITERATIONS so a corrupted row cannot hang an
 * invocation; a stored count (including a legacy 160000 row) is used as-is.
 */
export function pbkdf2Sha256(password, salt, iterations = DEFAULT_ITERATIONS) {
  if (!(password instanceof Uint8Array) || !(salt instanceof Uint8Array)) throw new TypeError('PBKDF2 inputs must be bytes.');
  const requested = Number(iterations);
  if (!Number.isSafeInteger(requested) || requested < 1) throw new TypeError('PBKDF2 iterations must be a positive integer.');
  const rounds = Math.min(MAX_ITERATIONS, requested);
  const { inner, outer } = keyedSandwich(password);
  const firstInner = new Uint8Array(inner.length + salt.length + 4);
  firstInner.set(inner); firstInner.set(salt, inner.length);
  firstInner[firstInner.length - 1] = 1; // INT(1) big-endian
  let u = new Sha256().update(firstInner).digest();
  u = new Sha256().update(outer).update(u).digest();
  const acc = u.slice();
  for (let round = 1; round < rounds; round++) {
    // U_round = HMAC(P, U_{round-1})
    const next = new Sha256().update(inner).update(u).digest();
    u = new Sha256().update(outer).update(next).digest();
    for (let i = 0; i < 32; i++) acc[i] ^= u[i];
  }
  return acc;
}

export function hex(bytes) { return [...new Uint8Array(bytes)].map(v => v.toString(16).padStart(2, '0')).join(''); }
export function fromHex(value) {
  const text = String(value || '');
  if (text.length % 2) throw new TypeError('Odd-length hex string.');
  const out = new Uint8Array(text.length / 2);
  for (let i = 0; i < out.length; i++) {
    const byte = parseInt(text.slice(i * 2, i * 2 + 2), 16);
    if (!Number.isInteger(byte)) throw new TypeError('Invalid hex string.');
    out[i] = byte;
  }
  return out;
}

/** Constant-time comparison of two hex digests. */
export function sameHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
