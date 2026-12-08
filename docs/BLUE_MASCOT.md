# BLUE and GREY — floating mascots

BLUE is a soft, squishy, slightly lost jelly alien. GREY is a second selectable mascot using the same blue-toned design without visual changes. Rumi stays the default; choose either jelly in **Rumi's Home → Home → "Your companion"**.

## Architecture
| Layer | Files | Notes |
|---|---|---|
| Selection | `Mascot.kt`, `RumiPreferences` key `active_mascot`, `RumiPlugin.getMascot/setMascot`, `web/js/mascot.js` | One value, default `rumi`. Native storage is authoritative; the web layer mirrors it and rolls back if native refuses. |
| Overlay | `RumiFloatingService` (existing) | No new service, window or permission. `attachOverlay()` always tears the old window down first; `syncMascot()` runs on every intent and rebuilds when the persisted choice differs from the attached one. |
| Renderer | `blue/BlueJellyView.kt` (Canvas, implements the existing `RumiCharacterView`) | The shared controllers (media/video/typing/charging/notifications) drive BLUE unchanged; BLUE expresses them with his own expressions, props and body language. |
| Eyes | `blue/BlueExpressions.kt`, `BlueEyeRig` in `blue/BlueJellyModel.kt` | 21 expressions, independent left/right eye shapes, spring transitions, blinking, gaze modes, `lookAt`. |
| Body | `BlueJellyBody` | Volume-preserving squash/stretch, 12 coupled outline springs, hop with gravity, motion stretch, eye lag, living colour (core leads, shell lags). |
| Throw | `BlueThrowPhysics`, `BlueImpactLevel` | Air drag, elastic edges, impact intensity → soft wobble / surprised / dizzy. |
| Presets | `BluePreset` (+ `PRESETS` in `blue-art.js`) | bounce, wobble, boing, melt, spin-pop, shiver, peek-a-boo. |
| Identity | `blue/BlueTheme.kt` | Bubble drawable (glossy pill + tail + pop-in), jelly icon style, light "jelly glass" interaction panel, BLUE voice. |
| Web | `web/js/blue-art.js`, `web/js/mascot.js`, `web/css/blue.css` | Same expression library for Rumi Home previews, avatars and the design studio. |
| GREY renderer | `grey/GreyOverlayView.kt` and related `grey/Grey*.kt` files | A separately named native renderer; its palette and shape remain as supplied in the archive. The web picker reuses BLUE's art renderer. |

## Companion vocabulary mapping
`RumiAnimationController` keeps speaking expression / prop / pose. `BlueExpressions.resolve()` maps them: headphones → *music*, popcorn → *video*, book/cap/study → *focused*, `dance` → *excited*, `mischievous|sassy` → *playful*, `yawn` → *sleepy*. Rumi-voiced strings are re-voiced for BLUE in `showBubble` (`BlueVoice.revoice`).

## Persistence & backup
The choice lives in the existing `rumi_overlay_prefs` file and is exported/imported by the existing `rumi_customizations` backup module as the additive optional key `active_mascot` (module and schema versions unchanged; old backups simply do not contain it). No new data store was introduced.

## Tests
`android/app/src/test/.../BlueMascotUnitTest.kt` (library, eye rig, physics, selection, integration guards) and `tests/blue-mascot.test.js` (Kotlin↔JS library parity, renderer output, switcher behaviour).
GREY's copied renderer tests live under `android/app/src/test/.../grey/`; the web suite also checks GREY selection and unchanged artwork.
