import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { JSDOM, VirtualConsole } from 'jsdom';
const read = p => readFileSync(p, 'utf8');

test('MX Pro Shytstore package and embedded fallback match its sources and catalog', () => {
  const bytes = readFileSync('store/modules/releases/mx-pro-v1.0.0.json');
  const entry = JSON.parse(read('store/manifest.json')).apps.find(a => a.id === 'mx-pro');
  const pkg = JSON.parse(bytes);
  assert.equal(entry.platforms.internal.module.sha256, createHash('sha256').update(bytes).digest('hex'));
  assert.equal(pkg.version, '1.0.0'); assert.equal(pkg.appId, 'mx-pro');
  assert.equal(pkg.assets.js, ['web/js/mx-pro-core.js', 'web/js/mx-pro-player.js', 'web/js/mx-pro.js'].map(read).join('\n'));
  assert.equal(pkg.assets.js, read('web/js/mx-pro-bundle.js'));
  assert.equal(pkg.assets.css, read('web/css/mx-pro.css'));
  assert.match(read('web/js/app.js'), /'mx-pro':'mxPro'/);
});

test('MX Pro boots its empty library and navigates settings without errors', async t => {
  const errors = []; const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push(e));
  const dom = new JSDOM('<section id="mxProView"></section>', { url: 'https://app.test', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  t.after(() => dom.window.close()); const w = dom.window;
  w.indexedDB = { open() {
    const request = {};
    request.result = { transaction() { return { objectStore() { return { getAll() { const r = { result: [] }; queueMicrotask(() => r.onsuccess?.()); return r; } }; } }; } };
    queueMicrotask(() => request.onsuccess?.()); return request;
  } };
  for (const f of ['web/js/mx-pro-core.js', 'web/js/mx-pro-player.js', 'web/js/mx-pro.js']) w.eval(read(f));
  await w.ShytphoneMxPro.open();
  assert.match(w.document.getElementById('mxHome').textContent, /No videos yet/);
  assert.match(w.document.getElementById('mxHome').textContent, /not included in backups/);
  w.ShytphoneMxPro.openSettings();
  assert.match(w.document.getElementById('mxSettings').textContent, /Settings/);
  assert.match(w.document.getElementById('mxSettings').textContent, /not included in backups/);
  assert.equal(w.ShytphoneMxPro.back(), true);
  w.ShytphoneMxPro.close(); assert.equal(errors.length, 0, errors.map(e => e.message).join('; '));
});

test('a failed permanent delete keeps the video and its playback metadata', async t => {
  const dom = new JSDOM('<section id="mxProView"></section>', { url: 'https://app.test', runScripts: 'outside-only', pretendToBeVisual: true });
  t.after(() => dom.window.close()); const w = dom.window;
  const now = Date.now(); let failDelete = true;
  const records = new Map([['m1', { id: 'm1', name: 'Clip.mp4', folder: 'Movies', kind: 'video', size: 100, deleted: now }]]);
  w.localStorage.setItem('shytphone:guest:shytphone-mxpro.state', JSON.stringify({ history: { m1: { pos: 12, last: now } }, favourites: ['m1'], recents: ['m1'], playlists: [{ id: 'p1', name: 'Keep', ids: ['m1'] }] }));
  w.indexedDB = { open() {
    const req = {};
    req.result = { transaction() {
      const tx = { objectStore() { return {
        getAll() { const r = { result: [...records.values()].map(x => ({ ...x })) }; queueMicrotask(() => r.onsuccess?.()); return r; },
        delete(id) { const r = {}; queueMicrotask(() => { if (failDelete) { tx.error = new Error('storage error'); tx.onerror?.(); } else { records.delete(id); tx.oncomplete?.(); } }); return r; }
      }; } };
      return tx;
    } };
    queueMicrotask(() => req.onsuccess?.()); return req;
  } };
  for (const f of ['web/js/mx-pro-core.js', 'web/js/mx-pro-player.js', 'web/js/mx-pro.js']) w.eval(read(f));
  await w.ShytphoneMxPro.open();
  w.document.querySelector('[data-qa="bin"]').click();
  w.document.querySelector('[data-b="purge"]').click();
  w.document.querySelector('#mxCard [data-cx="ok"]').click();
  await new Promise(r => setTimeout(r, 0));
  assert.equal(records.has('m1'), true); assert.equal(w.ShytphoneMxPro._lib().length, 1);
  assert.equal(w.ShytphoneMxPro._store().history.m1.pos, 12);
  assert.deepEqual(Array.from(w.ShytphoneMxPro._store().playlists[0].ids), ['m1']);
  assert.match(w.document.getElementById('mxToast').textContent, /could not be deleted/);
  failDelete = false;
  w.document.querySelector('[data-b="purge"]').click(); w.document.querySelector('#mxCard [data-cx="ok"]').click();
  await new Promise(r => setTimeout(r, 0));
  assert.equal(records.has('m1'), false); assert.equal(w.ShytphoneMxPro._lib().length, 0);
  assert.equal(w.ShytphoneMxPro._store().history.m1, undefined);
});
