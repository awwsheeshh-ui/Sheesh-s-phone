# Re-Focus standalone Android app

This directory is an independent Capacitor Android application extracted from the original Re-Focus implementation in `web/js/refocus.js`, `web/css/refocus.css`, and the native `Refocus*` Kotlin classes. It contains no Sheesh's Phone launcher, unrelated apps, or shared runtime storage.

## Identity and isolation

- App name: **Re-Focus**
- Application ID: `com.awwsheeshh.refocus`
- Native preferences use the standalone package's private storage.
- The original `com.awwsheeshh.sheeshsphone` module and Re-Focus implementation are not modified by this project.

## Build

```bash
npm install
npm run android:debug
# output: android/app/build/outputs/apk/debug/app-debug.apk
```

Release builds require the separately configured signing variables used by the release workflow. Do not install a debug APK over a signed production build with the same package unless that is intentional.

## Android permissions

Re-Focus requests Usage Access for screen-time/statistics/daily limits, Accessibility for blocking, optional Notification Access for notification blocking, optional Device Admin for uninstall protection, and Camera for Stamp Book photos. Android OEM battery restrictions may require the user to allow auto-start/background operation.

Shorts/Reels and browser URL detection remain best-effort because they rely on app-internal accessibility view IDs and URL-bar IDs that third-party app updates can change. Alarm reminders are checked by the accessibility service's periodic tick when the device is awake; Android does not guarantee an exact alarm from this implementation.
