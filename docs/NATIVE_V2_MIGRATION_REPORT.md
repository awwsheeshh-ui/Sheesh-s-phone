# Sheesh’s Phone 2.0 — initial audit report

## Scope and status

This is an initial, non-destructive source inventory and migration plan, **not a completed audit or native implementation**. The index covers tracked paths at main commit `aca81ab0dbca5efdbbb2d5d66a6b44ef9eb9743b`, with mechanically extracted candidate routes, plugins, Android manifest components and possible storage/backup/background/gesture sources. See [source inventory](NATIVE_V2_SOURCE_INVENTORY.md) and [parity checklist](NATIVE_V2_PARITY_CHECKLIST.md). Every candidate still needs human/functional classification; dynamic behavior, transitive dependency manifests, running device state and untracked data cannot be fully determined by static pattern matching.

No production source, Gradle configuration, database, archive, dependency, release signing or existing UI has been changed by this audit. Existing web/Capacitor behavior remains the active product. No native Compose shell, migration adapter or compatibility claim is implied.

## Key findings

1. The host uses Capacitor `BridgeActivity`, registered Kotlin plugins and a web UI, not a Compose launcher. Gradle is Groovy; the host retains `com.awwsheeshh.sheeshsphone`, min SDK 24 and target/compile SDK 34. A migration must preserve package/signing/upgrade compatibility, not replace the existing package with a different app.
2. Persistence is distributed across SQLite (`sheesh_phone.db`, version 4), app preferences, WebView storage, native preference stores, files, media and cloud services. Exact ownership, all versions, authentication scopes, secrets and backup coverage require deeper analysis and real-device fixtures. Premature WebView removal would risk loss of data and behavior.
3. Backup/restore has its own registry, migrations, modules, media handling and provider integrations. New persistent data must comply with `AGENTS.md`; existing archives and credentials need tested compatibility, not a guessed converter.
4. Independent standalone apps have their own IDs and storage. Native module sharing does not automatically share private data. The older Notes app still exists; it cannot be removed safely until Notes Pro data and access are verified.
5. Existing Shytstore content modules ship web assets, while standalone APK installations and host updates are separate mechanisms. A native rewrite needs an honest, supported update design, with verified package/signature/version behavior and no promise of arbitrary Kotlin hot-swapping.
6. Rumi/Blue/Grey overlay services, widgets, reminders, accessibility and native plugins contain substantial functionality outside the web UI. Actual Android platform restrictions, permissions and consent remain part of parity.
7. The proposed `video-master/` module is not in the baseline: the owner previously directed removal of Video Master and Video Pro. Treat a fresh video app as a separate scope decision; do not recreate the deleted implementation simply from a suggested directory name.
8. The workspace mandates its current branch name and does not permit creating or switching to `native-migration-v2`. This audit stays on the assigned branch. No automatic merge, stable release or signed APK has been performed.

## Next gates

Complete the manual audit and parity mapping before implementation, then establish prior-version upgrade/restore fixtures, signing verification, a measured performance baseline and a compatibility architecture with non-destructive rollback. Only then should the first small native module and its tests be introduced behind the still-working legacy experience. User-visible system capabilities must be bounded by Android APIs and permission policies.

## Validation performed in the audit workspace

- `npm run check`: passed on the baseline plus these documentation files.
- `npm test`: 686 passed; this exercises the existing repository tests, not a native 2.0 migration.
- `cd android && ./gradlew :app:assembleDebug :app:testDebugUnitTest`: could not start because no Java executable or `JAVA_HOME` is available locally. No Android SDK/device or adb verification was performed here.
- Performance and migration/restore comparisons: not run. The source inventory and checklist are not substitutes for device, upgrade or backup tests.

## Continued static audit

- [Data, backup and package boundaries](NATIVE_V2_DATA_COMPATIBILITY.md) traces the 17 registered backup modules, separate WebView/SQLite/IndexedDB and standalone ownership, and open compatibility/privacy test gates. Registration does not establish coverage of every store.
- [Re-Focus reference trace](NATIVE_V2_REFOCUS_TRACE.md) records the host/standalone native differences, storage and a proposed shared-module validation sequence. This is not an implementation or runtime parity result.
- Review identified a possible old SQLite upgrade ordering issue: `onUpgrade` invokes `onCreate` before adding a missing `media_items.content_hash`, while `onCreate` creates an index using that column. Reproduce with real historical schema fixtures before calling it a confirmed defect; do not alter existing user databases speculatively.
- The audit and the native implementation gates remain open. No device upgrade, archive compatibility, signing or performance test was performed in this continuation.

### Lyf Pro and Music Pro trace

[Lyf Pro and Music Pro](NATIVE_V2_LYF_MUSIC_TRACE.md) records navigation, domain logic, existing migration behavior, media and standalone data boundaries, and outstanding evidence. A targeted run of nine existing Lyf/Music Node test files passed **113 tests**; these are legacy tests, not proof of native functionality or Android device behavior. No production code changed.

