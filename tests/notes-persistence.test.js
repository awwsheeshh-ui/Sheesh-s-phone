import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { pbkdf2Sync, randomBytes, webcrypto } from 'node:crypto';
import { JSDOM, VirtualConsole } from 'jsdom';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

/* A minimal stand-in for the native SheeshStorage plugin, with the same method
   names the web layer calls. `db` keeps the visible SQLite-ish state so tests
   can simulate the row being lost while WebView storage survives (or reverse). */
const hashPin = (pin, saltHex, iterations) => pbkdf2Sync(String(pin), Buffer.from(saltHex, 'hex'), iterations, 32, 'sha256').toString('hex');

function createNativeStorage() {
  const state = { pin: null, kv: new Map(), snapshots: new Map(), saves: [] };
  const plugin = {
    async getAllKv() { return { kv: Object.fromEntries(state.kv) }; },
    async setKv({ key, value }) { state.kv.set(key, value); return { ok: true }; },
    async removeKv({ key }) { state.kv.delete(key); return { ok: true }; },
    async loadSnapshot({ feature }) {
      const row = state.snapshots.get(feature);
      return row ? { data: row.data, revision: row.revision, updatedAt: row.updatedAt } : { data: null, revision: 0, updatedAt: 0 };
    },
    async saveSnapshot({ feature, data, revision, updatedAt }) {
      state.snapshots.set(feature, { data, revision, updatedAt });
      state.saves.push({ feature, revision, updatedAt });
      return { ok: true, revision, updatedAt };
    },
    async getNotePinState() { return { configured: !!state.pin, failedAttempts: 0, lockedUntil: 0 }; },
    async createNotePin({ pin }) {
      const salt = randomBytes(16).toString('hex');
      state.pin = { salt, pinHash: hashPin(pin, salt, 120000), iterations: 120000 };
      return { ok: true, configured: true };
    },
    async verifyNotePin({ pin }) {
      if (!state.pin) return { ok: false, retryAfter: 0 };
      return { ok: hashPin(pin, state.pin.salt, state.pin.iterations) === state.pin.pinHash, retryAfter: 0 };
    },
    async changeNotePin() { return { ok: true, configured: true }; },
    async resetNotePin() { state.pin = null; return { ok: true, configured: false }; },
    async restoreNotePin({ salt, pinHash, iterations }) {
      state.pin = { salt, pinHash, iterations };
      return { ok: true, configured: true };
    }
  };
  return { plugin, state };
}

function createNativeWindow({ nativeStorage, deferPlugins = false } = {}) {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', err => errors.push(err));
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://localhost/', runScripts: 'outside-only', virtualConsole });
  const { window } = dom;
  const storage = nativeStorage || createNativeStorage();
  // Give the page real WebCrypto so its PBKDF2 matches what the fake SQLite row verifies.
  Object.defineProperty(window, 'crypto', { value: webcrypto, configurable: true });
  window.TextEncoder = globalThis.TextEncoder;
  window.TextDecoder = globalThis.TextDecoder;
  // deferPlugins simulates Capacitor injecting its bridge a few hundred ms late.
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: deferPlugins ? {} : { SheeshStorage: storage.plugin } };
  vm.runInContext(read('web/js/platform-bridge.js'), dom.getInternalVMContext(), { filename: 'web/js/platform-bridge.js' });
  return { dom, window, state: storage.state, errors };
}

const callLocal = (win, endpoint, input) => new Promise((resolve, reject) => {
  win.Telegram.WebApp.Serverless.call(endpoint, input, (err, res) => {
    if (err) reject(err); else resolve(res?.result ?? res);
  });
});

const PIN_KEY = 'shytphone:user:1:sheeshphone-note-settings-v1';
const NOTES_SNAPSHOT_KEY = 'shytphone:user:1:sheeshphone:snapshot:notes';

test('Secret Notes passcode is mirrored into durable storage when it is created', async () => {
  const { dom, window, state } = createNativeWindow();
  const created = await callLocal(window, 'note_settings', { action: 'create', pin: '2468' });
  assert.equal(created.ok, true);

  const mirror = JSON.parse(window.localStorage.getItem(PIN_KEY) || 'null');
  assert.ok(mirror?.salt && mirror?.pinHash, 'a PBKDF2 mirror is kept for recovery');
  assert.equal(mirror.iterations, 120000);
  assert.equal(JSON.stringify(mirror).includes('2468'), false, 'the passcode itself is never stored');

  assert.ok(state.pin, 'the SQLite row exists too');
  assert.equal(state.pin.pinHash, mirror.pinHash, 'both copies describe the same passcode');
  dom.window.close();
});

