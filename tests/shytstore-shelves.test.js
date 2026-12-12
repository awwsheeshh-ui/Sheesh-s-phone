import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';

/* What the Shyt Store looks like on the phone: category shelves you swipe
   sideways, one listing per app even when an Android build exists, and a detail
   page that offers both install destinations. */

const read = file => fs.readFileSync(file, 'utf8');

const catalog = {
  schemaVersion: 1,
  apps: [
    {
      id: 're-focus', name: 'Re-Focus', version: '1.0.1', category: 'Productivity', iconUrl: '',
      changelog: ['Blocks Shorts too'],
      platforms: {
        internal: { available: true },
        android: { available: true, status: 'available', versionCode: 2, packageName: 'com.awwsheeshh.refocus', apkUrl: 'https://example.test/refocus.apk', sha256: 'a'.repeat(64) }
      }
    },
    {
      id: 'nightmare', name: 'NEETMARE', version: '1.0.2', category: 'Productivity', iconUrl: '',
      changelog: ['The gate waits for you'],
      platforms: {
        internal: { available: true },
        android: { available: true, status: 'available', versionCode: 3, packageName: 'com.awwsheeshh.neetmare', apkUrl: 'https://example.test/neetmare.apk', sha256: 'b'.repeat(64) }
      }
    },
    {
      id: 'syllabus-tracker', name: 'Syllabus Tracker', version: '1.0.1', category: 'Productivity', iconUrl: '',
      platforms: { internal: { available: true }, android: { available: false, status: 'pending' } }
    }
  ]
};

async function openStore(t) {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', error => { if (!/Not implemented/.test(error.message)) errors.push(error.message); });
  const dom = new JSDOM(read('web/index.html'), {
    url: 'https://shytphone.test/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole
  });
  t.after(() => dom.window.close());
  const { window } = dom;
  window.matchMedia = window.matchMedia || (() => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
  window.Telegram = { WebApp: { initDataUnsafe: { user: { id: 7 } }, ready() {}, expand() {}, BackButton: { show() {}, hide() {}, onClick() {} }, showAlert() {}, Serverless: { call: (n, i, cb) => cb(null, {}) } } };
  window.Capacitor = { Plugins: { Shytstore: {
    refreshCatalog: async () => ({ manifest: catalog }),
    getInstalledState: async ({ packageName }) => ({ installed: packageName === 'com.awwsheeshh.refocus', versionCode: 1, versionName: '1.0.0' })
  } } };
  for (const file of ['launcher', 'app']) {
    window.eval(read(`web/js/${file}.js`));
  }
  window.eval("document.querySelector('[data-open=\"appstore\"]').click()");
  await new Promise(resolve => setTimeout(resolve, 60));
  return { window, doc: window.document, view: window.document.getElementById('appStoreView'), errors };
}

test('apps are browsed in horizontal shelves, not one long list', async t => {
  const { doc, view, errors } = await openStore(t);
  assert.deepEqual(errors, []);
  const shelves = [...view.querySelectorAll('.store-group')];
  assert.ok(shelves.length >= 2, 'each category gets its own shelf');
  for (const shelf of shelves) {
    assert.ok(shelf.querySelector('.store-carousel'), 'the shelf scrolls sideways');
    assert.ok(shelf.querySelectorAll('.store-tile').length > 0, 'and holds app tiles');
  }
  const css = read('web/css/app.css');
  assert.match(css, /\.store-carousel\{[^}]*overflow-x:auto/, 'the shelf scrolls horizontally');
  assert.match(css, /\.store-tile\{[^}]*flex:0 0/, 'tiles keep a fixed width so a row overflows');
  assert.match(css, /\.store-carousel\{[^}]*scroll-snap-type/, 'tiles snap as you swipe');
});

test('an app with an Android build is listed once', async t => {
  const { doc, view } = await openStore(t);
  const titles = [...view.querySelectorAll('.store-tile-main strong')].map(node => node.textContent);
  for (const name of ['Re-Focus', 'NEETMARE', 'Syllabus Tracker']) {
    assert.equal(titles.filter(title => title === name).length, 1, `${name} appears exactly once`);
  }
  const refocus = [...view.querySelectorAll('.store-tile')].find(tile => /Re-Focus/.test(tile.textContent));
  assert.match(refocus.textContent, /Android update available|Android version available/, 'the tile says an Android build exists');

  const tracker = [...view.querySelectorAll('.store-tile')].find(tile => /Syllabus Tracker/.test(tile.textContent));
  assert.doesNotMatch(tracker.textContent, /duplicate/i, 'the in-phone app keeps its own Android state');
});

test('the detail page offers Install and Install in Android, or says the Android build is unavailable', async t => {
  const { window, view } = await openStore(t);
  const detail = window.document.getElementById('storeDetail');

  const open = name => {
    [...view.querySelectorAll('.store-tile-main')].find(node => node.textContent.includes(name)).click();
    return detail;
  };

  open('NEETMARE');
  let buttons = [...detail.querySelectorAll('.store-detail-actions button')].map(node => node.textContent.trim());
  assert.deepEqual(buttons, ['Open app', 'Install in Android'], 'both destinations are offered side by side');
  assert.match(detail.querySelector('.store-category-label').textContent, /SHYTPHONE \+ ANDROID/);

  open('Re-Focus');
  buttons = [...detail.querySelectorAll('.store-detail-actions button')];
  assert.match(buttons[1].textContent, /Update Android app to v1\.0\.1/, 'an installed Android build offers the update');
  assert.match(detail.querySelector('.store-whatnew').textContent, /What’s new in v1\.0\.1/, 'and its notes');
  assert.match(detail.querySelector('.store-whatnew').textContent, /Blocks Shorts too/);

  open('Syllabus Tracker');
  buttons = [...detail.querySelectorAll('.store-detail-actions button')];
  assert.match(buttons[0].textContent.trim(), /^(Install|Open app|Add to home screen)$/, 'the in-phone destination is still there');
  assert.equal(buttons[1].textContent.trim(), 'Android version unavailable', 'no Android build says so');
  assert.equal(buttons[1].disabled, true, 'and cannot be tapped');
});

test('the store does not spend the top of the screen on a check-for-updates card', async t => {
  const { window } = await openStore(t);
  const box = window.document.getElementById('storePhoneUpdate');
  assert.equal(box.hidden, true, 'nothing is shown when the phone is up to date');
  assert.doesNotMatch(read('web/js/app.js').slice(read('web/js/app.js').indexOf('async function renderStorePhoneUpdate'), read('web/js/app.js').indexOf('  function renderStore(')), /data-phone-check/);
});
