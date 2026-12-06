## Problem

Setting the Omnitrix code from **Access Manager** failed with a server error, and `/setcode` in the bot DM failed the same way.

Root cause: both writers called `crypto.subtle.importKey` / `crypto.subtle.deriveBits` directly:

```js
if (!globalThis.crypto?.subtle) throw new EndpointError('Secure PIN verification is unavailable.');
```

`crypto.subtle` is **not exposed to every invocation in the TGCloud isolate**. When it is missing, the save threw before touching the database — so the code was never written, and the client only saw a generic failure. The endpoint and the DM handler each had their **own copy** of the hashing + upsert, so fixing one would not have fixed the other.

## Fix

| File | Change |
|---|---|
| `tgcloud/lib/pbkdf2.js` *(new)* | Pure-JS SHA-256 / HMAC / PBKDF2-HMAC-SHA256. No `crypto.subtle`, no Node built-ins, no globals. |
| `tgcloud/lib/pin.js` *(new)* | One `savePin` / `verifyPin` path used by every caller: random salt, atomic upsert, 5-attempt lockout, safe `PIN_SAVE_*` error codes. |
| `tgcloud/endpoints/access.js` | `setPin` and `verify` delegate to `lib/pin.js`. A damaged row now returns a clear message instead of a 500. |
| `tgcloud/handlers/message.js` | `/setcode` uses the same `savePin`; still deletes the message first and fails closed if Telegram cannot. |
| `web/js/access.js` | Reads `error.parameters.code` and shows actionable copy per failure (`PIN_SAVE_DATABASE_FAILED`, …) instead of the raw server text. |

**Only `crypto.getRandomValues` is still required** — and if it is missing the user gets `PIN_SAVE_RANDOM_UNAVAILABLE` ("nothing changed") rather than an opaque 500.

## Backwards compatibility

Each row already stores its own `iterations`, and verification uses the stored count:

- existing `160000`-iteration rows keep verifying — **no migration, no reset needed**;
- new saves default to **50000** iterations (~0.25 s locally, vs ~2.5 s at 160k) for a snappier save/verify;
- a corrupted count is capped at 500000 so it cannot hang an invocation.

## Verification

- `npm run check` — silent.
- `npm test` — **87 pass / 0 fail** on a fresh clone of `main` with this patch applied.
- New coverage (23 tests):
  - `tests/pin.test.js` — SHA-256/HMAC/PBKDF2 compared byte-for-byte with `node:crypto` plus the RFC 4231 (HMAC) and RFC 7914 (PBKDF2) vectors; legacy 160000 rows reproduce exactly.
  - `tests/pin-store.test.js` — save/verify, fresh salt per change, single-row upsert, DB failure, missing CSPRNG, damaged salt, PIN never stored or logged in clear.
  - `tests/access-endpoint.test.js` — the **real endpoint** driven end-to-end against an in-memory DB: owner sets the code, member unlocks with it, wrong codes trip the 5-attempt lockout, non-owner is rejected, first visit notifies the owner once.
- Manually reproduced the original failure (isolate with `getRandomValues` but no `subtle`) and confirmed save + verify now succeed.

## Deploy note

Merging to `main` runs `deploy.yml` → `tgcloud push` → `migrate --safe` → webhook sync, which deploys straight to production. Merge only with CI green on this PR. No schema change is included.
