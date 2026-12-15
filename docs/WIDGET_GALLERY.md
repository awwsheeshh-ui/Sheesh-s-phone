# Widget Gallery

> **V2 (this revision).** The gallery UI, every widget renderer and the editor were rebuilt; the instance store,
> data adapters, home integration and Android bridge were kept and extended. What changed:
>
> * **Fitting model** – `render.js` measures everything in "units" (1 unit = 1 cqmin × font scale × size scale). The widget height is
>   always 100 cqmin, so each design knows its vertical budget (`c.ah`) and uses `fitList` to choose how many rows fit. Gallery
>   previews are `WG.mount()` of the real renderer inside a stage with the exact aspect ratio of the size (`registry.SIZES[*].aspect`),
>   so previews cannot be cropped or distorted. Small / Medium / Large have different layouts and densities (`k`: 1 / 1 / 0.8).
> * **Two-colour model** – `style.primary` (header / accent surface) + `style.bg` (content surface), plus text, accent, header text and
>   icon colour (auto-contrast unless overridden). 12 two-colour palettes, custom pickers, contrast warnings with a one-tap fix.
> * **Per-widget editor tabs** – `registry.TABS` / option `tab` fields generate the editor (To-do: Style · Layout · Content · Colours ·
>   Background · Advanced; Analog: Clock Face · Hands · Dial · Colours · Background · Advanced; Goals/Habits/Syllabus: … Progress …).
> * **To-do** – header with title, **+** (quick-add sheet: title, date, priority, list → `ShytphoneTodos.create`), **refresh**
>   (`ShytphoneTodos.ensureLoaded`, i.e. a real sync, with spinner + "updated" message) and **settings** (opens that instance's editor).
>   Six designs: Clean List, Editorial Checklist, Compact Cards, Minimal Daily, Calendar Tasks, Progress Focus.
> * **Config version 2** – `engine.migrate()` upgrades stored V1 configs (px → unit lengths, accent → primary) on load; existing instances,
>   saved designs and legacy-migrated widgets keep their colours, content and toggles. Design ids are unchanged (6 new ones were added).
> * **Android** – `engine.toNative()` maps V2 designs/colours to the native Canvas renderer (`design.native`). See limitations.

Widget Gallery replaces the old **Widgets** and **Widget Pro** apps. It is the single place to discover a
widget design, customise it with a live preview, save it, and install it either on the Sheesh's Phone home
screen or on the real Android launcher.

## Architecture

| Layer | File | Responsibility |
| --- | --- | --- |
| Design Registry + Customization Engine | `web/js/widget-gallery/registry.js` | 9 widget types, 36 designs, option schemas, palettes, `normalize / create / switchDesign / reset / patch / cssVars`. Pure; unit tested in Node. |
| Existing App Data Adapters + time maths | `web/js/widget-gallery/data.js` | Read-only adapters for To-do, Habits, Goals and Syllabus Tracker (writes go through the apps' own APIs), `timeProgress`, `countdown`, `pickQuote`, date formatting. |
| Widget Preview Renderer | `render.js`, `render-connected.js` | `render.html(cfg, ctx)` returns the same markup for gallery cards, the studio and the home screen. Designs size themselves with container-query units, so every design works in every size. |
| Widget Instance Manager | `runtime.js` | Installed instances, saved designs, favourites and recents; live mounting + 1 s ticker; Android bridge client; one-time migration of the retired widgets. |
| Internal Home-screen Integration | `home.js` | Creates/updates/removes `.home-gw-widget` elements in the launcher grid, long-press menu (edit, duplicate, size, page, remove). |
| Gallery UI + Studio | `ui.js`, `web/css/widget-gallery.css` | Discover · Categories · My Collection · My Designs · Favourites, search, filters, the customization studio. |
| Android Native Widget Integration | `android/.../GalleryWidget*.kt`, `SheeshWidgetPlugin.kt` | Store, Canvas renderer, `AppWidgetProvider`s (S/M/L), config activity, Capacitor plugin. |

The gallery UI never renders widgets itself; it only asks the renderer. A design is reusable: any number of
instances (home or Android) can be created from one design, and each instance owns a private copy of its
configuration (`{designId, size, style, opts}`).

### Storage (account-scoped, synced with preferences, included in the backup)

* `shytphone-widget-gallery-instances-v1` — installed widgets (`dest: home | android`)
* `shytphone-widget-gallery-designs-v1` — saved ("My Designs") configurations
* `shytphone-widget-gallery-prefs-v1` — favourites and recently viewed
* `shytphone-widget-gallery-migrated-v1` — marker for the one-time migration

The Android backup module `app_preferences` lists the prefix `shytphone-widget-gallery`
(`BackupModulesBuiltin.kt`), and the keys are registered with `web/js/preferences.js`,
`tgcloud/lib/preferences.js` and `tgcloud/lib/projection-data.js`. No schema change was needed: the values are
JSON blobs with a `version` field and `normalize()` repairs/clamps anything restored from an older or foreign
backup.

## Widget types and designs (36)

| Type | Kind | Designs |
| --- | --- | --- |
| To-do | connected → To-Do | Paper Checklist · Task Cards · Focus One · Day Ring |
| Habits | connected → Shyt Lyf | Daily Rings · Streak Ledger · Week Strip · Single Habit |
| Goals | connected → Goals | Progress Bars · Spotlight · Roadmap · Achievements |
| Syllabus | connected → Syllabus Tracker | Subject Bars · Triple Ring · Column Gauges · Big Numbers |
| Countdown | independent | Minimal Typography · Circular Progress · Information Card · Calendar Page |
| Analog Clock | independent | Classic · Minimal · Modern · Orbit |
| Digital Clock | independent | Flip Clock · Minimal Typography · Digital Display · Editorial |
| Quotes | independent | Pull Quote · Postcard · Plain Line · Poster |
| Time Progress | independent | Circular · Linear · Dot Grid · Typography |

### App-connected widgets never own data

* **To-do** — lists open tasks (filter: today / upcoming / starred / all, optional list). Tapping a checkbox calls
  `ShytphoneTodos.setCompleted`; the "+" button creates a task through `ShytphoneTodos.create`.
* **Habits** — reads Shyt Lyf; tapping marks today through `ShytphoneHabits.toggleToday`, which reuses Shyt Lyf's own
  in-memory state, cloud sync and goal linking.
* **Goals** — reads `shytphone-goals-v1`: progress, milestones, achievements, target dates.
* **Syllabus** — reads `progress-records-v1` through `ShytphoneRecordsModel` (Biology / Physics / Chemistry; by
  completed chapters or chapter tasks).

Removing a widget only removes the instance. Source data is never written by the removal path (covered by a test).
Changes made in the source apps appear in widgets within ~1.5 s (event hook + storage fingerprint poll).

## Customization studio

Every change updates the live preview immediately (no save/re-open). Controls shown depend on the design:

* **Style** — colour themes; solid / gradient (angle) / image background (+ darkening); background transparency;
  text, accent, progress and border colours; typeface, text size, weight, alignment; padding, spacing, corner
  radius, border width, shadow.
* **Layout** — size (small / medium / large, within the sizes the design supports), element visibility toggles,
  layout-specific options (marker style, grid period, …).
* **Content** — titles, countdown list, quote list (+ favourites, rotation, order), data source selection (list,
  habits, goals, subjects, periods).
* **Advanced** — widget opacity, date formats (presets or tokens), custom unit/"on the day" text, italic, progress start.

Reset restores the design defaults but keeps content the user typed. Save / update / duplicate designs from the footer;
installed widgets are edited in place from My Collection or the home-screen long-press menu.

## Installation

### Add to Home (internal)

`WG.home.install(cfg, page)` creates the instance and its element and asks the launcher to place it
(`ShytphoneHomeWidgets.place`). The element is an ordinary launcher item (`data-launcher-id="gw:<id>"`), so drag and
drop, page changes, edit-mode selection/removal, overflow rebalancing and layout persistence use the existing code.
Sizes keep the launcher's presets (small = 2 columns × 112 px, medium/large = 4 columns × 150 / 205 px). Multiple
instances of one design are supported.

### Add to Android (native)

1. The WebView saves an Android instance and pushes a JSON snapshot (configuration + current app data) with
   `SheeshWidgets.syncInstances`.
2. `pinWidget` queues the instance and calls `AppWidgetManager.requestPinAppWidget` for the S/M/L provider.
   The launcher opens `GalleryWidgetConfigActivity`, which binds the new `appWidgetId` to the pending instance
   without showing UI. Launchers without pin support fall back to the picker: add *Widget Gallery · Medium* from the
   widget list and choose a design.
3. `GalleryWidgetProvider` renders the design with `GalleryWidgetRenderer` (Canvas) at the size the launcher reports,
   so launcher resizing re-renders correctly. Taps open the matching screen (`sheeshWidgetRoute`), and to-do / habit
   rows are toggled directly on the widget. Those taps are applied to the snapshot immediately and queued; the app
   applies them to the real To-Do / Shyt Lyf data on next start/resume (`drainActions`).
4. Persistence: widget id → instance bindings and snapshots live in SharedPreferences
   (`sheesh_gallery_widgets`). Boot, app update, time / time-zone / date changes and launcher restore
   (`onRestored`) re-render and re-schedule. Deleting a widget unbinds it.

Refresh: `updatePeriodMillis` (30 min) plus an inexact, non-waking alarm chain that only runs while a time-based
widget exists (≈ every minute for clocks, 5 min time progress, 15 min countdown, the rotation period for quotes).

## Known limitations (honest list)

* **Native rendering is an adaptation, not a pixel copy.** RemoteViews cannot run HTML/CSS, so each of the 36 designs
  has a Canvas drawing routine using the same colours, gradient, radius, alignment and proportions. Fonts use Android
  system faces (Bricolage / Chakra Petch are web fonts) and CSS box shadows are not drawn (the launcher owns the
  widget outline). Layouts that need 2-D tap targets (habit "Daily Rings" grid, to-do "Day Ring") become row layouts
  on Android because RemoteViews tap zones are rows.
* **No seconds natively.** Clocks update about once a minute; the seconds hand / seconds digits are only shown in
  the app. Inexact alarms can be delayed by Doze.
* **To-do / habit taps on Android are applied to the real data when the app next runs**, not while it is closed
  (the data lives in the WebView). The widget itself updates at once.
* Android has no API to remove a placed widget; removing an Android instance in My Collection stops it updating and
  the widget then shows "Widget removed — tap to choose another design". Remove the widget from the launcher by
  long-pressing it.
* Widgets placed by the retired Widget Pro (`TodoWidgetProvider`, `CountdownWidgetProvider`) stay on the launcher as
  unbound widgets: tap one to pick a Widget Gallery design. The in-app home widgets of the old apps are migrated
  automatically.
* Placement was verified only up to what can be run without a device: the Kotlin sources compile and the unit /
  DOM tests pass. It still needs a pass on a physical launcher (Pixel Launcher, One UI, …) before release.


## Preview ↔ Android parity (fix)

Root causes found and fixed (details in `WIDGET_PARITY_AND_SWIPE_REPORT.txt`): the Android Canvas renderer was a separate
re-implementation fed a *downgraded* V1 config (`toNative` multiplied padding ×2.5 / radius ×1.5 into dp and mapped Clean List to
Editorial Checklist); fonts and layouts were fixed per size instead of sized from the available box; the provider assumed a 250×110
size, a fixed 4/8 row grid and a header share that did not match its tap zones; analog clocks ignored the face-size rule and the
widget background. V2 configs now reach Android unconverted (`v: 2`, `k`, `spec`), layout is evaluated in design units at the size the
launcher reports (`OPTION_APPWIDGET_SIZES`), countdown/clock typography is derived from the available box, and tap zones are built
from the rows the renderer actually drew. `registry.LAYOUT_SPEC` is the shared source of truth for the countdown ring and Clean List.
