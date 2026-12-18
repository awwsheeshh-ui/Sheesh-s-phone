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
    const part = missing.slice(i, i + 20);
    call({action: 'get', ids: part}, (error, result) => {
      for (const item of result?.items || []) {
        media.set(item.id, item.dataUrl);
        document.querySelectorAll(`image[data-media="${Number(item.id)}"]`).forEach(el => el.setAttribute('href', safeSrc(item.dataUrl)));
      }
      // Anything that failed can be asked for again the next time it is drawn.
      part.forEach(id => asked.delete(id));
      done();
    }, 'journal_media');
  }));
  return Promise.all(batches);
}
function mediaSrc(id) {
  if (media.has(id)) return media.get(id);
  if (!asked.has(id)) {
    asked.add(id); wanted.add(id);
    if (!mediaTimer) mediaTimer = setTimeout(() => { mediaTimer = null; const ids = [...wanted]; wanted.clear(); loadMedia(ids); }, 30);
  }
  return '';
}
// New photos go to Telegram storage; if that fails they stay inside the page.
function storeImage(dataUrl, done) {
  if (!tg?.Serverless?.call) { done({src: dataUrl}); return; }
  toast('Saving photo…');
  call({action: 'upload', dataUrl}, (error, result) => {
    if (error || !result?.id) { done({src: dataUrl}); return; }
    media.set(result.id, dataUrl); done({mediaId: result.id, src: ''});
  }, 'journal_media');
}

// Unsynced work left on this device by Notebook Studio is offered, never dropped.
function studioPages(list) {
  return list.map(p => ({...p, objects: (p.objects || []).map(o => {
    if (!o.mediaId) return o;
    if (o.src) media.set(o.mediaId, o.src);
    const copy = {...o}; delete copy.src; return copy;
  })}));
}
const signature = p => JSON.stringify([p.title || '', [p.content, ...(p.objects || []).map(o => o.type === 'text' ? o.text : '')].join('').replace(/\s+/g, ''), (p.objects || []).filter(o => o.type !== 'text').map(o => [o.type, Math.round(o.x || 0), Math.round(o.y || 0)]), (p.strokes || []).length]);

const getBook = id => books().find(b => b.id === id);
const pagesOf = id => J.entries.filter(e => !isBook(e) && bookOf(e) === id).sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || String(a.day || a.date).localeCompare(String(b.day || b.date)));
const defaultStyle = () => ({size: '916', format: 'single', orient: 'p', paper: 'blank', color: null, book: 0, bg: null, sheet: null, template: null});
// Every new page of a journal starts from the journal's default page.
const defaultOf = id => { const b = J.entries.find(e => e.id === id && isBook(e)); return b?.defaultPage ? {...defaultStyle(), ...clone(b.defaultPage)} : defaultStyle(); };
// A day with no writing yet is only a draft: it is saved once something is added.
function dayPage(bookId, day) {
  const found = J.entries.find(e => e.kind === 'page' && e.bookId === bookId && e.day === day);
  if (found) { if (J.draft && J.draft.id !== found.id) J.draft = null; return found; }
  if (J.draft && J.draft.bookId === bookId && J.draft.day === day) return J.draft;
  J.draft = {id: uid(), kind: 'page', bookId, day, title: '', content: '', date: day, updatedAt: Date.now(), page: {style: defaultOf(bookId), objects: []}};
  return J.draft;
}

