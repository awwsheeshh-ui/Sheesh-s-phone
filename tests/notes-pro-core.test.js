import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const src = fs.readFileSync(new URL('../web/js/notes-pro-core.js', import.meta.url), 'utf8');
const ctx = { TextEncoder, Uint8Array, Math, Date, Object, Array, Number, String, Set, Map, JSON, RegExp, console };
ctx.globalThis = ctx;
vm.runInNewContext(src, ctx);
const C = ctx.NotesProCore;
const J = x => JSON.parse(JSON.stringify(x));

test('slash menu: full list in the reference order, recents only while nothing is typed', () => {
  const all = C.slashMenu('', []).all.map(c => c.label);
  assert.deepEqual(J(all.slice(0, 8)), ['Title', 'Subtitle', 'Heading', 'Body', 'Note', 'Bulleted list', 'Numbered list', 'To-dos']);
  assert.ok(all.includes('Increase indent') && all.includes('Decrease indent') && all.includes('Align text left'));
  assert.deepEqual(J(C.slashMenu('', ['note', 'h1', 'bogus']).recent.map(c => c.label)), ['Note', 'Title']);
  assert.equal(C.slashMenu('bul', ['note']).recent.length, 0);
  assert.deepEqual(J(C.filterCommands('bul').map(c => c.id)), ['ul']);
  assert.ok(C.filterCommands('task').some(c => c.id === 'todo'));
  assert.deepEqual(J(C.pushRecent(['note', 'h1', 'p'], 'h1')), ['h1', 'note', 'p']);
});

test('titles, previews and the character counter follow the reference list rows', () => {
  const n = C.makeNote({ blocks: [{ t: 'h1', html: 'Heading' }, { t: 'p', html: 'Hi' }] });
  assert.equal(C.noteTitle(n), 'Heading');
  assert.equal(C.notePreview(n), 'Hi');
  assert.equal(C.charCount(n), 9);
  assert.equal(C.noteTitle(C.makeNote({ blocks: [{ t: 'h1' }, { t: 'img', mid: 'x' }] })), 'Image');
  assert.equal(C.isBlank(C.makeNote()), true);
  assert.equal(C.isBlank(n), false);
});

test('date stamps: editor meta line and list "Just now / n minute(s) ago / dd/mm/yyyy"', () => {
  assert.equal(C.metaStamp(new Date(2026, 11, 18, 19, 39).getTime()), '18/12/2026, 7:39 pm');
  assert.equal(C.metaStamp(new Date(2026, 0, 5, 0, 5).getTime()), '05/01/2026, 12:05 am');
  const now = Date.now();
  assert.equal(C.listDate(now - 5000, now), 'Just now');
  assert.equal(C.listDate(now - 8 * 60000, now), '8 minute(s) ago');
  assert.equal(C.listDate(new Date(2026, 3, 10, 17, 12).getTime(), now), '10/04/2026');
});

test('numbering restarts after an interruption and counts nested levels separately', () => {
  assert.deepEqual(J(C.numbering([{ t: 'ol' }, { t: 'ol' }, { t: 'p' }, { t: 'ol' }])), [1, 2, 0, 1]);
  assert.deepEqual(J(C.numbering([{ t: 'ol' }, { t: 'ol', indent: 1 }, { t: 'ol', indent: 1 }, { t: 'ol' }])), [1, 1, 2, 2]);
});

