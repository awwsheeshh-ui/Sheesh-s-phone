import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';

test('player CI validates release builds without publishing unsigned APKs', () => {
  const workflow = parse(readFileSync('.github/workflows/standalone-player-check.yml', 'utf8'));
  const job = workflow.jobs.debug;
  assert.deepEqual(job.strategy.matrix.include.map((entry) => entry['release-task']), [
    ':app:assembleGithubRelease', ':app:assembleRelease',
  ]);
  assert.ok(job.steps.some((step) => step.name === 'Validate unsigned release build'));
  const upload = job.steps.find((step) => step.uses?.startsWith('actions/upload-artifact@'));
  assert.match(upload.with.path, /\*debug\.apk$/);
  assert.equal(workflow.permissions.contents, 'read');
});