function legacyPage(e) {
  const style = {...defaultStyle(), paper: 'lines', color: ({rose: '#fdecec', lavender: '#f8ebf7', sage: '#eef5e8', ocean: '#dcf0f8', cream: '#fff8ea'})[e.theme] || '#fff8ea'};
  const objects = [];
  const text = [e.date + (e.mood ? '  ' + e.mood : ''), e.content || e.title || '', e.tags?.length ? '#' + e.tags.join(' #') : ''].filter(Boolean).join('\n\n');
  const size = Math.round((Number(e.fontSize) || 16) * 2.2);
  objects.push({id: 'old-text', type: 'text', text, x: 70, y: 70, w: 760, size, color: '#222', ...textBox(text, size, 760, {})});
  if (e.sketch) objects.push({id: 'old-sketch', type: 'image', src: '@sketch', x: 50, y: 980, w: 800, h: 285, nw: 800, nh: 285});
  if (e.attachment?.dataUrl && /^data:image\//.test(e.attachment.dataUrl)) objects.push({id: 'old-image', type: 'image', src: '@attachment', x: 220, y: 1290, w: 460, h: 280, nw: 460, nh: 280});
  (e.moodStickers || []).forEach((s, i) => objects.push({id: 'old-mood' + i, type: 'emoji', ch: s.emoji, x: (s.x || 10) * 9 - 45, y: (s.y || 10) * 16 - 45, w: 100, h: 100, nw: 100, nh: 100}));
  return {style, objects};
}
// Notebook Studio kept some of a page's writing inside its text boxes.
const wordsOf = p => isStudio(p) ? [p.content, ...p.objects.filter(o => o.type === 'text').map(o => o.text)].filter(Boolean).join('\n') : p.content || '';
const pageData = entry => entry.page || (isStudio(entry) ? studioPage(entry) : legacyPage(entry));

function textBox(text, size, width, o) {
  const lines = wrap(text, size, width, o);
  const h = Math.max(1, lines.length) * size * 1.3 + 8;
  return {h, nw: width, nh: h};
}
let measureCtx;
function measure(s, size, o) {
  if (measureCtx === undefined) { try { measureCtx = /jsdom/i.test(navigator.userAgent) ? null : document.createElement('canvas').getContext('2d'); } catch (_) { measureCtx = null; } }
  if (!measureCtx) return s.length * size * .55;
  measureCtx.font = `${o.i ? 'italic ' : ''}${o.b === false ? 400 : 600} ${size}px ${o.font || 'system-ui,sans-serif'}`;
  return measureCtx.measureText(s).width;
}
function wrap(text, size, width, o) {
  const out = [];
  for (const para of String(text).split('\n')) {
    let lineText = '';
    for (let word of para.split(' ')) {
      const next = lineText ? lineText + ' ' + word : word;
      if (measure(next, size, o) <= width - 8) { lineText = next; continue; }
      if (lineText) out.push(lineText);
      while (word.length > 1 && measure(word, size, o) > width - 8) { let n = word.length - 1; while (n > 1 && measure(word.slice(0, n), size, o) > width - 8) n--; out.push(word.slice(0, n)); word = word.slice(n); }
      lineText = word;
    }
    out.push(lineText);
  }
  return out;
}

const safeColor = (c, d) => /^(#[0-9a-f]{3,8}|none)$/i.test(c || '') ? c : d;
const safeSrc = s => /^data:image\/(png|jpe?g|webp|gif);base64,[a-z0-9+/=]+$/i.test(s || '') ? s : '';
function strokeMarkup(s) {
  const p = s.p; let d = `M${p[0]} ${p[1]}`;
  if (p.length < 6) d += `L${p[p.length - 2] + .1} ${p[p.length - 1]}`;
  else { for (let i = 2; i < p.length - 2; i += 2) d += `Q${p[i]} ${p[i + 1]} ${(p[i] + p[i + 2]) / 2} ${(p[i + 1] + p[i + 3]) / 2}`; d += `L${p[p.length - 2]} ${p[p.length - 1]}`; }
  return `<path d="${d}" fill="none" stroke="${safeColor(s.c, '#111')}" stroke-width="${+s.s || 3}" stroke-linecap="round" stroke-linejoin="round" opacity="${s.t === 'pencil' ? .55 : s.t === 'marker' ? .8 : 1}"/>`;
}
function objectInner(o, entry) {
  const W = o.nw || o.w, H = o.nh || o.h;
  if (o.type === 'emoji') return `<text x="${W / 2}" y="${H * .82}" font-size="${H * .86}" text-anchor="middle" style="filter:drop-shadow(0 0 3px #fff) drop-shadow(2px 3px 2px #0003)">${esc(o.ch)}</text>`;
  if (o.type === 'badge') return A.rect(3, 3, W - 6, H - 6, safeColor(o.color, '#bfe3f5'), 'rx="26" stroke="#fff" stroke-width="7"') + A.txt(W / 2, H / 2 + 9, o.label, Math.min(30, W / o.label.length * 1.55), o.color === '#bfe3f5' || o.color === '#cfeaf0' ? '#234' : '#fff', 'text-anchor="middle" font-weight="700"');
  if (o.type === 'cal') return A.calendarMarkup(o);
  if (o.type === 'shape') return A.shapeMarkup({...o, fill: safeColor(o.fill, 'none'), stroke: safeColor(o.stroke, '#111')}, W, H);
  if (o.type === 'draw') return `<g>${(o.strokes || []).map(strokeMarkup).join('')}</g>`;
  if (o.type === 'image') {
    const src = o.mediaId ? mediaSrc(o.mediaId) : o.src === '@sketch' ? entry?.sketch : o.src === '@attachment' ? entry?.attachment?.dataUrl : o.src;
    return `<image ${o.mediaId ? `data-media="${Number(o.mediaId)}"` : ''} href="${safeSrc(src)}" width="${W}" height="${H}" preserveAspectRatio="${o.fit ? 'xMidYMid meet' : 'none'}"/>`;
  }
  if (o.type === 'paper') return A.pageBackground(o.style, W, H);
  if (o.type === 'text') {
    const lines = wrap(o.text, o.size, W, o), lh = o.size * 1.3, deco = [o.u && 'underline', o.s && 'line-through'].filter(Boolean).join(' ');
    return (o.hl ? lines.map((l, i) => l ? A.rect(2, 6 + i * lh, measure(l, o.size, o) + 6, lh - 4, '#fff27a') : '').join('') : '') +
      `<text font-size="${+o.size}" fill="${safeColor(o.color, '#111')}" style="font-family:${esc(o.font || 'system-ui,sans-serif')};white-space:pre" font-weight="${o.b === false ? 400 : 600}" font-style="${o.i ? 'italic' : 'normal'}" text-decoration="${deco}">${lines.map((l, i) => `<tspan x="4" y="${4 + o.size + i * lh}">${esc(l)}</tspan>`).join('')}</text>`;
  }
  return '';
}
function objectMarkup(o, entry, interactive) {
  const vb = o.vb || [0, 0, o.nw || o.w, o.nh || o.h];
  return `<g ${interactive ? `data-oid="${esc(o.id)}"` : ''} transform="translate(${o.x + o.w / 2} ${o.y + o.h / 2}) rotate(${+o.rot || 0})" opacity="${o.opacity ?? 1}">` +
    `<svg x="${-o.w / 2}" y="${-o.h / 2}" width="${Math.max(1, o.w)}" height="${Math.max(1, o.h)}" viewBox="${vb.map(Number).join(' ')}" preserveAspectRatio="none" overflow="${o.vb ? 'hidden' : 'visible'}">${objectInner(o, entry)}</svg>` +
    (interactive ? `<rect class="jr-hit" x="${-o.w / 2}" y="${-Math.max(o.h, 30) / 2}" width="${o.w}" height="${Math.max(o.h, 30)}" fill="transparent"/>` : '') + '</g>';
}
function bookRecord(entry) { return entry && entry.kind === 'page' ? J.entries.find(e => e.id === entry.bookId && isBook(e)) : null; }
function pageNumber(entry, book) {
  if (entry.day && book?.startDay) return diffDays(book.startDay, entry.day) + 1;
  const i = pagesOf(entry.bookId).findIndex(p => p.id === entry.id);
  return i < 0 ? pagesOf(entry.bookId).length + 1 : i + 1;
}
function markText(entry, book, mark) {
  const parts = [];
  if (mark.num) { const n = pageNumber(entry, book); if (n >= 1) parts.push(String(n)); }
  if (mark.day) { const k = entry.day || (DAY_RE.test(entry.date || '') ? entry.date : ''); if (k) parts.push(dayLabel(k, mark.fmt)); }
  return parts.join(' · ');
}
function markMarkup(entry, w, h) {
  const book = bookRecord(entry), mark = markOf(book);
  if (!mark || (!mark.num && !mark.day)) return '';
  const text = markText(entry, book, mark);
  if (!text) return '';
  const size = Math.round(w * .032 * ({s: .8, m: 1, l: 1.3})[mark.size || 'm']), pad = Math.round(w * .05);
  const x = mark.pos[1] === 'l' ? pad : mark.pos[1] === 'r' ? w - pad : w / 2, y = mark.pos[0] === 't' ? pad + size : h - pad;
  const anchor = mark.pos[1] === 'l' ? 'start' : mark.pos[1] === 'r' ? 'end' : 'middle';
  return `<text class="jr-mark" x="${x}" y="${y}" font-size="${size}" text-anchor="${anchor}" fill="${safeColor(mark.color, '#8c878b')}" font-weight="700" style="font-family:system-ui,sans-serif;letter-spacing:.04em" pointer-events="none">${esc(text)}</text>`;
}
function pageSVG(data, entry, interactive = false) {
  const style = data.style, [w, h] = A.pageSize(style);
  let bg = style.hidden ? A.rect(0, 0, w, h, '#fff') : A.pageBackground(style, w, h);
  if (!style.hidden && (style.opacity < 1 || style.crop)) {
    const c = style.crop || [0, 0, w, h];
    bg = A.rect(0, 0, w, h, '#fff') + `<svg x="${c[0]}" y="${c[1]}" width="${c[2]}" height="${c[3]}" viewBox="${c.join(' ')}" overflow="hidden" opacity="${style.opacity ?? 1}">${bg}</svg>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" class="jr-page-svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid meet">${bg}${data.objects.map(o => objectMarkup(o, entry, interactive)).join('')}${markMarkup(entry, w, h)}</svg>`;
}

// ---- generic UI -------------------------------------------------------------
const $ = s => root.querySelector(s);
const main = document.createElement('div'); main.className = 'jr-main'; root.appendChild(main);
const layer = document.createElement('div'); layer.className = 'jr-layer'; root.appendChild(layer);
let toastTimer;
function toast(message) {
  root.querySelector('.jr-toast')?.remove();
  const el = document.createElement('div'); el.className = 'jr-toast'; el.setAttribute('role', 'status'); el.textContent = message; root.appendChild(el);
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.remove(), 2200);
}
// Overlays form a stack so that Back closes the newest one first.
function overlay(cls, html, onClick, onClose) {
  const wrapEl = document.createElement('div'); wrapEl.className = 'jr-overlay ' + cls;
  wrapEl.innerHTML = `<section class="jr-panel" role="dialog">${html}</section>`;
  layer.appendChild(wrapEl);
  const o = {el: wrapEl, panel: wrapEl.firstChild, close() { const i = J.stack.indexOf(o); if (i < 0) return; J.stack.splice(i, 1); wrapEl.remove(); onClose?.(); }};
  J.stack.push(o);
  wrapEl.addEventListener('click', e => {
    if (e.target === wrapEl) { o.close(); return; }
    const t = e.target.closest('[data-a]');
    if (!t) return;
    if (t.dataset.a === 'x') o.close(); else onClick?.(t.dataset.a, t.dataset.v, o, t);
  });
  return o;
}
const closeAll = () => { while (J.stack.length) J.stack[J.stack.length - 1].close(); };
const head = (title, right = '', left = btn('x', 'close', 'Close')) => `<header class="jr-sheethead">${left}<h3>${esc(title)}</h3><div class="jr-headright">${right}</div></header>`;
const sheet = (html, onClick, cls = '') => overlay('jr-sheet ' + cls, html, onClick);
function menu(title, items, cls = 'jr-menu') {
  return overlay(cls, (title ? `<h4>${esc(title)}</h4>` : '') + items.map((it, i) => `<button type="button" data-a="m" data-v="${i}" class="${it[2] || ''}"><span>${esc(it[0])}</span>${it[3] ? icon('right') : ''}</button>`).join(''), (a, v, o) => { o.close(); items[+v][1](); });
}
function dialog(title, body, actions, onClick) {
  return overlay('jr-dialog', `<button type="button" class="jr-x" data-a="x" aria-label="Close">${icon('close')}</button><h3>${esc(title)}</h3>${body}<div class="jr-dialog-actions">${actions.map(([a, l, c]) => `<button type="button" data-a="${a}" class="jr-pill ${c || ''}">${esc(l)}</button>`).join('')}</div>`, onClick);
}
function ask(title, value, done, type = 'text') {
  const d = dialog(title, `<input class="jr-input" type="${type}" maxlength="500" value="${esc(value || '')}">`, [['ok', 'OK']], a => { if (a === 'ok') { const v = d.panel.querySelector('input').value.trim(); d.close(); done(v); } });
  d.panel.querySelector('input').focus?.();
}
const sure = (title, done) => { const d = dialog(title, '', [['x', 'Cancel', 'ghost'], ['ok', 'Delete', 'danger']], a => { if (a === 'ok') { d.close(); done(); } }); };
function download(name, blobOrUrl) {
  if (window.SheeshPlatform?.exportDocument && blobOrUrl instanceof Blob) {
    blobOrUrl.text().then(text => window.SheeshPlatform.exportDocument(name, text, blobOrUrl.type || 'application/octet-stream')).catch(() => {});
    return;
  }
  const url = typeof blobOrUrl === 'string' ? blobOrUrl : URL.createObjectURL(blobOrUrl);
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  if (typeof blobOrUrl !== 'string') setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// ---- colour picker ------------------------------------------------------------
const PALETTES = {
  Default: '#8fb3bd #f0c9ae #e6b0b0 #93a5ae #f5b8b4 #f2d9ad #c2ddd9 #c8c0e6 #dcdca4 #e5ccbd #ccb5a7 #d6bcdc',
  Spring: '#b0a4cb #eebba6 #fddcb6 #b3bf5b #f4c83a #f0aea4 #eeaca4 #fec281 #e98b9b #f3d3b9 #bca592 #d1a9c4',
  Nature: '#525a42 #7a7d6c #a4b29e #b09558 #a7a793 #cabd9f #af9674 #838b6b #6f5e37 #cbceba #af9674 #babbad',
  Summer: '#fdefac #bcf2e4 #fdb4b4 #f5c7af #fbccd5 #afdfc0 #eebbab #eadfa6 #abe3bb #dcc1ec #d6909a #bbbfe6',
};
const CUSTOM = '#eeee22 #8fa855 #e8891e #fb2c81 #0ccdfd #b0fd77 #f3a9b2 #efb0c9 #c97dfd #fd5b3a';
function colorSheet(done) {
  const saved = store.json('shytphone-journal2-colors-v1', {extra: [], palettes: {}});
  let editing = '';
  const sw = (c, g, i) => `<button type="button" class="jr-sw" style="background:${safeColor(c, '#fff')}" data-a="pick" data-v="${g}:${i}:${c}" aria-label="${c}"></button>`;
  const group = name => (saved.palettes[name] || PALETTES[name].split(' '));
  const html = () => head('Color') + `<div class="jr-scroll">
    <div class="jr-row-head"><h4>Custom</h4></div><div class="jr-swatches"><label class="jr-sw jr-rainbow"><input type="color" data-free value="#ff88aa"></label>${[...CUSTOM.split(' '), ...saved.extra].map((c, i) => sw(c, 'Custom', i)).join('')}<label class="jr-sw jr-add">+<input type="color" data-add value="#88ccff"></label></div>
    <h4>Default</h4><div class="jr-swatches jr-boxed">${group('Default').map((c, i) => sw(c, 'Default', i)).join('')}</div><h4>Color Palette</h4>${['Spring', 'Nature', 'Summer'].map(n => `<div class="jr-row-head"><span>${n}</span><button type="button" class="jr-pencil ${editing === n ? 'on' : ''}" data-a="edit" data-v="${n}" aria-label="Edit ${n}">${icon('edit')}</button></div><div class="jr-swatches jr-boxed">${group(n).map((c, i) => sw(c, n, i)).join('')}</div>`).join('')}</div><input type="color" class="jr-offscreen" data-replace>`;
  let target = null;
  const keep = () => store.set('shytphone-journal2-colors-v1', JSON.stringify(saved));
  const o = overlay('jr-sheet jr-tall', html(), (a, v) => {
    if (a === 'edit') { editing = editing === v ? '' : v; redraw(); if (editing) toast('Tap a colour to replace it'); return; }
    const [g, i, c] = v.split(':');
    if (editing && g === editing) { target = [g, +i]; const input = o.panel.querySelector('[data-replace]'); input.value = c; input.click(); return; }
    o.close(); done(c);
  });
  const redraw = () => { const top = o.panel.querySelector('.jr-scroll').scrollTop; o.panel.innerHTML = html(); o.panel.querySelector('.jr-scroll').scrollTop = top; };
  o.panel.addEventListener('change', e => {
    const input = e.target;
    if (input.hasAttribute('data-free')) { o.close(); done(input.value); }
    else if (input.hasAttribute('data-add')) { saved.extra = [...saved.extra, input.value].slice(-12); keep(); redraw(); }
    else if (input.hasAttribute('data-replace') && target) { const list = group(target[0]).slice(); list[target[1]] = input.value; saved.palettes[target[0]] = list; target = null; keep(); redraw(); }
  });
}

// ---- page number & day settings -------------------------------------------------
function markSheet(bookId) {
  const get = () => ({...defaultMark(), ...(getBook(bookId)?.mark || {})});
  const chip = (k, v, label, cur) => `<button type="button" data-a="mk" data-k="${k}" data-v="${v}" class="jr-chip ${cur === v ? 'on' : ''}" aria-pressed="${cur === v}">${label}</button>`;
  const tog = (k, cur, label) => `<button type="button" data-a="mk" data-k="${k}" data-v="${!cur}" class="jr-chip ${cur ? 'on' : ''}" aria-pressed="${!!cur}">${cur ? '✓ ' : ''}${label}</button>`;
  const html = () => { const m = get(); return head('Page number & day') + `<div class="jr-scroll jr-marksheet"><div class="jr-markprev">${markDemo(m)}</div>
    <h4>Show</h4><div class="jr-chiprow">${chip('on', true, 'On', m.on)}${chip('on', false, 'Off', m.on)}</div>
    <div class="jr-chiprow">${tog('num', m.num, 'Page number')}${tog('day', m.day, 'Day')}</div>
    <h4>Day style</h4><div class="jr-chiprow">${chip('fmt', 'short', 'Mon', m.fmt)}${chip('fmt', 'long', 'Monday', m.fmt)}${chip('fmt', 'date', 'Mon, 9 Dec', m.fmt)}</div>
    <h4>Position</h4><div class="jr-markpos">${MARK_POS.map(([k, n]) => `<button type="button" data-a="mk" data-k="pos" data-v="${k}" class="${m.pos === k ? 'on' : ''}" aria-label="${n}" aria-pressed="${m.pos === k}"></button>`).join('')}</div>
    <h4>Size</h4><div class="jr-chiprow">${chip('size', 's', 'Small', m.size)}${chip('size', 'm', 'Medium', m.size)}${chip('size', 'l', 'Large', m.size)}</div>
    <h4>Colour</h4><div class="jr-swatches">${MARK_COLORS.map(c => `<button type="button" class="jr-sw ${m.color === c ? 'sel' : ''}" style="background:${c}" data-a="mk" data-k="color" data-v="${c}" aria-label="${c}"></button>`).join('')}</div></div>`; };
  const s = sheet(html(), (a, v, o, t) => {
    if (a !== 'mk') return;
    const k = t.dataset.k, m = get(), val = v === 'true' ? true : v === 'false' ? false : v;
    m[k] = val; realBook(bookId).mark = m; persist(); s.panel.innerHTML = html(); render();
  }, 'jr-tall');
}
// A small page that shows how the mark will sit.
function markDemo(m) {
  const demo = {id: 'demo', kind: 'page', bookId: '', day: todayKey(), date: todayKey()};
  const fake = {...demo}, book = {startDay: mondayOf(todayKey()), mark: m};
  const [w, h] = A.pageSize(defaultStyle());
  const text = m.on ? markText(fake, book, m) : '';
  const size = Math.round(w * .032 * ({s: .8, m: 1, l: 1.3})[m.size || 'm']), pad = Math.round(w * .05);
  const x = m.pos[1] === 'l' ? pad : m.pos[1] === 'r' ? w - pad : w / 2, y = m.pos[0] === 't' ? pad + size : h - pad;
  const anchor = m.pos[1] === 'l' ? 'start' : m.pos[1] === 'r' ? 'end' : 'middle';
  return `<svg viewBox="0 0 ${w} ${h}" class="jr-page-svg">${A.rect(0, 0, w, h, '#fff')}${text ? `<text x="${x}" y="${y}" font-size="${size}" text-anchor="${anchor}" fill="${safeColor(m.color, '#8c878b')}" font-weight="700" style="font-family:system-ui,sans-serif;letter-spacing:.04em">${esc(text)}</text>` : ''}</svg>`;
}

// ---- Create Page ----------------------------------------------------------------
let draft, createMode;
const check = on => on ? '<i class="jr-badge">✓</i>' : '';
const opt = (key, value, inner, cls = '') => `<button type="button" class="jr-opt ${cls} ${draft[key] === value ? 'on' : ''}" data-a="set" data-k="${key}" data-v="${value ?? ''}" aria-pressed="${draft[key] === value}">${inner}${check(draft[key] === value)}</button>`;
const mini = (style, cls = 'jr-thumb') => `<span class="${cls}">${pageSVG({style: {...defaultStyle(), ...style}, objects: []})}</span>`;
function colorRow() {
  const custom = draft.color && !A.PAGE_COLORS.includes(draft.color);
  return `<div class="jr-hrow jr-colors">${A.PAGE_COLORS.map(c => opt('color', c, `<span class="jr-dot ${c ? '' : 'none'}" ${c ? `style="background:${c}"` : ''}></span>`, 'jr-dotopt')).join('')}<button type="button" class="jr-opt jr-dotopt ${custom ? 'on' : ''}" data-a="palette" aria-label="More colours"><span class="jr-dot jr-palette" ${custom ? `style="background:${safeColor(draft.color, '#fff')}"` : ''}>${custom ? '' : '🎨'}</span>${check(custom)}</button></div>`;
}
const orientToggle = label => `<div class="jr-toggle">${opt('orient', 'p', '<i class="jr-shape-p"></i>')}${opt('orient', 'l', '<i class="jr-shape-l"></i>')}</div>${label ? `<small>${draft.orient === 'l' ? 'Landscape' : 'Portrait'}</small>` : ''}`;
// One screen: the preview, then Customize options, then Paper and Templates below it.
function createBody() {
  const preview = {...draft};
  return `<div class="jr-preview ${draft.orient === 'l' ? 'land' : ''}">${mini(preview, 'jr-previewpage')}</div><div class="jr-options jr-scroll">
    <div class="jr-sizes"><h4>Size</h4>${opt('size', 'a1', 'A1', 'jr-chipopt')}${opt('size', '916', '9:16', 'jr-chipopt')}</div>
    <div class="jr-two"><div><h4>Format</h4><div class="jr-toggle">${opt('format', 'spread', '<i class="jr-shape-s"></i>')}${opt('format', 'single', '<i class="jr-shape-p"></i>')}</div></div><div><h4>Orientation</h4>${orientToggle(false)}</div></div>
    <h4>Paper style</h4><div class="jr-hrow">${Object.keys(A.PAPERS).map(k => opt('paper', k, mini({paper: k, size: 'a1'}), 'jr-paperopt')).join('')}</div>
    <h4>Color</h4>${colorRow()}
    <h4>Book</h4><div class="jr-hrow">${A.BOOKS.map((c, i) => opt('book', i, `<span class="jr-bookthumb" style="--c:${i ? c : '#222'}"></span>`, 'jr-bookopt')).join('')}</div>
    <h4>Background</h4><div class="jr-hrow">${opt('bg', null, '<span class="jr-bgthumb"><span class="jr-dot none"></span></span>', 'jr-bgopt')}${Object.keys(A.BACKGROUNDS).map(k => opt('bg', k, `<span class="jr-bgthumb"><svg viewBox="0 0 900 660">${A.BACKGROUNDS[k](900, 660)}</svg></span>`, 'jr-bgopt')).join('')}</div>
    <h3 class="jr-secthead" id="jr-sec-paper">Paper</h3>${[['Basic paper 1', 'p1'], ['Basic paper 2', 'p2']].map(([n, p]) => `<h4>${n}</h4><div class="jr-hrow">${Object.keys(A.SHEETS).filter(k => k.startsWith(p)).map(k => opt('sheet', k, mini({sheet: k, color: draft.color, orient: draft.orient}), 'jr-bigopt')).join('')}</div>`).join('')}<h4>Basic paper 3</h4><div class="jr-hrow">${templatesIn('p3').map(t => opt('template', t.id, mini({template: t.id, orient: draft.orient}), 'jr-bigopt')).join('')}</div>
    <h3 class="jr-secthead" id="jr-sec-templates">Templates</h3>${['routine', 'checklist', 'note', 'diary', 'shopping', 'daily-h', 'daily-v', 'weekly-org'].map(g => `<h4>${A.GROUPS[g]}</h4><div class="jr-hrow">${templatesIn(g).map(t => opt('template', t.id, mini({template: t.id, orient: draft.orient}), 'jr-bigopt')).join('')}</div>`).join('')}</div>`;
}
const templatesIn = g => Object.values(A.T).filter(t => t.group === g);
function renderCreate() {
  const scroll = main.querySelector('.jr-create .jr-options')?.scrollTop || 0;
  const rows = [...main.querySelectorAll('.jr-create .jr-hrow')].map(r => r.scrollLeft);
  const changed = JSON.stringify(draft) !== JSON.stringify(defaultStyle());
  main.innerHTML = `<div class="jr-screen jr-create"><header class="jr-top">${btn('back', 'back', 'Back')}<h2>Create Page</h2><button type="button" class="jr-pill small" data-a="reset" ${changed ? '' : 'disabled'}>Reset</button></header>
    ${createBody()}
    <button type="button" class="jr-pill jr-createbtn" data-a="create">${createMode.label || (createMode.apply ? 'Apply Style' : 'Create New Page')}</button></div>`;
  const options = main.querySelector('.jr-options'); options.scrollTop = scroll;
  main.querySelectorAll('.jr-hrow').forEach((r, i) => r.scrollLeft = rows[i] || 0);
}
function openCreate(mode) {
  createMode = mode;
  draft = {...defaultStyle(), ...(mode.apply ? mode.style : mode.newBook ? {} : defaultOf(mode.bookId))};
  delete draft.hidden; delete draft.opacity; delete draft.crop;
  main.innerHTML = ''; show('create');
}
function createAction(a, v, t) {
  if (a === 'reset') { draft = defaultStyle(); renderCreate(); }
  else if (a === 'set') {
    const k = t.dataset.k; draft[k] = v === '' ? null : k === 'book' ? +v : v;
    // A template, a basic sheet and a custom paper replace one another.
    if (k === 'template') draft.sheet = null;
    if (k === 'sheet') draft.template = null;
    if (['paper', 'book', 'bg', 'format'].includes(k)) draft.sheet = draft.template = null;
    if (k === 'color') draft.template = null;
    renderCreate();
  } else if (a === 'palette') colorSheet(c => { draft.color = c; draft.template = null; renderCreate(); });
  else if (a === 'create') {
    const mode = createMode;
    if (mode.apply) { mode.apply(clone(draft)); return; }
    // The page chosen while creating a journal becomes that journal's default page.
    if (mode.newBook) {
      const nb = mode.newBook, bookId = uid();
      J.entries.push({id: bookId, kind: 'book', title: nb.title || 'My Journal', content: '', date: todayKey(), cover: nb.cover || 0, coverText: nb.coverText || '', coverFont: nb.coverFont || 0, category: nb.category || 'Work', fav: false, daily: true, startDay: mondayOf(todayKey()), defaultPage: clone(draft), mark: defaultMark()});
      persist(); openBook(bookId); return;
    }
    const bookId = mode.bookId;
    const page = addPage(bookId, {style: clone(draft), objects: []}, mode.after);
    persist(); core.openEditor(bookId, page.id);
  }
}
function addPage(bookId, data, afterId) {
  const pages = pagesOf(bookId);
  const entry = {id: uid(), kind: 'page', bookId, title: '', content: '', date: todayKey(), updatedAt: Date.now(), page: data};
  const at = afterId ? pages.findIndex(p => p.id === afterId) + 1 : pages.length;
  pages.splice(at, 0, entry); pages.forEach((p, i) => p.order = i);
  J.entries.push(entry);
  return entry;
}

// ---- home -------------------------------------------------------------------
let homeTab = 'mine', filter = 'All', query = '', searching = false, nav = 'journals', day = '';
// [colour, picture, pattern]. The first eight are the original covers.
const COVERS = [['#cfc0ad', '🌿', 'c0'], ['#f5c9d6', '💌', 'c1'], ['#bcd7ee', '☁️', 'c2'], ['#cfe0bd', '🍀', 'c3'], ['#d9ccf0', '🌙', 'c0'], ['#f6dcae', '🌻', 'c1'], ['#3f4250', '✨', 'c2'], ['#f2b8a8', '🍓', 'c3'],
  ['#f3e3c3', '📖', 'c4'], ['#2f3e46', '🌌', 'c5'], ['#e9c46a', '☀️', 'c6'], ['#a8dadc', '🌊', 'c7'], ['#e76f51', '🔥', 'c8'], ['#b5a6d9', '🦋', 'c4'], ['#9bc4a0', '🌳', 'c5'], ['#f4acb7', '🌸', 'c6'],
  ['#264653', '🧭', 'c7'], ['#d4a373', '☕', 'c8'], ['#caffbf', '🌱', 'c4'], ['#ffd6a5', '🍑', 'c5'], ['#bdb2ff', '🔮', 'c6'], ['#1d3557', '⭐', 'c7'], ['#ffadad', '❤️', 'c8'], ['#fdffb6', '🌼', 'c9']];
const COVER_FONTS = [['Bold', ''], ['Serif', 'Georgia,serif'], ['Handwritten', 'cursive']];
const inkOn = hex => { const n = parseInt(hex.slice(1), 16), l = ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000; return l > 150 ? '#1f1d20' : '#ffffff'; };
function cover(b) {
  const i = (b.cover || 0) % COVERS.length, [color, art, pat] = COVERS[i], text = String(b.coverText || '').trim().slice(0, 16);
  const size = Math.max(8, Math.min(22, Math.round(105 / Math.max(4, text.length))));
  const font = COVER_FONTS[(b.coverFont || 0) % COVER_FONTS.length][1];
  return `<span class="jr-cover ${pat} ${text ? 'has-text' : ''}" style="--c:${color}"><em>${art}</em>${text ? `<b class="jr-covertext" style="color:${inkOn(color)};font-size:${size}cqw;${font ? `font-family:${font}` : ''}">${esc(text)}</b>` : ''}</span>`;
}
function bookGrid() {
  const list = books().filter(b => (filter === 'All' || (filter === '★' ? b.fav : b.category === filter)) && (!query || (b.title + ' ' + pagesOf(b.id).map(p => wordsOf(p) + ' ' + p.title).join(' ')).toLowerCase().includes(query.toLowerCase())));
  return `<div class="jr-books"><button type="button" class="jr-newbook" data-a="newbook"><span><i>${icon('book')}<b>+</b></i>New Journal</span></button>${list.map(b => `<div class="jr-book"><button type="button" class="jr-bookopen" data-a="open" data-v="${esc(b.id)}">${cover(b)}<strong>${esc(b.title)}</strong></button><button type="button" class="jr-heart ${b.fav ? 'on' : ''}" data-a="fav" data-v="${esc(b.id)}" aria-label="Favourite">${icon('heart')}</button><button type="button" class="jr-more" data-a="bookmenu" data-v="${esc(b.id)}" aria-label="Journal options">${icon('down')}</button></div>`).join('')}</div>${J.loaded ? '' : '<p class="jr-empty">Loading your journals…</p>'}`;
}
function discover() {
  return `<p class="jr-lead">Tap a layout to start a page with it.</p><div class="jr-wall">${Object.values(A.T).map(t => `<button type="button" data-a="usetpl" data-v="${t.id}">${mini({template: t.id})}<small>${esc(t.name)}</small></button>`).join('')}</div>`;
}
function packs() {
  return `<p class="jr-lead">Sticker packs included free. Open any page and tap Stickers to use them.</p><div class="jr-cats">${A.STICKERS.map(c => `<button type="button" data-a="packinfo"><span style="background:${c.tint}">${c.packs ? '🗓️' : c.badges ? '💬 💜 ✨' : c.items.slice(0, 6).join(' ')}</span>${esc(c.name)}</button>`).join('')}</div>`;
}
function calendarView() {
  const pages = J.entries.filter(e => !isBook(e));
  const reminders = [];
  pages.forEach(p => (p.page?.objects || []).forEach(o => { if (o.when) reminders.push([o.when, p]); }));
  const row = (p, label) => `<button type="button" class="jr-listrow" data-a="openpage" data-v="${esc(p.id)}"><span class="jr-listthumb">${pageSVG(pageData(p), p)}</span><span><b>${esc(label)}</b><small>${esc((wordsOf(p) || p.title || 'Canvas page').slice(0, 60))}</small></span></button>`;
  const list = pages.filter(p => !day || p.date === day).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return `<div class="jr-datebar"><input type="date" data-day value="${esc(day)}" aria-label="Filter by date">${day ? '<button type="button" class="jr-pill small" data-a="allday">All dates</button>' : ''}</div>
    ${reminders.length ? '<h4>Scheduled</h4>' + reminders.sort((a, b) => a[0].localeCompare(b[0])).map(([w, p]) => row(p, w.replace('T', ' '))).join('') : ''}<h4>Pages</h4>${list.map(p => row(p, p.date + ' · ' + (getBook(bookOf(p))?.title || ''))).join('') || '<p class="jr-empty">No pages for this date.</p>'}`;
}
function settings() {
  return `<div class="jr-settings"><p class="jr-status">${esc(J.status)}</p><button type="button" data-a="exportjson">Export full backup (JSON)</button><button type="button" data-a="exporttext">Export writing (Markdown)</button><button type="button" data-a="syncnow">Sync now</button><p>${Math.round(JSON.stringify(J.entries).length / 1000)} KB of ${LIMIT / 1000} KB cloud space used. Saved stickers and colours stay on this device.</p></div>`;
}
function renderHome() {
  const top = main.querySelector('.jr-home .jr-scroll')?.scrollTop || 0;
  const cats = ['All', ...new Set(['Work', ...books().map(b => b.category).filter(Boolean)])];
  const body = nav === 'journals' ? `<nav class="jr-seg">${[['mine', 'My Journals'], ['discover', 'Discover'], ['market', 'Marketplace']].map(([k, n]) => `<button type="button" data-a="htab" data-v="${k}" class="${homeTab === k ? 'on' : ''}">${n}</button>`).join('')}</nav>
    ${homeTab === 'mine' ? `<button type="button" class="jr-auto" data-a="autojournal"><b>Autonomous Journal</b><small>a notebook that keeps itself - habits, goals, tasks and study, drawn by hand</small></button><div class="jr-chips">${cats.map(c => `<button type="button" data-a="filter" data-v="${esc(c)}" class="${filter === c ? 'on' : ''}">${esc(c)}</button>`).join('')}<button type="button" class="jr-favfolder ${filter === '★' ? 'on' : ''}" data-a="filter" data-v="★" aria-label="Favourites">${icon('star')}</button></div>` : ''}
    <div class="jr-scroll">${homeTab === 'mine' ? bookGrid() : homeTab === 'discover' ? discover() : packs()}</div>${homeTab === 'mine' ? `<button type="button" class="jr-fab" data-a="quick" aria-label="New page">${icon('plus')}</button>` : ''}`
    : `<div class="jr-scroll">${nav === 'calendar' ? calendarView() : nav === 'store' ? packs() + discover() : settings()}</div>`;
  main.innerHTML = `<div class="jr-screen jr-home"><header class="jr-top">${btn('exit', 'back', 'Home screen')}${searching ? `<input class="jr-search" type="search" placeholder="Search journals" value="${esc(query)}">` : '<h2>Journal</h2>'}${btn('search', 'search', 'Search')}${btn('homemenu', 'dots', 'More')}</header>${body}
    <footer class="jr-nav">${[['journals', 'book', 'Journals'], ['calendar', 'calendar', 'Calendar'], ['write', 'pen', 'Write'], ['store', 'shop', 'Store'], ['settings', 'gear', 'Settings']].map(([k, i, n]) => `<button type="button" data-a="nav" data-v="${k}" class="${nav === k ? 'on' : ''}" aria-label="${n}">${icon(i)}</button>`).join('')}</footer></div>`;
  main.querySelector('.jr-scroll').scrollTop = top;
}
// Step 1 of a new journal: name, category, cover and optional cover text. Step 2 is the page style.
function coverDialog(existing, done) {
  let chosen = existing ? (existing.cover || 0) : Math.floor(Math.random() * COVERS.length), font = existing?.coverFont || 0;
  const draftBook = () => ({cover: chosen, coverFont: font, coverText: d.panel.querySelector('[data-covertext]').value});
  const d = dialog(existing ? 'Edit cover' : 'New Journal', `<div class="jr-coverprev" data-prev>${cover({cover: chosen, coverFont: font, coverText: existing?.coverText})}</div><input class="jr-input" data-name maxlength="80" placeholder="Name, e.g. Planner" value="${esc(existing?.title || '')}"><input class="jr-input" data-covertext maxlength="16" placeholder="Cover text, e.g. 2027 or JUNE" value="${esc(existing?.coverText || '')}" aria-label="Cover text"><input class="jr-input" data-cat maxlength="30" value="${esc(existing?.category || 'Work')}" aria-label="Category" placeholder="Category"><div class="jr-fontpick">${COVER_FONTS.map(([n], i) => `<button type="button" data-a="font" data-v="${i}" class="${i === font ? 'on' : ''}">${n}</button>`).join('')}</div><div class="jr-coverpick">${COVERS.map((c, i) => `<button type="button" data-a="cover" data-v="${i}" class="${i === chosen ? 'on' : ''}">${cover({cover: i})}</button>`).join('')}</div>`, [['ok', existing ? 'Save' : 'Next']], (a, v) => {
    if (a === 'cover') { chosen = +v; d.panel.querySelectorAll('[data-a=cover]').forEach((b, i) => b.classList.toggle('on', i === chosen)); preview(); }
    if (a === 'font') { font = +v; d.panel.querySelectorAll('[data-a=font]').forEach((b, i) => b.classList.toggle('on', i === font)); preview(); }
    if (a === 'ok') { const out = {title: d.panel.querySelector('[data-name]').value.trim() || existing?.title || 'My Journal', category: d.panel.querySelector('[data-cat]').value.trim() || 'Work', cover: chosen, coverFont: font, coverText: d.panel.querySelector('[data-covertext]').value.trim().slice(0, 16)}; d.close(); done(out); }
  });
  const preview = () => { d.panel.querySelector('[data-prev]').innerHTML = cover({...existing, ...draftBook()}); };
  d.panel.querySelector('[data-covertext]').addEventListener('input', preview);
}
function newBook() {
  coverDialog(null, nb => openCreate({newBook: nb, label: 'Save as Default Page', cancel: () => show('home'), from: true}));
}
// The virtual book for old entries becomes a real record once it is customised.
function realBook(id) {
  let b = J.entries.find(e => e.id === id && isBook(e));
  if (!b) { const seen = getBook(id); b = {id, kind: 'book', title: seen?.title || 'My Journal', content: '', date: todayKey(), cover: seen?.cover || 0, category: 'Personal'}; J.entries.push(b); }
  return b;
}
function bookMenu(id) {
  const b = getBook(id);
  menu(b.title, [
    ['Rename', () => ask('Rename journal', b.title, v => { if (v) { realBook(id).title = v.slice(0, 80); persist(); render(); } })],
    ['Category', () => ask('Category', b.category, v => { realBook(id).category = v.slice(0, 30); filter = 'All'; persist(); render(); })],
    ['Edit cover & text', () => coverDialog(b, out => { Object.assign(realBook(id), out); persist(); render(); })],
    ['Default page style', () => openCreate({bookId: id, apply: style => { realBook(id).defaultPage = style; persist(); show('home'); toast('Default page updated'); }, cancel: () => show('home'), style: defaultOf(id), label: 'Set as Default'})],
    ['Page number & day', () => markSheet(id)],
    ['Delete', () => sure('Delete this journal and its pages?', () => { J.entries = J.entries.filter(e => e.id !== id && (isBook(e) || bookOf(e) !== id)); persist(); render(); }), 'danger'],
  ], 'jr-menu jr-bottommenu');
}
// Opening a journal lands on this week's Monday; pages are then flipped day by day.
function openBook(id) {
  const b = getBook(id);
  if (isDaily(b)) { core.openDay(id, mondayOf(todayKey()), 0); return; }
  const pages = pagesOf(id); if (pages.length) core.openEditor(id, pages[0].id); else openCreate({bookId: id});
}
function quickPage(style) {
  const b = books().find(x => !x.virtual);
  if (!b) { newBook(); return; }
  if (!style) { core.openDay(b.id, todayKey(), 0); return; }
  core.openDay(b.id, todayKey(), 0); core.applyStyle(style);
}
// Autonomous Journal is its own subsystem (autojournal*.js, own storage); Journal 2 only opens it.
function openAuto() { if (window.ShytphoneAutoJournal) window.ShytphoneAutoJournal.open(); else toast('Autonomous Journal is not available'); }
function homeAction(a, v) {
  if (a !== 'exit' && a !== 'autojournal' && !J.loaded) { toast('Still loading your journals…'); return; }
  if (a === 'autojournal') openAuto();
  else if (a === 'exit') document.getElementById('navHome')?.click();
  else if (a === 'htab') { homeTab = v; render(); }
  else if (a === 'filter') { filter = v; render(); }
  else if (a === 'newbook') newBook();
  else if (a === 'open') openBook(v);
  else if (a === 'openpage') { const p = J.entries.find(e => e.id === v); core.openEditor(bookOf(p), v); }
  else if (a === 'fav') { const b = realBook(v); b.fav = !b.fav; persist(); render(); }
  else if (a === 'bookmenu') bookMenu(v);
  else if (a === 'quick') quickPage();
  else if (a === 'usetpl') quickPage({...defaultStyle(), template: v});
  else if (a === 'packinfo') toast('Open a page, then tap Stickers');
  else if (a === 'nav') { if (v === 'write') quickPage(); else { nav = v; render(); } }
  else if (a === 'allday') { day = ''; render(); }
  else if (a === 'search') { searching = !searching; query = ''; nav = 'journals'; homeTab = 'mine'; render(); main.querySelector('.jr-search')?.focus(); }
  else if (a === 'homemenu') menu('', [['Autonomous Journal', openAuto], ['New Journal', newBook], ['Export full backup', () => homeAction('exportjson')], ['Sync now', () => homeAction('syncnow')]]);
  else if (a === 'exportjson') download('shytphone-journal.json', new Blob([JSON.stringify(J.entries)], {type: 'application/json'}));
  else if (a === 'exporttext') download('shytphone-journal.md', new Blob([J.entries.filter(e => !isBook(e)).map(e => '# ' + (e.title || 'Page') + '\n' + e.date + '\n\n' + wordsOf(e)).join('\n\n---\n\n')], {type: 'text/markdown'}));
  else if (a === 'syncnow') { if (!J.ready) resolve(); else { J.generation++; flush(); toast('Syncing…'); } }
}

function show(screen) { closeAll(); J.screen = screen; render(); }
function render() {
  if (J.screen === 'home') renderHome();
  else if (J.screen === 'create') renderCreate();
}
main.addEventListener('click', e => {
  const t = e.target.closest('[data-a]');
  if (!t) return;
  const a = t.dataset.a, v = t.dataset.v;
  if (J.screen === 'create') { if (a === 'back') back(); else createAction(a, v, t); }
  else if (J.screen === 'home') homeAction(a, v);
});
main.addEventListener('input', e => {
  if (e.target.matches('.jr-search')) { query = e.target.value; const s = main.querySelector('.jr-home .jr-scroll'); if (s) s.innerHTML = bookGrid(); }
});
main.addEventListener('change', e => {
  if (e.target.matches('[data-size]')) { draft.size = e.target.value; renderCreate(); }
  if (e.target.matches('[data-day]')) { day = e.target.value; render(); }
});

// Home-screen widget showing a chosen page (this device only).
function homeWidget() {
  const cfg = store.json('shytphone-journal2-widget-v1', null);
  let el = document.getElementById('journal2HomeWidget');
  const entry = cfg && J.entries.find(e => e.id === cfg.pageId);
  if (!entry) { if (J.loaded || !cfg) el?.remove(); return; }
  if (!el) {
    const host = document.querySelector('#pages .page'); if (!host) return;
    el = document.createElement('button'); el.type = 'button'; el.id = 'journal2HomeWidget'; host.prepend(el);
    el.addEventListener('click', () => { const id = store.json('shytphone-journal2-widget-v1', {}).pageId; document.querySelector('[data-open="journal2"]')?.click(); const p = J.entries.find(e => e.id === id); if (p) core.openEditor(bookOf(p), id); });
  }
  el.className = 'cjr-widget-slot ' + (cfg.size === '4x2' ? 'wide' : '');
  el.setAttribute('aria-label', 'Journal widget');
  el.innerHTML = pageSVG(pageData(entry), entry);
}

function back() {
  if (window.ShytphoneAutoJournal?.back?.()) return true;
  if (J.stack.length) { J.stack[J.stack.length - 1].close(); return true; }
  if (J.screen === 'editor') return core.editorBack();
  if (J.screen === 'create') { if (createMode.apply || createMode.from) createMode.cancel(); else show('home'); return true; }
  if (nav !== 'journals' || searching) { nav = 'journals'; searching = false; query = ''; render(); return true; }
  return false;
}
function leave() { try { window.ShytphoneAutoJournal?.close?.(); } catch (_) {} core.commit?.(); closeAll(); if (J.screen !== 'home') { J.screen = 'home'; render(); } }

document.getElementById('journal2SyncResolve').addEventListener('click', resolve);
document.getElementById('journal2SyncBackup').addEventListener('click', () => { const v = store.get(BACKUP); if (v) download('shytphone-journal2-conflict-backup.json', new Blob([v], {type: 'application/json'})); });
const flushNow = () => { core.commit?.(); if (J.timer) flush(); };
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushNow(); });
window.addEventListener('pagehide', flushNow);

const core = {storeImage, loadMedia, isStudio, J, A, root, main, store, uid, todayKey, clone, icon, btn, esc, toast, overlay, sheet, menu, dialog, ask, sure, head, download, colorSheet, closeAll, show, render, persist, addPage, pagesOf, bookOf, getBook, realBook, pageData, pageSVG, objectMarkup, textBox, wrap, mini, safeColor, safeSrc, openCreate, templatesIn, defaultStyle, defaultOf, dayPage, isDaily, mondayOf, addDays, diffDays, dayKey, dayLabel, markSheet, openBook};
window.ShytphoneJournal2Core = core;
window.ShytphoneJournal2 = {
  open() { if (!J.loaded) load(); else { syncButtons(); render(); } },
  close: leave, back
};
syncButtons(); render();
if (store.json('shytphone-journal2-widget-v1', null)) load();
})();
