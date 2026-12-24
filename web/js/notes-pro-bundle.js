/* Notes Pro — pure logic. No DOM, no storage: everything here runs in plain Node so it can be unit tested.
   The interface (notes-pro.js) and the doodle editor (notes-pro-doodle.js) sit on top of it. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NotesProCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const STORE_VERSION = 1;
  const DEFAULT_NOTEBOOK = 'default';
  const TEXT_TYPES = ['h1', 'h2', 'h3', 'p', 'note', 'ul', 'ol', 'todo'];
  const BLOCK_TYPES = TEXT_TYPES.concat(['hr', 'img', 'table', 'audio', 'file']);
  const LIST_TYPES = ['ul', 'ol', 'todo'];
  const isText = t => TEXT_TYPES.indexOf(t) >= 0;
  const isList = t => LIST_TYPES.indexOf(t) >= 0;
  const PLACEHOLDERS = { h1: 'Title', h2: 'Subtitle', h3: 'Heading', p: 'Text body', note: 'Note', ul: 'List', ol: 'List', todo: 'To-dos' };
  const HR_STYLES = ['solid', 'dashed', 'wave', 'double'];
  const FONT_SIZES = [30, 24, 20, 18, 16, 14, 12];
  const FONTS = [
    { id: 'system', label: 'System font', css: '' },
    { id: 'serif', label: 'Serif', css: 'Georgia,"Times New Roman",serif' },
    { id: 'mono', label: 'Monospace', css: 'ui-monospace,Menlo,Consolas,monospace' },
    { id: 'hand', label: 'Handwriting', css: '"Patrick Hand","Caveat",cursive' }
  ];
  const TEXT_COLOURS = [
    { id: 'default', label: 'Default', value: '' },
    { id: 'orange', label: 'Orange', value: '#f6a03c' },
    { id: 'red', label: 'Red', value: '#f26b5b' },
    { id: 'blue', label: 'Blue', value: '#6d94f5' },
    { id: 'green', label: 'Green', value: '#46b86d' },
    { id: 'grey', label: 'Grey', value: '#8e8e93' }
  ];
  const HIGHLIGHT_COLOURS = [
    { id: 'yellow', label: 'Yellow', value: '#c9a227' },
    { id: 'red', label: 'Red', value: '#c8685c' },
    { id: 'blue', label: 'Blue', value: '#4c8fd4' },
    { id: 'green', label: 'Green', value: '#4fa066' }
  ];
  const SKIN_COLOURS = [
    { id: 'black', label: 'Black', bg: '#000000' },
    { id: 'sand', label: 'Sand', bg: '#1d1a12' },
    { id: 'moss', label: 'Moss', bg: '#16201a' },
    { id: 'navy', label: 'Navy', bg: '#141b27' },
    { id: 'clay', label: 'Clay', bg: '#231a17' },
    { id: 'slate', label: 'Slate', bg: '#242426' }
  ];
  const SKIN_LINES = [
    { id: 'lines', label: 'Lines' },
    { id: 'grid', label: 'Grid' },
    { id: 'dots', label: 'Dots' }
  ];

  /* Slash commands: every command the "/" menu offers, in the order it lists them. */
  const COMMANDS = [
    { id: 'h1', label: 'Title', icon: 'H1', group: 'style', kind: 'type', aliases: ['h1', 'heading 1', 'big'] },
    { id: 'h2', label: 'Subtitle', icon: 'H2', group: 'style', kind: 'type', aliases: ['h2', 'heading 2'] },
    { id: 'h3', label: 'Heading', icon: 'H3', group: 'style', kind: 'type', aliases: ['h3', 'heading 3'] },
    { id: 'p', label: 'Body', icon: 'Aa', group: 'style', kind: 'type', aliases: ['text', 'paragraph', 'normal'] },
    { id: 'note', label: 'Note', icon: 'quote', group: 'style', kind: 'type', aliases: ['quote', 'callout'] },
    { id: 'ul', label: 'Bulleted list', icon: 'ul', group: 'list', kind: 'type', aliases: ['bullet', 'list', 'unordered'] },
    { id: 'ol', label: 'Numbered list', icon: 'ol', group: 'list', kind: 'type', aliases: ['number', 'ordered', 'list'] },
    { id: 'todo', label: 'To-dos', icon: 'todo', group: 'list', kind: 'type', aliases: ['todo', 'task', 'checklist', 'check'] },
    { id: 'indent', label: 'Increase indent', icon: 'indent', group: 'format', kind: 'act', aliases: ['indent', 'tab'] },
    { id: 'outdent', label: 'Decrease indent', icon: 'outdent', group: 'format', kind: 'act', aliases: ['outdent', 'unindent'] },
    { id: 'left', label: 'Align text left', icon: 'left', group: 'format', kind: 'act', aliases: ['align', 'left'] },
    { id: 'center', label: 'Align text centre', icon: 'center', group: 'format', kind: 'act', aliases: ['align', 'center', 'centre', 'middle'] },
    { id: 'right', label: 'Align text right', icon: 'right', group: 'format', kind: 'act', aliases: ['align', 'right'] },
    { id: 'divider', label: 'Divider', icon: 'divider', group: 'insert', kind: 'act', aliases: ['line', 'rule', 'hr', 'separator'] },
    { id: 'table', label: 'Table', icon: 'table', group: 'insert', kind: 'act', aliases: ['spreadsheet', 'grid'] },
    { id: 'photos', label: 'Photos', icon: 'photo', group: 'insert', kind: 'act', aliases: ['image', 'picture', 'gallery'] },
    { id: 'doodle', label: 'Doodle', icon: 'doodle', group: 'insert', kind: 'act', aliases: ['draw', 'sketch', 'pen'] }
  ];
  const cmdById = id => COMMANDS.find(c => c.id === id) || null;

  function filterCommands(query) {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return COMMANDS.slice();
    const starts = [], contains = [];
    for (const c of COMMANDS) {
      const hay = [c.label.toLowerCase()].concat(c.aliases);
      if (hay.some(h => h.startsWith(q))) starts.push(c);
      else if (hay.some(h => h.includes(q))) contains.push(c);
    }
    return starts.concat(contains);
  }
  function pushRecent(list, id, max) {
    const out = [id].concat((Array.isArray(list) ? list : []).filter(x => x !== id && cmdById(x)));
    return out.slice(0, max || 3);
  }
  /* "Recently used" block + the full list, as the menu shows them. Recents are only offered while nothing is typed. */
  function slashMenu(query, recents) {
    const q = String(query || '').trim();
    const all = filterCommands(q);
    const recent = q ? [] : (Array.isArray(recents) ? recents : []).map(cmdById).filter(Boolean).slice(0, 3);
    return { recent, all };
  }

  /* ---------- ids, time ---------- */
  let seq = 0;
  function uid(prefix) {
    seq = (seq + 1) % 1679616;
    return (prefix || 'n') + Date.now().toString(36) + Math.random().toString(36).slice(2, 7) + seq.toString(36);
  }
  const pad = n => (n < 10 ? '0' : '') + n;
  function dmy(ts) { const d = new Date(ts); return pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear(); }
  function clock(ts) {
    const d = new Date(ts); let h = d.getHours(); const m = d.getMinutes(); const ap = h >= 12 ? 'pm' : 'am';
    h = h % 12; if (h === 0) h = 12; return h + ':' + pad(m) + ' ' + ap;
  }
  /* Editor meta line: "18/12/2026, 7:39 pm". */
  function metaStamp(ts) { return dmy(ts) + ', ' + clock(ts); }
  /* List rows: "Just now", "8 minute(s) ago", then the plain date. */
  function listDate(ts, now) {
    const diff = Math.max(0, (now == null ? Date.now() : now) - ts);
    if (diff < 60000) return 'Just now';
    if (diff < 3600000) return Math.floor(diff / 60000) + ' minute(s) ago';
    return dmy(ts);
  }

  /* ---------- text helpers ---------- */
  const ENT = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ', '&#x27;': "'" };
  const decode = s => String(s).replace(/&(amp|lt|gt|quot|nbsp|#39|#x27);/g, m => ENT[m]);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function stripTags(html) { return decode(String(html || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '')); }

  /* A small whitelist sanitizer for the inline HTML a block keeps (bold, colours, wavy underline …).
     It re-emits its own markup, so nothing the page stored can smuggle a tag, handler or url() through. */
  const INLINE_TAGS = { b: 'b', strong: 'b', i: 'i', em: 'i', u: 'u', s: 's', strike: 's', del: 's', br: 'br', span: 'span', font: 'span', mark: 'span', a: 'a' };
  const STYLE_OK = { color: 1, 'background-color': 1, 'font-size': 1, 'font-family': 1, 'font-weight': 1, 'font-style': 1, 'text-decoration': 1, 'text-decoration-line': 1, 'text-decoration-style': 1, 'text-decoration-color': 1 };
  const VALUE_OK = /^[#a-z0-9(),.%\s"'\-]+$/i;
  function cleanStyle(raw) {
    const out = [];
    String(raw || '').split(';').forEach(part => {
      const i = part.indexOf(':'); if (i < 1) return;
      const k = part.slice(0, i).trim().toLowerCase(), v = part.slice(i + 1).trim();
      if (!STYLE_OK[k] || !v || v.length > 120 || !VALUE_OK.test(v) || /url\s*\(|expression|javascript|@import/i.test(v)) return;
      out.push(k + ':' + v);
    });
    return out.join(';');
  }
  function sanitizeInline(html) {
    const src = String(html || ''); const out = []; const stack = [];
    const re = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)([^>]*)>|([^<]+)|</g; let m;
    while ((m = re.exec(src))) {
      if (m[4] != null) { out.push(m[4].replace(/>/g, '&gt;')); continue; }
      if (m[2] == null) { out.push('&lt;'); continue; }
      const raw = m[2].toLowerCase(), tag = INLINE_TAGS[raw];
      if (!tag) continue;
      if (m[1]) {
        const at = stack.lastIndexOf(tag);
        if (at >= 0 && tag !== 'br') { while (stack.length > at) out.push('</' + stack.pop() + '>'); }
        continue;
      }
      if (tag === 'br') { out.push('<br>'); continue; }
      let attrs = '';
      if (tag === 'a') {
        const found = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(String(m[3] || ''));
        const href = found ? decode(found[1] != null ? found[1] : found[2]) : '';
        if (/^https?:\/\/[^\s<>"'`]+$/i.test(href)) attrs = ' href="' + esc(href) + '" target="_blank" rel="noopener noreferrer"';
      }
      if (tag === 'span') {
        const attr = String(m[3] || '');
        const st = /style\s*=\s*"([^"]*)"|style\s*=\s*'([^']*)'/i.exec(attr);
        let style = st ? cleanStyle(st[1] != null ? st[1] : st[2]) : '';
        if (raw === 'font') {
          const col = /color\s*=\s*["']?(#[0-9a-f]{3,8}|[a-z]+)["']?/i.exec(attr);
          if (col) style = (style ? style + ';' : '') + 'color:' + col[1];
        }
        const wavy = /class\s*=\s*["'][^"']*\bnp-wavy\b/i.test(attr);
        if (style) attrs += ' style="' + esc(style).replace(/&#39;/g, "'") + '"';
        if (wavy) attrs += ' class="np-wavy"';
        if (!attrs) continue;
      }
      out.push('<' + tag + attrs + '>'); stack.push(tag);
    }
    while (stack.length) out.push('</' + stack.pop() + '>');
    return out.join('');
  }

  /* ---------- blocks ---------- */
  function makeBlock(t, extra) {
    const b = Object.assign({}, extra || {}, { t: BLOCK_TYPES.indexOf(t) >= 0 ? t : 'p' });
    if (isText(b.t)) { b.html = sanitizeInline(b.html || ''); if (b.t === 'todo') b.done = !!b.done; }
    if (isList(b.t) || b.t === 'p' || b.t === 'note') b.indent = Math.max(0, Math.min(6, Number(b.indent) || 0));
    if (b.align && ['center', 'right'].indexOf(b.align) < 0) delete b.align;
    if (b.t === 'hr') b.style = HR_STYLES.indexOf(b.style) >= 0 ? b.style : 'solid';
    if (b.t === 'table') b.rows = normalizeTable(b.rows);
    return b;
  }
  function normalizeTable(rows) {
    let r = Array.isArray(rows) ? rows.filter(Array.isArray) : [];
    if (!r.length) r = [['', ''], ['', '']];
    const cols = Math.max(1, Math.min(12, r.reduce((m, row) => Math.max(m, row.length), 1)));
    return r.slice(0, 200).map(row => {
      const out = [];
      for (let i = 0; i < cols; i++) {
        const c = row[i];
        out.push(c && typeof c === 'object' ? { html: sanitizeInline(c.html || ''), bg: /^#[0-9a-f]{3,8}$/i.test(c.bg || '') ? c.bg : '' } : { html: sanitizeInline(c || ''), bg: '' });
      }
      return out;
    });
  }
  function blockText(b) {
    if (!b) return '';
    if (isText(b.t)) return stripTags(b.html);
    if (b.t === 'table') return (b.rows || []).map(r => r.map(c => stripTags(c.html)).join(' ')).join(' ');
    if (b.t === 'file') return b.name || '';
    return '';
  }
  const noteText = n => (n.blocks || []).map(blockText).filter(s => s.length).join('\n');
  function noteTitle(n) {
    for (const b of n.blocks || []) { const t = blockText(b).trim(); if (t) return t.split('\n')[0].slice(0, 120); }
    if ((n.blocks || []).some(b => b.t === 'img')) return 'Image';
    if ((n.blocks || []).some(b => b.t === 'audio')) return 'Audio note';
    return 'Untitled';
  }
  function notePreview(n, max) {
    let seenTitle = false; const parts = [];
    for (const b of n.blocks || []) {
      const t = blockText(b).replace(/\s+/g, ' ').trim();
      if (!t) continue;
      if (!seenTitle) { seenTitle = true; continue; }
      parts.push(t);
    }
    return parts.join(' ').slice(0, max || 110);
  }
  /* The editor's character counter ignores line breaks, like the reference app. */
  function charCount(n) { return noteText(n).replace(/\n/g, '').length; }
  const noteHas = (n, t) => (n.blocks || []).some(b => b.t === t);
  const noteThumbId = n => { const b = (n.blocks || []).find(x => x.t === 'img' && x.mid); return b ? b.mid : null; };
  function isBlank(n) {
    return !(n.blocks || []).some(b => (isText(b.t) ? stripTags(b.html).trim() : b.t !== 'hr'));
  }

  /* Numbering for consecutive numbered lines, restarting when the run is interrupted or the indent drops. */
  function numbering(blocks) {
    const out = []; const counters = [];
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      if (b.t !== 'ol') { counters.length = 0; out.push(0); continue; }
      const d = b.indent || 0;
      counters.length = d + 1;
      counters[d] = (counters[d] || 0) + 1;
      for (let k = 0; k < d; k++) if (counters[k] == null) counters[k] = 1;
      out.push(counters[d]);
    }
    return out;
  }

  /* ---------- notes & store ---------- */
  function makeNote(partial) {
    const now = Date.now();
    const n = Object.assign({
      id: uid('n'), blocks: [makeBlock('h1')], created: now, updated: now, pinned: false, fav: false,
      notebook: DEFAULT_NOTEBOOK, skin: { color: 'black', lines: '' }, reminder: 0, locked: false, ord: 0
    }, partial || {});
    n.blocks = (Array.isArray(n.blocks) && n.blocks.length ? n.blocks : [makeBlock('h1')]).map(b => makeBlock(b && b.t, b));
    return n;
  }
  function normalizeNote(raw) {
    if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string') return null;
    const n = makeNote(Object.assign({}, raw, { blocks: Array.isArray(raw.blocks) ? raw.blocks : [] }));
    n.id = raw.id;
    n.created = Number(raw.created) || n.created; n.updated = Number(raw.updated) || n.created;
    n.secret = !!raw.secret; n.pinned = !!raw.pinned; n.fav = !!raw.fav; n.locked = !!raw.locked; n.reminder = Number(raw.reminder) || 0;
    n.ord = Number(raw.ord) || 0;
    n.notebook = typeof raw.notebook === 'string' && raw.notebook ? raw.notebook : DEFAULT_NOTEBOOK;
    const sk = raw.skin && typeof raw.skin === 'object' ? raw.skin : {};
    n.skin = { color: SKIN_COLOURS.some(c => c.id === sk.color) ? sk.color : 'black', lines: SKIN_LINES.some(l => l.id === sk.lines) ? sk.lines : '' };
    if (raw.deleted) n.deleted = Number(raw.deleted) || Date.now();
    return n;
  }
  function defaultSettings() {
    return { secretLock: false, legacySecretGuard: false, slash: true, sync: false, bannerDismissed: false, view: 'list', sort: 'updated', recents: [], pinOpen: true, pin: null, imported: [], richLegacyDone: [] };
  }
  function normalizeStore(raw) {
    const out = { v: STORE_VERSION, notes: [], trash: [], notebooks: [{ id: DEFAULT_NOTEBOOK, name: 'Default notebook' }], settings: defaultSettings() };
    if (!raw || typeof raw !== 'object') return out;
    const seen = new Set();
    for (const r of Array.isArray(raw.notes) ? raw.notes : []) { const n = normalizeNote(r); if (n && !seen.has(n.id)) { seen.add(n.id); out.notes.push(n); } }
    for (const r of Array.isArray(raw.trash) ? raw.trash : []) { const n = normalizeNote(r); if (n && !seen.has(n.id)) { seen.add(n.id); n.deleted = n.deleted || Date.now(); out.trash.push(n); } }
    const nbs = [];
    for (const nb of Array.isArray(raw.notebooks) ? raw.notebooks : []) {
      if (nb && typeof nb.id === 'string' && typeof nb.name === 'string' && nb.id !== DEFAULT_NOTEBOOK && !nbs.some(x => x.id === nb.id)) nbs.push({ id: nb.id, name: nb.name.slice(0, 40) || 'Notebook' });
    }
    out.notebooks = out.notebooks.concat(nbs);
    const ids = new Set(out.notebooks.map(x => x.id));
    for (const n of out.notes.concat(out.trash)) if (!ids.has(n.notebook)) n.notebook = DEFAULT_NOTEBOOK;
    const s = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
    const d = defaultSettings();
    out.settings = {
      secretLock: !!s.secretLock, legacySecretGuard: !!s.legacySecretGuard, slash: s.slash !== false, sync: !!s.sync, bannerDismissed: !!s.bannerDismissed,
      view: s.view === 'grid' ? 'grid' : 'list', sort: ['updated', 'created', 'title'].indexOf(s.sort) >= 0 ? s.sort : d.sort,
      recents: (Array.isArray(s.recents) ? s.recents : []).filter(cmdById).slice(0, 3), pinOpen: s.pinOpen !== false,
      pin: s.pin && typeof s.pin.salt === 'string' && typeof s.pin.hash === 'string' ? { salt: s.pin.salt, hash: s.pin.hash, iter: Number(s.pin.iter) || 100000 } : null,
      imported: (Array.isArray(s.imported) ? s.imported : []).filter(x => typeof x === 'string').slice(-5000),
      richLegacyDone: (Array.isArray(s.richLegacyDone) ? s.richLegacyDone : []).filter(x => typeof x === 'string')
    };
    return out;
  }

  function sortNotes(list, mode) {
    const arr = list.slice();
    const by = mode === 'title' ? (a, b) => noteTitle(a).localeCompare(noteTitle(b)) : mode === 'created' ? (a, b) => b.created - a.created : (a, b) => b.updated - a.updated;
    return arr.sort((a, b) => (a.ord && b.ord ? a.ord - b.ord : 0) || by(a, b));
  }
  /* Pinned notes first in their own section; a hand-dragged order (ord) beats the sort within a section. */
  function groupNotes(list, mode) {
    const pinned = list.filter(n => n.pinned), other = list.filter(n => !n.pinned);
    const order = arr => {
      const manual = arr.filter(n => n.ord).sort((a, b) => a.ord - b.ord);
      const rest = sortNotes(arr.filter(n => !n.ord), mode);
      return manual.concat(rest);
    };
    return { pinned: order(pinned), other: order(other) };
  }
  function filterNotes(notes, o) {
    o = o || {}; const q = String(o.q || '').trim().toLowerCase();
    return notes.filter(n => {
      if (o.notebook && o.notebook !== 'all' && n.notebook !== o.notebook) return false;
      if (o.fav && !n.fav) return false;
      if (o.audio && !noteHas(n, 'audio')) return false;
      if (q) { if (n.locked) return false; return noteText(n).toLowerCase().includes(q); }
      return true;
    });
  }
  /* Every text range of `q` in plain text, for the in-note Find bar. */
  function findAll(text, q) {
    const out = []; const hay = String(text).toLowerCase(), needle = String(q || '').toLowerCase();
    if (!needle) return out;
    let i = 0; while ((i = hay.indexOf(needle, i)) >= 0) { out.push([i, i + needle.length]); i += needle.length; }
    return out;
  }
  function reorder(list, fromId, toIndex) {
    const arr = list.slice(); const i = arr.findIndex(n => n.id === fromId);
    if (i < 0) return arr;
    const [it] = arr.splice(i, 1); arr.splice(Math.max(0, Math.min(arr.length, toIndex)), 0, it);
    return arr;
  }
  /* Give a section a stable hand-made order: ord = 1..n in the order shown. */
  function applyOrder(ordered, allNotes) {
    const map = new Map(ordered.map((n, i) => [n.id, i + 1]));
    allNotes.forEach(n => { if (map.has(n.id)) n.ord = map.get(n.id); });
    return allNotes;
  }

  /* ---------- legacy Notes → Notes Pro ---------- */
  function htmlLines(html) {
    return String(html || '').replace(/<\/(div|p|li|h[1-6])>/gi, '\n').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '').split('\n').map(s => decode(s)).filter((s, i, a) => s.trim() || (i > 0 && i < a.length - 1));
  }
  function fromLegacy(old) {
    if (!old || typeof old !== 'object' || !old.id) return null;
    const blocks = [];
    const t = htmlLines(old.title).join(' ').trim();
    blocks.push(makeBlock('h1', { html: esc(t) }));
    htmlLines(old.content).forEach(line => blocks.push(makeBlock('p', { html: esc(line) })));
    return makeNote({ id: 'legacy-' + String(old.id), blocks, created: Number(old.created) || Date.now(), updated: Number(old.updated) || Number(old.created) || Date.now(), pinned: !!old.pinned, secret: !!old.secret });
  }

  /* ---------- PIN (locked notes) ---------- */
  function bytesToHex(buf) { return Array.prototype.map.call(new Uint8Array(buf), b => (b < 16 ? '0' : '') + b.toString(16)).join(''); }
  async function hashPin(pin, saltHex, iter, subtle) {
    const enc = new TextEncoder();
    const key = await subtle.importKey('raw', enc.encode(String(pin)), 'PBKDF2', false, ['deriveBits']);
    const salt = new Uint8Array((saltHex.match(/.{2}/g) || []).map(h => parseInt(h, 16)));
    return bytesToHex(await subtle.deriveBits({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, key, 256));
  }
  const validPin = p => /^\d{4,8}$/.test(String(p));

  /* ---------- doodle model ---------- */
  const PEN_TOOLS = {
    ballpoint: { label: 'Ballpoint pen', width: 0.7, min: 0.3, max: 6, opacity: 1, alpha: true },
    pen: { label: 'Pen', width: 1.2, min: 0.4, max: 8, opacity: 1, sharp: 'Sharp', pressure: 50 },
    pencil: { label: 'Pencil', width: 0.9, min: 0.3, max: 6, opacity: 0.9 },
    highlighter: { label: 'Highlighter', width: 6, min: 2, max: 14, opacity: 0.5, straight: false },
    eraser: { label: 'Eraser', width: 5, min: 2, max: 20, style: 'precise' }
  };
  const WIDTH_STEPS = 12;
  /* The slider is 12 dotted steps; mm → canvas px at 96 dpi-ish scale used by the editor. */
  function widthFromStep(tool, step) {
    const t = PEN_TOOLS[tool]; const s = Math.max(0, Math.min(WIDTH_STEPS - 1, step));
    return Math.round((t.min + (t.max - t.min) * (s / (WIDTH_STEPS - 1))) * 10) / 10;
  }
  function stepFromWidth(tool, w) {
    const t = PEN_TOOLS[tool];
    return Math.max(0, Math.min(WIDTH_STEPS - 1, Math.round(((w - t.min) / (t.max - t.min)) * (WIDTH_STEPS - 1))));
  }
  const mmToPx = mm => Math.max(1, mm * 3.78);
  function hsvToRgb(h, s, v) {
    h = ((h % 360) + 360) % 360; const c = v * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = v - c;
    const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
    return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
  }
  function rgbToHex(r, g, b) { return '#' + [r, g, b].map(v => (v < 16 ? '0' : '') + Math.max(0, Math.min(255, v)).toString(16)).join(''); }
  function hexToRgb(hex) {
    let h = String(hex || '').replace('#', ''); if (h.length === 3) h = h.replace(/./g, '$&$&');
    if (!/^[0-9a-f]{6}$/i.test(h)) return [0, 0, 0];
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  function rgbToHsv(r, g, b) {
    r /= 255; g /= 255; b /= 255; const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    let h = 0; if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [Math.round(((h * 60) + 360) % 360), max ? d / max : 0, max];
  }
  function distToSegment(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay; const l2 = dx * dx + dy * dy;
    let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0; t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
  }
  /* Stroke eraser: ids of the drawn strokes the pointer path touches. */
  function strokesHit(items, path, radius) {
    const hit = [];
    items.forEach((it, idx) => {
      if (it.type !== 'stroke') return;
      const r = radius + (it.w || 1) / 2;
      outer: for (let i = 0; i < it.pts.length; i++) {
        const a = it.pts[i], b = it.pts[i + 1] || a;
        for (const p of path) if (distToSegment(p[0], p[1], a[0], a[1], b[0], b[1]) <= r) { hit.push(idx); break outer; }
      }
    });
    return hit;
  }
  function pointInPolygon(x, y, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  function bounds(pts) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    pts.forEach(p => { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); });
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  /* Snap a straight-line highlighter to a horizontal or vertical run when it is nearly one. */
  function straighten(a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    if (Math.abs(dy) < Math.abs(dx) * 0.12) return [a, [b[0], a[1]]];
    if (Math.abs(dx) < Math.abs(dy) * 0.12) return [a, [a[0], b[1]]];
    return [a, b];
  }

  return {
    STORE_VERSION, DEFAULT_NOTEBOOK, BLOCK_TYPES, TEXT_TYPES, PLACEHOLDERS, HR_STYLES, FONT_SIZES, FONTS, TEXT_COLOURS, HIGHLIGHT_COLOURS,
    SKIN_COLOURS, SKIN_LINES, COMMANDS, PEN_TOOLS, WIDTH_STEPS,
    isText, isList, cmdById, filterCommands, pushRecent, slashMenu,
    uid, dmy, clock, metaStamp, listDate, decode, esc, stripTags, sanitizeInline, cleanStyle,
    makeBlock, normalizeTable, blockText, noteText, noteTitle, notePreview, charCount, noteHas, noteThumbId, isBlank, numbering,
    makeNote, normalizeNote, defaultSettings, normalizeStore, sortNotes, groupNotes, filterNotes, findAll, reorder, applyOrder,
    fromLegacy, htmlLines, hashPin, validPin, bytesToHex,
    widthFromStep, stepFromWidth, mmToPx, hsvToRgb, rgbToHex, hexToRgb, rgbToHsv, distToSegment, strokesHit, pointInPolygon, bounds, straighten
  };
});

/* Notes Pro — doodle editor. Vector strokes (so a doodle can be re-opened and edited), text, and cut-out images.
   Opened by notes-pro.js through window.NotesProDoodle.open(ctx); returns a cropped PNG plus the editable data. */
(() => {
  'use strict';
  const C = window.NotesProCore;
  if (!C || window.NotesProDoodle) return;
  const doc0 = document;
  let S = null; // live session

  const TOOLS = ['ballpoint', 'pen', 'pencil', 'highlighter', 'eraser'];
  const PRESETS = ['#f44336', '#ff7043', '#fbc02d', '#43a047', '#2979ff', '#9c4dff', '#000000', '#3a3a3c', '#ffffff'];
  const toolSvg = {
    ballpoint: c => '<svg viewBox="0 0 30 62"><path d="M11 6h8l2 10v30l-6 12-6-12V16z" fill="#6b6f78"/><path d="M12 14h6v6h-6z" fill="#3d4047"/><path d="M13 48h4l-2 10z" fill="' + c + '"/></svg>',
    pen: c => '<svg viewBox="0 0 30 62"><path d="M10 6h10l2 14-7 28-7-28z" fill="#e8e9ee"/><path d="M15 20v22" stroke="#9a9ca4" stroke-width="1.2"/><path d="M12 42h6l-3 14z" fill="' + c + '"/></svg>',
    pencil: c => '<svg viewBox="0 0 30 62"><path d="M10 8h10v36l-5 12-5-12z" fill="#d9a066"/><path d="M10 44l5 12 5-12z" fill="#f1d7b1"/><path d="M13.2 51l1.8 5 1.8-5z" fill="#2b2b2e"/></svg>',
    highlighter: c => '<svg viewBox="0 0 30 62"><rect x="9" y="4" width="12" height="9" rx="2" fill="#e0443a"/><path d="M8 13h14v32l-3 8h-8l-3-8z" fill="#54565c"/><path d="M11 53h8l-1 4h-6z" fill="' + c + '"/></svg>',
    eraser: c => '<svg viewBox="0 0 30 62"><path d="M7 10h16v38H7z" fill="#8f9096"/><path d="M7 38h16v10H7z" fill="#5d5e64"/><path d="M7 10h16v7H7z" fill="#b8b9bf"/></svg>'
  };
  const mk = (tag, cls, html) => { const e = doc0.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const $ = sel => S.root.querySelector(sel);

  function newSession(ctx) {
    return {
      ctx, root: ctx.root, ic: ctx.ic, items: [], redo: [], tool: 'ballpoint', color: '#e53935', mode: 'draw', changed: false, popEl: null,
      cfg: {
        ballpoint: { w: 0.7, o: 1 }, pen: { w: 1.2, o: 1, sharp: 'Sharp', press: 50 }, pencil: { w: 0.9, o: 0.9 },
        highlighter: { w: 6, o: 0.5, straight: false }, eraser: { w: 5, style: 'precise' }
      },
      W: 0, H: 0, dpr: Math.min(window.devicePixelRatio || 1, 2), cur: null, obj: null
    };
  }

  /* ───────── drawing ───────── */
  function paintItem(g, it) {
    if (it.type === 'stroke') {
      const pts = it.pts; if (!pts.length) return;
      g.save(); g.lineCap = it.tool === 'highlighter' ? 'butt' : 'round'; g.lineJoin = 'round'; g.lineWidth = it.w;
      if (it.erase) g.globalCompositeOperation = 'destination-out';
      g.strokeStyle = it.color; g.globalAlpha = it.erase ? 1 : it.alpha;
      if (it.tool === 'highlighter') g.globalCompositeOperation = it.erase ? 'destination-out' : 'multiply';
      if (it.tool === 'pencil' && !it.erase) { g.shadowColor = it.color; g.shadowBlur = Math.max(1.2, it.w * 0.9); }
      g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
      if (pts.length === 1) g.lineTo(pts[0][0] + 0.01, pts[0][1]);
      for (let i = 1; i < pts.length - 1; i++) { const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2; g.quadraticCurveTo(pts[i][0], pts[i][1], mx, my); }
      if (pts.length > 1) g.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1]);
      g.stroke(); g.restore();
    } else if (it.type === 'text') {
      g.save(); g.fillStyle = it.color; g.font = '500 ' + it.size + 'px Roboto,system-ui,sans-serif'; g.textBaseline = 'top'; it.text.split('\n').forEach((ln, i) => g.fillText(ln, it.x, it.y + i * it.size * 1.3)); g.restore();
    } else if (it.type === 'img') {
      const im = imgCache(it.src); if (im.complete && im.naturalWidth) g.drawImage(im, it.x, it.y, it.w, it.h);
    }
  }
  const cache = new Map();
  function imgCache(src) { let i = cache.get(src); if (!i) { i = new Image(); i.onload = () => S && redraw(); i.src = src; cache.set(src, i); } return i; }
  function redraw(extra) {
    if (!S || !S.cv) return; const { cv, W, H, dpr } = S; const g = cv.getContext('2d'); const layer = S.layer; const lg = layer.getContext('2d');
    lg.setTransform(dpr, 0, 0, dpr, 0, 0); lg.clearRect(0, 0, W, H);
    S.items.forEach(it => paintItem(lg, it)); if (extra) paintItem(lg, extra);
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(layer, 0, 0);
  }
  function commit(it) { S.items.push(it); S.redo = []; S.changed = true; syncHead(); redraw(); }
  function px(w) { return C.mmToPx(w); }

  /* ───────── pointer handling on the canvas ───────── */
  function pt(e) { const r = S.cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top, e.pressure || 0.5]; }
  function onDown(e) {
    if (e.target !== S.cv || S.mode !== 'draw' || S.capture || e.button > 0) return; closePopup(); S.cv.setPointerCapture(e.pointerId);
    const p = pt(e); const t = S.tool; const c = S.cfg[t];
    if (t === 'eraser') { S.eraseStyle = c.style; S.cur = { type: 'stroke', tool: 'eraser', erase: c.style === 'precise', color: '#000', alpha: 1, w: px(c.w) * 1.6, pts: [[p[0], p[1]]], path: [[p[0], p[1]]] }; showRing(p); if (c.style === 'precise') redraw(S.cur); else strokeErase(S.cur); return; }
    const alpha = t === 'highlighter' ? c.o : t === 'pencil' ? Math.min(.92, c.o) : c.o;
    S.cur = { type: 'stroke', tool: t, color: S.color, alpha, w: t === 'highlighter' ? px(c.w) * 2.2 : px(c.w) * (t === 'pen' ? 1.1 : 1), pts: [[p[0], p[1]]], straight: t === 'highlighter' && c.straight };
    redraw(S.cur);
  }
  function onMove(e) {
    if (!S.cur) { return; } const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e]; const it = S.cur;
    for (const ev of evs) {
      const p = pt(ev); if (it.tool === 'eraser') { it.pts.push([p[0], p[1]]); it.path.push([p[0], p[1]]); showRing(p); } else if (it.straight) it.pts = C.straighten(it.pts[0], [p[0], p[1]]); else { const l = it.pts[it.pts.length - 1]; if (Math.hypot(p[0] - l[0], p[1] - l[1]) > 0.6) it.pts.push([p[0], p[1]]); }
    }
    if (it.tool === 'eraser' && !it.erase) strokeErase(it); else redraw(it);
  }
  function onUp() {
    if (!S.cur) return; const it = S.cur; S.cur = null; hideRing();
    if (it.tool === 'eraser') { if (it.erase && it.pts.length) { delete it.path; commit(it); } else if (S.pendingErase) { S.items = S.items.filter((_, i) => !S.pendingErase.includes(i)); S.pendingErase = null; S.redo = []; S.changed = true; syncHead(); redraw(); } return; }
    commit(it);
  }
  function strokeErase(it) { const hit = C.strokesHit(S.items, it.path, it.w / 2); S.pendingErase = (S.pendingErase || []).concat(hit); const keep = S.items.filter((_, i) => !S.pendingErase.includes(i)); const all = S.items; S.items = keep; redraw(); S.items = all; }
  let ring = null;
  function showRing(p) { if (!ring) { ring = mk('div', 'nd-eraser-ring'); S.stage.appendChild(ring); } const d = S.cur ? S.cur.w : 20; ring.style.width = ring.style.height = d + 'px'; ring.style.left = p[0] + 'px'; ring.style.top = p[1] + 'px'; }
  function hideRing() { ring?.remove(); ring = null; }

  /* ───────── header / tray ───────── */
  function syncHead() { if (!S) return; $('[data-d="undo"]').classList.toggle('np-dis', !S.items.length); $('[data-d="redo"]').classList.toggle('np-dis', !S.redo.length); $('[data-d="save"]').disabled = !S.items.length; $('[data-d="share"]').classList.toggle('np-dis', !S.items.length); }
  function renderTray() {
    const t = S.tool; const col = t === 'eraser' ? '#999' : S.color;
    $('.nd-tools').innerHTML = TOOLS.map(k => '<button class="nd-tool' + (k === t ? ' nd-on' : '') + '" data-t="' + k + '" aria-label="' + C.PEN_TOOLS[k].label + '">' + toolSvg[k](k === 'highlighter' ? S.color : k === 'eraser' ? '#999' : S.color) + '</button>').join('');
    $('.nd-right').innerHTML = t === 'eraser'
      ? '<button class="nd-opt nd-style" data-o="estyle" aria-label="Eraser type"><svg viewBox="0 0 24 24" style="fill:none;stroke:#eee"><circle cx="12" cy="12" r="8" stroke-dasharray="2 3"/><circle cx="12" cy="12" r="3.5"/></svg></button><button class="nd-opt" data-o="eico" aria-label="Eraser"><svg viewBox="0 0 24 24" style="fill:none;stroke:#eee"><path d="m7 21-4-4a2 2 0 0 1 0-2.8L14 3.2a2 2 0 0 1 2.8 0l4 4a2 2 0 0 1 0 2.8L11 20H7z"/><path d="M8 11l6 6"/></svg></button>'
      : '<button class="nd-opt nd-style" data-o="style" aria-label="Brush style"><svg viewBox="0 0 24 24" style="fill:none;stroke:#e6c36a"><path d="M3 15c3-8 5-8 7-3s4 5 6-1 3-5 5-2"/></svg></button><button class="nd-opt" data-o="color" aria-label="Colour"><span class="nd-col"><i style="--cl:' + col + '"></i></span></button>';
    $('.nd-tray').classList.toggle('nd-off', S.mode !== 'draw');
    S.root.querySelectorAll('.nd-bottom [data-m]').forEach(b => b.classList.toggle('np-on', b.dataset.m === S.mode));
  }
  function build() {
    const ic = S.ic;
    S.root.innerHTML = '<div class="np-bar"><button class="np-ib" data-d="back" aria-label="Back">' + ic('back') + '</button><span class="np-sp"></span><button class="np-ib np-dis" data-d="undo" aria-label="Undo">' + ic('undo') + '</button><button class="np-ib np-dis" data-d="redo" aria-label="Redo">' + ic('redo') + '</button><button class="np-ib np-dis" data-d="share" aria-label="Share">' + ic('share') + '</button><button class="np-text-btn" data-d="save" disabled>Save</button></div>' +
      '<div class="nd-stage"><canvas></canvas><div class="nd-tray"><div class="nd-tools"></div><span class="nd-div"></span><div class="nd-right" style="display:flex;align-items:center"></div></div></div>' +
      '<div class="nd-bottom"><button class="np-ib" data-m="draw" aria-label="Draw">' + ic('doodle') + '</button><button class="np-ib" data-m="text" aria-label="Text"><svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="14" rx="2.5" stroke-width="2"/><path d="M8.5 9.5h7M12 9.5v6"/></svg></button><button class="np-ib" data-m="capture" aria-label="Capture area"><svg viewBox="0 0 24 24"><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><path d="m9 15 6-6M9 9l6 6" opacity=".0"/><circle cx="9" cy="9.5" r="1.6"/><circle cx="9" cy="14.5" r="1.6"/><path d="m10.5 10.5 5-2.5M10.5 13.5l5 2.5"/></svg></button><button class="np-ib" data-m="add" aria-label="Add">' + ic('plus') + '</button></div>';
    S.stage = $('.nd-stage'); S.cv = $('canvas'); S.layer = doc0.createElement('canvas');
  }
  function size() {
    const r = S.stage.getBoundingClientRect(); if (r.width < 10) return false; S.W = Math.round(r.width); S.H = Math.round(r.height);
    S.cv.width = S.layer.width = Math.round(S.W * S.dpr); S.cv.height = S.layer.height = Math.round(S.H * S.dpr); redraw(); return true;
  }

  /* ───────── popups ───────── */
  function closePopup() { S?.popEl?.remove(); if (S) S.popEl = null; S?.stage?.querySelector('.nd-pop')?.remove(); }
  function placePop(el, anchor) {
    S.stage.appendChild(el); const sr = S.stage.getBoundingClientRect(), ar = anchor.getBoundingClientRect(); const w = el.offsetWidth, h = el.offsetHeight;
    let x = ar.left - sr.left + ar.width / 2 - w / 2; x = Math.max(8, Math.min(sr.width - w - 8, x)); el.style.left = x + 'px'; el.style.top = Math.max(8, ar.top - sr.top - h - 12) + 'px'; el.style.transformOrigin = (ar.left - sr.left + ar.width / 2 - x) + 'px 100%'; S.popEl = el;
  }
  function slider(label, valText, step, onStep, checker) {
    const wrap = mk('div'); wrap.innerHTML = '<div class="nd-lbl"><span>' + label + '</span><span>' + valText + '</span></div><div class="nd-slider"><div class="nd-trk' + (checker ? ' nd-chk' : '') + '" style="--cl:' + S.color + '"></div>' + (checker ? '' : '<div class="nd-dots">' + '<i></i>'.repeat(C.WIDTH_STEPS) + '</div>') + '<div class="nd-knob"></div></div>';
    const sl = wrap.querySelector('.nd-slider'), knob = wrap.querySelector('.nd-knob'), val = wrap.querySelector('.nd-lbl span:last-child');
    const set = f => { f = Math.max(0, Math.min(1, f)); knob.style.left = (9 + f * (sl.offsetWidth - 18)) + 'px'; return f; };
    requestAnimationFrame(() => set(step));
    const drag = e => { const r = sl.getBoundingClientRect(); const f = set((e.clientX - r.left - 9) / (r.width - 18)); const txt = onStep(f); if (txt != null) val.textContent = txt; };
    sl.addEventListener('pointerdown', e => { sl.setPointerCapture(e.pointerId); drag(e); sl.onpointermove = drag; }); sl.addEventListener('pointerup', () => { sl.onpointermove = null; });
    return wrap;
  }
  function colourRow(selfPick) {
    const t = S.tool; const alt = t === 'highlighter' ? ['#f8bbd0', '#c8e6c9'] : ['#e04a2f', '#2f55c9']; const row = mk('div', 'nd-cols');
    row.innerHTML = '<button data-c="' + S.color + '" aria-label="Current colour"><span class="nd-sw nd-cur" style="background:' + S.color + '"></span></button>' + alt.map(c => '<button data-c="' + c + '"><span class="nd-sw" style="background:' + c + '"></span></button>').join('') + '<button data-c="*" aria-label="More colours"><span class="nd-rb"></span></button>';
    row.onclick = e => { const b = e.target.closest('[data-c]'); if (!b) return; if (b.dataset.c === '*') { closePopup(); openPicker(); } else { S.color = b.dataset.c; renderTray(); closePopup(); } };
    return row;
  }
  function toolPopup(anchor) {
    closePopup(); const t = S.tool, cfg = S.cfg[t], meta = C.PEN_TOOLS[t]; const el = mk('div', 'nd-pop'); el.innerHTML = '<h4>' + meta.label + '</h4>';
    const prev = mk('div', 'nd-prev', '<canvas width="400" height="100"></canvas>'); el.appendChild(prev);
    const drawPrev = () => { const cv = prev.firstChild, g = cv.getContext('2d'); g.clearRect(0, 0, 400, 100); if (t === 'eraser') { g.fillStyle = '#8a8a8e'; g.beginPath(); g.arc(200, 50, Math.min(40, 6 + px(cfg.w) * 1.5), 0, 7); g.fill(); return; } paintItem(g, { type: 'stroke', tool: t, color: S.color, alpha: t === 'highlighter' ? cfg.o : cfg.o, w: Math.min(34, (t === 'highlighter' ? px(cfg.w) * 1.4 : px(cfg.w) * 2)), pts: [[30, 62], [110, 36], [200, 62], [290, 38], [370, 56]] }); };
    drawPrev();
    if (t === 'eraser') {
      const seg = mk('div', 'nd-seg'); seg.innerHTML = [['stroke', 'Stroke<br>eraser'], ['precise', 'Precise<br>eraser'], ['all', 'Erase all']].map(x => '<button data-s="' + x[0] + '" class="' + (cfg.style === x[0] ? 'np-on' : '') + '">' + x[1] + '</button>').join('');
      const lab = mk('div', 'nd-lbl', '<span>Style</span><span></span>'); el.appendChild(lab); el.appendChild(seg);
      seg.onclick = e => { const b = e.target.closest('[data-s]'); if (!b) return; if (b.dataset.s === 'all') { closePopup(); eraseAll(); return; } cfg.style = b.dataset.s; seg.querySelectorAll('button').forEach(x => x.classList.toggle('np-on', x === b)); sizeRow.style.display = ''; drawPrev(); };
      var sizeRow = slider('Size', cfg.w + ' mm', C.stepFromWidth('eraser', cfg.w) / (C.WIDTH_STEPS - 1), f => { cfg.w = C.widthFromStep('eraser', Math.round(f * (C.WIDTH_STEPS - 1))); drawPrev(); return cfg.w + ' mm'; }); el.appendChild(sizeRow);
    } else {
      el.appendChild(slider('Width', cfg.w + ' mm', C.stepFromWidth(t, cfg.w) / (C.WIDTH_STEPS - 1), f => { cfg.w = C.widthFromStep(t, Math.round(f * (C.WIDTH_STEPS - 1))); drawPrev(); return cfg.w + ' mm'; }));
      if (t === 'pen') {
        el.appendChild(slider('Tip sharpness', cfg.sharp, cfg.sharp === 'Sharp' ? 1 : 0.2, f => { cfg.sharp = f > 0.5 ? 'Sharp' : 'Soft'; return cfg.sharp; }));
        el.appendChild(slider('Pressure sensitivity', cfg.press + '%', cfg.press / 100, f => { cfg.press = Math.round(f * 100); return cfg.press + '%'; }));
      }
      if (t !== 'pencil') el.appendChild(slider('Opacity', Math.round(cfg.o * 100) + '%', cfg.o, f => { cfg.o = Math.max(0.05, Math.round(f * 100) / 100); drawPrev(); return Math.round(cfg.o * 100) + '%'; }, true));
      const cl = mk('div', 'nd-lbl', '<span>Colour</span><span></span>'); if (t !== 'pencil') { el.appendChild(cl); el.appendChild(colourRow()); }
      if (t === 'highlighter') { const r = mk('div', 'nd-row', '<span>Straight line</span><i class="np-sw' + (cfg.straight ? ' np-on' : '') + '"></i>'); r.style.marginTop = '14px'; r.onclick = () => { cfg.straight = !cfg.straight; r.querySelector('.np-sw').classList.toggle('np-on', cfg.straight); }; el.appendChild(r); }
    }
    placePop(el, anchor);
  }
  function eraseAll() {
    if (!S.items.length) return S.ctx.toast('Nothing to erase');
    ask('Erase all drawings?', 'Cancel', 'Erase', () => { S.items = []; S.redo = []; S.changed = true; syncHead(); redraw(); });
  }
  function ask(title, no, yes, fn) {
    const d = mk('div', 'np-dialog np-show', '<h3>' + title + '</h3><div class="np-dbtn"><button class="np-acc" data-n>' + no + '</button><button class="np-bad" data-y>' + yes + '</button></div>'); d.style.zIndex = 30; const sc = mk('div', 'np-scrim np-show'); sc.style.zIndex = 29;
    S.root.appendChild(sc); S.root.appendChild(d); const done = () => { d.remove(); sc.remove(); S.dlg = null; }; S.dlg = done; d.onclick = e => { if (e.target.closest('[data-y]')) { done(); fn(); } else if (e.target.closest('[data-n]')) done(); }; sc.onclick = done;
  }

  /* ───────── colour picker (Grid / Ring) ───────── */
  function openPicker() {
    closePopup(); let tab = 'grid'; let hsv = C.rgbToHsv.apply(null, C.hexToRgb(S.color)); const el = mk('div', 'nd-colpick');
    const draw = () => {
      const col = C.rgbToHex.apply(null, C.hsvToRgb(hsv[0], hsv[1], hsv[2])); el.style.setProperty('--cl', col);
      el.innerHTML = '<div class="nd-cp-top"><button class="np-ib" data-p="eye" aria-label="Pick from canvas"><svg viewBox="0 0 24 24"><path d="m4 20 1-4 9-9 3 3-9 9zM14 7l3-3a2 2 0 0 1 3 3l-3 3"/></svg></button><div class="nd-tabs"><button data-p="grid" class="' + (tab === 'grid' ? 'np-on' : '') + '">Grid</button><button data-p="ring" class="' + (tab === 'ring' ? 'np-on' : '') + '">Ring</button></div></div>' +
        (tab === 'grid' ? '<div class="nd-grid">' + gridCols().map(c => '<i data-g="' + c + '" style="background:' + c + '"></i>').join('') + '</div>' : '<div class="nd-wheel"><canvas width="520" height="520"></canvas><div class="nd-sv"><canvas width="200" height="200"></canvas><div class="nd-sk"></div></div><div class="nd-wk"></div></div>') +
        '<div class="nd-slider" style="margin:6px 0 0"><div class="nd-trk nd-chk" style="--cl:' + col + '"></div><div class="nd-knob" style="left:calc(100% - 9px)"></div></div>' +
        '<div class="nd-cp-bot"><span class="nd-cur-sw"></span><div class="nd-pre">' + PRESETS.map(c => '<button data-pc="' + c + '" class="' + (c.toLowerCase() === col.toLowerCase() ? 'np-on' : '') + '"><i style="background:' + c + '"></i></button>').join('') + '<button data-p="done" class="nd-plus" aria-label="Use colour">✓</button></div></div>';
      if (tab === 'ring') paintRing();
    };
    const gridCols = () => { const out = []; const rows = 10; for (let r = 0; r < rows; r++) for (let c = 0; c < 12; c++) { if (c === 0) { const v = Math.round(255 * (1 - r / (rows - 1))); out.push(C.rgbToHex(v, v, v)); } else out.push(C.rgbToHex.apply(null, C.hsvToRgb((c - 1) * (360 / 11), r < 5 ? 0.35 + r * 0.13 : 1, r < 5 ? 1 : 1 - (r - 5) * 0.17))); } return out; };
    function paintRing() {
      const wheel = el.querySelector('.nd-wheel'), cv = wheel.querySelector('canvas'), g = cv.getContext('2d'); const R = 260, ri = 190; const img = g.createImageData(520, 520);
      for (let y = 0; y < 520; y++) for (let x = 0; x < 520; x++) { const dx = x - R, dy = y - R, d = Math.hypot(dx, dy); if (d <= R && d >= ri) { const h = (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360; const [r, gg, b] = C.hsvToRgb(h, 1, 1); const i = (y * 520 + x) * 4; img.data[i] = r; img.data[i + 1] = gg; img.data[i + 2] = b; img.data[i + 3] = 255; } }
      g.putImageData(img, 0, 0); paintSV(); placeKnobs();
      const hueDrag = e => { const r = wheel.getBoundingClientRect(); const x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2; hsv[0] = (Math.atan2(y, x) * 180 / Math.PI + 360) % 360; paintSV(); placeKnobs(); sync(); };
      wheel.onpointerdown = e => { if (e.target.closest('.nd-sv')) return; wheel.setPointerCapture(e.pointerId); hueDrag(e); wheel.onpointermove = hueDrag; }; wheel.onpointerup = () => wheel.onpointermove = null;
      const sv = el.querySelector('.nd-sv'); const svDrag = e => { const r = sv.getBoundingClientRect(); hsv[1] = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); hsv[2] = 1 - Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)); placeKnobs(); sync(); };
      sv.onpointerdown = e => { e.stopPropagation(); sv.setPointerCapture(e.pointerId); svDrag(e); sv.onpointermove = svDrag; }; sv.onpointerup = () => sv.onpointermove = null;
    }
    function paintSV() { const c = el.querySelector('.nd-sv canvas'); if (!c) return; const g = c.getContext('2d'); const hue = C.rgbToHex.apply(null, C.hsvToRgb(hsv[0], 1, 1)); g.fillStyle = hue; g.fillRect(0, 0, 200, 200); let gr = g.createLinearGradient(0, 0, 200, 0); gr.addColorStop(0, '#fff'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 200, 200); gr = g.createLinearGradient(0, 0, 0, 200); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, '#000'); g.fillStyle = gr; g.fillRect(0, 0, 200, 200); }
    function placeKnobs() { const w = el.querySelector('.nd-wheel'); if (!w) return; const k = w.querySelector('.nd-wk'), sk = w.querySelector('.nd-sk'); const rr = w.offsetWidth / 2, mid = rr * (1 + 190 / 260) / 1 / 1; const rad = rr * ((260 + 190) / 2) / 260; const a = hsv[0] * Math.PI / 180; k.style.left = (rr + Math.cos(a) * rad) + 'px'; k.style.top = (rr + Math.sin(a) * rad) + 'px'; k.style.background = C.rgbToHex.apply(null, C.hsvToRgb(hsv[0], 1, 1)); sk.style.left = hsv[1] * 100 + '%'; sk.style.top = (1 - hsv[2]) * 100 + '%'; }
    function sync() { const col = C.rgbToHex.apply(null, C.hsvToRgb(hsv[0], hsv[1], hsv[2])); el.style.setProperty('--cl', col); el.querySelector('.nd-cur-sw').style.background = col; el.querySelector('.nd-trk').style.setProperty('--cl', col); S.color = col; renderTray(); }
    el.addEventListener('click', e => {
      const p = e.target.closest('[data-p]'), g = e.target.closest('[data-g]'), pc = e.target.closest('[data-pc]');
      if (g) { S.color = g.dataset.g; hsv = C.rgbToHsv.apply(null, C.hexToRgb(S.color)); renderTray(); draw(); } if (pc) { S.color = pc.dataset.pc; hsv = C.rgbToHsv.apply(null, C.hexToRgb(S.color)); renderTray(); draw(); }
      if (p && (p.dataset.p === 'grid' || p.dataset.p === 'ring')) { tab = p.dataset.p; draw(); } if (p && p.dataset.p === 'done') { el.remove(); S.popEl = null; }
      if (p && p.dataset.p === 'eye') { S.ctx.toast('Tap the canvas to pick a colour'); el.remove(); S.eye = true; }
    });
    draw(); S.stage.appendChild(el); S.popEl = el;
  }

  /* ───────── modes: text, capture, add ───────── */
  function setMode(m) {
    if (S.mode === 'text') finishText(); closePopup(); clearObj(); S.mode = m; renderTray();
    if (m === 'capture') startCapture(); if (m === 'add') { S.mode = 'draw'; renderTray(); addMenu(); }
  }
  function startTextAt(x, y) {
    finishText(); const t = mk('div', 'nd-textbox'); t.contentEditable = 'true'; t.dataset.ph = 'Enter text'; t.style.left = x + 'px'; t.style.top = y + 'px'; S.stage.appendChild(t); S.textEl = t; setTimeout(() => t.focus(), 30);
    t.onblur = () => setTimeout(() => { if (S.textEl === t && doc0.activeElement !== t) finishText(); }, 120);
  }
  function finishText() {
    const t = S.textEl; if (!t) return; S.textEl = null; const txt = t.innerText.replace(/\n+$/, ''); const x = parseFloat(t.style.left) + 9, y = parseFloat(t.style.top) + 4; t.remove();
    if (txt.trim()) commit({ type: 'text', x, y, text: txt, size: 17, color: S.color === '#ffffff' ? '#000000' : S.color });
  }
  function clearObj() { S.obj?.el.remove(); S.objMenu?.remove(); S.obj = null; S.objMenu = null; }
  function startCapture() {
    const cap = mk('div', 'nd-cap'); cap.innerHTML = '<div class="nd-cap-top"><button class="nd-cap-x" data-c="x" aria-label="Cancel">' + S.ic('close') + '</button></div><div class="nd-cap-msg">Drag to select a rectangular area</div><div class="nd-cap-modes"><button data-k="rect" class="np-on" aria-label="Rectangle"><svg viewBox="0 0 24 24"><rect x="5" y="5" width="14" height="14" rx="1"/></svg></button><button data-k="free" aria-label="Freehand"><svg viewBox="0 0 24 24"><path d="M4 14c2-7 6-9 9-6s2 7 7 3"/></svg></button><button data-k="oval" aria-label="Oval"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7"/></svg></button></div>';
    S.stage.appendChild(cap); S.capture = { el: cap, kind: 'rect' }; const msg = { rect: 'Drag to select a rectangular area', free: 'Trace the region you want to capture', oval: 'Drag to select an oval area' };
    const stageRect = () => S.stage.getBoundingClientRect(); let box = null, svg = null, pts = null, act = null;
    const reset = () => { box?.remove(); svg?.remove(); act?.remove(); box = svg = act = null; pts = null; };
    cap.onclick = e => {
      if (e.target.closest('[data-c="x"]')) { endCapture(); return; } const k = e.target.closest('[data-k]'); if (k) { S.capture.kind = k.dataset.k; cap.querySelectorAll('[data-k]').forEach(b => b.classList.toggle('np-on', b === k)); cap.querySelector('.nd-cap-msg').textContent = msg[k.dataset.k]; reset(); }
    };
    let sx = 0, sy = 0;
    cap.onpointerdown = e => { if (e.target.closest('.nd-cap-top,.nd-cap-modes,.nd-cap-act')) return; reset(); const r = stageRect(); sx = e.clientX - r.left; sy = e.clientY - r.top; cap.setPointerCapture(e.pointerId); cap.querySelector('.nd-cap-msg').style.display = 'none';
      if (S.capture.kind === 'free') { pts = [[sx, sy]]; svg = doc0.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('class', 'nd-cap-path'); svg.innerHTML = '<path fill="rgba(255,255,255,.12)" stroke="#fff" stroke-width="1.6" stroke-dasharray="4 4" d=""/>'; cap.appendChild(svg); } else { box = mk('div', 'nd-cap-box' + (S.capture.kind === 'oval' ? ' nd-oval' : '')); cap.appendChild(box); } cap.dragging = true; };
    cap.onpointermove = e => { if (!cap.dragging) return; const r = stageRect(); const x = Math.max(0, Math.min(r.width, e.clientX - r.left)), y = Math.max(0, Math.min(r.height, e.clientY - r.top));
      if (pts) { pts.push([x, y]); svg.firstChild.setAttribute('d', 'M' + pts.map(p => p.join(' ')).join('L')); } else { box.style.left = Math.min(sx, x) + 'px'; box.style.top = Math.min(sy, y) + 'px'; box.style.width = Math.abs(x - sx) + 'px'; box.style.height = Math.abs(y - sy) + 'px'; } };
    cap.onpointerup = e => {
      if (!cap.dragging) return; cap.dragging = false; let b;
      if (pts) { if (pts.length < 6) return reset(); b = C.bounds(pts); } else { b = { x: parseFloat(box.style.left), y: parseFloat(box.style.top), w: parseFloat(box.style.width), h: parseFloat(box.style.height) }; if (b.w < 12 || b.h < 12) return reset(); }
      act = mk('div', 'nd-cap-act', '<button data-a="ins">Insert</button><button data-a="cancel">Cancel</button>'); act.style.left = (b.x + b.w / 2) + 'px'; act.style.top = Math.max(84, b.y - 54) + 'px'; cap.appendChild(act);
      act.onclick = ev => { const a = ev.target.closest('[data-a]'); if (!a) return; if (a.dataset.a === 'cancel') { reset(); return; } insertCapture(b, S.capture.kind, pts); endCapture(); };
    };
  }
  function endCapture() { S.capture?.el.remove(); S.capture = null; S.mode = 'draw'; renderTray(); }
  function insertCapture(b, kind, pts) {
    const d = S.dpr; const out = doc0.createElement('canvas'); out.width = Math.round(b.w * d); out.height = Math.round(b.h * d); const g = out.getContext('2d');
    g.save(); if (kind === 'oval') { g.beginPath(); g.ellipse(out.width / 2, out.height / 2, out.width / 2, out.height / 2, 0, 0, 7); g.clip(); } else if (kind === 'free') { g.beginPath(); pts.forEach((p, i) => i ? g.lineTo((p[0] - b.x) * d, (p[1] - b.y) * d) : g.moveTo((p[0] - b.x) * d, (p[1] - b.y) * d)); g.closePath(); g.clip(); }
    g.drawImage(S.cv, Math.round(b.x * d), Math.round(b.y * d), out.width, out.height, 0, 0, out.width, out.height); g.restore();
    selectObj({ type: 'img', src: out.toDataURL('image/png'), x: b.x, y: b.y, w: b.w, h: b.h }, true);
  }
  function selectObj(it, fresh) {
    clearObj(); const el = mk('div', 'nd-obj'); el.innerHTML = '<img alt="" src="' + it.src + '">'; el.style.cssText = 'left:' + it.x + 'px;top:' + it.y + 'px;width:' + it.w + 'px;height:' + it.h + 'px'; S.stage.appendChild(el);
    const h = mk('i', 'nd-h nd-br'); el.appendChild(h); S.obj = { it, el }; if (fresh) { /* not yet part of the drawing until the person leaves it */ }
    const menu = mk('div', 'nd-menu'); const I = S.ic; menu.innerHTML = [['copy', 'Copy', 'files'], ['cut', 'Cut', 'clear'], ['del', 'Delete', 'trash'], ['save', 'Save', 'share']].map(x => '<button data-o="' + x[0] + '">' + I(x[2]) + x[1] + '</button>').join(''); S.stage.appendChild(menu); S.objMenu = menu;
    const place = () => { menu.style.left = (it.x + it.w / 2) + 'px'; menu.style.top = Math.max(6, it.y - 62) + 'px'; }; place();
    let drag = null, scale = null; el.onpointerdown = e => { e.stopPropagation(); el.setPointerCapture(e.pointerId); const t = e.target === h; drag = { t, x: e.clientX, y: e.clientY, ix: it.x, iy: it.y, iw: it.w, ih: it.h }; };
    el.onpointermove = e => { if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (drag.t) { const k = Math.max(0.2, (drag.iw + dx) / drag.iw); it.w = drag.iw * k; it.h = drag.ih * k; } else { it.x = drag.ix + dx; it.y = drag.iy + dy; } el.style.cssText = 'left:' + it.x + 'px;top:' + it.y + 'px;width:' + it.w + 'px;height:' + it.h + 'px'; place(); };
    el.onpointerup = () => { drag = null; };
    menu.onclick = e => { const b = e.target.closest('[data-o]'); if (!b) return; const k = b.dataset.o; const done = () => { clearObj(); };
      if (k === 'copy') { commit({ ...it, x: it.x + 14, y: it.y + 14 }); done(); S.ctx.toast('Copied'); } if (k === 'cut') { commit({ ...it }); done(); S.ctx.toast('Cut to clipboard'); S.items.pop(); S.redo = []; redraw(); }
      if (k === 'del') done(); if (k === 'save') { const a = doc0.createElement('a'); a.href = it.src; a.download = 'cutout.png'; doc0.body.appendChild(a); a.click(); a.remove(); } };
    S.stage.addEventListener('pointerdown', S.objAway = e => { if (S.obj && !e.target.closest('.nd-obj,.nd-menu')) { commit({ ...S.obj.it }); clearObj(); } }, { once: true, capture: true });
  }
  function addMenu() {
    const a = S.root.querySelector('[data-m="add"]'); const m = mk('div', 'nd-pop'); m.style.padding = '6px 0'; m.style.width = '170px'; m.innerHTML = '<button class="np-srow" data-f="photo" style="min-height:48px;padding:10px 16px;font-size:14px">' + S.ic('photo') + 'Photos</button><button class="np-srow" data-f="cam" style="min-height:48px;padding:10px 16px;font-size:14px">' + S.ic('camera') + 'Take photo</button>';
    placePop(m, a); m.style.left = 'auto'; m.style.right = '10px'; m.onclick = e => { const b = e.target.closest('[data-f]'); if (!b) return; closePopup(); const i = doc0.createElement('input'); i.type = 'file'; i.accept = 'image/*'; if (b.dataset.f === 'cam') i.setAttribute('capture', 'environment'); i.style.cssText = 'position:fixed;left:-9999px'; doc0.body.appendChild(i);
      i.onchange = () => { const f = i.files[0]; i.remove(); if (!f) return; const u = URL.createObjectURL(f); const im = new Image(); im.onload = () => { const k = Math.min(1, (S.W * 0.7) / im.naturalWidth, (S.H * 0.5) / im.naturalHeight); const cv = doc0.createElement('canvas'); cv.width = Math.round(im.naturalWidth * Math.min(1, 1100 / Math.max(im.naturalWidth, im.naturalHeight))); cv.height = Math.round(im.naturalHeight * cv.width / im.naturalWidth); cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height); URL.revokeObjectURL(u); selectObj({ type: 'img', src: cv.toDataURL('image/jpeg', 0.8), x: 30, y: 100, w: im.naturalWidth * k, h: im.naturalHeight * k }, true); }; im.src = u; }; i.click(); };
  }

  /* ───────── save / back ───────── */
  function exportResult() {
    if (S.obj) { commit({ ...S.obj.it }); clearObj(); } finishText(); if (!S.items.length) return null;
    const pad = 24; const pts = []; S.items.forEach(it => { if (it.type === 'stroke') it.pts.forEach(p => pts.push([p[0] - it.w / 2, p[1] - it.w / 2], [p[0] + it.w / 2, p[1] + it.w / 2])); else if (it.type === 'text') { const lines = it.text.split('\n'); pts.push([it.x, it.y], [it.x + Math.max(...lines.map(l => l.length)) * it.size * 0.6, it.y + lines.length * it.size * 1.3]); } else pts.push([it.x, it.y], [it.x + it.w, it.y + it.h]); });
    const b = C.bounds(pts); const x0 = Math.max(0, b.x - pad), y0 = Math.max(0, b.y - pad); const w = Math.max(160, Math.min(S.W - x0, b.w + pad * 2)), h = Math.max(100, Math.min(S.H - y0, b.h + pad * 2));
    const shifted = S.items.map(it => it.type === 'stroke' ? { ...it, pts: it.pts.map(p => [p[0] - x0, p[1] - y0]) } : { ...it, x: it.x - x0, y: it.y - y0 });
    const cv = doc0.createElement('canvas'); cv.width = Math.round(w * S.dpr); cv.height = Math.round(h * S.dpr); const layer = doc0.createElement('canvas'); layer.width = cv.width; layer.height = cv.height; const lg = layer.getContext('2d'); lg.setTransform(S.dpr, 0, 0, S.dpr, 0, 0); shifted.forEach(it => paintItem(lg, it));
    const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(layer, 0, 0);
    return { png: cv.toDataURL('image/png'), w: Math.round(w), h: Math.round(h), data: { v: 1, W: Math.round(w), H: S.H, items: shifted.map(it => it.type === 'img' ? it : it) } };
  }
  function finish(res) { const ctx = S.ctx; teardown(); ctx.save(res); }
  function teardown() { S.dlg?.(); closePopup(); hideRing(); try { S.stage.removeEventListener('pointerdown', S.objAway, true); } catch (_) {} const r = S.root; S = null; window.removeEventListener('resize', onResize); r.innerHTML = ''; }
  function onResize() { if (S && size()) redraw(); }
  function back() {
    if (!S) return false; if (S.dlg) { S.dlg(); return true; } if (S.capture) { endCapture(); return true; } if (S.popEl || S.stage.querySelector('.nd-pop,.nd-colpick')) { closePopup(); S.stage.querySelector('.nd-colpick')?.remove(); return true; } if (S.obj) { clearObj(); return true; }
    if (S.textEl) { finishText(); return true; }
    if (S.changed && S.items.length) ask('Discard this doodle?', 'Keep editing', 'Discard', () => { const ctx = S.ctx; teardown(); ctx.close(); }); else { const ctx = S.ctx; teardown(); ctx.close(); }
    return true;
  }

  function open(ctx) {
    S = newSession(ctx); build(); renderTray(); syncHead();
    const init = () => {
      if (!S) return; if (!size()) return setTimeout(init, 60);
      if (ctx.data && Array.isArray(ctx.data.items)) { S.items = ctx.data.items.map(it => ({ ...it })); redraw(); syncHead(); }
    };
    setTimeout(init, 30); window.addEventListener('resize', onResize);
    S.root.onclick = e => {
      const d = e.target.closest('[data-d]'); const t = e.target.closest('[data-t]'); const m = e.target.closest('[data-m]'); const o = e.target.closest('[data-o]');
      if (d) { const k = d.dataset.d; ctx.hap(); if (k === 'back') back(); if (k === 'save') { const r = exportResult(); if (r) finish(r); } if (k === 'undo' && S.items.length) { S.redo.push(S.items.pop()); syncHead(); redraw(); } if (k === 'redo' && S.redo.length) { S.items.push(S.redo.pop()); syncHead(); redraw(); } if (k === 'share') { const r = exportResult(); if (r) { fetch(r.png).then(x => x.blob()).then(bl => { const f = new File([bl], 'doodle.png', { type: 'image/png' }); if (navigator.canShare?.({ files: [f] })) navigator.share({ files: [f] }).catch(() => {}); else { const a = doc0.createElement('a'); a.href = r.png; a.download = 'doodle.png'; a.click(); } }); } } return; }
      if (t) { const k = t.dataset.t; ctx.hap(); if (S.mode !== 'draw') { S.mode = 'draw'; clearObj(); } if (S.tool === k && !S.popEl) { S.tool = k; renderTray(); toolPopup(S.root.querySelector('[data-t="' + k + '"]')); } else { closePopup(); S.tool = k; renderTray(); const tool = S.root.querySelector('[data-t="' + k + '"]'); tool.insertAdjacentHTML('beforeend', '<span class="nd-tip">' + ({ ballpoint: 'Ballpoint', pen: 'Pen', pencil: 'Pencil', highlighter: 'Highlighter', eraser: 'Eraser' }[k]) + '</span>'); setTimeout(() => tool.querySelector('.nd-tip')?.remove(), 900); } return; }
      if (o) { const k = o.dataset.o; if (k === 'style') toolPopup(S.root.querySelector('.nd-tool.nd-on')); if (k === 'color') openPicker(); if (k === 'estyle' || k === 'eico') toolPopup(S.root.querySelector('.nd-tool.nd-on')); return; }
      if (m) { ctx.hap(); const k = m.dataset.m; if (k === S.mode && k !== 'add') return; if (S.mode === 'capture') endCapture(); setMode(k); }
    };
    const st = S.stage; st.addEventListener('pointerdown', e => { if (!S) return; if (S.eye && e.target === S.cv) { const r = S.cv.getBoundingClientRect(); const p = S.cv.getContext('2d').getImageData(Math.round((e.clientX - r.left) * S.dpr), Math.round((e.clientY - r.top) * S.dpr), 1, 1).data; S.color = C.rgbToHex(p[0], p[1], p[2]); S.eye = false; renderTray(); return; } if (S.mode === 'text' && e.target === S.cv) { e.preventDefault(); const r = S.stage.getBoundingClientRect(); startTextAt(e.clientX - r.left, e.clientY - r.top); return; } onDown(e); });
    st.addEventListener('pointermove', e => onMove(e)); st.addEventListener('pointerup', onUp); st.addEventListener('pointercancel', onUp);
  }
  window.NotesProDoodle = { open, back, _session: () => S };
})();

