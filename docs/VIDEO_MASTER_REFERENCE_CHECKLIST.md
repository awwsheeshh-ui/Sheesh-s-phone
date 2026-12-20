# Video Master: reference inventory and implementation checklist

## Provenance and inspection limits

- The user confirmed `awwsheeshh-ui/Omnitrix-` `main` as the reference location. Commit `d9300bf7626325a1010e16c7f12b4b493cff20b5` contains all three files.
- `Video_Player_Reference.pdf`: 46 pages; SHA-256 `949cf5a8fbca0cb2bf0967db155a49995b0cabb11fe81716a74f26fcc812c57f`. All pages were rendered and visually inspected. The PDF is a sequence of screenshots from the two videos, not a written feature specification.
- `75755.mp4`: 77.06 s, 480×1050; SHA-256 `c6675b6888f50c81b176bd075b655e46312d4ca1d38b171f87cecc32ba926452`.
- `75756.mp4`: 175.23 s, 480×1050; SHA-256 `a7cf55874ea880973f9615a8fe0233ae4faaed55f619e58883bd1e41b3d1ff29`.
- Both recordings were visually sampled at one frame per second throughout their full durations. The user confirmed that they contain no audio. Sampling and PDF stills can miss short transitions, taps, timing, gestures, defaults, or intermediate screens; continuous visual playback was not reviewed, so the interaction inventory remains incomplete.
- The recordings show advertising and online features; the user's explicit offline/no-ads scope excludes those, even where visible in the screenshots.

## Screenshot inventory by PDF page

| Pages | Observed screens or states |
| --- | --- |
| 1–3 | Black Folders home; status/navigation bars, search and view icons, horizontal shortcuts, history thumbnails and folder grid. Discover More Features sheet; ad area excluded from requested app. |
| 4–6 | View Mode: All folders, Files, Folders; List/Grid; sort Title, Date, Played time, Status, Length, Size, Resolution, Path, Frame rate, Type; ascending/descending; Fields and Advanced expanders. Fields shown include thumbnail, length, extension, played time, resolution, frame rate, path, size, date. |
| 7–8 | Folder grid, folder counts/badges, history, playback transition/buffering. |
| 9–11 | Portrait playback: back/title/HW/menu, quick tools, progress bar with elapsed/remaining, lock/previous/pause/next/aspect/popup icons; brightness overlay with percentage. |
| 12–14 | Playback exit and third-party advertisement. Ads excluded. |
| 15–16 | Re-entry to playback; volume overlay; playback actions sheet opening. |
| 17–20 | Playback actions: audio track, subtitle, queue, aspect ratio, display settings, bookmark, cut, favourite, playlist, information, share, tutorial, more. Rotation; speed slider roughly 0.25×–4×; shortcut strip, including shuffle, loop, mute, sleep, A–B, speed, screenshot, background play, rotation, equalizer. Shortcut customization dialog. Network stream excluded. |
| 21–23 | Audio Track side panel with track/disable, software decoder, open, stereo, synchronization and AV sync. Subtitle panel and subtitle customization: alignment, bottom margin, background, fit to video, font, size, scale, color, bold, background color, border, shadow, fade and advanced rendering options. Online subtitles excluded. |
| 24–26 | Repeated audio/subtitle customization and playback-more panel. |
| 27–30 | Aspect ratio selections; display settings tabs Style, Screen, Controls, Navigation, Text and Layout. Screen orientation/full-screen/brightness, interface placement and flags. Gesture toggles and quick shortcuts, auto-hide. Subtitle rendering options and information panel. Exact defaults and some labels need video/device confirmation. |
| 31–34 | Media information (location, size, date, container, resolution, duration, frame rate, bit rate, streams); More menu (delete, rename, lock, settings); Player settings including resume, speed, track selection, back to list, seek previews, fast seeking, audio focus, headset controls, background and misc. |
| 35–37 | Settings categories List, Player, Decoder, Audio, Subtitle, General, Development, App Language. List appearance, history and scan options; hardware/software decoder configuration. Device-specific and network settings must not be represented as functioning without real support. |
| 38–40 | Audio settings: output, boost, system volume, headphone disconnect, fades, language, audio delay/Bluetooth delay, passthrough, equalizer. Subtitle: folder, encoding, language, sync and appearance. General: edit, history/cache. Network controls excluded. |
| 41–46 | Resume/start-over prompt; landscape controls, long-press speed selector, changed speeds, stretch scaling and control visibility. |

