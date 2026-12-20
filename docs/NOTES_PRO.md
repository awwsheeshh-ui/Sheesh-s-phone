# Notes Pro

A second notes app on the home screen, modelled on the reference screen recording. The classic **Notes** app is untouched; Notes Pro has its own data and can import from it.

## Files

| File | Role |
| --- | --- |
| `web/js/notes-pro-core.js` | Pure logic (no DOM): block model, slash commands, sanitizer, store normalizer, sorting/filtering, numbering, legacy import, PIN hashing, doodle maths. Unit tested in plain Node. |
| `web/js/notes-pro.js` | The app: list, editor, menus, sheets, settings, trash. Public API `window.ShytphoneNotesPro` (`open`, `close`, `back`). |
| `web/js/notes-pro-doodle.js` | Doodle editor (`window.NotesProDoodle`). |
| `web/css/notes-pro.css` | Styles; every class is `np-` / `nd-` prefixed. |
| `web/assets/logos/notes-pro.svg` | Logo, registered in `web/js/logos.js` as `notes-pro`. |

## What it does (per the reference)

* **List**: collapsing "Notes" title and count, chips (notebooks drawer, All notes, Favourites, Audio summaries), the *Turn on Auto sync* banner (Dismiss / Turn on), collapsible **Pin** and **Other** card groups with thumbnails, yellow ＋ button, search, ⋮ menu (Select, grid/list, sort, Recently deleted, Settings). Long-press lifts a row: drag to reorder, or release to enter select mode (Pin / Favourite / Move / Delete).
* **Editor**: meta line (`dd/mm/yyyy, h:mm am | characters | notebook`), Title/Subtitle/Heading/Body/Note paragraph styles, bulleted / numbered / to-do lists with indent, undo/redo, Done, share, tap-to-edit.
* **Slash menu**: type `/` (anywhere after a space or at line start) for *Recently used* plus the full list: styles, lists, indent, alignment, divider, table, photos, doodle. Typing after `/` filters.
* **Format panel** (`Aa`): paragraph style, bold/italic/strike, highlight and text colours, underline, lists, indent, alignment, four divider styles, font, size (30–12), colour ring. Selecting text shows the quick bar (Bold, Background, Underline, Wavy, Text colour).
* **Add sheet** (＋): Photos, Camera, Doodle, Spreadsheet, Files, Scan documents (camera + contrast filter).
* **Tables**: grid with row handles, column handle, Enter/Tab navigation, cell colours and B/I/U/S bar.
* **Doodle**: ballpoint, pen, pencil, highlighter, eraser (stroke / precise / erase all) with width, opacity, tip sharpness, pressure, straight-line; colour picker (Grid and Ring); text boxes; region capture (rectangle / freehand / oval) with Insert; photos. Saved doodles are cropped, inserted into the note and **re-editable** by tapping them.
* **⋮ menu**: Find (highlighted matches, prev/next), Pin, Favourite, **Skins** (6 colours × lines / grid / dots), Set reminder, Share, Move, Lock (PIN), Add to Home screen (not supported yet, shows a message), Settings, Delete.
* **Settings**: Cloud sync for Notes, Manage notifications, Slash commands toggle, Import from Notes, Recently deleted (30 days), version, About, Privacy.
* **Voice notes**: the mic records audio (needs `RECORD_AUDIO`, added to `AndroidManifest.xml`) and inserts a playable audio block; those notes appear under *Audio summaries*.

## Deliberately different from the reference

* No AI features. The repository removed AI on purpose (`tests/ai-removal.test.js`), so the wand button opens offline quick tools (date/time stamp, tidy empty lines, upper/lower case, word count) and the "AI Image" / "AI Writer" actions are not present.
* "Cloud sync" turns on a flag that marks notes as covered by Sheesh Backup; there is no separate cloud service.
* "Add to Home screen" for a single note needs launcher support that does not exist yet.

## Data and backup

All keys are account-scoped like the rest of the phone (`shytphone:user:<id>:` / `shytphone:guest:`) and start with `shytphone-notes-pro.`:

* `shytphone-notes-pro.store` – notes, notebooks, trash, settings (JSON).
* `shytphone-notes-pro.media.<id>` – images, doodles (with editable strokes), files and voice notes.

`NotesBackupModule` exports every key whose name starts with `shytphone-notes`, so Notes Pro is already inside Sheesh Backup (SQLite `kv_store` mirror → backup). No new module or snapshot feature is needed. `tests/notes-pro-integration.test.js` asserts that the prefix match still holds.

Photos are downscaled to 1280 px JPEG, files over 1.2 MB and voice notes over ~2.8 MB are refused to keep the store small. Locked notes use a salted PBKDF2 PIN hash (the PIN itself is never stored).

## Tests

* `tests/notes-pro-core.test.js` – logic (13 cases).
* `tests/notes-pro-integration.test.js` – wiring, backup prefix, permission, no remote code, every reference tap target present.

Run: `node --test tests/notes-pro-core.test.js tests/notes-pro-integration.test.js`
