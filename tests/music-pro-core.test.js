import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const src = fs.readFileSync(new URL('../web/js/music-pro-core.js', import.meta.url), 'utf8');
const ctx = { TextDecoder, TextEncoder, Uint8Array, Math, Date, Object, Array, Number, String, Set, Map, JSON, RegExp, crypto: globalThis.crypto, console };
ctx.globalThis = ctx;
vm.runInNewContext(src, ctx);
const C = ctx.MusicProCore;
const deq = (a, b, m) => assert.equal(JSON.stringify(a), JSON.stringify(b), m);

const bytes = (...parts) => { const out = []; for (const p of parts) { if (typeof p === 'string') for (const ch of p) out.push(ch.charCodeAt(0) & 255); else if (Array.isArray(p)) out.push(...p); else if (p instanceof Uint8Array) out.push(...p); } return Uint8Array.from(out); };
const be32 = n => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const le32 = n => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
const ss = n => [(n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127];
const JPEG = Uint8Array.from([0xFF, 0xD8, 0xFF, 0xE0, ...new Array(64).fill(7), 0xFF, 0xD9]);
const PNG = Uint8Array.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, ...new Array(64).fill(3)]);

/* ── format detection ── */
test('detects every supported container from real header bytes, ignoring a lying extension', () => {
  const cases = [
    ['mp3', bytes([0xFF, 0xFB, 0x90, 0x00], new Array(60).fill(0))],
    ['mp3', bytes('ID3', [3, 0, 0], ss(20), new Array(20).fill(0), [0xFF, 0xFB, 0x90, 0x00], new Array(30).fill(0))],
    ['aac', bytes([0xFF, 0xF1, 0x50, 0x80], new Array(40).fill(0))],
    ['flac', bytes('fLaC', new Array(40).fill(0))],
    ['ogg', bytes('OggS', new Array(24).fill(0), '\x01vorbis', new Array(30).fill(0))],
    ['opus', bytes('OggS', new Array(24).fill(0), 'OpusHead', new Array(30).fill(0))],
    ['wav', bytes('RIFF', le32(100), 'WAVEfmt ', le32(16), [1, 0], new Array(30).fill(0))],
    ['aiff', bytes('FORM', be32(100), 'AIFFCOMM', new Array(30).fill(0))],
    ['m4a', bytes(be32(24), 'ftypM4A ', be32(0), 'isomM4A ', new Array(30).fill(0))],
    ['alac', bytes(be32(24), 'ftypM4A ', be32(0), new Array(8).fill(0), be32(12), 'alac', new Array(30).fill(0))],
    ['wma', bytes([0x30, 0x26, 0xB2, 0x75, 0x8E, 0x66, 0xCF, 0x11, 0xA6, 0xD9, 0, 0xAA, 0, 0x62, 0xCE, 0x6C])],
    ['amr', bytes('#!AMR\n', new Array(30).fill(0))],
    ['midi', bytes('MThd', be32(6), [0, 1, 0, 2, 1, 224])]
  ];
  for (const [want, data] of cases) assert.equal(C.detectFormat(data, { name: 'song.mp3', mime: 'audio/mpeg' }).format, want, want);
});

test('falls back to MIME/extension only when bytes are inconclusive and says so', () => {
  const r = C.detectFormat(bytes(new Array(40).fill(0)), { name: 'x.flac' });
  assert.equal(r.format, 'flac'); assert.equal(r.source, 'hint'); assert.match(r.note, /relying on MIME/);
  assert.equal(C.detectFormat(bytes(new Array(40).fill(0)), { name: 'x.bin' }).format, 'unknown');
});

test('WAV carrying compressed codecs is flagged', () => {
  const r = C.detectFormat(bytes('RIFF', le32(100), 'WAVEfmt ', le32(16), [0x55, 0], new Array(30).fill(0)), {});
  assert.equal(r.format, 'wav'); assert.match(r.note, /MP3/);
});

test('playability is decided by the device decoder, never by extension', () => {
  const none = () => '';
  assert.equal(C.playability('wma', none).status, 'unsupported');
  assert.match(C.playability('midi', none).reason, /synthesizer/);
  assert.equal(C.playability('mp3', t => (t === 'audio/mpeg' ? 'probably' : '')).status, 'supported');
  assert.equal(C.playability('flac', t => 'maybe').status, 'maybe');
  assert.equal(C.playability('unknown', () => 'probably').status, 'unknown');
  assert.match(C.describePlaybackError(3, C.FORMATS.mp3, { status: 'supported' }), /corrupt/);
  assert.match(C.describePlaybackError(4, C.FORMATS.wma, C.playability('wma', none)), /Windows Media/);
});

