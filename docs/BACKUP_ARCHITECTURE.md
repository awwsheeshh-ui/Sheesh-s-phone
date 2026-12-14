# Sheesh Backup Engine — Architecture

Sheesh Backup Engine is the permanent, modular, offline-first backup and restore subsystem for **Sheesh's Phone** (`com.awwsheeshh.sheeshsphone`, Capacitor 6 + Kotlin Android).

## Supabase Cloud Project Configuration
- Project URL: `https://brodixnlinnprfhfqjys.supabase.co`.
- Client key: Supabase publishable key, stored in `SupabaseBackupConfig.kt`; it is public client configuration, not a secret.
- Private bucket: `sheesh-cloud-backups`; metadata table: `public.sheesh_cloud_backups`.
- Cloud authorization must always use a signed-in Supabase Auth user and owner-scoped RLS. Never embed a service-role key in the app.
- Supabase email/password authentication is optional and should only be prompted when the user starts a cloud backup or restore action; it must not gate app launch.

## Goals & Guarantees
- **100% Offline-First:** Local backups, encrypted archives, restoration, inspection, and SAF import/export work completely offline with zero network dependency.
- **Complete workspace coverage:** A full backup MUST include every user-created or user-configured persistent datum owned by every installed Sheesh's Phone app/feature, including private/secret stores, app-private files, media binaries, databases, preferences, progress, links, relationships, caches that contain user state, companion state, and future app data. No privacy-category exclusions, no `selectedModules` filtering in the Cloud Backup full-snapshot flow, and no silent omission. OS credentials/tokens that cannot safely migrate must be re-authenticated on the destination device; their non-secret configuration and account association must still be included. Regenerable installation artifacts may be rebuilt only when they are byte-for-byte reproducible and not user data; this must be explicitly identified in the restore report.
- **Versioned & Forward/Backward Safe:** Deterministic `.sheeshbackup` ZIP archives carry `backup_format`, `app_id`, `app_version`, module `schema_version`s, SHA-256 checksums, and encryption metadata.
- **Atomic & Non-Destructive Restore:** 11-step restore workflow validates checksums, decrypts/authenticates AES-256-GCM payloads, creates an automatic local pre-restore safety snapshot, runs sequential migrations, restores inside SQLite transactions, and rolls back automatically on failure.
- **Incremental Chain Support:** Per-module SHA-256 fingerprints detect unchanged state, skip redundant automatic backups, store delta-only archives linked via `base_backup_id` and `parent_backup_id`, enforce deletion guards against orphaned dependents, and cap chain depth (`MAX_INCREMENTAL_CHAIN_DEPTH = 7`) before creating a fresh full snapshot.

## Package Layout (`android/app/src/main/java/com/awwsheeshh/sheeshsphone/backup/`)
- `BackupModels.kt` — Format constants, descriptors, options, results, chain state, and metadata store contract.
- `BackupModule.kt` — `BackupModule` contract (`moduleId`, `moduleVersion`, `schemaVersion`, `dependencies`, `priority`, `required`, `exportData`, `validatePayload`, `migratePayload`, `importData`, `initializeDefaultState`, `computeFingerprint`).
- `BackupRegistry.kt` — Thread-safe module registry with dependency topological sort + priority ordering and unregistered-store audit detection.
- `BackupManifest.kt` — Deterministic JSON serialization/deserialization for `manifest.json`.
- `BackupEncryptionManager.kt` — AES-256-GCM encryption (`AES/GCM/NoPadding`, 12-byte random IV, 128-bit auth tag, AAD binding) supporting password-based PBKDF2WithHmacSHA256 (150,000 iterations) and Android Keystore device keys.
- `BackupSerializer.kt` — Atomic `.sheeshbackup` ZIP writer/reader with `checksums.sha256`, ZIP-slip path validation, and fast manifest-only inspection.
- `BackupValidator.kt` — Format version checks (`MIN_SUPPORTED_FORMAT_VERSION..MAX_SUPPORTED_FORMAT_VERSION`), app ID verification, SHA-256 verification, and module payload validation.
- `BackupMigrationManager.kt` — Sequential per-module schema upgrade pipeline (`vN -> vN+1 -> ... -> target`).
- `BackupRestoreManager.kt` — 11-step atomic restore pipeline, incremental chain resolution, selective module restore, unknown module preservation (`preserved_unknown_modules`), and pre-restore safety snapshot rollback.
- `BackupStorageProvider.kt` — Provider contract (`listBackups`, `saveBackup`, `resolveBackupFile`, `deleteBackup`, `getDependentBackupIds`).
- `LocalBackupProvider.kt` — App-private `filesDir/backups` storage + Android SAF stream import/export.
- `GoogleDriveBackupProvider.kt` — Optional Google Drive REST v3 provider restricted strictly to hidden `appDataFolder` (`https://www.googleapis.com/auth/drive.appdata`).
- `BackupModulesBuiltin.kt` — Built-in modules plus the complete-store discovery/coverage audit. Cloud full snapshots must fail closed when any registered app data source, private store, attachment root, or media collection is not covered.
- `AndroidBackupGateway.kt` — Production adapters over `SheeshDatabaseHelper`, `RumiPreferences`, `RumiToolkitPreferences`, and `AndroidDriveAuthClient`.
- `BackupScheduler.kt` — WorkManager `SheeshAutoBackupWorker` supporting `MANUAL`, `DAILY`, and `WEEKLY` schedules with Wi-Fi / charging / battery constraints.
- `SheeshBackupPlugin.kt` — Capacitor 6 plugin bridge (`window.SheeshPlatform.backup`).

