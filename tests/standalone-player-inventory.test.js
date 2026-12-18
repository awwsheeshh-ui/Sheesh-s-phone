import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const script = 'scripts/inventory-player-apk.py';
const hash = value => createHash('sha256').update(value).digest('hex');

test('release audit inventory hashes APK and native libraries without extracting them', t => {
  const dir = mkdtempSync(join(tmpdir(), 'player-inventory-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const apk = join(dir, 'test.apk'), output = join(dir, 'report.json');
  execFileSync('python3', ['-c', `import sys, zipfile
with zipfile.ZipFile(sys.argv[1], 'w') as z:
 z.writestr('lib/arm64-v8a/liba.so', b'one')
 z.writestr('lib/armeabi-v7a/liba.so', b'two')
 z.writestr('assets/license.txt', b'not a library')`, apk]);
  execFileSync('python3', [script, apk, output]);
  const report = JSON.parse(readFileSync(output));
  assert.equal(report.apkSha256, hash(readFileSync(apk)));
  assert.deepEqual(report.nativeLibraries, [
    { path: 'lib/arm64-v8a/liba.so', sha256: hash('one') },
    { path: 'lib/armeabi-v7a/liba.so', sha256: hash('two') }
  ]);
  assert.deepEqual(report.noticeFiles, [{ path: 'assets/license.txt', sha256: hash('not a library') }]);
});

test('inventory rejects ambiguous or library-free APKs', t => {
  const dir = mkdtempSync(join(tmpdir(), 'player-inventory-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const duplicate of [false, true]) {
    const apk = join(dir, 'test.apk');
    execFileSync('python3', ['-c', `import sys, zipfile, warnings
warnings.simplefilter('ignore')
with zipfile.ZipFile(sys.argv[1], 'w') as z:
 z.writestr('lib/a/a.so' if sys.argv[2] == 'yes' else 'assets/x', b'x')
 if sys.argv[2] == 'yes': z.writestr('lib/a/a.so', b'y')`, apk, duplicate ? 'yes' : 'no']);
    const result = spawnSync('python3', [script, apk, join(dir, 'report.json')], { encoding: 'utf8' });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, duplicate ? /duplicate ZIP entries/ : /no native libraries/);
  }
});
