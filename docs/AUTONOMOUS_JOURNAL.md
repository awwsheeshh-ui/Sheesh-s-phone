# Autonomous Journal

A self-maintained, hand-drawn bullet journal that lives **inside the Journal app** (opened from Journal 2's home
screen: the "Autonomous Journal" card and the ⋯ menu). It is an independent subsystem: the Personal Journal
(`claude_journal2`, `shytphone-journal2-*`, books, pages, attachments, stickers, cloud sync) is never read, written
or replaced.

No text is generated. Every label is a field name and every number comes from a source record; a missing source is
drawn as an explicit "unavailable" note.

## Files

| File | Role |
|---|---|
| `web/js/autojournal-core.js` | Pure logic: timezone-aware dates, source normalisation, idempotent ingest, statistics, renewal, edit layer, demo generator |
| `web/js/autojournal-pages.js` | Page builders (9 page types) -> independent elements with stable ids |
| `web/js/autojournal-art.js` | SVG hand-drawn renderer (wobbly double-pass pen, hatched bars, doodles, graphs) |
| `web/js/autojournal-engine.js` | Update engine, storage namespaces, edits, sync, Demo Studio sandbox, export/import |
| `web/js/autojournal.js` | Notebook UI, editor tools, Demo Studio, settings |
| `web/css/autojournal.css` | Notebook look |
| `tgcloud/endpoints/autonomous_journal.js`, `tgcloud/schema.js` | Cloud sync of **manual edits only** (`user_autonomous_journal_pages`, additive) |
| `android/.../backup/BackupModulesBuiltin.kt` | `AutonomousJournalBackupModule` (`autonomous_journal`) |

## Sources (read-only)

| Source | Read through | Fields used |
|---|---|---|
| Habits (Lyf Pro) | `ShytphoneHabits.list()`, fallback `shytphone-shyt-lyf-v1` | schedule, start/deadline, `entries[]` -> complete / incomplete / unmarked (same rules as `SheeshLyfProCore.habitState`; unmarked is never counted as incomplete) |
| Goals (Lyf Pro) | `ShytphoneGoals.all()`, fallback `shytphone-goals-v1` | title, created, start/target date, done, progress, milestones, subgoals, `progressHistory`; the engine also records its own dated observations of `progress` |
| To-do (Lyf Pro) | `ShytphoneTodos.list()`, fallback `shytphone-todos-v1` | title, created, due, completed, completedAt (falls back to `updated`) |
| Plans (Lyf Pro) | `shytphone-shyt-lyf-v1` `.plan` | title, date, time, minutes, done |
| Tracker | `progress-records-v1` (Syllabus Tracker) | chapter completion events (`done`, `at`); seeded `demo:true` chapters are skipped |
| Study (Re-Focus) | `ShytphoneRefocus.snapshot()`, fallback `shytphone-refocus-v1` | sessions `{id,start,end,tag,focusMs,completed,offMs,breaks}`, daily goal `goalMin` |

All keys are account scoped (`shytphone:user:<id>:` / `shytphone:guest:`). Nothing is scraped from the UI.

### What Re-Focus does and does not record
* Sessions finished **before** this feature have no break data. Pages show "Break data not recorded" instead of zero.
  Re-Focus now stores `offMs` (break + pause time) and `breaks` on every new saved session.
* Re-Focus keeps only the **current** daily goal. The journal observes it and keeps a dated history, so target
  vs achieved is exact from the first time the goal was seen. Before that, the earliest observed goal is used.
* Subjects are the session **tag**. Biology / Physics / Chemistry get fixed colours; any other tag gets its own colour.
* A session belongs to the day it started, in the configured timezone.

## Storage (`<scope>shytphone-autojournal-v1:*`)

| Key | Content |
|---|---|
| `meta` | settings of the ledger: habit meta, goal meta + observations, source status, `loc` (record -> month chunk), study-target history, anchor date |
| `facts:YYYY-MM` | one chunk per month: habit day states, tasks, plans, sessions, tracker events (keyed by source id) |
| `idx:YYYY-MM` | page headers for that month (`id,type,from,to`) |
| `edit:<pageId>` | the user's layer for one page (see below) |
| `settings`, `sync`, `rev:<pageId>`, `conflict-backup:<pageId>` | timezone / week start, sync bookkeeping |

