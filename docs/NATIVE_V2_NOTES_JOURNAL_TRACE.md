# Native v2 — Notes and journals trace (partial)

Baseline: `aca81ab0dbca5efdbbb2d5d66a6b44ef9eb9743b`. Source observations and selected existing Node tests are not a complete audit or evidence of a successful native migration, Android notification, or archive restore. The host and each standalone package have separate data ownership.

## Notes Pro

- `web/js/notes-pro.js`, `notes-pro-core.js` and `notes-pro-doodle.js` implement list, notebook, editor, settings, trash and doodle flows. Blocks include headings, paragraph, lists, checkbox, divider, image, table, audio and file; formatting, undo/redo, attachments, reminders, lock, search and share require separate interaction and data checks. Legacy Notes remains a separate entry and `com.awwsheeshh.notes` has independent package storage.
- Notes Pro keeps an account/guest-scoped `shytphone-notes-pro.store` and separate `shytphone-notes-pro.media.<id>` values. Media references in both active notes and trash are considered by its cleanup code; a migration must preserve references and bytes, including deleted-but-recoverable notes, and avoid cleanup until migration is verified. Saves are debounced; also consider writes pending in the native KV mirror.
- The host `NotesBackupModule` requests its snapshot and KV prefixes including `shytphone-notes`, and exports optional native note PIN metadata. This is a source-level route into the backup machinery, **not proof** that every WebView write or attachment is captured and restored. Scope mapping and pending writes need end-to-end fixtures. Notes Pro's own lock/settings and legacy native PIN handling must each be traced independently; do not assume they are the same credential, that all note content is encrypted, or that user access can be recreated by resetting a PIN.
- Reminder timestamps are stored with notes; code calls Capacitor Local Notifications when available and also checks due reminders on load. Preserve permissions, existing notification identifiers, denial behavior, rescheduling and current privacy behavior. Device tests must establish actual delivery, including app restarts and reboot.

## Manual Journal and Journal 2

- `claude-journal.js` and `journal2.js` are distinct implementations with separate scoped local and conflict-backup keys and `claude_journal` / `claude_journal2` endpoints. Journal 2 has day-based books, cover text and its own editor. Existing records can contain legacy fields; never collapse both journals into a new store without preserving the original identities, page ordering and content.
- Their local copies and remote revision-aware sync retain unsynced edits on failure or conflict and provide an explicit conflict-backup path. Limits, generation counters, concurrent editing, local-only operation and user choice during conflict resolution are observable behavior; test each old-to-new transition, rather than silently choosing one side.
- Pages can reference separately stored `journal_media` IDs as well as inline/legacy content. A successful migration requires content **and** image bytes, drawing strokes, layout, object links, legacy fields and independently restorable conflict copies. JSON/Markdown writing export is a distinct feature from `.sheeshbackup`; its exact media semantics must be verified, not inferred from its button label.

## Autonomous Journal

- `autojournal-engine.js` separates scoped real and demo namespaces and reads habits, goals, todos, plans, Re-Focus sessions and tracker records through source APIs or storage fallbacks. It guards unavailable sources, waits for Goals hydration, and refreshes on events, visibility and day boundaries. A source that is temporarily unavailable must not be interpreted as the user deleting its history.
- Generated page content is built from underlying source data and combined with a persisted editable layer. Edits, generated-source mappings, timezone/week settings, dirty/sync state, import/export and real-versus-demo separation all need fixtures. The engine has its own JSON export; host backup module coverage and optional cloud sync should be validated against old installations, not assumed from the UI.
- No native automatic journal implementation, worker scheduling or migration exists in this branch. Moving generation to WorkManager later must preserve consent, edit merging and real offline behavior; the current web timers do not by themselves establish OS-level background execution.

## Required evidence (all open)

- [ ] Trace every Notes and journal screen, gesture, format, attachment kind, shortcut, setting, lock and route; compare host, older versions and standalone Notes separately.
- [ ] Use synthetic notes and journals containing mixed-format blocks, media, drawings, trash, reminders, locks and conflict copies. Verify old install → upgrade and old archive → restore; retain original data until all object relationships and file bytes are verified.
- [ ] Test offline edits, stale revisions, conflict choice, delayed writes, process kill, inaccessible attachments, full storage, account changes and retry without duplicate or cross-account data.
- [ ] Verify autonomous generation and saved edits for missing/late source hydration, DST, time-zone changes, midnight, demo isolation, sync, scheduling and app restart; do not fabricate source activity.
- [ ] Test device permission denial/revocation, reminder delivery, screen rotation, IME, accessibility, drawing/stylus input and export behavior on supported Android versions.

## Legacy test evidence

Nine existing files covering Notes Pro, manual journals, journal media and Autonomous Journal were run with `node --test`: **79 passed, 0 failed**. They exercise the current legacy code, often with mocks; they do not establish Android/device parity or migration safety.
