import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const read = p => readFileSync(new URL('../web/js/' + p, import.meta.url), 'utf8');
const KEY = 'shytphone:guest:shytphone-notes-pro.store';
function setup(initial) {
  const dom = new JSDOM('<section id="notesProView"></section>', { url: 'https://app.test', runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  if (initial) w.localStorage.setItem(KEY, JSON.stringify(initial));
  for (const f of ['notes-pro-core.js', 'notes-pro-doodle.js', 'notes-pro.js']) w.eval(read(f));
  w.ShytphoneNotesPro.open();
  return { dom, w, store: () => JSON.parse(w.localStorage.getItem(KEY)) };
}
const wait = ms => new Promise(r => setTimeout(r, ms));
async function hold(w) {
  const e = new w.Event('pointerdown', { bubbles: true }); Object.defineProperty(e, 'button', { value: 0 });
  w.document.getElementById('npH1').dispatchEvent(e); await wait(700);
}
function settings(w) {
  w.document.getElementById('npLMore').click();
  w.document.querySelector('[data-m="settings"]').click();
}

test('legacy secret import is isolated and locked; disabling requires an unlock', async t => {
  const { dom, w, store } = setup(); t.after(() => dom.window.close());
  let unlocks = 0; let allow = false;
  w.ShytphoneOmnitrix = { unlock: async () => { unlocks++; if (!allow) throw Error('Denied'); } };
  w.ShytphoneNotesPro.migrateLegacy([{ id: 's', title: 'Private', content: 'secret body', secret: true }, { id: 'p', title: 'Public', content: 'normal' }]);
  assert.equal(store().settings.secretLock, true);
  assert.equal(store().notes.find(n => n.id === 'legacy-s').secret, true);
  assert.deepEqual(Array.from(w.ShytphoneNotesPro.list(), n => n.title), ['Public']);
  assert.doesNotMatch(w.document.getElementById('npList').textContent, /Private|secret body/);
  assert.equal(w.ShytphoneNotesPro.openNote('legacy-s'), false, 'public API cannot bypass the secret gate');
  await hold(w); assert.equal(unlocks, 1); assert.doesNotMatch(w.document.getElementById('npList').textContent, /Private/);
  settings(w); w.document.querySelector('[data-s="secretLock"]').click(); await wait(0);
  assert.equal(unlocks, 2); assert.equal(store().settings.secretLock, true);
  allow = true; w.document.querySelector('[data-s="secretLock"]').click(); await wait(0);
  assert.equal(unlocks, 3); assert.equal(store().settings.secretLock, false);
  w.ShytphoneNotesPro.close(); w.ShytphoneNotesPro.open(); assert.equal(store().settings.secretLock, false);
});

test('existing imported private notes and trash acquire the guard once without changing data', t => {
  const initial = { notes: [], trash: [{ id: 'legacy-5', secret: true, blocks: [{ t: 'h1', html: 'Old secret' }], deleted: Date.now() }], settings: { secretLock: false, imported: ['legacy-5'] } };
  const { dom, store } = setup(initial); t.after(() => dom.window.close());
  assert.equal(store().settings.secretLock, true); assert.equal(store().settings.legacySecretGuard, true);
  assert.equal(store().trash[0].blocks[0].html, 'Old secret');
});
