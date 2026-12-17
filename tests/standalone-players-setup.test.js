import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(path, 'utf8');

test('standalone player builds use separate package and version identities', () => {
  for (const [player, id] of [['mpx', 'com.awwsheeshh.mpxplayer'], ['next', 'com.awwsheeshh.nextplayer']]) {
    const gradle = read(`vendor-players/${player}/app/build.gradle.kts`);
    assert.ok(gradle.includes(`applicationId = "${id}"`));
    assert.match(gradle, /gradleProperty\("shytstoreVersionCode"\)/);
    assert.match(gradle, /gradleProperty\("shytstoreVersionName"\)/);
    assert.match(read(`vendor-players/${player}/LICENSE`), /GNU GENERAL PUBLIC LICENSE/);
  }
});

test('MPx cannot offer an incompatible upstream-signed self-update', () => {
  const gradle = read('vendor-players/mpx/app/build.gradle.kts');
  assert.equal((gradle.match(/buildConfigField\("boolean", "SELF_UPDATE_ENABLED", "false"\)/g) || []).length, 2);
  assert.doesNotMatch(gradle, /buildConfigField\("boolean", "SELF_UPDATE_ENABLED", "true"\)/);
  assert.doesNotMatch(gradle, /git", "describe/);
  assert.match(gradle, /include\("arm64-v8a", "armeabi-v7a"\)/);
  assert.match(gradle, /isUniversalApk = true/);
});

test('unbuilt players are not advertised as installable Shytstore apps', () => {
  const store = JSON.parse(read('store/manifest.json'));
  for (const id of ['mpx-player', 'next-player']) {
    const item = store.apps.find((app) => app.id === id);
    assert.ok(!item || !item.platforms.android.available, `${id} must not be advertised before release verification`);
  }
});
