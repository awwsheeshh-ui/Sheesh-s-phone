import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  ANDROID_MAX_VERSION_CODE,
  computeAndroidVersion,
  computeAndroidPreviewVersion,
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

test('version.properties and resolve-android-version produce monotonic, collision-free versionCodes across reruns and major/minor bumps', () => {
  const props = parseVersionProperties(read('android/version.properties'));
  assert.equal(props.major >= 1, true);
  assert.equal(props.minVersionCode >= 1000, true);

  assert.equal(extractMaxTagSequence(['v1.0.10', 'v1.0.31', 'v1.1.314', 'unrelated']), 314);

  // Monotonic progression across commits
  const v1 = computeAndroidVersion({ major: 1, minor: 1, minVersionCode: 1000, commitCount: 313, tags: ['v1.0.31', 'v1.1.313'] });
  const v2 = computeAndroidVersion({ major: 1, minor: 1, minVersionCode: 1000, commitCount: 314, tags: ['v1.0.31', 'v1.1.313', v1.releaseTag] });
  assert.ok(v2.versionCode > v1.versionCode, 'versionCode must strictly increase');
  assert.equal(v1.versionCode, 1314);
  assert.equal(v1.versionName, '1.1.314');
  assert.equal(v2.versionCode, 1315);
  assert.equal(v2.versionName, '1.1.315');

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

  // Minor and major version bumps preserve strictly monotonic versionCodes and emit new v<major>.<minor>.<seq> tags
  const minorBump = computeAndroidVersion({
    major: 1,
    minor: 2,
    minVersionCode: 1000,
    commitCount: 316,
    tags: ['v1.0.31', 'v1.1.314', 'v1.1.315']
  });
  assert.equal(minorBump.versionCode, 1316);
  assert.ok(minorBump.versionCode > rerunSameCommit.versionCode);
  assert.equal(minorBump.releaseTag, 'v1.2.316');

  const majorBump = computeAndroidVersion({
    major: 2,
    minor: 0,
    minVersionCode: 1000,
    commitCount: 317,
    tags: ['v1.0.31', 'v1.1.315', 'v1.2.316']
  });
  assert.equal(majorBump.versionCode, 1317);
  assert.ok(majorBump.versionCode > minorBump.versionCode);
  assert.equal(majorBump.releaseTag, 'v2.0.317');

  // Raising MIN_VERSION_CODE also remains strictly monotonic on subsequent commits
  const raisedBase1 = computeAndroidVersion({
    major: 2,
    minor: 0,
    minVersionCode: 5000,
    commitCount: 318,
    tags: ['v2.0.317']
  });
  const raisedBase2 = computeAndroidVersion({
    major: 2,
    minor: 0,
    minVersionCode: 5000,
    commitCount: 319,
    tags: ['v2.0.317', raisedBase1.releaseTag]
  });
  assert.equal(raisedBase1.versionCode, 5318);
  assert.equal(raisedBase2.versionCode, 5319);
  assert.ok(raisedBase2.versionCode > raisedBase1.versionCode);


  const preview = computeAndroidPreviewVersion({
    major: 1, minor: 1, minVersionCode: 1000, commitCount: 9999,
    tags: ['v1.1.350']
  });
  assert.equal(preview.versionCode, 1350, 'feature/debug APK must not outrank installed stable 1.1.350');
  assert.equal(preview.versionName, '1.1.350-dev');
  assert.ok(computeAndroidVersion({
    major: 1, minor: 1, minVersionCode: 1000, commitCount: 1,
    tags: ['v1.1.350']
  }).versionCode > preview.versionCode, 'next stable must always outrank preview builds');

  // Respects Android max versionCode constraint
  assert.throws(
    () => computeAndroidVersion({ major: 1, minor: 1, minVersionCode: 1000, commitCount: 1, tags: ['v1.1.2100000000'] }),
    /exceeds Android\/Play Store valid range/
  );

  // Live workspace resolves validly
  const ws = resolveFromWorkspace(ROOT, { githubRef: 'refs/heads/main' });
  assert.ok(ws.versionCode > 1 && ws.versionCode <= ANDROID_MAX_VERSION_CODE);
  assert.match(ws.versionName, /^\d+\.\d+\.\d+$/);
});

