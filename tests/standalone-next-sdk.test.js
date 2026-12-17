import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = 'vendor-players/next/';
const read = (name) => readFileSync(root + name, 'utf8');

test('Next standalone SDK 37.2 build retains the original Android 37 network permission gate', () => {
  const versions = read('gradle/libs.versions.toml');
  assert.match(versions, /android-compileSdk = "37"/);
  assert.match(versions, /android-targetSdk = "37"/);
  assert.match(versions, /android-compileSdkMinor = "2"/);
  assert.match(read('app/build.gradle.kts'), /minorApiLevel = libs\.versions\.android\.compileSdkMinor/);
  assert.match(read('app/src/main/AndroidManifest.xml'), /android\.permission\.ACCESS_LOCAL_NETWORK/);
  const gate = read('feature/network/src/main/java/dev/anilbeesetti/nextplayer/feature/network/LocalNetworkPermission.kt');
  assert.match(gate, /Build\.VERSION\.SDK_INT < 37/);
  assert.match(gate, /rememberPermissionState\(Manifest\.permission\.ACCESS_LOCAL_NETWORK\)/);
});
