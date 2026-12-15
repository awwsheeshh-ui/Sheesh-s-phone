/*
 * Sheesh's Lyf Pro — UI controller.
 *
 * Owns presentation only. Data lives with its owners and is reached through
 * their public APIs: ShytphoneGoals, ShytphoneHabits, ShytphoneTodos and
 * ShytphoneRecords (Syllabus Tracker). Business rules live in
 * SheeshLyfProCore. Preferences (sound, migration markers, seen achievements)
 * live in one account-scoped key, `sheesh-lyf-pro-v1`, which the existing
 * "life_trackers" backup module already captures (prefix `sheesh-lyf`).
 */
(() => {
  'use strict';
  const root = document.getElementById('lyfProView');
  const core = window.SheeshLyfProCore;
  if (!root || !core) return;

  const tg = window.Telegram?.WebApp;
  const userId = Number(tg?.initDataUnsafe?.user?.id) || 0;
  const scope = userId > 0 ? 'shytphone:user:' + userId + ':' : 'shytphone:guest:';
  const PREF_KEY = scope + 'sheesh-lyf-pro-v1';
  const G = () => window.ShytphoneGoals, H = () => window.ShytphoneHabits, T = () => window.ShytphoneTodos, R = () => window.ShytphoneRecords;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const today = () => core.ymd();
  const COLORS = ['#0f766e', '#c2410c', '#4338ca', '#a16207', '#be123c', '#0369a1', '#6d28d9', '#15803d'];
  const AREAS = ['Work & Career', 'Health', 'Personal development', 'Academic', 'Custom'];
  const DAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

  /* ------------------------------------------------------------ preferences */
  const loadPrefs = () => { try { return { schema: 1, sound: true, migrated: {}, seen: [], ...JSON.parse(localStorage.getItem(PREF_KEY) || '{}') }; } catch (_) { return { schema: 1, sound: true, migrated: {}, seen: [] }; } };
  let prefs = loadPrefs();
  const savePrefs = () => { try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch (_) {} };

  /* ------------------------------------------------------------------ sound */
  // Created lazily on a user gesture (autoplay policy); never on load. Quiet, short, optional.
  let audio = null;
  function tone(freqs, { step = 0.09, len = 0.16, gain = 0.035 } = {}) {
    if (!prefs.sound) return;
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === 'suspended') audio.resume();
      freqs.forEach((f, i) => {
        const t = audio.currentTime + i * step, o = audio.createOscillator(), g = audio.createGain();
        o.type = 'sine'; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
        o.connect(g).connect(audio.destination); o.start(t); o.stop(t + len + 0.02);
      });
    } catch (_) {}
  }
  const sfx = { task: () => tone([587, 784]), habit: () => tone([523, 659], { len: 0.2 }), milestone: () => tone([523, 659, 784], { step: 0.1, len: 0.22 }), confirm: () => tone([440], { len: 0.12 }), achievement: () => tone([523, 659, 784, 1047], { step: 0.11, len: 0.3, gain: 0.04 }) };

  /* ------------------------------------------------------------------ state */
  const state = { tab: 'todo', goalId: '', habitId: '', goalPane: 'overview', planId: '', todoView: 'today', period: 30, range: 30, insight: 'overview', open: false, stack: [], expanded: new Set(), toast: '', calOffset: 0 };
  let sheetEl = null;

  /* Every gesture that changes a habit day is reversible for a few seconds. */
  function undoToast(message, fn) {
    const el = document.createElement('div');
    el.className = 'lp-toast undo'; el.setAttribute('role', 'status');
    el.innerHTML = `<span>${esc(message)}</span><button type="button">Undo</button>`;
    el.querySelector('button').onclick = () => { el.remove(); try { fn(); } catch (_) {} };
    root.appendChild(el);
    setTimeout(() => el.classList.add('out'), 4200);
    setTimeout(() => el.remove(), 4700);
  }
  const STATE_LABEL = { complete: 'Completed', incomplete: 'Marked incomplete', unmarked: 'Cleared' };

  function toast(message, kind = '') {
    const el = document.createElement('div');
    el.className = 'lp-toast ' + kind; el.textContent = message; el.setAttribute('role', 'status');
    root.appendChild(el); setTimeout(() => el.classList.add('out'), 2200); setTimeout(() => el.remove(), 2600);
  }

  /* ------------------------------------------------------------------ icons */
  const ic = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const I = {
    today: ic('<rect x="3.5" y="4.5" width="17" height="16" rx="3"/><path d="M3.5 9.5h17M8 3v3M16 3v3"/>'),
    goals: ic('<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1" fill="currentColor"/>'),
    tasks: ic('<path d="M9 6h11M9 12h11M9 18h11"/><path d="m3.5 6 1.2 1.2L6.8 5M3.5 12l1.2 1.2L6.8 11M3.5 18l1.2 1.2L6.8 17"/>'),
    habits: ic('<path d="M4 15c2-6 6-9 16-9-1 9-5 13-11 13-2 0-4-1-5-4z"/><path d="M4 20c2-4 5-7 9-9"/>'),
    tracker: ic('<path d="M5 4.5h11a3 3 0 0 1 3 3V20H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h11M9 8.5h6"/>'),
    todo: ic('<path d="M9 6h11M9 12h11M9 18h11"/><path d="m3.5 6 1.2 1.2L6.8 5M3.5 12l1.2 1.2L6.8 11M3.5 18l1.2 1.2L6.8 17"/>'),
    calendar: ic('<rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 9.8h17M8 3v4M16 3v4"/><path d="M7.5 13.5h3M13.5 13.5h3M7.5 17h3M13.5 17h3"/>'),
    insights: ic('<path d="M4 19.2V4.5M4 19.2h16"/><path d="m7.5 14.5 3.4-4.2 3 2.8 4.1-5.6"/>'),
    plans: ic('<path d="M5 4h14v16l-7-4-7 4z"/><path d="M8 8h8M8 11h6"/>'),
    plus: ic('<path d="M12 5v14M5 12h14"/>'), back: ic('<path d="m15 5-7 7 7 7"/>'), check: ic('<path d="m5 12.5 4.5 4.5L19 7.5"/>'),
    sound: ic('<path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/>'),
    mute: ic('<path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z"/><path d="m16 9.5 5 5M21 9.5l-5 5"/>'),
    link: ic('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'),
    trash: ic('<path d="M5 7h14M9 7V4.5h6V7M7 7l1 13h8l1-13"/>'), edit: ic('<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"/>'),
    flame: ic('<path d="M12 3c1 4 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-4-1-6 1-9z"/>'), up: ic('<path d="m6 15 6-6 6 6"/>'), down: ic('<path d="m6 9 6 6 6-6"/>')
  };

  /* -------------------------------------------------------------- components */
  const ring = (pct, size = 64, stroke = 7, color = 'var(--lp-brand)', label = true) => {
    const p = Math.max(0, Math.min(100, Number(pct) || 0)), r = (size - stroke) / 2, c = 2 * Math.PI * r;
    return `<span class="lp-ring" style="width:${size}px;height:${size}px"><svg viewBox="0 0 ${size} ${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" class="lp-ring-bg" stroke-width="${stroke}" fill="none"/><circle cx="${size / 2}" cy="${size / 2}" r="${r}" class="lp-ring-fg" stroke="${color}" stroke-width="${stroke}" fill="none" stroke-linecap="round" style="--c:${c};--o:${c * (1 - p / 100)}" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - p / 100)}"/></svg>${label ? `<b>${p}<small>%</small></b>` : ''}</span>`;
  };
  const bar = (pct, color = 'var(--lp-brand)') => `<span class="lp-bar"><i style="width:${Math.max(0, Math.min(100, pct || 0))}%;background:${color}"></i></span>`;
  const empty = (title, text, action = '') => `<div class="lp-empty"><span class="lp-empty-art"><i></i><i></i><i></i></span><strong>${esc(title)}</strong><p>${esc(text)}</p>${action}</div>`;
  const dateLabel = s => core.isDate(s) ? new Date(s + 'T12:00:00').toLocaleDateString([], { month: 'short', day: 'numeric' }) : '';
  const dueLabel = s => { if (!core.isDate(s)) return 'No date'; const n = core.daysBetween(today(), s); return n < 0 ? 'Overdue · ' + dateLabel(s) : n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : dateLabel(s); };

  function lineChart(history, color) {
    const pts = (history || []).slice(-30);
    if (pts.length < 2) return `<div class="lp-chart-empty">Progress history appears here as you complete work.</div>`;
    const w = 300, h = 90, max = 100, xs = i => 6 + i * (w - 12) / (pts.length - 1), ys = v => h - 8 - (Math.max(0, Math.min(max, v)) / max) * (h - 16);
    const path = pts.map((p, i) => (i ? 'L' : 'M') + xs(i).toFixed(1) + ' ' + ys(p.value).toFixed(1)).join(' ');
    return `<svg class="lp-chart" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="Goal progress over time"><path d="${path} L${xs(pts.length - 1)} ${h - 8} L6 ${h - 8}Z" fill="${color}" opacity=".12"/><path class="lp-chart-line" d="${path}" fill="none" stroke="${color}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" pathLength="1"/></svg>`;
  }

  /* ------------------------------------------------------------------- data */
  const goals = () => G()?.all?.() || [];
  const habits = () => (H()?.list?.() || []).filter(h => !h.archived);
  const todos = () => T()?.list?.() || [];
  const goalById = id => goals().find(g => g.id === id);
  const habitsOfGoal = id => habits().filter(h => h.goalId === id);
  const stats = (h, period = 'all') => core.habitStats(h, today(), period);
  const tree = () => R()?.trackerTree?.() || [];
  function listLinkableTrackers() {
    let db = {};
    try { db = JSON.parse(localStorage.getItem(scope + 'progress-records-v1') || '{}') || {}; } catch (_) {}
    const custom = (Array.isArray(db.trackers) ? db.trackers : []).map(x => ({ kind: 'custom', id: x.id, name: x.name || 'Custom Progress Tracker', detail: (x.records || []).length + ' records' }));
    custom.unshift({ kind: 'marks', id: 'marks', name: 'Marks Tracker', detail: (Array.isArray(db.marksTests) ? db.marksTests.length : 0) + ' tests' });
    if (Array.isArray(db.revisionItems) && db.revisionItems.length) custom.push({ kind: 'revision', id: 'revision', name: 'Revision Backlog', detail: db.revisionItems.filter(x => x.status !== 'revised').length + ' topics to revise' });
    return custom;
  }
  const trackerLinks = goalId => R()?.goalLinks?.(goalId) || [];
  function goalBreakdown(g) {
    const tasks = (G()?.listTasks?.(g.id) || []).filter(task => !task.habitId);
    const milestones = Array.isArray(g.milestones) ? g.milestones : [];
    const subgoals = Array.isArray(g.subgoals) ? g.subgoals : [];
    const tracker = R()?.goalProgress?.(g.id) || { done: 0, total: 0 };
    return core.goalBreakdown({
      done: tasks.filter(task => task.done).length + milestones.filter(item => item.done).length + subgoals.filter(item => item.done).length + (Number(tracker.done) || 0),
      total: tasks.length + milestones.length + subgoals.length + (Number(tracker.total) || 0)
    }, habitsOfGoal(g.id).map(habit => stats(habit)));
  }
  const todoTrackerLink = todoId => {
    for (const g of tree()) for (const c of g.chapters) {
      if (c.todo?.id === todoId) return { kind: 'chapter', id: c.id, name: c.name, mode: c.todo.mode };
      for (const t of c.tasks) if (t.todo?.id === todoId) return { kind: 'task', id: t.id, name: t.name, mode: t.todo.mode };
    }
    return null;
  };

  function celebrate(goal) {
    prefs.seenGoals = prefs.seenGoals || [];
    const fresh = (goal.achievements || []).filter(a => !prefs.seen.includes(goal.id + ':' + a.id));
    if (!prefs.seenGoals.includes(goal.id)) {   // first time Pro sees this goal: history is not a fresh unlock
      prefs.seenGoals.push(goal.id); fresh.forEach(a => prefs.seen.push(goal.id + ':' + a.id)); savePrefs(); return;
    }
    if (!fresh.length) return;
    fresh.forEach(a => prefs.seen.push(goal.id + ':' + a.id)); prefs.seen = prefs.seen.slice(-400); savePrefs();
    sfx.achievement(); toast('Achievement unlocked · ' + fresh[fresh.length - 1].title, 'gold');
  }

  /* --------------------------------------------------------------- migration */
  function readLegacy(key) { try { const v = JSON.parse(localStorage.getItem(scope + key) || '[]'); return Array.isArray(v) ? v : []; } catch (_) { return []; } }
  function ensureSharedStores(done) {
    let pending=3,ok=true;const finish=value=>{ok=ok&&!!value;if(--pending===0)done(ok)};
    const start=(api,method)=>{if(typeof api?.[method]!=='function'){finish(false);return}try{api[method](finish)}catch(_){finish(false)}};
    start(H(),'ensureLoaded');start(G(),'whenReady');start(T(),'ensureLoaded');
  }
  function migrateLegacy(ready=false) {
    const sources = [['l1', 'sheesh-lyf-v1'], ['l2', 'sheesh-lyf2-v1']].filter(([id, key]) => !prefs.migrated[id] && localStorage.getItem(scope + key) !== null);
    if (!sources.length) return;
    if(!ready){ensureSharedStores(ok=>{if(ok)migrateLegacy(true)});return;}
    const plan = core.planMigration(sources.some(s => s[0] === 'l1') ? readLegacy('sheesh-lyf-v1') : [], sources.some(s => s[0] === 'l2') ? readLegacy('sheesh-lyf2-v1') : []);
    const have = { goals: goals().map(g => g.id), habits: (H().list() || []).map(h => h.id), todos: todos().map(t => t.id) };
    let n = 0;
    for (const g of core.newOnly(plan.goals, have.goals)) if (G().upsert(g)) n++;
    for (const t of plan.goalTasks) { if (!G().listTasks(t.goalId).some(x => x.id === t.id) && G().upsertTask(t.goalId, t)) n++; }
    for (const h of core.newOnly(plan.habits, have.habits)) if (H().upsert(h)) n++;
    for (const t of core.newOnly(plan.todos, have.todos)) if (T().create(t)) n++;
    for (const [id] of sources) prefs.migrated[id] = Date.now();   // old keys are left untouched: nothing is deleted
    savePrefs(); if (n) { toast('Imported ' + n + ' items from your previous Lyf apps', 'gold'); render(); }
  }

  /* ------------------------------------------------------------------ views */
  function head(title, sub, right = '') { return `<header class="lp-head"><div><span class="lp-eyebrow">${esc(sub)}</span><h1>${esc(title)}</h1></div><div class="lp-head-r">${right}</div></header>`; }
  const soundBtn = () => `<button class="lp-icon-btn" data-act="sound" aria-label="Sound ${prefs.sound ? 'on' : 'off'}" aria-pressed="${prefs.sound}">${prefs.sound ? I.sound : I.mute}</button>`;
  const closeBtn = () => `<button class="lp-icon-btn" data-act="exit" aria-label="Close Lyf Pro">${ic('<path d="M6 6l12 12M18 6 6 18"/>')}</button>`;

  /** A habit card carries its three-state answer for today and can be swiped either way. */
  function habitRow(h, compact) {
    const t = today(), sched = core.habitScheduled(h, t), state = core.habitState(h, t), s = stats(h);
    const boolean = !h.trackType || h.trackType === 'boolean';
    const mark = state === 'complete' ? I.check : state === 'incomplete' ? ic('<path d="M6 6l12 12M18 6 6 18"/>') : '';
    const status = state === 'complete' ? 'Completed today' : state === 'incomplete' ? 'Marked incomplete' : (sched ? 'Not marked yet' : 'Not scheduled today');
    return `<div class="lp-swipe ${compact ? 'sm' : ''} ${state}" data-habit="${esc(h.id)}" style="--accent:${esc(h.color || COLORS[0])}">
      <span class="lp-swipe-bg left" aria-hidden="true">${I.check}<em>Complete</em></span>
      <span class="lp-swipe-bg right" aria-hidden="true">${ic('<path d="M6 6l12 12M18 6 6 18"/>')}<em>Incomplete</em></span>
      <div class="lp-row lp-swipe-card lp-grab">
        <button class="lp-check ${state === 'complete' ? 'on' : ''} ${state === 'incomplete' ? 'no' : ''}" data-act="habit-today" data-id="${esc(h.id)}" aria-label="${status}: ${esc(h.title)}" ${sched || state !== 'unmarked' ? '' : 'disabled'}>${boolean ? mark : (mark || '<b>' + core.habitValue(h, t) + '</b>')}</button>
        <button class="lp-row-main" data-act="open-habit" data-id="${esc(h.id)}"><strong>${esc(h.icon || '')} ${esc(h.title)}</strong><small>${sched && !boolean ? core.habitValue(h, t) + ' / ' + h.target + ' ' + esc(h.unit || '') + ' · ' : ''}${status} · ${s.streak ? s.streak + ' streak' : 'No streak yet'}</small></button>
        ${compact ? '' : `<span class="lp-pill ${state}">${s.consistency == null ? '—' : s.consistency + '%'}</span>`}
      </div></div>`;
  }
  function todoRow(t, opts = {}) {
    const g = opts.goalTitle ? '' : '';
    return `<div class="lp-row ${t.completed ? 'is-done' : ''} ${opts.drag ? 'lp-drag-item' : ''}" ${opts.drag ? `data-todo="${esc(t.id)}"` : ''}>
      <button class="lp-check sq ${t.completed ? 'on' : ''}" data-act="todo-toggle" data-id="${esc(t.id)}" aria-label="${t.completed ? 'Reopen' : 'Complete'} ${esc(t.title)}">${I.check}</button>
      <button class="lp-row-main" data-act="todo-edit" data-id="${esc(t.id)}"><strong>${esc(t.title || 'Untitled')}</strong><small>${t.completed ? 'Done' : dueLabel(t.due)}${t.priority && t.priority !== 'none' ? ' · ' + esc(t.priority) : ''}${(t.subtasks || []).length ? ' · ' + t.subtasks.filter(s => s.done).length + '/' + t.subtasks.length : ''}</small></button>${g}
      ${opts.order ? `<span class="lp-order"><button data-act="todo-move" data-id="${esc(t.id)}" data-dir="-1" aria-label="Move up">${I.up}</button><button data-act="todo-move" data-id="${esc(t.id)}" data-dir="1" aria-label="Move down">${I.down}</button></span>` : ''}${opts.drag ? `<span class="lp-grip" aria-hidden="true"><i></i><i></i><i></i></span>` : ''}</div>`;
  }
  function goalCoverSrc(g) {
    const value = String(g?.banner || g?.image || '').trim();
    return /^data:image\/(?:png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(value) ? value : '';
  }
  function goalCoverPosition(g) {
    const value = String(g?.bannerPosition || '50% 50%');
    return /^(?:100|\d{1,2})% (?:100|\d{1,2})%$/.test(value) ? value : '50% 50%';
  }
  function goalThumb(g) {
    const src = goalCoverSrc(g);
    return src
      ? `<span class="lp-goal-thumb"><img src="${src}" alt="" style="object-position:${goalCoverPosition(g)}"></span>`
      : `<span class="lp-goal-thumb fallback" style="--accent:${esc(g.color || COLORS[0])}"><span>${esc(g.icon || '✦')}</span></span>`;
  }
  function goalCard(g) {
    const b = goalBreakdown(g), progress = Math.max(0, Math.min(100, Number(g.progress) || 0));
    return `<button class="lp-card lp-goal" data-act="open-goal" data-id="${esc(g.id)}" style="--accent:${esc(g.color || COLORS[0])}">${goalThumb(g)}<span class="lp-goal-body"><span class="lp-goal-t"><strong>${esc(g.title)}</strong><small>${esc(g.area || 'Goal')} · ${g.targetDate ? dueLabel(g.targetDate) : 'No deadline'}</small><span class="lp-chips">${b.tasks != null ? `<em>Tasks ${b.tasks}%</em>` : ''}${b.consistency != null ? `<em>Habits ${b.consistency}%</em>` : ''}${b.streak ? `<em>${I.flame} ${b.streak}</em>` : ''}</span></span><span class="lp-goal-progress"><span class="lp-goal-progress-label"><small>Progress</small><b>${progress}%</b></span><span class="lp-goal-track"><i style="width:${progress}%"></i></span></span></span></button>`;
  }

  function viewToday() {
    const t = today(), hs = habits().filter(h => core.habitScheduled(h, t)), doneH = hs.filter(h => core.habitDone(h, t)).length;
    const open = todos().filter(x => !x.completed && core.isDate(x.due) && x.due <= t), allToday = open.length + todos().filter(x => x.completed && x.due === t).length;
    const hour = new Date().getHours(), greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
    const habitPct = hs.length ? Math.round(doneH / hs.length * 100) : 0, taskPct = allToday ? Math.round((allToday - open.length) / allToday * 100) : 0;
    return head(greet, new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' }), soundBtn() + closeBtn()) + `
    <section class="lp-hero"><div class="lp-hero-stat">${ring(habitPct, 76, 8, '#fff', true)}<span><b>${doneH}/${hs.length}</b>habits today</span></div><div class="lp-hero-stat">${ring(taskPct, 76, 8, '#f6c177', true)}<span><b>${allToday - open.length}/${allToday}</b>tasks today</span></div></section>
    <section class="lp-sec"><div class="lp-sec-h"><h2>Habits today</h2><button data-act="tab" data-tab="habits">All</button></div>${hs.length ? hs.map(h => habitRow(h, true)).join('') : empty('Nothing scheduled', 'Create a habit and it will show up on the days it is due.', '<button class="lp-btn" data-act="new-habit">New habit</button>')}</section>
    <section class="lp-sec"><div class="lp-sec-h"><h2>Due today</h2><button data-act="tab" data-tab="tasks">All</button></div>${open.length ? open.slice(0, 6).map(x => todoRow(x)).join('') : empty('All clear', 'No tasks due today. Add one when something comes up.', '<button class="lp-btn" data-act="new-todo">New task</button>')}</section>
    `;
  }

  function viewGoals() {
    const gs = goals();
    return head('Goals', gs.length + ' in motion', soundBtn() + closeBtn()) +
      (gs.length ? gs.map(goalCard).join('') : empty('No goals yet', 'Start with something that matters. Link a whole syllabus subject, habits and tasks to it.', '<button class="lp-btn" data-act="new-goal">Create a goal</button>'));
  }

  function viewTasks() {
    const t = today(), all = todos(), v = state.todoView;
    const rank = { high: 0, medium: 1, low: 2, none: 3 };
    const sorter = (a, b) => (a.manualOrder ?? 1e9) - (b.manualOrder ?? 1e9) || (rank[a.priority] ?? 3) - (rank[b.priority] ?? 3) || String(a.due || '9').localeCompare(String(b.due || '9'));
    const lists = {
      today: all.filter(x => !x.completed && core.isDate(x.due) && x.due <= t).sort(sorter),
      upcoming: all.filter(x => !x.completed && !(core.isDate(x.due) && x.due <= t)).sort(sorter),
      completed: all.filter(x => x.completed).sort((a, b) => (b.completedAt || 0) - (a.completedAt || 0)).slice(0, 100)
    };
    const seg = ['today', 'upcoming', 'completed'].map(k => `<button class="${v === k ? 'on' : ''}" data-act="todo-view" data-v="${k}">${k[0].toUpperCase() + k.slice(1)}<i>${lists[k].length}</i></button>`).join('');
    return head('To-do', 'Your tasks', soundBtn() + closeBtn()) + `<div class="lp-seg">${seg}</div>` +
      (lists[v].length ? `<div class="lp-drag-list" data-view="${v}">${lists[v].map(x => todoRow(x, { order: v !== 'completed', drag: v !== 'completed' })).join('')}</div>` : empty(v === 'completed' ? 'Nothing completed yet' : 'Nothing here', v === 'today' ? 'You are caught up for today.' : 'Tasks will appear here.', v === 'completed' ? '' : '<button class="lp-btn" data-act="new-todo">Add a task</button>'));
  }

  function viewHabits() {
    const hs = habits(), t = today();
    const due = hs.filter(h => core.habitScheduled(h, t));
    const legend = `<div class="lp-legend"><span><i class="lp-dot complete"></i>Complete</span><span><i class="lp-dot incomplete"></i>Incomplete</span><span><i class="lp-dot unmarked"></i>Unmarked</span></div>`;
    return head('Habits', due.filter(h => core.habitDone(h, t)).length + ' of ' + due.length + ' done today', soundBtn() + closeBtn()) + legend +
      (hs.length ? hs.map(h => habitRow(h)).join('') : empty('Build a routine', 'Swipe right to complete a day, left to mark it incomplete. Habits are tracked against their real schedule, so consistency and streaks stay honest.', '<button class="lp-btn" data-act="new-habit">Create a habit</button>'));
  }

  function viewCalendar() {
    const off = Number(state.calOffset) || 0, base = new Date(), view = new Date(base.getFullYear(), base.getMonth() + off, 1);
    const monthName = view.toLocaleDateString([], { month: 'long', year: 'numeric' }), lead = view.getDay(), daysInMonth = new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate();
    const t = today(), all = todos(), hs = habits(), gs = goals(), cells = [];
    for (let i = 0; i < lead; i++) cells.push('<span class="lp-cal-cell void"></span>');
    for (let d = 1; d <= daysInMonth; d++) {
      const key = view.getFullYear() + '-' + String(view.getMonth() + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0');
      const due = all.filter(x => x.due === key), sched = hs.filter(h => core.habitScheduled(h, key)), deadlines = gs.filter(g => !g.done && g.targetDate === key).length;
      const dots = (due.length ? '<i class="dot task"></i>' : '') + (sched.length ? '<i class="dot habit"></i>' : '') + (deadlines ? '<i class="dot goal"></i>' : '');
      cells.push(`<button class="lp-cal-cell ${key === t ? 'today' : ''} ${due.length && due.every(x => x.completed) ? 'tick' : ''}" data-act="cal-day" data-date="${key}" aria-label="${key}: ${due.length} tasks, ${sched.length} habits, ${deadlines} goal deadlines"><b>${d}</b><span class="lp-cal-dots">${dots}</span></button>`);
    }
    const tail = cells.length % 7; if (tail) for (let i = 7 - tail; i > 0; i--) cells.push('<span class="lp-cal-cell void"></span>');
    const agenda = [];
    for (let i = 0; i < 7; i++) {
      const key = core.addDays(t, i), items = all.filter(x => !x.completed && x.due === key), due = gs.filter(g => !g.done && g.targetDate === key);
      if (!items.length && !due.length) continue;
      agenda.push(`<div class="lp-row sm"><span class="lp-kind">${dateLabel(key)}</span><span class="lp-row-main"><strong>${items.length ? items.length + ' To-Do' : ''}${items.length && due.length ? ' · ' : ''}${due.length ? due.length + ' goal deadline' + (due.length > 1 ? 's' : '') : ''}</strong><small>${[...items.map(x => x.title), ...due.map(x => x.title)].map(x => esc(x)).join(' · ')}</small></span></div>`);
    }
    return head('Calendar', monthName, soundBtn() + closeBtn()) +
      `<div class="lp-seg sm"><button data-act="cal-move" data-dir="-1" aria-label="Previous month">‹</button><button data-act="cal-move" data-dir="0">Today</button><button data-act="cal-move" data-dir="1" aria-label="Next month">›</button></div>
      <section class="lp-card"><div class="lp-cal-head">${DAYS.map(d => `<span>${d}</span>`).join('')}</div><div class="lp-cal">${cells.join('')}</div>
      <div class="lp-cal-legend"><span><i class="dot task"></i> To-Do</span><span><i class="dot habit"></i> Habits</span><span><i class="dot goal"></i> Goal deadlines</span></div></section>
      <section class="lp-sec"><div class="lp-sec-h"><h2>Next 7 days</h2><span><button data-act="tab" data-tab="todo">Open To-do</button></span></div>${agenda.join('') || '<p class="lp-muted pad">Nothing scheduled yet. Add a To-Do or a habit and it will show up here.</p>'}</section>`;
  }

  /* ---------------------------------------------------------------- insights
   * Five dedicated subpages instead of one endless column. Everything here is
   * derived from saved data (task completion timestamps, habit occurrence
   * records, goal progress history, Tracker chapters) — nothing is invented.
   */
  const INSIGHT_TABS = [['overview', 'Overview'], ['goals', 'Goals'], ['habits', 'Habits'], ['todo', 'To-do'], ['trackers', 'Trackers']];
  const RANGES = [[7, '7d'], [30, '30d'], [90, '90d'], ['all', 'All']];

  function rangeDays() { return state.range === 'all' ? 'all' : Number(state.range) || 30; }
  function rangeStart(days) { return days === 'all' ? '' : core.addDays(today(), -(Number(days) - 1)); }
  function dayKeys(days) {
    const n = days === 'all' ? 90 : Number(days);
    const out = []; for (let i = n - 1; i >= 0; i--) out.push(core.addDays(today(), -i));
    return out;
  }
  const tasksDoneOn = list => list.filter(t => t.completed && core.isDate(t.due || new Date(t.completedAt || 0).toISOString().slice(0, 10)));
  function tasksCompletedBetween(list, from, to) {
    return list.filter(t => t.completed && Number(t.completedAt) > 0 && (!from || t.completedAt >= new Date(from + 'T00:00:00').getTime()) && (!to || t.completedAt < new Date(to + 'T23:59:59').getTime()));
  }
  function previousWindow(days) {
    if (days === 'all') return null;
    const n = Number(days), end = core.addDays(today(), -n);
    return { from: core.addDays(end, -(n - 1)), to: end };
  }
  const pct = (a, b) => (b ? Math.round(a / b * 100) : 0);
  const deltaChip = (now, before) => {
    if (before == null) return '';
    const diff = now - before;
    return `<em class="lp-delta ${diff > 0 ? 'up' : diff < 0 ? 'down' : ''}">${diff > 0 ? '▲' : diff < 0 ? '▼' : '•'} ${Math.abs(diff)}</em>`;
  };

  /** Real bars: one per day, height from that day's saved completions. */
  function barChart(values, color = 'var(--lp-brand)', labels = []) {
    if (!values.length) return '<div class="lp-chart-empty">No activity recorded in this range yet.</div>';
    const max = Math.max(1, ...values);
    return `<div class="lp-bars" role="img" aria-label="Daily completions">${values.map((v, i) => `<i style="--h:${Math.max(4, Math.round(v / max * 100))}%;--d:${i * 12}ms;background:${color}" title="${labels[i] || ''}: ${v}"></i>`).join('')}</div>`;
  }

  function habitWindow(h, days) {
    const list = core.habitHistory(h, today(), days === 'all' ? 180 : Number(days));
    return list.filter(d => d.scheduled);
  }

  function insightRangeBar() {
    return `<div class="lp-range" role="group" aria-label="Time range">${RANGES.map(([v, l]) => `<button class="${String(state.range) === String(v) ? 'on' : ''}" aria-pressed="${String(state.range) === String(v)}" data-act="range" data-v="${v}">${l}</button>`).join('')}</div>`;
  }
  function insightTabs() {
    return `<div class="lp-subnav" role="tablist" aria-label="Insight categories">${INSIGHT_TABS.map(([k, l]) => `<button role="tab" aria-selected="${state.insight === k}" class="${state.insight === k ? 'on' : ''}" data-act="insight" data-k="${k}">${l}</button>`).join('')}</div>`;
  }

  function insightsOverview(days) {
    const all = todos(), hs = habits(), gs = goals(), groups = tree();
    const keys = dayKeys(days);
    const doneNow = tasksCompletedBetween(all, rangeStart(days), today()).length;
    const prev = previousWindow(days);
    const doneBefore = prev ? tasksCompletedBetween(all, prev.from, prev.to).length : null;
    const habitRows = hs.map(h => ({ h, s: core.habitStats(h, today(), days === 'all' ? 'all' : Number(days)) })).filter(x => x.s.completed || x.s.scheduled);
    const avgConsistency = habitRows.length ? Math.round(habitRows.reduce((n, x) => n + (x.s.consistency || 0), 0) / habitRows.length) : null;
    const completedDays = habitRows.reduce((n, x) => n + x.s.completed, 0);
    const chapters = groups.reduce((n, g) => n + g.total, 0), chaptersDone = groups.reduce((n, g) => n + g.done, 0);
    const goalAvg = gs.length ? Math.round(gs.reduce((n, g) => n + (Number(g.progress) || 0), 0) / gs.length) : 0;
    const series = keys.map(k => all.filter(t => t.completed && Number(t.completedAt) && new Date(t.completedAt).toISOString().slice(0, 10) === k).length);
    const habitSeries = keys.map(k => habitRows.filter(x => x.h.entries && x.h.entries.some(e => e.date === k && (e.status === 'complete' || (!e.status && e.done)))).length);
    const best = [...habitRows].sort((a, b) => b.s.streak - a.s.streak)[0];
    return `<section class="lp-hero wide"><div class="lp-hero-stat"><b>${doneNow}</b><span>To-dos done${deltaChip(doneNow, doneBefore)}</span></div><div class="lp-hero-stat"><b>${avgConsistency == null ? '—' : avgConsistency + '%'}</b><span>Habit consistency</span></div></section>
      <section class="lp-hero wide"><div class="lp-hero-stat"><b>${goalAvg}%</b><span>Average goal progress</span></div><div class="lp-hero-stat"><b>${pct(chaptersDone, chapters)}%</b><span>Tracker chapters ${chaptersDone}/${chapters}</span></div></section>
      <section class="lp-card"><div class="lp-card-h"><strong>Activity</strong><small>${days === 'all' ? 'last 90 days' : 'last ' + days + ' days'}</small></div>${barChain([{ v: series, c: 'var(--lp-brand)', l: 'To-dos' }, { v: habitSeries, c: '#f0a94c', l: 'Habit occurrences' }], keys)}</section>
      <section class="lp-card"><div class="lp-card-h"><strong>Best run right now</strong></div>${best ? `<button class="lp-row sm" data-act="open-habit" data-id="${esc(best.h.id)}"><span class="lp-row-main"><strong>${esc(best.h.title)}</strong><small>${best.s.streak} in a row · best ${best.s.bestStreak}</small></span><span class="lp-pill">${best.s.consistency == null ? '—' : best.s.consistency + '%'}</span></button>` : '<p class="lp-muted pad">Track a habit for a week and its run appears here.</p>'}</section>
      <section class="lp-card"><div class="lp-card-h"><strong>Today</strong></div><div class="lp-info"><div class="lp-info-row"><span>Habits completed</span><b>${hs.filter(h => core.habitDone(h, today())).length}/${hs.filter(h => core.habitScheduled(h, today())).length}</b></div><div class="lp-info-row"><span>To-dos open</span><b>${all.filter(t => !t.completed).length}</b></div><div class="lp-info-row"><span>Goals in motion</span><b>${gs.filter(g => !g.done).length}</b></div></div></section>
      <section class="lp-card"><div class="lp-card-h"><strong>Plans</strong><small>still one tap away</small></div><p class="lp-muted pad">Projects, trips and bucket lists live in Plans.</p><div class="lp-inline"><button data-act="tab" data-tab="plans">Open Plans</button></div></section>`;
  }

  function barChain(seriesList, keys) {
    const max = Math.max(1, ...seriesList.flatMap(s => s.v));
    return `<div class="lp-bars" role="img" aria-label="Activity chart">${keys.map((k, i) => `<i style="--h:${Math.max(3, Math.round((seriesList.reduce((n, s) => n + (s.v[i] || 0), 0)) / max * 100))}%;--d:${i * 10}ms" title="${k}"></i>`).join('')}</div>
      <div class="lp-legend">${seriesList.map(s => `<span><i class="lp-dot" style="background:${s.c}"></i>${s.l}</span>`).join('')}</div>`;
  }

  function insightsGoals(days) {
    const gs = goals();
    if (!gs.length) return empty('No goals yet', 'Create a goal and its progress trends appear here.', '<button class="lp-btn" data-act="new-goal">Create a goal</button>');
    const milestones = gs.reduce((n, g) => n + (g.milestones || []).length, 0), msDone = gs.reduce((n, g) => n + (g.milestones || []).filter(m => m.done).length, 0);
    const doneGoals = gs.filter(g => g.done).length;
    const from = rangeStart(days);
    const progressAt = (g, date) => {
      const hist = (g.progressHistory || []).filter(p => core.isDate(p.date) && p.date <= date);
      return hist.length ? Number(hist[hist.length - 1].value) || 0 : 0;
    };
    const rows = gs.slice().sort((a, b) => (Number(b.progress) || 0) - (Number(a.progress) || 0)).map(g => {
      const now = Number(g.progress) || 0, then = from ? progressAt(g, from) : 0;
      return `<button class="lp-row sm" data-act="open-goal" data-id="${esc(g.id)}"><span class="lp-row-main"><strong>${esc(g.title)}</strong><small>${esc(g.area || 'Goal')} · ${(g.milestones || []).filter(m => m.done).length}/${(g.milestones || []).length} milestones${from ? ' · ' + (now - then >= 0 ? '+' : '') + (now - then) + '% this range' : ''}</small>${bar(now, g.color || 'var(--lp-brand)')}</span><span class="lp-pill">${now}%</span></button>`;
    }).join('');
    const series = dayKeys(days).map(k => gs.reduce((n, g) => n + ((g.progressHistory || []).some(p => p.date === k) ? 1 : 0), 0));
    return `<section class="lp-hero wide"><div class="lp-hero-stat"><b>${gs.length ? Math.round(gs.reduce((n, g) => n + (Number(g.progress) || 0), 0) / gs.length) : 0}%</b><span>Average progress</span></div><div class="lp-hero-stat"><b>${msDone}/${milestones}</b><span>Milestones complete</span></div></section>
      <section class="lp-hero wide"><div class="lp-hero-stat"><b>${doneGoals}</b><span>Goals completed</span></div><div class="lp-hero-stat"><b>${gs.length - doneGoals}</b><span>Still in motion</span></div></section>
      <section class="lp-card"><div class="lp-card-h"><strong>Goal movement</strong><small>days with recorded progress</small></div>${barChart(series, 'var(--lp-brand)', dayKeys(days))}</section>
      <section class="lp-sec"><div class="lp-sec-h"><h2>Goals compared</h2><button data-act="tab" data-tab="goals">Open all</button></div>${rows}</section>`;
  }

  function insightsHabits(days) {
    const hs = habits();
    if (!hs.length) return empty('No habits yet', 'Create a habit and its consistency, streaks and heatmap appear here.', '<button class="lp-btn" data-act="new-habit">Create a habit</button>');
    const window = days === 'all' ? 'all' : Number(days);
    const rows = hs.map(h => ({ h, s: core.habitStats(h, today(), window), hist: habitWindow(h, days) }));
    const total = rows.reduce((a, r) => ({ c: a.c + r.s.completed, i: a.i + r.s.incomplete, u: a.u + r.s.unmarked, m: a.m + r.s.missed }), { c: 0, i: 0, u: 0, m: 0 });
    const avg = rows.filter(r => r.s.consistency != null);
    const consistency = avg.length ? Math.round(avg.reduce((n, r) => n + r.s.consistency, 0) / avg.length) : null;
    const bestStreak = rows.reduce((n, r) => Math.max(n, r.s.streak), 0);
    const cards = rows.sort((a, b) => (b.s.consistency || 0) - (a.s.consistency || 0)).map(({ h, s, hist }) => {
      const cells = hist.slice(-28).map(d => `<i class="lp-mini-cell ${d.status === 'complete' ? 'complete' : d.status === 'incomplete' ? 'incomplete' : (d.date === today() ? 'due' : 'unmarked')}"></i>`).join('');
      return `<button class="lp-row sm lp-habit-insight" data-act="open-habit" data-id="${esc(h.id)}"><span class="lp-row-main"><strong>${esc(h.icon || '')} ${esc(h.title)}</strong><small>${s.completed} done · ${s.incomplete} incomplete · ${s.unmarked} unmarked · best ${s.bestStreak}</small><div class="lp-mini-heat">${cells}</div></span><span class="lp-pill">${s.consistency == null ? '—' : s.consistency + '%'}</span></button>`;
    }).join('');
    return `<section class="lp-hero wide"><div class="lp-hero-stat"><b>${consistency == null ? '—' : consistency + '%'}</b><span>Average consistency</span></div><div class="lp-hero-stat"><b>${bestStreak}</b><span>Longest current run</span></div></section>
      <section class="lp-card"><div class="lp-card-h"><strong>Occurrences</strong><small>${total.c + total.i + total.u} scheduled in range</small></div>
        <div class="lp-states"><span class="complete"><b>${total.c}</b>Complete</span><span class="incomplete"><b>${total.i}</b>Incomplete</span><span class="unmarked"><b>${total.u}</b>Unmarked</span></div>
        <div class="lp-stack-bar"><i class="complete" style="--w:${pct(total.c, total.c + total.i + total.u)}%"></i><i class="incomplete" style="--w:${pct(total.i, total.c + total.i + total.u)}%"></i><i class="unmarked" style="--w:${pct(total.u, total.c + total.i + total.u)}%"></i></div>
        <p class="lp-muted pad">Incomplete and unmarked both count as unsuccessful for consistency; they stay apart in your history.</p></section>
      <section class="lp-sec"><div class="lp-sec-h"><h2>Each habit</h2><small>last 28 days</small></div>${cards}</section>`;
  }

  function insightsTodo(days) {
    const all = todos(), keys = dayKeys(days);
    const done = tasksCompletedBetween(all, rangeStart(days), today());
    const prev = previousWindow(days);
    const before = prev ? tasksCompletedBetween(all, prev.from, prev.to).length : null;
    const open = all.filter(t => !t.completed);
    const overdue = open.filter(t => core.isDate(t.due) && t.due < today());
    const series = keys.map(k => all.filter(t => t.completed && Number(t.completedAt) && new Date(t.completedAt).toISOString().slice(0, 10) === k).length);
    const bestDay = series.reduce((best, v, i) => (v > (series[best] || 0) ? i : best), 0);
    const daily = keys.length ? (done.length / keys.length).toFixed(1) : '0';
    const recent = done.slice().sort((a, b) => (b.completedAt || 0) - (a.completedAt || 0)).slice(0, 8)
      .map(t => `<div class="lp-row sm"><span class="lp-row-main"><strong>${esc(t.title || 'Untitled')}</strong><small>${new Date(t.completedAt).toLocaleDateString([], { month: 'short', day: 'numeric' })}</small></span><span class="lp-pill">Done</span></div>`).join('');
    return `<section class="lp-hero wide"><div class="lp-hero-stat"><b>${done.length}</b><span>Completed${deltaChip(done.length, before)}</span></div><div class="lp-hero-stat"><b>${open.length}</b><span>Still open</span></div></section>
      <section class="lp-hero wide"><div class="lp-hero-stat"><b>${daily}</b><span>Per day average</span></div><div class="lp-hero-stat"><b>${overdue.length}</b><span>Overdue</span></div></section>
      <section class="lp-card"><div class="lp-card-h"><strong>Completion trend</strong><small>${series[bestDay] ? 'best day · ' + series[bestDay] : 'no completions yet'}</small></div>${barChart(series, 'var(--lp-brand)', keys)}</section>
      <section class="lp-sec"><div class="lp-sec-h"><h2>Recently completed</h2><button data-act="tab" data-tab="todo">Open To-do</button></div>${recent || '<p class="lp-muted pad">Complete a task and it shows up here.</p>'}</section>`;
  }

  function insightsTrackers(days) {
    const groups = tree();
    if (!groups.length) return empty('Nothing in the Tracker yet', 'Add a syllabus or subject in the Syllabus Tracker and its chapter progress appears here.', '<button class="lp-btn" data-act="open-tracker">Open Tracker</button>');
    const chapters = groups.reduce((n, g) => n + g.total, 0), done = groups.reduce((n, g) => n + g.done, 0);
    const rows = groups.map(g => {
      const p = pct(g.done, g.total), remaining = g.total - g.done;
      const name = g.subject ? g.subject.name : g.syllabusName;
      return `<div class="lp-row sm"><span class="lp-row-main"><strong>${esc(name)}</strong><small>${g.done}/${g.total} chapters · ${remaining} remaining</small>${bar(p, (g.subject && g.subject.color) || 'var(--lp-brand)')}</span><span class="lp-pill">${p}%</span></div>`;
    }).join('');
    const perChapter = groups.map(g => g.chapters.slice(-7)).flat().map(c => (c.done ? 1 : 0));
    return `<section class="lp-hero wide"><div class="lp-hero-stat"><b>${done}/${chapters}</b><span>Chapters complete</span></div><div class="lp-hero-stat"><b>${chapters - done}</b><span>Remaining</span></div></section>
      <section class="lp-card"><div class="lp-card-h"><strong>Overall syllabus</strong><small>${pct(done, chapters)}%</small></div>${bar(pct(done, chapters))}<p class="lp-muted pad">Every subject counts all of its chapters, including ones added later.</p><div class="lp-inline"><button data-act="open-tracker">Open Tracker</button></div></section>
      <section class="lp-sec"><div class="lp-sec-h"><h2>Subject by subject</h2></div>${rows}</section>
      <section class="lp-card"><div class="lp-card-h"><strong>Chapter status</strong><small>most recent chapters</small></div><div class="lp-mini-heat wide">${perChapter.map(v => `<i class="lp-mini-cell ${v ? 'complete' : 'unmarked'}"></i>`).join('')}</div></section>`;
  }

  function viewInsights() {
    const days = rangeDays();
    const body = ({ overview: insightsOverview, goals: insightsGoals, habits: insightsHabits, todo: insightsTodo, trackers: insightsTrackers }[state.insight] || insightsOverview)(days);
    return head('Insights', 'Your patterns', soundBtn() + closeBtn()) + insightTabs() + insightRangeBar() +
      `<div class="lp-insight-body" data-range="${days}" data-insight="${state.insight}">${body}</div>`;
  }

  function metricSheet(g) {
    const m = g.metric && typeof g.metric === 'object' ? g.metric : {};
    sheet('Success metric', field('What you measure', `<input name="label" required maxlength="60" value="${esc(m.label || '')}" placeholder="e.g. Chapters completed">`) +
      `<div class="lp-two">${field('Current', `<input type="number" name="current" step="any" min="0" value="${m.current ?? ''}" placeholder="0">`)}${field('Target', `<input type="number" name="target" step="any" min="0" value="${m.target ?? ''}" placeholder="e.g. 20">`)}</div>` +
      field('Unit', `<input name="unit" maxlength="16" value="${esc(m.unit || '')}" placeholder="chapters">`) +
      `<p class="lp-note">This is the goal's own yardstick. Overall progress still comes from linked activities, so the two can never count the same work twice.</p>`, f => {
        const d = new FormData(f), label = String(d.get('label') || '').trim();
        if (!label) { toast('Give the metric a name', 'warn'); return false; }
        const next = { label, unit: String(d.get('unit') || '').trim(), current: Math.max(0, Number(d.get('current')) || 0), target: Math.max(0, Number(d.get('target')) || 0), updated: new Date().toISOString() };
        if (!G().upsert({ id: g.id, title: g.title, metric: next })) { toast('Could not save the metric', 'warn'); return false; }
        sfx.confirm(); toast('Success metric saved'); render();
      });
  }

  function viewPlans() {
    const C = window.SheeshCore2;
    if (!C) return head('Plans', 'Your bigger picture', soundBtn() + closeBtn()) + empty('Plans unavailable', 'The Plans data engine is not loaded in this session.');
    const p = state.planId ? C.get(state.planId) : null;
    if (state.planId && !p) state.planId = '';
    if (!state.planId) {
      const plans = C.plansIn('').sort((a, b) => (a.u || 0) - (b.u || 0));
      const cards = plans.map(x => { const n = C.planCount(x.id), pct = n.total ? Math.round(n.done / n.total * 100) : 0; return '<button class="lp-card lp-plan-card" data-act="plan-open" data-id="' + esc(x.id) + '"><div class="lp-card-h"><strong>' + esc(x.title) + '</strong><small>' + (n.total ? n.done + '/' + n.total + ' items' : 'No items yet') + '</small></div>' + (n.total ? bar(pct) : '') + '<p class="lp-muted">' + (n.pages ? n.pages + ' subpages' : 'Plan the bigger things') + '</p></button>'; }).join('');
      return head('Plans', 'Your bigger picture', soundBtn() + closeBtn()) + '<p class="lp-note">Create pages for projects, trips, ambitions and bucket lists. Each plan can hold items and nested subpages.</p>' + (cards || empty('Plan the bigger things', 'Make a page for a project, a trip or something you want to experience.', '<button class="lp-btn" data-act="plan-new">Add a plan</button>'));
    }
    const n = C.planCount(p.id), items = C.itemsOf(p.id).sort((a, b) => (Number(a.done) - Number(b.done)) || (a.u || 0) - (b.u || 0)), subs = C.plansIn(p.id), tasks = C.list('task').filter(x => x.plan === p.id), parent = p.parent ? C.get(p.parent) : null;
    const itemRows = items.map(x => '<div class="lp-row sm ' + (x.done ? 'is-done' : '') + '"><button class="lp-check sq ' + (x.done ? 'on' : '') + '" data-act="plan-item-toggle" data-id="' + esc(x.id) + '" aria-label="Toggle item">' + I.check + '</button><button class="lp-row-main" data-act="plan-item-edit" data-id="' + esc(x.id) + '"><strong>' + esc(x.title) + '</strong><small>' + (x.date ? dueLabel(x.date) : 'Plan item') + '</small></button></div>').join('');
    const subRows = subs.map(x => { const q = C.planCount(x.id); return '<button class="lp-row sm lp-plan-sub" data-act="plan-open" data-id="' + esc(x.id) + '"><span class="lp-row-main"><strong>' + esc(x.title) + '</strong><small>' + (q.total ? q.done + '/' + q.total + ' items' : 'Subpage') + '</small></span>' + I.down + '</button>'; }).join('');
    const taskRows = tasks.map(x => '<div class="lp-row sm ' + (x.done ? 'is-done' : '') + '"><button class="lp-check sq ' + (x.done ? 'on' : '') + '" data-act="plan-task-toggle" data-id="' + esc(x.id) + '">' + I.check + '</button><span class="lp-row-main"><strong>' + esc(x.title) + '</strong><small>To-do task</small></span></div>').join('');
    return '<header class="lp-head back"><button class="lp-icon-btn" data-act="plan-back" aria-label="Back">' + I.back + '</button><div><span class="lp-eyebrow">' + esc(parent ? parent.title : 'Plans') + '</span><h1>' + esc(p.title) + '</h1></div><div class="lp-head-r"><button class="lp-icon-btn" data-act="plan-edit" aria-label="Edit plan">' + I.edit + '</button><button class="lp-icon-btn" data-act="plan-delete" aria-label="Delete plan">' + I.trash + '</button></div></header>' +
      (p.note ? '<p class="lp-note">' + esc(p.note) + '</p>' : '') +
      '<section class="lp-card lp-summary"><div class="lp-big-progress"><div class="lp-big-progress-label"><strong>Plan progress</strong><b>' + (n.total ? Math.round(n.done / n.total * 100) : 0) + '%</b></div>' + bar(n.total ? Math.round(n.done / n.total * 100) : 0) + '</div><small class="lp-muted">' + n.done + ' of ' + n.total + ' items done' + (n.pages ? ' · across ' + n.pages + ' subpages' : '') + '</small></section>' +
      '<section class="lp-sec lp-card lp-section-card"><div class="lp-sec-h"><h2>Subpages</h2><button data-act="plan-new-sub">+ Add subpage</button></div>' + (subRows || '<p class="lp-muted pad">Break this plan into pages, like Places or Things to try.</p>') + '</section>' +
      '<section class="lp-sec lp-card lp-section-card"><div class="lp-sec-h"><h2>Items</h2><button data-act="plan-add-item">+ Add item</button></div>' + (itemRows || '<p class="lp-muted pad">Add the things you want to do, collect or experience.</p>') + '</section>' +
      (taskRows ? '<section class="lp-sec lp-card lp-section-card"><div class="lp-sec-h"><h2>Tasks in this plan</h2></div>' + taskRows + '</section>' : '');
  }

  function viewGoal(g) {
    const b = goalBreakdown(g), color = g.color || COLORS[0], hs = habitsOfGoal(g.id), links = trackerLinks(g.id), gt = G().listTasks(g.id);
    if (state.goalPane === 'tasks') {
      const rows = gt.map(t => `<div class="lp-row sm ${t.done ? 'is-done' : ''}"><button class="lp-check sq ${t.done ? 'on' : ''}" data-act="gtask-toggle" data-id="${esc(t.id)}" aria-label="Toggle task">${I.check}</button><button class="lp-row-main" data-act="${t.todoId ? 'todo-edit' : 'edit-gtask'}" data-id="${esc(t.todoId || t.id)}"><strong>${esc(t.title)}</strong><small>${t.todoId ? 'Linked To-do' : 'Goal task'}${t.date ? ' · ' + dueLabel(t.date) : ''}</small></button><button class="lp-mini" data-act="unlink-gtask" data-id="${esc(t.id)}" aria-label="Unlink task">${I.link}</button></div>`).join('');
      return `<header class="lp-head back lp-goal-actions"><button class="lp-icon-btn" data-act="back" aria-label="Back">${I.back}</button><div><span class="lp-eyebrow">Goal tasks</span><h1>${esc(g.title)}</h1></div><div class="lp-head-r"><button class="lp-icon-btn" data-act="edit-goal" aria-label="Edit goal">${I.edit}</button></div></header><section class="lp-card lp-goal-task-list"><div class="lp-card-h"><strong>Tasks for this goal</strong><small>${gt.filter(t => t.done).length}/${gt.length} complete</small></div>${rows || empty('No tasks yet', 'Add goal-specific tasks or link existing To-do items.', '<button class="lp-btn" data-act="goal-add-menu">Add to goal</button>')}</section>`;
    }
    const todoTasks = gt.filter(x => x.todoId), plain = gt.filter(x => !x.todoId);
    const subs = g.subgoals || [], tops = subs.filter(s => !s.parentId);
    const subNode = (s, depth) => {
      const kids = subs.filter(x => x.parentId === s.id), mine = gt.filter(x => x.subgoalId === s.id), open = state.expanded.has(s.id);
      const total = kids.length + mine.length, done = mine.filter(x => x.done).length;
      return `<div class="lp-sub" style="--d:${depth}"><div class="lp-sub-h"><button class="lp-fold ${open ? 'open' : ''}" data-act="fold" data-id="${esc(s.id)}" aria-expanded="${open}" aria-label="Toggle ${esc(s.title)}">${I.down}</button><strong>${esc(s.title)}</strong><small>${total ? done + '/' + mine.length + ' tasks' : (s.done ? 'Done' : 'Manual')}</small>
        <span class="lp-acts">${total ? '' : `<button data-act="sub-done" data-id="${esc(s.id)}" aria-label="Toggle done">${I.check}</button>`}<button data-act="edit-sub" data-id="${esc(s.id)}" aria-label="Rename">${I.edit}</button><button data-act="del-sub" data-id="${esc(s.id)}" aria-label="Delete">${I.trash}</button></span></div>
        <div class="lp-sub-b ${open ? 'open' : ''}"><div>${mine.map(x => gtRow(x)).join('')}${kids.map(k => subNode(k, depth + 1)).join('')}<div class="lp-inline"><button data-act="add-gtask" data-sub="${esc(s.id)}">+ Task</button><button data-act="add-sub" data-parent="${esc(s.id)}">+ Subgoal</button></div></div></div></div>`;
    };
    const gtRow = x => `<div class="lp-row sm ${x.done ? 'is-done' : ''}"><button class="lp-check sq ${x.done ? 'on' : ''}" data-act="gtask-toggle" data-id="${esc(x.id)}" aria-label="Toggle">${I.check}</button><button class="lp-row-main" data-act="${x.todoId ? 'todo-edit' : 'edit-gtask'}" data-id="${esc(x.todoId || x.id)}"><strong>${esc(x.title)}</strong><small>${x.todoId ? 'To-Do' : 'Goal task'}${x.date ? ' · ' + dueLabel(x.date) : ''}</small></button><button class="lp-mini" data-act="unlink-gtask" data-id="${esc(x.id)}" aria-label="${x.todoId ? 'Unlink' : 'Delete'}">${x.todoId ? I.link : I.trash}</button></div>`;
    const msRows = (g.milestones || []).map(m => `<div class="lp-row sm ${m.done ? 'is-done' : ''}"><button class="lp-check sq ${m.done ? 'on' : ''}" data-act="ms-toggle" data-id="${esc(m.id)}">${I.check}</button><span class="lp-row-main"><strong>${esc(m.title)}</strong><small>Milestone</small></span><button class="lp-mini" data-act="ms-del" data-id="${esc(m.id)}" aria-label="Delete milestone">${I.trash}</button></div>`).join('');
    /* Linked syllabus content is editable right here: the chapter list is the
       Tracker's own list and every toggle writes the Tracker's own record. */
    const chaptersFor = (kind, id, link) => {
      if (kind === 'subject') return R()?.subjectChapters?.(id) || [];
      if (kind === 'chapter') return [{ id, name: link.name || 'Chapter', done: !!link.done }];
      return [];
    };
    const trackerCard = l => {
      const list = chaptersFor(l.kind, l.id, l);
      const done = list.filter(c => c.done).length, total = list.length || (l.kind === 'subject' ? (Number(l.chapters) || 0) : 1);
      const p = total ? Math.round(done / total * 100) : 0;
      const open = state.expanded.has('trk:' + l.id);
      const rows = list.map(c => `<button class="lp-chapter-row ${c.done ? 'done' : ''}" data-act="chapter-toggle" data-id="${esc(c.id)}" data-done="${c.done ? '1' : '0'}" aria-pressed="${c.done}"><span class="lp-chapter-check">${c.done ? I.check : ''}</span><span class="lp-chapter-name">${esc(c.name)}</span></button>`).join('');
      return `<div class="lp-tracker-card" style="--accent:${esc(g.color || COLORS[0])}">
        <div class="lp-tracker-head"><span class="lp-kind">${l.kind === 'subject' ? 'Subject' : l.kind === 'chapter' ? 'Chapter' : 'Task'}</span><button class="lp-mini" data-act="unlink-tracker" data-kind="${l.kind}" data-id="${esc(l.id)}" aria-label="Unlink ${esc(l.name)}">${I.link}</button></div>
        <strong class="lp-tracker-name">${esc(l.name)}</strong>
        <div class="lp-tracker-count"><b>${done}/${total}</b><span> chapters complete${l.kind === 'subject' ? ' · includes future chapters' : ''}</span></div>
        <div class="lp-big-track"><i style="width:${p}%"></i></div>
        <div class="lp-tracker-foot"><small>${total - done} remaining</small><button class="lp-tracker-expand ${open ? 'open' : ''}" data-act="tracker-expand" data-id="${esc(l.id)}" aria-expanded="${open}">${open ? 'Hide chapters' : 'Chapters'} ${I.down}</button></div>
        <div class="lp-chapters ${open ? 'open' : ''}">${rows || '<p class="lp-muted pad">This chapter has no sub-chapters.</p>'}</div>
      </div>`;
    };
    const linkRows = links.map(trackerCard).join('');
    const otherTrackerRows = (g.linkedTrackers || []).map(l => '<div class="lp-row sm"><span class="lp-kind">' + (l.kind === 'marks' ? 'Marks' : l.kind === 'revision' ? 'Revision' : 'Tracker') + '</span><span class="lp-row-main"><strong>' + esc(l.name) + '</strong><small>' + esc(l.detail || 'Linked tracker') + '</small></span><button class="lp-mini" data-act="unlink-general-tracker" data-kind="' + esc(l.kind) + '" data-id="' + esc(l.id) + '" aria-label="Unlink ' + esc(l.name) + '">' + I.link + '</button></div>').join('');
    const habitRows = hs.map(h => { const s = stats(h); return `<div class="lp-row sm"><button class="lp-row-main" data-act="open-habit" data-id="${esc(h.id)}"><strong>${esc(h.title)}</strong><small>${s.completed}/${s.scheduled} occurrences · ${s.consistency == null ? 'not started' : s.consistency + '%'} · ${s.streak} streak</small></button><button class="lp-mini" data-act="unlink-habit" data-id="${esc(h.id)}" aria-label="Unlink ${esc(h.title)}">${I.link}</button></div>`; }).join('');
    const ach = (g.achievements || []).slice().reverse().map(a => `<div class="lp-ach"><span>★</span><div><strong>${esc(a.title)}</strong><small>${esc((a.at || '').slice(0, 10))}</small></div></div>`).join('');
    const metric = g.metric && typeof g.metric === 'object' ? g.metric : null;
    const mNow = Math.max(0, Number(metric?.current) || 0), mTarget = Math.max(0, Number(metric?.target) || 0);
    const mPct = mTarget > 0 ? Math.min(100, Math.round(mNow / mTarget * 100)) : 0;
    const goalInfo = [
      ['Purpose', g.why ? esc(g.why) : '<em>No description yet</em>'],
      ['Start', g.startDate ? esc(dateLabel(g.startDate)) : 'Not set'],
      ['Deadline', g.targetDate ? esc(dateLabel(g.targetDate)) + ' · ' + esc(dueLabel(g.targetDate)) : 'No deadline'],
      ['Priority', esc(g.impact || 'Not set')],
      ['Tags', esc(g.area || 'Unfiled')],
      ['Created', g.created ? esc(new Date(g.created).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })) : 'Unknown'],
      ['Progress source', g.progressSourceMode ? 'Automatic — linked activities' : 'Manual or mixed']
    ].map(([k, v]) => `<div class="lp-info-row"><span>${k}</span><b>${v}</b></div>`).join('');
    const coverSrc = goalCoverSrc(g), cover = coverSrc
      ? `<img class="lp-goal-detail-cover" src="${coverSrc}" alt="${esc(g.title)} cover" style="object-position:${goalCoverPosition(g)}">`
      : `<div class="lp-goal-detail-cover fallback" style="--accent:${esc(color)}"><span>${esc(g.icon || '✦')}</span></div>`;
    const overallProgress = Math.max(0, Math.min(100, Number(g.progress) || 0));
    return `<header class="lp-head back lp-goal-actions"><button class="lp-icon-btn" data-act="back" aria-label="Back">${I.back}</button><div class="lp-head-r"><button class="lp-icon-btn ${g.done ? 'on' : ''}" data-act="goal-complete" aria-label="${g.done ? 'Reopen goal' : 'Complete goal'}" aria-pressed="${!!g.done}">${I.check}</button><button class="lp-icon-btn" data-act="edit-goal" aria-label="Edit goal">${I.edit}</button><button class="lp-icon-btn" data-act="del-goal" aria-label="Delete goal">${I.trash}</button></div></header>
    ${cover}
    <section class="lp-goal-intro"><span class="lp-eyebrow">${esc(g.area || 'Goal')}</span><h1>${esc(g.title)}</h1><div class="lp-goal-meta"><span>${g.impact ? 'Impact · ' + esc(g.impact) : ''}</span><span>${g.targetDate ? 'Deadline · ' + dueLabel(g.targetDate) : 'No deadline'}</span></div></section>
    <section class="lp-card lp-summary" style="--accent:${esc(color)}"><div class="lp-big-progress"><div class="lp-big-progress-label"><strong>Overall progress</strong><b>${overallProgress}%</b></div><div class="lp-big-track"><i style="width:${overallProgress}%"></i></div></div><div class="lp-metrics"><div><b>${b.tasks == null ? '—' : b.tasks + '%'}</b><span>Task completion</span><small>${b.unitsDone || 0}/${b.unitsTotal || 0} units</small></div><div><b>${b.consistency == null ? '—' : b.consistency + '%'}</b><span>Habit consistency</span><small>${b.completed || 0}/${b.scheduled || 0} occurrences</small></div><div><b>${b.streak || 0}</b><span>Best live streak</span><small>${b.missed || 0} missed</small></div></div>${g.why ? `<p class="lp-why">${esc(g.why)}</p>` : ''}<small class="lp-muted">${g.targetDate ? 'Target ' + dueLabel(g.targetDate) : 'No deadline'}${g.progressSourceMode || hs.length ? '' : ' · manual progress'}</small></section>
    <section class="lp-card"><div class="lp-card-h"><strong>Progress over time</strong></div>${lineChart(g.progressHistory, color)}</section>
    <section class="lp-sec lp-card lp-section-card"><div class="lp-sec-h"><h2>Roadmap</h2><span><button data-act="goal-add-menu">Add</button></span></div>${msRows}${tops.map(s => subNode(s, 0)).join('')}${plain.filter(x => !x.subgoalId).map(gtRow).join('')}${!msRows && !tops.length && !plain.length ? '<p class="lp-muted pad">Break this goal into milestones, subgoals and tasks.</p>' : ''}</section>
    ${todoTasks.length ? `<section class="lp-sec lp-card lp-section-card"><div class="lp-sec-h"><h2>Linked To-do</h2><span><button data-act="link-todo">Link</button><button data-act="new-todo" data-goal="${esc(g.id)}">+ New</button></span></div>${todoTasks.map(gtRow).join('')}</section>` : ''}
    ${habitRows ? `<section class="lp-sec lp-card lp-section-card"><div class="lp-sec-h"><h2>Habits</h2><span><button data-act="link-habit">Link habit</button></span></div>${habitRows}</section>` : ''}
    ${(linkRows || otherTrackerRows) ? `<section class="lp-sec lp-card lp-section-card"><h2 class="lp-section-title">Trackers</h2>${linkRows}${otherTrackerRows}</section>` : ''}
    <section class="lp-card"><div class="lp-card-h"><strong>Success metric</strong><small>${metric ? 'target vs current' : 'not set'}</small></div>
      ${metric ? `<div class="lp-metric"><div class="lp-metric-top"><b>${esc(metric.label)}</b><span><strong>${mNow}</strong> / ${mTarget}${metric.unit ? ' ' + esc(metric.unit) : ''}</span></div>${bar(mPct, color)}<small class="lp-muted">${mPct}% of target</small></div><div class="lp-inline"><button data-act="edit-metric">Update metric</button><button data-act="clear-metric">Remove</button></div>`
        : '<p class="lp-muted pad">Add a measurable target — pages, chapters, sessions — and track it here.</p><button class="lp-btn wide" data-act="edit-metric">Set a success metric</button>'}
      <div class="lp-metric-derived"><div><b>${b.tasks == null ? '—' : b.tasks + '%'}</b><span>Task completion</span><small>${b.unitsDone || 0}/${b.unitsTotal || 0} units</small></div><div><b>${b.consistency == null ? '—' : b.consistency + '%'}</b><span>Habit consistency</span><small>${b.completed || 0}/${b.scheduled || 0} occurrences</small></div><div><b>${b.streak || 0}</b><span>Best streak</span><small>${b.missed || 0} missed</small></div></div></section>
    <section class="lp-card"><div class="lp-card-h"><strong>Goal information</strong></div><div class="lp-info">${goalInfo}</div></section>
    <section class="lp-sec lp-card lp-section-card"><div class="lp-sec-h"><h2>Achievements</h2><small>${(g.achievements || []).length}</small></div>${ach || '<p class="lp-muted pad">Complete work to unlock achievements.</p>'}</section>`;
  }

  function viewHabit(h) {
    const s = stats(h, state.period), all = stats(h), hist = core.habitHistory(h, today(), 84), g = h.goalId && goalById(h.goalId);
    const lead = new Date(hist[0].date + 'T12:00:00').getDay();
    const cellClass = d => !d.scheduled ? (d.done ? 'done' : 'off') : d.status === 'complete' ? 'done' : d.status === 'incomplete' ? 'miss' : (d.date === today() ? 'due' : 'blank');
    const cells = '<i class="lp-cell void"></i>'.repeat(lead) + hist.map(d => `<button class="lp-cell ${cellClass(d)}" style="--i:${hist.indexOf(d)}" data-act="hday" data-date="${d.date}" data-id="${esc(h.id)}" title="${d.date} · ${d.status}" aria-label="${d.date} ${d.status}"></button>`).join('');
    const sched = h.schedule || { repeat: 'daily' };
    const periodBtns = [[7, '7d'], [30, '30d'], [90, '90d'], ['all', 'All']].map(([v, l]) => `<button class="${state.period === v ? 'on' : ''}" data-act="period" data-v="${v}">${l}</button>`).join('');
    return `<header class="lp-head back"><button class="lp-icon-btn" data-act="back" aria-label="Back">${I.back}</button><div><span class="lp-eyebrow">${esc(sched.repeat)}${sched.repeat === 'monthly' ? ' · day ' + (sched.monthDays || []).join(', ') : ''}${h.tag ? ' · ' + esc(h.tag) : ''}</span><h1>${esc(h.icon || '')} ${esc(h.title)}</h1></div><div class="lp-head-r"><button class="lp-icon-btn" data-act="edit-habit" data-id="${esc(h.id)}" aria-label="Edit habit">${I.edit}</button><button class="lp-icon-btn" data-act="del-habit" data-id="${esc(h.id)}" aria-label="Delete habit">${I.trash}</button></div></header>
    <section class="lp-card lp-summary" style="--accent:${esc(h.color || COLORS[0])}">${ring(s.consistency || 0, 96, 9, h.color || 'var(--lp-brand)')}<div class="lp-metrics"><div><b>${s.consistency == null ? '—' : s.consistency + '%'}</b><span>Consistency</span><small>${s.completed}/${s.scheduled} occurrences</small></div><div><b>${all.streak}</b><span>Current streak</span><small>best ${all.bestStreak}</small></div><div><b>${s.missed}</b><span>Unsuccessful</span><small>${s.pending ? 'today pending' : 'none pending'}</small></div></div>
      <div class="lp-states"><span class="complete"><b>${s.completed}</b>Complete</span><span class="incomplete"><b>${s.incomplete}</b>Incomplete</span><span class="unmarked"><b>${s.unmarked}</b>Unmarked</span></div>
      <div class="lp-legend"><span><i class="lp-dot complete"></i>Complete</span><span><i class="lp-dot incomplete"></i>Incomplete</span><span><i class="lp-dot unmarked"></i>Unmarked</span></div></section>
    <div class="lp-seg sm">${periodBtns}</div>
    <section class="lp-card"><div class="lp-card-h"><strong>Last 12 weeks</strong><small>Tap a day to correct history</small></div><div class="lp-heat">${cells}</div></section>
    <section class="lp-card"><div class="lp-card-h"><strong>Goal</strong></div>${g ? `<div class="lp-row sm"><button class="lp-row-main" data-act="open-goal" data-id="${esc(g.id)}"><strong>${esc(g.title)}</strong><small>${g.progress}% overall</small></button><button class="lp-mini" data-act="habit-unlink-goal" data-id="${esc(h.id)}" aria-label="Unlink goal">${I.link}</button></div>` : '<p class="lp-muted">Not linked to a goal.</p>'}<div class="lp-inline"><button data-act="habit-pick-goal" data-id="${esc(h.id)}">${g ? 'Change goal' : 'Link existing goal'}</button><button data-act="habit-new-goal" data-id="${esc(h.id)}">+ New goal from habit</button></div></section>`;
  }

  /* ----------------------------------------------------------------- render */
  function render() {
    if (!state.open) return;
    cancelDrag();
    if (!['todo', 'calendar', 'habits', 'goals', 'insights', 'plans', 'tracker'].includes(state.tab)) state.tab = 'todo';
    const scroller = root.querySelector('.lp-main'), keep = scroller ? scroller.scrollTop : 0;
    let body = '', sub = false;
    try {
      if (state.goalId) { const g = G()?.get?.(state.goalId); if (g) { body = viewGoal(g); sub = true; celebrate(g); } else state.goalId = ''; }
      else if (state.habitId) { const h = H()?.get?.(state.habitId); if (h) { body = viewHabit(h); sub = true; } else state.habitId = ''; }
      if (!sub) body = ({ todo: viewTasks, tasks: viewTasks, today: viewToday, calendar: viewCalendar, habits: viewHabits, goals: viewGoals, insights: viewInsights, plans: viewPlans })[state.tab]?.() || viewTasks();
    } catch (error) { console.error('Lyf Pro render failed', error); body = empty('Something went wrong', 'Close and reopen Lyf Pro. Your data is untouched.'); }
    const tabs = [['todo', 'To-do'], ['calendar', 'Calendar'], ['habits', 'Habits'], ['goals', 'Goals'], ['insights', 'Insights']];
    const idx = Math.max(0, tabs.findIndex(t => t[0] === ({ plans: 'insights', tracker: 'insights', tasks: 'todo', today: 'todo' }[state.tab] || state.tab)));
    const fabMap = { todo: 'New To-do', calendar: 'New To-do', goals: 'New goal', habits: 'New habit', insights: 'New goal', plans: 'New plan', tasks: 'New To-do', today: 'New To-do' };
    const showFab = !sub && !state.goalId && !state.habitId;
    root.innerHTML = `<div class="lp"><main class="lp-main" tabindex="-1"><div class="lp-page ${sub ? 'sub' : ''}">${body}</div></main>
      ${showFab ? `<button class="lp-fab" data-act="fab" aria-label="${fabMap[state.tab] || 'Add'}">${I.plus}</button>` : ''}
      ${state.goalId ? `<nav class="lp-goal-dock" aria-label="Goal detail sections"><button class="${state.goalPane === 'overview' ? 'on' : ''}" data-act="goal-pane" data-pane="overview">◉ <span>Overview</span></button><button class="${state.goalPane === 'tasks' ? 'on' : ''}" data-act="goal-pane" data-pane="tasks">☑ <span>Tasks</span></button><button class="lp-goal-add" data-act="goal-add-menu" aria-label="Add to goal">${I.plus}</button></nav>` : `<nav class="lp-dock" aria-label="Lyf Pro sections" style="--n:${tabs.length};--i:${idx}"><i class="lp-dock-ink"></i>${tabs.map(([k, l]) => `<button class="${(state.tab === k || (k === 'insights' && state.tab === 'plans')) && !sub ? 'on' : ''}" data-act="tab" data-tab="${k}" aria-label="${l}">${I[k]}<span>${l}</span></button>`).join('')}</nav>`}</div>`;
    const main = root.querySelector('.lp-main'); if (main) main.scrollTop = keep;
    wireGestures();
  }

  /* ----------------------------------------------------------------- sheets */
  function sheet(title, html, onSubmit, opts = {}) {
    closeSheet();
    const el = document.createElement('div'); el.className = 'lp-sheet-wrap';
    el.innerHTML = `<div class="lp-scrim" data-act="sheet-close"></div><form class="lp-sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}"><i class="lp-grab"></i><header><h2>${esc(title)}</h2><button type="button" class="lp-icon-btn" data-act="sheet-close" aria-label="Close">${ic('<path d="M6 6l12 12M18 6 6 18"/>')}</button></header><div class="lp-sheet-b">${html}</div>${opts.noSubmit ? '' : `<footer><button type="button" class="lp-btn ghost" data-act="sheet-close">Cancel</button><button class="lp-btn">${esc(opts.submit || 'Save')}</button></footer>`}</form>`;
    root.appendChild(el); sheetEl = el;
    const form = el.querySelector('form');
    form.addEventListener('submit', e => { e.preventDefault(); if (onSubmit && onSubmit(form) !== false) closeSheet(); });
    requestAnimationFrame(() => el.classList.add('in'));
    form.querySelector('input:not([type=hidden]),textarea,select')?.focus({ preventScroll: true });
    return el;
  }
  function closeSheet() { if (!sheetEl) return; const el = sheetEl; sheetEl = null; el.classList.remove('in'); setTimeout(() => el.remove(), 220); }
  const field = (label, input) => `<label class="lp-field"><span>${esc(label)}</span>${input}</label>`;
  const swatches = (cur, name = 'color') => `<div class="lp-swatches">${COLORS.map(c => `<label><input type="radio" name="${name}" value="${c}" ${c === cur ? 'checked' : ''}><i style="background:${c}"></i></label>`).join('')}</div>`;
  const goalOptions = (cur, none = 'No goal') => `<option value="">${esc(none)}</option>` + goals().map(g => `<option value="${esc(g.id)}" ${g.id === cur ? 'selected' : ''}>${esc(g.title)}</option>`).join('');

  const newGoalId = () => 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  function goalSheet(g, after) {
    sheet(g ? 'Edit goal' : 'New goal', field('Title', `<input name="title" required maxlength="140" value="${esc(g?.title || '')}" placeholder="e.g. Complete Biology">`) + field('Why it matters', `<textarea name="why" rows="2" maxlength="400">${esc(g?.why || '')}</textarea>`) +
      `<div class="lp-two">${field('Area', `<select name="area">${AREAS.map(a => `<option ${a === (g?.area || 'Personal development') ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select>`)}${field('Priority', `<select name="impact">${['Low', 'Medium', 'High'].map(a => `<option ${a === (g?.impact || 'Medium') ? 'selected' : ''}>${a}</option>`).join('')}</select>`)}</div><div class="lp-two">${field('Start', `<input type="date" name="startDate" value="${esc(g?.startDate || '')}">`)}${field('Deadline', `<input type="date" name="targetDate" value="${esc(g?.targetDate || '')}">`)}</div>` + field('Colour', swatches(g?.color || COLORS[0])),
      f => {
        /* Own the id here instead of trusting the Goals module: an older cached
           module used to drop the generated id, which created goals that could
           never open. A second tap on Save reuses the same request and is ignored. */
        if (f.dataset.saving === '1') return false;
        f.dataset.saving = '1';
        const d = new FormData(f), id = g?.id || newGoalId();
        const saved = G().upsert({ id, title: d.get('title'), why: d.get('why'), area: d.get('area'), impact: d.get('impact'), startDate: d.get('startDate'), targetDate: d.get('targetDate'), color: d.get('color') });
        const stored = (saved && saved.id) ? saved : (G()?.get?.(id) || null);
        if (!stored?.id) { f.dataset.saving = ''; toast('Could not save that goal', 'warn'); return false; }
        sfx.confirm(); after?.(stored); render();
      });
  }

  function habitSheet(h, preset = {}, after) {
    const sc = core.normalizeSchedule(h?.schedule, h?.startDate), rep = sc.repeat;
    const html = field('Name', `<input name="title" required maxlength="80" value="${esc(h?.title || '')}" placeholder="e.g. Revise Biology">`) +
      `<div class="lp-two">${field('Repeats', `<select name="repeat">${[['daily', 'Every day'], ['weekdays', 'Weekdays'], ['weekends', 'Weekends'], ['weekly', 'Weekly on…'], ['monthly', 'Monthly on…'], ['custom', 'Custom days']].map(([v, l]) => `<option value="${v}" ${v === rep ? 'selected' : ''}>${l}</option>`).join('')}</select>`)}${field('Priority', `<select name="priority">${['Low', 'Normal', 'High'].map(a => `<option ${a === (h?.priority || 'Normal') ? 'selected' : ''}>${a}</option>`).join('')}</select>`)}</div>
      <div class="lp-field"><span>Days of week (weekly / custom)</span><div class="lp-days">${DAYS.map((d, i) => `<label><input type="checkbox" name="days" value="${i}" ${sc.days.includes(i) ? 'checked' : ''}><b>${d}</b></label>`).join('')}</div></div>
      ${field('Days of month (monthly, comma separated)', `<input name="monthDays" inputmode="numeric" value="${esc(sc.monthDays.join(', '))}" placeholder="e.g. 1, 15">`)}
      <div class="lp-two">${field('Starts', `<input type="date" name="startDate" value="${esc(h?.startDate || today())}">`)}${field('Deadline (optional)', `<input type="date" name="deadline" value="${esc(h?.deadline || '')}">`)}</div>
      <div class="lp-two">${field('Tracking', `<select name="trackType">${[['boolean', 'Done / not done'], ['count', 'Count'], ['duration', 'Minutes'], ['numeric', 'Number']].map(([v, l]) => `<option value="${v}" ${v === (h?.trackType || 'boolean') ? 'selected' : ''}>${l}</option>`).join('')}</select>`)}${field('Daily target', `<input type="number" name="target" min="1" value="${h?.target || 1}">`)}</div>
      <div class="lp-two">${field('Unit', `<input name="unit" maxlength="16" value="${esc(h?.unit || '')}" placeholder="pages">`)}${field('Tag', `<input name="tag" maxlength="30" value="${esc(h?.tag || '')}">`)}</div>
      ${field('Goal', `<select name="goalId">${goalOptions(h?.goalId ?? preset.goalId ?? '')}</select>`)}
      <div class="lp-two">${field('Reminder', `<select name="remind"><option value="1" ${h?.rumiReminderEnabled !== false ? 'selected' : ''}>On (Rumi)</option><option value="0" ${h?.rumiReminderEnabled === false ? 'selected' : ''}>Off</option></select>`)}${field('Reminder time', `<input type="time" name="time" value="${esc(h?.rumiReminderTime || '20:00')}">`)}</div>` + field('Colour', swatches(h?.color || COLORS[0]));
    sheet(h ? 'Edit habit' : 'New habit', html, f => {
      const d = new FormData(f), days = d.getAll('days').map(Number), repeat = d.get('repeat');
      if ((repeat === 'weekly' || repeat === 'custom') && !days.length) { toast('Pick at least one day', 'warn'); return false; }
      const monthDays = String(d.get('monthDays') || '').split(/[,\s]+/).map(Number).filter(n => n >= 1 && n <= 31);
      const saved = H().upsert({ id: h?.id, title: d.get('title'), schedule: { repeat, days: repeat === 'weekly' || repeat === 'custom' ? days : [], monthDays: repeat === 'monthly' ? monthDays : [] }, priority: d.get('priority'), startDate: d.get('startDate'), deadline: d.get('deadline'), trackType: d.get('trackType'), target: d.get('target'), unit: d.get('unit'), tag: d.get('tag'), goalId: d.get('goalId') || '', color: d.get('color'), rumiReminderEnabled: d.get('remind') === '1', rumiReminderTime: d.get('time') });
      if (!saved) return false;
      if (h && !saved.goalId) H().setGoal(h.id, '');
      sfx.confirm(); toast(h ? 'Habit updated' : 'Habit created'); after?.(saved); render();
    });
  }

  function todoSheet(todo, preset = {}) {
    const link = todo ? todoTrackerLink(todo.id) : null, goalTask = todo && goals().find(g => G().listTasks(g.id).some(t => t.todoId === todo.id)), chapters = [];
    for (const g of tree()) for (const c of g.chapters) { chapters.push({ kind: 'chapter', id: c.id, label: (g.subject?.name || g.syllabusName) + ' · ' + c.name }); for (const t of c.tasks) chapters.push({ kind: 'task', id: t.id, label: '↳ ' + c.name + ' · ' + t.name }); }
    const html = field('Task', `<input name="title" required maxlength="160" value="${esc(todo?.title || '')}" placeholder="e.g. Complete Human Reproduction">`) + field('Notes', `<textarea name="notes" rows="2">${esc(todo?.notes || '')}</textarea>`) +
      `<div class="lp-two">${field('Due', `<input type="date" name="due" value="${esc(todo?.due || preset.due || '')}">`)}${field('Priority', `<select name="priority">${['none', 'low', 'medium', 'high'].map(p => `<option ${p === (todo?.priority || 'none') ? 'selected' : ''}>${p}</option>`).join('')}</select>`)}</div>` +
      field('Subtasks (one per line)', `<textarea name="subs" rows="3">${esc((todo?.subtasks || []).map(s => s.text || s.title).join('\n'))}</textarea>`) + field('Goal', `<select name="goalId">${goalOptions(goalTask?.id ?? preset.goalId ?? '')}</select>`) +
      (chapters.length ? field('Tracker association (optional)', `<select name="chapter"><option value="">None</option>${chapters.map(c => `<option value="${c.kind}:${esc(c.id)}" ${link && link.kind === c.kind && link.id === c.id ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}</select>`) + field('When this task is completed', `<select name="mode"><option value="associated-task" ${link?.mode !== 'chapter-completion' ? 'selected' : ''}>Association only — never completes the chapter</option><option value="chapter-completion" ${link?.mode === 'chapter-completion' ? 'selected' : ''}>This task completes the chapter</option></select>`) : '') +
      (todo ? `<button type="button" class="lp-btn danger wide" data-act="todo-delete" data-id="${esc(todo.id)}">Delete task</button>` : '');
    sheet(todo ? 'Edit task' : 'New task', html, f => {
      const d = new FormData(f), subs = String(d.get('subs') || '').split('\n').map(s => s.trim()).filter(Boolean);
      const prev = new Map((todo?.subtasks || []).map(s => [s.text || s.title, s]));
      const subtasks = subs.map(text => ({ id: prev.get(text)?.id || Math.random().toString(36).slice(2, 9), text, done: !!prev.get(text)?.done }));
      const changes = { title: String(d.get('title')).trim(), notes: d.get('notes'), due: d.get('due'), priority: d.get('priority'), subtasks };
      const saved = todo ? T().update(todo.id, changes) : T().create({ ...changes, completed: false });
      if (!saved) return false;
      const goalId = d.get('goalId'); if (goalId || goalTask) G().linkTodo(saved.id, goalId || '');
      const ch = String(d.get('chapter') || ''), [kind, ...rest] = ch.split(':');
      if (link && (!ch || link.kind !== kind || link.id !== rest.join(':'))) R()?.setTodoLink?.(link.kind, link.id, '', '', '');
      if (ch) R()?.setTodoLink?.(kind, rest.join(':'), saved.id, saved.title, d.get('mode'));
      sfx.confirm(); render();
    });
  }

  function trackerPicker(goal) {
    const groups = tree(), generic = listLinkableTrackers();
    const linked = new Set((goal.linkedTrackers || []).map(x => x.kind + ':' + x.id));
    const state0 = e => e.goal && e.goal.id === goal.id ? 'on' : e.goal ? 'other' : '';
    const btn = (kind, e, label) => { const s = state0(e); return '<button type="button" class="lp-pick ' + s + '" data-act="tracker-toggle" data-kind="' + kind + '" data-id="' + esc(e.id) + '">' + (s === 'on' ? I.check : I.plus) + '<span>' + esc(label) + '</span>' + (s === 'other' ? '<em>moves from ' + esc(e.goal.title || 'another goal') + '</em>' : '') + '</button>'; };
    const syllabus = groups.length ? groups.map(g => '<details class="lp-tree"><summary><b>' + esc(g.subject ? g.subject.name : g.syllabusName) + '</b><small>' + g.done + '/' + g.total + '</small></summary>' + (g.subject ? btn('subject', g.subject, 'Link entire subject (all ' + g.total + ' chapters, plus future ones)') : '') + g.chapters.map(c => '<details class="lp-tree in"><summary><b>' + esc(c.name) + '</b><small>' + (c.done ? 'done' : 'open') + '</small></summary>' + btn('chapter', c, 'Link this chapter') + c.tasks.map(t => btn('task', t, t.name)).join('') + '</details>').join('') + '</details>').join('') : '<p class="lp-muted">No syllabus subjects yet. Create a Syllabus Tracker below, then return here to link its content.</p>';
    const other = generic.map(x => { const key = x.kind + ':' + x.id, on = linked.has(key); return '<button type="button" class="lp-pick ' + (on ? 'on' : '') + '" data-act="tracker-general-toggle" data-kind="' + esc(x.kind) + '" data-id="' + esc(x.id) + '">' + (on ? I.check : I.plus) + '<span>' + esc(x.name) + '</span><em>' + esc(x.detail || 'Existing tracker') + '</em></button>'; }).join('');
    sheet('Link a tracker', '<p class="lp-note">Syllabus content contributes to goal completion. Other trackers stay linked as references; their scores and records remain in the Tracker.</p><h3 class="lp-picker-title">Syllabus Tracker</h3>' + syllabus + '<h3 class="lp-picker-title">Other trackers</h3>' + (other || '<p class="lp-muted">No other trackers are available yet.</p>') + '<button type="button" class="lp-btn wide" data-act="create-tracker">＋ Create a new tracker</button>', null, { noSubmit: true });
  }

  /* ----------------------------------------------------------------- actions */
  const todoById = id => todos().find(t => t.id === id);
  function setTodoDone(todo, done) {
    const ok = T().setCompleted ? T().setCompleted(todo.id, done) : !!T().update(todo.id, { completed: done, completedAt: done ? Date.now() : 0 });
    if (!ok) { toast('Completed tasks can only be changed for 48 hours', 'warn'); return false; }
    for (const g of goals()) for (const t of G().listTasks(g.id)) if (t.todoId === todo.id && t.done !== done) G().upsertTask(g.id, { id: t.id, done });   // idempotent: state-based, no loop
    G().recalculate?.(); R()?.refreshGoalSources?.();
    done ? sfx.task() : sfx.confirm(); return true;
  }
  function afterGoalWork() { const g = state.goalId && G().get(state.goalId); if (g) celebrate(g); render(); }

  /** Write one habit day, re-render, and offer Undo with the previous state. */
  function setHabitState(h, date, next) {
    if (!h || !core.isDate(date)) return false;
    const before = core.habitState(h, date);
    if (before === next) return true;
    if (!H()?.setState?.(h.id, date, next)) { toast('Could not update that day', 'warn'); return false; }
    next === 'complete' ? sfx.habit() : sfx.confirm();
    render();
    undoToast(STATE_LABEL[next] + ' · ' + dateLabel(date), () => { H().setState(h.id, date, before); render(); });
    return true;
  }

  const A = {
    exit: () => { close(); window.SheeshCloseApp?.(); },
    sound: () => { prefs.sound = !prefs.sound; savePrefs(); if (prefs.sound) sfx.confirm(); render(); },
    tab: d => { state.tab = d.tab; state.goalId = ''; state.habitId = ''; state.stack = []; render(); },
    insight: d => { if (d.k && d.k !== state.insight) { state.insight = d.k; render(); } },
    range: d => { const v = d.v === 'all' ? 'all' : Number(d.v) || 30; if (v !== state.range) { state.range = v; render(); } },
    fab: () => { const action = { todo: 'new-todo', calendar: 'new-todo', goals: 'new-goal', habits: 'new-habit', insights: 'new-goal', plans: 'plan-new', tasks: 'new-todo', today: 'new-todo' }[state.tab] || 'new-todo'; setTimeout(() => A[action]?.({}), 0); },
    back: () => { back(); },
    'sheet-close': closeSheet,
    'open-tracker': () => window.ShytphoneOpenApp?.('records'),
    'open-goal': d => { if (!d.id || d.id === 'undefined' || d.id === 'null') { toast('That goal is being repaired — reopen Lyf Pro', 'warn'); return; } state.stack.push({ g: state.goalId, h: state.habitId, t: state.tab }); state.goalId = d.id; state.goalPane = 'overview'; state.habitId = ''; closeSheet(); render(); },
    'open-habit': d => { state.stack.push({ g: state.goalId, h: state.habitId, t: state.tab }); state.habitId = d.id; state.goalId = ''; closeSheet(); render(); },
    fold: d => { state.expanded.has(d.id) ? state.expanded.delete(d.id) : state.expanded.add(d.id); render(); },
    period: d => { state.period = d.v === 'all' ? 'all' : Number(d.v); render(); },
    'todo-view': d => { state.todoView = d.v; render(); },
    'cal-move': d => { const dir = Number(d.dir); if (!dir) state.calOffset = 0; else state.calOffset = (Number(state.calOffset) || 0) + dir; render(); },
    'cal-day': d => {
      const key = d.date, items = todos().filter(x => x.due === key), sched = habits().filter(h => core.habitScheduled(h, key)), due = goals().filter(g => g.targetDate === key && !g.done);
      const rows = [
        ...items.map(x => `<button type="button" class="lp-pick" data-act="todo-edit" data-id="${esc(x.id)}">${x.completed ? I.check : I.plus}<span>${esc(x.title)}</span><em>To-Do · ${x.completed ? 'done' : 'open'}</em></button>`),
        ...sched.map(h => `<button type="button" class="lp-pick ${core.habitDone(h, key) ? 'on' : ''}" data-act="hday" data-date="${key}" data-id="${esc(h.id)}">${core.habitDone(h, key) ? I.check : I.plus}<span>${esc(h.title)}</span><em>Habit</em></button>`),
        ...due.map(g => `<button type="button" class="lp-pick" data-act="open-goal" data-id="${esc(g.id)}">${I.goals}<span>${esc(g.title)}</span><em>Goal deadline</em></button>`)
      ];
      sheet(dateLabel(key), rows.join('') || '<p class="lp-muted">Nothing on this day. Tap + in To-do to plan something.</p><div class="lp-inline"><button type="button" data-act="new-todo" data-date="' + key + '">+ Task for this day</button></div>', null, { noSubmit: true });
    },
    'edit-metric': () => { const g = G().get(state.goalId); if (g) metricSheet(g); },
    'clear-metric': () => { const g = G().get(state.goalId); if (!g || !confirm('Remove the success metric? Overall progress is not affected.')) return; G().upsert({ id: g.id, title: g.title, metric: null }); toast('Metric removed'); render(); },
    'new-goal': () => goalSheet(null, saved => { const canonical = saved?.id && (G()?.get?.(saved.id) || goals().find(x => x.id === saved.id)); if (!canonical) { toast('Goal saved, but could not reopen it yet. Refreshing…', 'warn'); state.goalId = ''; state.tab = 'goals'; render(); return; } state.stack.push({ g: '', h: '', t: state.tab }); state.goalId = canonical.id; state.goalPane = 'overview'; }),
    'edit-goal': () => goalSheet(G().get(state.goalId)),
    'goal-pane': d => { state.goalPane = d.pane === 'tasks' ? 'tasks' : 'overview'; render(); },
    'goal-add-menu': () => {
      const pick = (act, icon, title, note, extra = '') => `<button type="button" class="lp-pick lp-menu-item" data-act="${act}" ${extra}><span class="lp-menu-icon">${icon}</span><span>${esc(title)}</span><em>${esc(note)}</em></button>`;
      sheet('Add to this goal',
        `<div class="lp-menu-group"><small>Link something that already exists</small>${pick('link-todo', I.todo, 'Link an existing To-do', 'Count a task that already lives in To-do')}${pick('link-habit', I.habits, 'Link an existing Habit', 'Count real scheduled occurrences')}${pick('link-tracker', I.tracker, 'Link an existing Tracker', 'Subject, chapter, Marks or a custom tracker')}</div>
         <div class="lp-menu-group"><small>Create something new</small>${pick('new-todo', I.plus, 'New To-do for this goal', 'Adds the task and links it', `data-goal="${esc(state.goalId)}"`)}${pick('habit-create-for-goal', I.plus, 'New Habit for this goal', 'Creates and links it in one step')}${pick('add-gtask', I.plus, 'New goal task', 'A step that belongs to this goal only')}${pick('add-ms', I.plus, 'New milestone', 'A checkpoint on the roadmap')}${pick('add-sub', I.plus, 'New subgoal', 'A smaller goal nested here', 'data-parent=""')}</div>`,
        null, { noSubmit: true });
    },
    'goal-complete': () => {
      const g = G().get(state.goalId); if (!g) return;
      const next = !g.done;
      if (!G().upsert({ id: g.id, title: g.title, done: next })) { toast('Could not update the goal', 'warn'); return; }
      next ? sfx.milestone() : sfx.confirm();
      toast(next ? 'Goal completed' : 'Goal reopened');
      render();
    },
    'tracker-expand': d => { const k = 'trk:' + d.id; state.expanded.has(k) ? state.expanded.delete(k) : state.expanded.add(k); render(); },
    'chapter-toggle': d => {
      const done = d.done === '1';
      const ok = R()?.setChapterDone?.(d.id, !done);
      if (!ok) { toast('Could not update that chapter', 'warn'); return; }
      !done ? sfx.milestone() : sfx.confirm();
      afterGoalWork();
    },
    'del-goal': () => {
      const g = G().get(state.goalId); if (!g || !confirm('Delete "' + g.title + '"? Linked habits, tasks and Tracker items are kept and simply unlinked.')) return;
      habitsOfGoal(g.id).forEach(h => H().setGoal(h.id, ''));
      trackerLinks(g.id).forEach(l => R()?.setGoalLink?.(l.kind, l.id, ''));
      G().remove(g.id); sfx.confirm(); toast('Goal deleted'); back(true);
    },
    'new-habit': d => habitSheet(null, { goalId: state.goalId }, h => { if (!state.goalId) { state.stack.push({ g: '', h: '', t: state.tab }); state.habitId = h.id; } }),
    'edit-habit': d => habitSheet(H().get(d.id)),
    'del-habit': d => { const h = H().get(d.id); if (!h || !confirm('Delete habit "' + h.title + '" and its history? Linked goals are kept.')) return; H().remove(h.id); toast('Habit deleted'); back(true); },
    'habit-today': d => { const h = H().get(d.id); if (!h) return; const state = core.habitState(h, today()), boolean = !h.trackType || h.trackType === 'boolean'; if (!boolean && state === 'unmarked') { valueSheet(h, today()); return; } setHabitState(h, today(), state === 'complete' ? 'unmarked' : 'complete'); },
    hday: d => {
      const h = H().get(d.id || state.habitId); if (!h) return;
      if (h.trackType && h.trackType !== 'boolean') { valueSheet(h, d.date); return; }
      /* Tapping history cycles the three states, so an accidental mark is always repairable. */
      const next = { unmarked: 'complete', complete: 'incomplete', incomplete: 'unmarked' }[core.habitState(h, d.date)] || 'complete';
      setHabitState(h, d.date, next);
    },
    'habit-state': d => { const h = H().get(d.id || state.habitId); if (!h || !core.isDate(d.date)) return; setHabitState(h, d.date, d.state); },
    'habit-pick-goal': d => sheet('Link to a goal', field('Goal', `<select name="g">${goalOptions(H().get(d.id)?.goalId, 'Choose a goal')}</select>`), f => { const v = new FormData(f).get('g'); if (!v) return false; H().setGoal(d.id, v); sfx.confirm(); toast('Linked to goal'); render(); }),
    'habit-new-goal': d => { const h = H().get(d.id); goalSheet(null, g => { H().setGoal(h.id, g.id); toast('Goal created and linked'); }); },
    'habit-unlink-goal': d => { H().setGoal(d.id, ''); toast('Unlinked — habit and goal are both kept'); render(); },
    'unlink-habit': d => { H().setGoal(d.id, ''); toast('Habit unlinked — history kept'); render(); },
    'link-habit': () => {
      const g = G().get(state.goalId), list = habits();
      const rows = list.map(h => `<button type="button" class="lp-pick ${h.goalId === g.id ? 'on' : ''}" data-act="habit-link-toggle" data-id="${esc(h.id)}">${h.goalId === g.id ? I.check : I.plus}<span>${esc(h.title)}</span>${h.goalId && h.goalId !== g.id ? `<em>moves from ${esc(goalById(h.goalId)?.title || 'another goal')}</em>` : ''}</button>`).join('');
      sheet('Link a habit', `${rows || '<p class="lp-muted">You have no habits yet.</p>'}<button type="button" class="lp-btn wide" data-act="habit-create-for-goal">＋ Create new habit for this goal</button>`, null, { noSubmit: true });
    },
    'habit-link-toggle': d => { const g = G().get(state.goalId), h = H().get(d.id); H().setGoal(h.id, h.goalId === g.id ? '' : g.id); sfx.confirm(); A['link-habit'](); render(); },
    'habit-create-for-goal': () => { const gid = state.goalId; habitSheet(null, { goalId: gid }, () => {}); },
    'link-tracker': () => trackerPicker(G().get(state.goalId)),
    'tracker-toggle': d => { const g = G().get(state.goalId), cur = trackerLinks(g.id).some(l => l.kind === d.kind && l.id === d.id); R().setGoalLink(d.kind, d.id, cur ? '' : g.id, g.title); sfx.confirm(); G().recalculate(); trackerPicker(G().get(g.id)); render(); },
    'tracker-general-toggle': d => { const g = G().get(state.goalId), current = g.linkedTrackers || [], exists = current.some(x => x.kind === d.kind && x.id === d.id), info = listLinkableTrackers().find(x => x.kind === d.kind && x.id === d.id), linkedTrackers = exists ? current.filter(x => !(x.kind === d.kind && x.id === d.id)) : info ? [...current, info] : current; G().upsert({ id: g.id, linkedTrackers }); sfx.confirm(); trackerPicker(G().get(g.id)); render(); },
    'unlink-general-tracker': d => { const g = G().get(state.goalId); G().upsert({ id: g.id, linkedTrackers: (g.linkedTrackers || []).filter(x => !(x.kind === d.kind && x.id === d.id)) }); toast('Tracker unlinked — its data is kept'); render(); },
    'create-tracker': () => { closeSheet(); toast('Opening Tracker — tap + to create a tracker, then return here to link it'); window.ShytphoneOpenApp?.('records'); },
    'link-subject-pick': d => sheet('Link subject to a goal', field('Goal', `<select name="g">${goalOptions(tree().find(x => x.subject?.id === d.id)?.subject?.goal?.id, 'No goal (unlink)')}</select>`) + '<p class="lp-note">Every chapter in this subject — including chapters you add later — counts toward the goal.</p>', f => { const v = new FormData(f).get('g'), g = v && goalById(v); R().setGoalLink('subject', d.id, v || '', g?.title || ''); G().recalculate(); sfx.confirm(); render(); }),
    'unlink-tracker': d => { R().setGoalLink(d.kind, d.id, ''); G().recalculate(); toast('Unlinked — Tracker data kept'); render(); },
    'new-todo': d => todoSheet(null, { goalId: d.goal || state.goalId, due: d.date || (state.tab === 'todo' && state.todoView === 'today' ? today() : '') }),
        'plan-open': d => { state.planId = d.id; render(); },
    'plan-back': () => { const C = window.SheeshCore2, p = C?.get(state.planId); state.planId = p?.parent || ''; render(); },
    'plan-new': () => sheet('New plan', field('Name', '<input name="title" required maxlength="140" placeholder="e.g. NEET 2027">') + field('Description', '<textarea name="note" rows="3" maxlength="500" placeholder="What is this plan for?"></textarea>'), f => { const C = window.SheeshCore2, d = new FormData(f), title = String(d.get('title') || '').trim(); if (!C || !title) return false; const p = C.put({ id: C.uid(), k: 'p', title, note: String(d.get('note') || '').trim(), color: '#4f8f84', parent: '', tags: [], goal: '' }); state.planId = p.id; toast('Plan created'); render(); }),
    'plan-new-sub': () => { const C = window.SheeshCore2, parent = C?.get(state.planId); if (!C || !parent) return; sheet('New subpage', field('Name', '<input name="title" required maxlength="140">') + field('Description', '<textarea name="note" rows="2" maxlength="500"></textarea>'), f => { const d = new FormData(f), title = String(d.get('title') || '').trim(); if (!title) return false; C.put({ id: C.uid(), k: 'p', title, note: String(d.get('note') || '').trim(), color: parent.color || '#4f8f84', parent: parent.id, tags: [], goal: parent.goal || '' }); toast('Subpage added'); render(); }); },
    'plan-add-item': () => { const C = window.SheeshCore2, p = C?.get(state.planId); if (!C || !p) return; sheet('Add plan item', field('Item', '<input name="title" required maxlength="140" placeholder="e.g. Finish revision schedule">') + field('Notes', '<textarea name="note" rows="2" maxlength="1000"></textarea>') + field('Date', '<input type="date" name="date">'), f => { const d = new FormData(f), title = String(d.get('title') || '').trim(); if (!title) return false; C.put({ id: C.uid(), k: 'pi', plan: p.id, title, note: String(d.get('note') || '').trim(), date: String(d.get('date') || ''), done: false, doneAt: 0 }); toast('Item added'); render(); }); },
    'plan-item-toggle': d => { const C = window.SheeshCore2, item = C?.get(d.id); if (!C || !item) return; C.finish(item, !item.done); render(); },
    'plan-task-toggle': d => { const C = window.SheeshCore2, task = C?.get(d.id); if (!C || !task) return; C.finish(task, !task.done); render(); },
    'plan-item-edit': d => { const C = window.SheeshCore2, item = C?.get(d.id); if (!C || !item) return; sheet('Edit plan item', field('Item', '<input name="title" required maxlength="140" value="' + esc(item.title) + '">') + field('Notes', '<textarea name="note" rows="2" maxlength="1000">' + esc(item.note || '') + '</textarea>') + field('Date', '<input type="date" name="date" value="' + esc(item.date || '') + '">'), f => { const x = new FormData(f), title = String(x.get('title') || '').trim(); if (!title) return false; C.update(item.id, { title, note: String(x.get('note') || ''), date: String(x.get('date') || '') }); render(); }); },
    'plan-edit': () => { const C = window.SheeshCore2, p = C?.get(state.planId); if (!C || !p) return; sheet('Edit plan', field('Name', '<input name="title" required maxlength="140" value="' + esc(p.title) + '">') + field('Description', '<textarea name="note" rows="3" maxlength="500">' + esc(p.note || '') + '</textarea>'), f => { const d = new FormData(f), title = String(d.get('title') || '').trim(); if (!title) return false; C.update(p.id, { title, note: String(d.get('note') || '') }); render(); }); },
    'plan-delete': () => { const C = window.SheeshCore2, p = C?.get(state.planId); if (!C || !p || !confirm('Delete this plan and its subpages and items?')) return; const ids = C.subtree(p.id); for (const id of ids) { C.itemsOf(id).forEach(x => C.drop(x.id)); C.list('task').filter(x => x.plan === id).forEach(x => C.drop(x.id)); } ids.reverse().forEach(id => C.drop(id)); state.planId = p.parent || ''; toast('Plan deleted'); render(); },
    'todo-edit': d => { const t = todoById(d.id); if (t) todoSheet(t); },
    'todo-toggle': d => { const t = todoById(d.id); if (t && setTodoDone(t, !t.completed)) render(); },
    'todo-delete': d => { const t = todoById(d.id); if (!t || !confirm('Delete this task?')) return; todoTrackerLink(t.id) && R()?.setTodoLink?.(todoTrackerLink(t.id).kind, todoTrackerLink(t.id).id, '', '', ''); G().linkTodo(t.id, ''); T().remove(t.id); closeSheet(); toast('Task deleted'); render(); },
    'todo-move': d => {
      const v = state.todoView, all = todos(), t = today(), open = all.filter(x => !x.completed && (v === 'today' ? core.isDate(x.due) && x.due <= t : !(core.isDate(x.due) && x.due <= t)));
      const rank = { high: 0, medium: 1, low: 2, none: 3 };
      open.sort((a, b) => (a.manualOrder ?? 1e9) - (b.manualOrder ?? 1e9) || (rank[a.priority] ?? 3) - (rank[b.priority] ?? 3) || String(a.due || '9').localeCompare(String(b.due || '9')));
      const i = open.findIndex(x => x.id === d.id), j = i + Number(d.dir); if (i < 0 || j < 0 || j >= open.length) return;
      [open[i], open[j]] = [open[j], open[i]]; open.forEach((x, n) => { if (x.manualOrder !== n) T().update(x.id, { manualOrder: n }); }); render();
    },
    'link-todo': () => {
      const g = G().get(state.goalId), linked = new Set(G().listTasks(g.id).map(t => t.todoId)), open = todos().filter(t => !linked.has(t.id));
      sheet('Link existing task', open.length ? open.slice(0, 60).map(t => `<button type="button" class="lp-pick" data-act="todo-link-do" data-id="${esc(t.id)}">${I.plus}<span>${esc(t.title)}</span><em>${t.completed ? 'done' : dueLabel(t.due)}</em></button>`).join('') : '<p class="lp-muted">Every task is already linked. Create a new one instead.</p>', null, { noSubmit: true });
    },
    'todo-link-do': d => { G().linkTodo(d.id, state.goalId); sfx.confirm(); closeSheet(); render(); },
    'gtask-toggle': d => {
      const g = G().get(state.goalId), t = G().listTasks(g.id).find(x => x.id === d.id); if (!t) return;
      if (t.todoId) { const todo = todoById(t.todoId); if (todo) { if (setTodoDone(todo, !t.done)) afterGoalWork(); return; } }
      G().upsertTask(g.id, { id: t.id, done: !t.done }); !t.done ? sfx.task() : sfx.confirm(); afterGoalWork();
    },
    'unlink-gtask': d => { const t = G().listTasks(state.goalId).find(x => x.id === d.id); if (!t) return; if (t.todoId) { G().linkTodo(t.todoId, ''); toast('Unlinked — the To-Do is kept'); } else G().removeTask(t.id); render(); },
    'add-gtask': d => sheet('Add goal task', field('Task', `<input name="title" required maxlength="160">`) + field('Due', '<input type="date" name="date">') + field('Subgoal', `<select name="sub"><option value="">None</option>${(G().get(state.goalId).subgoals || []).map(s => `<option value="${esc(s.id)}" ${s.id === d.sub ? 'selected' : ''}>${esc(s.title)}</option>`).join('')}</select>`), f => { const x = new FormData(f); if (!G().upsertTask(state.goalId, { title: x.get('title'), date: x.get('date'), subgoalId: x.get('sub') })) return false; if (d.sub) state.expanded.add(d.sub); sfx.confirm(); render(); }),
    'edit-gtask': d => { const t = G().listTasks(state.goalId).find(x => x.id === d.id); if (t) sheet('Edit task', field('Task', `<input name="title" required value="${esc(t.title)}">`) + field('Due', `<input type="date" name="date" value="${esc(t.date || '')}">`), f => { const x = new FormData(f); G().upsertTask(state.goalId, { id: t.id, title: x.get('title'), date: x.get('date') }); render(); }); },
    'add-ms': () => sheet('Add milestone', field('Milestone', '<input name="title" required maxlength="140">'), f => { if (!G().upsertMilestone(state.goalId, { title: new FormData(f).get('title') })) return false; sfx.confirm(); render(); }),
    'ms-toggle': d => { const m = (G().get(state.goalId).milestones || []).find(x => x.id === d.id); if (!m) return; G().upsertMilestone(state.goalId, { id: m.id, done: !m.done }); !m.done ? sfx.milestone() : sfx.confirm(); afterGoalWork(); },
    'ms-del': d => { G().removeMilestone(state.goalId, d.id); render(); },
    'add-sub': d => sheet('Add subgoal', field('Subgoal', '<input name="title" required maxlength="140">'), f => { const s = G().upsertSubgoal(state.goalId, { title: new FormData(f).get('title'), parentId: d.parent || '' }); if (!s) return false; if (d.parent) state.expanded.add(d.parent); sfx.confirm(); render(); }),
    'edit-sub': d => { const s = (G().get(state.goalId).subgoals || []).find(x => x.id === d.id); if (s) sheet('Rename subgoal', field('Subgoal', `<input name="title" required value="${esc(s.title)}">`), f => { G().upsertSubgoal(state.goalId, { id: s.id, title: new FormData(f).get('title') }); render(); }); },
    'sub-done': d => { const s = (G().get(state.goalId).subgoals || []).find(x => x.id === d.id); if (!s) return; G().upsertSubgoal(state.goalId, { id: s.id, done: !s.done }); !s.done ? sfx.milestone() : sfx.confirm(); afterGoalWork(); },
    'del-sub': d => { if (confirm('Delete this subgoal and its nested subgoals? Their tasks stay on the goal.')) { G().removeSubgoal(state.goalId, d.id); render(); } }
  };

  function valueSheet(h, date) {
    sheet(h.title + ' · ' + dateLabel(date), field('Amount ' + (h.unit ? '(' + h.unit + ')' : ''), `<input type="number" name="v" min="0" step="any" value="${core.habitValue(h, date) || ''}" placeholder="target ${h.target}">`) + `<p class="lp-note">Counts as done at ${h.target}${h.unit ? ' ' + esc(h.unit) : ''}. Enter 0 to clear.</p>`, f => {
      const v = Number(new FormData(f).get('v')) || 0, done = v >= Number(h.target || 1);
      H().setState(h.id, date, v <= 0 ? 'unmarked' : done ? 'complete' : 'incomplete', v);
      if (done) sfx.habit(); render();
    });
  }

  /* --------------------------------------------------------------- gestures */
  /* Swipe a habit card: right = complete, left = explicitly incomplete. The card
     follows the thumb, arms the matching side, and snaps back if released short.
     A long press on a To-do lifts the card out of the list; the remaining cards
     reflow live through a placeholder and animate with the FLIP technique. */
  function wireGestures() {
    const page = root.querySelector('.lp-page');
    if (!page) return;
    const still = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;

    page.querySelectorAll('.lp-swipe').forEach(box => {
      const card = box.querySelector('.lp-swipe-card');
      let start = null;
      card.addEventListener('pointerdown', e => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        start = { x: e.clientX, y: e.clientY, id: e.pointerId, moved: false };
        try { card.setPointerCapture(e.pointerId); } catch (_) {}
        card.classList.add('dragging');
      });
      card.addEventListener('pointermove', e => {
        if (!start || e.pointerId !== start.id) return;
        const dx = e.clientX - start.x, dy = e.clientY - start.y;
        if (!start.moved) {
          if (Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx)) { start.cancel = true; return; }
          if (Math.abs(dx) < 8) return;
          start.moved = true;
        }
        if (start.cancel) return;
        const clamped = Math.max(-132, Math.min(132, dx));
        card.style.transform = `translateX(${clamped}px)`;
        box.classList.toggle('armed-complete', clamped > 60);
        box.classList.toggle('armed-incomplete', clamped < -60);
        e.preventDefault();
      }, { passive: false });
      const finish = (e, cancel) => {
        if (!start || e.pointerId !== start.id) return;
        const dx = e.clientX - start.x, moved = start.moved && !start.cancel;
        card.classList.remove('dragging');
        card.style.transform = '';
        box.classList.remove('armed-complete', 'armed-incomplete');
        start = null;
        if (!moved || cancel) return;
        box.dataset.swiped = '1';
        setTimeout(() => { delete box.dataset.swiped; }, 400);
        const h = H().get(box.dataset.habit);
        if (!h) return;
        if (dx > 60) setHabitState(h, today(), 'complete');
        else if (dx < -60) setHabitState(h, today(), 'incomplete');
      };
      card.addEventListener('pointerup', e => finish(e, false));
      card.addEventListener('pointercancel', e => finish(e, true));
    });

    const list = page.querySelector('.lp-drag-list');
    if (list) list.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const row = e.target.closest('.lp-drag-item');
      if (!row || press) return;
      press = { row, x: e.clientX, y: e.clientY, id: e.pointerId, drag: null };
      press.timer = setTimeout(liftDrag, still() ? 420 : 300);
    });
  }

  /* Drag state lives at module scope so the window listeners are bound once and a
     re-render can never leave a second handler behind. */
  let press = null;

  /** A re-render replaces the rows under a drag; drop the drag instead of leaving ghosts. */
  function cancelDrag() {
    if (!press) return;
    clearTimeout(press.timer);
    const { row, drag } = press;
    press = null;
    if (!drag) return;
    row.classList.remove('lp-dragging');
    row.removeAttribute('style');
    if (drag.placeholder.parentNode) drag.placeholder.remove();
  }
  const still = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  const dragRows = () => [...root.querySelectorAll('.lp-drag-item')];

  function liftDrag() {
    if (!press) return;
    const { row } = press;
    const rect = row.getBoundingClientRect();
    const placeholder = document.createElement('div');
    placeholder.className = 'lp-drag-placeholder';
    placeholder.style.height = rect.height + 'px';
    row.after(placeholder);
    row.classList.add('lp-dragging');
    Object.assign(row.style, { position: 'fixed', left: rect.left + 'px', top: rect.top + 'px', width: rect.width + 'px', zIndex: 60, pointerEvents: 'none', margin: '0' });
    press.drag = { placeholder, offset: press.y - rect.top, startY: rect.top };
    try { navigator.vibrate?.(12); } catch (_) {}
  }

  function dragTarget(y) {
    const others = dragRows().filter(r => r !== press?.row);
    for (const other of others) {
      const r = other.getBoundingClientRect();
      if (y < r.top + r.height / 2) return { before: other };
    }
    const last = others[others.length - 1];
    return last ? { after: last } : null;
  }

  function flipRows(move) {
    const before = new Map(dragRows().map(r => [r, r.getBoundingClientRect().top]));
    move();
    if (still()) return;
    dragRows().forEach(r => {
      if (r === press?.row) return;
      const prev = before.get(r); if (prev == null) return;
      const dy = prev - r.getBoundingClientRect().top;
      if (!dy) return;
      r.style.transition = 'none';
      r.style.transform = `translateY(${dy}px)`;
      requestAnimationFrame(() => { r.style.transition = 'transform .22s cubic-bezier(.22,.8,.3,1)'; r.style.transform = ''; });
    });
  }

  window.addEventListener('pointermove', e => {
    if (!press) return;
    if (!press.drag) {
      if (Math.abs(e.clientY - press.y) > 10 || Math.abs(e.clientX - press.x) > 10) { clearTimeout(press.timer); press = null; }
      return;
    }
    press.row.style.transform = `translateY(${e.clientY - press.drag.offset - press.drag.startY}px)`;
    const target = dragTarget(e.clientY);
    if (!target) return;
    const { placeholder } = press.drag;
    if (target.before && target.before.previousElementSibling !== placeholder) flipRows(() => target.before.before(placeholder));
    else if (target.after && target.after.nextElementSibling !== placeholder) flipRows(() => target.after.after(placeholder));
  }, { passive: true });

  function dropDrag() {
    if (!press) return;
    clearTimeout(press.timer);
    if (!press.drag) { press = null; return; }
    const { row, drag } = press;
    const placeholder = drag.placeholder;
    row.classList.remove('lp-dragging');
    row.removeAttribute('style');
    if (placeholder.parentNode) placeholder.replaceWith(row);
    const order = dragRows().map(r => r.dataset.todo);
    order.forEach((id, n) => { const t = todoById(id); if (t && t.manualOrder !== n) T().update(id, { manualOrder: n }); });
    press = null;
    sfx.confirm();
    render();
  }
  window.addEventListener('pointerup', dropDrag);
  window.addEventListener('pointercancel', dropDrag);

  root.addEventListener('click', e => {
    const swiped = e.target.closest('.lp-swipe');
    if (swiped && swiped.dataset.swiped === '1') { delete swiped.dataset.swiped; return; }
    const el = e.target.closest('[data-act]'); if (!el || !root.contains(el)) return;
    const fn = A[el.dataset.act]; if (!fn) return;
    if (el.classList.contains('lp-check')) { el.classList.add('pop'); }
    try { fn(el.dataset, e); } catch (error) { console.error('Lyf Pro action failed', el.dataset.act, error); toast('That did not work. Nothing was lost.', 'warn'); }
  });

  /* -------------------------------------------------------------- lifecycle */
  function back(forceRender) {
    if (sheetEl) { closeSheet(); return true; }
    if (state.goalId || state.habitId) { const prev = state.stack.pop(); state.goalId = prev?.g || ''; state.habitId = prev?.h || ''; if (prev?.t) state.tab = prev.t; render(); return true; }
    if (forceRender) render();
    return false;
  }
  function open() { state.open = true; root.classList.remove('hidden'); render(); ensureSharedStores(()=>{if(state.open){render();migrateLegacy(true)}}); }
  function close() { state.open = false; closeSheet(); }
  let raf = 0;
  /* A background data change must not yank the rows out from under a finger: while a drag is
     running the re-render waits, and dropDrag() renders once when the card lands. */
  window.addEventListener('shytphone-data-changed', () => { if (!state.open || sheetEl || raf || press) return; raf = requestAnimationFrame(() => { raf = 0; if (press) return; render(); }); });
  /* Compose: opened by the To-do widget's (+) button. It lands on the To-do screen and opens the
     real new-task sheet, so a widget tap never dumps the user on a list without a composer. */
  function compose(kind) {
    if (kind !== 'todo') return false;
    state.tab = 'todo'; state.goalId = state.habitId = ''; render();
    setTimeout(() => A['new-todo']?.({}), 60);
    return true;
  }
  window.SheeshLyfPro = {
    open, close, compose,
    back: () => back(false),
    show: tab => { if (['todo', 'calendar', 'habits', 'goals', 'insights', 'plans', 'tasks', 'today', 'tracker'].includes(tab)) { state.tab = tab; state.goalId = state.habitId = ''; render(); } }
  };
})();
