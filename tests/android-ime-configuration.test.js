import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const config = JSON.parse(readFileSync(new URL('../capacitor.config.json', import.meta.url), 'utf8'));

test('host uses WebView input connection, not Capacitor simplified input capture', () => {
  // captureInput creates a BaseInputConnection instead of the WebView's own
  // editor connection, preventing IMEs from supporting full composed text.
  assert.equal(config.android.captureInput, false);
});

test('existing standalone Capacitor apps do not opt in to simplified input capture', () => {
  for (const app of ['music-v2', 'neetmare', 'notes', 'refocus', 'toolbox']) {
    const file = new URL(`../${app}-standalone/src/main/assets/capacitor.config.json`, import.meta.url);
    const standalone = JSON.parse(readFileSync(file, 'utf8'));
    assert.notEqual(standalone.android?.captureInput, true, app);
  }
});
