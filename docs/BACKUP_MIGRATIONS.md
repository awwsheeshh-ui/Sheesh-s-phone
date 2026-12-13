# Backup Format Versioning & Schema Migrations

## Two Independent Version Numbers
1. **`backup_format`** (Archive container version, currently `1`, supported `1..1`):
   - Governs the ZIP container layout, `manifest.json` structure, checksums, and encryption envelope.
   - Archives with `backup_format > MAX_SUPPORTED_FORMAT_VERSION` are rejected safely with a clear prompt to update the app before any data is touched.
2. **Per-module `schema_version`** (Currently `1` for all 18 registered built-in modules, including `griply`, `rumi2_state`, and `rumi_memory`):
   - Governs the JSON structure inside `modules/<moduleId>.json`.
   - Upgraded sequentially step-by-step (`v0 -> v1 -> v2 -> v3`) by `BackupMigrationManager`.

## Compatibility Rules
- **Older backup -> Newer app (e.g. V1 -> V2 -> V3):**
  - Each existing module runs sequential `BackupSchemaMigrationStep`s (`fromSchema -> fromSchema + 1`) up to the module's current `schemaVersion`.
  - Newly added modules that did not exist in the older backup are safely initialized via `BackupModule.initializeDefaultState(...)`.
  - Existing SQLite databases are **never** reset or dropped on schema upgrades.
- **Newer backup -> Older app (Unknown modules):**
  - Modules whose `moduleId` is not registered in the current `BackupRegistry` are **never silently discarded**.
  - Their raw JSON payloads are preserved in SQLite `preserved_unknown_modules` and re-included in future full backups.
- **Idempotency & Record Integrity:**
  - Media rows deduplicate by `content_hash` / stable `id` (`upsertMediaRecordFromBackup`).
  - Snapshots and KV keys upsert atomically inside `SheeshDatabaseHelper.runInTransaction`.
  - Repeated restores of the same backup do not create duplicate records.

## Griply (`griply`, schema 1)
- Griply snapshots use a JSON envelope with `schemaVersion: 1` and a `data` object containing the eight record arrays (`tasks`, `habits`, `goals`, `projects`, `lifeAreas`, `events`, `notes`, `tags`) and a `settings` object.
- V0 backups are migrated by wrapping existing top-level collections (or an existing `data` object) in the V1 envelope. Missing known collections receive empty defaults; unknown fields and record IDs are retained.
- Migration transforms only the staged backup payload. It does not rewrite or reset the existing `app_snapshots` row. Import validates the complete schema before writing, and missing-module initialization only creates defaults when no Griply snapshot already exists.

## Adding a Schema Migration Step
1. Increment `schemaVersion` on the target `BackupModule` (e.g. `1 -> 2`).
2. Implement `BackupSchemaMigrationStep` with `fromSchemaVersion = 1`, `toSchemaVersion = 2`.
3. Register the step in `BackupBuiltinRegistrar.registerAll(...)` via `migrationManager.registerStep(...)`.
4. Add a unit test in `SheeshBackupEngineUnitTest.kt` verifying old v1 data migrates cleanly to v2 without losing fields.
