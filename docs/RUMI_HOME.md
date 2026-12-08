# Rumi's Home

Rumi's Home (`web/js/rumi-home.js`, `web/css/rumi-home.css`, the `#rumiHomeView`
section of `web/index.html`) has four pages: **Home**, **Personality**,
**Wardrobe** and **Companion**.

## Home

- Time-of-day scene (dawn / day / dusk / night) and a sleeping state.
- Pet needs: fullness, happiness, energy and a bond meter with levels.
  Needs drift with real elapsed time. They are *projected from a timestamp*
  (no timers, no polling), so they cost no battery and survive app restarts.
- Actions: Pet, Feed (snack tray), Play, Sleep/Wake. Each one updates the needs,
  shows a personality-aware speech bubble, logs a "little moment" and forwards
  the matching action (`pet|feed|play|sleep|wake`) to the floating Rumi.
- Daily gift (once per local day) and a care streak.
- "Little moments": the last 10 events.

## Personality

Edits are a draft. Nothing changes until **Save personality**; **Discard
changes** reverts. A live preview line shows how the current picks sound.

## Wardrobe

Per-category accessory picker, a "currently worn" summary, Surprise me,
Remove accessories, inline **Save look** form (no `prompt()` dialogs), Wear and
Delete for up to 20 saved looks.

## Persistence and backup

No new data store was added. Everything lives in the existing Home profile
(`shytphone-rumi-home-profile-v1`), which is already mirrored to the native
store and exported by the `home_profile` entry of the backup module
(`AndroidBackupGateway`). The profile `version` stays `1`; two **optional,
additive** fields were introduced:

| Field     | Shape |
|-----------|-------|
| `pet`     | `{ fullness, happy, energy, bond, updatedAt, sleeping, streak, lastCareDay, lastGiftDay, cares }` (numbers 0-100 for needs, `YYYY-MM-DD` day keys) |
| `moments` | `[{ t, icon, text }]`, max 10 entries |

Both are validated and clamped by `normalizePet` / `normalizeMoments` on every
load, so profiles and `.sheeshbackup` archives created before this change
restore with a fresh pet, and unknown/corrupt values can never break the page.
The serialized profile stays far below the native 32 KB limit.
Opening Rumi's Home never writes to either store; only user actions do.
