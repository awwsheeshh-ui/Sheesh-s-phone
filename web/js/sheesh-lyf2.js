// Sheesh's Lyf 2: the screens. Today, Tasks, Habits, Goals and Plans share one
// set of records, so a task can belong to a goal and a plan, a habit can serve a
// goal, and every goal reports progress from what is linked to it.
(() => {
  'use strict';
  const C = window.SheeshCore2, view = document.getElementById('sheeshLyf2View');
  if (!C || !view) return;
  const tg = window.Telegram?.WebApp;
  const {ymd, at, addDays, uid, COLORS} = C;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const safeColor = c => /^#[0-9a-f]{6}$/i.test(c || '') ? c : COLORS[0];
  const DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], WEEK = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

  const P = {
    today: 'M7 3v3M17 3v3M4 8h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM9 14l2 2 4-4',
    tasks: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8.5 12.5l2.5 2.5 4.5-5',
    habits: 'M17 2l3 3-3 3M20 5H9a5 5 0 0 0-5 5M7 22l-3-3 3-3M4 19h11a5 5 0 0 0 5-5',
    goals: 'M5 21V4M5 4h12l-2 4 2 4H5',
    plans: 'M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5',
    cal: 'M7 3v3M17 3v3M4 8h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z',
    plus: 'M12 5v14M5 12h14', search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4', more: 'M5 12h.01M12 12h.01M19 12h.01',
    back: 'M15 5l-7 7 7 7', edit: 'M4 20h4L19 9l-4-4L4 16v4zM13 7l4 4', tag: 'M3 12V4h8l10 10-8 8L3 12zM7.5 8h.01',
    link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1',
    chev: 'M9 5l7 7-7 7', close: 'M6 6l12 12M18 6L6 18', check: 'M5 12.5l4.5 4.5L19 7.5', clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
    left: 'M14 6l-6 6 6 6', right: 'M10 6l6 6-6 6', page: 'M7 3h7l5 5v13H7zM14 3v5h5', list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  };
  const ic = (n, cls = '') => `<svg viewBox="0 0 24 24" class="sx-ic ${cls}" aria-hidden="true"><path d="${P[n]}"/></svg>`;

  // ---- small helpers ------------------------------------------------------------
  const S = {open: false, tab: 'today', stack: [], seg: {tasks: 'upcoming', goals: 'active'}, tag: '', month: ymd().slice(0, 7), form: null, sheet: null, later: false};
  view.innerHTML = '<div class="sx-app"><header class="sx-top"></header><main class="sx-main"></main><button type="button" class="sx-fab" data-a="add"></button><nav class="sx-tabs" aria-label="Sheesh\'s Lyf 2 sections"></nav><div class="sx-wrap"></div><div class="sx-toast" role="status"></div></div>';
  const $ = s => view.querySelector(s);
  const top = $('.sx-top'), main = $('.sx-main'), tabs = $('.sx-tabs'), wrap = $('.sx-wrap'), toastEl = $('.sx-toast'), fab = $('.sx-fab');
  let toastTimer;
  const toast = text => { toastEl.textContent = text; toastEl.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => toastEl.classList.remove('on'), 2400); };
  const buzz = () => { try { tg?.HapticFeedback?.impactOccurred('light'); } catch (_) {} };
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  const niceDate = (d, o = {weekday: 'short', day: 'numeric', month: 'short'}) => at(d).toLocaleDateString('en-GB', o);
  const clock = t => { if (!t) return ''; const [h, m] = t.split(':').map(Number); return ((h + 11) % 12 + 1) + ':' + String(m).padStart(2, '0') + (h < 12 ? ' am' : ' pm'); };
  function when(date, today = ymd()) {
    if (!date) return '';
    if (date === today) return 'Today';
    if (date === addDays(today, 1)) return 'Tomorrow';
    if (date === addDays(today, -1)) return 'Yesterday';
    return niceDate(date, date.slice(0, 4) === today.slice(0, 4) ? {weekday: 'short', day: 'numeric', month: 'short'} : {day: 'numeric', month: 'short', year: 'numeric'});
  }
  const byDate = (a, b) => String(a.date || '9').localeCompare(String(b.date || '9')) || String(a.time || '99').localeCompare(String(b.time || '99')) || a.u - b.u;
  const tasks = () => C.list('task'), habits = () => C.list('h').sort((a, b) => a.u - b.u), goals = () => C.list('goal'), tagsAll = () => C.list('tag').sort((a, b) => a.name.localeCompare(b.name));
  const hasTag = r => !S.tag || (r.tags || []).includes(S.tag);
  const chips = (r, max = 2) => (r.tags || []).map(id => C.get(id)).filter(Boolean).slice(0, max).map(t => `<i class="sx-tag" style="--c:${safeColor(t.color)}">${esc(t.name)}</i>`).join('');
  const route = () => S.stack[S.stack.length - 1] || null;

  // ---- rows ---------------------------------------------------------------------
  function meta(r, today, showDate) {
    const goal = r.goal && C.get(r.goal), plan = (r.plan && C.get(r.plan)), parts = [];
    const overdue = r.date && r.date < today && !r.done;
    if (showDate && r.date) parts.push(`<i class="${overdue ? 'sx-late' : ''}">${ic('cal')}${when(r.date, today)}</i>`);
    if (r.time) parts.push(`<i>${ic('clock')}${clock(r.time)}</i>`);
    if (r.high && !r.done) parts.push('<i class="sx-late">High priority</i>');
    if (goal) parts.push(`<i>${ic('goals')}${esc(goal.title)}</i>`);
    if (plan) parts.push(`<i>${ic('plans')}${esc(plan.title)}</i>`);
    return parts.join('') + chips(r);
  }
  function row(r, today, showDate) {
    const isItem = r.k === 'pi', plan = isItem && C.get(r.plan), m = isItem ? `<i>${ic('plans')}${esc(plan?.title || '')}</i>` + (showDate && r.date ? `<i class="${r.date < today && !r.done ? 'sx-late' : ''}">${ic('cal')}${when(r.date, today)}</i>` : '') : meta(r, today, showDate);
    return `<li class="sx-row ${r.done ? 'done' : ''} ${r.high && !r.done ? 'high' : ''}"><button type="button" class="sx-check" data-a="toggle" data-v="${esc(r.id)}" aria-pressed="${!!r.done}" aria-label="${r.done ? 'Mark not done' : 'Mark done'}: ${esc(r.title)}">${ic('check')}</button><button type="button" class="sx-body" data-a="edit" data-v="${esc(r.id)}"><b>${esc(r.title)}</b>${m ? `<small>${m}</small>` : ''}</button></li>`;
  }
  function habitRow(h, today) {
    const value = C.logValue(h.id, today), goal = C.target(h), full = value >= goal, s = C.streak(h), r = C.rate(h);
    const action = goal === 1
      ? `<button type="button" class="sx-check habit ${full ? 'on' : ''}" style="--c:${safeColor(h.color)}" data-a="hstep" data-v="${esc(h.id)}" aria-pressed="${full}" aria-label="${full ? 'Undo' : 'Mark done'}: ${esc(h.title)}">${ic('check')}</button>`
      : `<button type="button" class="sx-count ${full ? 'on' : ''}" style="--c:${safeColor(h.color)}" data-a="hstep" data-v="${esc(h.id)}" aria-label="Add one: ${esc(h.title)}">${full ? ic('check') : value + '/' + goal}</button>`;
    return `<li class="sx-row habit"><div>${action}</div><button type="button" class="sx-body" data-a="open" data-v="${esc(h.id)}"><b>${esc(h.title)}</b><small><i>${s ? plural(s, 'day') + ' streak' : 'No streak yet'}</i>${r === null ? '' : `<i>${r}% this month</i>`}${chips(h, 1)}</small></button><span class="sx-week" aria-hidden="true">${C.week(h, today).map(d => `<u class="${d.done ? 'on' : d.some ? 'some' : d.due ? '' : 'off'}" style="--c:${safeColor(h.color)}"></u>`).join('')}</span></li>`;
  }
  const bar = pct => `<div class="sx-bar" role="img" aria-label="${pct}% complete"><span style="width:${pct}%"></span></div>`;
  function goalCard(g) {
    const p = C.progress(g), parts = [p.total ? `${p.done} of ${plural(p.total, 'item')} done` : 'Nothing linked yet', p.habits ? plural(p.habits, 'habit') : ''].filter(Boolean).join(', ');
    const due = g.done ? 'Reached' : g.due ? (() => { const n = Math.round((at(g.due) - at(ymd())) / 864e5); return n === 0 ? 'Due today' : n > 0 ? plural(n, 'day') + ' left' : plural(-n, 'day') + ' overdue'; })() : 'No date';
    return `<li><button type="button" class="sx-card goal ${g.done ? 'done' : ''}" data-a="open" data-v="${esc(g.id)}"><div class="sx-cardhead"><b>${esc(g.title)}</b><span class="sx-pct">${p.pct}%</span></div>${bar(p.pct)}<small>${esc(parts)}<i class="${!g.done && due.includes('overdue') ? 'sx-late' : ''}">${due}</i></small>${chips(g, 3) ? `<div class="sx-tags">${chips(g, 3)}</div>` : ''}</button></li>`;
  }
  function planCard(p) {
    const n = C.planCount(p.id), sub = n.pages;
    return `<li><button type="button" class="sx-card plan" style="--c:${safeColor(p.color)}" data-a="open" data-v="${esc(p.id)}"><div class="sx-cardhead"><b>${esc(p.title)}</b>${ic('chev', 'dim')}</div>${n.total ? bar(Math.round(n.done / n.total * 100)) : ''}<small>${[n.total ? `${n.done} of ${plural(n.total, 'item')} done` : 'No items yet', sub ? plural(sub, 'subpage') : ''].filter(Boolean).join(', ')}</small>${chips(p, 3) ? `<div class="sx-tags">${chips(p, 3)}</div>` : ''}</button></li>`;
  }
  const tagBar = (list) => { const used = tagsAll().filter(t => list.some(r => (r.tags || []).includes(t.id))); return used.length ? `<div class="sx-filter" role="group" aria-label="Filter by tag"><button type="button" data-a="tagfilter" data-v="" class="${S.tag ? '' : 'on'}">All</button>${used.map(t => `<button type="button" data-a="tagfilter" data-v="${esc(t.id)}" class="${S.tag === t.id ? 'on' : ''}" style="--c:${safeColor(t.color)}">${esc(t.name)}</button>`).join('')}</div>` : ''; };
  const empty = (title, text, action, label) => `<div class="sx-empty"><b>${title}</b><p>${text}</p>${action ? `<button type="button" class="sx-btn primary" data-a="${action}">${label}</button>` : ''}</div>`;
  const section = (title, body, link) => `<section class="sx-sec"><div class="sx-sechead"><h2>${title}</h2>${link || ''}</div>${body}</section>`;

  // ---- screens ------------------------------------------------------------------
  function todayScreen() {
    const today = ymd(), openTasks = tasks().filter(t => !t.done), items = C.list('pi').filter(i => !i.done && i.date);
    const due = [...openTasks.filter(t => t.date === today), ...items.filter(i => i.date === today)].sort(byDate);
    const late = [...openTasks.filter(t => t.date && t.date < today), ...items.filter(i => i.date < today)].sort(byDate);
    const doneToday = tasks().filter(t => t.done && t.date === today);
    const hs = habits().filter(h => C.scheduled(h, today)), hLeft = hs.filter(h => !C.done(h, today)).length;
    const gs = goals().filter(g => !g.done).sort((a, b) => C.progress(b).pct - C.progress(a).pct).slice(0, 3);
    const summary = !due.length && !hLeft ? (late.length ? `${plural(late.length, 'overdue task')}` : 'You are clear for today') : [due.length ? plural(due.length, 'task') : '', hLeft ? plural(hLeft, 'habit') : ''].filter(Boolean).join(' and ') + ' left';
    return `<section class="sx-hero"><p>${niceDate(today, {weekday: 'long', day: 'numeric', month: 'long'})}</p><h1>Today</h1><p class="sum">${summary}</p></section>
    ${late.length ? section('Overdue', `<ul class="sx-list">${late.map(r => row(r, today, true)).join('')}</ul>`, '<button type="button" class="sx-link" data-a="reschedule">Move to today</button>') : ''}
    ${section('Tasks', due.length || doneToday.length ? `<ul class="sx-list">${[...due.map(r => row(r, today)), ...doneToday.map(r => row(r, today))].join('')}</ul>` : empty('Nothing scheduled', 'Add the one thing that would make today a good day.', 'newtask', 'Add a task'), due.length || doneToday.length ? '<button type="button" class="sx-link" data-a="newtask">Add</button>' : '')}
    ${hs.length ? section('Habits', `<ul class="sx-list">${hs.map(h => habitRow(h, today)).join('')}</ul>`, '<button type="button" class="sx-link" data-a="tab" data-v="habits">All habits</button>') : ''}
    ${gs.length ? section('Goals in progress', `<ul class="sx-cards">${gs.map(goalCard).join('')}</ul>`, '<button type="button" class="sx-link" data-a="tab" data-v="goals">All goals</button>') : ''}
    ${!tasks().length && !habits().length && !goals().length && !C.list('p').length ? `<section class="sx-sec">${empty('Start with what you know', 'Add a task or habit, or bring everything over from Shyt Lyf.', 'import', 'Bring over from Shyt Lyf')}</section>` : ''}`;
  }
  function tasksScreen() {
    const today = ymd(), seg = S.seg.tasks, all = tasks().filter(hasTag);
    let body = '';
    if (seg === 'upcoming') {
      const open = all.filter(t => !t.done && t.date).sort(byDate), groups = new Map();
      for (const t of open) { const key = t.date < today ? 'Overdue' : when(t.date, today); (groups.get(key) || groups.set(key, []).get(key)).push(t); }
      body = groups.size ? [...groups].map(([name, list]) => section(name, `<ul class="sx-list">${list.map(t => row(t, today, name === 'Overdue')).join('')}</ul>`, name === 'Overdue' ? '<button type="button" class="sx-link" data-a="reschedule">Move to today</button>' : '')).join('') : empty('Nothing coming up', 'Tasks with a day show here. Add one above.');
    } else if (seg === 'anytime') {
      const open = all.filter(t => !t.done && !t.date).sort((a, b) => b.u - a.u);
      body = open.length ? section('No day set', `<ul class="sx-list">${open.map(t => row(t, today)).join('')}</ul>`) : empty('Nothing waiting', 'Tasks without a day show here, ready to schedule.');
    } else {
      const fin = all.filter(t => t.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0)).slice(0, 60);
      body = fin.length ? section('Completed', `<ul class="sx-list">${fin.map(t => row(t, today, true)).join('')}</ul>`, '<button type="button" class="sx-link" data-a="clearDone">Clear all</button>') : empty('Nothing finished yet', 'Completed tasks are kept here.');
    }
    return `<form class="sx-quick"><input name="quick" maxlength="200" autocomplete="off" placeholder="Add a task. Try #work or !high" aria-label="New task"><button class="sx-btn primary" aria-label="Add task">${ic('plus')}</button></form>
    <div class="sx-seg" role="tablist">${[['upcoming', 'Upcoming'], ['anytime', 'Anytime'], ['done', 'Done']].map(([k, l]) => `<button type="button" role="tab" aria-selected="${seg === k}" data-a="seg" data-v="tasks:${k}" class="${seg === k ? 'on' : ''}">${l}</button>`).join('')}</div>${tagBar(tasks())}${body}`;
  }
  function habitsScreen() {
    const today = ymd(), all = habits().filter(hasTag), due = all.filter(h => C.scheduled(h, today)), off = all.filter(h => !C.scheduled(h, today)), kept = due.filter(h => C.done(h, today)).length;
    if (!habits().length) return empty('Build a routine', 'Pick something small you want to do on repeat. Tick it off each day to see your streak.', 'newhabit', 'Add a habit');
    return `<section class="sx-summary"><div><b>${kept}<small> of ${due.length}</small></b><span>done today</span></div>${bar(due.length ? Math.round(kept / due.length * 100) : 0)}</section>${tagBar(habits())}
    ${due.length ? section('Today', `<ul class="sx-list">${due.map(h => habitRow(h, today)).join('')}</ul>`) : ''}
    ${off.length ? section('Not today', `<ul class="sx-list">${off.map(h => habitRow(h, today)).join('')}</ul>`) : ''}`;
  }
  function goalsScreen() {
    const seg = S.seg.goals, all = goals().filter(hasTag).filter(g => seg === 'done' ? g.done : !g.done).sort((a, b) => String(a.due || '9').localeCompare(String(b.due || '9')));
    if (!goals().length) return empty('Pick somewhere to get to', 'A goal gathers the tasks, habits and plans that move you towards it, and tracks the progress for you.', 'newgoal', 'Add a goal');
    return `<div class="sx-seg">${[['active', 'In progress'], ['done', 'Reached']].map(([k, l]) => `<button type="button" data-a="seg" data-v="goals:${k}" class="${seg === k ? 'on' : ''}">${l}</button>`).join('')}</div>${tagBar(goals())}${all.length ? `<ul class="sx-cards">${all.map(goalCard).join('')}</ul>` : empty(seg === 'done' ? 'No goals reached yet' : 'No goals in progress', seg === 'done' ? 'Goals you mark as reached are kept here.' : 'Add a goal to start.')}`;
  }
  function plansScreen() {
    const all = C.plansIn('').filter(hasTag);
    if (!C.list('p').length) return empty('Plan the bigger things', 'Make a page for a trip, a project or a bucket list. Pages can hold items and subpages.', 'newplan', 'Add a plan');
    return `${tagBar(C.list('p'))}${all.length ? `<ul class="sx-cards">${all.map(planCard).join('')}</ul>` : empty('No plans with this tag', 'Pick another tag or clear the filter.')}`;
  }

  // ---- detail screens -----------------------------------------------------------
  function linkedRow(label, icon, onAdd, body) { return section(label, body, onAdd); }
  function habitScreen(h) {
    const today = ymd(), value = C.logValue(h.id, today), goal = C.target(h), full = value >= goal, linked = h.goal && C.get(h.goal), r = C.rate(h);
    const days = !h.days?.length || h.days.length === 7 ? 'Every day' : h.days.join() === '1,2,3,4,5' ? 'Weekdays' : [...h.days].sort().map(d => DAY[d].slice(0, 3)).join(', ');
    return `<section class="sx-detail" style="--c:${safeColor(h.color)}"><h1>${esc(h.title)}</h1><p class="sx-sub">${days}${goal > 1 ? ', ' + goal + ' ' + esc(h.unit || 'times') + ' a day' : ''}</p>
      <div class="sx-tags">${chips(h, 6)}${linked ? `<button type="button" class="sx-tag link" data-a="open" data-v="${esc(linked.id)}">${ic('goals')}${esc(linked.title)}</button>` : ''}</div>
      ${goal > 1 ? `<div class="sx-stepper"><button type="button" data-a="hdown" data-v="${esc(h.id)}" aria-label="One less">−</button><b>${value}<small> / ${goal}</small></b><button type="button" data-a="hstep" data-v="${esc(h.id)}" aria-label="One more">+</button></div>` : `<button type="button" class="sx-btn ${full ? '' : 'primary'} wide" data-a="hstep" data-v="${esc(h.id)}">${full ? 'Done today. Undo' : 'Mark done today'}</button>`}</section>
    <section class="sx-stats"><div><b>${C.streak(h)}</b><span>Day streak</span></div><div><b>${C.bestStreak(h)}</b><span>Best streak</span></div><div><b>${r === null ? '–' : r + '%'}</b><span>Last 30 days</span></div></section>
    <section class="sx-sec">${calendar(S.month, (date, d) => { const f = C.done(h, date), some = C.logValue(h.id, date) > 0; return `<button type="button" data-a="backfill" data-v="${date}" class="sx-day ${f ? 'on' : some ? 'some' : ''} ${C.scheduled(h, date) ? '' : 'off'} ${date === today ? 'today' : ''}" ${date > today ? 'disabled' : ''} aria-pressed="${f}" aria-label="${niceDate(date)}">${d}</button>`; })}<p class="sx-hint">Tap a past day to mark or clear it.</p></section>
    <section class="sx-actions"><button type="button" class="sx-btn" data-a="edit" data-v="${esc(h.id)}">Edit habit</button><button type="button" class="sx-btn danger" data-a="delete" data-v="${esc(h.id)}">Delete</button></section>`;
  }
  function goalScreen(g) {
    const today = ymd(), p = C.progress(g), L = C.goalLinks(g), direct = L.tasks.filter(t => t.goal === g.id), fromPlans = L.tasks.filter(t => t.goal !== g.id);
    const parts = [p.tasks ? `${p.tasksDone} of ${plural(p.tasks, 'task')}` : '', p.items ? `${p.itemsDone} of ${plural(p.items, 'plan item')}` : '', p.habits ? plural(p.habits, 'habit') : ''].filter(Boolean).join(', ');
    return `<section class="sx-detail"><h1>${esc(g.title)}</h1><p class="sx-sub">${g.done ? 'Reached' : g.due ? 'By ' + niceDate(g.due, {day: 'numeric', month: 'long', year: 'numeric'}) : 'No date set'}</p>${g.why ? `<blockquote>${esc(g.why)}</blockquote>` : ''}<div class="sx-tags">${chips(g, 6)}</div>
      <div class="sx-big"><b>${p.pct}%</b><span>${esc(parts || 'Link tasks, habits or plans to track progress')}</span></div>${bar(p.pct)}</section>
    ${section('Tasks', `${[...direct, ...fromPlans].length ? `<ul class="sx-list">${[...direct.sort(byDate), ...fromPlans].map(t => row(t, today, true)).join('')}</ul>` : ''}<form class="sx-add" data-goal="${esc(g.id)}"><input name="t" maxlength="140" placeholder="Add a task for this goal" aria-label="New task for this goal"><button class="sx-btn" aria-label="Add">${ic('plus')}</button></form>`, `<button type="button" class="sx-link" data-a="linkpick" data-v="task">Link existing</button>`)}
    ${section('Habits', L.habits.length ? `<ul class="sx-list">${L.habits.map(h => habitRow(h, today)).join('')}</ul>` : '<p class="sx-none">No habits support this goal yet.</p>', '<button type="button" class="sx-link" data-a="linkpick" data-v="habit">Link habit</button>')}
    ${section('Plans', L.plans.length ? `<ul class="sx-cards">${L.plans.map(planCard).join('')}</ul>` : '<p class="sx-none">No plans linked.</p>', '<button type="button" class="sx-link" data-a="linkpick" data-v="plan">Link plan</button>')}
    <section class="sx-actions"><button type="button" class="sx-btn primary" data-a="reach" data-v="${esc(g.id)}">${g.done ? 'Reopen goal' : 'Mark as reached'}</button><button type="button" class="sx-btn" data-a="edit" data-v="${esc(g.id)}">Edit</button><button type="button" class="sx-btn danger" data-a="delete" data-v="${esc(g.id)}">Delete</button></section>`;
  }
  function planScreen(p) {
    const today = ymd(), subs = C.plansIn(p.id), items = C.itemsOf(p.id).sort((a, b) => (a.done - b.done) || a.u - b.u), ts = tasks().filter(t => t.plan === p.id).sort((a, b) => a.done - b.done || byDate(a, b)), n = C.planCount(p.id), goal = p.goal && C.get(p.goal);
    return `<section class="sx-detail" style="--c:${safeColor(p.color)}"><h1>${esc(p.title)}</h1>${p.note ? `<p class="sx-note">${esc(p.note)}</p>` : ''}<div class="sx-tags">${chips(p, 6)}${goal ? `<button type="button" class="sx-tag link" data-a="open" data-v="${esc(goal.id)}">${ic('goals')}${esc(goal.title)}</button>` : ''}</div>${n.total ? `<div class="sx-big sm"><b>${n.done}<small> of ${n.total}</small></b><span>items done${n.pages ? ', across ' + plural(n.pages, 'subpage') : ''}</span></div>${bar(Math.round(n.done / n.total * 100))}` : ''}</section>
    ${section('Subpages', subs.length ? `<ul class="sx-cards">${subs.map(planCard).join('')}</ul>` : '<p class="sx-none">Break this plan into pages, like Places or Things to try.</p>', '<button type="button" class="sx-link" data-a="newsub" data-v="' + esc(p.id) + '">Add subpage</button>')}
    ${section('Items', `${items.length ? `<ul class="sx-list">${items.map(i => `<li class="sx-row ${i.done ? 'done' : ''}"><button type="button" class="sx-check" data-a="toggle" data-v="${esc(i.id)}" aria-pressed="${!!i.done}" aria-label="${i.done ? 'Mark not done' : 'Mark done'}: ${esc(i.title)}">${ic('check')}</button><button type="button" class="sx-body" data-a="edit" data-v="${esc(i.id)}"><b>${esc(i.title)}</b>${i.date || i.done ? `<small>${i.done && i.doneAt > 1 ? `<i>Done ${when(ymd(new Date(i.doneAt)), today).toLowerCase()}</i>` : i.date ? `<i class="${i.date < today && !i.done ? 'sx-late' : ''}">${ic('cal')}${when(i.date, today)}</i>` : ''}</small>` : ''}</button></li>`).join('')}</ul>` : ''}<form class="sx-add" data-plan="${esc(p.id)}"><input name="t" maxlength="140" placeholder="Add an item" aria-label="New item"><button class="sx-btn" aria-label="Add">${ic('plus')}</button></form>`)}
    ${ts.length ? section('Tasks in this plan', `<ul class="sx-list">${ts.map(t => row(t, today, true)).join('')}</ul>`) : ''}
    <section class="sx-actions"><button type="button" class="sx-btn" data-a="edit" data-v="${esc(p.id)}">Edit plan</button><button type="button" class="sx-btn danger" data-a="delete" data-v="${esc(p.id)}">Delete</button></section>`;
  }
  function calendar(month, cell) {
    const [y, m] = month.split('-').map(Number), first = new Date(y, m - 1, 1), count = new Date(y, m, 0).getDate();
    let out = WEEK.map(d => `<span class="sx-dow">${d}</span>`).join('') + '<span></span>'.repeat(first.getDay());
    for (let d = 1; d <= count; d++) out += cell(month + '-' + String(d).padStart(2, '0'), d);
    return `<div class="sx-monthhead"><button type="button" data-a="month" data-v="-1" aria-label="Previous month">${ic('left')}</button><b>${first.toLocaleDateString('en-GB', {month: 'long', year: 'numeric'})}</b><button type="button" data-a="month" data-v="1" aria-label="Next month" ${month >= ymd().slice(0, 7) ? 'disabled' : ''}>${ic('right')}</button></div><div class="sx-cal">${out}</div>`;
  }

  // ---- forms --------------------------------------------------------------------
  // The draft lives in S.form. Chips change it and repaint, typed text is read back first.
  const LABEL = {task: 'task', h: 'habit', goal: 'goal', p: 'plan', pi: 'item', tag: 'tag'};
  function openForm(kind, record, extra = {}) {
    S.form = {kind, draft: {...record}, isNew: !!extra.isNew, extra};
    paintForm();
  }
  function readForm() {
    const f = wrap.querySelector('form.sx-form'); if (!f || !S.form) return;
    for (const el of f.elements) if (el.name && el.name !== 'newtag') S.form.draft[el.name] = el.type === 'checkbox' ? el.checked : el.value;
  }
  const tagPicker = d => `<fieldset><legend>Tags</legend><div class="sx-chips">${tagsAll().map(t => `<button type="button" data-set="tag" data-v="${esc(t.id)}" class="${(d.tags || []).includes(t.id) ? 'on' : ''}" style="--c:${safeColor(t.color)}">${esc(t.name)}</button>`).join('')}</div><div class="sx-inline"><input name="newtag" maxlength="24" placeholder="New tag" aria-label="New tag"><button type="button" class="sx-btn" data-set="addtag">Add tag</button></div></fieldset>`;
  const goalSelect = d => `<label class="sx-field">Goal<select name="goal"><option value="">None</option>${goals().filter(g => !g.done || g.id === d.goal).map(g => `<option value="${esc(g.id)}" ${d.goal === g.id ? 'selected' : ''}>${esc(g.title)}</option>`).join('')}</select></label>`;
  const planSelect = d => `<label class="sx-field">Plan<select name="plan"><option value="">None</option>${C.list('p').sort((a, b) => C.planPath(a.id).join('/').localeCompare(C.planPath(b.id).join('/'))).map(p => `<option value="${esc(p.id)}" ${d.plan === p.id ? 'selected' : ''}>${esc(C.planPath(p.id).join(' / '))}</option>`).join('')}</select></label>`;
  const swatches = d => `<fieldset><legend>Colour</legend><div class="sx-swatches">${COLORS.map(c => `<button type="button" data-set="color" data-v="${c}" class="${d.color === c ? 'on' : ''}" style="--c:${c}" aria-label="Colour ${c}"></button>`).join('')}</div></fieldset>`;
  const input = (label, name, value, extra = '') => `<label class="sx-field">${label}<input name="${name}" value="${esc(value)}" ${extra}></label>`;
  const area = (label, name, value, rows = 3) => `<label class="sx-field">${label}<textarea name="${name}" rows="${rows}" maxlength="2000">${esc(value)}</textarea></label>`;
  function formBody(kind, d, isNew) {
    if (kind === 'task') return `${input('Task', 'title', d.title, 'maxlength="140" required')}${area('Notes', 'note', d.note)}<div class="sx-two">${input('Day', 'date', d.date, 'type="date"')}${input('Time', 'time', d.time, 'type="time"')}</div><fieldset><legend>Priority</legend><div class="sx-chips"><button type="button" data-set="high" data-v="" class="${d.high ? '' : 'on'}">Normal</button><button type="button" data-set="high" data-v="1" class="${d.high ? 'on' : ''}">High</button></div></fieldset>${tagPicker(d)}${goalSelect(d)}${planSelect(d)}`;
    if (kind === 'h') return `${input('Habit', 'title', d.title, 'maxlength="80" required')}<fieldset><legend>Repeats on</legend><div class="sx-week2">${WEEK.map((w, i) => `<button type="button" data-set="day" data-v="${i}" class="${!d.days.length || d.days.includes(i) ? 'on' : ''}" aria-label="${DAY[i]}">${w}</button>`).join('')}</div></fieldset><div class="sx-two">${input('Times a day', 'target', d.target, 'type="number" inputmode="numeric" min="1" max="10000"')}${input('Counted in', 'unit', d.unit, 'maxlength="16" placeholder="glasses"')}</div>${swatches(d)}${tagPicker(d)}${goalSelect(d)}`;
    if (kind === 'goal') return `${input('Goal', 'title', d.title, 'maxlength="100" required')}${area('Why it matters', 'why', d.why)}${input('Reach it by', 'due', d.due, 'type="date"')}${tagPicker(d)}`;
    if (kind === 'p') return `${input('Plan name', 'title', d.title, 'maxlength="80" required')}${area('Description', 'note', d.note)}${swatches(d)}${tagPicker(d)}${d.parent ? '' : goalSelect(d)}`;
    if (kind === 'pi') return `${input('Item', 'title', d.title, 'maxlength="140" required')}${area('Notes', 'note', d.note)}${input('Day (optional)', 'date', d.date, 'type="date"')}`;
    return `${input('Tag name', 'name', d.name, 'maxlength="24" required')}${swatches(d)}`;
  }
  function paintForm() {
    const {kind, draft, isNew, extra} = S.form, title = (isNew ? 'New ' : 'Edit ') + LABEL[kind];
    const templates = kind === 'p' && isNew && !draft.parent ? `<fieldset><legend>Start from</legend><div class="sx-chips">${[['', 'Blank'], ['bucket', 'Bucket list'], ['trip', 'Trip'], ['project', 'Project']].map(([k, l]) => `<button type="button" data-set="template" data-v="${k}" class="${(extra.template || '') === k ? 'on' : ''}">${l}</button>`).join('')}</div></fieldset>` : '';
    const still = wrap.querySelector('.sx-sheet') ? ' still' : '', keep = wrap.querySelector('.sx-sheetbody')?.scrollTop || 0;
    wrap.innerHTML = `<div class="sx-scrim" data-a="closesheet"></div><section class="sx-sheet${still}" role="dialog" aria-label="${title}"><header><h2>${title}</h2><button type="button" class="sx-icon quiet" data-a="closesheet" aria-label="Close">${ic('close')}</button></header><form class="sx-form sx-sheetbody" novalidate>${templates}${formBody(kind, draft, isNew)}<button class="sx-btn primary wide">${isNew ? 'Add ' + LABEL[kind] : 'Save'}</button>${!isNew && kind !== 'tag' && !extra.hideDelete ? `<button type="button" class="sx-btn danger wide" data-a="delete" data-v="${esc(draft.id)}">Delete ${LABEL[kind]}</button>` : ''}${!isNew && kind === 'tag' ? `<button type="button" class="sx-btn danger wide" data-a="delete" data-v="${esc(draft.id)}">Delete tag</button>` : ''}</form></section>`;
    S.sheet = true; wrap.querySelector('.sx-sheetbody').scrollTop = keep;
  }
  const TEMPLATES = {bucket: ['Places to see', 'Things to try', 'Skills to learn'], trip: ['Packing', 'Places to visit', 'Bookings'], project: ['Ideas', 'To do', 'References']};
  function saveForm() {
    readForm();
    const {kind, draft, isNew, extra} = S.form, d = {...draft};
    const text = (d.title ?? d.name ?? '').toString().trim();
    if (!text) { wrap.querySelector('input[name="title"],input[name="name"]')?.focus(); toast('Add a name first'); return; }
    if (kind === 'tag') { d.name = text; }
    else d.title = text;
    if (kind === 'h') d.target = Math.min(10000, Math.max(1, Math.round(+d.target) || 1));
    if (kind === 'h' && d.days.length === 7) d.days = [];
    if (kind === 'task' || kind === 'pi') { d.minutes = undefined; delete d.minutes; }
    C.put(d);
    if (kind === 'p' && isNew && extra.template && TEMPLATES[extra.template]) TEMPLATES[extra.template].forEach((name, i) => C.put({id: 'p:' + uid() + i, k: 'p', title: name, note: '', color: d.color, parent: d.id, tags: [], goal: ''}));
    S.form = null; closeSheet(); toast(isNew ? 'Added' : 'Saved');
    if (kind === 'p' && isNew && !d.parent) S.stack = [{id: d.id}];
    if (kind === 'goal' && isNew) { S.tab = 'goals'; S.stack = [{id: d.id}]; }
    render();
  }
  const closeSheet = () => { wrap.innerHTML = ''; S.sheet = null; S.form = null; };
  const blank = {
    task: (x = {}) => ({id: 'task:' + uid(), k: 'task', title: '', note: '', date: '', time: '', high: false, tags: [], goal: '', plan: '', done: false, doneAt: 0, ...x}),
    h: (x = {}) => ({id: 'h:' + uid(), k: 'h', title: '', color: COLORS[habits().length % COLORS.length], days: [], target: 1, unit: '', start: ymd(), tags: [], goal: '', ...x}),
    goal: (x = {}) => ({id: 'goal:' + uid(), k: 'goal', title: '', why: '', due: '', tags: [], done: false, ...x}),
    p: (x = {}) => ({id: 'p:' + uid(), k: 'p', title: '', note: '', color: COLORS[C.list('p').length % COLORS.length], parent: '', tags: [], goal: '', ...x}),
    pi: (x = {}) => ({id: 'pi:' + uid(), k: 'pi', plan: '', title: '', note: '', date: '', done: false, doneAt: 0, ...x}),
    tag: (x = {}) => ({id: 'tag:' + uid(), k: 'tag', name: '', color: COLORS[tagsAll().length % COLORS.length], ...x}),
  };
  function addMenu() {
    wrap.innerHTML = `<div class="sx-scrim" data-a="closesheet"></div><section class="sx-sheet" role="dialog" aria-label="Add"><header><h2>Add</h2><button type="button" class="sx-icon quiet" data-a="closesheet" aria-label="Close">${ic('close')}</button></header><div class="sx-sheetbody sx-menu">${[['newtask', 'tasks', 'Task', 'Something to do, with an optional day'], ['newhabit', 'habits', 'Habit', 'Something to repeat on your chosen days'], ['newgoal', 'goals', 'Goal', 'An outcome that tasks, habits and plans work towards'], ['newplan', 'plans', 'Plan', 'A page for a trip, project or bucket list']].map(([a, i, t, s]) => `<button type="button" data-a="${a}"><span class="sx-mi ${i}">${ic(i)}</span><span><b>${t}</b><small>${s}</small></span></button>`).join('')}</div></section>`;
    S.sheet = true;
  }
  function linkPick(kind) {
    const g = C.get(route()?.id); if (!g) return;
    const pool = kind === 'task' ? tasks().filter(t => !t.done && t.goal !== g.id) : kind === 'habit' ? habits().filter(h => h.goal !== g.id) : C.list('p').filter(p => p.goal !== g.id && !p.parent);
    wrap.innerHTML = `<div class="sx-scrim" data-a="closesheet"></div><section class="sx-sheet" role="dialog" aria-label="Link"><header><h2>Link a ${kind}</h2><button type="button" class="sx-icon quiet" data-a="closesheet" aria-label="Close">${ic('close')}</button></header><div class="sx-sheetbody">${pool.length ? `<ul class="sx-list">${pool.map(r => `<li class="sx-row"><button type="button" class="sx-body" data-a="dolink" data-v="${esc(r.id)}"><b>${esc(r.title)}</b>${r.goal && C.get(r.goal) ? `<small><i>Now in ${esc(C.get(r.goal).title)}</i></small>` : ''}</button></li>`).join('')}</ul>` : `<p class="sx-none">Nothing left to link. Create one from the goal page instead.</p>`}</div></section>`;
    S.sheet = true;
  }
  function searchSheet() {
    wrap.innerHTML = `<div class="sx-scrim" data-a="closesheet"></div><section class="sx-sheet tall" role="dialog" aria-label="Search"><header><h2>Search</h2><button type="button" class="sx-icon quiet" data-a="closesheet" aria-label="Close">${ic('close')}</button></header><div class="sx-sheetbody"><input class="sx-find" data-find placeholder="Tasks, habits, goals, plans" aria-label="Search" autocomplete="off"><div data-results></div></div></section>`;
    S.sheet = true; wrap.querySelector('[data-find]').focus();
  }
  function findResults(q) {
    q = q.trim().toLowerCase(); const out = wrap.querySelector('[data-results]'); if (!out) return;
    if (!q) { out.innerHTML = ''; return; }
    const tagIds = tagsAll().filter(t => t.name.toLowerCase().includes(q)).map(t => t.id);
    const hit = r => String(r.title || r.name || '').toLowerCase().includes(q) || String(r.note || r.why || '').toLowerCase().includes(q) || (r.tags || []).some(t => tagIds.includes(t));
    const sets = [['Tasks', 'task', tasks()], ['Habits', 'habits', habits()], ['Goals', 'goals', goals()], ['Plans', 'plans', C.list('p')], ['Plan items', 'pi', C.list('pi')]];
    out.innerHTML = sets.map(([label, , list]) => { const r = list.filter(hit).slice(0, 12); return r.length ? `<h3 class="sx-h3">${label}</h3><ul class="sx-list">${r.map(x => `<li class="sx-row"><button type="button" class="sx-body" data-a="found" data-v="${esc(x.id)}"><b>${esc(x.title)}</b>${x.k === 'pi' ? `<small><i>${esc(C.get(x.plan)?.title || '')}</i></small>` : chips(x) ? `<small>${chips(x)}</small>` : ''}</button></li>`).join('')}</ul>` : ''; }).join('') || '<p class="sx-none">No matches.</p>';
  }
  const STATUS = {syncing: 'Syncing', synced: 'Saved to your account', local: 'Saved on this phone', toobig: 'Too large to sync, saved on this phone'};
  function moreSheet() {
    wrap.innerHTML = `<div class="sx-scrim" data-a="closesheet"></div><section class="sx-sheet" role="dialog" aria-label="More"><header><h2>More</h2><button type="button" class="sx-icon quiet" data-a="closesheet" aria-label="Close">${ic('close')}</button></header><div class="sx-sheetbody"><h3 class="sx-h3">Tags</h3>${tagsAll().length ? `<div class="sx-chips">${tagsAll().map(t => `<button type="button" data-a="edit" data-v="${esc(t.id)}" style="--c:${safeColor(t.color)}" class="tagbtn">${esc(t.name)}</button>`).join('')}</div>` : '<p class="sx-none">Tags you add to tasks, habits, goals and plans appear here.</p>'}<button type="button" class="sx-btn wide" data-a="newtag">New tag</button>
      <div class="sx-menu plain"><button type="button" data-a="import"><span><b>Bring over from Shyt Lyf</b><small>Copies habits, plans, goals and milestones. Shyt Lyf is not changed.</small></span></button><button type="button" data-a="export"><span><b>Download a backup</b><small>Everything in one file</small></span></button><button type="button" data-a="restore"><span><b>Restore a backup</b><small>Adds the file's contents back</small></span></button><button type="button" data-a="wipe" class="warn"><span><b>Erase everything</b><small>Clears Sheesh's Lyf 2 only</small></span></button></div><input type="file" accept="application/json,.json" data-file hidden><p class="sx-hint">${STATUS[C.status()]}</p></div></section>`;
    S.sheet = true;
  }

  // ---- shell --------------------------------------------------------------------
  const TABS = [['today', 'Today'], ['tasks', 'Tasks'], ['habits', 'Habits'], ['goals', 'Goals'], ['plans', 'Plans']];
  const ADD = {today: 'add', tasks: 'newtask', habits: 'newhabit', goals: 'newgoal', plans: 'newplan'};
  function render() {
    if (!S.open) return;
    let item = route() && C.get(route().id); if (route() && !item) { S.stack.pop(); item = route() && C.get(route().id); }
    const key = (item ? item.id : S.tab) + S.seg.tasks + S.seg.goals, keep = main.dataset.screen === key ? main.scrollTop : 0;
    const parent = item?.k === 'p' && item.parent && C.get(item.parent);
    top.innerHTML = item
      ? `<button type="button" class="sx-icon" data-a="up" aria-label="Back">${ic('back')}</button><div class="sx-crumb"><small>${item.k === 'h' ? 'Habit' : item.k === 'goal' ? 'Goal' : parent ? esc(parent.title) : 'Plan'}</small></div><button type="button" class="sx-icon" data-a="edit" data-v="${esc(item.id)}" aria-label="Edit">${ic('edit')}</button>`
      : `<button type="button" class="sx-icon" data-a="exit" aria-label="Back to launcher">${ic('back')}</button><h1 class="sx-title">${TABS.find(t => t[0] === S.tab)[1] === 'Today' ? 'Sheesh\'s Lyf 2' : TABS.find(t => t[0] === S.tab)[1]}</h1><button type="button" class="sx-icon" data-a="search" aria-label="Search">${ic('search')}</button><button type="button" class="sx-icon" data-a="more" aria-label="More">${ic('more')}</button>`;
    main.innerHTML = item ? ({h: habitScreen, goal: goalScreen, p: planScreen})[item.k](item) : ({today: todayScreen, tasks: tasksScreen, habits: habitsScreen, goals: goalsScreen, plans: plansScreen})[S.tab]();
    main.dataset.screen = key; main.scrollTop = keep;
    tabs.innerHTML = TABS.map(([k, l]) => `<button type="button" data-a="tab" data-v="${k}" class="${S.tab === k ? 'on' : ''}" ${S.tab === k ? 'aria-current="page"' : ''}>${ic(k)}<span>${l}</span></button>`).join('');
    const target = item ? (item.k === 'goal' ? 'newtask' : item.k === 'p' ? 'newsub' : '') : ADD[S.tab];
    fab.hidden = !target || target === 'newsub'; fab.dataset.a = target; fab.dataset.v = item?.id || ''; fab.setAttribute('aria-label', target === 'add' ? 'Add' : 'Add new'); fab.innerHTML = ic('plus');
  }

  // ---- actions ------------------------------------------------------------------
  function hstep(id, delta) {
    const h = C.get(id); if (!h) return; const today = ymd(), v = C.logValue(id, today), goal = C.target(h);
    if (goal === 1) C.setLog(id, today, v ? 0 : 1);
    else C.setLog(id, today, delta < 0 ? v - 1 : v >= goal && !route() ? 0 : v + 1);
    buzz(); render();
  }
  function parseQuick(raw) {
    let text = raw, high = false, date = S.seg.tasks === 'anytime' ? '' : ymd(); const tags = [];
    text = text.replace(/(^|\s)!(?=\s|$)/g, ' ').replace(/(^|\s)!high\b/i, () => { high = true; return ' '; });
    if (/(^|\s)!\S/.test(raw) && !high) { high = true; text = text.replace(/(^|\s)!\S+/g, ' '); }
    text = text.replace(/(^|\s)#([\p{L}\p{N}_-]{1,24})/gu, (_, sp, name) => { let t = tagsAll().find(x => x.name.toLowerCase() === name.toLowerCase()); if (!t) t = C.put(blank.tag({name})); tags.push(t.id); return sp; });
    const m = text.match(/\s+(today|tomorrow)\s*$/i); if (m) { date = m[1].toLowerCase() === 'today' ? ymd() : addDays(ymd(), 1); text = text.slice(0, m.index); }
    return {title: text.replace(/\s+/g, ' ').trim(), high, date, tags};
  }
  const actions = {
    exit: () => { if (typeof window.SheeshCloseApp === 'function') window.SheeshCloseApp(); else { close(); view.classList.add('hidden'); } },
    tab: v => { S.tab = v; S.stack = []; S.tag = ''; render(); },
    up: () => { S.stack.pop(); render(); },
    open: v => { S.stack.push({id: v}); S.month = ymd().slice(0, 7); render(); },
    add: addMenu, closesheet: closeSheet, search: searchSheet, more: moreSheet,
    newtask: () => { const g = route() && C.get(route().id); openForm('task', blank.task({date: S.tab === 'today' ? ymd() : '', goal: g?.k === 'goal' ? g.id : '', plan: g?.k === 'p' ? g.id : ''}), {isNew: true}); },
    newhabit: () => openForm('h', blank.h(), {isNew: true}), newgoal: () => openForm('goal', blank.goal(), {isNew: true}),
    newplan: () => openForm('p', blank.p(), {isNew: true}), newtag: () => openForm('tag', blank.tag(), {isNew: true}),
    newsub: v => openForm('p', blank.p({parent: v || route()?.id, color: C.get(v || route()?.id)?.color}), {isNew: true}),
    edit: v => { const r = C.get(v); if (!r) return; openForm(r.k, r); },
    found: v => { const r = C.get(v); closeSheet(); if (!r) return; if (r.k === 'task' || r.k === 'pi') openForm(r.k, r); else { S.tab = r.k === 'h' ? 'habits' : r.k === 'goal' ? 'goals' : 'plans'; S.stack = []; if (r.k === 'p') { const path = []; for (let p = r; p; p = C.get(p.parent)) path.unshift({id: p.id}); S.stack = path; } else S.stack = [{id: r.id}]; render(); } },
    toggle: v => { const r = C.get(v); if (r) { C.finish(r, !r.done); buzz(); render(); } },
    hstep: v => hstep(v, 1), hdown: v => hstep(v, -1),
    backfill: v => { const h = C.get(route()?.id); if (!h) return; if (v < h.start) C.put({...h, start: v}); C.setLog(h.id, v, C.done(h, v) ? 0 : C.target(h)); buzz(); render(); },
    month: v => { const [y, m] = S.month.split('-').map(Number); S.month = ymd(new Date(y, m - 1 + +v, 1)).slice(0, 7); render(); },
    seg: v => { const [k, val] = v.split(':'); S.seg[k] = val; render(); },
    tagfilter: v => { S.tag = v; render(); },
    reschedule: () => { const today = ymd(); for (const r of [...tasks(), ...C.list('pi')]) if (!r.done && r.date && r.date < today) C.put({...r, date: today}); toast('Moved to today'); render(); },
    clearDone: () => { if (confirm('Remove all completed tasks?')) { tasks().filter(t => t.done).forEach(t => C.drop(t.id)); render(); } },
    reach: v => { const g = C.get(v); C.put({...g, done: !g.done}); if (!g.done) toast('Goal reached'); render(); },
    delete: v => { const r = C.get(v); if (!r) return; const name = r.title || r.name; if (!confirm(`Delete "${name}"?${r.k === 'p' ? ' Its subpages and items go too.' : ''} This cannot be undone.`)) return; C.drop(v); closeSheet(); if (route()?.id === v) S.stack.pop(); render(); },
    linkpick: v => linkPick(v),
    dolink: v => { const g = route()?.id, r = C.get(v); if (r && g) { C.put({...r, goal: g}); closeSheet(); toast('Linked'); render(); } },
    import: () => { toast('Looking in Shyt Lyf'); C.importShytLyf(n => { closeSheet(); toast(n ? `Brought over ${plural(n, 'item')}` : 'Nothing new to bring over'); render(); }); },
    export: () => {
      const payload = JSON.stringify({app: 'sheesh-lyf-2', records: C.all()});
      const filename = 'sheesh-lyf-2-' + ymd() + '.json';
      if (window.SheeshPlatform?.exportDocument) { window.SheeshPlatform.exportDocument(filename, payload, 'application/json'); return; }
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([payload], {type: 'application/json'})); a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    },
    restore: () => wrap.querySelector('[data-file]')?.click(),
    wipe: () => { if (confirm("Erase everything in Sheesh's Lyf 2? Shyt Lyf is not touched.") && confirm('Last check: erase it all?')) { C.wipe(); closeSheet(); S.tab = 'today'; S.stack = []; render(); } },
  };
  const setters = {
    tag: (d, v) => { const s = new Set(d.tags || []); s.has(v) ? s.delete(v) : s.add(v); d.tags = [...s]; },
    addtag: d => { const el = wrap.querySelector('input[name="newtag"]'), name = el?.value.trim(); if (!name) return; let t = tagsAll().find(x => x.name.toLowerCase() === name.toLowerCase()); if (!t) t = C.put(blank.tag({name})); d.tags = [...new Set([...(d.tags || []), t.id])]; },
    high: (d, v) => { d.high = !!v; }, color: (d, v) => { d.color = v; },
    day: (d, v) => { const set = new Set(d.days.length ? d.days : [0, 1, 2, 3, 4, 5, 6]), n = +v; if (set.has(n)) { if (set.size > 1) set.delete(n); } else set.add(n); d.days = [...set].sort(); },
  };
  view.addEventListener('click', e => {
    const set = e.target.closest('[data-set]');
    if (set && S.form) { readForm(); if (set.dataset.set === 'template') S.form.extra.template = set.dataset.v; else setters[set.dataset.set]?.(S.form.draft, set.dataset.v); paintForm(); return; }
    const b = e.target.closest('[data-a]'); if (b && !b.disabled) actions[b.dataset.a]?.(b.dataset.v);
  });
  view.addEventListener('submit', e => {
    e.preventDefault();
    const f = e.target;
    if (f.matches('.sx-form')) { saveForm(); return; }
    if (f.matches('.sx-quick')) {
      const q = parseQuick(f.elements.quick.value); if (!q.title) return;
      C.put(blank.task({title: q.title, date: q.date, high: q.high, tags: q.tags})); f.elements.quick.value = ''; buzz(); toast(q.date ? 'Added for ' + when(q.date).toLowerCase() : 'Added to Anytime'); render(); main.querySelector('.sx-quick input')?.focus(); return;
    }
    if (f.matches('.sx-add')) {
      const title = f.elements.t.value.trim(); if (!title) return;
      if (f.dataset.plan) C.put(blank.pi({plan: f.dataset.plan, title})); else C.put(blank.task({title, goal: f.dataset.goal}));
      render(); main.querySelector('.sx-add input')?.focus();
    }
  });
  view.addEventListener('input', e => { if (e.target.dataset.find !== undefined) findResults(e.target.value); });
  view.addEventListener('change', e => {
    if (e.target.dataset.file === undefined) return;
    const file = e.target.files?.[0]; if (!file) return;
    file.text().then(text => { const data = JSON.parse(text); if (data?.app !== 'sheesh-lyf-2') throw new Error(); const n = C.restore(data.records); closeSheet(); toast(n ? 'Backup restored' : 'That backup is empty'); render(); }).catch(() => toast("That file is not a Sheesh's Lyf 2 backup"));
  });
  const typing = () => (main.contains(document.activeElement) || wrap.contains(document.activeElement)) && document.activeElement.matches('input,textarea,select');
  C.on(what => {
    if (!S.open) return;
    if (what === 'full') toast('Phone storage is full. Download a backup.');
    if (what === 'cloud' && !typing() && !S.sheet) render();
  });
  function open() { if (!S.open) { S.open = true; S.tab = 'today'; S.stack = []; S.tag = ''; } render(); C.refresh(); }
  function close() { if (!S.open) return; closeSheet(); S.open = false; C.sync(); }
  function back() {
    if (!S.open) return false;
    if (S.sheet) { closeSheet(); return true; }
    if (S.stack.length) { S.stack.pop(); render(); return true; }
    if (S.tab !== 'today') { actions.tab('today'); return true; }
    return false;
  }
  document.addEventListener('visibilitychange', () => { if (!S.open) return; if (document.visibilityState === 'hidden') C.sync(); else { render(); C.refresh(); } });
  window.addEventListener('online', () => { if (S.open) C.sync(); });
  window.SheeshLyf2 = {open, close, back};
})();
