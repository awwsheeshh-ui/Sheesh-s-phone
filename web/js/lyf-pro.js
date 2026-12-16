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
  // Swipe gestures (Interaction Preferences). Stored with the other Lyf Pro prefs: per user, backed up, survives restarts.
  const SWIPE_ACTIONS = { complete: 'Mark complete', incomplete: 'Mark incomplete', toggle: 'Toggle complete / incomplete', none: 'Do nothing' };
  const swipeCfg = () => { const w = prefs.swipe || {}; return { todo: w.todo !== false, habit: w.habit !== false, goal: w.goal !== false, right: SWIPE_ACTIONS[w.right] ? w.right : 'complete', left: SWIPE_ACTIONS[w.left] ? w.left : 'incomplete' }; };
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
  const state = { flash: null, insight: 'overview', tab: 'todo', goalId: '', habitId: '', goalPane: 'overview', planId: '', todoView: 'today', period: 30, open: false, stack: [], expanded: new Set(), toast: '', calOffset: 0 };
  let sheetEl = null;


  /* ------------------------------------------------------------- reorder ----
   * A long press lifts the card out of the list: it follows the finger with its own
   * elevation, a placeholder holds its slot, the other cards reflow as it passes them
   * (FLIP, not on release), and the new order is saved when it lands. */
  let press = null;
  const still = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  const dragRows = () => [...root.querySelectorAll('.lp-drag-item')];

  /** A re-render replaces the rows under a drag; drop it instead of leaving ghosts behind. */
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

  function liftDrag() {
    if (!press) return;
    const { row } = press;
    const rect = row.getBoundingClientRect();
    const placeholder = document.createElement('div');
    placeholder.className = 'lp-drag-placeholder';
    placeholder.style.height = (rect.height || 64) + 'px';
    row.after(placeholder);
    row.classList.add('lp-dragging');
    Object.assign(row.style, { position: 'fixed', left: rect.left + 'px', top: rect.top + 'px', width: (rect.width || 320) + 'px', zIndex: 60, pointerEvents: 'none', margin: '0' });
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
  window.addEventListener('pointerup', dropDrag);
  window.addEventListener('pointercancel', dropDrag);

  /** Bound after every render: the rows are new each time, the window listeners are not. */
  function wireDrag() {
    const list = root.querySelector('.lp-drag-list');
    if (!list) return;
    list.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const row = e.target.closest('.lp-drag-item');
      if (!row || press) return;
      press = { row, x: e.clientX, y: e.clientY, id: e.pointerId, drag: null };
      press.timer = setTimeout(liftDrag, still() ? 420 : 300);
    });
  }

  function toast(message, kind = '', action) {
    const el = document.createElement('div');
    el.className = 'lp-toast ' + kind; el.setAttribute('role', 'status');
    const msg = document.createElement('span'); msg.textContent = message; el.appendChild(msg);
    if (action && action.fn) {   // e.g. Undo after a swipe
      const b = document.createElement('button'); b.type = 'button'; b.className = 'lp-toast-act'; b.textContent = action.label || 'Undo';
      b.addEventListener('click', ev => { ev.stopPropagation(); el.remove(); action.fn(); }); el.appendChild(b);
    }
    root.appendChild(el); const life = action ? 5000 : 2200; setTimeout(() => el.classList.add('out'), life); setTimeout(() => el.remove(), life + 400);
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
  const settingsBtn = () => `<button class="lp-icon-btn" data-act="settings" aria-label="Lyf Pro settings">${ic('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>')}</button>`;
  const soundBtn = () => settingsBtn();
  const closeBtn = () => `<button class="lp-icon-btn" data-act="exit" aria-label="Close Lyf Pro">${ic('<path d="M6 6l12 12M18 6 6 18"/>')}</button>`;

  /* A habit day has three answers: complete, explicitly incomplete, or unmarked.
     Unmarked is not a failure hiding in the data — it is its own saved state. */
  const MISS_ICON = ic('<path d="M6 6l12 12M18 6 6 18"/>');
  function habitRow(h, compact) {
    const t = today(), sched = core.habitScheduled(h, t), state = core.habitState(h, t), s = stats(h);
    const boolean = !h.trackType || h.trackType === 'boolean';
    const mark = state === 'complete' ? I.check : state === 'incomplete' ? MISS_ICON : '';
    const status = state === 'complete' ? 'Completed today' : state === 'incomplete' ? 'Marked incomplete' : (sched ? 'Not marked yet' : 'Not scheduled today');
    return swipeRow('habit', h.id, state === 'complete', `<div class="lp-row ${state === 'complete' ? 'is-done' : ''} ${state === 'incomplete' ? 'is-missed' : ''}" data-state="${state}" style="--accent:${esc(h.color || COLORS[0])}">
      <button class="lp-check ${state === 'complete' ? 'on' : ''} ${state === 'incomplete' ? 'no' : ''}" data-act="habit-today" data-id="${esc(h.id)}" aria-label="${status}: ${esc(h.title)}" ${sched || state !== 'unmarked' ? '' : 'disabled'}>${boolean ? mark : (mark || '<b>' + core.habitValue(h, t) + '</b>')}</button>
      <button class="lp-row-main" data-act="open-habit" data-id="${esc(h.id)}"><strong>${esc(h.icon || '')} ${esc(h.title)}</strong><small>${sched && !boolean ? core.habitValue(h, t) + ' / ' + h.target + ' ' + esc(h.unit || '') + ' · ' : ''}${status} · ${s.streak ? I.flame + ' ' + s.streak + ' streak' : 'No streak yet'}</small></button>
      ${compact ? '' : `<span class="lp-pill ${state}">${s.consistency == null ? '—' : s.consistency + '%'}</span>`}</div>`, 'habit');
  }
  const todoRow = (t, opts = {}) => swipeRow('todo', t.id, !!t.completed, todoRowPlain(t, opts));
  function todoRowPlain(t, opts = {}) {
    const g = opts.goalTitle ? '' : '';
    return `<div class="lp-row ${t.completed ? 'is-done' : ''} ${opts.drag ? 'lp-drag-item' : ''}" ${opts.drag ? `data-todo="${esc(t.id)}"` : ''}">
      <button class="lp-check sq ${t.completed ? 'on' : ''}" data-act="todo-toggle" data-id="${esc(t.id)}" aria-label="${t.completed ? 'Reopen' : 'Complete'} ${esc(t.title)}">${I.check}</button>
      <button class="lp-row-main" data-act="todo-edit" data-id="${esc(t.id)}"><strong>${esc(t.title || 'Untitled')}</strong><small>${t.completed ? 'Done' : dueLabel(t.due)}${t.priority && t.priority !== 'none' ? ' · ' + esc(t.priority) : ''}${(t.subtasks || []).length ? ' · ' + t.subtasks.filter(s => s.done).length + '/' + t.subtasks.length : ''}</small></button>${g}
      ${opts.order ? `<span class="lp-grip" aria-hidden="true"><i></i><i></i><i></i></span>` : ''}</div>`;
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
  const goalCard = g => swipeRow('goal', g.id, !!g.done, goalCardPlain(g), 'card');
  function goalCardPlain(g) {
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
    const legend = `<div class="lp-legend" aria-label="Habit states"><span><i class="lp-dot complete"></i>Complete</span><span><i class="lp-dot incomplete"></i>Incomplete</span><span><i class="lp-dot unmarked"></i>Unmarked</span></div>`;
    return head('Habits', due.filter(h => core.habitDone(h, t)).length + ' of ' + due.length + ' done today', soundBtn() + closeBtn()) + legend +
      (hs.length ? hs.map(h => habitRow(h)).join('') : empty('Build a routine', 'Habits are tracked against their real schedule, so consistency and streaks stay honest.', '<button class="lp-btn" data-act="new-habit">Create a habit</button>'));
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

  /* ================================================================= insights */
  /*
   * Insights is an analytics dashboard over the same stores the rest of Lyf Pro
   * uses. All numbers come from SheeshLyfProCore.insights.buildInsights (pure,
   * unit-tested). This section only draws: dependency-free inline SVG + CSS
   * animation. Motion plays when Insights is entered or the range/category
   * changes — never on a background data refresh (`ins.play` is consumed by the
   * render that uses it) — and is replaced by the final state when the user
   * prefers reduced motion.
   */
  const INS = core.insights;
  const ins = { range: 30, cat: 'all', goal: 'all', sel: {}, play: { all: true }, shown: false, tweens: [] };
  let insModel = null, storesReady = false, lastInsightsKey = '';
  const reduceMotion = () => { try { return !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches; } catch (_) { return false; } };
  const CAT_CLASS = { task: 'c-task', habit: 'c-habit', syllabus: 'c-syl', goal: 'c-goal' };
  const CAT_NAME = INS.CAT_LABEL, CAT_SHORT = { ...INS.CAT_LABEL, goal: 'Goals' };
  const fmtD = s => { if (!core.isDate(s)) return ''; const d = new Date(s + 'T12:00:00'); return d.toLocaleDateString([], d.getFullYear() === new Date().getFullYear() ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' }); };
  const fmtRange = (a, b) => a === b ? fmtD(a) : fmtD(a) + ' – ' + fmtD(b);
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  const rangeName = r => r.all ? 'all time' : (r.requestedDays + ' days');

  function readTrackerDb() { try { const db = JSON.parse(localStorage.getItem(scope + 'progress-records-v1') || '{}'); return db && typeof db === 'object' ? db : {}; } catch (_) { return {}; } }
  function buildInsightsModel() {
    const gs = goals();
    const goalTasks = gs.flatMap(g => (G()?.listTasks?.(g.id) || []).map(t => ({ ...t, goalId: g.id })));
    const input = { today: today(), range: ins.range, todos: todos(), habits: habits(), goals: gs, goalTasks, trackerGroups: tree(), trackerEvents: INS.trackerEventsFromDb(readTrackerDb()) };
    let model = core.insights.buildInsights(input);
    if (!model.ranges.includes(model.range.key)) { ins.range = model.ranges.includes(30) ? 30 : 7; model = core.insights.buildInsights({ ...input, range: ins.range }); }
    return model;
  }

  /* ---- chart primitives ---- */
  const niceAxis = max => {
    if (max <= 4) { const top = max <= 2 ? 2 : 4; return { top, step: top <= 2 ? 1 : 1 }; }
    const raw = max / 4, mag = Math.pow(10, Math.floor(Math.log10(raw))), step = [1, 2, 5, 10].map(m => m * mag).find(s => s >= raw);
    return { top: step * Math.ceil(max / step), step };
  };
  const CH = { W: 320, pl: 34, pr: 10, pt: 12, pb: 28 };
  function plot(H, axis, yLabel, tickFmt = v => v) {
    const w = CH.W - CH.pl - CH.pr, h = H - CH.pt - CH.pb;
    const X = (i, n) => CH.pl + (n <= 1 ? w / 2 : i * w / (n - 1)), Y = v => CH.pt + h - (Math.max(0, Math.min(axis.top, v)) / axis.top) * h;
    const grid = []; for (let v = 0; v <= axis.top + 1e-9; v += axis.step) grid.push(`<line class="ins-grid" x1="${CH.pl}" x2="${CH.W - CH.pr}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}"/><text class="ins-tick" x="${CH.pl - 6}" y="${(Y(v) + 3.5).toFixed(1)}" text-anchor="end">${esc(tickFmt(v))}</text>`);
    const title = !yLabel ? '' : `<text class="ins-axis-t" transform="translate(9 ${(CH.pt + h / 2).toFixed(0)}) rotate(-90)" text-anchor="middle">${esc(yLabel)}</text>`;
    return { w, h, X, Y, base: CH.pt + h, html: grid.join('') + title };
  }
  function xLabels(items, labelOf, band) {
    const n = items.length, every = Math.max(1, Math.ceil(n / 4)), out = [];
    items.forEach((it, i) => { if (i % every === 0 || (i === n - 1 && n > 1 && i % every >= every * 0.8)) { out.push(`<text class="ins-tick" x="${it.x.toFixed(1)}" y="${CH.pt + band + 16}" text-anchor="${i === 0 && n > 1 ? 'start' : i === n - 1 && n > 1 ? 'end' : 'middle'}">${esc(labelOf(i))}</text>`); } });
    return out.join('');
  }
  const bucketLabel = b => (b.from === b.to ? fmtD(b.from) : fmtD(b.from) + '–' + fmtD(b.to));
  const hit = (chart, i, label, inner) => `<g class="ins-pt ${ins.sel[chart] != null && String(ins.sel[chart]) === String(i) ? 'sel' : ''}" data-act="ins-pt" data-chart="${chart}" data-i="${esc(i)}" tabindex="0" role="button" aria-label="${esc(label)}">${inner}</g>`;
  const tipBox = (chart, text) => `<div class="ins-tip" data-tip="${chart}" aria-live="polite">${text}</div>`;
  const legendItem = (cat, text) => `<span class="ins-lg ${CAT_CLASS[cat]}"><svg viewBox="0 0 14 14" aria-hidden="true"><rect width="14" height="14" rx="3" fill="url(#ins-p-${cat})"/></svg>${esc(text || CAT_NAME[cat])}</span>`;
  const chartEmpty = (title, text) => `<div class="ins-empty"><svg viewBox="0 0 120 36" aria-hidden="true"><path d="M2 30h116" class="ins-empty-base"/><path d="M2 30 L118 30" class="ins-empty-dash"/></svg><strong>${esc(title)}</strong><p>${esc(text)}</p></div>`;
  const secHead = (title, sub, extra = '') => `<div class="ins-h"><div><h2>${esc(title)}</h2><small>${esc(sub)}</small></div>${extra}</div>`;
  const patternDefs = () => `<svg class="ins-defs" width="0" height="0" aria-hidden="true" focusable="false"><defs>
    <pattern id="ins-p-task" width="6" height="6" patternUnits="userSpaceOnUse"><rect width="6" height="6" style="fill:var(--ins-task)"/></pattern>
    <pattern id="ins-p-habit" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" style="fill:var(--ins-habit)"/><rect width="2.4" height="6" style="fill:var(--ins-pat)"/></pattern>
    <pattern id="ins-p-syllabus" width="6" height="6" patternUnits="userSpaceOnUse"><rect width="6" height="6" style="fill:var(--ins-syl)"/><circle cx="3" cy="3" r="1.3" style="fill:var(--ins-pat)"/></pattern>
    <pattern id="ins-p-goal" width="6" height="6" patternUnits="userSpaceOnUse"><rect width="6" height="6" style="fill:var(--ins-goal)"/><path d="M0 0L6 6M6 0L0 6" style="stroke:var(--ins-pat);stroke-width:1"/></pattern>
    <pattern id="ins-p-good" width="6" height="6" patternUnits="userSpaceOnUse"><rect width="6" height="6" style="fill:var(--ins-task)"/></pattern>
    <pattern id="ins-p-late" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" style="fill:var(--ins-goal)"/><rect width="2.4" height="6" style="fill:var(--ins-pat)"/></pattern>
    <pattern id="ins-p-bad" width="6" height="6" patternUnits="userSpaceOnUse"><rect width="6" height="6" style="fill:var(--ins-bad)"/><path d="M0 0L6 6M6 0L0 6" style="stroke:var(--ins-pat);stroke-width:1"/></pattern>
    <pattern id="ins-p-open" width="6" height="6" patternUnits="userSpaceOnUse"><rect width="6" height="6" style="fill:var(--ins-syl)"/><circle cx="3" cy="3" r="1.3" style="fill:var(--ins-pat)"/></pattern>
    <pattern id="ins-p-none" width="6" height="6" patternUnits="userSpaceOnUse"><rect width="6" height="6" style="fill:var(--ins-mute)"/></pattern>
  </defs></svg>`;

  /* ---- 1. overview ---- */
  function deltaChip(d, range, label) {
    if (range.all) return `<span class="ins-delta none" title="Comparison needs a fixed range">No comparison for all time</span>`;
    if (!d.available) return `<span class="ins-delta none" title="${esc(d.reason)}">Not enough data yet</span>`;
    const arrow = d.direction === 'up' ? '▲' : d.direction === 'down' ? '▼' : '＝', sign = d.diff > 0 ? '+' : d.diff < 0 ? '−' : '±';
    const text = d.direction === 'flat' ? 'No change' : arrow + ' ' + sign + Math.abs(d.diff) + d.unit;
    return `<span class="ins-delta ${d.direction}" title="${esc(label)}"><b>${text}</b> vs ${esc(label)}</span>`;
  }
  function metricCard(key, label, value, suffix, sub, chip, barPct, wide) {
    const has = value != null;
    return `<article class="ins-metric ${wide ? 'wide' : ''}" style="--d:${['goals', 'habits', 'tasks', 'syllabus', 'streaks'].indexOf(key) * 70}ms"><small class="ins-m-l">${esc(label)}</small>
      <b class="ins-m-v" ${has ? `data-count="${value}" data-suffix="${suffix}"` : ''} aria-label="${has ? value + (suffix === '%' ? ' percent' : '') : 'no data'}">${has ? value + suffix : '—'}</b>
      ${barPct != null ? `<span class="ins-bar" role="img" aria-label="${barPct}% filled"><i style="--w:${barPct}%"></i></span>` : ''}
      <span class="ins-m-s">${sub}</span>${chip}</article>`;
  }
  function overview(m) {
    const r = m.range, mt = m.metrics, prevLbl = m.prevPeriod ? fmtRange(m.prevPeriod.from, m.prevPeriod.to) : '';
    const prevEnd = m.prevPeriod ? 'end of ' + fmtD(m.prevPeriod.to) : '';
    const s = mt.streaks;
    return `<section class="ins-metrics" aria-label="Key metrics for ${esc(fmtRange(r.from, r.to))}">
      ${metricCard('goals', 'Goal progress', mt.goals.value, '%', mt.goals.count ? 'Average of ' + plural(mt.goals.count, 'goal') : 'No goals yet', deltaChip(mt.goals.delta, r, prevEnd), mt.goals.value)}
      ${metricCard('habits', 'Habit consistency', mt.habits.value, '%', mt.habits.scheduled ? mt.habits.completed + ' of ' + plural(mt.habits.scheduled, 'scheduled day') + ' done' : 'No scheduled days in this period', deltaChip(mt.habits.delta, r, prevLbl), mt.habits.value)}
      ${metricCard('tasks', 'Tasks completed', mt.tasks.value, '', fmtRange(r.from, r.to), deltaChip(mt.tasks.delta, r, prevLbl), null)}
      ${metricCard('syllabus', 'Syllabus', mt.syllabus.total ? mt.syllabus.value : null, '%', mt.syllabus.total ? mt.syllabus.done + '/' + mt.syllabus.total + ' chapters · ' + mt.syllabus.inRange + ' dated this period' : 'No Tracker chapters yet', deltaChip(mt.syllabus.delta, r, prevLbl), mt.syllabus.total ? mt.syllabus.value : null)}
      ${metricCard('streaks', 'Active streak', s.habit ? s.habit.streak : (m.habits.rows.length ? 0 : null), s.habit ? (s.habit.streak === 1 ? ' day' : ' in a row') : '', (s.habit ? esc(s.habit.title) + ' · ' : '') + (s.bestEver ? 'best ever ' + s.bestEver + '<br>' : '') + '★ ' + s.achievements + ' achievement' + (s.achievements === 1 ? '' : 's') + ' this period · ' + s.achievementsTotal + ' total', deltaChip(s.achievementsDelta, r, prevLbl), null, true)}
    </section>`;
  }

  /* ---- 2. activity trend ---- */
  function activityChart(m, play) {
    const a = m.activity, cat = ins.cat === 'all' || a.cats.includes(ins.cat) ? ins.cat : 'all', bk = a.buckets, n = bk.length;
    if (!a.cats.length) return chartEmpty('No dated activity yet', 'Completed To-Dos, habit check-ins, Tracker chapters and goal milestones appear here day by day.');
    const val = b => cat === 'all' ? b.total : b[cat], max = Math.max(1, ...bk.map(val)), axis = niceAxis(max), H = 190;
    const p = plot(H, axis, a.bucketSize > 1 ? 'Completed per week' : 'Completed per day');
    const band = p.w / n, bw = Math.max(3, Math.min(26, band * 0.68));
    const items = bk.map((b, i) => ({ x: CH.pl + band * i + band / 2 }));
    let body = '';
    if (cat === 'all') {
      body = bk.map((b, i) => {
        let y = p.base, segs = '';
        for (const c of INS.CATS) { const h = (b[c] / axis.top) * p.h; if (!b[c]) continue; y -= h; segs += `<rect class="ins-seg" x="${(items[i].x - bw / 2).toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(1, h).toFixed(1)}" fill="url(#ins-p-${c})"/>`; }
        return hit('activity', i, bucketLabel(b) + ': ' + b.total + ' completed', `<rect class="ins-hit" x="${(items[i].x - band / 2).toFixed(1)}" y="${CH.pt}" width="${band.toFixed(1)}" height="${p.h}"/><g class="ins-bar-g" style="--i:${i};--n:${n}">${segs}</g>`);
      }).join('');
    } else {
      const pts = bk.map((b, i) => [items[i].x, p.Y(val(b))]), line = pts.map((q, i) => (i ? 'L' : 'M') + q[0].toFixed(1) + ' ' + q[1].toFixed(1)).join(' ');
      body = `<path class="ins-area ${CAT_CLASS[cat]}" d="${line} L${pts[n - 1][0].toFixed(1)} ${p.base} L${pts[0][0].toFixed(1)} ${p.base}Z"/><path class="ins-line ${CAT_CLASS[cat]}" d="${line}" pathLength="1"/>` +
        bk.map((b, i) => hit('activity', i, bucketLabel(b) + ': ' + val(b) + ' ' + CAT_NAME[cat], `<circle class="ins-hit" cx="${pts[i][0].toFixed(1)}" cy="${pts[i][1].toFixed(1)}" r="14"/><circle class="ins-dot ${CAT_CLASS[cat]}" cx="${pts[i][0].toFixed(1)}" cy="${pts[i][1].toFixed(1)}" r="3.4" style="--i:${i}"/>`)).join('');
    }
    const chips = ['all', ...a.cats].map(c => `<button class="${cat === c ? 'on' : ''}" data-act="ins-cat" data-v="${c}" aria-pressed="${cat === c}">${c === 'all' ? 'All' : CAT_SHORT[c]}</button>`).join('');
    const legend = (cat === 'all' ? a.cats : [cat]).map(c => legendItem(c, CAT_NAME[c] + ' · ' + a.totals[c])).join('');
    const sel = ins.sel.activity;
    return `<div class="lp-seg sm ins-chips" role="group" aria-label="Activity category">${chips}</div>
      <svg class="ins-svg" viewBox="0 0 ${CH.W} ${H}" role="group" aria-label="${esc((cat === 'all' ? 'All activity' : CAT_NAME[cat]) + ' ' + (a.bucketSize > 1 ? 'per week' : 'per day') + ', ' + fmtRange(m.range.from, m.range.to))}">${p.html}${body}${xLabels(items, i => bucketLabel(bk[i]).split('–')[0], p.h)}</svg>
      <div class="ins-legend">${legend}</div>${tipBox('activity', sel != null && bk[sel] ? activityTip(bk[sel], cat) : `<b>${a.total}</b> completed in ${esc(fmtRange(m.range.from, m.range.to))} · tap a ${a.bucketSize > 1 ? 'bar for that week' : 'bar for that day'}`)}`;
  }
  function activityTip(b, cat) {
    const parts = (cat === 'all' ? INS.CATS : [cat]).map(c => `${CAT_NAME[c]} <b>${b[c]}</b>`).join(' · ');
    return `<b>${esc(bucketLabel(b))}</b> — ${parts}${cat === 'all' ? ' · Total <b>' + b.total + '</b>' : ''}`;
  }

  /* ---- 3. heatmap ---- */
  function heatmap(m) {
    const h = m.heat, weeks = []; for (let i = 0; i < h.cells.length; i += 7) weeks.push(h.cells.slice(i, i + 7));
    if (!m.activity.cats.length) return chartEmpty('No activity recorded yet', 'Each day lights up as you complete To-Dos, habits, Tracker chapters or goal milestones.');
    const big = weeks.length <= 14, months = weeks.map((w, i) => { const mo = new Date(w[0].date + 'T12:00:00').getMonth(), pm = i ? new Date(weeks[i - 1][0].date + 'T12:00:00').getMonth() : -1; return mo !== pm ? new Date(w[0].date + 'T12:00:00').toLocaleDateString([], { month: 'short' }) : ''; });
    const cols = weeks.map((w, wi) => `<span class="ins-hw" style="--w:${wi}"><i class="ins-hm">${esc(months[wi])}</i>${w.map(c => `<button class="ins-hc l${c.level} ${c.inRange ? '' : 'out'} ${c.date === m.today ? 'today' : ''} ${ins.sel.day === c.date ? 'sel' : ''}" data-act="ins-day" data-date="${c.date}" aria-label="${esc(fmtD(c.date) + ': ' + c.total + ' completed' + (c.inRange ? '' : ' (outside selected range)'))}" aria-pressed="${ins.sel.day === c.date}">${big && c.total ? c.total : ''}</button>`).join('')}</span>`).join('');
    const th = h.thresholds.map(t => `<span class="ins-hl"><i class="ins-hc l${t.level}"></i>${t.max == null ? (t.level === 0 ? '0' : '—') : t.min === t.max ? t.min : t.min + '–' + t.max}</span>`).join('');
    const sel = ins.sel.day && h.cells.find(c => c.date === ins.sel.day);
    return `<div class="ins-heat-wrap"><span class="ins-hd" aria-hidden="true"><i></i><i></i><i>M</i><i></i><i>W</i><i></i><i>F</i><i></i></span><div class="ins-heat" style="--cols:${weeks.length}">${cols}</div></div>
      <div class="ins-legend ins-hlegend"><span class="ins-hl-t">Less</span>${th}<span class="ins-hl-t">More</span></div>
      <small class="ins-cap"><b>${h.activeDays}</b> active ${h.activeDays === 1 ? 'day' : 'days'} in ${esc(fmtRange(m.range.from, m.range.to))} · each square = items completed that day (numbers shown in the legend)</small>${tipBox('day', sel ? dayTip(sel) : 'Tap a day to see what was completed.')}`;
  }
  const dayTip = c => `<b>${esc(fmtD(c.date))}</b> — ${c.total ? INS.CATS.filter(k => c[k]).map(k => CAT_NAME[k] + ' <b>' + c[k] + '</b>').join(' · ') : 'no recorded activity'}`;

  /* ---- 4. goals ---- */
  const DASH = ['', '6 4', '2 4', '10 3 2 3', '1 5', '8 4 2 4'];
  const goalColor = (g, i) => (g.color || COLORS[i % COLORS.length]);
  function goalsChart(m) {
    const gi = m.goals, withTrend = gi.rows.filter(r => r.hasTrend);
    if (!gi.rows.length) return chartEmpty('No goals yet', 'Create a goal and its progress history will be charted here.');
    if (!withTrend.length) return chartEmpty('Progress history is still building', `A line needs at least two recorded progress changes. ${plural(gi.rows.length, 'goal')} so far — complete milestones, tasks or Tracker chapters to start the trend.`);
    const chosen = ins.goal !== 'all' && withTrend.some(r => r.id === ins.goal) ? ins.goal : 'all', shown = (chosen === 'all' ? withTrend.slice(0, 6) : withTrend.filter(r => r.id === chosen));
    const n = shown[0].series.length, H = 190, p = plot(H, { top: 100, step: 25 }, '', v => v + '%');
    const xs = shown[0].series.map((s, i) => ({ x: p.X(i, n) }));
    const draw = shown.map((r, k) => {
      const idx = withTrend.indexOf(r), col = goalColor(r, idx), pts = r.series.map((s, i) => s.value == null ? null : [xs[i].x, p.Y(s.value), s.value, s]);
      const segs = pts.filter(Boolean); if (!segs.length) return '';
      const line = segs.map((q, i) => (i ? 'L' : 'M') + q[0].toFixed(1) + ' ' + q[1].toFixed(1)).join(' ');
      const area = shown.length === 1 ? `<path class="ins-area" style="fill:${col}" d="${line} L${segs[segs.length - 1][0].toFixed(1)} ${p.base} L${segs[0][0].toFixed(1)} ${p.base}Z"/>` : '';
      const dash = DASH[idx % DASH.length];
      return area + `<path class="ins-line ${dash ? 'dashed' : ''}" style="stroke:${col}" ${dash ? `stroke-dasharray="${dash}"` : 'pathLength="1"'} d="${line}"/>` +
        (shown.length === 1 || n <= 12 ? segs.map(q => hit('goals', pts.indexOf(q) + ':' + r.id, `${r.title} ${q[3].to ? fmtD(q[3].to) : ''}: ${q[2]}%`, `<circle class="ins-hit" cx="${q[0].toFixed(1)}" cy="${q[1].toFixed(1)}" r="12"/><circle class="ins-dot" style="fill:${col};--i:${pts.indexOf(q)}" cx="${q[0].toFixed(1)}" cy="${q[1].toFixed(1)}" r="3.2"/>`)).join('') : '');
    }).join('');
    const chips = `<button class="${chosen === 'all' ? 'on' : ''}" data-act="ins-goal" data-id="all" aria-pressed="${chosen === 'all'}">All goals</button>` + withTrend.map((r, i) => `<button class="${chosen === r.id ? 'on' : ''}" data-act="ins-goal" data-id="${esc(r.id)}" aria-pressed="${chosen === r.id}"><svg viewBox="0 0 22 6" aria-hidden="true"><path d="M1 3h20" stroke="${goalColor(r, i)}" stroke-width="2.4" stroke-dasharray="${DASH[i % DASH.length]}" stroke-linecap="round"/></svg>${esc(r.title)}</button>`).join('');
    const selKey = ins.sel.goals, tip = selKey && typeof selKey === 'string' ? goalTip(m, selKey) : '';
    const missing = gi.rows.length - withTrend.length;
    return `<div class="ins-scroll-chips" role="group" aria-label="Goal to inspect">${chips}</div>
      <svg class="ins-svg" viewBox="0 0 ${CH.W} ${H}" role="group" aria-label="Goal progress over time, ${esc(fmtRange(m.range.from, m.range.to))}">${p.html}${draw}${xLabels(xs, i => bucketLabel(shown[0].series[i]).split('–')[0], p.h)}</svg>
      ${tipBox('goals', tip || `Tap a point for the recorded progress.${chosen === 'all' && withTrend.length > 6 ? ' Showing the first 6 goals — pick one above.' : ''}`)}
      <small class="ins-cap">Progress is the recorded value at the end of each ${m.activity.bucketSize > 1 ? 'week' : 'day'}; it holds until the next recorded change. Axis runs 0–100%.${missing ? ' ' + plural(missing, 'goal') + ' without two recorded changes ' + (missing === 1 ? 'is' : 'are') + ' not charted.' : ''}</small>`;
  }
  function goalTip(m, key) {
    const [i, id] = [Number(key.split(':')[0]), key.slice(key.indexOf(':') + 1)], r = m.goals.rows.find(x => x.id === id), s = r && r.series[i];
    return s && s.value != null ? `<b>${esc(r.title)}</b> — ${s.value}% at ${esc(fmtD(s.to))}` : '';
  }
  function goalRowsHtml(m) {
    const rows = m.goals.rows.slice().sort((a, b) => b.progress - a.progress).slice(0, 8);
    return rows.map((r, i) => {
      const g = goalById(r.id); if (!g) return '';
      const chg = m.range.all ? '<em class="ins-chg none">All time</em>' : r.change == null ? '<em class="ins-chg none">No trend yet</em>' : `<em class="ins-chg ${r.change > 0 ? 'up' : r.change < 0 ? 'down' : 'flat'}">${r.change > 0 ? '▲ +' + r.change : r.change < 0 ? '▼ −' + Math.abs(r.change) : '＝ 0'} pts</em>`;
      const vals = r.series.map(s => s.value), ok = vals.filter(v => v != null).length >= 2;
      return `<button class="ins-row" data-act="open-goal" data-id="${esc(r.id)}" style="--accent:${esc(r.color || COLORS[0])};--d:${i * 60}ms" aria-label="${esc(r.title)}, ${r.progress}% complete. Open goal">
        <span class="ins-thumb">${goalThumb(g)}</span><span class="ins-row-b"><strong>${esc(r.title)}</strong><span class="ins-bar" role="img" aria-label="${r.progress}% complete"><i style="--w:${r.progress}%;background:${esc(r.color || 'var(--lp-brand)')}"></i></span><small>${esc(r.area || 'Goal')} · ${chg}</small></span>
        <span class="ins-row-r"><b>${r.progress}%</b>${ok ? spark(vals.map(v => v == null ? null : v), 100, r.color || 'var(--lp-brand)') : ''}</span></button>`;
    }).join('');
  }
  function spark(vals, max, color) {
    const W = 56, H = 22, n = vals.length, pts = vals.map((v, i) => v == null ? null : [n <= 1 ? W / 2 : 2 + i * (W - 4) / (n - 1), H - 2 - (Math.min(v, max) / max) * (H - 4)]).filter(Boolean);
    if (pts.length < 2) return '';
    return `<svg class="ins-spark" viewBox="0 0 ${W} ${H}" aria-hidden="true"><path d="${pts.map((q, i) => (i ? 'L' : 'M') + q[0].toFixed(1) + ' ' + q[1].toFixed(1)).join(' ')}" pathLength="1" style="stroke:${color}"/></svg>`;
  }

  /* ---- 5. habits ---- */
  function habitsChart(m) {
    const hb = m.habits, bk = hb.buckets, any = bk.some(b => b.scheduled > 0);
    if (!hb.rows.length) return chartEmpty('No habits yet', 'Create a habit and its daily and weekly consistency will be charted here.');
    if (!any) return chartEmpty('No scheduled habit days in this range', 'Consistency is completed ÷ scheduled occurrences, so it appears once a habit has a scheduled day.');
    const n = bk.length, H = 180, p = plot(H, { top: 100, step: 25 }, '', v => v + '%');
    const items = bk.map((b, i) => ({ x: p.X(i, n) })), pts = bk.map((b, i) => b.consistency == null ? null : [items[i].x, p.Y(b.consistency), b]);
    const segs = pts.filter(Boolean), line = segs.map((q, i) => (i ? 'L' : 'M') + q[0].toFixed(1) + ' ' + q[1].toFixed(1)).join(' ');
    const dots = segs.map(q => hit('habits', bk.indexOf(q[2]), bucketLabel(q[2]) + ': ' + q[2].consistency + '% consistent', `<circle class="ins-hit" cx="${q[0].toFixed(1)}" cy="${q[1].toFixed(1)}" r="12"/><circle class="ins-dot c-habit" cx="${q[0].toFixed(1)}" cy="${q[1].toFixed(1)}" r="3.4" style="--i:${bk.indexOf(q[2])}"/>`)).join('');
    const sel = ins.sel.habits, st = hb.topStreak;
    return `<svg class="ins-svg" viewBox="0 0 ${CH.W} ${H}" role="group" aria-label="Habit consistency, ${esc(fmtRange(m.range.from, m.range.to))}">${p.html}<path class="ins-area c-habit" d="${line} L${segs[segs.length - 1][0].toFixed(1)} ${p.base} L${segs[0][0].toFixed(1)} ${p.base}Z"/><path class="ins-line c-habit" d="${line}" pathLength="1"/>${dots}${xLabels(items, i => bucketLabel(bk[i]).split('–')[0], p.h)}</svg>
      <div class="ins-legend">${legendItem('habit', 'Consistency · ' + (hb.consistency == null ? '—' : hb.consistency + '%'))}${st ? `<span class="ins-lg">${I.flame} Streak ${st.streak} · ${esc(st.title)}</span>` : ''}${hb.bestEver ? `<span class="ins-lg">★ Best ever ${hb.bestEver}</span>` : ''}</div>
      ${tipBox('habits', sel != null && bk[sel] ? habitTip(bk[sel]) : 'Tap a point: completed ÷ scheduled for that ' + (m.activity.bucketSize > 1 ? 'week' : 'day') + '.')}`;
  }
  const habitTip = b => b.scheduled ? `<b>${esc(bucketLabel(b))}</b> — <b>${b.consistency}%</b> (${b.completed} of ${b.scheduled} done)${b.perfectDays ? ' · ' + plural(b.perfectDays, 'perfect day') : ''}` : `<b>${esc(bucketLabel(b))}</b> — nothing scheduled`;
  function habitRowsHtml(m) {
    const rows = m.habits.rows.filter(r => r.consistency != null).sort((a, b) => b.consistency - a.consistency).slice(0, 8);
    return rows.map((r, i) => {
      const vals = r.spark.map(s => s.consistency), ok = vals.filter(v => v != null).length >= 2;
      const trend = r.prevConsistency == null || m.range.all ? '' : ` · ${r.consistency - r.prevConsistency >= 0 ? '▲ +' : '▼ −'}${Math.abs(r.consistency - r.prevConsistency)} pts`;
      return `<button class="ins-row" data-act="open-habit" data-id="${esc(r.id)}" style="--accent:${esc(r.color || COLORS[0])};--d:${i * 60}ms" aria-label="${esc(r.title)}, ${r.consistency}% consistent, streak ${r.streak}. Open habit"><span class="ins-ico">${esc(r.icon || '✦')}</span>
        <span class="ins-row-b"><strong>${esc(r.title)}</strong><span class="ins-bar" role="img" aria-label="${r.consistency}% consistent"><i style="--w:${r.consistency}%;background:${esc(r.color || 'var(--lp-brand)')}"></i></span><small>${I.flame} ${r.streak} streak · ${r.completed}/${r.scheduled} done${trend}</small></span>
        <span class="ins-row-r"><b>${r.consistency}%</b>${ok ? spark(vals, 100, r.color || 'var(--lp-brand)') : ''}</span></button>`;
    }).join('');
  }

  /* ---- 6. tasks ---- */
  function statusBar(segs, total, label) {
    if (!total) return '';
    return `<div class="ins-stack" role="img" aria-label="${esc(label + ': ' + segs.filter(s => s.n).map(s => s.n + ' ' + s.label).join(', '))}">${segs.filter(s => s.n).map((s, i) => `<span class="ins-st ${s.cls}" style="--f:${s.n};--i:${i}" title="${esc(s.label + ' ' + s.n)}"><svg viewBox="0 0 10 10" preserveAspectRatio="none" aria-hidden="true"><rect width="10" height="10" fill="url(#ins-p-${s.cls})"/></svg></span>`).join('')}</div>
      <div class="ins-legend">${segs.map(s => `<span class="ins-lg"><svg viewBox="0 0 14 14" aria-hidden="true"><rect width="14" height="14" rx="3" fill="url(#ins-p-${s.cls})"/></svg>${esc(s.label)} <b>${s.n}</b></span>`).join('')}</div>`;
  }
  function miniBars(chart, items, color, unit) {
    const n = items.length, max = Math.max(1, ...items.map(i => i.v)), axis = niceAxis(max), H = 120, p = plot(H, axis, unit), band = p.w / n, bw = Math.max(3, Math.min(24, band * 0.62));
    const xs = items.map((it, i) => ({ x: CH.pl + band * i + band / 2 }));
    const bars = items.map((it, i) => { const h = it.v / axis.top * p.h; return hit(chart, i, it.label + ': ' + it.v, `<rect class="ins-hit" x="${(xs[i].x - band / 2).toFixed(1)}" y="${CH.pt}" width="${band.toFixed(1)}" height="${p.h}"/><rect class="ins-bar-g ins-mbar ${it.hi ? 'hi' : ''}" style="--i:${i};--n:${n};fill:${color}" x="${(xs[i].x - bw / 2).toFixed(1)}" y="${(p.base - h).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(it.v ? 1.5 : 0, h).toFixed(1)}" rx="2"/>`); }).join('');
    return `<svg class="ins-svg" viewBox="0 0 ${CH.W} ${H}" role="group">${p.html}${bars}${xLabels(xs, i => items[i].tick, p.h)}</svg>`;
  }
  function tasksPanel(m) {
    const t = m.tasks;
    if (!t.total) return chartEmpty('No To-Dos yet', 'Add To-Dos and their completion, on-time rate and overdue backlog will be charted here.');
    const now = statusBar([{ n: t.completedNow, label: 'Completed', cls: 'good' }, { n: t.overdue, label: 'Overdue', cls: 'bad' }, { n: t.dueToday, label: 'Due today', cls: 'late' }, { n: t.upcoming, label: 'Upcoming / no date', cls: 'open' }], t.total, 'To-Do status now');
    const tm = t.timing, due = statusBar([{ n: tm.onTime, label: 'Done on time', cls: 'good' }, { n: tm.late, label: 'Done late', cls: 'late' }, { n: tm.doneUndated, label: 'Done (date unknown)', cls: 'none' }, { n: tm.overdue, label: 'Still overdue', cls: 'bad' }, { n: tm.upcoming, label: 'Open, due later', cls: 'open' }], t.dueInRange, 'To-Dos due in range');
    const bars = t.buckets.length > 1 ? miniBars('tasks', t.buckets.map((b, i) => ({ v: b.completed, label: bucketLabel(b), tick: bucketLabel(b).split('–')[0] })), 'var(--ins-task)', t.buckets[0].days > 1 ? 'Done per week' : 'Done per day') : '';
    const sel = ins.sel.tasks, b = sel != null && t.buckets[sel];
    return `<h3 class="ins-h3">Status now <small>${t.total} To-Dos</small></h3>${now}
      <h3 class="ins-h3">Due ${esc(fmtRange(m.range.from, m.range.to))} <small>${t.dueInRange ? (t.rate == null ? '' : t.rate + '% completed') : 'none due'}</small></h3>${t.dueInRange ? due : '<p class="ins-cap">No To-Do has a due date inside this range.</p>'}
      <h3 class="ins-h3">Completed ${t.buckets[0] && t.buckets[0].days > 1 ? 'per week' : 'per day'} <small>${t.completedInRange} in range</small></h3>${bars}${tipBox('tasks', b ? `<b>${esc(bucketLabel(b))}</b> — <b>${b.completed}</b> completed` : 'Tap a bar for details.')}
      <div class="ins-inline"><button data-act="ins-todo" data-v="today">Overdue &amp; due today (${t.overdue + t.dueToday})</button><button data-act="ins-todo" data-v="upcoming">Upcoming (${t.upcoming})</button><button data-act="ins-todo" data-v="completed">Completed</button></div>
      <small class="ins-cap">${t.undated ? plural(t.undated, 'completed To-Do') + ' have no completion date and are left out of the charts. ' : ''}${t.linkedToTracker ? plural(t.linkedToTracker, 'To-Do') + ' linked to the Syllabus Tracker count under Syllabus, not here.' : ''}</small>`;
  }

  /* ---- 7. syllabus ---- */
  function syllabusPanel(m) {
    const s = m.syllabus;
    if (!s.total) return chartEmpty('No Tracker chapters yet', 'Add a syllabus in the Tracker and chapter completion will be charted here.') + `<div class="ins-inline"><button data-act="link-tracker">Link to a goal</button><button data-act="open-tracker">Open Tracker</button></div>`;
    const cum = s.cumulative, n = cum.length, can = s.datedTotal > 0 && n >= 2;
    let chart = '';
    if (can) {
      const max = Math.max(1, ...cum.map(c => c.cumulative)), axis = niceAxis(max), H = 160, p = plot(H, axis, 'Chapters done'), xs = cum.map((c, i) => ({ x: p.X(i, n) }));
      const pts = cum.map((c, i) => [xs[i].x, p.Y(c.cumulative)]);
      // step line: the total only changes on the day a chapter was completed
      const line = pts.map((q, i) => i ? `L${q[0].toFixed(1)} ${pts[i - 1][1].toFixed(1)} L${q[0].toFixed(1)} ${q[1].toFixed(1)}` : `M${q[0].toFixed(1)} ${q[1].toFixed(1)}`).join(' ');
      chart = `<svg class="ins-svg" viewBox="0 0 ${CH.W} ${H}" role="group" aria-label="Chapters completed over time">${p.html}<path class="ins-area c-syl" d="${line} L${pts[n - 1][0].toFixed(1)} ${p.base} L${pts[0][0].toFixed(1)} ${p.base}Z"/><path class="ins-line c-syl" d="${line}" pathLength="1"/>${cum.map((c, i) => hit('syllabus', i, bucketLabel(c) + ': ' + c.cumulative + ' chapters completed so far', `<circle class="ins-hit" cx="${pts[i][0].toFixed(1)}" cy="${pts[i][1].toFixed(1)}" r="12"/><circle class="ins-dot c-syl" cx="${pts[i][0].toFixed(1)}" cy="${pts[i][1].toFixed(1)}" r="3" style="--i:${i}"/>`)).join('')}${xLabels(xs, i => bucketLabel(cum[i]).split('–')[0], p.h)}</svg>
        ${tipBox('syllabus', ins.sel.syllabus != null && cum[ins.sel.syllabus] ? `<b>${esc(bucketLabel(cum[ins.sel.syllabus]))}</b> — <b>${cum[ins.sel.syllabus].cumulative}</b> dated chapters completed so far` : 'Tap a point: cumulative chapters completed (dated).')}`;
    } else chart = chartEmpty('Completion dates are still building', 'The chart plots chapters by the day you completed them in the Tracker. It fills in as you complete chapters.');
    const rows = s.subjects.map((x, i) => `<div class="ins-subj" style="--d:${i * 50}ms"><span><strong>${esc(x.name)}</strong><small>${x.done}/${x.total} chapters${x.syllabus && x.syllabus !== x.name ? ' · ' + esc(x.syllabus) : ''}</small></span><span class="ins-bar" role="img" aria-label="${x.pct == null ? 0 : x.pct}% complete"><i style="--w:${x.pct || 0}%"></i></span><b>${x.pct == null ? '—' : x.pct + '%'}</b></div>`).join('');
    return `${chart}<h3 class="ins-h3">By subject <small>${s.done}/${s.total} chapters</small></h3>${rows}
      <small class="ins-cap">${s.undated ? plural(s.undated, 'chapter') + ' completed before dates were recorded ' + (s.undated === 1 ? 'is' : 'are') + ' counted in the totals but not placed on the timeline. ' : ''}Subject links count every chapter, including ones you add later.</small>
      <div class="ins-inline"><button data-act="link-tracker">Link to a goal</button><button data-act="open-tracker">Open Tracker</button></div>`;
  }

  /* ---- 8. patterns & comparisons ---- */
  function patterns(m) {
    const out = [], r = m.range, hb = m.habits;
    if (hb.best) out.push(`<li><b>Most consistent habit</b><span>${esc(hb.best.title)} — ${hb.best.consistency}% (${hb.best.completed}/${hb.best.scheduled})</span><small>Highest completed ÷ scheduled in ${esc(fmtRange(r.from, r.to))}; needs ≥ 7 scheduled days and ≥ 2 habits.</small></li>`);
    if (hb.weakest) out.push(`<li><b>Most room to grow</b><span>${esc(hb.weakest.title)} — ${hb.weakest.consistency}% (${hb.weakest.completed}/${hb.weakest.scheduled})</span><small>Lowest consistency in the same period.</small></li>`);
    const best = m.weekdays.busiest; if (best) out.push(`<li><b>Busiest weekday</b><span>${['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'][best.weekday]} — ${best.average} completed on average</span><small>Total completions ÷ number of that weekday in ${esc(fmtRange(r.from, r.to))}.</small></li>`);
    const mover = m.goals.rows.filter(g => g.change != null && g.change !== 0).sort((a, b) => Math.abs(b.change) - Math.abs(a.change))[0];
    if (mover) out.push(`<li><b>Biggest goal move</b><span>${esc(mover.title)} ${mover.change > 0 ? '▲ +' : '▼ −'}${Math.abs(mover.change)} pts</span><small>Progress now vs the recorded value at the end of ${esc(fmtD(addDaysStr(r.from, -1)))}.</small></li>`);
    if (m.tasks.dueInRange >= 3 && m.tasks.rate != null) out.push(`<li><b>To-Dos finished</b><span>${m.tasks.rate}% of ${m.tasks.dueInRange} due in range · ${m.tasks.timing.onTime} on time</span><small>Completed ÷ To-Dos with a due date in ${esc(fmtRange(r.from, r.to))}.</small></li>`);
    return out.length ? `<ul class="ins-pat">${out.join('')}</ul>` : `<p class="ins-cap">Patterns appear only when the records can support them — for example a second habit with 7+ scheduled days, two weeks of activity or recorded goal changes. Nothing is guessed.</p>`;
  }
  const addDaysStr = (s, n) => core.addDays(s, n);
  function compareTable(m) {
    const r = m.range, mt = m.metrics;
    if (r.all) return `<p class="ins-cap">All-time view has no previous period. Pick 7, 30 or 90 days to compare.</p>`;
    const row = (label, cur, d, unit) => `<tr><th scope="row">${label}</th><td>${cur}</td><td>${d.available ? d.previous + unit : '—'}</td><td>${d.available ? (d.direction === 'up' ? '▲ +' + d.diff : d.direction === 'down' ? '▼ −' + Math.abs(d.diff) : '＝ 0') + d.unit : '<span title="' + esc(d.reason) + '">Not enough data yet</span>'}</td></tr>`;
    return `<div class="ins-tbl-wrap"><table class="ins-tbl"><thead><tr><th scope="col">Metric</th><th scope="col">This period<small>${esc(fmtRange(r.from, r.to))}</small></th><th scope="col">Previous<small>${m.prevPeriod ? esc(fmtRange(m.prevPeriod.from, m.prevPeriod.to)) : '—'}</small></th><th scope="col">Change</th></tr></thead><tbody>
      ${row('Habit consistency', mt.habits.value == null ? '—' : mt.habits.value + '%', mt.habits.delta, '%')}${row('Tasks completed', mt.tasks.value, mt.tasks.delta, '')}${row('Chapters completed', mt.syllabus.inRange, mt.syllabus.delta, '')}${row('Achievements', mt.streaks.achievements, mt.streaks.achievementsDelta, '')}${row('Goal progress', mt.goals.value == null ? '—' : mt.goals.value + '%', mt.goals.delta, '%')}</tbody></table></div>
      <small class="ins-cap">Goal progress is a level, so it is compared with the recorded value at the end of the previous period. Everything else compares totals for two equally long periods.</small>`;
  }
  function weekdayChart(m) {
    const w = m.weekdays; if (!w.ready) return `<p class="ins-cap">The weekday pattern needs at least 14 days in range and 10 completed items. It stays hidden until then.</p>`;
    const names = ['S', 'M', 'T', 'W', 'T', 'F', 'S'], full = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const sel = ins.sel.weekday, row = sel != null && w.rows[sel];
    return `${miniBars('weekday', w.rows.map(x => ({ v: x.average, label: full[x.weekday] + ' average', tick: names[x.weekday], hi: w.busiest && w.busiest.weekday === x.weekday })), 'var(--ins-habit)', 'Avg per day')}${tipBox('weekday', row ? `<b>${full[row.weekday]}</b> — <b>${row.average}</b> completed on average (${row.total} over ${plural(row.occurrences, full[row.weekday])})` : 'Tap a bar. Average completions on each weekday in range.')}`;
  }

  /* ---- page ---- */
  function skeleton() {
    return `<div class="ins-skel" role="status" aria-busy="true" aria-label="Loading your Insights"><i></i><i></i><i></i><span>Reading your goals, habits and tasks…</span></div>`;
  }
  const card = (cls, key, inner, play) => `<section class="lp-card ins-card ${cls || ''} ${play ? 'ins-play' : ''}" data-ins="${key}">${inner}</section>`;
  function viewInsights() {
    const headEl = head('Insights', 'Your patterns', soundBtn() + closeBtn());
    if (!storesReady && !goals().length && !habits().length && !todos().length) return headEl + skeleton();
    const m = insModel = buildInsightsModel(), pl = ins.play, all = !!pl.all, r = m.range;
    ins.play = {};
    if (!m.hasAnyData) {
      return headEl + patternDefs() + `<section class="ins-welcome ${all ? 'ins-play' : ''}"><div class="ins-welcome-art" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div><strong>Nothing to chart yet</strong><p>Insights draws only what you record. Create a goal, add a habit or a To-Do, or open the Syllabus Tracker — charts, the activity heatmap and comparisons fill in as you use them.</p><div class="ins-inline"><button data-act="tab" data-tab="goals">Goals</button><button data-act="tab" data-tab="habits">Habits</button><button data-act="tab" data-tab="todo">To-do</button><button data-act="open-tracker">Open Tracker</button></div></section>` + insFooter(m);
    }
    const rangeBtns = m.ranges.map(k => `<button class="${r.key === k ? 'on' : ''}" data-act="ins-range" data-v="${k}" aria-pressed="${r.key === k}">${k === 'all' ? 'All' : k + 'd'}</button>`).join('');
    const span = `<div class="ins-range"><div class="lp-seg sm" role="group" aria-label="Time range">${rangeBtns}</div><p class="ins-period" aria-live="polite"><b>${esc(fmtRange(r.from, r.to))}</b> · ${plural(r.days, 'day')}${r.clipped ? ' · history starts ' + esc(fmtD(m.dataStart)) : ''}${m.prevPeriod && r.hasPrev ? '<br><span>Compared with ' + esc(fmtRange(m.prevPeriod.from, m.prevPeriod.to)) + '</span>' : r.all ? '<br><span>No comparison for all time</span>' : '<br><span>Comparison needs history before ' + esc(fmtD(m.prevPeriod ? m.prevPeriod.from : r.from)) + '</span>'}</p></div>`;
    const g = m.goals;
    /* Five subpages over one model: nothing is recomputed differently per page, each page just
       shows the part of the story it is about. Overview keeps the full dashboard. */
    const tab = INSIGHTS_TABS[state.insight] ? state.insight : 'overview';
    const metrics = `<div class="ins-metrics-wrap ${all ? 'ins-play' : ''}">${overview(m)}</div>`;
    const activityCard = card('', 'activity', secHead('Activity trend', fmtRange(r.from, r.to)) + activityChart(m, all), all || pl.activity);
    const heatCard = card('', 'heat', secHead('Activity heatmap', 'Days with recorded activity') + heatmap(m), all);
    const goalsCard = card('', 'goals', secHead('Goal progress', 'Recorded progress over time') + goalsChart(m) + (g.rows.length ? `<h3 class="ins-h3">Compare goals <small>progress now · change over ${esc(rangeName(r))}</small></h3>${goalRowsHtml(m)}<div class="ins-inline"><button data-act="tab" data-tab="goals">All goals</button></div>` : '<div class="ins-inline"><button data-act="new-goal">Create a goal</button></div>'), all || pl.goals);
    const habitsCard = card('', 'habits', secHead('Habit consistency', 'Completed ÷ scheduled occurrences') + habitsChart(m) + (m.habits.rows.some(x => x.consistency != null) ? `<h3 class="ins-h3">By habit <small>consistency · streak · trend</small></h3>${habitRowsHtml(m)}` : '') + '<div class="ins-inline"><button data-act="tab" data-tab="habits">All habits</button></div>', all);
    const tasksCard = card('', 'tasks', secHead('To-Do completion', 'Real statuses and due dates') + tasksPanel(m), all);
    const syllabusCard = card('', 'syllabus', secHead('Syllabus progress', 'Syllabus Tracker chapters') + syllabusPanel(m), all);
    const patternsCard = card('', 'patterns', secHead('Comparisons & patterns', 'Only what your records can prove') + compareTable(m) + `<h3 class="ins-h3">Patterns</h3>${patterns(m)}<h3 class="ins-h3">Weekday rhythm</h3>${weekdayChart(m)}`, all);
    const body = {
      overview: () => metrics + activityCard + heatCard + goalsCard + habitsCard + tasksCard + syllabusCard + patternsCard,
      goals: () => goalsCard + card('', 'patterns-goals', secHead('Goal comparisons', 'Only what your records can prove') + compareTable(m), all),
      habits: () => habitsCard + card('', 'heat-habits', secHead('Habit heatmap', 'Days you actually marked') + heatmap(m) + `<h3 class="ins-h3">Weekday rhythm</h3>${weekdayChart(m)}`, all),
      todo: () => tasksCard + activityCard,
      trackers: () => syllabusCard + (m.syllabus.total ? card('', 'syllabus-goals', secHead('Linked progress', 'Goals fed by Tracker chapters') + goalRowsHtml(m), all) : '')
    }[tab];
    return headEl + patternDefs() + insightsNav(tab) + span + `<div class="lp-insight-body" data-insight="${tab}" data-range="${esc(String(r.key))}">${body()}</div>` + insFooter(m, all);
  }

  const INSIGHTS_TABS = { overview: 'Overview', goals: 'Goals', habits: 'Habits', todo: 'To-do', trackers: 'Trackers' };
  function insightsNav(active) {
    return `<div class="lp-subnav" role="tablist" aria-label="Insight categories">${Object.entries(INSIGHTS_TABS).map(([k, l]) => `<button role="tab" aria-selected="${active === k}" class="${active === k ? 'on' : ''}" data-act="insight" data-k="${k}">${l}</button>`).join('')}</div>`;
  }

  function insFooter(m) {
    const planCount = (() => { try { return window.SheeshCore2 ? window.SheeshCore2.plansIn('').length : 0; } catch (_) { return 0; } })();
    const unlocked = goals().reduce((n, g) => n + (g.achievements || []).length, 0);
    return `<section class="lp-card"><div class="lp-card-h"><strong>Plans</strong><small>${planCount ? planCount + ' page' + (planCount > 1 ? 's' : '') : 'nothing yet'}</small></div><p class="lp-muted pad">Projects, trips and bucket lists live in Plans — still one tap away.</p><div class="lp-inline"><button data-act="tab" data-tab="plans">Open Plans</button></div></section>
      <section class="lp-card"><div class="lp-card-h"><strong>How progress is counted</strong><small>${unlocked} achievements</small></div><p class="lp-muted pad">Each linked activity counts once at equal weight — milestones, subgoals, goal tasks, Tracker chapters and habit occurrences. Reopening an activity lowers progress instead of double counting.</p>
      <details class="ins-how"><summary>How Insights calculates every number</summary><ul>
        <li><b>Days</b> are your device's local calendar days; timestamps are converted to local time before they are placed on a day.</li>
        <li><b>Habit consistency</b> = completed ÷ scheduled occurrences of active habits. Today is pending until done, never missed; future days and archived habits are ignored.</li>
        <li><b>Tasks completed</b> = To-Dos marked done with a completion time on that day. Reopened To-Dos are not counted. To-Dos linked to a Tracker chapter count under Syllabus, so nothing is counted twice.</li>
        <li><b>Syllabus</b> = chapters done ÷ all chapters. The timeline places a chapter on the day of its latest completion event.</li>
        <li><b>Goal milestones</b> = milestone, subgoal and goal-task achievements. Goal tasks that mirror a To-Do or habit are skipped (already counted there).</li>
        <li><b>Goal progress</b> uses the goal's own recorded progress history; a goal needs two recorded changes to draw a line.</li>
        <li><b>Comparisons</b> need records that start on or before the previous period; otherwise you see "Not enough data yet". Deleted items have no history to show.</li>
      </ul></details></section>`;
  }

  /* ---- insights runtime: count-up, selection ---- */
  function runInsightsMotion() {
    ins.tweens.forEach(id => cancelAnimationFrame(id)); ins.tweens = [];
    if (reduceMotion()) return;
    root.querySelectorAll('.ins-play [data-count]').forEach(el => {
      const target = Number(el.dataset.count), suffix = el.dataset.suffix || '', finalText = el.textContent;
      if (!Number.isFinite(target)) return;
      const t0 = performance.now(), dur = 700, from = 0;
      el.textContent = from + suffix;
      const step = now => {
        if (!el.isConnected) return;
        const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
        if (k >= 1) { el.textContent = finalText; return; }
        el.textContent = Math.round(from + (target - from) * e) + suffix;
        ins.tweens.push(requestAnimationFrame(step));
      };
      ins.tweens.push(requestAnimationFrame(step));
    });
  }
  function selectPoint(chart, key) {
    if (!insModel) return;
    ins.sel[chart] = key;
    root.querySelectorAll(`.ins-pt[data-chart="${chart}"]`).forEach(g => g.classList.toggle('sel', g.dataset.i === String(key)));
    const tip = root.querySelector(`.ins-tip[data-tip="${chart}"]`), m = insModel; if (!tip) return;
    const i = Number(key);
    if (chart === 'activity') tip.innerHTML = activityTip(m.activity.buckets[i], m.activity.cats.includes(ins.cat) ? ins.cat : 'all');
    else if (chart === 'habits') tip.innerHTML = habitTip(m.habits.buckets[i]);
    else if (chart === 'goals') tip.innerHTML = goalTip(m, String(key)) || tip.innerHTML;
    else if (chart === 'tasks') { const b = m.tasks.buckets[i]; tip.innerHTML = `<b>${esc(bucketLabel(b))}</b> — <b>${b.completed}</b> completed`; }
    else if (chart === 'syllabus') { const c = m.syllabus.cumulative[i]; tip.innerHTML = `<b>${esc(bucketLabel(c))}</b> — <b>${c.cumulative}</b> dated chapters completed so far`; }
    else if (chart === 'weekday') { const x = m.weekdays.rows[i], full = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][x.weekday]; tip.innerHTML = `<b>${full}</b> — <b>${x.average}</b> completed on average (${x.total} over ${plural(x.occurrences, full)})`; }
    tip.classList.remove('flash'); void tip.offsetWidth; tip.classList.add('flash');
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
      return head('Plans', 'Your bigger picture', soundBtn() + closeBtn() + '<button class="lp-icon-btn solid" data-act="plan-new" aria-label="New plan">' + I.plus + '</button>') + '<p class="lp-note">Create pages for projects, trips, ambitions and bucket lists. Each plan can hold items and nested subpages.</p>' + (cards || empty('Plan the bigger things', 'Make a page for a project, a trip or something you want to experience.', '<button class="lp-btn" data-act="plan-new">Add a plan</button>'));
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
      const rows = gt.map(t => swipeRow('gtask', t.id, !!t.done, `<div class="lp-row sm ${t.done ? 'is-done' : ''}"><button class="lp-check sq ${t.done ? 'on' : ''}" data-act="gtask-toggle" data-id="${esc(t.id)}" aria-label="Toggle task">${I.check}</button><button class="lp-row-main" data-act="${t.todoId ? 'todo-edit' : 'edit-gtask'}" data-id="${esc(t.todoId || t.id)}"><strong>${esc(t.title)}</strong><small>${t.todoId ? 'Linked To-do' : 'Goal task'}${t.date ? ' · ' + dueLabel(t.date) : ''}</small></button><button class="lp-mini" data-act="unlink-gtask" data-id="${esc(t.id)}" aria-label="Unlink task">${I.link}</button></div>`, 'sm')).join('');
      return `<header class="lp-head back lp-goal-actions"><button class="lp-icon-btn" data-act="back" aria-label="Back">${I.back}</button><div><span class="lp-eyebrow">Goal tasks</span><h1>${esc(g.title)}</h1></div><div class="lp-head-r">${goalDoneBtn(g)}<button class="lp-icon-btn" data-act="edit-goal" aria-label="Edit goal">${I.edit}</button></div></header><section class="lp-card lp-goal-task-list"><div class="lp-card-h"><strong>Tasks for this goal</strong><small>${gt.filter(t => t.done).length}/${gt.length} complete</small></div>${rows || empty('No tasks yet', 'Add goal-specific tasks or link existing To-do items.', '<button class="lp-btn" data-act="goal-add-menu">Add to goal</button>')}</section>`;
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
    const gtRow = x => swipeRow('gtask', x.id, !!x.done, `<div class="lp-row sm ${x.done ? 'is-done' : ''}"><button class="lp-check sq ${x.done ? 'on' : ''}" data-act="gtask-toggle" data-id="${esc(x.id)}" aria-label="Toggle">${I.check}</button><button class="lp-row-main" data-act="${x.todoId ? 'todo-edit' : 'edit-gtask'}" data-id="${esc(x.todoId || x.id)}"><strong>${esc(x.title)}</strong><small>${x.todoId ? 'To-Do' : 'Goal task'}${x.date ? ' · ' + dueLabel(x.date) : ''}</small></button><button class="lp-mini" data-act="unlink-gtask" data-id="${esc(x.id)}" aria-label="${x.todoId ? 'Unlink' : 'Delete'}">${x.todoId ? I.link : I.trash}</button></div>`, 'sm');
    const msRows = (g.milestones || []).map(m => swipeRow('ms', m.id, !!m.done, `<div class="lp-row sm ${m.done ? 'is-done' : ''}"><button class="lp-check sq ${m.done ? 'on' : ''}" data-act="ms-toggle" data-id="${esc(m.id)}">${I.check}</button><span class="lp-row-main"><strong>${esc(m.title)}</strong><small>Milestone</small></span><button class="lp-mini" data-act="ms-del" data-id="${esc(m.id)}" aria-label="Delete milestone">${I.trash}</button></div>`, 'sm')).join('');
    /* Linked syllabus content is edited right here. The chapter list is the Tracker's own
       list and every toggle writes the Tracker's own record, so both screens always agree. */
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
      return `<div class="lp-tracker-card" style="--accent:${esc(color)}">
        <div class="lp-tracker-head"><span class="lp-kind">${l.kind === 'subject' ? 'Subject' : l.kind === 'chapter' ? 'Chapter' : 'Task'}</span><button class="lp-mini" data-act="unlink-tracker" data-kind="${l.kind}" data-id="${esc(l.id)}" aria-label="Unlink ${esc(l.name)}">${I.link}</button></div>
        <strong class="lp-tracker-name">${esc(l.name)}</strong>
        <div class="lp-tracker-count"><b>${done}/${total}</b><span> chapters complete${l.kind === 'subject' ? ' · includes future chapters' : ''}</span></div>
        <div class="lp-big-track"><i style="width:${p}%"></i></div>
        <div class="lp-tracker-foot"><small>${Math.max(0, total - done)} remaining</small><button class="lp-tracker-expand ${open ? 'open' : ''}" data-act="tracker-expand" data-id="${esc(l.id)}" aria-expanded="${open}">${open ? 'Hide chapters' : 'Chapters'} ${I.down}</button></div>
        <div class="lp-chapters ${open ? 'open' : ''}">${rows || '<p class="lp-muted pad">No chapters in this ' + (l.kind === 'subject' ? 'subject' : 'chapter') + ' yet.</p>'}</div>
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
    return `<header class="lp-head back lp-goal-actions"><button class="lp-icon-btn" data-act="back" aria-label="Back">${I.back}</button><div class="lp-head-r">${goalDoneBtn(g)}<button class="lp-icon-btn" data-act="edit-goal" aria-label="Edit goal">${I.edit}</button><button class="lp-icon-btn" data-act="del-goal" aria-label="Delete goal">${I.trash}</button></div></header>
    ${cover}
    <section class="lp-goal-intro"><span class="lp-eyebrow">${esc(g.area || 'Goal')}</span><h1>${esc(g.title)}</h1><div class="lp-goal-meta"><span>${g.impact ? 'Impact · ' + esc(g.impact) : ''}</span><span>${g.targetDate ? 'Deadline · ' + dueLabel(g.targetDate) : 'No deadline'}</span></div></section>
    <section class="lp-card lp-summary" style="--accent:${esc(color)}"><div class="lp-big-progress"><div class="lp-big-progress-label"><strong>Overall progress</strong><b>${overallProgress}%</b></div><div class="lp-big-track"><i style="width:${overallProgress}%"></i></div></div><div class="lp-metrics"><div><b>${b.tasks == null ? '—' : b.tasks + '%'}</b><span>Task completion</span><small>${b.unitsDone || 0}/${b.unitsTotal || 0} units</small></div><div><b>${b.consistency == null ? '—' : b.consistency + '%'}</b><span>Habit consistency</span><small>${b.completed || 0}/${b.scheduled || 0} occurrences</small></div><div><b>${b.streak || 0}</b><span>Best live streak</span><small>${b.missed || 0} missed</small></div></div>${g.why ? `<p class="lp-why">${esc(g.why)}</p>` : ''}<small class="lp-muted">${g.targetDate ? 'Target ' + dueLabel(g.targetDate) : 'No deadline'}${g.progressSourceMode || hs.length ? '' : ' · manual progress'}</small></section>
    <section class="lp-card"><div class="lp-card-h"><strong>Progress over time</strong></div>${lineChart(g.progressHistory, color)}</section>
    <section class="lp-sec lp-card lp-section-card"><div class="lp-sec-h"><h2>Roadmap</h2><span><button data-act="add-ms">+ Milestone</button><button data-act="add-sub" data-parent="">+ Subgoal</button><button data-act="add-gtask" data-sub="">+ Task</button></span></div>${msRows}${tops.map(s => subNode(s, 0)).join('')}${plain.filter(x => !x.subgoalId).map(gtRow).join('')}${!msRows && !tops.length && !plain.length ? '<p class="lp-muted pad">Break this goal into milestones, subgoals and tasks.</p>' : ''}</section>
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
    const cells = '<i class="lp-cell void"></i>'.repeat(lead) + hist.map(d => {
      const st = d.status || (d.done ? 'complete' : d.scheduled ? 'unmarked' : 'off');
      const cls = st === 'complete' ? 'done' : st === 'incomplete' ? 'incomplete' : d.scheduled ? (d.date === today() ? 'due' : 'unmarked') : 'off';
      const label = st === 'complete' ? 'complete' : st === 'incomplete' ? 'marked incomplete' : d.scheduled ? (d.date === today() ? 'today, not marked yet' : 'not marked') : 'not scheduled';
      return `<button class="lp-cell ${cls}" style="--i:${hist.indexOf(d)}" data-act="hday" data-date="${d.date}" title="${d.date} · ${label}" aria-label="${d.date}, ${label}"></button>`;
    }).join('');
    const sched = h.schedule || { repeat: 'daily' };
    const periodBtns = [[7, '7d'], [30, '30d'], [90, '90d'], ['all', 'All']].map(([v, l]) => `<button class="${state.period === v ? 'on' : ''}" data-act="period" data-v="${v}">${l}</button>`).join('');
    return `<header class="lp-head back"><button class="lp-icon-btn" data-act="back" aria-label="Back">${I.back}</button><div><span class="lp-eyebrow">${esc(sched.repeat)}${sched.repeat === 'monthly' ? ' · day ' + (sched.monthDays || []).join(', ') : ''}${h.tag ? ' · ' + esc(h.tag) : ''}</span><h1>${esc(h.icon || '')} ${esc(h.title)}</h1></div><div class="lp-head-r"><button class="lp-icon-btn" data-act="edit-habit" data-id="${esc(h.id)}" aria-label="Edit habit">${I.edit}</button><button class="lp-icon-btn" data-act="del-habit" data-id="${esc(h.id)}" aria-label="Delete habit">${I.trash}</button></div></header>
    <section class="lp-card lp-summary" style="--accent:${esc(h.color || COLORS[0])}">${ring(s.consistency || 0, 96, 9, h.color || 'var(--lp-brand)')}<div class="lp-metrics"><div><b>${s.consistency == null ? '—' : s.consistency + '%'}</b><span>Consistency</span><small>${s.completed}/${s.scheduled} occurrences</small></div><div><b>${all.streak}</b><span>Current streak</span><small>best ${all.bestStreak}</small></div><div><b>${s.missed}</b><span>Missed</span><small>${s.pending ? 'today pending' : 'none pending'}</small></div></div></section>
    <div class="lp-seg sm">${periodBtns}</div>
    <section class="lp-card"><div class="lp-card-h"><strong>Last 12 weeks</strong><small>Tap a day to correct history</small></div><div class="lp-heat">${cells}</div></section>
    <section class="lp-card"><div class="lp-card-h"><strong>Goal</strong></div>${g ? `<div class="lp-row sm"><button class="lp-row-main" data-act="open-goal" data-id="${esc(g.id)}"><strong>${esc(g.title)}</strong><small>${g.progress}% overall</small></button><button class="lp-mini" data-act="habit-unlink-goal" data-id="${esc(h.id)}" aria-label="Unlink goal">${I.link}</button></div>` : '<p class="lp-muted">Not linked to a goal.</p>'}<div class="lp-inline"><button data-act="habit-pick-goal" data-id="${esc(h.id)}">${g ? 'Change goal' : 'Link existing goal'}</button><button data-act="habit-new-goal" data-id="${esc(h.id)}">+ New goal from habit</button></div></section>`;
  }

  /* ----------------------------------------------------------------- render */
  function render() {
    if (!state.open) return;
    if (!['todo', 'calendar', 'habits', 'goals', 'insights', 'plans', 'tracker'].includes(state.tab)) state.tab = 'todo';
    cancelDrag();
    const scroller = root.querySelector('.lp-main'), keep = scroller ? scroller.scrollTop : 0;
    let body = '', sub = false;
    const showingInsights = !state.goalId && !state.habitId && state.tab === 'insights';
    if (showingInsights && !ins.shown) { ins.play = { all: true }; ins.enteredAt = Date.now(); }
    // the stores finish loading just after entry: if that changes the page, play once more on the settled data
    else if (showingInsights && Date.now() - (ins.enteredAt || 0) < 800 && !Object.keys(ins.play).length) ins.play = { all: true };
    ins.shown = showingInsights;
    try {
      if (state.goalId) { const g = G()?.get?.(state.goalId); if (g) { body = viewGoal(g); sub = true; celebrate(g); } else state.goalId = ''; }
      else if (state.habitId) { const h = H()?.get?.(state.habitId); if (h) { body = viewHabit(h); sub = true; } else state.habitId = ''; }
      if (!sub) body = ({ todo: viewTasks, tasks: viewTasks, today: viewToday, calendar: viewCalendar, habits: viewHabits, goals: viewGoals, insights: viewInsights, plans: viewPlans })[state.tab]?.() || viewTasks();
    } catch (error) { console.error('Lyf Pro render failed', error); body = empty('Something went wrong', 'Close and reopen Lyf Pro. Your data is untouched.'); }
    const tabs = [['todo', 'To-do'], ['calendar', 'Calendar'], ['habits', 'Habits'], ['goals', 'Goals'], ['insights', 'Insights']];
    const idx = Math.max(0, tabs.findIndex(t => t[0] === ({ plans: 'insights', tracker: 'insights', tasks: 'todo', today: 'todo' }[state.tab] || state.tab)));
    /* One anchored add button for every main page (never inside the swapped page), with the
       label of whatever this page creates. Subpages keep their own in-context actions. */
    const fabMap = { todo: ['New To-do', 'new-todo'], tasks: ['New To-do', 'new-todo'], today: ['New To-do', 'new-todo'], calendar: ['New To-do', 'new-todo'], goals: ['New goal', 'new-goal'], habits: ['New habit', 'new-habit'], insights: ['New goal', 'new-goal'], plans: ['New plan', 'plan-new'], planner: ['New plan', 'plan-new'], tracker: ['New goal', 'new-goal'] };
    const fab = !sub && fabMap[state.tab] ? `<button class="lp-fab" data-act="fab" aria-label="${fabMap[state.tab][0]}">${I.plus}</button>` : '';
    const html = `<div class="lp"><main class="lp-main" tabindex="-1"><div class="lp-page ${sub ? 'sub' : ''}">${body}</div></main>${fab}
      ${state.goalId ? `<nav class="lp-goal-dock" aria-label="Goal detail sections"><button class="${state.goalPane === 'overview' ? 'on' : ''}" data-act="goal-pane" data-pane="overview">◉ <span>Overview</span></button><button class="${state.goalPane === 'tasks' ? 'on' : ''}" data-act="goal-pane" data-pane="tasks">☑ <span>Tasks</span></button><button class="lp-goal-add" data-act="goal-add-menu" aria-label="Add to goal">${I.plus}</button></nav>` : `<nav class="lp-dock" aria-label="Lyf Pro sections" style="--n:${tabs.length};--i:${idx}"><i class="lp-dock-ink"></i>${tabs.map(([k, l]) => `<button class="${(state.tab === k || (k === 'insights' && state.tab === 'plans')) && !sub ? 'on' : ''}" data-act="tab" data-tab="${k}" aria-label="${l}">${I[k]}<span>${l}</span></button>`).join('')}</nav>`}</div>`;
    // A background refresh that would paint the identical Insights page leaves the DOM alone: no restarted
    // animation, no scroll jump. (`ins-play` is ignored in the comparison.)
    const insKey = showingInsights ? html.replace(/ ins-play/g, '') : '';
    if (showingInsights && insKey === lastInsightsKey && root.querySelector('.ins-card, .ins-welcome')) return;
    lastInsightsKey = insKey;
    root.innerHTML = html;
    const main = root.querySelector('.lp-main'); if (main) main.scrollTop = keep;
    if (showingInsights) runInsightsMotion();
    wireDrag();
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

  /* ------------------------------------------------------- swipe gestures */
  // To-do rows, goal task rows, milestones and goal cards. Right / left actions and the on/off switches live in
  // Settings → Interaction Preferences → Swipe Gestures. Gestures never replace the check buttons (the accessible path).
  const swipeGroup = kind => kind === 'todo' ? 'todo' : kind === 'habit' ? 'habit' : 'goal';
  function swipeRow(kind, id, done, html, cls = '') {
    if (!swipeCfg()[swipeGroup(kind)]) return html;
    const fl = state.flash && state.flash.kind === kind && state.flash.id === id ? ' lp-flash ' + (state.flash.done ? 'ok' : 'undo') : '';
    return `<div class="lp-swipe ${cls}${fl}" data-swipe="${kind}" data-sid="${esc(id)}" data-done="${done ? 1 : 0}"><div class="lp-swipe-bg" aria-hidden="true"><span class="r"><i>✓</i><b></b></span><span class="l"><i>↺</i><b></b></span></div><div class="lp-swipe-fg">${html}</div></div>`;
  }
  function swipeState(kind, id) {
    if (kind === 'todo') { const t = todoById(id); return t ? !!t.completed : null; }
    if (kind === 'habit') { const h = H()?.get?.(id); return h ? !!core.habitDone(h, today()) : null; }
    if (kind === 'gtask') { const t = (G().listTasks(state.goalId) || []).find(x => x.id === id); return t ? !!t.done : null; }
    if (kind === 'ms') { const m = (G().get(state.goalId)?.milestones || []).find(x => x.id === id); return m ? !!m.done : null; }
    if (kind === 'goal') { const g = G().get(id); return g ? !!g.done : null; }
    return null;
  }
  /** State-based (never increments): the linked To-do, goal task, tracker and goal progress are all recalculated from it. */
  function swipeSet(kind, id, done) {
    if (kind === 'todo') { const t = todoById(id); return !!t && setTodoDone(t, done); }
    if (kind === 'habit') { const h = H()?.get?.(id); return !!h && !!H()?.setEntry?.(id, today(), !!done, done ? 1 : 0); }
    if (kind === 'gtask') {
      const g = G().get(state.goalId), t = g && (G().listTasks(g.id) || []).find(x => x.id === id); if (!t) return false;
      if (t.todoId) { const todo = todoById(t.todoId); if (todo) return setTodoDone(todo, done); }
      if (t.done !== done) G().upsertTask(g.id, { id: t.id, done });
      G().recalculate?.(); return true;
    }
    if (kind === 'ms') { G().upsertMilestone(state.goalId, { id, done }); G().recalculate?.(); return true; }
    if (kind === 'goal') { const g = G().get(id); if (!g) return false; // same state change the Goals app makes: completing pins progress to 100, reopening lets it be recalculated from its sources
      G().upsert(done ? { id: g.id, title: g.title, done: true, progress: 100 } : { id: g.id, title: g.title, done: false }); G().recalculate?.(); return G().get(id)?.done === done; }
    return false;
  }
  const GOAL_DERIVED = 'This goal’s progress comes from its tasks, milestones, habits and trackers — complete or reopen those instead.';
  const swipeNoun = kind => ({ todo: 'Task', habit: 'Habit', gtask: 'Goal task', ms: 'Milestone', goal: 'Goal' })[kind] || 'Item';
  /** Apply a mapped action; returns false when nothing changed (already in that state / "do nothing"). */
  function swipeApply(kind, id, action) {
    if (action === 'none') return false;
    const cur = swipeState(kind, id); if (cur == null) return false;
    const habitWasMarked = kind === 'habit' && (H()?.get?.(id)?.entries || []).some(x => x.date === today());
    const restore = () => kind === 'habit' && !habitWasMarked ? H()?.clearEntry?.(id, today()) : swipeSet(kind, id, cur);
    const target = action === 'toggle' ? !cur : action === 'complete';
    if (target === cur) { if (kind === 'habit' && action === 'incomplete' && !habitWasMarked && H()?.setEntry?.(id, today(), false, 0)) { render(); toast('Habit marked incomplete', '', { label: 'Undo', fn: () => { if (H()?.clearEntry?.(id, today())) render(); } }); return true; } toast(swipeNoun(kind) + (cur ? ' is already complete' : ' is already active')); return false; }
    if (!swipeSet(kind, id, target)) { if (kind === 'goal') toast(GOAL_DERIVED, 'warn'); return false; }
    state.flash = { kind, id, done: target };
    target ? sfx.task() : sfx.confirm();
    render(); setTimeout(() => { state.flash = null; }, 700);
    toast(swipeNoun(kind) + (target ? ' completed' : ' marked incomplete'), '', { label: 'Undo', fn: () => { if (restore()) { state.flash = { kind, id, done: cur }; render(); setTimeout(() => { state.flash = null; }, 700); } } });
    return true;
  }
  /** Tapping a marked day walks complete → incomplete → unmarked, so a mistake is always repairable. */
  const nextHabitState = now => now === 'unmarked' ? 'complete' : now === 'complete' ? 'incomplete' : 'unmarked';
  const HABIT_STATE_LABEL = { complete: 'Completed', incomplete: 'Marked incomplete', unmarked: 'Cleared' };
  /** One habit day, written through the three-state store, with an Undo for whatever it replaced. */
  function setHabitState(h, date, next) {
    if (!h || !core.isDate(date)) return false;
    const before = core.habitState(h, date);
    if (before === next) return true;
    if (!H()?.setState?.(h.id, date, next)) { toast('Could not update that day', 'warn'); return false; }
    next === 'complete' ? sfx.habit() : sfx.confirm();
    render();
    toast(HABIT_STATE_LABEL[next] + ' · ' + dateLabel(date), '', { label: 'Undo', fn: () => { if (H()?.setState?.(h.id, date, before)) render(); } });
    return true;
  }
  const goalDoneBtn = g => `<button class="lp-icon-btn ${g.done ? 'on' : ''}" data-act="goal-complete" aria-label="${g.done ? 'Reopen goal' : 'Mark goal complete'}" title="${g.done ? 'Reopen goal' : 'Mark goal complete'}">${g.done ? '↺' : I.check}</button>`;

  // Manual To-do ordering: long-press the former up/down control area, then drag onto another row.
  let orderDrag = null, orderTimer = 0;
  const clearOrderDrag = () => { clearTimeout(orderTimer); root.querySelectorAll('.lp-order.drop-target,.lp-order.is-dragging').forEach(n => n.classList.remove('drop-target','is-dragging')); orderDrag = null; };
  root.addEventListener('pointerdown', e => {
    const handle = e.target.closest && e.target.closest('.lp-order[data-id]'); if (!handle || !e.isPrimary) return;
    clearOrderDrag(); orderDrag = { id: handle.dataset.id, pointerId: e.pointerId, started: false, targetId: handle.dataset.id };
    orderTimer = setTimeout(() => { if (!orderDrag) return; orderDrag.started = true; handle.classList.add('is-dragging'); try { handle.setPointerCapture(e.pointerId); } catch (_) {} }, 280);
  });
  root.addEventListener('pointermove', e => {
    if (!orderDrag || e.pointerId !== orderDrag.pointerId || !orderDrag.started) return;
    const hit = root.ownerDocument.elementFromPoint(e.clientX, e.clientY); const target = hit && hit.closest && hit.closest('.lp-order[data-id]');
    root.querySelectorAll('.lp-order.drop-target').forEach(n => n.classList.remove('drop-target'));
    if (target) { orderDrag.targetId = target.dataset.id; if (target.dataset.id !== orderDrag.id) target.classList.add('drop-target'); }
    e.preventDefault();
  });
  const finishOrderDrag = e => {
    if (!orderDrag || (e && e.pointerId !== orderDrag.pointerId)) return;
    clearTimeout(orderTimer);
    const d = orderDrag;
    if (d.started && d.targetId && d.targetId !== d.id) {
      const all = todos(), t = today(), v = state.todoView;
      const open = all.filter(x => !x.completed && (v === 'today' ? core.isDate(x.due) && x.due <= t : !(core.isDate(x.due) && x.due <= t)));
      open.sort((a,b) => (a.manualOrder ?? 1e9) - (b.manualOrder ?? 1e9));
      const from = open.findIndex(x => x.id === d.id), to = open.findIndex(x => x.id === d.targetId);
      if (from >= 0 && to >= 0) { const [item] = open.splice(from,1); open.splice(to,0,item); open.forEach((x,i) => T().update(x.id,{manualOrder:i})); toast('Task order updated'); }
    }
    clearOrderDrag(); if (d.started) render();
  };
  root.addEventListener('pointerup', finishOrderDrag, true);
  root.addEventListener('pointercancel', finishOrderDrag, true);

  let drag = null, suppress = { until: 0, sid: '' };
  const swipeThreshold = w => Math.max(64, Math.min(110, w * .28));
  const SKIP = '.lp-check,.lp-order,.lp-mini,.lp-acts,input,select,textarea,a,[data-no-swipe],.lp-carousel,[data-carousel]';
  root.addEventListener('pointerdown', e => {
    if (!e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const host = e.target.closest && e.target.closest('.lp-swipe'); if (!host || e.target.closest(SKIP)) return;
    const cfg = swipeCfg(); if (!cfg[swipeGroup(host.dataset.swipe)]) return;
    drag = { host, fg: host.querySelector(':scope > .lp-swipe-fg'), x: e.clientX, y: e.clientY, id: e.pointerId, lock: false, dx: 0, w: host.offsetWidth || 320, cfg };
  });
  root.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.lock) {
      if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx) * .7) { drag = null; return; }       // vertical scrolling always wins
      if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.6) return;                          // not clearly horizontal yet
      drag.lock = true; drag.host.classList.add('dragging');
      const lab = a => SWIPE_ACTIONS[a] || ''; drag.host.querySelector('.lp-swipe-bg .r b').textContent = lab(drag.cfg.right === 'toggle' ? (drag.host.dataset.done === '1' ? 'incomplete' : 'complete') : drag.cfg.right);
      drag.host.querySelector('.lp-swipe-bg .l b').textContent = lab(drag.cfg.left === 'toggle' ? (drag.host.dataset.done === '1' ? 'incomplete' : 'complete') : drag.cfg.left);
      try { drag.fg.setPointerCapture(e.pointerId); } catch (_) {}
    }
    e.stopPropagation();
    drag.dx = dx;
    const t = swipeThreshold(drag.w), eased = Math.sign(dx) * (Math.abs(dx) <= t ? Math.abs(dx) : t + (Math.abs(dx) - t) * .35);
    drag.fg.style.transform = `translateX(${eased}px)`;
    drag.host.dataset.dir = dx > 0 ? 'r' : 'l';
    drag.host.classList.toggle('armed', Math.abs(dx) >= t);
  }, true);
  const endDrag = e => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag; drag = null; if (!d.lock) return;
    suppress = { until: Date.now() + 450, sid: d.host.dataset.sid };   // the tap that ends a drag must not open that row
    try { d.fg.releasePointerCapture(e.pointerId); } catch (_) {}
    const t = swipeThreshold(d.w), commit = e.type === 'pointerup' && Math.abs(d.dx) >= t, action = d.dx > 0 ? d.cfg.right : d.cfg.left;
    d.host.classList.remove('dragging', 'armed'); d.fg.style.transform = '';   // spring back; a state change re-renders the row
    if (commit) swipeApply(d.host.dataset.swipe, d.host.dataset.sid, action);
  };
  root.addEventListener('pointerup', endDrag, true); root.addEventListener('pointercancel', endDrag, true);
  root.addEventListener('click', e => { if (Date.now() < suppress.until && e.target.closest && e.target.closest('.lp-swipe')?.dataset.sid === suppress.sid) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
  // keyboard / switch-access alternative: Alt + ← / → on a focused row runs the mapped left / right action
  root.addEventListener('keydown', e => {
    if (!e.altKey || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft')) return;
    const host = e.target.closest && e.target.closest('.lp-swipe'); if (!host) return;
    const cfg = swipeCfg(); if (!cfg[swipeGroup(host.dataset.swipe)]) return;
    e.preventDefault(); swipeApply(host.dataset.swipe, host.dataset.sid, e.key === 'ArrowRight' ? cfg.right : cfg.left);
  });


  const A = {
    fab: () => { const target = { todo: 'new-todo', tasks: 'new-todo', today: 'new-todo', calendar: 'new-todo', goals: 'new-goal', habits: 'new-habit', insights: 'new-goal', plans: 'plan-new', planner: 'plan-new', tracker: 'new-goal' }[state.tab] || 'new-todo'; A[target]?.({}); },
    settings: () => {
      const c = swipeCfg(), opt = cur => Object.entries(SWIPE_ACTIONS).map(([k, l]) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${esc(l)}</option>`).join('');
      sheet('Settings', `<p class="lp-eyebrow">Interaction Preferences</p><h3 class="lp-set-h">Swipe Gestures</h3>
        <label class="lp-toggle"><input type="checkbox" name="todo" ${c.todo ? 'checked' : ''}><span><strong>To-do swipe gestures</strong><small>Swipe task rows to change their status.</small></span></label>
        <label class="lp-toggle"><input type="checkbox" name="goal" ${c.goal ? 'checked' : ''}><span><strong>Goal swipe gestures</strong><small>Goal tasks, milestones and goal cards.</small></span></label>
        <label class="lp-toggle"><input type="checkbox" name="habit" ${c.habit ? 'checked' : ''}><span><strong>Habit swipe gestures</strong><small>Swipe right to complete or left to mark incomplete. Unmarked habits count as incomplete.</small></span></label>
        <label class="lp-toggle"><input type="checkbox" name="sound" ${prefs.sound ? 'checked' : ''}><span><strong>Sound effects</strong><small>One app-wide sound setting for every Lyf Pro page.</small></span></label>
        ${field('Swipe right →', `<select name="right">${opt(c.right)}</select>`)}${field('← Swipe left', `<select name="left">${opt(c.left)}</select>`)}
        <p class="lp-muted">Defaults: swipe right marks complete, swipe left marks incomplete. Every change can be undone from the toast, and the check buttons always work (Alt + ← / → on a focused row also runs these actions).</p>
        <button type="button" class="lp-btn ghost" data-act="swipe-reset">Restore defaults</button>`,
        f => { const x = new FormData(f); prefs.swipe = { todo: x.get('todo') === 'on', habit: x.get('habit') === 'on', goal: x.get('goal') === 'on', right: String(x.get('right')), left: String(x.get('left')) }; prefs.sound = x.get('sound') === 'on'; savePrefs(); toast('Settings saved'); render(); });
    },
    'swipe-reset': () => { delete prefs.swipe; savePrefs(); closeSheet(); toast('Swipe gestures reset'); render(); },
    'goal-complete': () => { const g = G().get(state.goalId); if (!g) return; const next = !g.done; if (swipeSet('goal', g.id, next)) { next ? sfx.milestone() : sfx.confirm(); toast(next ? 'Goal completed' : 'Goal reopened', '', { label: 'Undo', fn: () => { swipeSet('goal', g.id, !next); render(); } }); render(); } else toast(GOAL_DERIVED, 'warn'); },
    exit: () => { close(); window.SheeshCloseApp?.(); },
    sound: () => { prefs.sound = !prefs.sound; savePrefs(); if (prefs.sound) sfx.confirm(); render(); },
    tab: d => { state.tab = d.tab; state.goalId = ''; state.habitId = ''; state.stack = []; render(); },
    back: () => { back(); },
    'sheet-close': closeSheet,
    'open-tracker': () => window.ShytphoneOpenApp?.('records'),
    insight: d => { if (INSIGHTS_TABS[d.k] && state.insight !== d.k) { state.insight = d.k; ins.play = {}; ins.sel = {}; render(); } },
    'ins-range': d => { ins.range = d.v === 'all' ? 'all' : Number(d.v); ins.sel = {}; ins.play = { all: true }; render(); },
    'ins-cat': d => { ins.cat = d.v; ins.sel.activity = null; ins.play = { activity: true }; render(); },
    'ins-goal': d => { ins.goal = d.id; ins.sel.goals = null; ins.play = { goals: true }; render(); },
    'ins-pt': d => selectPoint(d.chart, d.i),
    'ins-day': d => {
      const cell = insModel && insModel.heat.cells.find(c => c.date === d.date); if (!cell) return;
      ins.sel.day = d.date;
      root.querySelectorAll('.ins-hc[data-date]').forEach(b => { const on = b.dataset.date === d.date; b.classList.toggle('sel', on); b.setAttribute('aria-pressed', String(on)); });
      const tip = root.querySelector('.ins-tip[data-tip="day"]'); if (tip) { tip.innerHTML = dayTip(cell); tip.classList.remove('flash'); void tip.offsetWidth; tip.classList.add('flash'); }
    },
    'ins-todo': d => { state.tab = 'todo'; state.todoView = d.v; state.goalId = state.habitId = ''; state.stack = []; render(); },
    'link-tracker-goal': d => { state.stack.push({ g: state.goalId, h: state.habitId, t: state.tab }); state.goalId = d.id; state.goalPane = 'overview'; state.habitId = ''; render(); trackerPicker(G().get(d.id)); },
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
    'goal-add-menu': () => sheet('Add to this goal', `<button type="button" class="lp-pick" data-act="add-gtask" data-sub=""><span>+ Goal task</span></button><button type="button" class="lp-pick" data-act="add-sub" data-parent=""><span>+ Subgoal</span></button><button type="button" class="lp-pick" data-act="add-ms"><span>+ Milestone</span></button><button type="button" class="lp-pick" data-act="link-todo"><span>Link To-do</span></button><button type="button" class="lp-pick" data-act="link-habit"><span>Link habit</span></button><button type="button" class="lp-pick" data-act="link-tracker"><span>Link tracker</span></button>`, null, { noSubmit: true }),
    'del-goal': () => {
      const g = G().get(state.goalId); if (!g || !confirm('Delete "' + g.title + '"? Linked habits, tasks and Tracker items are kept and simply unlinked.')) return;
      habitsOfGoal(g.id).forEach(h => H().setGoal(h.id, ''));
      trackerLinks(g.id).forEach(l => R()?.setGoalLink?.(l.kind, l.id, ''));
      G().remove(g.id); sfx.confirm(); toast('Goal deleted'); back(true);
    },
    'new-habit': d => habitSheet(null, { goalId: state.goalId }, h => { if (!state.goalId) { state.stack.push({ g: '', h: '', t: state.tab }); state.habitId = h.id; } }),
    'edit-habit': d => habitSheet(H().get(d.id)),
    'del-habit': d => { const h = H().get(d.id); if (!h || !confirm('Delete habit "' + h.title + '" and its history? Linked goals are kept.')) return; H().remove(h.id); toast('Habit deleted'); back(true); },
    'habit-today': d => { const h = H().get(d.id); if (!h) return; const boolean = !h.trackType || h.trackType === 'boolean'; if (!boolean && core.habitState(h, today()) === 'unmarked') { valueSheet(h, today()); return; } setHabitState(h, today(), nextHabitState(core.habitState(h, today()))); },
    hday: d => { const h = H().get(d.id || state.habitId); if (!h) return; if (!h.trackType || h.trackType === 'boolean') setHabitState(h, d.date, nextHabitState(core.habitState(h, d.date))); else valueSheet(h, d.date); },
    'tracker-expand': d => { const k = 'trk:' + d.id; state.expanded.has(k) ? state.expanded.delete(k) : state.expanded.add(k); render(); },
    'chapter-toggle': d => {
      const done = d.done === '1';
      const ok = R()?.setChapterDone?.(d.id, !done);
      if (!ok) { toast('Could not update that chapter', 'warn'); return; }
      !done ? sfx.milestone() : sfx.confirm();
      G().recalculate?.();
      render();
    },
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
    'link-tracker': () => {
      const g = state.goalId && G().get(state.goalId);
      if (g) return trackerPicker(g);
      const all = goals();   // from Insights there is no open goal: pick the goal to link first
      sheet('Link Tracker to a goal', all.length ? all.map(x => `<button type="button" class="lp-pick" data-act="link-tracker-goal" data-id="${esc(x.id)}">${I.goals}<span>${esc(x.title)}</span></button>`).join('') : '<p class="lp-note">Create a goal first, then link a Tracker subject or chapter to it.</p>', null, { noSubmit: true });
    },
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

  root.addEventListener('click', e => {
    const el = e.target.closest('[data-act]'); if (!el || !root.contains(el)) return;
    const fn = A[el.dataset.act]; if (!fn) return;
    if (el.classList.contains('lp-check')) { el.classList.add('pop'); }
    try { fn(el.dataset, e); } catch (error) { console.error('Lyf Pro action failed', el.dataset.act, error); toast('That did not work. Nothing was lost.', 'warn'); }
  });

  root.addEventListener('keydown', e => {   // chart points are focusable <g role="button">: Enter / Space select them
    if ((e.key === 'Enter' || e.key === ' ') && e.target.classList && e.target.classList.contains('ins-pt')) { e.preventDefault(); e.target.dispatchEvent(new MouseEvent('click', { bubbles: true })); }
  });

  /* -------------------------------------------------------------- lifecycle */
  function back(forceRender) {
    if (sheetEl) { closeSheet(); return true; }
    if (state.goalId || state.habitId) { const prev = state.stack.pop(); state.goalId = prev?.g || ''; state.habitId = prev?.h || ''; if (prev?.t) state.tab = prev.t; render(); return true; }
    if (forceRender) render();
    return false;
  }
  function open() { state.open = true; root.classList.remove('hidden'); render(); ensureSharedStores(()=>{storesReady=true;if(state.open){render();migrateLegacy(true)}}); }
  function close() { state.open = false; closeSheet(); }
  let raf = 0;
  window.addEventListener('shytphone-data-changed', () => { if (!state.open || sheetEl || raf || press) return; raf = requestAnimationFrame(() => { raf = 0; if (press) return; render(); }); });
  /* compose('todo') is what the To-do widget's + button calls: land on the To-do page and open
     the real new-task sheet, so the widget never drops the user on a list with no composer. */
  function compose(kind) {
    if (kind !== 'todo') return false;
    state.tab = 'todo'; state.goalId = state.habitId = ''; render();
    A['new-todo']?.({});
    return true;
  }
  window.SheeshLyfPro = {
    open, close, compose,
    back: () => back(false),
    show: tab => { if (['todo', 'calendar', 'habits', 'goals', 'insights', 'plans', 'tasks', 'today', 'tracker'].includes(tab)) { state.tab = tab; state.goalId = state.habitId = ''; render(); } }
  };
})();
