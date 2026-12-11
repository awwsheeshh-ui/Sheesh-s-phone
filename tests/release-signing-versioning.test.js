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
  assert.match(wf, /verify-and-publish-release:\n[\s\S]*?permissions:\n      contents: write/, 'only the verifying/publishing job gets write permission');
  const buildCall = wf.slice(wf.indexOf('build-and-publish-release:'), wf.indexOf('verify-and-publish-release:'));
  assert.match(buildCall, /permissions:\n      contents: read/, 'the build itself stays read-only');
  assert.ok(!wf.slice(0, wf.indexOf('jobs:')).includes('contents: write'), 'Workflow default permissions must remain read-only');

  // Keystore cleanup follows the signed APK build; signature verification precedes metadata, upload and publish.
  const shared = read('.github/workflows/reusable-android-build.yml');
  assert.ok(shared.indexOf('Decode release keystore') < shared.indexOf('./gradlew $TASKS'), 'the keystore is decoded only for the build');
  assert.ok(shared.indexOf('Remove temporary keystore') > shared.indexOf('./gradlew $TASKS'), 'cleanup must follow the Gradle build');
  const verifyIdx = wf.indexOf('Verify signed Release APK and reject debug signing');
  const metadataIdx = wf.indexOf('Prepare APK release metadata and checksum');
  const uploadIdx = wf.indexOf('Upload signed release APK artifact');
  const publishIdx = wf.indexOf('Publish single-APK GitHub Release');

  assert.ok(verifyIdx > 0, 'the signed APK is verified in the follow-up job');
  assert.ok(metadataIdx > verifyIdx, 'Metadata/checksum must be generated after signature verification');
  assert.ok(uploadIdx > metadataIdx && publishIdx > uploadIdx, 'Only the verified APK may be uploaded and published');
  assert.ok(wf.includes('--draft') && wf.includes('--draft=false'), 'Release must be staged before publication');
  assert.ok(shared.includes('if: always()'));
  assert.ok(shared.includes('rm -f "${{ runner.temp }}/${{ inputs.signing-prefix }}-release.jks"'));
  assert.ok(shared.includes('Verify release build refuses missing signing credentials'));
  assert.match(wf, /verify-unsigned-guard: true/, 'the phone build keeps the unsigned-release guard');
  assert.ok(wf.includes('scripts/verify-release-signing.sh'));
  assert.ok(!wf.includes('bundleRelease'));
  assert.ok(!wf.includes('sheeshs-phone-debug.apk'));
  assert.ok(!wf.includes('sheeshs-phone-release.aab'));
  assert.ok(wf.includes('EXPECTED_RELEASE_CERT_SHA256'));
  assert.ok(wf.includes('B9:22:FD:B3:7A:CD:3E:75:EA:00:9A:09:54:A7:E0:A1:BB:86:7F:5E:6C:61:E7:C3:F4:3F:43:30:A8:C0:45:1E'), 'Release signatures must be checked against the permanent updater certificate pin');
  assert.ok(wf.includes('fetch-depth: 0'));
  assert.ok(wf.includes('fetch-tags: true'));
});

test('verify-release-signing.sh validates signed APKs and rejects debug-signed releases', () => {
  const script = read('scripts/verify-release-signing.sh');
  assert.ok(script.includes('apksigner'));
  assert.ok(script.includes('verify --verbose --print-certs'));
  assert.ok(script.includes('certificate DN:'));
  assert.ok(script.includes('certificate SHA-256 digest:'));
  assert.ok(script.includes('CN=Android Debug'));
  assert.ok(script.includes('EXPECTED_RELEASE_CERT_SHA256'));
  assert.ok(script.includes('DEBUG_APK'));
  assert.ok(!script.includes('jarsigner'));
  assert.ok(!script.includes('app-release.aab'));

  assert.throws(() => {
    execFileSync('bash', ['scripts/verify-release-signing.sh', '/nonexistent/app.apk'], {
      cwd: ROOT,
      stdio: 'pipe'
    });
  });
});

test('ANDROID_BUILD.md documents APK-only secrets, versioning, verification, fingerprint config, and keystore loss warning', () => {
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
    'No AAB or debug APK'
  ]) {
    assert.ok(doc.includes(required), `docs/ANDROID_BUILD.md missing documentation for "${required}"`);
  }
});

test('release job builds only the signed release APK and publishes exactly one APK asset', () => {
  const wf = read('.github/workflows/build-android.yml');
  const shared = read('.github/workflows/reusable-android-build.yml');
  const releaseJob = wf.slice(wf.indexOf('build-and-publish-release:'), wf.indexOf('verify-and-publish-release:'));
  assert.ok(releaseJob.length > 0, 'release job must exist');
  assert.match(releaseJob, /gradle-tasks: 'assembleRelease'/, 'release job must build the release APK');
  assert.match(releaseJob, /unit-test-tasks: 'testDebugUnitTest'/, 'release job must run the unit tests before building');
  assert.match(releaseJob, /sign: true/, 'the release build is the only job that gets the keystore');
  assert.match(releaseJob, /allow-missing-secrets: false/, 'a release never silently falls back to debug signing');
  assert.match(shared, /\/gradlew \$TASKS .*--no-daemon --stacktrace/, 'the shared workflow is what runs Gradle');
  assert.ok(!releaseJob.includes('assembleDebug'), 'release job must not build a debug APK');
  assert.ok(!releaseJob.includes('bundleRelease'), 'release job must not build an AAB');

  // Signature verification runs without a debug APK comparison input.
  const verifyStep = wf.slice(
    wf.indexOf('Verify signed Release APK and reject debug signing'),
    wf.indexOf('Prepare APK release metadata and checksum')
  );
  assert.match(verifyStep, /verify-release-signing\.sh "\$RELEASE_APK"\s*$/m, 'verification must pass the release APK only');
  assert.ok(!verifyStep.includes('DEBUG_APK='), 'verification must not require a debug APK');

  // Exactly one APK is published: one release asset ended in .apk.
  const publishStep = wf.slice(wf.indexOf('gh release create'), wf.indexOf('gh release edit'));
  const apkAssets = [...publishStep.matchAll(/release-assets\/\S+\.apk\b/g)].map(m => m[0]);
  assert.deepEqual([...new Set(apkAssets)], ['release-assets/sheeshs-phone-release.apk'], 'release must attach exactly one APK');
  assert.ok(!publishStep.includes('.aab'), 'release must not attach an AAB');

  // The debug APK survives only in the verification job, which never runs a release.
  const verifyJob = wf.slice(wf.indexOf('verify-and-build-debug:'), wf.indexOf('build-and-publish-release:'));
  assert.match(verifyJob, /gradle-tasks: 'testDebugUnitTest assembleDebug'/, 'pull requests still package a debug APK');
  assert.ok(!verifyJob.includes('sign: true'), 'the verification job never sees the keystore');
});

