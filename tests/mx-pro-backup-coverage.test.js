import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = p => readFileSync(p, 'utf8');

test('MX Pro explicitly discloses its local-only media and metadata-only backup', () => {
  const kt = read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/backup/BackupModulesBuiltin.kt');
  const start = kt.indexOf('class MxProBackupModule(');
  assert.notEqual(start, -1);
  const next = kt.indexOf('\nclass ', start + 1);
  const mx = kt.slice(start, next < 0 ? undefined : next);
  assert.match(mx, /shytphone-mxpro/);
  assert.doesNotMatch(mx, /BackupAttachmentSpec\s*\(/);
  assert.match(read('docs/MX_PRO.md'), /not included in backups/i);
  assert.match(read('web/js/mx-pro.js'), /Imported media stays on this device and is not included in backups/);
  assert.match(read('android/app/src/test/java/com/awwsheeshh/sheeshsphone/SheeshBackupEngineUnitTest.kt'), /mxProStateIsBackedUpAndRestoredIdempotently/);
});
