# Shyt Store music players

This branch adds three alternate music players available from **Shyt Store**:

| App | Route | Files |
|---|---|---|
| Music Pulse | `musicPulse` | `web/css/music-pulse.css`, `web/js/music-pulse.js` |
| Music Studio | `musicStudio` | `web/css/music-studio.css`, `web/js/music-studio.js` |
| Music Atlas | `musicAtlas` | `web/css/music-atlas.css`, `web/js/music-atlas.js` |

## Behaviour

- Each player is **uninstalled by default** and appears in Shyt Store with an Install action.
- Installing adds the icon to the home grid; uninstall removes it (library data is kept).
- All three use the existing `tgcloud/endpoints/music.js` backend (no migration).
- The classic **Music** app is unchanged.

## Source packages

- Pulse ← `redesign-shytphone-music-player.zip`
- Studio ← `redesign-music-player-interface.zip`
- Atlas ← `redesign-shytphone-music-player (1).zip`

## Local assets

Player HTML/CSS/JS were prepared under the agent workspace. Large binary-safe uploads of the full CSS/JS bundles should be committed from the prepared files in:

- `/home/workdir/artifacts/players/out/music-*.{css,js,html}`
- Patched `web/index.html` and `web/js/app.js` in `/tmp/Shytphone-pr/`

If this PR only contains wiring + docs, attach or push the player bundles before merge.
