import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = 'vendor-players/next/';
const read = (name) => readFileSync(root + name, 'utf8');

test('Next standalone SDK 36 experiment retains the Android 37 network permission gate', () => {
  const versions = read('gradle/libs.versions.toml');
  assert.match(versions, /android-compileSdk = "36"/);
  assert.match(versions, /android-targetSdk = "36"/);
  assert.match(read('app/src/main/AndroidManifest.xml'), /android\.permission\.ACCESS_LOCAL_NETWORK/);
  const gate = read('feature/network/src/main/java/dev/anilbeesetti/nextplayer/feature/network/LocalNetworkPermission.kt');
  assert.match(gate, /Build\.VERSION\.SDK_INT < 37/);
  assert.match(gate, /rememberPermissionState\("android\.permission\.ACCESS_LOCAL_NETWORK"\)/);
});
