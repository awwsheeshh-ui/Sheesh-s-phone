import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';

const schema = JSON.parse(fs.readFileSync('docs/schemas/nightmare-pack.schema.json', 'utf8'));
const manifest = JSON.parse(fs.readFileSync('store/question-packs/manifest.json', 'utf8'));
const example = JSON.parse(fs.readFileSync('store/question-packs/example-pack.json', 'utf8'));
const publishedStarterPath = 'store/question-packs/neet-biology-starter.json';
const publishedStarter = JSON.parse(fs.readFileSync(publishedStarterPath, 'utf8'));

/* A tiny checker for the keywords this schema uses — enough to catch a pack or a
   manifest that drifts, without pulling a validation dependency into the phone. */
function resolveRef(node) {
  if (!node || !node.$ref) return node;
  const key = node.$ref.replace('#/$defs/', '');
  return schema.$defs[key] || node;
}

function check(value, rawNode, path = '$') {
  const node = resolveRef(rawNode);
  const problems = [];
  if (node.const !== undefined && value !== node.const) problems.push(`${path}: expected ${node.const}`);
  if (node.enum && !node.enum.includes(value)) problems.push(`${path}: ${JSON.stringify(value)} is not one of ${node.enum.join(', ')}`);
  if (node.type === 'object') {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return problems.concat(`${path}: expected an object`);
    const required = node.required || [];
    required.forEach(key => { if (!(key in value)) problems.push(`${path}: missing ${key}`); });
    const props = node.properties || {};
    Object.keys(value).forEach(key => {
      if (props[key]) problems.push(...check(value[key], props[key], `${path}.${key}`));
      else if (node.additionalProperties === false) problems.push(`${path}: unexpected field ${key}`);
    });
  } else if (node.type === 'array') {
    if (!Array.isArray(value)) return problems.concat(`${path}: expected an array`);
    if (node.minItems != null && value.length < node.minItems) problems.push(`${path}: needs at least ${node.minItems} items`);
    if (node.maxItems != null && value.length > node.maxItems) problems.push(`${path}: allows at most ${node.maxItems} items`);
    if (node.items) value.forEach((item, i) => problems.push(...check(item, node.items, `${path}[${i}]`)));
  } else if (node.type === 'string') {
    if (typeof value !== 'string') return problems.concat(`${path}: expected a string`);
    if (node.minLength != null && value.length < node.minLength) problems.push(`${path}: too short`);
    if (node.maxLength != null && value.length > node.maxLength) problems.push(`${path}: too long`);
    if (node.pattern && !new RegExp(node.pattern).test(value)) problems.push(`${path}: does not match ${node.pattern}`);
  } else if (node.type === 'integer') {
    if (!Number.isInteger(value)) return problems.concat(`${path}: expected an integer`);
    if (node.minimum != null && value < node.minimum) problems.push(`${path}: below ${node.minimum}`);
  } else if (node.type === 'number') {
    if (typeof value !== 'number' || !Number.isFinite(value)) return problems.concat(`${path}: expected a number`);
    if (node.minimum != null && value < node.minimum) problems.push(`${path}: below ${node.minimum}`);
  } else if (node.type === 'boolean') {
    if (typeof value !== 'boolean') return problems.concat(`${path}: expected a boolean`);
  }
  return problems;
}

test('the question-pack schema is data-only and versioned', () => {
  assert.equal(schema.properties.schema_version.const, 1);
  assert.ok(schema.properties.questions.items.$ref, 'questions are defined once and reused');
  const typeEnum = schema.$defs.question.properties.type.enum;
  assert.deepEqual(typeEnum.slice().sort(), [
    'assertion_reason', 'match_pairs', 'multi_select', 'numerical',
    'single_select', 'statement_based', 'true_false'
  ]);
  assert.equal(schema.additionalProperties, false, 'no smuggled fields (and never code)');
});

test('the example pack matches the published schema', () => {
  const problems = check(example, schema);
  assert.deepEqual(problems, []);
});

test('the example pack remains a template and the authored NEET starter pack is valid', () => {
  assert.equal(example.pack_id, 'example-pack-template');
  assert.ok(manifest.packs.every(p => p.pack_id !== example.pack_id), 'the template is never in the Shytstore manifest');
  assert.deepEqual(check(publishedStarter, schema), [], 'starter pack matches the published schema');
  assert.equal(publishedStarter.pack_id, 'neet-biology-starter');
  assert.ok(publishedStarter.questions.length >= 5, 'starter pack contains a useful set of questions');
  assert.ok(publishedStarter.questions.every(q => q.source === 'Original NEETMARE practice item.'), 'starter questions are authored, not represented as PYQs');
  assert.equal(new Set(publishedStarter.questions.map(q => q.id)).size, publishedStarter.questions.length, 'question ids are unique');
});

test('the Shytstore starter entry matches the exact pack bytes', () => {
  const entry = manifest.packs.find(pack => pack.pack_id === publishedStarter.pack_id);
  assert.ok(entry, 'the starter pack is discoverable in Shytstore');
  assert.equal(entry.version, publishedStarter.version);
  const digest = crypto.createHash('sha256').update(fs.readFileSync(publishedStarterPath)).digest('hex');
  assert.equal(entry.sha256, digest, 'the published checksum matches the pack bytes');
});

test('the pack manifest is well formed and safe by default', () => {
  assert.equal(manifest.schema_version, 1);
  assert.ok(Array.isArray(manifest.packs));
  manifest.packs.forEach(pack => {
    assert.match(pack.pack_id, /^[a-z0-9][a-z0-9._-]{2,63}$/);
    assert.ok(Number.isInteger(pack.version) && pack.version >= 1);
    assert.match(pack.url, /^https:\/\/raw\.githubusercontent\.com\/awwsheeshh-ui\/Sheesh-s-phone\//);
    assert.match(pack.sha256, /^[a-f0-9]{64}$/, 'every published pack carries its digest');
  });
});

test('a schema-valid pack still cannot smuggle code or unknown fields', () => {
  const bad = JSON.parse(JSON.stringify(example));
  bad.questions[0].onLoad = 'alert(1)';
  assert.ok(check(bad, schema).some(p => /unexpected field onLoad/.test(p)));
  const wrongType = JSON.parse(JSON.stringify(example));
  wrongType.questions[0].type = 'essay';
  assert.ok(check(wrongType, schema).some(p => /not one of/.test(p)));
});
