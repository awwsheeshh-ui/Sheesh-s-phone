import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';

const DIR = '.github/workflows';
const files = fs.readdirSync(DIR).filter(name => name.endsWith('.yml')).sort();
const read = name => fs.readFileSync(path.join(DIR, name), 'utf8');
const docs = Object.fromEntries(files.map(name => [name, parse(read(name))]));

const entryFiles = files.filter(name => !name.startsWith('reusable-'));
const reusableFiles = files.filter(name => name.startsWith('reusable-'));
const reusableSpec = Object.fromEntries(
  reusableFiles.map(name => [`./.github/workflows/${name}`, docs[name].on?.workflow_call])
);

test('every workflow parses and declares triggers and jobs', () => {
  assert.ok(files.length >= 8, 'the automation directory is not empty');
  for (const name of files) {
    const doc = docs[name];
    assert.ok(doc, `${name} parsed`);
    assert.ok(doc.jobs && Object.keys(doc.jobs).length > 0, `${name} has jobs`);
    assert.ok(doc.on, `${name} has triggers`);
    assert.ok(doc.name, `${name} has a display name`);
  }
});

test('reusable workflows are workflow_call only and are called with declared inputs', () => {
  assert.deepEqual(reusableFiles, [
    'reusable-android-build.yml',
    'reusable-node-checks.yml',
    'reusable-shytstore-publish.yml'
  ]);

  for (const name of reusableFiles) {
    const doc = docs[name];
    assert.ok(doc.on.workflow_call, `${name} is a reusable workflow`);
    assert.ok(!doc.on.push && !doc.on.pull_request, `${name} never triggers itself`);
    assert.ok(doc.on.workflow_call.inputs, `${name} declares inputs`);
  }

  for (const name of entryFiles) {
    const doc = docs[name];
    for (const [jobId, job] of Object.entries(doc.jobs)) {
      if (!job.uses) continue;
      const spec = reusableSpec[job.uses];
      assert.ok(spec, `${name}:${jobId} calls a workflow that exists`);
      for (const key of Object.keys(job.with || {})) {
        assert.ok(spec.inputs?.[key], `${name}:${jobId} passes declared input "${key}"`);
      }
      for (const [key, def] of Object.entries(spec.inputs || {})) {
        if (def.required) assert.ok(job.with && key in job.with, `${name}:${jobId} supplies required input "${key}"`);
      }
      for (const key of Object.keys(job.secrets || {})) {
        assert.ok(spec.secrets?.[key], `${name}:${jobId} passes declared secret "${key}"`);
      }
      for (const [key, def] of Object.entries(spec.secrets || {})) {
        if (!def.required) continue;
        assert.ok(job.secrets && key in job.secrets, `${name}:${jobId} supplies required secret "${key}"`);
      }
    }
  }
});

test('every workflow has a concurrency policy, and releases are never cancelled', () => {
  const groups = new Set();
  for (const name of entryFiles) {
    const doc = docs[name];
    assert.ok(doc.concurrency, `${name} declares concurrency`);
    const group = String(doc.concurrency.group);
    assert.ok(group.length > 0, `${name} has a group`);
    groups.add(group);
    const cancel = doc.concurrency['cancel-in-progress'];
    if (group.includes('release')) {
      assert.match(String(cancel), /github\.ref != 'refs\/heads\/main'/, `${name} must not cancel a main run`);
    } else if (group === 'manual-artifacts') {
      assert.equal(cancel, false, 'manual builds queue instead of cancelling each other');
    } else {
      assert.equal(cancel, true, `${name} cancels superseded runs`);
    }
  }
  assert.equal(groups.size, entryFiles.length, 'each pipeline owns its own concurrency group');
  for (const name of reusableFiles) {
    assert.equal(docs[name].concurrency, undefined, `${name} must not impose concurrency on its callers`);
  }
});

