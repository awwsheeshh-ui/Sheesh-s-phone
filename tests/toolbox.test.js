import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('Toolbox home exposes only the three supported file tools and no crop tool', () => {
  const html = read('../web/index.html');
  for (const tool of ['pdf', 'resize', 'compress']) {
    assert.match(html, new RegExp('data-toolbox-tool="' + tool + '"'));
  }
  assert.equal((html.match(/data-toolbox-tool=/g) || []).length, 3);
  assert.doesNotMatch(html, /Image Cropper|data-toolbox-tool="crop"|tbCropBox/);
  const app = read('../web/js/toolbox.js');
  assert.doesNotMatch(app, /crop|cropped/i);
});

test('Toolbox home is a tool-only screen and selecting a tool opens the file workflow', () => {
  const html = read('../web/index.html');
  const app = read('../web/js/app.js');
  const toolbox = read('../web/js/toolbox.js');
  assert.match(html, /data-open="toolbox"/);
  assert.match(html, /id="toolboxView"/);
  assert.match(html, /id="toolboxHome"/);
  assert.match(html, /id="toolboxWork"/);
  assert.match(html, /id="tbChoose"/);
  assert.match(app, /name === 'toolbox'/);
  assert.match(app, /toolboxView/);
  assert.match(toolbox, /function openTool\(id\)/);
  assert.match(toolbox, /fileInput\.accept = tools\[id\]\.accept/);
});

test('Toolbox saves into its dedicated Downloads folder and returns the exact output path', () => {
  const plugin = read('../android/app/src/main/java/com/awwsheeshh/sheeshsphone/ToolboxPlugin.kt');
  const activity = read('../android/app/src/main/java/com/awwsheeshh/sheeshsphone/MainActivity.kt');
  const app = read('../web/js/toolbox.js');
  assert.match(plugin, /fun compressPdf/);
  assert.match(plugin, /PdfRenderer/);
  assert.match(plugin, /MediaStore\.Downloads/);
  assert.match(plugin, /"Download\/Toolbox"/);
  assert.match(plugin, /\.put\("path", exactPath\)/);
  assert.match(plugin, /fun saveFile/);
  assert.match(activity, /registerPlugin\(ToolboxPlugin::class\.java\)/);
  assert.match(app, /Location: ' \+ location/);
});
