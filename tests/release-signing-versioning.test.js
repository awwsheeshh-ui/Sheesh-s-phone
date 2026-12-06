import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  ANDROID_MAX_VERSION_CODE,
  computeAndroidVersion,
  extractMaxTagSequence,
  parseVersionProperties,
  resolveFromWorkspace
} from '../scripts/resolve-android-version.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('build.gradle removes debug-signing fallback for release builds and validates all 4 signing inputs', () => {
  const gradle = read('android/app/build.gradle');
  assert.ok(!gradle.includes('signingConfig signingConfigs.debug'), 'Release buildType must NEVER fall back to signingConfigs.debug');
  assert.ok(gradle.includes('SHEESH_KEYSTORE_PATH'));
  assert.ok(gradle.includes('SHEESH_KEYSTORE_PASSWORD'));
  assert.ok(gradle.includes('SHEESH_KEY_ALIAS'));
  assert.ok(gradle.includes('SHEESH_KEY_PASSWORD'));
  assert.ok(gradle.includes('gradle.taskGraph.whenReady'));
  assert.ok(gradle.includes('Release build refused'));
  assert.ok(gradle.includes('2100000000'));
  assert.ok(gradle.includes('version.properties'));
});

test('version.properties and resolve-android-version produce monotonic, collision-free versionCodes', () => {
  const props = parseVersionProperties(read('android/version.properties'));
  assert.equal(props.major >= 1, true);
  assert.equal(props.minVersionCode >= 1000, true);

  assert.equal(extractMaxTagSequence(['v1.0.10', 'v1.0.31', 'v1.1.314', 'unrelated']), 314);

  // Monotonic progression across commits
  const v1 = computeAndroidVersion({ major: 1, minor: 1, minVersionCode: 1000, commitCount: 313, tags: ['v1.0.31'] });
  const v2 = computeAndroidVersion({ major: 1, minor: 1, minVersionCode: 1000, commitCount: 314, tags: ['v1.0.31', v1.releaseTag] });
  assert.ok(v2.versionCode > v1.versionCode, 'versionCode must strictly increase');
  assert.equal(v1.versionCode, 1313);
  assert.equal(v1.versionName, '1.1.313');
  assert.equal(v2.versionCode, 1314);
  assert.equal(v2.versionName, '1.1.314');

  // Re-running a release on the SAME commit never reuses a published tag/versionCode
  const rerunSameCommit = computeAndroidVersion({
    major: 1,
    minor: 1,
    minVersionCode: 1000,
    commitCount: 314,
    tags: ['v1.0.31', 'v1.1.313', 'v1.1.314']
  });
  assert.equal(rerunSameCommit.releaseSeq, 315);
  assert.equal(rerunSameCommit.versionCode, 1315);
  assert.equal(rerunSameCommit.releaseTag, 'v1.1.315');

  // Respects Android max versionCode constraint
  assert.throws(
    () => computeAndroidVersion({ major: 1, minor: 1, minVersionCode: 1000, commitCount: ANDROID_MAX_VERSION_CODE, tags: [] }),
    /exceeds Android\/Play Store valid range/
  );

  // Live workspace resolves validly
  const ws = resolveFromWorkspace(ROOT);
  assert.ok(ws.versionCode > 1 && ws.versionCode <= ANDROID_MAX_VERSION_CODE);
  assert.match(ws.versionName, /^\d+\.\d+\.\d+$/);
});

test('GitHub Actions workflow enforces signing secrets, debug safety, cleanup, and APK/AAB verification', () => {
  const wf = read('.github/workflows/build-android.yml');
  for (const secret of [
    'ANDROID_KEYSTORE_BASE64',
    'ANDROID_KEYSTORE_PASSWORD',
    'ANDROID_KEY_ALIAS',
    'ANDROID_KEY_PASSWORD'
  ]) {
    assert.ok(wf.includes(secret), `Missing secret reference ${secret} in workflow`);
  }

  // Must NOT contain debug fallback text or echo passwords
  assert.ok(!wf.includes('will use debug signing fallback'));
  assert.ok(!wf.includes('echo "$ANDROID_KEYSTORE_PASSWORD"'));
  assert.ok(!wf.includes('echo "$ANDROID_KEY_PASSWORD"'));

  // Must decode to runner.temp and clean up with if: always()
  assert.ok(wf.includes('${{ runner.temp }}/sheesh-release.jks'));
  assert.ok(wf.includes('if: always()'));
  assert.ok(wf.includes('rm -f "${{ runner.temp }}/sheesh-release.jks"'));

  // Must run negative release test in debug job and certificate verification in release job
  assert.ok(wf.includes('Verify release build fails cleanly when signing secrets are missing'));
  assert.ok(wf.includes('scripts/verify-release-signing.sh'));
  assert.ok(wf.includes('EXPECTED_RELEASE_CERT_SHA256'));
  assert.ok(wf.includes('fetch-depth: 0'));
  assert.ok(wf.includes('fetch-tags: true'));
});

test('verify-release-signing.sh enforces apksigner, jarsigner, keytool, non-debug cert, and expected fingerprint check', () => {
  const script = read('scripts/verify-release-signing.sh');
  assert.ok(script.includes('apksigner'));
  assert.ok(script.includes('jarsigner -verify -strict'));
  assert.ok(script.includes('keytool -printcert -jarfile'));
  assert.ok(script.includes('CN=Android Debug'));
  assert.ok(script.includes('EXPECTED_RELEASE_CERT_SHA256'));

  // Fails safely with exit code != 0 when given nonexistent APK/AAB paths
  assert.throws(() => {
    execFileSync('bash', ['scripts/verify-release-signing.sh', '/nonexistent/app.apk', '/nonexistent/app.aab'], {
      cwd: ROOT,
      stdio: 'pipe'
    });
  });
});

test('ANDROID_BUILD.md documents secrets, versioning, verification, fingerprint config, and keystore loss warning', () => {
  const doc = read('docs/ANDROID_BUILD.md');
  for (const required of [
    'ANDROID_KEYSTORE_BASE64',
    'ANDROID_KEYSTORE_PASSWORD',
    'ANDROID_KEY_ALIAS',
    'ANDROID_KEY_PASSWORD',
    'EXPECTED_RELEASE_CERT_SHA256',
    'versionCode',
    'versionName',
    '2100000000',
    'verify-release-signing.sh',
    'apksigner',
    'jarsigner'
  ]) {
    assert.ok(doc.includes(required), `docs/ANDROID_BUILD.md missing documentation for "${required}"`);
  }
});
