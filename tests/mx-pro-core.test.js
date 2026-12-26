import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const src = fs.readFileSync(new URL('../web/js/mx-pro-core.js', import.meta.url), 'utf8');
const ctx = { Math, Date, Object, Array, Number, String, Set, Map, JSON, RegExp, console };
ctx.globalThis = ctx;
vm.runInNewContext(src, ctx);
const M = ctx.MxProCore;
const J = x => JSON.parse(JSON.stringify(x));

test('time, size and date strings match the reference player', () => {
  assert.equal(M.fmtClock(11), '00:11'); assert.equal(M.fmtClock(13), '00:13'); assert.equal(M.fmtClock(3725), '1:02:05'); assert.equal(M.fmtClock(-4), '00:00');
  assert.equal(M.fmtRemain(11, 13), '-00:02'); assert.equal(M.fmtRemain(20, 13), '-00:00');
  assert.equal(M.fmtSize(3877759), '3.9 MB'); assert.equal(M.fmtSize(512), '512 B');
  assert.equal(M.fmtSizeLong(3877759), '3.9 MB (3,877,759 bytes)');
  assert.equal(M.fmtDate(new Date(2026, 0, 21, 21, 58).getTime()), '21 January 2026 at 9:58 pm');
  assert.equal(M.fmtSpeed(1), '1.00x'); assert.equal(M.fmtSpeedShort(2), '2.0x'); assert.equal(M.fmtSpeedShort(0.25), '0.25x');
});

test('folders group by name, count only live files and badge the new ones', () => {
  const now = 10 * 86400000;
  const items = [{ id: 'a', name: 'a.mp4', folder: 'Camera', mtime: now - 1000 }, { id: 'b', name: 'b.mp4', folder: 'Camera', mtime: 0 }, { id: 'c', name: 'c.mp4', folder: 'Movies', mtime: now }, { id: 'd', name: 'd.mp4', folder: 'Gone', deleted: 5 }];
  const g = M.groupFolders(items, { newDays: 7, now });
  assert.deepEqual(J(g.map(f => [f.name, f.count, f.newCount, f.icon])), [['Camera', 2, 1, 'camera'], ['Movies', 1, 1, 'movies']]);
  assert.equal(M.folderIcon('WhatsApp Video'), 'whatsapp'); assert.equal(M.folderIcon('Telegram'), 'plain');
  assert.equal(M.isNew({ mtime: 1 }, 0, 99999999999), false);
});

test('every sort key from the View sheet orders files correctly in both directions', () => {
  const items = [{ id: 'x', name: 'b.mp4', size: 5, duration: 9, w: 100, h: 100, fps: 30, folder: 'F', mtime: 1 }, { id: 'y', name: 'a.mkv', size: 9, duration: 3, w: 200, h: 200, fps: 60, folder: 'A', mtime: 2 }];
  const hist = { x: { last: 50, done: true }, y: { last: 10 } };
  const exp = { title: ['y', 'x'], date: ['x', 'y'], played: ['y', 'x'], status: ['y', 'x'], length: ['y', 'x'], size: ['x', 'y'], resolution: ['x', 'y'], path: ['y', 'x'], framerate: ['x', 'y'], type: ['y', 'x'] };
  assert.deepEqual(J(M.SORT_KEYS), Object.keys(exp));
  for (const k of M.SORT_KEYS) {
    assert.deepEqual(J(M.sortItems(items, k, 'asc', hist).map(i => i.id)), exp[k], k + ' asc');
    assert.deepEqual(J(M.sortItems(items, k, 'desc', hist).map(i => i.id)), exp[k].slice().reverse(), k + ' desc');
  }
  assert.equal(M.search(items, 'A.MKV').length, 1); assert.equal(M.search(items, '').length, 0);
});

test('resume, queue order, loop and shuffle', () => {
  assert.equal(M.resumeAt({ pos: 10 }, 13), 10); assert.equal(M.resumeAt({ pos: 12.5 }, 13), 0); assert.equal(M.resumeAt({ pos: 2 }, 60), 0); assert.equal(M.resumeAt({ pos: 20, done: true }, 60), 0); assert.equal(M.resumeAt(null, 60), 0);
  assert.equal(M.nextIndex(3, 0, {}), 1); assert.equal(M.nextIndex(3, 2, {}), -1); assert.equal(M.nextIndex(3, 2, { loop: 'all' }), 0); assert.equal(M.nextIndex(3, 1, { loop: 'one' }), 1);
  assert.notEqual(M.nextIndex(5, 2, { shuffle: true, rand: () => 0.45 }), 2); assert.equal(M.nextIndex(5, 2, { shuffle: true, rand: () => 0.9 }), 4); assert.equal(M.nextIndex(0, 0, {}), -1); assert.equal(M.prevIndex(3, 0), 0);
});

