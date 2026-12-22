# Sheesh’s Phone 2.0 — migration and parity checklist

**Status: audit in progress. No native migration, data conversion or release is implemented by this checklist.** All boxes remain open until implementation, functional tests and parity evidence exist. Source discovery is not feature verification. Baseline: `aca81ab0dbca5efdbbb2d5d66a6b44ef9eb9743b` on main; the complete mechanically generated source index and its limitations are in [NATIVE_V2_SOURCE_INVENTORY.md](NATIVE_V2_SOURCE_INVENTORY.md).

## Audit gate (must precede implementation)

- [ ] Classify every candidate route, nested screen and entry point from the inventory against the current source, including dynamic module routes, Android intents, widgets, notification actions, deep links, recents, migration aliases and accessibility routes.
- [ ] Walk every application flow and screen, including settings, errors, import/export, navigation, offline behavior, layout, animations, gestures and background states. Record implemented behavior versus aspirational requirements; do not treat a filename, control or test name as proof it works.
- [ ] Trace all private and external stores to their exact source, schema/version, lifecycle, owner, backup registration and restore path; inventory attachments, OS-granted URIs, secrets, WebView storage, caches with user state, standalone-app data and cloud-side data. Validate against real prior-version fixtures; do not collect personal data in the repository.
- [ ] Inspect every declared and dynamically registered plugin method, native service/receiver/worker/provider, permission, JavaScript module, feature module, catalog entry, automation and test in the source index. Identify dead code only with evidence; do not remove it during audit.
- [ ] Document every existing animation, gesture, widget design and size, setting default, navigation edge and supported device/API restriction; add reproducible screenshots or video from real builds where feasible.
- [ ] Establish documented approval for planned features not present in the baseline. Video Master and Video Pro were removed at the owner's explicit request in PR #156; `video-master/` in the suggested layout is not evidence of a current app and is not authorization to restore the deleted apps.

## Baseline findings to preserve and investigate

- **Application identity/build:** `android/app/build.gradle` uses `com.awwsheeshh.sheeshsphone`, min SDK 24, compile/target SDK 34 and JDK 17. Release signing refuses missing configured credentials. `MainActivity` is a Capacitor `BridgeActivity`; web `web/index.html` and its JS/CSS power the internal UI. Current Gradle files are Groovy. Do not change app ID, signing identity or existing version/upgrade constraints.
- **Native bridge and platform:** `MainActivity.kt` registers storage, media, toolbox, device, Rumi, Re-Focus, Rumi Daily/Companion, updater, Shytstore, NEETMARE, backup and widget plugins. See the inventory for all annotations, methods and native components. Document actual calls and failures before replacing them.
- **Launcher and routes:** `web/js/app.js`, `launcher.js`, `launcher-edit.js`, `notification-shade.js`, `web/index.html`, `web/omnitrix-lockscreen.html`, `web/rumi-overlay.html`, native dispatch methods and widget routes. Existing routes include Gallery/Gallery Pro, Griply, Music Pro, Notes/Notes Pro, Journal/Journal2, Lyf Pro, standalone To-do, Shyt Lyf, Widget Gallery, Calculator, Clock, Settings, Rumi Home/Daily, Goals, Manifest It, Re-Focus/Re-Focus Pro, Records/Syllabus Tracker, NEETMARE, Browser, Toolbox, About and Shytstore. Alias paths for retired or renamed apps must be mapped and tested rather than discarded.
- **Orbies:** existing Rumi, Blue and Grey have Kotlin overlay, view, physics, expression, wardrobe, context, accessibility, screen capture consent, reminder and nudge sources alongside web UI. Reconcile actual action-panel behavior with the requested 3×2 layout and user consent; do not reintroduce a radial UI simply because legacy classes exist.
- **Persistence:** `SheeshDatabaseHelper` opens `sheesh_phone.db` at version 4. Existing code uses SQLite tables, app snapshots and key-value entries, `SharedPreferences`, WebView/local storage, files/attachments, platform media and cloud endpoints. The backup engine has registered modules including notes, todos, goals, journals, trackers, records, autonomous journal, music, playlists, gallery, Rumi data and Griply; compare the actual registrar, auto-discovery and module schemas to all real stores. Do not assume backup coverage or data migration is complete.
- **Secret/private data:** preserve user access and encrypted data through tested migration and restore paths; do not change credentials or expose them in logs. Validate old archives and signing against real fixtures/devices before changing the legacy path.
- **Distribution:** Shytstore has cataloged standalone packages and internal JS/CSS module delivery. Registry modules include Goals, Manifest It, Lyf Pro, Griply and Notes Pro. Native Kotlin cannot be replaced arbitrarily inside an installed APK; distinguish host upgrades, supported content modules and separately signed/installable APK updates. Preserve current verified-update trust behavior and history.
- **Existing standalone projects:** Re-Focus, Syllabus Tracker, NEETMARE, Music Pro, Toolbox, legacy Notes and Griply each have an Android module. Inspect their build/signing, data and integration separately; standalone and host do not automatically share private app data.
- **Cloud:** `tgcloud/endpoints/`, `tgcloud/schema.js`, `supabase/migrations/` and native backup providers are active integration surfaces, not disposable web assets. Inventory authentication, ownership, compatibility, conflict handling and offline retry behavior without exporting credentials.
- **AI:** companion, memory and nudge sources remain, but `tests/ai-removal.test.js` explicitly checks that the AI chat, provider, local-model and associated Gradle/plugin surfaces were removed from this baseline. Residual version constants/comments are not an implementation. The requested AI capabilities are new work that must be reconciled with that removal, existing private data and permissions; do not claim they already function.

