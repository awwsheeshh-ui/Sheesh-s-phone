## Add Notes Pro

Adds a new **Notes Pro** app to the home screen, rebuilt from the reference screen recording: collapsing list with Pin/Other groups, block editor with the `/` menu, Format panel, tables, to-dos, divider styles, skins, find, reminders, locked notes, voice notes and a full doodle editor (pens, eraser modes, Grid/Ring colour picker, text, region capture, re-editable saves).

The classic Notes app is unchanged. Notes Pro keeps its own data and has an **Import from Notes** action.

### Changes
* New: `web/js/notes-pro-core.js`, `web/js/notes-pro.js`, `web/js/notes-pro-doodle.js`, `web/css/notes-pro.css`, `web/assets/logos/notes-pro.svg`, `docs/NOTES_PRO.md`
* Wiring: `web/index.html` (tile, view, assets), `web/js/app.js` (open/close/back), `web/js/logos.js`, `web/js/notification-shade.js`
* Android: `RECORD_AUDIO` + `MODIFY_AUDIO_SETTINGS` permissions for voice notes
* Tests: `tests/notes-pro-core.test.js`, `tests/notes-pro-integration.test.js`

### Backup
Keys are `shytphone-notes-pro.*`, already covered by `NotesBackupModule` (prefix `shytphone-notes`). No new backup module; a test pins the prefix.

### Not included, on purpose
* AI features (removed from this repo): the wand opens offline quick tools instead.
* "Add to Home screen" for a single note (needs launcher support).
* A standalone Android build/Shytstore package for Notes Pro.

### Verification
* `node --test tests/notes-pro-core.test.js tests/notes-pro-integration.test.js` → 20/20 pass; `node scripts/check.mjs` OK.
* Driven in real Chromium at 412×915 (touch): create/edit, slash menu, to-dos, numbered lists, table (rows, Tab/Enter), divider styles, Format panel, skins, find, undo/redo, doodle (pens, eraser, picker, capture, save into note), select mode, long-press drag reorder, search, drawer, settings, lock/PIN, delete → Recently deleted, reload persistence, back handling. No console errors.
* Five existing tests (`autojournal-engine`, `ci-workflows`, `music-pro-release-catalog`, `music-upgrade-signing`, `sanitizer`) fail identically on the untouched repo in a sandbox without dependencies; jsdom suites could not be run here, so please let CI run them.
