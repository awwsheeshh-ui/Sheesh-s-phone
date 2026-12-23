# Native v2 — widgets and Orbies (partial trace)

Baseline: `aca81ab0dbca5efdbbb2d5d66a6b44ef9eb9743b`. This records source behavior and open validation work, not native-v2 implementation or device parity.

## Widget Gallery

- The in-phone editor, runtime, registry, renderers and data adapters live in `web/js/widget-gallery/`; the registry declares config version 3, widget types, sizes, designs and per-type options. `ui.js` includes discovery, search, favourites, saved designs, live editing and management of existing instances. Exact design/option inventory and rendering of each supported size remain open.
- `GalleryWidgetRenderer.kt` draws host launcher widgets for todo, habit, goal, syllabus, countdown, analog, digital, quote and time progress. `GalleryWidgetProvider.kt`, `GalleryWidgetConfigActivity.kt`, `GalleryWidgetStore.kt`, `SheeshWidgetPlugin.kt`, `WidgetPinReceiver.kt` and XML provider metadata handle placement, binding, interactions and rendering. Legacy todo and countdown providers also need separate compatibility tracing.
- The WebView supplies a configuration/data snapshot, while `GalleryWidgetStore` stores launcher-instance bindings, pending pins, snapshots and queued actions in `sheesh_gallery_widgets` preferences. To-do and habit actions can update the displayed snapshot before they are drained into source apps. The queue is bounded to 200 entries and pending pin entries older than ten minutes are ignored by the code; these are existing behaviors to understand, not permission to drop additional changes during migration.
- A replacement must preserve actual Android widget IDs and bindings during an in-place package upgrade, along with source data, saved designs, visual configuration and pending actions. Test action replay, cancellation, crash between queue processing and source persistence, stale snapshots, multiple identical designs and deleted source items. The source does not prove these states are safe under all interruptions.
- A Glance-based future implementation must be verified against the existing Android and in-phone variants. Preview correctness is not proof of actual launcher rendering, scheduled updates, resizing or supported OS behavior.

## Rumi, Blue and Grey

- `RumiFloatingService` and its view/controller classes are native overlay components; companion appearance, gesture/physics, preferences, reminders, accessibility, notification awareness, media, screenshot consent and local model integrations have separate sources. The manifest registers foreground service, accessibility/notification services, consent activity, receivers and device-admin components; merged manifests and runtime permission behavior still need review.
- `RumiToolkitController.kt` currently dispatches main mode to `renderRectangularActionPanel`, which constructs **three rows by two columns**: Screenshot, To-do, Hide, Pat, Note and Quick action, with distinct Rumi/Blue/Grey styling. Existing media and volume submenu paths still use the radial layout; do not mistake the presence of radial classes for evidence that the main panel is radial. Confirm intended submenu behavior before changing it.
- Screenshot capture goes through the system consent and media-projection flow; quick notes and other actions touch real app data or Android services. A Compose UI replacement must keep user consent, action outcomes, privacy boundaries and safe service lifecycle, not simulate success when a capability is denied.
- Source inspection identifies `ScreenSpaceBounce`, `RumiAnimationController`, `RumiBehaviourController`, mascot-specific views and preferences as trace points for drag, gestures, movement and expressions. Every mascot/state, interruption, orientation, safe area, touch target and battery/OS restriction remains to be tested and measured.

## Open acceptance work

- [ ] Inventory each widget design, config field, size, preview, data source, action, route, refresh mechanism and legacy provider; validate in-phone and launcher variants with real launchers.
- [ ] Test widget binding restoration on signed upgrade, multiple widget IDs, deletion, pin cancellation, resize, timezone change, reboot, offline use, queue replay and interrupted migration; preserve user-controlled data and avoid false success.
- [ ] Map all Orbie actions and gestures, host-only integrations and permissions for each mascot, including main tray, submenus, screenshot, notes, accessibility, overlays and service restart. Validate against Android OS restrictions.
- [ ] Verify settings, consent, persisted preferences and private state through an in-place upgrade and archive restore; measure frame pacing and battery on recorded hardware without assuming gains.

## Legacy test evidence

Nine existing Node test files for widgets, Rumi, Blue and companion behavior passed **108 tests**. These are legacy source/logic tests, not Android widget or overlay device tests and not native-v2 verification.
