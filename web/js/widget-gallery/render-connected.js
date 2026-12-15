/*
 * Widget Gallery V2 — renderers for the app-connected widgets (To-do, Habits, Goals, Syllabus).
 * They only *render* data handed to them by the Existing App Data Adapters (data.js) and never
 * keep a copy of it. Every design measures its content in units and uses `fitList` to decide
 * how many rows fit, so nothing is ever cut off.
 */
(function (root) {
  'use strict';
  const WG = root.WidgetGallery;
  const R = WG.render, { esc, U, FS, clamp, h, fitList } = R, { time } = WG;
  const ell = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;';
  const ICON = h.ICONS;
  const rows = R.rows;

  /* ================================================================== TO-DO */
  /** The header toolbar shared by every to-do design: add (+), refresh and settings. */
  function todoActions(c, o) {
    o = o || {}; const base = o.size || 10, b = Number(c.o.actionButtonSize) || base, ic = (o.icon || 6.4) * (b / base), col = o.color || 'var(--gw-icon)';
    const btn = (act, svg, label, cls) => h.hit(act, svg, { label, cls: 'gw-ibtn ' + (cls || ''), style: 'width:' + U(b) + ';height:' + U(b) + ';color:' + col + ';--ic:' + U(ic) });
    return '<span class="gw-actions" style="gap:' + U(o.gap == null ? 0.4 : o.gap) + '">' + (c.o.quickAdd ? btn('todo-add', ICON.plus, 'Add task') : '') + btn('todo-refresh', ICON.refresh, 'Refresh tasks', c.loading ? 'spin' : '') + btn('todo-settings', ICON.gear, 'Widget settings') + '</span>';
  }
  const actionsW = (c, b) => (c.o.quickAdd ? 3 : 2) * (Number(c.o.actionButtonSize) || b || 10);
  const fmtDue = (c, t) => { if (!t.due) return ''; const d = time.parseLocal(String(t.due).slice(0, 10)); return d ? time.formatDate(d, c.o.dateFormat || 'dd-MM') : ''; };
  const todoEmpty = (c) => '<div class="gw-empty">' + '<span class="gw-empty-ic">' + ICON.plus + '</span><b style="' + FS(7) + '">' + (c.data.empty ? 'No tasks yet' : 'All clear') + '</b><span style="' + FS(4.8) + '">' + (c.data.empty ? (c.o.quickAdd ? 'Tap + to add your first task' : 'Add tasks in the To-Do app') : 'Nothing to do here — enjoy it') + '</span></div>';
  const doneStyleOf = (c, t) => t.done ? (c.o.doneStyle === 'fade' ? 'opacity:.4;' : 'text-decoration:line-through;opacity:.5;') : '';
  const taskCheck = (c, t, size, style) => c.o.checks ? h.hit('todo-toggle', h.check(t.done, { size }), { id: t.id, label: t.done ? 'Mark not done' : 'Mark done', cls: 'gw-chk', style: style || '' }) : '';
  const title = (c, t) => c.o.uppercase ? t.title.toUpperCase() : t.title;

  /** Display list: tasks (+ today's completed ones) with optional group headings. */
  function todoItems(c) {
    const d = c.data, base = d.tasks.map(t => Object.assign({ done: false }, t));
    if (c.o.doneStyle !== 'hide') (d.justDone || []).forEach(t => base.push(Object.assign({ done: true }, t)));
    if (c.o.group === 'none' || !c.o.group) return base.map(t => ({ k: 't', t }));
    const keyOf = c.o.group === 'list' ? (t => t.listName || 'Tasks') : (t => t.done ? 'Done today' : t.group);
    const order = c.o.group === 'list' ? [] : ['Previous', 'Today', 'Upcoming', 'No date', 'Done today'];
    const buckets = new Map(); order.forEach(k => buckets.set(k, []));
    base.forEach(t => { const k = keyOf(t); if (!buckets.has(k)) buckets.set(k, []); buckets.get(k).push(t); });
    const out = []; buckets.forEach((list, k) => { if (list.length) { out.push({ k: 'h', label: k }); list.forEach(t => out.push({ k: 't', t })); } });
    return out;
  }
  /** Fit display items into `avail` units; returns html and whether tasks were left out. */
  function renderFitted(c, items, avail, m, rowHtml) {
    const subsOf = it => it.k === 't' && m.subs && c.o.subtasks && c.size !== 'small' ? Math.min(it.t.subs.length, m.maxSubs) : 0;
    const hOf = it => it.k === 'h' ? m.head : m.row + subsOf(it) * (m.sub || 0);
    const moreH = 6;
    const place = (limit) => {
      const out = []; let used = 0, full = true;
      for (const it of items) {
        const hh = hOf(it);
        if (used + hh <= limit + 0.01) { out.push({ it, subs: subsOf(it) }); used += hh; continue; }
        // a task that only fits without (all of) its subtasks still goes in, with as many as fit
        if (it.k === 't' && used + m.row <= limit + 0.01) { out.push({ it, subs: m.sub ? Math.max(0, Math.floor((limit - used - m.row) / m.sub)) : 0 }); }
        full = false; break;
      }
      return { out, full };
    };
    let r = place(avail);
    if (!r.full) r = place(avail - moreH);
    while (r.out.length && r.out[r.out.length - 1].it.k === 'h') r.out.pop();
    const shownTasks = r.out.filter(x => x.it.k === 't').length, hidden = items.filter(i => i.k === 't').length - shownTasks;
    const html = r.out.map(x => x.it.k === 'h' ? '<div class="gw-gh" style="' + FS(4.8) + 'height:' + U(m.head) + '">' + esc(x.it.label) + '</div>' : rowHtml(x.it.t, x.subs)).join('') +
      (hidden ? '<div class="gw-more" style="' + FS(4.6) + '">+' + hidden + ' more</div>' : '');
    return { html, shown: r.out.length };
  }
  const subsHtml = (c, t, m, indent, n) => m.subs && c.o.subtasks && c.size !== 'small' ? t.subs.slice(0, n == null ? m.maxSubs : n).map(s => '<div class="gw-sub" style="' + FS(m.subF) + 'height:' + U(m.sub) + ';padding-left:' + U(indent) + (s.done ? ';text-decoration:line-through;opacity:.5' : '') + '">— ' + esc(s.text) + '</div>').join('') : '';
  const listWrap = (inner, extra) => '<div class="gw-list" style="' + (extra || '') + '">' + inner + '</div>';

  /* ---- Clean List (reference design): coloured header band + grouped list */
  R.flush['todo.clean'] = true;
  R.designs['todo.clean'] = c => {
    const d = c.data, hh = c.size === 'medium' ? 17 : 16, m = { head: 8.2, row: c.size === 'small' ? 11 : 11.4, sub: 7.2, subF: 6, maxSubs: c.size === 'large' ? 3 : 2, subs: true };
    const body = c.ah + 2 * c.pad - hh - c.pad * 0.5 - 1;
    const items = todoItems(c);
    const fitted = renderFitted(c, items, body, m, (t, nSubs) => {
      const chk = c.o.checks;
      return '<div class="gw-trow" style="' + doneStyleOf(c, t) + '"><div class="gw-row" style="align-items:center;min-height:' + U(m.row - 1) + ';gap:' + U(2.4) + '">' + taskCheck(c, t, 5.2) +
        '<span style="flex:1;' + FS(7.4) + 'font-weight:800;letter-spacing:' + (c.o.uppercase ? '.01em' : '0') + ';' + ell + '">' + esc(title(c, t)) + '</span>' +
        (c.o.due && t.due ? '<span style="' + FS(5.4) + 'font-weight:700;flex:none;color:' + (t.overdue && !t.done ? 'var(--gw-accent)' : 'var(--gw-muted)') + '">' + esc(fmtDue(c, t)) + '</span>' : '') + '</div>' +
        subsHtml(c, t, m, chk ? 8.2 : 2, nSubs) + '</div>';
    });
    return '<div class="gw-head" style="height:' + U(hh) + ';padding:0 ' + U(c.pad * 0.55) + ' 0 ' + U(c.pad) + '"><b style="flex:1;' + FS(c.size === 'small' ? 7.6 : 8.4) + 'letter-spacing:-.01em;' + ell + '">' + esc(c.o.title) + (c.o.count && c.size !== 'small' && items.length ? '<span class="gw-hc" style="' + FS(5.4) + '">' + d.remaining + '</span>' : '') + '</b>' + todoActions(c, { size: 10.4, icon: 6.6 }) + '</div>' +
      '<div class="gw-load-line"></div>' +
      '<div class="gw-body" style="padding:' + U(1.6) + ' ' + U(c.pad) + ' 0">' + (items.length ? listWrap(fitted.html) : todoEmpty(c)) + '</div>';
  };

  /* ---- Editorial Checklist: ruled paper */
  R.designs['todo.checklist'] = c => {
    const d = c.data, line = c.size === 'small' ? 9 : 9.2, mast = 10;
    const items = todoItems(c).filter(i => i.k === 't');
    const fitted = renderFitted(c, items, c.ah - mast - 2, { head: 0, row: line, subs: false }, t =>
      '<div class="gw-row" style="height:' + U(line) + ';align-items:center;gap:' + U(2.4) + ';' + FS(6) + doneStyleOf(c, t) + '">' + taskCheck(c, t, 4.4, 'border-radius:50%') + '<span style="flex:1;' + ell + (c.o.uppercase ? 'text-transform:uppercase;' : '') + '">' + esc(t.title) + '</span>' + (c.o.due && t.due ? '<i style="' + FS(4.6) + 'color:var(--gw-muted);flex:none">' + esc(fmtDue(c, t)) + '</i>' : '') + '</div>');
    return '<div class="gw-col" style="height:100%"><div class="gw-row" style="justify-content:space-between;align-items:center;height:' + U(mast) + '"><b style="' + FS(8.4) + 'font-style:italic;' + ell + '">' + esc(c.o.title) + '</b><span class="gw-row" style="align-items:center;gap:' + U(1) + '">' + (c.o.count ? '<span style="' + FS(4.6) + 'color:var(--gw-muted);margin-right:' + U(1) + '">' + d.remaining + ' to do</span>' : '') + todoActions(c, { size: 8.4, icon: 5.4, color: 'var(--gw-primary)' }) + '</span></div>' +
      '<div class="gw-col" style="flex:1;min-height:0;margin-left:' + U(2.6) + ';padding-left:' + U(4.4) + ';border-left:1.5px solid var(--gw-primary);background:repeating-linear-gradient(to bottom,transparent 0,transparent calc(var(--gw-u)*' + (line - 0.12) + '),var(--gw-faint) calc(var(--gw-u)*' + (line - 0.12) + '),var(--gw-faint) calc(var(--gw-u)*' + line + '))">' + (items.length ? fitted.html : todoEmpty(c)) + '</div></div>';
  };

  /* ---- Compact Cards */
  R.designs['todo.cards'] = c => {
    const d = c.data, hh = 10.4, gap = 1.8, rowH = c.size === 'small' ? 12 : 12.6;
    const items = todoItems(c).filter(i => i.k === 't');
    const fitted = renderFitted(c, items, c.ah - hh - 1.6, { head: 0, row: rowH + gap, subs: false }, t =>
      '<div class="gw-row gw-card" style="height:' + U(rowH) + ';align-items:center;gap:' + U(2.6) + ';padding:0 ' + U(3) + ';margin-bottom:' + U(gap) + ';border-radius:' + U(3.6) + ';border-left:' + U(1) + ' solid ' + (t.color || 'var(--gw-primary)') + ';' + doneStyleOf(c, t) + '">' + taskCheck(c, t, 4.8, 'border-radius:50%') +
      '<span style="flex:1;' + FS(6) + 'font-weight:700;' + ell + '">' + esc(title(c, t)) + '</span>' + (c.o.due && t.due ? '<span class="gw-chip" style="' + FS(4.2) + (t.overdue && !t.done ? 'background:var(--gw-primary);color:var(--gw-onprimary)' : '') + '">' + esc(fmtDue(c, t)) + '</span>' : '') + '</div>');
    return '<div class="gw-col" style="height:100%"><div class="gw-row" style="justify-content:space-between;align-items:center;height:' + U(hh) + ';margin-bottom:' + U(1.6) + '"><span class="gw-row" style="gap:' + U(2) + ';align-items:center;min-width:0"><b style="' + FS(7.2) + ell + '">' + esc(c.o.title) + '</b>' + (c.o.count ? '<span class="gw-chip solid" style="' + FS(4.4) + '">' + d.remaining + '</span>' : '') + '</span>' + todoActions(c, { size: 9, icon: 5.8 }) + '</div>' +
      '<div class="gw-col" style="flex:1;min-height:0">' + (items.length ? fitted.html : todoEmpty(c)) + '</div></div>';
  };

  /* ---- Minimal Daily */
  R.designs['todo.focus'] = c => {
    const d = c.data, now = c.now, f = Math.min(c.ah * 0.5, c.size === 'small' ? 30 : 34), n = rows(c, 1, 3, 6);
    const list = d.tasks.slice(0, n);
    const lineH = c.size === 'small' ? 10 : 9.6;
    const items = list.map(t => '<div class="gw-row" style="height:' + U(lineH) + ';align-items:center;gap:' + U(2.2) + ';' + FS(c.size === 'small' ? 6.6 : 6.2) + '">' + taskCheck(c, Object.assign({ done: false }, t), 4.4, 'border-radius:50%') + '<span style="flex:1;' + ell + '">' + esc(title(c, t)) + '</span>' + (c.o.due && t.due ? '<span style="' + FS(4.4) + 'color:var(--gw-muted)">' + esc(fmtDue(c, t)) + '</span>' : '') + '</div>').join('');
    const left = '<div class="gw-col" style="flex:none;justify-content:space-between;min-width:' + U(c.size === 'small' ? 30 : 34) + '"><span style="' + FS(4.6) + 'letter-spacing:.18em;text-transform:uppercase;color:var(--gw-accent);font-weight:700">' + esc(time.formatDate(now, 'EEE')) + '</span><span style="' + FS(f) + 'line-height:.85;letter-spacing:-.05em;font-weight:800">' + now.getDate() + '</span><span style="' + FS(4.6) + 'color:var(--gw-muted)">' + (c.o.count ? d.remaining + ' left' : esc(time.formatDate(now, 'MMM'))) + '</span></div>';
    const right = '<div class="gw-col" style="flex:1;min-width:0;min-height:0"><div class="gw-row" style="justify-content:space-between;align-items:center;height:' + U(9) + '"><b style="' + FS(5) + 'letter-spacing:.16em;text-transform:uppercase;color:var(--gw-muted);' + ell + '">' + esc(c.o.title) + '</b>' + todoActions(c, { size: 8.6, icon: 5.2, color: 'var(--gw-text)', gap: 0 }) + '</div><div class="gw-col" style="flex:1;justify-content:center;min-height:0">' + (items || todoEmpty(c)) + '</div></div>';
    return '<div class="gw-row" style="height:100%;gap:' + U(5) + '">' + left + right + '</div>';
  };

  /* ---- Calendar Tasks */
  R.designs['todo.calendar'] = c => {
    const d = c.data, today = new Date(c.now.getFullYear(), c.now.getMonth(), c.now.getDate()), dayMs = 86400000;
    const start = new Date(today.getTime() - ((today.getDay() + 6) % 7) * dayMs);   // Monday
    const cell = i => { const day = new Date(start.getTime() + i * dayMs), n = d.tasks.filter(t => t.dueISO && t.dueISO >= day.getTime() && t.dueISO < day.getTime() + dayMs).length; return { day, n, today: day.getTime() === today.getTime() }; };
    const strip = '<div class="gw-row" style="gap:' + U(1) + ';margin:' + U(1.4) + ' 0 ' + U(1.8) + '">' + Array.from({ length: 7 }, (_, i) => cell(i)).map(x => '<div class="gw-col gw-center" style="flex:1;gap:' + U(.6) + '"><span style="' + FS(3.8) + 'color:var(--gw-muted);font-weight:700">' + 'MTWTFSS'[(x.day.getDay() + 6) % 7] + '</span><span class="gw-center" style="width:' + U(7.8) + ';height:' + U(7.8) + ';border-radius:50%;' + FS(4.8) + 'font-weight:800;' + (x.today ? 'background:var(--gw-primary);color:var(--gw-onprimary)' : '') + '">' + x.day.getDate() + '</span><i style="width:' + U(1.4) + ';height:' + U(1.4) + ';border-radius:50%;background:' + (x.n ? 'var(--gw-accent)' : 'transparent') + '"></i></div>').join('') + '</div>';
    const hh = 10, stripH = 21.6;
    const items = d.tasks.map(t => ({ k: 't', t: Object.assign({ done: false }, t) }));
    const fitted = renderFitted(c, items, c.ah - hh - stripH, { head: 0, row: 9.4, subs: false }, t =>
      '<div class="gw-row" style="height:' + U(9.4) + ';align-items:center;gap:' + U(2.4) + ';' + FS(6) + doneStyleOf(c, t) + '">' + taskCheck(c, t, 4.6, 'border-radius:50%') + '<span style="flex:1;' + ell + '">' + esc(t.title) + '</span>' + (c.o.due && t.due ? '<span style="' + FS(4.6) + 'color:' + (t.overdue ? 'var(--gw-accent)' : 'var(--gw-muted)') + ';font-weight:700">' + esc(fmtDue(c, t)) + '</span>' : '') + '</div>');
    return '<div class="gw-col" style="height:100%"><div class="gw-row" style="justify-content:space-between;align-items:center;height:' + U(hh) + '"><b style="' + FS(7.4) + ell + '">' + esc(c.o.title) + ' <span style="color:var(--gw-muted);font-weight:600;' + FS(5) + '">' + esc(time.formatDate(c.now, 'MMM')) + '</span></b>' + todoActions(c, { size: 9, icon: 5.6, color: 'var(--gw-primary)' }) + '</div>' + strip +
      '<div class="gw-col" style="flex:1;min-height:0">' + (items.length ? fitted.html : todoEmpty(c)) + '</div></div>';
  };

  /* ---- Progress Focus */
  R.designs['todo.ring'] = c => {
    const d = c.data, pct = d.total ? d.doneToday / d.total * 100 : 100, large = c.size === 'large';
    const dia = large ? 26 : Math.min(c.ah, 46), hh = 10;
    const ringEl = '<div style="position:relative;flex:none;width:' + U(dia) + ';height:' + U(dia) + '">' + h.ring(pct, { sw: 10, color: 'var(--gw-primary)', track: 'rgba(255,255,255,.4)', anim: c.anim }) + '<div class="gw-center" style="position:absolute;inset:0;flex-direction:column;line-height:1"><b style="' + FS(dia * 0.26) + '">' + Math.round(pct) + '%</b>' + (dia > 30 ? '<span style="' + FS(3.8) + 'opacity:.7">' + d.doneToday + '/' + d.total + ' done</span>' : '') + '</div></div>';
    const head = '<div class="gw-row" style="justify-content:space-between;align-items:center;height:' + U(hh) + '"><b style="' + FS(7) + ell + '">' + esc(c.o.title) + '</b>' + todoActions(c, { size: 9, icon: 5.6, color: 'var(--gw-primary)' }) + '</div>';
    const avail = large ? c.ah - Math.max(hh, dia) - 2 : c.ah - hh - 1;
    const items = d.tasks.map(t => ({ k: 't', t: Object.assign({ done: false }, t) }));
    const fitted = renderFitted(c, items, avail, { head: 0, row: 9, subs: false }, t => '<div class="gw-row" style="height:' + U(9) + ';align-items:center;gap:' + U(2.2) + ';' + FS(5.8) + '">' + taskCheck(c, t, 4.4, 'border-radius:50%') + '<span style="flex:1;' + ell + '">' + esc(t.title) + '</span>' + (c.o.due && t.due ? '<span style="' + FS(4.4) + 'opacity:.65">' + esc(fmtDue(c, t)) + '</span>' : '') + '</div>');
    const list = '<div class="gw-col" style="flex:1;min-height:0;min-width:0">' + (items.length ? fitted.html : todoEmpty(c)) + '</div>';
    if (large) return '<div class="gw-col" style="height:100%;gap:' + U(2) + '"><div class="gw-row" style="align-items:center;gap:' + U(5) + '">' + ringEl + '<div class="gw-col" style="flex:1;min-width:0">' + head + '<span style="' + FS(4.8) + 'opacity:.7">' + d.remaining + ' remaining today</span></div></div>' + list + '</div>';
    return '<div class="gw-row" style="height:100%;gap:' + U(6) + ';align-items:center">' + ringEl + '<div class="gw-col" style="flex:1;min-width:0;height:100%">' + head + list + '</div></div>';
  };

  /* ================================================================== HABITS */
  const habitEmpty = () => '<div class="gw-empty"><span class="gw-empty-ic">' + ICON.flame + '</span><b style="' + FS(7) + '">No habits yet</b><span style="' + FS(4.8) + '">Create one in Sheesh’s Lyf Pro</span></div>';
  const hPct = x => x.numeric ? Math.min(100, x.value / Math.max(1, x.target) * 100) : (x.done ? 100 : 0);
  const summary = c => c.o.summary ? '<span style="' + FS(5) + 'color:var(--gw-muted);font-weight:700">' + c.data.done + '/' + c.data.total + '</span>' : '';
  const hBtn = (x, inner, style) => h.hit('habit-toggle', inner, { id: x.id, label: 'Toggle ' + x.title, style: 'display:flex;' + (style || '') });
  const streakTxt = (c, x, f) => c.o.streak && x.streak > 0 ? '<span class="gw-streak" style="' + FS(f || 4.6) + '"><i style="width:' + U((f || 4.6) * 0.95) + ';height:' + U((f || 4.6) * 0.95) + '">' + ICON.flame + '</i>' + x.streak + '</span>' : '';
  const hHead = (c, f) => '<div class="gw-row" style="justify-content:space-between;align-items:baseline;height:' + U(8) + '"><b style="' + FS(f || 7) + ell + '">' + esc(c.o.title) + '</b>' + summary(c) + '</div>';

  R.designs['habit.rings'] = c => {
    const d = c.data; if (!d.habits.length) return habitEmpty();
    const cap = rows(c, 4, 5, 10), list = d.habits.slice(0, cap), n = list.length;
    const cols = c.size === 'small' ? Math.min(2, n) : c.size === 'medium' ? Math.min(5, n) : Math.min(5, n), rowsN = Math.ceil(n / cols);
    const labelH = c.o.names ? 5.6 : 0, head = 8;
    const dia = Math.max(14, Math.min((c.ah - head - rowsN * labelH - (rowsN - 1) * 2) / rowsN, c.aw / cols - 3, 36));
    return '<div class="gw-col" style="height:100%">' + hHead(c) + '<div class="gw-grid" style="flex:1;grid-template-columns:repeat(' + cols + ',1fr);align-content:center;gap:' + U(2) + '">' + list.map(x => hBtn(x, '<div class="gw-col gw-center" style="gap:' + U(.8) + ';width:100%"><div style="position:relative;width:' + U(dia) + ';height:' + U(dia) + '">' + h.ring(hPct(x), { sw: c.o.ringWidth, color: x.done ? 'var(--gw-prog)' : (x.color || 'var(--gw-accent)'), track: 'var(--gw-faint)', anim: c.anim }) + '<div class="gw-center" style="position:absolute;inset:0;' + FS(dia * .27) + 'font-weight:800">' + (x.done ? '<span style="width:' + U(dia * .36) + ';height:' + U(dia * .36) + ';color:var(--gw-prog)">' + h.ico('<path d="M5 12.5l4.5 4.5L19 7.5" stroke-width="3"/>') + '</span>' : (x.numeric ? Math.round(x.value) : (c.o.streak && x.streak ? x.streak : ''))) + '</div></div>' + (c.o.names ? '<span style="' + FS(4) + 'color:var(--gw-muted);' + ell + 'max-width:100%">' + esc(x.title) + '</span>' : '') + '</div>', 'width:100%;justify-content:center')).join('') + '</div></div>';
  };
  R.designs['habit.list'] = c => {
    const d = c.data; if (!d.habits.length) return habitEmpty();
    const rowH = c.size === 'small' ? 11.4 : 11.6, head = 9;
    const f = fitList(d.habits, c.ah - head, () => rowH);
    const list = d.habits.slice(0, f.count), more = d.habits.length - list.length;
    return '<div class="gw-col" style="height:100%">' + hHead(c, 7.4) + list.map(x => hBtn(x, '<div class="gw-row" style="width:100%;height:' + U(rowH - 1.6) + ';align-items:center;gap:' + U(2.8) + ';padding:0 ' + U(3) + ';border-radius:' + U(3.6) + ';background:' + (x.done ? 'color-mix(in srgb,var(--gw-prog) 22%,transparent)' : 'var(--gw-faint)') + '">' + h.check(x.done, { size: 5.4, style: 'border-radius:50%;' + (x.done ? 'background:var(--gw-prog);border-color:var(--gw-prog);color:var(--gw-bg-solid)' : '') }) + (c.o.names ? '<span style="flex:1;text-align:left;' + FS(6.2) + 'font-weight:700;' + ell + (x.done ? ';opacity:.7' : '') + '">' + esc(x.title) + '</span>' : '<span style="flex:1"></span>') + streakTxt(c, x, 5) + '</div>', 'width:100%;margin-bottom:' + U(1.6))).join('') + (more > 0 ? '<div class="gw-more" style="' + FS(4.4) + '">+' + more + ' more</div>' : '') + '</div>';
  };
  R.designs['habit.streak'] = c => {
    const d = c.data; if (!d.habits.length) return habitEmpty();
    const rowH = 9.6, head = 11, f = fitList(d.habits, c.ah - head, () => rowH), list = d.habits.slice(0, f.count);
    return '<div class="gw-col" style="height:100%"><div class="gw-row" style="justify-content:space-between;align-items:baseline;border-bottom:1.5px solid var(--gw-text);padding-bottom:' + U(1) + ';height:' + U(head - 1.5) + '"><b style="' + FS(7.6) + 'font-style:italic">' + esc(c.o.title) + '</b>' + summary(c) + '</div>' +
      list.map(x => hBtn(x, '<div class="gw-row" style="width:100%;height:' + U(rowH) + ';align-items:center;gap:' + U(2) + ';' + FS(6) + '">' + h.check(x.done, { size: 4.6, style: 'border-radius:2px' }) + '<span style="' + ell + (x.done ? ';opacity:.55;text-decoration:line-through' : '') + '">' + esc(x.title) + '</span><i style="flex:1;border-bottom:1.5px dotted var(--gw-faint);align-self:flex-end;margin-bottom:' + U(2.2) + '"></i>' + (c.o.streak ? '<b style="' + FS(5.6) + 'color:var(--gw-accent);font-variant-numeric:tabular-nums">' + x.streak + '<small style="font-weight:500;color:var(--gw-muted)"> d</small></b>' : '') + '</div>', 'width:100%')).join('') + '</div>';
  };
  R.designs['habit.week'] = c => {
    const d = c.data; if (!d.habits.length) return habitEmpty();
    const rowH = 10.6, head = 14, f = fitList(d.habits, c.ah - head, () => rowH), list = d.habits.slice(0, f.count);
    const names = 'SMTWTFS', dot = 5;
    return '<div class="gw-col" style="height:100%">' + hHead(c) + '<div class="gw-row" style="gap:' + U(1.6) + ';justify-content:flex-end;height:' + U(4.4) + ';' + FS(3.6) + 'color:var(--gw-muted);font-weight:700">' + d.weekDays.map(w => '<span class="gw-center" style="width:' + U(dot) + '">' + names[w] + '</span>').join('') + '<span style="width:' + U(c.o.streak ? 9 : 0) + '"></span></div>' +
      list.map(x => hBtn(x, '<div class="gw-row" style="width:100%;height:' + U(rowH) + ';align-items:center;gap:' + U(2) + '">' + (c.o.names ? '<span style="flex:1;text-align:left;' + FS(5.8) + ell + 'font-weight:700">' + esc(x.title) + '</span>' : '<span style="flex:1"></span>') + '<span class="gw-row" style="gap:' + U(1.6) + '">' + x.week.map((v, i) => '<i style="width:' + U(dot) + ';height:' + U(dot) + ';border-radius:50%;background:' + (v === 1 ? 'var(--gw-prog)' : v === 0 ? 'var(--gw-faint)' : 'transparent') + ';' + (v === -1 ? 'border:1px dashed var(--gw-faint);' : '') + (i === 6 && !x.done && v === 0 ? 'box-shadow:0 0 0 ' + U(.7) + ' var(--gw-prog) inset' : '') + '"></i>').join('') + '</span>' + (c.o.streak ? '<b style="width:' + U(9) + ';text-align:right;' + FS(4.8) + 'color:var(--gw-accent)">' + x.streak + '</b>' : '') + '</div>', 'width:100%')).join('') + '</div>';
  };
  R.designs['habit.focus'] = c => {
    const d = c.data; if (!d.habits.length) return habitEmpty();
    const x = d.habits.find(y => !y.done) || d.habits[0], dia = Math.min(c.ah - (c.o.names ? 11 : 2), c.size === 'small' ? 54 : 60), pct = hPct(x);
    const ringEl = '<div style="position:relative;width:' + U(dia) + ';height:' + U(dia) + ';flex:none">' + h.ring(pct, { sw: c.o.ringWidth + 1, color: 'var(--gw-prog)', anim: c.anim }) + '<div class="gw-center" style="position:absolute;inset:0;flex-direction:column;line-height:1">' + (x.done ? '<span style="width:' + U(dia * .38) + ';height:' + U(dia * .38) + ';color:var(--gw-prog)">' + h.ico('<path d="M5 12.5l4.5 4.5L19 7.5" stroke-width="3"/>') + '</span>' : '<b style="' + FS(dia * .3) + '">' + (x.numeric ? Math.round(x.value) : Math.round(pct) + '%') + '</b>') + (x.numeric ? '<span style="' + FS(dia * .1) + 'color:var(--gw-muted)">/ ' + x.target + '</span>' : '') + '</div></div>';
    const info = '<div class="gw-col" style="min-width:0;align-items:center;text-align:center;gap:' + U(1) + '">' + (c.o.names ? '<b style="' + FS(c.size === 'small' ? 6 : 8) + ell + 'max-width:100%">' + esc(x.title) + '</b>' : '') + streakTxt(c, x, 5) + '</div>';
    const wide = c.size !== 'small';
    return hBtn(x, '<div class="gw-' + (wide ? 'row' : 'col') + ' gw-center" style="height:100%;width:100%;gap:' + U(wide ? 8 : 1.4) + '">' + ringEl + (wide ? info.replace('align-items:center;text-align:center', 'align-items:flex-start;text-align:left') : info) + '</div>', 'width:100%;height:100%');
  };

  /* ================================================================== GOALS */
  const goalEmpty = () => '<div class="gw-empty"><span class="gw-empty-ic">' + ICON.trophy + '</span><b style="' + FS(7) + '">No goals yet</b><span style="' + FS(4.8) + '">Set one in the Goals app</span></div>';
  const goalLabel = (c, g) => { const m = g.milestones; const a = c.o.percent && c.o.progressLabel !== 'fraction' ? g.progress + '%' : '', b = c.o.progressLabel !== 'percent' && m.total ? m.done + '/' + m.total : ''; return [a, b].filter(Boolean).join(' · '); };
  const goalThumb = (c, g, s) => c.o.image && (g.banner || g.icon) ? '<span class="gw-thumb" style="width:' + U(s) + ';height:' + U(s) + ';' + (g.banner ? 'background:url(&quot;' + g.banner + '&quot;) center/cover' : FS(s * .55) + 'background:var(--gw-faint)') + '">' + (g.banner ? '' : esc(g.icon)) + '</span>' : '';
  const dl = (c, g) => c.o.deadline && g.target ? time.formatDate(time.parseLocal(g.target) || new Date(), 'd MMM') : '';

  R.designs['goal.bars'] = c => {
    const d = c.data; if (!d.goals.length) return goalEmpty();
    const detail = c.size === 'large', thumb = c.o.image && d.goals.some(g => g.banner || g.icon), rowH = detail ? 17 : c.size === 'small' ? 14 : 15;
    const head = 9, f = fitList(d.goals, c.ah - head, () => rowH), list = d.goals.slice(0, f.count);
    return '<div class="gw-col" style="height:100%"><div class="gw-row" style="justify-content:space-between;align-items:baseline;height:' + U(head - 1) + '"><b style="' + FS(5) + 'letter-spacing:.16em;text-transform:uppercase;color:var(--gw-muted)">' + esc(c.o.title) + '</b><span style="' + FS(4.6) + 'color:var(--gw-muted)">' + d.goals.filter(g => g.done).length + '/' + d.goals.length + '</span></div>' +
      list.map(g => '<div class="gw-row" style="height:' + U(rowH) + ';align-items:center;gap:' + U(3) + '">' + (thumb && c.size !== 'small' ? goalThumb(c, g, rowH - 5) : '') + '<div class="gw-col" style="flex:1;min-width:0;gap:' + U(1.2) + '"><div class="gw-row" style="justify-content:space-between;align-items:baseline;gap:' + U(2) + ';' + FS(c.size === 'small' ? 5.6 : 6.2) + '"><b style="' + ell + '">' + esc(g.title) + '</b><span style="color:' + (g.color || 'var(--gw-prog)') + ';font-weight:800;font-variant-numeric:tabular-nums;flex:none">' + esc(goalLabel(c, g)) + '</span></div>' + h.bar(g.progress, { h: c.o.barHeight, color: g.color || 'var(--gw-prog)', anim: c.anim }) +
        (detail ? '<span style="' + FS(4.2) + 'color:var(--gw-muted);' + ell + '">' + [c.o.milestones && g.milestones.next ? 'Next: ' + g.milestones.next : '', dl(c, g) ? 'Due ' + dl(c, g) : ''].filter(Boolean).join(' · ') + '</span>' : '') + '</div></div>').join('') + '</div>';
  };
  R.designs['goal.spotlight'] = c => {
    const d = c.data; if (!d.goals.length) return goalEmpty();
    const g = d.goals.find(x => !x.done) || d.goals[0], wide = c.size !== 'small', dia = Math.min(c.ah, wide ? 54 : 42);
    const img = c.o.image && g.banner;
    const ringEl = '<div style="position:relative;width:' + U(dia) + ';height:' + U(dia) + ';flex:none">' + h.ring(g.progress, { sw: 8, color: 'var(--gw-prog)', anim: c.anim }) + (img ? '<span class="gw-thumb" style="position:absolute;inset:' + U(dia * .15) + ';border-radius:50%;background:url(&quot;' + g.banner + '&quot;) center/cover"></span>' : '') + (c.o.percent && !img ? '<div class="gw-center" style="position:absolute;inset:0;flex-direction:column;line-height:1"><b style="' + FS(dia * .3) + '">' + g.progress + '<small style="' + FS(dia * .13) + '">%</small></b></div>' : (c.o.image && g.icon && !img ? '<div class="gw-center" style="position:absolute;inset:0;' + FS(dia * .34) + '">' + esc(g.icon) + '</div>' : '')) + '</div>';
    const info = '<div class="gw-col" style="min-width:0;flex:1;gap:' + U(1.4) + ';align-items:' + (wide ? 'flex-start' : 'center') + ';text-align:' + (wide ? 'left' : 'center') + '"><b style="' + FS(wide ? 8.4 : 6) + 'line-height:1.15;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">' + esc(g.title) + '</b>' + (c.o.percent && img ? '<span style="' + FS(5.6) + 'color:var(--gw-accent);font-weight:800">' + g.progress + '%</span>' : '') +
      (wide && c.o.milestones && g.milestones.total ? '<span style="' + FS(4.8) + 'color:var(--gw-muted)">' + g.milestones.done + ' of ' + g.milestones.total + ' milestones</span>' : '') + (wide && g.milestones.next ? '<span class="gw-chip" style="' + FS(4.4) + 'max-width:100%;' + ell + '">Next · ' + esc(g.milestones.next) + '</span>' : '') + (wide && dl(c, g) ? '<span style="' + FS(4.4) + 'color:var(--gw-muted)">Due ' + dl(c, g) + '</span>' : '') + '</div>';
    return '<div class="gw-' + (wide ? 'row' : 'col') + ' gw-center" style="height:100%;gap:' + U(wide ? 7 : 1.6) + '">' + ringEl + info + '</div>';
  };
  R.designs['goal.roadmap'] = c => {
    const d = c.data; if (!d.goals.length) return goalEmpty();
    const g = d.goals.find(x => !x.done && x.milestones.total) || d.goals[0], steps = g.milestones.steps.length ? g.milestones.steps : [{ title: 'Start', done: g.progress > 0 }, { title: 'Halfway', done: g.progress >= 50 }, { title: 'Finish', done: g.done }];
    const maxSteps = c.size === 'large' ? 8 : 6, sh = steps.slice(0, maxSteps), vertical = c.size === 'large' && sh.length > 4;
    const dot = (s, i) => '<i class="gw-step' + (s.done ? ' on' : '') + '" style="width:' + U(5.2) + ';height:' + U(5.2) + '">' + (s.done ? h.ico('<path d="M5 12.5l4.5 4.5L19 7.5" stroke-width="3.4"/>') : '') + '</i>';
    const stepper = vertical ? '<div class="gw-col" style="flex:1;min-height:0;justify-content:space-between;border-left:1.5px solid var(--gw-faint);margin-left:' + U(2.6) + ';padding-left:0">' + sh.map((s, i) => '<div class="gw-row" style="align-items:center;gap:' + U(2.4) + ';margin-left:' + U(-2.6) + ';' + FS(5.2) + (s.done ? ';opacity:.6' : ';font-weight:700') + '">' + dot(s, i) + '<span style="' + ell + '">' + esc(s.title) + '</span></div>').join('') + '</div>'
      : '<div class="gw-row" style="align-items:flex-start;position:relative;margin-top:' + U(1) + '"><i style="position:absolute;left:' + U(2.6) + ';right:' + U(2.6) + ';top:' + U(2.5) + ';height:' + U(.7) + ';background:var(--gw-faint)"></i><i style="position:absolute;left:' + U(2.6) + ';top:' + U(2.5) + ';height:' + U(.7) + ';width:calc((100% - ' + U(5.2) + ')*' + (g.progress / 100) + ');background:var(--gw-prog)"></i>' + sh.map(s => '<div class="gw-col" style="flex:1;align-items:center;gap:' + U(1.4) + ';position:relative;min-width:0">' + dot(s) + '<span style="' + FS(3.9) + 'text-align:center;max-width:100%;' + ell + (s.done ? 'color:var(--gw-muted)' : 'font-weight:700') + '">' + esc(s.title) + '</span></div>').join('') + '</div>';
    return '<div class="gw-col" style="height:100%;gap:' + U(2.4) + '"><div class="gw-row" style="justify-content:space-between;align-items:center;gap:' + U(3) + '"><div class="gw-row" style="gap:' + U(2.4) + ';align-items:center;min-width:0">' + (c.size !== 'small' ? goalThumb(c, g, 8) : '') + '<b style="' + FS(7.2) + ell + '">' + esc(g.title) + '</b></div><b style="' + FS(7) + 'color:var(--gw-accent)">' + g.progress + '%</b></div>' + h.bar(g.progress, { h: c.o.barHeight * 0.7, anim: c.anim }) + stepper + '</div>';
  };
  R.designs['goal.trophy'] = c => {
    const d = c.data; if (!d.goals.length) return goalEmpty();
    const avg = Math.round(d.goals.reduce((n, g) => n + g.progress, 0) / d.goals.length), dia = c.size === 'large' ? 30 : Math.min(c.ah, 44);
    const ach = [].concat(...d.goals.map(g => g.achievements.map(a => Object.assign({ goal: g.title }, a)))).slice(0, c.size === 'large' ? 5 : 3);
    const ringEl = '<div style="position:relative;width:' + U(dia) + ';height:' + U(dia) + ';flex:none">' + h.ring(avg, { sw: 11, color: 'var(--gw-primary)', track: 'rgba(255,255,255,.45)', anim: c.anim }) + '<div class="gw-center" style="position:absolute;inset:0;flex-direction:column;line-height:1"><b style="' + FS(dia * .28) + '">' + avg + '%</b><span style="' + FS(dia * .1) + 'opacity:.7">overall</span></div></div>';
    const list = '<div class="gw-col" style="flex:1;min-width:0;gap:' + U(1.6) + ';justify-content:center"><b style="' + FS(5) + 'letter-spacing:.14em;text-transform:uppercase;opacity:.7">' + esc(c.o.title) + '</b>' + (c.o.achievements && ach.length ? ach.map(a => '<div class="gw-row" style="align-items:center;gap:' + U(2) + ';' + FS(5.6) + '"><i style="width:' + U(5.6) + ';height:' + U(5.6) + ';flex:none;color:var(--gw-primary)">' + ICON.trophy + '</i><span style="' + ell + '">' + esc(a.title || a.goal) + '</span></div>').join('') : d.goals.slice(0, 3).map(g => '<div class="gw-row" style="justify-content:space-between;gap:' + U(2) + ';' + FS(5.6) + '"><span style="' + ell + '">' + esc(g.title) + '</span><b>' + g.progress + '%</b></div>').join('')) + '</div>';
    return '<div class="gw-' + (c.size === 'large' ? 'col' : 'row') + '" style="height:100%;gap:' + U(5) + ';align-items:' + (c.size === 'large' ? 'stretch' : 'center') + '">' + (c.size === 'large' ? '<div class="gw-row gw-center">' + ringEl + '</div>' : ringEl) + list + '</div>';
  };

  /* ================================================================== SYLLABUS */
  const syEmpty = () => '<div class="gw-empty"><b style="' + FS(7) + '">No syllabus data</b><span style="' + FS(4.8) + '">Mark chapters in Syllabus Tracker</span></div>';
  const subjCol = i => ['var(--gw-prog)', 'var(--gw-primary)', 'color-mix(in srgb,var(--gw-prog) 50%,var(--gw-text))', 'var(--gw-muted)'][i % 4];
  const subjects = c => c.data.subjects.filter(s => !c.o.subjects || !c.o.subjects.length || c.o.subjects.includes(s.key));
  const overall = c => c.o.overall && c.data.overall != null ? '<span style="' + FS(5) + 'color:var(--gw-muted);font-weight:700">' + c.data.overall + '% overall</span>' : '';

  R.designs['syllabus.bars'] = c => {
    const ss = subjects(c); if (!ss.length) return syEmpty();
    const rowH = c.size === 'small' ? 20 : 21, head = 9, f = fitList(ss, c.ah - head, () => rowH);
    return '<div class="gw-col" style="height:100%"><div class="gw-row" style="justify-content:space-between;align-items:baseline;height:' + U(head - 1) + '"><b style="' + FS(5) + 'letter-spacing:.16em;text-transform:uppercase;color:var(--gw-muted)">' + esc(c.o.title) + '</b>' + overall(c) + '</div>' +
      '<div class="gw-col" style="flex:1;justify-content:space-around">' + ss.slice(0, f.count).map((s, i) => '<div class="gw-col" style="gap:' + U(1.4) + '"><div class="gw-row" style="justify-content:space-between;align-items:baseline;' + FS(6.2) + '"><b>' + esc(s.name) + '</b><span style="color:var(--gw-muted);font-variant-numeric:tabular-nums">' + (c.o.counts ? s.done + '/' + s.total + (c.o.percent ? ' · ' : '') : '') + (c.o.percent ? '<b style="color:var(--gw-text)">' + s.pct + '%</b>' : '') + '</span></div>' + h.bar(s.pct, { h: c.o.barHeight, color: subjCol(i), anim: c.anim }) + '</div>').join('') + '</div></div>';
  };
  R.designs['syllabus.rings'] = c => {
    const ss = subjects(c); if (!ss.length) return syEmpty();
    const dia = Math.min(c.ah, 60);
    const rings = '<div style="position:relative;width:' + U(dia) + ';height:' + U(dia) + ';flex:none">' + ss.slice(0, 4).map((s, i) => '<div style="position:absolute;inset:' + U(i * dia * .1) + '">' + h.ring(s.pct, { r: 44, sw: 8, color: subjCol(i), anim: c.anim }) + '</div>').join('') + '<div class="gw-center" style="position:absolute;inset:0;' + FS(dia * .17) + 'font-weight:800">' + (c.data.overall || 0) + '%</div></div>';
    const legend = '<div class="gw-col" style="flex:1;min-width:0;gap:' + U(2.2) + ';justify-content:center"><b style="' + FS(5) + 'letter-spacing:.16em;text-transform:uppercase;opacity:.7">' + esc(c.o.title) + '</b>' + ss.slice(0, 4).map((s, i) => '<div class="gw-row" style="align-items:center;gap:' + U(2.4) + ';' + FS(5.8) + '"><i style="width:' + U(2.6) + ';height:' + U(2.6) + ';border-radius:50%;background:' + subjCol(i) + ';flex:none"></i><span style="flex:1;' + ell + '">' + esc(s.name) + '</span><b>' + s.pct + '%</b>' + (c.o.counts && c.size === 'large' ? '<span style="color:var(--gw-muted);' + FS(4.6) + '">' + s.done + '/' + s.total + '</span>' : '') + '</div>').join('') + '</div>';
    return '<div class="gw-row" style="height:100%;gap:' + U(8) + ';align-items:center">' + rings + legend + '</div>';
  };
  R.designs['syllabus.columns'] = c => {
    const ss = subjects(c); if (!ss.length) return syEmpty();
    const labelH = 11, colH = c.ah - labelH - 8;
    return '<div class="gw-col" style="height:100%"><div class="gw-row" style="justify-content:space-between;align-items:baseline;height:' + U(7) + '"><b style="' + FS(5.6) + '">' + esc(c.o.title) + '</b>' + overall(c) + '</div><div class="gw-row" style="flex:1;gap:' + U(3.4) + ';align-items:flex-end;min-height:0">' + ss.slice(0, 5).map((s, i) => '<div class="gw-col gw-center" style="flex:1;gap:' + U(1.2) + ';min-width:0"><b style="' + FS(5.8) + '">' + (c.o.percent ? s.pct + '%' : s.done) + '</b><div style="position:relative;width:100%;height:' + U(Math.max(10, colH - 6)) + ';border-radius:' + U(3) + ';background:var(--gw-faint);overflow:hidden"><i style="position:absolute;left:0;right:0;bottom:0;height:' + s.pct + '%;background:' + subjCol(i) + ';border-radius:' + U(3) + '"></i></div><span style="' + FS(4.2) + 'font-weight:700;' + ell + 'max-width:100%">' + esc(s.name.slice(0, 4)) + '</span></div>').join('') + '</div></div>';
  };
  R.designs['syllabus.numbers'] = c => {
    const ss = subjects(c); if (!ss.length) return syEmpty();
    const n = Math.min(ss.length, 4), cols = c.size === 'large' && n > 2 ? 2 : n, rowsN = Math.ceil(n / cols), f = Math.min((c.ah / rowsN - 8) * 0.8, c.aw / cols / 2.6);
    return '<div class="gw-grid" style="height:100%;grid-template-columns:repeat(' + cols + ',1fr);gap:' + U(2) + ';align-content:center">' + ss.slice(0, n).map((s, i) => '<div class="gw-col" style="justify-content:center;min-width:0"><b style="' + FS(f) + 'line-height:.95;letter-spacing:-.05em;font-variant-numeric:tabular-nums">' + s.pct + '<small style="' + FS(f * .38) + 'color:var(--gw-accent)">%</small></b><span style="' + FS(4.6) + 'letter-spacing:.14em;text-transform:uppercase;color:var(--gw-muted);' + ell + '">' + esc(s.name) + (c.o.counts && c.size !== 'small' ? ' · ' + s.done + '/' + s.total : '') + '</span></div>').join('') + '</div>';
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
