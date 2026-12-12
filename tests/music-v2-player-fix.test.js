import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';

const read = path => readFileSync(path, 'utf8');
const activeDoms = new Set();
afterEach(() => { for (const dom of activeDoms) { dom.window.close(); activeDoms.delete(dom); } });

const TRACK = { id: 37029, albumId: 12, title: 'Burey Din', artist: 'Loka', album: 'Loka', duration: 108, mimeType: 'audio/mpeg', fileName: '𒉭.mp3', fileSize: 1732691 };
const ART = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQ==';

function makeMusic({ tracks = [TRACK], art = ART } = {}) {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', err => errors.push(err));
  const dom = new JSDOM(read('web/index.html'), { url: 'https://shytphone.test/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole });
  const { window } = dom;
  activeDoms.add(dom);
  const close = window.close.bind(window);
  window.close = () => { activeDoms.delete(dom); close(); };

  const calls = { listMusic: [], albumArt: [], chunk: [], pin: [] };
  window.Capacitor = {
    isNativePlatform: () => true,
    Plugins: {
      MusicLibrary: {
        async requestAudioPermission() { return { granted: true }; },
        async listMusic(args) { calls.listMusic.push(args); return { items: tracks, nextOffset: null, permissionRequired: false, storage: { status: 'local_media_store' } }; },
        async albumArt(args) { calls.albumArt.push(args); return { dataUrl: art, key: String(args.trackId) }; },
        async readAudioChunk(args) { calls.chunk.push(args); return { ok: false, error: { message: 'no audio in tests' } }; },
        async shareTrack() { return { shared: true }; }
      }
    }
  };
  window.Telegram = {
    WebApp: {
      initDataUnsafe: { user: { id: 123 } }, ready() {}, expand() {},
      BackButton: { show() {}, hide() {}, onClick() {} }, showAlert() {},
      Serverless: { call(name, input, cb) { cb(null, { ok: true }); } }
    }
  };
  window.confirm = () => true; window.alert = () => {};
  window.HTMLElement.prototype.scrollIntoView = function () {};
  for (const file of ['launcher', 'app', 'music-v2-standalone-adapter', 'music-v2']) window.eval(read(`web/js/${file}.js`));
  return { dom, window, errors, calls };
}

const settle = (ms = 40) => new Promise(resolve => setTimeout(resolve, ms));

test('the native bridge reads JS numbers instead of only Long values', () => {
  const plugin = read('music-v2-standalone/src/main/java/com/awwsheeshh/musicv2/MusicLibraryPlugin.kt');
  // Capacitor's PluginCall.getLong() returns null for an Integer/Double, which is
  // what a JavaScript number arrives as: that is "Missing audio track ID.".
  assert.match(plugin, /private fun PluginCall\.numberArg\(name: String\): Double\?/);
  assert.match(plugin, /private fun PluginCall\.longArg\(name: String, fallback: Long\? = null\): Long\?/);
  assert.ok(!/call\.getLong\(/.test(plugin), 'no call reads a long the Capacitor way any more');
  assert.ok(!/call\.getInt\(/.test(plugin), 'no call reads an int the Capacitor way any more');
  for (const arg of ['trackId', 'offset', 'length', 'limit']) {
    assert.ok(plugin.includes(`Arg("${arg}"`), `${arg} is read through the coercion helper`);
  }
});

test('cover art is read from the device and handed to the player', () => {
  const plugin = read('music-v2-standalone/src/main/java/com/awwsheeshh/musicv2/MusicLibraryPlugin.kt');
  assert.match(plugin, /@PluginMethod\s*\n\s*fun albumArt\(call: PluginCall\)/);
  assert.match(plugin, /MediaStore\.Audio\.Media\.ALBUM_ID/, 'tracks carry their album id');
  assert.match(plugin, /content:\/\/media\/external\/audio\/albumart/, 'album artwork is queried');
  assert.match(plugin, /MediaMetadataRetriever/, 'and embedded artwork is the fallback');
  assert.match(plugin, /data:image\/jpeg;base64,/, 'the art travels as a data URL');
  assert.match(plugin, /private val artCache/, 'covers are cached');

  const adapter = read('web/js/music-v2-standalone-adapter.js');
  assert.match(adapter, /async albumArt\(trackId\)/, 'the adapter exposes it');
  const ui = read('web/js/music-v2.js');
  assert.match(ui, /const artCache = new Map\(\)/, 'the player caches covers');
  assert.match(ui, /function requestArt\(id\)/, 'and asks for them lazily');
  assert.match(ui, /data-art-for="' \+ String\(artId\) \+ '"/, 'covers can carry an art slot');
  assert.match(read('web/css/music-v2.css'), /\.mx-cover \.mx-art\{/, 'the artwork fills the cover');
});

test('a real album cover replaces the first letter in the library', async () => {
  const { window, dom, errors, calls } = makeMusic();
  window.ShytphoneMusicV2.open();
  await settle();

  assert.equal(calls.listMusic.length, 1, 'the library was scanned');
  assert.ok(calls.albumArt.length >= 1, 'cover art was requested for the visible rows');
  assert.equal(calls.albumArt[0].trackId, TRACK.id);
  const img = dom.window.document.querySelector('.mx-art');
  assert.ok(img, 'a cover shows the real artwork');
  assert.equal(img.getAttribute('src'), ART);
  assert.equal(errors.length, 0, errors.map(e => e.message).join('; '));
  dom.window.close();
});

test('the track sheet closes on a tap outside, and back closes it instead of the app', async () => {
  const { window, dom } = makeMusic();
  // Open it the way the launcher does, so the view is on screen for back handling.
  window.ShytphoneOpenApp('musicV2');
  window.ShytphoneMusicV2.open();
  await settle();

  const d = window.document;
  const more = d.querySelector('[data-act="track-menu"]');
  assert.ok(more, 'the three-dot button exists');
  more.click();
  const sheet = d.getElementById('v2_mxSheet');
  assert.equal(sheet.classList.contains('hidden'), false, 'the sheet opened');
  await settle(30);
  assert.ok(sheet.classList.contains('open'), 'and is showing');

  sheet.click();                                     // tap the dimmed area
  await settle(260);
  assert.equal(sheet.classList.contains('open'), false, 'a tap outside closes the sheet');
  assert.equal(sheet.classList.contains('hidden'), true);

  more.click();                                      // reopen, then use system back
  await settle(30);
  assert.ok(sheet.classList.contains('open'), 'the sheet opened again');
  assert.equal(window.SheeshNavigateBack(), true, 'back is handled by the sheet');
  assert.equal(sheet.classList.contains('open'), false, 'back closed the sheet');
  dom.window.close();
});

test('the standalone activity handles the system back button', () => {
  const activity = read('music-v2-standalone/src/main/java/com/awwsheeshh/musicv2/MainActivity.kt');
  assert.match(activity, /onBackPressedDispatcher\.addCallback/);
  assert.match(activity, /SheeshNavigateBack/, 'the web layer gets the first say');
  assert.match(activity, /finish\(\)/, 'and the app only leaves when nothing was handled');
  assert.ok(existsSync('music-v2-standalone/src/main/AndroidManifest.xml'));
});

test('the floating companion is hidden in the standalone player', () => {
  const css = read('web/css/standalone-apps.css');
  assert.match(css, /html\.standalone-app #shy-companion/, 'the Orbie does not float over the player');
  assert.match(css, /html\.standalone-app #shy-companion \*\{display:none!important\}/);
});
