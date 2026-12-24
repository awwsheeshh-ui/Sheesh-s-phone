import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
function setup() {
  const errors = [];
  const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push(e));
  const dom = new JSDOM('<!doctype html><section id="notesProView"></section>', { url: 'https://app.test', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window; w.document.execCommand = () => false;
  w.Range.prototype.getBoundingClientRect = () => ({ top: 0, bottom: 0, height: 0 });
  for (const file of ['notes-pro-core.js', 'notes-pro-doodle.js', 'notes-pro.js']) w.eval(read('web/js/' + file));
  w.ShytphoneNotesPro.open(); w.document.getElementById('npFab').click();
  const doc = w.document.getElementById('npDoc');
  const range = w.document.createRange(); range.selectNodeContents(doc.firstElementChild); range.collapse(true);
  const sel = w.getSelection(); sel.removeAllRanges(); sel.addRange(range);
  return { dom, w, doc, errors };
}
function transfer(w, type, text) {
  const e = new w.Event(type, { bubbles: true, cancelable: true });
  const data = { files: [], items: [], getData: k => k === 'text/plain' ? text : '' };
  Object.defineProperty(e, type === 'paste' ? 'clipboardData' : 'dataTransfer', { value: data });
  return e;
}
test('Notes Pro pastes and persists multiline Unicode even when execCommand is unavailable', () => {
  const { dom, w, doc, errors } = setup();
  const e = transfer(w, 'paste', 'Hello 👩🏽‍💻\nNext 🌱'); doc.dispatchEvent(e);
  assert.equal(e.defaultPrevented, true); assert.equal(doc.textContent, 'Hello 👩🏽‍💻\nNext 🌱');
  w.ShytphoneNotesPro.close();
  const store = JSON.parse(w.localStorage.getItem('shytphone:guest:shytphone-notes-pro.store'));
  assert.equal(store.notes[0].blocks[0].html, 'Hello 👩🏽‍💻\nNext 🌱');
  assert.equal(errors.length, 0); dom.window.close();
});
test('Notes Pro accepts text drops and does not swallow an unreadable clipboard', () => {
  const { dom, w, doc } = setup();
  const empty = transfer(w, 'paste', ''); doc.dispatchEvent(empty); assert.equal(empty.defaultPrevented, false);
  const drop = transfer(w, 'drop', 'Drop 🌈'); doc.dispatchEvent(drop);
  assert.equal(drop.defaultPrevented, true); assert.equal(doc.textContent, 'Drop 🌈'); dom.window.close();
});
test('Notes Pro imports clipboard images into its existing media store', async () => {
  const { dom, w, doc } = setup();
  w.URL.createObjectURL = () => 'blob:synthetic'; w.URL.revokeObjectURL = () => {};
  w.Image = class { constructor() { this.naturalWidth = 100; this.naturalHeight = 50; } set src(_) { queueMicrotask(() => this.onload()); } };
  w.HTMLCanvasElement.prototype.getContext = () => ({ fillRect() {}, drawImage() {} });
  w.HTMLCanvasElement.prototype.toDataURL = () => 'data:image/jpeg;base64,c3ludGhldGlj';
  const event = new w.Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', { value: { files: [new w.File(['synthetic'], 'image.png', { type: 'image/png' })], items: [], getData: () => '' } });
  doc.dispatchEvent(event); assert.equal(event.defaultPrevented, true);
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.ok(doc.querySelector('.np-img img'));
  w.ShytphoneNotesPro.close();
  const store = JSON.parse(w.localStorage.getItem('shytphone:guest:shytphone-notes-pro.store'));
  const image = store.notes[0].blocks.find(b => b.t === 'img');
  assert.ok(image && w.localStorage.getItem('shytphone:guest:shytphone-notes-pro.media.' + image.mid));
  dom.window.close();
});
test('Notes Pro paste button reads only on activation and saves the inserted text', async () => {
  const { dom, w, doc } = setup();
  let reads = 0;
  w.SheeshNotesClipboard = { read: async () => { reads++; return { files: [], items: [], getData: () => 'Button paste 🎉' }; } };
  assert.equal(reads, 0);
  w.document.querySelector('#npKbar [data-k="paste"]').click();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(reads, 1); assert.equal(doc.textContent, 'Button paste 🎉');
  w.ShytphoneNotesPro.close();
  const store = JSON.parse(w.localStorage.getItem('shytphone:guest:shytphone-notes-pro.store'));
  assert.equal(store.notes[0].blocks[0].html, 'Button paste 🎉');
  dom.window.close();
});
test('Notes Pro pasted links remain clickable after saving and reopening', () => {
  const { dom, w, doc } = setup();
  const event = transfer(w, 'paste', 'See https://example.org/a?q=one&b=2, then http://example.com!');
  doc.dispatchEvent(event);
  assert.equal(event.defaultPrevented, true);
  assert.equal(doc.querySelectorAll('a').length, 2);
  assert.equal(doc.textContent, 'See https://example.org/a?q=one&b=2, then http://example.com!');
  w.ShytphoneNotesPro.close();
  const store = JSON.parse(w.localStorage.getItem('shytphone:guest:shytphone-notes-pro.store'));
  assert.match(store.notes[0].blocks[0].html, /href="https:\/\/example\.org\/a\?q=one&amp;b=2"/);
  w.ShytphoneNotesPro.open(); const id = w.ShytphoneNotesPro.list()[0].id;
  w.ShytphoneNotesPro.openNote(id);
  const anchor = doc.querySelector('a'); assert.ok(anchor);
  let opened; w.open = url => { opened = url; };
  anchor.click(); assert.equal(opened, 'https://example.org/a?q=one&b=2');
  dom.window.close();
});