test('path filters follow the real dependencies of each pipeline', () => {
  const phone = docs['build-android.yml'];
  const phonePaths = phone.on.push.paths.flat();
  for (const required of ['web/**', 'android/**', 'scripts/**', 'tests/**', 'package-lock.json']) {
    assert.ok(phonePaths.includes(required), `phone builds react to ${required}`);
  }
  assert.ok(!phonePaths.some(p => p === 'docs/**'), 'documentation changes never build an APK');
  assert.ok(!phonePaths.includes('store/manifest.json'), 'catalog commits never force a phone release');
  assert.ok(phonePaths.includes('.github/workflows/reusable-android-build.yml'), 'reusable changes rerun the phone build');
  assert.deepEqual(phone.on.push.paths, phone.on.pull_request.paths, 'push and pull_request see the same inputs');

  for (const name of ['build-refocus.yml', 'build-syllabus-tracker.yml']) {
    const pushPaths = docs[name].on.push.paths.flat();
    assert.ok(pushPaths.includes('.github/workflows/reusable-android-build.yml'), `${name} reruns when the shared build changes`);
    assert.ok(pushPaths.includes('.github/workflows/reusable-shytstore-publish.yml'), `${name} reruns when publishing changes`);
    assert.ok(pushPaths.includes('android/settings.gradle'), `${name} reruns when the Gradle entry point changes`);
    assert.ok(pushPaths.includes('package-lock.json'), `${name} reruns when the Node lockfile changes`);
    assert.ok(!pushPaths.includes('docs/**'), `${name} ignores documentation`);
  }

  assert.equal(docs['validate.yml'].on.pull_request.paths.flat().includes('docs/**'), false);
  assert.equal(docs['ci-gate.yml'].on.pull_request.paths, undefined, 'the CI gate runs on every pull request');
});

test('the auto-merge workflow cannot bypass review, protections or failing checks', () => {
  const doc = docs['auto-merge.yml'];
  const raw = read('auto-merge.yml');
  const job = doc.jobs['auto-merge'];
  const condition = String(job.if);
  assert.match(condition, /contains\(github\.event\.pull_request\.labels\.\*\.name, 'automerge'\)/, 'opt-in label only');
  assert.match(condition, /head\.repo\.full_name == github\.repository/, 'never on fork pull requests');
  assert.match(condition, /base\.ref == 'main'/);
  assert.ok(!/--admin/.test(raw), 'never bypasses branch protection');
  assert.ok(!/--force/.test(raw), 'never force-pushes');
  assert.ok(!/pr review/.test(raw), 'never approves a pull request');
  assert.ok(raw.includes('bash scripts/pr-gate.sh'), 'waits for real check evidence first');
  assert.ok(raw.includes('gh pr merge "$PR_NUMBER" --auto --squash'), 'uses native auto-merge');
  assert.match(raw, /allow_auto_merge/, 'checks the repository capability before queueing');
  assert.ok(raw.indexOf('pr-gate.sh') < raw.indexOf('--auto'), 'checks run before the merge is queued');
  assert.ok(!/pull_request_target/.test(raw), 'never runs with secrets on pull_request_target');
});

test('the CI gate is the always-on required check and shares one implementation with auto-merge', () => {
  const gate = docs['ci-gate.yml'];
  const job = gate.jobs['ci-gate'];
  assert.ok(job, 'the gate job exists');
  assert.deepEqual(gate.on.pull_request.types, ['opened', 'synchronize', 'reopened', 'ready_for_review']);
  assert.ok(gate.permissions.checks === 'read' && gate.permissions.actions === 'read', 'read-only gate');
  const gateScript = fs.readFileSync('scripts/pr-gate.sh', 'utf8');
  assert.match(gateScript, /check-runs/, 'reads real check runs for the head commit');
  assert.match(gateScript, /::error::Blocking checks failed/, 'fails on any failed check');
  assert.match(gateScript, /SETTLE_SECONDS/, 'a pull request that starts no workflow still passes');
  const ruleset = JSON.parse(fs.readFileSync('.github/rulesets/main-protection.json', 'utf8'));
  const required = ruleset.rules.find(rule => rule.type === 'required_status_checks');
  assert.deepEqual(required.parameters.required_status_checks.map(check => check.context), ['ci-gate']);
  assert.ok(fs.existsSync('scripts/pr-gate.sh'));
  assert.ok(fs.statSync('scripts/pr-gate.sh').mode & 0o100, 'the gate script is executable');
});

