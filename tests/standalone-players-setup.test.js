import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(path, 'utf8');

test('standalone player builds use separate package and version identities', () => {
  const gradle = read('vendor-players/next/app/build.gradle.kts');
  assert.ok(gradle.includes('applicationId = "com.awwsheeshh.nextplayer"'));
  assert.match(gradle, /gradleProperty\("shytstoreVersionCode"\)/);
  assert.match(gradle, /gradleProperty\("shytstoreVersionName"\)/);
  assert.match(read('vendor-players/next/LICENSE'), /GNU GENERAL PUBLIC LICENSE/);
});

test('unbuilt players are not advertised as installable Shytstore apps', () => {
  const store = JSON.parse(read('store/manifest.json'));
  for (const id of ['mpx-player', 'next-player']) {
    const item = store.apps.find((app) => app.id === id);
    assert.ok(!item || !item.platforms.android.available, `${id} must not be advertised before release verification`);
  }
});
