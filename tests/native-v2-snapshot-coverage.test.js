import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// A source-level guard for the current platform bridge's snapshot entry points.
// It does NOT discover arbitrary dynamic Kotlin/JS stores or prove archive
// completeness; real restore tests and broader store discovery are still needed.
const bridge = readFileSync('web/js/platform-bridge.js', 'utf8');
const builtin = readFileSync('android/app/src/main/java/com/awwsheeshh/sheeshsphone/backup/BackupModulesBuiltin.kt', 'utf8');
const griply = readFileSync('android/app/src/main/java/com/awwsheeshh/sheeshsphone/backup/GriplyBackupModule.kt', 'utf8');

function discoveredBridgeSnapshots() {
  const names = new Set();
  for (const match of bridge.matchAll(/\b(?:load|save)FeatureSnapshot\(\s*(['"])([^'"]+)\1/g)) names.add(match[2]);

  // The bridge also passes `endpoint` for grouped legacy Lyf and Journal cases.
  // Extract names from each guarded block instead of checking the registry's own
  // list against itself. If that source shape changes, require manual review.
  const blocks = [...bridge.matchAll(/if\s*\(((?:endpoint\s*===\s*'[^']+'(?:\s*\|\|\s*)?)+)\)\s*\{([\s\S]*?)(?=\n    \})/g)];
  let groups = 0;
  for (const [, condition, body] of blocks) {
    if (!/\b(?:load|save)FeatureSnapshot\(\s*endpoint\b/.test(body)) continue;
    groups++;
    for (const m of condition.matchAll(/endpoint\s*===\s*'([^']+)'/g)) names.add(m[1]);
  }
  assert.equal(groups, 2, 'Dynamic snapshot routing changed; audit how snapshot feature names are derived.');
  return names;
}

function mappings() {
  const mapBody = builtin.match(/val COVERED_SNAPSHOT_FEATURES:\s*Map<String, String>\s*=\s*mapOf\(([\s\S]*?)\n\s*\)/);
  assert.ok(mapBody, 'Snapshot coverage map was not found');
  return new Map([...mapBody[1].matchAll(/"([^"]+)"\s+to\s+"([^"]+)"/g)].map(m => [m[1], m[2]]));
}

function registeredModules() {
  const classBodies = new Map();
  for (const code of [builtin, griply]) {
    const classes = [...code.matchAll(/\bclass\s+(\w+)\b/g)];
    classes.forEach((match, i) => {
      const body = code.slice(match.index, classes[i + 1]?.index ?? code.length);
      const id = body.match(/override\s+val\s+moduleId\s*=\s*"([^"]+)"/);
      if (id && match[1].endsWith('BackupModule')) classBodies.set(match[1], id[1]);
    });
  }
  const registrations = [...builtin.matchAll(/registry\.register\((\w+BackupModule)\(gateway\)\)/g)];
  assert.ok(registrations.length, 'Builtin registrations were not found');
  return new Set(registrations.map(([, name]) => {
    assert.ok(classBodies.has(name), `Could not resolve registered module ${name}`);
    return classBodies.get(name);
  }));
}

function uncovered(names, covered, registered) {
  return [...names].filter(name => !covered.has(name) || !registered.has(covered.get(name))).sort();
}

test('bridge snapshot features map to actually registered builtin backup modules', () => {
  const names = discoveredBridgeSnapshots();
  assert.ok(names.size >= 11, 'Fewer snapshot routes found than the audited baseline; recheck discovery.');
  assert.deepEqual(uncovered(names, mappings(), registeredModules()), [], 'Uncovered bridge snapshot features');
});

test('coverage guard detects unmapped snapshots and mappings to unregistered modules', () => {
  const names = new Set(['covered', 'unmapped', 'bad_module']);
  const covered = new Map([['covered', 'notes'], ['bad_module', 'missing_module']]);
  assert.deepEqual(uncovered(names, covered, new Set(['notes'])), ['bad_module', 'unmapped']);
});
