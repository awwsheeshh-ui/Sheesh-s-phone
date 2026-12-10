# Journal 2

Journal 2 is a **separate copy** of Journal (`#claudeJournalView`). Journal is not
touched; both live side by side and share no pages, keys or endpoint.

| | Journal | Journal 2 |
|---|---|---|
| View | `#claudeJournalView` | `#journal2View` |
| Tile | `data-open="journal"` | `data-open="journal2"` |
| Scripts | `claude-journal*.js` | `journal2.js`, `journal2-editor.js`, `journal2-assets.js` |
| Styles | `journal.css` | `journal2.css` (shared `.jr-*` rules still come from `journal.css`) |
| Globals | `ShytphoneClaudeJournal` | `ShytphoneJournal2` (+ `…Core`, `…Art`) |
| Endpoint | `claude_journal` | `claude_journal2` |
| Table / snapshot feature | `user_claude_journal` / `claude_journal` | `user_claude_journal2` / `claude_journal2` |
| Device keys | `shytphone-claude-journal-*` | `shytphone-journal2-*` |

Photos still go through the shared `journal_media` endpoint. Journal 2 does not
register the Rumi note/report hooks; Rumi keeps writing to Journal.

## What changed from Journal

1. **Covers.** 24 covers (the original 8 plus 16 new) and optional cover text
   (up to 16 characters, e.g. `2027`, `JUNE`) in one of three fonts. Text colour
   follows the cover colour. Stored on the book as `cover`, `coverText`,
   `coverFont`. "Edit cover & text" is in the journal's menu.
2. **Default page.** Creating a journal ends with choosing a page style; it is
   stored as `book.defaultPage` and every new day opens with it. A single day can
   use another style ("Page style (this day only)"); the next day is back to the
   default. "Set as default page" (page menu) or "Default page style" (journal menu)
   changes the default.
3. **One Create Page screen.** The Customize / Paper / Templates tabs are gone.
   The preview is followed by the Customize options, then Paper, then Templates.
4. **Days.** A Journal 2 book has `daily: true` and `startDay` (the Monday of the
   week it was created). It opens on this week's Monday. Pages carry `day`
   (`YYYY-MM-DD`). A day nobody has written on is only a draft (`J.draft`) and is
   saved with the first change. Flipping back stops at `startDay`.
5. **Page turn.** Next/previous (button or swipe) folds the page from the spine
   (from the top when the journal's scroll direction is vertical). Disabled under
   `prefers-reduced-motion`.
6. **Page number and day.** `book.mark = {on, num, day, fmt, pos, size, color}`
   is drawn into every page (also in the widget and PNG export). Page number is
   the number of days since `startDay` plus one. Position is one of six spots.

Books made by Journal 2 are `daily`. Books without `daily` behave exactly as in
Journal (sequential pages, "New Page" card).