test('GitHub Actions workflow enforces main-only release publishing, secret checks, cleanup order, and post-verify uploads', () => {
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

  // Release job and release publishing must be restricted to refs/heads/main (no accidental branch dispatch release)
  assert.ok(
    wf.includes("if: github.ref == 'refs/heads/main' && (github.event_name == 'push' || (github.event_name == 'workflow_dispatch' && inputs.build_release == true))"),
    'build-and-publish-release job must only run on refs/heads/main'
  );
  assert.ok(wf.includes("if: success() && github.ref == 'refs/heads/main'"), 'Publish step must require success() and refs/heads/main');
  assert.match(wf, /permissions:\n  contents: read/, 'Workflow default permissions must be read-only');
  assert.match(wf, /build-and-publish-release:[\s\S]*?permissions:\n      contents: write/, 'Only release publishing may get contents:write');
  assert.ok(!wf.slice(0, wf.indexOf('jobs:')).includes('contents: write'), 'Debug and PR jobs must not receive write permissions');

  // Keystore cleanup (if: always()) must run right after Gradle build, and verification must precede upload and publish
  const buildIdx = wf.indexOf('Build signed Release APK and Release AAB');
  const cleanupIdx = wf.indexOf('Clean up temporary release keystore immediately after Gradle build');
  const verifyIdx = wf.indexOf('Verify Release APK & AAB signing certificates');
  const uploadApkIdx = wf.indexOf('Upload Release APK');
  const uploadAabIdx = wf.indexOf('Upload Release AAB');
  const metadataIdx = wf.indexOf('Prepare complete release metadata and checksum');
  const publishIdx = wf.indexOf('Publish complete stable GitHub Release on main');

  assert.ok(buildIdx > 0 && cleanupIdx > buildIdx, 'Cleanup must immediately follow Gradle build');
  assert.ok(verifyIdx > cleanupIdx, 'Verification must run after cleanup');
  assert.ok(uploadApkIdx > verifyIdx && uploadAabIdx > verifyIdx, 'Release artifacts must not upload before verification');
  assert.ok(metadataIdx > uploadAabIdx, 'Metadata/checksum must be generated after signed assets have been verified');
  assert.ok(publishIdx > metadataIdx, 'GitHub Release must not publish before verification, checksum, metadata, and upload');
  assert.ok(wf.includes('--draft') && wf.includes('--draft=false'), 'Release assets must all be staged before publication');
  assert.ok(wf.includes('if: always()'));
  assert.ok(wf.includes('rm -f "${{ runner.temp }}/sheesh-release.jks"'));

  // Must run negative release test and throwaway keystore verification self-test in debug job
  assert.ok(wf.includes('Verify release build fails cleanly when signing secrets are missing'));
  assert.ok(wf.includes('Test verify-release-signing.sh with throwaway self-signed keystore'));
  assert.ok(wf.includes('scripts/verify-release-signing.sh'));
  assert.ok(wf.includes('EXPECTED_RELEASE_CERT_SHA256'));
  assert.ok(wf.includes('B9:22:FD:B3:7A:CD:3E:75:EA:00:9A:09:54:A7:E0:A1:BB:86:7F:5E:6C:61:E7:C3:F4:3F:43:30:A8:C0:45:1E'), 'Release signatures must be checked against the permanent updater certificate pin');
  assert.ok(wf.includes('fetch-depth: 0'));
  assert.ok(wf.includes('fetch-tags: true'));
});

test('verify-release-signing.sh handles self-signed Android AABs safely while rejecting tampered, unsigned, or debug artifacts', () => {
  const script = read('scripts/verify-release-signing.sh');
  assert.ok(script.includes('apksigner'));
  assert.ok(script.includes('Signer[^:]*:*[[:space:]]*certificate DN:'));
  assert.ok(script.includes('Signer[^:]*:*[[:space:]]*certificate SHA-256 digest:'));
  assert.ok(script.includes('jarsigner -verify -verbose -certs'));
  assert.ok(!script.includes('jarsigner -verify -strict'), 'Must not pass -strict to jarsigner on self-signed Android AABs');
  assert.ok(script.includes('jarsigner -verify -verbose -certs'));
  assert.ok(script.includes('successful exit status above is the integrity check'));
  assert.ok(!script.includes('grep -qi "jar verified\\\\."'), 'Must not depend on JDK-specific success wording');
  assert.ok(script.includes('jar is unsigned|unsigned entries|cannot be verified'));
  assert.ok(script.includes('has expired|is not yet valid|disabled algorithm'));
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
    'jarsigner -verify -verbose -certs'
  ]) {
    assert.ok(doc.includes(required), `docs/ANDROID_BUILD.md missing documentation for "${required}"`);
  }
});
