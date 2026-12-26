import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';

const read = path => readFileSync(path, 'utf8');
const activeDoms = new Set();
afterEach(() => { for (const dom of activeDoms) { dom.window.close(); activeDoms.delete(dom); } });

const TRACK = { id: 37029, albumId: 12, title: 'Burey Din', artist: 'Loka', album: 'Loka', duration: 108, mimeType: 'audio/mpeg', fileName: '𒉭.mp3', fileSize: 1732691 };
const ART = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQ==';

function makeMusic({ tracks = [TRACK], art = ART, preload, playable = false } = {}) {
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
  window.matchMedia = window.matchMedia || (() => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
  const proto = window.HTMLMediaElement.prototype;
  proto.load = function () {};
  proto.canPlayType = () => 'probably';
  proto.play = function () { Object.defineProperty(this, 'paused', { value: false, configurable: true }); this.dispatchEvent(new window.Event('playing')); return Promise.resolve(); };
  proto.pause = function () { Object.defineProperty(this, 'paused', { value: true, configurable: true }); this.dispatchEvent(new window.Event('pause')); };
  window.URL.createObjectURL = () => 'blob:test-' + Math.random(); window.URL.revokeObjectURL = () => {};
  if (playable) {
    const mp3 = new Uint8Array(4096); mp3[0] = 0xFF; mp3[1] = 0xFB; mp3[2] = 0x90;
    window.Capacitor.Plugins.MusicLibrary.readAudioChunk = async args => ({ ok: true, chunkBase64: Buffer.from(mp3).toString('base64'), offset: 0, totalBytes: mp3.length, nextOffset: null });
  }
  if (preload) preload(window);
  for (const file of ['launcher', 'app', 'music-v2-standalone-adapter', 'music-pro-core', 'music-pro-visualizers', 'music-pro', 'music-pro-ui']) window.eval(read(`web/js/${file}.js`));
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
  const ui = read('web/js/music-pro-ui.js');
  assert.match(ui, /IntersectionObserver/, 'covers are hydrated lazily');
  assert.match(ui, /MP\.nativeArt\(t\)/, 'and the native album art is used when nothing better exists');
  assert.match(read('web/css/music-pro.css'), /\.mp-cover\{[^}]*background-size:cover/, 'the artwork fills the cover');
});

test('a real album cover replaces the first letter in the library', async () => {
  const { window, dom, errors, calls } = makeMusic();
  window.ShytphoneMusicPro.open();
  await settle(80);
  window.document.querySelector('#musicProView [data-act="tab"][data-page="library"]').click();
  await settle(80);

  assert.ok(calls.listMusic.length >= 1, 'the library was scanned');
  assert.ok(calls.listMusic[0].limit >= 200, 'large libraries are paged in big chunks');
  assert.ok(calls.albumArt.length >= 1, 'cover art was requested for the visible rows');
  assert.equal(calls.albumArt[0].trackId, TRACK.id);
  const cover = dom.window.document.querySelector('#musicProView .mp-row .mp-cover.has-art');
  assert.ok(cover, 'a cover shows the real artwork');
  assert.ok(cover.style.backgroundImage.includes(ART), 'and it is the artwork of that track');
  assert.equal(errors.length, 0, errors.map(e => e.message).join('; '));
  dom.window.close();
});

test('the track sheet closes on a tap outside, and back closes it instead of the app', async () => {
  const { window, dom } = makeMusic();
  window.ShytphoneOpenApp('musicPro');
  await settle(80);
  const d = window.document;
  d.querySelector('#musicProView [data-act="tab"][data-page="library"]').click();
  await settle(60);
  const more = d.querySelector('[data-act="track-menu"]');
  assert.ok(more, 'the three-dot button exists');
  more.click();
  const host = d.getElementById('mpSheetHost');
  assert.ok(host.classList.contains('open'), 'the sheet opened');
  d.querySelector('.mp-sheet-scrim').click();
  assert.equal(host.classList.contains('open'), false, 'a tap outside closes the sheet');
  more.click();
  assert.ok(host.classList.contains('open'), 'the sheet opened again');
  assert.equal(window.SheeshNavigateBack(), true, 'back is handled by the sheet');
  assert.equal(host.classList.contains('open'), false, 'back closed the sheet');
  dom.window.close();
});

async function startPlaying(ctx) {
  const { window } = ctx; const d = window.document, MP = window.__MusicPro;
  window.ShytphoneOpenApp('musicPro'); await settle(80);
  d.querySelector('#musicProView [data-act="tab"][data-page="library"]').click(); await settle(60);
  d.querySelector('#musicProView .mp-row[data-act="play-track"]').click(); await settle(120);
  return { d, MP };
}

