import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const html = readFileSync('web/index.html', 'utf8');
const appSource = readFileSync('web/js/app.js', 'utf8');

test('Rumi and Lyf app views are direct children of main', () => {
  const d = new JSDOM(html).window.document;
  const main = d.querySelector('main');
  assert.ok(main);
  for (const id of ['rumiHubView', 'claudeRumiView', 'rumi2View', 'sheeshLyfView', 'sheeshLyf2View']) {
    const view = d.getElementById(id);
    assert.ok(view, '#' + id + ' exists');
    assert.equal(view.parentElement, main, '#' + id + ' must not be nested inside a hidden app view');
    assert.ok(view.classList.contains('app-view'));
  }
});

test('all app views exist before app.js executes and scripts follow main', () => {
  const d = new JSDOM(html).window.document;
  const main = d.querySelector('main');
  const appScript = [...d.querySelectorAll('script[src]')].find(s => s.getAttribute('src') === '/js/app.js');
  assert.ok(appScript);
  for (const id of ['rumiHubView', 'claudeRumiView', 'rumi2View']) {
    assert.ok(d.getElementById(id).compareDocumentPosition(appScript) & d.defaultView.Node.DOCUMENT_POSITION_FOLLOWING);
  }
  assert.ok(main.compareDocumentPosition(appScript) & d.defaultView.Node.DOCUMENT_POSITION_FOLLOWING);
});

test('Rumi routes use the guarded async open helper', () => {
  assert.match(appSource, /function runRumiOpen\(/);
  assert.match(appSource, /runRumiOpen\(rumi2View, 'Gemini Rumi'/);
  assert.match(appSource, /runRumiOpen\(claudeRumiView, 'Claude Rumi'/);
  assert.match(appSource, /runRumiOpen\(rumiHubView, 'Rumi AI'/);
  assert.match(appSource, /rumiPending\.has\(title\)/);
  assert.match(appSource, /setTimeout\(finish, 4000\)/);
});
