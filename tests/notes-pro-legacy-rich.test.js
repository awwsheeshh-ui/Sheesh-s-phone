import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
const read = p => readFileSync(new URL('../web/js/' + p, import.meta.url), 'utf8');
const KEY = 'shytphone:guest:shytphone-notes-pro.store';
const IMAGE = 'data:image/png;base64,aGVsbG8=';
function setup(initial) {
  const dom = new JSDOM('<section id="notesProView"></section>', { url:'https://app.test', runScripts:'outside-only', pretendToBeVisual:true });
  const w = dom.window;
  if (initial) w.localStorage.setItem(KEY, JSON.stringify(initial));
  for (const f of ['notes-pro-core.js','notes-pro-doodle.js','notes-pro.js']) w.eval(read(f));
  w.ShytphoneNotesPro.open();
  return { dom, w, store: () => JSON.parse(w.localStorage.getItem(KEY)) };
}
const legacy = { id:'n1', title:'Holiday', content:`<div>Hello <b>bold 🌱</b> <a href="https://example.org/a?x=1&amp;y=2" onclick="evil()">link</a></div><div><span class="note-img-wrap"><img src="${IMAGE}"></span></div><ul><li>First</li><li><i>Second</i></li></ul><div class="note-check done"><span class="note-check-box"></span><span class="note-check-text">Task</span></div>`, updated:10, created:5, pinned:true, archived:true };
test('new legacy import keeps safe formatting, links, images, lists, checklist and archive', t => {
  const {dom,w,store}=setup(); t.after(()=>dom.window.close());
  const original=JSON.stringify([legacy]); w.localStorage.setItem('shytphone:guest:shytphone-notes-v1',original);
  w.ShytphoneNotesPro.migrateLegacy([legacy]);
  const s=store(), n=s.notes[0];
  assert.equal(n.id,'legacy-n1'); assert.equal(n.notebook,'legacy-archive'); assert.equal(n.pinned,true);
  assert.ok(s.notebooks.some(nb=>nb.name==='Imported archive'));
  const text=n.blocks.map(b=>b.html||'').join(' ');
  assert.match(text,/<b>bold 🌱<\/b>/); assert.match(text,/href="https:\/\/example.org\/a\?x=1&amp;y=2"/);
  assert.doesNotMatch(text,/onclick|evil/);
  assert.deepEqual(Array.from(n.blocks.filter(b=>b.t==='ul'),b=>b.html),['First','<i>Second</i>']);
  assert.equal(n.blocks.find(b=>b.t==='todo').done,true);
  const img=n.blocks.find(b=>b.t==='img'); assert.equal(JSON.parse(w.localStorage.getItem('shytphone:guest:shytphone-notes-pro.media.'+img.mid)).src,IMAGE);
  assert.equal(w.localStorage.getItem('shytphone:guest:shytphone-notes-v1'),original);
  w.ShytphoneNotesPro.migrateLegacy([legacy]); assert.equal(store().notes.length,1);
  w.ShytphoneNotesPro.close(); w.ShytphoneNotesPro.open(); assert.equal(w.ShytphoneNotesPro.openNote('legacy-n1'),true);
  assert.equal(w.document.querySelector('#npDoc .np-img img').getAttribute('src'),IMAGE);
});
test('previous lossy import gains one separately labelled copy without overwriting edits', t => {
  const initial={notes:[{id:'legacy-n1',blocks:[{t:'h1',html:'My edited title'},{t:'p',html:'My edits'}],updated:50}],settings:{imported:['legacy-n1']}};
  const {dom,w,store}=setup(initial);t.after(()=>dom.window.close());
  w.ShytphoneNotesPro.migrateLegacy([legacy]); let s=store();
  assert.equal(s.notes.length,2);assert.equal(s.notes.find(n=>n.id==='legacy-n1').blocks[1].html,'My edits');
  const recovered=s.notes.find(n=>n.id==='legacy-recovered-n1');assert.match(recovered.blocks[0].html,/recovered original/);assert.ok(recovered.blocks.some(b=>b.t==='img'));
  w.ShytphoneNotesPro.migrateLegacy([legacy]);w.ShytphoneNotesPro.close();w.ShytphoneNotesPro.open();w.ShytphoneNotesPro.migrateLegacy([legacy]);
  assert.equal(store().notes.length,2);
});
test('storage failure leaves source intact and does not mark a partial import as complete', t => {
  const {dom,w,store}=setup();t.after(()=>dom.window.close());
  const original=JSON.stringify([legacy]); w.localStorage.setItem('shytphone:guest:shytphone-notes-v1',original);
  const set=w.Storage.prototype.setItem;let fail=true;
  w.Storage.prototype.setItem=function(k,v){if(fail && k.includes('notes-pro.media.')) throw new Error('quota');return set.call(this,k,v)};
  w.ShytphoneNotesPro.migrateLegacy([legacy]);
  assert.equal(w.localStorage.getItem('shytphone:guest:shytphone-notes-v1'),original); assert.equal(w.localStorage.getItem(KEY),null);
  fail=false;w.ShytphoneNotesPro.migrateLegacy([legacy]);assert.ok(store().notes[0].blocks.some(b=>b.t==='img'));
});
test('recovering a secret note remains gated and never appears through public APIs', t => {
  const initial={notes:[{id:'legacy-n1',secret:true,blocks:[{t:'h1',html:'Edited'}]}],settings:{imported:['legacy-n1'],secretLock:false,legacySecretGuard:true}};
  const {dom,w,store}=setup(initial);t.after(()=>dom.window.close());w.ShytphoneNotesPro.migrateLegacy([{...legacy,secret:true}]);
  assert.equal(store().settings.secretLock,true);assert.equal(store().notes.find(n=>n.id==='legacy-recovered-n1').secret,true);
  assert.equal(w.ShytphoneNotesPro.list().length,0);assert.equal(w.ShytphoneNotesPro.openNote('legacy-recovered-n1'),false);
});


test('prior plain-text archive imports retain edits and get an archived recovery copy', t => {
  const initial={notes:[{id:'legacy-a',blocks:[{t:'h1',html:'Edited title'}]}],settings:{imported:['legacy-a']}};
  const {dom,w,store}=setup(initial);t.after(()=>dom.window.close());
  w.ShytphoneNotesPro.migrateLegacy([{id:'a',title:'Old archive',content:'plain',archived:true}]);
  assert.equal(store().notes.find(n=>n.id==='legacy-a').blocks[0].html,'Edited title');
  assert.equal(store().notes.find(n=>n.id==='legacy-recovered-a').notebook,'legacy-archive');
});
