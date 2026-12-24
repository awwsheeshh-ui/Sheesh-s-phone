import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const exists = path => fs.existsSync(new URL(`../${path}`, import.meta.url));
const jsFiles = fs.readdirSync(new URL('../web/js/', import.meta.url)).filter(f => f.endsWith('.js'));

test('the launcher has exactly one music app, named Music Pro, and keeps the old saved slot', () => {
  const html = read('web/index.html');
  const tiles = [...html.matchAll(/<button[^>]*class="app-icon"[^>]*data-open="(music[A-Za-z0-9]*)"[^>]*>/g)].map(m => m[1]);
  assert.deepEqual(tiles, ['musicPro'], 'only one music tile exists');
  assert.match(html, /data-open="musicPro" data-launcher-id="app:musicV2"/, 'saved home-screen layouts that referenced Music v2 still resolve');
  assert.match(html, /<b>Music Pro<\/b>/);
  assert.doesNotMatch(html, /<b>Music<\/b>|<b>Music v2<\/b>/);
  assert.doesNotMatch(html, /id="musicView"|id="v2_musicView"|id="musicAudio"|v2_musicAudio/, 'both old music views are gone');
  assert.equal((html.match(/id="musicProView"/g) || []).length, 1);
});

test('obsolete Music and Music v2 UI code is removed, and nothing references it', () => {
  for (const f of ['web/js/music.js', 'web/js/music-v2.js', 'web/css/music.css', 'web/css/music-v2.css']) assert.equal(exists(f), false, f + ' is removed');
  const index = read('web/index.html');
  assert.doesNotMatch(index, /\/js\/music\.js|\/js\/music-v2\.js|\/css\/music\.css|\/css\/music-v2\.css/);
  const app = read('web/js/app.js');
  assert.doesNotMatch(app, /ShytphoneMusicV2|musicV2View|getElementById\('musicView'\)/);
  for (const f of ['music-pro-core', 'music-pro-visualizers', 'music-pro', 'music-pro-ui']) assert.ok(index.includes(`/js/${f}.js`), f + ' is loaded');
});

test('old routes (music, musicV2) still resolve to Music Pro so saved shortcuts keep working', () => {
  const app = read('web/js/app.js');
  assert.match(app, /LEGACY_ROUTES = \{ music: 'musicPro', musicV2: 'musicPro', notes: 'notesPro' \}/);
  assert.match(app, /'music-v2':'musicPro'/, 'the Shytstore entry opens Music Pro');
  assert.match(read('web/js/notification-shade.js'), /route:'musicPro'/);
});

test('Music Pro is the single owner of the media session', () => {
  const owners = jsFiles.filter(f => /setActionHandler/.test(read('web/js/' + f)));
  assert.deepEqual(owners, ['music-pro.js'], 'no other module registers media-session handlers');
  const engine = read('web/js/music-pro.js');
  assert.equal((engine.match(/setActionHandler\(/g) || []).length, 1, 'one registration site');
  assert.match(engine, /if \(!ms \|\| sessionBound\) return; sessionBound = true/, 'registered once per page');
  for (const a of ['play', 'pause', 'previoustrack', 'nexttrack', 'seekto', 'seekbackward', 'seekforward']) assert.ok(new RegExp(a + ':').test(engine), a + ' handled');
  assert.doesNotMatch(engine, /requestAudioFocus|audioFocusLost/, 'WebView manages focus without competing native requests');
});

test('every Music Pro storage key is account-scoped and inside the backup registry prefix', () => {
  const engine = read('web/js/music-pro.js');
  assert.match(engine, /const LS = SCOPE \+ 'shytphone\.music\.pro\.'/);
  const backup = read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/backup/BackupModulesBuiltin.kt');
  assert.match(backup, /listOf\("shytphone\.music", "shytphone-music"\)/, 'the registry prefix that covers Music Pro keys is still registered');
  const gateway = read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/backup/AndroidBackupGateway.kt');
  assert.match(gateway, /stripped\.startsWith\(p\)/, 'scoped keys are matched after removing the account scope');
  const ui = read('web/js/music-pro-ui.js') + read('web/js/music-pro-visualizers.js');
  assert.doesNotMatch(ui, /localStorage\.(get|set)Item/, 'the view layer never touches storage directly');
});

test('migration never deletes legacy keys and artwork cache is the only non-backed-up store', () => {
  const engine = read('web/js/music-pro.js');
  assert.doesNotMatch(engine, /localStorage\.removeItem/, 'Music Pro does not delete any stored key');
  assert.match(engine, /original keys are intentionally left in place/);
  assert.match(engine, /indexedDB\.open\(IDB_NAME, 1\)/, 'derived artwork (embedded / provider) is a regenerable cache in IndexedDB');
  assert.match(engine, /covers = ls\.get\('covers'/, 'user-provided covers live in the backed-up key store');
});

test('the four visualizers and the setting to reduce animation exist', () => {
  const viz = read('web/js/music-pro-visualizers.js');
  for (const id of ['cassette', 'wave', 'vinyl', 'classic']) assert.match(viz, new RegExp("id: '" + id + "'"));
  assert.match(viz, /Cassette/); assert.match(viz, /Sound wave/); assert.match(viz, /Vinyl/); assert.match(viz, /Normal/);
  assert.match(read('web/js/music-pro-ui.js'), /Reduced animation/);
  assert.match(read('web/css/music-pro.css'), /prefers-reduced-motion/);
});

test('crossfade and equalizer are real: they act on audio volume / Web Audio filters, not placeholders', () => {
  const engine = read('web/js/music-pro.js');
  assert.match(engine, /function startFade\(from, to, secs\)/); assert.match(engine, /Math\.cos\(p \* Math\.PI \/ 2\)/);
  assert.match(engine, /createBiquadFilter/); assert.match(engine, /createMediaElementSource/);
  assert.match(read('web/js/music-pro-ui.js'), /MP\.audioSupported \?/, 'the equalizer entry only appears when Web Audio is available');
});

test('the playlist endpoint keeps Music Pro playlist fields and stays backward compatible', () => {
  const ep = read('tgcloud/endpoints/music.js');
  for (const f of ['description', 'pinned', 'updatedAt', 'hasCover']) assert.ok(ep.includes(f), f);
  assert.match(ep, /trackIds\.length>500/, 'existing limits are unchanged');
});

test('docs describe Music Pro', () => {
  const doc = read('docs/MUSIC_PRO.md');
  for (const h of ['Architecture', 'Data migration', 'Audio format compatibility', 'Artwork', 'Visualizers', 'Android media session', 'Known limitations']) assert.ok(doc.includes(h), h);
});
