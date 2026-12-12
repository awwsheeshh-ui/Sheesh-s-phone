import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const read = path => readFileSync(path, 'utf8');

test('the launcher is real code, not a remote-code bootstrap', () => {
  // A truncated launcher was once "restored" by fetching a file from
  // raw.githubusercontent.com and eval-ing it at startup. That meant the app
  // ran code that was not in the repository, could not be reviewed, and broke
  // whenever the network or the referenced commit changed. The launcher must
  // ship as ordinary checked-in source.
  const launcher = read('web/js/launcher.js');
  assert.equal(/raw\.githubusercontent\.com/.test(launcher), false, 'must not fetch code at runtime');
  assert.equal(/\beval\s*\(/.test(launcher), false, 'must not eval downloaded source');
  assert.equal(/new\s+Function\s*\(/.test(launcher), false, 'must not compile downloaded source');
  assert.ok(launcher.split('\n').length > 200, 'the real launcher is a few hundred lines, not a stub');
  // It is the view-switching launcher, not a shell script.
  assert.ok(launcher.includes('UNINSTALLED_KEY'), 'keeps the uninstalled-apps behaviour');
});

test('JavaScript modules do not bootstrap arbitrary remote scripts', () => {
  for (const name of readdirSync('web/js')) {
    if (!name.endsWith('.js')) continue;
    const source = read('web/js/' + name);
    if (name === 'app.js') {
      // The Shytstore updater downloads data packages, not executable script
      // URLs. It accepts one fixed repository release path, hashes the bytes
      // against the catalog, validates package identity, then caches the asset.
      assert.match(source, /url\.hostname!=='raw\.githubusercontent\.com'/, 'only the dedicated module package host is accepted');
      assert.match(source, /\/awwsheeshh-ui\/Sheesh-s-phone\/main\/store\/modules\/releases\//, 'module assets stay within the versioned package directory');
      assert.ok(source.indexOf("window.crypto.subtle.digest('SHA-256'") < source.indexOf('localStorage.setItem(cacheKey'), 'the package is verified before caching');
      assert.equal(/\beval\s*\(/.test(source), false, 'downloaded package source is not evaled');
      assert.equal(/new\s+Function\s*\(/.test(source), false, 'downloaded package source is not dynamically compiled');
    } else {
      assert.equal(/raw\.githubusercontent\.com/.test(source), false, name + ' must not load remote source');
    }
  }
});

test('every script referenced by index.html exists on disk', () => {
  const html = read('web/index.html');
  for (const [, src] of html.matchAll(/<script src="(\/js\/[^"]+)"/g)) {
    assert.doesNotThrow(() => read('web' + src), 'missing script ' + src);
  }
  for (const [, href] of html.matchAll(/<link rel="stylesheet" href="(\/css\/[^"]+)"/g)) {
    assert.doesNotThrow(() => read('web' + href), 'missing stylesheet ' + href);
  }
});

test('no phantom music players are advertised', () => {
  // "Music Pulse / Studio / Atlas" were added to the store and the launcher but
  // never implemented: the JS were 16-line stubs awaiting a bundle that was
  // never uploaded, and nothing rendered them. Ensure they stay gone unless a
  // real implementation lands.
  const launcher = read('web/js/launcher.js');
  for (const id of ['musicPulse', 'musicStudio', 'musicAtlas']) {
    assert.equal(launcher.includes(id), false, id + ' must not be defaulted into the launcher');
  }
  const files = readdirSync('web/js').concat(readdirSync('web/css'));
  for (const name of files) {
    assert.equal(/^music-(pulse|studio|atlas)\.(js|css)$/.test(name), false, name + ' is a stub with no view');
  }
  assert.equal(read('web/index.html').includes('musicPulseView'), false, 'no orphan view is referenced');
});
