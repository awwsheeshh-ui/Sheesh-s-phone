# Sheesh's Phone

**Sheesh's Phone** is a standalone, offline-first personal phone launcher and mini-app OS built from the complete `Shytphone` experience and powered by **Capacitor 6 + Kotlin** for Android (`com.awwsheeshh.sheeshsphone`).

## Highlights

- **100% Offline-First Personal Suite**:
  - **Launcher & Personalization**: Multi-page home grid, drag-and-drop layout, light/dark themes, custom wallpapers, home widgets (To-Do, Clock, Countdown), Shyt Store app manager, Notification Shade, and Recent Apps switcher.
  - **Notes & Secret Notes**: Rich-text notes with formatting, colors, pin/archive, inline images, and salted PBKDF2-SHA256 Secret Notes vault.
  - **To-Do, Goals & Progress Records**: Lists, subtasks, priorities, linked goals, habit streaks, and analytics.
  - **Shyt Lyf, Sheesh's Lyf & Sheesh's Lyf 2**: Companion life-trackers, plants, plans, subpages, and check-ins.
  - **Journal**: Rich journaling with mood tags, palettes, and offline media storage.
  - **Music & Music v2**: Dual music players with chunked local audio streaming, playlists, sleep timer, playback speed, equalizer UI, and MediaSession lock-screen controls. Import audio files or folders directly from Android storage via Storage Access Framework (SAF).
  - **Gallery**: Private photo grid with SAF multi-image import, full-screen viewer, and multi-select delete.
  - **Omnitrix Lock Screen**: Optional interactive Ben 10 Omnitrix dial lock screen with local salted PBKDF2 PIN verification and rate limiting.
  - **BLUE (second floating mascot)**: a bouncy jelly companion selectable in Rumi's Home; see [`docs/BLUE_MASCOT.md`](docs/BLUE_MASCOT.md).
  - **Rumi Companion, Calculator, Clock & Browser**: Full floating companion pet, offline utilities, and connectivity-aware web browser.
- **Native Android Persistence**:
  - Backed by SQLite (`sheesh_phone.db`), app-private media directories (`filesDir/media/{gallery,music,journal}`), Android Storage Access Framework (SAF) file/folder pickers, the modular **Sheesh Backup Engine** (versioned `.sheeshbackup` archives, AES-256-GCM encryption, incremental chains, WorkManager auto-backups, optional Google Drive `appDataFolder` sync), native haptics, status bar theming, and hardware back button routing.
  - Zero mandatory Telegram or external CDN dependencies.

## Development & Verification

```bash
npm ci
npm run check
npm test
```

To run the standalone web app locally:

```bash
npm run dev
```

For full technical audit, backup system guides, and Android build/install instructions, see:
- [`docs/MIGRATION_AUDIT.md`](docs/MIGRATION_AUDIT.md)
- [`docs/ANDROID_BUILD.md`](docs/ANDROID_BUILD.md)
- [`docs/BACKUP_ARCHITECTURE.md`](docs/BACKUP_ARCHITECTURE.md)
- [`docs/BACKUP_MODULE_DEVELOPMENT.md`](docs/BACKUP_MODULE_DEVELOPMENT.md)
- [`docs/BACKUP_RESTORE_GUIDE.md`](docs/BACKUP_RESTORE_GUIDE.md)
- [`docs/GOOGLE_DRIVE_SETUP.md`](docs/GOOGLE_DRIVE_SETUP.md)
- [`docs/BACKUP_MIGRATIONS.md`](docs/BACKUP_MIGRATIONS.md)
- [`docs/RUMI_LOCAL_AI.md`](docs/RUMI_LOCAL_AI.md) — on-device LiteRT-LM inference: pinned artifact, module isolation, and the acceptance gate
