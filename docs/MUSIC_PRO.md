# Music Pro

Music Pro replaces both **Music** (`music.js`) and **Music v2** (`music-v2.js`). The phone launcher now has a single
music app, *Music Pro*. The standalone Android module (`music-v2-standalone`, package `com.awwsheeshh.musicv2`) keeps
its package id so installed copies update in place; only its display name and web bundle changed.

## Architecture

| File | Responsibility |
|------|----------------|
| `web/js/music-pro-core.js` | Pure logic with no DOM: format detection, tag/artwork extraction, legacy migration, history + statistics, queue model, playlist helpers, duplicate detection, artwork matching, generated covers. Unit-tested in Node (`tests/music-pro-core.test.js`). |
| `web/js/music-pro.js` | Engine: library loading, playback (two `<audio>` elements for crossfade / gapless), Web Audio graph (EQ + analyser), artwork pipeline, history, playlists, import, migration, **the only media-session owner**. Exposes `window.__MusicPro`. |
| `web/js/music-pro-visualizers.js` | The four switchable stages (cassette, sound wave, vinyl, classic). Pure view: never touches audio, queue or position. |
| `web/js/music-pro-ui.js` | Home · Library · Search · Playlists · Now Playing, sheets, cover cropper. Public API `window.ShytphoneMusicPro` (and the alias `window.ShytphoneMusic` used by the notification shade). |
| `web/css/music-pro.css` | Dark/light themes, accent colour, stage styling. |

Backend is unchanged in spirit: the same `music` endpoint, the same Telegram/local storage, the same
`music_playlists` snapshot. `tgcloud/endpoints/music.js` now keeps the optional playlist fields
(`description`, `pinned`, `updatedAt`, `color`, `hasCover`); older clients omit them and old rows load unchanged.
`platform-bridge.js` honours an optional `limit` (≤ 500) so large libraries load in few requests.

## Data migration

Both old apps already used the **same tracks and the same server-side playlist snapshot**, so uploaded music, Telegram
references and playlists need no copying and cannot be duplicated. Only client-side state differed:

| Old key | Meaning | Music Pro key (`shytphone.music.pro.*`) |
|---------|---------|-----------------------------------------|
| `shytphone.music.favs.v1` (Music) / `shytphone.music.v2.liked` | favourites | `favs` (set union, no duplicates) |
| `shytphone.music.recent.v1` / `shytphone.music.v2.recent` | recently played | `recentSeed` (shown in "Recently played"; never counted as listening time) |
| `shytphone.music.v2.plays` | play counts | `legacyPlays` (used for rankings only) |
| `shytphone.music.v2.playlistMeta` | playlist colours | `plMeta` |
| `shytphone.music.prefs.v2`, `…v2.shuffle/repeat/speed/volume` | player prefs | `settings` (never overwrites existing Music Pro settings) |
| `shytphone.music.mediaControls.v1` | notification controls toggle | not needed (default on, toggle in settings) |

* Runs once (`migrated.v1` marker), is idempotent (set unions) and **never deletes** any old key, so a rollback is possible and backups stay valid.
* Music Pro keys are stored under the account scope `shytphone:user:<id>:` / `shytphone:guest:` like the rest of the phone. Music v2 wrote **unscoped** keys (shared by every Telegram account on the device). Legacy data is read from the account's own scope first; truly unscoped legacy keys are claimed by exactly one account (`shytphone.music.pro.legacyClaim`) so they cannot leak to a second account.
* Keys keep the `shytphone.music` prefix, so the existing Android backup registry (`BackupModulesBuiltin`) covers them without a new module. Derived artwork (embedded / provider) is a regenerable IndexedDB cache; user-provided covers live in the backed-up key store.
* Uploaded Telegram files are never touched, renamed or deleted.

Not migrated (did not exist before): listening history with timestamps. It starts recording with Music Pro.

## Audio format compatibility

Detection is from **file header bytes** (MIME/extension only as a labelled fallback): MP3 (incl. ID3), AAC (ADTS), M4A, ALAC, WAV (incl. compressed-codec WAV), FLAC (incl. Ogg-FLAC), Ogg Vorbis, Opus, AIFF/AIFF-C, WMA/ASF, AMR, MIDI.

Support is then decided by the device decoder through `HTMLMediaElement.canPlayType()` for the *real* container/codec, never from the extension.
Settings ▸ *Audio format support* shows the live result per format on the current device.

* Supported by the decoder → plays through the browser/Android WebView decoder (native Android decoders via Chromium media stack).
* Not supported (typically WMA, MIDI, and — device-dependent — AMR, AIFF, ALAC) → the track stays in the library, shows a warning, and playing it reports the exact reason. No file is converted, renamed or re-encoded.
* The playback MIME of the in-memory Blob is set to the *detected* type (fixes files stored with a wrong MIME); the stored original is untouched.
* A decode failure at runtime maps `MediaError` codes to a specific message and, when auto-advancing, skips to the next playable track.
* No decoder or converter is bundled: there is no licensed, size-reasonable pure-JS decoder for these formats in this codebase, so Music Pro does not claim support it cannot verify.

## Artwork

Priority: 1) user cover → 2) embedded track artwork → 3) existing artwork of the same album (from a sibling track) → 4) provider artwork → 5) generated cover (deterministic SVG from the metadata).

