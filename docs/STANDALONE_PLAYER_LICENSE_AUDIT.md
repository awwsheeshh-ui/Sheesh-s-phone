# Standalone player licensing — incomplete release review

**Do not release or mark the manual candidate review confirmed yet.** This
records source inspection, not a legal opinion or a completed transitive
license/corresponding-source review.

## Source snapshots and modifications

- Next Player: <https://github.com/anilbeesetti/nextplayer>, main
  `0d5205275523483331d7e50f52a6357bdebc31cb`. The copied tree contains the
  upstream GPL-3.0 text in `vendor-players/next/LICENSE`. Modifications are
  recorded in `vendor-players/README.md` and marked in changed build files.

The copied project preserves its upstream source tree and notices, but the mere
presence of its GPL text is not sufficient evidence of compliance for a
particular binary. Each published binary must be linked to the exact source,
patches, build instructions and applicable notices for that build.

## Third-party / native review findings

- Next Player declares the `nextlib` Media3/mediainfo artifacts, AndroidX
  Media3 and network libraries, among others. The README notes an FFmpeg
  extension. Its settings include an AboutLibraries screen, but that alone is
  not proof it includes every transitive/native component or their required
  texts and source. The NextLib upstream tag `v1.12.0-rc01-0.20.0` resolves
  to `78668a7586e4b75851b1216eaf173dd0def96644` in
  <https://github.com/anilbeesetti/nextlib>. Its tagged `ffmpeg/setup.sh`
  specifies FFmpeg 9.0.1, dav1d 1.5.4, libass 0.17.5 and other native
  dependencies. The setup script copies several native dependency license texts
  into its build output, but the exact correspondence to the published AARs,
  their packaged notices, build flags and all native source archives still need
  verification.
- Next depends on versions resolved by Gradle. The player CI now records each
  release runtime dependency tree and SHA-256 hashes for native libraries in
  its unsigned universal APK as a workflow artifact. These inventories help
  reviewers locate the binaries to investigate, but are not a dependency lock,
  an SBOM, license attribution, evidence of native source correspondence, or
  proof that a later signed build has identical inputs. Review the evidence for
  the exact candidate, not only version catalogs or upstream README descriptions.

## Before either candidate is distributed

1. Resolve and record each release dependency graph, AAR/JAR/native library and
   version. Collect applicable copyright notices, complete required license
   texts and modification notices; verify each dependency's license and
   compatibility with the planned distribution.
2. Identify exact corresponding source and build/install scripts for each
   distributed GPL-covered component and binary, including FFmpeg/nextlib
   and any relevant build configuration. Verify that it can be supplied for
   the precise candidate, not just a moving upstream branch.
3. Make the complete required notices and GPL texts accessible in the app and
   distribution. Add the actual immutable source location for that candidate
   to the app and release notes. Do not advertise a source URL until it exists.
4. Verify Android release signing, SHA-256 and ABI metadata against the exact
   signed APK; document key stability and license/source availability. A debug
   or unsigned APK is not a Shytstore release.
5. Only then may the manual candidate workflow's review confirmation be set.
   The candidate workflow itself never publishes a GitHub Release or changes
   the Shytstore catalog. Device testing and normal CI gates are separate.