/* Notes Pro — the app. List · editor (blocks, slash menu, format panel, tables, skins, find, reminders, lock) · settings.
   Pure logic lives in notes-pro-core.js, the doodle editor in notes-pro-doodle.js. Public API: window.ShytphoneNotesPro. */
(() => {
  'use strict';
  const C = window.NotesProCore;
  const view = document.getElementById('notesProView');
  if (!C || !view || window.ShytphoneNotesPro) return;
  const doc0 = window.document;
  const tg = window.Telegram?.WebApp;

  /* ───────────── storage ─────────────
     Account-scoped like the rest of the phone. Every key contains "shytphone-notes", which the Android backup registry's
     Notes module already matches after stripping the scope, so Notes Pro is inside Sheesh Backup without a new module. */
  const uid0 = Number(tg?.initDataUnsafe?.user?.id) || 0;
  const SCOPE = uid0 > 0 ? 'shytphone:user:' + uid0 + ':' : 'shytphone:guest:';
  const KEY = SCOPE + 'shytphone-notes-pro.store';
  const MKEY = SCOPE + 'shytphone-notes-pro.media.';
  const readJSON = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (_) { return null; } };
  let S = C.normalizeStore(readJSON(KEY));
  let saveTimer = 0;
  function save(now) {
    clearTimeout(saveTimer);
    const go = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (_) { toast('Storage is full. Free some space to keep saving.'); } };
    if (now) go(); else saveTimer = setTimeout(go, 220);
  }
  // Older Notes Pro migrations could import protected classic notes without a gate.
  // Apply this once to existing imports; an explicit later opt-out is respected.
  function guardExistingLegacySecrets() {
    if (!S.settings.legacySecretGuard && S.notes.concat(S.trash).some(n => n.secret && n.id.startsWith('legacy-'))) {
      S.settings.secretLock = true;
      S.settings.legacySecretGuard = true;
      save(true);
    }
  }
  const media = new Map();
  const mediaGet = mid => {
    if (!mid) return null;
    if (media.has(mid)) return media.get(mid);
    const v = readJSON(MKEY + mid); if (v) media.set(mid, v); return v;
  };
  function mediaPut(rec, mid) {
    mid = mid || C.uid('m');
    try { localStorage.setItem(MKEY + mid, JSON.stringify(rec)); } catch (_) { toast('Not enough storage for this attachment.'); return null; }
    media.set(mid, rec); return mid;
  }
  function mediaGc() {
    try {
      const used = new Set();
      S.notes.concat(S.trash).forEach(n => n.blocks.forEach(b => { if (b.mid) used.add(b.mid); }));
      const prefix = MKEY; const drop = [];
      for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith(prefix) && !used.has(k.slice(prefix.length))) drop.push(k); }
      drop.forEach(k => localStorage.removeItem(k));
    } catch (_) {}
  }

  /* ───────────── tiny helpers ───────────── */
  const $ = (sel, root) => (root || view).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || view).querySelectorAll(sel));
  const esc = C.esc;
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  const hap = () => { try { navigator.vibrate?.(8); window.Capacitor?.Plugins?.Haptics?.impact?.({ style: 'LIGHT' }); } catch (_) {} };
  const raf = f => requestAnimationFrame(f);
  const ICON = {
    back: '<path d="M19 12H5M12 19l-7-7 7-7"/>', undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>', redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
    paste: '<rect x="5" y="5" width="14" height="16" rx="2"/><path d="M9 5V3h6v2M8 10h8M8 14h8"/>',
    more: '<circle cx="12" cy="5" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="19" r="1.4" fill="currentColor"/>',
    share: '<circle cx="18" cy="5" r="2.6"/><circle cx="6" cy="12" r="2.6"/><circle cx="18" cy="19" r="2.6"/><path d="m8.3 10.8 7.4-4.3M8.3 13.2l7.4 4.3"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/>', check: '<circle cx="12" cy="12" r="9"/><path d="m8 12.3 2.8 2.8L16.3 9.4"/>', tick: '<path d="m5 12.5 4.5 4.5L19 7"/>',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>', plus: '<path d="M12 5v14M5 12h14"/>', close: '<path d="M18 6 6 18M6 6l12 12"/>',
    wand: '<path d="m14 7 3 3M5 19l9.5-9.5a2 2 0 0 1 3 3L8 22" transform="translate(0 -3)"/><path d="M18 3v3M16.5 4.5h3M6 3v2M5 4h2M20 12v2M19 13h2"/>',
    clear: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="m4 20 16-16"/>', chevup: '<path d="m6 15 6-6 6 6"/>', side: '<rect x="3.5" y="4.5" width="17" height="15" rx="3"/><path d="M9.5 4.5v15"/>',
    cloud: '<path d="M7 18a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 9.5a4.25 4.25 0 0 1-.5 8.5z"/>', ul: '<circle cx="5" cy="7" r="1.2" fill="currentColor"/><circle cx="5" cy="12" r="1.2" fill="currentColor"/><circle cx="5" cy="17" r="1.2" fill="currentColor"/><path d="M10 7h10M10 12h10M10 17h10"/>',
    ol: '<path d="M10 7h10M10 12h10M10 17h10M4 5.5l1.4-.8V9M3.8 14h2.5l-2.5 3h2.6"/>', indent: '<path d="M4 6h16M10 10h10M10 14h10M4 18h16M4 9.5l3.2 2.5L4 14.5z"/>', outdent: '<path d="M4 6h16M10 10h10M10 14h10M4 18h16M7.2 9.5 4 12l3.2 2.5z"/>',
    left: '<path d="M4 6h16M4 10.5h10M4 15h16M4 19.5h10"/>', center: '<path d="M4 6h16M7 10.5h10M4 15h16M7 19.5h10"/>', right: '<path d="M4 6h16M10 10.5h10M4 15h16M10 19.5h10"/>',
    divider: '<path d="M4 8h16M4 12h16M4 16h16"/>', photo: '<rect x="3.5" y="4.5" width="17" height="15" rx="3.5"/><circle cx="9" cy="10" r="1.8"/><path d="m4 17 5-4.5 4 3.5 3-2.5 4 3.5"/>',
    camera: '<path d="M4 8h3l1.6-2.4h6.8L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.6"/>',
    doodle: '<path d="m4 20 1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19z"/><path d="m14.5 6.5 3 3"/>', table: '<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><path d="M3.5 10h17M3.5 14.5h17M12 5v14"/>',
    files: '<path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>', scan: '<path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><rect x="8" y="8" width="8" height="8" rx="1.5"/>',
    trash: '<path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13M10 11v6M14 11v6"/>', restore: '<path d="M4 12a8 8 0 1 0 2.6-5.9L4 8.5"/><path d="M4 4v4.5h4.5"/>', pin: '<path d="M9 3h6l-1 6 3 3v2H7v-2l3-3zM12 14v7"/>',
    star: '<path d="m12 3.5 2.7 5.6 6.1.8-4.5 4.2 1.1 6-5.4-3-5.4 3 1.1-6L3.2 9.9l6.1-.8z"/>', lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>', bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5h4"/>',
    play: '<path d="M8 5.5v13l11-6.5z"/>', pause: '<path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/>', stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>', rowh: '<circle cx="9" cy="6" r="1.2" fill="currentColor"/><circle cx="15" cy="6" r="1.2" fill="currentColor"/><circle cx="9" cy="12" r="1.2" fill="currentColor"/><circle cx="15" cy="12" r="1.2" fill="currentColor"/><circle cx="9" cy="18" r="1.2" fill="currentColor"/><circle cx="15" cy="18" r="1.2" fill="currentColor"/>',
    colh: '<circle cx="6" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="18" cy="12" r="1.4" fill="currentColor"/>', bucket: '<path d="m6 11 6-6 7 7-6 6a2 2 0 0 1-2.8 0L6 13.8a2 2 0 0 1 0-2.8zM4 11h12"/><path d="M20 15.5s1.8 2 1.8 3.2a1.8 1.8 0 0 1-3.6 0c0-1.2 1.8-3.2 1.8-3.2z" fill="currentColor"/>',
    grid: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>', list: '<path d="M4 6h16M4 12h16M4 18h16"/>',
    note: '<path d="M6 3.5h9l4 4v13H6z"/><path d="M14.5 3.5v4.5H19"/><path d="M9 12.5h7M9 16h5"/>', file: '<path d="M6 3.5h8.5L19 8v12.5H6z"/><path d="M14 3.5V8h5"/>',
    sound: '<path d="M4 10v4h3.5L12 18V6L7.5 10zM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>', nb: '<path d="M6 3.5h11a1.5 1.5 0 0 1 1.5 1.5v14A1.5 1.5 0 0 1 17 20.5H6zM6 3.5v17M9.5 8h5"/>', move: '<path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2zM12 11v5M9.5 13.5 12 11l2.5 2.5"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    chev: '<path d="m9 6 6 6-6 6"/>', quote: '<path d="M9 8c-2 0-3 1.4-3 3.5S7.2 15 9 15M17 8c-2 0-3 1.4-3 3.5s1.2 3.5 3 3.5" stroke-width="2.4"/>', ruling: '<path d="M4 7h16M4 12h16M4 17h16"/>'
  };
  const ic = (n, cls) => '<svg viewBox="0 0 24 24"' + (cls ? ' class="' + cls + '"' : '') + ' aria-hidden="true">' + (ICON[n] || '') + '</svg>';
  const cmdIcon = c => {
    if (/^H\d$|^Aa$/.test(c.icon)) return '<span class="np-ico np-brown">' + c.icon + '</span>';
    const tone = c.group === 'list' ? 'np-blue' : c.group === 'format' ? 'np-brown' : c.group === 'insert' ? 'np-teal' : 'np-brown';
    const n = c.icon === 'todo' ? 'check' : c.icon === 'quote' ? 'quote' : c.icon;
    return '<span class="np-ico ' + tone + '">' + ic(n) + '</span>';
  };

  /* ───────────── layout ───────────── */
  view.innerHTML =
    '<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs><linearGradient id="np-grad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff6bd6"/><stop offset=".5" stop-color="#9a6bff"/><stop offset="1" stop-color="#47c6ff"/></linearGradient></defs></svg>' +
    '<section class="np-screen" id="npList"></section>' +
    '<section class="np-screen np-off" id="npEditor"></section>' +
    '<section class="np-screen np-off" id="npSettings"></section>' +
    '<section class="np-screen np-off" id="npTrash"></section>' +
    '<section class="np-screen np-off nd-screen" id="npDoodle"></section>' +
    '<div class="np-scrim" id="npScrim"></div><div class="np-drawer" id="npDrawer"></div>' +
    '<div class="np-sheet" id="npSheet"></div><div class="np-dialog" id="npDialog"></div>' +
    '<div class="np-recbar" id="npRec"><i class="np-dot"></i><b>Recording…</b><time>00:00</time><button type="button" aria-label="Stop recording">' + ic('stop') + '</button></div>' +
    '<div class="np-toast" id="npToast" role="status"></div>';

  const st = { secret: false, screen: 'list', q: '', searching: false, filter: 'all', notebook: 'all', selecting: false, picked: new Set(), cur: null, isNew: false, editing: false, sheet: null };
  const scrim = $('#npScrim');
  view.addEventListener('scroll', () => { if (view.scrollLeft || view.scrollTop) { view.scrollLeft = 0; view.scrollTop = 0; } });

  /* ───────────── toast / dialog / popover / sheet ───────────── */
  let toastT = 0;
  function toast(msg, action) {
    const el = $('#npToast'); el.innerHTML = esc(msg) + (action ? '<button type="button">' + esc(action.label) + '</button>' : '');
    el.classList.add('np-show'); clearTimeout(toastT);
    if (action) el.querySelector('button').onclick = () => { el.classList.remove('np-show'); action.fn(); };
    toastT = setTimeout(() => el.classList.remove('np-show'), action ? 4600 : 2400);
  }
  let dialogCb = null;
  function dialog(o) {
    const d = $('#npDialog');
    d.innerHTML = '<h3>' + esc(o.title || '') + '</h3>' + (o.text ? '<p>' + esc(o.text) + '</p>' : '') +
      (o.inputs || []).map((x, i) => '<input data-i="' + i + '" type="' + (x.type || 'text') + '"' + (x.pin ? ' class="np-pin" inputmode="numeric" maxlength="8" autocomplete="off"' : '') + ' placeholder="' + esc(x.ph || '') + '" value="' + esc(x.value || '') + '">').join('') +
      '<div class="np-dbtn">' + o.buttons.map((b, i) => '<button type="button" data-b="' + i + '" class="' + (b.cls || '') + '">' + esc(b.label) + '</button>').join('') + '</div>';
    scrim.classList.add('np-show'); scrim.style.zIndex = 51; d.classList.add('np-show');
    dialogCb = idx => { const vals = $$('input', d).map(i => i.value); const b = o.buttons[idx]; closeDialog(); if (b && b.fn) b.fn(vals); };
    d.onclick = e => { const b = e.target.closest('button[data-b]'); if (b) dialogCb(Number(b.dataset.b)); };
    if (o.inputs && o.inputs.length) setTimeout(() => d.querySelector('input')?.focus(), 260);
  }
  function closeDialog() { $('#npDialog').classList.remove('np-show'); dialogCb = null; if (!st.sheet && !drawerOpen) { scrim.classList.remove('np-show'); scrim.style.zIndex = ''; } else scrim.style.zIndex = ''; }
  const dialogOpen = () => $('#npDialog').classList.contains('np-show');
  let pop = null;
  function closePop() { if (pop) { pop.el.remove(); pop.cleanup?.(); pop = null; } }
  function popover(anchor, html, o) {
    closePop(); o = o || {};
    const el = doc0.createElement('div'); el.className = 'np-pop ' + (o.cls || ''); el.innerHTML = html; view.appendChild(el);
    const vr = view.getBoundingClientRect(), ar = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : anchor;
    const w = el.offsetWidth, h = el.offsetHeight; let x, y;
    if (o.align === 'center') x = ar.left - vr.left + ar.width / 2 - w / 2; else if (o.align === 'left') x = ar.left - vr.left; else x = ar.right - vr.left - w;
    x = Math.max(8, Math.min(vr.width - w - 8, x));
    const below = o.pos === 'below' || (o.pos !== 'above' && ar.top - vr.top < h + 80);
    y = below ? ar.bottom - vr.top + 6 : ar.top - vr.top - h - 8;
    y = Math.max(8, Math.min(vr.height - h - 8, y));
    el.style.left = x + 'px'; el.style.top = y + 'px'; el.style.setProperty('--ox', (ar.left - vr.left + ar.width / 2 - x) + 'px'); el.style.setProperty('--oy', below ? '0' : '100%');
    const away = e => { if (!el.contains(e.target) && !(o.keep && o.keep(e.target))) { closePop(); } };
    setTimeout(() => doc0.addEventListener('pointerdown', away, true), 0);
    pop = { el, cleanup: () => doc0.removeEventListener('pointerdown', away, true) };
    return el;
  }
  let drawerOpen = false;
  function openSheet(html, o) {
    o = o || {}; const sh = $('#npSheet'); sh.innerHTML = html; sh.className = 'np-sheet'; sh.classList.add('np-show'); st.sheet = o.name || 'sheet';
    scrim.classList.add('np-show'); sh.onclick = o.onclick || null; scrim.onclick = () => closeSheet();
  }
  function closeSheet() {
    const sh = $('#npSheet'); sh.classList.remove('np-show'); st.sheet = null;
    if (!dialogOpen() && !drawerOpen) scrim.classList.remove('np-show');
    st.onSheetClose?.(); st.onSheetClose = null;
  }
  scrim.addEventListener('click', () => { if (dialogOpen()) return; if (drawerOpen) closeDrawer(); else if (st.sheet) closeSheet(); });

  /* ═════════════ LIST ═════════════ */
  const listEl = $('#npList');
  listEl.innerHTML =
    '<div class="np-bar" id="npLBar"><button class="np-ib" id="npSelX" hidden aria-label="Cancel selection">' + ic('close') + '</button><span class="np-lbar-title" id="npLTitle">Notes</span><span class="np-sp"></span>' +
    '<div class="np-search np-hide" id="npSearchBox">' + ic('search') + '<input id="npQ" type="search" placeholder="Search notes" autocomplete="off"><button class="np-ib" id="npQx" aria-label="Close search" style="width:34px;height:34px">' + ic('close') + '</button></div>' +
    '<button class="np-ib" id="npSearch" aria-label="Search">' + ic('search') + '</button><button class="np-ib" id="npLMore" aria-label="More">' + ic('more') + '</button>' +
    '<button class="np-text-btn np-acc np-hide" id="npSelAll">Select all</button></div>' +
    '<div class="np-lscroll" id="npLScroll"><div class="np-big"><h1 id="npH1">Notes</h1><p id="npCount"></p></div><div id="npLBody"></div></div>' +
    '<button class="np-fab" id="npFab" aria-label="New note">' + ic('plus') + '</button>' +
    '<div class="np-selbar" id="npSelbar"><button data-s="pin">' + ic('pin') + 'Pin</button><button data-s="fav">' + ic('star') + 'Favourite</button><button data-s="move">' + ic('move') + 'Move</button><button data-s="del" class="np-del">' + ic('trash') + 'Delete</button></div>';

  let secretBusy = false, titleTimer = 0, titleHeld = false;
  function leaveSecret() {
    if (!st.secret) return;
    if (st.screen === 'editor') closeEditor();
    resetTransient(); st.secret = false; st.filter = 'all'; st.notebook = 'all'; st.q = ''; st.searching = false;
    go('list'); renderList();
  }
  async function enterSecret() {
    if (secretBusy || st.screen !== 'list' || st.secret) return;
    secretBusy = true;
    try {
      if (S.settings.secretLock) {
        if (!window.ShytphoneOmnitrix?.unlock) throw new Error('Omnitrix is unavailable.');
        await window.ShytphoneOmnitrix.unlock();
      }
      if (view.classList.contains('hidden')) return;
      st.secret = true; st.filter = 'all'; st.notebook = 'all'; st.q = ''; st.searching = false;
      renderList(); hap();
    } catch (e) { toast(e.message || 'Could not unlock Secret Notes'); }
    finally { secretBusy = false; }
  }
  const title = $('#npH1');
  title.addEventListener('pointerdown', e => {
    if (e.button !== 0 || st.secret || st.notebook !== 'all' || st.selecting || st.searching) return;
    titleHeld = false; clearTimeout(titleTimer);
    titleTimer = setTimeout(() => { titleHeld = true; enterSecret(); }, 650);
  });
  ['pointerup','pointercancel','pointerleave'].forEach(t => title.addEventListener(t, () => clearTimeout(titleTimer)));
  title.addEventListener('contextmenu', e => e.preventDefault());
  title.addEventListener('click', e => { if (titleHeld) { titleHeld = false; e.preventDefault(); } else if (st.secret) leaveSecret(); });
  const visibleNotes = () => C.filterNotes(S.notes.filter(n => !!n.secret === st.secret), { q: st.q, notebook: st.notebook, fav: st.filter === 'fav', audio: st.filter === 'audio' });
  const nbName = id => (S.notebooks.find(n => n.id === id) || S.notebooks[0]).name;
  function rowHtml(n, i) {
    const th = C.noteThumbId(n); const m = th && !n.locked ? mediaGet(th) : null;
    const lockedLabel = n.locked;
    return '<div class="np-row' + (st.picked.has(n.id) ? ' np-picked' : '') + '" data-id="' + n.id + '"><span class="np-tick' + (st.picked.has(n.id) ? ' np-on' : '') + '">' + (st.picked.has(n.id) ? ic('tick') : '') + '</span>' +
      '<div class="np-rm"><b>' + esc(lockedLabel ? 'Locked note' : C.noteTitle(n)) + '</b><span class="np-rs"><em>' + C.listDate(n.updated) + '</em>' + (lockedLabel ? '' : esc(C.notePreview(n))) + '</span></div>' +
      (n.fav ? ic('star', 'np-fav') : '') + (n.reminder ? ic('bell', 'np-fav') : '') + (lockedLabel ? ic('lock', 'np-lk') : (m ? '<img class="np-th" alt="" src="' + m.src + '">' : '')) + '</div>';
  }
  function gridHtml(n) {
    const th = C.noteThumbId(n); const m = th && !n.locked ? mediaGet(th) : null;
    return '<div class="np-gcard' + (st.picked.has(n.id) ? ' np-row np-picked' : '') + '" data-id="' + n.id + '"><b>' + esc(n.locked ? 'Locked note' : C.noteTitle(n)) + '</b>' + (n.locked ? '' : '<div class="np-gp">' + esc(C.notePreview(n, 140)) + '</div>') + (m ? '<img alt="" src="' + m.src + '">' : '') + '<div class="np-gd">' + C.listDate(n.updated) + '</div></div>';
  }
  function renderList() {
    const all = visibleNotes(); const body = $('#npLBody');
    $('#npCount').textContent = st.searching && st.q ? plural(all.length, 'result') : plural(all.length, 'note');
    $('#npH1').textContent = st.secret ? 'Secret Notes' : st.notebook !== 'all' ? nbName(st.notebook) : 'Notes';
    $('#npLTitle').textContent = $('#npH1').textContent;
    const chips = '<div class="np-chips" id="npChips"><button class="np-chip np-side" id="npSide" aria-label="Notebooks">' + ic('side') + '</button>' +
      [['all', 'All notes'], ['fav', 'Favourites'], ['audio', 'Audio summaries']].map(c => '<button class="np-chip' + (st.filter === c[0] ? ' np-cur' : '') + '" data-chip="' + c[0] + '">' + c[1] + '</button>').join('') + '</div>';
    let html = st.searching ? '' : chips;
    if (!S.settings.sync && !S.settings.bannerDismissed && !st.searching) {
      html += '<div class="np-banner" id="npBanner"><div class="np-brow">' + ic('cloud') + '<span>Turn on Auto sync for Notes to keep your notes secure.</span></div><div class="np-bact"><button type="button" data-b="dismiss">Dismiss</button><button type="button" data-b="on">Turn on</button></div></div>';
    }
    if (!all.length) {
      html += '<div class="np-empty"><b>' + (st.searching && st.q ? 'No results' : st.filter === 'fav' ? 'No favourites yet' : st.filter === 'audio' ? 'No audio notes' : 'No notes yet') + '</b>' + (st.searching ? 'Try a different word.' : 'Tap + to write something.') + '</div>';
    } else if (S.settings.view === 'grid') {
      const g = C.groupNotes(all, S.settings.sort);
      const sec = (t, arr) => arr.length ? '<div class="np-sec"><span>' + t + '</span></div><div class="np-grid">' + arr.map(gridHtml).join('') + '</div>' : '';
      html += sec(g.pinned.length ? 'Pin' : '', g.pinned) + (g.pinned.length ? sec('Other', g.other) : '<div class="np-grid">' + g.other.map(gridHtml).join('') + '</div>');
    } else {
      const g = C.groupNotes(all, S.settings.sort);
      if (g.pinned.length) html += '<div class="np-sec' + (S.settings.pinOpen ? '' : ' np-shut') + '" id="npPinHead"><span>Pin</span><button type="button" aria-label="Collapse">' + ic('chevup') + '</button></div><div class="np-card' + (S.settings.pinOpen ? '' : ' np-collapsed') + '" data-sec="pin">' + g.pinned.map(rowHtml).join('') + '</div>';
      if (g.other.length) html += (g.pinned.length ? '<div class="np-sec"><span>Other</span></div>' : '') + '<div class="np-card" data-sec="other">' + g.other.map(rowHtml).join('') + '</div>';
    }
    body.innerHTML = html;
    listEl.classList.toggle('np-selecting', st.selecting);
    $('#npFab').classList.toggle('np-gone', st.selecting || (st.searching && !!st.q));
  }
  function refreshList() { if (st.screen === 'list' || st.screen === 'back') renderList(); }

  const lscroll = $('#npLScroll');
  lscroll.addEventListener('scroll', () => $('#npLTitle').classList.toggle('np-show', lscroll.scrollTop > 56 && !st.searching), { passive: true });

  /* chips, banner, section toggle, row open */
  $('#npLBody').addEventListener('click', e => {
    if (Date.now() < suppressClick) return;
    const chip = e.target.closest('[data-chip]'); if (chip) { st.filter = chip.dataset.chip; hap(); renderList(); return; }
    if (e.target.closest('#npSide')) { openDrawer(); return; }
    const b = e.target.closest('#npBanner [data-b]');
    if (b) { if (b.dataset.b === 'dismiss') { S.settings.bannerDismissed = true; save(); renderList(); } else { openSettings(); setTimeout(() => syncSheet(), 320); } return; }
    if (e.target.closest('#npPinHead')) { S.settings.pinOpen = !S.settings.pinOpen; save(); renderList(); return; }
    const row = e.target.closest('[data-id]'); if (!row) return;
    if (st.selecting) { togglePick(row.dataset.id); return; }
    openNote(row.dataset.id);
  });
  function togglePick(id) {
    st.picked.has(id) ? st.picked.delete(id) : st.picked.add(id); hap();
    if (!st.picked.size && st.selecting) { /* stay in select mode, like the system app */ }
    updateSelUi(); renderList();
  }
  function updateSelUi() {
    const sel = st.selecting;
    $('#npSelX').hidden = !sel; $('#npSelAll').classList.toggle('np-hide', !sel);
    $('#npSearch').classList.toggle('np-hide', sel || st.searching); $('#npLMore').classList.toggle('np-hide', sel || st.searching);
    $('#npSelbar').classList.toggle('np-show', sel);
    $('#npLTitle').textContent = sel ? (st.picked.size ? st.picked.size + ' selected' : 'Select items') : ($('#npH1').textContent); $('#npLTitle').classList.toggle('np-show', sel);
  }
  function enterSelect(id) { st.selecting = true; st.picked = new Set(id ? [id] : []); updateSelUi(); renderList(); }
  function exitSelect() { st.selecting = false; st.picked.clear(); updateSelUi(); renderList(); }
  $('#npSelX').onclick = exitSelect;
  $('#npSelAll').onclick = () => { const ids = visibleNotes().map(n => n.id); st.picked = new Set(st.picked.size === ids.length ? [] : ids); updateSelUi(); renderList(); };
  $('#npSelbar').addEventListener('click', e => {
    const b = e.target.closest('[data-s]'); if (!b || !st.picked.size) { if (b) toast('Select at least one note'); return; }
    const picked = S.notes.filter(n => st.picked.has(n.id));
    if (b.dataset.s === 'pin') { const all = picked.every(n => n.pinned); picked.forEach(n => { n.pinned = !all; n.ord = 0; }); save(); toast(all ? 'Unpinned' : 'Pinned'); exitSelect(); }
    if (b.dataset.s === 'fav') { const all = picked.every(n => n.fav); picked.forEach(n => n.fav = !all); save(); toast(all ? 'Removed from favourites' : 'Added to favourites'); exitSelect(); }
    if (b.dataset.s === 'move') moveSheet(picked, () => exitSelect());
    if (b.dataset.s === 'del') {
      dialog({ title: 'Delete ' + plural(picked.length, 'note') + '?', text: 'They stay in Recently deleted for 30 days.', buttons: [{ label: 'Cancel', cls: 'np-acc' }, { label: 'Delete', cls: 'np-bad', fn: () => { trashNotes(picked); exitSelect(); } }] });
    }
  });
  function trashNotes(arr) {
    const now = Date.now();
    arr.forEach(n => { S.notes = S.notes.filter(x => x.id !== n.id); n.deleted = now; S.trash.unshift(n); });
    save(); renderList(); toast(plural(arr.length, 'note') + ' deleted', { label: 'Undo', fn: () => { arr.forEach(n => { S.trash = S.trash.filter(x => x.id !== n.id); delete n.deleted; S.notes.push(n); }); save(); renderList(); } });
  }
  function moveSheet(notes, done) {
    openSheet('<div class="np-sh-head"><h3>Move to</h3><button class="np-sh-x" data-x aria-label="Close">' + ic('close') + '</button></div>' +
      S.notebooks.map(nb => '<button class="np-di np-srow" data-nb="' + nb.id + '" style="background:#2b2b2e;border-radius:14px;margin-bottom:8px">' + ic('nb') + '<span>' + esc(nb.name) + '</span></button>').join('') +
      '<button class="np-srow" data-new style="background:#2b2b2e;border-radius:14px;color:var(--np-acc)">' + ic('plus') + '<span>New notebook</span></button>', {
      name: 'move', onclick: e => {
        if (e.target.closest('[data-x]')) return closeSheet();
        const nb = e.target.closest('[data-nb]');
        if (nb) { notes.forEach(n => n.notebook = nb.dataset.nb); save(); closeSheet(); toast('Moved to ' + nbName(nb.dataset.nb)); refreshList(); done?.(); }
        if (e.target.closest('[data-new]')) { closeSheet(); setTimeout(() => newNotebook(id => { notes.forEach(n => n.notebook = id); save(); toast('Moved to ' + nbName(id)); refreshList(); done?.(); }), 200); }
      }
    });
  }
  function newNotebook(cb) {
    dialog({ title: 'New notebook', inputs: [{ ph: 'Notebook name' }], buttons: [{ label: 'Cancel', cls: 'np-acc' }, { label: 'Create', cls: 'np-acc', fn: v => { const name = (v[0] || '').trim().slice(0, 40); if (!name) return; const id = C.uid('b'); S.notebooks.push({ id, name }); save(); renderDrawer(); cb?.(id); } }] });
  }

  /* search */
  function openSearch() { st.searching = true; $('#npSearchBox').classList.remove('np-hide'); $('#npSearch').classList.add('np-hide'); $('#npLMore').classList.add('np-hide'); $('#npLTitle').classList.remove('np-show'); renderList(); setTimeout(() => $('#npQ').focus(), 60); }
  function closeSearch() { st.searching = false; st.q = ''; $('#npQ').value = ''; $('#npQ').blur(); $('#npSearchBox').classList.add('np-hide'); $('#npSearch').classList.remove('np-hide'); $('#npLMore').classList.remove('np-hide'); renderList(); }
  $('#npSearch').onclick = openSearch; $('#npQx').onclick = closeSearch;
  $('#npQ').addEventListener('input', e => { st.q = e.target.value; renderList(); });

  /* list ⋮ menu */
  $('#npLMore').onclick = e => {
    const m = popover(e.currentTarget, '<div class="np-menu"><button data-m="select">Select notes</button><button data-m="view">' + (S.settings.view === 'grid' ? 'List view' : 'Grid view') + '</button><button data-m="sort">Sort: ' + ({ updated: 'Last modified', created: 'Date created', title: 'Title' }[S.settings.sort]) + '</button><button data-m="trash">Recently deleted' + (S.trash.length ? ' (' + S.trash.length + ')' : '') + '</button><button data-m="settings">Settings</button></div>');
    m.onclick = ev => {
      const b = ev.target.closest('[data-m]'); if (!b) return; closePop();
      if (b.dataset.m === 'select') enterSelect();
      if (b.dataset.m === 'view') { S.settings.view = S.settings.view === 'grid' ? 'list' : 'grid'; save(); renderList(); }
      if (b.dataset.m === 'sort') { const o = ['updated', 'created', 'title']; S.settings.sort = o[(o.indexOf(S.settings.sort) + 1) % 3]; S.notes.forEach(n => n.ord = 0); save(); renderList(); toast('Sorted by ' + ({ updated: 'last modified', created: 'date created', title: 'title' }[S.settings.sort])); }
      if (b.dataset.m === 'trash') openTrash();
      if (b.dataset.m === 'settings') openSettings();
    };
  };

  /* long-press: lift → drag to reorder, or release to start selecting */
  let suppressClick = 0, press = null;
  lscroll.addEventListener('pointerdown', e => {
    if (st.selecting || e.button > 0) return;
    const row = e.target.closest('.np-row[data-id],.np-gcard[data-id]'); if (!row) return;
    press = { row, id: row.dataset.id, x: e.clientX, y: e.clientY, lifted: false, moved: false, pid: e.pointerId, timer: setTimeout(() => { if (!press) return; press.lifted = true; hap(); row.classList.add('np-lift'); }, 380) };
  });
  lscroll.addEventListener('pointermove', e => {
    if (!press) return; const dx = e.clientX - press.x, dy = e.clientY - press.y;
    if (!press.lifted) { if (Math.hypot(dx, dy) > 9) { clearTimeout(press.timer); press = null; } return; }
    if (Math.hypot(dx, dy) > 6) press.moved = true;
    if (!press.moved) return;
    const row = press.row; row.style.transform = 'translateY(' + dy + 'px) scale(1.025)'; row.style.transition = 'none';
    const card = row.parentElement; const sibs = Array.from(card.querySelectorAll('.np-row')).filter(r => r !== row);
    const mid = row.getBoundingClientRect().top + row.offsetHeight / 2;
    for (const s of sibs) { const r = s.getBoundingClientRect(); if (mid > r.top && mid < r.bottom) { const before = mid < r.top + r.height / 2; const ref = before ? s : s.nextSibling; if (ref !== row && ref !== row.nextSibling) { const y0 = row.getBoundingClientRect().top; card.insertBefore(row, ref); const y1 = row.getBoundingClientRect().top; press.y += y1 - y0; row.style.transform = 'translateY(' + (e.clientY - press.y) + 'px) scale(1.025)'; hap(); } break; } }
  });
  doc0.addEventListener('touchmove', e => { if (press?.lifted) e.preventDefault(); }, { passive: false });
  const endPress = e => {
    if (!press) return; clearTimeout(press.timer); const p = press; press = null;
    if (!p.lifted) return;
    suppressClick = Date.now() + 350; p.row.classList.remove('np-lift'); p.row.style.transform = ''; p.row.style.transition = '';
    if (p.moved && e.type !== 'pointercancel') {
      const card = p.row.parentElement; const ids = Array.from(card.querySelectorAll('.np-row')).map(r => r.dataset.id);
      const ordered = ids.map(id => S.notes.find(n => n.id === id)).filter(Boolean); C.applyOrder(ordered, S.notes); save(); renderList();
    } else if (!p.moved) enterSelect(p.id);
  };
  lscroll.addEventListener('pointerup', endPress); lscroll.addEventListener('pointercancel', endPress);
  lscroll.addEventListener('contextmenu', e => { if (e.target.closest('.np-row,.np-gcard')) e.preventDefault(); });
  $('#npFab').onclick = () => newNote();

  /* notebook drawer */
  function renderDrawer() {
    const cnt = id => S.notes.filter(n => !!n.secret === st.secret && (id === 'all' || n.notebook === id)).length;
    $('#npDrawer').innerHTML = '<h3>Notes</h3><button class="np-di' + (st.notebook === 'all' && st.filter === 'all' ? ' np-cur' : '') + '" data-d="all">' + ic('note') + 'All notes<small>' + cnt('all') + '</small></button><button class="np-di' + (st.filter === 'fav' ? ' np-cur' : '') + '" data-d="fav">' + ic('star') + 'Favourites</button><hr>' +
      S.notebooks.map(nb => '<button class="np-di' + (st.notebook === nb.id ? ' np-cur' : '') + '" data-nb="' + nb.id + '">' + ic('nb') + esc(nb.name) + '<small>' + cnt(nb.id) + '</small></button>').join('') +
      '<button class="np-di" data-d="newnb" style="color:var(--np-acc)">' + ic('plus') + 'New notebook</button><hr><button class="np-di" data-d="trash">' + ic('trash') + 'Recently deleted<small>' + S.trash.filter(n => !!n.secret === st.secret).length + '</small></button><button class="np-di" data-d="settings">' + ic('gear') + 'Settings</button>';
  }
  function openDrawer() { renderDrawer(); drawerOpen = true; $('#npDrawer').classList.add('np-show'); scrim.classList.add('np-show'); }
  function closeDrawer() { drawerOpen = false; $('#npDrawer').classList.remove('np-show'); if (!st.sheet && !dialogOpen()) scrim.classList.remove('np-show'); }
  $('#npDrawer').addEventListener('click', e => {
    const b = e.target.closest('[data-d],[data-nb]'); if (!b) return;
    if (b.dataset.nb) { st.notebook = b.dataset.nb; st.filter = 'all'; closeDrawer(); renderList(); return; }
    const d = b.dataset.d;
    if (d === 'all') { st.notebook = 'all'; st.filter = 'all'; closeDrawer(); renderList(); }
    if (d === 'fav') { st.notebook = 'all'; st.filter = 'fav'; closeDrawer(); renderList(); }
    if (d === 'newnb') { closeDrawer(); setTimeout(() => newNotebook(), 220); }
    if (d === 'trash') { closeDrawer(); openTrash(); }
    if (d === 'settings') { closeDrawer(); openSettings(); }
  });

  /* ═════════════ screens ═════════════ */
  const SCREENS = { list: listEl, editor: $('#npEditor'), settings: $('#npSettings'), trash: $('#npTrash'), doodle: $('#npDoodle') };
  function go(name, opts) {
    const from = st.screen; st.screen = name;
    Object.keys(SCREENS).forEach(k => {
      const el = SCREENS[k]; const on = k === name;
      el.classList.toggle('np-off', !on && !(opts && opts.under === k));
      el.classList.toggle('np-under', !!(opts && opts.under === k));
    });
    return from;
  }

  /* ═════════════ EDITOR ═════════════ */
  const ed = $('#npEditor');
  ed.innerHTML =
    '<div class="np-bar np-ehead" id="npEBar"><button class="np-ib" id="npBack" aria-label="Back">' + ic('back') + '</button><span class="np-sp"></span>' +
    '<button class="np-ib" id="npUndo" aria-label="Undo" hidden>' + ic('undo') + '</button><button class="np-ib" id="npRedo" aria-label="Redo" hidden>' + ic('redo') + '</button>' +
    '<button class="np-ib" id="npShare" aria-label="Share">' + ic('share') + '</button><button class="np-ib" id="npEMore" aria-label="More">' + ic('more') + '</button>' +
    '<button class="np-text-btn" id="npDone" hidden>Done</button></div>' +
    '<div class="np-find np-hide" id="npFind"><div class="np-search">' + ic('search') + '<input id="npFindQ" type="search" placeholder="Find in note" autocomplete="off"><small id="npFindN"></small></div><button class="np-ib" id="npFindPrev" aria-label="Previous match">' + ic('chevup') + '</button><button class="np-ib" id="npFindNext" aria-label="Next match" style="transform:rotate(180deg)">' + ic('chevup') + '</button><button class="np-ib" id="npFindX" aria-label="Close find">' + ic('close') + '</button></div>' +
    '<div class="np-escroll" id="npEScroll"><div class="np-epage" id="npPage" data-skin="black" data-lines=""><div class="np-meta" id="npMeta"></div><div class="np-doc" id="npDoc" contenteditable="true" spellcheck="true" autocapitalize="sentences" role="textbox" aria-multiline="true" aria-label="Note"></div></div></div>' +
    '<div class="np-pill" id="npPill"><button class="np-ib np-ai" data-k="ai" aria-label="Quick tools">' + ic('wand') + '</button><button class="np-ib" data-k="todo" aria-label="To-do">' + ic('check') + '</button><button class="np-ib" data-k="mic" aria-label="Voice note">' + ic('mic') + '</button><button class="np-ib" data-k="add" aria-label="Add">' + ic('plus') + '</button></div>' +
    '<div class="np-sheet np-inline np-fmt" id="npFmt"></div>' +
    '<div class="np-kbar" id="npKbar"><button class="np-ib np-ai" data-k="ai" aria-label="Quick tools">' + ic('wand') + '</button><button class="np-ib" data-k="paste" aria-label="Paste">' + ic('paste') + '</button><button class="np-ib" data-k="clear" aria-label="Clear formatting">' + ic('clear') + '</button><button class="np-ib" data-k="todo" aria-label="To-do">' + ic('check') + '</button><button class="np-ib" data-k="aa" aria-label="Format"><span class="np-aa">Aa</span></button><button class="np-ib" data-k="mic" aria-label="Voice note">' + ic('mic') + '</button><button class="np-ib" data-k="add" aria-label="Add">' + ic('plus') + '</button></div>' +
    '<div class="np-kbar np-tbar" id="npTbar"><button class="np-ib" data-k="fill" aria-label="Cell colour">' + ic('bucket') + '</button><button class="np-ib" data-k="b" aria-label="Bold"><b>B</b></button><button class="np-ib" data-k="i" aria-label="Italic"><i>I</i></button><button class="np-ib" data-k="u" aria-label="Underline"><u style="font-size:18px">U</u></button><button class="np-ib" data-k="s" aria-label="Strikethrough"><s style="font-size:18px">S</s></button></div>';
  const doc = $('#npDoc'), page = $('#npPage'), escroll = $('#npEScroll'), fmt = $('#npFmt');
  const P = C.PLACEHOLDERS;
  try { doc0.execCommand('styleWithCSS', false, true); doc0.execCommand('defaultParagraphSeparator', false, 'div'); } catch (_) {}

  /* ---- block DOM ---- */
  const isNonText = el => el && !C.isText(el.dataset.t);
  function mkText(t, o) {
    o = o || {}; const el = doc0.createElement('div'); el.className = 'np-b'; el.dataset.t = t; el.dataset.ph = P[t] || '';
    if (o.indent) { el.dataset.indent = o.indent; el.style.setProperty('--ind', o.indent); }
    if (o.align) el.dataset.align = o.align;
    if (t === 'todo') el.dataset.done = o.done ? '1' : '0';
    el.innerHTML = o.html ? C.sanitizeInline(o.html) : '<br>'; if (!el.textContent && !el.querySelector('br')) el.innerHTML = '<br>';
    return el;
  }
  function mkCell(c, r) { return '<td' + (c.bg ? ' style="background:' + c.bg + '"' : '') + ' contenteditable="true" data-bg="' + (c.bg || '') + '">' + (c.html || '<br>') + '</td>'; }
  function mkTable(b) {
    const el = doc0.createElement('div'); el.className = 'np-b np-tbl'; el.dataset.t = 'table'; el.contentEditable = 'false';
    el.innerHTML = '<button class="np-tcol" aria-label="Column options">' + ic('colh') + '</button><div class="np-tw"><table><tbody>' +
      b.rows.map(r => '<tr><td class="np-gut" contenteditable="false" style="width:18px;min-width:18px;border:0;padding:0;background:none"><button class="np-trow" data-row style="position:static;margin:auto" aria-label="Row options">' + ic('rowh') + '</button></td>' + r.map(mkCell).join('') + '</tr>').join('') + '</tbody></table></div>';
    return el;
  }
  function mkBlock(b) {
    if (C.isText(b.t)) return mkText(b.t, b);
    const el = doc0.createElement('div'); el.className = 'np-b'; el.dataset.t = b.t; el.contentEditable = 'false';
    if (b.t === 'hr') { el.classList.add('np-hr'); el.dataset.style = b.style || 'solid'; el.innerHTML = '<i></i>'; }
    else if (b.t === 'img') {
      el.classList.add('np-img'); el.dataset.mid = b.mid || ''; if (b.doodle) el.dataset.doodle = '1';
      const m = mediaGet(b.mid); el.innerHTML = m ? '<img alt="' + (b.doodle ? 'Doodle' : 'Image') + '" src="' + m.src + '" draggable="false">' : '<div class="np-file">' + ic('photo') + '<div><b>Image unavailable</b></div></div>';
    } else if (b.t === 'audio') {
      el.classList.add('np-aud'); el.dataset.mid = b.mid || ''; el.dataset.dur = b.dur || 0;
      el.innerHTML = '<button class="np-pl" data-play aria-label="Play">' + ic('play') + '</button><div class="np-tr"><i></i></div><small>' + fmtDur(b.dur || 0) + '</small>';
    } else if (b.t === 'file') {
      el.classList.add('np-file'); el.dataset.mid = b.mid || ''; el.dataset.name = b.name || 'File'; el.dataset.size = b.size || 0;
      el.innerHTML = ic('file') + '<div><b>' + esc(b.name || 'File') + '</b><small>' + Math.max(1, Math.round((b.size || 0) / 1024)) + ' KB</small></div>';
    } else if (b.t === 'table') return mkTable(b);
    return el;
  }
  const fmtDur = s => { s = Math.round(s); return Math.floor(s / 60) + ':' + (s % 60 < 10 ? '0' : '') + (s % 60); };
  function renderDoc(blocks) {
    doc.innerHTML = ''; blocks.forEach(b => doc.appendChild(mkBlock(b))); ensureTail(); refreshDoc();
  }
  const blocksEls = () => Array.from(doc.children).filter(c => c.classList.contains('np-b'));
  function ensureTail() { const l = doc.lastElementChild; if (!l || isNonText(l)) doc.appendChild(mkText('p')); }
  function readCell(td) { return { html: C.sanitizeInline(td.innerHTML.replace(/<br\s*\/?>$/i, '')), bg: td.dataset.bg || '' }; }
  function readDoc() {
    const out = [];
    blocksEls().forEach(el => {
      const t = el.dataset.t;
      if (C.isText(t)) {
        const html = C.sanitizeInline(el.innerHTML.replace(/<br\s*\/?>\s*$/i, ''));
        const b = { t, html, indent: Number(el.dataset.indent) || 0 }; if (el.dataset.align) b.align = el.dataset.align; if (t === 'todo') b.done = el.dataset.done === '1';
        out.push(C.makeBlock(t, b));
      } else if (t === 'hr') out.push(C.makeBlock('hr', { style: el.dataset.style }));
      else if (t === 'img') out.push({ t: 'img', mid: el.dataset.mid, doodle: !!el.dataset.doodle });
      else if (t === 'audio') out.push({ t: 'audio', mid: el.dataset.mid, dur: Number(el.dataset.dur) || 0 });
      else if (t === 'file') out.push({ t: 'file', mid: el.dataset.mid, name: el.dataset.name, size: Number(el.dataset.size) || 0 });
      else if (t === 'table') out.push(C.makeBlock('table', { rows: Array.from(el.querySelectorAll('tr')).map(tr => Array.from(tr.querySelectorAll('td:not(.np-gut)')).map(readCell)) }));
    });
    return out;
  }
  function refreshDoc() {
    const els = blocksEls(); const blocks = els.map(el => ({ t: el.dataset.t, indent: Number(el.dataset.indent) || 0 }));
    const nums = C.numbering(blocks);
    els.forEach((el, i) => {
      if (el.dataset.t === 'ol') el.dataset.n = nums[i];
      const text = C.isText(el.dataset.t) && !el.textContent;
      el.classList.toggle('np-ph', !!text);
      el.classList.toggle('np-first', !!text && i === 0 && el.dataset.t === 'h1' && els.length === 1);
      if (C.isText(el.dataset.t)) el.dataset.ph = P[el.dataset.t] || '';
    });
    updateMeta();
  }
  function plainLen() { return blocksEls().reduce((n, el) => n + (C.isText(el.dataset.t) ? el.textContent.replace(/\n/g, '').length : el.dataset.t === 'table' ? Array.from(el.querySelectorAll('td:not(.np-gut)')).reduce((a, td) => a + td.textContent.length, 0) : 0), 0); }
  function updateMeta() {
    const n = st.cur; if (!n) return;
    $('#npMeta').innerHTML = C.metaStamp(n.created) + ' <i></i> ' + plainLen() + ' <i></i> ' + esc(nbName(n.notebook)) + (n.reminder ? ' <i></i>' + ic('bell') : '') + (n.pinned ? ' <i></i>' + ic('pin') : '');
  }

  /* ---- caret / range helpers ---- */
  const sel = () => doc0.getSelection();
  function blockOf(node) { let n = node; while (n && n !== doc) { if (n.nodeType === 1 && n.classList?.contains('np-b') && n.parentNode === doc) return n; n = n.parentNode; } return null; }
  const cellOf = node => { let n = node; while (n && n !== doc) { if (n.nodeType === 1 && n.tagName === 'TD' && !n.classList.contains('np-gut')) return n; n = n.parentNode; } return null; };
  function curBlock() { const s = sel(); return s && s.rangeCount && doc.contains(s.anchorNode) ? blockOf(s.anchorNode) : null; }
  function posAt(root, off) {
    const w = doc0.createTreeWalker(root, NodeFilter.SHOW_TEXT); let n, acc = 0, last = null;
    while ((n = w.nextNode())) { last = n; if (acc + n.length >= off) return { node: n, offset: off - acc }; acc += n.length; }
    return last ? { node: last, offset: last.length } : { node: root, offset: 0 };
  }
  function caretAt(el, off) { const r = doc0.createRange(); const p = el.textContent ? posAt(el, off == null ? el.textContent.length : off) : { node: el, offset: 0 }; r.setStart(p.node, p.offset); r.collapse(true); const s = sel(); s.removeAllRanges(); s.addRange(r); }
  function offsetIn(el, node, off) { const r = doc0.createRange(); r.selectNodeContents(el); r.setEnd(node, off); return r.toString().length; }
  const isAtStart = (b, r) => { const x = doc0.createRange(); x.selectNodeContents(b); x.setEnd(r.startContainer, r.startOffset); return x.toString() === ''; };
  const isAtEnd = (b, r) => { const x = doc0.createRange(); x.selectNodeContents(b); x.setStart(r.endContainer, r.endOffset); return x.toString() === ''; };
  const fixEmpty = el => { if (C.isText(el.dataset.t) && !el.textContent && !el.querySelector('br')) el.innerHTML = '<br>'; };

  /* ---- history (our own: block edits are DOM-level, so native undo can't be trusted) ---- */
  const H = { stack: [], i: -1, timer: 0, lock: false };
  const snap = () => ({ b: JSON.stringify(readDoc()), c: caretState() });
  function caretState() { const s = sel(); if (!s || !s.rangeCount || !doc.contains(s.anchorNode)) return null; const b = curBlock(); if (!b) return null; return { i: blocksEls().indexOf(b), o: offsetIn(b, s.anchorNode, s.anchorOffset) }; }
  function restoreCaret(c) { if (!c) return; const els = blocksEls(); const el = els[Math.min(c.i, els.length - 1)]; if (el && C.isText(el.dataset.t)) { doc.focus({ preventScroll: true }); caretAt(el, Math.min(c.o, el.textContent.length)); } }
  function histReset() { H.stack = [snap()]; H.i = 0; syncUndo(); }
  function histPush() { if (H.lock) return; clearTimeout(H.timer); const s = snap(); if (H.stack[H.i] && H.stack[H.i].b === s.b) { H.stack[H.i].c = s.c; return; } H.stack = H.stack.slice(0, H.i + 1); H.stack.push(s); if (H.stack.length > 120) H.stack.shift(); H.i = H.stack.length - 1; syncUndo(); }
  const histSoon = () => { clearTimeout(H.timer); H.timer = setTimeout(histPush, 420); };
  function syncUndo() { $('#npUndo').classList.toggle('np-dis', H.i <= 0); $('#npRedo').classList.toggle('np-dis', H.i >= H.stack.length - 1); }
  function histGo(d) {
    histPush(); const j = H.i + d; if (j < 0 || j >= H.stack.length) return; H.i = j; H.lock = true;
    renderDoc(JSON.parse(H.stack[j].b)); H.lock = false; restoreCaret(H.stack[j].c); syncUndo(); changed(true); hap();
  }
  $('#npUndo').onclick = () => histGo(-1); $('#npRedo').onclick = () => histGo(1);

  /* ---- committing ---- */
  let commitT = 0;
  function changed(immediate) { clearTimeout(commitT); if (immediate) commit(); else commitT = setTimeout(commit, 500); }
  function commit() {
    clearTimeout(commitT); const n = st.cur; if (!n) return false;
    const blocks = readDoc(); const same = JSON.stringify(blocks) === JSON.stringify(n.blocks);
    if (!same) { n.blocks = blocks.map(b => C.makeBlock(b.t, b)); n.updated = Date.now(); }
    if (st.isNew && !C.isBlank(n)) { S.notes.unshift(n); st.isNew = false; }
    if (!st.isNew) save(); return !same;
  }

  /* ---- open / close ---- */
  function applySkin(n) { page.dataset.skin = n.skin.color; page.dataset.lines = n.skin.lines || ''; escroll.style.background = (C.SKIN_COLOURS.find(c => c.id === n.skin.color) || C.SKIN_COLOURS[0]).bg; }
  function enterEditor(n, isNew) {
    st.cur = n; st.isNew = !!isNew; renderDoc(n.blocks); applySkin(n); histReset(); closeFind(); closeFmt();
    setEditing(false); go('editor', { under: 'list' }); escroll.scrollTop = 0; updateMeta();
    if (isNew) setTimeout(() => { const f = blocksEls()[0]; if (f) { doc.focus(); caretAt(f, 0); } }, 280);
  }
  function openNote(id) {
    const n = S.notes.find(x => x.id === id); if (!n || !!n.secret !== st.secret) return false;
    if (n.locked) return askPin('Enter PIN to open this note', () => enterEditor(n, false));
    enterEditor(n, false); return true;
  }
  function newNote() {
    const n = C.makeNote({ secret: st.secret, notebook: st.notebook !== 'all' ? st.notebook : C.DEFAULT_NOTEBOOK }); hap(); enterEditor(n, true);
  }
  function closeEditor() {
    clearTimeout(H.timer); stopRecording(true); stopAudio(); closeFmt(); closePop(); hideSel(); closeSlash(); closeFind();
    if (doc0.activeElement && ed.contains(doc0.activeElement)) doc0.activeElement.blur();
    const n = st.cur; if (n) { commit(); if (st.isNew && C.isBlank(n)) { st.isNew = false; } }
    st.cur = null; st.editing = false; go('list'); renderList(); setTimeout(() => { if (st.screen === 'list') doc.innerHTML = ''; }, 320);
  }
  $('#npBack').onclick = closeEditor;
  $('#npDone').onclick = () => { commit(); histPush(); closeFmt(); hideSel(); closeSlash(); doc.blur(); sel()?.removeAllRanges(); setEditing(false); };
  $('#npShare').onclick = () => shareNote(st.cur);
  function noteAsText(n) { return C.noteText(n); }
  async function shareNote(n) {
    if (!n) return; commit(); const text = noteAsText(n);
    try {
      const cap = window.Capacitor?.Plugins?.Share;
      if (cap?.share) { await cap.share({ title: C.noteTitle(n), text, dialogTitle: 'Share note' }); return; }
      if (navigator.share) { await navigator.share({ title: C.noteTitle(n), text }); return; }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(text); toast('Note copied to clipboard'); } catch (_) { toast('Sharing is not available here'); }
  }

  /* ---- editing state ---- */
  function setEditing(on) {
    st.editing = on; $('#npUndo').hidden = !on; $('#npRedo').hidden = !on; $('#npDone').hidden = !on; $('#npShare').hidden = on;
    const inTable = on && !!cellOf(sel()?.anchorNode);
    $('#npKbar').classList.toggle('np-show', on && !st.fmtOpen && !inTable); $('#npTbar').classList.toggle('np-show', on && !st.fmtOpen && inTable);
    $('#npPill').classList.toggle('np-gone', on || !!st.fmtOpen);
    escroll.style.paddingBottom = '';
  }
  let blurT = 0;
  doc.addEventListener('focusin', () => { clearTimeout(blurT); if (st.screen === 'editor') setEditing(true); });
  doc.addEventListener('focusout', () => { clearTimeout(blurT); blurT = setTimeout(() => { if (st.screen !== 'editor') return; if (doc.contains(doc0.activeElement) || st.fmtOpen || pop || st.sheet || dialogOpen()) return; if (st.keepEditing) return; setEditing(false); hideSel(); }, 160); });
  /* toolbars must not steal focus from the note */
  ['npKbar', 'npTbar', 'npPill', 'npFmt'].forEach(id => $('#' + id).addEventListener('pointerdown', e => { if (!e.target.closest('input')) e.preventDefault(); }));
  ed.querySelector('.np-ehead').addEventListener('pointerdown', e => { if (e.target.closest('#npUndo,#npRedo,#npEMore')) e.preventDefault(); });

  /* tap below the text puts the caret at the end; tap on a to-do circle toggles it */
  escroll.addEventListener('click', e => {
    if (e.target.closest('.np-tbl,.np-aud,.np-file,.np-img')) return;
    const b = e.target.closest('.np-b');
    if (b && b.dataset.t === 'todo') {
      const x = e.clientX - b.getBoundingClientRect().left; const ind = (Number(b.dataset.indent) || 0) * 24;
      if (x < ind + 34) { e.preventDefault(); b.dataset.done = b.dataset.done === '1' ? '0' : '1'; hap(); histPush(); changed(); return; }
    }
    if (!b && (e.target === page || e.target === escroll || e.target === doc)) {
      const els = blocksEls(); let last = els[els.length - 1];
      if (!last || isNonText(last)) { last = mkText('p'); doc.appendChild(last); }
      doc.focus(); caretAt(last, last.textContent.length);
    }
  });
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { if (st.editing) keepCaretVisible(); }) : null; ro?.observe(escroll);
  function keepCaretVisible() {
    const s = sel(); if (!s || !s.rangeCount || !doc.contains(s.anchorNode)) return;
    const r = s.getRangeAt(0).cloneRange(); let rect = r.getBoundingClientRect(); if (!rect || (!rect.height && !rect.top)) { const b = curBlock(); if (!b) return; rect = b.getBoundingClientRect(); }
    const er = escroll.getBoundingClientRect(); if (rect.bottom > er.bottom - 24) escroll.scrollTop += rect.bottom - er.bottom + 56; else if (rect.top < er.top + 8) escroll.scrollTop -= er.top - rect.top + 56;
  }

  /* ---- block operations ---- */
  function setType(el, t) {
    if (!el || !C.isText(el.dataset.t)) return;
    el.dataset.t = t; el.dataset.ph = P[t] || ''; if (t === 'todo') el.dataset.done = el.dataset.done || '0'; else delete el.dataset.done;
    if (!C.isList(t) && t !== 'p' && t !== 'note') { delete el.dataset.indent; el.style.removeProperty('--ind'); }
  }
  function targetBlocks() {
    const s = sel(); if (!s || !s.rangeCount) { const b = curBlock(); return b ? [b] : []; }
    const r = s.getRangeAt(0); const a = blockOf(r.startContainer), z = blockOf(r.endContainer); if (!a) return [];
    const els = blocksEls(); const i = els.indexOf(a), j = z ? els.indexOf(z) : i; return els.slice(Math.min(i, j), Math.max(i, j) + 1).filter(el => C.isText(el.dataset.t));
  }
  function toggleType(t) {
    const bs = targetBlocks(); if (!bs.length) return; const all = bs.every(b => b.dataset.t === t);
    histPush(); bs.forEach(b => setType(b, all && C.isList(t) ? 'p' : t)); afterStructural();
  }
  function setIndent(d) {
    const bs = targetBlocks(); histPush();
    bs.forEach(b => { const t = b.dataset.t; if (!(C.isList(t) || t === 'p' || t === 'note')) return; const v = Math.max(0, Math.min(6, (Number(b.dataset.indent) || 0) + d)); if (v) { b.dataset.indent = v; b.style.setProperty('--ind', v); } else { delete b.dataset.indent; b.style.removeProperty('--ind'); } });
    afterStructural();
  }
  function setAlign(a) { const bs = targetBlocks(); histPush(); bs.forEach(b => { if (a === 'left') delete b.dataset.align; else b.dataset.align = a; }); afterStructural(); }
  function afterStructural() { refreshDoc(); histPush(); changed(); updateFmtState(); }

  function insertBlockAfter(ref, b, focusAfter) {
    const el = mkBlock(b);
    if (ref && C.isText(ref.dataset.t) && !ref.textContent.trim() && ref !== doc.firstElementChild) ref.replaceWith(el);
    else if (ref) ref.after(el); else doc.appendChild(el);
    if (!el.nextElementSibling || isNonText(el.nextElementSibling) && el.nextElementSibling === null) ensureTail();
    if (!el.nextElementSibling) doc.appendChild(mkText('p'));
    refreshDoc(); histPush(); changed();
    if (focusAfter !== false) { const nx = el.nextElementSibling; if (nx && C.isText(nx.dataset.t)) { doc.focus({ preventScroll: true }); caretAt(nx, 0); } }
    return el;
  }
  const insertBlock = b => insertBlockAfter(curBlock() || blocksEls().slice(-1)[0], b);

  /* ---- Enter / Backspace / Delete / paste ---- */
  function splitBlock() {
    const s = sel(); if (!s.rangeCount) return; let r = s.getRangeAt(0); if (!r.collapsed) { r.deleteContents(); r = s.getRangeAt(0); }
    const b = blockOf(r.startContainer); if (!b) return;
    const t = b.dataset.t;
    if (!C.isText(t)) return;
    const empty = !b.textContent;
    const ind = Number(b.dataset.indent) || 0;
    if (C.isList(t) && empty) { if (ind > 0) { b.dataset.indent = ind - 1; if (ind - 1 === 0) delete b.dataset.indent; b.style.setProperty('--ind', ind - 1); } else setType(b, 'p'); afterStructural(); return; }
    if (isAtStart(b, r) && !empty && /^h[123]$/.test(t)) { const nb = mkText(t); b.before(nb); refreshDoc(); histPush(); changed(); return; }
    const tail = doc0.createRange(); tail.selectNodeContents(b); tail.setStart(r.endContainer, r.endOffset); const frag = tail.extractContents();
    const nt = /^h[123]$/.test(t) ? 'p' : t; const nb = mkText(nt, { indent: ind, align: b.dataset.align }); nb.innerHTML = ''; nb.appendChild(frag);
    fixEmpty(b); fixEmpty(nb); b.after(nb); doc.focus({ preventScroll: true }); caretAt(nb, 0); refreshDoc(); histPush(); changed(); keepCaretVisible();
  }
  function backspaceAtStart(e) {
    const s = sel(); if (!s.rangeCount || !s.isCollapsed) return false; const r = s.getRangeAt(0);
    const cell = cellOf(r.startContainer); if (cell) return false;
    const b = blockOf(r.startContainer); if (!b || !C.isText(b.dataset.t) || !isAtStart(b, r)) return false;
    const t = b.dataset.t; e.preventDefault();
    if (t !== 'p') {
      if (C.isList(t) && (Number(b.dataset.indent) || 0) > 0) { setIndent(-1); return true; }
      if (b === doc.firstElementChild && /^h[123]$/.test(t)) return true;
      setType(b, 'p'); afterStructural(); return true;
    }
    if (Number(b.dataset.indent) > 0) { setIndent(-1); return true; }
    const prev = b.previousElementSibling; if (!prev) return true;
    if (isNonText(prev)) { prev.remove(); refreshDoc(); histPush(); changed(); return true; }
    if (b.textContent) {
      const at = prev.textContent.length; if (!prev.textContent) prev.innerHTML = ''; else prev.querySelector('br:last-child')?.remove();
      while (b.firstChild) prev.appendChild(b.firstChild); b.remove(); fixEmpty(prev); caretAt(prev, at);
    } else { b.remove(); caretAt(prev, prev.textContent.length); }
    refreshDoc(); histPush(); changed(); return true;
  }
  function deleteAtEnd(e) {
    const s = sel(); if (!s.rangeCount || !s.isCollapsed) return false; const r = s.getRangeAt(0); if (cellOf(r.startContainer)) return false;
    const b = blockOf(r.startContainer); if (!b || !C.isText(b.dataset.t) || !isAtEnd(b, r)) return false;
    const next = b.nextElementSibling; if (!next) return false; e.preventDefault();
    if (isNonText(next)) { next.remove(); ensureTail(); refreshDoc(); histPush(); changed(); return true; }
    const at = b.textContent.length; b.querySelector('br:last-child')?.remove(); while (next.firstChild) { if (next.firstChild.nodeName === 'BR' && !next.textContent && !b.textContent) { next.firstChild.remove(); continue; } b.appendChild(next.firstChild); } next.remove(); fixEmpty(b); caretAt(b, at); refreshDoc(); histPush(); changed(); return true;
  }
  function tableEnter(cell) {
    const tr = cell.parentElement; const idx = Array.from(tr.children).indexOf(cell); const tbody = tr.parentElement; let next = tr.nextElementSibling;
    if (!next) { const clone = tr.cloneNode(true); Array.from(clone.querySelectorAll('td:not(.np-gut)')).forEach(td => { td.innerHTML = '<br>'; td.dataset.bg = ''; td.removeAttribute('style'); }); tbody.appendChild(clone); next = clone; histPush(); changed(); }
    const td = next.children[idx]; td.focus(); caretAt(td, 0);
  }
  doc.addEventListener('beforeinput', e => {
    const t = e.inputType;
    if (t === 'historyUndo') { e.preventDefault(); histGo(-1); return; }
    if (t === 'historyRedo') { e.preventDefault(); histGo(1); return; }
    if (t === 'insertParagraph' || t === 'insertLineBreak') {
      e.preventDefault(); const cell = cellOf(sel().anchorNode);
      if (cell) { tableEnter(cell); return; }
      if (slashEl && slashPick()) return; splitBlock(); return;
    }
    if (t === 'deleteContentBackward') { if (backspaceAtStart(e)) return; }
    if (t === 'deleteContentForward') { if (deleteAtEnd(e)) return; }
    // A paste/drop event normally handles the data first. Some WebViews only
    // expose it on beforeinput; never cancel when no readable data is available.
    if ((t === 'insertFromPaste' || t === 'insertFromPasteAsQuotation' || t === 'insertFromDrop') && e.dataTransfer && handlePaste(e.dataTransfer)) e.preventDefault();
  });
  doc.addEventListener('paste', e => { if (e.clipboardData && handlePaste(e.clipboardData)) e.preventDefault(); });
  doc.addEventListener('dragover', e => { if (e.dataTransfer) e.preventDefault(); });
  doc.addEventListener('drop', e => {
    if (!e.dataTransfer) return;
    const r = doc0.caretRangeFromPoint?.(e.clientX, e.clientY);
    if (r && doc.contains(r.startContainer)) { const s = sel(); s.removeAllRanges(); s.addRange(r); }
    if (handlePaste(e.dataTransfer)) e.preventDefault();
  });
  function noteTextFragment(text, allowLinks) {
    const fragment = document.createDocumentFragment();
    const regex = /https?:\/\/[^\s<>"']+/gi; let offset = 0, match;
    while (allowLinks && (match = regex.exec(text))) {
      let url = match[0]; while (/[.,!?;:)\]}>]$/.test(url)) url = url.slice(0, -1);
      if (!url || !/^https?:\/\/[^\s<>"'`]+$/i.test(url)) continue;
      fragment.appendChild(document.createTextNode(text.slice(offset, match.index)));
      const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = url; fragment.appendChild(a);
      offset = match.index + url.length;
    }
    const tail = document.createTextNode(text.slice(offset)); fragment.appendChild(tail);
    return { fragment, tail };
  }
  function handlePaste(dt) {
    const files = Array.from(dt.files || []).filter(f => /^image\//.test(f.type));
    if (!files.length) Array.from(dt.items || []).forEach(item => { if (item.kind === 'file' && /^image\//.test(item.type)) { const f = item.getAsFile(); if (f) files.push(f); } });
    if (files.length) { addImages(files); return true; }
    const text = (dt.getData('text/plain') || '').replace(/\r\n?/g, '\n');
    const s = sel(); if (!text || !s || !s.rangeCount || !doc.contains(s.anchorNode)) return false;
    const r = s.getRangeAt(0); r.deleteContents();
    const parent = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement;
    const { fragment, tail } = noteTextFragment(cellOf(r.startContainer) ? text.replace(/\n/g, ' ') : text, !parent?.closest('a'));
    r.insertNode(fragment); r.setStartAfter(tail); r.collapse(true); s.removeAllRanges(); s.addRange(r);
    afterInput(); return true;
  }
  doc.addEventListener('click', e => {
    const a = e.target.closest?.('a[href]'); if (!a || !doc.contains(a)) return;
    let href; try { const url = new URL(a.getAttribute('href')); if (!['http:', 'https:'].includes(url.protocol)) return; href = url.href; } catch (_) { return; }
    e.preventDefault(); e.stopPropagation();
    try { if (tg?.openLink) tg.openLink(href); else window.open(href, '_blank', 'noopener'); } catch (_) { toast('Could not open link'); }
  });
  doc.addEventListener('keydown', e => {
    if (e.key === 'Tab') { e.preventDefault(); const c = cellOf(sel().anchorNode); if (c) { const tds = Array.from(c.closest('table').querySelectorAll('td:not(.np-gut)')); const n = tds[tds.indexOf(c) + (e.shiftKey ? -1 : 1)]; if (n) { n.focus(); caretAt(n, 0); } else tableEnter(c); } else setIndent(e.shiftKey ? -1 : 1); }
    if (e.key === 'Escape' && slashEl) closeSlash();
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key === 'z') { e.preventDefault(); histGo(-1); }
    if ((e.ctrlKey || e.metaKey) && (e.key === 'y' || (e.shiftKey && e.key === 'z'))) { e.preventDefault(); histGo(1); }
    if ((e.ctrlKey || e.metaKey) && e.key === 'b') { e.preventDefault(); fmtCmd('bold'); }
    if ((e.ctrlKey || e.metaKey) && e.key === 'i') { e.preventDefault(); fmtCmd('italic'); }
  });
  function afterInput() {
    for (const c of Array.from(doc.childNodes)) {
      if (c.nodeType === 3) { const b = mkText('p'); b.innerHTML = ''; c.replaceWith(b); b.appendChild(c); }
      else if (c.nodeType === 1 && !c.classList.contains('np-b')) { const b = mkText('p'); b.innerHTML = c.innerHTML || '<br>'; c.replaceWith(b); caretAt(b, b.textContent.length); }
    }
    if (!doc.firstElementChild) { doc.appendChild(mkText('h1')); }
    blocksEls().forEach(fixEmpty); refreshDoc(); histSoon(); changed(); checkSlash(); keepCaretVisible();
  }
  doc.addEventListener('input', afterInput);

  /* ---- slash menu ---- */
  let slashEl = null, slashInfo = null;
  function checkSlash() {
    if (!S.settings.slash) return closeSlash(); const s = sel(); if (!s.rangeCount || !s.isCollapsed) return closeSlash();
    const b = blockOf(s.anchorNode); if (!b || !C.isText(b.dataset.t) || cellOf(s.anchorNode)) return closeSlash();
    const off = offsetIn(b, s.anchorNode, s.anchorOffset); const before = b.textContent.slice(0, off); const m = /(^|\s)\/([a-zA-Z0-9 ]{0,14})$/.exec(before);
    if (!m) return closeSlash(); const q = m[2];
    const menu = C.slashMenu(q, S.settings.recents); if (!menu.all.length) return closeSlash();
    slashInfo = { block: b, start: off - q.length - 1, end: off, q }; showSlash(menu);
  }
  function showSlash(menu) {
    const item = c => '<button type="button" class="np-si" data-c="' + c.id + '">' + cmdIcon(c) + '<span>' + esc(c.label) + '</span></button>';
    const html = (menu.recent.length ? '<h4>Recently used</h4>' + menu.recent.map(item).join('') + '<hr>' : '') + menu.all.map(item).join('');
    if (!slashEl) { slashEl = doc0.createElement('div'); slashEl.className = 'np-pop np-slash'; view.appendChild(slashEl); slashEl.addEventListener('pointerdown', e => e.preventDefault()); slashEl.addEventListener('click', e => { const b = e.target.closest('[data-c]'); if (b) runSlash(b.dataset.c); }); }
    slashEl.innerHTML = html; slashEl.scrollTop = 0;
    const s = sel(); let rect = s.getRangeAt(0).getBoundingClientRect(); if (!rect.height) rect = slashInfo.block.getBoundingClientRect();
    const vr = view.getBoundingClientRect(), er = escroll.getBoundingClientRect(); const h = Math.min(236, slashEl.scrollHeight);
    const spaceBelow = er.bottom - rect.bottom; let top;
    if (spaceBelow >= h + 10) top = rect.bottom - vr.top + 8; else top = Math.max(er.top - vr.top + 4, rect.top - vr.top - h - 8);
    slashEl.style.left = Math.max(12, Math.min(vr.width - 190, rect.left - vr.left - 4)) + 'px'; slashEl.style.top = top + 'px'; slashEl.style.setProperty('--oy', spaceBelow >= h + 10 ? '0' : '100%'); slashEl.style.setProperty('--ox', '30%');
  }
  function closeSlash() { if (slashEl) { slashEl.remove(); slashEl = null; slashInfo = null; } }
  function slashPick() { const f = slashEl?.querySelector('[data-c]'); if (f && slashInfo && slashInfo.q) { runSlash(slashEl.querySelector('[data-c]').dataset.c); return true; } closeSlash(); return false; }
  function runSlash(id) {
    const info = slashInfo; if (!info) return; closeSlash();
    const b = info.block; const a = posAt(b, info.start), z = posAt(b, info.end); const r = doc0.createRange(); r.setStart(a.node, a.offset); r.setEnd(z.node, z.offset); r.deleteContents(); fixEmpty(b);
    caretAt(b, Math.min(info.start, b.textContent.length)); S.settings.recents = C.pushRecent(S.settings.recents, id); save();
    runCommand(id, b);
  }
  function runCommand(id, b) {
    const c = C.cmdById(id); if (!c) return; b = b || curBlock(); hap();
    if (c.kind === 'type') { histPush(); setType(b, id); afterStructural(); return; }
    if (id === 'indent') return setIndent(1); if (id === 'outdent') return setIndent(-1);
    if (id === 'left' || id === 'center' || id === 'right') return setAlign(id);
    if (id === 'divider') return insertBlockAfter(b, { t: 'hr', style: 'solid' });
    if (id === 'table') return insertBlockAfter(b, { t: 'table', rows: [['', ''], ['', '']] }, false), focusFirstCell();
    if (id === 'photos') return pickFiles('image/*', true, addImages);
    if (id === 'doodle') return openDoodle();
    refreshDoc();
  }
  function focusFirstCell() { const t = doc.querySelector('.np-tbl:last-of-type, .np-tbl'); const tbls = doc.querySelectorAll('.np-tbl'); const last = tbls[tbls.length - 1]; const td = last?.querySelector('td:not(.np-gut)'); if (td) { td.focus(); caretAt(td, 0); } }

  /* ---- inline formatting ---- */
  function exec(cmd, val) { doc.focus({ preventScroll: true }); restoreSaved(); try { doc0.execCommand(cmd, false, val); } catch (_) {} fixSizes(); afterInput(); updateFmtState(); }
  let saved = null;
  const saveRange = () => { const s = sel(); if (s && s.rangeCount && doc.contains(s.anchorNode)) saved = s.getRangeAt(0).cloneRange(); };
  function restoreSaved() { if (!saved) return; const s = sel(); const cur = s.rangeCount && doc.contains(s.anchorNode); if (!cur) { s.removeAllRanges(); s.addRange(saved); } }
  doc0.addEventListener('selectionchange', () => { if (st.screen !== 'editor') return; const s = sel(); if (s && s.rangeCount && doc.contains(s.anchorNode)) { saved = s.getRangeAt(0).cloneRange(); onSelection(); } });
  function fmtCmd(c) { exec(c); }
  function fixSizes() { doc.querySelectorAll('span[style*="xxx-large"],span[style*="xx-large"],font[size]').forEach(sp => { const px = sp.dataset.px || pendingSize; if (px) { const n = doc0.createElement('span'); n.style.fontSize = px + 'px'; n.innerHTML = sp.innerHTML; sp.replaceWith(n); } else if (sp.tagName === 'FONT') sp.outerHTML = sp.innerHTML; }); }
  let pendingSize = 0;
  function applySize(px) { pendingSize = px; doc.focus({ preventScroll: true }); restoreSaved(); try { doc0.execCommand('fontSize', false, '7'); } catch (_) {} fixSizes(); pendingSize = 0; afterInput(); updateFmtState(); }
  function toggleWavy() {
    const s = sel(); if (!s.rangeCount) return; const r = s.getRangeAt(0); const el = (r.startContainer.nodeType === 3 ? r.startContainer.parentElement : r.startContainer)?.closest?.('.np-wavy');
    if (el && doc.contains(el)) { const p = el.parentNode; while (el.firstChild) p.insertBefore(el.firstChild, el); el.remove(); afterInput(); updateFmtState(); return; }
    if (r.collapsed) return toast('Select some text first');
    const wrap = doc0.createElement('span'); wrap.className = 'np-wavy'; wrap.appendChild(r.extractContents()); r.insertNode(wrap); s.removeAllRanges(); const n = doc0.createRange(); n.selectNodeContents(wrap); s.addRange(n); afterInput(); updateFmtState();
  }
  const q = c => { try { return doc0.queryCommandState(c); } catch (_) { return false; } };
  const qv = c => { try { return doc0.queryCommandValue(c); } catch (_) { return ''; } };
  const isNoColour = v => !v || v === 'transparent' || /rgba\(\s*0,\s*0,\s*0,\s*0\)/.test(v);
  function fmtState() {
    const b = curBlock(); const t = b?.dataset.t; const s = sel(); const node = s.anchorNode?.nodeType === 3 ? s.anchorNode.parentElement : s.anchorNode;
    const size = node && node.nodeType === 1 ? parseInt(getComputedStyle(node).fontSize, 10) : 16;
    const col = node && node.nodeType === 1 ? getComputedStyle(node).color : ''; const base = b ? getComputedStyle(b).color : '';
    const up = sel => { try { const x = node?.closest?.(sel); return !!x && doc.contains(x) && x !== b; } catch (_) { return false; } };
    const bold = up('b,strong,[style*="font-weight: bold"],[style*="font-weight:bold"],[style*="font-weight: 700"]');
    return { t, bold, italic: q('italic'), strike: q('strikeThrough'), underline: q('underline'), wavy: !!node?.closest?.('.np-wavy'), hl: up('[style*="background-color"]') && !/transparent/.test(node.closest('[style*="background-color"]').style.backgroundColor), size: size || 16, colour: col && col !== base ? col : '', ul: t === 'ul', ol: t === 'ol', align: b?.dataset.align || 'left', todo: t === 'todo' };
  }
  function onSelection() {
    const f = fmtState(); const bar = $('#npKbar'); bar.querySelector('[data-k="todo"]').classList.toggle('np-on', !!f.todo);
    if (st.fmtOpen) updateFmtState();
    const s = sel(); const inTable = !!cellOf(s.anchorNode);
    if (st.editing) { $('#npKbar').classList.toggle('np-show', !st.fmtOpen && !inTable); $('#npTbar').classList.toggle('np-show', !st.fmtOpen && inTable); }
    $('#npTbar').querySelectorAll('[data-k]').forEach(b => { const k = b.dataset.k; b.classList.toggle('np-on', (k === 'b' && f.bold) || (k === 'i' && f.italic) || (k === 'u' && f.underline) || (k === 's' && f.strike)); });
    const bl = curBlock(); blocksEls().forEach(e => e.classList.toggle('np-focus', e === bl));
    if (!s.isCollapsed && bl && C.isText(bl.dataset.t)) showSel(); else hideSel();
    if (slashEl) checkSlash();
    const cell = cellOf(s.anchorNode); if (cell) lastCell = cell;
  }
  let lastCell = null;

  /* quick toolbar over a selection (✕ · Bold · Background · Underline · Wavy · Text colour) */
  let selBar = null, selDots = null;
  function showSel() {
    const s = sel(); if (!s.rangeCount) return hideSel(); const rects = s.getRangeAt(0).getClientRects(); if (!rects.length) return hideSel(); const rect = rects[0];
    const f = fmtState(); const vr = view.getBoundingClientRect();
    if (!selBar) { selBar = doc0.createElement('div'); selBar.className = 'np-sel'; view.appendChild(selBar); selBar.addEventListener('pointerdown', e => e.preventDefault()); selBar.addEventListener('click', onSelBar); }
    selBar.innerHTML = '<button data-q="x" aria-label="Dismiss">' + ic('close') + '</button><button data-q="b" class="' + (f.bold ? 'np-on' : '') + '" aria-label="Bold"><b>B</b></button><button data-q="bg" class="' + (f.hl ? 'np-on' : '') + '" aria-label="Background"><span class="np-bgA">A</span></button><button data-q="u" class="' + (f.underline ? 'np-on' : '') + '" aria-label="Underline"><span class="np-ul">A</span></button><button data-q="w" class="' + (f.wavy ? 'np-on' : '') + '" aria-label="Wavy underline"><span class="np-wv">A</span></button><button data-q="tc" aria-label="Text colour"><span class="np-tc">A</span></button>';
    const w = selBar.offsetWidth; let x = rect.left + rect.width / 2 - vr.left; x = Math.max(w / 2 + 8, Math.min(vr.width - w / 2 - 8, x)); let y = rect.top - vr.top - 58; if (y < 60) y = rect.bottom - vr.top + 22;
    selBar.style.left = x + 'px'; selBar.style.top = y + 'px';
  }
  function hideSel() { selBar?.remove(); selBar = null; selDots?.remove(); selDots = null; }
  function onSelBar(e) {
    const b = e.target.closest('[data-q]'); if (!b) return; const k = b.dataset.q;
    if (k === 'x') { const s = sel(); s.collapseToEnd(); hideSel(); return; }
    if (k === 'b') fmtCmd('bold');
    if (k === 'u') fmtCmd('underline');
    if (k === 'w') toggleWavy();
    if (k === 'bg') { const f = fmtState(); if (f.hl) exec('hiliteColor', 'transparent'); else exec('hiliteColor', C.HIGHLIGHT_COLOURS[0].value); }
    if (k === 'tc') {
      if (selDots) { selDots.remove(); selDots = null; return; }
      selDots = doc0.createElement('div'); selDots.className = 'np-dots'; selDots.innerHTML = C.TEXT_COLOURS.slice(1).map(c => '<i data-col="' + c.value + '" style="background:' + c.value + '"></i>').join('');
      view.appendChild(selDots); selDots.addEventListener('pointerdown', ev => ev.preventDefault());
      const sb = selBar.getBoundingClientRect(), vr = view.getBoundingClientRect(); selDots.style.left = (b.getBoundingClientRect().left + 22 - vr.left) + 'px'; selDots.style.top = (sb.top - vr.top + sb.height + 8) + 'px';
      selDots.onclick = ev => { const d = ev.target.closest('[data-col]'); if (d) { exec('foreColor', d.dataset.col); selDots.remove(); selDots = null; } };
      return;
    }
    if (selBar) showSel();
  }

  /* ---- keyboard bar ---- */
  async function onTool(k) {
    if (k === 'paste') {
      const note = st.cur; saveRange();
      try {
        let data;
        if (window.SheeshNotesClipboard?.read) data = await window.SheeshNotesClipboard.read();
        else {
          const clipboard = window.Capacitor?.Plugins?.Clipboard;
          const text = clipboard?.read ? (await clipboard.read()).value : await navigator.clipboard.readText();
          data = { files: [], items: [], getData: type => type === 'text/plain' ? String(text || '') : '' };
        }
        if (!note || st.cur !== note) return;
        doc.focus({ preventScroll: true });
        if (saved && doc.contains(saved.startContainer) && doc.contains(saved.endContainer)) { const selection = sel(); selection.removeAllRanges(); selection.addRange(saved); }
        else { const last = blocksEls().filter(el => C.isText(el.dataset.t)).slice(-1)[0]; if (last) caretAt(last); }
        if (!handlePaste(data)) toast('Clipboard is empty or unavailable');
      } catch (_) { toast('Could not read clipboard'); }
      return;
    }
    if (k === 'ai') return quickTools();
    if (k === 'clear') { histPush(); const bs = targetBlocks(); bs.forEach(b => { setType(b, 'p'); delete b.dataset.align; delete b.dataset.indent; b.style.removeProperty('--ind'); }); exec('removeFormat'); afterStructural(); return toast('Formatting cleared'); }
    if (k === 'todo') { if (!curBlock()) { const l = blocksEls().slice(-1)[0]; if (l) { doc.focus(); caretAt(l); } } return toggleType('todo'); }
    if (k === 'aa') return st.fmtOpen ? closeFmt(true) : openFmt();
    if (k === 'mic') return startRecording();
    if (k === 'add') return openAdd();
    if (k === 'fill') return cellFill();
    if (k === 'b') return fmtCmd('bold'); if (k === 'i') return fmtCmd('italic'); if (k === 'u') return fmtCmd('underline'); if (k === 's') return fmtCmd('strikeThrough');
  }
  ['npKbar', 'npPill', 'npTbar'].forEach(id => $('#' + id).addEventListener('click', e => { const b = e.target.closest('[data-k]'); if (b) { hap(); onTool(b.dataset.k); } }));

  /* quick tools (offline helpers behind the wand) */
  function quickTools() {
    const a = $('#npKbar').classList.contains('np-show') ? $('#npKbar [data-k="ai"]') : $('#npPill [data-k="ai"]');
    const m = popover(a, '<div class="np-menu"><button data-q="stamp">Insert date &amp; time</button><button data-q="tidy">Tidy empty lines</button><button data-q="upper">UPPERCASE selection</button><button data-q="lower">lowercase selection</button><button data-q="count">Word count</button></div>', { pos: 'above', align: 'left' });
    m.onclick = e => {
      const b = e.target.closest('[data-q]'); if (!b) return; closePop(); const k = b.dataset.q; doc.focus({ preventScroll: true }); restoreSaved();
      if (k === 'stamp') { doc0.execCommand('insertText', false, C.metaStamp(Date.now())); afterInput(); }
      if (k === 'tidy') { histPush(); blocksEls().forEach((el, i, arr) => { if (C.isText(el.dataset.t) && !el.textContent && arr.length > 1 && i > 0 && C.isText(arr[i - 1].dataset.t) && !arr[i - 1].textContent) el.remove(); }); ensureTail(); refreshDoc(); histPush(); changed(); toast('Tidied'); }
      if (k === 'upper' || k === 'lower') { const t = sel().toString(); if (!t) return toast('Select some text first'); doc0.execCommand('insertText', false, k === 'upper' ? t.toUpperCase() : t.toLowerCase()); afterInput(); }
      if (k === 'count') { const text = C.noteText({ blocks: readDoc() }); const words = (text.match(/\S+/g) || []).length; toast(plural(words, 'word') + ' · ' + plural(text.replace(/\n/g, '').length, 'character')); }
    };
  }

  /* ---- Format panel ---- */
  function openFmt() {
    saveRange(); st.fmtOpen = true; closeSlash(); hideSel();
    const f = fmtState();
    fmt.innerHTML = '<div class="np-sh-head"><h3>Format</h3><button class="np-sh-x" data-f="close" aria-label="Close">' + ic('close') + '</button></div>' +
      '<div class="np-styles">' + [['h1', 'Title'], ['h2', 'Subtitle'], ['h3', 'Heading'], ['p', 'Body'], ['note', 'Note']].map(x => '<button data-t="' + x[0] + '" style="font-size:' + ({ h1: 18, h2: 16.5, h3: 15.5, p: 14.5, note: 14 }[x[0]]) + 'px">' + x[1] + '</button>').join('') + '</div>' +
      '<div class="np-fr c6"><button class="np-fb" data-f="bold" aria-label="Bold"><b>B</b></button><button class="np-fb" data-f="italic" aria-label="Italic"><i>I</i></button><button class="np-fb" data-f="strike" aria-label="Strikethrough"><s>S</s></button>' +
      '<button class="np-fb" data-f="hl" aria-label="Highlight"><span class="np-bgA">A</span><span class="np-tick-d"></span></button><button class="np-fb" data-f="tc" aria-label="Text colour"><span class="np-colA">A</span><span class="np-tick-d"></span></button><button class="np-fb" data-f="underline" aria-label="Underline"><span class="np-colA" style="--cl:#9aa0a6;text-decoration:none">A</span></button></div>' +
      '<div class="np-fr c6">' + [['ul', 'ul'], ['ol', 'ol'], ['indent', 'indent'], ['outdent', 'outdent'], ['left', 'left'], ['right', 'right']].map(x => '<button class="np-fb" data-f="' + x[0] + '" aria-label="' + x[0] + '">' + ic(x[1]) + '</button>').join('') + '</div>' +
      '<div class="np-fr last" style="position:relative"><button class="np-fb" data-f="rule" aria-label="Divider style">' + ic('ruling') + '</button><button class="np-fb" data-f="font" id="npFont">System font</button><button class="np-fb" data-f="size" id="npSize">16</button><button class="np-fb" data-f="ring" aria-label="Text colour"><span class="np-ring"><i></i></span></button></div>';
    fmt.classList.add('np-show'); $('#npKbar').classList.remove('np-show'); $('#npTbar').classList.remove('np-show'); $('#npPill').classList.add('np-gone');
    doc.setAttribute('inputmode', 'none'); if (doc0.activeElement === doc) { doc.blur(); doc.focus({ preventScroll: true }); restoreSaved(); }
    updateFmtState(); setTimeout(keepCaretVisible, 260);
  }
  function closeFmt(refocus) {
    if (!st.fmtOpen) return; st.fmtOpen = false; fmt.classList.remove('np-show'); doc.removeAttribute('inputmode'); closePop();
    if (refocus && st.screen === 'editor') { doc.focus({ preventScroll: true }); restoreSaved(); }
    if (st.screen === 'editor') setEditing(st.editing);
  }
  function updateFmtState() {
    if (!st.fmtOpen) return; const f = fmtState(); const on = (k, v) => fmt.querySelector('[data-f="' + k + '"]')?.classList.toggle('np-on', !!v);
    fmt.querySelectorAll('[data-t]').forEach(b => b.classList.toggle('np-on', b.dataset.t === f.t));
    on('bold', f.bold); on('italic', f.italic); on('strike', f.strike); on('hl', f.hl); on('tc', !!f.colour); on('underline', f.underline || f.wavy); on('ul', f.ul); on('ol', f.ol); on('left', f.align === 'left'); on('right', f.align === 'right');
    const sz = $('#npSize'); if (sz) sz.textContent = f.size; const ring = fmt.querySelector('.np-ring i'); if (ring) ring.style.setProperty('--cl', f.colour || '#fff');
    fmt.querySelector('[data-f="tc"] .np-colA')?.style.setProperty('--cl', f.colour || '#6d94f5');
    const fam = node => { const s = sel(); const n = s.anchorNode?.nodeType === 3 ? s.anchorNode.parentElement : s.anchorNode; return n ? getComputedStyle(n).fontFamily : ''; };
    const font = $('#npFont'); if (font) { const ff = fam(); const m = C.FONTS.find(x => x.css && ff.includes(x.css.split(',')[0].replace(/"/g, ''))); font.textContent = m ? m.label : 'System font'; }
  }
  const colourMenu = (list, cur, kind) => '<div class="np-menu np-colours">' + list.map((c, i) => '<button data-v="' + esc(c.value) + '" class="' + (kind === 'text' && i === 1 ? 'np-gap' : '') + '"><i style="background:' + (c.value || '#fff') + '"></i>' + c.label + (cur === c.value ? ic('tick', 'np-chk') : '') + '</button>').join('') + '</div>';
  fmt.addEventListener('click', e => {
    const t = e.target.closest('[data-t]'); if (t) { hap(); toggleType(t.dataset.t === 'p' ? 'p' : t.dataset.t); if (t.dataset.t === 'p') { const bs = targetBlocks(); bs.forEach(b => setType(b, 'p')); afterStructural(); } return; }
    const b = e.target.closest('[data-f]'); if (!b) return; const k = b.dataset.f; hap(); saveRange();
    if (k === 'close') return closeFmt(true);
    if (k === 'bold' || k === 'italic') return fmtCmd(k); if (k === 'strike') return fmtCmd('strikeThrough'); if (k === 'underline') return fmtCmd('underline');
    if (k === 'ul') return toggleType('ul'); if (k === 'ol') return toggleType('ol'); if (k === 'indent') return setIndent(1); if (k === 'outdent') return setIndent(-1); if (k === 'left') return setAlign('left'); if (k === 'right') return setAlign('right');
    if (k === 'hl') { const m = popover(b, colourMenu(C.HIGHLIGHT_COLOURS, '', 'hl'), { pos: 'above' }); m.onclick = ev => { const x = ev.target.closest('[data-v]'); if (x) { closePop(); exec('hiliteColor', x.dataset.v); } }; return; }
    if (k === 'tc' || k === 'ring') { const f = fmtState(); const m = popover(b, colourMenu(C.TEXT_COLOURS, f.colour ? C.TEXT_COLOURS.find(c => c.value && f.colour === rgbOf(c.value))?.value || '' : '', 'text'), { pos: 'above' }); m.onclick = ev => { const x = ev.target.closest('[data-v]'); if (x) { closePop(); x.dataset.v ? exec('foreColor', x.dataset.v) : exec('foreColor', getComputedStyle(doc).color); } }; return; }
    if (k === 'font') { const m = popover(b, '<div class="np-menu np-sizes" style="min-width:170px">' + C.FONTS.map(f => '<button data-v="' + f.id + '" style="' + (f.css ? 'font-family:' + f.css : '') + '">' + f.label + '</button>').join('') + '</div>', { pos: 'above', align: 'left' }); m.onclick = ev => { const x = ev.target.closest('[data-v]'); if (!x) return; closePop(); const f = C.FONTS.find(v => v.id === x.dataset.v); exec('fontName', f.css || getComputedStyle(doc).fontFamily); }; return; }
    if (k === 'size') { const cur = fmtState().size; const m = popover(b, '<div class="np-menu np-sizes">' + C.FONT_SIZES.map(s => '<button data-v="' + s + '">' + s + (s === cur ? ic('tick', 'np-chk') : '') + '</button>').join('') + '</div>', { pos: 'above' }); m.onclick = ev => { const x = ev.target.closest('[data-v]'); if (x) { closePop(); applySize(Number(x.dataset.v)); } }; return; }
    if (k === 'rule') { const m = popover(b, '<div class="np-hrs" style="position:static;width:260px;grid-template-columns:repeat(4,1fr)"><button data-v="solid" aria-label="Solid line"><i></i></button><button class="d" data-v="dashed" aria-label="Dotted line"><i></i></button><button class="w" data-v="wave" aria-label="Wavy line"><i></i></button><button class="x" data-v="double" aria-label="Double line"><i></i></button></div>', { pos: 'above', align: 'left', cls: 'np-hrp' }); m.style.background = 'transparent'; m.onclick = ev => { const x = ev.target.closest('[data-v]'); if (x) { closePop(); insertBlock({ t: 'hr', style: x.dataset.v }); } }; return; }
  });
  function rgbOf(hex) { const [r, g, b] = C.hexToRgb(hex); return 'rgb(' + r + ', ' + g + ', ' + b + ')'; }

  /* ---- Add sheet (+) ---- */
  function openAdd() {
    saveRange(); const was = st.fmtOpen; if (was) closeFmt();
    const item = (k, label, icon) => '<button data-a="' + k + '"><span class="np-at">' + ic(icon) + '</span>' + label + '</button>';
    openSheet('<div class="np-sh-head"><h3>Add</h3><button class="np-sh-x" data-x aria-label="Close">' + ic('close') + '</button></div><div class="np-add">' + item('photos', 'Photos', 'photo') + item('camera', 'Camera', 'camera') + item('doodle', 'Doodle', 'doodle') + item('table', 'Spreadsheet', 'table') + item('files', 'Files', 'files') + item('scan', 'Scan documents', 'scan') + '</div>', {
      name: 'add', onclick: e => {
        if (e.target.closest('[data-x]')) return closeSheet(); const b = e.target.closest('[data-a]'); if (!b) return; const k = b.dataset.a; closeSheet(); hap();
        setTimeout(() => {
          if (k === 'photos') pickFiles('image/*', true, addImages);
          if (k === 'camera') pickFiles('image/*', false, addImages, true);
          if (k === 'scan') pickFiles('image/*', false, f => addImages(f, true), true);
          if (k === 'files') pickFiles('*/*', true, addFiles);
          if (k === 'doodle') openDoodle();
          if (k === 'table') runCommand('table', curBlock() || blocksEls().slice(-1)[0]);
        }, 120);
      }
    });
  }
  function pickFiles(accept, multiple, cb, capture) {
    const i = doc0.createElement('input'); i.type = 'file'; i.accept = accept; i.multiple = !!multiple; if (capture) i.setAttribute('capture', 'environment');
    i.style.cssText = 'position:fixed;left:-9999px;opacity:0'; doc0.body.appendChild(i);
    i.onchange = () => { const files = Array.from(i.files || []); i.remove(); if (files.length) cb(files); }; i.addEventListener('cancel', () => i.remove()); i.click();
  }
  function loadImage(file) { return new Promise((res, rej) => { const u = URL.createObjectURL(file); const im = new Image(); im.onload = () => { URL.revokeObjectURL(u); res(im); }; im.onerror = () => { URL.revokeObjectURL(u); rej(new Error('bad image')); }; im.src = u; }); }
  async function addImages(files, scan) {
    const note = st.cur; if (!note) return;
    let last = curBlock() || blocksEls().slice(-1)[0];
    for (const f of files.slice(0, 8)) {
      try {
        const im = await loadImage(f); if (st.cur !== note) return; const max = 1280; const k = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight)); const w = Math.max(1, Math.round(im.naturalWidth * k)), h = Math.max(1, Math.round(im.naturalHeight * k));
        const cv = doc0.createElement('canvas'); cv.width = w; cv.height = h; const cx = cv.getContext('2d'); if (scan) cx.filter = 'grayscale(1) contrast(1.55) brightness(1.12)'; cx.fillStyle = '#fff'; cx.fillRect(0, 0, w, h); cx.drawImage(im, 0, 0, w, h);
        const mid = mediaPut({ src: cv.toDataURL('image/jpeg', 0.76), w, h }); if (!mid) continue;
        last = insertBlockAfter(last, { t: 'img', mid, w, h }, false);
      } catch (_) { toast('Could not read that image'); }
    }
    const nx = last?.nextElementSibling; if (nx && C.isText(nx.dataset.t)) { doc.focus({ preventScroll: true }); caretAt(nx, 0); }
    commit();
  }
  function addFiles(files) {
    let last = curBlock() || blocksEls().slice(-1)[0];
    files.slice(0, 4).forEach(f => {
      if (f.size > 1.2 * 1024 * 1024) return toast(f.name + ' is over 1.2 MB, so it can’t be attached.');
      const fr = new FileReader(); fr.onload = () => { const mid = mediaPut({ src: String(fr.result), name: f.name, size: f.size, type: f.type }); if (mid) { last = insertBlockAfter(last, { t: 'file', mid, name: f.name, size: f.size }, false); commit(); } }; fr.readAsDataURL(f);
    });
  }

  /* ---- media blocks: tap behaviour ---- */
  let audio = null, audioEl = null;
  function stopAudio() { if (audio) { audio.pause(); audio = null; } audioEl?.classList.remove('np-playing'); if (audioEl) { audioEl.querySelector('.np-pl').innerHTML = ic('play'); } audioEl = null; }
  doc.addEventListener('click', e => {
    const img = e.target.closest('.np-img'); const aud = e.target.closest('.np-aud'); const file = e.target.closest('.np-file[data-mid]');
    if (img) { if (img.dataset.doodle) openDoodle(img); else viewImage(img); return; }
    if (aud && e.target.closest('[data-play]')) {
      const same = audioEl === aud; stopAudio(); if (same) return; const m = mediaGet(aud.dataset.mid); if (!m) return toast('Recording not found');
      audio = new Audio(m.src); audioEl = aud; aud.querySelector('.np-pl').innerHTML = ic('pause'); audio.onended = stopAudio; audio.ontimeupdate = () => { const d = audio.duration || Number(aud.dataset.dur) || 1; aud.querySelector('.np-tr i').style.width = Math.min(100, audio.currentTime / d * 100) + '%'; aud.querySelector('small').textContent = fmtDur(audio.currentTime); }; audio.play().catch(() => { toast('Could not play this recording'); stopAudio(); });
      return;
    }
    if (file) { const m = mediaGet(file.dataset.mid); if (!m) return; const a = doc0.createElement('a'); a.href = m.src; a.download = file.dataset.name || 'file'; doc0.body.appendChild(a); a.click(); a.remove(); }
  });
  let pressBlk = null;
  doc.addEventListener('pointerdown', e => { const b = e.target.closest('.np-img,.np-aud,.np-file,.np-hr'); if (!b) return; pressBlk = setTimeout(() => { hap(); blockMenu(b); }, 520); });
  ['pointerup', 'pointercancel', 'pointermove'].forEach(ev => doc.addEventListener(ev, e => { if (ev === 'pointermove' && Math.hypot(e.movementX || 0, e.movementY || 0) < 3) return; clearTimeout(pressBlk); }));
  function blockMenu(b) {
    b.classList.add('np-picked');
    const m = popover(b, '<div class="np-menu"><button data-m="del" class="np-red">Delete</button>' + (b.dataset.t === 'img' ? '<button data-m="save">Save to device</button>' : '') + '</div>', { align: 'center' });
    m.onclick = e => { const x = e.target.closest('[data-m]'); if (!x) return; closePop(); if (x.dataset.m === 'del') { histPush(); b.remove(); ensureTail(); refreshDoc(); histPush(); changed(true); } if (x.dataset.m === 'save') { const med = mediaGet(b.dataset.mid); if (med) { const a = doc0.createElement('a'); a.href = med.src; a.download = 'note-image.jpg'; doc0.body.appendChild(a); a.click(); a.remove(); } } };
    const un = () => { b.classList.remove('np-picked'); }; const mo = new MutationObserver(() => { if (!pop) { un(); mo.disconnect(); } }); mo.observe(view, { childList: true });
  }
  function viewImage(el) {
    const m = mediaGet(el.dataset.mid); if (!m) return; const o = doc0.createElement('div');
    o.style.cssText = 'position:absolute;inset:0;z-index:70;background:rgba(0,0,0,.94);display:grid;place-items:center;padding:12px;animation:np-in .2s'; o.innerHTML = '<img alt="" src="' + m.src + '" style="max-width:100%;max-height:100%;border-radius:6px;background:#fff"><button class="np-ib" style="position:absolute;top:calc(env(safe-area-inset-top,0px) + 10px);right:10px;background:rgba(255,255,255,.14)" aria-label="Close">' + ic('close') + '</button>';
    o.onclick = () => o.remove(); view.appendChild(o);
  }

  /* ---- tables ---- */
  doc.addEventListener('click', e => {
    const rowH = e.target.closest('[data-row]'); const colH = e.target.closest('.np-tcol'); if (!rowH && !colH) return;
    const tbl = e.target.closest('.np-tbl'); clearTableSel(tbl);
    if (rowH) {
      const tr = rowH.closest('tr'); tr.querySelectorAll('td:not(.np-gut)').forEach(td => td.classList.add('np-rowsel')); rowH.classList.add('np-on'); rowSel = tr;
      const m = popover(rowH, '<div class="np-menu"><button data-m="above">Insert row above</button><button data-m="below">Insert row below</button><button data-m="clear">Clear row</button><button data-m="del" class="np-red">Delete row</button></div>', { align: 'left' });
      m.onclick = ev => { const x = ev.target.closest('[data-m]'); if (!x) return; closePop(); histPush(); const tb = tr.parentElement; const blank = () => { const c = tr.cloneNode(true); c.querySelectorAll('td:not(.np-gut)').forEach(td => { td.innerHTML = '<br>'; td.dataset.bg = ''; td.removeAttribute('style'); td.className = ''; }); c.querySelector('.np-trow')?.classList.remove('np-on'); return c; };
        if (x.dataset.m === 'above') tb.insertBefore(blank(), tr); if (x.dataset.m === 'below') tb.insertBefore(blank(), tr.nextSibling); if (x.dataset.m === 'clear') tr.querySelectorAll('td:not(.np-gut)').forEach(td => td.innerHTML = '<br>');
        if (x.dataset.m === 'del') { if (tb.children.length <= 1) toast('A table needs at least one row'); else tr.remove(); } clearTableSel(tbl); histPush(); changed(); };
      keepSelUntilPopClose(tbl);
    } else {
      const c = lastCell && tbl.contains(lastCell) ? lastCell : tbl.querySelector('td:not(.np-gut)'); const idx = Array.from(c.parentElement.children).indexOf(c);
      tbl.querySelectorAll('tr').forEach(tr => tr.children[idx]?.classList.add('np-colsel'));
      const m = popover(colH, '<div class="np-menu"><button data-m="left">Insert column left</button><button data-m="right">Insert column right</button><button data-m="del" class="np-red">Delete column</button></div>', { align: 'center' });
      m.onclick = ev => { const x = ev.target.closest('[data-m]'); if (!x) return; closePop(); histPush(); const rows = Array.from(tbl.querySelectorAll('tr')); const cols = rows[0].querySelectorAll('td:not(.np-gut)').length;
        if (x.dataset.m === 'del') { if (cols <= 1) toast('A table needs at least one column'); else rows.forEach(tr => tr.children[idx].remove()); } else if (cols >= 12) toast('That is the widest a table can get'); else rows.forEach(tr => { const td = doc0.createElement('td'); td.contentEditable = 'true'; td.dataset.bg = ''; td.innerHTML = '<br>'; tr.insertBefore(td, x.dataset.m === 'left' ? tr.children[idx] : tr.children[idx].nextSibling); });
        clearTableSel(tbl); histPush(); changed(); };
      keepSelUntilPopClose(tbl);
    }
  });
  let rowSel = null;
  function clearTableSel(tbl) { (tbl || doc).querySelectorAll('.np-rowsel,.np-colsel').forEach(td => td.classList.remove('np-rowsel', 'np-colsel')); (tbl || doc).querySelectorAll('.np-trow.np-on').forEach(b => b.classList.remove('np-on')); rowSel = null; }
  function keepSelUntilPopClose(tbl) { const mo = new MutationObserver(() => { if (!pop) { clearTableSel(tbl); mo.disconnect(); } }); mo.observe(view, { childList: true }); }
  function cellFill() {
    const tbl = lastCell?.closest('.np-tbl'); if (!tbl) return; const targets = rowSel && tbl.contains(rowSel) ? Array.from(rowSel.querySelectorAll('td:not(.np-gut)')) : [lastCell];
    const a = $('#npTbar [data-k="fill"]'); const m = popover(a, '<div class="np-menu np-colours"><button data-v=""><i style="background:#2a2a2d;border:1px solid #666"></i>None</button>' + C.HIGHLIGHT_COLOURS.map(c => '<button data-v="' + c.value + '"><i style="background:' + c.value + '"></i>' + c.label + '</button>').join('') + '</div>', { pos: 'above', align: 'left' });
    m.onclick = e => { const x = e.target.closest('[data-v]'); if (!x) return; closePop(); histPush(); targets.forEach(td => { td.dataset.bg = x.dataset.v; td.style.background = x.dataset.v; }); histPush(); changed(); };
  }

  /* ---- recording / dictation ---- */
  let rec = null, recTimer = 0;
  async function startRecording() {
    if (rec) return stopRecording();
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') return toast(SR ? 'Voice input is not available' : 'Recording is not supported on this device');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream, { audioBitsPerSecond: 32000 }); const chunks = []; const t0 = Date.now();
      mr.ondataavailable = ev => { if (ev.data && ev.data.size) chunks.push(ev.data); };
      rec = { mr, stream, t0, cancel: false };
      mr.onstop = () => {
        stream.getTracks().forEach(t => t.stop()); clearInterval(recTimer); $('#npRec').classList.remove('np-show'); const r = rec; rec = null; if (!r || r.cancel || !chunks.length) return;
        const dur = (Date.now() - t0) / 1000; const blob = new Blob(chunks, { type: mr.mimeType || 'audio/webm' });
        if (blob.size > 2.8 * 1024 * 1024) return toast('That recording is too long to keep');
        const fr = new FileReader(); fr.onload = () => { const mid = mediaPut({ src: String(fr.result), dur }); if (mid && st.cur) { insertBlockAfter(curBlock() || blocksEls().slice(-1)[0], { t: 'audio', mid, dur }); commit(); toast('Voice note added'); } }; fr.readAsDataURL(blob);
      };
      mr.start(); $('#npRec').classList.add('np-show'); recTimer = setInterval(() => { const s = Math.floor((Date.now() - t0) / 1000); $('#npRec time').textContent = fmtDur(s).replace(/^(\d):/, '0$1:').replace(/:(\d)$/, ':0$1'); if (s >= 600) stopRecording(); }, 400);
    } catch (_) { toast('Allow microphone access to record voice notes'); }
  }
  function stopRecording(cancel) { if (!rec) return; rec.cancel = !!cancel; try { rec.mr.state !== 'inactive' && rec.mr.stop(); } catch (_) {} if (cancel) { rec.stream.getTracks().forEach(t => t.stop()); clearInterval(recTimer); $('#npRec').classList.remove('np-show'); rec = null; } }
  $('#npRec button').onclick = () => stopRecording();

  /* ---- ⋮ menu ---- */
  $('#npEMore').onclick = e => {
    const n = st.cur; if (!n) return; commit();
    const m = popover(e.currentTarget, '<div class="np-menu"><button data-m="find">Find</button><button data-m="pin">' + (n.pinned ? 'Unpin' : 'Pin') + '</button><button data-m="fav">' + (n.fav ? 'Remove favourite' : 'Favourite') + '</button><button data-m="skins">Skins</button><button data-m="reminder">' + (n.reminder ? 'Edit reminder' : 'Set reminder') + '</button>' + (st.editing ? '<button data-m="share">Share</button>' : '') + '<button data-m="move">Move</button><button data-m="lock">' + (n.locked ? 'Remove lock' : 'Lock') + '</button><button data-m="home">Add to Home screen</button><button data-m="settings">Settings</button><button data-m="del" class="np-red">Delete</button></div>', { keep: t => !!t.closest('#npEMore') });
    m.onclick = ev => {
      const b = ev.target.closest('[data-m]'); if (!b) return; closePop(); const k = b.dataset.m;
      if (k === 'find') openFind();
      if (k === 'pin') { if (st.isNew && C.isBlank(n)) return toast('Write something first'); n.pinned = !n.pinned; n.ord = 0; commit(); save(); updateMeta(); toast(n.pinned ? 'Pinned' : 'Unpinned'); }
      if (k === 'fav') { n.fav = !n.fav; commit(); save(); toast(n.fav ? 'Added to favourites' : 'Removed from favourites'); }
      if (k === 'skins') openSkins();
      if (k === 'reminder') openReminder();
      if (k === 'share') shareNote(n);
      if (k === 'move') { if (st.isNew) { commit(); } moveSheet([n], () => updateMeta()); }
      if (k === 'lock') toggleLock(n);
      if (k === 'home') toast('Home-screen shortcuts for single notes are not available yet');
      if (k === 'settings') { commit(); closeEditor(); setTimeout(openSettings, 120); }
      if (k === 'del') dialog({ title: 'Delete this note?', text: 'It stays in Recently deleted for 30 days.', buttons: [{ label: 'Cancel', cls: 'np-acc' }, { label: 'Delete', cls: 'np-bad', fn: () => { clearTimeout(H.timer); const x = st.cur; commit(); const was = st.isNew; st.cur = null; st.isNew = false; closeEditorQuiet(); if (!was) trashNotes([x]); } }] });
    };
  };
  function closeEditorQuiet() { stopRecording(true); stopAudio(); closeFmt(); hideSel(); closeSlash(); closeFind(); if (doc0.activeElement && ed.contains(doc0.activeElement)) doc0.activeElement.blur(); st.editing = false; go('list'); renderList(); }

  /* find in note */
  let finds = [], findI = 0; const hlLayer = doc0.createElement('div'); hlLayer.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;z-index:2'; page.appendChild(hlLayer);
  function openFind() { $('#npFind').classList.remove('np-hide'); setTimeout(() => $('#npFindQ').focus(), 50); }
  function closeFind() { $('#npFind').classList.add('np-hide'); $('#npFindQ').value = ''; finds = []; hlLayer.innerHTML = ''; $('#npFindN').textContent = ''; }
  function runFind() {
    hlLayer.innerHTML = ''; finds = []; const qv2 = $('#npFindQ').value; if (!qv2) { $('#npFindN').textContent = ''; return; }
    const w = doc0.createTreeWalker(doc, NodeFilter.SHOW_TEXT); let n; const pr = page.getBoundingClientRect();
    while ((n = w.nextNode())) C.findAll(n.data, qv2).forEach(([a, z]) => { const r = doc0.createRange(); r.setStart(n, a); r.setEnd(n, z); finds.push(r); });
    finds.forEach((r, i) => { Array.from(r.getClientRects()).forEach(rc => { const d = doc0.createElement('div'); d.className = 'np-hl'; d.dataset.i = i; d.style.cssText = 'left:' + (rc.left - pr.left) + 'px;top:' + (rc.top - pr.top) + 'px;width:' + rc.width + 'px;height:' + rc.height + 'px'; hlLayer.appendChild(d); }); });
    $('#npFindN').textContent = finds.length ? (findI + 1) + '/' + finds.length : '0'; findI = Math.min(findI, Math.max(0, finds.length - 1)); markFind();
  }
  function markFind() { hlLayer.querySelectorAll('.np-hl').forEach(d => d.classList.toggle('np-cur', Number(d.dataset.i) === findI)); if (finds[findI]) { const r = finds[findI].getBoundingClientRect(), er = escroll.getBoundingClientRect(); if (r.top < er.top + 20 || r.bottom > er.bottom - 20) escroll.scrollTop += r.top - er.top - er.height / 3; } $('#npFindN').textContent = finds.length ? (findI + 1) + '/' + finds.length : ($('#npFindQ').value ? '0' : ''); }
  $('#npFindQ').addEventListener('input', () => { findI = 0; runFind(); });
  $('#npFindNext').onclick = () => { if (finds.length) { findI = (findI + 1) % finds.length; markFind(); } };
  $('#npFindPrev').onclick = () => { if (finds.length) { findI = (findI - 1 + finds.length) % finds.length; markFind(); } };
  $('#npFindX').onclick = closeFind;

  /* skins */
  function openSkins() {
    const n = st.cur; const render = () => {
      $('#npSheet').innerHTML = '<div class="np-skin-grab"></div><div class="np-skin-head"><button class="np-done" data-x>Done</button><h3>Skins</h3></div><div class="np-sk-h">Colours</div><div class="np-sk-row">' +
        C.SKIN_COLOURS.map(c => '<button class="np-sk' + (n.skin.color === c.id ? ' np-on' : '') + '" data-c="' + c.id + '" aria-label="' + c.label + '"><span style="background:' + c.bg + '"></span></button>').join('') + '</div><div class="np-sk-h">Lines and grids</div><div class="np-sk-row">' +
        C.SKIN_LINES.map(l => '<button class="np-sk np-' + l.id + (n.skin.lines === l.id ? ' np-on' : '') + '" data-l="' + l.id + '" aria-label="' + l.label + '"><span></span></button>').join('') + '</div>';
    };
    openSheet('', { name: 'skins', onclick: e => {
      if (e.target.closest('[data-x]')) return closeSheet(); const c = e.target.closest('[data-c]'), l = e.target.closest('[data-l]'); hap();
      if (c) n.skin.color = c.dataset.c; if (l) n.skin.lines = n.skin.lines === l.dataset.l ? '' : l.dataset.l; if (c || l) { applySkin(n); render(); if (!st.isNew) save(); }
    } }); render(); $('#npSheet').style.maxHeight = '56%'; st.onSheetClose = () => { $('#npSheet').style.maxHeight = ''; commit(); save(); };
  }

  /* reminder */
  function openReminder() {
    const n = st.cur; const d = new Date(n.reminder || Date.now() + 3600000); const p2 = x => (x < 10 ? '0' : '') + x;
    const val = d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()) + 'T' + p2(d.getHours()) + ':' + p2(d.getMinutes());
    dialog({ title: 'Set reminder', inputs: [{ type: 'datetime-local', value: val }], buttons: [{ label: 'Cancel', cls: 'np-acc' }].concat(n.reminder ? [{ label: 'Remove', cls: 'np-bad', fn: () => { n.reminder = 0; commit(); save(); updateMeta(); toast('Reminder removed'); } }] : []).concat([{ label: 'Save', cls: 'np-acc', fn: v => { const t = new Date(v[0]).getTime(); if (!t || t < Date.now() + 30000) return toast('Pick a time in the future'); if (st.isNew && C.isBlank(n)) return toast('Write something first'); n.reminder = t; commit(); save(); updateMeta(); scheduleNative(n); toast('Reminder set for ' + C.metaStamp(t)); } }]) });
  }
  function nativeId(n) { let h = 0; for (const ch of n.id) h = (h * 31 + ch.charCodeAt(0)) | 0; return Math.abs(h) % 2000000000 + 1; }
  async function scheduleNative(n) {
    try { const LN = window.Capacitor?.Plugins?.LocalNotifications; if (!LN) return; const perm = await LN.requestPermissions?.(); if (perm && perm.display === 'denied') return;
      await LN.schedule({ notifications: [{ id: nativeId(n), title: 'Notes Pro', body: C.noteTitle(n), schedule: { at: new Date(n.reminder), allowWhileIdle: true } }] }); } catch (_) {}
  }
  function checkReminders() {
    const now = Date.now(); let fired = false;
    S.notes.forEach(n => { if (n.reminder && n.reminder <= now) { n.reminder = 0; fired = true; try { window.ShytphoneNotifications?.notify?.({ app: 'Notes', title: 'Reminder', body: C.noteTitle(n) }); } catch (_) {} if (!view.classList.contains('hidden')) toast('Reminder: ' + C.noteTitle(n)); } });
    if (fired) { save(); refreshList(); }
  }
  setInterval(checkReminders, 30000);

  /* lock */
  const subtle = () => window.crypto?.subtle;
  function askPin(title, ok, bad) {
    dialog({ title, inputs: [{ pin: true, type: 'password', ph: '••••' }], buttons: [{ label: 'Cancel', cls: 'np-acc' }, { label: 'OK', cls: 'np-acc', fn: async v => {
      const p = S.settings.pin; if (!p || !subtle()) return toast('Lock is not set up'); const h = await C.hashPin(v[0] || '', p.salt, p.iter, subtle());
      if (h === p.hash) ok(); else { toast('Wrong PIN'); bad?.(); } } }] });
  }
  function setupPin(done) {
    if (!subtle()) return toast('Locking needs a secure context');
    dialog({ title: 'Choose a PIN', text: '4 to 8 digits. It protects locked notes on this phone.', inputs: [{ pin: true, type: 'password', ph: 'PIN' }, { pin: true, type: 'password', ph: 'Repeat PIN' }], buttons: [{ label: 'Cancel', cls: 'np-acc' }, { label: 'Save', cls: 'np-acc', fn: async v => {
      if (!C.validPin(v[0])) return toast('Use 4 to 8 digits'); if (v[0] !== v[1]) return toast('The PINs do not match');
      const salt = C.bytesToHex(crypto.getRandomValues(new Uint8Array(16))); const iter = 100000; S.settings.pin = { salt, iter, hash: await C.hashPin(v[0], salt, iter, subtle()) }; save(); done(); } }] });
  }
  function toggleLock(n) {
    if (n.locked) return askPin('Enter PIN to remove the lock', () => { n.locked = false; commit(); save(); toast('Lock removed'); });
    if (st.isNew && C.isBlank(n)) return toast('Write something first');
    const lock = () => { n.locked = true; commit(); save(); toast('Note locked'); closeEditor(); };
    if (!S.settings.pin) setupPin(lock); else lock();
  }

  /* ═════════════ settings / trash ═════════════ */
  const setEl = $('#npSettings');
  function renderSettings() {
    setEl.innerHTML = '<div class="np-bar"><button class="np-ib" data-b aria-label="Back">' + ic('back') + '</button><b style="font-size:19px;margin-left:6px">Settings</b></div><div class="np-sbody">' +
      '<div class="np-sgrp"><button class="np-srow" data-s="secretLock"><div><span>Omnitrix lock for Secret Notes</span><small>Turning off keeps your Omnitrix code.</small></div><i class="np-sw' + (S.settings.secretLock ? ' np-on' : '') + '"></i></button><button class="np-srow" data-s="omnitrix"><span>Set or reset Omnitrix code</span><span class="np-sv">' + ic('chev') + '</span></button></div>' +
      '<div class="np-sgrp"><button class="np-srow" data-s="sync"><span>Cloud sync for Notes</span><span class="np-sv">' + (S.settings.sync ? 'On' : 'Off') + ic('chev') + '</span></button><button class="np-srow" data-s="notif"><span>Manage notifications</span><span class="np-sv">' + ic('chev') + '</span></button></div>' +
      '<div class="np-sgrp"><button class="np-srow" data-s="slash"><div><span>Slash commands</span><small>Tap or enter “/” to change the paragraph format, insert images or tables, or use other quick features.</small></div><i class="np-sw' + (S.settings.slash ? ' np-on' : '') + '"></i></button></div>' +
      '<div class="np-sgrp"><button class="np-srow" data-s="import"><div><span>Import from Notes</span><small>Copies your notes from the classic Notes app into Notes Pro. The originals are not changed.</small></div></button><button class="np-srow" data-s="trash"><span>Recently deleted</span><span class="np-sv">' + S.trash.length + ic('chev') + '</span></button>' + (S.settings.pin ? '<button class="np-srow" data-s="pin"><span>Change or remove PIN</span><span class="np-sv">' + ic('chev') + '</span></button>' : '') + '</div>' +
      '<div class="np-sgrp"><div class="np-srow"><div><span>Version number</span><small>1.0.0_notespro</small></div></div><button class="np-srow" data-s="about"><span>About Notes</span><span class="np-sv">' + ic('chev') + '</span></button><button class="np-srow" data-s="privacy"><span>Privacy</span><span class="np-sv">' + ic('chev') + '</span></button></div></div>';
  }
  function openSettings() { renderSettings(); go('settings', { under: st.screen === 'editor' ? 'editor' : 'list' }); }
  setEl.addEventListener('click', e => {
    if (e.target.closest('[data-b]')) { go('list'); renderList(); return; }
    const b = e.target.closest('[data-s]'); if (!b) return; const k = b.dataset.s;
    if (k === 'slash') { S.settings.slash = !S.settings.slash; save(); renderSettings(); }
    if (k === 'secretLock') {
      if (S.settings.secretLock) (async () => {
        try {
          if (!window.ShytphoneOmnitrix?.unlock) throw new Error('Omnitrix is unavailable.');
          await window.ShytphoneOmnitrix.unlock();
          S.settings.secretLock = false; save(true); renderSettings();
        } catch (err) { toast(err.message || 'Could not disable lock'); }
      })();
      else (async () => {
        try {
          const status = await window.ShytphoneOmnitrix?.status?.();
          if (!status?.configured) { toast('Set your Omnitrix code first, then enable the lock.'); window.ShytphoneAccessManager?.open?.(); return; }
          await window.ShytphoneOmnitrix.unlock();
          S.settings.secretLock = true; save(true); renderSettings();
        } catch (err) { toast(err.message || 'Could not enable lock'); }
      })();
    }
    if (k === 'omnitrix') window.ShytphoneAccessManager?.open?.();
    if (k === 'sync') syncSheet();
    if (k === 'notif') manageNotifications();
    if (k === 'trash') openTrash();
    if (k === 'import') importLegacy();
    if (k === 'pin') pinOptions();
    if (k === 'about') textSheet('About Notes', '<h3>Notes Pro</h3>A fast, offline notebook for your phone: paragraph styles, lists, to-dos, tables, doodles, voice notes, skins, reminders and locked notes.<h3>Where your notes live</h3>Everything stays on this device and is part of your Sheesh Backup.');
    if (k === 'privacy') textSheet('Privacy', '<h3>On-device only</h3>Notes, images, doodles and voice notes are stored on this phone. Nothing is uploaded by Notes Pro.<h3>Locked notes</h3>Locked notes hide their text in the list and need your PIN. The PIN is stored only as a salted hash.<h3>Permissions</h3>The microphone is used only while you record a voice note; the camera only when you choose Camera or Scan documents.');
  });
  function textSheet(title, html) { openSheet('<div class="np-sh-head"><h3>' + esc(title) + '</h3><button class="np-sh-x" data-x aria-label="Close">' + ic('close') + '</button></div><div class="np-text" style="padding:0 4px 8px;overflow:visible">' + html + '</div>', { onclick: e => { if (e.target.closest('[data-x]')) closeSheet(); } }); }
  function syncSheet() {
    openSheet('<div class="np-sh-head"><h3>Cloud sync for Notes</h3><button class="np-sh-x" data-x aria-label="Close">' + ic('close') + '</button></div><div class="np-text" style="padding:0 4px 8px;overflow:visible">Notes Pro is offline-first. Turning this on marks your notes as protected by Sheesh Backup, so they are included in every full backup and in Google Drive backups when that is enabled.</div><button class="np-srow" data-t style="background:#2b2b2e;border-radius:14px;margin-top:6px"><span>Auto sync</span><i class="np-sw' + (S.settings.sync ? ' np-on' : '') + '" style="margin-left:auto"></i></button>', { name: 'sync', onclick: e => {
      if (e.target.closest('[data-x]')) return closeSheet(); if (e.target.closest('[data-t]')) { S.settings.sync = !S.settings.sync; save(); e.target.closest('[data-t]').querySelector('.np-sw').classList.toggle('np-on', S.settings.sync); if (st.screen === 'settings') renderSettings(); refreshList(); toast(S.settings.sync ? 'Auto sync is on' : 'Auto sync is off'); }
    } });
  }
  async function manageNotifications() {
    try { const LN = window.Capacitor?.Plugins?.LocalNotifications; if (LN?.requestPermissions) { const r = await LN.requestPermissions(); return toast(r.display === 'granted' ? 'Notifications are allowed' : 'Notifications are blocked in system settings'); } } catch (_) {}
    if ('Notification' in window) { const r = await Notification.requestPermission(); return toast(r === 'granted' ? 'Notifications are allowed' : 'Notifications are blocked'); }
    toast('Notifications are managed in system settings');
  }
  function pinOptions() {
    openSheet('<div class="np-sh-head"><h3>PIN</h3><button class="np-sh-x" data-x aria-label="Close">' + ic('close') + '</button></div><button class="np-srow" data-p="change" style="background:#2b2b2e;border-radius:14px;margin-bottom:8px">Change PIN</button><button class="np-srow" data-p="remove" style="background:#2b2b2e;border-radius:14px;color:var(--np-red)">Remove PIN and unlock all notes</button>', { onclick: e => {
      if (e.target.closest('[data-x]')) return closeSheet(); const b = e.target.closest('[data-p]'); if (!b) return; closeSheet();
      setTimeout(() => askPin('Enter your current PIN', () => { if (b.dataset.p === 'change') setupPin(() => toast('PIN changed')); else { S.settings.pin = null; S.notes.forEach(n => n.locked = false); save(); renderSettings(); toast('PIN removed. All notes are unlocked.'); } }), 250);
    } });
  }
  // Convert classic editor DOM into native blocks; never insert the legacy HTML
  // itself into the page. The core sanitizer re-emits safe inline markup.
  function legacyRichNote(old) {
    const note = C.fromLegacy(old); if (!note) return null;
    const template = doc0.createElement('template'); template.innerHTML = String(old.content || '');
    const blocks = [note.blocks[0]], allocated = []; let buffer = '', type = 'p', done = false;
    const flush = () => { if (buffer) { blocks.push(C.makeBlock(type, { html: buffer, done })); buffer = ''; } };
    const inline = [];
    const add = html => { buffer += inline.map(x => x.open).join('') + html + inline.slice().reverse().map(x => x.close).join(''); };
    function visit(node, listType) {
      if (node.nodeType === 3) { add(C.esc(node.nodeValue)); return; }
      if (node.nodeType !== 1) return;
      const tag = node.tagName;
      if (['SCRIPT','STYLE','IFRAME','OBJECT','SVG','MATH'].includes(tag)) return;
      if (tag === 'IMG') {
        flush(); const src = node.getAttribute('src') || '';
        if (!/^data:image\/(?:png|jpeg|gif|webp);base64,[a-z0-9+/=]+$/i.test(src)) throw new Error('Unsupported legacy image');
        const mid = mediaPut({ src }); if (!mid) throw new Error('Storage is full');
        allocated.push(mid); blocks.push(C.makeBlock('img', { mid })); return;
      }
      if (tag === 'BR') { add('<br>'); return; }
      if (node.classList.contains('note-check-box')) return;
      const isCheck = node.classList.contains('note-check');
      const isBlock = isCheck || ['DIV','P','LI','BLOCKQUOTE','H1','H2','H3'].includes(tag);
      const previousType = type, previousDone = done;
      if (isBlock) {
        flush(); type = isCheck ? 'todo' : tag === 'LI' ? (listType || 'ul') : /^H[1-3]$/.test(tag) ? tag.toLowerCase() : 'p';
        done = isCheck && (node.classList.contains('done') || !!node.querySelector('.note-check-box.done'));
      }
      const inlineTag = { B:'b', STRONG:'b', I:'i', EM:'i', U:'u', S:'s', STRIKE:'s', A:'a', SPAN:'span', FONT:'font' }[tag] || (isBlock && node.hasAttribute('style') ? 'span' : null);
      if (inlineTag) {
        const tmp = doc0.createElement(inlineTag);
        for (const key of ['href','style','color']) if (node.hasAttribute(key)) tmp.setAttribute(key, node.getAttribute(key));
        const opening = tmp.outerHTML.slice(0, tmp.outerHTML.indexOf('>') + 1);
        inline.push({ open: opening, close: '</' + inlineTag + '>' });
      }
      for (const child of node.childNodes) visit(child, tag === 'UL' ? 'ul' : tag === 'OL' ? 'ol' : listType);
      if (inlineTag) inline.pop();
      if (isBlock) { flush(); type = previousType; done = previousDone; }
    }
    try { for (const child of template.content.childNodes) visit(child, null); flush(); }
    catch (error) { allocated.forEach(mid => { media.delete(mid); try { localStorage.removeItem(MKEY + mid); } catch (_) {} }); throw error; }
    note.blocks = blocks; return note;
  }
  function importLegacy(source, silent) {
    let old = Array.isArray(source) ? source : null; for (const k of (old ? [] : ['shytphone-notes-unsynced-v1', 'shytphone-notes-v1'])) { const v = readJSON(SCOPE + k); if (Array.isArray(v) && v.length) { old = v; break; } }
    if (!old) return silent ? undefined : toast('No notes found in the classic Notes app');
    const have = new Set(S.settings.imported), richDone = new Set(S.settings.richLegacyDone);
    let added = 0, addedSecret = false, failed = false, changed = false;
    old.forEach(o => {
      if (!o || !o.id) return;
      const id = 'legacy-' + String(o.id), existing = S.notes.find(n => n.id === id);
      const rich = /<(?:img|b|strong|i|em|u|s|strike|a|ul|ol|li|blockquote|font)\b|class\s*=\s*["'][^"']*note-check|style\s*=/i.test(String(o.content || ''));
      if (richDone.has(id) || ((have.has(id) || existing) && (!(rich || o.archived) || !existing))) return;
      try {
        const recoveryId = 'legacy-recovered-' + String(o.id);
        if ((have.has(id) || existing) && S.notes.concat(S.trash).some(x => x.id === recoveryId)) { richDone.add(id); changed = true; return; }
        const n = legacyRichNote(o); if (!n) return;
        if (have.has(id) || existing) {
          // Earlier imports may have been edited. Preserve them and put the
          // original rich content in a separately labelled recovery copy.
          n.id = recoveryId;
          n.blocks[0].html = C.sanitizeInline(n.blocks[0].html + ' (recovered original)');
        }
        if (o.archived) {
          const archive = 'legacy-archive';
          if (!S.notebooks.some(nb => nb.id === archive)) S.notebooks.push({ id: archive, name: 'Imported archive' });
          n.notebook = archive;
        }
        S.notes.push(n); have.add(id); richDone.add(id); changed = true; added++; if (n.secret) addedSecret = true;
      } catch (_) { failed = true; }
    });
    if (addedSecret) { S.settings.secretLock = true; S.settings.legacySecretGuard = true; leaveSecret(); }
    S.settings.imported = Array.from(have); S.settings.richLegacyDone = Array.from(richDone);
    if (changed) save(true);
    if (failed) toast('Some notes could not be imported. Originals are unchanged; free storage and try again.');
    else if (!silent) toast(added ? 'Imported ' + plural(added, 'note') : 'Everything was already imported');
    renderList();
  }
  const trEl = $('#npTrash');
  function renderTrash() {
    const old = Date.now() - 30 * 86400000; S.trash = S.trash.filter(n => (n.deleted || 0) > old);
    const visibleTrash = S.trash.filter(n => !!n.secret === st.secret);
    trEl.innerHTML = '<div class="np-bar"><button class="np-ib" data-b aria-label="Back">' + ic('back') + '</button><b style="font-size:19px;margin-left:6px">Recently deleted</b><span class="np-sp"></span>' + (visibleTrash.length ? '<button class="np-text-btn np-acc" data-e>Empty</button>' : '') + '</div><div class="np-sbody">' +
      (visibleTrash.length ? '<div class="np-card">' + visibleTrash.map(n => '<div class="np-row" data-id="' + n.id + '"><div class="np-rm"><b>' + esc(n.locked ? 'Locked note' : C.noteTitle(n)) + '</b><span class="np-rs"><em>Deleted ' + C.dmy(n.deleted) + '</em>' + (n.locked ? '' : esc(C.notePreview(n, 60))) + '</span></div><button class="np-ib" data-r aria-label="Restore">' + ic('restore') + '</button><button class="np-ib" data-d aria-label="Delete forever" style="color:var(--np-red)">' + ic('trash') + '</button></div>').join('') + '</div>' : '<div class="np-empty"><b>Nothing here</b>Deleted notes stay for 30 days.</div>') + '</div>';
  }
  function openTrash() { renderTrash(); go('trash', { under: 'list' }); }
  trEl.addEventListener('click', e => {
    if (e.target.closest('[data-b]')) { go(st.prevScreen === 'settings' ? 'settings' : 'list'); renderList(); return; }
    if (e.target.closest('[data-e]')) return dialog({ title: 'Delete everything in here?', text: 'This can’t be undone.', buttons: [{ label: 'Cancel', cls: 'np-acc' }, { label: 'Delete', cls: 'np-bad', fn: () => { S.trash = S.trash.filter(n => !!n.secret !== st.secret); save(); mediaGc(); renderTrash(); } }] });
    const row = e.target.closest('[data-id]'); if (!row) return; const n = S.trash.find(x => x.id === row.dataset.id); if (!n) return;
    if (e.target.closest('[data-r]')) { S.trash = S.trash.filter(x => x !== n); delete n.deleted; S.notes.push(n); save(); renderTrash(); toast('Note restored'); }
    if (e.target.closest('[data-d]')) dialog({ title: 'Delete this note forever?', buttons: [{ label: 'Cancel', cls: 'np-acc' }, { label: 'Delete', cls: 'np-bad', fn: () => { S.trash = S.trash.filter(x => x !== n); save(); mediaGc(); renderTrash(); } }] });
  });

  /* ═════════════ doodle bridge ═════════════ */
  function openDoodle(imgEl) {
    const D = window.NotesProDoodle; if (!D) return toast('Doodle is not available');
    saveRange(); const mid = imgEl?.dataset.mid; const rec0 = mid ? mediaGet(mid) : null;
    go('doodle', { under: 'editor' });
    D.open({ root: $('#npDoodle'), ic, ICON, hap, toast, popover, closePop, data: rec0 && rec0.doodle ? rec0.doodle : null,
      close: () => { go('editor', { under: 'list' }); },
      save: res => {
        go('editor', { under: 'list' });
        if (!res) return;
        const nm = mediaPut({ src: res.png, w: res.w, h: res.h, doodle: res.data }, mid || undefined); if (!nm) return;
        if (imgEl && doc.contains(imgEl)) { histPush(); imgEl.querySelector('img').src = res.png; imgEl.dataset.mid = nm; histPush(); changed(true); }
        else { restoreSavedFocus(); insertBlockAfter(curBlock() || blocksEls().slice(-1)[0], { t: 'img', mid: nm, w: res.w, h: res.h, doodle: true }); commit(); }
      } });
  }
  function restoreSavedFocus() { doc.focus({ preventScroll: true }); restoreSaved(); }

  /* ═════════════ lifecycle ═════════════ */
  function flush() { try { if (st.cur) commit(); save(true); } catch (_) {} }
  window.addEventListener('pagehide', () => { flush(); if (st.secret) leaveSecret(); }); doc0.addEventListener('visibilitychange', () => { if (doc0.hidden) { flush(); if (st.secret) leaveSecret(); } });

  function resetTransient() { closePop(); closeSlash(); hideSel(); closeDialog(); if (st.sheet) closeSheet(); if (drawerOpen) closeDrawer(); }
  function back() {
    if (view.classList.contains('hidden')) return false;
    if (dialogOpen()) { closeDialog(); return true; }
    if (pop) { closePop(); return true; }
    if (st.sheet) { closeSheet(); return true; }
    if (drawerOpen) { closeDrawer(); return true; }
    if (slashEl) { closeSlash(); return true; }
    if (st.screen === 'doodle') return window.NotesProDoodle?.back?.() ?? (go('editor', { under: 'list' }), true);
    if (st.screen === 'editor') { if (!$('#npFind').classList.contains('np-hide')) { closeFind(); return true; } if (st.fmtOpen) { closeFmt(true); return true; } if (selBar) { hideSel(); return true; } closeEditor(); return true; }
    if (st.screen === 'settings' || st.screen === 'trash') { go('list'); renderList(); return true; }
    if (st.selecting) { exitSelect(); return true; }
    if (st.searching) { closeSearch(); return true; }
    if (st.secret) { leaveSecret(); return true; }
    return false;
  }
  function open() {
    S = C.normalizeStore(readJSON(KEY)); guardExistingLegacySecrets(); resetTransient(); st.secret = false; st.filter = 'all'; st.notebook = 'all';
    if (st.screen !== 'list') { if (st.cur) { try { commit(); } catch (_) {} } st.cur = null; go('list'); }
    st.selecting = false; st.picked.clear(); updateSelUi(); if (st.searching) closeSearch(); renderList(); checkReminders(); mediaGc();
    const gone = Date.now() - 30 * 86400000; const before = S.trash.length; S.trash = S.trash.filter(n => (n.deleted || 0) > gone); if (S.trash.length !== before) { save(); mediaGc(); }
  }
  function close() { if (st.secret) leaveSecret(); flush(); stopRecording(true); stopAudio(); resetTransient(); if (st.screen === 'editor') { try { closeEditor(); } catch (_) {} } }

  window.ShytphoneNotesPro = {
    open, close, back, migrateLegacy: notes => importLegacy(notes, true), list: () => S.notes.filter(n => !n.secret).map(n => ({ id: n.id, title: C.noteTitle(n), updated: n.updated, pinned: n.pinned })),
    create: text => { const n = C.makeNote({ blocks: String(text || '').split('\n').map((l, i) => C.makeBlock(i ? 'p' : 'h1', { html: C.esc(l) })) }); S.notes.unshift(n); save(true); refreshList(); return n.id; },
    openNote: id => { if (view.classList.contains('hidden')) return false; return openNote(id) !== false; },
    _state: () => st, _store: () => S
  };
  renderList(); updateSelUi(); setTimeout(checkReminders, 1500);
})();
