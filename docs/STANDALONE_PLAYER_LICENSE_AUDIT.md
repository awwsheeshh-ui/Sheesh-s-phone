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

## Actual unsigned-build inventory (not a completed audit)

CI run [50330005821](https://github.com/awwsheeshh-ui/Sheesh-s-phone/actions/runs/50330005821),
PR head `58681f4`, built an **unsigned** universal release APK and recorded its
release runtime classpath and native library hashes. Copies are retained in
`docs/release-audits/next-58681f4/`. The dependency report's original SHA-256
is `a6b4bf0c48666d10bda3d0450608de48576c1dd3e7386b7394bc5a787717c4e6`;
the committed copy has trailing whitespace removed and SHA-256
`a325b6d5d9105fde74f553e72ec9a85e7fcbcbf5bda62d02ae8dd7f788bab23e`.
The native inventory SHA-256 is
`df229a7ad65f61fd405999e3f635a3141a62a286376953925431eff876597882`.
The unsigned APK itself had SHA-256
`959b17784398deffe14374b424e7a6230e37da2486fb2ee9f6dcabd2e441cc83`.
These values describe only that CI build, not an eventual signed candidate.

The resolved graph identifies `nextlib-media3ext` and `nextlib-mediainfo` at
`1.12.0-rc01-0.20.0` and AndroidX Media3 at `1.12.0-rc01`. The unsigned APK
contains `libass`, `libavcodec`, `libavformat`, `libavutil`, `libmedia3ext`,
`libmediainfo`, `libswresample`, `libswscale` and two AndroidX native libraries
for each of arm64-v8a, armeabi-v7a, x86, and x86_64. The presence of an ABI
is not a device playback test or a declaration of support.

The tagged NextLib script sets FFmpeg `--enable-version3` and links several
native dependencies statically; it also downloads named upstream source
archives without verifying pinned archive hashes. These observations do not
establish what source or configuration produced the actual Maven AARs, nor
whether every notice and source obligation is satisfied. The dependency report
contains Gradle constraints marked `(c)`, which are not themselves proof of a
packaged component. Exact AAR contents, their build provenance, native licenses,
corresponding source and notices are still unresolved.

## AAR-to-APK comparison (additional evidence, not source correspondence)

In [CI run 50342255792](https://github.com/awwsheeshh-ui/Sheesh-s-phone/actions/runs/50342255792)
on PR head `09180f5`, the actual cached `nextlib-media3ext` and
`nextlib-mediainfo` AARs were hashed and compared to the unsigned universal
APK. The machine-readable reports are in `docs/release-audits/next-09180f5/`.
The `nextlib-aars.json` SHA-256 is
`71abe651d212e647370ab05a6418cdaa00ec8db9cc867002b0d4444be01d0550`.

- Media3 extension AAR SHA-256:
  `1f4ae8c2b0f500bf21616e45cb4168246c3f21eeb30b77e24fffa19fc7d00848`.
  All 28 native entries matched the unsigned APK byte-for-byte.
- Mediainfo AAR SHA-256:
  `1ae0c30522de8249f13b2a9d62582598a1bb76ca5c4dcb91f013b199ae29edcc`.
  All 24 native entries matched the unsigned APK byte-for-byte. Some native
  libraries appear in both AARs, so these counts are not 52 unique files.
- The seven `assets/native-dependencies/` files in the extension AAR, including
  FreeType's FTL.TXT, matched APK assets byte-for-byte. This does not establish
  that all required licenses are present or displayed to users; FFmpeg, mbedTLS,
  dav1d and every other dependency still need a complete review.
- This run's unsigned APK SHA-256 was
  `c40c2fa438282b9bb48565b92ad7810c123e988c0bc7c8847559a36d54bcfa8e`,
  different from the earlier unsigned build's hash. A candidate must be checked
  independently; these reports must not be substituted for its own evidence.

Matching binaries prove which AAR files were included in this unsigned build;
they do not prove those AARs were produced from the tagged source scripts or
that their sources and notices satisfy distribution obligations.

## Before the Next candidate is distributed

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