test('Secret Notes passcode survives losing the SQLite row (mirror restores it)', async () => {
  const { dom, window, state } = createNativeWindow();
  await callLocal(window, 'note_settings', { action: 'create', pin: '2468' });
  state.pin = null; // simulate the note_pin_settings row disappearing on update

  const status = await callLocal(window, 'note_settings', { action: 'status' });
  assert.equal(status.configured, true, 'the passcode is reported as configured again');
  assert.ok(state.pin && state.pin.salt, 'the SQLite row was restored from the mirror');
  assert.equal((await callLocal(window, 'note_settings', { action: 'verify', pin: '2468' })).ok, true, 'the old passcode still unlocks');
  dom.window.close();
});

test('Secret Notes passcode survives a WebView storage reset (SQLite row is authoritative)', async () => {
  const { dom, window, state } = createNativeWindow();
  await callLocal(window, 'note_settings', { action: 'create', pin: '1357' });
  const keepPin = state.pin;

  // Everything the WebView owned is gone; only the native row is left.
  window.localStorage.removeItem(PIN_KEY);

  const status = await callLocal(window, 'note_settings', { action: 'status' });
  assert.equal(status.configured, true);
  assert.equal(state.pin, keepPin, 'the surviving SQLite row is not overwritten');
  assert.equal((await callLocal(window, 'note_settings', { action: 'verify', pin: '1357' })).ok, true);
  dom.window.close();
});

test('resetting the passcode clears both copies', async () => {
  const { dom, window, state } = createNativeWindow();
  await callLocal(window, 'note_settings', { action: 'create', pin: '2468' });
  const reset = await callLocal(window, 'note_settings', { action: 'reset' });
  assert.equal(reset.ok, true);
  assert.equal(window.localStorage.getItem(PIN_KEY), null);
  assert.equal(state.pin, null);
  assert.equal((await callLocal(window, 'note_settings', { action: 'status' })).configured, false);
  dom.window.close();
});

test('notes load heals a stale native snapshot from the newer WebView copy', async () => {
  const { dom, window, state } = createNativeWindow();
  const localNotes = [{ id: 'n2', title: 'Kept after update', content: 'secret body', secret: true, updated: 200 }];
  window.localStorage.setItem(NOTES_SNAPSHOT_KEY, JSON.stringify({ data: localNotes, revision: 7, updatedAt: 9000 }));
  state.snapshots.set('notes', { data: JSON.stringify([]), revision: 1, updatedAt: 100 });

  const res = await callLocal(window, 'notes', { action: 'load' });
  assert.equal(res.notes.length, 1);
  assert.equal(res.notes[0].title, 'Kept after update');
  const healed = JSON.parse(state.snapshots.get('notes').data);
  assert.equal(healed.length, 1, 'the newer copy is written back to SQLite');
  assert.equal(healed[0].id, 'n2');
  dom.window.close();
});

test('notes load prefers SQLite when the WebView copy is older', async () => {
  const { dom, window, state } = createNativeWindow();
  const nativeNotes = [{ id: 'n1', title: 'From SQLite', content: '', secret: false, updated: 50 }];
  window.localStorage.setItem(NOTES_SNAPSHOT_KEY, JSON.stringify({ data: [], revision: 1, updatedAt: 10 }));
  state.snapshots.set('notes', { data: JSON.stringify(nativeNotes), revision: 4, updatedAt: 5000 });

  const res = await callLocal(window, 'notes', { action: 'load' });
  assert.equal(res.notes.length, 1);
  assert.equal(res.notes[0].title, 'From SQLite');
  const mirrored = JSON.parse(window.localStorage.getItem(NOTES_SNAPSHOT_KEY));
  assert.equal(mirrored.data[0].title, 'From SQLite', 'the WebView mirror is refreshed from SQLite');
  dom.window.close();
});