/* ── embedded tags and artwork ── */
const id3Frame = (id, body) => bytes(id, ss(body.length), [0, 0], body);
test('extracts ID3v2.4 metadata and the front-cover APIC picture', () => {
  const txt = s => bytes([3], new TextEncoder().encode(s));
  const apic = bytes([0], 'image/jpeg\0', [3], 'cover\0', JPEG);
  const frames = bytes(id3Frame('TIT2', txt('Blue Hour')), id3Frame('TPE1', txt('Nova')), id3Frame('TALB', txt('Night Drive')), id3Frame('TDRC', txt('2021-05-01')), id3Frame('APIC', apic));
  const file = bytes('ID3', [4, 0, 0], ss(frames.length), frames, [0xFF, 0xFB, 0x90, 0]);
  const t = C.parseTags(file, 'mp3');
  deq([t.title, t.artist, t.album, t.year], ['Blue Hour', 'Nova', 'Night Drive', '2021']);
  assert.equal(t.picture.mime, 'image/jpeg'); assert.equal(t.picture.data.length, JPEG.length);
  assert.ok(C.tagSpan(file) >= frames.length);
});

test('extracts ID3v2.2 PIC frames', () => {
  const pic = bytes([0], 'PNG', [3], '\0', PNG);
  const f = bytes('PIC', [0, (pic.length >> 8) & 255, pic.length & 255], pic);
  const t = C.parseTags(bytes('ID3', [2, 0, 0], ss(f.length), f), 'mp3');
  assert.equal(t.picture.mime, 'image/png');
});

test('extracts MP4/M4A metadata and covr artwork', () => {
  const atom = (type, ...body) => { const b = bytes(...body); return bytes(be32(8 + b.length), type, b); };
  const dataAtom = (flag, payload) => atom('data', be32(flag), be32(0), payload);
  const ilst = atom('ilst', atom('\xA9nam', dataAtom(1, bytes('Harbor'))), atom('\xA9ART', dataAtom(1, bytes('Lumen'))), atom('\xA9alb', dataAtom(1, bytes('Tides'))), atom('covr', dataAtom(13, JPEG)));
  const moov = atom('moov', atom('udta', atom('meta', be32(0), ilst)));
  const file = bytes(be32(16), 'ftypM4A ', be32(0), moov);
  const t = C.parseTags(file, 'm4a');
  deq([t.title, t.artist, t.album], ['Harbor', 'Lumen', 'Tides']);
  assert.equal(t.picture.data.length, JPEG.length);
});

test('extracts FLAC vorbis comments and PICTURE blocks', () => {
  const vc = (s) => bytes(le32(s.length), s);
  const comments = bytes(le32(3), 'ref', le32(3), vc('TITLE=Glass'), vc('ARTIST=Echo'), vc('ALBUM=Prism'));
  const picBody = bytes(be32(3), be32(10), 'image/jpeg', be32(0), be32(1), be32(1), be32(24), be32(0), be32(JPEG.length), JPEG);
  const block = (type, last, body) => bytes([type | (last ? 128 : 0), (body.length >> 16) & 255, (body.length >> 8) & 255, body.length & 255], body);
  const file = bytes('fLaC', block(4, false, comments), block(6, true, picBody), new Array(8).fill(0));
  const t = C.parseTags(file, 'flac');
  deq([t.title, t.artist, t.album], ['Glass', 'Echo', 'Prism']);
  assert.equal(t.picture.mime, 'image/jpeg');
});

test('malformed or empty tags never throw', () => {
  assert.equal(C.parseTags(bytes('ID3', [4, 0, 0], ss(5), 'junk!'), 'mp3').picture, undefined);
  assert.equal(Object.keys(C.parseTags(new Uint8Array(0), 'mp3')).length, 0);
});

/* ── migration ── */
test('legacy migration merges Music and Music v2 data without duplicates and is idempotent', () => {
  const legacy = { v1Favs: [1, 2, 3], v1Recent: [9, 8], v1Prefs: { shuffle: true, repeat: 'all', speed: 1.25 }, v2Liked: [3, 4], v2Recent: [4, 9], v2Plays: { 4: 7, 1: 2 }, v2PlaylistMeta: { pl_a: { hue: 150 } }, v2Repeat: 'one' };
  const first = C.migrateLegacy(legacy, {});
  deq(first.favs, [3, 4, 1, 2]);
  deq(first.recentSeed, [4, 9, 8]);
  assert.equal(first.legacyPlays[4], 7);
  assert.equal(first.settings.repeat, 'one', 'v2 wins over v1 where both exist');
  assert.equal(first.settings.shuffle, true); assert.equal(first.settings.speed, 1.25);
  assert.equal(first.plMeta.pl_a.hue, 150);
  const second = C.migrateLegacy(legacy, first);
  deq(second.favs, first.favs); deq(second.recentSeed, first.recentSeed);
  assert.equal(second.report.favourites, 0); assert.equal(second.report.recent, 0); assert.equal(second.report.plays, 0);
  const keep = C.migrateLegacy(legacy, { favs: [99], settings: { repeat: 'off' } });
  deq(keep.favs.slice(0, 1), [99]); assert.equal(keep.settings.repeat, 'off', 'existing Music Pro settings are never overwritten');
  deq(C.migrateLegacy({ v2Liked: ['x', -1, 5.5, null] }, {}).favs, []);
});

