# MX Pro

A local-only video and audio player on the home screen, rebuilt from a screen recording of MX Player. Everything runs on the phone: no accounts, no ads, no streaming, no network calls.

## Files

| File | Role |
| --- | --- |
| `web/js/mx-pro-core.js` | Pure logic (no DOM): formatting, folder grouping, the ten sort keys, resume and queue rules, speed (0.25x-4.0x), aspect-box maths, equalizer presets, SRT/VTT/ASS parsing, the settings schema, the state normalizer, A-B repeat. Unit tested in Node. |
| `web/js/mx-pro.js` | Library (IndexedDB), Local / Video / Search tabs, folders, the View-mode / Sort sheet, quick-access tools, selection mode, Settings tree, display and subtitle settings pages. Public API `window.ShytphoneMxPro` (`open`, `close`, `back`). |
| `web/js/mx-pro-player.js` | The player: gestures, controls, panels, audio engine, subtitles (`window.MxProPlayer`). |
| `web/css/mx-pro.css` | Styles; every class is `mx-` prefixed. |
| `web/assets/logos/mx-pro.svg` | Logo, registered in `web/js/logos.js` as `mx-pro`. |

## Where the videos come from

The phone UI is a web view, so it cannot read arbitrary folders. Use **⋮ ▸ Add videos** (pick files) or **Add a folder** (pick a directory; sub-folder names become the folder cards). Files are stored in this app's IndexedDB with a generated thumbnail, duration and resolution. Audio files go to **Music Player**.

## Screens and taps (matching the recording)

* **Local**: *Folders* header (add, search, view, profile), quick-access chips (All, File Manager, My Playlist, Music Player, Cleaner, Privacy, Recycle Bin, App Theme), *Local History* strip with progress bars, 3-column folder grid with NEW badges, blue floating play button (resumes the last video), bottom tabs Local / Video / Search.
* **View sheet**: View Mode (All folders / Files / Folders), Layout (List / Grid), 10 sort keys (Title, Date, Played time, Status, Length, Size, Resolution, Path, Frame rate, Type) with Ascending / Descending, Fields and Advanced sections, Cancel / Done.
* **Discover More Features** (the *All* chip): Quick Access, File Management, More.
* **Folder / video lists**: NEW tag, duration badge, resume progress bar, last-played name in blue, ⋮ menu (Play, favourite, playlist, Privacy, Share, Information, Rename, Delete), long-press selection with Play / Playlist / Delete.
* **Player**: title, decoder label (HW / HW+ / SW, tap for *Select decoder*), ⋮ opens the More grid; tool row `1X`, screenshot, background play, rotation, equalizer and `›` for Night Mode, Customise Items, Shuffle, Loop, Mute, Sleep Timer, A-B Repeat, Mirror, Vertical Flip; seek bar with elapsed / remaining; lock, previous, play/pause, next, aspect (100% ↔ Fit to screen with the on-screen label), Picture-in-Picture.
* **Gestures**: swipe to seek, left half brightness, right half volume (boost to 200%), double-tap sides ±10 s, double-tap centre play/pause, pinch zoom, long-press for 2x then slide for 0.25x-4.0x with the speed ruler, tap to show/hide, lock mode.
* **Panels**: Playback speed (−, 1.00x ✎, +, slider, reset), Equalizer (on/off, presets, five bands 60 Hz-14 kHz, Reverb, Bass Boost), Audio Track (Disable, SW decoder, Stereo mode, Synchronization, AV sync), Subtitle (open .srt/.vtt/.ass, delay, customization), Playing Queue, Aspect Ratio, Bookmark, Cut (saves a clip), Information, Display Settings (Style / Screen / Controls / Navigation), Tutorial, resume snackbar (*Continue from where you stopped.* / START OVER).
* **Settings**: List, Player, Decoder, Audio, Subtitle, General, Development, App Language, rendered from the schema in the core file (check rows, choice dialogs, number/text dialogs, clear history, reset, export / import).

## Left out on purpose (online or ad features)

Ads, premium prompts, Fatafat short videos, Downloads, URL / Network Stream, Local Net, Cloud Drive, File Transfer, Status Saver, My Downloads, the promotional lips icon, sign-in. The profile avatar opens a small menu (Settings, App Theme, Add videos). Tests assert none of these labels or any network code exist.

## Honest limits

* **Decoders**: HW / HW+ / SW are stored and shown, but the web view always uses the platform decoder. Codec support follows the device's browser engine (for example MKV/AC3 may not play).
* **Audio track**: only the default track is exposed by web views, so *Audio track #1* and *Disable* are offered. External audio tracks are not supported.
* **Audio delay** can only delay audio (0 to +5 s); negative values are not possible in the web audio graph.
* **Screen rotation** uses the Screen Orientation API when available, otherwise rotates the player in place.
* **Brightness** gesture dims an in-app overlay (the web view cannot change system brightness).
* The font is Rubik-style; the stack falls back to Google Sans / Roboto / system UI when Rubik is not installed.

## Data and backup

All keys are account-scoped (`shytphone:user:<id>:` or `shytphone:guest:`). `shytphone-mxpro.state` holds settings, playback positions, playlists, favourites, bookmarks, equalizer and the Privacy PIN hash (salted PBKDF2). It is exported by `MxProBackupModule` (id `mxpro`, priority 47, documented in `docs/BACKUP_ARCHITECTURE.md`, covered by a Kotlin round-trip test). Imported video and audio files, including private and recycled items, stay in local IndexedDB and are **not included in backups**. Clearing app data, uninstalling, or losing the device can remove these copies. Keep the original files separately. Restoring settings does not restore media.

## Tests

* `tests/mx-pro-core.test.js` (12 cases): formatting, folders, all sort keys, resume/queue, speed and aspect maths, equalizer, subtitles, settings schema, state repair, A-B repeat.
* `tests/mx-pro-integration.test.js` (6 cases): wiring, logo, backup module, no-online-features, every tap label from the recording.

Run: `node --test tests/mx-pro-core.test.js tests/mx-pro-integration.test.js`
