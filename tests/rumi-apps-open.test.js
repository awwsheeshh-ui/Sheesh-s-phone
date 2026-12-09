import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
const html = readFileSync('web/index.html', 'utf8');
const appSource = readFileSync('web/js/app.js', 'utf8');
test('Rumi and Lyf views are direct children of the device main', () => {
  const d = new JSDOM(html).window.document;
  const main = d.querySelector('main.device');
  assert.ok(main);
  for (const id of ['rumiHubView','claudeRumiView','rumi2View','sheeshLyfView','sheeshLyf2View']) {
    const view = d.getElementById(id);
    assert.ok(view);
    assert.equal(view.parentElement, main);
    assert.ok(view.classList.contains('app-view'));
  }
});
test('app.js loads after the app views', () => {
  const d = new JSDOM(html).window.document;
  const script = [...d.querySelectorAll('script[src]')].find(s => s.getAttribute('src') === '/js/app.js');
  assert.ok(script);
  for (const id of ['rumiHubView','claudeRumiView','rumi2View']) {
    assert.ok(d.getElementById(id).compareDocumentPosition(script) & d.defaultView.Node.DOCUMENT_POSITION_FOLLOWING);
  }
});
test('Rumi routes use the shared guarded async opener', () => {
  assert.match(appSource, /function runRumiOpen\(/);
  assert.match(appSource, /runRumiOpen\(rumi2View, 'Gemini Rumi'/);
  assert.match(appSource, /runRumiOpen\(claudeRumiView, 'Claude Rumi'/);
  assert.match(appSource, /runRumiOpen\(rumiHubView, 'Rumi AI'/);
});
