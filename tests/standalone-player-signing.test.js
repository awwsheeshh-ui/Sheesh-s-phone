import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, chmodSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

// These mocks exercise the safety gates only, not Android cryptography.
function fixture() {
  const dir = mkdtempSync(path.join(tmpdir(), 'player-sign-test-'));
  const file = (name, body) => { const p = path.join(dir, name); writeFileSync(p, body); chmodSync(p, 0o700); return p; };
  const analyzer = file('analyzer', `#!/bin/bash\ncase "$2" in application-id) echo "\${MOCK_PACKAGE:-com.awwsheeshh.nextplayer}";; version-name) echo 1.0.0;; version-code) echo 1;; esac\n`);
  const zipalign = file('zipalign', `#!/bin/bash\nif [ "$1" = -c ]; then exit 0; fi\ncp "\${@: -2:1}" "\${@: -1}"\n`);
  const signer = file('signer', `#!/bin/bash\nif [ "$1" = verify ]; then if [ "\${SCHEME_FORMAT:-}" = yes ]; then echo "Number of signers: \${SIGNER_COUNT:-1}"; echo "V2 Signer: certificate SHA-256 digest: \${MOCK_CERT}"; else echo "Signer #1 certificate SHA-256 digest: \${MOCK_CERT}"; fi; else while [ "$1" != --out ]; do shift; done; cp "$3" "$2"; fi\n`);
  const input = path.join(dir, 'unsigned.apk');
  const zipped = spawnSync('python3', ['-c', 'import zipfile,sys\nz=zipfile.ZipFile(sys.argv[1],"w")\nz.writestr("lib/arm64-v8a/a.so","a")\nz.writestr("lib/armeabi-v7a/a.so","b")\nz.close()', input]);
  assert.equal(zipped.status, 0);
  const key = file('key', 'test fixture, not a real keystore');
  const output = path.join(dir, 'signed.apk');
  const env = { ...process.env, PLAYER_KEYSTORE_PATH: key, PLAYER_KEYSTORE_PASSWORD: 'test-only-store', PLAYER_KEY_ALIAS: 'test', PLAYER_KEY_PASSWORD: 'test-only-key', PLAYER_CERT_SHA256: 'a'.repeat(64), MOCK_CERT: 'a'.repeat(64), APK_ANALYZER: analyzer, ZIPALIGN: zipalign, APK_SIGNER: signer };
  const run = (overrides = {}) => spawnSync('bash', ['scripts/sign-standalone-player-release.sh', 'next', input, output, '1.0.0', '1'], { encoding: 'utf8', env: { ...env, ...overrides } });
  return { dir, input, output, run };
}

test('signing guard checks identity, fingerprint and overwrite; mocked tools only', () => {
  const f = fixture();
  try {
    let res = f.run({ MOCK_PACKAGE: 'wrong.package' });
    assert.notEqual(res.status, 0); assert.equal(existsSync(f.output), false);
    res = f.run({ MOCK_CERT: 'b'.repeat(64) });
    assert.notEqual(res.status, 0); assert.equal(existsSync(f.output), false);
    res = f.run({ SCHEME_FORMAT: 'yes', SIGNER_COUNT: '2' });
    assert.notEqual(res.status, 0); assert.equal(existsSync(f.output), false);
    res = f.run({ SCHEME_FORMAT: 'yes' });
    assert.equal(res.status, 0, res.stderr); assert.ok(existsSync(f.output));
    assert.doesNotMatch(res.stdout + res.stderr, /test-only-(store|key)/);
    assert.match(res.stdout, /^[a-f0-9]{64}  signed\.apk\n$/);
    res = f.run(); assert.notEqual(res.status, 0);
  } finally { rmSync(f.dir, { recursive: true, force: true }); }
});

test('signing guard rejects an APK missing a supported ABI', () => {
  const f = fixture();
  try {
    const result = spawnSync('python3', ['-c', 'import zipfile,sys\nz=zipfile.ZipFile(sys.argv[1],"w")\nz.writestr("lib/arm64-v8a/a.so","a")\nz.close()', f.input]);
    assert.equal(result.status, 0);
    const res = f.run();
    assert.notEqual(res.status, 0);
    assert.match(res.stderr, /Missing armeabi-v7a libraries/);
    assert.equal(existsSync(f.output), false);
  } finally { rmSync(f.dir, { recursive: true, force: true }); }
});
