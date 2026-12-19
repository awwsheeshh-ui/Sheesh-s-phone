# Music Pro 1.1.0 — premium redesign, fixed bottom bars, track deletion

## What users get
- Fixed layout: mini player + navigation always stay at the bottom (above the Android navigation area); only the page scrolls.
- Home greeting removed; compact header with search + settings; sections only show when they have content.
- New action-sheet system for every three-dot menu (track, album, artist, playlist, folder, library, Now Playing).
- Delete a track or remove it from the library — single or multi-select (play, queue, playlist, favorite, remove, delete; select/deselect all).
- Redesigned Now Playing, mini player (swipe to change track), playlists and settings; artwork-based ambient colours; animations that respect reduced motion.

## Technical notes
See `docs/MUSIC_PRO.md` ("1.1.0"). Native changes: `MusicLibraryPlugin.deleteTracks`, `MainActivity` insets + activity-result forwarding, manifest `WRITE_EXTERNAL_STORAGE` (maxSdk 28).
Release: `music-v2-standalone/version.json` → 1.1.0 / versionCode 6 (Music Pro app update through Shytstore; no full Sheesh's Phone update needed).

## Testing
- `npm run check` and `npm test`: 665 tests, all passing (8 new in `tests/music-pro-premium-ui.test.js`).
- Chromium (Playwright) run of the real UI at 390×844 and 360×640 with a mocked Android bridge: dock bottom == viewport bottom; selection, partial delete, delete-playing-track, settings, playlist, all four visualizers.
- NOT run: Gradle/Kotlin build and a real Android device (no Android SDK here) — CI builds the APK; MediaStore deletion on-device still needs a manual check on Android 10, 11+ and 13+.
