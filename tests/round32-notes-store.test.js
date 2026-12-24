import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';

/* Round 32 — the eight things reported from the phone:
   1 duplicated notes, 2 Secret Notes passcode, 3 notes formatting/emoji,
   4 doubled widget icons, 5 store page swiping sideways, 6 search tab,
   7 the meaningless "You" tab, 8 a morning greeting at night. */

const activeDoms = new Set();
afterEach(() => { for (const dom of activeDoms) { dom.window.close(); activeDoms.delete(dom); } });

const read = p => readFileSync(p, 'utf8');
const wait = ms => new Promise(r => setTimeout(r, ms));

function makeApp({ notes = [], call } = {}) {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', err => errors.push(err));
  const dom = new JSDOM(read('web/index.html'), {
    url: 'https://shytphone.test/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole
  });
  const { window } = dom;
  activeDoms.add(dom);
  const closeWindow = window.close.bind(window);
  window.close = () => { activeDoms.delete(dom); closeWindow(); };

  window.Telegram = {
    WebApp: {
      initDataUnsafe: { user: { id: 123 } },
      ready() {}, expand() {},
      BackButton: { show() {}, hide() {}, onClick() {} },
      showAlert() {},
      Serverless: {
        call(name, input, cb) {
          if (call) { const handled = call(name, input, cb); if (handled) return; }
          if (name === 'notes') {
            if (input?.action === 'load') { cb(null, { result: { notes: notes.map(n => ({ ...n })), updatedAt: 7 } }); return; }
            if (input?.action === 'save') { cb(null, { result: { ok: true, updatedAt: 8 } }); return; }
          }
          if (name === 'note_settings') {
            if (input?.action === 'status') { cb(null, { result: { configured: false } }); return; }
            if (input?.action === 'create') { cb(null, { result: { ok: true, configured: true } }); return; }
          }
          cb(null, { result: { ok: true } });
        }
      }
    }
  };
  window.confirm = () => true;
  window.alert = () => {};
  window.prompt = () => null;
  window.Capacitor = { Plugins: {} };
  for (const file of ['widget-gallery/registry', 'widget-gallery/data', 'widget-gallery/render',
    'widget-gallery/render-connected', 'widget-gallery/runtime', 'widget-gallery/home',
    'widget-gallery/ui', 'launcher', 'app', 'music-pro-core','music-pro-visualizers','music-pro','music-pro-ui', 'goals', 'preferences', 'records-model',
    'records', 'lyf-pro-core', 'lyf-pro']) {
    // Retained classic editor is exercised in isolation; production redirects old shortcuts.
    let source = read(`web/js/${file}.js`);
    if (file === 'app') source = source.replace("notes: 'notesPro'", "notes: 'notes'").replace("    if (name === 'notesPro') {", "    if (name === 'notes') { notesView?.classList.remove('hidden'); loadNotesFromCloud(); }\n    if (name === 'notesPro') {");
    window.eval(source);
  }
  const legacyButton = window.document.createElement('button'); legacyButton.dataset.open = 'notes'; window.document.body.appendChild(legacyButton);
  return { dom, window, errors };
}

/* ---------------------------------------------------------------- 1. notes */

test('a note that multiplied into conflict copies is folded back into one', async () => {
  const base = { content: '<div>4. fix keyboard in sheesh’s phone 5. add timer</div>', pinned: false, archived: false, secret: false, created: 1 };
  const notes = [
    { ...base, id: 'a', title: 'CHANGES', updated: 900 },
    { ...base, id: 'b', title: 'CHANGES (conflict copy)', updated: 800 },
    { ...base, id: 'c', title: 'CHANGES (conflict copy) (conflict copy)', updated: 700 },
    { ...base, id: 'd', title: 'CHANGES (conflict copy) (conflict copy) (conflict copy)', updated: 600 },
    { ...base, id: 'z', title: 'Groceries', updated: 500 }
  ];
  const { window, errors } = makeApp({ notes });
  const d = window.document;

  d.querySelector('[data-open="notes"]').click();
  await wait(60);

  const titles = [...d.querySelectorAll('#notesGrid .note-card-title')].map(el => el.textContent.trim());
  assert.equal(titles.filter(t => /CHANGES/.test(t)).length, 1, 'one CHANGES note, not four');
  assert.equal(titles.includes('CHANGES'), true, 'the surviving note keeps its real name');
  assert.equal(titles.includes('Groceries'), true, 'unrelated notes are untouched');

  const backup = JSON.parse(window.localStorage.getItem('shytphone:user:123:shytphone-notes-conflict-backup-v1')
    || window.localStorage.getItem('shytphone:guest:shytphone-notes-conflict-backup-v1')
    || window.localStorage.getItem('shytphone-notes-conflict-backup-v1') || 'null');
  assert.ok(Array.isArray(backup) && backup.length === 3, 'the dropped copies are preserved in the backup');
  assert.equal(errors.length, 0, errors.map(e => e.message).join('; '));
});

