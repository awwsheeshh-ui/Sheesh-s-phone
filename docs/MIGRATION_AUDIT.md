# Shytphone → Sheesh's Phone: Technical Audit, Dependency Map & Android Architecture Plan

**Date:** 2026-12-06  
**Source Repository (Read-Only):** `https://github.com/awwsheeshh-ui/Shytphone.git` (`main`, 281 commits, 107 files)  
**Destination Repository:** `https://github.com/awwsheeshh-ui/Sheesh-s-phone.git`  
**Target Android Application Name:** `Sheesh's Phone`  
**Chosen Android Application ID:** `com.awwsheeshh.sheeshsphone`

---

## 1. Repository Migration Verification

- Full source from `Shytphone` (`main`) was migrated with Git history preserved onto the active working branch.
- Byte-for-byte comparison (`diff -rq --exclude=.git`) confirmed an exact match of all 107 files across `web/`, `tgcloud/`, `scripts/`, `tests/`, `docs/`, `omnitrix-fix/`, and `.github/workflows/`.
- Baseline checks passed prior to architectural changes:
  - `npm run check`: PASS
  - `npm test`: 138/138 tests PASS

---

## 2. Complete Inventory of Applications & Features

### 2.1 Launcher & System Shell (`web/index.html`, `web/js/launcher.js`, `web/js/app.js`, `web/js/notification-shade.js`, `web/js/preferences.js`)
- **2-page horizontal swipeable home grid** (`#viewport` / `#pages`) with drag-and-drop icon & widget reordering, cross-page dragging, long-press context menu (App info / Widget settings / Remove from home / Uninstall app).
- **Home Screen Widgets (`Widgets` studio)**:
  - **To-Do Widget** (`#homeTodoWidget`): configurable layout (classic, sticky portrait/landscape, checklist, compact), size, background color, alpha, corner radius.
  - **Clock Widget** (`#homeClockWidget`): analog (5 wall-clock SVG faces: Classic, Modern, Ornate, Station, Minimal), digital, text, flip; customizable font, color, date visibility, size.
  - **Countdown Widget** (`#homeCountdownWidget`): 5 visual styles (Classic, Ring, Ticket, Glass, Minimal), customizable title, target date/time, size.
- **System Navigation Bar (`#systemNav`)**: Recent Apps switcher (`#recentApps` with dismiss & clear all), Home button, Back button, plus auto-hide on scroll and keyboard-open hiding.
- **Simulated Notification Shade (`#simShade`)**: swipe-down gesture from top (`y <= 42px`), live clock/date, 4 quick-settings toggles (Wi-Fi, Bluetooth, Focus, Battery saver), simulated screen brightness slider (`--sim-screen-brightness`), embedded Music playback card, and persistent notification list (max 40).