Pages are **not stored**: they are rebuilt from facts when opened (lazy; only the open page is built). A 730-day
journal is ~25 month chunks + ~25 index keys; the biggest key stays well under 250 kB.

Page ids are deterministic: `overview:YYYY-MM-DD`, `todo:YYYY-MM-DD`, `week:<week start>`,
`habits|goals|plans|study|monthrev:YYYY-MM`, `year:YYYY` - so a page can never be created twice.

## Update engine

`ingest()` keys every record by its source id and rewrites a chunk only when the record's hash changed:

* running twice writes nothing (idempotent);
* edits update only the affected chunk; a cleared habit mark becomes *unmarked* again;
* a source that cannot be read is flagged unavailable and its facts are left untouched;
* a record deleted in an available source is flagged `removed`; history stays on past pages.

`runNow()` is triggered at app start, on `shytphone-data-changed` and `shytphone-refocus-changed`, on visibility /
online, by a midnight timer in the configured timezone and by a 5-minute day-change check. It also runs
`ensurePages()`, which creates any missing page header from the anchor (first data / first run, max 5 years back) up
to today - so launching after weeks away recovers every missing day, week and month without duplicates, and previous
pages are never replaced. Because Android may stop the WebView, updates happen whenever the app is running and are
recovered on next launch (there is no native background worker).

## Manual edits

Generated elements are never persisted. The user's layer is
`{ els: {id: element | tombstone}, mods: {id: {dx,dy,sx,sy,color,text,genText,hidden | reset}} }`:

* **source-generated** - recomputed on every render;
* **user-created** (`els`) - pen strokes, markers, text, stickers, tables, graphs;
* **user-modified** (`mods`) - moves/resizes are stored as a *delta / scale* so a data refresh still changes the
  value underneath; recoloured, retitled or removed generated elements keep that change.

Automatic updates only change facts, so they can never erase an edit. If a retitled heading's generated text later
differs, the page shows a "differs from source" badge. **Restore generated layout** needs confirmation and can keep
or discard the user's own additions. Undo/redo is per page (60 steps). Sync merges per element (newest wins) and keeps
a `conflict-backup` of both sides.

## Renewal

Weekly page: from/to explicit, Monday (or Sunday) start, seven day records. Monthly set: habit tracker, goals,
plans & tracker, study journal, monthly review - generated with `monthLength()` (leap years, 28-31 days).

## Demo Studio

`Demo Studio` generates a seeded simulation (30 / 90 / 180 / 365 / 730 days; scenarios Mixed, Steady,
Slump & recovery, Exam crunch) with habits (complete / incomplete / unmarked), goals (on time / delayed / open),
daily tasks, plans, study sessions with subjects and breaks, busy/quiet weeks and empty days. It is ingested through
the same pipeline into `<scope>shytphone-autojdemo-v1:*`. The time machine only changes the "as of" date. The sandbox
never calls a source API, never writes real keys, never syncs, and is excluded from backups. Reset removes only the
demo namespace.

## Backup

`AutonomousJournalBackupModule` (`autonomous_journal`, priority 46) exports every key with the scope-stripped prefix
`shytphone-autojournal-v1:` and rejects imported keys outside that namespace. Existing module payloads and prefixes
(`journals`: `claude-journal`, `shytphone-journal`) are unchanged. The in-app JSON export/restore only accepts known key shapes.

## Tests

`tests/autojournal-core.test.js`, `-engine.test.js`, `-endpoint.test.js`, `-integration.test.js`; run with `npm test`.

## Limits

* Reference images were not available to the implementer; the look follows the written brief.
* Break/pause data exists only for sessions saved after the Re-Focus change.
* The standalone Re-Focus APK keeps its own storage, which the main app cannot read.
* Habit dates are the device's local dates; the journal timezone only decides "today" and session days.
