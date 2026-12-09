// Journal 2: a copy of Journal with its own storage, plus cover text, a default page per
// journal, one-screen Create Page, day-by-day pages and a page number / day mark.
// The page editor lives in journal-editor.js.
(() => {
'use strict';
const root = document.getElementById('journal2View');
const A = window.ShytphoneJournal2Art;
if (!root || !A) return;
const {esc} = A;
const tg = window.Telegram?.WebApp;
const userId = Number(tg?.initDataUnsafe?.user?.id) || 0;
const prefix = userId > 0 ? 'shytphone:user:' + userId + ':' : 'shytphone:guest:';
const store = {
  get: k => localStorage.getItem(prefix + k),
  set: (k, v) => localStorage.setItem(prefix + k, v),
  del: k => localStorage.removeItem(prefix + k),
  json(k, d) { try { return JSON.parse(this.get(k)) ?? d; } catch (_) { return d; } },
};
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const todayKey = () => new Date().toLocaleDateString('en-CA');
const clone = v => JSON.parse(JSON.stringify(v));

// ---- days: Journal 2 books are written one page per day, weeks start on Monday ----
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const parseDay = k => new Date(k + 'T12:00:00');
const dayKey = d => d.toLocaleDateString('en-CA');
const addDays = (k, n) => { const d = parseDay(k); d.setDate(d.getDate() + n); return dayKey(d); };
const mondayOf = k => addDays(k, -((parseDay(k).getDay() + 6) % 7));
const diffDays = (a, b) => Math.round((parseDay(b) - parseDay(a)) / 86400000);
const DAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function dayLabel(k, fmt) {
  const d = parseDay(k), name = DAY_LONG[d.getDay()];
  return fmt === 'long' ? name : fmt === 'date' ? name.slice(0, 3) + ', ' + d.getDate() + ' ' + MONTH_SHORT[d.getMonth()] : name.slice(0, 3);
}

const paths = {
  back: 'M20 12H4m7-7-7 7 7 7', close: 'M6 6l12 12M18 6 6 18', search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm5 12 4 4', dots: 'M12 5v.1M12 12v.1M12 19v.1',
  undo: 'M9 7 5 11l4 4M5 11h9a5 5 0 0 1 0 10h-3', redo: 'm15 7 4 4-4 4m4-4h-9a5 5 0 0 0 0 10h3', grid: 'M5 5h5v5H5zM14 5h5v5h-5zM5 14h5v5H5zM14 14h5v5h-5z',
  newpage: 'M6 3h9l4 4v14H6zM9 14h7m-3.500-3.500v7', gallery: 'M4 4h7v7H4zM15 5h5M15 9h5M4 15h16v5H4z', sticker: 'M12 3a9 9 0 1 0 9 9c-6 0-9-3-9-9Zm9 9-9-9M8.500 14q3.500 3 7 0',
  template: 'M6 3h12v18H6zM9 7h6M9 12h6M9 16h4', draw: 'M4 20c3 0 5-1 5-4l9-11a2 2 0 0 0-3-3L6 13c-3 0-2 5-2 7Z', shape: 'M4 4h7v7H4zM17.500 4a3.500 3.500 0 1 0 .1 0M7.500 13 11 20H4zM14 14h6v6h-6z',
  text: 'M5 6V4h14v2M12 4v16M9 20h6', image: 'M12 3a9 9 0 1 0 9 9M8 9h.1M15 9h.1M4 18l6-5 4 4 3-3 3 3', collection: 'M5 7h14v14H5zM8 3h8M12 11v6m-3-3h6',
  view: 'M9 8H7a4 4 0 0 0 0 8h2m6-8h2a4 4 0 0 1 3 6M8 12h6m1 4 5 5m0-5-5 5', lasso: 'M12 4c5 0 9 2 9 6s-4 6-9 6-9-2-9-6 4-6 9-6ZM7 15c-2 3 1 3 0 6', multiple: 'M8 8h12v12H8zM4 16V4h12', reorder: 'M4 6h12M4 12h12M4 18h12M20 5v14m-2-2 2 2 2-2m-4-8 2-2 2 2',
  trash: 'M4 7h16M9 7V4h6v3M7 7l1 14h8l1-14M10 11v6M14 11v6', copy: 'M7 3h8l4 4v11H7zM4 7v14h11M10 10h6M10 14h6', paste: 'M6 5H4v16h12v-3M8 3h6v4H8zM10 10h10v11H10z', crop: 'M6 3v15h15M3 6h15v15', clock: 'M4 5h16v15H4zM8 3v4M16 3v4M4 10h16M15 14v3h3',
  link: 'M10 14l4-4M8 11l-3 3a4 4 0 0 0 5 5l3-3m3-3 3-3a4 4 0 0 0-5-5l-3 3', move: 'M12 3v18m-5-13 5-5 5 5M7 16l5 5 5-5', opacity: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM6 7l12 11M10 4l10 9', lock: 'M6 11h12v10H6zM9 11V7a3 3 0 0 1 6 0v4', unlock: 'M6 11h12v10H6zM9 11V7a3 3 0 0 1 6-1M12 15v2', store: 'M4 4h16v16H4zM12 8v8M8 12h8',
  edit: 'M4 20l4-1L20 7l-3-3L5 16zM14 7l3 3', group: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M9 9h6v6H9z', ungroup: 'M4 4h9v9H4zM11 11h9v9h-9z', history: 'M4 12a8 8 0 1 0 3-6L4 9m0-5v5h5M12 8v5l3 2', check: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM8 12l3 3 5-6',
  heart: 'M12 20C5 15 3 12 3 9a4.500 4.500 0 0 1 9-1 4.500 4.500 0 0 1 9 1c0 3-2 6-9 11Z', down: 'm6 9 6 6 6-6', left: 'm15 5-7 7 7 7', right: 'm9 5 7 7-7 7', book: 'M5 4h13v16H5zM9 4v16M2 8h5M2 16h5', calendar: 'M4 5h16v15H4zM4 10h16M8 3v4M16 3v4', pen: 'M5 4h14v16H5zM9 15l7-9M9 15v-3', shop: 'M4 10h16l-2-6H6zM6 10v10h12V10M10 20v-5h4v5', gear: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2m0-14-2 2M7 17l-2 2', plus: 'M12 5v14M5 12h14', star: 'M3 6h7l2 2h9v11H3zM12 10l1 3h3l-2.500 2 1 3-2.500-2-2.500 2 1-3-2.500-2h3z', horn: 'M4 10v5h4l9 5V5l-9 5zM8 15l2 6M20 9l2-2M20 15l2 2', rotate: 'M19 12a7 7 0 1 1-3-6m0-4v5h-5',
};
const icon = n => `<svg class="jr-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[n] || ''}"/></svg>`;
const btn = (act, ic, label, extra = '') => `<button type="button" class="jr-iconbtn" data-a="${act}" aria-label="${esc(label)}" ${extra}>${icon(ic)}</button>`;

// ---- data -----------------------------------------------------------------
// The synced array keeps its original shape (id, title, content, date). Books
// and canvas pages add a `kind`. Entries without one are pages written in the
// previous Journal: they are shown in a book and never stripped of old fields.
const J = {entries: [], loaded: false, ready: false, version: 0, generation: 0, busy: false, saving: false, again: false, timer: null, status: '', screen: 'home', stack: [], draft: null};
const LOCAL = 'shytphone-journal2-local-v1', BACKUP = 'shytphone-journal2-conflict-backup-v1';
const LIMIT = 850000;

function call(payload, callback, endpoint = 'claude_journal2') {
  if (!tg?.Serverless?.call) { callback(new Error('Open Shytphone inside Telegram to sync your Journal 2.')); return; }
  try {
    tg.Serverless.call(endpoint, payload, (error, response) => {
      if (response === undefined) { if (error instanceof Error || (error && (error.message || error.error))) { callback(error); return; } response = error; error = null; }
      if (error) { callback(error); return; }
      const result = response?.result ?? response;
      if (result?.error) { callback(new Error(result.error)); return; }
      callback(null, result);
    });
  } catch (error) { callback(error); }
}
function setStatus(s) { J.status = s; const el = root.querySelector('.jr-status'); if (el) el.textContent = s; }
function syncButtons() {
  document.getElementById('journal2SyncResolve').classList.toggle('hidden', !J.loaded || J.ready);
  document.getElementById('journal2SyncBackup').classList.toggle('hidden', !store.get(BACKUP));
}
function load() {
  if (J.busy) return;
  J.busy = true; setStatus('Syncing…');
  call({action: 'load'}, (error, result) => {
    J.busy = false;
    let device = null;
    try { const saved = store.get(LOCAL); if (saved !== null) device = JSON.parse(saved); } catch (_) {}
    // Notebook Studio keeps its own cache; this app never reads or moves it.
    if (error) { J.entries = Array.isArray(device) ? device : []; J.ready = false; setStatus('Device copy · not synced'); }
    else if (Array.isArray(device)) {
      // Unsynced edits are never overwritten, nor uploaded over newer cloud data without asking.
      J.entries = device; J.ready = false; setStatus('Unsynced device copy');
    } else {
      J.ready = true; J.version = Number.isSafeInteger(result?.updatedAt) ? result.updatedAt : 0;
      J.entries = Array.isArray(result?.entries) ? result.entries : []; setStatus('Synced');
    }
    J.loaded = true; syncButtons(); render(); homeWidget();
  });
}
function persist() {
  if (!J.loaded) return;
  J.generation++;
  try { store.set(LOCAL, JSON.stringify(J.entries)); } catch (_) { toast('Device storage is full. Export your journal and remove large images.'); }
  clearTimeout(J.timer); J.timer = setTimeout(flush, 600);
  homeWidget();
}
function flush() {
  if (!J.loaded) return;
  clearTimeout(J.timer); J.timer = null;
  if (J.saving) { J.again = true; return; }
  if (!J.ready) return;
  const snapshot = clone(J.entries), generation = J.generation;
  if (JSON.stringify(snapshot).length > LIMIT || snapshot.length > 500) { setStatus('Too large to sync · saved on this device'); toast('Journal is too large to sync. Remove a photo or drawing.'); return; }
  J.saving = true;
  call({action: 'save', entries: snapshot, expectedUpdatedAt: J.version}, (error, result) => {
    J.saving = false;
    if (error || !result?.ok) {
      J.ready = false; setStatus(result?.conflict ? 'Conflict · device copy kept' : 'Sync failed · device copy kept');
      try { store.set(LOCAL, JSON.stringify(J.entries)); } catch (_) {}
      console.warn('Journal sync failed', error || result);
    } else { J.version = result.updatedAt; if (generation === J.generation) store.del(LOCAL); setStatus('Synced'); }
    syncButtons();
    if (J.again) { J.again = false; flush(); }
  });
}
function resolve() {
  if (J.saving) return;
  const useDevice = confirm('Use Journal from this device? The cloud copy will be backed up on this device before it is replaced.');
  if (!useDevice && !confirm('Use cloud Journal instead? This device copy will be backed up before it is replaced. Cancel keeps both unchanged.')) return;
  const generation = J.generation;
  call({action: 'load'}, (error, result) => {
    if (error || !Array.isArray(result?.entries) || !Number.isSafeInteger(result?.updatedAt)) { alert('Could not load the cloud copy. Nothing was changed.'); return; }
    if (generation !== J.generation || J.screen === 'editor') { alert('A page changed while resolving. Close the editor and try again.'); return; }
    try { store.set(BACKUP, JSON.stringify(useDevice ? result.entries : J.entries)); } catch (_) { alert('Could not save a backup on this device. Nothing was changed.'); return; }
    J.version = result.updatedAt; J.ready = true;
    if (useDevice) { J.generation++; store.set(LOCAL, JSON.stringify(J.entries)); flush(); }
    else { J.entries = result.entries; store.del(LOCAL); setStatus('Synced'); render(); }
    syncButtons();
  });
}

const isBook = e => e?.kind === 'book';
const isDaily = b => !!b?.daily;
// The page number and day printed on every page of a journal (customisable per journal).
const MARK_POS = [['tl', 'Top left'], ['tc', 'Top centre'], ['tr', 'Top right'], ['bl', 'Bottom left'], ['bc', 'Bottom centre'], ['br', 'Bottom right']];
const MARK_COLORS = ['#8c878b', '#1f1d20', '#f2798f', '#2e8bf0', '#6b8f5e', '#ffffff'];
const defaultMark = () => ({on: true, num: true, day: true, fmt: 'short', pos: 'bc', size: 'm', color: '#8c878b'});
const markOf = b => b?.mark?.on ? {...defaultMark(), ...b.mark} : null;

// ---- pages saved by Notebook Studio ----------------------------------------
// That Journal kept `design`, percentage-placed objects and SVG strokes, with
// photos in Telegram storage. Pages are converted for display and rewritten in
// the current shape only when edited.
const isStudio = e => !!e && !e.kind && !!e.design && Array.isArray(e.objects);
function studioPage(e) {
  const d = e.design || {};
  const style = {...defaultStyle(), size: d.size === '9:16' ? '916' : 'a1', orient: d.orientation === 'landscape' ? 'l' : 'p', paper: ({blank: 'blank', dots: 'dots', grid: 'grid'})[d.style] || 'lines', color: /^#[0-9a-f]{6}$/i.test(d.color || '') ? d.color : null};
  const [W, H] = A.pageSize(style), k = W / 360, objects = [];
  const num = (v, fallback) => Number.isFinite(+v) ? +v : fallback;
  const words = (id, text, x, y, w, size, color) => ({id, type: 'text', text, x, y, w, size, color, ...textBox(text, size, w, {})});
  if (e.title && e.title !== 'Untitled page') {
    objects.push({id: 'st-band', type: 'shape', shape: 'rect', fill: '#f7d6df', stroke: 'none', sw: 0, x: 0, y: 0, w: W, h: H * .08, nw: W, nh: H * .08});
    objects.push(words('st-title', String(e.title).toUpperCase(), W * .05, H * .022, W * .9, Math.round(15 * k), '#5b4650'));
  }
  if (String(e.content || '').trim()) objects.push(words('st-content', e.content, W * .05, H * .1, W * .9, Math.round(14 * k), '#24212a'));
  if (e.strokes?.length) {
    const strokes = e.strokes.map(s => {
      const n = (String(s.d || '').match(/-?\d+(\.\d+)?/g) || []).map(Number);
      return {c: s.color, s: Math.max(1, num(s.width, 3) * W / 1000), t: 'pen', p: n.slice(0, n.length - n.length % 2).map((v, i) => Math.round(v * (i % 2 ? H / 1414 : W / 1000)))};
    }).filter(s => s.p.length >= 2);
    objects.push({id: 'st-draw', type: 'draw', x: 0, y: 0, w: W, h: H, nw: W, nh: H, strokes});
  }
  (e.objects || []).forEach((o, i) => {
    const w = num(o.w, 25) * W / 100, h = num(o.h, 14) * H / 100;
    const base = {id: String(o.id || 'st' + i), x: num(o.x, 0) * W / 100, y: num(o.y, 0) * H / 100, w, h, nw: w, nh: h, opacity: num(o.opacity, 1), locked: !!o.locked, link: o.href};
    if (o.type === 'text') objects.push({...base, ...words(base.id, String(o.text || ''), base.x, base.y, w, Math.round(num(o.fontSize, 16) * k), o.color || '#222222')});
    else if (o.type === 'sticker') { const side = num(o.fontSize, 42) * k * 1.15; objects.push({...base, type: 'emoji', ch: String(o.text || '⭐'), w: side, h: side, nw: side, nh: side}); }
    else if (o.type === 'shape') {
      const n = num(o.shape, 0);
      if (n === 5 || n === 7) objects.push({...base, type: 'emoji', ch: n === 5 ? '💜' : '☁️'});
      else objects.push({...base, type: 'shape', shape: ['diamond', 'rounded', 'circle', 'triangle', 'star', '', 'hexagon'][n] || 'rect', fill: o.fill || '#a26bdf', stroke: o.stroke || '#ed7aa4', sw: 5});
    } else if (o.type === 'image' && (o.mediaId || o.src)) objects.push({...base, type: 'image', mediaId: o.mediaId, src: o.mediaId ? '' : o.src, fit: true});
  });
  return {style, objects};
}
const bookOf = p => p.kind === 'page' ? p.bookId : isStudio(p) ? String(p.bookId || 'default') : 'legacy';
function books() {
  const list = J.entries.filter(isBook), known = new Set(list.map(b => b.id));
  // Pages whose book has no record of its own still need a shelf to sit on.
  for (const e of J.entries) {
    if (isBook(e) || known.has(bookOf(e))) continue;
    const id = bookOf(e); known.add(id);
    list.push({id, kind: 'book', title: e.bookName || 'My Journal', cover: Number(e.design?.cover) || 0, category: 'Personal', virtual: true});
  }
  return list;
}

// ---- photos kept in Telegram storage ----------------------------------------
const media = new Map(), wanted = new Set(), asked = new Set();
let mediaTimer = null;
function loadMedia(ids) {
  const missing = [...new Set(ids)].filter(id => id && !media.has(id));
  const batches = [];
  for (let i = 0; i < missing.length; i += 20) batches.push(new Promise(done => {