## Phase 1 — foundation, identity and safety

- [ ] Complete the audit gate and feature-by-feature traceability with reproducible evidence. Preserve the legacy implementation as the default until replacements pass parity gates.
- [ ] Agree migration boundaries and module owners; define Kotlin/Compose, Material 3 custom design system, MVVM/Clean Architecture, Hilt, StateFlow/coroutines, Navigation, DataStore, Room/SQLite, WorkManager, Media3, Glance, Canvas and Gradle Kotlin DSL version compatibility and incremental adoption.
- [ ] Create independently testable modules without replacing the host launcher or moving its data prematurely. Specify versioning, module APIs, lazy loading, failure isolation, state restoration and dependency boundaries.
- [ ] Design non-destructive, resumable, versioned migration from every actual store; preserve app ID, signer, secret access, version ordering, scope/ownership, media permissions and relationships. Ensure retries are idempotent, transactional and recoverable; never call destructive fallback.
- [ ] Demonstrate previous-version upgrade, process interruption, rollback/retry and `.sheeshbackup` import/export with representative old fixtures, validation, unknown modules, private attachments, settings and cloud/offline behavior; register any new persistent state in the backup registry per `AGENTS.md`.
- [ ] Implement adaptive design tokens/components, focus/accessibility/large text, light/dark, haptics and reduced motion; add screenshot and interaction tests. Prove animations are interruptible and navigation remains responsive.
- [ ] Establish reproducible old-version startup, frame time/jank, scrolling, memory, battery and media baselines on recorded hardware/API/refresh rates, then compare equivalent native builds using Baseline Profiles, Macrobenchmark and Android profilers. No invented 60/90/120 Hz or performance claims.

## Phase 2 — launcher and platform

- [ ] Native home pages, drawer, drag/reorder, icon customization, folders, shortcuts, search, wallpapers, recents, notification shade, gestures, long-press menus, settings, Omnitrix and supported default-home integration; retain old shortcut IDs, data and real Android restrictions.
- [ ] Navigation/back behavior, permission denial/revocation, external intents, process recreation, saved state, rotation, IME/insets, cutouts and edge-to-edge across supported sizes and Android versions.

## Phase 3 — ecosystem