### 2.2 Mini-Apps & Routes (`data-open="..."`)
| Route ID | App Name | Primary Files | Core Capabilities | Offline Status (Before Migration) |
|---|---|---|---|---|
| `gallery` | Gallery | `web/js/app.js` | Grid viewer, fullscreen lightbox, multi-select delete, pagination | **Broken offline** — requires `tg.Serverless.call('gallery')` & TG channel |
| `music` | Music (v1) | `web/js/music.js`, `web/css/music.css` | Home/Songs/Albums/Playlists, queue, shuffle, repeat, speed, sleep timer, MediaSession, diagnostics | **Broken offline** — requires `tg.Serverless.call('music')` chunk downloads |
| `musicV2` | Music v2 | `web/js/music-v2.js`, `web/css/music-v2.css` | Vinyl artwork player, multi-select playlist builder, color palettes, prefetch, volume/mute, MediaSession | **Broken offline** — requires `tg.Serverless.call('music')` |
| `journal` | Journal (Notebook Studio) | `web/js/claude-journal.js`, `web/js/claude-journal-editor.js`, `web/js/claude-journal-assets.js`, `web/css/journal.css` | Multi-book notebooks, templates, paper styles, stickers, shapes, freehand drawing, rich text, images, JSON/MD export | **Partial** — falls back to `localStorage` if `load` fails, but media upload/sync expects `tg.Serverless` |
| `sheeshLyf` | Sheesh's Lyf | `web/js/sheesh-lyf-core.js`, `web/js/sheesh-lyf.js`, `web/css/sheesh-lyf.css` | Live sky background, garden habits (6 plant growth stages), goals, focus timer, mood diary, SVG postcard export, Shyt Lyf importer | **Works locally**, syncs via `tg.Serverless('sheeshlyf')` when available |
| `sheeshLyf2` | Sheesh's Lyf 2 | `web/js/sheesh-lyf2-core.js`, `web/js/sheesh-lyf2.js`, `web/css/sheesh-lyf2.css` | Unified tasks, habits, goals, nested subpage plans, global tags, Shyt Lyf importer, JSON export | **Works locally**, syncs via `tg.Serverless('sheeshlyf2')` when available |
| `notes` | Notes (+ Secret Notes) | `web/js/app.js` | Grid/list view, search, pin, archive, undo/redo, rich-text formatting, inline resizable images, Secret Notes 4-digit PIN lock | **Blocked on load** — `loadNotesFromCloud()` requires `tg.Serverless('notes')` and `note_settings` |
| `appstore` | Shyt Store | `web/js/app.js` | Catalog search, category filters, featured cards, app details, add/remove home icon, uninstall/reinstall | **Works offline** (`localStorage` via `ShytphoneLauncher`) |
| `settings` | Settings | `web/js/app.js`, `web/js/companion.js`, `web/js/access.js` | Dark/light theme toggle, auto-hide nav toggle, Rumi companion settings, Owner workspace login | **Works offline** except Owner workspace login |
| `todo` | To-Do | `web/js/app.js` | Today/Upcoming/Completed tabs, custom lists, priorities, due dates, subtasks, search/filter/sort, goal linking, reminders | **Works locally**, sync via `tg.Serverless('todos')` |
| `widgets` | Widgets | `web/js/launcher.js`, `web/js/preferences.js` | Widget studio & live preview for To-Do, Countdown, Clock | **Works offline**, syncs via `tg.Serverless('preferences')` |
| `browser` | Browser | `web/js/app.js` | Address bar, URL/Google search normalization, iframe viewport, history stack, bookmarks, external open | **Requires internet** for external websites |
| `calculator` | Calculator | `web/js/app.js` | Basic arithmetic, sign flip, percent, floating-point precision cleanup | **Works 100% offline** |
| `clock` | Clock | `web/js/app.js` | Analog & Digital full-screen clock with date | **Works 100% offline** |
| `about` | Tools / About | `web/index.html` | Minimal About screen ("Shytphone — your little digital space inside Telegram.") | **Works offline** (copy needs Android branding update) |
| `records` | Records | `web/js/records.js` | Custom Progress Tracker (with SVG trend graphs), NEET 2027 Syllabus Tracker (Bio/Phys/Chem), Revision Backlog, Marks Tracker (720-mark NEET charts + zoom), Demo modes | **Works 100% offline** (`localStorage` only; no cloud endpoint!) |
| `goals` | Goals | `web/js/goals.js`, `web/css/goals.css` | Life areas, artwork/cropped cover images, milestones, subtasks, To-Do & habit linking, progress % | **Works locally**, syncs via `tg.Serverless('goals')` |
| `shytlyf` | Shyt Lyf | `web/js/app.js`, `web/css/shyt-lyf-redesign.css` | Embedded To-Do tab, embedded Goals tab, Habits tab (boolean/count/duration/numeric + 30-day heatmap), Plans tab | **Blocked on initial load** — `loadShytLyfFromCloud()` stalls on error without local fallback |

### 2.3 Floating Companion (Rumi) & Omnitrix Lock Screen
- **Rumi Companion (`web/js/companion-art.js`, `web/js/companion-brain.js`, `web/js/companion.js`, `web/css/companion.css`)**:
  - Layered SVG cat-like pet floating over launcher and apps, edge snapping, drag/tap/double-tap/long-press, 8-action wheel menu (Dance, Play, Pet, Hug, Feed, Sleep in pod, Talk, Hide/Peek), privacy-safe notification reactions, haptics, and settings card. **Works 100% offline** (`localStorage`).
