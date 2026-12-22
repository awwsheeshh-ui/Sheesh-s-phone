# Native v2 — cloud, companion and AI trace (partial)

Baseline `aca81ab0dbca5efdbbb2d5d66a6b44ef9eb9743b`. Source observations and existing tests are not proof of remote-service configuration, migration, AI functionality or backup/restore. No secrets or user records were accessed.

## Companion and AI scope correction

- The active tree retains Rumi/Blue/Grey character logic, settings, memory storage, reminders, nudges and native companion capability bridges. `RumiCompanionPlugin.kt` exposes allow-listed collection read/write, explicit wipe, usage and reminder capabilities and a backup-boundary description.
- **The previous checklist incorrectly implied an existing local-model implementation.** `tests/ai-removal.test.js` explicitly checks that the prior AI chat, model/provider and AI Gradle/plugin surfaces were removed. `android/settings.gradle` does not include the named AI modules; version constants and an OpenCL manifest comment alone are not evidence of working inference. A `ClaudeRumiApp` optional close reference in `app.js` is also not evidence of an implemented app.
- The user's requested AI ecosystem therefore requires new implementation, not simple migration of a working model stack. Preserve any remaining private/device state and do not claim a provider, model, autonomous behavior or data access works until implemented and validated. Reconcile the new request with existing removal-protection tests explicitly before changing those tests; no tests are removed in this audit.
- `RumiCollections` marks `memories` and `settings` as database-backed and identifies `private`, `inbox`, `chat`, `chatmeta`, `outbox`, `actions`, `policy` and `policystate` as device-only files under `noBackupFilesDir`. The existing backup filtering and consent settings must be preserved; do not change the privacy boundary by copying device-only data into a cloud archive without an explicit product/privacy decision.

## Distinct cloud systems

- TGCloud serverless endpoints and `tgcloud/schema.js` own user-scoped snapshots and normalized projections for legacy web functionality. For example, `preferences.js` authenticates the user, validates data and uses revision-aware load/save plus projection; inspect every endpoint and its offline conflict path separately. Host native-shim local storage is not automatically the same account or cloud database.
- Host `.sheeshbackup` supports a local provider and Google Drive code; `SheeshBackupPlugin.kt` separately wires `SupabaseBackupProvider`. The cloud UI offers explicit sign-in and portable-password backup/restore. Supabase migration SQL declares owner-scoped metadata policies and a private object bucket. The checked-in SQL and client code do **not** establish that the current remote project has those policies deployed or that backup, authentication and restore work end to end.
- Device-only credentials and session material must never be copied into reports or synthetic fixtures. Preserve existing account access and platform keystore relationships on in-place upgrade; test signed-upgrade, logout, expired sessions, offline operation, conflict, cancellation and provider failure with isolated test accounts only when authorized. Never assume a package change can read another package's private data.

## Open work

- [ ] Trace all remaining TGCloud endpoints, schema versions, ownership, data relationships, projection failure behavior, revisions and conflict handling.
- [ ] Validate local/Drive/Supabase archive creation, privacy boundaries, media restoration and failure recovery using synthetic fixtures and isolated accounts; verify deployed configuration separately without exposing credentials.
- [ ] Define and implement requested native AI behavior as new work, with explicit consent, secure implementation, honest offline/model availability, retained device-only boundaries and meaningful tests. No placeholder model or pretend integration.
- [ ] Preserve ordinary memories and device-only collections during in-place upgrades; test explicit deletion, notification/usage permission denial, app lifecycle and backup policy before any storage transition.

Eight existing Node test files covering AI removal, cloud endpoints, revisions, schema and preferences passed **35 tests** in this audit workspace. This is legacy test evidence only; no remote service or native migration was exercised.