## Built-In Registered Modules (18)
| Module ID | Priority | Covers |
|---|---:|---|
| `app_preferences` | 10 | `preferences` snapshot, launcher layout, Widget Gallery instances/designs/favourites/recents (`shytphone-widget-gallery-*`), bookmarks, theme UI, notification shade, local profile, Omnitrix PBKDF2 security record |
| `notes` | 20 | `notes` snapshot, legacy KV keys, Secret Notes PBKDF2 PIN record |
| `todos` | 25 | `todos` snapshot |
| `goals` | 30 | `goals` snapshot, `shytphone-goals-v1`, `shytphone-goal-tasks-v1` |
| `griply` | 32 | `griply` snapshot: schema-versioned tasks, habits, goals, projects, life areas, events, notes, tags and settings |
| `journals` | 35 | `claude_journal` and `claude_journal2` (Journal 2) snapshots, `journal_media` rows + binary files |
| `life_trackers` | 40 | `shytlyf`, `sheeshlyf`, `sheeshlyf2` snapshots + Lyf Pro preferences (`sheesh-lyf-pro-v1`) and related Lyf KV keys |
| `records` | 45 | `progress-records-v1` Syllabus Tracker (syllabus, templates, subject defaults, Goal/To-do links) + legacy `shytphone-records-v1` custom trackers |
| `music_library` | 50 | `media_items(kind="music")`, playback prefs + audio files |
| `playlists` | 55 | `music_playlists` snapshot (depends on `music_library`) |
| `gallery` | 60 | `media_items(kind="gallery")` + photo files |
| `rumi_config` | 70 | Rumi overlay & Context 2.0 settings + companion brain state |
| `rumi_customizations` | 75 | Rumi Home identity, user nickname, personality traits, wardrobe, saved outfits, per-app profiles, size, opacity, position, mood (depends on `rumi_config`) |
| `rumi_toolkit` | 80 | Rumi Radial Toolkit 6-slot configuration & open gesture (depends on `rumi_config`) |
| `rumi_daily_reports` | 85 | Rumi Daily check-in snapshots & pending reports (per account) |
| `rumi_ai_diagnostics` | 90 | Rumi local-AI diagnostics and model/runtime assets, including local model binaries and their metadata; imported diagnostics remain marked as restored and cannot attest to a device-specific acceptance run. |
| `rumi2_state` | 92 | All Rumi 2.0 companion state from `rumi2.db`, including private memories, every session and message, alarms, activity/undo log, nudge history, settings and companion-owned persisted files; app-private `rumi2-models/` and `rumi-ai/` model/runtime trees (including model cache files) are exported as checksummed encrypted attachments and restored to app-private storage. |
| `rumi_memory` | 95 | All Rumi memories, private/sensitive memories, review inbox, chat, outbox, nudge state, consent switches and device-only persisted state. |

## Archive Layout (`.sheeshbackup`)
```text
archive.sheeshbackup (ZIP)
├── manifest.json
├── checksums.sha256
├── modules/
│   ├── notes.json (or notes.enc when encrypted)
│   └── ...
└── files/
    ├── gallery/... (or .enc)
    ├── journal/... (or .enc)
    └── music/... (or .enc)
```

## Complete-data and future-feature contract

Cloud Backup is a full workspace snapshot, not a curated export. It must include every persistent app-owned data source, including private/secret stores and all media/attachment bytes. The previous Rumi-private exclusions and local-AI model omission are retired: Rumi 2.0 private memories, every session/message, alarms, activity/undo history, nudge history and settings are exported/restored; Rumi 1.0 private/sensitive memories and settings are no longer filtered; and the actual model-store roots `filesDir/rumi2-models/` and `filesDir/rumi-ai/` (including nested cache files) are captured as archive attachments. The Android platform backup-rule XMLs keep excluding these paths from OS-level Auto Backup and device transfer (those channels are not encrypted with the user's portable password), so companion-private data leaves the device only inside a Sheesh archive the user created. The encrypted archive must be portable across devices; Android Keystore-only encryption is not acceptable for a cloud backup. Secret content and private companion state are encrypted before upload. Authentication tokens and hardware-bound secrets are never copied as plaintext; restore must re-authenticate/re-provision them while retaining all restorable configuration and clearly reporting the action.

Future apps are automatically included by a mandatory app-data registration contract: each feature declares its persistent stores, attachment roots and export/import adapter in the central registry. The build/CI coverage audit must fail if a persistent store is discovered without an adapter. Cloud full backup must fail closed and list missing stores rather than report success with omissions. New app modules must be picked up by registry discovery without a manual cloud-provider allowlist. Unknown future module payloads must be preserved losslessly when restoring on older app versions.

Selective restore may remain available as a user-selected restore operation, but it must never change the completeness of a created full cloud archive. Media is stored as content-addressed encrypted archive entries; metadata-only Gallery/Music backup is not sufficient.

## Rumi mascot selection

The `rumi_customizations` payload carries an additive optional `active_mascot` (`rumi` | `blue`) key. Missing or unknown values keep/fall back to Rumi, so schema version 1 is unchanged. See `docs/BLUE_MASCOT.md`.
