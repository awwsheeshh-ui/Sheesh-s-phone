# Native Android updater

The updater is a Capacitor-native Kotlin feature. It checks the public GitHub Releases API for the repository's latest published stable release, then requires the release's `release-metadata.json`, `sheeshs-phone-release.apk`, and `sheeshs-phone-release.apk.sha256` assets before showing it. Drafts and prereleases are rejected, metadata must match the API tag and application ID, and `versionCode` must be greater than the installed code.

## Release metadata contract

The Android release workflow (`.github/workflows/build-android.yml`) first builds the APK/AAB with the permanent CI keystore, runs the existing APK/AAB signature-verification script, creates the APK SHA-256 file and `release-metadata.json`, uploads all assets to a **draft** release, and only then publishes it. The manifest schema is version 1 and includes application ID, version code/name, tag, exact release APK URL/name, SHA-256, changelog, readiness marker, optional minimum supported version, and critical flag. The generator is `scripts/create-release-metadata.mjs`.

`publicationStatus: "ready"` means that the generated metadata and release assets are staged; the Android client additionally requires GitHub's release API to report `published_at`, `draft: false`, and `prerelease: false`. The workflow's existing monotonic version-code resolver and permanent signing configuration are unchanged.

## Local verification and installation

APK bytes are downloaded to `cache/updates` (never public storage), streamed with progress, synced, hashed, and discarded if incomplete or cancelled. Before every installer launch, Android package metadata is inspected and the updater requires the configured application ID, matching metadata version code/name, a higher version code than installed, and the expected permanent signing-certificate SHA-256 pin. The certificate pin is compiled into `UpdatePolicy` from the release certificate fingerprint supplied for this project; it is not a keystore or secret. The published checksum guards transfer/asset integrity; the independent certificate pin is the authenticity check.

Installation uses a narrowly scoped `FileProvider` authority exposing only `cache/updates/` and Android's package installer. On Android 8+, the user may need to allow this app to request installs. Android always shows its confirmation UI; no silent install, device-admin, accessibility, or storage permission is used for updates. Installing the same package ID with the same signing certificate updates it in place and leaves app data intact. The updater never uninstalls the current package.

## Scheduling and Rumi

Unique WorkManager work checks with a connected-network constraint every 12 hours and on app startup. Users can disable automatic checks; manual checks remain available. Release announcements are deduplicated by tag and honor Rumi's existing global quiet mode and quiet-hour window. Android notifications open the update details; if Rumi announcements are enabled and the existing Rumi companion is enabled with overlay permission, the existing floating service is reused for discovery/progress/ready/install reactions. Otherwise the app relies on ordinary Android notifications and its Settings update panel. Notifications and overlays remain optional.

No telemetry is sent. Network calls are limited to GitHub release metadata/assets; verification occurs on-device.

## Build note

Run `cd android && ./gradlew testDebugUnitTest assembleDebug` with JDK 17 and Android SDK/build-tools installed. Signed release APK/AAB builds continue to require the permanent `SHEESH_*` signing environment and the existing signature-verification script; the updater does not package or access the keystore.
