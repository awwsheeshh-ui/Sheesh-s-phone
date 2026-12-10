# Standalone Re-Focus Android app

This module builds a separate Android application with application ID `com.awwsheeshh.refocus`. It does not replace, update or share app-private storage with Re-Focus embedded in Sheesh's Phone.

## Source and runtime

- Android module: `refocus-standalone/`
- UI: copied from the existing `web/js/refocus.js` and `web/css/refocus.css` into standalone Capacitor assets.
- Native enforcement: independent copies of the Re-Focus engine, usage tracker, AccessibilityService, notification listener, blocker/reminder activities and Device Admin receiver.
- Native integrations to Rumi and Sheesh's Phone are deliberately removed. Standalone Re-Focus must not require either app.
- User configuration remains in app-private local storage and its own SharedPreferences.

## Build

Debug APK:

```bash
cd android
./gradlew :refocus-standalone:assembleDebug
```

Output:

`android/refocus-standalone/build/outputs/apk/debug/refocus-standalone-debug.apk`

A signed release uses the same configured release keystore secrets as Sheesh's Phone unless dedicated `REFOCUS_*` signing secrets are configured. Keep the signing certificate stable for all subsequent Re-Focus updates.

## Shytstore

The Re-Focus Android catalog entry is the only target intended for distribution. Its internal target remains unavailable. Its APK URL and SHA-256 remain unset until a signed APK has actually been built and attached to a GitHub Release. The in-phone Re-Focus target stays unavailable.

## Permissions

Blocking features require the user to explicitly enable Android Usage Access, Accessibility, and (if notification blocking is enabled) Notification Access. Optional camera use supports the Stamp Book. Android presents the normal system permission screens; the app does not silently grant privileged access.
