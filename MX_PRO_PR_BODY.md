## Add MX Pro (local video player)

A new **MX Pro** app rebuilt from a recording of MX Player: Local / Video / Search tabs, folder grid with NEW badges, Local History, the View-mode and Sort sheet, quick-access tools (playlists, music, cleaner, privacy, recycle bin, theme), and a full player with gestures, speed ruler, aspect modes, equalizer, stereo modes, subtitles, bookmarks, cut, sleep timer, A-B repeat, lock, PiP, and the complete Settings tree.

Online features are excluded: ads, premium, Fatafat, Downloads, network/URL streams, Local Net, Cloud Drive, File Transfer, Status Saver, sign-in.

### Changes
* New: `web/js/mx-pro-core.js`, `web/js/mx-pro.js`, `web/js/mx-pro-player.js`, `web/css/mx-pro.css`, `web/assets/logos/mx-pro.svg`, `docs/MX_PRO.md`
* Wiring: `web/index.html`, `web/js/app.js`, `web/js/logos.js`
* Backup: new `MxProBackupModule` (`mxpro`, priority 47) + registry entry + id list + `docs/BACKUP_ARCHITECTURE.md` row + Kotlin round-trip test
* Tests: `tests/mx-pro-core.test.js`, `tests/mx-pro-integration.test.js`

### Notes
* Videos are added with the file/folder pickers and stored in IndexedDB; they are not part of the JSON backup, only settings/history/playlists/bookmarks are.
* HW/HW+/SW decoder choice is stored and shown but the web view always uses the platform decoder.
* The Kotlin test was written to mirror the existing `records` test but could not be run in the authoring sandbox (no Gradle). Please let CI run it.

### Verification
* `node --test tests/mx-pro-core.test.js tests/mx-pro-integration.test.js` → 18/18; `node scripts/check.mjs` OK.
* Driven in real Chromium (412×915, touch) with generated WebM/OGG files: import with folders, thumbnails and metadata, view sheet and all sort keys, folder → player, tap/hide controls, speed panel and long-press speed ruler, swipe seek, volume, aspect toggle, lock/unlock, A-B repeat, mute, equalizer presets, stereo mode, SRT subtitles, information, display settings tabs, resume + FAB + history, settings pages, playlist, delete → recycle bin. No console errors.
