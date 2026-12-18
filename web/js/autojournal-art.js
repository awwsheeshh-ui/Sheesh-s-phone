/*
 * Autonomous Journal - hand-drawn SVG renderer.
 *
 * Every journal element is drawn on its own as vector pen strokes (double-pass fine-liner,
 * wobble seeded by the element id so a page looks the same every time it is opened).
 * Nothing is a flattened image: each element stays individually selectable and editable.
 */
(function (global, factory) {
  const api = factory(global && global.AutoJournalCore ? global.AutoJournalCore : null);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (global) global.AutoJournalArt = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Core) {
  'use strict';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const f = n => Math.round(n * 10) / 10;
  const INK = '#2f3a46';
  const safeColor = c => (/^#[0-9a-f]{3,8}$/i.test(String(c || '')) ? c : INK);

  function prng(seed) { let a = 0; const s = String(seed); for (let i = 0; i < s.length; i++) a = (Math.imul(a ^ s.charCodeAt(i), 2654435761) + 0x9E3779B9) >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  const sgn = r => r() * 2 - 1;

  /** One slightly bent pen stroke (quadratic), drawn twice for a ballpoint/fine-liner overdraw. */
  function pen(x1, y1, x2, y2, r, o = {}) {
    const len = Math.hypot(x2 - x1, y2 - y1) || 1, amp = Math.min(2.2, 0.35 + len * 0.012) * (o.soft ? 0.5 : 1), nx = -(y2 - y1) / len, ny = (x2 - x1) / len;
    const d = (jx, jy, k) => { const mx = (x1 + x2) / 2 + nx * sgn(r) * amp * k, my = (y1 + y2) / 2 + ny * sgn(r) * amp * k; return 'M' + f(x1 + sgn(r) * jx) + ' ' + f(y1 + sgn(r) * jy) + ' Q' + f(mx) + ' ' + f(my) + ' ' + f(x2 + sgn(r) * jx) + ' ' + f(y2 + sgn(r) * jy); };
    const col = safeColor(o.color), w = o.sw || 1.4, dash = o.dash ? ' stroke-dasharray="' + (o.dash === true ? '5 5' : o.dash) + '"' : '';
    const second = len > 14 && !o.soft ? '<path d="' + d(0.7, 0.7, 1.4) + '" stroke="' + col + '" stroke-width="' + f(w * 0.55) + '" opacity=".45" fill="none"' + dash + '/>' : '';
    return '<path d="' + d(0.5, 0.5, 1) + '" stroke="' + col + '" stroke-width="' + w + '" fill="none" stroke-linecap="round"' + dash + '/>' + second;
  }
  /** Closed hand-drawn ellipse: wobbly radius, starts at a random angle and overshoots slightly. */
  function blob(cx, cy, rx, ry, r, over = 1.08) {
    const n = 14, a0 = r() * 6.28, pts = [];
    for (let i = 0; i <= n * over; i++) { const a = a0 + i / n * 6.2832, k = 1 + sgn(r) * 0.045 + (i > n ? 0.05 : 0); pts.push([cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k]); }
    let d = 'M' + f(pts[0][0]) + ' ' + f(pts[0][1]);
    for (let i = 0; i < pts.length - 1; i++) { const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)]; d += ' C' + f(p1[0] + (p2[0] - p0[0]) / 6) + ' ' + f(p1[1] + (p2[1] - p0[1]) / 6) + ' ' + f(p2[0] - (p3[0] - p1[0]) / 6) + ' ' + f(p2[1] - (p3[1] - p1[1]) / 6) + ' ' + f(p2[0]) + ' ' + f(p2[1]); }
    return d;
  }
  function roughRect(x, y, w, h, r, o) { return pen(x, y, x + w, y + sgn(r) * 1.2, r, o) + pen(x + w, y, x + w + sgn(r) * 1.2, y + h, r, o) + pen(x + w, y + h, x, y + h + sgn(r) * 1.2, r, o) + pen(x, y + h, x + sgn(r) * 1.2, y, r, o); }
  const norm = e => ({ x: Math.min(e.x, e.x + (e.w || 0)), y: Math.min(e.y, e.y + (e.h || 0)), w: Math.abs(e.w || 0), h: Math.abs(e.h || 0) });

  /* ------------------------------------------------------------------ doodles */
  // unit-square paths (0..1), stroke only unless a `fill` entry is given
  const DOODLES = {
    star: ['M.5 .08 L.62 .38 L.94 .4 L.69 .6 L.78 .92 L.5 .74 L.22 .92 L.31 .6 L.06 .4 L.38 .38 Z'],
    sparkle: ['M.5 .05 Q.54 .46 .95 .5 Q.54 .54 .5 .95 Q.46 .54 .05 .5 Q.46 .46 .5 .05 Z', 'M.84 .1 v.14 M.77 .17 h.14'],
    sun: ['M.5 .3 a.2 .2 0 1 0 .001 0 Z', 'M.5 .02 v.14 M.5 .84 v.14 M.02 .5 h.14 M.84 .5 h.14 M.16 .16 l.1 .1 M.74 .74 l.1 .1 M.84 .16 l-.1 .1 M.26 .74 l-.1 .1'],
    flower: ['M.5 .4 a.1 .1 0 1 0 .001 0 Z', 'M.5 .4 Q.35 .1 .5 .08 Q.65 .1 .5 .4 M.6 .5 Q.9 .35 .92 .5 Q.9 .65 .6 .5 M.5 .6 Q.65 .9 .5 .92 Q.35 .9 .5 .6 M.4 .5 Q.1 .65 .08 .5 Q.1 .35 .4 .5', 'M.5 .6 Q.52 .8 .46 .98'],
    leaf: ['M.12 .88 Q.1 .2 .88 .12 Q.9 .8 .12 .88 Z', 'M.12 .88 Q.45 .5 .78 .22'],
    heart: ['M.5 .88 C.1 .6 .05 .3 .26 .2 C.4 .14 .5 .26 .5 .32 C.5 .26 .6 .14 .74 .2 C.95 .3 .9 .6 .5 .88 Z'],
    cloud: ['M.22 .72 C.06 .72 .06 .46 .26 .46 C.26 .2 .62 .16 .66 .42 C.9 .38 .96 .72 .74 .72 Z'],
    coffee: ['M.18 .35 h.5 v.32 q0 .2 -.25 .2 q-.25 0 -.25 -.2 Z', 'M.68 .42 q.18 0 .18 .12 q0 .12 -.18 .12', 'M.32 .1 q.06 .08 0 .16 M.46 .1 q.06 .08 0 .16'],
    book: ['M.08 .2 Q.3 .12 .5 .24 Q.7 .12 .92 .2 V.8 Q.7 .72 .5 .84 Q.3 .72 .08 .8 Z', 'M.5 .24 V.84'],
    pencil: ['M.12 .88 L.18 .66 L.72 .12 L.88 .28 L.34 .82 Z', 'M.62 .22 L.78 .38'],
    arrow: ['M.06 .5 Q.5 .38 .88 .5 M.72 .34 L.9 .5 L.72 .66'],
    smile: ['M.5 .08 a.42 .42 0 1 0 .001 0 Z', 'M.34 .4 v.06 M.66 .4 v.06', 'M.3 .6 Q.5 .8 .7 .6'],
    moon: ['M.65 .1 A.4 .4 0 1 0 .9 .66 A.32 .32 0 0 1 .65 .1 Z'],
    check: ['M.12 .54 L.4 .82 L.9 .2']
  };
  const STICKER_KINDS = Object.keys(DOODLES);
  function doodle(e, r) {
    const paths = DOODLES[e.kind] || DOODLES.star, s = e.w || 40, col = safeColor(e.color), rot = sgn(r) * 5;
    return '<g transform="translate(' + f(e.x) + ' ' + f(e.y) + ') rotate(' + f(rot) + ' ' + f(s / 2) + ' ' + f(s / 2) + ') scale(' + f(s) + ')">' + paths.map((p, i) => '<path d="' + p + '" fill="' + (i === 0 && e.fillDoodle !== false && ['sun', 'flower', 'heart', 'cloud', 'star', 'leaf', 'moon', 'smile'].includes(e.kind) ? col + '33' : 'none') + '" stroke="' + col + '" stroke-width="' + f(1.5 / s) + '" stroke-linecap="round" stroke-linejoin="round"/>').join('') + '</g>';
  }

  /* -------------------------------------------------------------------- graphs */
  const niceMax = v => { if (v <= 0) return 1; const p = Math.pow(10, Math.floor(Math.log10(v))), m = v / p; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p; };
  function graph(e, r) {
    const x = e.x, y = e.y, w = Math.abs(e.w), h = Math.abs(e.h), series = Array.isArray(e.series) ? e.series : [], labels = Array.isArray(e.labels) ? e.labels : [];
    const tiny = !!e.tiny, padL = tiny ? 6 : 30, padB = tiny ? 8 : 24, padT = e.title ? 22 : (series.length > 1 ? 18 : 8), px = x + padL, pw = w - padL - 6, py = y + padT, ph = h - padT - padB;
    const all = series.flatMap(s => (s.values || []).map(Number).filter(Number.isFinite)), max = Number(e.max) > 0 ? Number(e.max) : niceMax(Math.max(0, ...all));
    let out = '';
    out += pen(px, py + ph, px + pw, py + ph, r, { sw: 1.5 }) + pen(px, py, px, py + ph, r, { sw: 1.5 });
    if (!tiny) { [0.5, 1].forEach(k => { out += pen(px, py + ph - ph * k, px + pw, py + ph - ph * k, r, { sw: 0.6, color: '#b9c0c7', dash: '2 4', soft: true }); out += '<text x="' + (px - 4) + '" y="' + f(py + ph - ph * k + 4) + '" class="aj-pen" font-size="10" text-anchor="end" fill="#5a6672">' + (Math.round(max * k * 10) / 10) + '</text>'; }); }
    if (e.title) out += '<text x="' + px + '" y="' + (y + 13) + '" class="aj-pen" font-size="12" fill="#5a6672">' + esc(e.title) + '</text>';
    const n = Math.max(labels.length, ...series.map(s => (s.values || []).length), 1), slot = pw / n;
    if (e.kind === 'line') {
      series.forEach((s, si) => {
        const pts = (s.values || []).map((v, i) => [px + slot * (i + 0.5), py + ph - ph * Math.min(1, (Number(v) || 0) / max)]), col = safeColor(s.color);
        if (!pts.length) return;
        let d = 'M' + f(pts[0][0]) + ' ' + f(pts[0][1]);
        for (let i = 1; i < pts.length; i++) { const mx = (pts[i - 1][0] + pts[i][0]) / 2; d += ' Q' + f(mx) + ' ' + f((pts[i - 1][1] + pts[i][1]) / 2 + sgn(r) * 1.2) + ' ' + f(pts[i][0]) + ' ' + f(pts[i][1]); }
        out += '<path d="' + d + '" fill="none" stroke="' + col + '" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>';
        if (pts.length <= 40) pts.forEach(p => { out += '<path d="' + blob(p[0], p[1], 2.6, 2.6, r, 1.05) + '" fill="' + col + '" stroke="' + col + '" stroke-width=".8"/>'; });
      });
    } else {
      const gw = Math.min(26, slot * 0.8) / Math.max(1, series.length);
      series.forEach((s, si) => (s.values || []).forEach((v, i) => {
        const val = Number(v) || 0, bh = ph * Math.min(1, val / max), bx = px + slot * i + (slot - gw * series.length) / 2 + gw * si, col = safeColor(s.color);
        if (bh < 0.5) return;
        out += '<path d="M' + f(bx) + ' ' + f(py + ph) + ' L' + f(bx + sgn(r) * 0.8) + ' ' + f(py + ph - bh) + ' L' + f(bx + gw - 1) + ' ' + f(py + ph - bh + sgn(r) * 0.8) + ' L' + f(bx + gw - 1) + ' ' + f(py + ph) + ' Z" fill="' + col + '" fill-opacity=".72" stroke="' + INK + '" stroke-width="1.1" stroke-linejoin="round"/>';
        for (let k = 4; k < bh; k += 5) out += '<path d="M' + f(bx + 1) + ' ' + f(py + ph - k) + ' L' + f(bx + gw - 2) + ' ' + f(py + ph - k - 3) + '" stroke="' + INK + '" stroke-width=".5" opacity=".28"/>';
        if (!tiny && gw >= 8) out += '<text x="' + f(bx + gw / 2) + '" y="' + f(py + ph - bh - 3) + '" class="aj-pen" font-size="10" text-anchor="middle" fill="' + INK + '">' + (Math.round(val * 10) / 10) + '</text>';
      }));
    }
    const step = Math.ceil(n / (tiny ? 3 : Math.max(4, Math.floor(pw / 34))));
    labels.forEach((l, i) => { if (i % step === 0 || (tiny && i === n - 1)) out += '<text x="' + f(px + slot * (i + 0.5)) + '" y="' + f(py + ph + (tiny ? 8 : 15)) + '" class="aj-pen" font-size="' + (tiny ? 8 : 10.5) + '" text-anchor="middle" fill="#5a6672">' + esc(l) + '</text>'; });
    if (series.length > 1 && !tiny) series.forEach((s, i) => { out += '<path d="M' + f(px + 10 + i * 92) + ' ' + (y + padT - 8) + ' h14" stroke="' + safeColor(s.color) + '" stroke-width="4" stroke-linecap="round"/><text x="' + f(px + 28 + i * 92) + '" y="' + (y + padT - 4) + '" class="aj-pen" font-size="10.5" fill="#5a6672">' + esc(s.name) + '</text>'; });
    return out;
  }

  /* ------------------------------------------------------------- element draw */
  function drawElement(e) {
    const r = prng(e.id), col = safeColor(e.color); let out = '';
    switch (e.t) {
      case 'text': {
        const size = e.size || 16, anchor = e.anchor || 'start', cls = e.font === 'head' ? 'aj-head' : e.font === 'hand' ? 'aj-hand' : 'aj-pen';
        const rot = e.rot != null ? e.rot : sgn(r) * 0.9;
        out += '<text x="' + f(e.x) + '" y="' + f(e.y) + '" class="' + cls + '" font-size="' + size + '" fill="' + col + '" text-anchor="' + anchor + '" transform="rotate(' + f(rot) + ' ' + f(e.x) + ' ' + f(e.y) + ')"' + (e.link ? ' data-link="' + esc(e.link) + '" style="cursor:pointer"' : '') + '>' + esc(e.text) + '</text>';
        if (e.strike) { const tw = textBox(e).w; const x0 = anchor === 'end' ? e.x - tw : anchor === 'middle' ? e.x - tw / 2 : e.x; out += pen(x0, e.y - size * 0.3, x0 + tw, e.y - size * 0.34, r, { color: col, sw: 1.2 }); }
        break;
      }
      case 'line': out += pen(e.x, e.y, e.x + e.w, e.y + e.h, r, { color: col, sw: e.sw || 1.4, dash: e.dash, soft: e.soft }); break;
      case 'rect': { const b = norm(e); out += (e.fill ? '<rect x="' + f(b.x) + '" y="' + f(b.y) + '" width="' + f(b.w) + '" height="' + f(b.h) + '" fill="' + safeColor(e.fill) + '" opacity=".35" rx="3"/>' : '') + roughRect(b.x, b.y, b.w, b.h, r, { color: col, sw: e.sw || 1.5, dash: e.dash }); break; }
      case 'circle': {
        const b = norm(e), cx = b.x + b.w / 2, cy = b.y + b.h / 2, rx = Math.max(1, b.w / 2), ry = Math.max(1, b.h / 2);
        if (e.fill) out += '<path d="' + blob(cx, cy, rx * 0.94, ry * 0.94, r, 1) + ' Z" fill="' + safeColor(e.fill) + '" fill-opacity="' + (e.state === 'off' ? 0.4 : 0.88) + '"/>';
        out += '<path d="' + blob(cx, cy, rx, ry, r) + '" fill="none" stroke="' + col + '" stroke-width="' + (e.sw || 1.4) + '" stroke-linecap="round"' + (e.dashed ? ' stroke-dasharray="2 3"' : '') + '/>';
        if (e.mark === 'x' && rx > 4) out += '<path d="M' + f(cx - rx * 0.4) + ' ' + f(cy - ry * 0.4) + ' L' + f(cx + rx * 0.4) + ' ' + f(cy + ry * 0.4) + ' M' + f(cx + rx * 0.4) + ' ' + f(cy - ry * 0.4) + ' L' + f(cx - rx * 0.4) + ' ' + f(cy + ry * 0.4) + '" stroke="#fffdf6" stroke-width="1.3" stroke-linecap="round"/>';
        break;
      }
      case 'check': {
        const b = norm(e);
        out += roughRect(b.x, b.y, b.w, b.h, r, { color: INK, sw: 1.4 });
        if (e.checked) out += '<path d="M' + f(b.x + b.w * 0.15) + ' ' + f(b.y + b.h * 0.55) + ' L' + f(b.x + b.w * 0.42) + ' ' + f(b.y + b.h * 0.85) + ' L' + f(b.x + b.w * 1.05) + ' ' + f(b.y - b.h * 0.12) + '" fill="none" stroke="' + col + '" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>';
        break;
      }
      case 'hl': { const b = norm(e); out += '<path d="M' + f(b.x) + ' ' + f(b.y + b.h * 0.1) + ' Q' + f(b.x + b.w / 2) + ' ' + f(b.y - 1) + ' ' + f(b.x + b.w) + ' ' + f(b.y + b.h * 0.2) + ' L' + f(b.x + b.w + 2) + ' ' + f(b.y + b.h) + ' Q' + f(b.x + b.w / 2) + ' ' + f(b.y + b.h + 2) + ' ' + f(b.x - 1) + ' ' + f(b.y + b.h * 0.9) + ' Z" fill="' + col + '" opacity=".6" style="mix-blend-mode:multiply"/>'; break; }
      case 'bar': {
        const b = norm(e); if (b.w < 0.5) break;
        out += '<path d="M' + f(b.x) + ' ' + f(b.y) + ' L' + f(b.x + b.w) + ' ' + f(b.y + sgn(r)) + ' L' + f(b.x + b.w + sgn(r)) + ' ' + f(b.y + b.h) + ' L' + f(b.x) + ' ' + f(b.y + b.h + sgn(r)) + ' Z" fill="' + col + '" fill-opacity="' + (e.solid ? 0.9 : 0.7) + '" stroke="' + INK + '" stroke-width="' + (e.solid ? 0.8 : 1.1) + '" stroke-linejoin="round"/>';
        if (e.hatch) for (let k = 5; k < b.w + b.h; k += 6) { const x1 = b.x + Math.min(k, b.w), y1 = b.y + Math.max(0, k - b.w), x0 = b.x + Math.max(0, k - b.h), y0 = b.y + Math.min(k, b.h); out += '<path d="M' + f(x1) + ' ' + f(y1) + ' L' + f(x0) + ' ' + f(y0) + '" stroke="' + INK + '" stroke-width=".5" opacity=".3"/>'; }
        break;
      }
      case 'progress': {
        const b = norm(e), p = Math.max(0, Math.min(100, Number(e.pct) || 0)), fw = b.w * p / 100;
        out += roughRect(b.x, b.y, b.w, b.h, r, { color: INK, sw: 1.3 });
        if (fw > 1) { out += '<path d="M' + f(b.x + 1) + ' ' + f(b.y + 1) + ' L' + f(b.x + fw) + ' ' + f(b.y + 1) + ' L' + f(b.x + fw) + ' ' + f(b.y + b.h - 1) + ' L' + f(b.x + 1) + ' ' + f(b.y + b.h - 1) + ' Z" fill="' + col + '" fill-opacity=".72"/>'; for (let k = 4; k < fw; k += 5) out += '<path d="M' + f(b.x + k) + ' ' + f(b.y + b.h - 1) + ' L' + f(b.x + k + b.h * 0.6) + ' ' + f(b.y + 1) + '" stroke="' + INK + '" stroke-width=".5" opacity=".3"/>'; }
        break;
      }
      case 'doodle': out += doodle(e, r); break;
      case 'graph': out += graph(e, r); break;
      case 'stroke': {
        const pts = Array.isArray(e.pts) ? e.pts : []; if (pts.length < 2) { if (pts[0]) out += '<circle cx="' + pts[0][0] + '" cy="' + pts[0][1] + '" r="' + (e.sw || 2.4) / 2 + '" fill="' + col + '"/>'; break; }
        let d = 'M' + f(pts[0][0]) + ' ' + f(pts[0][1]); for (let i = 1; i < pts.length - 1; i++) d += ' Q' + f(pts[i][0]) + ' ' + f(pts[i][1]) + ' ' + f((pts[i][0] + pts[i + 1][0]) / 2) + ' ' + f((pts[i][1] + pts[i + 1][1]) / 2); d += ' L' + f(pts[pts.length - 1][0]) + ' ' + f(pts[pts.length - 1][1]);
        out += '<path d="' + d + '" fill="none" stroke="' + col + '" stroke-width="' + (e.sw || 2.4) + '" stroke-linecap="round" stroke-linejoin="round"' + (e.hl ? ' opacity=".5"' : '') + '/>'; break;
      }
      case 'table': {
        const b = norm(e), rows = Math.max(1, e.rows | 0), cols = Math.max(1, e.cols | 0), cw = b.w / cols, ch = b.h / rows;
        out += roughRect(b.x, b.y, b.w, b.h, r, { color: col, sw: 1.6 });
        for (let i = 1; i < rows; i++) out += pen(b.x, b.y + ch * i, b.x + b.w, b.y + ch * i, r, { color: col, sw: 1.1 });
        for (let j = 1; j < cols; j++) out += pen(b.x + cw * j, b.y, b.x + cw * j, b.y + b.h, r, { color: col, sw: 1.1 });
        const fs = Math.max(9, Math.min(15, ch * 0.45));
        for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) { const t = (e.cells && e.cells[i] && e.cells[i][j]) || ''; if (t) out += '<text x="' + f(b.x + cw * j + 6) + '" y="' + f(b.y + ch * i + ch * 0.65) + '" class="aj-pen" font-size="' + fs + '" fill="' + INK + '">' + esc(String(t).slice(0, Math.max(2, Math.floor(cw / (fs * 0.5))))) + '</text>'; }
        break;
      }
      default: break;
    }
    return out;
  }
  function textBox(e) { const size = e.size || 16; const w = Math.max(8, String(e.text || '').length * size * (e.font === 'head' ? 0.5 : 0.47)); return { w, h: size }; }
  /** Bounding box used for hit-testing and selection handles. */
  function bbox(e) {
    if (e.t === 'text') { const t = textBox(e), x = e.anchor === 'end' ? e.x - t.w : e.anchor === 'middle' ? e.x - t.w / 2 : e.x; return { x, y: e.y - t.h * 0.85, w: t.w, h: t.h * 1.15 }; }
    if (e.t === 'stroke') { const p = e.pts || [[0, 0]], xs = p.map(a => a[0]), ys = p.map(a => a[1]); const x = Math.min(...xs), y = Math.min(...ys); return { x, y, w: Math.max(6, Math.max(...xs) - x), h: Math.max(6, Math.max(...ys) - y) }; }
    const b = norm(e); return { x: b.x, y: b.y, w: Math.max(6, b.w), h: Math.max(6, b.h) };
  }
  function render(e) {
    const bb = bbox(e);
    return '<g class="aj-el' + (e.user ? ' aj-user' : '') + (e.userMod ? ' aj-mod' : '') + '" data-id="' + esc(e.id) + '">' + drawElement(e) + '<rect class="aj-hit" x="' + f(bb.x - 2) + '" y="' + f(bb.y - 2) + '" width="' + f(bb.w + 4) + '" height="' + f(bb.h + 4) + '" fill="transparent"/></g>';
  }
  /** Reusable paper: dotted grid / lined / graph skins as an SVG pattern. */
  function paperDefs(skin) {
    const dot = '<pattern id="aj-dots" width="20" height="20" patternUnits="userSpaceOnUse"><circle cx="10" cy="10" r="1.1" fill="#b9ad98"/></pattern>';
    const grid = '<pattern id="aj-grid" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M20 0H0V20" fill="none" stroke="#c9d4dc" stroke-width=".6"/></pattern>';
    const lined = '<pattern id="aj-lined" width="20" height="24" patternUnits="userSpaceOnUse"><path d="M0 23.5H20" stroke="#d4c9b4" stroke-width=".7"/></pattern>';
    return '<defs>' + dot + grid + lined + '</defs>';
  }
  function paper(skin, w, h) {
    const pat = skin === 'study' ? 'aj-grid' : skin === 'week' ? 'aj-lined' : 'aj-dots';
    return '<rect width="' + w + '" height="' + h + '" fill="' + (skin === 'study' ? '#f6f8f7' : '#fbf6ea') + '"/><rect width="' + w + '" height="' + h + '" fill="url(#' + pat + ')"/>';
  }
  return { render, bbox, paperDefs, paper, STICKER_KINDS, textBox, esc, prng };
});
