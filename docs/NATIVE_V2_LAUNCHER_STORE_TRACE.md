# Native v2 — launcher and Shytstore trace (partial)

Baseline `aca81ab0dbca5efdbbb2d5d66a6b44ef9eb9743b`. This is an implementation trace and a test plan for the legacy application, not a native launcher, an Android HOME-role claim, or migration evidence.

## Launcher and entry points

- `web/js/launcher.js` uses account/guest-scoped `shytphone-launcher-layout-v3` and `shytphone-removed-home-apps-v1`; `launcher-edit.js` adds `shytphone-launcher-folders-v1` and `shytphone-launcher-sizes-v1`. An auto-split marker is stored separately. Layout stores item IDs and page order, while folders refer to those IDs. All of them and old IDs must be handled together to avoid invisible or duplicated apps.
- The existing launcher measures viewport layout, handles auto-split/compaction, long press, drag, edge-page creation, widget/folder placement and restoration; the edit module adds selection, icon sizes, folder patterns, folder sizes and page controls. A native model must preserve user decisions and avoid rewriting layouts on an incomplete load, resize, interrupted drag, keyboard opening or process recreation.
- There is an account-storage migration in `launcher.js` that moves previously unscoped localStorage keys when a Telegram identity is present. That is a current behavior to trace with the native storage shim and earlier installs; do not repeat it blindly or delete source keys during native migration.
- `app.js` maps saved `music` and `musicV2` to `musicPro`; `widgets`, `widgetPro`, and `widget-pro` route to Widget Gallery. Native routing needs explicit alias, back, restoration and unknown-route cases, plus the remaining routes in the source inventory. Widgets, notification actions and old shortcuts may enter without the launcher UI being open.
- `MainActivity.kt` dispatches widget routes/actions, media shares, Rumi reminders/home shortcuts, Notes, To-do and updater events. Cold-start and `onNewIntent` have distinct readiness/delivery paths. Test multiple shares, unavailable/deleted URIs, process recreation and one-time action consumption; keep URI grants and ordering, and do not assume an event fired before the UI was ready was received.
- `notification-shade.js` is explicitly an **in-app simulated** panel and stores its own notifications and quick-setting toggles. It does not control Android's actual notification shade. A replacement must preserve the in-app behavior honestly and request any real system capabilities only where Android permits them.
- The checked-in manifest's HOME category occurs in a package-visibility `<queries>` element, not as a HOME intent filter on `MainActivity`. Default-launcher support is a requested future capability, not an established baseline feature; confirm merged manifest and Android role behavior before implementing it.

## Shytstore and update boundaries

- The catalog distinguishes internal routes, independently installable Android apps, and content modules. `store/modules/registry.json` declares Goals, Manifest It, Lyf Pro, Griply and Notes Pro web bundles; `shytstore-module-loader.js` selects a cached compatible module or its bundled fallback at page boot. Cached JS/CSS updates are not independently updateable compiled Kotlin modules.
- `ShytstorePlugin.kt` downloads standalone APKs, checks the catalog-provided checksum and archive package/version, and starts an Android `PackageInstaller` session. The receiver reports user confirmation, success or failure. Separately, the phone updater has its own implementation and checks. A migration must retain distinct host/standalone/content lifecycles, explicit Android confirmation, source and signing policies, progress and failure handling. Preserve installed standalone packages and their independent storage.
- In-phone catalog status and module caching live partly in WebView state. Map update history and active module versions, reconcile cached versus bundled versions, and design the transition to compiled native features explicitly; do not silently execute a stale web update over native data or promise arbitrary native hot-swapping.

## Required evidence (all open)

- [ ] Inventory every route and alias, view, menu, icon, wallpaper, gesture, page/folder option, launcher preference and storage owner; capture synthetic old-layout fixtures for all supported versions.
- [ ] Test scope/ownership, old route IDs, offline boot, unfinished page edits, updates, old backups, interrupted retries, accessibility, window sizing, IME and rotation with existing data unchanged until verified cutover.
- [ ] Test every Android intent path cold and warm: external share grants, widgets, shortcuts, notifications and update flows. Verify exactly-once handling where appropriate, with unavailable targets and permissions denied.
- [ ] Test Shytstore offline/error states, installed versions, module fallback, signature/identity compatibility, installer cancellation and existing data retention on actual devices; preserve package and signer across releases.

Eleven existing launcher, Shytstore and updater Node test files passed **58 tests**. They exercise legacy behavior using test harnesses and static checks; they are not native-v2 or device install results.