## Reference-to-implementation checklist

A separate development-only standalone foundation has been added with a MediaStore browser and Media3 player. It is not reference parity or a finished app, and has not been verified on a device. A check mark requires functional implementation and verification, not merely a control in a screenshot.

- [ ] Continuous visual recording review including timing, gestures and transitions; reconcile against all 46 PDF pages. The user confirmed there is no audio.
- [ ] Local library: discovery, permission/revocation, folders, thumbnails, durations, progress, list/grid, search, refresh, sort, selection, information, rename, confirmed deletion, sharing, history and durable resume.
- [ ] Player: actual local playback, rotation, recreation, error handling, audio focus, headphone disconnection, previous/next, seek, time, lock, aspect, speed, zoom, gestures and supported background behavior.
- [ ] Actual audio track selection and supported output, volume, speed and synchronization; do not surface unavailable decoder controls as functional.
- [ ] Embedded/external subtitle selection and persistent functional timing, text appearance and placement settings.
- [ ] Each applicable reference setting: label, default, options, persistence and actual behavior. Screen-by-screen audit on varied sizes; explicitly document unsupported/excluded settings.
- [ ] Launcher, Shytstore and standalone integration with verified signed APK identity, HTTPS URL and digest. No listing should claim an APK exists until publication.
- [ ] Automated tests and Android build; device tests of real local files, codecs, subtitle formats, gestures, accessibility, rotation, permissions and background behavior.

## Existing repository state

At `Sheesh-s-phone` main `2033a32b63d7a6b011537df15c78836005b19e1b`, a separate `video-pro-standalone/` exists and is cataloged. Its own documentation states that history, settings, favourites and playlists are process-memory only; it is not a substitute for the requested durable Video Master. Main also removed earlier Video Master integration. The open [PR #153](https://github.com/awwsheeshh-ui/Sheesh-s-phone/pull/153) is a conflicting earlier foundation and describes itself as incomplete. Neither project has been merged into this work or independently validated by this inventory. Preserve existing data and unrelated apps when choosing an integration.

## Foundation scope and known gaps

- `video-master-standalone/` is a separate development package (`com.awwsheeshh.videomaster`); existing Video Pro is not modified. The source implements MediaStore scans by volume, local folder/all/continue/favourites and playlist views, search, sorting, information and sharing, plus Android 14 selected-media permission handling. Android behavior has not been verified on a device.
- The Media3 player source implements local content URI playback, built-in playback controls, audio focus and noisy-headphone handling, speed, aspect, embedded audio/subtitle selection, SRT/VTT/SSA/ASS document selection, manual queue navigation, gesture and lock controls, subtitle size, and durable speed/aspect/orientation/gesture/resume preferences and positions. Actual format support depends on the device and Media3; these paths have not been exercised on Android.
- Missing: full reference appearance and interactions; thumbnails and complete library management; playlist ordering and richer editing; full track/subtitle styling and timing; all reference settings; detailed lifecycle validation; launcher and Shytstore integration; signed release and device QA. The foundation is not ready for users or a release.
- `tests/video-master-foundation.test.js` contains source-level safeguards only, not Android functional tests. GitHub Actions run [50645823637](https://github.com/awwsheeshh-ui/Sheesh-s-phone/actions/runs/50645823637) passed repository checks, built the debug module and verified its package identity for code commit `cda9986`. Local JDK and adb are unavailable. No device tests have been performed; the user will carry out Android device testing. Earlier CI attempts failed before compilation; the latest run succeeded. The Actions artifact is a debug build, not a Shytstore release.
