import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = f => fs.readFileSync(f, 'utf8');

test('home screen edit mode is loaded before the launcher and hooked into it', () => {
  const html = read('web/index.html');
  assert.ok(html.indexOf('/js/launcher-edit.js') > 0 && html.indexOf('/js/launcher-edit.js') < html.indexOf('/js/launcher.js'), 'launcher-edit.js loads first');
  assert.match(html, /\/css\/launcher-edit\.css/);
  const launcher = read('web/js/launcher.js');
  for (const hook of ['ShytphoneLauncherEdit?.init(', 'ShytphoneLauncherEdit?.ready()', 'ShytphoneLauncherEdit?.menu(item)', 'ShytphoneLauncherEdit?.decorateMenu(', 'ShytphoneLauncherEdit.addPage()', 'ShytphoneLauncherEdit?.dropTarget?.()', 'ShytphoneLauncherEdit?.afterMove(']) {
    assert.ok(launcher.includes(hook), 'launcher.js calls ' + hook);
  }
  const app = read('web/js/app.js');
  assert.ok(app.includes('ShytphoneLauncherEdit?.back()'), 'back button leaves edit mode');
  assert.doesNotMatch(app, /pageIdx < 1\)/, 'swiping is not limited to two pages');
});

test('edit mode keeps the launcher storage keys and exposes the documented API', () => {
  const edit = read('web/js/launcher-edit.js');
  assert.match(edit, /shytphone-launcher-folders-v1/);
  assert.match(edit, /shytphone-launcher-sizes-v1/);
  for (const name of ['init', 'ready', 'addPage', 'trim', 'dropTarget', 'dropOn', 'afterMove', 'decorateMenu', 'menu', 'back']) assert.match(edit, new RegExp('\\b' + name + '\\b'));
  // balanced braces in the stylesheet
  const css = read('web/css/launcher-edit.css').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.equal(css.split('{').length, css.split('}').length);
});
