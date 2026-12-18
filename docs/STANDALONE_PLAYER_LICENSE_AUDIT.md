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

### Candidate upstream source tags (not archive verification)

On inspection, GitHub tag references corresponding to versions named in
NextLib's `ffmpeg/setup.sh` resolved to the commits below. These are starting
points for gathering source, **not proof** that the source archives downloaded
by upstream CI were byte-identical to these Git trees. In particular, release
archives can contain generated files or submodules that a tag archive omits;
FreeType and Fontconfig also need their actual release archives reviewed.

| Project | Named tag | Commit resolved |
| --- | --- | --- |
| FFmpeg/FFmpeg | `n9.0.1` | `bf1b838f2ab88b4f8fd83443325c782ea0e0f7fa` |
| Mbed-TLS/mbedtls | `mbedtls-3.6.7` | `068ff080b369adfac81509f9b57b2afabaf82dc5` |
| videolan/dav1d | `1.5.4` | `54706fc6bc0cdecab7e9593974a4039cc038fca7` |
| libass/libass | `0.17.5` | `4a05d8127f525943ebf45fdc6497c9e665947f0d` |
| fribidi/fribidi | `v1.0.16` | `68162babff4f39c4e2dc164a5e825af93bda9983` |
| harfbuzz/harfbuzz | `14.4.0` | `36cb489cb02ce4b92099669ba9f9bea348eff93f` |
| libexpat/libexpat | `R_2_8_4` | `12cf0b1f25f026a022fe728ad8f7e3d017285b80` |
| adah1972/libunibreak | `libunibreak_7_0` | `3ce4bfa3129ff3738046a44a6db533d2ce25af2b` |

### Upstream CI comparison

The upstream [NextLib build run 49562935799](https://github.com/anilbeesetti/nextlib/actions/runs/49562935799)
reported success on source commit `78668a7586e4b75851b1216eaf173dd0def96644`.
Its public `nextlib-release` artifact metadata lists ZIP SHA-256
`b6da2e077b014893250ae8df641db60afe5efdf6a1d25612d0619897c9384a5d`.
Our read-only [audit run 50351641174](https://github.com/awwsheeshh-ui/Sheesh-s-phone/actions/runs/50351641174)
downloaded that artifact and hashed its AARs: both full AAR SHA-256 values
match the Maven AARs above, and all 28 and 24 respective native entries match
the unsigned APK. Its report is
`docs/release-audits/next-09180f5/upstream-ci-aar-comparison.json` (SHA-256
`54a02431d9ed38ee479152ed311a0ddcb7c933802dd70a6e194c7c9534c62ffd`).
A separate upstream [publish run 49562993157](https://github.com/anilbeesetti/nextlib/actions/runs/49562993157)
on the same commit reports successful native build and Sonatype publication.

This is strong evidence linking these actual AAR bytes to the tagged NextLib
CI source. It is **not** proof of exact third-party source archives: the build
script downloads those without recording their hashes. The precise source
archives, complete notices and all obligations, including those of statically
linked components, remain unverified. No claim of completed review or release
readiness follows from the comparison.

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