test('the note editor has an explicit Save button for Notes and Secret Notes', () => {
  const html = read('web/index.html');
  const editor = html.slice(html.indexOf('id="noteEditor"'), html.indexOf('id="editorBody"'));
  assert.match(editor, /id="editorSave"/, 'the shared note editor ships a Save button');
  assert.match(editor, />Save</, 'the button is labelled');
  // The same editor is used in Secret Notes mode, so one control covers both.
  const app = read('web/js/app.js');
  assert.match(app, /editorSaveButton\?\.addEventListener\('click', saveNoteFromButton\)/, 'Save is wired up');
  assert.match(app, /notesSecretMode \? 'Secret note saved on this device\.' : 'Note saved\.'/, 'the acknowledgement covers secret notes too');
});

test('the Shyt Lyf goal detail keeps its Overview / Tasks capsule', () => {
  const css = read('web/css/app.css');
  const hideRule = css.split('\n').filter(line => line.includes('.lg-floating-nav') && line.includes('display:none')).join('\n');
  assert.equal(/lg-detail-scroll[^\n]*\.lg-floating-nav/.test(hideRule), false, 'the capsule is not hidden on the goal detail page');
  assert.match(css, /:has\(#lyfPanel \.lg-detail-scroll\) #lyfPanel>#goalsView \.lg-floating-nav\{display:flex!important\}/, 'and it is explicitly shown with the :has() specificity that used to hide it');
});

test('the Save button stores the note and acknowledges it for Notes and Secret Notes', async () => {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', err => errors.push(err));
  const dom = new JSDOM(read('web/index.html'), { url: 'https://shytphone.test/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole });
  const { window } = dom;
  window.Telegram = {
    WebApp: {
      initDataUnsafe: { user: { id: 123 } }, ready() {}, expand() {},
      BackButton: { show() {}, hide() {}, onClick() {} }, showAlert() {},
      Serverless: {
        call(name, input, cb) {
          if (name === 'notes') cb(null, { notes: [], updatedAt: 0 });
          else if (name === 'preferences') cb(null, { data: null, revision: 0 });
          else cb(null, { ok: true });
        }
      }
    }
  };
  window.confirm = () => true;
  window.alert = () => {};
  // jsdom has no innerText; the editor reads it, so emulate the browser property.
  Object.defineProperty(window.HTMLElement.prototype, 'innerText', {
    configurable: true,
    get() { return this.textContent; },
    set(value) { this.textContent = value; }
  });
  // Exercise the retained legacy editor in isolation; production shortcuts redirect to Notes Pro.
  for (const file of ['launcher', 'app']) {
    let source = read(`web/js/${file}.js`);
    if (file === 'app') source = source.replace("notes: 'notesPro'", "notes: 'notes'").replace("    if (name === 'notesPro') {", "    if (name === 'notes') { notesView?.classList.remove('hidden'); loadNotesFromCloud(); }\n    if (name === 'notesPro') {");
    window.eval(source);
  }

  const d = window.document;
  const legacyButton = d.createElement('button'); legacyButton.dataset.open = 'notes'; d.body.appendChild(legacyButton);
  legacyButton.click();
  await new Promise(resolve => setImmediate(resolve));
  d.getElementById('notesFab').click();

  const title = d.getElementById('editorTitle');
  const content = d.getElementById('editorContent');
  title.textContent = 'Grocery run';
  content.textContent = 'Milk and oats';
  title.dispatchEvent(new window.Event('input', { bubbles: true }));
  content.dispatchEvent(new window.Event('input', { bubbles: true }));
  const range = d.createRange(); range.selectNodeContents(content); range.collapse(false);
  const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range);
  const paste = new window.Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(paste, 'clipboardData', { value: { files: [], items: [], getData: () => ' 🌱' } });
  content.dispatchEvent(paste);
  assert.equal(paste.defaultPrevented, true);
  assert.equal(content.textContent, 'Milk and oats 🌱');
  const pasteLink = new window.Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(pasteLink, 'clipboardData', { value: { files: [], items: [], getData: () => ' https://example.org/path?q=1&b=2.' } });
  content.dispatchEvent(pasteLink);
  assert.equal(content.querySelector('a')?.getAttribute('href'), 'https://example.org/path?q=1&b=2');
  assert.ok(content.textContent.endsWith('.'));


  const save = d.getElementById('editorSave');
  assert.ok(save, 'Save button exists in the editor');
  save.click();
  assert.equal(save.textContent, 'Saved', 'the button acknowledges the save');
  assert.match(d.getElementById('notesStatus').textContent, /Note saved/, 'and the status line says so');

  d.getElementById('editorBack').click();
  assert.match(d.getElementById('notesGrid').textContent, /Grocery run/, 'the note is in the list');
  d.querySelector('#notesGrid .note-card').click();
  assert.equal(content.querySelector('a')?.getAttribute('href'), 'https://example.org/path?q=1&b=2', 'link survives saving and reopening');
  assert.equal(errors.length, 0, errors.map(e => e.message).join('; '));
  dom.window.close();
});

test('data written before the native bridge appears is adopted once it does', async () => {
  const { dom, window, state } = createNativeWindow({ deferPlugins: true });
  const saved = await callLocal(window, 'todos', { action: 'save', data: [{ id: 't1', text: 'Written pre-bridge' }], revision: 0 });
  assert.equal(saved.ok, true);
  assert.equal(state.snapshots.size, 0, 'nothing reached SQLite yet — the bridge is not there');

  // Capacitor finishes injecting the plugin; the bridge retries and adopts.
  window.Capacitor.Plugins = { SheeshStorage: createNativeStorage().plugin };
  const late = window.Capacitor.Plugins.SheeshStorage;
  const lateState = [];
  const origSave = late.saveSnapshot;
  late.saveSnapshot = arg => { lateState.push(arg); return origSave(arg); };

  await new Promise(resolve => setTimeout(resolve, 60));
  assert.ok(lateState.some(s => s.feature === 'todos'), 'the pre-bridge snapshot is pushed into SQLite');
  assert.match(lateState.find(s => s.feature === 'todos').data, /Written pre-bridge/);

  const reload = await callLocal(window, 'todos', { action: 'load' });
  assert.equal(reload.data[0].text, 'Written pre-bridge');
  dom.window.close();
});

test('Notes conflict recovery is automatic and no conflict or lock buttons remain visible',()=>{
  const html=read('web/index.html'),app=read('web/js/app.js');
  assert.doesNotMatch(html,/notesSyncResolve|notesSyncBackup|notesSecretBtn|secretPinModal/);
  assert.match(app,/function mergeNotesCopies\(cloudCopy,deviceCopy\)/);
  assert.match(app,/notes=mergeNotesCopies\(latest\.notes,latestLocal\)/);
  assert.doesNotMatch(app,/notesSyncResolve|notesSyncBackup/);
  assert.doesNotMatch(app,/ShytphoneNotifications\?\.notify\(\{app:'Notes'/);
});

test('Secret Notes opens the existing Omnitrix lock instead of a Notes PIN form',()=>{
  const html=read('web/index.html'),app=read('web/js/app.js'),access=read('web/js/access.js');
  assert.doesNotMatch(html,/secretPinForm|secretPinInput|Secret Notes Passcode/);
  assert.match(app,/window\.ShytphoneOmnitrix\?\.unlock/);
  assert.match(access,/window\.ShytphoneOmnitrix=Object\.freeze\(\{unlock:unlockForSecretNotes,status:/);
  assert.match(access,/action:'status'/);
  assert.match(access,/showLock\(\)/);
});

test('note images use compact thumbnails and an uncropped dismissible viewer',()=>{
  const app=read('web/js/app.js');
  assert.match(app,/width:96px;height:88px/);
  assert.match(app,/function openNoteImageViewer\(src,alt\)/);
  assert.match(app,/max-width:96vw;max-height:92vh;object-fit:contain/);
  assert.match(app,/if\(e\.target===viewer\)close\(\)/);
  assert.match(app,/noteImageViewer\.remove\(\);return true/);
});

test('keyboard shell enables Android spellcheck, autocorrect and autocomplete on focused text entry',()=>{
  const shell=read('web/js/keyboard-shell.js');
  assert.match(shell,/setAttribute\('spellcheck','true'\)/);
  assert.match(shell,/setAttribute\('autocorrect','on'\)/);
  assert.match(shell,/setAttribute\('autocomplete','on'\)/);
  assert.match(shell,/prepareTextEntry\(document\.activeElement\)/);
});
