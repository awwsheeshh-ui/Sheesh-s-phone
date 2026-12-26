import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const html = read('web/index.html');
const app = read('web/js/app.js');
const main = read('web/js/mx-pro.js');
const player = read('web/js/mx-pro-player.js');
const core = read('web/js/mx-pro-core.js');

test('MX Pro has its own tile, view, stylesheet and scripts in dependency order', () => {
  assert.match(html, /data-open="mxPro"[^>]*data-launcher-id="app:mxPro"/);
  assert.match(html, /<section class="app-view hidden mx-app" id="mxProView"/);
  assert.match(html, /<link rel="stylesheet" href="\/css\/mx-pro\.css">/);
  assert.match(html, /data-module-id="mx-pro"[^>]*data-fallback="\/js\/mx-pro-bundle\.js"/);
  const bundle = read('web/js/mx-pro-bundle.js');
  const c = bundle.indexOf('root.MxProCore = factory()'), p = bundle.indexOf('window.MxProPlayer = P'), m = bundle.indexOf('window.ShytphoneMxPro =');
  assert.ok(c >= 0 && p > c && m > p, 'bundled core, player, then app');
  for (const f of ['web/js/mx-pro-core.js', 'web/js/mx-pro-player.js', 'web/js/mx-pro.js', 'web/css/mx-pro.css', 'web/assets/logos/mx-pro.svg']) assert.ok(fs.existsSync(f), f);
});

test('app.js opens, closes and back-navigates MX Pro like the other apps', () => {
  assert.match(app, /const mxProView = document\.getElementById\('mxProView'\)/);
  assert.match(app, /if \(name === 'mxPro'\) \{ mxProView\?\.classList\.remove\('hidden'\); window\.ShytphoneMxPro\?\.open\(\); \}/);
  assert.match(app, /mxProView && !mxProView\.classList\.contains\('hidden'\) && window\.ShytphoneMxPro\?\.back\?\.\(\)/);
  assert.match(app, /window\.ShytphoneMxPro\?\.close\?\.\(\)/);
  assert.ok((app.match(/mxProView, musicProView/g) || []).length >= 3, 'view lists include MX Pro');
});

test('the logo registry owns the MX Pro artwork', () => {
  const logos = read('web/js/logos.js');
  assert.match(logos, /'mx-pro': \{ name: 'MX Pro', file: 'mx-pro\.svg' \}/);
  assert.match(logos, /mxPro: 'mx-pro'/);
});

test('state is covered by a dedicated Android backup module and its documentation', () => {
  const kt = read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/backup/BackupModulesBuiltin.kt');
  assert.match(kt, /class MxProBackupModule/);
  assert.match(kt, /listKvEntries\(listOf\("shytphone-mxpro"\)\)/);
  assert.match(kt, /registry\.register\(MxProBackupModule\(gateway\)\)/);
  assert.match(kt, /"mxpro",/);
  assert.match(main, /'shytphone-mxpro\.state'/);
  assert.match(main, /uid0 > 0 \? 'shytphone:user:' \+ uid0 \+ ':' : 'shytphone:guest:'/);
  assert.match(read('docs/BACKUP_ARCHITECTURE.md'), /`mxpro`/);
  assert.match(read('android/app/src/test/java/com/awwsheeshh/sheeshsphone/SheeshBackupEngineUnitTest.kt'), /MxProBackupModule/);
});

test('online features are excluded: no network calls, ads, premium, streams or tracking', () => {
  for (const [n, s] of [['core', core], ['player', player], ['main', main]]) {
    assert.equal(/\bfetch\s*\(\s*['"`]https?:|XMLHttpRequest|WebSocket|EventSource|sendBeacon|<iframe|googlesyndication|admob|doubleclick/i.test(s), false, n + ' has no network code');
    assert.equal(/\beval\s*\(|new\s+Function\s*\(|raw\.githubusercontent\.com/.test(s), false, n + ' has no remote/dynamic code');
  }
  const ui = main + player;
  for (const banned of ['Network Stream', 'URL Stream', 'Local Net', 'Cloud Drive', 'Fatafat', 'Status Saver', 'My Downloads', 'File Transfer', 'Upgrade', 'Go Premium', 'Remove Ads']) assert.equal(ui.includes(banned), false, banned);
});

test('every tap target from the reference recording exists', () => {
  for (const label of ['Folders', 'Local History', 'Discover More Features', 'Quick Access', 'File Management', 'My Playlist', 'Music Player', 'Cleaner', 'File Manager', 'Privacy', 'Recycle Bin', 'App Theme', 'View Mode', 'All folders', 'Layout', 'Ascending', 'Descending', 'Fields', 'Advanced', 'Played time', 'Frame rate', 'Continue from where you stopped.', 'START OVER', 'Select decoder', 'HW decoder', 'HW+ decoder', 'SW decoder', 'Screenshot download requested', 'Settings', 'App Language']) {
    assert.ok((main + player).includes(label), 'missing "' + label + '"');
  }
  for (const label of ['Audio Track', 'Subtitle', 'Playing Queue', 'Aspect Ratio', 'Display Settings', 'Bookmark', 'Cut', 'Favourite', 'Add To Playlist', 'Information', 'Share', 'Tutorial', 'More', 'Night Mode', 'Customise Items', 'Shuffle', 'Loop', 'Mute', 'Sleep Timer', 'A-B Repeat', 'Mirror Mode', 'Vertical Flip', 'Equalizer', 'Reverb', 'Bass Boost', 'Stereo mode', 'Synchronization', 'AV sync', 'Use SW audio decoder', 'Subtitles Customization']) {
    assert.ok(player.includes(label) || core.includes(label) || main.includes(label), 'missing "' + label + '"');
  }
  for (const label of ['Alignment', 'Bottom margins', 'Fit subtitles into video size', 'Orientation', 'Full Screen', 'Soft buttons', 'Brightness', 'Elapsed time', 'Battery/clock', 'Corner offset', 'Screen rotation button', 'Show Remaining Time', 'Keep Screen On', 'Touch action', 'Lock mode', 'Gestures', 'Quick Shortcuts', 'Interface auto hide', 'Place progress bar below buttons.']) assert.ok(main.includes(label) || core.includes(label), 'missing "' + label + '"');
});