test('verification and release stay complementary and every gate still runs before publishing', () => {
  const wf = read('.github/workflows/build-android.yml');
  const shared = read('.github/workflows/reusable-android-build.yml');
  const releaseJob = wf.slice(wf.indexOf('build-and-publish-release:'), wf.indexOf('verify-and-publish-release:'));
  const verifyJob = wf.slice(wf.indexOf('verify-and-build-debug:'), wf.indexOf('build-and-publish-release:'));

  // Verification job runs exactly when the release job does not: it is skipped
  // on main pushes (and on a release dispatch) so tests run once, in the release job.
  assert.match(
    verifyJob,
    /if: >-\n\s+!\(github\.ref == 'refs\/heads\/main' && \(github\.event_name == 'push' \|\| \(github\.event_name == 'workflow_dispatch' && inputs\.build_release == true\)\)\)/,
    'verification job must be the exact complement of the release job'
  );
  assert.ok(!verifyJob.includes('needs:'), 'verification job must not gate the release job');
  assert.ok(!/^    needs:/m.test(releaseJob), 'the release build must not depend on a duplicated verification job');

  // The gates that used to be inline now live in the shared workflow the release
  // job calls, and the release job still opts into every one of them.
  for (const gate of [
    'npm ci',
    'npm run check',
    'npm test',
    'Verify release build refuses missing signing credentials',
    'Decode release keystore'
  ]) {
    assert.ok(shared.includes(gate), `shared workflow must keep the gate: ${gate}`);
  }
  assert.match(releaseJob, /run-repo-checks: true/);
  assert.match(releaseJob, /verify-unsigned-guard: true/);
  assert.match(releaseJob, /unit-test-tasks: 'testDebugUnitTest'/);
  for (const secret of ['ANDROID_KEYSTORE_BASE64', 'ANDROID_KEYSTORE_PASSWORD', 'ANDROID_KEY_ALIAS', 'ANDROID_KEY_PASSWORD']) {
    assert.ok(releaseJob.includes(secret), `release job must pass ${secret} explicitly`);
  }

  // The follow-up job verifies, stages and publishes in that order, and does not
  // repeat the npm test suite.
  const order = [
    'Verify signed Release APK and reject debug signing',
    'Prepare APK release metadata and checksum',
    'Upload signed release APK artifact',
    'Publish single-APK GitHub Release'
  ].map(name => wf.indexOf(name));
  assert.ok(order.every((idx, i) => idx > 0 && (i === 0 || idx > order[i - 1])), 'release gates must run in order before publication');
  const verifyPublishJob = wf.slice(wf.indexOf('verify-and-publish-release:'));
  assert.ok(!verifyPublishJob.includes('npm test'), 'tests run once, in the build job');
  assert.ok(!verifyPublishJob.includes('npm ci'), 'the publishing job installs nothing it does not need');

  // Publishing is gated on a signed build and on main, and nothing softens failures.
  assert.match(wf, /needs: build-and-publish-release/);
  assert.match(wf, /needs\.build-and-publish-release\.outputs\.release-built == 'true'/);
  assert.ok(!wf.includes('continue-on-error'), 'no step may continue past a failed gate');
});

test('manual artifact workflow builds debug APKs and release AABs without publishing releases', () => {
  const wf = read('.github/workflows/build-artifacts.yml');
  assert.match(wf, /^on:\n  workflow_dispatch:/m, 'manual workflow must be dispatch-only');
  assert.ok(!/^\s{2}push:/m.test(wf), 'manual workflow must not run on push');
  assert.ok(!wf.includes('gh release'), 'manual workflow must never publish a release');
  assert.ok(!wf.includes('contents: write'), 'manual workflow must stay read-only');
  const shared = read('.github/workflows/reusable-android-build.yml');
  assert.match(wf, /gradle-tasks: \$\{\{ inputs\.variant == 'release-aab' && 'bundleRelease' \|\| 'assembleDebug' \}\}/, 'both variants are still selectable');
  assert.match(wf, /sign: \$\{\{ inputs\.variant == 'release-aab' \}\}/, 'only the AAB is signed');
  assert.match(wf, /artifact-name:/);
  assert.match(shared, /\/gradlew \$TASKS/);
  assert.match(shared, /\$\{SIGNING_PREFIX\}_KEYSTORE_PATH/);
  assert.match(shared, /Remove temporary keystore/);
  assert.match(shared, /actions\/upload-artifact@v4/);
  // The release workflow itself still never builds an AAB.
  assert.ok(!read('.github/workflows/build-android.yml').includes('bundleRelease'));
});
