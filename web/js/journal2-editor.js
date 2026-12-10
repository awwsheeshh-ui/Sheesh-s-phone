// Journal 2 page editor: canvas, selection, tools, sheets and menus, plus day pages and the page-turn animation.
(() => {
'use strict';
const C = window.ShytphoneJournal2Core;
if (!C) return;
const {J, A, root, main, store, uid, todayKey, clone, icon, btn, esc, toast, sheet, menu, dialog, ask, sure, head, download, colorSheet, persist, pageSVG, objectMarkup, mini, safeColor} = C;
const tg = window.Telegram?.WebApp;
const E = {};
let clipboard = [];
const PEN_COLORS = ['#111111', '#932dfd', '#ff6fa3', '#55b4fb', '#cbcd1c', '#4dffe8'];
const FILL = ['none', '#ffd93b', '#932dfd', '#ff6fa3', '#55b4fb', '#cbcd1c', '#4dffe8', '#82b8aa'];
const STROKE = ['#111111', '#ffd93b', '#932dfd', '#ff6fa3', '#55b4fb', '#cbcd1c', '#4dffe8', '#82b8aa'];
const FONTS = [['Sans', ''], ['Serif', 'Georgia,serif'], ['Handwritten', 'cursive'], ['Typewriter', 'monospace'], ['Rounded', 'ui-rounded,sans-serif']];
const WIDTHS = [2, 4, 7, 11, 16];
const pen = {tool: 'fineliner', width: 1, color: '#111111'};
let shapeCfg = {shape: 'rect', fill: 'none', stroke: '#111111', sw: 5};
let textCfg = {size: 38, color: '#111111', b: true, i: false, u: false, s: false, hl: false, font: ''};

const pages = () => C.pagesOf(E.bookId);
const entry = () => J.entries.find(e => e.id === E.entryId) || (J.draft && J.draft.id === E.entryId ? J.draft : null);
const keepDraft = () => { if (J.draft && J.draft.id === E.entryId) { J.entries.push(J.draft); J.draft = null; } };
const dims = () => A.pageSize(E.data.style);
const selected = () => E.data.objects.filter(o => E.sel.includes(o.id));
const one = () => { const s = selected(); return s.length === 1 ? s[0] : null; };
const q = s => main.querySelector(s);

function openEditor(bookId, pageId) {
  commit();
  C.closeAll();
  const first = J.screen !== 'editor' || E.bookId !== bookId;
  Object.assign(E, {bookId, entryId: pageId, sel: [], bg: false, mode: null, newCard: false, undo: [], redo: [], dirty: false, zoom: 1, textBox: null, session: null, crop: null});
  if (first) E.view = false;
  const page = entry();
  if (!page) { C.show('home'); return; }
  E.data = clone(C.pageData(page));
  E.daily = !!page.day && C.isDaily(C.getBook(bookId)); E.day = page.day || '';
  J.screen = 'editor';
  tg?.disableVerticalSwipes?.();
  build();
}
// Opens one day of a journal. A day nobody has written on yet opens as the journal's default page.
function openDay(bookId, day) { openEditor(bookId, C.dayPage(bookId, day).id); }
function applyStyle(style) { if (J.screen === 'editor') change(() => E.data.style = clone(style)); }
function commit() {
  if (J.screen !== 'editor' || !E.data) return;
  finishText(); if (E.mode === 'draw') finishDraw(false);
  if (!E.dirty) return;
  const page = entry(); if (!page) return;
  keepDraft();
  if (page.kind !== 'page') {
    const bookId = C.bookOf(page);
    // Notebook Studio pages move to the current shape once they are edited.
    if (C.isStudio(page)) { C.realBook(bookId); delete page.design; delete page.objects; delete page.strokes; }
    page.kind = 'page'; page.bookId = bookId;
  }
  page.page = clone(E.data);
  page.content = E.data.objects.filter(o => o.type === 'text').map(o => o.text).join('\n').slice(0, 49000);
  // Files carried over from the previous Journal are dropped only once removed from the page.
  const uses = src => E.data.objects.some(o => o.src === src);
  if (!uses('@sketch')) delete page.sketch;
  if (!uses('@attachment')) delete page.attachment;
  page.updatedAt = Date.now();
  E.dirty = false;
  persist();
}
function change(fn) {
  E.undo.push(JSON.stringify(E.data)); if (E.undo.length > 40) E.undo.shift();
  E.redo = []; fn(); E.dirty = true; paint();
}
function history(from, to) {
  if (E.mode === 'draw') { const [a, b] = from === 'undo' ? [E.session.strokes, E.session.redo] : [E.session.redo, E.session.strokes]; if (a.length) b.push(a.pop()); paintDraw(); paintChrome(); return; }
  if (!E[from].length) return;
  E[to].push(JSON.stringify(E.data)); E.data = JSON.parse(E[from].pop()); E.sel = []; E.bg = false; E.dirty = true; paint();
}

// ---- layout -------------------------------------------------------------------
function build() {
  main.innerHTML = `<div class="jr-screen jr-editor"><header class="jr-top jr-edtop"></header><div class="jr-canvas"><div class="jr-stage"></div></div><div class="jr-pager"></div><div class="jr-context"></div><footer class="jr-tools"></footer><input type="file" accept="image/*" hidden data-file><input type="file" accept="image/*" capture="environment" hidden data-scan></div>`;
  bindStage();
  q('[data-file]').addEventListener('change', e => readImage(e.target, addImage));
  q('[data-scan]').addEventListener('change', e => readImage(e.target, scanned));
  paint();
  observeCanvas();
}
function paint() {
  if (J.screen !== 'editor' || !q('.jr-stage')) return;
  const stage = q('.jr-stage'), keep = q('.jr-textinput');
  E.sel = E.sel.filter(id => E.data.objects.some(o => o.id === id));
  if (E.newCard) {
    stage.innerHTML = `<button type="button" class="jr-newcard" data-a="samepage"><i>+</i>New Page</button>`;
  } else {
    const hidden = E.mode === 'draw' && E.session.editing;
    const data = hidden ? {...E.data, objects: E.data.objects.filter(o => o.id !== E.session.editing)} : keep ? {...E.data, objects: E.data.objects.filter(o => o.id !== E.textBox.id)} : E.data;
    stage.innerHTML = pageSVG(data, entry(), true) + '<svg class="jr-drawlayer"></svg><div class="jr-selection"></div>';
    if (keep) stage.appendChild(keep);
  }
  stage.classList.toggle('bgsel', !!E.bg);
  stage.classList.toggle('empty', !!E.newCard);
  fit(); paintChrome();
}
function fit() {
  const area = q('.jr-canvas'), stage = q('.jr-stage'); if (!area) return;
  const [w, h] = dims();
  // A keyboard resize (or a flex relayout while the page is still measuring)
  // can report a box this small for one frame. Scaling to it collapsed the
  // page to a sliver and the editor looked blank, so keep the last good fit
  // until the canvas has a real size again.
  const aw = (area.clientWidth || 0) - 20, ah = (area.clientHeight || 0) - 20;
  if (aw < 60 || ah < 60) return;
  E.scale = Math.max(.2, Math.min(aw / w, ah / h)) * (E.zoom || 1);
  stage.style.width = w * E.scale + 'px'; stage.style.height = h * E.scale + 'px';
  paintDraw(); paintSelection(); placeText();
}
let fitFrame = 0;
const refit = () => {
  if (J.screen !== 'editor' || !q('.jr-stage')) return;
  if (fitFrame) return;
  fitFrame = requestAnimationFrame(() => { fitFrame = 0; fit(); });
};
window.addEventListener('resize', refit);
window.addEventListener('shytphone-shell-resize', refit);

/* The canvas only exists after build() paints the editor, so the observer is
   attached there (and the old one disconnected when the canvas is replaced). */
let fitObserver = null, fitTarget = null;
function observeCanvas() {
  if (typeof ResizeObserver !== 'function') return;
  const area = q('.jr-canvas');
  if (fitObserver && fitTarget === area) return;
  if (fitObserver) { try { fitObserver.disconnect(); } catch (_) {} fitObserver = null; fitTarget = null; }
  if (!area) return;
  fitObserver = new ResizeObserver(() => refit());
  fitTarget = area;
  fitObserver.observe(area);
}

const tool = (a, ic, label, extra = '') => `<button type="button" class="jr-tool ${extra}" data-a="${a}">${icon(ic)}<span>${label}</span></button>`;
function toolbar() {
  const o = one();
  if (E.sel.length > 1 || E.mode === 'multiple' || E.mode === 'lassoed') return [[tool('delete', 'trash', 'Delete'), tool('dup', 'copy', 'Duplicate'), tool('copy', 'copy', 'Copy'), tool('group', 'group', 'Group'), tool('ungroup', 'ungroup', 'Ungroup'), tool('paste', 'paste', 'Paste')].join(''), 'close'];
  if (o || E.bg) return [[tool('delete', 'trash', 'Delete'), o && ['text', 'draw', 'shape'].includes(o.type) ? tool('edit', 'edit', 'Edit') : '', tool('dup', 'copy', 'Duplicate'), tool('copy', 'copy', 'Copy'), tool('paste', 'paste', 'Paste'), tool('crop', 'crop', 'Crop'), tool('schedule', 'clock', 'Schedule'), tool('hyperlink', 'link', 'Hyperlink'), tool('move', 'move', 'Move'), tool('opacity', 'opacity', 'Opacity'), o?.locked || E.bg ? tool('lock', 'unlock', 'Unlock') : tool('lock', 'lock', 'Lock'), tool('store', 'store', 'Store')].join(''), 'close'];
  return [[tool('gallery', 'gallery', 'Gallery'), tool('stickers', 'sticker', 'Stickers'), tool('templates', 'template', 'Templates'), tool('draw', 'draw', 'Draw'), tool('shape', 'shape', 'Shape'), tool('text', 'text', 'Text'), tool('images', 'image', 'Images'), tool('collection', 'collection', 'Collection'), tool('view', 'view', 'View Only'), tool('lasso', 'lasso', 'Lasso Tool', E.mode === 'lasso' ? 'on' : ''), tool('multiple', 'multiple', 'Multiple')].join(''), 'reorder'];
}
function textBar(o, editing) {
  const s = o || textCfg, b = (k, label, on) => `<button type="button" data-a="fmt" data-v="${k}" class="jr-fmt jr-fmt-${k} ${on ? 'on' : ''}" aria-label="${k}" aria-pressed="${!!on}">${label}</button>`;
  return `<div class="jr-textbar">${editing ? '' : '<button type="button" class="jr-editpill" data-a="edit">Edit</button>'}${b('font', 'Aa')}${b('size', Math.round(s.size / 2.4))}<button type="button" class="jr-fmt" data-a="fmt" data-v="color" aria-label="Text colour"><i class="jr-inkdot" style="background:${safeColor(s.color, '#111')}"></i></button>${b('b', 'B', s.b !== false)}${b('i', 'I', s.i)}${b('u', 'U', s.u)}${b('s', 'S', s.s)}${b('hl', 'T', s.hl)}</div>`;
}
function drawPanel() {
  const tools = [['fineliner', 'Fine pen'], ['pencil', 'Pencil'], ['fountain', 'Fountain pen'], ['marker', 'Marker'], ['eraser', 'Eraser']];
  return `<div class="jr-drawpanel"><div class="jr-drawhead"><label class="jr-penpick" aria-label="Pen colour">${icon('edit')}<input type="color" data-pencolor value="${pen.color}"></label><button type="button" class="jr-zoom" data-a="zoom">${E.zoom > 1 ? 'Zoom out' : 'Zoom in'}</button></div><div class="jr-drawrow"><div class="jr-pens">${tools.map(([k, n]) => `<button type="button" class="jr-pen ${k} ${pen.tool === k ? 'on' : ''}" data-a="pen" data-v="${k}" aria-label="${n}" style="--ink:${pen.color}"><i></i></button>`).join('')}</div><div class="jr-inks"><div>${WIDTHS.map((w, i) => `<button type="button" class="jr-width ${pen.width === i ? 'on' : ''}" data-a="width" data-v="${i}" aria-label="Width ${i + 1}"><i style="height:${1 + i}px"></i></button>`).join('')}</div><div>${PEN_COLORS.map(c => `<button type="button" class="jr-ink ${pen.color === c ? 'on' : ''}" style="background:${c}" data-a="ink" data-v="${c}" aria-label="${c}">${pen.color === c ? icon('down') : ''}</button>`).join('')}<button type="button" class="jr-ink jr-palette" data-a="inkmore" aria-label="More colours">🎨</button></div></div></div></div>`;
}
function paintChrome() {
  const top = q('.jr-edtop'); if (!top) return;
  const drawing = E.mode === 'draw';
  const canUndo = drawing ? E.session.strokes.length : E.undo.length, canRedo = drawing ? E.session.redo.length : E.redo.length;
  const undoredo = btn('undo', 'undo', 'Undo', canUndo ? '' : 'disabled') + btn('redo', 'redo', 'Redo', canRedo ? '' : 'disabled');
  if (E.mode === 'crop') top.innerHTML = '<div class="jr-center"><button type="button" class="jr-textbtn" data-a="cropcancel">Cancel</button><button type="button" class="jr-pill small" data-a="cropdone">Done</button></div>';
  else if (E.view) top.innerHTML = btn('back', 'back', 'Back') + '<span class="jr-grow">View only</span><button type="button" class="jr-pill small" data-a="view">Edit</button>';
  else if (drawing || E.mode === 'shape' || E.mode === 'text') top.innerHTML = btn('back', 'back', 'Back') + '<span class="jr-grow"></span>' + undoredo + '<button type="button" class="jr-pill small" data-a="completed">Completed</button>';
  else top.innerHTML = btn('back', 'back', 'Back') + '<span class="jr-grow"></span>' + undoredo + `<button type="button" class="jr-pill small jr-save" data-a="save" ${E.dirty ? '' : 'disabled'}>Save</button>` + btn('planner', 'grid', 'All pages') + btn('newpage', 'newpage', E.daily ? 'Page style for this day' : 'New page') + btn('pagemenu', 'dots', 'Page settings');
  const list = pages(), at = list.findIndex(p => p.id === E.entryId), total = list.length + (E.newCard ? 1 : 0);
  q('.jr-pager').innerHTML = E.mode && E.mode !== 'lasso' && E.mode !== 'multiple' ? '' : `<button type="button" data-a="prev" aria-label="${E.daily ? 'Previous day' : 'Previous page'}" ${E.daily && E.day <= (C.getBook(E.bookId)?.startDay || '') ? 'disabled' : ''}>${icon('left')}</button><span>${E.daily ? esc(C.dayLabel(E.day, 'date')) : `${E.newCard ? total : at + 1}/${total}`}</span><button type="button" data-a="next" aria-label="${E.daily ? 'Next day' : 'Next page'}">${icon('right')}</button>`;
  const context = q('.jr-context'), tools = q('.jr-tools'), o = one();
  tools.hidden = E.view || ['draw', 'text', 'crop', 'shape'].includes(E.mode) || E.newCard && false;
  if (drawing) context.innerHTML = drawPanel();
  else if (E.mode === 'text') context.innerHTML = textBar(null, true);
  else context.innerHTML = o?.type === 'text' && !E.mode ? textBar(o) : '';
  const [scrolling, fixed] = toolbar(), left = tools.querySelector('.jr-toolscroll')?.scrollLeft || 0, kind = fixed;
  tools.innerHTML = `<div class="jr-toolscroll">${scrolling}</div>${fixed === 'close' ? '<button type="button" class="jr-closesel" data-a="deselect" aria-label="Done">✕</button>' : tool('reorder', 'reorder', 'Reorder', 'jr-fixed')}`;
  if (tools.dataset.kind === kind) tools.querySelector('.jr-toolscroll').scrollLeft = left;
  tools.dataset.kind = kind;
}

// ---- selection ------------------------------------------------------------------
function unionBox(list) {
  const x = Math.min(...list.map(o => o.x)), y = Math.min(...list.map(o => o.y));
  return {x, y, w: Math.max(...list.map(o => o.x + o.w)) - x, h: Math.max(...list.map(o => o.y + o.h)) - y, rot: 0};
}
const place = (b, cls, inner = '') => `<div class="${cls}" style="left:${b.x * E.scale}px;top:${b.y * E.scale}px;width:${b.w * E.scale}px;height:${b.h * E.scale}px;transform:rotate(${b.rot || 0}deg)">${inner}</div>`;
const handle = k => `<i class="jr-h ${k}" data-h="${k}">${k === 'rot' ? icon('rotate') : ''}</i>`;
function paintSelection() {
  const host = q('.jr-selection'); if (!host) return;
  if (E.mode === 'crop') {
    const f = E.crop.f, t = E.crop.box;
    host.innerHTML = place(t, 'jr-cropframe', `<div class="jr-croprect" data-h="cropmove" style="left:${f[0] * 100}%;top:${f[1] * 100}%;width:${(f[2] - f[0]) * 100}%;height:${(f[3] - f[1]) * 100}%">${['cnw', 'cne', 'csw', 'cse'].map(k => `<i class="jr-c ${k}" data-h="${k}"></i>`).join('')}</div>`);
    return;
  }
  const list = selected();
  if (!list.length || E.view) { host.innerHTML = ''; return; }
  if (list.length === 1) {
    const o = list[0];
    // A little breathing room keeps the handles clear of small objects.
    const gap = 7 / E.scale;
    host.innerHTML = place({x: o.x - gap, y: o.y - gap, w: o.w + gap * 2, h: o.h + gap * 2, rot: o.rot}, 'jr-sel' + (Math.min(o.w, o.h) * E.scale < 60 ? ' small' : ''), o.locked ? '' : handle('nw') + handle('sw') + handle('se') + handle('rot') + (['shape', 'text'].includes(o.type) ? handle('e') + handle('w') : '') + (o.type === 'shape' ? handle('n') + handle('s') : ''));
  } else host.innerHTML = list.map(o => place(o, 'jr-sel thin')).join('') + place(unionBox(list), 'jr-sel', handle('nw') + handle('sw') + handle('se') + handle('rot'));
}
function choose(id) {
  const o = E.data.objects.find(x => x.id === id); if (!o) return [];
  return o.group ? E.data.objects.filter(x => x.group === o.group).map(x => x.id) : [id];
}
function deselect() { E.sel = []; E.bg = false; if (['multiple', 'lasso', 'lassoed'].includes(E.mode)) E.mode = null; paint(); }

const rotate = (x, y, deg) => { const r = deg * Math.PI / 180; return [x * Math.cos(r) - y * Math.sin(r), x * Math.sin(r) + y * Math.cos(r)]; };
function bindStage() {
  const area = q('.jr-canvas'), stage = q('.jr-stage');
  const point = e => { const r = stage.getBoundingClientRect(); return [(e.clientX - r.left) / E.scale, (e.clientY - r.top) / E.scale]; };
  const pointers = new Map(); let g = null;
  area.addEventListener('pointerdown', e => {
    if (E.newCard) { g = {kind: 'swipe', sx: e.clientX, sy: e.clientY}; return; }
    if (e.target.closest('.jr-textinput')) return;
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.size > 1) { if (g?.kind === 'stroke') { E.session.strokes.pop(); paintDraw(); } g = {kind: 'pan'}; return; }
    e.preventDefault();
    try { area.setPointerCapture(e.pointerId); } catch (_) {}
    const p = point(e), h = e.target.closest('[data-h]')?.dataset.h, oid = e.target.closest('[data-oid]')?.dataset.oid;
    const base = {sx: e.clientX, sy: e.clientY, p, moved: false, oid};
    if (E.mode === 'crop') g = {...base, kind: h ? 'crop' : 'none', h, f: E.crop.f.slice()};
    else if (E.view) g = {...base, kind: 'swipe'};
    else if (E.mode === 'draw') {
      if (pen.tool === 'eraser') { g = {...base, kind: 'erase'}; erase(p); }
      else { const base_ = WIDTHS[pen.width]; E.session.redo = []; E.session.strokes.push({t: pen.tool, c: pen.tool === 'pencil' && pen.color === '#111111' ? '#555555' : pen.color, s: pen.tool === 'marker' ? base_ * 2.4 : pen.tool === 'fountain' ? base_ * 1.5 : base_, p: [Math.round(p[0]), Math.round(p[1])]}); g = {...base, kind: 'stroke'}; paintDraw(); }
    } else if (E.mode === 'shape') g = {...base, kind: 'newshape'};
    else if (E.mode === 'text') g = {...base, kind: 'newtext'};
    else if (E.mode === 'lasso') g = {...base, kind: 'lasso', path: [p]};
    else if (h) {
      const list = selected(); if (!list.length) return;
      const box = list.length === 1 ? list[0] : unionBox(list);
      g = {...base, kind: 'transform', h, box: {...box}, start: clone(list), before: JSON.stringify(E.data)};
    } else if (oid) {
      if (E.mode !== 'multiple' && !E.sel.includes(oid)) { E.sel = choose(oid); E.bg = false; E.mode = null; paint(); }
      g = {...base, kind: 'move', start: clone(selected()), before: JSON.stringify(E.data)};
    } else g = {...base, kind: 'swipe'};
  });
  area.addEventListener('pointermove', e => {
    if (!g) return;
    if (g.kind === 'pan') { const prev = pointers.get(e.pointerId); if (prev) { area.scrollLeft -= (e.clientX - prev[0]) / pointers.size; area.scrollTop -= (e.clientY - prev[1]) / pointers.size; pointers.set(e.pointerId, [e.clientX, e.clientY]); } return; }
    if (g.kind === 'swipe') return;
    if (Math.hypot(e.clientX - g.sx, e.clientY - g.sy) > 4) g.moved = true;
    if (!g.moved && g.kind !== 'stroke' && g.kind !== 'erase') return;
    const p = point(e), dx = p[0] - g.p[0], dy = p[1] - g.p[1];
    if (g.kind === 'stroke') { const s = E.session.strokes[E.session.strokes.length - 1].p; if (Math.hypot(p[0] - s[s.length - 2], p[1] - s[s.length - 1]) > 3) { s.push(Math.round(p[0]), Math.round(p[1])); paintDraw(); } }
    else if (g.kind === 'erase') erase(p);
    else if (g.kind === 'lasso') { g.path.push(p); paintDraw(g.path); }
    else if (g.kind === 'newshape') { g.rect = {x: Math.min(p[0], g.p[0]), y: Math.min(p[1], g.p[1]), w: Math.max(30, Math.abs(dx)), h: Math.max(30, Math.abs(dy))}; paintDraw(null, shapeObject(g.rect)); }
    else if (g.kind === 'move') for (const s of g.start) { const o = E.data.objects.find(x => x.id === s.id); if (!o.locked) { o.x = Math.round(s.x + dx); o.y = Math.round(s.y + dy); redraw(o); } }
    else if (g.kind === 'transform') transform(g, p);
    else if (g.kind === 'crop') cropDrag(g, p);
  });
  const finish = e => {
    pointers.delete(e.pointerId);
    if (!g) return;
    const done = g; g = null;
    const cancelled = e.type === 'pointercancel';
    if (done.kind === 'swipe') {
      const dx = e.clientX - done.sx, dy = e.clientY - done.sy, vertical = C.getBook(E.bookId)?.scroll === 'v', d = vertical ? dy : dx;
      if (!cancelled && E.zoom === 1 && Math.abs(d) > 55 && Math.abs(d) > Math.abs(vertical ? dx : dy)) { turn(d < 0 ? 1 : -1); return; }
      if (cancelled || Math.hypot(dx, dy) > 6 || E.newCard) return;
      if (E.view) { const o = E.data.objects.find(x => x.id === done.oid); follow(o ? o.link : E.data.style.link); }
      else if (E.mode === 'multiple') return;
      else if (E.sel.length || E.bg) deselect();
      else { E.bg = true; paint(); }
    } else if (done.kind === 'move' || done.kind === 'transform') {
      if (done.moved) { E.undo.push(done.before); E.redo = []; E.dirty = true; paint(); }
      else if (E.mode === 'multiple' && done.oid) { const ids = choose(done.oid); E.sel = ids.every(i => E.sel.includes(i)) ? E.sel.filter(i => !ids.includes(i)) : [...new Set([...E.sel, ...ids])]; paint(); }
    } else if (done.kind === 'newshape') {
      const r = done.rect || {x: done.p[0] - 120, y: done.p[1] - 120, w: 240, h: 240};
      if (!cancelled) { E.mode = null; change(() => E.data.objects.push(shapeObject(r))); } else paintDraw();
    } else if (done.kind === 'newtext') { if (!cancelled) { if (E.textBox) finishText(); else if (done.oid && E.data.objects.find(o => o.id === done.oid)?.type === 'text') startText(E.data.objects.find(o => o.id === done.oid)); else startText(null, done.p); } }
    else if (done.kind === 'lasso') {
      const poly = done.path;
      E.sel = [...new Set(E.data.objects.filter(o => inside(o.x + o.w / 2, o.y + o.h / 2, poly)).flatMap(o => choose(o.id)))];
      E.mode = E.sel.length ? 'lassoed' : null; paint();
    } else if (done.kind === 'stroke' || done.kind === 'erase') paintChrome();
  };
  area.addEventListener('pointerup', finish);
  area.addEventListener('pointercancel', finish);
}
function inside(x, y, poly) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [a, b] = poly[i], [c, d] = poly[j]; if ((b > y) !== (d > y) && x < (c - a) * (y - b) / (d - b) + a) hit = !hit; }
  return hit;
}
function redraw(o) {
  const node = [...main.querySelectorAll('[data-oid]')].find(n => n.dataset.oid === o.id);
  if (node) node.outerHTML = objectMarkup(o, entry(), true);
  paintSelection();
}
function transform(g, p) {
  const b = g.box, cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  for (const s of g.start) {
    const o = E.data.objects.find(x => x.id === s.id); if (o.locked) continue;
    const ocx = s.x + s.w / 2, ocy = s.y + s.h / 2;
    if (g.h === 'rot') {
      const turnBy = (Math.atan2(p[1] - cy, p[0] - cx) - Math.atan2(g.p[1] - cy, g.p[0] - cx)) * 180 / Math.PI;
      let angle = (s.rot || 0) + turnBy; if (Math.abs(angle - Math.round(angle / 90) * 90) < 4) angle = Math.round(angle / 90) * 90;
      const [rx, ry] = rotate(ocx - cx, ocy - cy, turnBy);
      Object.assign(o, {rot: Math.round(angle), x: cx + rx - s.w / 2, y: cy + ry - s.h / 2});
    } else if (g.h.length === 2) {
      const k = Math.max(.1, Math.hypot(p[0] - cx, p[1] - cy) / Math.max(1, Math.hypot(g.p[0] - cx, g.p[1] - cy)));
      Object.assign(o, {w: s.w * k, h: s.h * k, x: cx + (ocx - cx) * k - s.w * k / 2, y: cy + (ocy - cy) * k - s.h * k / 2});
    } else {
      const [lx, ly] = rotate(p[0] - g.p[0], p[1] - g.p[1], -(s.rot || 0)), horizontal = g.h === 'e' || g.h === 'w', sign = g.h === 'w' || g.h === 'n' ? -1 : 1;
      const w = horizontal ? Math.max(30, s.w + lx * sign) : s.w, h = horizontal ? s.h : Math.max(30, s.h + ly * sign);
      const [mx, my] = rotate(horizontal ? (w - s.w) / 2 * sign : 0, horizontal ? 0 : (h - s.h) / 2 * sign, s.rot || 0);
      if (o.type === 'text') { const k = s.w / s.nw, box = C.textBox(o.text, o.size, w / k, o); Object.assign(o, box, {w, h: box.nh * k, x: ocx + mx - w / 2, y: s.y, vb: null, auto: false}); }
      else Object.assign(o, {w, h, nw: w, nh: h, vb: null, x: ocx + mx - w / 2, y: ocy + my - h / 2});
    }
    redraw(o);
  }
}