* Embedded art is extracted in JS from ID3v2.2/2.3/2.4 `APIC`/`PIC`, MP4 `covr`, FLAC `PICTURE`; tags (title/artist/album/year/genre/track) from ID3v2, MP4, FLAC/Vorbis comments, Ogg Vorbis/Opus.
* Standalone Android additionally uses the native `albumArt` bridge (MediaStore / `MediaMetadataRetriever`).
* Provider: iTunes Search API, no key. A result is accepted only if **artist and album (or title for singles) both match** (`bestArtworkMatch`); otherwise nothing is downloaded. Requests are queued 3.5 s apart, misses are remembered for 14 days, and it can be switched off in settings (it sends artist and album names to Apple).
* Images are stored by SHA-1 so identical artwork is saved once. Blob URLs are LRU-limited (160) and revoked.
* Manual covers: tracks, albums and playlists. Gallery/file picker → preview → drag/zoom → saved as a 512×512 **square** JPEG (`cropRect` guarantees 1:1, nothing is stretched). Replace and remove are supported; automatic art never overwrites a user cover.
* *Refresh artwork* (track, album, or all) and a *missing artwork* banner are provided.
* Tracks only stored remotely (Telegram) are analysed the first time they are played, because the bytes are needed to read tags.

## Visualizers

`cassette` (two reels whose tape pack changes with progress, moving tape, label with title/artist), `wave`, `vinyl` (artwork in the record label, tonearm that moves onto the record and across it with progress), `classic`.

* Switching only rebuilds the stage DOM. Audio elements, queue and position are untouched (covered by `music-pro-player-fix.test.js`). The mode persists in settings.
* Reels/vinyl rotate through a CSS animation that exists only while playing; on pause the current angle is read back and the disc decelerates with an ease-out transition.
* *Sound wave* uses real `AnalyserNode` data when the Web Audio graph is available and the "Audio-reactive" setting is on. Otherwise it shows a playback-synchronised animation and labels itself **"Playback-synced animation · not audio-reactive"**.
* Canvas drawing runs only while visible and playing, at ~30 fps; *Reduced animation* (and the OS setting) stops rotation and movement.

## Playback

Shuffle (current track pinned, order restorable), repeat off/all/one, queue with play next / add / reorder / remove / clear upcoming / save as playlist / queue history, speed 0.5–2×, sleep timer (minutes or end of track, 12 s fade), volume, persistent queue + position (restored paused).

* **Crossfade** (0–12 s): two audio elements with an equal-power volume ramp.
* **Gapless**: the next track is pre-buffered on the idle element and started on `ended`. This is *near*-gapless (decoder start-up time), not sample-accurate.
* **Equalizer**: five Web Audio biquad filters on the live stream; only offered when Web Audio exists. The audio graph is created lazily (first EQ/sound-wave use). Once an element is routed into Web Audio it stays routed; the graph auto-resumes if the context is suspended.

## Android media session

`music-pro.js` is the only file that calls `navigator.mediaSession.setActionHandler` (enforced by `tests/music-pro-integration.test.js`). It registers once and handles play, pause, previous, next, stop, seek±, seekto; publishes title/artist/album, a **raster (PNG)** artwork (generated covers are rasterised because notifications cannot render SVG) and position state; while Android WebView manages audio focus for its own media elements; an additional native focus request would compete with playback. Closing the Music Pro screen does not stop playback.

## Known limitations

* Notification / lock-screen controls rely on the WebView Media Session. `SheeshMediaPlugin.kt` has no `MediaSessionCompat`/foreground service, so behaviour with the screen off depends on the Android System WebView version and must be checked on a device. A native Media3 service is the recommended follow-up. **These behaviours were not verified on a physical device in this change.**
* CI built and tested the standalone Android debug APK, but no physical-device installation or playback test has been performed. A signed 1.0.3 release was published, but its standalone blank screen and the in-phone audio-focus report require a device-verified fix.
* Before publishing a signed standalone upgrade, the release workflow checks the previously cataloged APK's SHA-256, package identity and signature, then requires the new APK to have the same non-debug signer. This protects existing Music v2 installations from an incompatible signing-key change; signer continuity was verified for the 1.0.3 release. A manual signed build on a non-main branch creates a candidate artifact only; publication is restricted to main.
* WMA and MIDI are not playable, AMR/AIFF/ALAC depend on the device.
* Metadata edits are stored in Music Pro (non-destructive); audio files are never re-tagged.
* Custom covers sync through the backup system, not through the server playlist snapshot (which only stores `hasCover`).


## 1.1.0 — premium redesign, fixed bottom bars, deleting tracks

**Layout contract.** The shell is a flex column: header · scrollable body · dock (mini player + navigation). The dock is a normal
flex child, not an absolutely positioned overlay, so it always sits on the real bottom edge plus the safe-area inset, never moves
when a page is short or long, and never hides the last list item. In the standalone Android app `#musicProView` is `position:fixed; inset:0`
(the shared standalone stylesheet pinned it to `100dvh`, which can stay at the "keyboard open" height). `MainActivity` also applies one
explicit inset policy (system bars + keyboard) so the WebView always matches the visible area.

**Action sheets.** Every three-dot menu uses `actionSheet()` (contextual header, quick actions, grouped rows, danger zone, drag-to-dismiss,
Android back closes it). Confirmations use a centered dialog (`openDialog`).

**Remove vs delete.** `removeFromLibrary(ids)` hides tracks inside Music Pro only (restorable in Settings → Library). `deleteFiles(ids)` deletes the audio
files through `MusicV2Standalone.deleteTracks` → `MusicLibraryPlugin.deleteTracks` (Android 11+: one system confirmation via
`MediaStore.createDeleteRequest`; Android 10: per-file `RecoverableSecurityException`; Android 7–9: direct delete with `WRITE_EXTERNAL_STORAGE`) or the main app's
`SheeshPlatform.deleteMusicTrack`. MediaStore is re-queried afterwards, so only files that are really gone are reported. Both paths clean playlists, favorites,
history, queue (a deleted playing track skips to the next one) and covers. Removing a track from a playlist never touches the file.
