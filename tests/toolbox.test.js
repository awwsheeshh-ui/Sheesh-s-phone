import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('Toolbox exposes only the four requested document and image tools', () => {
  const html = read('../web/index.html');
  for (const tool of ['pdf', 'resize', 'compress', 'crop']) {
    assert.match(html, new RegExp('data-toolbox-tool="' + tool + '"'));
  }
  assert.equal((html.match(/data-toolbox-tool=/g) || []).length, 4);
});

test('Toolbox is reachable from the launcher and included in app navigation', () => {
  const html = read('../web/index.html');
  const app = read('../web/js/app.js');
  assert.match(html, /data-open="toolbox"/);
  assert.match(html, /id="toolboxView"/);
  assert.match(app, /name === 'toolbox'/);
  assert.match(app, /toolboxView/);
});

test('Toolbox uses native offline PDF compression and native Downloads export', () => {
  const plugin = read('../android/app/src/main/java/com/awwsheeshh/sheeshsphone/ToolboxPlugin.kt');
  const activity = read('../android/app/src/main/java/com/awwsheeshh/sheeshsphone/MainActivity.kt');
  assert.match(plugin, /fun compressPdf/);
  assert.match(plugin, /PdfRenderer/);
  assert.match(plugin, /MediaStore\.Downloads/);
  assert.match(plugin, /fun saveFile/);
  assert.match(activity, /registerPlugin\(ToolboxPlugin::class\.java\)/);
});