// ---- drawing ----------------------------------------------------------------------
function paintDraw(path, ghost) {
  const svg = q('.jr-drawlayer'); if (!svg) return;
  const [w, h] = dims(); svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  svg.innerHTML = (E.mode === 'draw' ? objectMarkup({id: 's', type: 'draw', x: 0, y: 0, w, h, strokes: E.session.strokes}) : '') + (ghost ? objectMarkup(ghost) : '') + (path ? `<polyline points="${path.map(p => p.join(',')).join(' ')}" fill="rgba(46,139,240,.08)" stroke="#2e8bf0" stroke-width="3" stroke-dasharray="10 8"/>` : '');
}
function startDraw(existing) {
  root.querySelector('.jr-toast')?.remove();
  E.sel = []; E.bg = false; E.mode = 'draw';
  const strokes = [];
  if (existing) {
    const vb = existing.vb || [0, 0, existing.nw, existing.nh], kx = existing.w / vb[2], ky = existing.h / vb[3];
    for (const s of existing.strokes) {
      const p = [];
      for (let i = 0; i < s.p.length; i += 2) { const [x, y] = rotate((s.p[i] - vb[0]) * kx - existing.w / 2, (s.p[i + 1] - vb[1]) * ky - existing.h / 2, existing.rot || 0); p.push(Math.round(x + existing.x + existing.w / 2), Math.round(y + existing.y + existing.h / 2)); }
      strokes.push({...s, s: s.s * (kx + ky) / 2, p});
    }
  }
  E.session = {strokes, redo: [], editing: existing?.id || null, before: JSON.stringify(strokes)};
  paint();
}
function erase([x, y]) {
  const before = E.session.strokes.length;
  E.session.strokes = E.session.strokes.filter(s => { for (let i = 0; i < s.p.length; i += 2) { const ax = s.p[i], ay = s.p[i + 1], bx = s.p[i + 2] ?? ax, by = s.p[i + 3] ?? ay, l = (bx - ax) ** 2 + (by - ay) ** 2, t = l ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / l)) : 0; if (Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)) < 20 + s.s / 2) return false; } return true; });
  if (E.session.strokes.length !== before) paintDraw();
}
function finishDraw(repaint = true) {
  const s = E.session; E.mode = null; E.session = null; E.zoom = 1;
  if (!s || (s.editing && JSON.stringify(s.strokes) === s.before)) { if (repaint) paint(); return; }
  if (!s.strokes.length && !s.editing) { if (repaint) paint(); return; }
  change(() => {
    let at = E.data.objects.findIndex(o => o.id === s.editing);
    const old = at >= 0 ? E.data.objects.splice(at, 1)[0] : null;
    if (!s.strokes.length) return;
    const pad = Math.max(...s.strokes.map(x => x.s)) / 2 + 4, xs = s.strokes.flatMap(x => x.p.filter((_, i) => !(i % 2))), ys = s.strokes.flatMap(x => x.p.filter((_, i) => i % 2));
    const x = Math.min(...xs) - pad, y = Math.min(...ys) - pad, w = Math.max(...xs) - x + pad, h = Math.max(...ys) - y + pad;
    const o = {...(old || {id: uid()}), type: 'draw', x, y, w, h, nw: w, nh: h, rot: 0, vb: null, strokes: s.strokes.map(k => ({...k, p: k.p.map((v, i) => Math.round(v - (i % 2 ? y : x)))}))};
    E.data.objects.splice(old ? at : E.data.objects.length, 0, o);
  });
}