test('all four visualizers switch instantly without touching playback, position or queue', async () => {
  const ctx = makeMusic({ tracks: [TRACK, { ...TRACK, id: 2, title: 'Second', fileName: 's.mp3' }, { ...TRACK, id: 3, title: 'Third', fileName: 't.mp3' }], playable: true });
  const { window, dom, errors } = ctx; const { d, MP } = await startPlaying(ctx);
  assert.equal(MP.cur, TRACK.id, 'the track started: ' + JSON.stringify(MP.lastError));
  assert.ok(MP.playing(), 'audio is playing: ' + JSON.stringify(MP.lastError));
  assert.ok(MP.playing(), 'audio is playing');
  d.querySelector('#musicProView [data-act="tab"][data-page="now"]').click(); await settle(40);
  const stage = d.getElementById('mpStage'); assert.ok(stage, 'Now Playing has a stage');
  const el = MP.curEl(); Object.defineProperty(el, 'currentTime', { value: 42.5, configurable: true, writable: true });
  const queueBefore = JSON.stringify(MP.q.order), cursorBefore = MP.q.cursor, srcBefore = el.getAttribute('src');
  let pauses = 0; const origPause = window.HTMLMediaElement.prototype.pause; window.HTMLMediaElement.prototype.pause = function () { pauses++; return origPause.call(this); };
  const seen = {};
  for (const mode of ['cassette', 'wave', 'vinyl', 'classic']) {
    d.querySelector('.mp-vizpick [data-mode="' + mode + '"]').click(); await settle(10);
    assert.equal(stage.dataset.mode, mode, mode + ' mounted');
    assert.equal(window.__MusicPro.settings.viz, mode, 'the choice is persisted');
    seen[mode] = stage.innerHTML.length;
    assert.equal(MP.curEl().currentTime, 42.5, 'position unchanged after ' + mode);
    assert.equal(MP.curEl().getAttribute('src'), srcBefore, 'same audio source after ' + mode);
    assert.equal(JSON.stringify(MP.q.order), queueBefore); assert.equal(MP.q.cursor, cursorBefore);
    assert.ok(MP.playing(), 'still playing after ' + mode);
  }
  assert.equal(pauses, 0, 'switching never pauses or reloads audio');
  assert.ok(new Set(Object.values(seen)).size === 4, 'each mode renders a distinct stage');
  assert.ok(JSON.parse(window.localStorage.getItem('shytphone:user:123:shytphone.music.pro.settings')).viz === 'classic', 'selected mode survives restart');
  assert.equal(errors.length, 0, errors.map(e => e.message).join('; ')); dom.window.close();
});

