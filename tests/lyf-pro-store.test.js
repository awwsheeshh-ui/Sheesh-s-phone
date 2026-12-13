import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';

const read = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const catalog = JSON.parse(read('store/manifest.json'));
const registry = JSON.parse(read('store/modules/registry.json'));
const entry = catalog.apps.find(app => app.id === 'lyf-pro');

test("Sheesh's Lyf Pro is listed as an available offline Shyt Store app", () => {
  assert.ok(entry, 'catalog record exists');
  assert.equal(entry.name, "Sheesh's Lyf Pro");
  assert.equal(entry.version, entry.platforms.internal.module.version)
  assert.equal(entry.platforms.internal.available, true);
  assert.equal(entry.platforms.internal.module.id, 'lyf-pro');
  assert.equal(entry.platforms.android.available, false, 'no separate Android APK is advertised');
  assert.ok(entry.changelog.length >= 3, 'the listing explains what the app does');
});

test("Sheesh's Lyf Pro module bundles the engine before the UI and matches the catalog digest", () => {
  const modulePath = `store/modules/releases/lyf-pro-v${entry.version}.json`;
  const bytes = fs.readFileSync(new URL(`../${modulePath}`, import.meta.url));
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  assert.equal(sha256, entry.platforms.internal.module.sha256);
  assert.equal(
    entry.platforms.internal.module.url,
    'https://raw.githubusercontent.com/awwsheeshh-ui/Sheesh-s-phone/main/' + modulePath
  );

  const config = registry.modules['lyf-pro'];
  assert.equal(config.route, 'sheeshLyfPro');
  assert.deepEqual(config.javascript, ['web/js/lyf-pro-core.js', 'web/js/lyf-pro.js'], 'engine loads first');
  assert.equal(config.stylesheet, 'web/css/lyf-pro.css');

  const bundle = JSON.parse(bytes.toString('utf8'));
  assert.equal(bundle.appId, 'lyf-pro');
  assert.equal(bundle.version, entry.version);
  assert.ok(bundle.assets.js.indexOf('SheeshLyfProCore') < bundle.assets.js.indexOf('SheeshLyfPro ='), 'core ships before the UI controller');
  assert.match(bundle.assets.js, /lyfProView/);
  assert.match(bundle.assets.css, /#lyfProView/);
});

test("Sheesh's Lyf Pro has a launcher tile, a screen and a Shytstore loader", () => {
  const html = read('web/index.html');
  assert.match(html, /data-open="sheeshLyfPro"[^>]*>[\s\S]*?<b>Sheesh's Lyf Pro<\/b>/);
  assert.match(html, /id="lyfProView" aria-label="Sheesh's Lyf Pro"/);
  assert.match(html, /href="\/css\/lyf-pro\.css"/);
  assert.match(html, /<script src="\/js\/lyf-pro-core\.js"><\/script>/);
  assert.match(html, /data-module-id="lyf-pro"[^>]*data-fallback="\/js\/lyf-pro\.js"/);
  const shell = read('web/js/app.js');
  assert.match(shell, /if \(name === 'sheeshLyfPro'\)[\s\S]*?window\.SheeshLyfPro\?\.open\?\.\(\)/);
});

test('the packaged module keeps the shipped files and the catalog entry in one shape', async () => {
  const { execFileSync } = await import('node:child_process');
  const out = execFileSync('node', ['scripts/package-shytstore-module.mjs', 'lyf-pro', entry.version, '--check'], {
    cwd: new URL('..', import.meta.url),
    encoding: 'utf8'
  });
  assert.match(out, /packaged module and catalog digest match/);
});
