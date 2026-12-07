# Re-Focus (inside Sheesh's Phone)

Personal focus app inspired by Regain. UI: `web/js/refocus.js` + `web/css/refocus.css`.
Native enforcement: `Refocus*.kt` in `android/app/src/main/java/com/awwsheeshh/sheeshsphone/`.

## What it does
- Focus tab: daily goal ring, Timer / Stopwatch / Pomodoro, breaks, pause, strict mode, session themes, history (day/week/month), screen time summary.
- Schedule tab: recurring windows (days + from/to) that block chosen apps automatically; pause for today / 7 days / until re-enabled.
- Blocks tab: per-app daily limits (strict + emergency uses), YouTube Shorts / Instagram Reels blocking (with "allow the first one"), website blocking.
- Stats tab: daily / weekly usage, tag apps as Distracting / Productive / Others.
- Stamp Book: photograph your desk after a session, pick a filter, keep a perforated stamp.

## Permissions (Android Settings, you grant them)
| Permission | Needed for |
|---|---|
| Accessibility service "Re-Focus app blocker" | all blocking (REQUIRED) |
| Usage access | screen time, stats, daily limits |
| Notification access | silencing blocked apps during focus (optional) |
| Device admin | uninstall protection (optional) |
| Photos | Uses Android's system photo/camera picker; no camera permission is requested |

Sideloaded APKs: Android 13+ greys out the accessibility toggle until you open
Settings > Apps > Sheesh's Phone > menu (3 dots) > "Allow restricted settings".
On Xiaomi/Oppo/Vivo/Samsung also allow auto-start and set battery to Unrestricted.

## How blocking works
The UI writes one JSON config via `Refocus.setConfig`. `RefocusEngine` merges the running
session + active schedules + limits; `RefocusAccessibilityService` sees the foreground app
and, when it is blocked, sends you Home and shows `RefocusBlockActivity`. A 15s tick also
catches schedules starting / limits being hit while an app is already open.

## Known limits
- Shorts/Reels and browser-URL detection rely on app-internal view ids (see the lists at the
  top of `RefocusAccessibilityService`). They can break when YouTube/Instagram/browsers update.
- Not built: Groups/friends, PRO/rewards, alarm-reminder images, block split-screen / floating
  window, adult-content filter, in-schedule breaks, photo themes. Uninstall protection is
  Android device-admin only (it does not stop you disabling the accessibility service).
- Kotlin was written without a compiler available; run `./gradlew assembleDebug` and fix any
  stray compile error before relying on it.