test('cassette reels and the vinyl only spin while music plays, and the vinyl shows the playing track', async () => {
  const ctx = makeMusic({ playable: true }); const { window, dom, errors } = ctx; const { d, MP } = await startPlaying(ctx);
  d.querySelector('#musicProView [data-act="tab"][data-page="now"]').click(); await settle(40);
  const pick = m => { d.querySelector('.mp-vizpick [data-mode="' + m + '"]').click(); };
  pick('cassette'); await settle(20);
  const hubs = [...d.querySelectorAll('#mpStage .cs-hub')]; assert.equal(hubs.length, 2, 'two tape reels');
  assert.ok(hubs.every(h => h.classList.contains('mp-spinning')), 'reels spin while playing');
  assert.match(d.getElementById('mpStage').textContent, /Burey Din/, 'cassette label shows the title');
  MP.pause(); await settle(20);
  assert.ok(hubs.every(h => !h.classList.contains('mp-spinning')), 'reels stop when paused');
  MP.resume(); await settle(20);
  assert.ok([...d.querySelectorAll('#mpStage .cs-hub')].every(h => h.classList.contains('mp-spinning')), 'and resume with play');
  pick('vinyl'); await settle(30);
  const disc = d.querySelector('#mpStage .vz-disc'); assert.ok(disc.classList.contains('mp-spinning'), 'vinyl spins');
  assert.match(d.querySelector('#mpStage .vz-label').getAttribute('style'), /url\(/, 'artwork sits in the centre of the record');
  MP.pause(); await settle(20); assert.equal(disc.classList.contains('mp-spinning'), false, 'vinyl is stationary when paused');
  assert.equal(errors.length, 0, errors.map(e => e.message).join('; ')); dom.window.close();
});

test('the sound-wave visualizer says honestly whether it is audio-reactive', async () => {
  const ctx = makeMusic({ playable: true }); const { window, dom } = ctx; const { d, MP } = await startPlaying(ctx);
  d.querySelector('#musicProView [data-act="tab"][data-page="now"]').click(); await settle(30);
  window.__MusicPro.setSetting('reactive', false);
  d.querySelector('.mp-vizpick [data-mode="wave"]').click(); await settle(10);
  assert.ok(d.querySelector('#mpStage canvas'), 'canvas visualizer');
  assert.equal(MP.hasAnalyser(), false, 'no analyser is attached in this environment');
  const viz = read('web/js/music-pro-visualizers.js');
  assert.match(viz, /Live audio spectrum/); assert.match(viz, /Playback-synced animation · not audio-reactive/);
  dom.window.close();
});

test('legacy Music and Music v2 data is migrated once, merged without duplicates, and the old keys are kept', async () => {
  const keys = { 'shytphone.music.favs.v1': [1, 2], 'shytphone.music.recent.v1': [2, 9], 'shytphone.music.v2.liked': [2, 3], 'shytphone.music.v2.recent': [3], 'shytphone.music.v2.plays': { 3: 4 }, 'shytphone.music.v2.repeat': 'all', 'shytphone.music.v2.playlistMeta': { pl_x: { hue: 150 } } };
  const ctx = makeMusic({ preload: w => { for (const [k, v] of Object.entries(keys)) w.localStorage.setItem(k, JSON.stringify(v)); } });
  const { window, dom } = ctx; const ls = window.localStorage; const S = 'shytphone:user:123:';
  const pro = k => JSON.parse(ls.getItem(S + 'shytphone.music.pro.' + k));
  assert.deepEqual(pro('favs').sort(), [1, 2, 3]);
  assert.deepEqual(pro('recentSeed'), [3, 2, 9]);
  assert.equal(pro('legacyPlays')['3'], 4);
  assert.equal(pro('settings').repeat, 'all');
  assert.equal(pro('plMeta').pl_x.hue, 150);
  for (const k of Object.keys(keys)) assert.ok(ls.getItem(S + k) !== null || ls.getItem(k) !== null, k + ' is never deleted');
  assert.ok(pro('migrated.v1').at > 0);
  assert.equal(ls.getItem('shytphone.music.pro.favs'), null, 'nothing is written to the shared, unscoped namespace');
  // Another launch: the marker stops a second migration, so later changes are never overwritten or duplicated.
  const again = makeMusic({ preload: w => { w.localStorage.setItem(S + 'shytphone.music.v2.liked', '[3,4]'); w.localStorage.setItem(S + 'shytphone.music.pro.favs', '[7]'); w.localStorage.setItem(S + 'shytphone.music.pro.migrated.v1', '{"at":1}'); } });
  assert.deepEqual(JSON.parse(again.window.localStorage.getItem(S + 'shytphone.music.pro.favs')), [7], 'migration does not run twice');
  dom.window.close(); again.dom.window.close();
});

test('a second Telegram account never sees the first account’s music state', async () => {
  const a = makeMusic({ preload: w => w.localStorage.setItem('shytphone.music.v2.liked', '[5]') });
  const mine = JSON.parse(a.window.localStorage.getItem('shytphone:user:123:shytphone.music.pro.favs'));
  assert.deepEqual(mine, [5]);
  const b = makeMusic({ preload: w => { w.Telegram.WebApp.initDataUnsafe.user.id = 456; } });
  assert.deepEqual(JSON.parse(b.window.localStorage.getItem('shytphone:user:456:shytphone.music.pro.favs')), [], 'account 456 starts empty');
  assert.equal(b.window.localStorage.getItem('shytphone:user:456:shytphone.music.pro.migrated.v1') !== null, true);
  a.dom.window.close(); b.dom.window.close();
});

test('Music Pro registers exactly one media session and notification controls drive the real player', async () => {
  const handlers = {}, regs = {}; let metadata = null, state = null;
  const ctx = makeMusic({ playable: true, preload: w => {
    w.MediaMetadata = function (o) { Object.assign(this, o); };
    Object.defineProperty(w.navigator, 'mediaSession', { configurable: true, value: { setActionHandler(n, f) { regs[n] = (regs[n] || 0) + 1; handlers[n] = f; }, set metadata(v) { metadata = v; }, get metadata() { return metadata; }, set playbackState(v) { state = v; }, get playbackState() { return state; }, setPositionState() {} } });
  } });
  const { window, dom, errors } = ctx; const { MP } = await startPlaying(ctx);
  for (const a of ['play', 'pause', 'previoustrack', 'nexttrack', 'seekto']) assert.equal(regs[a], 1, a + ' registered once');
  assert.equal(window.__MusicSessionOwner, 'music-pro');
  assert.equal(metadata.title, 'Burey Din'); assert.equal(state, 'playing');
  handlers.pause(); await settle(10); assert.equal(MP.playing(), false, 'the notification pause really pauses'); assert.equal(state, 'paused');
  handlers.play(); await settle(10); assert.equal(MP.playing(), true, 'the notification play resumes the same track'); assert.equal(MP.cur, TRACK.id);
  assert.equal(errors.length, 0, errors.map(e => e.message).join('; ')); dom.window.close();
});

test('unsupported formats fail with a precise reason and never claim to play', async () => {
  const ctx = makeMusic({ playable: true, tracks: [{ ...TRACK, id: 77, title: 'Old Song', fileName: 'old.wma', mimeType: 'audio/x-ms-wma' }] });
  const { window, dom } = ctx;
  window.HTMLMediaElement.prototype.canPlayType = () => '';
  window.Capacitor.Plugins.MusicLibrary.readAudioChunk = async () => ({ ok: true, chunkBase64: Buffer.from([0x30, 0x26, 0xB2, 0x75, 0x8E, 0x66, 0xCF, 0x11, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]).toString('base64'), offset: 0, totalBytes: 20, nextOffset: null });
  const { MP } = await startPlaying(ctx);
  assert.equal(MP.playing(), false);
  assert.equal(MP.lastError.code, 'FORMAT_UNSUPPORTED');
  assert.match(MP.lastError.message, /Windows Media Audio/);
  assert.match(window.document.getElementById('mpToast').textContent, /Old Song/);
  dom.window.close();
});

test('the close button leaves Music Pro and playback continues in the background', async () => {
  const { window, dom } = makeMusic({ playable: true });
  const { d, MP } = await startPlaying({ window });
  assert.ok(MP.playing());
  let closed = 0; window.SheeshCloseApp = () => { closed++; };
  d.getElementById('mpClose').click();
  assert.equal(closed, 1, 'the close button reaches the launcher');
  assert.ok(MP.playing(), 'closing the screen does not stop the music');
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

test('standalone build targets and opens the real Music Pro view', async () => {
  const gradle = read('music-v2-standalone/build.gradle');
  const html = read('web/index.html');
  assert.match(gradle, /getElementById\("musicProView"\)\?\.setAttribute\("data-standalone-target",""\)/);
  assert.match(gradle, /ShytphoneOpenApp\("musicPro"\)/);
  assert.doesNotMatch(gradle, /getElementById\("v2_musicView"\)/);
  assert.match(html, /id="musicProView"/);
  const { window, calls, dom } = makeMusic();
  const view = window.document.getElementById('musicProView');
  view.setAttribute('data-standalone-target', '');
  window.ShytphoneOpenApp('musicPro');
  await settle(80);
  assert.equal(view.classList.contains('hidden'), false);
  assert.ok(view.querySelector('[data-act="tab"]'), 'player UI is rendered');
  assert.ok(calls.listMusic.length, 'the native library is loaded');
  dom.window.close();
});

test('playing and resuming do not request a second native audio focus owner', async () => {
  let requests = 0, subscriptions = 0;
  const ctx = makeMusic({ playable: true, preload: w => {
    w.SheeshPlatform = { requestAudioFocus() { requests++; return Promise.resolve({ granted: true }); } };
    w.Capacitor.Plugins.SheeshMedia = { addListener() { subscriptions++; } };
  } });
  const { MP } = await startPlaying(ctx);
  assert.equal(MP.playing(), true);
  MP.pause();
  MP.resume();
  await settle(20);
  assert.equal(MP.playing(), true);
  assert.equal(requests, 0);
  assert.equal(subscriptions, 0);
  ctx.dom.window.close();
});

test('Music Pro delegates media controls to an external player and regains them safely', async () => {
  const handlers = {}, regs = {}; let metadata = null, state = null;
  const ctx = makeMusic({ playable: true, preload: w => {
    w.MediaMetadata = function (o) { Object.assign(this, o); };
    Object.defineProperty(w.navigator, 'mediaSession', { configurable: true, value: {
      setActionHandler(n, f) { regs[n] = (regs[n] || 0) + 1; handlers[n] = f; },
      set metadata(v) { metadata = v; }, get metadata() { return metadata; },
      set playbackState(v) { state = v; }, get playbackState() { return state; }, setPositionState() {}
    } });
  } });
  const { MP } = await startPlaying(ctx); const actions = [];
  const external = { actions: { play: () => actions.push('play'), pause: () => actions.push('pause'), nexttrack: () => actions.push('next') }, onInterrupted: () => actions.push('interrupted') };
  MP.claimExternalSession(external);
  assert.equal(MP.playing(), false, 'starting the other player pauses Music Pro');
  MP.updateExternalSession(external, { title: 'Video' }, 'playing');
  assert.equal(metadata.title, 'Video'); assert.equal(state, 'playing');
  handlers.pause(); handlers.nexttrack(); assert.deepEqual(actions, ['pause', 'next']);
  MP.resume(); await settle(10);
  assert.deepEqual(actions, ['pause', 'next', 'interrupted']);
  assert.equal(metadata.title, 'Burey Din'); assert.equal(state, 'playing');
  handlers.pause(); assert.equal(MP.playing(), false, 'controls return to Music Pro');
  assert.equal(regs.pause, 1, 'handlers are not replaced');
  ctx.dom.window.close();
});
