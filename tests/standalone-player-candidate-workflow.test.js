import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';

test('player candidates are manual, reviewed, signed and never published to Shytstore', () => {
  const workflow = parse(readFileSync('.github/workflows/build-artifacts.yml', 'utf8'));
  assert.ok(workflow.on.workflow_dispatch);
  assert.equal(workflow.on.workflow_dispatch.inputs['candidate-review-confirmed'].default, false);
  const job = workflow.jobs['player-candidate'];
  assert.match(job.if, /mpx-candidate/);
  assert.match(job.if, /next-candidate/);
  assert.equal(job.permissions.contents, 'read');
  const gate = job.steps.find((step) => step.name === 'Require source and license review');
  assert.match(gate.run, /REVIEW_CONFIRMED/);
  assert.ok(job.steps.indexOf(gate) < job.steps.findIndex((step) => step.name === 'Sign and verify candidate'));
  const sign = job.steps.find((step) => step.name === 'Sign and verify candidate');
  assert.match(sign.run, /scripts\/sign-standalone-player-release\.sh/);
  assert.match(sign.run, /PLAYER_CERT_SHA256/);
  assert.ok(job.steps.some((step) => step.uses?.startsWith('actions/upload-artifact@')));
  assert.ok(!job.steps.some((step) => /gh release|store\/manifest\.json/.test(step.run || '')));
});
