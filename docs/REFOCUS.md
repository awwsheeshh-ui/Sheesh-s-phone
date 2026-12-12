# Re-Focus (inside Sheesh's Phone)

Personal focus app modelled on Regain. UI: `web/js/refocus.js` + `web/css/refocus.css`.
Native enforcement: `Refocus*.kt` in `android/app/src/main/java/com/awwsheeshh/sheeshsphone/`.

## Screens
- **Focus**: thick goal ring with arrow marker, screen-time card, Stamp Book card, upcoming schedule, "Start focus timer".
  Start sheet (Timer / Stopwatch / Pomodoro, focus-time wheel, break sheet, Blocked apps + Ultra focus tiles) then
  Ultra Focus Settings (strict, YouTube Study Mode, uninstall protection, block notifications, block home screen).
- **Session**: themed background, streak pill, tag dropdown, break / pause ("Giving up early?"), mascot, blocked-apps and allowed-apps drawers, themes.
- **History**: Day / Week / Month with ring calendar, summary timeline, tags, sessions, goal editor.
- **Schedule**: cards with pause sheet, suggested carousel, editor (from/to, days, alarm reminder posters, breaks, blocked apps, ultra focus).
- **Blocks**: app limits (emergency uses, reminders, strict), Block Shorts (allow first?), Block Websites, strict-mode protections.
- **Stats**: Daily / Weekly chart with axis, legend, vs-last-week, per-app list (tap to set Distracting / Productive / Others).
- **Stamp Book**: in-app camera with dashed frame, filters, border / borderless, perforated stamps pasted into a book, page per day.

## Update 2 additions
- **First-run setup**: permissions only (Accessibility, Usage access, optional Notification access / Device admin / Camera) with a step guide per permission. Re-run any time from Settings.
- **Sound** (`web/js/refocus-fx.js`, all synthesized, no audio files): UI taps and toggles, start / break / pause chimes, end-of-session bell, ring-fill sparkle, camera shutter, stamp thud. Focus music: Lofi Beats, Rain, Ocean, Forest, White and Brown noise.
- **Animations**: screen and sheet transitions, home ring fill, session ring fill with count-up and confetti, stamp-book sequence (book slides in, text types, stamp flies onto the page, rubber stamp presses the seal).
- **Session**: animated themes (Aurora, Starry night, Library, Forest morning, Sunset, Rainy window, Lofi city, Deep green), Rumi as the mascot, menu with Music / Themes / Blocked Apps, Pause shows Stop Focus + Resume. The timer screen cannot be left while a session runs (back and the launcher's close gestures are blocked).
- **After a session**: Total-focus review (name, notes, tag, Save / Delete) -> ring fill -> stamp camera -> stamp editor -> stamp book.
- **Profile and Settings**: Rumi profile, overview, achievements, weekly report; settings for permissions, sounds, music, animations, goal, reset. No premium anywhere.

## Permissions
| Permission | Needed for |
|---|---|
| Accessibility service "Re-Focus app blocker" | all blocking (required) |
| Usage access | screen time, stats, daily limits |
| Notification access | silence blocked apps' notifications (optional) |
| Device admin | uninstall protection (optional) |
| Camera | stamp photos (asked on first use) |

## How it works
The UI writes one JSON config via `Refocus.setConfig`. `RefocusEngine` merges the running session, active schedules and limits;
`RefocusAccessibilityService` sees the foreground app, sends blocked apps Home and shows `RefocusBlockActivity`.
A 15 s tick also catches schedules starting, limits being hit, limit warnings and alarm reminders (`RefocusReminderActivity`).
"Block split screen / floating window" checks every app window; "Browser apps", "Block adult content" and "Study Mode"
(allow-list) read the browser address bar.

## Known limits
- Shorts / Reels / browser-URL detection relies on app-internal view ids (top of `RefocusAccessibilityService`); updates can break it.
- Alarm reminders fire from the 15 s tick, so they appear when the phone is awake within 10 minutes of the start time.
- Not built: Groups / friends, rewards, photo themes (themes are drawn with CSS/SVG), home-screen widget.
- Uninstall protection is Android device-admin only (it does not stop you disabling the accessibility service).
