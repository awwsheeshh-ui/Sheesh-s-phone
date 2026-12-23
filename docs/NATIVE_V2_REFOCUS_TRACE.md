# Native v2 — Re-Focus reference migration trace (in progress)

Baseline `aca81ab0dbca5efdbbb2d5d66a6b44ef9eb9743b`. This document records source observations and required tests, not device-verified behavior or a native replacement. Re-Focus is the requested first shared-module candidate, not permission to remove its existing host or standalone implementation.

## Existing entry points and architecture

- Host: `web/index.html` / `web/js/app.js` expose routes `refocus` and `refocusPro`; scripts include `refocus.js`, `refocus-fx.js`, and `refocus-pro.js`. `android/app/.../MainActivity.kt` registers `RefocusPlugin`. Both web and native features require separate parity coverage.
- Standalone: `refocus-standalone/build.gradle` declares `com.awwsheeshh.refocus`; `MainActivity.kt` is a Capacitor `BridgeActivity` registering the standalone plugin. It has its own package and private storage. Its release configuration permits dedicated Re-Focus signing settings or host fallback; actual installed signer and upgrade compatibility must be verified, never assumed.
- The source contains two sets of Android enforcement classes. A comparison after removing the package declaration found matching contents for `RefocusEngine`, `RefocusBlockActivity`, `RefocusUsage` and `RefocusDeviceAdminReceiver`, but differences in `RefocusPlugin`, `RefocusAccessibilityService` and `RefocusReminderActivity`. This is a narrow comparison at the baseline, not proof of functional equivalence; resources, manifests, build scripts and copied web assets also need auditing.
- The host plugin's config update interacts with Rumi study mode and refreshes its floating service; the standalone plugin omits that host-specific dependency. Host plugin has an app-settings action; the standalone version has a distinct usage/notification permission implementation. Host accessibility code has additional app-change nudge behavior and passes configured reminder sound. A shared core needs explicit host adapters instead of silently copying one version over the other.

## Source-observed behavior to preserve

- `web/js/refocus.js` uses scoped local storage (`shytphone-refocus-v1`) and includes timer, stopwatch and Pomodoro phase calculation, pause/resume, breaks, active schedules, focus/session history, achievements, themes and sound/music configuration. Native config is updated for enforcement. `refocus-pro.js` has a separate scoped state; audit that implementation and its interactions independently.
- Native `RefocusEngine` stores enforcement configuration in private preferences (`refocus_native`); `RefocusPlugin` exposes status, system settings, optional device-admin setup, app launch/listing, config and usage access. `RefocusAccessibilityService`, block/reminder activities and device-admin receiver are separate system components. Android permissions and current service state are not portable to a new package or automatically granted.
- The web code, Android engine, backup registry's Re-Focus prefixes, automatic journal and user-visible notifications must be traced together for each session/setting. Existing standalone web UI and native configuration are not the host's private data.
- Searches of the directly named host/standalone Re-Focus sources did not establish a Supabase/group-chat implementation. This is not proof it is absent elsewhere; the requested integration must be investigated across the repository and clarified rather than asserted or invented.

## Native shared-module plan — proposed, not implemented

1. Capture a golden behavior matrix and synthetic old-version fixtures from **both** apps, including preference stores, WebView data, alarms, installed-app restrictions, permissions, foreground/background sessions, failures, history and backup/restore.
2. Define pure Kotlin domain models for timer, Pomodoro, schedule and usage arithmetic with deterministic clock injection. Differential-test them against current JS and Kotlin engines, including midnight/daylight-saving changes, breaks, pause, process death and system-clock changes.
3. Extract a platform-neutral shared domain module and Compose UI without changing either production entry point. Separate Android permission/notification/accessibility adapters, host-only Rumi hooks and standalone-only behavior via explicit interfaces; no privileged access should be simulated.
4. Introduce non-destructive, idempotent migration from each app's own data and retain legacy paths until both in-place upgrade, rollback/retry, old backup restoration and denial/revocation scenarios are verified. A host/standalone import feature is an explicit user-mediated operation, not implicit cross-package access.
5. Build signed upgrade candidates with the established signer and monotonically increasing versions; run host and standalone device/emulator tests and compare visual, gesture, performance, battery and behavior evidence. Do not publish or retire either legacy implementation until full acceptance.

## Required evidence (all open)

- [ ] Trace every screen, settings action, route, sound/theme, timer mode, blocker/shorts/site rule, report and cross-app event in host and standalone.
- [ ] Test schedule boundaries, strict/block modes, alarms, pause/resume, reconnect, reboot, permissions denied/revoked, accessibility enable/disable, notification access, device admin and real system behavior on supported Android versions.
- [ ] Inventory external/cloud/group/auth implementations and account/data ownership; explicitly document any requested feature not found rather than generating placeholders.
- [ ] Verify each standalone package's existing signed upgrade and data migration with actual installed older builds and synthetic backup fixtures.