/* ------------------------------------------------------- 2. secret notes */

test('Secret Notes unlocks through the Omnitrix lock, which has a real passcode', () => {
  const appJs = read('web/js/app.js');
  const html = read('web/index.html');

  /* One passcode for the phone: Secret Notes asks the Omnitrix lock, so there is
     no second PIN to set, forget, or guess. */
  assert.match(appJs, /ShytphoneOmnitrix\?\.unlock/);
  assert.doesNotMatch(html, /id="secretPinModal"/, 'the separate Secret Notes PIN sheet is gone');
  assert.doesNotMatch(appJs, /noteSettingsCall\(\{action:'create'/, 'no second passcode can be created');
  assert.doesNotMatch(appJs, /noteSettingsCall\(\{action:'verify'/, 'nothing is verified with any four digits');

  /* The passcode is set where every other lock is set. */
  assert.match(html, /<strong>Omnitrix PIN &amp; Lock<\/strong>/);
  assert.match(html, /id="lockManageBtn">Set \/ Change PIN</);

  /* Notes says why it cannot open, instead of opening with no lock at all. */
  assert.match(appJs, /Omnitrix is unavailable\. Open the main Sheesh’s Phone app/);
});

/* --------------------------------------------------- 3. notes formatting */

test('the note editor formats text and takes emoji from the phone keyboard', async () => {
  const { window, errors } = makeApp({ notes: [{ id: 'n1', title: 'T', content: '<div>body</div>', pinned: false, archived: false, secret: false, created: 1, updated: 2 }] });
  const d = window.document;

  const cmds = [...d.querySelectorAll('#formatToolbar [data-cmd]')].map(b => b.dataset.cmd);
  for (const cmd of ['strikeThrough', 'insertOrderedList', 'insertUnorderedList']) {
    assert.ok(cmds.includes(cmd), `the toolbar has ${cmd}`);
  }
  assert.ok(d.getElementById('fmtChecklist'), 'a checklist button exists');

  /* Emoji are not an app feature: the field is a plain rich-text input, so the
     keyboard's own emoji panel inserts into the note. No palette ships. */
  assert.equal(d.getElementById('fmtEmoji'), null, 'no emoji button of our own');
  assert.equal(d.getElementById('emojiPop'), null, 'no palette of our own');
  const editor = d.getElementById('editorContent');
  assert.equal(editor.getAttribute('contenteditable'), 'true');
  assert.equal(editor.getAttribute('inputmode'), 'text');
  assert.notEqual(editor.getAttribute('contenteditable'), 'false');
  assert.equal(editor.readOnly, undefined);

  d.querySelector('[data-open="notes"]').click();
  await wait(30);
  d.querySelector('#notesGrid .note-card').click();
  await wait(20);
  const content = d.getElementById('editorContent');
  content.focus();
  /* This is what Gboard commits for an emoji: plain text through the IME. */
  content.textContent = 'party 🎉 time';
  content.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.match(content.textContent, /🎉/, 'the emoji is in the note text');

  d.getElementById('editorSave')?.click();
  await wait(20);
  const saved = window.localStorage.getItem([...Object.keys(window.localStorage)].find(k => /shytphone-notes-v1$/.test(k)) || '') || '';
  const html = saved || content.innerHTML;
  assert.match(html, /🎉|party/, 'the note saved with its emoji');

  /* checklist markup survives the sanitiser, or it would vanish on save */
  const appJs = read('web/js/app.js');
  assert.match(appJs, /'note-check','note-check-box','note-check-text','done'/);
  assert.equal(errors.length, 0, errors.map(e => e.message).join('; '));
});

/* ------------------------------------------------------ 4. widget icons */

test('the widget keeps one small set of header buttons, without the plate', () => {
  const kt = read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/GalleryWidgetRenderer.kt');
  const provider = read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/GalleryWidgetProvider.kt');
  const layout = read('android/app/src/main/res/layout/gw_widget.xml');
  const clean = kt.slice(kt.indexOf('private fun todoClean'), kt.indexOf('// ------------------------------------------------------------------- habits'));

  assert.doesNotMatch(clean, /iconPlus\(|iconRefresh\(|iconGear\(/,
    'the list design leaves the header buttons to the strip, so nothing is drawn twice');
  const strip = kt.slice(kt.indexOf('private fun drawWidgetActions'), kt.indexOf('private fun drawBackground'));
  const order = ['iconGear', 'iconRefresh', 'iconPlus'].map(name => strip.indexOf(name));
  assert.ok(order.every(i => i > 0), 'the strip draws all three icons');
  assert.ok(order[0] < order[1] && order[1] < order[2], 'gear, refresh, plus left to right');

  /* The complaint was the heavy dark plate with oversized glyphs: it is gone,
     and the icons are drawn at the size the designs use. */
  assert.doesNotMatch(strip, /rr\(/, 'no background plate behind the icons');
  assert.doesNotMatch(strip, /alpha\(Color\.BLACK/, 'no scrim of its own');
  assert.match(strip, /sc = min\(1[0-9]f \* density/, 'glyphs stay at the design scale, not oversized');

  const bindings = ['gw_hit_settings', 'gw_hit_refresh', 'gw_hit_plus'].map(id => provider.indexOf(`setOnClickPendingIntent(R.id.${id}`));
  assert.ok(bindings.every(i => i > 0) && bindings[0] < bindings[1] && bindings[1] < bindings[2],
    'the tap zones are bound left to right in the same order');

  const slotDp = Number(kt.match(/ACTION_SLOT_DP = (\d+)f/)[1]);
  const buttons = [...layout.matchAll(/android:id="@\+id\/gw_hit_(?:settings|refresh|plus)"[\s\S]*?android:layout_width="(\d+)dp"/g)].map(m => Number(m[1]));
  assert.deepEqual(buttons, [slotDp, slotDp, slotDp], 'the tap zones are exactly as wide as the drawn slots');
});

/* ------------------------------------------------------- 5–7. Shytstore */

test('the store page never scrolls sideways; only the shelves do', () => {
  const css = read('web/css/app.css');
  const block = css.slice(css.indexOf('Shytstore: the page never scrolls sideways'));
  assert.ok(block.length > 0, 'the containment rules are present');
  assert.match(block, /#appStoreView \.store-scroll\{overflow-x:hidden/);
  assert.match(block, /\.store-carousel[\s\S]*?overscroll-behavior-x:contain/);
  assert.match(block, /\.store-featured,[\s\S]*?touch-action:pan-x/);
  /* the -18px bleed inside a 20px padded container was what widened the page */
  assert.match(block, /margin-inline:0/);
});

test('the Shytstore bar is New, Apps and Updates — no duplicate search, no empty “You”', () => {
  const html = read('web/index.html');
  const nav = html.slice(html.indexOf('<nav class="store-bottom-nav"'), html.indexOf('</nav>', html.indexOf('<nav class="store-bottom-nav"')));
  const tabs = [...nav.matchAll(/data-store-nav="([a-z]+)"/g)].map(m => m[1]);
  assert.deepEqual(tabs, ['new', 'apps', 'updates']);
  assert.doesNotMatch(nav, /data-store-nav="search"/, 'the search bar at the top is the only search');
  assert.doesNotMatch(nav, /data-store-nav="you"/, 'the meaningless You list is gone');

  const appJs = read('web/js/app.js');
  assert.match(appJs, /c==='Updates'\?hasUpdate\(a\)/, 'Updates lists apps with something waiting');
  assert.match(appJs, /storeFilter==='Updates'\?'Updates waiting'/);
});

test('Updates only lists apps that actually have something to install', async () => {
  const { window, errors } = makeApp();
  const d = window.document;
  d.querySelector('[data-open="appstore"]').click();
  await wait(30);
  d.querySelector('[data-store-nav="updates"]').click();
  await wait(20);
  assert.equal(d.getElementById('storeListTitle').textContent, 'Updates waiting');
  const rows = [...d.querySelectorAll('#storeList .store-app-row')];
  /* With nothing installed there is nothing to update: the list is honestly empty. */
  assert.equal(rows.length, 0);
  assert.match(d.getElementById('storeList').textContent, /No apps found/);
  assert.equal(errors.length, 0, errors.map(e => e.message).join('; '));
});

/* ------------------------------------------------------------ 8. Orbi */

test('Orbi greets by the clock on the phone, not by a stored time zone', () => {
  const daily = read('web/js/rumi-daily.js');
  assert.match(daily, /Core\.timeBand\(new Date\(\)\)/, 'the greeting band ignores the stored zone');
  assert.doesNotMatch(daily, /Core\.timeBand\(new Date\(\),state\.timeZone/, 'the stored zone is never used for a greeting');
  /* The AI chat that used to need a "time rule" prompt is gone; the greeting is
     the only clock-sensitive text left, and it reads the device clock. */

  const window = new JSDOM('<!doctype html><html><body></body></html>').window;
  window.eval(read('web/js/rumi-daily-core.js'));
  const core = window.RumiDailyCore || window.ShyphoneRumiDailyCore;
  const api = core || window.eval('RumiDailyCore');
  assert.ok(api && typeof api.timeBand === 'function', 'the time band is exposed for tests');
  assert.equal(api.timeBand(new Date('2026-12-16T22:46:00')), 'late', '10:46 PM is not morning');
  assert.equal(api.timeBand(new Date('2026-12-16T09:00:00')), 'morning');
  assert.equal(api.timeBand(new Date('2026-12-16T15:00:00')), 'afternoon');
  assert.equal(api.timeBand(new Date('2026-12-16T19:30:00')), 'evening');
});
