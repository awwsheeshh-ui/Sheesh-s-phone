/*
 * Widget Gallery — preview renderer: designs for the app-connected widgets
 * (To-do, Habits, Goals, Syllabus). They only *render* data handed to them by
 * the Existing App Data Adapters; they never keep a copy of it.
 */
(function (root) {
  'use strict';
  const WG = root.WidgetGallery;
  const R = WG.render, { esc, U, h, rows } = R, { time } = WG;
  const FS = n => 'font-size:' + U(n) + ';';
  const btn = (act, id, inner, style, label) => '<button type="button" class="gw-hit" data-gw="' + act + '" data-id="' + esc(id) + '" aria-label="' + esc(label || act) + '" style="' + (style || '') + '">' + inner + '</button>';
  const addBtn = (c, style) => c.o.quickAdd ? '<button type="button" class="gw-hit gw-add" data-gw="todo-add" aria-label="Add task" style="' + (style || '') + '">' + h.plus + '</button>' : '';
  const dueTxt = t => t.overdue ? 'Overdue' : t.due ? time.formatDate(time.parseLocal(String(t.due).slice(0, 10)) || new Date(), 'd MMM') : '';

  /* ------------------------------------------------------------ to-do */
  function visible(c, max) {
    const d = c.data, list = d.tasks.slice(0, max).map(t => Object.assign({ done: false }, t));
    if (list.length < max && c.o.doneStyle !== 'hide') (d.justDone || []).slice(0, max - list.length).forEach(t => list.push(Object.assign({ done: true }, t)));
    return list;
  }
  const todoEmpty = c => h.empty(c.data.empty ? 'No tasks yet' : 'All clear', c.data.empty ? 'Add one with +' : 'Nothing due — enjoy it');
  const rowStyle = (c, t) => t.done ? (c.o.doneStyle === 'fade' ? 'opacity:.4;' : 'text-decoration:line-through;opacity:.5;') : '';
  const taskBtn = (c, t, inner) => c.o.checks ? btn('todo-toggle', t.id, inner, 'display:flex;align-items:center;flex:none;', 'Toggle task') : inner;

  R.designs['todo.checklist'] = c => {
    const d = c.data, max = rows(c, 3, 4, 7), list = visible(c, max), line = c.size === 'small' ? 8.4 : 8.6;
    return '<div class="gw-col" style="height:100%;position:relative"><div class="gw-row" style="justify-content:space-between;align-items:baseline;margin-bottom:' + U(1.6) + '"><b style="' + FS(8) + 'font-style:italic">' + esc(c.o.title) + '</b>' +
      '<span class="gw-row" style="gap:' + U(2) + ';align-items:center">' + (c.o.count ? '<span style="' + FS(4.6) + 'color:var(--gw-muted)">' + d.remaining + ' to do</span>' : '') + addBtn(c, 'width:' + U(6.4) + ';height:' + U(6.4) + ';color:var(--gw-accent)') + '</span></div>' +
      '<div class="gw-col" style="flex:1;min-height:0;margin-left:' + U(3) + ';padding-left:' + U(5) + ';border-left:1.5px solid var(--gw-accent);background:repeating-linear-gradient(to bottom,transparent 0,transparent calc(var(--gw-fs)*' + (line - .26) + 'cqmin),var(--gw-faint) calc(var(--gw-fs)*' + (line - .26) + 'cqmin),var(--gw-faint) calc(var(--gw-fs)*' + line + 'cqmin));overflow:hidden">' +
      (list.length ? list.map(t => '<div class="gw-row" style="height:' + U(line) + ';align-items:center;gap:' + U(2.4) + ';' + FS(5.6) + rowStyle(c, t) + '">' + taskBtn(c, t, h.check(t.done, { size: 4.2, style: 'border-radius:50%;' })) + '<span class="gw-ell" style="flex:1">' + esc(t.title) + '</span>' + (c.o.due && dueTxt(t) ? '<span style="' + FS(3.8) + 'color:' + (t.overdue ? 'var(--gw-accent)' : 'var(--gw-muted)') + '">' + dueTxt(t) + '</span>' : '') + '</div>').join('') : todoEmpty(c)) + '</div></div>';
  };
  R.designs['todo.cards'] = c => {
    const d = c.data, max = rows(c, 2, 3, 6), list = visible(c, max);
    return '<div class="gw-col" style="height:100%;gap:var(--gw-gap)"><div class="gw-row" style="justify-content:space-between;align-items:center"><div class="gw-row" style="gap:' + U(2.4) + ';align-items:center"><b style="' + FS(7) + '">' + esc(c.o.title) + '</b>' + (c.o.count ? '<span class="gw-chip" style="' + FS(4.2) + 'background:var(--gw-accent);color:var(--gw-bg-solid);">' + d.remaining + '</span>' : '') + '</div>' + addBtn(c, 'width:' + U(7) + ';height:' + U(7) + ';background:var(--gw-faint);border-radius:50%;padding:' + U(1.2)) + '</div>' +
      '<div class="gw-col" style="gap:' + U(1.8) + ';flex:1;min-height:0;overflow:hidden">' + (list.length ? list.map(t => '<div class="gw-row" style="align-items:center;gap:' + U(2.6) + ';padding:' + U(2) + ' ' + U(3) + ';border-radius:' + U(3.4) + ';background:var(--gw-faint);border-left:' + U(1) + ' solid ' + (t.color || 'var(--gw-accent)') + ';' + rowStyle(c, t) + FS(5.4) + '">' + taskBtn(c, t, h.check(t.done, { size: 4.6, style: 'border-radius:' + U(1.4) })) + '<span class="gw-ell" style="flex:1">' + esc(t.title) + '</span>' + (c.o.due && dueTxt(t) ? '<span style="' + FS(3.8) + 'color:' + (t.overdue ? 'var(--gw-accent)' : 'var(--gw-muted)') + '">' + dueTxt(t) + '</span>' : '') + '</div>').join('') : todoEmpty(c)) + '</div></div>';
  };
  R.designs['todo.focus'] = c => {
    const d = c.data, t = d.tasks[0], more = Math.max(0, d.remaining - 1);
    return '<div class="gw-col" style="height:100%;justify-content:space-between"><div class="gw-row" style="justify-content:space-between;align-items:center"><span style="' + FS(4.6) + 'letter-spacing:.18em;text-transform:uppercase;color:var(--gw-muted)">' + esc(c.o.title) + '</span>' + addBtn(c, 'width:' + U(6) + ';height:' + U(6) + ';opacity:.7') + '</div>' +
      (t ? '<div class="gw-row" style="align-items:flex-start;gap:' + U(3) + '">' + taskBtn(c, t, h.check(false, { size: 8, style: 'border-radius:50%;border-width:2px;margin-top:' + U(1) })) + '<div style="' + FS(c.size === 'small' ? 8.4 : 12) + 'line-height:1.08;letter-spacing:-.02em;display:-webkit-box;-webkit-line-clamp:' + rows(c, 3, 3, 5) + ';-webkit-box-orient:vertical;overflow:hidden">' + esc(t.title) + '</div></div>' : h.empty(d.empty ? 'No tasks yet' : 'All clear', d.empty ? 'Add one with +' : 'Nothing due')) +
      (c.o.count ? '<div style="' + FS(4.6) + 'color:var(--gw-muted)">' + (more ? '+' + more + ' more · ' : '') + d.doneToday + ' done today</div>' : '<div></div>') + '</div>';
  };
  R.designs['todo.ring'] = c => {
    const d = c.data, max = rows(c, 2, 3, 5), list = d.tasks.slice(0, max), pct = d.total ? d.doneToday / d.total * 100 : 100, dia = c.size === 'large' ? 40 : 54;
    const ringEl = '<div style="position:relative;flex:none;width:' + U(dia) + ';height:' + U(dia) + '">' + h.ring(pct, { sw: 10, color: 'var(--gw-accent)', track: 'rgba(255,255,255,.35)' }) + '<div class="gw-center" style="position:absolute;inset:0;flex-direction:column"><b style="' + FS(dia * 0.3) + 'line-height:1">' + d.remaining + '</b><span style="' + FS(3.4) + 'opacity:.7">left</span></div></div>';
    const listEl = '<div class="gw-col" style="flex:1;min-width:0;gap:' + U(1.6) + ';justify-content:center"><div class="gw-row" style="justify-content:space-between;align-items:center"><b style="' + FS(6.6) + '">' + esc(c.o.title) + '</b>' + addBtn(c, 'width:' + U(6.4) + ';height:' + U(6.4) + ';background:rgba(255,255,255,.35);border-radius:50%;padding:' + U(1)) + '</div>' +
      (list.length ? list.map(t => '<div class="gw-row" style="align-items:center;gap:' + U(2) + ';' + FS(5) + '">' + taskBtn(c, t, h.check(false, { size: 4, style: 'border-radius:50%' })) + '<span class="gw-ell">' + esc(t.title) + '</span></div>').join('') : '<span style="' + FS(5) + 'opacity:.7">' + (d.empty ? 'Add a task with +' : 'All done for today') + '</span>') + '</div>';
    return '<div class="gw-' + (c.size === 'large' ? 'col' : 'row') + '" style="height:100%;gap:' + U(5) + ';align-items:' + (c.size === 'large' ? 'stretch' : 'center') + '">' + (c.size === 'large' ? '<div class="gw-row gw-center" style="gap:' + U(5) + '">' + ringEl + '<div class="gw-col" style="gap:' + U(1) + '"><b style="' + FS(8) + '">' + esc(c.o.title) + '</b><span style="' + FS(4.6) + 'opacity:.75">' + d.doneToday + ' of ' + d.total + ' done</span></div><span style="margin-left:auto">' + addBtn(c, 'width:' + U(8) + ';height:' + U(8) + ';background:rgba(255,255,255,.35);border-radius:50%;padding:' + U(1.4)) + '</span></div><div class="gw-col" style="gap:' + U(2.2) + '">' + (list.length ? list.map(t => '<div class="gw-row" style="align-items:center;gap:' + U(2.4) + ';' + FS(5.8) + '">' + taskBtn(c, t, h.check(false, { size: 4.6, style: 'border-radius:50%' })) + '<span class="gw-ell">' + esc(t.title) + '</span></div>').join('') : '<span style="' + FS(5.6) + 'opacity:.7">All done for today</span>') + '</div>' : ringEl + listEl) + '</div>';
  };

  /* ------------------------------------------------------------ habits */
  const habitEmpty = () => h.empty('No habits yet', 'Create one in Shyt Lyf');
  const hRingPct = x => x.numeric ? Math.min(100, x.value / Math.max(1, x.target) * 100) : (x.done ? 100 : 0);
  const habitSummary = c => c.o.summary ? '<span style="' + FS(4.6) + 'color:var(--gw-muted)">' + c.data.done + '/' + c.data.total + '</span>' : '';

  R.designs['habit.rings'] = c => {
    const d = c.data, max = rows(c, 4, 4, 8), list = d.habits.slice(0, max), cols = c.size === 'large' ? 4 : list.length > 3 ? 4 : Math.max(1, list.length);
    const dia = c.size === 'small' ? 24 : c.size === 'medium' ? 30 : 30;
    return '<div class="gw-col" style="height:100%;gap:var(--gw-gap)"><div class="gw-row" style="justify-content:space-between;align-items:baseline"><b style="' + FS(6.6) + '">' + esc(c.o.title) + '</b>' + habitSummary(c) + '</div>' +
      (list.length ? '<div class="gw-grid" style="flex:1;grid-template-columns:repeat(' + cols + ',1fr);align-content:center;gap:' + U(2.4) + '">' + list.map(x => btn('habit-toggle', x.id, '<div style="position:relative;width:' + U(dia) + ';height:' + U(dia) + ';margin:0 auto">' + h.ring(hRingPct(x), { sw: 12, color: x.color || 'var(--gw-accent)' }) + '<div class="gw-center" style="position:absolute;inset:0;' + FS(dia * 0.34) + 'font-weight:800">' + (x.done ? '<svg viewBox="0 0 12 12" style="width:46%"><path d="M2.5 6.4l2.3 2.3 4.7-5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>' : (c.o.streak ? x.streak : '')) + '</div></div>' + (c.o.names ? '<div class="gw-ell" style="' + FS(3.8) + 'margin-top:' + U(1) + ';text-align:center;max-width:100%">' + esc(x.title) + '</div>' : ''), 'min-width:0;display:block', x.title)).join('') + '</div>' : habitEmpty()) + '</div>';
  };
  R.designs['habit.streak'] = c => {
    const d = c.data, max = rows(c, 3, 4, 7), list = d.habits.slice(0, max);
    return '<div class="gw-col" style="height:100%"><div class="gw-row" style="justify-content:space-between;align-items:baseline;border-bottom:1.5px solid var(--gw-text);padding-bottom:' + U(1.4) + '"><b style="' + FS(7.4) + 'letter-spacing:.02em">' + esc(c.o.title) + '</b>' + habitSummary(c) + '</div>' +
      '<div class="gw-col" style="flex:1;justify-content:space-around;min-height:0">' + (list.length ? list.map(x => '<div class="gw-row" style="align-items:center;gap:' + U(2.4) + ';' + FS(5.6) + '"><span class="gw-ell" style="' + (x.done ? 'text-decoration:line-through;opacity:.55;' : '') + '">' + esc(x.title) + '</span><i style="flex:1;border-bottom:1.5px dotted var(--gw-muted);transform:translateY(' + U(1) + ')"></i>' + (c.o.streak ? '<b style="' + FS(7) + 'color:var(--gw-accent);font-variant-numeric:tabular-nums">' + x.streak + '</b>' : '') + btn('habit-toggle', x.id, h.check(x.done, { size: 5, style: 'border-radius:' + U(1) }), 'display:flex', x.title) + '</div>').join('') : habitEmpty()) + '</div></div>';
  };
  R.designs['habit.week'] = c => {
    const d = c.data, max = rows(c, 2, 3, 6), list = d.habits.slice(0, max), initials = (d.weekDays || [1, 2, 3, 4, 5, 6, 0]).map(w => 'SMTWTFS'[w]);
    const cell = (v, today) => '<i style="width:' + U(4.6) + ';height:' + U(4.6) + ';border-radius:' + U(1.2) + ';background:' + (v === 1 ? 'var(--gw-accent)' : v === 0 ? 'var(--gw-faint)' : 'transparent') + ';' + (v === -1 ? 'border:1px dashed var(--gw-faint);' : '') + (today ? 'box-shadow:0 0 0 1.5px var(--gw-text);' : '') + '"></i>';
    return '<div class="gw-col" style="height:100%;gap:' + U(1.8) + '"><div class="gw-row" style="justify-content:space-between;align-items:baseline"><b style="' + FS(6.2) + 'letter-spacing:.04em;text-transform:uppercase">' + esc(c.o.title) + '</b>' + habitSummary(c) + '</div>' +
      '<div class="gw-row" style="justify-content:flex-end;gap:' + U(1.8) + ';padding-right:' + U(9) + ';' + FS(3.4) + 'color:var(--gw-muted)">' + initials.map(i => '<span style="width:' + U(4.6) + ';text-align:center">' + i + '</span>').join('') + '</div>' +
      '<div class="gw-col" style="flex:1;justify-content:space-around;min-height:0">' + (list.length ? list.map(x => '<div class="gw-row" style="align-items:center;gap:' + U(1.8) + '"><span class="gw-ell" style="flex:1;' + FS(5.2) + '">' + esc(x.title) + '</span>' + x.week.map((v, i) => cell(v, i === 6)).join('') + btn('habit-toggle', x.id, h.check(x.done, { size: 5.4, style: 'border-radius:' + U(1.4) }), 'display:flex;margin-left:' + U(1.6), x.title)).join('</div>') + '</div>' : habitEmpty()) + '</div></div>';
  };
  R.designs['habit.focus'] = c => {
    const d = c.data, x = d.habits.find(y => !y.done) || d.habits[0]; if (!x) return habitEmpty();
    const dia = c.size === 'small' ? 50 : c.size === 'medium' ? 62 : 58;
    const ringEl = btn('habit-toggle', x.id, '<div style="position:relative;width:' + U(dia) + ';height:' + U(dia) + '">' + h.ring(hRingPct(x), { sw: 11, color: x.color || 'var(--gw-accent)' }) + '<div class="gw-center" style="position:absolute;inset:0;flex-direction:column">' + (x.done ? '<svg viewBox="0 0 12 12" style="width:42%"><path d="M2.5 6.4l2.3 2.3 4.7-5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>' : '<b style="' + FS(dia * 0.3) + 'line-height:1">' + (x.numeric ? x.value : x.streak) + '</b><span style="' + FS(3) + 'color:var(--gw-muted)">' + (x.numeric ? '/ ' + x.target : 'streak') + '</span>') + '</div></div>', 'display:block', x.title);
    const text = '<div class="gw-col" style="min-width:0;gap:' + U(1) + ';align-items:' + (c.size === 'medium' ? 'flex-start' : 'center') + '"><b class="gw-ell" style="' + FS(c.size === 'small' ? 5.8 : 8) + 'max-width:100%">' + esc(x.title) + '</b>' + (c.o.streak ? '<span style="' + FS(4.4) + 'color:var(--gw-muted)">' + x.streak + ' day streak</span>' : '') + (c.o.summary ? '<span style="' + FS(4) + 'color:var(--gw-muted)">' + d.done + ' of ' + d.total + ' done today</span>' : '') + '</div>';
    return '<div class="gw-' + (c.size === 'medium' ? 'row' : 'col') + ' gw-center" style="height:100%;gap:' + U(c.size === 'medium' ? 7 : 2) + '">' + ringEl + text + '</div>';
  };

  /* ------------------------------------------------------------ goals */
  const goalEmpty = d => h.empty('No goals yet', 'Create one in Goals');
  const goalDate = g => g.target ? time.formatDate(time.parseLocal(String(g.target).slice(0, 10)) || new Date(), 'd MMM') : '';
  const gColor = (g) => g.color || 'var(--gw-prog)';

  R.designs['goal.bars'] = c => {
    const d = c.data, max = rows(c, 2, 3, 5), list = d.goals.slice(0, max);
    return '<div class="gw-col" style="height:100%;gap:var(--gw-gap)"><b style="' + FS(6.4) + 'letter-spacing:.08em;text-transform:uppercase;color:var(--gw-muted)">' + esc(c.o.title) + '</b><div class="gw-col" style="flex:1;justify-content:space-around;min-height:0;gap:' + U(1.6) + '">' + (list.length ? list.map(g => '<div class="gw-col" style="gap:' + U(1) + '"><div class="gw-row" style="justify-content:space-between;align-items:baseline;gap:' + U(2) + ';' + FS(5.4) + '"><span class="gw-ell">' + esc(g.title) + '</span>' + (c.o.percent ? '<b style="font-variant-numeric:tabular-nums">' + g.progress + '%</b>' : '') + '</div>' + h.bar(g.progress, { h: U(2), color: g.color || 'var(--gw-prog)' }) +
      (c.size !== 'small' && (c.o.milestones || c.o.deadline) ? '<div class="gw-row" style="justify-content:space-between;' + FS(3.6) + 'color:var(--gw-muted)"><span>' + (c.o.milestones && g.milestones.total ? g.milestones.done + '/' + g.milestones.total + ' milestones' : '') + '</span><span>' + (c.o.deadline ? goalDate(g) : '') + '</span></div>' : '') + '</div>').join('') : goalEmpty()) + '</div></div>';
  };
  R.designs['goal.spotlight'] = c => {
    const g = c.data.goals[0]; if (!g) return goalEmpty();
    const dia = c.size === 'small' ? 50 : c.size === 'medium' ? 70 : 60, wide = c.size === 'medium';
    const ringEl = '<div style="position:relative;flex:none;width:' + U(dia) + ';height:' + U(dia) + '">' + h.ring(g.progress, { sw: 8, color: g.color || 'var(--gw-accent)' }) + '<div class="gw-center" style="position:absolute;inset:0;' + FS(dia * 0.27) + 'font-weight:700;flex-direction:column"><span>' + g.progress + '<small style="font-size:.5em">%</small></span></div></div>';
    const text = '<div class="gw-col" style="min-width:0;gap:' + U(1.2) + ';align-items:' + (wide ? 'flex-start' : 'center') + ';text-align:' + (wide ? 'left' : 'center') + '"><b style="' + FS(c.size === 'small' ? 5.4 : 8) + 'line-height:1.15;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">' + esc(g.title) + '</b>' +
      (c.o.milestones && g.milestones.next && c.size !== 'small' ? '<span style="' + FS(4.4) + 'color:var(--gw-accent);font-style:italic">Next: ' + esc(g.milestones.next) + '</span>' : '') + (c.o.milestones && g.milestones.total && c.size !== 'small' ? '<span style="' + FS(4) + 'color:var(--gw-muted)">' + g.milestones.done + ' of ' + g.milestones.total + ' milestones</span>' : '') + (c.o.deadline && goalDate(g) && c.size === 'large' ? '<span style="' + FS(4) + 'color:var(--gw-muted)">by ' + goalDate(g) + '</span>' : '') + '</div>';
    return '<div class="gw-' + (wide ? 'row' : 'col') + ' gw-center" style="height:100%;gap:' + U(wide ? 7 : 2) + '">' + ringEl + text + '</div>';
  };
  R.designs['goal.roadmap'] = c => {
    const g = c.data.goals[0]; if (!g) return goalEmpty();
    const steps = g.milestones.steps.length ? g.milestones.steps : [{ title: 'Start', done: g.progress > 0 }, { title: 'Halfway', done: g.progress >= 50 }, { title: 'Done', done: g.progress >= 100 }];
    const n = Math.min(steps.length, c.size === 'large' ? 7 : 5), sel = steps.slice(0, n), firstOpen = sel.findIndex(s => !s.done);
    const node = (s, i) => '<div class="gw-col" style="align-items:center;gap:' + U(1.4) + ';flex:1;min-width:0;position:relative;z-index:1"><i style="width:' + U(5.6) + ';height:' + U(5.6) + ';border-radius:50%;background:' + (s.done ? 'var(--gw-accent)' : 'var(--gw-bg-solid)') + ';border:2px solid ' + (s.done || i === firstOpen ? 'var(--gw-accent)' : 'var(--gw-faint)') + ';' + (i === firstOpen ? 'box-shadow:0 0 0 ' + U(1.2) + ' var(--gw-faint);' : '') + '"></i>' + (c.size !== 'small' ? '<span class="gw-ell" style="' + FS(3.4) + 'max-width:100%;color:' + (s.done ? 'var(--gw-text)' : 'var(--gw-muted)') + '">' + esc(s.title) + '</span>' : '') + '</div>';
    return '<div class="gw-col" style="height:100%;justify-content:space-between"><div class="gw-row" style="justify-content:space-between;align-items:baseline;gap:' + U(2) + '"><b class="gw-ell" style="' + FS(7) + '">' + esc(g.title) + '</b>' + (c.o.percent ? '<b style="' + FS(9) + 'color:var(--gw-accent);font-variant-numeric:tabular-nums">' + g.progress + '%</b>' : '') + '</div>' +
      '<div style="position:relative"><i style="position:absolute;left:' + (50 / n) + '%;right:' + (50 / n) + '%;top:' + U(2.6) + ';height:2px;background:var(--gw-faint)"></i><i style="position:absolute;left:' + (50 / n) + '%;width:' + (n > 1 ? (Math.max(0, (firstOpen < 0 ? n - 1 : firstOpen - 1 + 0)) / n * 100) : 0) + '%;top:' + U(2.6) + ';height:2px;background:var(--gw-accent)"></i><div class="gw-row">' + sel.map(node).join('') + '</div></div>' +
      '<div class="gw-row" style="justify-content:space-between;' + FS(4) + 'color:var(--gw-muted)"><span>' + (c.o.milestones && g.milestones.total ? g.milestones.done + '/' + g.milestones.total + ' milestones' : '') + '</span><span>' + (c.o.deadline ? goalDate(g) : '') + '</span></div></div>';
  };
  R.designs['goal.trophy'] = c => {
    const gs = c.data.goals, g = gs[0]; if (!g) return goalEmpty();
    const ach = gs.flatMap(x => x.achievements.map(a => Object.assign({ goal: x.title }, a))).slice(0, c.size === 'large' ? 5 : 2);
    const star = '<svg viewBox="0 0 24 24" style="width:' + U(5.4) + ';height:' + U(5.4) + ';flex:none"><path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.1l-5.7 3.2 1.2-6.4-4.7-4.4 6.4-.8z" fill="var(--gw-accent)"/></svg>';
    const dia = c.size === 'large' ? 40 : 50;
    const left = '<div class="gw-col gw-center" style="flex:none;gap:' + U(1.4) + '"><div style="position:relative;width:' + U(dia) + ';height:' + U(dia) + '">' + h.ring(g.progress, { sw: 11, color: 'var(--gw-accent)', track: 'rgba(255,255,255,.4)' }) + '<div class="gw-center" style="position:absolute;inset:0;' + FS(dia * 0.28) + 'font-weight:800">' + g.progress + '%</div></div><span class="gw-ell" style="' + FS(4) + 'max-width:' + U(dia + 8) + ';text-align:center">' + esc(g.title) + '</span></div>';
    const right = '<div class="gw-col" style="flex:1;min-width:0;gap:' + U(2.2) + ';justify-content:center"><b style="' + FS(5.4) + 'letter-spacing:.1em;text-transform:uppercase;opacity:.75">Achievements</b>' + (c.o.achievements ? (ach.length ? ach.map(a => '<div class="gw-row" style="align-items:center;gap:' + U(2) + ';' + FS(5) + '">' + star + '<span class="gw-ell">' + esc(a.title) + '</span></div>').join('') : '<span style="' + FS(4.6) + 'opacity:.7">None yet — keep going</span>') : '<span style="' + FS(4.6) + 'opacity:.7">' + (g.milestones.total ? g.milestones.done + ' of ' + g.milestones.total + ' milestones' : '') + '</span>') + '</div>';
    return '<div class="gw-' + (c.size === 'large' ? 'col' : 'row') + '" style="height:100%;gap:' + U(5) + ';align-items:' + (c.size === 'large' ? 'stretch' : 'center') + '">' + left + right + '</div>';
  };

  /* ------------------------------------------------------------ syllabus */
  const sylEmpty = () => h.empty('No syllabus yet', 'Add subjects in Syllabus Tracker');
  const SUBJ_COL = { biology: '#4cc38a', physics: '#6aa5ff', chemistry: '#ff9f5a' };
  const subCol = (c, s, i) => c.o.useSubjectColors === false ? 'var(--gw-prog)' : (c.s.progress ? 'var(--gw-prog)' : ['var(--gw-accent)', 'var(--gw-text)', 'var(--gw-muted)'][i] ? subjectTint(c, s, i) : 'var(--gw-prog)');
  function subjectTint(c, s, i) { return c.s.progress ? c.s.progress : ['var(--gw-accent)', '#6aa5ff', '#ff9f5a'][i % 3]; }

  R.designs['syllabus.bars'] = c => {
    const d = c.data; if (!d.subjects.length) return sylEmpty();
    return '<div class="gw-col" style="height:100%;gap:var(--gw-gap)"><div class="gw-row" style="justify-content:space-between;align-items:baseline"><b style="' + FS(6.4) + 'letter-spacing:.08em;text-transform:uppercase;color:var(--gw-muted)">' + esc(c.o.title) + '</b>' + (c.o.percent ? '<b style="' + FS(6.4) + '">' + d.overall + '%</b>' : '') + '</div><div class="gw-col" style="flex:1;justify-content:space-around;min-height:0">' +
      d.subjects.map((s, i) => '<div class="gw-col" style="gap:' + U(.9) + '"><div class="gw-row" style="justify-content:space-between;align-items:baseline;' + FS(5.4) + '"><span>' + esc(s.name) + '</span><span style="color:var(--gw-muted);font-variant-numeric:tabular-nums">' + (c.o.counts && c.size !== 'small' ? s.done + '/' + s.total + ' · ' : '') + (c.o.percent ? '<b style="color:var(--gw-text)">' + s.pct + '%</b>' : '') + '</span></div>' + h.bar(s.pct, { h: U(c.size === 'small' ? 1.8 : 2.4), color: subjectTint(c, s, i) }) + '</div>').join('') + '</div></div>';
  };
  R.designs['syllabus.rings'] = c => {
    const d = c.data; if (!d.subjects.length) return sylEmpty();
    const dia = c.size === 'large' ? 58 : 76, radii = [44, 33, 22], sw = 7.5;
    const rg = '<svg viewBox="0 0 100 100" class="gw-svg" style="width:' + U(dia) + ';height:' + U(dia) + ';flex:none">' + d.subjects.slice(0, 3).map((s, i) => '<circle cx="50" cy="50" r="' + radii[i] + '" fill="none" stroke="var(--gw-faint)" stroke-width="' + sw + '"/><circle cx="50" cy="50" r="' + radii[i] + '" fill="none" stroke="' + subjectTint(c, s, i) + '" stroke-width="' + sw + '" stroke-linecap="round" pathLength="100" stroke-dasharray="' + s.pct + ' 100" transform="rotate(-90 50 50)"/>').join('') + '</svg>';
    const legend = '<div class="gw-col" style="flex:1;min-width:0;gap:' + U(2.6) + ';justify-content:center"><b style="' + FS(5.4) + 'letter-spacing:.14em;text-transform:uppercase;color:var(--gw-muted)">' + esc(c.o.title) + '</b>' + d.subjects.map((s, i) => '<div class="gw-row" style="align-items:center;gap:' + U(2.4) + ';' + FS(5.6) + '"><i style="width:' + U(3) + ';height:' + U(3) + ';border-radius:50%;background:' + subjectTint(c, s, i) + ';flex:none"></i><span style="flex:1">' + esc(s.name) + '</span>' + (c.o.percent ? '<b style="font-variant-numeric:tabular-nums">' + s.pct + '%</b>' : '') + '</div>').join('') + '</div>';
    return '<div class="gw-' + (c.size === 'large' ? 'col' : 'row') + ' gw-center" style="height:100%;gap:' + U(c.size === 'large' ? 3 : 8) + '">' + rg + legend + '</div>';
  };
  R.designs['syllabus.columns'] = c => {
    const d = c.data; if (!d.subjects.length) return sylEmpty();
    return '<div class="gw-col" style="height:100%;gap:' + U(2) + '"><b style="' + FS(5.4) + 'letter-spacing:.1em;text-transform:uppercase;opacity:.7">' + esc(c.o.title) + '</b><div class="gw-row" style="flex:1;min-height:0;gap:' + U(4) + ';align-items:stretch">' +
      d.subjects.map((s, i) => '<div class="gw-col gw-center" style="flex:1;min-width:0;gap:' + U(1.2) + '">' + (c.o.percent ? '<b style="' + FS(c.size === 'small' ? 5.4 : 7) + '">' + s.pct + '%</b>' : '') + '<div style="flex:1;width:' + U(c.size === 'small' ? 11 : 13) + ';border-radius:' + U(4) + ';background:var(--gw-faint);position:relative;overflow:hidden;min-height:' + U(12) + '"><i style="position:absolute;left:0;right:0;bottom:0;height:' + Math.max(3, s.pct) + '%;background:' + subjectTint(c, s, i) + ';border-radius:' + U(4) + '"></i></div><span style="' + FS(4) + '">' + esc(s.name.slice(0, c.size === 'small' ? 4 : 9)) + '</span>' + (c.o.counts && c.size === 'large' ? '<span style="' + FS(3.4) + 'opacity:.7">' + s.done + '/' + s.total + '</span>' : '') + '</div>').join('') + '</div></div>';
  };
  R.designs['syllabus.numbers'] = c => {
    const d = c.data; if (!d.subjects.length) return sylEmpty();
    const big = c.size === 'small' ? 15 : c.size === 'medium' ? 26 : 22;
    return '<div class="gw-col" style="height:100%;justify-content:space-between"><div class="gw-row" style="justify-content:space-between;' + FS(4.4) + 'letter-spacing:.16em;text-transform:uppercase;color:var(--gw-muted)"><span>' + esc(c.o.title) + '</span><span>' + d.overall + '% overall</span></div><div class="gw-row" style="justify-content:space-between;gap:' + U(2) + ';align-items:flex-end">' +
      d.subjects.map(s => '<div class="gw-col" style="gap:' + U(.8) + ';min-width:0"><b style="' + FS(big) + 'line-height:.85;letter-spacing:-.05em;font-variant-numeric:tabular-nums">' + s.pct + '<span style="' + FS(big * 0.35) + 'letter-spacing:0">%</span></b><span style="' + FS(4) + 'letter-spacing:.12em;text-transform:uppercase;color:var(--gw-muted)">' + esc(s.name.slice(0, c.size === 'small' ? 4 : 10)) + '</span>' + (c.o.counts && c.size !== 'small' ? '<span style="' + FS(3.4) + 'color:var(--gw-muted)">' + s.done + '/' + s.total + '</span>' : '') + '<i style="height:' + U(.9) + ';background:var(--gw-faint);display:block;width:100%"><b style="display:block;height:100%;width:' + s.pct + '%;background:var(--gw-prog)"></b></i></div>').join('') + '</div></div>';
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
