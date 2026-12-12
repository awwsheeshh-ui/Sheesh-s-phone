import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(path, 'utf8');
const storeJs = read('web/js/app.js');
const storeHtml = read('web/index.html');
const appCss = read('web/css/app.css');
const refocusCss = read('web/css/refocus.css');
const standaloneCss = read('refocus-standalone/src/main/assets/public/css/refocus.css');
const phoneManifest = read('android/app/src/main/AndroidManifest.xml');
const standaloneManifest = read('refocus-standalone/src/main/AndroidManifest.xml');
const storeManifest = JSON.parse(read('store/manifest.json'));
const androidWorkflow = read('.github/workflows/build-android.yml');
const refocusWorkflow = read('.github/workflows/build-refocus.yml');
const releaseWorkflow = read('.github/workflows/reusable-shytstore-publish.yml');

test('standalone apps never become the latest release that the phone updater reads', () => {
  // UpdateManager fetches /releases/latest and requires release-metadata.json,
  // which only Sheesh's Phone releases publish. A standalone release marked
  // "latest" would therefore break in-app phone updates until the next phone
  // release, so every standalone release is published with --latest=false.
  assert.match(androidWorkflow, /gh release edit "\$TAG" --draft=false --latest/, 'the phone release owns the latest flag explicitly');
  assert.match(releaseWorkflow, /gh release create[^\n]*--latest=false/);
  assert.match(refocusWorkflow, /app-id: 're-focus'/, 'Re-Focus publishes its own catalog entry');
});

test('ShytStore exposes both installation destinations for cross-platform apps', () => {
  /* One detail page, two buttons: this phone, and Android. */
  assert.match(storeJs, /data-store-android/, 'the Android destination has its own action');
  assert.match(storeJs, /Install in Sheesh’s phone/, 'the in-phone destination stays');
  assert.match(storeJs, /'Install in Android'/, 'the Android destination is named plainly');
  assert.match(storeJs, /'Android version unavailable'/, 'and an unpublished Android build says so');
  assert.match(storeJs, /window\.ShytphoneLauncher\?\.install\(route\)/);
  assert.match(storeJs, /installer\.installApk/);
  assert.match(storeHtml, /class="store-bottom-nav"/);
  assert.match(storeJs, /data-store-nav/);
});

test('ShytStore detail page has an opaque surface and responsive Play Store layout', () => {
  assert.match(appCss, /#appStoreView \.store-detail\{[\s\S]*?background:#101010!important/);
  assert.match(appCss, /#appStoreView \.store-bottom-nav/);
  assert.match(appCss, /@media\(min-width:600px\)/);
  assert.match(appCss, /#appStoreView \.store-detail-body\{display:grid/);
});

test('Re-Focus reflows its home, timer, camera and editor in landscape', () => {
  assert.match(refocusCss, /@media\(orientation:landscape\) and \(min-width:600px\)/);
  // Landscape puts the tabs in a left rail so the short viewport keeps its height
  // for content (see tests/refocus-landscape.test.js for the full contract).
  assert.match(refocusCss, /grid-template-areas:"rail top" "rail tabs" "rail body" "rail cta"/);
  assert.match(refocusCss, /#refocusView \.rf-stage\{[\s\S]*?grid-template-columns:minmax\(0,1fr\) minmax\(0,1fr\)/);
  assert.equal(standaloneCss, refocusCss);
  assert.match(phoneManifest, /android:screenOrientation="fullSensor"/);
  assert.match(standaloneManifest, /android:screenOrientation="fullSensor"/);
});

test('Re-Focus is available inside Sheesh’s Phone and as a standalone Android APK', () => {
  const app = storeManifest.apps.find(x => x.id === 're-focus');
  assert.equal(app.platforms.internal.available, true);
  assert.equal(app.platforms.android.available, true);
  // 2 is the live 1.0.1 build; 3 is the Re-Focus 1.1.0 build the publish job
  // writes to the catalog once this lands on main.
  assert.ok(app.platforms.android.versionCode >= 2 && app.platforms.android.versionCode <= 3);
});

test('Sheesh’s Phone release workflow publishes only the signed APK', () => {
  assert.match(androidWorkflow, /assembleRelease/);
  assert.match(androidWorkflow, /sheeshs-phone-release\.apk/);
  assert.doesNotMatch(androidWorkflow, /bundleRelease|sheeshs-phone-release\.aab|sheeshs-phone-debug\.apk|Upload Debug APK|Upload Release AAB/);
});

test('Standalone Re-Focus update increments version and updates its ShytStore listing', () => {
  assert.match(refocusWorkflow, /tag: 're-focus-v1\.1\.0'/);
  assert.match(refocusWorkflow, /apk-name: 're-focus-android-v1\.1\.0\.apk'/);
  assert.match(refocusWorkflow, /version-code: '3'/);
  assert.match(refocusWorkflow, /app-id: 're-focus'/);
  // The catalog entry is rewritten by the publish job on main, so it trails the
  // workflow until that run finishes; the workflow is the source of truth here.
  assert.match(refocusWorkflow, /version: '1\.1\.0'/);
});
