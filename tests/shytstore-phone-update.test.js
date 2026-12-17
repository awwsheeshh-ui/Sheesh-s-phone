import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const manifest = JSON.parse(fs.readFileSync('store/manifest.json', 'utf8'));

const html = fs.readFileSync('web/index.html', 'utf8');
const appJs = fs.readFileSync('web/js/app.js', 'utf8');
const css = fs.readFileSync('web/css/app.css', 'utf8');

test('Shytstore carries the phone’s own update instead of hiding it in Settings', () => {
  assert.match(html, /<section class="store-phone-update" id="storePhoneUpdate" hidden/, 'the row exists in the store');
  const updateAt = html.indexOf('id="storePhoneUpdate"');
  const featuredAt = html.indexOf('id="storeFeatured"');
  assert.ok(updateAt > 0 && updateAt < featuredAt, 'it sits above the featured row, not buried');

  assert.match(appJs, /renderStorePhoneUpdate\(el\('storePhoneUpdate'\)\)/, 'the store renders it on every paint');
  assert.match(appJs, /async function renderStorePhoneUpdate\(box\)/);
  assert.match(appJs, /const api=updater\(\)/, 'it uses the same verified update service as Settings');
  assert.match(appJs, /storePhoneUpdateState=await api\.getState\(\)/);
  assert.match(appJs, /showUpdateDialog\(fresh\)/, 'Update opens the real download/verify/install sheet');
  assert.match(appJs, /data-phone-update/, 'the update button is reachable without opening Settings');
  /* The oversized "Check for updates" card is gone: it said nothing the version
     line did not, and it took the whole top of the store. */
  const phoneRow = appJs.slice(appJs.indexOf('async function renderStorePhoneUpdate'), appJs.indexOf('  function renderStore('));
  assert.doesNotMatch(phoneRow, /data-phone-check/, 'no big check-for-updates button in the store');
  assert.doesNotMatch(phoneRow, /Check for updates/, 'the wording is gone from the store too');
  assert.match(appJs, /if\(!state\.updateAvailable\)\{box\.hidden=true/, 'the row only appears when there is an update');
  assert.match(appJs, /Sheesh’s Phone update/, 'the row names the phone app, not an app in the list');
  assert.match(css, /#appStoreView \.store-phone-update\{/, 'the row is styled inside the store only');
});

test('an installed Android app with a newer version shows an explicit update action', () => {
  assert.match(appJs, /android\.installed\?'Update Android app to v'\+\(android\.version\|\|''\)/, 'the button names the version it will install');
  assert.match(appJs, /'Android version installed · v'\+\(android\.installedVersionName\|\|android\.installedVersionCode\)/, 'the installed version is shown, so "no update" cannot be mistaken for a missing button');
  assert.match(appJs, /function storeNeedsUpdate\(a\)\{/, 'one shared answer to "is this stale?"');
  assert.match(appJs, /getInstalledState\(\{packageName:app\.packageName,sha256:true\}\)/, 'a same-version rebuild is detected by hashing the installed APK');
  assert.match(appJs, /android\.installedVersionCode===android\.versionCode&&!!android\.installedSha&&!!android\.sha256&&android\.installedSha!==android\.sha256/, 'same version + different bytes means update');
  assert.match(appJs, /Android version unavailable/, 'an app with no Android build says exactly that');
});

test('the catalog never lists the same app twice', () => {
  const ids = manifest.apps.map(a => a.id);
  assert.equal(new Set(ids).size, ids.length, 'duplicate catalog ids: ' + ids.join(', '));
  assert.ok(ids.includes('nightmare'), 'NEETMARE keeps the stable internal catalog id');
  const nightmare = manifest.apps.filter(a => a.id === 'nightmare');
  assert.equal(nightmare.length, 1, 'NEETMARE appears once');
  assert.equal(nightmare[0].name, 'NEETMARE', 'the catalog shows the renamed app');
  assert.match(nightmare[0].iconUrl, /logos\/neetmare\.png$/, 'the Shytstore listing carries the new logo from the one logo folder');
  assert.equal(nightmare[0].platforms.internal.available, true, 'the Lyf edition stays built in');
  assert.equal(nightmare[0].platforms.android.packageName, 'com.awwsheeshh.neetmare', 'Android is an independent package');
  assert.equal(nightmare[0].platforms.android.available, true, 'Shytstore lists the published signed Android release');
  assert.equal(nightmare[0].platforms.android.status, 'available');
  assert.match(
    nightmare[0].platforms.android.apkUrl,
    new RegExp(`releases/download/neetmare-v${nightmare[0].version.replace(/\./g, '\\.')}/neetmare-android-v${nightmare[0].version.replace(/\./g, '\\.')}\\.apk$`),
    'the Android URL names the same version the catalog lists'
  );
  assert.match(nightmare[0].platforms.android.sha256, /^[a-f0-9]{64}$/);
});