/* ── history + stats ── */
test('history creates one entry per start; progress updates only that entry', () => {
  const h = []; const e = C.startEntry(h, { id: 5, artist: 'A', album: 'B' }, 1000);
  for (let i = 0; i < 50; i++) C.addListen(e, 1);
  assert.equal(h.length, 1); assert.equal(h[0].sec, 50);
  C.addListen(e, 99999); assert.equal(h[0].sec, 50, 'absurd deltas (seek jumps) are ignored');
  assert.equal(C.totalListening(h), 50);
});

test('stats derive from real plays only; seeded/legacy entries are excluded from time', () => {
  const D = 86400000; const now = new Date(2025, 5, 18, 12).getTime();
  const h = [{ id: 1, t: now - 2 * D, sec: 200, a: 'X', al: 'Alb' }, { id: 1, t: now - D, sec: 3, a: 'X', al: 'Alb' }, { id: 2, t: now - D, sec: 120, a: 'Y', al: '' }, { id: 3, t: 0, sec: 0, seed: true, a: '', al: '' }];
  const counts = C.playCounts(h, { 1: 4 });
  assert.equal(counts.get(1), 5); assert.equal(counts.get(2), 1);
  assert.equal(C.topArtists(h)[0].key, 'X');
  assert.equal(C.topAlbums(h)[0].key, 'X — Alb');
  assert.equal(C.totalListening(h), 323);
  const weeks = C.timeByBucket(h, 'week', now, 4); assert.equal(weeks.length, 4);
  assert.equal(weeks.reduce((s, b) => s + b.sec, 0), 323);
  deq(C.recentTrackIds([{ id: 1, t: 5, sec: 1 }, { id: 2, t: 6, sec: 1 }, { id: 1, t: 7, sec: 1 }], [9, 2], 10), [1, 2, 9]);
  deq(C.discoveredTracks(h, 5), [2, 1]);
  const tracks = [{ id: 1, artist: 'X' }, { id: 4, artist: 'X' }, { id: 5, artist: 'Z' }];
  deq(C.suggest(tracks, h, {}, 5, [1]).map(t => t.id), [4], 'suggestions come only from artists you actually play');
  deq(C.suggest(tracks, [], {}, 5), [], 'no history → no invented suggestions');
});

