/*
 * Autonomous Journal - page builders.
 *
 * buildPage(header, view, ctx) -> { w, h, skin, elements[] }
 * Every element is an independent record { id, t, x, y, w, h, ... } with a stable id
 * ("<pageId>#<role>"). Nothing here is prose: labels are field names, numbers come
 * from the source facts, and a missing source renders an explicit "unavailable" note.
 */
(function (global, factory) {
  const api = factory(typeof module === 'object' && module.exports ? require('./autojournal-core.js') : global.AutoJournalCore);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (global) global.AutoJournalPages = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (C) {
  'use strict';
  const W = 800, MIN = 60000;
  const INK = '#2f3a46', PINK = '#d99a9f', SAGE = '#9db69a', TEAL = '#5b9a9a', BEIGE = '#e8dcc3', ORANGE = '#e3a06b', BLUE = '#7d9ec0', LAV = '#b7a6d4';
  const ST = { complete: '#6fa86f', incomplete: '#c8584f', unmarked: '#8b6347' };
  const hrs = ms => { const m = Math.round(ms / MIN); return Math.floor(m / 60) + 'h ' + String(m % 60).padStart(2, '0') + 'm'; };
  const hrsN = ms => Math.round(ms / 360000) / 10;
  const mins = m => (m == null ? '-' : Math.floor(m / 60) + 'h ' + String(Math.round(m % 60)).padStart(2, '0') + 'm');
  const trunc = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
  const pctTxt = p => (p == null ? '-' : p + '%');

  function builder(pageId) {
    const els = []; let n = 0;
    const api = {
      els,
      add(role, el) { el.id = pageId + '#' + (role || 'e' + n++); if (el.t === 'text') { el.size = el.size || 16; el.w = el.w || Math.max(8, String(el.text).length * el.size * 0.5); el.h = el.h || el.size; el.font = el.font || 'pen'; el.color = el.color || INK; } els.push(el); return el; },
      text(role, x, y, text, o = {}) { return api.add(role, { t: 'text', x, y, text: String(text), ...o }); },
      head(role, x, y, text, o = {}) { return api.add(role, { t: 'text', x, y, text: String(text), font: 'head', size: 34, ...o }); },
      line(role, x, y, x2, y2, o = {}) { return api.add(role, { t: 'line', x, y, w: x2 - x, h: y2 - y, color: INK, sw: 1.4, ...o }); },
      rect(role, x, y, w, h, o = {}) { return api.add(role, { t: 'rect', x, y, w, h, color: INK, sw: 1.5, ...o }); },
      circle(role, x, y, d, o = {}) { return api.add(role, { t: 'circle', x, y, w: d, h: d, color: INK, sw: 1.4, ...o }); },
      check(role, x, y, s, checked, o = {}) { return api.add(role, { t: 'check', x, y, w: s, h: s, checked: !!checked, color: INK, ...o }); },
      hl(role, x, y, w, h, color) { return api.add(role, { t: 'hl', x, y, w, h, color }); },
      bar(role, x, y, w, h, color, o = {}) { return api.add(role, { t: 'bar', x, y, w, h, color, ...o }); },
      progress(role, x, y, w, h, p, color, o = {}) { return api.add(role, { t: 'progress', x, y, w, h, pct: p, color, ...o }); },
      doodle(role, x, y, size, kind, color) { return api.add(role, { t: 'doodle', x, y, w: size, h: size, kind, color: color || INK }); },
      graph(role, x, y, w, h, o) { return api.add(role, { t: 'graph', x, y, w, h, color: INK, ...o }); }
    };
    return api;
  }

  /* shared page furniture */
  function frame(b, header, view, o) {
    b.line('margin', 40, 20, 40, o.h - 20, { color: PINK, sw: 1.2, soft: true });
    b.hl('titlehl', 52, 40, Math.min(o.titleW || 360, 520), 18, o.accent || BEIGE);
    b.head('title', 56, 66, o.title, { color: INK });
    b.text('period', 58, 92, header.label, { size: 17, color: '#5a6672' });
    b.text('kind', W - 36, 40, o.kind, { size: 13, color: '#7b8793', anchor: 'end' });
    b.doodle('corner', W - 96, 52, 40, o.doodle || 'star', o.accent2 || ORANGE);
    b.line('rule', 52, 104, W - 40, 104, { color: INK, sw: 1.1 });
  }
  function note(b, role, x, y, w, msg) {
    b.rect(role + '-box', x, y, w, 46, { color: '#8b6347', dash: true });
    b.text(role, x + 14, y + 29, msg, { size: 14, color: '#8b6347' });
  }
  const srcNote = (view, key, label) => { const s = view.source(key); return s === false ? label + ' data unavailable - source app could not be read.' : s === null ? 'No ' + label + ' data has been connected yet.' : ''; };

  /* ------------------------------------------------------------- aggregates */
  function habitAgg(view, from, to) {
    const ym = C.monthOf(from), rows = [];
    const set = new Map();
    for (const m of C.eachMonth(C.monthOf(from), C.monthOf(to))) for (const h of view.habitsIn(m)) set.set(h.id, h);
    let sched = 0, comp = 0, inc = 0, unm = 0;
    for (const h of set.values()) { const s = view.habitStats(h, from, to); rows.push({ h, s }); sched += s.scheduled; comp += s.complete; inc += s.incomplete; unm += s.unmarked; }
    return { rows, scheduled: sched, complete: comp, incomplete: inc, unmarked: unm, pct: C.pct(comp, sched), ym };
  }
  function taskAgg(view, from, to) {
    const all = view.todosInMonths(from, to), seen = new Set(); let completed = 0, due = 0, dueDone = 0;
    for (const t of all) { if (seen.has(t.id)) continue; seen.add(t.id); if (t.completed && t.completedAt >= from && t.completedAt <= to && t.completedAt <= view.asOf) completed++; if (t.due >= from && t.due <= to && t.due <= view.asOf) { due++; if (t.completed && t.completedAt && t.completedAt <= t.due) dueDone++; } }
    return { completed, due, dueDone };
  }
  function goalAgg(view, from, to) {
    let done = 0; const doneList = [];
    for (const g of Object.values(view.meta.goals)) { const d = g.doneDate || g.doneObs; if (g.done && d && d >= from && d <= to && d <= view.asOf) { done++; doneList.push(g); } }
    return { done, doneList };
  }
  function planAgg(view, from, to) {
    let planned = 0, done = 0;
    for (const m of C.eachMonth(C.monthOf(from), C.monthOf(to))) for (const p of view.plansIn(m)) if (p.date >= from && p.date <= to && p.date <= view.asOf) { planned++; if (p.done) done++; }
    return { planned, done };
  }

  /* ------------------------------------------------------------ 1. overview */
  function overview(header, view) {
    const day = header.from, b = builder(header.id), H = 900;
    frame(b, header, view, { h: H, title: C.DOW[C.weekday(day)], titleW: 300, kind: 'DAILY OVERVIEW', accent: '#f1d4d6', doodle: 'sun' });
    b.text('date', 58, 126, Number(day.slice(8)) + ' ' + C.MONTHS[Number(day.slice(5, 7)) - 1] + ' ' + day.slice(0, 4), { size: 22, font: 'head', color: PINK });
    // goals
    let y = 168;
    b.text('goals-h', 60, y, 'Goals', { font: 'head', size: 26 }); b.line('goals-u', 60, y + 8, 200, y + 8, { color: SAGE, sw: 3 });
    const gn = srcNote(view, 'goals', 'Goals');
    const goals = view.goalsAsOf(day).filter(g => !g.removed || g.asOfDone).filter(g => g.asOfProgress != null || g.asOfDone);
    y += 34;
    if (gn) { note(b, 'goals-n', 60, y, 330, gn); y += 60; }
    else if (!goals.length) { b.text('goals-empty', 62, y + 6, 'No goals recorded for this date.', { size: 14, color: '#7b8793' }); y += 34; }
    goals.slice(0, 6).forEach((g, i) => {
      b.check('g' + g.id + '-c', 62, y - 15, 18, g.asOfDone, { color: SAGE });
      b.text('g' + g.id + '-t', 90, y, trunc(g.title, 30), { size: 16 });
      b.progress('g' + g.id + '-p', 90, y + 8, 220, 9, g.asOfProgress, g.asOfDone ? ST.complete : g.delayed ? ORANGE : TEAL);
      b.text('g' + g.id + '-n', 322, y + 17, g.asOfProgress + '%', { size: 13, color: '#5a6672' });
      y += 42;
    });
    if (goals.length > 6) { b.text('goals-more', 90, y, '+ ' + (goals.length - 6) + ' more goals', { size: 13, color: '#7b8793' }); y += 24; }
    const gDone = goals.filter(g => g.asOfDone).length;
    if (!gn && goals.length) b.text('goals-sum', 62, y + 4, gDone + ' completed · ' + (goals.length - gDone) + ' incomplete', { size: 14, color: '#5a6672' });

    // tasks (right column)
    const t = view.todosOn(day), tn = srcNote(view, 'todos', 'To-do');
    let ty = 168;
    b.text('tasks-h', 430, ty, 'Tasks', { font: 'head', size: 26 }); b.line('tasks-u', 430, ty + 8, 540, ty + 8, { color: BLUE, sw: 3 });
    ty += 34;
    if (tn) note(b, 'tasks-n', 430, ty, 330, tn);
    else {
      b.text('tasks-sum', 432, ty, t.completed.length + ' completed · ' + (t.pending.length + t.missed.length) + ' pending' + (t.overdue.length ? ' · ' + t.overdue.length + ' overdue' : ''), { size: 14, color: '#5a6672' }); ty += 30;
      const rows = [...t.completed.map(x => [x, true]), ...t.missed.concat(t.pending).map(x => [x, false])].slice(0, 9);
      if (!rows.length) b.text('tasks-empty', 432, ty, 'No tasks for this date.', { size: 14, color: '#7b8793' });
      rows.forEach(([x, done]) => { b.check('t' + x.id + '-c', 432, ty - 14, 17, done, { color: BLUE }); b.text('t' + x.id + '-t', 458, ty, trunc(x.title, 32), { size: 15, color: done ? '#7b8793' : INK, strike: done }); ty += 30; });
      const rest = t.completed.length + t.pending.length + t.missed.length - rows.length;
      if (rest > 0) b.text('tasks-more', 458, ty, '+ ' + rest + ' more', { size: 13, color: '#7b8793' });
    }

    // habits
    let hy = Math.max(y, 190 + 30 + 9 * 30) + 50; hy = Math.max(hy, 520);
    b.line('sep1', 52, hy - 34, W - 40, hy - 34, { color: PINK, sw: 1.2, dash: true });
    b.text('habits-h', 60, hy, 'Habits', { font: 'head', size: 26 }); b.line('habits-u', 60, hy + 8, 170, hy + 8, { color: PINK, sw: 3 });
    const hn = srcNote(view, 'habits', 'Habit'); hy += 34;
    const sched = view.habitsIn(C.monthOf(day)).filter(h => C.habitScheduled(h, day));
    let hc = 0;
    if (hn) note(b, 'habits-n', 60, hy, 330, hn);
    else if (!sched.length) b.text('habits-empty', 62, hy, 'No habits scheduled for this date.', { size: 14, color: '#7b8793' });
    sched.slice(0, 10).forEach((h, i) => {
      const s = view.habitState(h, day); if (s === 'complete') hc++;
      const col = i % 2, row = Math.floor(i / 2), x = 62 + col * 340, yy = hy + row * 30;
      b.circle('h' + h.id + '-o', x, yy - 15, 18, { fill: ST[s], color: INK, soft: true });
      b.text('h' + h.id + '-t', x + 28, yy, trunc(h.title, 26), { size: 15 });
    });
    const rows = Math.ceil(Math.min(sched.length, 10) / 2); hy += rows * 30 + 6;
    sched.slice(10).forEach(h => { if (view.habitState(h, day) === 'complete') hc++; });
    if (sched.length > 10) { b.text('habits-more', 62, hy, '+ ' + (sched.length - 10) + ' more', { size: 13, color: '#7b8793' }); hy += 22; }
    if (!hn && sched.length) {
      const c = sched.filter(h => view.habitState(h, day) === 'complete').length, i = sched.filter(h => view.habitState(h, day) === 'incomplete').length;
      b.text('habits-sum', 62, hy + 6, c + ' complete · ' + i + ' incomplete · ' + (sched.length - c - i) + ' unmarked', { size: 14, color: '#5a6672' });
      b.circle('lg-c', 440, hy - 8, 12, { fill: ST.complete }); b.circle('lg-i', 520, hy - 8, 12, { fill: ST.incomplete }); b.circle('lg-u', 600, hy - 8, 12, { fill: ST.unmarked });
      b.text('lg-ct', 456, hy + 3, 'done', { size: 12 }); b.text('lg-it', 536, hy + 3, 'not done', { size: 12 }); b.text('lg-ut', 616, hy + 3, 'unmarked', { size: 12 });
      hy += 18;
    }

    // study
    let sy = hy + 56; b.line('sep2', 52, sy - 34, W - 40, sy - 34, { color: PINK, sw: 1.2, dash: true });
    b.text('study-h', 60, sy, 'Study', { font: 'head', size: 26 }); b.line('study-u', 60, sy + 8, 150, sy + 8, { color: ORANGE, sw: 3 });
    const sn = srcNote(view, 'sessions', 'Re-Focus study'); sy += 40;
    const st = view.study(day, day), d = st.days[day];
    if (sn) note(b, 'study-n', 60, sy - 6, 400, sn);
    else {
      b.text('study-total', 62, sy + 6, d ? hrs(d.ms) : '0h 00m', { font: 'head', size: 36, color: TEAL });
      b.text('study-sub', 62, sy + 30, (d ? d.sessions : 0) + ' session' + (d && d.sessions === 1 ? '' : 's') + (d && d.targetMin != null ? ' · target ' + mins(d.targetMin) : ''), { size: 14, color: '#5a6672' });
      const tgt = d && d.targetMin != null ? d.targetMin : null, scale = Math.max(tgt || 0, d ? d.ms / MIN : 0, 60);
      b.bar('study-bar', 300, sy - 14, Math.round(380 * (d ? d.ms / MIN : 0) / scale), 22, TEAL);
      b.rect('study-frame', 300, sy - 14, 380, 22, { color: INK, sw: 1.2 });
      if (tgt != null) { const tx = 300 + 380 * tgt / scale; b.line('study-target', tx, sy - 22, tx, sy + 16, { color: PINK, sw: 2.4 }); b.text('study-tl', tx, sy + 32, 'target', { size: 12, color: PINK, anchor: 'middle' }); }
      let sx = 300; const total = d ? d.ms : 0;
      if (total > 0) { Object.entries(d.subj).forEach(([k, v], i) => { b.text('subj-' + k, 300 + i * 150, sy + 56, '● ' + trunc(k, 10) + ' ' + hrs(v), { size: 12, color: C.subjectColor(k) }); }); }
    }
    // progress indicators
    const py = sy + 100; b.line('sep3', 52, py - 36, W - 40, py - 36, { color: PINK, sw: 1.2, dash: true });
    b.text('prog-h', 60, py, 'Today at a glance', { font: 'head', size: 24 });
    const hp = sched.length ? Math.round(sched.filter(h => view.habitState(h, day) === 'complete').length / sched.length * 100) : null;
    const tdone = t.completed.length, ttot = t.completed.length + t.pending.length + t.missed.length, tp = ttot ? Math.round(tdone / ttot * 100) : null;
    const dd = st.days[day], sp = dd && dd.targetMin ? Math.min(100, Math.round(dd.ms / MIN / dd.targetMin * 100)) : null;
    [['Habits', hp, PINK], ['Tasks', tp, BLUE], ['Study vs target', sp, TEAL]].forEach(([l, p, c], i) => {
      b.text('pg' + i + '-l', 60 + i * 250, py + 34, l, { size: 14 });
      b.progress('pg' + i + '-p', 60 + i * 250, py + 44, 200, 12, p == null ? 0 : p, c);
      b.text('pg' + i + '-n', 60 + i * 250, py + 78, p == null ? 'no data' : p + '%', { size: 13, color: '#5a6672' });
    });
    return { w: W, h: Math.max(H, py + 130), skin: 'daily', elements: b.els };
  }

  /* -------------------------------------------------------- 3. habit tracker */
  function habits(header, view) {
    const ym = header.key, n = C.monthLength(ym), b = builder(header.id);
    const hs = view.habitsIn(ym), colW = 17, left = 190, top = 190, rowH = 26;
    const tableH = hs.length * rowH, H = top + 40 + tableH + 120 + hs.length * 30 + 60;
    frame(b, header, view, { h: H, title: 'Habit tracker', titleW: 330, kind: 'HABIT TRACKER', accent: '#f1d4d6', doodle: 'flower', accent2: SAGE });
    const hn = srcNote(view, 'habits', 'Habit');
    const first = C.monthStart(ym), last = C.monthEnd(ym) < view.asOf ? C.monthEnd(ym) : view.asOf;
    const agg = habitAgg(view, first, C.monthEnd(ym));
    b.text('mpct', 58, 140, pctTxt(agg.pct), { font: 'head', size: 40, color: SAGE });
    b.text('mpct-l', 150, 140, agg.scheduled ? agg.complete + ' of ' + agg.scheduled + ' completed' : 'nothing scheduled yet', { size: 15, color: '#5a6672' });
    [['complete', 'completed'], ['incomplete', 'incomplete'], ['unmarked', 'unmarked']].forEach(([k, l], i) => { b.circle('lg-' + k, 500 + i * 100, 124, 14, { fill: ST[k] }); b.text('lgt-' + k, 520 + i * 100, 136, l, { size: 12 }); });
    if (hn) { note(b, 'src', 58, 160, 520, hn); return { w: W, h: 330, skin: 'habit', elements: b.els }; }
    if (!hs.length) { b.text('empty', 62, top + 20, 'No habits recorded for this month.', { size: 16, color: '#7b8793' }); return { w: W, h: 330, skin: 'habit', elements: b.els }; }
    for (let d = 1; d <= n; d++) {
      const key = ym + '-' + String(d).padStart(2, '0'), x = left + (d - 1) * colW;
      b.text('dn' + d, x + colW / 2, top - 6, d, { size: 11, anchor: 'middle', color: key === view.asOf ? PINK : INK });
      b.text('dw' + d, x + colW / 2, top - 22, C.DOW[C.weekday(key)][0], { size: 10, anchor: 'middle', color: '#7b8793' });
    }
    b.line('hline', 52, top + 4, left + n * colW + 4, top + 4, { color: INK, sw: 1.6 });
    hs.forEach((h, r) => {
      const y = top + 6 + r * rowH;
      b.text('hn-' + h.id, 56, y + 17, trunc(h.title, 18), { size: 14, color: h.removed ? '#9aa3ab' : INK });
      b.line('hr-' + h.id, 52, y + rowH, left + n * colW + 4, y + rowH, { color: '#b9c0c7', sw: 0.9 });
      const s = view.habitStats(h, first, C.monthEnd(ym));
      b.text('hp-' + h.id, left + n * colW + 10, y + 17, pctTxt(s.pct), { size: 12, color: '#5a6672' });
      for (let d = 1; d <= n; d++) {
        const key = ym + '-' + String(d).padStart(2, '0'), cell = view.habitCell(h, key), x = left + (d - 1) * colW + 2;
        if (cell === 'future') b.circle('c-' + h.id + '-' + d, x, y + 5, 13, { color: '#cfd5da', sw: 0.8, dashed: true });
        else if (cell === 'off') b.circle('c-' + h.id + '-' + d, x + 5, y + 10, 3, { fill: '#cfd5da', color: '#cfd5da', sw: 0.6 });
        else b.circle('c-' + h.id + '-' + d, x, y + 5, 13, { fill: ST[cell === 'extra' ? 'complete' : cell], color: INK, sw: 1, mark: cell === 'incomplete' ? 'x' : '' , state: cell });
      }
    });
    for (let d = 0; d <= n; d += 1) if (d % 7 === 0) b.line('vg' + d, left + d * colW, top + 2, left + d * colW, top + 6 + hs.length * rowH, { color: '#d8dde1', sw: 0.8, dash: true });
    // per-habit statistics
    let y = top + 6 + hs.length * rowH + 70;
    b.text('stats-h', 58, y - 8, 'Habit-wise statistics', { font: 'head', size: 24 }); b.line('stats-u', 58, y, 260, y, { color: PINK, sw: 3 });
    y += 26;
    b.text('sc1', 400, y - 6, 'done', { size: 11, color: ST.complete }); b.text('sc2', 440, y - 6, 'missed', { size: 11, color: ST.incomplete }); b.text('sc3', 490, y - 6, 'unmarked', { size: 11, color: ST.unmarked });
    hs.forEach((h, r) => {
      const s = view.habitStats(h, first, C.monthEnd(ym)), yy = y + r * 30;
      b.text('s-' + h.id, 58, yy + 14, trunc(h.title, 24), { size: 14 });
      b.progress('sp-' + h.id, 230, yy + 3, 150, 10, s.pct || 0, SAGE);
      b.text('sa-' + h.id, 405, yy + 14, s.complete, { size: 14, color: ST.complete, anchor: 'middle' });
      b.text('sb-' + h.id, 455, yy + 14, s.incomplete, { size: 14, color: ST.incomplete, anchor: 'middle' });
      b.text('sc-' + h.id, 520, yy + 14, s.unmarked, { size: 14, color: ST.unmarked, anchor: 'middle' });
      b.text('sd-' + h.id, 580, yy + 14, pctTxt(s.pct) + (s.pending ? ' · today pending' : ''), { size: 13, color: '#5a6672' });
    });
    return { w: W, h: Math.max(H, y + hs.length * 30 + 40), skin: 'habit', elements: b.els };
  }

  /* ------------------------------------------------------------- 4. goals */
  function goals(header, view) {
    const ym = header.key, end = C.monthEnd(ym) < view.asOf ? C.monthEnd(ym) : view.asOf, b = builder(header.id);
    const all = view.goalsAsOf(end).filter(g => { const dd = g.doneDate || g.doneObs; return !(g.done && dd && dd < C.monthStart(ym)); });
    const BLOCK = 230, H = 170 + Math.max(1, all.length) * BLOCK + 40;
    frame(b, header, view, { h: H, title: 'Goals', titleW: 170, kind: 'GOAL JOURNAL', accent: '#d9e5d6', doodle: 'leaf', accent2: SAGE });
    const gn = srcNote(view, 'goals', 'Goals');
    if (gn) { note(b, 'src', 58, 130, 520, gn); return { w: W, h: 260, skin: 'goal', elements: b.els }; }
    if (!all.length) { b.text('empty', 62, 150, 'No goals recorded for this month.', { size: 16, color: '#7b8793' }); return { w: W, h: 260, skin: 'goal', elements: b.els }; }
    all.forEach((g, i) => {
      const y0 = 136 + i * BLOCK, id = 'g' + g.id;
      b.rect(id + '-box', 52, y0, W - 100, BLOCK - 22, { color: INK, sw: 1.3 });
      b.hl(id + '-hl', 64, y0 + 14, Math.min(380, 30 + g.title.length * 11), 16, g.asOfDone ? '#d9e5d6' : g.delayed ? '#f4d9bf' : '#d6e4ee');
      b.text(id + '-t', 68, y0 + 32, trunc(g.title, 40), { font: 'head', size: 24 });
      b.text(id + '-d', 68, y0 + 54, 'Started ' + (g.startDate || g.created || 'date not recorded') + '  →  Target ' + (g.targetDate || 'not set'), { size: 13, color: '#5a6672' });
      const status = g.asOfDone ? 'completed' : g.delayed ? 'delayed (target date passed)' : 'in progress';
      b.text(id + '-s', W - 70, y0 + 32, status, { size: 13, color: g.asOfDone ? ST.complete : g.delayed ? ORANGE : TEAL, anchor: 'end' });
      b.progress(id + '-p', 68, y0 + 66, 330, 14, g.asOfProgress == null ? 0 : g.asOfProgress, g.asOfDone ? ST.complete : g.delayed ? ORANGE : TEAL);
      b.text(id + '-n', 408, y0 + 78, g.asOfProgress == null ? 'progress not recorded' : g.asOfProgress + '%', { size: 15 });
      // milestone timeline
      const ms = g.milestonesAsOf;
      b.text(id + '-mh', 68, y0 + 112, 'Milestones', { size: 14, color: '#5a6672' });
      if (!ms.length) b.text(id + '-mn', 160, y0 + 112, 'none recorded', { size: 13, color: '#9aa3ab' });
      else {
        const lx = 80, lw = 320, step = ms.length > 1 ? lw / (ms.length - 1) : 0;
        b.line(id + '-ml', lx, y0 + 134, lx + lw, y0 + 134, { color: INK, sw: 1.4 });
        ms.slice(0, 8).forEach((m, k) => { const x = lx + k * (ms.length > 8 ? lw / 7 : step); b.circle(id + '-m' + k, x - 7, y0 + 127, 14, { fill: m.done ? SAGE : '#fffdf6', color: INK }); b.text(id + '-mt' + k, x, y0 + 158, trunc(m.title, 11), { size: 11, anchor: 'middle', color: m.done ? INK : '#7b8793' }); });
      }
      // subgoals
      b.text(id + '-sh', 430, y0 + 100, 'Subgoals', { size: 14, color: '#5a6672' });
      const subs = g.subgoals.slice(0, 4); if (!subs.length) b.text(id + '-sn', 510, y0 + 100, 'none recorded', { size: 13, color: '#9aa3ab' });
      subs.forEach((s, k) => { b.check(id + '-sc' + k, 432, y0 + 108 + k * 22, 15, s.done, { color: SAGE }); b.text(id + '-st' + k, 454, y0 + 121 + k * 22, trunc(s.title, 22), { size: 13 }); });
      if (g.subgoals.length) b.text(id + '-sm', 600, y0 + 100, g.subgoals.filter(s => s.done).length + '/' + g.subgoals.length, { size: 13, color: '#5a6672' });
      // history chart
      const pts = g.history.filter(p => p.d <= end).slice(-12);
      if (pts.length >= 2) b.graph(id + '-gr', 560, y0 + 56, 190, 96, { kind: 'line', labels: pts.map(p => p.d.slice(5)), series: [{ name: 'progress', color: g.asOfDone ? ST.complete : TEAL, values: pts.map(p => p.v) }], max: 100, tiny: true });
      else b.text(id + '-gn', 560, y0 + 110, pts.length ? 'one history point' : 'no history yet', { size: 12, color: '#9aa3ab' });
    });
    return { w: W, h: H, skin: 'goal', elements: b.els };
  }

  /* ---------------------------------------------------------------- 5. todo */
  function todo(header, view) {
    const day = header.from, b = builder(header.id), t = view.todosOn(day), tn = srcNote(view, 'todos', 'To-do');
    const lists = [['Completed', t.completed, true, SAGE], ['Not finished (day passed)', t.missed, false, ORANGE], ['Pending', t.pending, false, BLUE], ['Overdue', t.overdue, false, ST.incomplete]];
    const rows = lists.reduce((n, l) => n + Math.max(1, Math.min(l[1].length, 14)) + 2, 0), H = Math.max(720, 300 + rows * 30 + 220);
    frame(b, header, view, { h: H, title: 'To-do record', titleW: 300, kind: 'TO-DO RECORD', accent: '#d6e4ee', doodle: 'pencil', accent2: BLUE });
    b.text('date', 58, 126, C.dayLong(day), { size: 20, font: 'head', color: BLUE });
    if (tn) { note(b, 'src', 58, 150, 520, tn); return { w: W, h: 260, skin: 'todo', elements: b.els }; }
    const dueN = view.dueCountOn(day), tot = t.completed.length + t.missed.length + t.pending.length, p = tot ? Math.round(t.completed.length / tot * 100) : null;
    b.text('stat', 58, 160, t.completed.length + ' completed  ·  ' + (t.missed.length + t.pending.length) + ' open  ·  ' + t.overdue.length + ' overdue  ·  ' + dueN + ' due today', { size: 15, color: '#5a6672' });
    b.progress('stat-p', 58, 172, 300, 12, p || 0, SAGE); b.text('stat-n', 370, 183, pctTxt(p), { size: 14 });
    let y = 226;
    lists.forEach(([title, items, done, color], li) => {
      b.text('l' + li + '-h', 58, y, title, { font: 'head', size: 22 }); b.line('l' + li + '-u', 58, y + 7, 58 + title.length * 11, y + 7, { color, sw: 3 }); y += 30;
      if (!items.length) { b.text('l' + li + '-e', 62, y, 'none', { size: 14, color: '#9aa3ab' }); y += 30; }
      items.slice(0, 14).forEach(x => { b.check('t' + x.id + '-c', 62, y - 15, 18, done, { color }); b.text('t' + x.id + '-t', 90, y, trunc(x.title, 44), { size: 16, color: done ? '#7b8793' : INK, strike: done }); b.text('t' + x.id + '-d', W - 60, y, x.due ? 'due ' + x.due.slice(5) : 'no due date', { size: 12, color: '#9aa3ab', anchor: 'end' }); y += 30; });
      if (items.length > 14) { b.text('l' + li + '-m', 90, y, '+ ' + (items.length - 14) + ' more', { size: 13, color: '#7b8793' }); y += 26; }
      y += 22;
    });
    // 7-day completion statistics
    const from = C.addDays(day, -6), labels = [], vals = [];
    for (const d of C.eachDay(from, day)) { labels.push(C.DOW[C.weekday(d)].slice(0, 3)); vals.push(taskAgg(view, d, d).completed); }
    b.text('week-h', 58, y, 'Completed per day - 7 days to ' + C.dayShort(day), { font: 'head', size: 20 });
    b.graph('week-g', 58, y + 14, 420, 130, { kind: 'bar', labels, series: [{ name: 'completed', color: BLUE, values: vals }] });
    return { w: W, h: Math.max(H, y + 190), skin: 'todo', elements: b.els };
  }

  /* ------------------------------------------------------- 6. plans & tracker */
  function plans(header, view) {
    const ym = header.key, b = builder(header.id), list = view.plansIn(ym), first = C.monthStart(ym), last = C.monthEnd(ym);
    const tr = view.trackerIn(ym), H = 520 + Math.min(list.length, 30) * 28 + Math.min(tr.length, 15) * 26 + 300;
    frame(b, header, view, { h: H, title: 'Plans & tracker', titleW: 400, kind: 'PLANS AND TRACKER', accent: '#e4dcef', doodle: 'cloud', accent2: LAV });
    const pn = srcNote(view, 'plans', 'Plans'), pa = planAgg(view, first, last);
    b.text('pv-h', 58, 140, 'Planned vs completed', { font: 'head', size: 24 });
    if (pn) note(b, 'pn', 58, 156, 420, pn);
    else {
      b.text('pv-n', 58, 176, pa.done + ' of ' + pa.planned + ' planned activities completed' + (pa.planned ? ' (' + C.pct(pa.done, pa.planned) + '%)' : ''), { size: 15, color: '#5a6672' });
      b.progress('pv-p', 58, 188, 320, 13, pa.planned ? Math.round(pa.done / pa.planned * 100) : 0, LAV);
    }
    // by week
    const weeks = []; for (let w = C.weekStartOf(first); w <= last; w = C.addDays(w, 7)) weeks.push(w);
    const wl = weeks.map(w => C.dayShort(w < first ? first : w)), pv = weeks.map(w => planAgg(view, w < first ? first : w, C.addDays(w, 6) > last ? last : C.addDays(w, 6)));
    b.graph('pv-g', 410, 130, 340, 120, { kind: 'bar', labels: wl, series: [{ name: 'planned', color: LAV, values: pv.map(x => x.planned) }, { name: 'completed', color: SAGE, values: pv.map(x => x.done) }] });
    let y = 290; b.line('s1', 52, y - 30, W - 40, y - 30, { color: PINK, sw: 1.2, dash: true });
    b.text('pl-h', 58, y, 'Plan log', { font: 'head', size: 24 }); y += 30;
    if (!pn && !list.length) b.text('pl-e', 62, y, 'No dated plans in this month.', { size: 14, color: '#7b8793' });
    list.slice(0, 30).forEach(p => { b.check('p' + p.id + '-c', 62, y - 15, 18, p.done, { color: LAV }); b.text('p' + p.id + '-d', 90, y, C.dayShort(p.date) + (p.time ? ' ' + p.time : ''), { size: 13, color: '#5a6672' }); b.text('p' + p.id + '-t', 190, y, trunc(p.title, 40), { size: 15, strike: p.done, color: p.done ? '#7b8793' : INK }); b.text('p' + p.id + '-m', W - 60, y, p.minutes ? p.minutes + ' min' : '', { size: 12, color: '#9aa3ab', anchor: 'end' }); y += 28; });
    if (list.length > 30) { b.text('pl-m', 90, y, '+ ' + (list.length - 30) + ' more', { size: 13, color: '#7b8793' }); y += 26; }
    y += 40; b.line('s2', 52, y - 30, W - 40, y - 30, { color: PINK, sw: 1.2, dash: true });
    b.text('tr-h', 58, y, 'Tracker (syllabus progress)', { font: 'head', size: 24 }); y += 30;
    const tn = srcNote(view, 'tracker', 'Tracker');
    if (tn) { note(b, 'tn', 58, y - 6, 420, tn); y += 60; }
    else {
      const m = view.meta.tracker;
      b.text('tr-n', 58, y, m.chapters ? m.done + ' of ' + m.chapters + ' chapters complete (all time)' : 'No tracker chapters recorded.', { size: 15, color: '#5a6672' });
      if (m.chapters) b.progress('tr-p', 58, y + 12, 320, 13, Math.round(m.done / m.chapters * 100), TEAL);
      y += 48;
      tr.slice(0, 15).forEach(e => { b.check('e' + e.id + '-c', 62, y - 15, 18, e.done, { color: TEAL }); b.text('e' + e.id + '-t', 90, y, C.dayShort(e.day) + '  ' + trunc(e.chapter + (e.subject ? ' · ' + e.subject : ''), 38) + (e.done ? '' : '  (reopened)'), { size: 14 }); y += 26; });
      if (!tr.length) b.text('tr-e', 62, y, 'No chapter completions this month.', { size: 14, color: '#7b8793' });
    }
    y += 50; b.line('s3', 52, y - 30, W - 40, y - 30, { color: PINK, sw: 1.2, dash: true });
    b.text('hist-h', 58, y, 'History - last 6 months', { font: 'head', size: 24 });
    const ms = []; for (let k = 5; k >= 0; k--) ms.push(C.addMonths(ym, -k));
    const pa6 = ms.map(m => planAgg(view, C.monthStart(m), C.monthEnd(m)));
    b.graph('hist-g', 58, y + 14, 520, 130, { kind: 'bar', labels: ms.map(m => C.MONTHS[Number(m.slice(5)) - 1].slice(0, 3)), series: [{ name: 'planned', color: LAV, values: pa6.map(x => x.planned) }, { name: 'completed', color: SAGE, values: pa6.map(x => x.done) }] });
    return { w: W, h: Math.max(H, y + 220), skin: 'plans', elements: b.els };
  }

  /* ------------------------------------------------------------- 7. study */
  function study(header, view) {
    const ym = header.key, n = C.monthLength(ym), b = builder(header.id), first = C.monthStart(ym), last = C.monthEnd(ym);
    const rowH = 24, top = 330, shown = Math.max(1, Math.min(n, C.daysBetween(first, view.asOf < last ? view.asOf : last) + 1)), H = top + shown * rowH + 330;
    frame(b, header, view, { h: H, title: 'Study journal', titleW: 330, kind: 'STUDY JOURNAL', accent: '#d6e4ee', doodle: 'book', accent2: TEAL });
    const sn = srcNote(view, 'sessions', 'Re-Focus study');
    if (sn) { note(b, 'src', 58, 130, 520, sn); return { w: W, h: 260, skin: 'study', elements: b.els }; }
    const st = view.study(first, last), days = Object.values(st.days);
    // stats strip
    const avg = st.activeDays ? Math.round(st.achievedMin / st.activeDays) : 0;
    b.text('tot', 58, 150, hrs(st.totalMs), { font: 'head', size: 38, color: TEAL }); b.text('tot-l', 58, 170, 'studied in ' + C.monthLabel(ym), { size: 13, color: '#5a6672' });
    b.text('s2', 250, 146, st.sessions + ' sessions · ' + st.activeDays + ' study days', { size: 15 });
    b.text('s3', 250, 168, 'avg ' + mins(avg) + ' per study day', { size: 14, color: '#5a6672' });
    const tgt = st.targetMin;
    b.text('tv', 58, 204, 'Target vs achieved', { font: 'head', size: 20 });
    if (tgt == null) b.text('tv-n', 58, 226, 'No daily target has been recorded by Re-Focus yet.', { size: 14, color: '#8b6347' });
    else { b.text('tv-n', 58, 226, mins(st.achievedMin) + ' achieved of ' + mins(tgt) + ' target (' + C.pct(st.achievedMin, tgt) + '%)', { size: 14, color: '#5a6672' }); b.progress('tv-p', 58, 236, 300, 12, Math.min(100, C.pct(st.achievedMin, tgt) || 0), TEAL); }
    // breaks
    b.text('bk-h', 430, 204, 'Breaks', { font: 'head', size: 20 });
    b.text('bk-n', 430, 226, st.breaks == null && st.offMs == null ? 'Break data not recorded by Re-Focus for these sessions.' : (st.breaks != null ? st.breaks + ' breaks · ' : '') + (st.offMs != null ? hrs(st.offMs) + ' total break / pause time' : ''), { size: 13, color: st.offMs == null ? '#8b6347' : '#5a6672' });
    // subject legend
    const subs = Object.entries(st.bySubject).sort((a, c) => c[1] - a[1]);
    b.text('lg-h', 58, 270, 'Subjects', { size: 14, color: '#5a6672' });
    if (!subs.length) b.text('lg-e', 140, 270, 'no study sessions this month', { size: 14, color: '#9aa3ab' });
    subs.slice(0, 5).forEach(([k, v], i) => { b.bar('lg-b' + i, 140 + i * 135, 258, 14, 14, C.subjectColor(k)); b.text('lg-t' + i, 160 + i * 135, 270, trunc(k, 11) + ' ' + hrsN(v) + 'h', { size: 12 }); });
    b.line('s1', 52, 296, W - 40, 296, { color: INK, sw: 1.2 });
    b.text('col1', 60, 318, 'date', { size: 11, color: '#7b8793' }); b.text('col2', 112, 318, 'hours (bar) · | = target', { size: 11, color: '#7b8793' }); b.text('col3', 505, 318, 'sessions 6:00 → 24:00', { size: 11, color: '#7b8793' });
    const maxMin = Math.max(60, ...days.map(d => Math.max(d.ms / MIN, d.targetMin || 0))), bx = 112, bw = 330, sx = 505, sw = 200;
    days.forEach((d, i) => {
      const y = top + i * rowH, key = d.day, dn = Number(key.slice(8));
      b.text('d' + dn, 60, y + 16, String(dn).padStart(2, '0') + ' ' + C.DOW[C.weekday(key)].slice(0, 2), { size: 12, color: C.weekday(key) === 0 ? PINK : INK });
      b.line('r' + dn, 52, y + rowH, W - 40, y + rowH, { color: '#d3d8dc', sw: 0.7 });
      if (key > view.asOf) return;
      let x = bx;
      Object.entries(d.subj).sort().forEach(([k, v]) => { const w = Math.max(2, Math.round(bw * (v / MIN) / maxMin)); b.bar('b' + dn + '-' + k, x, y + 4, w, 15, C.subjectColor(k), { hatch: true }); x += w; });
      if (d.targetMin != null) { const tx = bx + bw * d.targetMin / maxMin; b.line('t' + dn, tx, y + 1, tx, y + 22, { color: PINK, sw: 2 }); }
      b.text('h' + dn, bx + bw + 6, y + 16, d.ms ? hrsN(d.ms) + 'h' : '', { size: 12, color: '#5a6672' });
      d.list.forEach(s => { const x0 = sx + sw * C.clamp((s.min - 360) / 1080, 0, 1), w = Math.max(3, sw * s.focusMs / MIN / 1080); b.bar('tl' + dn + '-' + s.id, x0, y + 8, Math.min(w, sx + sw - x0), 8, C.subjectColor(s.tag), { solid: true }); });
    });
    // weekly totals
    const yb = top + shown * rowH + 50, weeks = []; for (let w = C.weekStartOf(first); w <= last; w = C.addDays(w, 7)) weeks.push(w);
    const wv = weeks.map(w => { const f = w < first ? first : w, t = C.addDays(w, 6) > last ? last : C.addDays(w, 6); return view.study(f, t); });
    b.text('wk-h', 58, yb, 'Weekly totals (hours)', { font: 'head', size: 22 });
    b.graph('wk-g', 58, yb + 14, 460, 140, { kind: 'bar', labels: weeks.map(w => C.dayShort(w < first ? first : w)), series: [{ name: 'achieved', color: TEAL, values: wv.map(x => hrsN(x.totalMs)) }, ...(wv.some(x => x.targetMin != null) ? [{ name: 'target', color: PINK, values: wv.map(x => x.targetMin == null ? 0 : Math.round(x.targetMin / 6) / 10) }] : [])] });
    return { w: W, h: H, skin: 'study', elements: b.els };
  }

  /* -------------------------------------------------------------- 8. weekly */
  function week(header, view) {
    const from = header.from, to = header.to, b = builder(header.id), days = C.eachDay(from, to), H = 1320;
    frame(b, header, view, { h: H, title: 'Weekly review', titleW: 360, kind: 'WEEKLY REVIEW', accent: '#f4d9bf', doodle: 'sparkle', accent2: ORANGE });
    b.text('range', 58, 126, C.rangeLabel(from, to), { size: 19, font: 'head', color: ORANGE });
    const st = view.study(from, to), ha = habitAgg(view, from, to), ta = taskAgg(view, from, to);
    days.forEach((d, i) => {
      const y = 150 + i * 74, id = 'd' + i, tl = view.todosOn(d), s = st.days[d], future = d > view.asOf;
      b.rect(id + '-box', 52, y, W - 100, 64, { color: future ? '#cfd5da' : INK, dash: future });
      b.text(id + '-n', 66, y + 26, C.DOW[C.weekday(d)].slice(0, 3), { font: 'head', size: 24, color: future ? '#9aa3ab' : INK });
      b.text(id + '-d', 66, y + 48, C.dayShort(d), { size: 13, color: '#5a6672' });
      if (future) { b.text(id + '-f', 200, y + 38, 'not yet', { size: 14, color: '#9aa3ab' }); return; }
      const hs = view.habitsIn(C.monthOf(d)).filter(h => C.habitScheduled(h, d));
      hs.slice(0, 12).forEach((h, k) => b.circle(id + '-h' + h.id, 150 + k * 16, y + 12, 12, { fill: ST[view.habitState(h, d)], color: INK, sw: 1 }));
      b.text(id + '-hs', 150, y + 50, hs.length ? hs.filter(h => view.habitState(h, d) === 'complete').length + '/' + hs.length + ' habits' : 'no habits scheduled', { size: 12, color: '#5a6672' });
      b.text(id + '-t', 370, y + 26, tl.completed.length + ' tasks done', { size: 14 });
      b.text(id + '-t2', 370, y + 48, (tl.pending.length + tl.missed.length) + ' open' + (tl.overdue.length ? ' · ' + tl.overdue.length + ' overdue' : ''), { size: 12, color: '#5a6672' });
      const mx = Math.max(120, ...days.map(x => (st.days[x] ? st.days[x].ms / MIN : 0)));
      b.bar(id + '-sb', 520, y + 14, Math.round(190 * (s ? s.ms / MIN : 0) / mx), 16, TEAL, { hatch: true });
      b.text(id + '-st', 520, y + 50, (s ? hrs(s.ms) : '0h 00m') + (s && s.targetMin != null ? ' / ' + mins(s.targetMin) : ''), { size: 12, color: '#5a6672' });
    });
    let y = 150 + 7 * 74 + 30; b.line('s1', 52, y - 20, W - 40, y - 20, { color: PINK, sw: 1.2, dash: true });
    // habit overview
    b.text('ho-h', 58, y + 10, 'Habit completion', { font: 'head', size: 24 }); b.text('ho-n', 280, y + 10, pctTxt(ha.pct) + ' (' + ha.complete + ' of ' + ha.scheduled + ' scheduled)', { size: 15, color: '#5a6672' });
    const hn = srcNote(view, 'habits', 'Habit'); y += 36;
    if (hn) { note(b, 'hn', 58, y, 400, hn); y += 60; }
    ha.rows.slice(0, 10).forEach((r, i) => { b.text('hr' + r.h.id, 58, y + 14, trunc(r.h.title, 22), { size: 13 }); days.forEach((d, k) => { const cell = d > view.asOf ? 'future' : view.habitCell(r.h, d); b.circle('hc' + r.h.id + k, 250 + k * 22, y + 2, 14, cell === 'future' || cell === 'off' ? { color: '#cfd5da', sw: 0.8 } : { fill: ST[cell === 'extra' ? 'complete' : cell], color: INK, sw: 1 }); }); b.text('hp' + r.h.id, 420, y + 14, pctTxt(r.s.pct), { size: 12, color: '#5a6672' }); y += 24; });
    if (ha.rows.length > 10) { b.text('ho-m', 58, y + 12, '+ ' + (ha.rows.length - 10) + ' more habits (see habit tracker)', { size: 12, color: '#7b8793' }); y += 24; }
    y += 30; b.line('s2', 52, y - 20, W - 40, y - 20, { color: PINK, sw: 1.2, dash: true });
    // goals
    b.text('gp-h', 58, y + 10, 'Weekly goal progress', { font: 'head', size: 24 }); y += 38;
    const gn = srcNote(view, 'goals', 'Goals'), endD = to < view.asOf ? to : view.asOf, gs = view.goalsAsOf(endD).filter(g => g.asOfProgress != null).slice(0, 6), before = view.goalsAsOf(C.addDays(from, -1));
    if (gn) { note(b, 'gn', 58, y, 400, gn); y += 60; } else if (!gs.length) { b.text('gp-e', 62, y, 'No goal progress recorded.', { size: 14, color: '#7b8793' }); y += 30; }
    gs.forEach(g => { const p0 = (before.find(x => x.id === g.id) || {}).asOfProgress; b.text('gp' + g.id + '-t', 58, y + 12, trunc(g.title, 28), { size: 14 }); b.progress('gp' + g.id + '-p', 300, y + 2, 250, 12, g.asOfProgress, g.asOfDone ? ST.complete : TEAL); b.text('gp' + g.id + '-n', 565, y + 13, g.asOfProgress + '%' + (p0 != null && p0 !== g.asOfProgress ? '  (' + (g.asOfProgress - p0 >= 0 ? '+' : '') + (g.asOfProgress - p0) + ' this week)' : ''), { size: 12, color: '#5a6672' }); y += 30; });
    if (!gn) b.text('gd', 58, y + 14, goalAgg(view, from, to).done + ' goals completed this week', { size: 14, color: '#5a6672' });
    y += 50; b.line('s3', 52, y - 20, W - 40, y - 20, { color: PINK, sw: 1.2, dash: true });
    // study
    b.text('sv-h', 58, y + 10, 'Study hours - target vs achieved', { font: 'head', size: 24 }); y += 20;
    const sn = srcNote(view, 'sessions', 'Re-Focus study');
    if (sn) { note(b, 'sn', 58, y + 10, 400, sn); y += 70; }
    else {
      b.text('sv-n', 58, y + 24, hrs(st.totalMs) + ' studied' + (st.targetMin != null ? ' · target ' + mins(st.targetMin) + ' (' + C.pct(st.achievedMin, st.targetMin) + '%)' : ' · no target recorded'), { size: 15, color: '#5a6672' });
      b.graph('sv-g', 58, y + 38, 460, 150, { kind: 'bar', labels: days.map(d => C.DOW[C.weekday(d)].slice(0, 3)), series: [{ name: 'achieved h', color: TEAL, values: days.map(d => (st.days[d] ? hrsN(st.days[d].ms) : 0)) }, ...(st.targetMin != null ? [{ name: 'target h', color: PINK, values: days.map(d => (!st.days[d] || st.days[d].targetMin == null ? 0 : Math.round(st.days[d].targetMin / 6) / 10)) }] : [])] });
      y += 210;
    }
    // comparison with previous week
    const pf = C.addDays(from, -7), pt = C.addDays(from, -1), pst = view.study(pf, pt), pha = habitAgg(view, pf, pt), pta = taskAgg(view, pf, pt);
    b.line('s4', 52, y - 6, W - 40, y - 6, { color: PINK, sw: 1.2, dash: true });
    b.text('cmp-h', 58, y + 24, 'This week vs previous week (' + C.dayShort(pf) + ' - ' + C.dayShort(pt) + ')', { font: 'head', size: 22 });
    b.graph('cmp-g', 58, y + 38, 460, 150, { kind: 'bar', labels: ['study h', 'tasks done', 'habit %'], series: [{ name: 'previous', color: LAV, values: [hrsN(pst.totalMs), pta.completed, pha.pct || 0] }, { name: 'this week', color: ORANGE, values: [hrsN(st.totalMs), ta.completed, ha.pct || 0] }] });
    b.text('tk', 540, y + 70, ta.completed + ' tasks completed', { size: 15 }); b.text('tk2', 540, y + 94, ta.due + ' were due this week', { size: 13, color: '#5a6672' });
    return { w: W, h: Math.max(H, y + 230), skin: 'week', elements: b.els };
  }

  /* ------------------------------------------------------------- 9. monthly */
  function monthrev(header, view) {
    const ym = header.key, first = C.monthStart(ym), last = C.monthEnd(ym), b = builder(header.id), H = 1250;
    frame(b, header, view, { h: H, title: C.MONTHS[Number(ym.slice(5)) - 1], titleW: 280, kind: 'MONTHLY REVIEW', accent: '#f1d4d6', doodle: 'heart', accent2: PINK });
    b.text('year', 58 + C.MONTHS[Number(ym.slice(5)) - 1].length * 17, 66, ym.slice(0, 4), { font: 'head', size: 34, color: PINK });
    b.text('range', 58, 126, C.rangeLabel(first, last) + '  ·  ' + C.monthLength(ym) + ' days', { size: 16, color: '#5a6672' });
    const st = view.study(first, last), ha = habitAgg(view, first, last), ta = taskAgg(view, first, last), ga = goalAgg(view, first, last), pa = planAgg(view, first, last);
    const boxes = [['Study', st.totalMs || view.source('sessions') ? hrs(st.totalMs) : '-', TEAL, 'sessions'], ['Habits', pctTxt(ha.pct), SAGE, 'habits'], ['Goals done', ga.done, ORANGE, 'goals'], ['Tasks done', ta.completed, BLUE, 'todos']];
    boxes.forEach(([l, v, c, src], i) => {
      const x = 58 + i * 178; b.rect('bx' + i, x, 150, 160, 96, { color: INK }); b.hl('bh' + i, x + 10, 160, 90, 14, c + '88');
      b.text('bl' + i, x + 14, 176, l, { size: 14, color: '#5a6672' }); b.text('bv' + i, x + 14, 222, v == null ? '-' : v, { font: 'head', size: 34, color: INK });
      if (view.source(src) === false) b.text('bu' + i, x + 14, 238, 'source unavailable', { size: 10, color: '#8b6347' });
    });
    let y = 300;
    // plans vs actual
    b.text('pa-h', 58, y, 'Plans vs actual', { font: 'head', size: 24 });
    b.text('pa-n', 58, y + 26, pa.planned ? pa.done + ' of ' + pa.planned + ' planned activities completed (' + C.pct(pa.done, pa.planned) + '%)' : 'No dated plans this month.', { size: 14, color: '#5a6672' });
    b.progress('pa-p', 58, y + 38, 320, 12, pa.planned ? Math.round(pa.done / pa.planned * 100) : 0, LAV);
    b.text('tv-n', 430, y + 26, st.targetMin != null ? 'Study ' + mins(st.achievedMin) + ' of ' + mins(st.targetMin) + ' target' : 'No study target recorded', { size: 14, color: '#5a6672' });
    if (st.targetMin != null) b.progress('tv-p', 430, y + 38, 320, 12, Math.min(100, C.pct(st.achievedMin, st.targetMin) || 0), TEAL);
    y += 90; b.line('s1', 52, y - 20, W - 40, y - 20, { color: PINK, sw: 1.2, dash: true });
    // weekly comparison
    const weeks = []; for (let w = C.weekStartOf(first); w <= last; w = C.addDays(w, 7)) weeks.push(w);
    const rng = w => [w < first ? first : w, C.addDays(w, 6) > last ? last : C.addDays(w, 6)];
    const wS = weeks.map(w => view.study(...rng(w))), wH = weeks.map(w => habitAgg(view, ...rng(w))), wT = weeks.map(w => taskAgg(view, ...rng(w)));
    const wl = weeks.map(w => C.dayShort(rng(w)[0]));
    b.text('wc-h', 58, y + 10, 'Weekly comparison', { font: 'head', size: 24 }); y += 28;
    b.graph('wc-s', 58, y, 340, 140, { kind: 'bar', labels: wl, title: 'study hours', series: [{ name: 'study h', color: TEAL, values: wS.map(x => hrsN(x.totalMs)) }] });
    b.graph('wc-h2', 420, y, 330, 140, { kind: 'bar', labels: wl, title: 'habit %', series: [{ name: 'habit %', color: SAGE, values: wH.map(x => x.pct || 0) }], max: 100 });
    y += 190;
    b.graph('wc-t', 58, y, 340, 140, { kind: 'bar', labels: wl, title: 'tasks completed', series: [{ name: 'tasks', color: BLUE, values: wT.map(x => x.completed) }] });
    // goals completed list
    b.text('gl-h', 430, y + 10, 'Goals completed', { size: 18, font: 'head' });
    ga.doneList.slice(0, 5).forEach((g, i) => { b.check('gl' + g.id, 432, y + 22 + i * 26, 16, true, { color: ORANGE }); b.text('glt' + g.id, 456, y + 35 + i * 26, trunc(g.title, 28), { size: 14 }); });
    if (!ga.doneList.length) b.text('gl-e', 432, y + 40, view.source('goals') === false ? 'goals source unavailable' : 'none this month', { size: 13, color: '#9aa3ab' });
    y += 190; b.line('s2', 52, y - 20, W - 40, y - 20, { color: PINK, sw: 1.2, dash: true });
    // monthly progress line graph (daily study hours + habit completion)
    b.text('mp-h', 58, y + 10, 'Daily progress through the month', { font: 'head', size: 24 });
    const ds = C.eachDay(first, last);
    const upto = ds.filter(d => d <= view.asOf);
    b.graph('mp-g', 58, y + 24, 690, 180, { kind: 'line', labels: upto.map(d => String(Number(d.slice(8)))), series: [{ name: 'study h', color: TEAL, values: upto.map(d => hrsN(st.days[d] ? st.days[d].ms : 0)) }, { name: 'habits done', color: PINK, values: upto.map(d => view.habitsIn(ym).filter(h => C.habitScheduled(h, d) && view.habitState(h, d) === 'complete').length) }] });
    return { w: W, h: Math.max(H, y + 270), skin: 'month', elements: b.els };
  }

  /* --------------------------------------------------------------- 10. year */
  function year(header, view) {
    const y = header.key, b = builder(header.id), months = []; for (let m = 1; m <= 12; m++) months.push(y + '-' + String(m).padStart(2, '0'));
    frame(b, header, view, { h: 980, title: 'Year ' + y, titleW: 240, kind: 'YEARLY OVERVIEW', accent: '#e8dcc3', doodle: 'sun', accent2: ORANGE });
    const data = months.map(m => (m > C.monthOf(view.asOf) ? null : { st: view.study(C.monthStart(m), C.monthEnd(m)), ha: habitAgg(view, C.monthStart(m), C.monthEnd(m)), ta: taskAgg(view, C.monthStart(m), C.monthEnd(m)), ga: goalAgg(view, C.monthStart(m), C.monthEnd(m)) }));
    const lab = months.map(m => C.MONTHS[Number(m.slice(5)) - 1].slice(0, 3));
    const g = (role, yy, title, vals, color, max) => { b.text(role + '-h', 58, yy, title, { font: 'head', size: 22 }); b.graph(role, 58, yy + 10, 690, 140, { kind: 'bar', labels: lab, series: [{ name: title, color, values: vals }], max }); };
    g('ys', 150, 'Study hours per month', data.map(d => (d ? hrsN(d.st.totalMs) : 0)), TEAL);
    g('yh', 350, 'Habit completion %', data.map(d => (d ? d.ha.pct || 0 : 0)), SAGE, 100);
    g('yt', 550, 'Tasks completed', data.map(d => (d ? d.ta.completed : 0)), BLUE);
    b.text('yg-h', 58, 760, 'Goals completed per month', { font: 'head', size: 22 });
    months.forEach((m, i) => { const x = 58 + i * 58; b.text('ym' + i, x + 20, 800, lab[i], { size: 13, anchor: 'middle', link: 'monthrev:' + m }); b.circle('yc' + i, x + 6, 810, 28, { fill: data[i] && data[i].ga.done ? ORANGE + 'aa' : '#fffdf6', color: INK }); b.text('yn' + i, x + 20, 830, data[i] ? data[i].ga.done : '', { size: 14, anchor: 'middle' }); });
    b.text('yl', 58, 900, 'Tap a month name to open its monthly review.', { size: 13, color: '#7b8793' });
    return { w: W, h: 980, skin: 'month', elements: b.els };
  }

  const BUILDERS = { overview, todo, habits, goals, plans, study, week, monthrev, year };
  function buildPage(header, view) { const f = BUILDERS[header.type]; if (!f) throw new Error('Unknown page type ' + header.type); return f(header, view); }
  return { buildPage, BUILDERS, W, hrs, aggregates: { habitAgg, taskAgg, goalAgg, planAgg }, colors: { INK, PINK, SAGE, TEAL, BEIGE, ORANGE, BLUE, LAV, ST } };
});
