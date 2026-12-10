import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';

const root = path.resolve(import.meta.dirname, '..');

test('release metadata generator emits the exact runtime schema and APK checksum', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sheesh-update-release-'));
  try {
    const apk = path.join(dir, 'signed.apk');
    fs.writeFileSync(apk, Buffer.from('signed release apk fixture'));
    fs.writeFileSync(path.join(dir, 'CHANGELOG.md'), '# v1.2.3\n\nSmall improvements.\n');
    const result = spawnSync(process.execPath, ['scripts/create-release-metadata.mjs', apk, dir], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, SHEESH_VERSION_CODE: '1050', SHEESH_VERSION_NAME: '1.2.3', SHEESH_RELEASE_TAG: 'v1.2.3' }
    });
    assert.equal(result.status, 0, result.stderr);
    const metadata = JSON.parse(fs.readFileSync(path.join(dir, 'release-metadata.json'), 'utf8'));
    const sha = crypto.createHash('sha256').update(fs.readFileSync(apk)).digest('hex');
    assert.equal(metadata.schemaVersion, 1);
    assert.equal(metadata.applicationId, 'com.awwsheeshh.sheeshsphone');
    assert.equal(metadata.versionCode, 1050);
    assert.equal(metadata.versionName, '1.2.3');
    assert.equal(metadata.releaseTag, 'v1.2.3');
    assert.equal(metadata.apkAsset, 'sheeshs-phone-release.apk');
    assert.equal(metadata.apkUrl, 'https://github.com/awwsheeshh-ui/Sheesh-s-phone/releases/download/v1.2.3/sheeshs-phone-release.apk');
    assert.equal(metadata.apkSha256, sha);
    assert.match(fs.readFileSync(path.join(dir, 'sheeshs-phone-release.apk.sha256'), 'utf8'), new RegExp(`${sha}  sheeshs-phone-release\\.apk`));
    assert.equal(metadata.changelog, '# v1.2.3\n\nSmall improvements.');
    assert.equal(metadata.publicationStatus, 'ready');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('release workflow stages and publishes only the verified signed APK plus updater metadata', () => {
  const workflow = fs.readFileSync(path.join(root, '.github/workflows/build-android.yml'), 'utf8');
  const verify = workflow.indexOf('Verify signed Release APK and reject debug signing');
  const metadata = workflow.indexOf('Prepare APK release metadata and checksum');
  const upload = workflow.indexOf('Upload signed release APK artifact');
  const create = workflow.indexOf('gh release create');
  const publish = workflow.indexOf('gh release edit');
  assert.ok(verify >= 0 && metadata > verify && upload > metadata && create > upload && publish > create);
  for (const asset of ['sheeshs-phone-release.apk', 'sheeshs-phone-release.apk.sha256', 'release-metadata.json', 'CHANGELOG.md']) assert.ok(workflow.includes(asset), `Missing release asset ${asset}`);
  assert.ok(!workflow.includes('sheeshs-phone-release.aab'));
  assert.ok(!workflow.includes('sheeshs-phone-debug.apk'));
  assert.ok(!workflow.includes('bundleRelease'));
  assert.ok(workflow.includes('--draft') && workflow.includes('--draft=false'));
});

test('native updater UI exposes manual/automatic checks, verification state, retry and installer affordances', () => {
  const html = fs.readFileSync(path.join(root, 'web/index.html'), 'utf8');
  const js = fs.readFileSync(path.join(root, 'web/js/app.js'), 'utf8');
  const manager = fs.readFileSync(path.join(root, 'android/app/src/main/java/com/awwsheeshh/sheeshsphone/UpdateManager.kt'), 'utf8');
  const manifest = fs.readFileSync(path.join(root, 'android/app/src/main/AndroidManifest.xml'), 'utf8');
  const scheduling = fs.readFileSync(path.join(root, 'android/app/src/main/java/com/awwsheeshh/sheeshsphone/UpdateNotifications.kt'), 'utf8');
  for (const id of ['updateCheckButton', 'updateAutoToggle', 'updateRumiToggle', 'updateCancelButton', 'updateRetryButton', 'updateInstallButton', 'updateDetailsDialog']) assert.ok(html.includes(`id="${id}"`), `Missing updater control ${id}`);
  for (const method of ['checkForUpdates', 'downloadUpdate', 'cancelDownload', 'installUpdate']) assert.ok(js.includes(method));
  assert.ok(manager.includes('EXPECTED_CERT_SHA256'));
  assert.ok(manager.includes('MessageDigest'));
  assert.ok(manager.includes('com.awwsheeshh.sheeshsphone'));
  assert.ok(manager.includes('FileProvider.getUriForFile'));
  assert.ok(manifest.includes('android:authorities="${applicationId}.updateprovider"'));
  assert.match(manifest, /android:authorities="\$\{applicationId\}\.updateprovider"[\s\S]*?android:exported="false"/);
  assert.ok(fs.readFileSync(path.join(root, 'android/app/src/main/res/xml/update_file_paths.xml'), 'utf8').includes('path="updates/"'));
  assert.ok(scheduling.includes('enqueueUniquePeriodicWork("sheesh-update-periodic"'));
  assert.ok(scheduling.includes('NetworkType.CONNECTED'));
  const updaterCode = js.slice(js.indexOf('let updaterListenerSet'), js.indexOf('function renderPhoneSettings'));
  assert.ok(!updaterCode.includes('localhost'));
});