test('every publishing path is gated on main and on a signed build', () => {
  const phone = docs['build-android.yml'];
  assert.match(String(phone.jobs['build-and-publish-release'].if), /github\.ref == 'refs\/heads\/main'/);
  assert.match(String(phone.jobs['verify-and-publish-release'].if), /release-built == 'true'/);

  for (const name of ['build-refocus.yml', 'build-syllabus-tracker.yml']) {
    const publish = docs[name].jobs.publish;
    assert.ok(publish, `${name} publishes from its own job`);
    assert.match(String(publish.if), /release-built == 'true'/, `${name} needs a signed build`);
    assert.equal(publish.with['require-main'], true, `${name} refuses to publish outside main`);
  }

  const publisher = read('reusable-shytstore-publish.yml');
  assert.ok(publisher.includes('gh release create'), 'standalone releases still publish');
  assert.match(publisher, /--latest=false/, 'standalone releases never claim the latest flag');
  assert.ok(!publisher.includes('--latest '), 'and never pass the latest flag explicitly');
});

test('shared workflows keep the security guarantees of the pipelines they replaced', () => {
  const build = read('reusable-android-build.yml');
  const publish = read('reusable-shytstore-publish.yml');
  for (const secret of ['ANDROID_KEYSTORE_BASE64', 'ANDROID_KEYSTORE_PASSWORD', 'ANDROID_KEY_ALIAS', 'ANDROID_KEY_PASSWORD']) {
    assert.ok(build.includes(secret), `${secret} is declared and used`);
  }
  assert.ok(!/echo "\$(ANDROID_KEYSTORE_PASSWORD|KEY_PASSWORD)"/.test(build), 'passwords are never echoed');
  assert.match(build, /::add-mask::/, 'passwords are masked in logs');
  assert.match(build, /rm -f "\$\{\{ runner\.temp \}\}\/\$\{\{ inputs\.signing-prefix \}\}-release\.jks"/, 'the keystore is deleted');
  assert.match(build, /if: always\(\)/, 'cleanup runs even when the build fails');
  assert.ok(!build.includes('continue-on-error'), 'no gate can be softened');
  assert.ok(!publish.includes('continue-on-error'));
  assert.equal(docs['reusable-shytstore-publish.yml'].permissions.contents, 'write');
  assert.equal(docs['reusable-android-build.yml'].permissions.contents, 'read', 'building never gets write access');
  assert.equal(docs['reusable-node-checks.yml'].permissions.contents, 'read');
});

test('workflow metadata never evaluates contexts GitHub cannot provide there', () => {
  // GitHub rejects a whole workflow file when an expression like ${{ github.token }}
  // appears in a description, input default or name. The YAML is valid, so this can
  // only be caught by checking the fields GitHub evaluates itself.
  for (const name of files) {
    const lines = read(name).split('\n');
    lines.forEach((line, i) => {
      const trimmed = line.trim();
      if (/^description:/.test(trimmed)) {
        assert.ok(!trimmed.includes('${{'), `${name}:${i + 1} must not use expressions in metadata: ${trimmed}`);
      }
    });
  }
});

test('publishing uses the automatic token instead of a token input', () => {
  // A token handed over as a workflow input arrived empty in the publish job and
  // gh failed with an authentication error (exit 4). Called workflows receive
  // GITHUB_TOKEN automatically, so that is what the shared publisher uses.
  const publish = docs['reusable-shytstore-publish.yml'];
  assert.ok(!publish.on.workflow_call.inputs.token, 'no token input is declared');
  const source = read('reusable-shytstore-publish.yml');
  assert.ok(
    (source.match(/GH_TOKEN: \$\{\{ secrets\.GITHUB_TOKEN \}\}/g) || []).length >= 2,
    'every publishing step authenticates with the automatic token'
  );
  for (const name of entryFiles) {
    if (name === 'build-android.yml') continue;
    for (const [jobId, job] of Object.entries(docs[name].jobs || {})) {
      assert.ok(!job.with?.token, `${name}:${jobId} does not pass a token input`);
    }
  }
});

