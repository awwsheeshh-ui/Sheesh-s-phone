/*
 * Autonomous Journal - notebook UI (lives inside the Journal app).
 * Opened from Journal 2's home screen. Pages are rendered from SVG elements that stay
 * individually selectable: move, resize, recolour, retype, draw, add stickers / tables / graphs.
 * Manual changes are stored in a separate layer, so automatic updates never overwrite them.
 */
(function () {
  'use strict';
  const E = window.ShytphoneAutoJournalEngine, C = window.AutoJournalCore, Art = window.AutoJournalArt;
  if (!E || !Art) return;
  const esc = Art.esc;
  const COLORS = ['#2f3a46', '#d99a9f', '#9db69a', '#5b9a9a', '#e3a06b', '#7d9ec0', '#b7a6d4', '#8b6347'];
  const HL = ['#f4c8cc', '#d3e5cf', '#fbe5a8', '#cfe3ee', '#e4dcef'];
  const TABS = [
    ['daily', 'Daily', 'overview', 'day'], ['weekly', 'Weekly', 'week', 'week'], ['monthly', 'Monthly', 'monthrev', 'month'], ['year', 'Year', 'year', 'year'],
    ['habits', 'Habits', 'habits', 'month'], ['goals', 'Goals', 'goals', 'month'], ['todo', 'To-do', 'todo', 'day'], ['study', 'Study', 'study', 'month'], ['plans', 'Plans', 'plans', 'month'],
    ['demo', 'Demo Studio', null, null], ['settings', 'Settings', null, null]
  ];
  const S = { open: false, tab: 'daily', mode: 'real', cursor: '', dir: 0, edit: false, tool: 'select', color: COLORS[0], sel: null, undo: [], redo: [], model: null, ctx: null, drag: null, sheet: null, demoCfg: { days: 365, scenario: 'mixed' }, msg: '' };
  let root = null, svgEl = null, raf = 0;

  /* ------------------------------------------------------------- helpers */
  const ctx = () => E.pageCtx(S.mode);
  const tabDef = () => TABS.find(t => t[0] === S.tab);
  const unit = () => (tabDef() || [])[3];
  const bounds = () => {
    const c = ctx(), meta = C.getMeta(c.store);
    if (c.mode === 'demo') { const d = c.demo; return d ? { min: d.start, max: d.asOf } : null; }
    return { min: meta.anchor && meta.anchor < c.asOf ? meta.anchor : c.asOf, max: c.asOf };
  };
  function clampCursor() { const b = bounds(); if (!b) return; if (!S.cursor || S.cursor > b.max) S.cursor = b.max; if (S.cursor < b.min) S.cursor = b.min; }
  function headerNow() { const t = tabDef(); if (!t || !t[2]) return null; const c = ctx(); return E.header(t[2], S.cursor, c); }
  function step(n) {
    const u = unit(), b = bounds(); if (!b) return;
    let d = S.cursor;
    if (u === 'day') d = C.addDays(d, n); else if (u === 'week') d = C.addDays(d, 7 * n); else if (u === 'month') d = C.addMonths(C.monthOf(d), n) + '-01'; else d = (Number(d.slice(0, 4)) + n) + '-01-01';
    // allow landing on the period that contains min / max
    const h = E.header(tabDef()[2], d, ctx());
    if (h.to < b.min || h.from > b.max) { toast(n < 0 ? 'The journal begins on ' + C.dayLong(b.min) : 'This is the latest page'); return; }
    S.dir = n; S.cursor = h.from < b.min ? b.min : h.from > b.max ? b.max : h.from; S.sel = null; S.undo = []; S.redo = []; render();
  }
  const toast = m => { S.msg = m; const t = root && root.querySelector('.aj-toast'); if (t) { t.textContent = m; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 2600); } };
  const clone = v => JSON.parse(JSON.stringify(v));
  const uid = () => 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  /* --------------------------------------------------------------- shell */
  function mount() {
    if (root) return;
    root = document.createElement('section'); root.id = 'autoJournalView'; root.className = 'aj-root hidden'; root.setAttribute('aria-label', 'Autonomous Journal');
    document.body.appendChild(root);
    root.addEventListener('click', onClick); root.addEventListener('pointerdown', onPointerDown); root.addEventListener('change', onChange); root.addEventListener('input', onInput);
    window.addEventListener('pointermove', onPointerMove); window.addEventListener('pointerup', onPointerUp); window.addEventListener('pointercancel', onPointerUp);
    E.onUpdate(d => { if (S.open && !S.drag && S.tab !== 'demo' && S.tab !== 'settings' && (d.reason !== 'demo-generated')) { S.dir = 0; renderPageOnly(); } });
  }
  function open(startTab) {
    mount(); root.classList.remove('hidden'); S.open = true;
    const c = C.getMeta(E.stores.real); if (!c.created) E.runNow('open');
    S.tab = startTab || S.tab; S.cursor = S.cursor || E.todayKey(); render();
  }
  function close() { if (!root) return; root.classList.add('hidden'); S.open = false; S.edit = false; S.sheet = null; }
  function back() {
    if (!S.open) return false;
    if (S.sheet) { S.sheet = null; render(); return true; }
    if (S.edit) { S.edit = false; S.sel = null; render(); return true; }
    close(); return true;
  }

  function render() {
    if (!root) return; clampCursor();
    const demoOn = S.mode === 'demo', d = ctx().demo;
    root.className = 'aj-root' + (demoOn ? ' aj-demo' : '') + (S.edit ? ' aj-editing' : '');
    root.innerHTML = `<header class="aj-top"><button class="aj-ic" data-a="exit" aria-label="Back to Journal">‹</button><div class="aj-brand"><b>Autonomous Journal</b><small>${demoOn ? 'DEMO SANDBOX · as of ' + (d ? C.dayLong(d.asOf) : '—') : 'kept automatically from Sheesh’s Lyf Pro and Re-Focus'}</small></div>${S.tab !== 'demo' && S.tab !== 'settings' ? `<button class="aj-ic ${S.edit ? 'on' : ''}" data-a="toggleedit" aria-label="Edit page" title="Edit page">✎</button>` : ''}</header>
      <nav class="aj-tabs" role="tablist">${TABS.map(t => `<button role="tab" class="${S.tab === t[0] ? 'on' : ''}" data-a="tab" data-v="${t[0]}">${t[1]}</button>`).join('')}</nav>
      <div class="aj-body">${S.tab === 'demo' ? demoView() : S.tab === 'settings' ? settingsView() : pageView()}</div>
      ${S.sheet ? sheetHtml() : ''}<div class="aj-toast" role="status"></div>`;
    if (S.tab !== 'demo' && S.tab !== 'settings') afterPage();
  }

  /* ---------------------------------------------------------------- page */
  function pageView() {
    const h = headerNow(), b = bounds();
    if (!b) return `<div class="aj-empty"><h3>Demo sandbox is empty</h3><p>Generate a sandbox in Demo Studio to browse simulated pages.</p><button class="aj-btn" data-a="tab" data-v="demo">Open Demo Studio</button></div>`;
    const c = ctx(), meta = C.getMeta(c.store);
    let model = null, err = '';
    try { model = E.pageModel(c, h); } catch (e) { err = String(e && e.message || e); }
    S.model = model; S.ctx = c;
    const closed = h.to < c.asOf, edited = model && model.edited;
    const srcs = [['habits', 'Habits'], ['goals', 'Goals'], ['todos', 'To-do'], ['plans', 'Plans'], ['sessions', 'Re-Focus'], ['tracker', 'Tracker']].filter(([k]) => meta.sources[k] && meta.sources[k].ok === false);
    const nothing = c.mode === 'real' && !C.hasAnyData(meta) && !Object.keys(meta.sources).length;
    return `<div class="aj-nav"><button class="aj-ic" data-a="step" data-v="-1" aria-label="Previous">‹</button><div class="aj-when"><b>${esc(h ? h.label : '')}</b><small>${esc(C.rangeLabel(h.from, h.to).replace(/^.* - /, '') === h.label ? '' : (h.from === h.to ? '' : h.from + ' → ' + h.to))}</small></div><button class="aj-ic" data-a="step" data-v="1" aria-label="Next">›</button></div>
      <div class="aj-jump"><button data-a="yr" data-v="-1">« year</button><input type="date" value="${S.cursor}" min="${b.min}" max="${b.max}" data-a="date" aria-label="Jump to date"><button data-a="today">${c.mode === 'demo' ? 'latest' : 'today'}</button><button data-a="yr" data-v="1">year »</button></div>
      <div class="aj-badges"><span class="aj-badge ${edited ? 'mod' : 'auto'}">${edited ? '✎ manually edited' : '⟳ auto-maintained'}</span><span class="aj-badge">${closed ? 'closed period' : 'open period'}</span>${model && model.stale ? '<span class="aj-badge warn">edited text differs from source now</span>' : ''}${srcs.map(([, n]) => `<span class="aj-badge warn">${n} unavailable</span>`).join('')}</div>
      ${nothing ? '<div class="aj-note">No data from your apps has been read yet. Pages will fill in automatically as you use Habits, Goals, To-do, Plans and Re-Focus. Use Demo Studio to preview a full year.</div>' : ''}
      ${err ? `<div class="aj-note warn">This page could not be drawn: ${esc(err)}</div>` : ''}
      <div class="aj-sheetwrap"><div class="aj-paper ${S.dir > 0 ? 'turn-next' : S.dir < 0 ? 'turn-prev' : ''}" data-skin="${model ? model.skin : ''}"><div class="aj-svgbox"></div></div></div>
      ${S.edit ? toolbar() : ''}`;
  }
  function afterPage() { if (S.tab === 'demo' || S.tab === 'settings') return; renderPageOnly(); S.dir = 0; }
  function renderPageOnly() {
    const box = root && root.querySelector('.aj-svgbox'); if (!box || !S.model) { return; }
    const m = S.model, sel = S.sel && m.elements.find(e => e.id === S.sel);
    const body = m.elements.map(Art.render).join('');
    let selMark = '';
    if (sel) { const bb = Art.bbox(sel); selMark = `<rect class="aj-selbox" x="${bb.x - 4}" y="${bb.y - 4}" width="${bb.w + 8}" height="${bb.h + 8}"/><rect class="aj-handle" data-handle="1" x="${bb.x + bb.w - 3}" y="${bb.y + bb.h - 3}" width="12" height="12" rx="3"/>`; }
    box.innerHTML = `<svg class="aj-svg" viewBox="0 0 ${m.w} ${m.h}" width="100%" preserveAspectRatio="xMidYMin meet" role="img" aria-label="${esc(m.header.label)}" style="aspect-ratio:${m.w}/${m.h}">${Art.paperDefs()}${Art.paper(m.skin, m.w, m.h)}<g class="aj-layer">${body}</g><g class="aj-ui">${selMark}<path class="aj-live" d="" fill="none"/></g></svg>`;
    svgEl = box.querySelector('svg');
  }
  function refresh() { rebuildModel(); renderPageOnly(); const b = root.querySelector('.aj-badges'); if (b) { const edited = S.model && S.model.edited; const first = b.firstElementChild; if (first) { first.className = 'aj-badge ' + (edited ? 'mod' : 'auto'); first.textContent = edited ? '✎ manually edited' : '⟳ auto-maintained'; } } const tb = root.querySelector('.aj-tools'); if (tb) tb.outerHTML = toolbar(); }
  function rebuildModel() { const h = headerNow(); try { S.model = E.pageModel(ctx(), h); } catch (_) {} }

  /* ------------------------------------------------------------- toolbar */
  function toolbar() {
    const t = S.tool, sel = S.sel, has = !!sel;
    const tb = (k, ic, l) => `<button class="${t === k ? 'on' : ''}" data-a="tool" data-v="${k}" title="${l}" aria-label="${l}"><i>${ic}</i><small>${l}</small></button>`;
    return `<div class="aj-tools">
      <div class="aj-row">${tb('select', '☝', 'Select')}${tb('pen', '✎', 'Pen')}${tb('hl', '▬', 'Marker')}${tb('text', 'T', 'Text')}${tb('sticker', '✿', 'Sticker')}${tb('table', '▦', 'Table')}${tb('graph', '▥', 'Graph')}</div>
      <div class="aj-row sw">${(t === 'hl' ? HL : COLORS).map(c => `<button class="aj-sw ${S.color === c ? 'on' : ''}" style="background:${c}" data-a="color" data-v="${c}" aria-label="Colour ${c}"></button>`).join('')}</div>
      <div class="aj-row act"><button data-a="undo" ${S.undo.length ? '' : 'disabled'}>↶ Undo</button><button data-a="redo" ${S.redo.length ? '' : 'disabled'}>↷ Redo</button>
      <button data-a="edittext" ${has && selIsText() ? '' : 'disabled'}>Aa Edit text</button><button data-a="delete" ${has ? '' : 'disabled'}>⌫ Delete</button><button data-a="restore" class="warn">⟲ Restore generated</button></div></div>`;
  }
  const selEl = () => (S.model ? S.model.elements.find(e => e.id === S.sel) : null);
  const selIsText = () => { const e = selEl(); return !!e && e.t === 'text'; };

  /* ---------------------------------------------------- editing primitives */
  function commit(mutator, note) {
    const c = ctx(), id = S.model.header.id, cur = E.getEdit(c, id), next = clone(cur);
    S.undo.push(clone(cur)); if (S.undo.length > 60) S.undo.shift(); S.redo = [];
    mutator(next, Date.now()); E.putEdit(c, next); refresh(); if (note) toast(note);
  }
  const genOf = id => (S.model.generated || []).find(g => g.id === id);
  function setMod(edit, id, patch, now) { const cur = edit.mods[id] && !edit.mods[id].reset ? edit.mods[id] : {}; edit.mods[id] = { ...cur, ...patch, u: now }; }
  function patchElement(id, patch, now, edit) {
    if (edit.els[id] && !edit.els[id].deleted) { edit.els[id] = { ...edit.els[id], ...patch, u: now }; return; }
    const g = genOf(id); if (!g) return;
    const m = {}; if ('x' in patch) m.dx = patch.x - g.x; if ('y' in patch) m.dy = patch.y - g.y;
    if ('w' in patch && g.w) m.sx = patch.w / g.w; if ('h' in patch && g.h) m.sy = patch.h / g.h;
    for (const k of ['color', 'fill', 'size']) if (k in patch) m[k] = patch[k];
    if ('text' in patch) { m.text = patch.text; m.genText = g.text; }
    setMod(edit, id, m, now);
  }
  function addUser(edit, el, now) { const id = 'user:' + uid(); edit.els[id] = { ...el, id, u: now }; return id; }
  function point(ev) { const pt = svgEl.createSVGPoint(); pt.x = ev.clientX; pt.y = ev.clientY; const p = pt.matrixTransform(svgEl.getScreenCTM().inverse()); return [Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10]; }

  /* ----------------------------------------------------------- pointer I/O */
  function onPointerDown(ev) {
    if (!S.edit || !svgEl || !ev.target.closest || !ev.target.closest('.aj-svg')) return;
    const p = point(ev), tool = S.tool;
    if (tool === 'pen' || tool === 'hl') { ev.preventDefault(); S.drag = { kind: 'draw', pts: [p], tool }; return; }
    if (tool === 'text') { askText('Add text', '', v => { if (v) commit((e, n) => { S.sel = addUser(e, { t: 'text', x: p[0], y: p[1], text: v, size: 20, font: 'hand', color: S.color }, n); }); }); return; }
    if (tool === 'sticker') { pickSticker(kind => commit((e, n) => { S.sel = addUser(e, { t: 'doodle', kind, x: p[0] - 24, y: p[1] - 24, w: 48, h: 48, color: S.color }, n); S.tool = 'select'; })); return; }
    if (tool === 'table') { askTable(r => commit((e, n) => { S.sel = addUser(e, { t: 'table', x: p[0], y: p[1], w: Math.min(360, 60 * r.cols), h: 32 * r.rows, rows: r.rows, cols: r.cols, cells: Array.from({ length: r.rows }, () => Array(r.cols).fill('')), color: S.color }, n); S.tool = 'select'; })); return; }
    if (tool === 'graph') { askGraph(g => commit((e, n) => { S.sel = addUser(e, { t: 'graph', x: p[0], y: p[1], w: 300, h: 170, kind: g.kind, labels: g.labels, series: [{ name: g.name, color: S.color, values: g.values }], color: '#2f3a46' }, n); S.tool = 'select'; })); return; }
    // select / move / resize
    if (ev.target.closest('[data-handle]') && S.sel) { const el = selEl(); if (el) { ev.preventDefault(); S.drag = { kind: 'resize', id: S.sel, start: p, orig: clone(el), cur: clone(el) }; } return; }
    const g = ev.target.closest('.aj-el');
    if (g) { ev.preventDefault(); S.sel = g.getAttribute('data-id'); const el = selEl(); S.drag = { kind: 'move', id: S.sel, start: p, orig: clone(el), cur: clone(el), moved: false }; renderPageOnly(); const tb = root.querySelector('.aj-tools'); if (tb) tb.outerHTML = toolbar(); }
    else { S.sel = null; renderPageOnly(); const tb = root.querySelector('.aj-tools'); if (tb) tb.outerHTML = toolbar(); }
  }
  function onPointerMove(ev) {
    const d = S.drag; if (!d || !svgEl) return; const p = point(ev);
    if (d.kind === 'draw') { d.pts.push(p); const lp = svgEl.querySelector('.aj-live'); if (lp) { lp.setAttribute('d', 'M' + d.pts.map(a => a.join(' ')).join(' L')); lp.setAttribute('stroke', S.color); lp.setAttribute('stroke-width', d.tool === 'hl' ? 14 : 2.4); lp.setAttribute('stroke-linecap', 'round'); lp.setAttribute('opacity', d.tool === 'hl' ? 0.5 : 1); } return; }
    const dx = p[0] - d.start[0], dy = p[1] - d.start[1];
    if (d.kind === 'move') { d.moved = d.moved || Math.hypot(dx, dy) > 2; const o = d.orig; d.cur = { ...o, x: o.x + dx, y: o.y + dy }; if (o.t === 'stroke') d.cur.pts = o.pts.map(a => [a[0] + dx, a[1] + dy]); }
    else { const o = d.orig, bb = Art.bbox(o); const w = Math.max(10, bb.w + dx), h = Math.max(10, bb.h + dy); d.cur = { ...o }; if (o.t === 'text') d.cur.size = Math.max(8, Math.round((o.size || 16) * (h / bb.h))); else if (o.t === 'stroke') { const sx = w / bb.w, sy = h / bb.h; d.cur.pts = o.pts.map(a => [bb.x + (a[0] - bb.x) * sx, bb.y + (a[1] - bb.y) * sy]); } else if (o.t === 'doodle' || o.t === 'circle' && o.w === o.h) { d.cur.w = d.cur.h = Math.max(w, h); } else { d.cur.w = (o.w < 0 ? -1 : 1) * w; d.cur.h = (o.h < 0 ? -1 : 1) * h; } }
    if (!raf) raf = requestAnimationFrame(() => { raf = 0; if (!S.drag || !S.model) return; const i = S.model.elements.findIndex(e => e.id === S.drag.id); if (i >= 0) { S.model.elements[i] = S.drag.cur; renderPageOnly(); } });
  }
  function onPointerUp() {
    const d = S.drag; if (!d) return; S.drag = null; if (raf) { cancelAnimationFrame(raf); raf = 0; }
    if (d.kind === 'draw') { if (d.pts.length < 2) { renderPageOnly(); return; } const pts = d.pts.filter((_, i) => i % 2 === 0 || i === d.pts.length - 1); commit((e, n) => { addUser(e, d.tool === 'hl' ? { t: 'stroke', pts, color: S.color, sw: 14, hl: true } : { t: 'stroke', pts, color: S.color, sw: 2.4 }, n); }); return; }
    const c = d.cur, o = d.orig;
    if (d.kind === 'move' && !d.moved) { rebuildModel(); renderPageOnly(); return; }
    commit((e, n) => {
      if (o.t === 'stroke') { patchStroke(e, d.id, c.pts, n); return; }
      const patch = d.kind === 'move' ? { x: c.x, y: c.y } : (o.t === 'text' ? { size: c.size } : { w: c.w, h: c.h });
      patchElement(d.id, patch, n, e);
    });
  }
  function patchStroke(edit, id, pts, now) {
    if (edit.els[id] && !edit.els[id].deleted) edit.els[id] = { ...edit.els[id], pts, u: now };
  }

  /* --------------------------------------------------------------- dialogs */
  function sheetHtml() {
    const s = S.sheet; return `<div class="aj-sheet-bg" data-a="sheetclose"><div class="aj-sheet" role="dialog" aria-modal="true"><h3>${esc(s.title)}</h3>${s.body}<div class="aj-sheet-act">${(s.actions || []).map((a, i) => `<button class="aj-btn ${a[2] || ''}" data-a="sheetact" data-v="${i}">${esc(a[0])}</button>`).join('')}<button class="aj-btn ghost" data-a="sheetclose">Cancel</button></div></div></div>`;
  }
  function openSheet(title, body, actions) { S.sheet = { title, body, actions }; const b = root.querySelector('.aj-sheet-bg'); if (b) b.remove(); root.insertAdjacentHTML('beforeend', sheetHtml()); const i = root.querySelector('.aj-sheet input, .aj-sheet textarea'); if (i) setTimeout(() => i.focus(), 30); }
  function closeSheet() { S.sheet = null; const b = root.querySelector('.aj-sheet-bg'); if (b) b.remove(); }
  const val = sel => { const el = root.querySelector('.aj-sheet ' + sel); return el ? el.value : ''; };
  function askText(title, value, done) { openSheet(title, `<input class="aj-input" maxlength="140" value="${esc(value)}" aria-label="${esc(title)}">`, [['Save', () => { const v = val('input').trim(); closeSheet(); done(v); }, 'primary']]); }
  function askTable(done) { openSheet('Custom table', `<label>Rows <input class="aj-input" id="ajr" type="number" min="1" max="12" value="4"></label><label>Columns <input class="aj-input" id="ajc" type="number" min="1" max="8" value="3"></label>`, [['Add table', () => { const r = C.clamp(Number(val('#ajr')) || 4, 1, 12), c = C.clamp(Number(val('#ajc')) || 3, 1, 8); closeSheet(); done({ rows: r, cols: c }); }, 'primary']]); }
  function askGraph(done) { openSheet('Custom graph', `<label>Type <select class="aj-input" id="ajk"><option value="bar">Bar</option><option value="line">Line</option></select></label><label>Series name <input class="aj-input" id="ajn" value="my data" maxlength="24"></label><label>Labels (comma separated) <input class="aj-input" id="ajl" value="Mon,Tue,Wed,Thu"></label><label>Values (comma separated) <input class="aj-input" id="ajv" value="2,4,3,5"></label>`, [['Add graph', () => { const labels = val('#ajl').split(',').map(x => x.trim()).filter(Boolean).slice(0, 24), values = val('#ajv').split(',').map(x => Number(x)).filter(Number.isFinite).slice(0, 24); closeSheet(); done({ kind: val('#ajk') === 'line' ? 'line' : 'bar', name: val('#ajn') || 'data', labels: labels.length ? labels : values.map((_, i) => String(i + 1)), values }); }, 'primary']]); }
  function pickSticker(done) { openSheet('Stickers & doodles', `<div class="aj-stickers">${Art.STICKER_KINDS.map(k => `<button data-a="stickpick" data-v="${k}" aria-label="${k}"><svg viewBox="0 0 40 40" width="40" height="40">${Art.render({ id: 'pick-' + k, t: 'doodle', kind: k, x: 2, y: 2, w: 36, h: 36, color: S.color })}</svg></button>`).join('')}</div>`, []); S.stick = done; }

  /* --------------------------------------------------------------- events */
  function onInput(ev) { const t = ev.target; if (t.dataset && t.dataset.a === 'demoslider') { const d = E.demo.info(); if (!d) return; const day = C.addDays(d.start, Number(t.value)); root.querySelector('.aj-tm-day').textContent = C.dayLong(day); t.dataset.day = day; } }
  function onChange(ev) {
    const t = ev.target, a = t.dataset && t.dataset.a; if (!a) return;
    if (a === 'date' && C.isDay(t.value)) { S.dir = t.value < S.cursor ? -1 : 1; S.cursor = t.value; const h = headerNow(); S.cursor = h ? h.from : S.cursor; clampCursor(); S.sel = null; S.undo = []; S.redo = []; render(); }
    else if (a === 'demoslider') { const d = E.demo.setAsOf(t.dataset.day || C.addDays(E.demo.info().start, Number(t.value))); S.cursor = d.asOf; render(); }
    else if (a === 'demodate') { const d = E.demo.setAsOf(t.value); if (d) { S.cursor = d.asOf; render(); } }
    else if (a === 'set-tz') { if (!C.validTz(t.value)) { toast('Unknown timezone'); return; } E.saveSettings({ tz: t.value }); E.runNow('settings'); toast('Timezone saved'); render(); }
    else if (a === 'set-ws') { E.saveSettings({ weekStart: Number(t.value) === 0 ? 0 : 1 }); E.runNow('settings'); render(); }
    else if (a === 'set-sync') { E.saveSettings({ autoSync: t.checked }); }
    else if (a === 'import') { const f = t.files && t.files[0]; if (!f) return; f.text().then(x => { try { const n = E.importJson(JSON.parse(x)); toast('Restored ' + n + ' records'); render(); } catch (e) { toast(String(e.message || e)); } }); }
  }
  function onClick(ev) {
    const b = ev.target.closest && ev.target.closest('[data-a]'); const link = !b && ev.target.closest && ev.target.closest('[data-link]');
    if (link && !S.edit) { const [type, key] = link.getAttribute('data-link').split(':'); const t = TABS.find(x => x[2] === type); if (t) { S.tab = t[0]; S.cursor = key.length === 7 ? key + '-01' : key; render(); } return; }
    if (!b) return; const a = b.dataset.a, v = b.dataset.v;
    if (b.tagName === 'INPUT') return;
    switch (a) {
      case 'exit': close(); break;
      case 'tab': S.tab = v; S.sel = null; S.undo = []; S.redo = []; if (v === 'demo' && S.mode === 'demo') { /* stay */ } if (v !== 'demo' && v !== 'settings') S.edit = false; render(); break;
      case 'step': step(Number(v)); break;
      case 'yr': { const h = headerNow(); const d = (Number(S.cursor.slice(0, 4)) + Number(v)) + S.cursor.slice(4); const bb = bounds(); S.dir = Number(v); S.cursor = d < bb.min ? bb.min : d > bb.max ? bb.max : d; const hh = headerNow(); S.cursor = hh.from < bb.min ? bb.min : hh.from > bb.max ? bb.max : hh.from; render(); break; }
      case 'today': { const bb = bounds(); S.dir = 1; S.cursor = bb.max; render(); break; }
      case 'toggleedit': S.edit = !S.edit; S.sel = null; S.tool = 'select'; render(); break;
      case 'tool': S.tool = v; if (v === 'hl') S.color = HL[0]; else if (HL.includes(S.color)) S.color = COLORS[0]; render(); break;
      case 'color': { S.color = v; const el = selEl(); if (el && S.tool === 'select') commit((e, n) => patchElement(el.id, el.t === 'circle' && el.fill ? { fill: v } : { color: v }, n, e)); else render(); break; }
      case 'undo': if (S.undo.length) { const c = ctx(), id = S.model.header.id, cur = clone(E.getEdit(c, id)); S.redo.push(cur); E.putEdit(c, S.undo.pop()); refresh(); } break;
      case 'redo': if (S.redo.length) { const c = ctx(), id = S.model.header.id, cur = clone(E.getEdit(c, id)); S.undo.push(cur); E.putEdit(c, S.redo.pop()); refresh(); } break;
      case 'delete': { const el = selEl(); if (el) commit((e, n) => { if (e.els[el.id]) e.els[el.id] = { deleted: true, u: n }; else setMod(e, el.id, { hidden: true }, n); S.sel = null; }, 'Removed'); break; }
      case 'edittext': { const el = selEl(); if (el && el.t === 'text') askText('Edit text', el.text, v2 => { if (v2) commit((e, n) => patchElement(el.id, { text: v2 }, n, e)); }); break; }
      case 'restore': openSheet('Restore generated content?', `<p class="aj-p">This page's automatically generated layout will be restored. Your changes to generated elements (moves, resizes, colours, retyped headings, removed elements) will be discarded.</p><label class="aj-chk"><input type="checkbox" id="ajkeep" checked> Keep the things I added (drawings, text, stickers, tables, graphs)</label>`, [['Restore generated layout', () => { const keep = root.querySelector('#ajkeep').checked; closeSheet(); const c = ctx(), id = S.model.header.id; S.undo.push(clone(E.getEdit(c, id))); E.restoreGenerated(c, id, { keepOwn: keep }); S.sel = null; refresh(); toast('Generated layout restored'); }, 'danger']]); break;
      case 'sheetclose': if (ev.target === b || b.tagName === 'BUTTON') closeSheet(); break;
      case 'sheetact': { const act = S.sheet && S.sheet.actions[Number(v)]; if (act) act[1](); break; }
      case 'stickpick': { const f = S.stick; closeSheet(); if (f) f(v); break; }
      // demo studio
      case 'demo-days': S.demoCfg.days = Number(v); render(); break;
      case 'demo-scn': S.demoCfg.scenario = v; render(); break;
      case 'demo-gen': { const had = E.demo.info(); const go = () => { b.disabled = true; setTimeout(() => { try { E.demo.generate(S.demoCfg); S.mode = 'demo'; S.cursor = E.demo.info().asOf; toast('Sandbox ready - ' + S.demoCfg.days + ' days'); } catch (e) { toast('Could not generate: ' + e.message); } render(); }, 30); }; if (had) openSheet('Regenerate sandbox?', '<p class="aj-p">This replaces the current demo sandbox, including edits you made to demo pages. Your real journal, habits, goals, tasks and Re-Focus data are not touched.</p>', [['Regenerate', () => { closeSheet(); go(); }, 'danger']]); else go(); break; }
      case 'demo-reset': openSheet('Reset demo sandbox?', '<p class="aj-p">Deletes only the simulated data and demo-page edits. Real data stays exactly as it is.</p>', [['Reset sandbox', () => { closeSheet(); E.demo.reset(); S.mode = 'real'; S.cursor = E.todayKey(); render(); toast('Sandbox cleared'); }, 'danger']]); break;
      case 'demo-use': S.mode = v; S.cursor = v === 'demo' ? E.demo.info().asOf : E.todayKey(); S.tab = 'daily'; S.edit = false; render(); break;
      case 'tm': { const d = E.demo.info(); if (!d) break; const n = Number(v), cur = d.asOf; const next = v === 'start' ? d.start : v === 'end' ? d.end : n === 30 || n === -30 ? C.addMonths(C.monthOf(cur), n / 30) + '-' + cur.slice(8) : C.addDays(cur, n); E.demo.setAsOf(next > C.monthEnd(C.monthOf(next)) ? C.monthEnd(C.monthOf(next)) : next); S.cursor = E.demo.info().asOf; render(); break; }
      // settings
      case 'run-now': { const r = E.runNow('manual'); toast(r ? 'Updated · ' + r.ingest.upserts + ' changed records, ' + r.createdPages + ' new pages' : 'Updating…'); render(); break; }
      case 'sync-now': E.sync().then(r => { toast(r.ok ? 'Synced · pushed ' + r.pushed + ', pulled ' + r.pulled + (r.merged ? ', merged ' + r.merged : '') : r.offline ? 'Offline - changes stay on this device' : 'Sync failed: ' + r.error); }); break;
      case 'check': { const r = E.integrity(S.mode); toast(r.ok ? 'Integrity OK · ' + r.pages + ' pages, ' + r.chunks + ' month chunks' : r.problems.length + ' problems found'); break; }
      case 'export': { const blob = new Blob([JSON.stringify(E.exportJson())], { type: 'application/json' }), a2 = document.createElement('a'); a2.href = URL.createObjectURL(blob); a2.download = 'autonomous-journal-' + E.todayKey() + '.json'; document.body.appendChild(a2); a2.click(); setTimeout(() => { URL.revokeObjectURL(a2.href); a2.remove(); }, 500); break; }
      default: break;
    }
  }

  /* ----------------------------------------------------------- other views */
  function demoView() {
    const d = E.demo.info(), cfg = S.demoCfg;
    const dur = C.DEMO_DURATIONS.map(n => `<button class="${cfg.days === n ? 'on' : ''}" data-a="demo-days" data-v="${n}">${n}<small>days</small></button>`).join('');
    const scn = Object.entries(C.DEMO_SCENARIOS).map(([k, s]) => `<button class="${cfg.scenario === k ? 'on' : ''}" data-a="demo-scn" data-v="${k}">${esc(s.label)}</button>`).join('');
    let tm = '';
    if (d) { const span = C.daysBetween(d.start, d.end), idx = C.daysBetween(d.start, d.asOf); tm = `<section class="aj-card"><h3>Time machine</h3><p class="aj-tm-day">${C.dayLong(d.asOf)}</p><input type="range" class="aj-range" min="0" max="${span}" value="${idx}" data-a="demoslider" aria-label="Simulated date"><div class="aj-tm-btns"><button data-a="tm" data-v="start">⏮ start</button><button data-a="tm" data-v="-30">−1 mo</button><button data-a="tm" data-v="-7">−1 wk</button><button data-a="tm" data-v="-1">−1 d</button><button data-a="tm" data-v="1">+1 d</button><button data-a="tm" data-v="7">+1 wk</button><button data-a="tm" data-v="30">+1 mo</button><button data-a="tm" data-v="end">end ⏭</button></div><label class="aj-lbl">Jump to <input type="date" value="${d.asOf}" min="${d.start}" max="${d.end}" data-a="demodate"></label><p class="aj-small">Pages show only what had happened by this date: later habit marks, sessions, tasks and goal progress are hidden, exactly as the journal would have looked then.</p></section>`; }
    return `<div class="aj-pad"><section class="aj-card aj-warn"><h3>Demo Studio</h3><p class="aj-p">A sandbox with simulated activity, kept in its own isolated storage. It never changes your real habits, goals, tasks, Re-Focus sessions, Personal Journal or cloud sync, and never appears in your statistics or backups.</p></section>
      <section class="aj-card"><h3>Simulation length</h3><div class="aj-chips">${dur}</div><h3>Scenario</h3><div class="aj-chips">${scn}</div><button class="aj-btn primary" data-a="demo-gen">${d ? 'Regenerate sandbox' : 'Generate ' + cfg.days + '-day sandbox'}</button></section>
      ${d ? `<section class="aj-card"><h3>Current sandbox</h3><p class="aj-p">${d.days} days · ${esc((C.DEMO_SCENARIOS[d.scenario] || {}).label || d.scenario)} · ${d.start} → ${d.end}</p><p class="aj-small">${d.counts.habits} habits · ${d.counts.goals} goals · ${d.counts.todos} tasks · ${d.counts.plans} plans · ${d.counts.sessions} study sessions (with breaks)</p><div class="aj-chips"><button class="${S.mode === 'demo' ? 'on' : ''}" data-a="demo-use" data-v="demo">Browse demo pages</button><button class="${S.mode === 'real' ? 'on' : ''}" data-a="demo-use" data-v="real">Back to my journal</button></div><button class="aj-btn danger" data-a="demo-reset">Reset sandbox</button></section>${tm}` : '<section class="aj-card"><p class="aj-p">No sandbox yet. Generate one to flip through weeks and months of simulated pages. Manual editing works in the sandbox too.</p></section>'}</div>`;
  }
  function settingsView() {
    const s = E.settings(), meta = C.getMeta(E.stores.real), st = E.status;
    const names = { habits: 'Habits (Sheesh’s Lyf Pro)', goals: 'Goals (Sheesh’s Lyf Pro)', todos: 'To-do (Sheesh’s Lyf Pro)', plans: 'Plans (Sheesh’s Lyf Pro)', tracker: 'Tracker (Syllabus Tracker)', sessions: 'Study sessions (Re-Focus)' };
    const counts = { habits: Object.keys(meta.habits).length, goals: Object.keys(meta.goals).length, todos: Object.keys(meta.loc.todos).length, plans: Object.keys(meta.loc.plans).length, tracker: meta.tracker.chapters, sessions: Object.keys(meta.loc.sessions).length };
    const rows = Object.entries(names).map(([k, n]) => { const x = meta.sources[k]; return `<li><span>${n}</span><b class="${!x ? 'na' : x.ok ? 'ok' : 'bad'}">${!x ? 'not read yet' : x.ok ? counts[k] + ' records' : 'unavailable'}</b></li>`; }).join('');
    const zones = ['UTC', 'Asia/Kolkata', 'Asia/Dubai', 'Europe/London', 'Europe/Berlin', 'America/New_York', 'America/Los_Angeles', 'Asia/Singapore', 'Asia/Tokyo', 'Australia/Sydney'];
    return `<div class="aj-pad"><section class="aj-card"><h3>Date & time</h3><label class="aj-lbl">Timezone <input class="aj-input" list="ajtz" value="${esc(s.tz)}" data-a="set-tz"><datalist id="ajtz">${zones.map(z => `<option value="${z}">`).join('')}</datalist></label><label class="aj-lbl">Week starts on <select class="aj-input" data-a="set-ws"><option value="1" ${s.weekStart === 1 ? 'selected' : ''}>Monday</option><option value="0" ${s.weekStart === 0 ? 'selected' : ''}>Sunday</option></select></label><p class="aj-small">New days, weeks and months start at midnight in this timezone. Missed launches are caught up the next time the app opens.</p></section>
      <section class="aj-card"><h3>Connected sources</h3><ul class="aj-src">${rows}</ul><p class="aj-small">Read-only. Records you delete in a source app stay in past journal pages, marked as removed. Last update: ${st.lastRun ? new Date(st.lastRun).toLocaleString() : 'not yet'}${st.lastError ? ' · error: ' + esc(st.lastError) : ''}.</p><button class="aj-btn" data-a="run-now">Update now</button></section>
      <section class="aj-card"><h3>Sync & backup</h3><label class="aj-chk"><input type="checkbox" data-a="set-sync" ${s.autoSync ? 'checked' : ''}> Sync my manual page edits to the cloud</label><div class="aj-chips"><button data-a="sync-now">Sync now</button><button data-a="check">Check integrity</button><button data-a="export">Export JSON</button><label class="aj-file">Restore JSON<input type="file" accept="application/json" data-a="import"></label></div><p class="aj-small">Only your edits are synced; generated content is rebuilt from your data. The Personal Journal is separate and untouched. Included in full device backups.</p></section></div>`;
  }

  window.ShytphoneAutoJournal = { open, close, back, isOpen: () => S.open, _state: S };
})();
