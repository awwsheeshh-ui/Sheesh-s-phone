import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { JSDOM, VirtualConsole } from 'jsdom';

const read = file => fs.readFileSync(file, 'utf8');

/* The phone is one page: a broken script or a full-screen layer leaves the
   launcher unswipeable and every tile dead. This suite boots the real page with
   the real scripts in the real order and then uses it. */

function boot(t) {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', error => {
    if (/Not implemented/.test(error.message)) return;
    errors.push(error.message);
  });
  virtualConsole.on('error', (...args) => errors.push(args.join(' ')));
  const dom = new JSDOM(read('web/index.html'), {
    url: 'https://shytphone.test/',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    virtualConsole
  });
  const { window } = dom;
  window.Telegram = {
    WebApp: {
      initDataUnsafe: { user: { id: 123 } },
      ready() {},
      expand() {},
      BackButton: { show() {}, hide() {}, onClick(fn) { window.__back = fn; } },
      showAlert() {},
      Serverless: { call: (name, input, cb) => cb(null, {}) }
    }
  };
  window.confirm = () => true;
  window.alert = () => {};
  window.prompt = () => null;
  window.matchMedia = window.matchMedia || (() => ({
    matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}
  }));
  /* Same order as the <script> tags that follow app.js in index.html. */
  const files = ['launcher', 'app', 'music', 'goals', 'preferences', 'nightmare-core', 'nightmare-gate', 'nightmare'];
  for (const file of files) {
    try {
      window.eval(read(`web/js/${file}.js`));
    } catch (error) {
      errors.push(`${file}.js: ${error.message}`);
    }
  }
  if (t) t.after(() => { try { dom.window.close(); } catch (_) {} });
  return { window, doc: window.document, errors };
}

test('the whole phone boots without a script error', t => {
  const { doc, errors } = boot(t);
  assert.deepEqual(errors, [], 'scripts must load cleanly');
  assert.ok(doc.querySelector('.app-grid > .app-icon[data-open]'), 'the home grid exists');
  const neetmareTile = doc.querySelector('[data-open="nightmare"]');
  assert.ok(neetmareTile, 'NEETMARE keeps its launcher route');
  assert.equal(neetmareTile.querySelector('b')?.textContent, 'NEETMARE');
  assert.match(neetmareTile.querySelector('img')?.getAttribute('src') || '', /neetmare-logo\.png$/, 'the launcher tile uses the new logo');
});

test('the launcher is not covered by anything while no gate is open', t => {
  const { doc } = boot(t);
  const host = doc.getElementById('nightmareGateHost');
  assert.ok(host, 'the gate host exists for the preview to mount into');
  assert.equal(host.children.length, 0, 'nothing is mounted at boot');
  assert.equal(host.classList.contains('nm-live'), false, 'and it is not interactive');
});

test('every tile still opens its own screen', t => {
  const { window, doc, errors } = boot(t);
  const tiles = [...doc.querySelectorAll('.app-grid > .app-icon[data-open]')];
  assert.ok(tiles.length > 5);
  for (const tile of tiles) {
    const route = tile.dataset.open;
    const view = doc.getElementById(`${route}View`);
    if (!view) continue; // the store and a few tiles navigate elsewhere
    if (tile.hidden || tile.style.display === 'none') continue;
    tile.click();
    assert.equal(view.classList.contains('hidden'), false, `${route} opens`);
    if (window.SheeshNavigateBack) {
      while (window.SheeshNavigateBack()) { /* back to the home grid */ }
    }
  }
  assert.deepEqual(errors, []);
});

test('no full-screen fixed layer is left covering the page', () => {
  const html = read('web/index.html');
  const ids = new Set([...html.matchAll(/id="([^"]+)"/g)].map(m => m[1]));
  const blocking = [];
  for (const file of fs.readdirSync('web/css').filter(name => name.endsWith('.css'))) {
    const css = read(path.join('web/css', file)).replace(/\/\*[\s\S]*?\*\//g, '');
    for (const [, selector, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!/position:\s*fixed/.test(body)) continue;
      if (!/inset:\s*0|top:\s*0/.test(body)) continue;
      const safe = /display:\s*none|pointer-events:\s*none/.test(body);
      for (const part of selector.split(',').map(s => s.trim())) {
        const bare = /^#([A-Za-z0-9_-]+)$/.exec(part);
        /* A bare id that exists in the page and is visible by default would sit on
           top of every touch — exactly how the launcher stopped responding. */
        if (bare && ids.has(bare[1]) && !safe) blocking.push(`${file}: ${part}`);
      }
    }
  }
  assert.deepEqual(blocking, [], 'full-screen layers must be hidden until they are needed');
});
