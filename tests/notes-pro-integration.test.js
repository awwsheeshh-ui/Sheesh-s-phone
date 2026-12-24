import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const html = read('web/index.html');
const app = read('web/js/app.js');

test('Notes Pro has its own launcher tile, view, stylesheet and scripts in dependency order', () => {
  assert.match(html, /data-open="notesPro"[^>]*data-launcher-id="app:notesPro"/);
  assert.match(html, /<section class="app-view hidden np-app" id="notesProView"/);
  assert.match(html, /<link rel="stylesheet" href="\/css\/notes-pro\.css">/);
  const core = html.indexOf('/js/notes-pro-core.js'), doodle = html.indexOf('/js/notes-pro-doodle.js'), main = html.indexOf('/js/notes-pro.js"');
  if (core >= 0 || doodle >= 0 || main >= 0) {
    assert.ok(core > 0 && core < doodle && doodle < main, 'core, doodle, then the app');
  } else {
    assert.match(html, /data-module-id="notes-pro"[^>]*data-fallback="\/js\/notes-pro-bundle\.js"/);
    const bundle = read('web/js/notes-pro-bundle.js');
    const c = bundle.indexOf('root.NotesProCore = factory()');
    const d = bundle.indexOf('NotesProDoodle');
    const a = bundle.indexOf('window.ShytphoneNotesPro');
    assert.ok(c >= 0 && d > c && a > d, 'bundled core, doodle, then the app');
  }
  for (const f of ['web/js/notes-pro-core.js', 'web/js/notes-pro-doodle.js', 'web/js/notes-pro.js', 'web/css/notes-pro.css', 'web/assets/logos/notes-pro.svg']) assert.ok(fs.existsSync(f), f);
});

test('classic Notes shortcuts redirect to Notes Pro while legacy markup remains for migration', () => {
  assert.doesNotMatch(html, /data-open="notes"/);
  assert.match(html, /id="notesView"/);
  assert.match(app, /notes: 'notesPro'/);
});

test('app.js opens, closes and back-navigates Notes Pro like the other apps', () => {
  assert.match(app, /const notesProView = document\.getElementById\('notesProView'\)/);
  assert.match(app, /if \(name === 'notesPro'\) \{ notesProView\?\.classList\.remove\('hidden'\); window\.ShytphoneNotesPro\?\.open\(\); if \(notesLoaded\)/);
  assert.match(app, /notesProView && !notesProView\.classList\.contains\('hidden'\) && window\.ShytphoneNotesPro\?\.back\?\.\(\)/);
  assert.match(app, /window\.ShytphoneNotesPro\?\.close\?\.\(\)/);
  assert.equal((app.match(/musicProView, notesProView, appStoreView/g) || []).length >= 3, true, 'hidden/anyOpen view lists include Notes Pro');
});

test('the logo registry owns the Notes Pro artwork', () => {
  const logos = read('web/js/logos.js');
  assert.match(logos, /'notes-pro': \{ name: 'Notes Pro', file: 'notes-pro\.svg' \}/);
  assert.match(logos, /notesPro: 'notes-pro'/);
});

test('storage keys sit under the prefix the Android Notes backup module already exports', () => {
  const js = read('web/js/notes-pro.js');
  const prefixes = [...read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/backup/BackupModulesBuiltin.kt').matchAll(/listOf\(\s*"shytphone-notes"/g)];
  assert.ok(prefixes.length >= 1, 'NotesBackupModule exports the shytphone-notes prefix');
  assert.match(js, /'shytphone-notes-pro\.store'/);
  assert.match(js, /'shytphone-notes-pro\.media\.'/);
  assert.match(js, /SCOPE = uid0 > 0 \? 'shytphone:user:' \+ uid0 \+ ':' : 'shytphone:guest:'/);
});

test('microphone permission is declared for voice notes', () => {
  assert.match(read('android/app/src/main/AndroidManifest.xml'), /android\.permission\.RECORD_AUDIO/);
});

test('no remote code, no eval, no AI services', () => {
  for (const f of ['web/js/notes-pro-core.js', 'web/js/notes-pro-doodle.js', 'web/js/notes-pro.js']) {
    const s = read(f);
    assert.equal(/raw\.githubusercontent\.com|\beval\s*\(|new\s+Function\s*\(/.test(s), false, f);
    assert.equal(/api\.anthropic|openai|generativelanguage/i.test(s), false, f);
  }
});

test('every reference-video tap target exists in the interface', () => {
  const js = read('web/js/notes-pro.js');
  for (const label of ['All notes', 'Favourites', 'Audio summaries', 'Turn on Auto sync for Notes to keep your notes secure.', 'Dismiss', 'Turn on', 'Recently used', 'Format', 'Skins', 'Set reminder', 'Add to Home screen', 'Cloud sync for Notes', 'Manage notifications', 'Slash commands', 'Version number', 'About Notes', 'Privacy', 'Spreadsheet', 'Scan documents', 'Doodle', 'Find', 'System font']) {
    assert.ok(js.includes(label), 'missing "' + label + '"');
  }
  const d = read('web/js/notes-pro-doodle.js');
  for (const label of ['Ballpoint', 'Erase all drawings?', 'Tip sharpness', 'Pressure sensitivity', 'Straight line', 'Stroke<br>eraser', 'Precise<br>eraser', 'Drag to select a rectangular area', 'Trace the region you want to capture', 'Insert', 'Take photo']) {
    assert.ok(d.includes(label), 'missing "' + label + '"');
  }
});
