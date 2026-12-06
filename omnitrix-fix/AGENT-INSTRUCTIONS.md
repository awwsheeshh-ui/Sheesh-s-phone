# Task: fix the Omnitrix owner PIN save failure

You are applying one prepared fix to `awwsheeshh-ui/Shytphone`. Work on a new
branch off `main`. Do not redesign anything; the patch is complete and verified.

---

## 1. The bug in one paragraph

`tgcloud/endpoints/access.js` (`action: 'setPin'`, used by Access Manager) and
`tgcloud/handlers/message.js` (`/setcode` in the bot DM) both hashed the PIN with
`crypto.subtle.importKey` / `crypto.subtle.deriveBits`. `crypto.subtle` is **not
exposed to every invocation** inside the TGCloud isolate, so the save threw
before any database write and the user only saw a generic failure. The two
callers also kept **separate copies** of the hashing and the upsert.

## 2. Apply the patch

```bash
git clone https://github.com/awwsheeshh-ui/Shytphone.git
cd Shytphone
git checkout -b fix/pin-save-insecure-iso main
git apply --3way omnitrix-pin-fix.patch    # copy it in from this folder first
npm ci
npm run check                              # must print nothing and exit 0
npm test                                   # expect: # pass 87 / # fail 0
```

(`omnitrix-pin-fix.diff` is the same change without commit metadata if your tooling
prefers a plain diff. `pbkdf2.js`, `pin.js`, `access.js.fixed` and
`message.js.fixed` are unpatched file copies if you would rather copy files than
patch: they belong at `tgcloud/lib/pbkdf2.js`, `tgcloud/lib/pin.js`,
`tgcloud/endpoints/access.js` and `tgcloud/handlers/message.js`.)

## 3. What the patch does

| File | Change |
|---|---|
| `tgcloud/lib/pbkdf2.js` | **new** — pure-JS SHA-256 / HMAC / PBKDF2-HMAC-SHA256. No `crypto.subtle`, no Node built-ins, no globals. |
| `tgcloud/lib/pin.js` | **new** — one `savePin` / `verifyPin` path: random salt, atomic upsert, 5-attempt/60 s lockout, `PIN_SAVE_*` error codes. Never logs the PIN or hash. |
| `tgcloud/endpoints/access.js` | `setPin` / `verify` delegate to `lib/pin.js`; a damaged row returns a clear message instead of a 500. |
| `tgcloud/handlers/message.js` | `/setcode` delegates to the same `savePin`; still deletes the message **before** saving, and fails closed if deletion fails. |
| `web/js/access.js` | Reads `error.parameters.code` and shows actionable copy per failure code. |

Only `crypto.getRandomValues` is still required; if it is missing the user gets
`PIN_SAVE_RANDOM_UNAVAILABLE` ("nothing changed") instead of an opaque error.

Tests added: `tests/pin.test.js`, `tests/pin-store.test.js`,
`tests/access-endpoint.test.js`; `tests/access-control.test.js` was updated
because it asserted on the old inline strings.

## 4. Expected diff

```
 tests/access-control.test.js  |  46 ++++++----
 tests/access-endpoint.test.js | 208 ++++++++++++++++++++++++++++++++
 tests/pin-store.test.js       | 192 ++++++++++++++++++++++++++++++++++
 tests/pin.test.js             |  94 ++++++++++++++++++++
 tgcloud/endpoints/access.js   |  67 +++++---------
 tgcloud/handlers/message.js   |  31 +++----
 tgcloud/lib/pbkdf2.js         | 160 ++++++++++++++++++++++++++++++++
 tgcloud/lib/pin.js            | 105 +++++++++++++++++++
 web/js/access.js              |  16 +++-
 9 files changed, 835 insertions(+), 84 deletions(-)
```

Check with `git diff --stat main`.

## 5. Why the iteration count is 50000

The old code hard-coded 160000 (~2.5 s per save/verify in the isolate). The
patch defaults to 50000 (~0.25 s locally) and **each row stores its own count**,
so an existing 160000 row keeps verifying — no migration and no code reset are
needed either way. A corrupted count is capped at 500000 so it cannot hang an
invocation. If a reviewer wants the old cost back, change `DEFAULT_ITERATIONS` in
`tgcloud/lib/pbkdf2.js`; nothing else needs to move.

## 6. Do not

1. **Do not touch `ITERATIONS` on existing rows, and do not add a migration.**
   The schema already has `app_lock_settings.iterations`; verification reads it.
   Rewriting stored counts would silently invalidate every existing code.
2. **Do not add npm dependencies or Node built-ins under `tgcloud/`.** It runs in
   a bare V8 isolate (`no: node:fs`, `node:crypto`, `process`, `Buffer`, timers).
   The whole point of `lib/pbkdf2.js` is that it needs none of them — a "helpful"
   refactor to `node:crypto` will not deploy.
3. **Do not skip the tests.** `npm run check` and `npm test` are exactly what CI
   runs. If you change crypto code, run `npm test` — the vectors compare against
   `node:crypto` and will catch a wrong round or bad padding immediately.

## 7. Merge warning

Merging to `main` triggers `.github/workflows/deploy.yml`, which runs
`tgcloud push`, webhook sync and `tgcloud migrate --safe` against **production**.
Merge only when CI on the PR is green. After the first successful save, the
Omnitrix code in Access Manager is authoritative; no manual re-entry is needed.

## 8. Reference

Root-cause detail, including the exact failing guard, is in `FIX-NOTES.md`.