- **Omnitrix Lock Screen (`web/omnitrix-lockscreen.html`, `web/js/access.js`)**:
  - Full-screen Ben 10 Omnitrix rotating dial SVG, WebAudio synthesized dial clicks/SFX, vibration haptics, 4-digit PIN entry via `postMessage` (`omnitrix:verify` / `omnitrix:unlocked`), lockout cooldown, Access Manager UI for owner.
  - **Currently mandatory & Telegram-gated**: `body > .device` is `visibility: hidden` until `access.js` receives `status` from `tg.Serverless.call('access', ...)`. Without Telegram, `access.js` replaces the entire screen with `"Open Shytphone inside Telegram to continue."`.

---

## 3. Dependency & Storage Audit

### 3.1 Telegram WebApp & TGCloud Serverless Dependencies
1. **External Script**:
   - `web/index.html:17` and `web/omnitrix-lockscreen.html:8`: `<script src="https://telegram.org/js/telegram-web-app.js"></script>` (blocks or fails offline).
2. **`window.Telegram.WebApp` APIs used**:
   - `tg.ready()`, `tg.expand()` (`app.js:15`)
   - `tg.initDataUnsafe.user.id` (used for storage scoping `shytphone:user:<id>:` vs `shytphone:guest:` across `app.js`, `launcher.js`, `preferences.js`, `notification-shade.js`, `goals.js`, `records.js`, `claude-journal.js`, `sheesh-lyf-core.js`, `sheesh-lyf2-core.js`, `companion.js`)
   - `tg.BackButton.show()`, `hide()`, `onClick()` (`app.js`, `goals.js`)
   - `tg.HapticFeedback.impactOccurred('light')` (`companion.js:389`)
   - `tg.openLink(url)` (`app.js`, `claude-journal-editor.js`)
   - `tg.showAlert()`, `tg.showPopup()` (`preferences.js`, `app.js`, `goals.js`)
   - `tg.Serverless.call(endpoint, input, callback)` — **12 endpoints**:
     - `access` (`access.js`) — mandatory startup gate, PIN verify, member list, owner workspace
     - `notes` (`app.js`) — blocks Notes load if unavailable
     - `note_settings` (`app.js`) — Secret Notes PBKDF2 PIN
     - `todos` (`app.js`) — optional cloud sync over localStorage
     - `goals` (`goals.js`) — optional cloud sync over localStorage
     - `shytlyf` (`app.js`, `sheesh-lyf-core.js`, `sheesh-lyf2-core.js`) — blocks Shyt Lyf initial load if unavailable
     - `sheeshlyf` (`sheesh-lyf-core.js`) — optional cloud sync
     - `sheeshlyf2` (`sheesh-lyf2-core.js`) — optional cloud sync
     - `claude_journal` (`claude-journal.js`) — falls back to local device copy on error
     - `journal_media` (`claude-journal.js`) — uploads/loads journal images from TG channel; falls back to inline `src` if unavailable
     - `gallery` & `gallery_delete` (`app.js`) — requires TG storage channel
     - `music` (`music.js`, `music-v2.js`) — requires TG storage channel for track index, playlists, and 1MB chunked audio bytes
     - `preferences` (`preferences.js`) — optional cloud sync over localStorage
3. **TGCloud Backend (`tgcloud/`)**:
   - Uses TGCloud isolate runtime (`sdk`, `sdk/db`, Drizzle SQLite tables in `tgcloud/schema.js`), Telegram Bot commands (`/gallery`, `/music`, `/done`, `/setcode`) in `tgcloud/handlers/message.js` & `channel_post.js`, hardcoded `STORAGE_CHANNEL_ID = -1006010068271`, and `APP_OWNER_ID`.
   - **Preservation rule**: Keep `tgcloud/` intact and isolated for the original Telegram Mini App deployment; do not require it in Android/standalone builds.

