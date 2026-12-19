# Video Pro

Video Pro is a standalone Android video library and player inspired by the **Local** experience in the supplied 3:53.98 MX Player recording. The implementation is deliberately limited to media already indexed on the device. It does not provide online catalogs, URL playback, file transfer, AI features, accounts, analytics, or advertising.

## Included

- A dark, blue-accented local library with recent playback, folder browsing, all-video and favourites shortcuts, search, sort, grid/list layouts, selection, details, sharing, and Android-confirmed deletion.
- MediaStore video indexing and thumbnails, with primary-storage/all-volume scanning and hidden-file visibility options.
- Sorting by indexed title/date, played time, playback status, length, size, resolution, path, and type. The reference's Frame rate entry is retained and explains its limitation when tapped; Android does not provide reliable frame-rate metadata for every indexed local video, so it is not silently treated as a date sort.
- Local playlists and favourites for the current process session.
- An ExoPlayer/Media3 player with a queue, play/pause, previous/next item, seeking, speed control, audio/subtitle track selection, external subtitle files, caption style/size, fit/crop/stretch, brightness/volume gestures, double-tap seeking, control locking, screen orientation, media information, and frame screenshots saved to Pictures/Video Pro.
- A standalone `com.awwsheeshh.videopro` Android package, separate from the Sheesh's Phone app.

The visual hierarchy and interaction model follow the supplied recording, but this is an independent implementation rather than a pixel-identical copy of MX Player. The Android system controls actual media codec availability; Video Pro uses Media3's device decoder path and does not ship MX Player's proprietary HW+ decoder or a bundled software codec pack. Compatibility therefore varies with Android version, device, and media format.

## Local-only and data behavior

The Android manifest removes both `INTERNET` and `ACCESS_NETWORK_STATE` even if a transitive library requests them. No ad SDK is included. Only the video-media permissions needed to enumerate local videos are requested; screenshot images are written through Android's MediaStore.

History, playback positions, preferences, favourites, and playlist edits are held in process memory for this initial release; they are not written to an app-private store and can reset when Android kills the app. This keeps the initial feature free of an unregistered persistent data store. `allowBackup` is disabled. The app does not upload or transmit the scanned filenames or media.

## Reference decisions

The supplied recording was reviewed over its full duration, using timestamped inspection and one-frame-per-second contact sheets. The implementation keeps its dark Local/Folders-first layout, bottom navigation, sort/view sheet, media manager, playback overlay, subtitle and decoder entry points, settings, and local file information. Reference items that need a service or network—such as URL streaming, online video surfaces, and file transfer—are intentionally omitted. No advertising surfaces are included.

The official MX Player listing currently says the app contains ads and in-app purchases. It advertises hardware acceleration, multi-core decoding, zoom/pan, subtitle gestures, a privacy folder, and kids lock. Video Pro follows the relevant local-player interaction ideas but intentionally does not reproduce ads or online features. The MX Player support pages also explain that decoder support depends on device hardware, Android media framework, codec/profile, and container support; Video Pro therefore reports device decoder compatibility rather than promising playback of every file.

## Build and release

- Android module: `video-pro-standalone/` (included from `android/settings.gradle`).
- Version source: `video-pro-standalone/version.json`.
- Build workflow: `.github/workflows/build-video-pro.yml`.
- Pull requests build and test the debug APK. A signed release and Shytstore catalog publication are restricted to the workflow's main-branch release path and the repository signing secrets.
- The Shytstore catalog lists the app as `coming_soon` until a signed APK is published. The existing release workflow will write the actual APK URL and SHA-256 digest into the catalog.

## Reference sources

- MX Player Google Play listing, checked 2026-12-19 (listing says “Updated on Dec 3, 2026”): <https://play.google.com/store/apps/details?id=com.mxtech.videoplayer.ad>. The listing describes hardware acceleration, multi-core decoding, zoom/pan, subtitle gestures, supported subtitle types, and required permissions; it also labels the MX Player app as containing ads and in-app purchases.
- MX Player official “Video Playback” support folder, checked 2026-12-19: <https://support.mxplayer.in/support/solutions/folders/43000574902>. Its decoder articles explain that HW playback depends on device chipsets, media-framework middleware, codecs/profiles, and file extractors, and that capabilities vary by device.
