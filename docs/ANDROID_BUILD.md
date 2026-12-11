# Building, Versioning & Signing Sheesh's Phone for Android

**Sheesh's Phone** (`com.awwsheeshh.sheeshsphone`) is packaged with **Capacitor 6** + **Kotlin** native plugins (`SheeshStorage`, `SheeshMedia`, `SheeshNative`, `RumiOverlay`, `SheeshBackup`), running 100% offline-first on Android 7.0+ (`minSdk 24`, `targetSdk 34`).

---

## Prerequisites

- **Node.js 22+** and **npm**
- **JDK 17** (Temurin / OpenJDK 17)
- **Android SDK** (Platform 34, Build-Tools 34.0.0) via Android Studio or `sdkmanager`

---

## Quick Local Debug Build (No Release Secrets Required)

1. Install dependencies & run the test suite:

   ```bash
   npm ci
   npm run check
   npm test
   ```

2. Sync the offline web bundle into the Android project:

   ```bash
   npx cap sync android
   ```

3. Run Android unit tests and build the Debug APK (works with zero signing secrets):

   ```bash
   cd android
   ./gradlew testDebugUnitTest assembleDebug
   ```

   Output:
   `android/app/build/outputs/apk/debug/app-debug.apk`

---

## Android Versioning Strategy (`versionCode` & `versionName`)

Hardcoded `versionCode = 1` / `versionName = "1.0.0"` has been replaced by deterministic, monotonic versioning:

- **Configuration file:** `android/version.properties` defines `VERSION_MAJOR`, `VERSION_MINOR`, `MIN_VERSION_CODE` (`1000`), and `LOCAL_VERSION_CODE` (`1000`).
- **Local builds:** When `SHEESH_VERSION_CODE` and `SHEESH_VERSION_NAME` are unset, `android/app/build.gradle` uses `LOCAL_VERSION_CODE` (`1000`) and `${VERSION_MAJOR}.${VERSION_MINOR}.0-dev`, requiring no GitHub variables.
- **CI & Release builds (`scripts/resolve-android-version.mjs`):**
  1. Checks full Git history (`git rev-list --count HEAD`) and existing release tags (`v*.*.<seq>`).
  2. Computes `releaseSeq = max(maxTagSeq + 1, commitCount)`.
  3. Computes `versionCode = max(MIN_VERSION_CODE, 1000 + releaseSeq)` and `versionName = "${VERSION_MAJOR}.${VERSION_MINOR}.${releaseSeq}"` (matching release tag `v${versionName}`).
  4. Validates `1 <= versionCode <= 2100000000` (Android / Google Play maximum `versionCode`).
- **Why not raw `github.run_number`?** A workflow run number can reset if a workflow file is recreated or diverge across branches. Combining full-history commit count with existing Git release tags ensures `versionCode` increases strictly monotonically across every published release—even if a release workflow is re-run on the same commit.

---

## Permanent Release Signing Policy

**Release builds (`assembleRelease`) NEVER fall back to the Android debug certificate.**

If any of the four required signing variables (`SHEESH_KEYSTORE_PATH`, `SHEESH_KEYSTORE_PASSWORD`, `SHEESH_KEY_ALIAS`, `SHEESH_KEY_PASSWORD`) is missing or the keystore file does not exist, `android/app/build.gradle` immediately fails the release task with a clear error. Debug builds (`assembleDebug`, `testDebugUnitTest`) remain unaffected.

> **CRITICAL KEYSTORE WARNING:**
> Once you generate your ONE permanent release keystore, back it up securely offline (e.g. encrypted password manager / hardware backup). **If the permanent release keystore is lost, future APK updates signed with a different key CANNOT install over existing user installations on Android devices** (users would have to uninstall first, losing local app data unless backed up with Sheesh Backup Engine). Never commit `.jks` / `.keystore` files, base64 strings, or passwords to Git.

---

## Required GitHub Actions Secrets & Optional Fingerprint Variable