### 3.2 Browser Storage Audit (`localStorage`, `sessionStorage`, `IndexedDB`, `Cookies`, `FileReader`)
- **`sessionStorage`**: Not used anywhere.
- **`IndexedDB`**: Not used anywhere.
- **`Cookies`**: Not used anywhere.
- **`localStorage`**: Heavily used across every module with scope prefix `shytphone:user:<id>:` or `shytphone:guest:`:
  - Launcher & Widgets: `shytphone-launcher-layout-v3`, `shytphone-widget-todo-v2`, `shytphone-countdown-v1`, `shytphone-clock-widget-v1`, `shytphone-removed-home-apps-v1`, `shytphone-uninstalled-apps-v1`, `shytphone-recent-apps-v1`, `shytphone-phone-ui-v1`
  - Preferences sync: `shytphone-preferences-sync-v1`, `shytphone-preferences-backup-v1`
  - Notes: `shytphone-notes-v1`, `shytphone-notes-unsynced-v1`, `shytphone-notes-conflict-backup-v1`, `shytphone-notes-view-mode-v1`, `shytphone-secret-notes-passcode-v2-*`
  - To-Do: `shytphone-todos-v1`, `shytphone-todo-lists-v1`, `shytphone-todos-sync-v1`, `shytphone-todos-conflict-backup-v1`
  - Goals: `shytphone-goals-v1`, `shytphone-goal-tasks-v1`, `shytphone-goals-sync-v1`, `shytphone-goals-conflict-backup-v1`
  - Shyt Lyf: `shytphone-shyt-lyf-v1`, `shytphone-shyt-lyf-sync-v1`, `shytphone-shyt-lyf-conflict-backup-v1`
  - Sheesh's Lyf / 2: `sheesh-lyf-v1`, `sheesh-lyf-dirty-v1`, `sheesh-lyf-timer-v1`, `sheesh-lyf2-v1`, `sheesh-lyf2-dirty-v1`
  - Journal: `shytphone-claude-journal-local-v1`, `shytphone-claude-journal-conflict-backup-v1`
  - Records: `progress-records-v1`
  - Browser: `shytphone-browser-history-v1`, `shytphone-browser-bookmarks-v1`
  - Music / v2: `shytphone.music.v1.*`, `shytphone.music.v2.*`, `shytphone.music.mediaControls.v1`
  - Notifications & Quick Settings: `shytphone:simulated-notifications:v1:*`, `shytphone:simulated-quick-settings:v1:*`
  - Rumi Companion: `shytphone-companion-v2`, `shytphone-companion-options-v1`
  - Migration flag: `shytphone-account-storage-migrated-v1`
- **Risk in WebView / Android**:
  - WebView `localStorage` is bounded (~5–10 MB total), synchronous, vulnerable to origin changes (e.g., `file://` vs `https://localhost`), and easily overflows when storing base64 photos or audio!
  - **Solution**: Mirror structured JSON snapshots & key-value state into native Android **SQLite** + **DataStore/SharedPreferences**, and store large media binaries (Gallery photos, Music audio files, Journal images) in **app-private Android filesystem (`filesDir/media/`)** indexed in SQLite! Keep a unified `localStorage` hydration + migration bridge so all existing apps continue working seamlessly while surviving WebView origin updates and cache clears.

### 3.3 External Assets & CDN Dependencies
1. `https://telegram.org/js/telegram-web-app.js` in `web/index.html` and `web/omnitrix-lockscreen.html`.
2. `https://fonts.googleapis.com/css2?family=Chakra+Petch:wght@400;500;600;700&family=Rubik+Glitch&display=swap` in `web/omnitrix-lockscreen.html`.
3. `https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4` in `web/omnitrix-lockscreen.html` (**unused** — zero Tailwind utility classes exist in `omnitrix-lockscreen.html`).
4. `@import url('https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,500;12..96,700;12..96,800&display=swap');` in `web/css/sheesh-lyf.css`.
5. Browser quicklinks (`google.com`, `wikipedia.org`, `youtube.com`) in `web/index.html` and `web/js/app.js` (legitimate online Browser app feature — must show graceful offline state when offline).

### 3.4 Internet-Required vs Offline-Capable Features
- **Genuinely Requires Internet**:
  - In-app `Browser` loading external `http(s)://` websites.
  - Optional Telegram Cloud Sync (when running inside Telegram WebApp, or if user explicitly configures/uses web mode).
- **100% Offline-Capable After Conversion**:
  - Omnitrix Lock Screen & Local Profile/PIN Gate
  - Launcher, Widgets, Shyt Store, Settings, Tools/About, Recent Apps, Simulated Notification Shade, Rumi Companion
  - Notes & Secret Notes
  - To-Do & Home To-Do Widget
  - Goals, Shyt Lyf, Sheesh's Lyf, Sheesh's Lyf 2, Records (Syllabus, Marks, Revision Backlog, Custom Trackers)
  - Journal (Notebook Studio) including local image attachment & file storage
  - Gallery (importing/viewing/deleting local & SAF-picked photos in app-private storage)
  - Music & Music v2 (importing/managing/playing local & SAF-picked audio files, playlists, MediaSession)
  - Calculator, Clock
  - Full Backup Export & Import (`.json` / folder via Android SAF)

