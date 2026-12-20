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
