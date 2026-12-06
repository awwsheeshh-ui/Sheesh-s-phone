# Google Drive Cloud Backup Setup Guide (`appDataFolder`)

Google Drive cloud backup is **completely optional**. Local offline backups, encryption, automatic local schedules, and `.sheeshbackup` file export/import work with zero Google configuration.

## Security & Scope Model
- Sheesh's Phone uses **only** the restricted `https://www.googleapis.com/auth/drive.appdata` scope.
- Backups are stored in Google Drive's hidden, app-private **`appDataFolder`** — the app **cannot** read or modify your regular Google Drive files.
- Google OAuth tokens are managed by Android Google Sign-In (`GoogleAuthUtil`) and are **never** embedded in JavaScript, logged, or stored inside backup archives.
- Backup encryption passwords and Google account credentials are strictly separate: even if someone accesses your Google account, password-protected `.sheeshbackup` archives remain AES-256-GCM encrypted.

## Enabling Google Drive in Your Build
No OAuth client secrets are committed to this repository. To enable Google Drive Sign-In for your own build:

1. Open [Google Cloud Console](https://console.cloud.google.com/) and create or select a project.
2. Enable the **Google Drive API** (`drive.googleapis.com`).
3. Configure the **OAuth consent screen** (External or Internal) and add the `.../auth/drive.appdata` scope.
4. Create an **OAuth 2.0 Client ID** for **Android** matching:
   - Package name: `com.awwsheeshh.sheeshsphone`
   - SHA-1 signing certificate fingerprint (debug and/or release keystore).
5. Also create a **Web application** OAuth 2.0 Client ID (required by `GoogleSignInOptions.requestServerAuthCode` / token exchange if used) or place your configured Client ID in `android/app/src/main/res/values/strings.xml` (or a local untracked resource override):
   ```xml
   <string name="sheesh_google_drive_client_id">YOUR_OAUTH_CLIENT_ID.apps.googleusercontent.com</string>
   ```
6. Rebuild the APK/AAB (`./gradlew assembleDebug` / `assembleRelease`).

## Behavior When Unconfigured
If `sheesh_google_drive_client_id` is empty:
- The app compiles and installs cleanly.
- Settings → Backup & Restore → Google Drive honestly shows **Not configured**.
- All local backups, encryption, scheduling, and SAF import/export work normally.
