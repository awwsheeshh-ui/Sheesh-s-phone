import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { JSDOM } from 'jsdom';

const root = new URL('..', import.meta.url);
const read = file => readFile(new URL(file, root), 'utf8');
const manifest = JSON.parse(await read('store/manifest.json'));
const goals = manifest.apps.find(app => app.id === 'goals');
const moduleMeta = goals.platforms.internal.module;
const modulePath = 'store/modules/releases/goals-v' + moduleMeta.version + '.json';
const packageBytes = await readFile(new URL(modulePath, root));
const bundle = JSON.parse(packageBytes.toString('utf8'));
const loader = await read('web/js/shytstore-module-loader.js');
const app = await read('web/js/app.js');

test('Goals Shytstore module package matches its catalog SHA and source files', async () => {
  const sha = createHash('sha256').update(packageBytes).digest('hex');
  assert.equal(sha, moduleMeta.sha256);
  assert.equal(bundle.appId, 'goals');
  assert.equal(bundle.version, moduleMeta.version);
  assert.equal(bundle.assets.js, await read('web/js/goals.js'));
  assert.equal(bundle.assets.css, await read('web/css/goals.css'));
  assert.match(moduleMeta.url, new RegExp(modulePath.replaceAll('/', '\\/')));
  execFileSync(process.execPath, ['scripts/package-shytstore-module.mjs', 'goals', moduleMeta.version, '--check']);
});

test('the synchronous Shytstore loader applies a verified cached module before app integrations', () => {
  const html = '<!doctype html><html><head></head><body><script data-module-id="goals" data-bundled-version="1.0.0" data-fallback="">' + loader + '</script></body></html>';
  const dom = new JSDOM(html, {
    url: 'https://shytphone.test/',
    runScripts: 'dangerously',
    beforeParse(window) {
      window.localStorage.setItem('shytphone:shytstore:module:goals:v1', JSON.stringify({
        schemaVersion: 1, appId: 'goals', version: '2.0.0',
        assets: { js: 'window.__cachedGoalModuleLoaded = true;', css: '#goalsView{--module-test:1}' }
      }));
    }
  });
  assert.equal(dom.window.__cachedGoalModuleLoaded, true);
  assert.equal(dom.window.ShytstoreModuleRuntime.getVersion('goals'), '2.0.0');
  assert.equal(dom.window.document.querySelector('style[data-shytstore-module="goals"]')?.textContent, '#goalsView{--module-test:1}');
  dom.window.close();
});

test('the catalog maps a built-in app module to a verified Shytstore update without an APK', async () => {
  assert.equal(goals.platforms.internal.available, true);
  assert.equal(goals.platforms.android.available, false);
  assert.match(app, /storeModuleNeedsUpdate/);
  assert.match(app, /data-store-module-update/);
  assert.match(app, /window\.crypto\.subtle\.digest\('SHA-256'/);
  const digestAt = app.indexOf("window.crypto.subtle.digest('SHA-256'");
  const digestCompareAt = app.indexOf('actual!==spec.sha256', digestAt);
  const cacheWriteAt = app.indexOf('localStorage.setItem(cacheKey', digestCompareAt);
  assert.ok(digestAt >= 0 && digestCompareAt > digestAt && cacheWriteAt > digestCompareAt, 'the cache is written only after the downloaded bytes pass SHA-256 verification');
  assert.match(app, /credentials:'omit',redirect:'error'/, 'module fetching omits credentials and refuses redirects');
  assert.match(app, /Only the Android app is updated|Only '\+app\.title\+' is updated/, 'the confirmation distinguishes the app update from the host phone update');
  assert.match(loader, /document\.write/);
  const workflow = await read('.github/workflows/publish-shytstore-modules.yml');
  assert.match(workflow, /github\.ref == 'refs\/heads\/main'/, 'only merged main packages can publish');
  assert.match(workflow, /--latest=false/, 'module releases cannot become the phone APK updater’s latest release');
  assert.match(workflow, /already exists; published module versions are immutable/, 'published module versions cannot be replaced');
  assert.match(workflow, /Check current Shytstore module packages against source and catalog digest/);
  assert.match(workflow, /Published historical versions are immutable snapshots/);
  assert.match(workflow, /module\.version, '--check'/, 'the verify job rebuilds the current catalog version only');
  assert.match(await read('web/index.html'), /shytstore-module-loader\.js/);
  // One current package per module is advertised in the catalog; older release
  // packages remain immutable snapshots and must not be regenerated from new source.
  const goalsVersion = JSON.parse(await read('store/manifest.json')).apps.find(app => app.id === 'goals').platforms.internal.module.version;
  assert.ok((await readdir(new URL('store/modules/releases/', root))).includes(`goals-v${goalsVersion}.json`));
});
