## Complete Music Pro Transformation

Replaces Music and Music v2 with a single premium player, **Music Pro**.

### What changed
- One launcher tile (keeps the saved `app:musicV2` slot); legacy routes map to Music Pro; old UIs deleted.
- New Home / Library / Search / Playlists / Now Playing, dark + light themes, accent colours.
- Four switchable players: Cassette, Sound wave (real analyser when available, labelled otherwise), Vinyl, Normal.
- Byte-level format detection + device-decoder verification; precise errors for unsupported formats; originals never modified.
- Embedded artwork extraction, strict provider lookup, generated fallback, manual 1:1 covers for tracks/albums/playlists.
- Playlists: rename, describe, pin, duplicate, reorder, duration, sort, cover; queue tools, crossfade, EQ, sleep timer, history + insights.
- Single media-session owner; account-scoped storage.

### Migration
See `docs/MUSIC_PRO.md` -> Data migration. Old keys are never deleted; no uploads or playlists are copied (shared backend).

### Testing
- `node --test tests/*.test.js`: 651/651 pass (baseline 612/612). `npm run check`: pass.
- Real Chromium run with real audio: no page errors; viz switching keeps position/queue; spin stops on pause.
- PR CI passed the standalone Music Pro Android debug APK build. The Shytstore release is version 1.0.3 (versionCode 4); the signed release APK and catalog update are produced by the main-branch workflow after merge.
- **Not run:** physical-device notification / lock-screen / Bluetooth / background tests or a 10k+ track library test.

### Known limitations
No native Android MediaSession service (WebView media session only); WMA/MIDI unsupported; see docs.
