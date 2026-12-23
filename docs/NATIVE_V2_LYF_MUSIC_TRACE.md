# Native v2 — Lyf Pro and Music Pro trace (partial)

Baseline `aca81ab0dbca5efdbbb2d5d66a6b44ef9eb9743b`. This source and existing-test trace is not a complete screen audit, a native implementation, or proof of on-device parity. All acceptance boxes remain open in [the parity checklist](NATIVE_V2_PARITY_CHECKLIST.md).

## Lyf Pro

| Surface | Source-observed behavior that must be mapped and tested |
| --- | --- |
| Navigation | `web/js/lyf-pro.js` has Today, Goals, To-do, Habits, Calendar, Insights and Plans views, plus goal and habit details, settings, forms and sheets. Trace all actions and back/gesture paths instead of replacing the app with a summary screen. |
| Shared records | The UI links Goals, tasks, habits and Syllabus Tracker/Records. It reads scoped `progress-records-v1`; links and IDs are part of the data contract, including numeric IDs from older/cloud data. Audit both ends of every link and the separate cloud/offline stores. |
| Scheduling and analytics | `lyf-pro-core.js` implements local-date scheduling, completion state, streaks, progress and insights. Monthly dates beyond a month's end fall on its last day; records distinguish complete, incomplete and unmarked. The insights engine avoids inventing missing history and accounts for linked records. Native calculations need differential fixtures, including timezone and daylight-saving transitions. |
| Existing migration | The pure core plans migration from legacy Lyf sources; `migrateLegacy` in the UI waits for shared stores, generates stable IDs, records source markers under scoped `sheesh-lyf-pro-v1` and leaves the old keys untouched. Reproduce interruption/retry and merge behavior before any replacement, retaining both legacy records and markers. |
| Interaction and accessibility | The UI includes task reordering, chart point selection, local-date calendar, reduced-motion support and numerous forms. Inventory all touch, keyboard, animation and assistive technology states with actual screens; tests alone do not establish visual parity. |

Existing examples of automated evidence: `tests/lyf-pro-consolidation.test.js`, `lyf-pro-insights.test.js`, `lyf-pro-store.test.js`, `lyf-pro-swipe.test.js` and additional Lyf tests. These are not a complete spec and do not prove native behavior.

## Music Pro

| Surface | Source-observed behavior that must be mapped and tested |
| --- | --- |
| Entry and navigation | `music-pro-ui.js` provides Home, Library, Search, Playlists and Now Playing, with history, insights, queue, action sheets, bulk selection and nested views. `app.js` retains old music route aliases. Preserve existing shortcuts and back/sheet behavior. |
| Playback and model | `music-pro.js` owns browser-side playback and media-session integration; `music-pro-core.js` implements queue, shuffle, repeat and related library/playlist logic. `SheeshMediaPlugin.kt` handles host media imports and native audio-focus requests. A future Media3 migration needs a single clear playback/session owner and tested focus, interruptions and background behavior. |
| Visuals and processing | `music-pro-visualizers.js` supplies switchable player visuals. Crossfade and equalizer code exists in the current player; verify supported behavior and fallback on each actual device/audio source rather than assume every combination works. Preserve playback position and queue when changing styles. |
| Host vs standalone | The host media plugin imports media; the separate `com.awwsheeshh.musicv2` app uses `MusicLibraryPlugin.kt` to query Android MediaStore and a standalone web adapter. Their data, paths, grants and playlist/revision stores are not interchangeable. Do not replace one app's data with the other's or assume all tracks are copied into app storage. |
| Destructive actions | UI distinguishes removing from a library and deleting underlying files; standalone native deletion handles Android storage permissions. Verify confirmation, cancellation, partial failures, revoked access and current-track deletion across supported Android versions using synthetic files only. |
| Data and migration | Account-scoped Music Pro state, legacy Music/Music v2 state, playlists, library references, history and artwork need separate trace and fixtures. Existing tests assert legacy keys are retained and accounts isolated; actual old-device upgrade and backup/restore are still unverified. Artwork cache and user-chosen covers require separate ownership assessment. |

Existing examples: `tests/music-pro-core.test.js`, `music-pro-integration.test.js`, `music-pro-player-fix.test.js`, `music-pro-premium-ui.test.js` and `music-v2-library-fix.test.js`. Node/DOM mocks and static assertions cannot validate real playback, media notifications, codec support, Android permission flows or native migration.

## Open parity gates

- [ ] Inventory every Lyf/Music screen, action, state, subroute, setting and cross-app event with source references and actual-device evidence.
- [ ] Capture synthetic fixtures for both Music packages and Lyf accounts; compare relationships, legacy migrations, conflicts, backups and interrupted retries without deleting originals.
- [ ] Differential-test date math, analytics, queue ordering, repeats, shuffle, playlist ordering and file operations against the existing behavior and explicit product requirements.
- [ ] Test Media3 integration on real supported Android versions with notifications, audio focus, headphones, process death, background playback, local permissions, codec failures, large libraries and sleep timers. Nothing here claims that integration exists today.
