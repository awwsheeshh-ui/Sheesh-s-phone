/*
 * Widget Gallery — Widget Preview Renderer (core + independent widget designs).
 *
 * `render(cfg, ctx)` returns an HTML string for ANY design. The very same
 * renderer draws gallery cards, the studio's live preview and home-screen
 * widgets, so what you preview is what you install. Designs size themselves
 * with container-query units, so one design works in every widget size.
 */
(function (root) {
  'use strict';
  const WG = root.WidgetGallery = root.WidgetGallery || {};
  const { engine, time } = WG;

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  /** A length in "design units" (1 unit = 1% of the widget's smaller side) scaled by the font-size control. */
  const U = n => 'calc(var(--gw-fs)*' + n + 'cqmin)';
  const FS = n => 'font-size:' + U(n) + ';';
  const R = { designs: {}, esc, U };
  WG.render = R;

  /* ------------------------------------------------------------ svg helpers */
  const ring = (pct, o) => {
    o = o || {}; const r = o.r || 42, sw = o.sw || 9, c = 50;
    return '<svg viewBox="0 0 100 100" class="gw-svg" style="' + (o.style || '') + '"><circle cx="' + c + '" cy="' + c + '" r="' + r + '" fill="none" stroke="' + (o.track || 'var(--gw-faint)') + '" stroke-width="' + sw + '"/>' +
      '<circle cx="' + c + '" cy="' + c + '" r="' + r + '" fill="none" stroke="' + (o.color || 'var(--gw-prog)') + '" stroke-width="' + sw + '" stroke-linecap="' + (o.cap || 'round') + '" pathLength="100" stroke-dasharray="' + Math.max(0, Math.min(100, pct)).toFixed(2) + ' 100" transform="rotate(-90 50 50)"/>' + (o.inner || '') + '</svg>';
  };
  const bar = (pct, o) => { o = o || {}; return '<i class="gw-bar" style="height:' + (o.h || U(1.8)) + ';background:' + (o.track || 'var(--gw-faint)') + '"><b style="width:' + Math.max(0, Math.min(100, pct)).toFixed(1) + '%;background:' + (o.color || 'var(--gw-prog)') + '"></b></i>'; };
  const check = (done, o) => { o = o || {}; const s = o.size || 5.2; return '<i class="gw-check' + (done ? ' on' : '') + '" style="width:' + U(s) + ';height:' + U(s) + ';' + (o.style || '') + '">' + (done ? '<svg viewBox="0 0 12 12"><path d="M2.5 6.4l2.3 2.3 4.7-5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>' : '') + '</i>'; };
  const heart = on => '<svg viewBox="0 0 24 24" width="100%" height="100%"><path d="M12 20.5s-7.5-4.6-7.5-10A4.4 4.4 0 0 1 12 7.7a4.4 4.4 0 0 1 7.5 2.8c0 5.4-7.5 10-7.5 10z" fill="' + (on ? 'currentColor' : 'none') + '" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>';
  const plus = '<svg viewBox="0 0 24 24" width="100%" height="100%"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" fill="none"/></svg>';
  const empty = (msg, sub) => '<div class="gw-empty"><b style="' + FS(6.4) + '">' + esc(msg) + '</b><span style="' + FS(4.6) + '">' + esc(sub || '') + '</span></div>';
  R.h = { ring, bar, check, heart, plus, empty };
  const rows = (c, a, b, d) => ({ small: a, medium: b, large: d }[c.size]);
  R.rows = rows;
  /** small | medium | large → numeric helper for sizing tweaks */
  const S3 = (c, a, b, d) => rows(c, a, b, d);
  R.S3 = S3;

  /* ------------------------------------------------------------ countdown */
  function cdItems(c) {
    const o = c.o, start = o.start || '';
    const items = (o.countdowns || []).map(x => Object.assign({ x }, time.countdown(x.date, c.now, start || (c.cfg.createdAt ? c.cfg.createdAt : ''))));
    const valid = items.filter(i => i.valid);
    const upcoming = valid.filter(i => !i.past).sort((a, b) => a.target - b.target);
    const primary = o.auto ? (upcoming[0] || valid[0] || items[0]) : items[0];
    const others = (o.auto ? upcoming : valid).filter(i => i !== primary).slice(0, 4);
    return { primary, others, items };
  }
  function cdValue(c, it) {
    const o = c.o; if (!it || !it.valid) return { big: '—', unit: 'set a date', short: '—' };
    if (it.today) return { big: o.doneText || 'Today!', unit: '', short: '0', done: true };
    const unitWord = it.days === 1 ? 'day' : 'days';
    const useWeeks = o.unit === 'weeks' || (o.unit === 'auto' && it.days >= 60);
    const suffix = it.past ? (o.unitLabel ? o.unitLabel : unitWord + ' ago') : (o.unitLabel || unitWord + ' left');
    if (useWeeks && it.days >= 7) return { big: it.weeks + 'w' + (it.rest ? ' ' + it.rest + 'd' : ''), unit: suffix.replace(/^(days?)/, '').trim() || (it.past ? 'ago' : 'left'), short: it.days + '' };
    return { big: String(it.days), unit: suffix, short: String(it.days) };
  }
  const cdDate = (c, it) => it && it.valid ? time.formatDate(it.target, time.COUNTDOWN_DATE[c.o.dateFormat] || time.COUNTDOWN_DATE.long) : '';
  const cdTitle = x => esc((x && x.x && x.x.title) || '');

  R.designs['countdown.minimal'] = c => {
    const { primary: p, others } = cdItems(c), v = cdValue(c, p), big = c.size === 'small' ? 30 : c.size === 'medium' ? 40 : 42;
    return '<div class="gw-col" style="justify-content:space-between;height:100%">' +
      (c.o.showTitle ? '<div class="gw-cap" style="' + FS(5) + 'letter-spacing:.14em;text-transform:uppercase;color:var(--gw-muted)">' + cdTitle(p) + '</div>' : '<div></div>') +
      '<div><div style="' + FS(v.done ? big * 0.55 : big) + 'line-height:.9;letter-spacing:-.04em;font-weight:var(--gw-fw)">' + esc(v.big) + '</div>' +
      (c.o.showLabel && v.unit ? '<div style="' + FS(5.6) + 'color:var(--gw-muted);margin-top:' + U(1.4) + '">' + esc(v.unit) + '</div>' : '') + '</div>' +
      (c.size === 'large' && others.length ? '<div class="gw-col" style="gap:' + U(1.6) + ';border-top:1px solid var(--gw-faint);padding-top:' + U(2.4) + '">' + others.slice(0, 3).map(i => '<div class="gw-row" style="justify-content:space-between;' + FS(4.8) + '"><span style="color:var(--gw-muted)">' + cdTitle(i) + '</span><b>' + cdValue(c, i).short + 'd</b></div>').join('') + '</div>' : (c.o.showDate && p ? '<div style="' + FS(4.6) + 'color:var(--gw-muted)">' + esc(cdDate(c, p)) + '</div>' : '')) + '</div>';
  };
  R.designs['countdown.circle'] = c => {
    const { primary: p } = cdItems(c), v = cdValue(c, p), wide = c.size === 'medium';
    const pct = p && p.valid ? (p.past ? 100 : Math.max(2, p.pct * 100)) : 0;
    const dia = c.size === 'small' ? 62 : wide ? 82 : 66;
    const inner = '<div class="gw-center" style="position:absolute;inset:0;flex-direction:column"><b style="' + FS(v.done ? 8 : c.size === 'small' ? 14 : 15) + 'line-height:1">' + esc(v.done ? v.big : v.short) + '</b>' + (c.o.showLabel && !v.done ? '<span style="' + FS(3.8) + 'color:var(--gw-muted);margin-top:' + U(.6) + '">' + esc(p && p.past ? 'ago' : (c.o.unitLabel || 'days')) + '</span>' : '') + '</div>';
    const text = '<div class="gw-col" style="min-width:0;gap:' + U(1.2) + ';align-items:' + (wide ? 'flex-start' : 'center') + ';text-align:' + (wide ? 'left' : 'center') + '">' +
      (c.o.showTitle ? '<b style="' + FS(wide ? 7 : 5.2) + 'overflow:hidden;text-overflow:ellipsis;max-width:100%;white-space:nowrap">' + cdTitle(p) + '</b>' : '') +
      (c.o.showDate && p ? '<span style="' + FS(4.6) + 'color:var(--gw-muted)">' + esc(cdDate(c, p)) + '</span>' : '') +
      (wide && c.o.showLabel && !v.done ? '<span style="' + FS(4.6) + 'color:var(--gw-muted)">' + esc(v.big + ' ' + v.unit) + '</span>' : '') + '</div>';
    return '<div class="gw-' + (wide ? 'row' : 'col') + ' gw-center" style="height:100%;gap:' + U(wide ? 6 : 1.6) + ';justify-content:center"><div style="position:relative;height:' + U(dia) + ';width:' + U(dia) + ';flex:none">' + ring(pct, { sw: 9 }) + inner + '</div>' + (c.size === 'small' && !c.o.showTitle ? '' : text) + '</div>';
  };
  R.designs['countdown.card'] = c => {
    const { primary: p, others } = cdItems(c), v = cdValue(c, p);
    const pct = p && p.valid ? (p.past ? 100 : p.pct * 100) : 0;
    const chips = p && p.valid && !p.today && p.days >= 7 ? '<span class="gw-chip" style="' + FS(4) + '">' + p.weeks + ' wk ' + p.rest + ' d</span>' : '';
    return '<div class="gw-col" style="height:100%;gap:var(--gw-gap)">' +
      '<div class="gw-row" style="justify-content:space-between;align-items:baseline">' + (c.o.showTitle ? '<b style="' + FS(c.size === 'small' ? 6 : 7.4) + 'letter-spacing:.01em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + cdTitle(p) + '</b>' : '<span></span>') + (c.size !== 'small' ? chips : '') + '</div>' +
      '<div class="gw-row" style="align-items:baseline;gap:' + U(2) + '"><span style="' + FS(v.done ? 12 : c.size === 'small' ? 20 : 24) + 'line-height:1;color:var(--gw-accent);font-weight:700">' + esc(v.big) + '</span>' + (c.o.showLabel ? '<span style="' + FS(5.4) + 'color:var(--gw-muted)">' + esc(v.unit) + '</span>' : '') + '</div>' +
      (c.o.showDate && p ? '<div style="' + FS(4.8) + 'color:var(--gw-muted);font-style:italic">' + esc(cdDate(c, p)) + '</div>' : '') +
      '<div style="margin-top:auto">' + bar(pct, { color: 'var(--gw-prog)' }) + '</div>' +
      (c.size === 'large' && others.length ? '<div class="gw-col" style="gap:' + U(1.4) + ';margin-top:' + U(1) + '">' + others.slice(0, 3).map(i => '<div class="gw-row" style="justify-content:space-between;' + FS(4.8) + 'border-top:1px solid var(--gw-faint);padding-top:' + U(1.4) + '"><span>' + cdTitle(i) + '</span><span style="color:var(--gw-accent)">' + cdValue(c, i).short + ' d</span></div>').join('') + '</div>' : '') + '</div>';
  };
  R.designs['countdown.calendar'] = c => {
    const { primary: p, others } = cdItems(c), v = cdValue(c, p), t = p && p.valid ? p.target : null;
    const page = '<div class="gw-col" style="flex:none;width:' + U(c.size === 'small' ? 50 : 46) + ';height:' + U(c.size === 'small' ? 58 : 66) + ';border-radius:' + U(5) + ';overflow:hidden;box-shadow:0 0 0 1px var(--gw-faint);align-self:center;background:var(--gw-faint)">' +
      '<div class="gw-center" style="background:var(--gw-accent);color:#fff;' + FS(4.8) + 'letter-spacing:.12em;padding:' + U(1.6) + ' 0;text-transform:uppercase">' + (t ? time.MONTH_NAMES[t.getMonth()].slice(0, 3) : '---') + '</div>' +
      '<div class="gw-center" style="flex:1;flex-direction:column"><b style="' + FS(c.size === 'small' ? 20 : 22) + 'line-height:1">' + (t ? t.getDate() : '–') + '</b><span style="' + FS(4) + 'color:var(--gw-muted);text-transform:uppercase;letter-spacing:.08em">' + (t ? time.DAY_NAMES[t.getDay()].slice(0, 3) : '') + '</span></div></div>';
    const info = '<div class="gw-col" style="min-width:0;justify-content:center;gap:' + U(1) + '">' +
      (c.o.showTitle ? '<b style="' + FS(6.4) + 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + cdTitle(p) + '</b>' : '') +
      '<div style="' + FS(v.done ? 9 : c.size === 'small' ? 11 : 14) + 'line-height:1;color:var(--gw-accent)">' + esc(v.big) + (c.o.showLabel && v.unit ? '<span style="' + FS(4.8) + 'color:var(--gw-muted);margin-left:' + U(1.6) + '">' + esc(v.unit) + '</span>' : '') + '</div>' +
      (c.o.showDate && t && c.size !== 'small' ? '<span style="' + FS(4.4) + 'color:var(--gw-muted)">' + esc(cdDate(c, p)) + '</span>' : '') + '</div>';
    const list = c.size === 'large' && others.length ? '<div class="gw-col" style="gap:' + U(1.4) + ';margin-top:' + U(3) + ';border-top:1px dashed var(--gw-faint);padding-top:' + U(2.6) + '">' + others.slice(0, 3).map(i => '<div class="gw-row" style="justify-content:space-between;' + FS(4.8) + '"><span>' + cdTitle(i) + '</span><b style="color:var(--gw-accent)">' + cdValue(c, i).short + ' d</b></div>').join('') + '</div>' : '';
    return '<div class="gw-col" style="height:100%;justify-content:center"><div class="gw-row" style="gap:' + U(5) + ';align-items:center;' + (c.size === 'small' ? 'flex-direction:column;gap:' + U(2) : '') + '">' + page + info + '</div>' + list + '</div>';
  };

  /* ------------------------------------------------------------ analog clock */
  function clockAngles(now, smooth) {
    const h = now.getHours() % 12, m = now.getMinutes(), s = now.getSeconds();
    return { h: (h + m / 60) * 30, m: (m + s / 60) * 6, s: s * 6 };
  }
  const ROMAN = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
  const rot = (deg, inner) => '<g transform="rotate(' + deg.toFixed(2) + ' 50 50)">' + inner + '</g>';
  function dial(c, o) {
    const s = c.s, uidSuffix = String(c.id || 'x').replace(/[^a-z0-9]/gi, '');
    const grad = s.bgMode === 'gradient';
    const defs = grad ? '<defs><linearGradient id="gwg' + uidSuffix + '" gradientTransform="rotate(' + (s.gradAngle - 90) + ' .5 .5)"><stop offset="0" stop-color="' + s.bg + '"/><stop offset="1" stop-color="' + s.bg2 + '"/></linearGradient></defs>' : '';
    const fill = grad ? 'url(#gwg' + uidSuffix + ')' : s.bg;
    const bw = s.borderWidth ? '<circle cx="50" cy="50" r="' + (48.6 - s.borderWidth / 2) + '" fill="none" stroke="' + s.borderColor + '" stroke-width="' + s.borderWidth + '"/>' : '';
    const ticks = o.markers === 'lines' ? Array.from({ length: 60 }, (_, i) => { const major = i % 5 === 0; if (!major && o.minor === false) return ''; return rot(i * 6, '<line x1="50" y1="' + (major ? 6.5 : 6.5) + '" x2="50" y2="' + (major ? 12 : 8.6) + '" stroke="' + (major ? 'var(--gw-text)' : 'var(--gw-muted)') + '" stroke-width="' + (major ? 1.8 : .6) + '" stroke-linecap="round"/>'); }).join('') :
      o.markers === 'dots' ? Array.from({ length: 12 }, (_, i) => '<circle cx="' + (50 + 39 * Math.sin(i * Math.PI / 6)).toFixed(2) + '" cy="' + (50 - 39 * Math.cos(i * Math.PI / 6)).toFixed(2) + '" r="' + (i % 3 === 0 ? 2 : 1.2) + '" fill="' + (i % 3 === 0 ? 'var(--gw-accent)' : 'var(--gw-text)') + '"/>').join('') :
      o.markers === 'numerals' ? Array.from({ length: 12 }, (_, i) => '<text x="' + (50 + 36 * Math.sin(i * Math.PI / 6)).toFixed(2) + '" y="' + (50 - 36 * Math.cos(i * Math.PI / 6) + 3.2).toFixed(2) + '" text-anchor="middle" font-size="' + (o.roman ? 7.4 : 9) + '" fill="var(--gw-text)" style="font-family:var(--gw-font);font-weight:var(--gw-fw)">' + (o.roman ? ROMAN[i] : (i || 12)) + '</text>').join('') : '';
    return '<svg viewBox="0 0 100 100" class="gw-svg gw-dial" style="height:100%;max-width:100%;aspect-ratio:1;filter:' + (s.shadow !== 'none' ? 'drop-shadow(0 ' + (s.shadow === 'soft' ? 2 : s.shadow === 'medium' ? 4 : 7) + 'px ' + (s.shadow === 'soft' ? 5 : 9) + 'px rgba(0,0,0,.35))' : 'none') + ';opacity:1">' + defs +
      '<circle cx="50" cy="50" r="48.6" fill="' + fill + '" fill-opacity="' + (s.bgOpacity / 100) + '"/>' + bw + (o.face || '') + ticks + o.body + '</svg>';
  }
  const clockText = (c, y, size) => (c.o.showLabel && c.o.label ? '<text x="50" y="' + y + '" text-anchor="middle" font-size="' + size + '" letter-spacing="1.2" fill="var(--gw-muted)" style="font-family:var(--gw-font);font-weight:600">' + esc(c.o.label.toUpperCase()) + '</text>' : '');
  const clockWrap = svg => '<div class="gw-center" style="height:100%;width:100%">' + svg + '</div>';
  const dateText = c => time.formatDate(c.now, time.DATE_PRESETS[c.o.dateFormat] || 'EEE d');

  R.designs['analog.classic'] = c => {
    const a = clockAngles(c.now), roman = true;
    const body = clockText(c, 66, 4.4) +
      rot(a.h, '<polygon points="50,24 52.6,50 50,54 47.4,50" fill="var(--gw-text)"/>') +
      rot(a.m, '<polygon points="50,10 51.9,50 50,55 48.1,50" fill="var(--gw-text)"/>') +
      (c.o.showSeconds ? rot(a.s, '<line x1="50" y1="60" x2="50" y2="14" stroke="var(--gw-accent)" stroke-width=".9" stroke-linecap="round"/><circle cx="50" cy="14" r="1.2" fill="var(--gw-accent)"/>') : '') +
      '<circle cx="50" cy="50" r="2.6" fill="var(--gw-accent)"/><circle cx="50" cy="50" r="1" fill="var(--gw-text)"/>';
    const date = c.o.showDate ? '<text x="50" y="34" text-anchor="middle" font-size="4.6" fill="var(--gw-muted)" style="font-family:var(--gw-font)">' + esc(dateText(c)) + '</text>' : '';
    return clockWrap(dial(c, { markers: c.o.markers, roman: c.o.markers === 'numerals' && roman, body: date + body, face: '<circle cx="50" cy="50" r="44.5" fill="none" stroke="var(--gw-faint)" stroke-width=".5"/>' }));
  };
  R.designs['analog.minimal'] = c => {
    const a = clockAngles(c.now);
    const body = clockText(c, 70, 3.8) + (c.o.showDate ? '<text x="50" y="36" text-anchor="middle" font-size="4.4" fill="var(--gw-muted)" style="font-family:var(--gw-font);letter-spacing:.8">' + esc(dateText(c).toUpperCase()) + '</text>' : '') +
      rot(a.h, '<line x1="50" y1="50" x2="50" y2="27" stroke="var(--gw-text)" stroke-width="2.2" stroke-linecap="round"/>') +
      rot(a.m, '<line x1="50" y1="50" x2="50" y2="14" stroke="var(--gw-text)" stroke-width="1.2" stroke-linecap="round"/>') +
      (c.o.showSeconds ? rot(a.s, '<line x1="50" y1="56" x2="50" y2="12" stroke="var(--gw-accent)" stroke-width=".6" stroke-linecap="round"/>') : '') +
      '<circle cx="50" cy="50" r="1.8" fill="var(--gw-accent)"/>';
    return clockWrap(dial(c, { markers: c.o.markers, body }));
  };
  R.designs['analog.modern'] = c => {
    const a = clockAngles(c.now);
    const win = c.o.showDate ? '<rect x="64" y="46" width="13" height="8" rx="1.6" fill="var(--gw-faint)"/><text x="70.5" y="52" text-anchor="middle" font-size="5.4" fill="var(--gw-text)" style="font-family:var(--gw-font);font-weight:700">' + c.now.getDate() + '</text>' : '';
    const body = win + clockText(c, 70, 4) +
      rot(a.h, '<rect x="47.6" y="26" width="4.8" height="29" rx="2.4" fill="var(--gw-text)"/>') +
      rot(a.m, '<rect x="48.4" y="10" width="3.2" height="45" rx="1.6" fill="var(--gw-text)"/><rect x="48.4" y="10" width="3.2" height="14" rx="1.6" fill="var(--gw-accent)"/>') +
      (c.o.showSeconds ? rot(a.s, '<rect x="49.5" y="12" width="1" height="46" fill="var(--gw-accent)"/><circle cx="50" cy="58" r="2" fill="var(--gw-accent)"/>') : '') +
      '<circle cx="50" cy="50" r="3.2" fill="var(--gw-bg-solid,var(--gw-text))" stroke="var(--gw-accent)" stroke-width="1.4"/>';
    return clockWrap(dial(c, { markers: c.o.markers, body }));
  };
  R.designs['analog.orbit'] = c => {
    const a = clockAngles(c.now), orb = (r, deg, dot, col, w) => '<circle cx="50" cy="50" r="' + r + '" fill="none" stroke="var(--gw-faint)" stroke-width="' + w + '"/>' + rot(deg, '<circle cx="50" cy="' + (50 - r) + '" r="' + dot + '" fill="' + col + '"/>');
    const t = time.timeParts(c.now, false);
    const body = orb(41, a.s, 2.2, 'var(--gw-accent)', .5) + orb(31, a.m, 3.6, 'var(--gw-text)', .8) + orb(20, a.h, 5, 'var(--gw-accent)', 1.2) +
      (c.o.showSeconds ? '' : '') + '<text x="50" y="52.4" text-anchor="middle" font-size="7" fill="var(--gw-text)" style="font-family:var(--gw-font);font-weight:700;letter-spacing:-.2">' + t.h + ':' + t.mm + '</text>' +
      (c.o.showDate ? '<text x="50" y="58.6" text-anchor="middle" font-size="3.6" fill="var(--gw-muted)" style="font-family:var(--gw-font);letter-spacing:.8">' + esc(dateText(c).toUpperCase()) + '</text>' : '') + clockText(c, 90, 3.6);
    return clockWrap(dial(c, { markers: 'none', body }));
  };

  /* ------------------------------------------------------------ digital clock */
  const dtime = c => time.timeParts(c.now, c.o.hour12);
  const ddate = c => time.formatDate(c.now, c.o.dateFormat || 'EEE, d MMM');
  const lbl = c => (c.o.showLabel && c.o.label ? '<div style="' + FS(4.6) + 'letter-spacing:.16em;text-transform:uppercase;color:var(--gw-muted)">' + esc(c.o.label) + '</div>' : '');
  const ampm = (c, t, sz) => (c.o.hour12 && c.o.showAmPm ? '<span style="' + FS(sz) + 'font-weight:600;margin-left:' + U(1.4) + ';color:var(--gw-accent)">' + t.ampm + '</span>' : '');

  R.designs['digital.flip'] = c => {
    const t = dtime(c), big = c.size === 'small' ? 25 : c.size === 'medium' ? 40 : 42;
    const tile = (txt, w) => '<div class="gw-flip" style="' + FS(big) + 'padding:0 ' + U(2.2) + ';border-radius:' + U(3.4) + ';min-width:' + U(w || big * 0.92) + '"><span>' + txt + '</span></div>';
    return '<div class="gw-col gw-center" style="height:100%;gap:' + U(2.4) + '">' + lbl(c) +
      '<div class="gw-row" style="gap:' + U(1.8) + ';align-items:center">' + tile(t.hh) + '<b style="' + FS(big * 0.45) + 'color:var(--gw-accent)">:</b>' + tile(t.mm) + (c.o.seconds && c.size !== 'small' ? '<div class="gw-col" style="gap:' + U(1) + '"><div class="gw-flip" style="' + FS(big * 0.4) + 'padding:' + U(.8) + ' ' + U(1.8) + ';border-radius:' + U(2) + '"><span>' + t.ss + '</span></div>' + (c.o.hour12 && c.o.showAmPm ? '<span style="' + FS(4) + 'text-align:center;color:var(--gw-accent)">' + t.ampm + '</span>' : '') + '</div>' : (c.o.hour12 && c.o.showAmPm ? '<span style="' + FS(5) + 'color:var(--gw-accent);align-self:flex-end">' + t.ampm + '</span>' : '')) + '</div>' +
      (c.o.showDate ? '<div style="' + FS(5) + 'color:var(--gw-muted)">' + esc(ddate(c)) + '</div>' : '') + '</div>';
  };
  R.designs['digital.minimal'] = c => {
    const t = dtime(c), big = c.size === 'small' ? 29 : c.size === 'medium' ? 48 : 48;
    return '<div class="gw-col" style="height:100%;justify-content:center;gap:' + U(2) + '">' + lbl(c) +
      '<div style="' + FS(big) + 'line-height:.95;letter-spacing:-.05em;font-weight:var(--gw-fw);white-space:nowrap">' + t.hh + '<span style="color:var(--gw-accent);opacity:' + (c.now.getSeconds() % 2 ? .25 : 1) + '">:</span>' + t.mm + (c.o.seconds ? '<small style="' + FS(big * 0.3) + 'color:var(--gw-muted);letter-spacing:0;margin-left:' + U(1.4) + '">' + t.ss + '</small>' : '') + ampm(c, t, big * 0.2) + '</div>' +
      (c.o.showDate ? '<div style="' + FS(5.4) + 'color:var(--gw-muted)">' + esc(ddate(c)) + '</div>' : '') + '</div>';
  };
  R.designs['digital.display'] = c => {
    const t = dtime(c), big = c.size === 'small' ? 24 : c.size === 'medium' ? 36 : 38, txt = t.hh + ':' + t.mm + (c.o.seconds ? ':' + t.ss : '');
    const ghost = (t.hh + ':' + t.mm + (c.o.seconds ? ':' + t.ss : '')).replace(/\d/g, '8');
    return '<div class="gw-col gw-center" style="height:100%;gap:' + U(2) + '"><div class="gw-lcd">' + lbl(c) +
      '<div style="position:relative;' + FS(big * (c.o.seconds ? 0.8 : 1)) + 'line-height:1;letter-spacing:.04em;white-space:nowrap"><span style="position:absolute;inset:0;opacity:.1">' + ghost + '</span><span style="position:relative;text-shadow:0 0 ' + U(3) + ' var(--gw-text)">' + txt + '</span></div>' +
      '<div class="gw-row" style="justify-content:space-between;' + FS(4.4) + 'opacity:.8;gap:' + U(4) + '">' + (c.o.showDate ? '<span>' + esc(ddate(c).toUpperCase()) + '</span>' : '<span></span>') + (c.o.hour12 && c.o.showAmPm ? '<b>' + t.ampm + '</b>' : '') + '</div></div></div>';
  };
  R.designs['digital.editorial'] = c => {
    const t = dtime(c), big = c.size === 'small' ? 25 : c.size === 'medium' ? 38 : 40;
    const kick = c.o.showLabel && c.o.label ? c.o.label : time.DAY_NAMES[c.now.getDay()];
    return '<div class="gw-col" style="height:100%;justify-content:space-between"><div style="' + FS(4.4) + 'letter-spacing:.22em;text-transform:uppercase;color:var(--gw-accent);border-bottom:1px solid var(--gw-text);padding-bottom:' + U(1.6) + ';display:flex;justify-content:space-between"><b>' + esc(kick) + '</b>' + (c.o.seconds ? '<span style="font-variant-numeric:tabular-nums">' + t.ss + '″</span>' : '') + '</div>' +
      '<div style="' + FS(big) + 'line-height:.9;letter-spacing:-.035em;font-weight:var(--gw-fw)">' + t.hh + ':' + t.mm + (c.o.hour12 && c.o.showAmPm ? '<i style="' + FS(big * 0.22) + 'font-weight:400;margin-left:' + U(1.4) + '">' + t.ampm.toLowerCase() + '</i>' : '') + '</div>' +
      (c.o.showDate ? '<div style="' + FS(5) + 'font-style:italic;color:var(--gw-muted)">' + esc(ddate(c)) + '</div>' : '<div></div>') + '</div>';
  };

  /* ------------------------------------------------------------ quote */
  function currentQuote(c) {
    const q = time.pickQuote(c.o.quotes || [], c.o, c.now, c.id || c.cfg.designId);
    return q;
  }
  const qSize = (c, text, base) => { const n = text.length, k = n < 50 ? 1 : n < 90 ? .82 : n < 140 ? .68 : .56; return base * k * (c.size === 'small' ? .74 : c.size === 'large' ? 1.12 : 1); };
  const favBtn = (c, q, style) => c.o.favBtn && q ? '<button type="button" class="gw-hit gw-fav' + (q.fav ? ' on' : '') + '" data-gw="quote-fav" data-id="' + esc(q.id) + '" aria-label="Favourite quote" style="' + (style || '') + '">' + heart(q.fav) + '</button>' : '';
  const qEmpty = () => empty('No quotes yet', 'Add some in the studio');
  R.designs['quote.editorial'] = c => {
    const q = currentQuote(c); if (!q) return qEmpty();
    return '<div class="gw-col" style="height:100%;justify-content:center;gap:' + U(3) + ';position:relative"><div style="height:' + U(.6) + ';width:' + U(10) + ';background:var(--gw-accent)"></div>' +
      '<div style="' + FS(qSize(c, q.text, 11)) + 'line-height:1.22;letter-spacing:-.01em;' + (c.o.italic ? 'font-style:italic;' : '') + 'display:-webkit-box;-webkit-line-clamp:' + rows(c, 4, 4, 8) + ';-webkit-box-orient:vertical;overflow:hidden">' + (c.o.showMarks ? '“' : '') + esc(q.text) + (c.o.showMarks ? '”' : '') + '</div>' +
      (c.o.showAuthor && q.author ? '<div style="' + FS(4.6) + 'letter-spacing:.16em;text-transform:uppercase;color:var(--gw-accent)">' + esc(q.author) + '</div>' : '') + favBtn(c, q, 'position:absolute;right:0;top:0') + '</div>';
  };
  R.designs['quote.postcard'] = c => {
    const q = currentQuote(c); if (!q) return qEmpty();
    return '<div class="gw-col gw-center" style="height:100%;gap:' + U(1.8) + ';text-align:center;position:relative">' +
      (c.o.showMarks && c.size !== 'small' ? '<div style="' + FS(18) + 'line-height:.5;height:' + U(7) + ';color:var(--gw-accent);font-family:Georgia,serif">“</div>' : '') +
      '<div style="' + FS(qSize(c, q.text, 9.6)) + 'line-height:1.3;' + (c.o.italic ? 'font-style:italic;' : '') + 'display:-webkit-box;-webkit-line-clamp:' + rows(c, 3, 3, 6) + ';-webkit-box-orient:vertical;overflow:hidden">' + esc(q.text) + '</div>' +
      (c.o.showAuthor && q.author ? '<div class="gw-row" style="gap:' + U(2) + ';align-items:center;' + FS(4.4) + 'color:var(--gw-accent)"><i style="width:' + U(5) + ';height:1px;background:var(--gw-accent)"></i>' + esc(q.author) + '<i style="width:' + U(5) + ';height:1px;background:var(--gw-accent)"></i></div>' : '') + favBtn(c, q, 'position:absolute;right:0;bottom:0') + '</div>';
  };
  R.designs['quote.plain'] = c => {
    const q = currentQuote(c); if (!q) return qEmpty();
    return '<div class="gw-col" style="height:100%;justify-content:center;gap:' + U(3) + ';position:relative"><div style="' + FS(qSize(c, q.text, 8.6)) + 'line-height:1.45;' + (c.o.italic ? 'font-style:italic;' : '') + 'display:-webkit-box;-webkit-line-clamp:' + rows(c, 5, 4, 8) + ';-webkit-box-orient:vertical;overflow:hidden">' + (c.o.showMarks ? '“' : '') + esc(q.text) + (c.o.showMarks ? '”' : '') + '</div>' +
      (c.o.showAuthor && q.author ? '<div style="' + FS(4.4) + 'color:var(--gw-muted)">' + esc(q.author) + '</div>' : '') + favBtn(c, q, 'position:absolute;right:0;bottom:0;opacity:.8') + '</div>';
  };
  R.designs['quote.poster'] = c => {
    const q = currentQuote(c); if (!q) return qEmpty();
    return '<div class="gw-col" style="height:100%;justify-content:space-between;position:relative"><div style="' + FS(qSize(c, q.text, 12.4)) + 'line-height:.98;letter-spacing:-.02em;text-transform:uppercase;' + (c.o.italic ? 'font-style:italic;' : '') + 'display:-webkit-box;-webkit-line-clamp:' + rows(c, 4, 4, 7) + ';-webkit-box-orient:vertical;overflow:hidden">' + esc(q.text) + '</div>' +
      '<div class="gw-row" style="align-items:center;justify-content:space-between;gap:' + U(2) + '">' + (c.o.showAuthor && q.author ? '<span style="' + FS(4.2) + 'background:var(--gw-accent);color:var(--gw-bg-solid,#fff);padding:' + U(1) + ' ' + U(2.6) + ';border-radius:99px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;max-width:78%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(q.author) + '</span>' : '<span></span>') + favBtn(c, q, 'position:static') + '</div></div>';
  };

  /* ------------------------------------------------------------ time progress */
  function tpData(c) {
    const p = time.timeProgress(c.now, c.o.weekStart), ids = (c.o.periods && c.o.periods.length ? c.o.periods : ['day']).filter(k => p[k]);
    return ids.map(k => Object.assign({ id: k }, p[k], { name: k === 'day' ? 'Today' : k === 'week' ? 'Week' : k === 'month' ? p[k].label : p[k].label }));
  }
  const pctTxt = v => Math.floor(v.pct) + '%';
  R.designs['timeprogress.rings'] = c => {
    const items = tpData(c), n = items.length, cols = c.size === 'medium' ? n : n > 2 ? 2 : n;
    const dia = c.size === 'medium' ? (n > 3 ? 42 : 50) : c.size === 'small' ? (n > 2 ? 30 : 42) : (n > 2 ? 36 : 50);
    return '<div class="gw-grid gw-center" style="height:100%;grid-template-columns:repeat(' + cols + ',1fr);gap:' + U(2.2) + ';align-content:center">' + items.map(v => '<div class="gw-col gw-center" style="gap:' + U(.8) + '"><div style="position:relative;width:' + U(dia) + ';height:' + U(dia) + '">' + ring(v.pct, { sw: n > 2 ? 11 : 9 }) +
      (c.o.showPercent ? '<div class="gw-center" style="position:absolute;inset:0;' + FS(dia * 0.26) + 'font-weight:700;font-variant-numeric:tabular-nums">' + pctTxt(v) + '</div>' : '') + '</div>' +
      (c.o.showLabels ? '<span style="' + FS(4) + 'color:var(--gw-muted);text-transform:uppercase;letter-spacing:.1em">' + esc(v.name) + '</span>' : '') +
      (c.o.showRemaining && c.size === 'large' ? '<span style="' + FS(3.6) + 'color:var(--gw-muted)">' + time.humanRemaining(v.remaining) + ' left</span>' : '') + '</div>').join('') + '</div>';
  };
  R.designs['timeprogress.bars'] = c => {
    const items = tpData(c), gap = c.size === 'small' ? 1.4 : 2.4;
    return '<div class="gw-col" style="height:100%;justify-content:center;gap:' + U(gap + 1.2) + '">' + items.map(v => '<div class="gw-col" style="gap:' + U(gap * 0.6) + '"><div class="gw-row" style="justify-content:space-between;align-items:baseline;' + FS(c.size === 'small' ? 4.8 : 5.4) + '">' +
      (c.o.showLabels ? '<b style="letter-spacing:.02em">' + esc(v.name) + '</b>' : '<span></span>') + '<span style="color:var(--gw-muted);font-variant-numeric:tabular-nums">' + (c.o.showRemaining && c.size !== 'small' ? time.humanRemaining(v.remaining) + ' left · ' : '') + (c.o.showPercent ? '<b style="color:var(--gw-text)">' + pctTxt(v) + '</b>' : '') + '</span></div>' + bar(v.pct, { h: U(c.size === 'small' ? 1.6 : 2.2), color: 'var(--gw-prog)' }) + '</div>').join('') + '</div>';
  };
  R.designs['timeprogress.grid'] = c => {
    const all = time.timeProgress(c.now, c.o.weekStart), per = c.o.gridPeriod || 'year', v = all[per] || all.year;
    const total = per === 'day' ? 24 : per === 'month' ? new Date(c.now.getFullYear(), c.now.getMonth() + 1, 0).getDate() : 52;
    const cols = per === 'day' ? 8 : per === 'month' ? 8 : 13, filled = v.pct / 100 * total;
    const dots = Array.from({ length: total }, (_, i) => { const f = Math.max(0, Math.min(1, filled - i)); return '<i style="background:' + (f >= 1 ? 'var(--gw-prog)' : f > 0 ? 'linear-gradient(90deg,var(--gw-prog) ' + f * 100 + '%,var(--gw-faint) ' + f * 100 + '%)' : 'var(--gw-faint)') + '"></i>'; }).join('');
    const label = per === 'day' ? 'Today' : per === 'month' ? v.label : v.label;
    const info = '<div class="gw-col" style="justify-content:center;gap:' + U(1) + ';flex:none">' + (c.o.showPercent ? '<b style="' + FS(c.size === 'small' ? 15 : 18) + 'line-height:1;font-variant-numeric:tabular-nums">' + pctTxt(v) + '</b>' : '') + (c.o.showLabels ? '<span style="' + FS(4.4) + 'color:var(--gw-muted);text-transform:uppercase;letter-spacing:.1em">' + esc(label) + '</span>' : '') + (c.o.showRemaining ? '<span style="' + FS(4) + 'color:var(--gw-muted)">' + time.humanRemaining(v.remaining) + ' left</span>' : '') + '</div>';
    const grid = '<div class="gw-dots" style="grid-template-columns:repeat(' + cols + ',1fr);gap:' + U(c.size === 'small' ? 1.2 : 1.8) + ';flex:1;align-content:center;min-width:0;max-height:100%">' + dots + '</div>';
    return '<div class="gw-' + (c.size === 'large' ? 'col' : 'row') + '" style="height:100%;gap:' + U(5) + ';align-items:' + (c.size === 'large' ? 'stretch' : 'center') + '">' + info + grid + '</div>';
  };
  R.designs['timeprogress.type'] = c => {
    const items = tpData(c), first = items[0], rest = items.slice(1);
    return '<div class="gw-col" style="height:100%;justify-content:space-between"><div class="gw-row" style="justify-content:space-between;align-items:flex-start"><div style="' + FS(c.size === 'small' ? 24 : c.size === 'medium' ? 33 : 38) + 'line-height:.85;letter-spacing:-.05em;font-variant-numeric:tabular-nums">' + Math.floor(first.pct) + '<span style="' + FS(10) + 'color:var(--gw-accent)">%</span></div>' +
      (c.o.showLabels ? '<div style="' + FS(4.4) + 'letter-spacing:.2em;text-transform:uppercase;color:var(--gw-accent);text-align:right;line-height:1.5">of the<br>' + esc(first.id) + '<br>' + (c.o.showRemaining ? '<span style="color:var(--gw-muted);letter-spacing:.06em">' + time.humanRemaining(first.remaining) + ' left</span>' : '') + '</div>' : '') + '</div>' +
      (rest.length ? '<div class="gw-row" style="gap:' + U(4) + ';border-top:1px solid var(--gw-text);padding-top:' + U(2) + ';justify-content:space-between">' + rest.map(v => '<div class="gw-col" style="gap:' + U(.4) + '"><b style="' + FS(c.size === 'small' ? 7 : 9) + 'line-height:1;font-variant-numeric:tabular-nums">' + pctTxt(v) + '</b>' + (c.o.showLabels ? '<span style="' + FS(3.6) + 'letter-spacing:.14em;text-transform:uppercase;color:var(--gw-muted)">' + v.id + '</span>' : '') + '</div>').join('') + '</div>' : '') + '</div>';
  };

  /* ------------------------------------------------------------ core render */
  R.needsTick = cfg => ['analog', 'digital', 'countdown', 'timeprogress', 'quote'].includes(cfg.type);

  /** The full widget as an HTML string. */
  R.html = function (cfg, ctx) {
    ctx = ctx || {};
    const fn = R.designs[cfg.designId];
    const type = cfg.type;
    const needsData = WG.registry.TYPES[type].kind === 'connected';
    const c = { cfg, o: cfg.opts, s: cfg.style, size: cfg.size, now: ctx.now || new Date(), preview: !!ctx.preview, id: ctx.id || '', data: ctx.data !== undefined ? ctx.data : (needsData ? WG.data.dataFor(cfg, !!ctx.preview) : null) };
    let inner = '';
    try { inner = fn ? fn(c) : empty('Design unavailable', cfg.designId); } catch (e) { inner = empty('Widget error', String(e && e.message || e)); }
    const bg = type === 'analog' ? '' : '<div class="gw-bg" style="background:' + engine.backgroundCss(cfg) + ';opacity:var(--gw-bgop)"></div>';
    const flexAlign = type === 'analog' ? '' : '';
    return '<div class="gw gw-' + cfg.size + ' gwt-' + type + '" data-design="' + cfg.designId + '" style="' + engine.cssVars(cfg) + ';--gw-bg-solid:' + cfg.style.bg + '">' + bg + '<div class="gw-in" ' + flexAlign + '>' + inner + '</div></div>';
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
