import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const read = path => readFileSync(path, 'utf8');
const storeJs = read('web/js/app.js');
const storeHtml = read('web/index.html');
const settingsGradle = read('android/settings.gradle');
const manifest = JSON.parse(read('store/manifest.json'));
const versionJson = JSON.parse(read('syllabus-tracker-standalone/version.json'));

test('ShytStore Pro is gone from the repository', () => {
  assert.equal(existsSync('shytstore-pro-standalone'), false, 'the standalone module is deleted');
  assert.equal(existsSync('.github/workflows/build-shytstore-pro.yml'), false, 'its build workflow is deleted');
  assert.equal(existsSync('docs/SHYTSTORE_PRO_HANDOFF.txt'), false, 'its handoff doc is deleted');
  assert.equal(settingsGradle.includes('shytstore-pro'), false, 'gradle no longer includes the module');
  assert.equal(manifest.apps.some(app => app.id === 'shytstore-pro'), false, 'the catalog entry is gone');
  assert.equal(JSON.stringify(manifest).includes('shytstorepro'), false, 'no Pro package id survives');
  // The original in-app Shytstore must be untouched by the removal.
  assert.equal(existsSync('android/app/src/main/java/com/awwsheeshh/sheeshsphone/ShytstorePlugin.kt'), true);
  assert.match(storeJs, /window\.Capacitor\?\.Plugins\?\.Shytstore/);
});

test('the Games tab is replaced by a New feed', () => {
  assert.match(storeJs, /const storeFilters=\['All','New','Productivity','Personal','Utilities','Installed'\]/, 'Games chip is gone, New is in');
  assert.match(storeHtml, /data-store-nav="new"/, 'the bottom nav offers New');
  assert.doesNotMatch(storeHtml, /data-store-nav="games"/, 'the games nav button is gone');
  assert.doesNotMatch(storeJs, /'Games'/, 'no Games filter survives in code');
  assert.match(storeJs, /nav\.dataset\.storeNav==='new'\?'New':'All'/, 'tapping New selects the New filter');
  assert.match(storeJs, /storeFilter==='New'\?'new':'apps'/, 'the New tab lights up for the filter');
  assert.match(storeJs, /c==='New'\?storeIsNew\(a\)/, 'the chip counts feed members');
});

test('new apps and pending updates feed New, and leave it once obtained', () => {
  assert.match(storeJs, /function storeIsNew\(a\)\{/, 'one shared answer to "is this new?"');
  assert.match(storeJs, /if\(storeModuleNeedsUpdate\(a\)\|\|storeNeedsUpdate\(a\)\)return true;/, 'module and Android updates both show up immediately');
  assert.match(storeJs, /storeNewPrefs\(\)\.fresh\.includes\(a\.androidId\|\|a\.id\)/, 'a newly added, not-yet-downloaded app shows up too');
  assert.match(storeJs, /if\(!a\|\|\(!a\.external&&!a\.moduleUpdate\)\)return false;/, 'downloadable apps and versioned in-phone modules take part');
  // First successful refresh with apps is the baseline: nothing already listed is new.
  assert.match(storeJs, /prefs\.seeded=true;prefs\.known=ids\.slice\(\);prefs\.fresh=\[\];changed=true;/);
  // Apps that appear later become fresh.
  assert.match(storeJs, /ids\.forEach\(id=>\{if\(!prefs\.known\.includes\(id\)\)\{prefs\.known\.push\(id\);prefs\.fresh\.push\(id\);changed=true\}\}\)/);
  // Downloaded apps are pruned on every catalog refresh…
  assert.match(storeJs, /reconcileStoreNew\(mapped\.map\(app=>app\.androidId\),new Set\(mapped\.filter\(app=>\(app\.androidInstalled&&!storeNeedsUpdate\(app\)\)\|\|\(app\.moduleUpdate&&!storeModuleNeedsUpdate\(app\)\)\)\.map\(app=>app\.androidId\)\)\)/);
  // …the moment Android confirms the install…
  assert.match(storeJs, /if\(result\?\.installed\)\{dropFromStoreNew\(app\.androidId\|\|app\.id\)/);
  // …and when the in-phone target is installed from the detail page.
  assert.match(storeJs, /if\(phoneApp\.external\)dropFromStoreNew\(phoneApp\.androidId\|\|phoneApp\.id\)/);
  // The feed survives restarts as UI state only.
  assert.match(storeJs, /const storeNewKey='shytstore\.new\.v1'/);
  assert.match(storeJs, /localStorage\.setItem\(storeNewKey/);
});

test('an app with a pending update lists consumer-facing notes on its info page', () => {
  assert.match(storeJs, /const whatsNew=\(a\.moduleUpdate&&storeModuleNeedsUpdate\(a\)\)\|\|\(a\.external&&storeNeedsUpdate\(a\)\)/, 'the section only appears when a module or Android update is waiting');
  assert.match(storeJs, /What’s new in v\$\{escapeHtml\(a\.moduleUpdate\?\.version\|\|a\.version\|\|''\)\}/, 'it names the version being installed');
  assert.match(storeJs, /\(\(a\.changelog&&a\.changelog\.length\)\?a\.changelog:\['Bug fixes and improvements\.'\]\)/, 'published notes with a plain fallback');
  assert.match(storeJs, /\n\s+whatsNew\+/, 'the section is rendered on the page');
  assert.match(storeJs, /store-detail-section store-whatnew/, 'the section has its own hook');
});

test('published changelogs stay in sync and read like consumer notes', () => {
  const syllabus = manifest.apps.find(app => app.id === 'syllabus-tracker');
  assert.ok(Array.isArray(syllabus.changelog) && syllabus.changelog.length > 0, 'a changelog is published');
  assert.deepEqual(syllabus.changelog, versionJson.changelog, 'the workflow republishes version.json into the manifest');
  const text = syllabus.changelog.join(' ');
  for (const technical of ['versionCode', 'version code', 'SHA', 'digest', 'rebuilt', 'APK', 'Shytstore']) {
    assert.equal(text.includes(technical), false, `"${technical}" is technical talk, not consumer wording`);
  }
});
