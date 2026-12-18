import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const catalog = JSON.parse(read('store/manifest.json'));
const appSpecs = [
  { id: 'music-v2', module: 'music-v2-standalone', packageName: 'com.awwsheeshh.musicv2', workflow: '.github/workflows/build-music-v2.yml' },
  { id: 'toolbox', module: 'toolbox-standalone', packageName: 'com.awwsheeshh.toolbox', workflow: '.github/workflows/build-toolbox.yml' },
  { id: 'notes', module: 'notes-standalone', packageName: 'com.awwsheeshh.notes', workflow: '.github/workflows/build-notes.yml' }
];

test('standalone Android apps each have a separate app module and Shytstore record', () => {
  for (const app of appSpecs) {
    const entry = catalog.apps.find(item => item.id === app.id);
    assert.ok(entry, `${app.id} must be in Shytstore`);
    assert.equal(entry.platforms.android.packageName, app.packageName);
    assert.ok(fs.existsSync(new URL(`../${app.module}/build.gradle`, import.meta.url)));
    assert.ok(fs.existsSync(new URL(`../${app.module}/src/main/AndroidManifest.xml`, import.meta.url)));
    assert.match(read(app.workflow), /reusable-android-build\.yml/);
    assert.match(read(app.workflow), /reusable-shytstore-publish\.yml/);
  }
});

test('Music Pro (standalone) requests Android audio permission and scans common device audio formats', () => {
  const manifest = read('music-v2-standalone/src/main/AndroidManifest.xml');
  const plugin = read('music-v2-standalone/src/main/java/com/awwsheeshh/musicv2/MusicLibraryPlugin.kt');
  const ui = read('web/js/music-pro-ui.js');
  const script = read('web/js/music-pro-ui.js');
  assert.match(manifest, /READ_MEDIA_AUDIO/);
  assert.match(manifest, /READ_EXTERNAL_STORAGE/);
  assert.match(plugin, /MediaStore\.VOLUME_EXTERNAL/);
  assert.match(plugin, /MediaStore\.Audio\.Media\.EXTERNAL_CONTENT_URI/);
  assert.match(plugin, /fun requestAudioPermission/);
  assert.match(plugin, /fun readAudioChunk/);
  assert.match(plugin, /fun shareTrack/);
  for (const format of ['mp3', 'm4a', 'aac', 'wav', 'ogg', 'opus', 'flac']) assert.ok(plugin.includes(`"${format}"`), `Missing MIME fallback for ${format}`);
  assert.match(ui, /data-act="request-audio"/);
  assert.match(script, /'share-track'\(el\)/);
});

test('Music Pro standalone JavaScript adapter routes media operations through the native plugin and keeps playlists local', async () => {
  const calls = [];
  const storage = new Map();
  const native = {
    requestAudioPermission: async () => ({ granted: true }),
    listMusic: async args => ({ items: [{ id: 42, title: 'Track' }], nextOffset: null, ...args }),
    readAudioChunk: async args => ({ ok: true, ...args }),
    shareTrack: async args => { calls.push(['share', args]); return { shared: true }; }
  };
  const window = { Capacitor: { Plugins: { MusicLibrary: native } } };
  const context = {
    window,
    document: { querySelector: () => null, getElementById: () => null },
    localStorage: {
      getItem: key => storage.has(key) ? storage.get(key) : null,
      setItem: (key, value) => storage.set(key, String(value))
    }
  };
  vm.runInNewContext(read('web/js/music-v2-standalone-adapter.js'), context);
  const api = window.MusicV2Standalone;
  assert.equal((await api.requestAudioAccess()).granted, true);
  assert.equal((await api.call({ offset: 0 })).items[0].id, 42);
  const saved = await api.call({ action: 'savePlaylists', playlists: [{ id: 'p1', trackIds: [42] }] });
  assert.equal(saved.ok, true);
  assert.equal((await api.call({ action: 'playlists' })).playlists[0].id, 'p1');
  await api.shareTrack(42);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 'share');
  assert.equal(calls[0][1].trackId, 42);
});

test('standalone Notes has an offline local-data initialization path', () => {
  const app = read('web/js/app.js');
  assert.match(app, /__SHEESH_STANDALONE_APP === 'notes'/);
  assert.match(app, /notesCloudReady = false/);
  assert.match(read('notes-standalone/build.gradle'), /com\.awwsheeshh\.notes/);
});