Configure these **4 GitHub Repository Secrets** before running a signed release build:

| Secret Name | Description |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | Base64-encoded contents of your permanent `.jks` / `.keystore` file (`base64 -w 0 sheesh-release.jks`) |
| `ANDROID_KEYSTORE_PASSWORD` | Password for the keystore file |
| `ANDROID_KEY_ALIAS` | Key alias inside the keystore (e.g., `sheeshsphone`) |
| `ANDROID_KEY_PASSWORD` | Password for the key alias |

### Configuring Expected Certificate Fingerprint (`EXPECTED_RELEASE_CERT_SHA256`)

Certificate SHA-256 fingerprints are **public verification metadata** (not secrets). Once you generate your permanent keystore:

1. Extract its SHA-256 fingerprint:
   ```bash
   keytool -list -v -keystore sheesh-release.jks -alias sheeshsphone | grep SHA256
   ```
2. Add a GitHub Actions **Repository Variable** (Settings → Secrets and variables → Actions → **Variables**) named:
   - `EXPECTED_RELEASE_CERT_SHA256` = `<64-hex-char SHA-256 fingerprint, colons optional>`
3. Every CI release build compares the signed Release APK certificate fingerprint against `EXPECTED_RELEASE_CERT_SHA256` and fails if it does not match.

---

## Verifying the Release APK

CI runs `scripts/verify-release-signing.sh <release-apk> [optional-debug-apk]`, which:

1. Runs `apksigner verify --verbose --print-certs` on `app-release.apk`.
2. Rejects an APK signed with `CN=Android Debug` (and, when a debug APK is passed as the optional second argument, one sharing its certificate).
3. Prints the public SHA-256 signing-certificate fingerprint and checks it against `EXPECTED_RELEASE_CERT_SHA256` when configured.

The release job passes only the release APK, because it no longer builds a debug APK: the debug-certificate rejection there relies on the `CN=Android Debug` check plus the pinned release fingerprint.

Run it locally after building a signed release:

```bash
export SHEESH_KEYSTORE_PATH=/absolute/path/to/sheesh-release.jks
export SHEESH_KEYSTORE_PASSWORD=...
export SHEESH_KEY_ALIAS=sheeshsphone
export SHEESH_KEY_PASSWORD=...

cd android && ./gradlew assembleRelease
cd ..
EXPECTED_RELEASE_CERT_SHA256=<optional-sha256> ./scripts/verify-release-signing.sh \
  android/app/build/outputs/apk/release/app-release.apk \
  android/app/build/outputs/apk/debug/app-debug.apk
```

---

## GitHub Actions CI/CD Flow (`.github/workflows/build-android.yml`)

1. **`verify-and-build-debug`** (runs on pushes, pull requests, and manual dispatch):
   - Runs `npm run check` and `npm test`.
   - Syncs Capacitor Android (`npx cap sync android`).
   - Resolves the monotonic Android version.
   - Runs `./gradlew testDebugUnitTest`, adding `assembleDebug` **only on pull requests** as a packaging gate. Release pushes produce no debug APK.
   - Confirms `assembleRelease` refuses to run without permanent signing credentials.
2. **Signed APK publication** (only on `main` pushes or a manual release dispatch):
   - Validates the four permanent signing secrets.
   - Decodes the keystore into the runner temp directory and always removes it.
   - Builds `assembleRelease` only — no `assembleDebug`, no `bundleRelease`.
   - Verifies the APK signature: rejects `CN=Android Debug` and enforces the permanent certificate pin (`EXPECTED_RELEASE_CERT_SHA256`).
   - Publishes one installable `sheeshs-phone-release.apk`, plus updater metadata, checksum and changelog. No AAB or debug APK is attached to releases.
3. **Manual `build-artifacts.yml`** (`workflow_dispatch` only, never publishes a release):
   - `debug-apk` → installable debug APK artifact for local testing.
   - `release-aab` → signed `.aab` artifact for a store upload, using the same permanent signing secrets and keystore cleanup as the release job.
