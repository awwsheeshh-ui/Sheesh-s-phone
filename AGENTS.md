# Repository guidance

- `web/` is the Mini App; `tgcloud/` contains serverless modules and the database schema.
- TGCloud modules run in the platform isolate, not Node.js. Use platform SDK imports and relative project imports rather than Node built-ins or npm runtime dependencies.
- Preserve existing database tables and user data; review migration safety before deployment.
- **Mandatory Future Feature Backup Rule:** Every new feature or persistent data store added to Sheesh's Phone MUST be automatically discovered by the central backup registry or register a `BackupModule` in `BackupBuiltinRegistrar` (`android/app/src/main/java/com/awwsheeshh/sheeshsphone/backup/BackupModulesBuiltin.kt`), implement schema versioning/migration/validation, include every private store and attachment/media root, add coverage tests, and update `docs/BACKUP_*.md`. CI MUST fail on any uncovered persistent store. Cloud full backups may not silently exclude any app-owned persistent data. See `docs/BACKUP_MODULE_DEVELOPMENT.md`.
- Run `npm run check` and `npm test` after changing JavaScript.
- `tgcloud/lib/sanitize.js` is an isolate-compatible generated bundle. Edit `scripts/sanitizer-source.mjs`, run `npm run build:sanitizer`, and retain the bundled dependency licenses in `docs/vendor-licenses.md`.
