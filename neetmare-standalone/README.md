# Standalone NEETMARE for Android

This module builds an independent Android app with package ID `com.awwsheeshh.neetmare`. It installs, stores settings/packs and updates separately from the NEETMARE screen bundled in Sheesh's Phone. Shytstore publishes the signed APK and catalog metadata independently; new installs and app updates do not require a Sheesh's Phone APK update.

## Companion

The standalone Android edition always uses GREY. It has no connection to Sheesh's Lyf/Rumi storage and contains no companion selector. The existing system-app edition is unchanged and continues to use its own connected mascot.

## Anti-delete

Anti-delete is opt-in Android Device admin. While active, Android refuses to uninstall NEETMARE until the user deactivates its administrator in Android Settings. It requests no other Device admin policies. Android always leaves the device owner in control; this is an uninstall hurdle, not an irreversible lock.

## Build

```bash
node scripts/sync-standalone-neetmare.mjs
cd android
./gradlew :neetmare-standalone:assembleDebug
```

The standalone APK uses its own `SharedPreferences`, app ID, version and release tag. It bundles NEETMARE's question engine and the same Shytstore question-pack manifest. Pack updates are data-only. Android Accessibility is an explicit user permission and reports only foreground package changes; it does not read app content.