test('the inline sanitizer keeps formatting and drops everything else', () => {
  const out = C.sanitizeInline('<b>x</b><script>alert(1)</script><img src=x onerror=1><span style="color:#fff;background:url(javascript:1);font-size:20px" onclick="x()">y</span><font color="red">z</font><span class="np-wavy">w</span><i>open');
  assert.ok(!/script|img|onerror|onclick|url\(/i.test(out));
  assert.match(out, /<b>x<\/b>/); assert.match(out, /color:#fff;font-size:20px/); assert.match(out, /class="np-wavy"/); assert.match(out, /<i>open<\/i>$/);
  assert.equal(C.sanitizeInline('a < b > c'), 'a &lt; b &gt; c');
});

test('the store normalizer repairs bad data and keeps what is valid', () => {
  const good = C.makeNote({ blocks: [{ t: 'h1', html: 'Keep' }] });
  const s = C.normalizeStore({ notes: [good, good, { id: 5 }, null, { id: 'z', blocks: [{ t: 'nope', html: '<b>q</b>' }], notebook: 'gone', skin: { color: 'neon', lines: 'x' } }], notebooks: [{ id: 'b1', name: 'Work' }, { id: 'default', name: 'x' }], settings: { view: 'weird', recents: ['note', 'nope'] } });
  assert.equal(s.notes.length, 2);
  assert.equal(s.notes[1].blocks[0].t, 'p');
  assert.equal(s.notes[1].notebook, 'default');
  assert.deepEqual(J(s.notes[1].skin), { color: 'black', lines: '' });
  assert.deepEqual(J(s.notebooks.map(n => n.id)), ['default', 'b1']);
  assert.equal(s.settings.view, 'list');
  assert.deepEqual(J(s.settings.recents), ['note']);
  assert.equal(C.normalizeStore(null).notes.length, 0);
});

test('pinned notes get their own section; a dragged order wins over the sort', () => {
  const mk = (id, upd, o) => C.makeNote({ id, updated: upd, ord: o || 0, blocks: [{ t: 'h1', html: id }] });
  const a = mk('a', 3), b = mk('b', 2), c = mk('c', 1); b.pinned = true;
  const g = C.groupNotes([a, b, c], 'updated');
  assert.deepEqual(J(g.pinned.map(n => n.id)), ['b']); assert.deepEqual(J(g.other.map(n => n.id)), ['a', 'c']);
  C.applyOrder([c, a], [a, b, c]);
  assert.deepEqual(J(C.groupNotes([a, b, c], 'updated').other.map(n => n.id)), ['c', 'a']);
  a.ord = 0; c.ord = 0;
  assert.deepEqual(J(C.sortNotes([c, a], 'title').map(n => n.id)), ['a', 'c']);
});

test('filters: notebook, favourites, audio summaries and text search (locked notes never match)', () => {
  const a = C.makeNote({ blocks: [{ t: 'h1', html: 'Milk' }], fav: true }), b = C.makeNote({ blocks: [{ t: 'h1', html: 'Rec' }, { t: 'audio', mid: 'm' }], notebook: 'w' });
  const l = C.makeNote({ blocks: [{ t: 'h1', html: 'Milk secret' }], locked: true });
  assert.equal(C.filterNotes([a, b, l], { fav: true }).length, 1);
  assert.equal(C.filterNotes([a, b, l], { audio: true })[0], b);
  assert.equal(C.filterNotes([a, b, l], { notebook: 'w' })[0], b);
  assert.equal(C.filterNotes([a, b, l], { q: 'milk' }).length, 1);
  assert.equal(C.filterNotes([a, b, l], { q: 'milk' })[0], a);
  assert.deepEqual(J(C.findAll('Aa aA', 'a')), [[0, 1], [1, 2], [3, 4], [4, 5]]);
});

test('tables are normalized to a rectangular, bounded grid', () => {
  const t = C.makeBlock('table', { rows: [['a'], ['b', 'c', '<b>d</b>']] });
  assert.equal(t.rows.length, 2); assert.equal(t.rows[0].length, 3); assert.equal(t.rows[1][2].html, '<b>d</b>');
  assert.equal(C.makeBlock('table').rows.length, 2);
});

test('legacy Notes preserve secret classification and timestamps', () => {
  const n = C.fromLegacy({ id: 7, title: '<b>Trip</b>', content: '<div>pack bags</div><div>book taxi</div>', pinned: true, created: 100, updated: 200 });
  assert.equal(n.id, 'legacy-7'); assert.equal(n.pinned, true); assert.equal(n.updated, 200);
  assert.equal(C.noteTitle(n), 'Trip'); assert.equal(C.notePreview(n), 'pack bags book taxi');
  const secret = C.fromLegacy({ id: 1, title: 's', secret: true });
  assert.equal(secret.secret, true); assert.equal(secret.id, 'legacy-1');
});

test('PIN hashing is salted PBKDF2 and PINs are validated', async () => {
  assert.equal(C.validPin('1234'), true); assert.equal(C.validPin('12'), false); assert.equal(C.validPin('12ab'), false);
  const subtle = globalThis.crypto.subtle; const salt = '00112233445566778899aabbccddeeff';
  const h1 = await C.hashPin('4821', salt, 1000, subtle), h2 = await C.hashPin('4821', salt, 1000, subtle), h3 = await C.hashPin('4822', salt, 1000, subtle), h4 = await C.hashPin('4821', 'ff' + salt.slice(2), 1000, subtle);
  assert.equal(h1, h2); assert.notEqual(h1, h3); assert.notEqual(h1, h4); assert.equal(h1.length, 64);
});

test('doodle maths: widths, colours, stroke erasing, polygons, straight highlighter', () => {
  assert.equal(C.widthFromStep('ballpoint', 0), C.PEN_TOOLS.ballpoint.min);
  assert.equal(C.widthFromStep('ballpoint', 99), C.PEN_TOOLS.ballpoint.max);
  assert.equal(C.stepFromWidth('highlighter', C.widthFromStep('highlighter', 5)), 5);
  assert.equal(C.rgbToHex(255, 0, 128), '#ff0080'); assert.deepEqual(J(C.hexToRgb('#f00')), [255, 0, 0]);
  assert.deepEqual(J(C.hsvToRgb(0, 1, 1)), [255, 0, 0]); assert.equal(C.rgbToHsv(0, 255, 0)[0], 120);
  const items = [{ type: 'stroke', w: 2, pts: [[0, 0], [100, 0]] }, { type: 'stroke', w: 2, pts: [[0, 50], [100, 50]] }, { type: 'text' }];
  assert.deepEqual(J(C.strokesHit(items, [[50, 3]], 4)), [0]);
  assert.equal(C.pointInPolygon(5, 5, [[0, 0], [10, 0], [10, 10], [0, 10]]), true); assert.equal(C.pointInPolygon(15, 5, [[0, 0], [10, 0], [10, 10], [0, 10]]), false);
  assert.deepEqual(J(C.straighten([0, 0], [100, 4])), [[0, 0], [100, 0]]);
  assert.deepEqual(J(C.bounds([[1, 2], [5, 9]])), { x: 1, y: 2, w: 4, h: 7 });
});
test('note sanitizer keeps safe hyperlinks and never restores dangerous schemes or attributes', () => {
  assert.equal(C.sanitizeInline('<a href="https://example.org/?a=1&amp;b=2" onclick="steal()">Link</a>'), '<a href="https://example.org/?a=1&amp;b=2" target="_blank" rel="noopener noreferrer">Link</a>');
  const unsafe = C.sanitizeInline('<a href="javascript:alert(1)" onclick="steal()">No</a>');
  assert.doesNotMatch(unsafe, /javascript:|onclick|href=/);
  assert.match(unsafe, /No/);
});