---

## 4. Target Android & Capacitor Architecture

### 4.1 Package & App Identity
- **App Name:** `Sheesh's Phone`
- **Application ID:** `com.awwsheeshh.sheeshsphone`
- **Min SDK:** 24 (Android 7.0) | **Target/Compile SDK:** 35 (Android 15)
- **Capacitor Version:** `@capacitor/core` / `@capacitor/android` v6.x (Java 17 compatible, no JDK 21 requirement)

### 4.2 Native Kotlin Layer (`android/app/src/main/java/com/awwsheeshh/sheeshsphone/`)
1. **`MainActivity.kt`**:
   - Extends `BridgeActivity`.
   - Registers custom plugins (`SheeshStoragePlugin`, `SheeshMediaPlugin`, `SheeshNativePlugin`).
   - Configures edge-to-edge / status bar & navigation bar colors, WebView settings (disables `setWebContentsDebuggingEnabled` in release builds), hardware back-button routing to `window.SheeshNavigateBack()`.
2. **`SheeshDatabaseHelper.kt` (`SQLiteOpenHelper`)**:
   - Database `sheeshphone.db` with versioned schema & safe `onUpgrade` migrations:
     - `kv_store (scope TEXT, k TEXT, v TEXT, updated_at INTEGER, PRIMARY KEY (scope, k))` — structured/scoped persistence backing all apps & `localStorage` recovery.
     - `app_snapshots (scope TEXT, feature TEXT, data TEXT, revision INTEGER, updated_at INTEGER, PRIMARY KEY (scope, feature))` — atomic versioned snapshots (`notes`, `todos`, `goals`, `shytlyf`, `sheeshlyf`, `sheeshlyf2`, `claude_journal`, `preferences`, `music_playlists`, `records`).
     - `security_settings (id INTEGER PRIMARY KEY, lock_enabled INTEGER, salt TEXT, pin_hash TEXT, iterations INTEGER, updated_at INTEGER)` & `note_pin_settings (...)` — local PBKDF2-SHA256 PIN storage for Omnitrix lock & Secret Notes.
     - `media_items (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT, filename TEXT, rel_path TEXT, mime_type TEXT, title TEXT, artist TEXT, duration INTEGER, size_bytes INTEGER, caption TEXT, created_at INTEGER)` — indexes Gallery photos, Music tracks, and Journal media stored in `filesDir/media/<kind>/`.
3. **`SheeshStoragePlugin.kt` (Capacitor Plugin)**:
   - SQLite CRUD (`getKv`, `setKv`, `removeKv`, `getAllKv`, `loadSnapshot`, `saveSnapshot`, `getSecurityState`, `savePin`, `verifyPin`, `clearPin`, `getNotePin`, `saveNotePin`).
   - **Android Storage Access Framework (SAF)**:
     - `pickFiles` (`ACTION_OPEN_DOCUMENT` / `OpenMultipleDocuments`) for importing photos (`image/*`), audio (`audio/*`), or backups (`application/json`).
     - `exportFile` (`ACTION_CREATE_DOCUMENT`) for saving JSON/Markdown/PNG backups to user-chosen location (Downloads/Drive/SD card).
     - `pickDirectory` (`ACTION_OPEN_DOCUMENT_TREE`) with `takePersistableUriPermission` for scanning/importing a user-selected music or photo folder!
   - Full **Workspace Backup Export / Import** (exports SQLite snapshots + KV store + metadata safely).
4. **`SheeshMediaPlugin.kt` (Capacitor Plugin)**:
   - Copies SAF-selected images/audio into app-private `filesDir/media/{gallery,music,journal}/`, extracts audio metadata (`MediaMetadataRetriever`: title, artist, duration, mimeType), computes safe URLs via Capacitor's file server / `content://` / base64 thumbnails, deletes files cleanly on delete.