// ---- text -------------------------------------------------------------------------
function startText(o, p) {
  const [w] = dims();
  E.textBox = o ? {...o} : {id: uid(), type: 'text', text: '', ...textCfg, x: Math.min(p[0], w - 200), y: p[1] - textCfg.size, w: Math.max(200, Math.min(600, w - p[0] - 20)), isNew: true};
  if (!o) E.textBox.nw = E.textBox.w;
  // Boxes that sized themselves get room to grow again while being edited.
  else if (o.auto) { const k = o.w / o.nw, t = E.textBox; t.nw = Math.max(o.nw, Math.min(600, (w - o.x - 20) / k)); t.w = t.nw * k; }
  E.mode = 'text'; E.sel = []; E.bg = false;
  const input = document.createElement('textarea'); input.className = 'jr-textinput'; input.value = E.textBox.text; input.maxLength = 20000; input.setAttribute('aria-label', 'Page text');
  input.addEventListener('input', () => { E.textBox.text = input.value; placeText(); });
  q('.jr-stage').appendChild(input); paint(); input.focus();
  // With the keyboard up the canvas is short. Centre the box only when it
  // actually fits; otherwise scroll just far enough to show the caret line, so
  // typing never hides the text behind the keyboard.
  const revealCaret = () => {
    const area = q('.jr-canvas'); if (!area || !input.isConnected) return;
    const box = input.getBoundingClientRect(), view = area.getBoundingClientRect();
    if (!view.height) return;
    const style = getComputedStyle(input);
    const line = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.3 || 18;
    const fits = box.height <= view.height - 8;
    if (fits) {
      const top = box.top - view.top, bottom = box.bottom - view.top;
      if (top >= 4 && bottom <= view.height - 4) return;          // already visible
      const goal = Math.max(0, Math.min(bottom - view.height + 12, top - 12));
      area.scrollTop += goal;
      return;
    }
    // Taller than the visible area: put the caret line in the middle of it.
    const caretLineTop = box.top + Math.max(0, input.scrollTop);
    const offset = caretLineTop - view.top;
    area.scrollTop += offset - (view.height / 2 - line / 2);
  };
  setTimeout(revealCaret, 260);
  input.addEventListener('focus', revealCaret, { once: true });
  input.addEventListener('input', () => { clearTimeout(revealCaret.timer); revealCaret.timer = setTimeout(revealCaret, 120); });
}
function placeText() {
  const input = q('.jr-textinput'), t = E.textBox; if (!input || !t) return;
  const k = t.isNew ? 1 : t.w / t.nw, box = C.textBox(t.text, t.size, t.nw, t);
  Object.assign(input.style, {left: t.x * E.scale + 'px', top: t.y * E.scale + 'px', width: t.nw * k * E.scale + 'px', height: (box.h + t.size) * k * E.scale + 'px', fontSize: t.size * k * E.scale + 'px', color: safeColor(t.color, '#111'), fontFamily: t.font || 'system-ui,sans-serif', fontWeight: t.b === false ? 400 : 600, fontStyle: t.i ? 'italic' : 'normal', textDecoration: [t.u && 'underline', t.s && 'line-through'].filter(Boolean).join(' ') || 'none', background: t.hl ? '#fff27a99' : 'transparent'});
}
function finishText() {
  const t = E.textBox; if (!t) return;
  E.textBox = null; E.mode = null; q('.jr-textinput')?.remove();
  const text = t.text.replace(/\s+$/, ''), old = E.data.objects.find(o => o.id === t.id);
  if (!text && !old) { paint(); return; }
  if (old && JSON.stringify({...t, text, w: old.w, nw: old.nw}) === JSON.stringify(old)) { paint(); return; }
  change(() => {
    if (!text) { E.data.objects = E.data.objects.filter(o => o.id !== t.id); return; }
    const k = t.isNew ? 1 : t.w / t.nw;
    let width = t.nw;
    // Self-sized boxes shrink to their words.
    const auto = !!(t.isNew || t.auto);
    if (auto) width = Math.min(t.nw, Math.max(60, ...C.wrap(text, t.size, t.nw, t).map(l => measureLine(l, t))));
    const box = C.textBox(text, t.size, width, t);
    const o = {...t, text, ...box, auto, w: width * k, h: box.nh * k, vb: null}; delete o.isNew;
    if (old) E.data.objects[E.data.objects.indexOf(old)] = o; else { E.data.objects.push(o); E.sel = [o.id]; }
  });
}
let ruler;
function measureLine(l, t) {
  if (ruler === undefined) { try { ruler = /jsdom/i.test(navigator.userAgent) ? null : document.createElement('canvas').getContext('2d'); } catch (_) { ruler = null; } }
  if (!ruler) return l.length * t.size * .6 + 14;
  ruler.font = `${t.i ? 'italic ' : ''}${t.b === false ? 400 : 600} ${t.size}px ${t.font || 'system-ui,sans-serif'}`;
  return ruler.measureText(l).width + 14;
}
function format(key) {
  const target = E.textBox || one();
  const apply = patch => {
    Object.assign(textCfg, patch);
    if (!target) return;
    const update = t => { const k = t.isNew ? 1 : t.w / t.nw; Object.assign(t, patch); const box = C.textBox(t.text, t.size, t.nw, t); if (!t.isNew) Object.assign(t, box, {h: box.nh * k, vb: null}); };
    if (E.textBox) { update(E.textBox); placeText(); paintChrome(); q('.jr-textinput')?.focus(); }
    else change(() => update(target));
  };
  const now = target || textCfg;
  if (key === 'color') colorSheet(c => apply({color: c}));
  else if (key === 'font') apply({font: FONTS[(FONTS.findIndex(f => f[1] === (now.font || '')) + 1) % FONTS.length][1]});
  else if (key === 'size') { const sizes = [12, 14, 16, 20, 24, 32, 40, 56].map(n => Math.round(n * 2.4)); apply({size: sizes[(sizes.findIndex(s => s >= now.size) + 1) % sizes.length]}); }
  else apply({[key]: key === 'b' ? now.b === false : !now[key]});
}

