# Backup Module Development Guide & Future Feature Rule

## Mandatory Future Feature Backup Rule
Every new feature or app added to **Sheesh's Phone** that stores persistent user data (in SQLite `app_snapshots`, SQLite `kv_store`, dedicated SQLite tables, files, or `SharedPreferences`) **MUST** before merging:

1. **Create or update a `BackupModule`** in `android/app/src/main/java/com/awwsheeshh/sheeshsphone/backup/`.
2. **Register it** in `BackupBuiltinRegistrar.registerAll(...)` (and map any `app_snapshots` feature name in `BackupBuiltinRegistrar.COVERED_SNAPSHOT_FEATURES`).
3. **Define `schemaVersion`** and non-destructive migration steps (`BackupSchemaMigrationStep`) for future upgrades.
4. **Implement payload validation & deterministic fingerprinting** (`validatePayload`, `computeFingerprint`) and safe default initialization (`initializeDefaultState`).
5. **Preserve record IDs & idempotency** on restore so repeated restores never duplicate records.
6. **Add automated unit tests** verifying export, restore, migration, corruption handling, and incremental change detection.
7. **Update documentation** in `docs/BACKUP_ARCHITECTURE.md` and `docs/BACKUP_MIGRATIONS.md`.

Both `SheeshBackupEngineUnitTest.kt` (`./gradlew testDebugUnitTest`) and `tests/offline-standalone.test.js` (`npm test`) automatically verify that all `app_snapshots` features remain covered by registered `BackupModule`s.

## Checklist for Adding a New Module
- [ ] Pick a stable, lowercase `moduleId` (e.g. `"habit_streaks"`).
- [ ] Set `moduleVersion = 1`, `schemaVersion = 1`, `priority`, `dependencies`, and `required`.
- [ ] Add `exportData`, `validatePayload`, `migratePayload`, `importData`, `initializeDefaultState`, and `computeFingerprint`.
- [ ] Register the module in `BackupBuiltinRegistrar.registerAll`.
- [ ] If using `app_snapshots`, add the feature key to `BackupBuiltinRegistrar.COVERED_SNAPSHOT_FEATURES`.
- [ ] Add unit test cases in `SheeshBackupEngineUnitTest.kt`.

## Example Module Skeleton
```kotlin
class HabitsBackupModule(
    private val gateway: BackupDataGateway
) : BackupModule {
    override val moduleId = "habits"
    override val displayName = "Daily Habits"
    override val moduleVersion = 1
    override val schemaVersion = 1
    override val priority = 42
    override val required = false

    override fun exportData(context: BackupExportContext): BackupModulePayload {
        val snap = gateway.getSnapshot(context.scope, "habits")
        val json = JSONObject().put("data", snap?.data ?: "[]").toString()
        return BackupModulePayload(moduleId, moduleVersion, schemaVersion, json, recordCount = 1)
    }

    override fun validatePayload(
        payload: BackupModulePayload,
        manifestEntry: BackupModuleManifestEntry
    ): BackupValidationResult {
        return runCatching {
            JSONObject(payload.dataJson)
            BackupValidationResult(true)
        }.getOrElse { BackupValidationResult(false, errors = listOf("Invalid habits JSON")) }
    }

    override fun migratePayload(
        payload: BackupModulePayload,
        fromSchemaVersion: Int,
        toSchemaVersion: Int
    ): BackupMigrationResult = BackupMigrationResult(true, payload.copy(schemaVersion = toSchemaVersion), fromSchemaVersion, toSchemaVersion)

    override fun importData(context: BackupImportContext, payload: BackupModulePayload): BackupModuleImportResult {
        val obj = JSONObject(payload.dataJson)
        gateway.putSnapshot(context.scope, "habits", obj.optString("data", "[]"), 1)
        return BackupModuleImportResult(moduleId, success = true, restoredCount = 1)
    }

    override fun computeFingerprint(context: BackupExportContext): String =
        BackupEncryptionManager.sha256Hex(exportData(context).dataJson)
}
```
