# Building & Installing Sheesh's Phone for Android

**Sheesh's Phone** (`com.awwsheeshh.sheeshsphone`) is packaged with **Capacitor 6** + **Kotlin** native plugins (`SheeshStorage`, `SheeshMedia`, `SheeshNative`), running 100% offline-first on Android 7.0+ (`minSdk 24`, `targetSdk 34`).

---

## Prerequisites

- **Node.js 22+** and **npm**
- **JDK 17** (Temurin / OpenJDK 17)
- **Android SDK** (Platform 34, Build-Tools 34.x) via Android Studio or `sdkmanager`

---

## Quick Local Build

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

3. Build the Debug APK:

   ```bash
   cd android
   ./gradlew assembleDebug
   ```

   Output:
   `android/app/build/outputs/apk/debug/app-debug.apk`

4. Build the Release APK & Play Store App Bundle (AAB):

   ```bash
   cd android
   ./gradlew assembleRelease bundleRelease
   ```

   Outputs:
   - `android/app/build/outputs/apk/release/app-release.apk` (signed with debug keystore unless release signing env vars are provided)
   - `android/app/build/outputs/bundle/release/app-release.aab`

---

## Installing via ADB

Connect an Android device with USB Debugging enabled (or start an Android Emulator):

```bash
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

---

## Release Keystore Signing

Generate a private upload keystore (never commit `.jks` / `.keystore` files or passwords to Git):

```bash
keytool -genkey -v -keystore sheesh-release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias sheeshsphone
```

Provide signing environment variables locally or via GitHub Actions Repository Secrets (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`):

```bash
export SHEESH_KEYSTORE_PATH=/absolute/path/to/sheesh-release.jks
export SHEESH_KEYSTORE_PASSWORD=...
export SHEESH_KEY_ALIAS=sheeshsphone
export SHEESH_KEY_PASSWORD=...

cd android && ./gradlew assembleRelease bundleRelease
```

---

## GitHub Actions CI/CD

Every push and pull request runs `.github/workflows/build-android.yml`, which:
1. Executes `npm run check` and `npm test` (143+ automated tests).
2. Runs `npx cap sync android`.
3. Runs `./gradlew testDebugUnitTest assembleDebug assembleRelease bundleRelease`.
4. Uploads `sheeshs-phone-debug-apk`, `sheeshs-phone-release-apk`, and `sheeshs-phone-release-aab` as downloadable artifacts.
