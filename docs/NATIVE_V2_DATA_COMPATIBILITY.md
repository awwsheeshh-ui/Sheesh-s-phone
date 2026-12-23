# Native v2 — data and backup compatibility audit (in progress)

Baseline: `aca81ab0dbca5efdbbb2d5d66a6b44ef9eb9743b`. This is a **source-derived map**, not a verified upgrade, restore or complete inventory. It contains no user data or credentials. Dynamic keys, individual settings, all app-specific files, every provider and standalone package still need tracing. Do not use it as authorization to move or delete data.

## Host ownership and execution paths

1. The installed host package is `com.awwsheeshh.sheeshsphone`; `MainActivity` supplies a native SQLite bridge to the WebView. An upgrade has to preserve the package, signing certificate and installed app-data sandbox. Another standalone package cannot read that sandbox merely because both use the same library.
2. `web/js/platform-bridge.js` distinguishes a genuine Telegram environment from the native/offline shim. In its local path, it hydrates WebView `localStorage` from native SQLite, migrates guest-prefixed keys into a local-user scope and batches mirrored writes. Snapshots also have local and native copies and revision/timestamp reconciliation. A migration must capture both pending WebView state and persisted native state; do not assume SQLite is the only authoritative copy on every interrupted startup.
3. `SheeshDatabaseHelper.kt` opens `sheesh_phone.db` with schema version 4. Static declarations include `kv_store`, `app_snapshots`, `security_settings`, `note_pin_settings`, `media_items`, `journal_media`, `backup_module_schemas`, `backup_records`, `preserved_unknown_modules`, and `rumi_docs` (`RumiCompanionStore.kt`). Preserve scopes, revisions, relationships, file paths and all known historical versions; `onUpgrade` must be studied and tested against actual source-version databases before Room takes ownership.
4. IndexedDB is a separate surface: the platform bridge declares `sheeshphone-media-db` with `gallery`, `music`, and `journal_media` stores; Music Pro also declares `music-pro-art` (`map` and `blobs`). Which store/asset is authoritative in each platform mode and how to extract it safely remain unverified. Test real retained media and artwork; do not treat missing derived cache as permission to discard originals.
5. `web/js/preferences.js` defines account/guest-scoped launcher, widget, bookmarks, recents and settings synchronization; it has dirty/revision/conflict behavior and a user-confirmed restore path. It deliberately does not perform Telegram cloud synchronization when running through the local native shim. A shared native preferences model must not mix account scopes or silently replace local state.
6. Telegram/TGCloud schema and endpoints are separate from the Android local database. Legacy and normalized/projection tables and revision checks are present in `tgcloud/schema.js`, `tgcloud/lib/projections.js`, and endpoints. Audit user/account ownership, offline operation and conflict behavior separately; migrating the host does not migrate cloud data automatically.

## Registered host backup module trace

`BackupBuiltinRegistrar.registerAll` registers the following 17 modules in `BackupModulesBuiltin.kt` and `GriplyBackupModule.kt`. The table records code-observed inputs, not a completeness guarantee; read the exporter/importer and registry rules for full behavior. All schema versions are 1 at this baseline; `records` declares module version 2 and the other listed built-ins declare module version 1.

