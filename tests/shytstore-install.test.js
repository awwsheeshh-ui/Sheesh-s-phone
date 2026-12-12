import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = p => fs.readFileSync(p, 'utf8');
const plugin = read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/ShytstorePlugin.kt');
const receiver = read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/ShytstoreInstallReceiver.kt');
const state = read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/ShytstoreInstallState.kt');
const manifest = read('android/app/src/main/AndroidManifest.xml');
const appJs = read('web/js/app.js');

test('the APK is installed through a PackageInstaller session, not a content:// hand-off', () => {
  assert.match(plugin, /import android\.content\.pm\.PackageInstaller/, 'the installer API is imported');
  assert.match(plugin, /private fun startInstallSession\(apk: File, expectedPackage: String\): Int/);
  assert.match(plugin, /installer\.createSession\(params\)/);
  assert.match(plugin, /PackageInstaller\.SessionParams\(PackageInstaller\.SessionParams\.MODE_FULL_INSTALL\)/);
  assert.match(plugin, /session\.openWrite\("base\.apk", 0L, apk\.length\(\)\)/, 'the verified bytes are streamed into the session');
  assert.match(plugin, /session\.fsync\(output\)/, 'data is flushed before commit');
  assert.match(plugin, /session\.commit\(pending\.intentSender\)/);
  // The previous hand-off: a content URI opened with ACTION_VIEW. Grants/roots were a
  // plausible source of the system's "problem while parsing the package" dialog.
  assert.doesNotMatch(plugin, /FileProvider\.getUriForFile/, 'no FileProvider hand-off');
  assert.doesNotMatch(plugin, /Intent\.ACTION_VIEW/, 'no implicit installer intent');
  assert.doesNotMatch(plugin, /application\/vnd\.android\.package-archive/);
});

test('the staged APK lives in filesDir and is re-verified before installing', () => {
  assert.match(plugin, /File\(context\.filesDir, "shytstore"\)/, 'filesDir survives cache trimming');
  assert.doesNotMatch(plugin, /File\(context\.cacheDir, "shytstore"\)/, 'the APK is no longer staged in the cache');
  assert.match(plugin, /private fun verifyArchive\(apk: File, expectedPackage: String, expectedVersion: Long\)/);
  assert.match(plugin, /not an APK archive/, 'the ZIP local header is checked');
  assert.match(plugin, /downloaded APK is truncated/, 'the end-of-central-directory record is checked');
  assert.match(plugin, /getPackageArchiveInfo/, 'the package manifest is parsed');
  assert.match(plugin, /APK package ID does not match the Shytstore listing/);
  assert.match(plugin, /APK version does not match the Shytstore listing/);
  assert.match(plugin, /APK SHA-256 verification failed/, 'the digest check still guards the download');
});

test('install results come back from Android instead of being guessed', () => {
  assert.match(receiver, /PackageInstaller\.EXTRA_STATUS/);
  assert.match(receiver, /PackageInstaller\.EXTRA_STATUS_MESSAGE/);
  assert.match(receiver, /STATUS_PENDING_USER_ACTION/, 'the confirmation UI is launched when Android asks for it');
  assert.match(receiver, /Intent\.EXTRA_INTENT/);
  assert.match(receiver, /FLAG_ACTIVITY_NEW_TASK/);
  assert.match(state, /PackageInstaller\.STATUS_PENDING_USER_ACTION/);
  assert.match(plugin, /fun getInstallStatus\(call: PluginCall\)/);
  assert.match(plugin, /\.put\("installed", snapshot\.status == PackageInstaller\.STATUS_SUCCESS\)/);
  assert.match(plugin, /\.put\("failed", !pending && snapshot\.status != PackageInstaller\.STATUS_SUCCESS\)/);
  assert.match(manifest, /<receiver\s+android:name="\.ShytstoreInstallReceiver"\s+android:exported="false"/, 'the receiver is declared and private');
});

test('the store UI follows the real session outcome', () => {
  assert.match(appJs, /if\(result\?\.sessionStarted\)\{storeToast\(android\.installed\?'Updating '\+listing\.title\+' to v'\+android\.version\+'\.':'Android is asking you to confirm this install\.'\);pollStoreInstall\(result\.sessionId,button,listing\);return\}/);
  assert.match(appJs, /function pollStoreInstall\(sessionId,action,app,attempt=0\)/);
  assert.match(appJs, /installer\.getInstallStatus\(\{sessionId\}\)/);
  assert.match(appJs, /storeToast\('Update failed: '\+\(result\.message\|\|'Android rejected the package\.'\)/, 'a failure shows what Android said');
  assert.match(appJs, /refreshRemoteStore\(\{silent:true\}\)/, 'a successful install refreshes the installed state');
  assert.doesNotMatch(appJs, /else if\(result\?\.installerLaunched\)storeToast\('Android installer opened\. Confirm installation there\.'\);\s*\n\s*else storeToast\('Android installer was not opened\.'\);\s*\n\s*\}\).catch\(error=>storeToast\(error\?\.message\|\|'APK installation failed\.'\)\)\.finally\(\(\)=>renderStore\(\)\);/, 'the old blind hand-off is gone');
});
