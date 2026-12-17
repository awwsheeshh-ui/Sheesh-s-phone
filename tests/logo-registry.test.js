import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const exists = rel => fs.existsSync(path.join(ROOT, rel));

/* Load web/js/logos.js into a bare window, the same way the app does. */
function loadRegistry() {
  const dom = new JSDOM('<!doctype html><div id="host"></div>', { runScripts: 'outside-only', url: 'https://phone.local/' });
  dom.window.eval(read('web/js/logos.js'));
  return dom;
}

test('one file owns every logo, and every listed logo file exists', () => {
  const dom = loadRegistry();
  const logos = dom.window.SheeshLogos;
  assert.ok(logos, 'SheeshLogos is defined');

  const ids = Object.keys(logos.LOGOS);
  assert.ok(ids.length >= 10, 'the registry carries the app artwork');

  for (const id of ids) {
    const entry = logos.LOGOS[id];
    assert.ok(entry.name, `${id} has a name`);
    const file = logos.BASE + entry.file;
    assert.ok(exists(path.join('web', file)), `web/${file} exists on disk`);
  }

  /* The Goals mark is the red mountain-and-flag logo the user supplied. */
  assert.equal(logos.src('goals'), 'assets/logos/goals.png');
  assert.ok(exists('web/assets/logos/goals.png'));
  const bytes = fs.statSync(path.join(ROOT, 'web/assets/logos/goals.png')).size;
  assert.ok(bytes > 1000, 'the Goals logo is real artwork, not a placeholder');
});

test('the launcher, the store and app headers all read the same logo file', () => {
  const html = read('web/index.html');
  const appJs = read('web/js/app.js');

  const logosTag = html.indexOf('<script src="/js/logos.js"></script>');
  const appTag = html.indexOf('<script src="/js/app.js"></script>');
  assert.ok(logosTag > 0 && logosTag < appTag, 'logos.js loads before app.js');

  /* Every data-logo hook resolves through the registry. */
  const dom = loadRegistry();
  const ids = [...html.matchAll(/data-logo="([^"]+)"/g)].map(m => m[1]);
  assert.ok(ids.length >= 4, 'the grid and the update card use logo hooks');
  for (const id of ids) assert.ok(dom.window.SheeshLogos.has(id), `data-logo="${id}" resolves`);

  /* The store asks the registry first, so a listing can never show different art
     than the home grid tile for the same app. */
  assert.match(appJs, /const storeIconSrc=a=>window\.SheeshLogos\?\.src\(a\?\.id\)/);
  assert.match(appJs, /const storeIconSrc=a=>window\.SheeshLogos\?\.src\(a\?\.id\)\|\|window\.SheeshLogos\?\.src\(a\?\.route\)/);

  /* No second copy of the truth: logo paths may only appear in the registry. */
  const files = ['web/index.html', ...fs.readdirSync(path.join(ROOT, 'web/js')).filter(f => f.endsWith('.js')).map(f => 'web/js/' + f)];
  for (const rel of files) {
    const body = read(rel);
    assert.doesNotMatch(body, /assets\/store\/[a-z-]+\.png/, `${rel} does not hardcode store art`);
    assert.doesNotMatch(body, /assets\/[a-z-]+-logo\.(?:png|svg)/, `${rel} does not hardcode a logo path`);
  }
});
