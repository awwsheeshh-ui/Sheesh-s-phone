# FIX-NOTES: Omnitrix owner PIN save failure

## Symptom

Owner opens Access Manager → "Omnitrix code" → Save. The request fails with a
generic error, no code is stored, and `/setcode 1234` in the bot DM fails the
same way. Nothing appears in the database.

## Root cause

`main` at `66ec96b` had **three** independent PIN implementations:

| Location | Purpose |
|---|---|
| `tgcloud/endpoints/access.js` → `hashPin()` | hash on save + hash on verify |
| `tgcloud/handlers/message.js` → inline block | hash for `/setcode` |
| `web/js/notes` (client) | unrelated note PIN, not affected |

Both server paths began with a hard guard on WebCrypto:

```js
// endpoints/access.js, line 11
if (!globalThis.crypto?.subtle) throw new EndpointError('Secure PIN verification is unavailable.');

// handlers/message.js, inline
if (!globalThis.crypto?.getRandomValues || !globalThis.crypto?.subtle)
  throw new Error('Secure cryptography is unavailable');
```

The TGCloud runtime is a bare V8 isolate. Web-platform globals are not all
present for every invocation, and several other projects on the same platform
document the isolate as providing **no crypto module**, with WebCrypto used only
"when the runtime provides it". When `crypto.subtle` is absent:

- `setPin` threw **before** `db.insert(...)`, so no row was written;
- the client only had `error.message`, so the owner saw nothing actionable;
- `/setcode` failed identically, because it carried a copy of the same guard.

Two further problems made this hard to diagnose and easy to reintroduce:

1. **Duplication.** The upsert + hashing lived twice. Fixing Access Manager
   alone would have left `/setcode` broken.
2. **No stage information reaching the user.** `PIN_SAVE_*` codes were appended
   into a display string (` '… [' + code + ']'`) rather than passed as the
   `EndpointError` parameters object, so the client could not branch on them.

## Why not just "add a fallback to node:crypto"?

There is no `node:crypto`: the isolate has no Node built-ins and no npm at
runtime (`AGENTS.md`, `docs/tgcloud-sdk.md`). A pure-JS implementation is the
only option that works everywhere, and it also makes the behaviour testable
offline byte-for-byte against `node:crypto`.

## The fix

### `tgcloud/lib/pbkdf2.js` (new, 160 lines)

- Streaming SHA-256, HMAC-SHA256 with precomputed pads, PBKDF2-HMAC-SHA256,
  one 32-byte block (all a 4-digit PIN verifier needs).
- Zero globals: no `crypto`, no `TextEncoder`, no Buffer — the caller passes
  `Uint8Array`s. That keeps it correct in the isolate and in `vm` tests.
- `MAX_ITERATIONS = 500000` caps a corrupted stored count.
- `sameHex()` compares digests in constant time.

Correctness is not asserted by inspection. `tests/pin.test.js` compares output
with `node:crypto` at every padding boundary (55/56/57/63/64/65/119/120 bytes),
for short/block-sized/long HMAC keys, and against the published vectors:

- RFC 4231 test case 2 (`HMAC-SHA256("Jefe", "what do ya want for nothing?")`);
- RFC 7914 §11 (`PBKDF2-HMAC-SHA256("passwd", "salt", 1, 64)` prefix).

### `tgcloud/lib/pin.js` (new, 105 lines)

One code path for every writer:

```js
savePin(pin)        // salt → hash → atomic upsert → { ok, configured, iterations }
verifyPin(pin, row) // recompute with row.iterations → constant-time compare
getSettings()       // single-row read
```

- **Atomic upsert** (`onConflictDoUpdate` on `id = 1`) covers first setup and
  later changes; there is no read-then-write race between two owner devices.
- **Fresh salt per save**, 16 bytes from `crypto.getRandomValues`.
- **Failure classification** into `PinError` codes, each with copy that never
  contains the PIN or the hash:
  - `PIN_SAVE_RANDOM_UNAVAILABLE` — no CSPRNG; nothing was written;
  - `PIN_SAVE_HASH_FAILED` — hashing threw;
  - `PIN_SAVE_DATABASE_FAILED` — hash succeeded, write did not;
  - `PIN_ROW_INVALID` — stored salt is not usable hex;
  - `PIN_INVALID` — not four digits.
- The underlying DB error is logged as `{ code, cause, dbCode }` — never the
  secret.

### Callers

- `endpoints/access.js`: `setPin` → `savePin`, `verify` → `verifyPin` inside a
  `try` so a damaged row returns *"the owner must set the code again"* rather
  than an INTERNAL 500. The `PIN_SAVE_*` code is passed as the second argument
  to `EndpointError`, which becomes `{ ok:false, parameters:{code} }` on the wire.
- `handlers/message.js`: `/setcode` still **deletes the command message first**
  and fails closed when Telegram refuses the deletion; then calls the same
  `savePin`. One regex now matches both `/setcode` and `/setcode 1234`, and the
  message is deleted before the four-digit check so a malformed secret is not
  left in history either.
- `web/js/access.js`: `unwrap()` attaches `error.code` from
  `error.parameters.code`; `savePin()` maps each code to actionable copy and
  refreshes the manager on success.

## Backwards compatibility

`app_lock_settings` already stores `salt`, `pin_hash` and `iterations` per row.
The new verifier honours the stored count, so:

| Existing row | Behaviour |
|---|---|
| written by old `crypto.subtle` path, 160000 iterations | verifies unchanged — proven in `tests/pin-store.test.js` and `tests/access-endpoint.test.js` |
| written by `/setcode` at 160000 | same |
| absent | first save writes 50000 |
| count corrupt/absurd | capped at 500000, no hang |

No schema change, no migration, no reset. Changing the default only affects
**future** saves — which is why the handoff says do not rewrite stored counts.

## Performance

Measured locally in Node 22 (the isolate is in the same ballpark):

| Iterations | PBKDF2 time |
|---|---|
| 50 000 | ~0.23 s |
| 160 000 | ~1.4 s native / ~2.5 s as observed in the app |

A four-digit PIN has at most 10 000 candidates, so even 50 000 iterations is
~5 × 10⁸ SHA-256 compressions per full keyspace; combined with the 5-attempt /
60-second lockout in `access.js`, offline guessing is still the dominant cost.
The verifier is a gate on a 4-digit UI code, not a key-derivation root — the
same trade-off the previous 160000 made.

## Verification performed

1. `npm run check` — silent, exit 0.
2. `npm test` — **87 pass / 0 fail**.
3. Fresh clone of `main` (`66ec96b`) → `git apply --3way omnitrix-pin-fix.patch`
   → `npm ci` → `check` silent → `npm test` 87/87.
4. Direct reproduction of the reported environment: a `vm` context exposing
   `crypto.getRandomValues` but **not** `crypto.subtle`. Before the patch,
   `setPin` threw at the guard; after, it writes a row and `verifyPin` returns
   `true` for the right code and `false` for the wrong one.
5. CI (`validate`) green on the PR.

## Residual risk / follow-ups

- The pure-JS PBKDF2 is not constant-time internally. It runs server-side over a
  random salt with rate limiting, and the digest comparison is constant-time —
  the same threat model as the WebCrypto path. If the platform later guarantees
  `crypto.subtle`, swapping the PRF back is a ~15-line change confined to
  `lib/pbkdf2.js`.
- `lib/pin.js` still requires `crypto.getRandomValues`. If an invocation lacks
  it, the user is told nothing was changed (`PIN_SAVE_RANDOM_UNAVAILABLE`) and
  the DM path reports the code. A CSPRNG cannot be emulated safely; failing
  closed is correct.
