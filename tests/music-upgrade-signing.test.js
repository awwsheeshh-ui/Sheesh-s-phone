import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync, chmodSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { parse } from 'yaml';

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'music-upgrade-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = (name, content) => { const p = join(dir, name); writeFileSync(p, content); return p; };
  const old = file('old.apk', 'published');
  const candidate = file('new.apk', 'candidate');
  const analyzer = file('analyzer', '#!/bin/bash\necho "${MOCK_PACKAGE:-com.awwsheeshh.musicv2}"\n');
  const signer = file('signer', '#!/bin/bash\nif [[ "${FAIL_VERIFY:-}" == yes ]]; then exit 1; fi\nif [[ "${@: -1}" == *old.apk ]]; then cert="$OLD_CERT"; else cert="$NEW_CERT"; fi\necho "${MOCK_DN:-Signer #1 certificate DN: CN=Release}"\nif [[ "${SCHEME_FORMAT:-}" == yes ]]; then\n echo "Number of signers: ${SIGNER_COUNT:-1}"\n echo "V2 Signer: certificate SHA-256 digest: $cert"\n echo "V3 Signer: certificate SHA-256 digest: $cert"\nelse\n echo "Signer #1 certificate SHA-256 digest: $cert"\n if [[ "${MULTIPLE:-}" == yes ]]; then echo "Signer #2 certificate SHA-256 digest: $cert"; fi\nfi\n');
  chmodSync(analyzer, 0o700); chmodSync(signer, 0o700);
  const sha = createHash('sha256').update('published').digest('hex');
  const env = { ...process.env, APK_ANALYZER: analyzer, APK_SIGNER: signer, OLD_CERT: 'a'.repeat(64), NEW_CERT: 'a'.repeat(64) };
  const run = (overrides = {}, digest = sha) => spawnSync('bash', ['scripts/verify-music-upgrade-signing.sh', old, candidate, digest], { env: { ...env, ...overrides }, encoding: 'utf8' });
  return { run };
}

test('Music upgrade requires the authentic published APK and identical release signer', t => {
  const { run } = fixture(t);
  assert.equal(run().status, 0);
  assert.equal(run({ SCHEME_FORMAT: 'yes' }).status, 0, 'current apksigner reports scheme-prefixed certificates');
  let r = run({ SCHEME_FORMAT: 'yes', SIGNER_COUNT: '2' }); assert.notEqual(r.status, 0); assert.match(r.stderr, /exactly one signer/);
  r = run({}, 'b'.repeat(64)); assert.notEqual(r.status, 0); assert.match(r.stderr, /checksum mismatch/);
  r = run({ NEW_CERT: 'b'.repeat(64) }); assert.notEqual(r.status, 0); assert.match(r.stderr, /differs/);
  r = run({ MOCK_PACKAGE: 'wrong.id' }); assert.notEqual(r.status, 0); assert.match(r.stderr, /package ID/);
  r = run({ MOCK_DN: 'Signer #1 certificate DN: CN=Android Debug' }); assert.notEqual(r.status, 0); assert.match(r.stderr, /Debug certificate/);
  r = run({ MULTIPLE: 'yes' }); assert.notEqual(r.status, 0); assert.match(r.stderr, /exactly one signer/);
  r = run({ FAIL_VERIFY: 'yes' }); assert.notEqual(r.status, 0); assert.match(r.stderr, /signature verification failed/);
});

test('Music publication is gated by comparison with the cataloged APK', () => {
  const music = parse(readFileSync('.github/workflows/build-music-v2.yml', 'utf8'));
  const shared = parse(readFileSync('.github/workflows/reusable-android-build.yml', 'utf8'));
  assert.equal(music.jobs.build.with['verify-music-upgrade-signing'], true);
  assert.match(music.jobs.build.with.release, /workflow_dispatch.*inputs\.release/);
  assert.match(music.jobs.build.with.sign, /workflow_dispatch.*inputs\.release/);
  assert.match(music.jobs.build.with['allow-missing-secrets'], /!inputs\.release/);
  assert.match(music.jobs.publish.if, /github\.ref == 'refs\/heads\/main'/, 'branch candidates cannot publish');
  assert.match(music.jobs.publish.if, /release-built == 'true'/);
  const steps = shared.jobs['android-build'].steps;
  const check = steps.find(s => s.name === 'Verify Music upgrade signer against published APK');
  assert.ok(check);
  assert.match(check.if, /signed == 'true'/);
  assert.match(check.run, /contents\/store\/manifest\.json\?ref=main/);
  assert.match(check.run, /gh release download/);
  assert.match(check.run, /verify-music-upgrade-signing\.sh/);
  const urlGuard = check.run.split('\n').find(line => line.includes('Invalid published Music release URL'));
  assert.ok(urlGuard);
  const guard = (tag, asset) => spawnSync('bash', ['-c', urlGuard], { env: { ...process.env, tag, asset } });
  assert.equal(guard('music-v2-v1.0.2', 'music-v2-android-v1.0.2.apk').status, 0);
  assert.equal(guard('music-v2-v1.0.3', 'music-pro-android-v1.0.3.apk').status, 0);
  assert.notEqual(guard('music-v2-v1.0.2', '../../malicious.apk').status, 0);
  assert.ok(steps.indexOf(check) < steps.findIndex(s => s.name === 'Upload APK artifact'));
});
