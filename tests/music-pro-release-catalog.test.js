import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';

const read = path => readFileSync(path, 'utf8');

test('Music Pro branding is applied only when its new APK is published', () => {
  const catalog = JSON.parse(read('store/manifest.json'));
  const music = catalog.apps.find(app => app.id === 'music-v2');
  // Music Pro first ships as versionCode 4; later version bumps keep its branding.
  if (music.platforms.android.versionCode < 4) {
    assert.equal(music.name, 'Music v2');
    assert.doesNotMatch(music.description, /Music Pro|cassette|visualizers/i);
  } else {
    assert.equal(music.name, 'Music Pro');
    assert.match(music.description, /Music Pro/);
  }

  const workflow = parse(read('.github/workflows/build-music-v2.yml'));
  const publish = workflow.jobs.publish;
  assert.match(publish.if, /release-built.*true/);
  assert.equal(publish.with['catalog-name'], 'Music Pro');
  assert.match(publish.with['catalog-description'], /Cassette/);
  const source = read('.github/workflows/reusable-shytstore-publish.yml');
  const shared = parse(source);
  assert.equal(shared.on.workflow_call.inputs['catalog-name'].default, '');
  assert.equal(shared.on.workflow_call.inputs['catalog-description'].default, '');
  assert.match(source, /if \$catalogName == "" then \. else \.name=\$catalogName end/);
  assert.match(source, /if \$catalogDescription == "" then \. else \.description=\$catalogDescription end/);
  assert.match(source, /steps\.guard\.outputs\.skip != 'true'/);
});