/* ── queue ── */
test('queue: shuffle keeps the current track and never loses items; unshuffle restores the order', () => {
  const rnd = (() => { let s = 1; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
  const q = C.makeQueue([1, 2, 3, 4, 5, 6], 3, true, rnd);
  assert.equal(q.order[q.cursor], 3); deq([...q.order].sort(), [1, 2, 3, 4, 5, 6]);
  C.queueInsertNext(q, 99); assert.equal(q.order[q.cursor + 1], 99);
  C.queueAppend(q, 100);
  C.setShuffle(q, false);
  assert.equal(q.order[q.cursor], 3); assert.equal(q.order.length, 8);
  deq(q.order.slice(0, 4), [1, 2, 3, 99], 'play-next inserted after the current track in base order too');
  C.setShuffle(q, true, rnd); assert.equal(q.order[0], 3); assert.equal(new Set(q.order).size, 8);
});

test('queue: remove/move keep the cursor on the playing track', () => {
  const q = C.makeQueue([1, 2, 3, 4], 3, false);
  C.queueRemove(q, 0); assert.equal(q.order[q.cursor], 3);
  C.queueMove(q, 2, 0); assert.equal(q.order[q.cursor], 3); deq(q.order, [4, 2, 3]);
  C.queueRemove(q, q.cursor); assert.ok(q.cursor >= 0 && q.cursor < q.order.length);
  C.queueClearUpcoming(q); assert.equal(q.order.length, q.cursor + 1);
  const e = C.makeQueue([1], 1, false); C.queueRemove(e, 0); assert.equal(e.cursor, -1);
});

test('repeat modes: one replays, all wraps, off stops at the end; manual next always wraps', () => {
  const q = C.makeQueue([1, 2, 3], 3, false);
  assert.equal(C.advance(q, 1, 'off', true), -1);
  assert.equal(C.advance(q, 1, 'all', true), 0);
  assert.equal(C.advance(q, 1, 'one', true), 2);
  assert.equal(C.advance(q, 1, 'off', false), 0);
  const s = C.makeQueue([1, 2, 3], 1, false);
  assert.equal(C.advance(s, -1, 'off', false), 2);
  assert.equal(C.advance(C.makeQueue([], 1, false), 1, 'all', true), -1);
});

/* ── playlists ── */
test('playlists: normalise merges duplicate ids; duplicate gets a unique name; sort pins first', () => {
  const list = C.normalizePlaylists([{ id: 'a', name: 'One', trackIds: [1, 2, 2, 'x'] }, { id: 'a', name: 'One', trackIds: [2, 3] }, { id: 'b', name: 'Two', trackIds: [] }, null, { id: 5 }]);
  assert.equal(list.length, 2); deq(list[0].trackIds, [1, 2, 3]);
  const d1 = C.duplicatePlaylist(list[0], list.map(p => p.name), 5), d2 = C.duplicatePlaylist(list[0], [...list.map(p => p.name), d1.name], 6);
  assert.equal(d1.name, 'One (copy)'); assert.equal(d2.name, 'One (copy 2)'); assert.notEqual(d1.id, list[0].id);
  const sorted = C.sortPlaylists([{ id: 'x', name: 'B', trackIds: [], updatedAt: 9 }, { id: 'y', name: 'A', trackIds: [], updatedAt: 1, pinned: true }, { id: 'z', name: 'C', trackIds: [1, 2], updatedAt: 5 }], 'recent');
  deq(sorted.map(p => p.id), ['y', 'x', 'z']);
  assert.equal(C.playlistDuration({ trackIds: [1, 2, 9] }, id => ({ 1: { duration: 60 }, 2: { duration: 30.5 } }[id])), 90.5);
  deq(C.reorder([1, 2, 3, 4], 0, 2), [2, 3, 1, 4]);
});

test('duplicate-track detection groups by title+artist+duration without flagging different songs', () => {
  const g = C.findDuplicates([{ id: 1, title: 'Song (Remastered)', artist: 'A', duration: 200 }, { id: 2, title: 'song', artist: 'a', duration: 201 }, { id: 3, title: 'Song', artist: 'A', duration: 400 }, { id: 4, title: 'Other', artist: 'A', duration: 200 }]);
  assert.equal(g.length, 1); deq(g[0].map(t => t.id), [1, 2]);
});

/* ── artwork ── */
test('artwork matching only accepts results whose artist AND album agree', () => {
  const results = [{ artistName: 'Random Band', collectionName: 'Night Drive', artworkUrl100: 'https://x/100x100bb.jpg' }, { artistName: 'Nova', collectionName: 'Night Drive - Single', artworkUrl100: 'https://img/a/100x100bb.jpg', releaseDate: '2021-01-01T00:00:00Z' }];
  const m = C.bestArtworkMatch(results, { artist: 'Nova', album: 'Night Drive' });
  assert.equal(m.artist, 'Nova'); assert.match(m.url, /600x600bb\.jpg$/); assert.equal(m.year, '2021');
  assert.equal(C.bestArtworkMatch(results, { artist: 'Someone Else', album: 'Night Drive' }), null);
  assert.equal(C.bestArtworkMatch(results, { artist: '', album: 'Night Drive' }), null, 'no artist → no guess');
});

test('crop rectangle is always square and inside the image', () => {
  for (const [w, h] of [[1000, 600], [500, 900], [300, 300]]) for (const z of [1, 2.5, 4]) for (const p of [-1, 0, 1]) {
    const r = C.cropRect(w, h, z, p, -p);
    assert.ok(r.side > 0 && r.sx >= -1e-6 && r.sy >= -1e-6 && r.sx + r.side <= w + 1e-6 && r.sy + r.side <= h + 1e-6, JSON.stringify({ w, h, z, p, r }));
  }
});

test('generated fallback artwork is deterministic per track and differs between tracks', () => {
  const a = C.generatedArt('1', 'Blue Hour', 'Nova'), b = C.generatedArt('1', 'Blue Hour', 'Nova'), c = C.generatedArt('2', 'Zed', 'Q');
  assert.equal(a, b); assert.notEqual(a, c); assert.match(a, /^data:image\/svg\+xml/);
});

test('helpers: titles, folders, times', () => {
  assert.equal(C.titleFromFile('/music/07 - Hello_World.flac'), 'Hello World');
  assert.equal(C.folderOf({ relativePath: 'Music/Rock/' }), 'Music/Rock');
  assert.equal(C.folderOf({ storedLocation: 'music/Rock/a.mp3' }), 'music/Rock');
  assert.equal(C.folderOf({ storedLocation: 'indexeddb://music/4' }), '');
  assert.equal(C.fmtTime(3725), '1:02:05'); assert.equal(C.fmtTime(65), '1:05'); assert.equal(C.fmtLong(5400), '1 hr 30 min');
});
