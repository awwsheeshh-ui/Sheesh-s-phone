# Standalone players — work in progress

These are **separate Android projects**, not phone-internal modules. Neither is
published in Shytstore yet. Debug builds and their package IDs have passed CI;
release signing, playback and installation have not been verified. Do not publish these projects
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
  the upstream value of 37; debug builds and unit tests passed in CI.

CI checked the debug package IDs; actual co-installation has not been tested.
Separate identities allow co-installation in principle but do not migrate data from upstream packages. Android prevents
updates across mismatched signatures. The upstream README/package references
may describe the original releases, not these work-in-progress builds.

## Building

Each project has its own Gradle wrapper and dependency graph. They must not be
included in `android/settings.gradle`. Upstream requires Android SDK packages,
JDK 21 for the build toolchains, and access to Google Maven, Maven Central,
Gradle distributions and JitPack. MPx declares SDK 36 extension 19. Next
Player uses API 37.2. Both debug builds passed in CI.

With those prerequisites, preliminary debug checks are:

```
(cd vendor-players/mpx && ./gradlew :app:testGithubDebugUnitTest :app:assembleGithubDebug)
(cd vendor-players/next && ./gradlew :app:testDebugUnitTest :app:assembleDebug)
```

`.github/workflows/standalone-player-check.yml` is a debug-only initial CI
check. Both debug builds and their package IDs, version codes and ARM libraries
passed CI. Both unsigned release builds also passed CI on commit `8a5fc84`;
the workflow cannot publish.
Build version
properties `-PshytstoreVersionCode=<integer>` and
`-PshytstoreVersionName=<version>` override development defaults; no values
are a release promise. No release signing configuration or signing keys are
provided here.

## Release gates still outstanding

- Review all upstream and third-party notices, native libraries and licenses,
  and provide complete corresponding source and attribution with distribution.
  Including the upstream GPL texts alone is not a completed license review; see
  `docs/STANDALONE_PLAYER_LICENSE_AUDIT.md` for the current findings.
- Run both upstream test suites and debug/release builds; inspect actual APK
  package IDs, version codes, signatures and ABI contents. MPx currently builds
  separate ARM APKs, while the existing Shytstore catalog assumes one APK per
  app. MPx universal debug APK contains both ARM ABIs according to CI; actual
  installation remains untested. It does not support x86-only devices.
- Design permanent signing, versioning, verified APK release, checksums and
  source-release procedures. Do not use upstream signing identities or expect
  upstream-signed apps to accept our updates.
- Test install, upgrade, video/audio playback, storage permissions, background
  playback and interference with Music Pro on real Android devices/emulators.
- Add Shytstore Android-only listings only after signed assets exist and match
  the catalog metadata. Internal targets must remain unavailable. These apps'
  private data is outside the phone's in-app backup unless a separate export or
  import solution is implemented; do not claim otherwise.

## Signing preparation

`scripts/sign-standalone-player-release.sh` is an opt-in signing guard, not a
publisher or a complete release workflow. It requires an existing unsigned APK,
Android SDK `apkanalyzer`, `zipalign` and `apksigner`, a production keystore,
and a separately pinned production certificate SHA-256. It checks the package,
version, ARM libraries, signature, certificate and alignment and refuses to
overwrite output. Supply credentials only through environment variables; do not
commit them. The script has only been tested with mock tools, not a real key or
APK. Signing does not substitute for the pending license/source review, release
build checks, device tests, or Shytstore publication safeguards.

The manual `Build Debug APK or Release AAB (manual)` workflow also offers
`mpx-candidate` and `next-candidate`. These paths require explicit confirmation
that source, licensing and third-party notices were reviewed, use the existing
production signing secrets and pinned release certificate, and upload a signed
APK and checksum as a seven-day workflow artifact. They **do not** create a
GitHub Release or update Shytstore. Neither candidate path has been run or
verified yet. Do not confirm the review input or distribute candidates until
the review is actually complete. This candidate version is 1.0.0 / code 1;
versioning and immutable publication checks still need to be finalized.
