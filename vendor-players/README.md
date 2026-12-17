# Standalone players — work in progress

These are **separate Android projects**, not phone-internal modules. Neither is
published in Shytstore yet. Debug builds, release signing, APK metadata,
playback and installation have not been verified. Do not publish these projects
or enable an install listing until the checks below succeed.

## Source and modifications

| Directory | Upstream | Snapshot | License |
| --- | --- | --- | --- |
| `mpx/` | https://github.com/mohammedbakri123/MPx-player (master) | `91e1653dcee31d1094de9708adb4ce898c4e5b10` | GPL-3.0; see `mpx/LICENSE` |
| `next/` | https://github.com/anilbeesetti/nextplayer (main) | `0d5205275523483331d7e50f52a6357bdebc31cb` | GPL-3.0; see `next/LICENSE` |

The upstream trees are copied without their Git metadata. Existing copyright
and license notices are retained. At this stage only the following upstream
files have been modified, with comments in the modified sections:

- `mpx/app/build.gradle.kts`: application ID is `com.awwsheeshh.mpxplayer`;
  disable both upstream self-update flavors because their APK signatures are
  not our signatures; use explicitly supplied Shytstore version properties,
  rather than accidentally reading the outer repository's Git tags; also
  request a universal APK containing both ARM ABIs. This does not add x86.
- `next/app/build.gradle.kts`: application ID is
  `com.awwsheeshh.nextplayer`; use the same explicit version properties.
- Next's `gradle/libs.versions.toml` and Android module build files: compile
  against API 37.2, the SDK platform available on CI. The target SDK remains
  the upstream value of 37; this build configuration is not yet verified.

These IDs have not been tested. Separate identities allow co-installation in
principle but do not migrate data from upstream packages. Android prevents
updates across mismatched signatures. The upstream README/package references
may describe the original releases, not these work-in-progress builds.

## Building

Each project has its own Gradle wrapper and dependency graph. They must not be
included in `android/settings.gradle`. Upstream requires Android SDK packages,
JDK 21 for the build toolchains, and access to Google Maven, Maven Central,
Gradle distributions and JitPack. MPx declares SDK 36 extension 19. Next
Player uses API 37.2; dependency compatibility is still unproven in CI.

With those prerequisites, preliminary debug checks are:

```
(cd vendor-players/mpx && ./gradlew :app:testGithubDebugUnitTest :app:assembleGithubDebug)
(cd vendor-players/next && ./gradlew :app:testDebugUnitTest :app:assembleDebug)
```

`.github/workflows/standalone-player-check.yml` is a debug-only initial CI
check. MPx debug build and unit tests passed in an earlier run before the
ARM-universal APK change; that change still needs verification. The initial
Next run found no SDK 37.0.
An SDK 36 experiment failed because dependencies require SDK 37. The API
37.2 configuration has not yet been verified. It intentionally cannot publish. Build version
properties `-PshytstoreVersionCode=<integer>` and
`-PshytstoreVersionName=<version>` override development defaults; no values
are a release promise. No release signing configuration or signing keys are
provided here.

## Release gates still outstanding

- Review all upstream and third-party notices, native libraries and licenses,
  and provide complete corresponding source and attribution with distribution.
  Including the upstream GPL texts alone is not a completed license review.
- Run both upstream test suites and debug/release builds; inspect actual APK
  package IDs, version codes, signatures and ABI contents. MPx currently builds
  separate ARM APKs, while the existing Shytstore catalog assumes one APK per
  app. A universal ARM APK is now requested but its contents and installation
  must be verified; it does not support x86-only devices.
- Design permanent signing, versioning, verified APK release, checksums and
  source-release procedures. Do not use upstream signing identities or expect
  upstream-signed apps to accept our updates.
- Test install, upgrade, video/audio playback, storage permissions, background
  playback and interference with Music Pro on real Android devices/emulators.
- Add Shytstore Android-only listings only after signed assets exist and match
  the catalog metadata. Internal targets must remain unavailable. These apps'
  private data is outside the phone's in-app backup unless a separate export or
  import solution is implemented; do not claim otherwise.
