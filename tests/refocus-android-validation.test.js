import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const read = p => fs.readFileSync(p, 'utf8');
const WORKFLOW = '.github/workflows/build-refocus.yml';
const SCRIPT = '.github/scripts/refocus-android-install-validate.sh';

const workflowBlock = (name) => {
  const lines = read(WORKFLOW).split('\n');
  const start = lines.findIndex(l => l.trim() === `- name: ${name}`);
  assert.notEqual(start, -1, `step "${name}" exists`);
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i += 1) {
    if (/^      - /.test(lines[i])) { end = i; break; }
  }
  return lines.slice(start, end).join('\n');
};

test('the emulator script input stays a single command', () => {
  const block = workflowBlock('Install APK with Android Package Manager (Android 16)');
  const scriptLines = block.split('\n').filter(l => /^\s+script:/.test(l));
  assert.equal(scriptLines.length, 1, 'exactly one script key');
  // reactivecircus/android-emulator-runner runs the input line by line, so a
  // multi-line block here is a syntax error, not a script.
  assert.equal(
    scriptLines[0].trim(),
    'script: bash .github/scripts/refocus-android-install-validate.sh',
    'the step delegates to the checked-in script instead of inlining shell',
  );
  assert.match(block, /emulator-boot-timeout: 1500/, 'boot timeout reflects the 824s software-emulated boot');
  assert.match(block, /-no-metrics/, 'the metrics prompt cannot block startup');
  assert.match(block, /ANDROID_I_WANT_MY_TCG/, 'software CPU translation is explicitly allowed');
});

test('validation runs before anything can be published', () => {
  const text = read(WORKFLOW);
  const install = text.indexOf('Install APK with Android Package Manager (Android 16)');
  const publish = text.indexOf('Publish signed APK and activate Shytstore listing');
  assert.ok(install > 0 && publish > install, 'publish step comes after the on-device test');
  assert.match(workflowBlock('Upload Re-Focus validation diagnostics'), /if: always\(\)/, 'diagnostics are collected even on failure');
});

test('the validation script installs, verifies and launches through the platform', () => {
  const script = read(SCRIPT);
  assert.match(script, /^set -uo pipefail$/m, 'the script fails fast on undefined variables');
  assert.match(script, /adb[^\n]*install -r -t/, 'installs the APK through Android Package Manager');
  assert.match(script, /pm path "\$PKG"/, 'verifies the installed package');
  assert.match(script, /dumpsys package "\$PKG"/, 'reads the installed version metadata');
  assert.match(script, /am start -W -n "\$COMPONENT"/, 'launches the real activity');
  assert.match(script, /Status: ok/, 'records the am launch status');
  assert.match(script, /did not resolve \$COMPONENT/, 'fails when the activity cannot be resolved');
  assert.match(script, /launch_deadline/, 'waits for the app to come up instead of trusting one status line');
  assert.match(script, /pid_after/, 'confirms the process survives the first frame');
  assert.match(script, /mResumedActivity/, 'confirms the activity is actually on screen');
  assert.match(script, /FATAL EXCEPTION/, 'a crash after launch fails the run');
  assert.match(script, /sys\.boot_completed/, 'waits for a booted device instead of racing it');
  assert.match(script, /pm path android/, 'waits until Package Manager answers');
  assert.ok(!/adb shell monkey/.test(script), 'no unreliable monkey launch');
  assert.ok(!/apk (?:unzip|zipinfo)|aapt dump badging/.test(script), 'validation is not archive inspection');
});

test('a failed validation cannot report success', () => {
  const script = read(SCRIPT);
  const failBody = script.slice(script.indexOf('fail() {'), script.indexOf('# ---------------------------------------------------------------- device ready'));
  assert.match(failBody, /exit 1/, 'fail() exits non-zero');
  assert.match(failBody, /collect_diagnostics/, 'fail() captures diagnostics');
  assert.ok(!/exit 0/.test(failBody), 'fail() never returns success');
  // Every check must funnel through fail().
  assert.match(script, /\[\s*"\$installed" = true\s*\] \|\| fail /, 'install result is enforced');
  assert.match(script, /never became the resumed activity/, 'a launch that never surfaces fails the run');
  assert.ok(!/Status: ok' \|\| fail/.test(script), 'a slow first frame is not treated as a launch failure');
});

test('the script is valid bash', () => {
  const out = execFileSync('bash', ['-n', path.resolve(SCRIPT)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  assert.equal(out, '', 'bash -n reports no syntax errors');
});
