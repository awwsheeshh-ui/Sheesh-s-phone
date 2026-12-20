import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = path => readFileSync(path, 'utf8');
const base = 'video-master-standalone/src/main/';
const manifest = read(base + 'AndroidManifest.xml');
const library = read(base + 'java/com/awwsheeshh/videomaster/MainActivity.java');
const player = read(base + 'java/com/awwsheeshh/videomaster/PlayerActivity.java');

test('Video Master stays separate and has no network permission', () => {
  assert.match(read('video-master-standalone/build.gradle'), /applicationId 'com\.awwsheeshh\.videomaster'/);
  assert.match(manifest, /android\.permission\.INTERNET" tools:node="remove"/);
  assert.match(manifest, /android\.permission\.ACCESS_NETWORK_STATE" tools:node="remove"/);
  assert.match(player, /!"content"\.equals\(uri\.getScheme\(\)\)/);
  assert.match(manifest, /android:name="\.PlayerActivity" android:exported="false"/);
});

test('library handles Android 14 partial access and guards stale scans', () => {
  assert.match(manifest, /READ_MEDIA_VISUAL_USER_SELECTED/);
  assert.match(library, /getExternalVolumeNames/);
  assert.match(library, /generation != scanGeneration/);
  assert.match(library, /IS_PENDING/);
  assert.match(library, /worker\.shutdownNow\(\)/);
});

test('player releases on stop and persists supported settings and positions', () => {
  assert.match(player, /onStop\(\) \{ releasePlayer\(\)/);
  assert.match(player, /player\.release\(\)/);
  assert.match(player, /putLong\("position:" \+ uri/);
  assert.match(player, /setHandleAudioBecomingNoisy\(true\)/);
  assert.match(player, /setAudioAttributes/);
  assert.match(player, /ACTION_OPEN_DOCUMENT/);
  assert.match(player, /clearOverridesOfType\(type\)/);
});

test('development source retains offline gesture, queue and favourite paths', () => {
  assert.match(library, /putStringSet\("favourites"/);
  assert.match(library, /putStringSet\("playlist:" \+ name/);
  assert.match(library, /putStringArrayListExtra\("queue"/);
  assert.match(player, /changeVideo\(-1\)/);
  assert.match(player, /changeVideo\(1\)/);
  assert.match(player, /getBoolean\("gestures", true\)/);
  assert.match(player, /setStreamVolume\(AudioManager\.STREAM_MUSIC/);
  assert.match(player, /attrs\.screenBrightness/);
  assert.match(player, /setUseController\(!locked\)/);
});
