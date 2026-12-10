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

test('ShytStore exposes both installation destinations for cross-platform apps', () => {
  assert.match(storeJs, /data-store-internal/);
  assert.match(storeJs, /Install in Sheesh’s phone/);
  assert.match(storeJs, /Install in your phone \(Android\)/);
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
  assert.match(refocusCss, /grid-template-columns:minmax\(0,1\.18fr\) minmax\(260px,\.82fr\)/);
  assert.match(refocusCss, /#refocusView \.rf-stage\{[\s\S]*?grid-template-columns:minmax\(0,1fr\) minmax\(0,1fr\)/);
  assert.equal(standaloneCss, refocusCss);
  assert.match(phoneManifest, /android:screenOrientation="fullSensor"/);
  assert.match(standaloneManifest, /android:screenOrientation="fullSensor"/);
});

test('Re-Focus is available inside Sheesh’s Phone and as a standalone Android APK', () => {
  const app = storeManifest.apps.find(x => x.id === 're-focus');
  assert.equal(app.platforms.internal.available, true);
  assert.equal(app.platforms.android.available, true);
  assert.equal(app.platforms.android.versionCode, 2);
});

test('Sheesh’s Phone release workflow publishes only the signed APK', () => {
  assert.match(androidWorkflow, /assembleRelease/);
  assert.match(androidWorkflow, /sheeshs-phone-release\.apk/);
  assert.doesNotMatch(androidWorkflow, /bundleRelease|sheeshs-phone-release\.aab|sheeshs-phone-debug\.apk|Upload Debug APK|Upload Release AAB/);
});

test('Standalone Re-Focus update increments version and updates its ShytStore listing', () => {
  assert.match(refocusWorkflow, /re-focus-v1\.0\.2/);
  assert.match(refocusWorkflow, /re-focus-android-v1\.0\.2\.apk/);
  assert.match(refocusWorkflow, /versionCode=3/);
  assert.match(refocusWorkflow, /android-emulator-runner@v2/);
  // The install/launch chain moved into a checked-in script because the
  // emulator action executes its `script:` input one line at a time.
  assert.match(refocusWorkflow, /script: bash \.github\/scripts\/refocus-android-install-validate\.sh/);
  assert.match(refocusWorkflow, /api-level: 36/);
  const validateScript = readFileSync('.github/scripts/refocus-android-install-validate.sh', 'utf8');
  assert.match(validateScript, /install -r -t/);
  assert.match(validateScript, /am start -W/);
});