| Module ID | Observed input paths / relationship | Minimum verification before migration |
| --- | --- | --- |
| `app_preferences` | `preferences` snapshot; configured launcher/widget/bookmark/recents/settings KV prefixes; optional lock settings | Preserve account scope, layout, widget linkage, conflict backup, lock behavior and old snapshots. |
| `notes` | `notes` snapshot, notes-related KV prefixes, optional note access settings | Test both legacy Notes and Notes Pro stores, attachments, independent protection and old archives before retiring either UI. |
| `todos` | `todos` snapshot and to-do KV prefix; V0→V1 migration step | Preserve list/task IDs, subtasks, completion, cross-links and revisions. |
| `goals` | `goals` snapshot and goal/task KV prefixes | Preserve nested goals, links and revisions; test link consistency with Lyf and records. |
| `journals` | `claude_journal`, `claude_journal2` snapshots, journal KV and `journal_media` files | Verify both journal variants stay distinct; round-trip drawings, metadata and media bytes. |
| `life_trackers` | `shytlyf`, `sheeshlyf`, `sheeshlyf2` snapshots plus matching KV | Preserve legacy variants, histories and links; verify no unexpected overwrite during consolidation. |
| `records` | `progress-records-v1` and older records KV prefixes | Preserve syllabus, templates, subject defaults and link metadata; validate scope and import conflicts. |
| `autonomous_journal` | real `shytphone-autojournal-v1:` KV namespace | Keep manual/automatic journals independent; confirm demo data exclusion and non-AI flow. |
| `music_library` | music KV prefixes, `media_items` of kind music and eligible attached files | Verify metadata, URI/file ownership, bytes, artwork and permissions; separately investigate IndexedDB. |
| `playlists` | `music_playlists` snapshot; declares dependency on `music_library` | Preserve ordering, identity, track references and missing-track behavior. |
| `gallery` | `media_items` of kind gallery and eligible attached files | Verify album/metadata sources, image/video bytes, scoped access and permission revocation. |
| `griply` | snapshot-backed Griply module with its own versioned import/merge logic | Verify object IDs, relationships, revisions and standalone data separately. |
| `rumi_config` | native Rumi configuration via gateway | Preserve explicit opt-ins, customizations and permissions without silently enabling services. |
| `rumi_customizations` | native profiles and appearance; depends on `rumi_config` | Preserve per-app configurations and ownership. |
| `rumi_toolkit` | toolkit settings; depends on `rumi_config`; V0→V1 migration step | Verify all slots and actions; do not assume visual panel design from storage alone. |
| `rumi_daily_reports` | report/snapshot state via gateway; depends on `rumi_config` | Preserve scheduling, report data and deduplication after process death and upgrade. |
| `rumi_memory` | backup-safe ordinary memories/settings through gateway | Preserve existing privacy boundaries; test owner scoping and merge behavior. |

Additional sequential V0→V1 steps are registered for Notes, To-do, Rumi toolkit and Griply. `BackupRegistry` orders dependencies and rejects duplicate module IDs; its coverage helper checks a supplied set of discovered stores. `BackupEngineProvider` constructs the registry and engine, while backup/restore components handle module data, local files, optional providers and preserved unknown modules. Inspect and test each actual code path before claiming automatic full coverage or compatibility.

## Important privacy and compatibility decision

`RumiCollections` explicitly separates backed-up ordinary memories/settings from **device-only** private, inbox, chat, outbox, actions and policy collections stored under `noBackupFilesDir/rumi-private/`. The requested preservation of all data and the repository's full-backup rule must be reconciled with these existing privacy boundaries. Do not silently include currently device-only data in cloud exports or weaken consent. A safe migration must preserve the existing on-device data in place and require an explicit, reviewed privacy/backup decision before any scope change. Source review alone does not establish the end-to-end behavior of existing backup providers.

## Standalone boundaries

| Package | Runtime observed in current source | Data consequence |
| --- | --- | --- |
| `com.awwsheeshh.refocus` | Capacitor `BridgeActivity`, independent Re-Focus service/plugin code | Own WebView/app preferences and permissions; not host private storage. |
| `com.awwsheeshh.syllabustracker` | Android `WebView` loading packaged assets | Own WebView data; preserve/import separately. |
| `com.awwsheeshh.neetmare` | Capacitor entry point plus native gate/service and gate WebView | Own preferences, assets and accessibility/admin state. |
| `com.awwsheeshh.musicv2` | Capacitor entry point plus `MusicLibraryPlugin` | Device media library plus standalone WebView playlist/revision keys; not the host snapshot. |
| `com.awwsheeshh.toolbox` | Capacitor entry point and `ToolboxPlugin` | Separate preferences and permissions. |
| `com.awwsheeshh.notes` | Capacitor entry point | Separate legacy Notes storage; cannot remove before a verified migration/upgrade path. |
| `com.awwsheeshh.griply` | Android `WebView` and native reminder receiver | Separate local state and reminder lifecycle. |

IDs and runtime are established from build files and activity source, not a claim that every feature works. User-granted media and document URIs can also be revoked; validate persistence and source ownership on the actual supported Android versions.

## Required evidence matrix (all open)

