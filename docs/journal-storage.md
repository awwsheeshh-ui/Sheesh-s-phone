# Journal Notebook Studio storage

## Page records

The Journal front end calls the authenticated TGCloud `journal` endpoint through `Telegram.WebApp.Serverless.call`.

- The endpoint takes the Telegram-verified user from `ctx.initData.user`.
- The authoritative snapshot is stored in `user_journal`, keyed by Telegram user ID.
- Writes use `expectedUpdatedAt` compare-and-swap through `saveLegacy`, so a stale device cannot silently overwrite a newer cloud snapshot.
- Successful saves continue through the existing `journal_entries` normalized projection.
- The browser keeps a local cache and a JSON export/import path. If local and cloud versions differ, the user must choose a copy; the other copy is backed up before replacement.

## Page images

Images are not embedded as base64 in the Journal page snapshot.

1. The browser scales an image to a maximum 1200 px edge and JPEG-compresses it.
2. The authenticated `journal_media` endpoint validates the data URL and enforces a 900 KiB upload cap and a 300-image per-user cap.
3. The endpoint uploads bytes with TGCloud SDK `InputFile` and Telegram Bot API `sendPhoto` to the configured `STORAGE_CHANNEL_ID`.
4. The `journal_media` SQLite table stores the verified owner ID, Telegram `file_id`, storage-channel message ID, MIME type, size and timestamp.
5. Page JSON stores only the numeric media ID. On display, the endpoint checks both media ID and verified owner before resolving the Telegram file bytes.
6. Deletion checks ownership, deletes the Telegram storage-channel message, and then removes its database index row.

Reusable base64 validation and conversion helpers live in `tgcloud/lib/journal-media.js`.

## Deployment

Schema and code deployment are deliberately separate in TGCloud:

1. Deploy the modules and Mini App files with `tgcloud push`.
2. Review and apply the additive `journal_media` table/index migration with `tgcloud migrate --safe`.

The repository's main-branch deployment workflow runs checks, pushes the project and applies safe migrations.

## Privacy and limits

- Endpoint access uses Telegram Mini App's verified identity; database reads and deletes are owner-scoped.
- The client receives media IDs and image bytes only after an authenticated endpoint call. Raw Telegram `file_id` values stay server-side.
- This is access-controlled storage, not end-to-end encryption. Journal page JSON is stored in the TGCloud database, and storage-channel administrators may be able to access uploaded media. Do not treat it as a vault for passwords or highly sensitive secrets.
- The current browser cache is localStorage. Export backups before clearing app data or switching devices.

## Manual release checks

- Confirm the bot can post to the configured storage channel.
- In Telegram on Android, create a notebook, create several pages, add text and an image, leave the page and reopen it.
- Confirm the image reloads from Telegram storage on another page open.
- Duplicate a page, delete one copy, and verify the other copy's image still works.
- Delete the final page/object referencing an image and confirm the media record/message is removed.
- Simulate a stale local version and confirm both conflict choices preserve a backup.
