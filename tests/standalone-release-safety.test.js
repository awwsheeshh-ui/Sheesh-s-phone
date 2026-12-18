import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';

test('player CI validates release builds without publishing unsigned APKs', () => {
  const workflow = parse(readFileSync('.github/workflows/standalone-player-check.yml', 'utf8'));
  const job = workflow.jobs.debug;
  assert.deepEqual(job.strategy.matrix.include.map((entry) => entry['release-task']), [
    ':app:assembleRelease',
  ]);
  assert.ok(job.steps.some((step) => step.name === 'Validate unsigned release build'));
  const uploads = job.steps.filter((step) => step.uses?.startsWith('actions/upload-artifact@'));
  assert.equal(uploads.length, 2);
  const debug = uploads.find((step) => step.name === 'Upload debug APKs');
  const evidence = uploads.find((step) => step.name === 'Upload license review evidence (not an APK)');
  assert.match(debug.with.path, /\*debug\.apk$/);
  assert.equal(evidence.with.path, '${{ runner.temp }}/player-inventory/');
  const inventory = job.steps.find((step) => step.name === 'Inventory release dependencies and native libraries');
  assert.match(inventory.run, /inventory-player-apk\.py/);
  assert.doesNotMatch(inventory.run, /cp |mv /);
  const annotations = job.steps.find((step) => step.name === 'Expose dependency and native inventory for audit');
  assert.match(annotations.run, /release-dependencies\.txt/);
  assert.match(annotations.run, /native-libraries\.json/);
  assert.doesNotMatch(annotations.run, /\.apk/);
  assert.equal(workflow.permissions.contents, 'read');
});