- [ ] Build synthetic, non-personal fixtures for every supported host/standalone version: scopes, settings, records, empty/malformed/large values, media, unknown modules and archives.
- [ ] Compare old app export → new app restore; old app → in-place new app upgrade; interruption at each migration step → restart; and rollback/retry without deleting source data.
- [ ] Verify secret/private notes and lock access with test credentials, plus intentional device-only Rumi data boundaries. Never collect real secrets in fixtures, logs or reports.
- [ ] Test concurrent background work, app kill, external file/URI revocation, low disk, failure/corruption and user cancellation; assert original data remains accessible until verified cutover.
- [ ] Run host and standalone cases separately and preserve their IDs, version monotonicity and established signing identities; record original archive provenance and supported compatibility range.

## Historical SQLite v1 SQL reproduction

Repository commit `2b446fd` defines database version 1 with a `media_items` table lacking `content_hash`. At the audit baseline, `onUpgrade` invokes `onCreate` before its conditional `ALTER TABLE`, and `onCreate` attempts the `idx_media_kind_hash` index. Run `python3 scripts/audit-native-v2-sqlite-upgrade.py` to extract the old and current table definitions and current index from the repository and execute this ordering against a synthetic in-memory SQLite database. The run produced `no such column: content_hash`; the synthetic pre-existing row remained after rollback.

This confirms the isolated SQL-ordering failure for the checked-in historical schema, **not** its prevalence in installed releases or Android runtime behavior. It does not modify production code or real data. Before migration, reproduce an actual v1 → current signed upgrade on Android using a synthetic fixture and test a non-destructive correction for all supported old schemas; preserve media records and files, PIN metadata, existing indexes and transaction recovery. Do not rely on a destructive reset. The initial commit's version code was 1, but release provenance and actual installed versions remain to be established.

## Reproducible sampled KV-filter audit

Run `python3 scripts/audit-native-v2-kv-prefixes.py` to compare selected synthetic keys against the literal `listKvEntries` filters in the current builtin module source, using the inspected gateway's default-scope matching rules. At this baseline several samples have **no literal prefix match**, including Manifest It, launcher folders/sizes and Gallery Pro favourites; Notes Pro store/media, Journal 2 local copy, launcher layout and real Autonomous Journal settings samples have matches. `--strict` exits 1 for this known unmatched sample. The script verifies its source assumptions and stops if the inspected filter declarations or gateway rules change.

This is not a scan of all keys or a restore test; it cannot establish whether another snapshot, provider or OS backup path captures the data, and a prefix match does not prove successful mirroring/export/restore. It reads source code and synthetic key strings only. Do not add this known-failing strict mode as a required CI gate until the coverage gap has been investigated and addressed with versioned registration and real backup tests.

### Autonomous Journal scoped restore filter

A narrower source check identifies a potential loss-of-restored-state path requiring an actual archive/device test: the Android gateway's exporter matches the scoped key `shytphone:user:1:shytphone-autojournal-v1:settings` after stripping the local scope, but `restoreKvMap` applies the allowed prefix to the **raw** key. That scoped key therefore does not pass the Autonomous Journal importer's `shytphone-autojournal-v1:` filter as currently written. The synthetic diagnostic above reports the mismatch; it does not invoke Kotlin or prove which keys an actual archive contains. Preserve current data and verify scoped real keys, demo exclusion, old archives and repeat restore before changing this behavior.

## Bridge snapshot registration cross-check

`node --test tests/native-v2-snapshot-coverage.test.js` compares the snapshot names used by the current web platform bridge against the registrar's feature-to-module map and the module IDs resolved from actual builtin registrations. It covers literal snapshot calls and the two current grouped endpoint branches (Lyf and Journal); the test fails for a synthetic missing mapping or unregistered module. The current eleven names resolve to registered IDs. This is stronger than checking the registrar's declared list against itself, but it remains a **source-shape diagnostic**: a mapping does not prove the module exports or restores the snapshot, nor does this discover snapshots written by other native or dynamic paths. Changes to the bridge's grouped branch shape require reviewing the discovery logic. The gateway interface comment mentions 18 builtins while the current registrar lists 17; the registrations, not that stale comment, are the source used by this check.

Outstanding: trace every snapshot writer (including native/direct database callers), verify each module's actual export/import scope and conflict handling, and run archive round trips and signed upgrades with representative old data on Android. Continue the broader KV, media, standalone and private-store audit independently; this check does not establish their coverage.
