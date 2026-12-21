# Native v2 — additional application trace (partial)

Baseline `aca81ab0dbca5efdbbb2d5d66a6b44ef9eb9743b`. This source trace does not verify device behavior, establish backup completeness or satisfy the whole-repository audit gate. All migration, restore and parity work remains open.

## Griply

- `web/js/griply-core.js` declares schema version 1 and collections for tasks, habits, goals, projects, life areas, events, notes and tags, plus settings. It normalizes older root-level data into a versioned document. `griply-app.js` includes editing, recurrence, reminders, conflict handling and JSON export/import.
- Host and standalone share domain code but not private storage. Host uses scoped WebView state and the `griply` snapshot/endpoint; the standalone bridge can persist a native snapshot and reconcile older local data. The host has a registered Griply backup module; the standalone data and its user-mediated export need their own verification. Test relationships, deletion/trash, revisions, simultaneous changes, restored reminders and interruption before changing either app.

## NEETMARE

- `nightmare-core.js` and Android `nightmare/NightmareBank.kt` share question evaluation cases; settings, protected apps, durations, cooldowns, versioned question packs, grants and history are separate from Re-Focus. Native enforcement uses an accessibility service and gate activity. The standalone `com.awwsheeshh.neetmare` has its own storage, permissions and GREY companion; preserve both packages and do not assume private data transfers between them.
- `NightmarePrefs.kt` uses `nightmare_native` SharedPreferences; `NightmareStore.kt` names settings, packs, access, history and seen-question keys. `nightmare.js` also has a legacy scoped local-storage fallback when the native plugin is absent or fails. Audit native/legacy precedence and package-specific data and device-admin/accessibility consent before moving either store.
- **Backup coverage risk, not a completed end-to-end finding:** no NEETMARE-specific registration or `nightmare_native` reference was found in the inspected `backup/` sources. Existing module registration is not evidence that this independent preference file is archived. Trace all providers and OS backup rules, then test a real `.sheeshbackup` with synthetic settings, packs and history before claiming coverage; do not export package-private data across privacy boundaries implicitly.

## Manifest It

- `web/js/manifest-it.js` has Today, Intentions, Practice, Vision and Journey flows, and stores intentions, entries, affirmations, gratitude, WOOPs, visions and sessions under the device-local `shytphone:manifest-it:data:v1` key. It is also a Shytstore-delivered internal module; the loader's version selection and cached updates must be considered when comparing code to an installed device.
- The native shim's `isMirroredKey` matches `shytphone` prefixes, but the inspected builtin backup modules use narrower explicit KV prefix lists and do not name this key. **Potential coverage gap:** inspect full backup provider/discovery and test an actual `.sheeshbackup` round trip with this exact key. A WebView-to-SQLite mirror alone does not demonstrate export coverage. Preserve the current unscoped device-local ownership; do not silently assign existing data to a different account.

## Gallery / Toolbox

- Gallery Pro uses shared gallery media storage, favourites, selection, viewing, sharing, editing and deletion (`gallery-pro-app.js`, `gallery-pro.js`, platform bridge and `SheeshMediaPlugin.kt`). Deletion affects the shared library. Verify file bytes, metadata, album/favourite references, URI grants, concurrent imports and edit-as-new behavior on old/new versions before replacing either gallery.
- Toolbox (`toolbox.js` and `ToolboxPlugin.kt`) offers image resize/compression and Android PDF compression, using file input and save/export paths. `com.awwsheeshh.toolbox` is a separate package. Inventory actual input/output formats, cancellation, original-file preservation, storage permissions, quality and failures; do not claim that the same PDF feature exists outside the native plugin.

## Acceptance evidence still required

- [ ] Enumerate all app screens, dialogs, settings, routes, gestures, storage keys, integrations and Android-specific permission/error states with runnable examples.
- [ ] Create isolated synthetic old-version and archive fixtures for host and each standalone package; verify every record, relationship, attachment, preference and scope through non-destructive upgrade, interrupted retry and old archive restore.
- [ ] Specifically establish whether Manifest It and NEETMARE native state are present in `.sheeshbackup` across all providers and versions; add properly versioned backup modules/tests as required before any new native storage is adopted. Reconcile device-only privacy policy explicitly.
- [ ] Test actual OS question gating, permissions, standalone upgrades, notifications, Gallery file operations and Toolbox document processing on supported devices; do not infer results from DOM/Node tests.

Nine existing Node test files for these features passed **57 tests** in this audit workspace. These legacy tests use mocks/static assertions for some paths; they do not prove actual Android permissions, restore or native-v2 parity.
