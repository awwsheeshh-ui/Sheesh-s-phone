# Access, the Omnitrix and revocation

## The one rule

An account dials the Omnitrix **once**. From then on it stays open on every
launch, on every device session, until the **owner** revokes it.

A successful code is remembered in `app_access_members.unlocked`. The owner's
approval is a *separate, optional* grant stored in `app_access_members.enabled`,
managed from Access Manager. They are independent:

| `enabled` | `unlocked` | Meaning |
|---|---|---|
| ✓ | ✓ | Approved and dialed in |
| · | ✓ | **Dialed in** — full access, not owner-approved |
| ✓ | · | Approved, has not dialed in yet |
| · | · | Never dialed in, or revoked |

Either column grants access. Only revoking clears both.

## Where the gate is enforced

| Gate | Accepts |
|---|---|
| `requireUser` (`tgcloud/lib/auth.js`) | `enabled` **or** `unlocked` |
| `isAppUserAllowedAndUnlocked` (`tgcloud/lib/access.js`) | `enabled` **or** `unlocked` |
| `access` endpoint `status` | reports both; the lock screen is shown only when both are false |
| bot handler (`handlers/message.js`) | `enabled` or `unlocked`; the owner is never gated |

## The bug this replaced

Access revoked itself:

1. `verify` opened the gate but stored `unlocked: true` **only if** the account
   was already approved. An account that dialed in without approval got nothing
   written.
2. `status` reported `unlocked = enabled && unlocked`, so the very next launch
   showed the lock screen again.
3. Even when the unlock *was* stored, `requireUser` demanded
   `enabled && unlocked`, so sync endpoints refused the dialed-in account, and
   `addMember` reset `unlocked` to false when approving — dropping an approved
   member back onto the lock screen.

Net effect: dialing in appeared to work once and then "auto revoke". Each of
those three steps had to change.

## Revocation

`revokeMember` sets `enabled = false, unlocked = false`. That is the **only**
action that sends an account back to the lock screen. Revoking is not permanent:
the same account can dial the current code again and is open again.

Changing the code (`setPin`) never affects anyone who is already unlocked —
"existing unlocked members stay unlocked when the code changes".
