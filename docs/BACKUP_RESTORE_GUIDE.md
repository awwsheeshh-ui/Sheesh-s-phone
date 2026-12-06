# Backup & Restore User Guide

## Where to Find Backup & Restore
Open **Settings → Backup & Restore** inside Sheesh's Phone.

## Creating a Backup
1. Choose whether to **Include photos, music & journal media** inside the archive.
2. Optionally enable **Password-protect archive** and enter a strong password:
   - **Important:** Passwords are used only to derive an AES-256-GCM key via PBKDF2-SHA256 and are **never stored** anywhere on your phone or inside the backup.
   - If you plan to restore on a **new phone** or after **uninstalling/reinstalling**, use a **password-protected backup** (device keystore keys cannot move across devices/reinstalls).
   - If you forget your backup password, the encrypted backup **cannot be recovered**.
3. Tap **Full Backup** for a standalone snapshot or **Incremental** to save only modules changed since your last local snapshot.
4. Tap **Export** on any local backup to save a portable `.sheeshbackup` file anywhere via Android's Storage Access Framework (SAF).

## Restoring a Backup
1. Select **Local Device** or **Google Drive** under **Available Restore Points** (or tap **Import File** to load a `.sheeshbackup` archive from device storage).
2. Tap **Inspect / Restore** to verify format compatibility, module coverage, and encryption status.
3. Choose either:
   - **Full Restore:** Replaces current app data with the backup. You will be asked to confirm before overwriting existing data.
   - **Selective Module Restore:** Uncheck modules you want to keep untouched and restore only selected features.
4. Before any data is changed, Sheesh's Phone automatically creates a **local pre-restore safety snapshot** and executes SQLite updates inside a transaction. If anything fails, the restore rolls back automatically.

## Automatic Backups
Under **Automatic Backups**, choose **Manual**, **Daily**, or **Weekly**, along with optional constraints:
- **Wi-Fi only for cloud upload**
- **While charging only**
- **Require healthy battery**
- **Encrypt auto backups (Device Keystore)** (local-device protected; not portable across reinstalls)
- **Auto-upload to Google Drive** (uploads only when Drive is connected)

Automatic backups skip creating a new file when nothing has changed since the last snapshot.
