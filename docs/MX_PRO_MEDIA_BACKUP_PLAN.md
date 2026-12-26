# MX Pro media backup: release blocker

MX Pro currently stores media records and Blob bytes in the WebView IndexedDB database `shytphone-mxpro-{account|guest}`. Its native backup module exports only the scoped settings key. A successful metadata-only backup therefore does **not** mean that MX Pro media can be recovered. This includes items in Privacy and the Recycle Bin. Do not publish MX Pro until media backup and restore have been implemented and verified.

## Requirements for an implementation

- Make all MX Pro-owned bytes and record metadata available to the native backup engine, including for scheduled backups when no MX Pro screen is open. A JavaScript-only pre-backup hook is insufficient for scheduled native backups. Preserve account isolation and include private and deleted records.
- Migrate existing IndexedDB records without deleting their source until the native copy has been durably written and verified. Interrupted migrations, insufficient storage, and restart must leave the original playable and retryable. Handle concurrent edits and deletion without resurrecting records or silently discarding changes. Do not assume all installations start with an empty database.
- Export attachments and their record metadata with stable, validated paths. Incremental fingerprints must change when record metadata or bytes change; a full backup must include bytes when media is requested. An absent, unreadable or changed source must produce an explicit failure rather than an apparently successful incomplete backup. Honor existing media-inclusion options explicitly.
- Restore into staging first, verify every attachment and its expected identity before making it visible, and coordinate native files and database changes with the backup engine's restore and rollback behavior. Preserve existing data on errors. Never trust archive paths or IDs as filesystem paths. Define collision, old-backup, account-scope and metadata-only restore behavior before shipping.
- Avoid loading whole videos or all attachments into memory. The present `BackupSerializer` uses `readBytes()` and accumulates attachment bytes, including in the encrypted path. Both writing and reading need bounded-memory handling while retaining archive compatibility, authenticated encryption, checksums and existing error behavior; do not replace established cryptography with custom constructions.
- Make restored media available to the player after restart and after restore without requiring network access. Preserve the browser fallback, playback, sharing, edit, trash, permanent deletion and MediaSession behavior. Ensure failures are visible and do not erase the only copy.

## Release verification

1. Automated Android round trips must compare actual media bytes and metadata for normal, private and trashed items, multiple accounts, incremental changes, encrypted and unencrypted archives, and restores to a fresh installation.
2. Exercise interrupted migration, quota/full-disk errors, missing/corrupt attachments, malicious paths, cancellation and restore rollback. Include older archives and confirm other modules and data are unaffected.
3. Exercise large files with bounded memory, including multiple attachments. Check background scheduled backups independently of the WebView UI.
4. Regenerate the MX Pro Shytstore package and embedded bundle, run the complete Node suite and repository checks, and require all Android build/test CI checks to pass. The release gate in `tests/mx-pro-backup-coverage.test.js` is necessary but not sufficient: it only checks for source markers, not functional correctness.
5. Obtain device testing for playback, backup and restore before declaring the release validated. Do not bypass required checks or publish an incomplete stable release.
