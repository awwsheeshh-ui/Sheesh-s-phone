# Next Player — standalone Android project, work in progress

The requested standalone apps are **Music Pro** (the existing
`music-v2-standalone` project) and this modified Next Player. MPx has been
removed from the proposed distribution. Neither Music Pro 1.0.3 nor the
modified Next Player has been released from this branch.

## Next Player source and changes

Upstream: <https://github.com/anilbeesetti/nextplayer>, snapshot
`0d5205275523483331d7e50f52a6357bdebc31cb`, GPL-3.0 (`next/LICENSE`).
The source snapshot retains upstream notices. The `app/build.gradle.kts`
application ID is `com.awwsheeshh.nextplayer` with explicit Shytstore version
properties. Next's version catalog and Android module build files use compile
SDK 37.2; target SDK remains 37. The separate app identity does not migrate data
from or update upstream-signed packages. Its private data is outside Sheesh's
Phone's in-app backup unless a separate export/import is implemented.

CI has passed Next's debug unit tests, debug and unsigned release builds, and
checks of the debug package ID, version code and ARM native libraries. Real
installation and playback remain untested. `standalone-player-check.yml` also
records release dependency and native-library inventories; those are evidence
for review, not proof of license compliance or exact source correspondence.

## Remaining release gates

- Complete the dependency, native source and license review in
  `docs/STANDALONE_PLAYER_LICENSE_AUDIT.md`; supply required corresponding
  source and notices for the exact build.
- Confirm authorized stable signing credentials; use the guarded manual
  `next-candidate` workflow only after actual review. It uploads a signed
  candidate artifact, not a release, and has not been run.
- Verify the signed APK's package, version, checksum, ABI, signer and source
  availability before adding an Android-only Shytstore listing. Never list an
  unsigned APK. Device installation, playback, permissions, background
  behavior and interaction with Music Pro remain to be tested.

## Music Pro

`music-v2-standalone` retains `com.awwsheeshh.musicv2` and is built separately
from Next Player. Its version 1.0.3 release workflow can publish only from
main after signed build verification; the current catalog still accurately
points to the previously released Music v2 1.0.2 APK. The new version is not
released by the PR. See `docs/MUSIC_PRO.md` for migration and known limitations.