5. **`SheeshNativePlugin.kt` (Capacitor Plugin)**:
   - DataStore/SharedPreferences small settings (`getPreference`, `setPreference`), native Haptics fallback, Share sheet (`Intent.ACTION_SEND`), Clipboard, Local Notification scheduling (`NotificationManager` + `POST_NOTIFICATIONS` permission on Android 13+), Device & Network connectivity status (`ConnectivityManager`).

### 4.3 Web Compatibility & Offline Runtime (`web/js/platform-bridge.js`)
- Loaded as the **first script** in `web/index.html` and `web/omnitrix-lockscreen.html`.
- Replaces blocking external `telegram-web-app.js` dependency:
  - If genuine Telegram WebApp is present (`window.Telegram?.WebApp?.initData` non-empty and `Serverless?.call` present), preserves Telegram mode untouched!
  - Otherwise, initializes **Standalone Offline-First Mode**:
    - Hydrates `localStorage` from native SQLite (`SheeshStorage.getAllKv`) before app scripts execute (or triggers live re-sync + safe reload if fresh install/origin migration recovered data from SQLite).
    - Intercepts `localStorage` mutations (debounced flush to SQLite `kv_store`) so data survives WebView cache clears or origin shifts.
    - Installs a local `window.Telegram.WebApp` compatibility shim (`ready`, `expand`, `BackButton`, `HapticFeedback`, `openLink`, `showAlert`, `showPopup`, `Serverless.call`) backed by local SQLite & app-private media!
    - Maps local user profile (`SheeshLocalProfile`, default `"Sheesh"` / local owner `id: 1`) so every app uses a consistent, non-guest local scope.
    - Makes Omnitrix Lock Screen **opt-in / user-configurable** in Settings & Access Manager (unlocked by default on clean install so the user lands directly in Sheesh's Phone offline, with one-tap enable/set 4-digit PIN to activate the full Omnitrix dial lockscreen!).
    - Adds native **Import Photos** button in Gallery, **Import Audio / Import Music Folder** buttons in Music & Music v2, **Backup & Restore** section in Settings, and **Offline Banner / Graceful Fallback** in the Browser app.

---

## 5. Phased Migration Checklist

- [x] **Milestone 1:** Complete source migration from `Shytphone` (`main`) to `Sheesh-s-phone` (`arena/e1f2178d-sheesh-s-phone`), exact diff verified, 138/138 tests passing.
- [x] **Milestone 2:** Technical audit, dependency map, and Android architecture plan (`docs/MIGRATION_AUDIT.md`).
- [ ] **Milestone 3:** Remove external CDN blockers, bundle fonts locally, add `web/js/platform-bridge.js` (Telegram isolation + local offline Serverless runtime + local profile + SQLite/storage abstraction), adapt Notes/Shyt Lyf/Gallery/Music/Music v2/Access/Browser for offline-first standalone operation without breaking Telegram compatibility.
- [ ] **Milestone 4:** Add Capacitor 6 configuration (`capacitor.config.json`, `package.json` Capacitor dependencies, web asset build/sync script) and generate/configure native Android project (`android/`) with `com.awwsheeshh.sheeshsphone`, app name `Sheesh's Phone`, adaptive launcher icon, splash screen, permissions, status bar, keyboard & back-button handling.
- [ ] **Milestone 5:** Implement native Kotlin plugins (`SheeshDatabaseHelper.kt`, `SheeshStoragePlugin.kt`, `SheeshMediaPlugin.kt`, `SheeshNativePlugin.kt`) for SQLite persistence & migrations, Android Storage Access Framework (SAF) file/folder import & export, app-private media storage, DataStore/SharedPreferences, native share/clipboard/haptics/notifications.
- [ ] **Milestone 6:** UI & functional compatibility pass across all 18 apps (including Rumi companion, Omnitrix lockscreen, Gallery local import, Music/Music v2 local audio import & offline playback, Backup/Restore in Settings, Browser offline state).
- [ ] **Milestone 7:** Comprehensive automated tests (unit + JSDOM integration tests for offline bridge, SQLite adapter, SAF flows, back button, all mini-apps, plus Android Kotlin/Gradle unit tests) and reproducible build documentation (`docs/ANDROID_BUILD.md`).
- [ ] **Milestone 8:** GitHub Actions Android CI/CD workflow (`.github/workflows/android-build.yml`) producing Debug APK, Release APK (when signing secrets provided), and AAB artifacts, verified via live CI run.
