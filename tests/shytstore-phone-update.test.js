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
  assert.match(appJs, /api\.checkForUpdates\(\)/, 'and there is a visible Check for updates action');
  assert.match(appJs, /data-phone-update/, 'the update button is reachable without opening Settings');
  assert.match(appJs, /data-phone-check/);
  assert.match(appJs, /storeToast\('Sheesh’s Phone is up to date\.'\)/, 'a completed check says so');
  assert.match(appJs, /Sheesh’s Phone update/, 'the row names the phone app, not an app in the list');
  assert.match(css, /#appStoreView \.store-phone-update\{/, 'the row is styled inside the store only');
});

test('an installed Android app with a newer version shows an explicit update action', () => {
  assert.match(appJs, /storeNeedsUpdate\(a\)\?'Update to v'\+\(a\.version\|\|''\):'Installed'/, 'the button names the version it will install');
  assert.match(appJs, /Installed on Android · v'\+\(a\.installedVersionName\|\|a\.installedVersionCode\)/, 'the installed version is shown, so "no update" cannot be mistaken for a missing button');
  assert.match(appJs, /a\.installed\?'Update to v'\+\(a\.version\|\|''\):'Install in your phone \(Android\)'/, 'the detail page uses the same wording');
  assert.match(appJs, /function storeNeedsUpdate\(a\)\{/, 'one shared answer to "is this stale?"');
  assert.match(appJs, /getInstalledState\(\{packageName:app\.packageName,sha256:true\}\)/, 'a same-version rebuild is detected by hashing the installed APK');
  assert.match(appJs, /a\.installedVersionCode===a\.versionCode&&!!a\.installedSha&&!!a\.sha256&&a\.installedSha!==a\.sha256/, 'same version + different bytes means update');
});

test('the catalog never lists the same app twice', () => {
  const ids = manifest.apps.map(a => a.id);
  assert.equal(new Set(ids).size, ids.length, 'duplicate catalog ids: ' + ids.join(', '));
  assert.ok(ids.includes('nightmare'), 'NEETMARE keeps the stable internal catalog id');
  const nightmare = manifest.apps.filter(a => a.id === 'nightmare');
  assert.equal(nightmare.length, 1, 'NEETMARE appears once');
  assert.equal(nightmare[0].name, 'NEETMARE', 'the catalog shows the renamed app');
  assert.match(nightmare[0].iconUrl, /neetmare-logo\.png$/, 'the Shytstore listing carries the new logo');
  assert.equal(nightmare[0].platforms.internal.available, true, 'the Lyf edition stays built in');
  assert.equal(nightmare[0].platforms.android.packageName, 'com.awwsheeshh.neetmare', 'Android is an independent package');
  assert.equal(nightmare[0].platforms.android.available, true, 'Shytstore lists the published signed Android release');
  assert.equal(nightmare[0].platforms.android.status, 'available');
  assert.match(nightmare[0].platforms.android.apkUrl, /releases\/download\/neetmare-v1\.0\.0\/neetmare-android-v1\.0\.0\.apk$/);
  assert.match(nightmare[0].platforms.android.sha256, /^[a-f0-9]{64}$/);
});
