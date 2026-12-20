import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';

const root = path.resolve(import.meta.dirname, '..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');

const manifestText = read('video-pro-standalone/src/main/AndroidManifest.xml');
const buildGradle = read('video-pro-standalone/build.gradle');
const mainActivity = read('video-pro-standalone/src/main/java/com/awwsheeshh/videopro/MainActivity.kt');
const playerActivity = read('video-pro-standalone/src/main/java/com/awwsheeshh/videopro/VideoPlayerActivity.kt');

test('Video Pro is a separate offline Android package with no granted network or ad capability', () => {
  assert.match(buildGradle, /applicationId "com\.awwsheeshh\.videopro"/);
  assert.match(manifestText, /android:name="android\.permission\.INTERNET" tools:node="remove"/);
  assert.equal((manifestText.match(/android\.permission\.INTERNET/g) || []).length, 1, 'no active Internet permission is declared');
  assert.match(manifestText, /android:name="android\.permission\.ACCESS_NETWORK_STATE" tools:node="remove"/);
  assert.equal((manifestText.match(/android\.permission\.ACCESS_NETWORK_STATE/g) || []).length, 1, 'no active network-state permission is declared');
  assert.doesNotMatch(buildGradle, /(^|\s)(com\.google\.android\.gms:play-services-ads|com\.google\.ads:)/);
  assert.match(manifestText, /android:allowBackup="false"/);
});

test('Video Pro is registered in Gradle, the logo registry, and the pending standalone catalog', () => {
  assert.match(read('android/settings.gradle'), /include ':video-pro-standalone'/);
  assert.match(read('web/js/logos.js'), /'video-pro': \{ name: 'Video Pro', file: 'video-pro\.svg' \}/);
  assert.ok(fs.existsSync(path.join(root, 'web/assets/logos/video-pro.svg')));
  const catalog = JSON.parse(read('store/manifest.json'));
  const app = catalog.apps.find(item => item.id === 'video-pro');
  assert.ok(app, 'Video Pro has a catalog entry');
  assert.equal(app.name, 'Video Pro');
  const android = app.platforms.android;
  assert.equal(typeof android.available, 'boolean');
  if (android.available) {
    assert.match(android.apkUrl, /^https:\/\/github\.com\/awwsheeshh-ui\/Sheesh-s-phone\/releases\/download\//);
    assert.match(android.sha256, /^[a-f0-9]{64}$/);
  } else {
    assert.equal(android.apkUrl, null);
    assert.equal(android.sha256, null);
  }
  assert.equal(app.platforms.android.packageName, 'com.awwsheeshh.videopro');
  assert.match(read('.github/workflows/build-video-pro.yml'), /app-id: 'video-pro'/);
});

test('Video Pro release only advertises Android while existing Shytstore publishers keep their default', () => {
  const videoWorkflow = parse(read('.github/workflows/build-video-pro.yml'));
  const reusableWorkflow = parse(read('.github/workflows/reusable-shytstore-publish.yml'));
  assert.equal(videoWorkflow.jobs.publish.with['publish-internal'], false);
  assert.equal(reusableWorkflow.on.workflow_call.inputs['publish-internal'].default, true);
  assert.match(read('.github/workflows/reusable-shytstore-publish.yml'), /if \$publishInternal == "true" then[\s\S]*?\.platforms\.internal\.available=true/);
});

test('the player has true playlist navigation and local-only subtitle/file actions', () => {
  assert.match(playerActivity, /setMediaItems\(mediaItems/);
  assert.match(playerActivity, /seekToPreviousMediaItem\(\)/);
  assert.match(playerActivity, /seekToNextMediaItem\(\)/);
  assert.match(playerActivity, /ActivityResultContracts\.OpenDocument\(\)/);
  assert.match(playerActivity, /takeScreenshot\(\)/);
  assert.doesNotMatch(playerActivity, /https?:\/\//);
});

test('sort and settings controls mutate session state and are not duplicate recursive declarations', () => {
  assert.match(mainActivity, /private var sortFieldsOpen = false/);
  assert.match(mainActivity, /if \(sort == "Frame rate"\)/);
  assert.match(mainActivity, /Frame-rate sorting is unavailable/);
  assert.match(mainActivity, /VideoPreferences\.visibleFields/);
  assert.match(mainActivity, /VideoPreferences\.defaultSpeed =/);
  assert.equal((mainActivity.match(/private fun selectCell\(/g) || []).length, 1);
  assert.doesNotMatch(mainActivity, /private fun selectCell\([^\n]*\): View = selectCell\(/);
  assert.match(mainActivity, /selected = videos\.mapTo\(linkedSetOf\(\)\)/);
});