test('the publisher never rewrites an already published version', () => {
  const source = read('reusable-shytstore-publish.yml');
  const doc = docs['reusable-shytstore-publish.yml'];
  const steps = doc.jobs.publish.steps;
  const guard = steps.find(step => step.id === 'guard');
  assert.ok(guard, 'a catalog guard step runs before publishing');
  assert.match(source, /already published/, 'the guard explains itself in the step summary');
  assert.match(source, /\[ -n "\$PUBLISHED_SHA" \] && \[ -n "\$PUBLISHED_URL" \]/, 'only an entry with a real checksum and APK URL counts as published');
  assert.match(source, /pending its signed APK/, 'a catalog placeholder is still publishable at the same version');
  const guardIndex = steps.indexOf(guard);
  const releaseIndex = steps.findIndex(step => step.id === 'release');
  const catalogIndex = steps.findIndex(step => /Update the Shytstore catalog/.test(step.name));
  assert.ok(guardIndex < releaseIndex && guardIndex < catalogIndex, 'the guard runs first');
  assert.equal(steps[releaseIndex].if, "steps.guard.outputs.skip != 'true'", 'publishing is skipped');
  assert.match(steps[catalogIndex].if, /skip != 'true'/, 'the catalog is not rewritten either');
});

test('callers only read outputs the reusable workflow declares', () => {
  // `needs.build.outputs.version` silently resolved to an empty string, which
  // created a "syllabus-tracker-v" tag and a catalog entry with no version.
  for (const name of entryFiles) {
    const doc = docs[name];
    const text = read(name);
    const seen = [...text.matchAll(/needs\.([A-Za-z0-9_-]+)\.outputs\.([A-Za-z0-9_-]+)/g)];
    for (const [, jobId, output] of seen) {
      const job = doc.jobs[jobId];
      assert.ok(job, `${name}: needs.${jobId} exists`);
      if (!job.uses) continue;
      const spec = reusableSpec[job.uses];
      assert.ok(spec.outputs && output in spec.outputs, `${name}: ${jobId} declares output "${output}"`);
    }
  }
});

test('the publisher refuses a release identity with an empty version', () => {
  const doc = docs['reusable-shytstore-publish.yml'];
  const steps = doc.jobs.publish.steps;
  const guard = steps.find(step => /malformed release identity/.test(step.name));
  assert.ok(guard, 'an empty tag or version is rejected before anything is written');
  const source = read('reusable-shytstore-publish.yml');
  assert.match(source, /Refusing to publish/, 'the refusal is explicit in the annotation');
  const guardIndex = steps.indexOf(guard);
  for (const later of ['Skip versions that are already in the catalog', "Publish the app's own release"]) {
    assert.ok(steps.findIndex(step => step.name === later) > guardIndex, `${later} runs after the check`);
  }
});

test('one run per commit, and the gate judges the latest attempt', () => {
  // A push and the matching pull_request event used to start the same build twice.
  // One flaky copy then blocked the gate even though the other copy passed.
  for (const name of ['build-android.yml', 'build-refocus.yml', 'build-syllabus-tracker.yml', 'validate.yml']) {
    const group = String(docs[name].concurrency.group);
    assert.match(group, /github\.sha/, `${name} keys concurrency on the commit, not the event`);
    assert.ok(!/pull_request\.number/.test(group), `${name} no longer keys on the PR number`);
  }
  const gate = fs.readFileSync('scripts/pr-gate.sh', 'utf8');
  assert.match(gate, /ok_conclusions=" success neutral skipped cancelled "/, 'a superseded duplicate is not a failure');
  assert.match(gate, /group_by\(\.name\) \| map\(sort_by\(\.started\) \| last\)/, 'duplicate attempts collapse to the newest');
  assert.match(gate, /--arg ok "\$ok_conclusions"/, 'the failure filter uses the declared conclusions');
});