### Notes and journals trace

[Notes and journals](NATIVE_V2_NOTES_JOURNAL_TRACE.md) records distinct scoped stores, attachment and conflict-copy risks, automatic-journal source dependencies, and open validation gates. A targeted run of nine existing Notes/journal Node test files passed **79 tests**; this is legacy-code evidence only. The required comprehensive source audit remains incomplete, so no native implementation or user-data migration has been introduced.

### Widget and Orbie trace

[Widget and Orbie trace](NATIVE_V2_WIDGET_ORBIE_TRACE.md) documents the current 3-row × 2-column main action panel, native widget binding/action-queue surfaces and open data/permission/device gates. Nine existing legacy Node test files passed **108 tests**. The comprehensive audit, implementation and an installable native-v2 build remain outstanding.

### Historical SQLite upgrade reproduction

`python3 scripts/audit-native-v2-sqlite-upgrade.py` reproduces the v1 media table/current-index ordering failure with synthetic data on local SQLite: `no such column: content_hash`. The synthetic original row survives the test transaction rollback. This narrows the prior source-only concern but is not an Android upgrade test, a fix, or evidence about prevalence. See [data compatibility](NATIVE_V2_DATA_COMPATIBILITY.md#historical-sqlite-v1-sql-reproduction).

### Additional application trace

[Additional apps](NATIVE_V2_ADDITIONAL_APPS_TRACE.md) covers Griply, NEETMARE, Manifest It, Gallery and Toolbox. It flags Manifest It and NEETMARE native-state backup coverage for end-to-end investigation rather than assuming module registration covers them. Nine legacy Node test files passed **57 tests**; no production behavior, native migration or device verification was introduced.

### Launcher and Shytstore trace

[Launcher and Shytstore](NATIVE_V2_LAUNCHER_STORE_TRACE.md) maps layout/folder data, old routes, intent paths and update boundaries. Eleven existing legacy Node test files passed **58 tests**. An Android CI debug build passed for the existing hybrid app on the prior revision; it is not a native-v2 build or a verified signed upgrade.

### Sampled backup KV-filter check

Added `scripts/audit-native-v2-kv-prefixes.py`, a source-derived diagnostic using synthetic keys only. Its current output identifies no literal builtin KV-prefix match for Manifest It's data key; five selected other keys match. Strict mode deliberately exits 1 while that sample is unmatched. This is a narrow static check, not proof of archive contents or a substitute for end-to-end restore tests; no app data or backup implementation was changed.

### Cloud, companion and AI trace

[Cloud and AI trace](NATIVE_V2_CLOUD_AI_TRACE.md) corrects the earlier suggestion that a working local-model stack exists in the baseline: explicit existing tests protect the previous AI-stack removal. Companion/memory code remains; the newly requested AI features require fresh implementation and review of those removal tests. Eight existing Node test files passed **35 tests**; no remote-service, AI inference, device or native migration was exercised.

### Synthetic native-bridge regression fixtures

Added `tests/native-v2-storage-audit.test.js` with two synthetic legacy-bridge cases: existing WebView data is not overwritten by synchronous hydration, and data created before plugin injection is adopted after the fake plugin appears. Both pass in the Node/JSDOM harness. They do not test a real Android WebView, SQLite, backup export or native-v2 migration. An attempted immediate-write mirroring test did not pass in JSDOM and was not retained: the harness's `Storage` property behavior must be distinguished from actual Android/WebView behavior before interpreting that result.

`npm run check` passed; the subsequent full `npm test` exceeded this workspace command's 180-second limit and had not produced a final summary at the time of writing. No complete full-suite result is claimed for this revision.

### Backup fixture continuation

Added an Android unit fixture that directly exports/imports synthetic scoped Notes Pro and Journal 2 KV records and checks unrelated target data remains unchanged. GitHub Actions Android debug build and its configured `testDebugUnitTest assembleDebug` tasks passed for commit `29fa998`; this exercises the legacy module with an in-memory gateway, not an actual archive or device. The previous full Node suite eventually completed: **688 passed, 0 failed**.

The sampled KV diagnostic also identifies a source-level Autonomous Journal issue: export matches scope-stripped real keys while import's prefix check tests the raw key. A scoped sample would be skipped by that check. This requires real backup reproduction and a non-destructive, privacy-preserving correction before relying on restore; no production behavior was changed here.

### Media fixture and expanded sampled KV trace

The synthetic full-archive test now checks restored Gallery and journal-media **file bytes**, not just file existence. The source-only KV diagnostic was expanded with launcher folders/sizes, Rumi, Re-Focus Pro, Lyf Pro, NEETMARE, Griply and Gallery Pro samples. Some have no literal builtin KV-prefix match. Other snapshot/provider paths may capture equivalent state; investigate actual archives and ownership before concluding data is missing. The new Android test change needs CI; no Android device or native migration was exercised.
