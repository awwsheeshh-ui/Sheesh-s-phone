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
  w.ShytphoneMxPro.openSettings();
  assert.match(w.document.getElementById('mxSettings').textContent, /Settings/);
  assert.equal(w.ShytphoneMxPro.back(), true);
  w.ShytphoneMxPro.close(); assert.equal(errors.length, 0, errors.map(e => e.message).join('; '));
});
