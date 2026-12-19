import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';

const read = path => readFileSync(path, 'utf8');
const doms = new Set();
afterEach(() => { for (const d of doms) { d.window.close(); doms.delete(d); } });
const settle = (ms = 40) => new Promise(r => setTimeout(r, ms));
const mk = id => ({ id, albumId: id % 3, title: 'Song ' + id, artist: 'Artist ' + (id % 2), album: 'Album ' + (id % 3), duration: 100 + id, mimeType: 'audio/mpeg', fileName: id + '.mp3', fileSize: 1000000 });

function boot({ deleteMode = 'ok' } = {}) {
  const errors = [], vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push(e));
  const dom = new JSDOM(read('web/index.html'), { url: 'https://shytphone.test/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  const { window } = dom; doms.add(dom);
  let tracks = [1, 2, 3, 4, 5].map(mk); const delCalls = [];
  window.Capacitor = { isNativePlatform: () => true, Plugins: { MusicLibrary: {
    async requestAudioPermission() { return { granted: true }; },
    async listMusic() { return { items: tracks, nextOffset: null, permissionRequired: false }; },
    async albumArt() { return { dataUrl: '', key: 'x' }; },
    async readAudioChunk() { return { ok: false, error: { message: 'none' } }; },
    async deleteTracks({ ids }) { delCalls.push(ids); if (deleteMode === 'cancel') return { deleted: [], failed: ids, cancelled: true }; const d = deleteMode === 'partial' ? ids.slice(0, 1) : ids; tracks = tracks.filter(t => !d.includes(t.id)); return { deleted: d, failed: ids.filter(i => !d.includes(i)), cancelled: false }; }
  } } };
  window.Telegram = { WebApp: { initDataUnsafe: { user: { id: 7, first_name: 'Sheesh' } }, ready() {}, expand() {}, BackButton: { show() {}, hide() {}, onClick() {} }, showAlert() {}, Serverless: { call(n, i, cb) { cb(null, { ok: true }); } } } };
  window.confirm = () => true; window.alert = () => {};
  window.HTMLElement.prototype.scrollIntoView = function () {};
  window.matchMedia = window.matchMedia || (() => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
  const proto = window.HTMLMediaElement.prototype; proto.load = function () {}; proto.canPlayType = () => 'probably'; proto.play = function () { return Promise.resolve(); }; proto.pause = function () {};
  window.URL.createObjectURL = () => 'blob:t'; window.URL.revokeObjectURL = () => {};
  for (const f of ['launcher', 'app', 'music-v2-standalone-adapter', 'music-pro-core', 'music-pro-visualizers', 'music-pro', 'music-pro-ui']) window.eval(read(`web/js/${f}.js`));
  return { window, errors, delCalls };
}

test('layout: header, scroll body and dock are flex siblings, so the bottom bars can never float', async () => {
  const { window } = boot(); const d = window.document;
  const shell = d.querySelector('.mp-shell');
  assert.deepEqual([...shell.children].slice(0, 3).map(e => e.className.split(' ')[0]), ['mp-top', 'mp-selhead', 'mp-body']);
  const dock = d.getElementById('mpDock');
  assert.equal(dock.parentElement, shell, 'dock is a direct child of the shell');
  assert.ok(dock.querySelector('.mp-nav') && dock.querySelector('#mpMini'), 'mini player + nav live in the dock');
  const css = read('web/css/music-pro.css');
  assert.match(css, /\.mp-dock\{flex:none;position:relative/);
  assert.doesNotMatch(css, /\.mp-nav\{position:absolute/);
  assert.doesNotMatch(css, /\.mp-mini\{position:absolute/);
  assert.match(css, /html\.standalone-app \.device>#musicProView\.mp-app\{position:fixed!important;inset:0!important/);
  assert.match(css, /safe-area-inset-bottom/);
});

test('home: the greeting is gone and sections only render with content', async () => {
  const { window, errors } = boot(); const d = window.document;
  window.ShytphoneMusicPro.open(); await settle(150);
  const html = d.getElementById('mpMain').textContent;
  assert.doesNotMatch(html, /what are we playing|Good (morning|afternoon|evening)/i);
  assert.match(html, /Recently added/); assert.doesNotMatch(html, /Favorite tracks|Your playlists/, 'empty sections stay hidden');
  assert.equal(errors.length, 0, String(errors[0]));
});

test('track menu is a grouped action sheet with a danger zone, delete and remove', async () => {
  const { window } = boot(); const d = window.document; window.ShytphoneMusicPro.open(); await settle(150);
  d.querySelector('.mp-nav [data-page="library"]').click(); await settle(60);
  d.querySelector('[data-act="track-menu"]').click();
  const sheet = d.getElementById('mpSheet');
  assert.ok(sheet.querySelector('.mp-as-head .mp-cover'), 'contextual header with artwork');
  assert.equal(sheet.querySelectorAll('.mp-as-quick .mp-as-q').length, 4, 'four quick actions');
  for (const a of ['goto-album', 'goto-artist', 'edit-track', 'cover-track', 'refresh-track-art', 'track-info', 'start-select', 'lib-remove', 'lib-delete']) assert.ok(sheet.querySelector(`[data-act="${a}"]`), a);
  assert.ok(sheet.querySelector('.mp-as-list.danger [data-act="lib-delete"]'), 'delete lives in the danger zone');
  sheet.querySelector('[data-act="lib-delete"]').click();
  assert.ok(d.getElementById('mpDlgHost').classList.contains('open'), 'confirmation dialog opens');
  assert.match(d.getElementById('mpDlg').textContent, /permanently delete/);
  d.querySelector('.mp-dlg-btns [data-act="dlg-cancel"]').click();
  assert.ok(!d.getElementById('mpDlgHost').classList.contains('open'));
});

test('remove from library keeps the file; playlists, favourites and queue are updated', async () => {
  const { window, delCalls } = boot(); const MP = window.__MusicPro;
  window.ShytphoneMusicPro.open(); await settle(150);
  await MP.createPlaylist('Mix', [1, 2, 3]); MP.toggleFav(2); MP.playContext([1, 2, 3], 1, 'Test');
  const r = await MP.removeFromLibrary([2]);
  assert.deepEqual([...r.removed], [2]); assert.equal(delCalls.length, 0, 'no file deleted');
  assert.equal(MP.byId(2), undefined); assert.ok(!MP.favs.has(2));
  assert.deepEqual([...MP.plById(MP.playlists[0].id).trackIds], [1, 3]); assert.ok(!MP.q.order.includes(2));
  assert.equal(MP.removedCount(), 1);
  assert.equal(await MP.restoreRemoved(), 1); await settle(50); assert.ok(MP.byId(2), 'restored');
});

test('delete files: confirmed batch, partial failure and cancel are reported accurately', async () => {
  for (const [mode, deleted, failed, cancelled] of [['ok', 2, 0, false], ['partial', 1, 1, false], ['cancel', 0, 2, true]]) {
    const { window, delCalls } = boot({ deleteMode: mode }); const MP = window.__MusicPro;
    window.ShytphoneMusicPro.open(); await settle(150); MP.playContext([1, 2, 3], 1, 'Test');
    const res = await MP.deleteFiles([1, 2]); await settle(20);
    assert.equal(delCalls.length, 1); assert.equal(res.deleted.length, deleted, mode); assert.equal(res.failed.length, failed, mode); assert.equal(res.cancelled, cancelled);
    for (const id of res.deleted) assert.equal(MP.byId(id), undefined);
    for (const id of res.failed) assert.ok(MP.byId(id), 'failed deletes stay in the library');
  }
});

test('deleting the playing track moves on instead of leaving a broken queue', async () => {
  const { window } = boot(); const MP = window.__MusicPro; window.ShytphoneMusicPro.open(); await settle(150);
  MP.playContext([1, 2, 3], 1, 'Test'); await settle(30);
  await MP.deleteFiles([1]); await settle(30);
  assert.ok(!MP.q.order.includes(1)); assert.notEqual(Number(MP.cur), 1);
});

test('multi-select exposes the six required bulk actions and select / deselect all', async () => {
  const { window } = boot(); const d = window.document; window.ShytphoneMusicPro.open(); await settle(150);
  d.querySelector('.mp-nav [data-page="library"]').click(); await settle(60);
  d.querySelector('[data-act="start-select"]').click(); await settle(40);
  assert.ok(d.getElementById('musicProView').classList.contains('is-selecting'));
  for (const a of ['sel-play', 'sel-enqueue', 'sel-add', 'sel-fav', 'sel-remove', 'sel-delete']) assert.ok(d.querySelector(`#mpSelBar [data-act="${a}"]`), a);
  d.getElementById('mpSelAll').click(); await settle(30);
  assert.match(d.getElementById('mpSelCount').textContent, /5 songs selected/);
  d.getElementById('mpSelNone').click(); await settle(30);
  assert.match(d.getElementById('mpSelCount').textContent, /Select songs/);
});

test('native delete is scoped-storage aware and the release is versioned as a Music Pro update', () => {
  const k = read('music-v2-standalone/src/main/java/com/awwsheeshh/musicv2/MusicLibraryPlugin.kt');
  assert.match(k, /MediaStore\.createDeleteRequest/); assert.match(k, /RecoverableSecurityException/); assert.match(k, /fun deleteTracks\(call: PluginCall\)/); assert.match(k, /trackExists/);
  assert.match(read('music-v2-standalone/src/main/java/com/awwsheeshh/musicv2/MainActivity.kt'), /onActivityResult/);
  assert.match(read('web/js/music-v2-standalone-adapter.js'), /async deleteTracks\(ids\)/);
  const v = JSON.parse(read('music-v2-standalone/version.json'));
  assert.ok(/^1\.\d+\.\d+$/.test(v.version) && Number(v.version.split('.')[1]) >= 1); assert.ok(v.versionCode >= 6); assert.ok(v.changelog.length >= 3);
  assert.ok(v.changelog.every(l => !/refactor|css|dvh|MediaStore|API/i.test(l)), 'user-facing wording');
});

test('Android deletion requests legacy write separately and treats failed verification as unknown', () => {
  const source = read('music-v2-standalone/src/main/java/com/awwsheeshh/musicv2/MusicLibraryPlugin.kt');
  assert.match(source, /Permission\(alias = "legacyAudio", strings = \[Manifest\.permission\.READ_EXTERNAL_STORAGE\]\)/);
  assert.match(source, /Permission\(alias = "legacyWrite", strings = \[Manifest\.permission\.WRITE_EXTERNAL_STORAGE\]\)/);
  assert.match(source, /Build\.VERSION\.SDK_INT <= Build\.VERSION_CODES\.P[\s\S]*requestPermissionForAlias\("legacyWrite"/);
  assert.match(source, /fun legacyWritePermissionCallback\(call: PluginCall\)/);
  assert.match(source, /fun trackExists\(uri: Uri\): Boolean\?/);
  assert.match(source, /catch \(_: Exception\) \{ null \}/);
  assert.match(source, /trackExists\(trackUri\(id\)\) == false\) job\.deleted\.add\(id\) else job\.failed\.add\(id\)/);
});
