import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Release gate: a metadata-only KV backup cannot restore MX Pro's owned media
// blobs. Keep this failing until the app's media and its restore path are
// integrated with the Android backup engine and exercised with real bytes.
test('MX Pro backup covers media attachments and their restore path', () => {
  const kt = readFileSync('android/app/src/main/java/com/awwsheeshh/sheeshsphone/backup/BackupModulesBuiltin.kt', 'utf8');
  const start = kt.indexOf('class MxProBackupModule(');
  assert.notEqual(start, -1, 'MX Pro backup module is registered');
  const next = kt.indexOf('\nclass ', start + 1);
  const mx = kt.slice(start, next < 0 ? undefined : next);
  assert.match(mx, /BackupAttachmentSpec\s*\(/, 'MX Pro media blobs must be exported as backup attachments, not omitted');
  assert.match(mx, /context\.extractedFilesDir/, 'MX Pro restore must recover the media bytes');
  const unit = readFileSync('android/app/src/test/java/com/awwsheeshh/sheeshsphone/SheeshBackupEngineUnitTest.kt', 'utf8');
  assert.match(unit, /mxProMediaBackupRoundTrip/, 'an Android backup round-trip must verify media bytes and metadata');
});
