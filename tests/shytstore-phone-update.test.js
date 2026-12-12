import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const html = fs.readFileSync('web/index.html', 'utf8');
const appJs = fs.readFileSync('web/js/app.js', 'utf8');
const css = fs.readFileSync('web/css/app.css', 'utf8');

test('Shytstore does not promote a Sheesh’s Phone update over app updates', () => {
  assert.doesNotMatch(html, /storePhoneUpdate|store-phone-update/, 'the disruptive phone update card is removed');
  assert.doesNotMatch(appJs, /renderStorePhoneUpdate|data-phone-update|data-phone-check/, 'the store no longer exposes phone-update actions');
  assert.doesNotMatch(css, /store-phone-update/, 'the removed card has no leftover styling');
});

test('individual Android app updates remain available from that app’s details', () => {
  assert.match(appJs, /a\.androidInstalled\?\(storeNeedsUpdate\(a\)\?'Update to v'/, 'the Android installation state controls update labels');
  assert.match(appJs, /if\(!a\|\|!a\.external\|\|!a\.available\|\|!a\.androidInstalled\)return false;/, 'the version comparison is per Android app');
  assert.match(appJs, /a\.installedVersionCode===a\.versionCode&&!!a\.installedSha&&!!a\.sha256&&a\.installedSha!==a\.sha256/, 'same-version APK rebuilds remain updatable');
  assert.match(appJs, /data-store-action="\$\{a\.id\}" \$\{!a\.available\|\|\(a\.androidInstalled&&!storeNeedsUpdate\(a\)\)\?'disabled':''\}/, 'an up-to-date or unavailable Android install cannot be tapped');
});

test('Android and phone editions share one listing with two destination buttons', () => {
  assert.match(appJs, /'music-v2':'musicV2','toolbox':'toolbox','notes':'notes'/, 'Android catalog IDs map to existing Shytphone apps');
  assert.match(appJs, /const existing=byRoute\.get\(android\.route\)/, 'matching editions enrich the existing listing');
  assert.match(appJs, /return local\.concat\(standalone\)/, 'only unmatched Android-only apps get their own listing');
  assert.match(appJs, /data-store-internal="\$\{a\.route\}"/, 'details include the Shytphone destination');
  assert.match(appJs, /Download in Sheesh’s Phone/);
  assert.match(appJs, /Download in Android/);
  assert.match(appJs, /store-primary-android" disabled>Android version not available/, 'missing Android editions are visibly disabled');
  assert.match(appJs, /data-store-detail="\$\{a\.id\}" aria-label="View/, 'the row action opens details instead of installing immediately');
});

test('search hides category chips and bottom navigation while the keyboard is active', () => {
  assert.match(appJs, /classList\.toggle\('is-searching',!!storeQuery\.trim\(\)\|\|document\.activeElement===search\)/);
  assert.match(appJs, /storeSearchInput\?\.addEventListener\('focus'/);
  assert.match(css, /#appStoreView\.is-searching \.store-categories,[\s\S]*?#appStoreView\.is-searching \.store-bottom-nav\{display:none!important\}/);
});
