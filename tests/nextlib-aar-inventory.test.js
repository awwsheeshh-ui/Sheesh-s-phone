import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

const sha = s => createHash('sha256').update(s).digest('hex');

test('NextLib audit reports AAR hashes, native matches, missing files and notice files', t => {
  const dir = mkdtempSync(join(tmpdir(), 'nextlib-inventory-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const aar = join(dir, 'lib.aar'), inventory = join(dir, 'apk.json'), output = join(dir, 'report.json');
  execFileSync('python3', ['-c', `import sys, zipfile
with zipfile.ZipFile(sys.argv[1], 'w') as z:
 z.writestr('jni/arm64-v8a/libx.so', b'x')
 z.writestr('jni/x86/libx.so', b'y')
 z.writestr('META-INF/LICENSE.txt', b'license')
 z.writestr('assets/native-dependencies/freetype/FTL.TXT', b'font')`, aar]);
  writeFileSync(inventory, JSON.stringify({ apkSha256: 'apk-digest', nativeLibraries: [{ path: 'lib/arm64-v8a/libx.so', sha256: sha('x') }], noticeFiles: [{ path: 'assets/native-dependencies/freetype/FTL.TXT', sha256: sha('font') }] }));
  const run = () => spawnSync('python3', ['scripts/inventory-nextlib-aars.py', '--apk-inventory', inventory, '--output', output, aar], { encoding: 'utf8' });
  assert.equal(run().status, 0);
  const report = JSON.parse(readFileSync(output));
  assert.equal(report.apkSha256, 'apk-digest');
  assert.equal(report.artifacts[0].sha256, sha(readFileSync(aar)));
  assert.equal(report.artifacts[0].nativeLibraries[0].matchesApk, true);
  assert.equal(report.artifacts[0].nativeLibraries[1].matchesApk, false);
  assert.equal(report.artifacts[0].nativeLibraries[1].apkSha256, null);
  assert.deepEqual(report.artifacts[0].noticeFiles, [
    { path: 'META-INF/LICENSE.txt', sha256: sha('license'), apkSha256: null, matchesApk: false },
    { path: 'assets/native-dependencies/freetype/FTL.TXT', sha256: sha('font'), apkSha256: sha('font'), matchesApk: true }
  ]);
});
