import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

const read = path => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const catalog = JSON.parse(read('store/manifest.json'));
const appRecord = catalog.apps.find(app => app.id === 'manifest-it');

test('Manifest It is listed as an available offline Shyt Store module', () => {
  assert.ok(appRecord, 'catalog record exists');
  assert.equal(appRecord.platforms.internal.available, true);
  assert.equal(appRecord.platforms.internal.module.id, 'manifest-it');
  assert.equal(appRecord.platforms.android.available, false, 'no separate Android APK is advertised');
  const registry = JSON.parse(read('store/modules/registry.json'));
  assert.equal(registry.modules['manifest-it'].javascript, 'web/js/manifest-it.js');
  assert.equal(registry.modules['manifest-it'].stylesheet, 'web/css/manifest-it.css');
});

test('Manifest It Shyt Store bundle matches the catalog SHA-256', () => {
  const modulePath = `store/modules/releases/manifest-it-v${appRecord.platforms.internal.module.version}.json`;
  const bytes = fs.readFileSync(new URL(`../${modulePath}`, import.meta.url));
  const digest = createHash('sha256').update(bytes).digest('hex');
  assert.equal(digest, appRecord.platforms.internal.module.sha256);
  const bundle = JSON.parse(bytes.toString('utf8'));
  assert.equal(bundle.appId, 'manifest-it');
  assert.match(bundle.assets.js, /window\.ManifestIt/);
  assert.match(bundle.assets.css, /#manifestItView/);
});

test('Manifest It has a launcher tile, screen container, stylesheet, and Shyt Store loader', () => {
  const html = read('web/index.html');
  assert.match(html, /data-open="manifest-it"[^>]*>[\s\S]*?<b>Manifest It<\/b>/);
  assert.match(html, /id="manifestItView" aria-label="Manifest It"/);
  assert.match(html, /href="\/css\/manifest-it\.css"/);
  assert.match(html, /data-module-id="manifest-it"[^>]*data-fallback="\/js\/manifest-it\.js"/);
  const shell = read('web/js/app.js');
  assert.match(shell, /if \(name === 'manifest-it'\).*?window\.ManifestIt\?\.open\?\.\(\)/);
});

test('phone-native Manifest It creates intentions, saves writing locally, and supports WOOP and vision notes', () => {
  const dom = new JSDOM('<!doctype html><body><section id="manifestItView" class="hidden"></section></body>', {
    url: 'https://sheesh-phone.test/',
    runScripts: 'outside-only'
  });
  const { window } = dom;
  window.SheeshCloseApp = () => {};
  window.eval(read('web/js/manifest-it.js'));
  window.ManifestIt.open();
  const clickTab = name => window.document.querySelector(`[data-mi-tab="${name}"]`).click();
  const submit = form => form.dispatchEvent(new window.SubmitEvent('submit', { bubbles: true, cancelable: true }));

  clickTab('intentions');
  let form = window.document.querySelector('[data-mi-form="intention"]');
  form.elements.title.value = 'Build a steady study habit';
  form.elements.why.value = 'I want to learn with consistency.';
  form.elements.nextAction.value = 'Review one topic after breakfast.';
  submit(form);
  assert.match(window.document.querySelector('#manifestItView').textContent, /Build a steady study habit/);

  clickTab('today');
  const writing = window.document.querySelector('[data-mi-writing]');
  writing.value = 'I will take the next small step.';
  writing.dispatchEvent(new window.Event('input', { bubbles: true }));
  const storageKey = window.ManifestIt.storageKey;
  let saved = JSON.parse(window.localStorage.getItem(storageKey));
  const intentionId = saved.intentions[0].id;
  assert.equal(saved.entries[`${intentionId}:${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}-${String(new Date().getDate()).padStart(2, '0')}`].text, 'I will take the next small step.');
  window.document.querySelector('[data-mi-action="complete"]').click();
  saved = JSON.parse(window.localStorage.getItem(storageKey));
  assert.equal(Object.values(saved.entries)[0].complete, true);

  clickTab('practice');
  form = window.document.querySelector('[data-mi-form="woop"]');
  form.elements.wish.value = 'Finish a project milestone';
  form.elements.obstacle.value = 'I get distracted';
  form.elements.plan.value = 'If I reach for my phone, then I will return to the next task.';
  submit(form);
  assert.match(window.document.querySelector('#manifestItView').textContent, /Finish a project milestone/);

  clickTab('vision');
  form = window.document.querySelector('[data-mi-form="vision"]');
  form.elements.text.value = 'Curiosity over perfection';
  submit(form);
  assert.match(window.document.querySelector('#manifestItView').textContent, /Curiosity over perfection/);
  assert.equal(JSON.parse(window.localStorage.getItem(storageKey)).visions.length, 1);

  window.ManifestIt.close();
  dom.window.close();
});