test('speed range 0.25x-4.0x, slider mapping and aspect box maths', () => {
  assert.equal(M.clampSpeed(9), 4); assert.equal(M.clampSpeed(0.01), 0.25); assert.equal(M.clampSpeed('x'), 1);
  assert.equal(M.speedFromFrac(0), 0.25); assert.equal(M.speedFromFrac(1), 4); assert.equal(M.speedFromFrac(M.fracFromSpeed(1.5)), 1.5);
  assert.deepEqual(J(M.SPEED_TICKS), [0.5, 1, 1.5, 2, 2.5, 3]);
  assert.deepEqual(J(M.videoBox('fit', 720, 960, 400, 800)), { w: 400, h: 533.3333333333334 });
  assert.deepEqual(J(M.videoBox('stretch', 720, 960, 400, 800)), { w: 400, h: 800 });
  const c = M.videoBox('crop', 720, 960, 400, 800); assert.ok(c.h === 800 && c.w >= 400);
  assert.deepEqual(J(M.ASPECTS.map(a => a.label)), ['FIT TO SCREEN', 'STRETCH', 'CROP', '100%']); assert.equal(M.nextAspect('original'), 'fit'); assert.equal(M.nextAspect('original') && M.nextAspect('crop'), 'original');
});

test('equalizer: five bands, presets from the reference, reverb list', () => {
  assert.deepEqual(J(M.EQ_BANDS), [60, 230, 910, 3600, 14000]);
  assert.deepEqual(J(M.EQ_PRESETS.slice(0, 5).map(p => p[0])), ['Dance', 'Flat', 'Folk', 'Heavy Metal', 'Hip Hop']);
  assert.deepEqual(J(M.presetGains('Flat')), [0, 0, 0, 0, 0]); assert.equal(M.matchPreset(M.presetGains('Rock')), 'Rock'); assert.equal(M.matchPreset([1, 2, 3, 4, 5]), '');
  assert.deepEqual(J(M.STEREO.map(s => s.label)), ['Stereo', 'Mono', 'Reverse stereo', 'Auto reverse stereo']); assert.equal(M.REVERBS[0], 'None');
});

test('subtitles: SRT, VTT and ASS parse, tags are cleaned, lookup is exact', () => {
  const srt = M.parseSubtitles('\uFEFF1\r\n00:00:01,000 --> 00:00:02,500\r\nHello <i>there</i><font color="red">!</font>\r\n\r\n2\r\n00:00:03,000 --> 00:00:04,000\r\nBye');
  assert.equal(srt.length, 2); assert.equal(srt[0].t, 'Hello <i>there</i>!'); assert.equal(srt[0].s, 1); assert.equal(srt[0].e, 2.5);
  assert.equal(M.cueAt(srt, 1.2).t, 'Hello <i>there</i>!'); assert.equal(M.cueAt(srt, 2.6), null); assert.equal(M.cueAt(srt, 3.5).t, 'Bye'); assert.equal(M.cueAt(srt, 0.5), null);
  const vtt = M.parseSubtitles('WEBVTT\n\n00:01.000 --> 00:02.000\nHi'); assert.equal(vtt.length, 1); assert.equal(vtt[0].t, 'Hi');
  const ass = M.parseSubtitles('[Script Info]\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,{\\i1}Hey\\Nthere');
  assert.equal(ass.length, 1); assert.equal(ass[0].t, 'Hey\nthere'); assert.equal(M.parseSubtitles('garbage').length, 0);
});

