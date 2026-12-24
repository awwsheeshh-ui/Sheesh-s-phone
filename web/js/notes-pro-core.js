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
