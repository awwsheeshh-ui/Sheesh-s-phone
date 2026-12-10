# Re-Focus standalone acceptance report

Date: 2026-12-10
Branch: `feature/standalone-refocus`

## Deliverables

- Independent Capacitor Android project in this directory.
- Debug APK: `Re-Focus-debug.apk`.
- Application ID: `com.awwsheeshh.refocus`.
- App label and launcher activity: `Re-Focus` / `RefocusMainActivity`.

## Preservation and isolation

The original Re-Focus implementation remains in `web/js/refocus.js`, `web/css/refocus.css`, and the original `android/app` package. The preservation diff against `main` for those files is empty. The standalone project has its own `webDir`, Kotlin namespace, application ID, launcher activity, native preferences, manifest, and Capacitor configuration. It does not include the Sheesh's Phone launcher or unrelated app modules.

## Validation performed

- `npm run check`: passed.
- `node --test tests/refocus.test.js`: 10 passed.
- `node --test tests/refocus-pro.test.js tests/offline-standalone.test.js`: 11 passed.
- Standalone `./gradlew clean assembleDebug`: passed.
- APK badging verification: package `com.awwsheeshh.refocus`, version `1.0`, label `Re-Focus`, launcher `com.awwsheeshh.refocus.RefocusMainActivity`.
- APK manifest verification: Camera, Usage Access, Notification Access service, Accessibility service, Device Admin, and boot-related declarations are present.

## Installation

```bash
adb install -r Re-Focus-debug.apk
```

The original Sheesh's Phone APK uses a different application ID (`com.awwsheeshh.sheeshsphone`), so the two APKs can be installed simultaneously. Enable Usage Access and the `Re-Focus app blocker` Accessibility service from the Re-Focus Permissions screen before enabling blocking. Notification Access and Device Admin are optional and only needed for their corresponding features.

## Known platform limits

Shorts/Reels and browser URL matching are best-effort because they depend on third-party accessibility view IDs and URL-bar IDs. Periodic schedule reminders are checked by the accessibility service tick and are not guaranteed exact alarms. OEM battery-management policies may require auto-start/background exemptions. A physical-device coexistence test was not possible in this sandbox; the APK identity and manifest checks confirm package-level coexistence.