- [ ] Orbies: Rumi/Blue/Grey wardrobes, drag/throw physics, collisions, pat/expression, context and fallback behavior; screenshot/to-do/hide/pat/note/quick-action rectangular panel; explicit permissions, overlay lifecycle, notification, capture and battery/background policies.
- [ ] Widget Gallery: in-phone and real Android widgets (to-do, habits, goals, syllabus, countdown, analog/digital clocks, quotes, time progress), variants, configuration, preview/render parity, linkages, sizing, accessibility and update restrictions; preserve widget IDs/configurations.
- [ ] Shytstore: native catalog/update history/logo/version/progress/install status, release pages, app/content/host update distinction, authenticated/verified update flow and standalone APK installation. Preserve old update and rollback behavior without pretending arbitrary installed native code can be replaced.
- [ ] Backups and restore: full registered/auto-discovered user-owned data and files, schema migrations, scheduling, local/offline archives, optional encrypted/cloud workflows, unknown modules, error recovery, version compatibility and user-controlled access. Add new store coverage tests.

## Phase 4 — applications

For **each** item: complete a screen-by-screen and state-by-state source audit, native UI/domain/data/settings/navigation/resources, migration and rollback, accessibility, offline/network errors, process/rotation and automated/device tests. Preserve existing behavior rather than merely creating a launcher tile.

- [ ] Lyf Pro and related Goals, to-dos, habits, insights, plans, achievements, subgoals, roadmaps, syllabus and tracker links; preserve all relationships and progress. Verify completed/incomplete/unmarked colors, configurable left/right swipes and genuinely visual weekly/monthly analytics.
- [ ] Notes Pro and existing legacy Notes: import, rich text, images, search, pin/archive, secret-note heading gesture, optional Omnitrix protection, credentials and all data. Retire legacy Notes only after validated migration and restore; standalone legacy Notes needs separate upgrade strategy.
- [ ] Manual and automatic journal variants: editable entries, data feeds, non-AI operation, graphs/tables/doodles and weekly/monthly views; preserve separation, IDs and media.
- [ ] Music Pro: Media3 playback, background/lock screen/session, notification, audio focus, imported/external tracks, playlists/albums/queue/history, artwork, speed/timer, delete/multi-select and supported equalizer; preserve selectable cassette, gramophone, wave and standard visuals and data.
- [ ] Syllabus Tracker/Records, Re-Focus and Re-Focus Pro: focus sessions/breaks/targets, app blocking and system permissions, linked data and existing Supabase authentication/groups/statistics/chat where implemented.
- [ ] NEETMARE, Gallery/Gallery Pro, Griply, Toolbox, Manifest It, Calculator, Clock, Browser, Rumi Home/Daily, Settings, About, legacy standalone To-do/Shyt Lyf and other discovered routes/services. Actual web content may use a dedicated browser WebView; internal app UI must not.
- [ ] Existing and planned AI ecosystem: local model compatibility and management, multiple credentials/model choices, memory, optional nudges, explicit integration permissions, fallback/offline behavior and secure storage. Do not conflate planned features with existing working ones.

## Phase 5 — standalone and release

- [ ] Re-Focus shared native UI/domain/data module in host and standalone, then other standalone packages; preserve each app ID, release signer, user data and distribution/update model. Prove that private data is not assumed to transfer across app IDs.
- [ ] Test clean install and signed upgrade with the established host identity and signer, supported Android versions, screen sizes, refresh rates, lifecycle, low memory, OS restrictions, workers, playback and real widgets; record limitations and evidence.
- [ ] Produce verified signed release APK and debug artifacts only after feature/data parity, signing and performance criteria pass; update CI, benchmark report, migration instructions, release notes and rollback/recovery instructions. Never publish incomplete migration as stable.
- [ ] Only after validated parity and data/backup recovery: remove obsolete web/Capacitor assets and infrastructure, unused legacy features and dependencies. Verify dedicated Browser still handles actual web content and the rest of internal UI no longer requires a WebView.
