import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

function loadHomeDom() {
  const html = readFileSync('web/index.html', 'utf8');
  const dom = new JSDOM(html, { url: 'https://shytphone.test/', runScripts: 'outside-only' });
  return dom;
}

test('Orbi AI replaces Gemini Rumi while Claude remains in index.html', () => {
  const dom = loadHomeDom();
  const d = dom.window.document;

  const rumi1Icon = d.querySelector('.app-grid > .app-icon[data-open="orbiAi"]');
  const claudeIcon = d.querySelector('.app-grid > .app-icon[data-open="claudeRumi"]');
  const geminiIcon = d.querySelector('.app-grid > .app-icon[data-open="geminiRumi"]');

  assert.ok(rumi1Icon, 'Orbi AI icon exists');
  assert.ok(claudeIcon, 'Claude Rumi icon exists');
  assert.equal(geminiIcon, null, 'superseded Gemini Rumi icon removed');

  assert.ok(d.getElementById('rumiHubView'), 'Orbi AI view exists');
  assert.ok(d.getElementById('claudeRumiView'), 'Claude Rumi view exists');
  assert.equal(d.getElementById('rumi2View'), null, 'superseded Gemini Rumi view removed');
});

test('Three Rumis: Claude Rumi boot.js uses NativeRuntime when plugin is present, not NullRuntime', () => {
  const bootSrc = readFileSync('web/js/claude-rumi/boot.js', 'utf8');
  assert.match(bootSrc, /NativeRuntime/, 'boot.js imports and uses NativeRuntime');
  assert.match(bootSrc, /createNativeScheduler/, 'boot.js wires native alarm scheduler');
  assert.match(bootSrc, /claude-rumi:doc:/, 'Claude Rumi uses its own isolated storage prefix');
});

test('Three Rumis: no placeholder rumi-variants.js exists or is loaded', () => {
  const html = readFileSync('web/index.html', 'utf8');
  assert.equal(html.includes('rumi-variants.js'), false, 'placeholder rumi-variants.js must not be loaded');
});
