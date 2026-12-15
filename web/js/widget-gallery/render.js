/*
 * Widget Gallery V2 — Widget Renderer (core + independent widgets).
 *
 * `R.html(cfg, ctx)` returns the markup of ANY widget. The very same function draws
 * gallery cards, the editor's live preview and home-screen widgets, so what you preview is
 * what you install.
 *
 * Fitting model (why nothing is cropped):
 *  - The host element is a size container (`container-type: size`) with the real aspect
 *    ratio of the widget size (see registry.SIZES).
 *  - All lengths are "units": 1 unit = 1cqmin × fontScale × sizeScale. The widget height is
 *    always 100cqmin, so the vertical budget in units is `c.H = 100 / (fontScale × k)` and the
 *    horizontal budget `c.W = c.H × aspect`. Designs measure their content in units and pick
 *    how many rows / items fit (`fitList`), they do not rely on overflow:hidden.
 *  - Each size gets its own layout: small = glanceable, medium = wide row layout,
 *    large = denser, with more rows.
 */
(function (root) {
  'use strict';
  const WG = root.WidgetGallery = root.WidgetGallery || {};
  const { engine, time, registry } = WG;

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = n => String(Math.round(n * 100) / 100);
  /** A length in design units. */
  const U = n => 'calc(var(--gw-u)*' + num(n) + ')';
  const FS = n => 'font-size:' + U(n) + ';';
  const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
  const R = { designs: {}, flush: {}, esc, U, FS, clamp };
  WG.render = R;
  let uidCounter = 0;

  /* ------------------------------------------------------------ svg / ui helpers */
  const ring = (pct, o) => {
    o = o || {}; const r = o.r || 42, sw = o.sw || 9, c = 50, p = clamp(+pct || 0, 0, 100);
    return '<svg viewBox="0 0 100 100" class="gw-svg" aria-hidden="true"><circle cx="50" cy="50" r="' + r + '" fill="none" stroke="' + (o.track || 'var(--gw-faint)') + '" stroke-width="' + sw + '"/>' +
      '<circle class="gw-arc' + (o.anim ? ' anim' : '') + '" cx="50" cy="50" r="' + r + '" fill="none" stroke="' + (o.color || 'var(--gw-prog)') + '" stroke-width="' + sw + '" stroke-linecap="' + (o.cap || 'round') + '" pathLength="100" stroke-dasharray="' + p.toFixed(2) + ' 100" transform="rotate(-90 50 50)"/></svg>';
  };
  const bar = (pct, o) => {
    o = o || {};
    return '<i class="gw-bar" style="height:' + U(o.h || 1.8) + ';background:' + (o.track || 'var(--gw-faint)') + '"><b class="' + (o.anim ? 'anim' : '') + '" style="width:' + clamp(+pct || 0, 0, 100).toFixed(1) + '%;background:' + (o.color || 'var(--gw-prog)') + '"></b></i>';
  };
  const check = (done, o) => {
    o = o || {}; const s = o.size || 5.2;
    return '<i class="gw-check' + (done ? ' on' : '') + '" style="width:' + U(s) + ';height:' + U(s) + ';' + (o.style || '') + '">' + (done ? '<svg viewBox="0 0 12 12" width="100%" height="100%"><path d="M2.6 6.4l2.3 2.3 4.5-5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>' : '') + '</i>';
  };
  const ico = (path, extra) => '<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + path + (extra || '') + '</svg>';
  const ICONS = {
    plus: ico('<path d="M12 5v14M5 12h14"/>'),
    refresh: ico('<path d="M4.5 12a7.5 7.5 0 0 1 12.9-5.2L20 9"/><path d="M20 4v5h-5"/><path d="M19.5 12a7.5 7.5 0 0 1-12.9 5.2L4 15"/><path d="M4 20v-5h5"/>'),
    gear: ico('<path d="M12 3l7.8 4.5v9L12 21l-7.8-4.5v-9z"/><circle cx="12" cy="12" r="2.8"/>'),
    heart: on => '<svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-7.5-10A4.4 4.4 0 0 1 12 7.7a4.4 4.4 0 0 1 7.5 2.8c0 5.4-7.5 10-7.5 10z" fill="' + (on ? 'currentColor' : 'none') + '" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
    flame: '<svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true"><path d="M12 21c-3.9 0-6.5-2.6-6.5-6.2 0-3 2-4.7 3.2-6.4.5 1.2 1.2 1.9 1.9 2.2C10.2 7.6 11.2 5 13.4 3c.2 3.2 5.1 5.2 5.1 11.6C18.5 18.3 15.9 21 12 21z" fill="currentColor"/></svg>',
    trophy: ico('<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 20h7"/>')
  };
  /** A header / toolbar action. `data-gw` is handled by the runtime (works in the app and on the home screen). */
  const hit = (act, inner, o) => {
    o = o || {};
    return '<button type="button" class="gw-hit' + (o.cls ? ' ' + o.cls : '') + '" data-gw="' + act + '" data-id="' + esc(o.id || '') + '" aria-label="' + esc(o.label || act) + '" style="' + (o.style || '') + '">' + inner + '</button>';
  };
  const empty = (msg, sub, c) => '<div class="gw-empty"><b style="' + FS(7) + '">' + esc(msg) + '</b><span style="' + FS(4.8) + '">' + esc(sub || '') + '</span></div>';
  /** How many entries of `items` fit in `avail` units, given `hfn(item)` (unit height incl. gap). */
  function fitList(items, avail, hfn) {
    let used = 0, n = 0;
    for (const it of items) { const h = hfn(it); if (used + h > avail + 0.01) break; used += h; n++; }
    return { count: n, used };
  }
  R.h = { ring, bar, check, ico, ICONS, hit, empty };
  R.fitList = fitList;
  R.rows = (c, a, b, d) => ({ small: a, medium: b, large: d }[c.size]);

  /* ------------------------------------------------------------ countdown */
  function cdItems(c) {
    const o = c.o, start = '';
    const items = (o.countdowns || []).map(x => Object.assign({ x }, time.countdown(x.date, c.now, start || (c.cfg.createdAt || ''))));
    const valid = items.filter(i => i.valid);
    const upcoming = valid.filter(i => !i.past).sort((a, b) => a.target - b.target);
    const primary = o.auto ? (upcoming[0] || valid[0] || items[0]) : items[0];
    const others = (o.auto ? upcoming : valid).filter(i => i !== primary);
    return { primary, others, items };
  }
  function cdValue(c, it) {
    const o = c.o; if (!it || !it.valid) return { big: '—', unit: 'set a date', short: '—' };
    if (it.today) return { big: o.doneText || 'Today!', unit: '', short: '0', done: true };
    const unitWord = it.days === 1 ? 'day' : 'days';
    const useWeeks = o.unit === 'weeks' || (o.unit === 'auto' && it.days >= 60);
    const suffix = it.past ? (o.unitLabel ? o.unitLabel : unitWord + ' ago') : (o.unitLabel || unitWord + ' left');
    if (useWeeks && it.days >= 7) return { big: it.weeks + 'w' + (it.rest ? ' ' + it.rest + 'd' : ''), unit: it.past ? 'ago' : 'left', short: it.days + '' };
    return { big: String(it.days), unit: suffix, short: String(it.days) };
  }
  const cdDate = (c, it) => it && it.valid ? time.formatDate(it.target, time.COUNTDOWN_DATE[c.o.dateFormat] || time.COUNTDOWN_DATE.long) + (/T\d\d:\d\d/.test(it.x.date) && it.x.date.slice(11, 16) !== '00:00' ? ' · ' + it.x.date.slice(11, 16) : '') : '';
  const cdTitle = it => esc((it && it.x && it.x.title) || '');
  const ell = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;';
  const bigFit = (len, c, maxH) => Math.min(maxH, c.aw / (Math.max(1, len) * 0.6));

  R.designs['countdown.minimal'] = c => {
    const { primary: p, others } = cdItems(c), v = cdValue(c, p);
    const len = v.done ? v.big.length * 1.1 : v.big.length;
    const f = c.size === 'large' ? Math.min(40, bigFit(len, c, 40)) : Math.min(v.done ? 26 : 44, bigFit(len, c, 46));
    const list = c.size === 'large' ? others.slice(0, 3) : [];
    return '<div class="gw-col" style="height:100%;justify-content:space-between">' +
      (c.o.showTitle ? '<div style="' + FS(4.8) + 'letter-spacing:.14em;text-transform:uppercase;color:var(--gw-muted);' + ell + '">' + cdTitle(p) + '</div>' : '<div></div>') +
      '<div><div style="' + FS(f) + 'line-height:.9;letter-spacing:-.04em;font-weight:var(--gw-fw)">' + esc(v.big) + '</div>' +
      (c.o.showLabel && v.unit ? '<div style="' + FS(5.6) + 'color:var(--gw-muted);margin-top:' + U(1.2) + '">' + esc(v.unit) + '</div>' : '') +
      (c.o.showDate && p ? '<div style="' + FS(4.6) + 'color:var(--gw-muted);margin-top:' + U(.8) + ';' + ell + '">' + esc(cdDate(c, p)) + '</div>' : '') + '</div>' +
      (list.length ? '<div class="gw-col" style="gap:' + U(1.4) + ';border-top:1px solid var(--gw-faint);padding-top:' + U(2) + '">' + list.map(i => { const w = cdValue(c, i); return '<div class="gw-row" style="justify-content:space-between;' + FS(5) + '"><span style="' + ell + '">' + cdTitle(i) + '</span><b>' + esc(w.big) + '</b></div>'; }).join('') + '</div>' : '') + '</div>';
  };
  R.designs['countdown.circle'] = c => {
    const { primary: p, others } = cdItems(c), v = cdValue(c, p), wide = c.size === 'medium';
    const pct = p && p.valid ? (p.past || p.today ? 100 : Math.max(3, p.pct * 100)) : 0;
    // Responsive typography: the number is sized from the ring (shared with the Android renderer).
    const text0 = String(v.done ? v.big : v.short);
    const m = registry.circleMetrics(c.size, c.W, c.H, c.pad, { showTitle: !!c.o.showTitle, showLabel: !!c.o.showLabel, digits: text0.length, done: !!v.done });
    const unit = p && p.days === 1 ? 'day' : 'days';
    const inner = '<div class="gw-center" style="position:absolute;inset:0;flex-direction:column"><b style="' + FS(m.numF) + 'line-height:1;letter-spacing:-.02em;font-weight:800;white-space:nowrap">' + esc(text0) + '</b>' +
      (m.showUnit ? '<span style="' + FS(m.unitF) + 'line-height:1;margin-top:' + U(m.gap) + ';color:var(--gw-muted)">' + unit + '</span>' : '') + '</div>';
    const circle = '<div style="position:relative;flex:none;width:' + U(m.dia) + ';height:' + U(m.dia) + '">' + ring(pct, { r: m.ringR * 100, sw: m.ringSw * 100, color: 'var(--gw-prog)', anim: c.anim }) + inner + '</div>';
    const showDate = c.o.showDate && p && c.size !== 'small';
    const text = '<div class="gw-col" style="min-width:0;flex:' + (wide ? '1' : 'none') + ';max-width:100%;gap:' + U(1.4) + ';align-items:' + (wide ? 'flex-start' : 'center') + ';text-align:' + (wide ? 'left' : 'center') + '">' +
      (c.o.showTitle ? '<b style="' + FS(m.titleF) + 'line-height:1.1;' + ell + 'max-width:100%">' + cdTitle(p) + '</b>' : '') +
      (showDate ? '<span style="' + FS(m.dateF) + 'color:var(--gw-muted);max-width:100%;' + (wide ? '' : ell) + '">' + esc(cdDate(c, p)) + '</span>' : '') +
      (wide && c.o.showLabel && !v.done ? '<span class="gw-chip" style="' + FS(4.6) + '">' + esc(v.big + ' ' + v.unit) + '</span>' : '') + '</div>';
    return '<div class="gw-' + (wide ? 'row' : 'col') + ' gw-center" style="height:100%;gap:' + U(wide ? 7 : 2) + '">' + circle + (c.size === 'small' && !c.o.showTitle ? '' : text) + '</div>';
  };
  R.designs['countdown.card'] = c => {
    const { primary: p, others } = cdItems(c), v = cdValue(c, p);
    const pct = p && p.valid ? (p.past || p.today ? 100 : p.pct * 100) : 0;
    const list = c.size === 'large' ? others.slice(0, 3) : [];
    return '<div class="gw-col" style="height:100%;gap:' + U(1.8) + '">' +
      '<div class="gw-row" style="justify-content:space-between;align-items:baseline;gap:' + U(2) + '">' + (c.o.showTitle ? '<b style="' + FS(c.size === 'small' ? 6 : 7.4) + ell + '">' + cdTitle(p) + '</b>' : '<span></span>') + (p && p.valid && !p.today && p.days >= 7 && c.size !== 'small' ? '<span class="gw-chip" style="' + FS(4) + '">' + p.weeks + ' wk ' + p.rest + ' d</span>' : '') + '</div>' +
      '<div class="gw-row" style="align-items:baseline;gap:' + U(2) + '"><span style="' + FS(v.done ? 12 : c.size === 'small' ? 21 : 26) + 'line-height:1;color:var(--gw-accent);font-weight:700;letter-spacing:-.02em">' + esc(v.big) + '</span>' + (c.o.showLabel && v.unit ? '<span style="' + FS(5) + 'color:var(--gw-muted)">' + esc(v.unit) + '</span>' : '') + '</div>' +
      (c.o.showDate && p ? '<div style="' + FS(4.8) + 'color:var(--gw-muted);font-style:italic;' + ell + '">' + esc(cdDate(c, p)) + '</div>' : '') +
      '<div style="margin-top:auto">' + bar(pct, { h: 1.8, anim: c.anim }) + '</div>' +
      (list.length ? '<div class="gw-col" style="gap:' + U(1.2) + ';margin-top:' + U(1.4) + '">' + list.map(i => '<div class="gw-row" style="justify-content:space-between;' + FS(4.8) + 'border-top:1px solid var(--gw-faint);padding-top:' + U(1.2) + '"><span style="' + ell + '">' + cdTitle(i) + '</span><b style="color:var(--gw-accent)">' + esc(cdValue(c, i).big) + '</b></div>').join('') + '</div>' : '') + '</div>';
  };
  R.designs['countdown.calendar'] = c => {
    const { primary: p, others } = cdItems(c), v = cdValue(c, p), t = p && p.valid ? p.target : null;
    const pw = c.size === 'small' ? 40 : 38, ph = Math.min(c.ah - 2, c.size === 'small' ? 48 : 56);
    const page = '<div class="gw-col" style="flex:none;width:' + U(pw) + ';height:' + U(ph) + ';border-radius:' + U(4.5) + ';overflow:hidden;box-shadow:0 0 0 1px var(--gw-faint),0 ' + U(1) + ' ' + U(2.4) + ' rgba(0,0,0,.14);background:var(--gw-bg-solid)">' +
      '<div class="gw-center" style="background:var(--gw-primary);color:var(--gw-onprimary);' + FS(4.6) + 'letter-spacing:.12em;padding:' + U(1.6) + ' 0;text-transform:uppercase">' + (t ? time.MONTH_NAMES[t.getMonth()].slice(0, 3) : '---') + '</div>' +
      '<div class="gw-center" style="flex:1;flex-direction:column"><b style="' + FS(c.size === 'small' ? 19 : 22) + 'line-height:1">' + (t ? t.getDate() : '–') + '</b><span style="' + FS(3.8) + 'color:var(--gw-muted);text-transform:uppercase">' + (t ? time.DAY_NAMES[t.getDay()].slice(0, 3) : '') + '</span></div></div>';
    const info = '<div class="gw-col" style="min-width:0;flex:1;justify-content:center;gap:' + U(1) + '">' +
      (c.o.showTitle ? '<b style="' + FS(6.6) + ell + '">' + cdTitle(p) + '</b>' : '') +
      '<div style="' + FS(v.done ? 9 : c.size === 'small' ? 11 : 15) + 'line-height:1;color:var(--gw-accent);font-weight:800">' + esc(v.big) + (c.o.showLabel && v.unit ? '<span style="' + FS(4.8) + 'color:var(--gw-muted);margin-left:' + U(1.6) + ';font-weight:600">' + esc(v.unit) + '</span>' : '') + '</div>' +
      (c.o.showDate && t && c.size !== 'small' ? '<span style="' + FS(4.4) + 'color:var(--gw-muted);' + ell + '">' + esc(cdDate(c, p)) + '</span>' : '') + '</div>';
    const list = c.size === 'large' && others.length ? '<div class="gw-col" style="gap:' + U(1.4) + ';margin-top:' + U(3) + ';border-top:1px dashed var(--gw-faint);padding-top:' + U(2.4) + '">' + others.slice(0, 3).map(i => '<div class="gw-row" style="justify-content:space-between;' + FS(5) + '"><span style="' + ell + '">' + cdTitle(i) + '</span><b>' + esc(cdValue(c, i).big) + ' <small style="font-weight:500;color:var(--gw-muted)">' + esc(cdValue(c, i).unit) + '</small></b></div>').join('') + '</div>' : '';
    return '<div class="gw-col" style="height:100%;justify-content:center"><div class="gw-row" style="gap:' + U(5) + ';align-items:center">' + page + info + '</div>' + list + '</div>';
  };
  R.designs['countdown.stack'] = c => {
    const { primary, others, items } = cdItems(c), all = [primary].concat(others).filter(Boolean);
    const rowH = 14, head = 9, avail = c.ah - head, n = Math.max(1, Math.min(all.length, Math.floor(avail / rowH)));
    return '<div class="gw-col" style="height:100%;gap:' + U(1.6) + '"><div class="gw-row" style="justify-content:space-between;align-items:center;height:' + U(head - 1.6) + '"><b style="' + FS(5) + 'letter-spacing:.14em;text-transform:uppercase;color:var(--gw-muted)">Upcoming</b><span style="' + FS(4.4) + 'color:var(--gw-muted)">' + items.filter(i => i.valid && !i.past).length + ' events</span></div>' +
      '<div class="gw-col" style="gap:' + U(1.6) + '">' + all.slice(0, n).map(i => { const w = cdValue(c, i); return '<div class="gw-row" style="height:' + U(rowH - 1.6) + ';align-items:center;gap:' + U(3) + ';background:var(--gw-faint);border-radius:' + U(4) + ';padding:0 ' + U(3.4) + '"><div class="gw-col" style="flex:1;min-width:0"><b style="' + FS(6.2) + ell + '">' + cdTitle(i) + '</b>' + (c.o.showDate ? '<span style="' + FS(4) + 'color:var(--gw-muted);' + ell + '">' + esc(cdDate(c, i)) + '</span>' : '') + '</div><span class="gw-chip solid" style="' + FS(5.4) + '">' + esc(w.done ? w.big : w.big + (w.unit ? ' ' + w.unit.replace(' left', '') : '')) + '</span></div>'; }).join('') + '</div></div>';
  };

  /* ------------------------------------------------------------ analog clock */
  const ROMAN = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
  function analogSvg(c, sizeCss) {
    const o = c.o, s = c.s, now = c.now, id = 'gwc' + (++uidCounter);
    const text = s.text, dial = o.dialColor || (engine.luminance(s.bg) > .4 ? '#ffffff' : '#ffffff14');
    const bezelC = o.bezelColor || s.primary, hand = o.handColor || text, sec = o.secondColor || s.accent;
    const hw = (o.handWidth || 100) / 100, bez = o.bezel * 1.5;
    const sq = o.shape === 'squircle';
    const hrs = now.getHours() % 12, min = now.getMinutes(), sc = now.getSeconds(), ms = now.getMilliseconds();
    const aH = (hrs + min / 60) * 30, aM = (min + sc / 60) * 6, aS = (o.sweep ? sc + ms / 1000 : sc) * 6;
    const rim = 100 - bez / 2 - 1;
    const face = sq ? '<rect x="' + (100 - rim) + '" y="' + (100 - rim) + '" width="' + rim * 2 + '" height="' + rim * 2 + '" rx="' + rim * 0.42 + '"' : '<circle cx="100" cy="100" r="' + rim + '"';
    let defs = '', fill = dial;
    if (o.dialFill === 'gradient') { defs = '<radialGradient id="' + id + 'g" cx="40%" cy="35%" r="75%"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset="1" stop-color="#000" stop-opacity=".16"/></radialGradient>'; }
    let g = '<defs>' + defs + '</defs>' + face + ' fill="' + fill + '" stroke="' + (bez ? bezelC : 'none') + '" stroke-width="' + bez + '"/>';
    if (o.dialFill === 'gradient') g += face + ' fill="url(#' + id + 'g)"/>';
    if (o.dialFill === 'sunburst') { for (let i = 0; i < 60; i += 2) g += '<path d="M100 100L' + (100 + 120 * Math.sin(i * Math.PI / 30)).toFixed(1) + ' ' + (100 - 120 * Math.cos(i * Math.PI / 30)).toFixed(1) + 'L' + (100 + 120 * Math.sin((i + 1) * Math.PI / 30)).toFixed(1) + ' ' + (100 - 120 * Math.cos((i + 1) * Math.PI / 30)).toFixed(1) + 'Z" fill="' + text + '" opacity=".05" clip-path="url(#' + id + 'c)"/>'; g = g.replace('<defs>', '<defs><clipPath id="' + id + 'c">' + face + '/></clipPath>'); }
    const lineMarks = o.markers === 'lines', mk = o.markers;
    if (o.minuteTicks && mk !== 'none') for (let i = 0; i < 60; i++) { if (i % 5 === 0 && mk !== 'dots' && mk !== 'none' && lineMarks) continue; const a = i * 6; g += '<line x1="100" y1="' + (100 - rim + bez / 2 + 4) + '" x2="100" y2="' + (100 - rim + bez / 2 + 8.5) + '" stroke="' + text + '" stroke-opacity=".38" stroke-width="1.2" transform="rotate(' + a + ' 100 100)"/>'; }
    for (let i = 0; i < 12; i++) {
      const a = i * 30, r0 = rim - bez / 2 - 4;
      if (mk === 'lines') g += '<line x1="100" y1="' + (100 - r0) + '" x2="100" y2="' + (100 - r0 + (i % 3 === 0 ? 15 : 10)) + '" stroke="' + (i % 3 === 0 ? s.primary : text) + '" stroke-width="' + (i % 3 === 0 ? 4.2 : 2.8) + '" stroke-linecap="round" transform="rotate(' + a + ' 100 100)"/>';
      else if (mk === 'dots') g += '<circle cx="100" cy="' + (100 - r0 + 6) + '" r="' + (i % 3 === 0 ? 4.6 : 3) + '" fill="' + (i % 3 === 0 ? s.primary : text) + '" transform="rotate(' + a + ' 100 100)"/>';
      else if (mk === 'numerals' || mk === 'roman') {
        const rr = r0 - 14, x = 100 + rr * Math.sin(a * Math.PI / 180), y = 100 - rr * Math.cos(a * Math.PI / 180), t = mk === 'roman' ? ROMAN[i] : String(i || 12);
        g += '<text x="' + x.toFixed(1) + '" y="' + (y + (mk === 'roman' ? 5.5 : 8)).toFixed(1) + '" text-anchor="middle" font-size="' + (mk === 'roman' ? 17 : 26) + '" font-weight="' + (mk === 'roman' ? 600 : 800) + '" fill="' + (i % 3 === 0 && mk === 'numerals' ? text : text) + '" font-family="var(--gw-font)">' + t + '</text>';
      }
    }
    if (o.showLabel && o.label) g += '<text x="100" y="' + (mk === 'numerals' ? 72 : 66) + '" text-anchor="middle" font-size="12" letter-spacing="2.4" fill="' + text + '" opacity=".6" font-family="var(--gw-font)">' + esc(o.label.toUpperCase()) + '</text>';
    const showFaceDate = o.showDate && c.size !== 'medium';
    if (showFaceDate) { const dt = time.formatDate(now, time.DATE_PRESETS[o.dateFormat] || o.dateFormat).toUpperCase(); g += '<rect x="' + (100 - 4 - dt.length * 4.6) + '" y="126" width="' + (8 + dt.length * 9.2) + '" height="22" rx="6" fill="' + text + '" opacity=".1"/><text x="100" y="141.5" text-anchor="middle" font-size="14" font-weight="700" fill="' + text + '" font-family="var(--gw-font)">' + esc(dt) + '</text>'; }
    const W = (n) => n * hw;
    const rot = (a, inner) => '<g transform="rotate(' + a.toFixed(2) + ' 100 100)">' + inner + '</g>';
    const hs = o.handStyle;
    const hourHand = hs === 'slim' ? '<line x1="100" y1="108" x2="100" y2="56" stroke="' + hand + '" stroke-width="' + W(3.4) + '" stroke-linecap="round"/>'
      : hs === 'bold' ? '<line x1="100" y1="106" x2="100" y2="58" stroke="' + hand + '" stroke-width="' + W(10) + '" stroke-linecap="round"/>'
      : hs === 'baton' ? '<rect x="' + (100 - W(5)) + '" y="52" width="' + W(10) + '" height="56" rx="2" fill="' + hand + '"/><rect x="' + (100 - W(2.4)) + '" y="58" width="' + W(4.8) + '" height="30" rx="1.5" fill="' + s.accent + '" opacity=".85"/>'
      : '<path d="M' + (100 - W(5.5)) + ' 110 L100 ' + 50 + ' L' + (100 + W(5.5)) + ' 110 Z" fill="' + hand + '"/>';
    const minHand = hs === 'slim' ? '<line x1="100" y1="112" x2="100" y2="26" stroke="' + hand + '" stroke-width="' + W(2.6) + '" stroke-linecap="round"/>'
      : hs === 'bold' ? '<line x1="100" y1="110" x2="100" y2="30" stroke="' + hand + '" stroke-width="' + W(7) + '" stroke-linecap="round"/>'
      : hs === 'baton' ? '<rect x="' + (100 - W(3.6)) + '" y="26" width="' + W(7.2) + '" height="86" rx="2" fill="' + hand + '"/><rect x="' + (100 - W(1.6)) + '" y="32" width="' + W(3.2) + '" height="54" rx="1" fill="' + s.accent + '" opacity=".85"/>'
      : '<path d="M' + (100 - W(3.6)) + ' 112 L100 24 L' + (100 + W(3.6)) + ' 112 Z" fill="' + hand + '"/>';
    g += rot(aH, hourHand) + rot(aM, minHand);
    if (o.showSeconds) g += (o.sweep ? '<g style="transform-origin:100px 100px;animation:gw-rot 60s linear infinite;animation-delay:-' + (sc + ms / 1000).toFixed(2) + 's">' : '<g transform="rotate(' + aS.toFixed(1) + ' 100 100)">') + '<line x1="100" y1="122" x2="100" y2="22" stroke="' + sec + '" stroke-width="' + W(1.8) + '" stroke-linecap="round"/><circle cx="100" cy="100" r="' + W(4.6) + '" fill="' + sec + '"/></g>';
    g += '<circle cx="100" cy="100" r="' + (hs === 'bold' ? 6.5 : 4.4) + '" fill="' + (o.showSeconds ? sec : hand) + '"/><circle cx="100" cy="100" r="1.8" fill="' + dial + '"/>';
    return '<svg viewBox="0 0 200 200" class="gw-clock" role="img" aria-label="Analog clock showing ' + esc((tp => tp.hh + ':' + tp.mm)(time.timeParts(now, false))) + '" style="' + (sizeCss || '') + '">' + g + '</svg>';
  }
  /** Every analog design shares the same face generator; designs differ in their default dial, hands and markers, and layout per size. */
  Object.keys(registry.DESIGNS.reduce((m, d) => { if (d.type === 'analog') m[d.id] = 1; return m; }, {})).forEach(id => {
    R.designs[id] = c => {
      const faceU = clamp((c.H - 2 * c.pad * 0.4) * c.o.faceSize / 100, 20, c.H - 2);
      const infoCol = engine.readable(c.s.bg);
      const svg = analogSvg(c, 'width:' + U(faceU) + ';height:' + U(faceU) + ';flex:none;filter:drop-shadow(0 ' + U(1) + ' ' + U(2) + ' rgba(0,0,0,.28))');
      if (c.size === 'medium') {
        const dt = c.now, showInfo = c.o.showDate || (c.o.showLabel && c.o.label);
        if (!showInfo) return '<div class="gw-center" style="height:100%;margin:' + U(-c.pad * 0.6) + '">' + svg + '</div>';
        return '<div class="gw-row" style="height:100%;align-items:center;gap:' + U(8) + ';margin:' + U(-c.pad * 0.6) + ' 0">' + svg +
          '<div class="gw-col" style="min-width:0;flex:1;gap:' + U(1) + ';color:' + infoCol + '">' + (c.o.showLabel && c.o.label ? '<span style="' + FS(4.6) + 'letter-spacing:.18em;text-transform:uppercase;color:var(--gw-muted)">' + esc(c.o.label) + '</span>' : '') +
          (c.o.showDate ? '<b style="' + FS(11) + 'line-height:1;letter-spacing:-.02em">' + esc(time.formatDate(dt, 'EEEE')) + '</b><span style="' + FS(6.4) + 'color:var(--gw-accent);font-weight:700">' + esc(time.formatDate(dt, 'd MMMM')) + '</span>' : '') + '</div></div>';
      }
      return '<div class="gw-center" style="height:100%;margin:' + U(-c.pad * 0.6) + '">' + svg + '</div>';
    };
  });

  /* ------------------------------------------------------------ digital clock */
  const dparts = c => time.timeParts(c.now, c.o.hour12);
  const dateTxt = c => time.formatDate(c.now, c.o.dateFormat || 'EEE, d MMM');
  const colon = (c, st) => '<span class="' + (c.o.blink ? 'gw-blink' : '') + '" style="' + (st || '') + '">:</span>';
  const label = c => c.o.showLabel && c.o.label ? '<span style="' + FS(4.4) + 'letter-spacing:.2em;text-transform:uppercase;color:var(--gw-muted);' + ell + '">' + esc(c.o.label) + '</span>' : '';
  const ampm = (c, p) => c.o.hour12 && c.o.showAmPm ? '<span style="' + FS(c.size === 'small' ? 5 : 6) + 'color:var(--gw-accent);font-weight:700;letter-spacing:.06em;margin-left:' + U(1.2) + '">' + p.ampm + '</span>' : '';

  R.designs['digital.flip'] = c => {
    const p = dparts(c), n = c.o.seconds ? 3 : 2, dateRow = c.o.showDate ? 9 : 0, topRow = label(c) ? 7 : 0;
    const f = Math.min((c.ah - dateRow - topRow) / 1.45, c.aw / (n * 1.55 + (n - 1) * 0.5 + 0.6));
    const tile = (t, ff) => '<div class="gw-flip" style="' + FS(ff) + '"><span>' + t + '</span></div>';
    return '<div class="gw-col gw-center" style="height:100%;gap:' + U(2) + '">' + (topRow ? label(c) : '') +
      '<div class="gw-row gw-center" style="gap:' + U(f * .12) + ';align-items:center">' + tile(p.hh.padStart(2, '0'), f) + colon(c, FS(f * .7) + 'color:var(--gw-accent)') + tile(p.mm, f) + (c.o.seconds ? colon(c, FS(f * .7) + 'color:var(--gw-accent)') + tile(p.ss, f * .8) : '') + (c.o.hour12 && c.o.showAmPm ? '<span style="' + FS(Math.max(4.6, f * .24)) + 'align-self:flex-end;color:var(--gw-accent);font-weight:700">' + p.ampm + '</span>' : '') + '</div>' +
      (c.o.showDate ? '<div style="' + FS(5.6) + 'color:var(--gw-muted);letter-spacing:.06em">' + esc(dateTxt(c)) + '</div>' : '') + '</div>';
  };
  R.designs['digital.minimal'] = c => {
    const p = dparts(c), txt = p.hh + ':' + p.mm + (c.o.seconds ? ':' + p.ss : ''), len = txt.length + (c.o.hour12 && c.o.showAmPm ? 1.6 : 0);
    const dateRow = c.o.showDate ? 8 : 0, f = Math.min((c.ah - dateRow) * 0.8, c.aw / (len * 0.53));
    return '<div class="gw-col" style="height:100%;justify-content:center;align-items:var(--gw-flex)">' + label(c) +
      '<div style="' + FS(f) + 'line-height:1;letter-spacing:-.04em;font-variant-numeric:tabular-nums;white-space:nowrap">' + p.hh + colon(c) + p.mm + (c.o.seconds ? '<span style="color:var(--gw-accent);' + FS(f * .55) + '">:' + p.ss + '</span>' : '') + ampm(c, p) + '</div>' +
      (c.o.showDate ? '<div style="' + FS(6) + 'color:var(--gw-muted);margin-top:' + U(1.4) + '">' + esc(dateTxt(c)) + '</div>' : '') + '</div>';
  };
  R.designs['digital.display'] = c => {
    const p = dparts(c), txt = p.hh + ':' + p.mm + (c.o.seconds ? ':' + p.ss : ''), ghost = txt.replace(/\d/g, '8');
    const f = Math.min((c.ah - 14) * 0.78, (c.aw - 8) / (txt.length * 0.62));
    return '<div class="gw-col" style="height:100%;gap:' + U(1.2) + '"><div class="gw-row" style="justify-content:space-between;' + FS(4.2) + 'letter-spacing:.16em;color:var(--gw-accent);opacity:.8"><span>' + (c.o.showLabel && c.o.label ? esc(c.o.label.toUpperCase()) : 'TIME') + '</span><span>' + (c.o.hour12 && c.o.showAmPm ? p.ampm : '24H') + '</span></div>' +
      '<div class="gw-lcd gw-center" style="flex:1;min-height:0"><div style="position:relative;' + FS(f) + 'line-height:1;letter-spacing:.02em;font-variant-numeric:tabular-nums"><span style="opacity:.11">' + ghost + '</span><span style="position:absolute;left:0;top:0;text-shadow:0 0 ' + U(2.4) + ' var(--gw-text)">' + p.hh + colon(c) + p.mm + (c.o.seconds ? ':' + p.ss : '') + '</span></div></div>' +
      (c.o.showDate ? '<div style="' + FS(4.4) + 'letter-spacing:.14em;color:var(--gw-accent);text-align:center;opacity:.8">' + esc(dateTxt(c).toUpperCase()) + '</div>' : '') + '</div>';
  };
  R.designs['digital.editorial'] = c => {
    const p = dparts(c), wide = c.size !== 'small', f = Math.min(c.ah * (wide ? 0.62 : 0.5), (wide ? c.aw * 0.62 : c.aw) / (5 * 0.5));
    return '<div class="gw-col" style="height:100%;justify-content:space-between"><div class="gw-row" style="justify-content:space-between;border-bottom:1.5px solid var(--gw-text);padding-bottom:' + U(1) + ';' + FS(4.4) + 'letter-spacing:.2em;text-transform:uppercase"><span>' + (c.o.showLabel && c.o.label ? esc(c.o.label) : 'The hour') + '</span><span style="color:var(--gw-accent)">' + (c.o.hour12 && c.o.showAmPm ? p.ampm : '') + '</span></div>' +
      '<div class="gw-row" style="align-items:flex-end;justify-content:space-between;gap:' + U(3) + '"><div style="' + FS(f) + 'line-height:.9;letter-spacing:-.03em;font-style:italic">' + p.hh + colon(c) + p.mm + '</div>' + (c.o.showDate && wide ? '<div class="gw-col" style="text-align:right;' + FS(5.4) + 'color:var(--gw-muted);padding-bottom:' + U(1) + '"><b style="color:var(--gw-text);' + FS(6.6) + '">' + esc(time.formatDate(c.now, 'EEEE')) + '</b>' + esc(time.formatDate(c.now, 'd MMMM')) + '</div>' : '') + '</div>' +
      (c.o.showDate && !wide ? '<div style="' + FS(5) + 'color:var(--gw-muted);border-top:1px solid var(--gw-faint);padding-top:' + U(1) + '">' + esc(dateTxt(c)) + '</div>' : (c.o.seconds ? '<div style="' + FS(4.6) + 'color:var(--gw-accent)">' + p.ss + ' s</div>' : '<div></div>')) + '</div>';
  };
  R.designs['digital.stack'] = c => {
    const p = dparts(c), f = Math.min(c.ah / 2.05, c.aw / (c.size === 'small' ? 1.7 : 2.6));
    const side = '<div class="gw-col" style="justify-content:flex-end;gap:' + U(1) + ';align-items:flex-end;text-align:right;min-width:0;flex:1">' + (label(c) ? label(c) : '') + (c.o.seconds ? '<b style="' + FS(10) + 'color:var(--gw-accent);font-variant-numeric:tabular-nums">' + p.ss + '</b>' : '') + (c.o.hour12 && c.o.showAmPm ? '<b style="' + FS(6) + 'color:var(--gw-accent)">' + p.ampm + '</b>' : '') + (c.o.showDate ? '<span style="' + FS(5) + 'color:var(--gw-muted)">' + esc(dateTxt(c)) + '</span>' : '') + '</div>';
    return '<div class="gw-row" style="height:100%;align-items:center;gap:' + U(4) + '"><div class="gw-col" style="' + FS(f) + 'line-height:.86;letter-spacing:-.05em;font-variant-numeric:tabular-nums;flex:none"><span>' + p.hh.padStart(2, '0') + '</span><span style="color:var(--gw-accent)">' + p.mm + '</span></div>' + (c.size === 'small' && !c.o.showDate && !c.o.seconds ? '' : side) + '</div>';
  };

  /* ------------------------------------------------------------ quotes */
  function theQuote(c) {
    const list = c.o.quotes || [], q = time.pickQuote(list, c.o, c.now, c.id || c.cfg.designId);
    return q;
  }
  /** Largest font size (units) at which `len` characters fit in a w × h box. */
  function fitQuote(len, w, h, maxF, minF) {
    for (let f = maxF; f >= minF; f -= 0.4) { const perLine = Math.max(1, Math.floor(w / (f * 0.5))), lines = Math.ceil(len / perLine); if (lines * f * 1.28 <= h) return f; }
    return minF;
  }
  const favBtn = (c, q, style) => c.o.favBtn && q ? hit('quote-fav', ICONS.heart(q.fav), { id: q.id, label: 'Favourite', cls: 'gw-fav', style: 'width:' + U(7) + ';height:' + U(7) + ';' + (style || '') }) : '';
  const quoteEmpty = () => empty('No quotes yet', 'Add some in the editor');
  R.designs['quote.editorial'] = c => {
    const q = theQuote(c); if (!q) return quoteEmpty();
    const authorH = c.o.showAuthor && q.author ? 8 : 0, w = c.aw - 8, f = fitQuote(q.text.length, w, c.ah - authorH - 2, c.size === 'small' ? 7.6 : c.size === 'medium' ? 9.4 : 9, 4.2);
    return '<div class="gw-row" style="height:100%;gap:' + U(3.6) + '"><i style="flex:none;width:' + U(.9) + ';background:var(--gw-primary);border-radius:99px"></i><div class="gw-col" style="flex:1;min-width:0;justify-content:center;gap:' + U(2) + ';position:relative">' +
      (c.o.showMarks ? '<span style="position:absolute;top:' + U(-4) + ';left:' + U(-1) + ';' + FS(24) + 'line-height:1;color:var(--gw-accent);opacity:.25;font-family:Georgia,serif">“</span>' : '') +
      '<div style="' + FS(f) + 'line-height:1.28;' + (c.o.italic ? 'font-style:italic;' : '') + 'position:relative">' + esc(q.text) + '</div>' + (authorH ? '<div style="' + FS(4.6) + 'letter-spacing:.16em;text-transform:uppercase;color:var(--gw-accent);font-weight:700;' + ell + '">' + esc(q.author) + '</div>' : '') + '</div>' + favBtn(c, q, 'align-self:flex-start;color:var(--gw-accent)') + '</div>';
  };
  R.designs['quote.postcard'] = c => {
    const q = theQuote(c); if (!q) return quoteEmpty();
    const authorH = c.o.showAuthor && q.author ? 8 : 0, w = c.aw - 12, f = fitQuote(q.text.length, w, c.ah - authorH - 8, c.size === 'small' ? 7 : 8.6, 4.2);
    return '<div class="gw-center gw-col" style="height:100%;position:relative;text-align:center;gap:' + U(2) + ';border:1px solid var(--gw-accent);border-radius:calc(var(--gw-r)*.5);margin:' + U(-1.6) + ';padding:' + U(3) + ' ' + U(5) + '">' +
      (c.o.showMarks ? '<span style="' + FS(10) + 'line-height:.5;color:var(--gw-accent);height:' + U(4) + '">“</span>' : '') + '<div style="' + FS(f) + 'line-height:1.28;' + (c.o.italic === false ? '' : 'font-style:italic;') + '">' + esc(q.text) + '</div>' +
      (authorH ? '<div style="' + FS(4.6) + 'color:var(--gw-accent);letter-spacing:.14em;text-transform:uppercase">— ' + esc(q.author) + '</div>' : '') + favBtn(c, q, 'position:absolute;right:' + U(1.4) + ';top:' + U(1.4) + ';color:var(--gw-accent)') + '</div>';
  };
  R.designs['quote.plain'] = c => {
    const q = theQuote(c); if (!q) return quoteEmpty();
    const authorH = c.o.showAuthor && q.author ? 7 : 0, f = fitQuote(q.text.length, c.aw - 8, c.ah - authorH - 1, c.size === 'small' ? 7.4 : 8.4, 4.2);
    return '<div class="gw-col" style="height:100%;justify-content:center;gap:' + U(2.2) + ';align-items:var(--gw-flex);text-align:var(--gw-align);position:relative"><div style="' + FS(f) + 'line-height:1.3;' + (c.o.italic ? 'font-style:italic;' : '') + '">' + (c.o.showMarks ? '<span style="color:var(--gw-muted)">“</span>' : '') + esc(q.text) + (c.o.showMarks ? '<span style="color:var(--gw-muted)">”</span>' : '') + '</div>' +
      (authorH ? '<div style="' + FS(4.8) + 'color:var(--gw-accent)">— ' + esc(q.author) + '</div>' : '') + favBtn(c, q, 'position:absolute;right:0;top:0;color:var(--gw-muted)') + '</div>';
  };
  R.designs['quote.poster'] = c => {
    const q = theQuote(c); if (!q) return quoteEmpty();
    const authorH = c.o.showAuthor && q.author ? 9 : 0, f = fitQuote(q.text.length, c.aw - 2, c.ah - authorH - 1, c.size === 'small' ? 10 : 13, 4.4);
    return '<div class="gw-col" style="height:100%;justify-content:space-between;position:relative"><div style="' + FS(f) + 'line-height:1.05;letter-spacing:-.025em;font-weight:800;' + (c.o.italic ? 'font-style:italic;' : '') + 'text-transform:none">' + esc(q.text) + '</div>' +
      (authorH ? '<div class="gw-row" style="align-items:center;gap:' + U(2) + '"><span class="gw-chip solid" style="' + FS(4.6) + 'background:var(--gw-primary);color:var(--gw-onprimary);' + ell + 'max-width:100%">' + esc(q.author) + '</span></div>' : '') + favBtn(c, q, 'position:absolute;right:0;bottom:0;color:var(--gw-text)') + '</div>';
  };

  /* ------------------------------------------------------------ time progress */
  function tpData(c) {
    const p = time.timeProgress(c.now, c.o.weekStart), ids = (c.o.periods && c.o.periods.length ? c.o.periods : ['day']).filter(k => p[k]);
    return ids.map(k => Object.assign({ id: k }, p[k], { name: k === 'day' ? 'Today' : k === 'week' ? 'Week' : p[k].label }));
  }
  const pctTxt = v => Math.floor(v.pct) + '%';
  R.designs['timeprogress.rings'] = c => {
    const items = tpData(c), n = items.length, th = c.o.thickness, two = c.size === 'large' && n > 2;
    const labelH = c.o.showLabels ? 6 : 0, cols = two ? 2 : n, rowsN = two ? Math.ceil(n / 2) : 1;
    const dia = Math.max(16, Math.min((c.ah - labelH * rowsN - (rowsN - 1) * 3) / rowsN, c.aw / cols - 3));
    return '<div class="gw-grid gw-center" style="height:100%;grid-template-columns:repeat(' + cols + ',1fr);gap:' + U(2.4) + ';align-content:center">' + items.map(v => '<div class="gw-col gw-center" style="gap:' + U(.8) + ';min-width:0"><div style="position:relative;width:' + U(dia) + ';height:' + U(dia) + '">' + ring(v.pct, { sw: th, anim: false }) + (c.o.showPercent ? '<div class="gw-center" style="position:absolute;inset:0;' + FS(dia * .24) + 'font-weight:800;font-variant-numeric:tabular-nums">' + pctTxt(v) + '</div>' : '') + '</div>' +
      (c.o.showLabels ? '<span style="' + FS(Math.min(4.8, dia * .17 + 1.6)) + 'letter-spacing:.1em;text-transform:uppercase;color:var(--gw-muted);' + ell + 'max-width:100%">' + esc(v.name) + '</span>' : '') + '</div>').join('') + '</div>';
  };
  R.designs['timeprogress.bars'] = c => {
    const items = tpData(c), n = items.length, th = c.o.thickness / 4;
    const rowH = Math.min(c.ah / n, 22), per = c.size === 'small' ? 5.2 : 5.8;
    return '<div class="gw-col" style="height:100%;justify-content:center;gap:' + U(Math.max(1.6, (c.ah - rowH * n) / Math.max(1, n))) + '">' + items.map(v => '<div class="gw-col" style="gap:' + U(1) + '"><div class="gw-row" style="justify-content:space-between;align-items:baseline;gap:' + U(2) + ';' + FS(per) + '">' +
      (c.o.showLabels ? '<b>' + esc(v.name) + '</b>' : '<span></span>') + '<span style="color:var(--gw-muted);font-variant-numeric:tabular-nums;' + ell + '">' + (c.o.showRemaining && c.size !== 'small' ? time.humanRemaining(v.remaining) + ' left · ' : '') + (c.o.showPercent ? '<b style="color:var(--gw-text)">' + pctTxt(v) + '</b>' : '') + '</span></div>' + bar(v.pct, { h: th }) + '</div>').join('') + '</div>';
  };
  R.designs['timeprogress.grid'] = c => {
    const all = time.timeProgress(c.now, c.o.weekStart), per = c.o.gridPeriod || 'year', v = all[per] || all.year;
    const total = per === 'day' ? 24 : per === 'month' ? new Date(c.now.getFullYear(), c.now.getMonth() + 1, 0).getDate() : 52;
    const wide = c.size !== 'large', cols = wide ? (per === 'day' ? 12 : per === 'month' ? 16 : 26) : (per === 'day' ? 6 : per === 'month' ? 8 : 13);
    const filled = v.pct / 100 * total;
    const dots = Array.from({ length: total }, (_, i) => { const f = clamp(filled - i, 0, 1); return '<i style="background:' + (f >= 1 ? 'var(--gw-prog)' : f > 0 ? 'linear-gradient(90deg,var(--gw-prog) ' + f * 100 + '%,var(--gw-faint) ' + f * 100 + '%)' : 'var(--gw-faint)') + '"></i>'; }).join('');
    const info = '<div class="gw-' + (wide ? 'row' : 'col') + '" style="align-items:' + (wide ? 'baseline' : 'flex-start') + ';justify-content:space-between;gap:' + U(2) + '"><b style="' + FS(c.size === 'small' ? 13 : 15) + 'line-height:1;font-variant-numeric:tabular-nums">' + (c.o.showPercent ? pctTxt(v) : '') + '</b><span style="' + FS(4.6) + 'color:var(--gw-muted);text-transform:uppercase;letter-spacing:.12em">' + (c.o.showLabels ? (per === 'day' ? 'Today' : v.label) : '') + (c.o.showRemaining ? ' · ' + time.humanRemaining(v.remaining) + ' left' : '') + '</span></div>';
    return '<div class="gw-col" style="height:100%;justify-content:center;gap:' + U(3) + '">' + info + '<div class="gw-dots" style="grid-template-columns:repeat(' + cols + ',1fr);gap:' + U(c.size === 'small' ? 1.2 : 1.8) + '">' + dots + '</div></div>';
  };
  R.designs['timeprogress.type'] = c => {
    const items = tpData(c), first = items[0], rest = items.slice(1, c.size === 'small' ? 2 : 4);
    const f = Math.min(c.ah * (c.size === 'small' ? .46 : .5), c.aw / 3.4 * (c.size === 'medium' ? 1.5 : 1));
    return '<div class="gw-col" style="height:100%;justify-content:space-between"><div class="gw-row" style="justify-content:space-between;align-items:flex-start;gap:' + U(2) + '"><div style="' + FS(f) + 'line-height:.85;letter-spacing:-.05em;font-variant-numeric:tabular-nums">' + Math.floor(first.pct) + '<span style="' + FS(f * .36) + 'color:var(--gw-accent)">%</span></div>' +
      (c.o.showLabels ? '<div style="' + FS(4.4) + 'letter-spacing:.2em;text-transform:uppercase;color:var(--gw-accent);text-align:right;line-height:1.5">of the<br>' + esc(first.id) + (c.o.showRemaining ? '<br><span style="color:var(--gw-muted);letter-spacing:.06em">' + time.humanRemaining(first.remaining) + ' left</span>' : '') + '</div>' : '') + '</div>' +
      (rest.length ? '<div class="gw-row" style="gap:' + U(4) + ';border-top:1px solid var(--gw-text);padding-top:' + U(1.8) + ';justify-content:space-between">' + rest.map(v => '<div class="gw-col" style="gap:' + U(.4) + '"><b style="' + FS(c.size === 'small' ? 7 : 9) + 'line-height:1;font-variant-numeric:tabular-nums">' + pctTxt(v) + '</b><span style="' + FS(4) + 'letter-spacing:.14em;text-transform:uppercase;color:var(--gw-muted)">' + esc(v.name) + '</span></div>').join('') + '</div>' : '<div></div>') + '</div>';
  };

  /* ------------------------------------------------------------ core render */
  R.needsTick = cfg => ['analog', 'digital', 'countdown', 'timeprogress', 'quote'].includes(cfg.type);

  /** Layout context handed to every design. */
  function context(cfg, ctx) {
    const SZ = registry.SIZES[cfg.size] || registry.SIZES.medium, s = cfg.style;
    const scale = SZ.k * s.fontSize / 100, H = 100 / scale, pad = s.padding;
    // the measured shape of the host wins; presets are only the fallback (tests, detached nodes)
    const aspect = ctx.aspect > 0.3 && ctx.aspect < 6 ? ctx.aspect : SZ.aspect, W = aspect >= 1 ? H * aspect : H;
    const needsData = registry.TYPES[cfg.type].kind === 'connected';
    return {
      cfg, o: cfg.opts, s, size: cfg.size, now: ctx.now || new Date(), preview: !!ctx.preview, id: ctx.id || '',
      H, W, pad, ah: H - 2 * pad, aw: W - 2 * pad, anim: !R.needsTick(cfg) && !ctx.preview, loading: !!ctx.loading,
      data: ctx.data !== undefined ? ctx.data : (needsData ? WG.data.dataFor(cfg, !!ctx.preview) : null)
    };
  }
  /** The full widget as an HTML string. */
  R.html = function (cfg, ctx) {
    ctx = ctx || {};
    const fn = R.designs[cfg.designId], type = cfg.type;
    const c = context(cfg, ctx);
    let inner = '';
    try { inner = fn ? fn(c) : empty('Design unavailable', cfg.designId); } catch (e) { inner = empty('Widget error', String(e && e.message || e)); }
    const bg = '<div class="gw-bg" style="background:' + engine.backgroundCss(cfg) + ';opacity:var(--gw-bgop)"></div>';
    const flush = R.flush[cfg.designId];
    return '<div class="gw gw-' + cfg.size + ' gwt-' + type + (ctx.loading ? ' gw-loading' : '') + '" data-design="' + cfg.designId + '" style="' + engine.cssVars(cfg) + ';--gw-bg-solid:' + cfg.style.bg + '">' + bg + '<div class="gw-in' + (flush ? ' flush' : '') + '">' + inner + '</div></div>';
  };
  R.context = context;
})(typeof globalThis !== 'undefined' ? globalThis : this);
