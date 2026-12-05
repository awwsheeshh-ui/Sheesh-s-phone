# Claude Journal storage

Claude Journal is a **separate app** from Journal (Notebook Studio). Both are
installed at the same time and appear as their own home-screen tiles. They share
no storage, no globals and no endpoint, so nothing done in one can overwrite the
other.

| | Journal (Notebook Studio) | Claude Journal |
|---|---|---|
| View | `#journalView` | `#claudeJournalView` |
| Tile | `data-open="journal"` | `data-open="claudeJournal"` |
| Scripts | `journal-studio.js` | `claude-journal.js`, `claude-journal-editor.js`, `claude-journal-assets.js` |
| Styles | `journal-studio.css` | `journal.css` (scoped to `#claudeJournalView`) |
| Globals | `window.ShytphoneJournalStudio` | `window.ShytphoneClaudeJournal` (+ `…Core`, `…Art`) |
| Endpoint | `journal` | `claude_journal` |
| Table | `user_journal` | `user_claude_journal` |
| Device keys | `shytphone-journal-studio-local-v1`, `shytphone-journal-local-v1` | `shytphone-claude-journal-*` |

## Page records

The front end calls the authenticated `claude_journal` endpoint through
`Telegram.WebApp.Serverless.call`.

- The endpoint takes the Telegram-verified user from `ctx.initData.user` and
  enforces the same central access gate as every other endpoint (`requireUser`).
- The authoritative snapshot is stored in `user_claude_journal`, keyed by
  Telegram user ID. The `journal` endpoint and `user_journal` are never read or
  written by this app.
- Writes use `expectedUpdatedAt` compare-and-swap through `saveLegacy`, so a
  stale device cannot silently overwrite a newer cloud snapshot.
- Validation mirrors the Journal endpoint: at most 500 entries, 850 000
  serialized characters, and the same per-page limits.
- The browser keeps a device copy of unsynced edits
  (`shytphone-claude-journal-local-v1`) and offers a JSON export. If it differs
  from the cloud, the user must choose a copy; the other copy is backed up first
  under `shytphone-claude-journal-conflict-backup-v1`.

## Pages from other sources

The snapshot holds pages and books (`kind: 'page'` / `kind: 'book'`). Entries
that carry the older `design` / `objects` / `strokes` shape are **rendered** for
display and rewritten in the current shape only when edited — the converters are
kept for display only.

Unlike a replacement build, this app does **not** import the Notebook Studio
device cache. That cache belongs to the other app and moves no data between the
two.

## Page images

Images use the same rules as Journal, because the endpoints share the media
store:

1. The browser scales an image and JPEG-compresses it.
2. Inline images stay inside the page JSON and are bounded by the per-page limit
   above. Uploads through the authenticated `journal_media` endpoint are
   available to any unlocked account.
3. Page JSON references media by ID; the endpoint checks owner and media ID
   before returning bytes.

## Deployment

`user_claude_journal` is declared in `tgcloud/schema.js` and is created by
`tgcloud migrate --safe`. The addition is purely additive: no existing table,
column or row is changed, so Journal data is untouched by the migration.