test('settings schema covers every page from the reference and defaults are applied', () => {
  assert.deepEqual(J(M.PAGE_ORDER), ['list', 'player', 'decoder', 'audio', 'subtitle', 'general', 'development']);
  const titles = p => M.SETTINGS_PAGES[p].items.map(i => i.title);
  for (const t of ['Floating button', 'Show local playback history', 'Recognize .nomedia']) assert.ok(titles('list').includes(t), t);
  for (const t of ['Double-tap the back button', 'Quick zoom', 'Resume', 'Smart Previous Button', 'Use custom Picture-in-Picture popup', 'Album art', 'Loading circle animation']) assert.ok(titles('player').includes(t), t);
  for (const t of ['Try HW decoder', 'Correct aspect ratio', 'HW audio track selectable', 'CPU Core Limit', 'Use speedup tricks']) assert.ok(titles('decoder').includes(t), t);
  for (const t of ['Volume boost', 'Pause on headset disconnected', 'Fade on start', 'Audio equalizer']) assert.ok(titles('audio').includes(t), t);
  for (const t of ['Force LTR direction', 'Italic effect', 'Font Folder']) assert.ok(titles('subtitle').includes(t), t);
  for (const t of ['Allow editing', 'Clear history', 'Reset settings', 'Export', 'Import']) assert.ok(titles('general').includes(t), t);
  const d = M.defaultSettings(); assert.equal(d.floatButton, true); assert.equal(d.quickZoom, true); assert.equal(d.doubleBack, false); assert.equal(d.resume, 'ask'); assert.equal(d.sub.size, 21); assert.equal(d.sub.bottom, 23); assert.equal(d.display.autoHide, 2);
  assert.equal(M.GESTURES.length, 14); assert.equal(M.SHORTCUTS.length, 14); assert.equal(d.display.gestures.seek, true); assert.equal(d.display.gestures.zoomPan, false);
});

test('no online features: nothing in the schema or shortcuts mentions streams, ads or premium', () => {
  const all = JSON.stringify(M.SETTINGS_PAGES) + JSON.stringify(M.SHORTCUTS) + JSON.stringify(M.GESTURES);
  assert.equal(/\b(ads?|premium|subscribe|stream|network|cloud|download|http)\b/i.test(all.replace(/Network|network/g, m => m === 'Network' ? '' : m)), false, 'no online wording');
});

test('state normalizer repairs bad data and clamps values', () => {
  const s = M.normalizeState({ settings: { floatButton: 'yes', sub: { size: 'x', bold: false }, display: { autoHide: 5 } }, history: { a: { pos: -5, speed: 99 }, b: 'bad' }, playlists: [{ id: 'p', name: 'x'.repeat(100), ids: ['1', 2] }, { id: 3 }], favourites: ['a', 1], eq: { gains: [99, -99, 0, 0, 0], reverb: 'Nope', bass: 500 }, bookmarks: { a: [3, 'x', -1] }, privacy: { pin: { salt: 's', hash: 'h' }, ids: ['a', 7] } });
  assert.equal(s.settings.floatButton, true); assert.equal(s.settings.sub.size, 21); assert.equal(s.settings.sub.bold, false); assert.equal(s.settings.display.autoHide, 5);
  assert.equal(s.history.a.pos, 0); assert.equal(s.history.a.speed, 4); assert.equal(s.history.b, undefined);
  assert.equal(s.playlists.length, 1); assert.equal(s.playlists[0].name.length, 60); assert.deepEqual(J(s.playlists[0].ids), ['1']);
  assert.deepEqual(J(s.favourites), ['a']); assert.deepEqual(J(s.eq.gains), [12, -12, 0, 0, 0]); assert.equal(s.eq.reverb, 'None'); assert.equal(s.eq.bass, 100);
  assert.deepEqual(J(s.bookmarks.a), [3]);
  assert.equal(s.privacy.pin.hash, 'h'); assert.deepEqual(J(s.privacy.ids), ['a']); assert.equal(M.normalizeState(null).playlists.length, 0);
});

test('A-B repeat cycles set A, set B, then clears; wrap jumps back to A', () => {
  let ab = M.abStep(null, 4); assert.deepEqual(J(ab), { a: 4, b: null });
  ab = M.abStep(ab, 9); assert.deepEqual(J(ab), { a: 4, b: 9 }); assert.equal(M.abWrap(ab, 9.1), 4); assert.equal(M.abWrap(ab, 8), null);
  assert.equal(M.abStep(ab, 12), null); assert.equal(M.abWrap(null, 5), null);
});

test('file helpers: kind, extension, folder from a picked directory', () => {
  assert.equal(M.kindOf('x.mp3', ''), 'audio'); assert.equal(M.kindOf('x.mkv', 'video/x-matroska'), 'video'); assert.equal(M.kindOf('x', 'audio/ogg'), 'audio');
  assert.equal(M.stripExt('2_544.mp4'), '2_544'); assert.equal(M.ext('A.MKV'), 'mkv');
  assert.equal(M.folderOf({ webkitRelativePath: 'Movies/Action/x.mp4' }), 'Action'); assert.equal(M.folderOf({ webkitRelativePath: 'x.mp4' }), 'Imported'); assert.equal(M.folderOf({}), 'Imported');
  assert.notEqual(M.uid('m'), M.uid('m'));
});
