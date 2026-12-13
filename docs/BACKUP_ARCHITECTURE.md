# Sheesh Backup Engine — Architecture

Sheesh Backup Engine is the permanent, modular, offline-first backup and restore subsystem for **Sheesh's Phone** (`com.awwsheeshh.sheeshsphone`, Capacitor 6 + Kotlin Android).

## Goals & Guarantees
- **100% Offline-First:** Local backups, encrypted archives, restoration, inspection, and SAF import/export work completely offline with zero network dependency.
- **Modular & Extensible:** Every persistent feature registers a `BackupModule` in `BackupRegistry` without rewriting core engine code.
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
- `BackupModulesBuiltin.kt` — All 18 registered built-in modules covering every persistent Sheesh's Phone feature.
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
| `rumi_ai_diagnostics` | 90 | Rumi local-AI acceptance report & diagnostics — phase results, SoC/backend, latency, memory, battery. The 2.59 GB model file is never backed up; `passed` is recomputed from the phases on save and import, and imported reports are flagged `restoredFromBackup` so they cannot verify a device that never ran the gate. See `docs/RUMI_LOCAL_AI.md` |
| `rumi2_state` | 92 | Rumi 2.0 companion state from `rumi2.db` (memory, alarms and sessions); excludes private memories and large model binaries |
| `rumi_memory` | 95 | Ordinary Rumi memories and consent switches; private/sensitive memories and device-only state are excluded |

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

## Module `rumi_memory` (schema 1)
Ordinary Rumi memories and consent switches only. Private/sensitive memories, review inbox, chat, outbox,
nudge state and "don't suggest" rules are device-only (`noBackupFilesDir/rumi-private/`) and never exported.
Import merges by id (newer `updatedAt`), drops private/sensitive items, never enables implicit learning.
See `docs/RUMI_MEMORY.md`.


## Rumi mascot selection

The `rumi_customizations` payload carries an additive optional `active_mascot` (`rumi` | `blue`) key. Missing or unknown values keep/fall back to Rumi, so schema version 1 is unchanged. See `docs/BLUE_MASCOT.md`.
