# Owner workspace access

The shared Omnitrix code can be used to attempt entry into the private `aww sheesh` workspace from Settings. A successful owner-workspace login is a separate server-side grant on that Telegram account; it does not change the account's normal Shytphone access.

Every attempt is reported to the owner by Telegram. Successful sessions appear in Access Manager and can be revoked individually. Revocation clears only the owner-workspace grant, preserving the account's own normal access.

All data endpoints use `requireUser`. When an owner-workspace grant is active, that helper resolves the account to the owner's Telegram user ID, so Journal, Notes, Goals, To-do and other user-scoped data use the owner's records. Revocation is checked on every API request, invalidating further data access immediately.
