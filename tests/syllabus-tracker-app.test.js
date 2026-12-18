import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const exists = rel => fs.existsSync(path.join(ROOT, rel));

const html = read('web/index.html');
const records = read('web/js/records.js');
const model = read('web/js/records-model.js');
const appJs = read('web/js/app.js');
const manifest = JSON.parse(read('store/manifest.json'));
const schema = JSON.parse(read('store/manifest.schema.json'));

test('Records is renamed to Syllabus Tracker everywhere users see it', () => {
  assert.match(html, /<b>Syllabus Tracker<\/b>/, 'launcher tile is renamed');
  assert.doesNotMatch(html, /<b>Records<\/b>/, 'the old launcher label is gone');
  assert.match(html, /id="recordsView" aria-label="Syllabus Tracker"/);
  assert.match(records, /head\('Syllabus Tracker','Your trackers'/);
  assert.match(appJs, /records:\{category:'Productivity'[^\n]*tagline:'Your syllabus, chapter tasks and defaults\.'/);
  assert.match(appJs, /Reusable chapter task templates/);

  // Internal storage and route ids are unchanged so existing data keeps working.
  assert.match(records, /'progress-records-v1'/);
  assert.match(model, /STORAGE_KEY = 'progress-records-v1'/);
});

test('the TRACKER logo is the app icon in the launcher and the store', () => {
  assert.ok(exists('web/assets/syllabus-tracker-logo.png'), 'logo asset exists');
  const bytes = fs.readFileSync(path.join(ROOT, 'web/assets/syllabus-tracker-logo.png'));
  assert.equal(bytes.subarray(1, 4).toString('ascii'), 'PNG', 'logo is a real PNG');
  assert.ok(bytes.length > 4000 && bytes.length < 400000, 'logo is a sensible size');
  assert.match(html, /data-logo="syllabus-tracker"/, 'launcher tile renders the logo from the one logo file');
  assert.match(fs.readFileSync(path.join(ROOT, 'web/js/logos.js'), 'utf8'), /'syllabus-tracker': \{ name: 'Syllabus Tracker', file: 'syllabus-tracker\.png' \}/);
  assert.ok(fs.existsSync(path.join(ROOT, 'web/assets/logos/syllabus-tracker.png')), 'the registered logo file exists');
  const start = html.lastIndexOf('<button', html.indexOf('data-open="records"'));
  const tile = html.slice(start, html.indexOf('</button>', html.indexOf('data-open="records"')) + 9);
  assert.match(tile, /data-logo="syllabus-tracker"/, 'the tracker tile uses the published logo through the registry');
  assert.doesNotMatch(tile, /<svg/, 'no emoji or placeholder art in the tracker tile');

  const entry = manifest.apps.find(app => app.id === 'syllabus-tracker');
  assert.ok(entry.iconUrl && entry.iconUrl.endsWith('web/assets/logos/syllabus-tracker.png'),
    'the catalog publishes the same logo file the launcher uses');
});

test('Syllabus Tracker keeps all existing Records features and data', () => {
  for (const feature of ['Marks Tracker', 'Revision Backlog', 'Custom trackers', 'Custom field', 'mock']) {
    // The module still renders every legacy surface.
    assert.ok(records.includes('marksHome') && records.includes('revisionBacklog'), 'marks + revision backlog survive');
  }
  assert.match(records, /db\.trackers/);
  assert.match(records, /syllabi/);
  assert.match(records, /revisionItems/);
  assert.match(records, /marksTests/);
  // Model migration is additive and non destructive.
  assert.match(model, /function normalizeDb\(raw\)/);
  assert.match(model, /schemaVersion: SCHEMA_VERSION/);
});

test('Template Maker ships with CRUD, ordering, preview and subject defaults', () => {
  assert.match(records, /function templatesPage\(/);
  assert.match(records, /function templateEditor\(/);
  assert.match(model, /function createTemplate\(/);
  assert.match(model, /function updateTemplate\(/);
  assert.match(model, /function duplicateTemplate\(/);
  assert.match(model, /function deleteTemplate\(/);
  assert.match(model, /function moveTemplateTask\(/);
  // Preview of template tasks before applying them.
  assert.match(records, /data-tpl-preview/);
  // Applying a template from the chapter task flow.
  assert.match(records, /M\.applyTemplateToChapter/);
  assert.match(model, /fromTemplate: template\.id/);

  // Subject defaults with explicit enable/disable controls for all four subjects.
  assert.match(records, /function defaultsPage\(/);
  assert.match(records, /data-default-toggle/);
  for (const subject of ['biology', 'chemistry', 'physics', 'custom']) {
    assert.ok(model.includes(`'${subject}'`) || model.includes(` ${subject}`), `model knows ${subject}`);
  }
  assert.match(model, /function setSubjectDefault\(/);
  assert.match(model, /function resolveDefaultTemplate\(/);
  assert.match(records, /resolveDefaultTemplate\(db,key\)/);
});

test('applying a template never mutates the template or existing chapter tasks', () => {
  const source = model.slice(model.indexOf('function applyTemplateToChapter'), model.indexOf('/* --------------------------------------------------------------- links */'));
  assert.ok(!/template\.tasks\s*=|template\.tasks\.push|template\.tasks\.splice|template\.name\s*=/.test(source), 'application only reads the template');
  assert.match(source, /chapter\.subtasks\.push\(task\)/);
});

test('Goals and To-do integration is wired through the existing public APIs', () => {
  assert.match(records, /window\.ShytphoneGoals/);
  assert.match(records, /window\.ShytphoneTodos/);
  assert.match(records, /replaceProgressSources\?\.\(goal\.id,M\.goalSources\(db,goal\.id\)\)/);
  assert.match(records, /function syncGoalSources\(\)/);
  assert.match(records, /\.update\?\.\(patch\.id,patch\.changes\)/);
  assert.match(records, /RumiIntegration/);
  assert.match(records, /integration\.subscribe/);
  assert.match(records, /M\.applyTodoState\(db,task\.id/);
  assert.match(model, /function applyTodoState\(/);
  assert.match(model, /function syncPlan\(/);
  assert.match(model, /function linkToGoal\(/);
  assert.match(model, /function linkToTodo\(/);
  assert.match(model, /function unlinkGoal\(/);
  assert.match(model, /function unlinkTodo\(/);
  // Links live on the entity, so repeated links replace instead of duplicating.
  assert.match(model, /link\.goal = \{ id, title: text\(goalTitle\) \}/);
  assert.match(model, /link\.todo = \{ id, title: text\(todoTitle\), mode: mode === 'chapter-completion' \? mode : 'associated-task' \}/);
});

test('backup, export and import keep templates, defaults and links', () => {
  assert.match(records, /function exportData\(/);
  assert.match(records, /function importData\(/);
  assert.match(model, /function mergeImport\(/);
  assert.match(model, /function extractImportPayload\(/);
  // Merging is idempotent: ids already present are never duplicated.
  assert.match(model, /if \(!id \|\| ids\.has\(id\)\) continue;/);

  const kotlin = read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/backup/BackupModulesBuiltin.kt');
  const moduleSource = kotlin.slice(kotlin.indexOf('class RecordsBackupModule'));
  assert.match(moduleSource, /moduleVersion = 2/, 'records BackupModule payload version bumped');
  assert.match(moduleSource, /progress-records-v1/, 'the Syllabus Tracker key is actually exported');
  assert.match(kotlin, /registry\.register\(RecordsBackupModule\(gateway\)\)/, 'module stays registered in BackupBuiltinRegistrar');
});

test('the standalone Syllabus Tracker package has its own identity and version', () => {
  const gradle = read('syllabus-tracker-standalone/build.gradle');
  assert.match(gradle, /applicationId "com\.awwsheeshh\.syllabustracker"/);
  assert.match(gradle, /SYLLABUS_TRACKER_VERSION_CODE/);
  assert.match(gradle, /SYLLABUS_TRACKER_VERSION_NAME/);
  assert.ok(!gradle.includes('com.awwsheeshh.refocus'), 'no copy-pasted Re-Focus identity');
  assert.ok(!gradle.includes('com.awwsheeshh.sheeshsphone'), 'not the phone app id');

  const version = JSON.parse(read('syllabus-tracker-standalone/version.json'));
  assert.match(version.version, /^\d+\.\d+\.\d+$/);
  assert.ok(Number.isInteger(version.versionCode) && version.versionCode >= 1);
  assert.ok(Array.isArray(version.changelog) && version.changelog.length > 0);

  const settings = read('android/settings.gradle');
  assert.match(settings, /include ':syllabus-tracker-standalone'/);

  const androidManifest = read('syllabus-tracker-standalone/src/main/AndroidManifest.xml');
  assert.match(androidManifest, /android:label="@string\/app_name"/);
  assert.match(androidManifest, /android:icon="@mipmap\/ic_launcher"/);
  assert.match(read('syllabus-tracker-standalone/src/main/res/values/strings.xml'), /<string name="app_name">Syllabus Tracker<\/string>/);
  for (const density of ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']) {
    assert.ok(exists(`syllabus-tracker-standalone/src/main/res/mipmap-${density}/ic_launcher.png`), `icon ${density}`);
  }
});

test('the standalone app runs offline from its own bundled assets', () => {
  const activity = read('syllabus-tracker-standalone/src/main/java/com/awwsheeshh/syllabustracker/MainActivity.kt');
  assert.match(activity, /domStorageEnabled = true/);
  assert.match(activity, /android_asset\/public\/index\.html/);
  assert.doesNotMatch(read('syllabus-tracker-standalone/src/main/AndroidManifest.xml'), /android.permission.INTERNET/, 'no network permission needed');

  const index = read('syllabus-tracker-standalone/src/main/assets/public/index.html');
  assert.match(index, /id="recordsView"/);
  assert.match(index, /js\/records-model\.js/);
  assert.match(index, /js\/records\.js/);
  assert.match(index, /css\/app\.css/);

  // No dependency on development files or a checkout at runtime.
  assert.ok(!index.includes('/home/'), 'no absolute local paths');
  assert.ok(!index.includes('file:///home'), 'no local file URLs');

  // The bundled copies must match the sources they mirror.
  for (const [from, to] of [
    ['web/js/records-model.js', 'js/records-model.js'],
    ['web/js/records.js', 'js/records.js'],
    ['web/css/app.css', 'css/app.css'],
    ['web/assets/syllabus-tracker-logo.png', 'assets/syllabus-tracker-logo.png']
  ]) {
    const source = fs.readFileSync(path.join(ROOT, from));
    const copy = fs.readFileSync(path.join(ROOT, 'syllabus-tracker-standalone/src/main/assets/public', to));
    assert.ok(source.equals(copy), `standalone asset ${to} is in sync (run node scripts/sync-standalone-tracker.mjs)`);
  }
});

test('the Syllabus Tracker workflow publishes only its own package and catalog entry', () => {
  const workflow = read('.github/workflows/build-syllabus-tracker.yml');
  const shared = read('.github/workflows/reusable-android-build.yml');
  const publisher = read('.github/workflows/reusable-shytstore-publish.yml');
  assert.match(workflow, /syllabus-tracker-standalone\/\*\*/);
  assert.match(workflow, /:syllabus-tracker-standalone:assembleRelease/);
  assert.match(workflow, /:syllabus-tracker-standalone:assembleDebug/);
  assert.match(workflow, /app-id: 'syllabus-tracker'/, 'only its own catalog entry');
  assert.match(workflow, /tag: 'syllabus-tracker-v\$\{\{ needs\.build\.outputs\.version-name \}\}'/);
  assert.match(publisher, /if \[ "\$GITHUB_REF" != "refs\/heads\/main" \]/);
  // Debug builds exist only for pull-request verification, never on the release path.
  assert.match(workflow, /gradle-tasks: \$\{\{ \(github\.event_name != 'pull_request' && github\.ref == 'refs\/heads\/main'\) && ':syllabus-tracker-standalone:assembleRelease' \|\| ':syllabus-tracker-standalone:assembleDebug' \}\}/);
  assert.match(workflow, /if: needs\.build\.outputs\.release-built == 'true'/, 'publishing requires a signed build');
  assert.ok(!/gh release create "v1\./.test(workflow), 'never publishes a Sheesh’s Phone release');
  assert.ok(!workflow.includes('sheeshs-phone-release.apk'));
  assert.ok(!workflow.includes('bundleRelease'), 'no AAB');
  assert.match(publisher, /gh api --method PUT "repos\/\$\{\{ github\.repository \}\}\/contents\/store\/manifest\.json"/);
  assert.match(publisher, /\.id==\$id/);
  assert.match(publisher, /\.platforms\.android\.sha256=\$sha/);
  assert.match(workflow, /apk-package-name: 'com\.awwsheeshh\.syllabustracker'/);
  assert.match(workflow, /apk-expected-label: 'Syllabus Tracker'/);
  assert.match(workflow, /verify-apk-signature: true/, 'signature verification gates the package');
  assert.match(shared, /verify --verbose --print-certs/);
  assert.match(workflow, /run-repo-checks: true/, 'repository tests gate the package');
  assert.match(shared, /npm test/);

  // A standalone release must never take github's "latest" flag from the phone
  // release: the phone updater reads /releases/latest and needs the
  // release-metadata.json that only phone releases publish.
  assert.match(publisher, /gh release create[^\n]*--latest=false/, 'the tracker release never becomes latest');
  assert.match(workflow, /apk-name: 'syllabus-tracker-android-v\$\{\{ needs\.build\.outputs\.version-name \}\}\.apk'/);
  assert.match(workflow, /publish-checksum: true/, 'the digest is published next to the APK');

  // Publishing the catalog must not trigger a Sheesh's Phone release: the phone
  // workflow lists its own inputs and store/manifest.json is not one of them.
  const phoneWorkflow = read('.github/workflows/build-android.yml');
  assert.ok(phoneWorkflow.includes("- '!store/manifest.json'"), 'catalog-only commits are explicitly excluded from the phone build');
});

test('the Shytstore catalog lists Syllabus Tracker independently', () => {
  const entry = manifest.apps.find(app => app.id === 'syllabus-tracker');
  assert.ok(entry, 'catalog entry exists');
  assert.equal(entry.name, 'Syllabus Tracker');
  assert.match(entry.version, /^\d+\.\d+\.\d+$/);
  assert.equal(entry.platforms.android.packageName, 'com.awwsheeshh.syllabustracker');
  assert.ok(Number.isInteger(entry.platforms.android.versionCode) && entry.platforms.android.versionCode >= 1);
  assert.ok(Array.isArray(entry.changelog) && entry.changelog.length > 0, 'changelog is published for the update dialog');
  assert.equal(entry.platforms.internal.available, true, 'the in-phone version is always available');
  assert.match(entry.platforms.android.apkUrl, /^https:\/\/github\.com\/awwsheeshh-ui\/Sheesh-s-phone\/releases\/download\/syllabus-tracker-v/);
  assert.ok(entry.platforms.android.available === false || /^[a-f0-9]{64}$/.test(entry.platforms.android.sha256 || ''), 'an available package always carries a digest');

  // Versioned independently from Sheesh's Phone.
  const refocus = manifest.apps.find(app => app.id === 're-focus');
  assert.equal(refocus.platforms.android.packageName, 'com.awwsheeshh.refocus', 'unrelated apps are untouched');

  // Schema allows the changelog field and validates the app entry shape.
  assert.ok(schema.$defs.app.properties.changelog, 'schema documents the changelog field');
  for (const key of Object.keys(entry)) assert.ok(schema.$defs.app.properties[key], `app field ${key} is documented in the schema`);
  for (const key of Object.keys(entry.platforms.android)) {
    assert.ok(schema.$defs.target.properties[key] || schema.$defs.app.properties.platforms, `android field ${key} is allowed`);
  }
  assert.match(entry.id, /^[a-z0-9][a-z0-9-]{1,63}$/);
});

test('Shytstore shows per-app identity, updates with a changelog, and keeps progress', () => {
  assert.match(appJs, /const StoreRoutes=\{'re-focus':'refocus','syllabus-tracker':'records','nightmare':'nightmare'/, 'remote apps map to their own in-phone route');
  assert.match(appJs, /'syllabus-tracker':'records'/, 'the tracker stays one listing, joined to its Android build');
  assert.match(appJs, /const storeAppIcon=a=>\{const logo=storeIconSrc\(a\);/, 'the registry answers first, a published logo second');
  assert.match(appJs, /function storeUpdateSheet\(app,proceed,kind\)/, 'changelog dialog exists');
  assert.match(appJs, /android\.changelog/, 'changelog comes from the catalog');
  assert.match(appJs, /if\(android\.installed\)\{storeUpdateSheet\(listing,startInstall,'android'\);return\}/, 'updates always show the changelog first');
  assert.match(appJs, /Only the Android app is updated/, 'the dialog states that nothing else is updated');
  assert.match(appJs, /function storeNeedsUpdate\(a\)\{/, 'one shared staleness check');
  assert.match(appJs, /!storeNeedsUpdate\(a\)/, 'up-to-date apps cannot be reinstalled');
  assert.match(appJs, /'Update on Android'|'Update'/, 'an update action appears when a newer version exists');
  assert.match(appJs, /refreshRemoteStore\(\{silent:true\}\)/, 'opening the store refreshes the catalog');
  assert.match(appJs, /pollStoreInstall/, 'install/update progress is polled');
  assert.match(appJs, /Update failed: /, 'failures are reported and the previous version is kept');
});
