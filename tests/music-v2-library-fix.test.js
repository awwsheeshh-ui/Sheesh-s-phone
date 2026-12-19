import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const exists = path => fs.existsSync(new URL(`../${path}`, import.meta.url));
const plugin = () => read('music-v2-standalone/src/main/java/com/awwsheeshh/musicv2/MusicLibraryPlugin.kt');

/* The report from the phone: MUSIC_LIBRARY_LOAD_FAILED / "Invalid token LIMIT".
   MediaStore pastes the sort string into ORDER BY, so a LIMIT there is a syntax
   error and the whole library came back empty. */
test('the library query never puts LIMIT into the sort order', () => {
  const source = plugin();
  const sortLine = source.split('\n').find(line => line.includes('val sort ='));
  assert.ok(sortLine, 'the library query still sorts the results');
  assert.ok(!/LIMIT/i.test(sortLine), `the sort order must not carry LIMIT: ${sortLine.trim()}`);
  assert.ok(!/OFFSET/i.test(sortLine), `the sort order must not carry OFFSET: ${sortLine.trim()}`);
  assert.match(sortLine, /COLLATE NOCASE ASC/, 'tracks stay in title order');
});

test('paging happens on the cursor, and the next offset comes from the row count', () => {
  const source = plugin();
  assert.match(source, /total = cursor\.count/, 'the query learns how many rows matched');
  assert.match(source, /if \(offset < total\)/, 'an offset past the end returns an empty page');
  assert.match(source, /cursor\.moveToPosition\(offset - 1\)/, 'the page starts at the requested row');
  assert.match(source, /while \(taken < limit && cursor\.moveToNext\(\)\)/, 'and stops after `limit` rows');
  assert.match(
    source,
    /val next: Any = if \(offset \+ items\.length\(\) < total\) offset \+ items\.length\(\) else org\.json\.JSONObject\.NULL/,
    'there is another page only while rows remain'
  );
  // The old shape (a page size smuggled into the SQL) must not come back.
  assert.ok(!/LIMIT \$limit/.test(source), 'no SQL LIMIT interpolation');
  assert.ok(!/OFFSET \$offset/.test(source), 'no SQL OFFSET interpolation');
});

test('a failed library scan is reported, not swallowed', () => {
  const source = plugin();
  assert.match(source, /catch \(error: Exception\) \{\s*\n\s*call\.reject\(error\.message \?: "Could not scan music on this device\."\)/);
  const ui = read('web/js/music-pro.js');
  assert.match(ui, /MUSIC_LIBRARY_LOAD_FAILED/, 'Music Pro still names the failure');
  assert.match(ui, /libError = \{ code: error\.code \|\| 'MUSIC_LIBRARY_LOAD_FAILED', message: error\.message/, 'and surfaces the exact error to the user');
});

test('the standalone build was bumped so Shytstore picks the fix up', () => {
  const version = JSON.parse(read('music-v2-standalone/version.json'));
  assert.ok(/^1\.\d+\.\d+$/.test(version.version) && Number(version.version.split('.')[1]) >= 1);
  assert.ok(version.versionCode >= 6);
  assert.ok(version.changelog.some(line => /bottom of the screen|player layout|navigation/i.test(line)), 'the changelog tells the user what changed');
  // The publish workflow reads this file, so bumping it is the release trigger.
  assert.match(read('.github/workflows/build-music-v2.yml'), /music-v2-standalone\/version\.json/);
  assert.match(read('.github/workflows/build-music-v2.yml'), /reusable-shytstore-publish\.yml/);
  assert.match(read('.github/workflows/build-music-v2.yml'), /apk-expected-label: 'Music Pro'/);
  assert.match(read('music-v2-standalone/src/main/res/values/strings.xml'), /<string name="app_name">Music Pro<\/string>/);
});

test('the new Music logo is the launcher icon and the Shytstore artwork', () => {
  const manifest = read('music-v2-standalone/src/main/AndroidManifest.xml');
  assert.match(manifest, /android:icon="@drawable\/ic_music"/);
  assert.match(manifest, /android:roundIcon="@drawable\/ic_music"/);
  assert.ok(!exists('music-v2-standalone/src/main/res/drawable/ic_music.xml'), 'the old vector icon is gone');
  for (const density of ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']) {
    const path = `music-v2-standalone/src/main/res/drawable-${density}/ic_music.png`;
    assert.ok(exists(path), `${path} is missing`);
    const header = fs.readFileSync(new URL(`../${path}`, import.meta.url));
    assert.equal(header.subarray(1, 4).toString('ascii'), 'PNG', `${path} is a real PNG`);
  }

  const catalog = JSON.parse(read('store/manifest.json'));
  const entry = catalog.apps.find(app => app.id === 'music-v2');
  assert.ok(entry.iconUrl.endsWith('web/assets/logos/music-v2.png'), 'the catalog points at the one logo folder');
  assert.ok(exists('web/assets/logos/music-v2.png'), 'the registered logo exists');
  assert.ok(read('web/js/logos.js').includes("'music-v2': { name: 'Music Pro', file: 'music-v2.png' }"),
    'the logo registry is the single source');
  const svg = read('web/assets/music-v2-logo.svg');
  assert.match(svg, /<svg[^>]+viewBox="0 0 512 512"/);
  assert.match(svg, /data:image\/png;base64,[A-Za-z0-9+/=]{500,}/, 'the original artwork still travels with the SVG');
  assert.ok(exists('web/assets/music-v2-logo.png'), 'and a plain PNG copy of the original exists');
});