// ---- objects --------------------------------------------------------------------
function addObject(o) {
  const [w, h] = dims();
  const made = {id: uid(), rot: 0, ...o};
  made.x ??= (w - made.w) / 2; made.y ??= (h - made.h) / 2;
  change(() => { E.data.objects.push(made); E.sel = [made.id]; E.bg = false; E.mode = null; E.newCard = false; });
}
const shapeObject = r => ({id: uid(), type: 'shape', ...shapeCfg, ...r, nw: r.w, nh: r.h, rot: 0});
function remember(item) { const list = store.json('shytphone-journal2-recent-v1', []).filter(x => JSON.stringify(x) !== JSON.stringify(item)); store.set('shytphone-journal2-recent-v1', JSON.stringify([item, ...list].slice(0, 18))); }
function addSticker(o) { remember(o); C.closeAll(); const box = {emoji: [180, 180], badge: [280, 130], cal: [400, 400]}[o.type]; addObject({...o, w: box[0], h: box[1], nw: box[0], nh: box[1]}); }
function readImage(input, done) {
  const file = input.files?.[0]; input.value = '';
  if (!file || !/^image\//.test(file.type)) return;
  const url = URL.createObjectURL(file), img = new Image();
  img.onload = () => {
    let max = 900, quality = .74, out, w, h;
    do { const k = Math.min(1, max / Math.max(img.width, img.height)); w = Math.max(1, Math.round(img.width * k)); h = Math.max(1, Math.round(img.height * k)); const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(img, 0, 0, w, h); out = c.toDataURL('image/jpeg', quality); max *= .8; quality -= .05; } while (out.length > 160000 && max > 200);
    URL.revokeObjectURL(url); done(out, w, h);
  };
  img.onerror = () => { URL.revokeObjectURL(url); toast('That image could not be opened'); };
  img.src = url;
}
// An upload takes a moment, so make sure the same page is still open.
function savedImage(dataUrl, done) {
  const pageId = entry()?.id;
  C.storeImage(dataUrl, saved => { if (J.screen === 'editor' && entry()?.id === pageId) done(saved); else toast('The page changed, so the photo was not added'); });
}
function addImage(dataUrl, nw, nh) { const k = Math.min(600 / nw, 800 / nh); savedImage(dataUrl, saved => addObject({type: 'image', ...saved, w: nw * k, h: nh * k, nw: nw * k, nh: nh * k})); }
const scanned = (dataUrl, nw, nh) => savedImage(dataUrl, saved => scanPage(saved, nw, nh));
function scanPage(saved, nw, nh) { const [w, h] = dims(), k = Math.min(w / nw, h / nh); const page = C.addPage(E.bookId, {style: {...C.defaultStyle(), size: E.data.style.size}, objects: [{id: uid(), type: 'image', ...saved, x: (w - nw * k) / 2, y: (h - nh * k) / 2, w: nw * k, h: nh * k, nw: nw * k, nh: nh * k}]}, E.entryId); persist(); openEditor(E.bookId, page.id); }

function duplicate(list, offset = 40) {
  const groups = {};
  return list.map(o => ({...clone(o), id: uid(), x: o.x + offset, y: o.y + offset, group: o.group ? (groups[o.group] ??= uid()) : undefined}));
}
function follow(link) { if (!/^https?:\/\//i.test(link || '')) return; if (tg?.openLink) tg.openLink(link); else window.open(link, '_blank', 'noopener'); }
const target = () => one() || (E.bg ? E.data.style : null);
function startCrop() {
  const o = one(), [w, h] = dims();
  E.crop = o ? {id: o.id, box: {...o}, f: [0, 0, 1, 1]} : {box: {x: 0, y: 0, w, h}, f: E.data.style.crop ? [E.data.style.crop[0] / w, E.data.style.crop[1] / h, (E.data.style.crop[0] + E.data.style.crop[2]) / w, (E.data.style.crop[1] + E.data.style.crop[3]) / h] : [0, 0, 1, 1]};
  E.mode = 'crop'; paint();
}
function cropDrag(g, p) {
  const b = E.crop.box, [dx, dy] = rotate(p[0] - g.p[0], p[1] - g.p[1], -(b.rot || 0)), fx = dx / b.w, fy = dy / b.h, f = g.f.slice(), clamp = (v, a, z) => Math.max(a, Math.min(z, v));
  if (g.h === 'cropmove') { const mx = clamp(fx, -f[0], 1 - f[2]), my = clamp(fy, -f[1], 1 - f[3]); E.crop.f = [f[0] + mx, f[1] + my, f[2] + mx, f[3] + my]; }
  else { if (g.h.includes('w')) f[0] = clamp(f[0] + fx, 0, f[2] - .08); else f[2] = clamp(f[2] + fx, f[0] + .08, 1); if (g.h.includes('n')) f[1] = clamp(f[1] + fy, 0, f[3] - .08); else f[3] = clamp(f[3] + fy, f[1] + .08, 1); E.crop.f = f; }
  paintSelection();
}
function applyCrop() {
  const {id, box, f} = E.crop; E.mode = null; E.crop = null;
  if (!id) { const full = f.join() === '0,0,1,1'; change(() => { E.data.style.crop = full ? null : [f[0] * box.w, f[1] * box.h, (f[2] - f[0]) * box.w, (f[3] - f[1]) * box.h]; E.bg = false; }); return; }
  if (f.join() === '0,0,1,1') { paint(); return; }
  change(() => {
    const o = E.data.objects.find(x => x.id === id), vb = o.vb || [0, 0, o.nw || o.w, o.nh || o.h];
    const w = (f[2] - f[0]) * o.w, h = (f[3] - f[1]) * o.h, [mx, my] = rotate(((f[0] + f[2]) / 2 - .5) * o.w, ((f[1] + f[3]) / 2 - .5) * o.h, o.rot || 0), cx = o.x + o.w / 2 + mx, cy = o.y + o.h / 2 + my;
    Object.assign(o, {vb: [vb[0] + f[0] * vb[2], vb[1] + f[1] * vb[3], (f[2] - f[0]) * vb[2], (f[3] - f[1]) * vb[3]], x: cx - w / 2, y: cy - h / 2, w, h});
  });
}
function opacitySheet() {
  const t = target(); if (!t) return;
  const before = JSON.stringify(E.data), start = t.opacity ?? 1; let value = start;
  const set = v => { value = v; t.opacity = v; paint(); const s = o.panel.querySelector('input'); s.value = v * 100; };
  const o = C.overlay('jr-sheet jr-low', `<div class="jr-opdots">${[.2, .4, .6, .8, 1].map(v => `<button type="button" data-a="op" data-v="${v}" style="opacity:${v}" aria-label="${v * 100}%"></button>`).join('')}</div><label class="jr-slider">Opacity<input type="range" min="5" max="100" value="${start * 100}"></label>`, (a, v) => set(+v), () => { if (value !== start) { E.undo.push(before); E.redo = []; E.dirty = true; paintChrome(); } });
  o.panel.querySelector('input').addEventListener('input', e => set(e.target.value / 100));
}
function schedule() {
  const o = one(), holder = () => o ? E.data.objects.find(x => x.id === o.id) : E.data.style;
  const d = dialog('Schedule', `<input class="jr-input" type="datetime-local" value="${esc(holder().when || '')}"><p class="jr-note">Shown under Journal → Calendar. No notification is sent.</p>`, [['clear', 'Remove', 'ghost'], ['ok', 'Set']], a => { const v = a === 'ok' ? d.panel.querySelector('input').value : ''; d.close(); change(() => { holder().when = v || undefined; if (!o) E.data.when = v || undefined; }); if (v) toast('Scheduled'); });
}
function saveToCollection() {
  const o = one(), [w, h] = dims();
  const item = o ? clone(o) : {type: 'paper', style: clone(E.data.style), x: 0, y: 0, w: w / 2, h: h / 2, nw: w, nh: h};
  if (item.src === '@sketch') item.src = entry().sketch; if (item.src === '@attachment') item.src = entry().attachment?.dataUrl;
  delete item.group; delete item.locked;
  try { store.set('shytphone-journal2-collection-v1', JSON.stringify([item, ...store.json('shytphone-journal2-collection-v1', [])].slice(0, 40))); toast('Object is saved to Personal Collection'); } catch (_) { toast('Device storage is full'); }
}
function collectionSheet() {
  const list = () => store.json('shytphone-journal2-collection-v1', []);
  const html = () => head('Personal Collection') + `<div class="jr-scroll"><div class="jr-grid3">${list().map((o, i) => `<div class="jr-saved"><button type="button" data-a="use" data-v="${i}"><svg viewBox="0 0 ${o.w + 20} ${o.h + 20}">${objectMarkup({...o, x: 10, y: 10}, entry())}</svg></button><button type="button" class="jr-remove" data-a="remove" data-v="${i}" aria-label="Remove">✕</button></div>`).join('')}</div>${list().length ? '' : '<p class="jr-empty">Select an object on a page and tap Store to keep it here.</p>'}</div>`;
  sheet(html(), (a, v, s) => { if (a === 'use') { const item = list()[+v]; s.close(); addObject({...item, id: uid(), x: undefined, y: undefined}); } else if (a === 'remove') { const l = list(); l.splice(+v, 1); store.set('shytphone-journal2-collection-v1', JSON.stringify(l)); s.panel.innerHTML = html(); } });
}

// ---- sheets -----------------------------------------------------------------------
function gallerySheet() {
  sheet(head('Gallery', btn('search', 'search', 'Search') + btn('recent', 'history', 'Recently used')) + `<div class="jr-scroll">
    <button type="button" class="jr-gcard" data-a="market"><span class="jr-art market">🛍️ 🏷️ 🎀 📒</span><b>Marketplace</b></button>
    <button type="button" class="jr-gcard" data-a="tpl"><span class="jr-art tpls">${['diary3', 'routine1', 'notes-pink', 'shop2'].map(t => mini({template: t})).join('')}</span><b>Templates</b></button>
    <button type="button" class="jr-gcard" data-a="stk"><span class="jr-art stickers">🌷 🪴 🧁 ✉️ 🌈 ☕</span><b>Stickers</b></button></div>`,
  (a, v, s) => { if (a === 'tpl') { s.close(); templateSheet(); } else if (a === 'market' || a === 'stk') { s.close(); stickerSheet(); } else if (a === 'search') { s.close(); stickerSheet(true); } else if (a === 'recent') recentSheet(); });
}
function recentSheet() {
  const list = store.json('shytphone-journal2-recent-v1', []);
  sheet(head('Recently used') + `<div class="jr-scroll"><div class="jr-grid3">${list.map((o, i) => `<button type="button" class="jr-stk" data-a="r" data-v="${i}">${o.type === 'emoji' ? esc(o.ch) : o.type === 'badge' ? `<span class="jr-badgechip" style="background:${safeColor(o.color, '#ddd')}">${esc(o.label)}</span>` : `<svg viewBox="0 0 400 400">${A.calendarMarkup(o)}</svg>`}</button>`).join('')}</div>${list.length ? '' : '<p class="jr-empty">Stickers you add will appear here.</p>'}</div>`, (a, v) => addSticker(list[+v]));
}
function stickerSheet(search = false) {
  let category = 'all', pack = null, term = '';
  const itemsOf = c => c.badges ? c.badges.map((label, i) => ({type: 'badge', label, color: A.BADGE_COLORS[i]})) : (c.items || []).map(ch => ({type: 'emoji', ch}));
  const cell = (o, key) => `<button type="button" class="jr-stk" data-a="add" data-v="${key}">${o.type === 'emoji' ? o.ch : `<span class="jr-badgechip" style="background:${o.color}">${esc(o.label)}</span>`}</button>`;
  const packCards = () => A.CAL_PACKS.filter(p => !term || p.name.toLowerCase().includes(term)).map(p => `<button type="button" class="jr-cat" data-a="pack" data-v="${p.id}"><span style="background:${p.tint}">${[0, 1, 2, 3].map(m => `<svg viewBox="0 0 400 400">${A.calendarMarkup({year: p.year, month: m, color: p.color})}</svg>`).join('')}</span>${esc(p.name)}</button>`).join('');
  const body = () => {
    if (pack) return `<div class="jr-grid2">${A.MONTH_NAMES.map((n, m) => `<button type="button" class="jr-month" data-a="month" data-v="${m}" aria-label="${n}"><svg viewBox="0 0 400 400">${A.calendarMarkup({year: pack.year, month: m, color: pack.color})}</svg></button>`).join('')}</div>`;
    if (category === 'agenda') return `<div class="jr-grid2">${packCards()}</div>`;
    if (category !== 'all') { const c = A.STICKERS.find(x => x.id === category); return `<div class="jr-grid3">${itemsOf(c).map((o, i) => cell(o, c.id + ':' + i)).join('')}</div>`; }
    return `<div class="jr-grid2">${A.STICKERS.filter(c => !term || (c.name + ' ' + (c.badges || []).join(' ')).toLowerCase().includes(term)).map(c => `<button type="button" class="jr-cat" data-a="cat" data-v="${c.id}"><span style="background:${c.tint}">${c.packs ? '🗓️ 📅' : c.badges ? '💬 💜 ✨' : c.items.slice(0, 7).map(i => `<i>${i}</i>`).join('')}</span>${esc(c.name)}</button>`).join('')}</div>`;
  };
  const html = () => (pack ? head(pack.name, btn('x', 'close', 'Close'), btn('unpack', 'back', 'Back')) : head('Stickers', btn('find', 'search', 'Search')) + `${search ? `<input class="jr-search wide" type="search" placeholder="Search sticker packs" value="${esc(term)}">` : ''}<div class="jr-chips jr-hrow">${[['all', 'All'], ...A.STICKERS.map(c => [c.id, c.name])].map(([k, n]) => `<button type="button" data-a="cat" data-v="${k}" class="${category === k ? 'on' : ''}">${esc(n)}</button>`).join('')}</div>`) + `<div class="jr-scroll">${body()}</div>`;
  const s = sheet(html(), (a, v) => {
    if (a === 'cat') { category = v; draw(); }
    else if (a === 'find') { search = !search; term = ''; category = 'all'; draw(); }
    else if (a === 'pack') { pack = A.CAL_PACKS.find(p => p.id === v); draw(); }
    else if (a === 'unpack') { pack = null; category = 'agenda'; draw(); }
    else if (a === 'month') addSticker({type: 'cal', year: pack.year, month: +v, color: pack.color});
    else if (a === 'add') { const [id, i] = v.split(':'); addSticker(itemsOf(A.STICKERS.find(c => c.id === id))[+i]); }
  });
  const draw = () => { const x = s.panel.querySelector('.jr-chips')?.scrollLeft || 0; s.panel.innerHTML = html(); const chips = s.panel.querySelector('.jr-chips'); if (chips) chips.scrollLeft = x; };
  s.panel.addEventListener('input', e => { if (e.target.matches('.jr-search')) { term = e.target.value.toLowerCase(); category = 'all'; s.panel.querySelector('.jr-scroll').innerHTML = body(); } });
}
function templateSheet() {
  let tab = 'mobile', detail = null, size = E.data.style.size, orient = E.data.style.orient;
  const card = t => `<button type="button" class="jr-tplcard" data-a="apply" data-v="${t.id}" aria-label="${esc(t.name)}">${mini({template: t.id, size, orient})}</button>`;
  const groupCard = g => `<button type="button" class="jr-groupcard" data-a="group" data-v="${g}"><span>${C.templatesIn(g).slice(0, 3).map(t => mini({template: t.id})).join('')}</span>${A.GROUPS[g]}</button>`;
  const mobile = ['routine', 'checklist', 'note', 'diary', 'shopping'];
  const html = () => {
    if (detail) return head(A.GROUPS[detail], btn('x', 'close', 'Close'), btn('up', 'back', 'Back')) + `<div class="jr-scroll"><div class="jr-grid2">${C.templatesIn(detail).map(card).join('')}</div></div>`;
    return `<header class="jr-sheethead">${btn('gallery', 'back', 'Back')}<nav class="jr-seg compact">${[['mobile', 'Mobile Version'], ['all', 'Templates']].map(([k, n]) => `<button type="button" data-a="tab" data-v="${k}" class="${tab === k ? 'on' : ''}">${n}</button>`).join('')}</nav>${btn('x', 'close', 'Close')}</header>` + (tab === 'mobile'
      ? `<div class="jr-sizebar center"><label><b>Size</b><select data-tsize aria-label="Template size"><option value="916" ${size === '916' ? 'selected' : ''}>9:16</option><option value="a1" ${size === 'a1' ? 'selected' : ''}>A1</option></select></label><div class="jr-toggle"><button type="button" class="jr-opt ${orient === 'p' ? 'on' : ''}" data-a="orient" data-v="p" aria-label="Portrait"><i class="jr-shape-p"></i></button><button type="button" class="jr-opt ${orient === 'l' ? 'on' : ''}" data-a="orient" data-v="l" aria-label="Landscape"><i class="jr-shape-l"></i></button></div></div><div class="jr-scroll">${mobile.map(g => `<div class="jr-row-head"><h4>${A.GROUPS[g]}</h4><button type="button" class="jr-seeall" data-a="group" data-v="${g}">See all ${icon('right')}</button></div><div class="jr-hrow">${C.templatesIn(g).map(card).join('')}</div>`).join('')}</div>`
      : `<div class="jr-scroll"><h4>Mobile Version</h4><div class="jr-hrow">${mobile.map(groupCard).join('')}</div><h4>Daily organizer</h4><div class="jr-hrow">${['daily-h', 'daily-v'].map(groupCard).join('')}</div><h4>Weekly organizer</h4><div class="jr-hrow">${C.templatesIn('weekly-org').map(t => `<button type="button" class="jr-groupcard" data-a="apply" data-v="${t.id}"><span>${mini({template: t.id})}</span>${esc(t.name)}</button>`).join('')}</div></div>`);
  };
  const s = sheet(html(), (a, v) => {
    if (a === 'tab') tab = v; else if (a === 'group') detail = v; else if (a === 'up') detail = null; else if (a === 'orient') orient = v;
    else if (a === 'gallery') { s.close(); gallerySheet(); return; }
    else if (a === 'apply') { s.close(); change(() => { E.data.style = {...C.defaultStyle(), size, orient, template: v}; E.bg = false; E.sel = []; }); return; }
    s.panel.innerHTML = html();
  }, 'jr-tall2');
  s.panel.addEventListener('change', e => { if (e.target.matches('[data-tsize]')) { size = e.target.value; s.panel.innerHTML = html(); } });
}
function shapesSheet(existing) {
  const cfg = existing ? {shape: existing.shape, fill: existing.fill, stroke: existing.stroke, sw: existing.sw} : {...shapeCfg};
  const color = (key, c) => `<button type="button" class="jr-sdot ${key} ${cfg[key] === c ? 'on' : ''} ${c === 'none' ? 'none' : ''}" style="--c:${c === 'none' ? '#fff' : c}" data-a="${key}" data-v="${c}" aria-label="${key} ${c}"></button>`;
  const html = () => head('Shapes', '<button type="button" class="jr-pill small" data-a="done">Done</button>') + `<div class="jr-card jr-shapes">${A.SHAPES.map(k => `<button type="button" data-a="shape" data-v="${k}" class="${cfg.shape === k ? 'on' : ''}" aria-label="${k}"><svg viewBox="0 0 40 ${k === 'rect' || k === 'rounded' || k === 'ellipse' ? 28 : 40}">${A.shapeMarkup({shape: k, stroke: '#777', sw: 2}, 40, k === 'rect' || k === 'rounded' || k === 'ellipse' ? 28 : 40)}</svg></button>`).join('')}</div>
    <div class="jr-card"><h4>Fill Color</h4><div class="jr-sdots">${FILL.map(c => color('fill', c)).join('')}<button type="button" class="jr-sdot jr-palette" data-a="morefill" aria-label="More fill colours">🎨</button></div><h4>Stroke</h4><div class="jr-sdots">${STROKE.map(c => color('stroke', c)).join('')}<button type="button" class="jr-sdot jr-palette" data-a="morestroke" aria-label="More stroke colours">🎨</button></div><label class="jr-slider"><input type="range" min="1" max="30" value="${cfg.sw}" aria-label="Stroke width"><output>${cfg.sw}</output></label></div>`;
  const s = C.overlay('jr-sheet jr-topsheet', html(), (a, v) => {
    if (a === 'done') {
      shapeCfg = {...cfg}; s.close();
      if (existing) change(() => Object.assign(E.data.objects.find(o => o.id === existing.id), cfg));
      else { E.mode = 'shape'; E.sel = []; E.bg = false; paint(); toast('Drag on the page to draw the shape'); }
      return;
    }
    if (a === 'more' + 'fill' || a === 'morestroke') { const key = a.slice(4); colorSheet(c => { cfg[key] = c; s.panel.innerHTML = html(); }); return; }
    cfg[a] = v; s.panel.innerHTML = html();
  });
  s.panel.addEventListener('input', e => { if (e.target.type === 'range') { cfg.sw = +e.target.value; s.panel.querySelector('output').textContent = cfg.sw; } });
}
function reorderSheet() {
  const name = o => o.type === 'text' ? '“' + o.text.slice(0, 20) + '”' : ({emoji: 'Sticker ' + o.ch, badge: 'Sticker', cal: 'Calendar', shape: 'Shape', draw: 'Drawing', image: 'Photo', paper: 'Paper'})[o.type];
  const html = () => head('Reorder') + `<div class="jr-scroll">${E.data.objects.slice().reverse().map(o => `<div class="jr-layerrow"><svg viewBox="0 0 ${o.w} ${o.h}">${objectMarkup({...o, x: 0, y: 0, rot: 0}, entry())}</svg><span>${esc(name(o))}</span><button type="button" data-a="up" data-v="${esc(o.id)}" aria-label="Move up">↑</button><button type="button" data-a="down" data-v="${esc(o.id)}" aria-label="Move down">↓</button></div>`).join('') || '<p class="jr-empty">Nothing on this page yet.</p>'}</div>`;
  const s = sheet(html(), (a, v) => { shift(v, a === 'up' ? 1 : -1); s.panel.innerHTML = html(); });
}
function shift(id, by) {
  const list = E.data.objects, i = list.findIndex(o => o.id === id), j = Math.max(0, Math.min(list.length - 1, i + by));
  if (i < 0 || i === j) return;
  change(() => list.splice(j, 0, list.splice(i, 1)[0]));
}

// ---- pages ------------------------------------------------------------------------
// The page you leave folds over from the spine; going back folds the earlier page down again.
function flipTurn(by, go) {
  const stage = q('.jr-stage');
  const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  if (!stage || !stage.animate || calm || E.flipping) { go(); return; }
  const vertical = C.getBook(E.bookId)?.scroll === 'v';
  const before = stage.cloneNode(true);
  go();
  const area = q('.jr-canvas'), now = q('.jr-stage');
  if (!area || !now) return;
  const r = now.getBoundingClientRect(), h = area.getBoundingClientRect();
  const wrap = document.createElement('div'); wrap.className = 'jr-flip';
  wrap.style.cssText = `left:${r.left - h.left + area.scrollLeft}px;top:${r.top - h.top + area.scrollTop}px;width:${r.width}px;height:${r.height}px`;
  const leaf = el => { el.classList.add('jr-leaf'); el.style.cssText += ';position:absolute;inset:0;width:100%;height:100%;margin:0'; return el; };
  const moving = by > 0 ? leaf(before) : leaf(now.cloneNode(true));
  if (by < 0) wrap.appendChild(leaf(before));
  wrap.appendChild(moving); area.appendChild(wrap);
  moving.style.transformOrigin = vertical ? 'center top' : 'left center';
  const axis = vertical ? 'rotateX' : 'rotateY', open = `${axis}(-168deg)`, shut = `${axis}(0deg)`;
  const frames = by > 0 ? [{transform: shut, filter: 'brightness(1)'}, {transform: open, filter: 'brightness(.8)'}] : [{transform: open, filter: 'brightness(.8)'}, {transform: shut, filter: 'brightness(1)'}];
  E.flipping = true;
  const end = () => { if (!E.flipping) return; E.flipping = false; wrap.remove(); };
  const anim = moving.animate(frames, {duration: 480, easing: 'cubic-bezier(.45,.05,.25,1)', fill: 'forwards'});
  anim.onfinish = end; anim.oncancel = end; setTimeout(end, 900);
}
function turn(by) {
  if (E.mode === 'draw' || E.mode === 'text' || E.mode === 'crop' || E.flipping) return;
  if (E.daily) {
    const start = C.getBook(E.bookId)?.startDay || '';
    const target = C.addDays(E.day, by);
    if (by < 0 && target < start) { toast('This is where your journal begins'); return; }
    flipTurn(by, () => openDay(E.bookId, target));
    return;
  }
  const list = pages(), i = list.findIndex(p => p.id === E.entryId);
  if (E.newCard) { if (by < 0) { E.newCard = false; paint(); } return; }
  if (list[i + by]) flipTurn(by, () => openEditor(E.bookId, list[i + by].id));
  else if (by > 0 && !E.view) { commit(); E.newCard = true; E.sel = []; E.bg = false; paint(); }
}
function newSamePage() { const page = C.addPage(E.bookId, {style: clone(E.data.style), objects: []}, E.entryId); persist(); openEditor(E.bookId, page.id); }
function duplicatePage(id = E.entryId) {
  commit();
  const source = J.entries.find(e => e.id === id), data = clone(C.pageData(source));
  data.objects.forEach(o => { if (o.src === '@sketch') o.src = source.sketch; if (o.src === '@attachment') o.src = source.attachment.dataUrl; });
  const page = C.addPage(E.bookId, data, id); page.content = source.content || ''; persist(); openEditor(E.bookId, page.id);
}
function deletePages(ids) {
  const list = pages(), at = list.findIndex(p => p.id === E.entryId);
  J.entries = J.entries.filter(e => !ids.includes(e.id)); E.dirty = false; persist();
  if (E.daily) { J.draft = null; openDay(E.bookId, E.day); return; }
  const rest = pages();
  if (rest.length) openEditor(E.bookId, rest[Math.min(Math.max(0, at), rest.length - 1)].id); else C.show('home');
}
function createPage(apply) {
  commit();
  const bookId = E.bookId, pageId = E.entryId, cancel = () => openEditor(bookId, pageId);
  if (apply) C.openCreate({bookId, cancel, style: clone(E.data.style), label: E.daily ? 'Apply to this day' : undefined, apply: style => { openEditor(bookId, pageId); change(() => E.data.style = style); }});
  else C.openCreate({bookId, after: pageId, from: true, cancel});
}
function planner() {
  commit();
  let picking = false, big = false, expanded = ''; const picked = new Set();
  const html = () => head(C.getBook(E.bookId)?.title || 'Journal', btn('pick', 'check', 'Select pages') + btn('more', 'dots', 'Journal options')) + `<div class="jr-row-head"><h4>All Pages</h4><div class="jr-viewtoggle"><button type="button" data-a="grid" class="${big ? '' : 'on'}" aria-label="Grid view">${icon('grid')}</button><button type="button" data-a="big" class="${big ? 'on' : ''}" aria-label="Book view">${icon('book')}</button></div></div><div class="jr-scroll"><div class="${big ? 'jr-grid1' : 'jr-grid2'}">${pages().map((p, i) => `<div class="jr-pagecard ${picked.has(p.id) ? 'picked' : ''}"><button type="button" class="jr-pagethumb" data-a="go" data-v="${esc(p.id)}" aria-label="Page ${i + 1}">${pageSVG(C.pageData(p), p)}</button><button type="button" class="jr-more" data-a="expand" data-v="${esc(p.id)}" aria-label="Page options">${icon('down')}</button><small>${E.daily ? esc(C.dayLabel(p.day || p.date, 'date')) : i + 1}</small>${expanded === p.id ? `<div class="jr-pageops">${E.daily ? '' : `<button type="button" data-a="dup" data-v="${esc(p.id)}">Duplicate</button><button type="button" data-a="left" data-v="${esc(p.id)}">Move earlier</button><button type="button" data-a="right" data-v="${esc(p.id)}">Move later</button>`}<button type="button" class="danger" data-a="del" data-v="${esc(p.id)}">Delete</button></div>` : ''}</div>`).join('')}${E.daily ? '' : '<div class="jr-pagecard"><button type="button" class="jr-newcard" data-a="new"><i>+</i>New Page</button></div>'}</div></div>${picking ? `<button type="button" class="jr-pill danger" data-a="delpicked" ${picked.size ? '' : 'disabled'}>Delete ${picked.size} selected</button>` : ''}`;
  const s = sheet(html(), (a, v) => {
    if (a === 'go') { if (picking) { picked.has(v) ? picked.delete(v) : picked.add(v); } else { s.close(); openEditor(E.bookId, v); return; } }
    else if (a === 'pick') { picking = !picking; picked.clear(); }
    else if (a === 'grid' || a === 'big') big = a === 'big';
    else if (a === 'expand') expanded = expanded === v ? '' : v;
    else if (a === 'new') { s.close(); createPage(); return; }
    else if (a === 'dup') { s.close(); duplicatePage(v); return; }
    else if (a === 'left' || a === 'right') { const list = pages(), i = list.findIndex(p => p.id === v), j = i + (a === 'left' ? -1 : 1); if (list[j]) { [list[i], list[j]] = [list[j], list[i]]; list.forEach((p, n) => p.order = n); persist(); paintChrome(); } }
    else if (a === 'del') { sure('Delete this page?', () => { s.close(); deletePages([v]); }); return; }
    else if (a === 'delpicked') { sure(`Delete ${picked.size} pages?`, () => { s.close(); deletePages([...picked]); }); return; }
    else if (a === 'more') { ask('Rename journal', C.getBook(E.bookId).title, name => { if (name) { C.realBook(E.bookId).title = name.slice(0, 80); persist(); s.panel.innerHTML = html(); } }); return; }
    s.panel.innerHTML = html();
  }, 'jr-tall');
}
function pageImage(done) {
  C.loadMedia(E.data.objects.map(o => o.mediaId)).then(() => drawImage(done));
}
function drawImage(done) {
  const [w, h] = dims(), svg = pageSVG(E.data, entry()).replace('<svg ', `<svg width="${w}" height="${h}" `);
  const img = new Image();
  img.onload = () => { const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(img, 0, 0); c.toBlob(b => b ? done(b) : toast('Export failed'), 'image/png'); };
  img.onerror = () => toast('Export failed');
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}
function exportPng() { pageImage(blob => { const url = URL.createObjectURL(blob); const d = dialog('Export page', `<img class="jr-export" src="${url}" alt="Exported page"><p class="jr-note">If the download does not start, press and hold the picture to save it.</p>`, [['dl', 'Download']], () => download('journal-page.png', url)); }); }
function share() {
  pageImage(async blob => {
    const file = new File([blob], 'journal-page.png', {type: 'image/png'});
    try { if (navigator.canShare?.({files: [file]})) { await navigator.share({files: [file]}); return; } } catch (e) { if (e.name === 'AbortError') return; }
    exportPng();
  });
}
function widget() {
  const choose = () => {
    let size = '2x2';
    const d = dialog('Select widget size', `<div class="jr-widgetpreview">${pageSVG(E.data, entry())}</div><div class="jr-sizepick">${['2x2', '4x2'].map(s => `<button type="button" data-a="size" data-v="${s}" class="${s === size ? 'on' : ''}">${s}</button>`).join('')}</div>`, [['set', 'Set Widget']], (a, v) => {
      if (a === 'size') { size = v; d.panel.querySelectorAll('[data-a=size]').forEach(b => b.classList.toggle('on', b.dataset.v === v)); d.panel.querySelector('.jr-widgetpreview').classList.toggle('wide', v === '4x2'); }
      else { keepDraft(); commit(); store.set('shytphone-journal2-widget-v1', JSON.stringify({pageId: E.entryId, size})); persist(); d.close(); toast('Widget added to your Shytphone home screen'); }
    });
  };
  if (!store.get('shytphone-journal2-widget-v1')) { choose(); return; }
  menu('Widget', [['Change widget', choose], ['Remove widget', () => { store.del('shytphone-journal2-widget-v1'); document.getElementById('journal2HomeWidget')?.remove(); toast('Widget removed'); }]]);
}
const tips = (title, lines) => dialog(title, `<ul class="jr-tips">${lines.map(l => `<li>${esc(l)}</li>`).join('')}</ul>`, [['x', 'OK']]);
function pageMenu() {
  const items = [
    ['New Page', () => menu('New Page', [['Same style', newSamePage], ['Choose a style', () => createPage()]]), '', true],
    ['Duplicate', () => duplicatePage()],
    ['Import PDF', () => toast('PDF import is not available yet. Use Images or Scan.')],
    ['Scan', () => q('[data-scan]').click()],
    ['Change Page Style', () => createPage(true)],
    ['Go to page', () => ask('Go to page (1–' + pages().length + ')', '', v => { const p = pages()[+v - 1]; if (p) openEditor(E.bookId, p.id); else toast('No such page'); }, 'number')],
    ['Export page', () => menu('Export page', [['Image (PNG)', exportPng], ['Page data (JSON)', () => { commit(); download('journal-page.json', new Blob([JSON.stringify(entry())], {type: 'application/json'})); }]]), '', true],
    ['Add Widget', widget],
    ['Scroll direction', () => menu('Scroll direction', ['Horizontal', 'Vertical'].map((n, i) => [n, () => { C.realBook(E.bookId).scroll = i ? 'v' : 'h'; persist(); toast(n + ' page swiping'); }])), '', true],
    ['Tip to use', () => tips('Tip to use', ['Tap an object to move, resize or rotate it.', 'Tap empty paper to select the page background.', 'Swipe the page to turn it. Swipe past the last page to add one.', 'Use Lasso Tool or Multiple to handle several objects.'])],
    ['Share', share],
    ['Tutorials', () => tips('Tutorials', ['Writing: tap Text, then tap the page.', 'Drawing: tap Draw, pick a pen, then Completed.', 'Shapes: tap Shape, choose colours, Done, then drag.', 'Reuse: select an object, tap Store, then find it in Collection.'])],
    ['Delete', () => sure('Delete this page?', () => deletePages([E.entryId])), 'danger'],
  ];
  const at = label => items.findIndex(i => i[0] === label);
  const dropped = E.daily ? ['New Page', 'Duplicate', 'Import PDF', 'Scan'] : [];
  const out = items.filter(i => !dropped.includes(i[0]));
  const marks = ['Page number & day', () => C.markSheet(E.bookId)];
  if (E.daily) {
    const style = out.findIndex(i => i[0] === 'Change Page Style');
    out.splice(style, 1,
      ['Page style (this day only)', () => createPage(true)],
      ['Use default page style', () => change(() => { E.data.style = C.defaultOf(E.bookId); })],
      ['Set as default page', () => { commit(); const st = clone(E.data.style); ['hidden', 'opacity', 'crop', 'link'].forEach(k => delete st[k]); C.realBook(E.bookId).defaultPage = st; persist(); toast('Default page updated for new days'); }],
      marks);
    const go = out.findIndex(i => i[0] === 'Go to page');
    out[go] = ['Go to date', () => ask('Go to date', E.day, v => {
      const start = C.getBook(E.bookId)?.startDay || '';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) toast('Pick a date'); else if (v < start) toast('Your journal starts on ' + C.dayLabel(start, 'date')); else openDay(E.bookId, v);
    }, 'date')];
    const del = out.findIndex(i => i[0] === 'Delete');
    out[del] = ['Clear this day', () => sure('Clear this day? It goes back to the default page.', () => deletePages([E.entryId])), 'danger'];
  } else out.splice(Math.max(0, at('Change Page Style') + 1), 0, marks);
  menu('Page Setting', out, 'jr-menu jr-pagemenu');
}



// ---- actions ----------------------------------------------------------------------
function act(a, v) {
  if (a === 'back') { C.closeAll(); editorBack(); return; }
  if (E.newCard && !['samepage', 'prev', 'next', 'planner', 'newpage'].includes(a)) { E.newCard = false; paint(); }
  const o = one(), list = selected();
  switch (a) {
    case 'undo': history('undo', 'redo'); break;
    case 'redo': history('redo', 'undo'); break;
    case 'save': commit(); C.render(); paintChrome(); toast(J.ready ? 'Saved' : 'Saved on this device'); break;
    case 'completed': if (E.mode === 'draw') finishDraw(); else if (E.mode === 'text') finishText(); else { E.mode = null; paint(); } break;
    case 'prev': turn(-1); break;
    case 'next': turn(1); break;
    case 'samepage': newSamePage(); break;
    case 'planner': planner(); break;
    case 'newpage': createPage(E.daily); break;
    case 'pagemenu': pageMenu(); break;
    case 'gallery': gallerySheet(); break;
    case 'stickers': stickerSheet(); break;
    case 'templates': templateSheet(); break;
    case 'draw': startDraw(); break;
    case 'shape': shapesSheet(); break;
    case 'text': E.mode = 'text'; E.sel = []; E.bg = false; paint(); toast('Click on the page to add text'); break;
    case 'images': q('[data-file]').click(); break;
    case 'collection': collectionSheet(); break;
    case 'view': finishText(); E.view = !E.view; E.sel = []; E.bg = false; E.mode = null; paint(); if (E.view) toast('View only mode'); break;
    case 'lasso': E.mode = E.mode === 'lasso' ? null : 'lasso'; paint(); if (E.mode) toast('Drag finger to select objects'); break;
    case 'multiple': E.mode = 'multiple'; E.sel = []; paint(); toast('Tap objects to select them'); break;
    case 'reorder': reorderSheet(); break;
    case 'deselect': deselect(); break;
    case 'fmt': format(v); break;
    case 'pen': pen.tool = v; paintChrome(); break;
    case 'width': pen.width = +v; paintChrome(); break;
    case 'ink': pen.color = v; if (pen.tool === 'eraser') pen.tool = 'fineliner'; paintChrome(); break;
    case 'inkmore': colorSheet(c => { pen.color = c; paintChrome(); }); break;
    case 'zoom': E.zoom = E.zoom > 1 ? 1 : 1.8; fit(); paintChrome(); break;
    case 'cropcancel': E.mode = null; E.crop = null; paint(); break;
    case 'cropdone': applyCrop(); break;
    case 'delete': if (list.length) change(() => { E.data.objects = E.data.objects.filter(x => !E.sel.includes(x.id)); E.sel = []; E.mode = null; }); else if (E.bg) change(() => { E.data.style = {...C.defaultStyle(), size: E.data.style.size, orient: E.data.style.orient}; E.bg = false; }); break;
    case 'dup': if (list.length) change(() => { const copies = duplicate(list); E.data.objects.push(...copies); E.sel = copies.map(x => x.id); }); else if (E.bg) duplicatePage(); break;
    case 'copy': clipboard = list.length ? clone(list) : [{style: clone(E.data.style)}]; clipboard.forEach(x => { if (x.src === '@sketch') x.src = entry().sketch; if (x.src === '@attachment') x.src = entry().attachment?.dataUrl; }); toast('Copied'); break;
    case 'paste': if (!clipboard.length) toast('Nothing copied yet'); else if (clipboard[0].style && !clipboard[0].type) change(() => E.data.style = clone(clipboard[0].style)); else change(() => { const copies = duplicate(clipboard, 60); E.data.objects.push(...copies); E.sel = copies.map(x => x.id); E.bg = false; }); break;
    case 'group': if (list.length > 1) { const id = uid(); change(() => list.forEach(x => x.group = id)); toast('Grouped'); } break;
    case 'ungroup': change(() => list.forEach(x => delete x.group)); toast('Ungrouped'); break;
    case 'edit': if (!o) break; if (o.type === 'text') startText(o); else if (o.type === 'draw') startDraw(o); else shapesSheet(o); break;
    case 'crop': startCrop(); break;
    case 'schedule': schedule(); break;
    case 'hyperlink': { const holder = () => o ? E.data.objects.find(x => x.id === o.id) : E.data.style; ask('Hyperlink', holder().link || 'https://', link => { if (link && link !== 'https://' && !/^https?:\/\//i.test(link)) { toast('Links must start with http:// or https://'); return; } change(() => holder().link = /^https?:\/\/./i.test(link) ? link : undefined); toast('Links open in View Only mode'); }, 'url'); break; }
    case 'move': if (o) menu('Move', [['Bring to front', () => shift(o.id, 999)], ['Bring forward', () => shift(o.id, 1)], ['Send backward', () => shift(o.id, -1)], ['Send to back', () => shift(o.id, -999)], ['Center on page', () => change(() => { const [w, h] = dims(), x = E.data.objects.find(i => i.id === o.id); x.x = (w - x.w) / 2; x.y = (h - x.h) / 2; })]]); else toast('Tap Unlock first to move the page background'); break;
    case 'opacity': opacitySheet(); break;
    case 'lock': if (o) change(() => { const x = E.data.objects.find(i => i.id === o.id); x.locked = !x.locked; }); else change(() => { const [w, h] = dims(), made = {id: uid(), type: 'paper', style: clone(E.data.style), x: 0, y: 0, w, h, nw: w, nh: h}; E.data.objects.unshift(made); E.data.style = {...C.defaultStyle(), size: made.style.size, orient: made.style.orient}; E.bg = false; E.sel = [made.id]; }); break;
    case 'store': saveToCollection(); break;
  }
}
function editorBack() {
  if (E.mode === 'draw') { finishDraw(); return true; }
  if (E.mode === 'text') { finishText(); return true; }
  if (E.mode === 'crop') { act('cropcancel'); return true; }
  if (E.view) { E.view = false; paint(); return true; }
  if (E.mode || E.sel.length || E.bg) { E.mode = null; deselect(); return true; }
  if (E.newCard) { E.newCard = false; paint(); return true; }
  commit(); tg?.enableVerticalSwipes?.(); C.show('home');
  return true;
}
main.addEventListener('click', e => {
  const t = e.target.closest('[data-a]');
  if (!t || J.screen !== 'editor' || !main.contains(t)) return;
  // The header back arrow leaves the page even while something is selected.
  if (t.dataset.a === 'back') { C.closeAll(); finishText(); if (E.mode === 'draw') finishDraw(); E.mode = null; E.view = false; E.sel = []; E.bg = false; E.newCard = false; editorBack(); return; }
  act(t.dataset.a, t.dataset.v);
});
// Keep the keyboard open while formatting text.
main.addEventListener('mousedown', e => { if (e.target.closest('.jr-textbar')) e.preventDefault(); });
main.addEventListener('change', e => { if (e.target.matches('[data-pencolor]')) { pen.color = e.target.value; paintChrome(); } });

const baseRender = C.render;
C.render = () => { if (J.screen === 'editor') { if (!entry()) { baseRender(); return; } if (!E.dirty && !E.mode) { E.data = clone(C.pageData(entry())); paint(); } else paintChrome(); } else baseRender(); };
Object.assign(C, {openEditor, openDay, applyStyle, commit, editorBack});
})();
