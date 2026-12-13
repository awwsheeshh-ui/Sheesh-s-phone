/* Griply app surface shared by the in-phone mini-app and the independent Android wrapper. */
(() => {
  'use strict';
  const root = document.getElementById('griplyView') || document.getElementById('griplyApp');
  if (!root || !window.GriplyCore) return;
  const Core = window.GriplyCore;
  const tg = window.Telegram?.WebApp;
  const standalone = !!window.__GRIPLY_STANDALONE;
  const telegramUid = Number(tg?.initDataUnsafe?.user?.id) || 0;
  const localScope = standalone ? 'griply:' : telegramUid ? `shytphone:user:${telegramUid}:` : 'shytphone:guest:';
  const storageKey = localScope + 'griply:data:v1';
  const readLocal = () => { try { return JSON.parse(localStorage.getItem(storageKey) || 'null'); } catch (_) { return null; } };
  const writeLocal = value => { try { localStorage.setItem(storageKey, JSON.stringify(value)); } catch (_) {} };

  function callGriply(input) {
    const api = tg?.Serverless;
    if (standalone || !api?.call) return Promise.resolve(null);
    return new Promise((resolve, reject) => {
      let settled = false;
      const finish = (error, response) => {
        if (settled) return;
        settled = true;
        if (response === undefined && error && !(error instanceof Error) && !error.message && !error.error) { response = error; error = null; }
        if (error) return reject(error instanceof Error ? error : new Error(error.message || error.error || 'Griply storage is unavailable.'));
        const result = response?.result ?? response;
        if (result?.error) return reject(new Error(result.error));
        resolve(result || null);
      };
      try {
        const returned = api.call('griply', input, finish);
        if (returned?.then) returned.then(value => finish(null, value), finish);
      } catch (error) { finish(error); }
      setTimeout(() => { if (!settled) finish(new Error('Griply storage timed out.')); }, 8000);
    });
  }

  const adapter = {
    async load() {
      if (standalone && typeof window.GriplyAndroid?.loadSnapshot === 'function') {
        try {
          const native = JSON.parse(window.GriplyAndroid.loadSnapshot());
          if (native?.data && Core.validateDocument(native.data).ok) {
            const local = readLocal();
            if (!(Number(native.revision) > 0) && local?.updatedAt && Core.validateDocument(local).ok) {
              const migrated = JSON.parse(window.GriplyAndroid.saveSnapshot(JSON.stringify(local), 0));
              if (migrated?.ok) { writeLocal(local); return { data: local, revision: migrated.revision }; }
            }
            writeLocal(native.data);
            return { data: native.data, revision: native.revision, updatedAt: native.updatedAt };
          }
        } catch (_) {}
      }
      try {
        const remote = await callGriply({ action: 'load' });
        if (remote?.data && Core.validateDocument(remote.data).ok) {
          writeLocal(remote.data);
          return { data: remote.data, revision: remote.revision };
        }
      } catch (_) {}
      const local = readLocal();
      return local ? { data: local, revision: 0 } : { data: Core.emptyDocument(), revision: 0 };
    },
    async save(data, revision) {
      if (standalone && typeof window.GriplyAndroid?.saveSnapshot === 'function') {
        try {
          const result = JSON.parse(window.GriplyAndroid.saveSnapshot(JSON.stringify(data), Number(revision) || 0));
          if (result?.ok) writeLocal(data);
          return result;
        } catch (error) {
          return { ok: false, error: error.message || 'Android could not persist Griply data.' };
        }
      }
      writeLocal(data);
      try {
        const remote = await callGriply({ action: 'save', data, revision });
        if (remote?.conflict) return { ok: false, conflict: true, revision: remote.revision };
        if (remote && remote.ok === false) return { ok: false, error: remote.error || 'Griply could not save.' };
        if (remote?.ok) return { ok: true, revision: remote.revision };
      } catch (error) {
        // In-phone data remains locally mirrored and the JSON export stays available while offline.
        if (!standalone && tg?.Serverless?.call) return { ok: true, revision: Number(revision) + 1, offline: true };
      }
      return { ok: true, revision: Number(revision) + 1 };
    },
    readFallback: readLocal,
    writeFallback: writeLocal
  };

  let toastText = '';
  let query = '';
  let page = 'today';
  let taskFilter = 'today';
  let selectedDate = Core.today();
  let visibleMonth = new Date();
  let modal = null;
  let loaded = false;
  let savingLabel = 'Saved on this device';
  const store = Core.createStore(adapter, {
    onConflict: () => { savingLabel = 'A newer copy exists; export your local data before replacing it.'; showToast(savingLabel); }
  });
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const today = () => Core.today();
  const dateLabel = value => {
    const d = Core.dateFromISO(value);
    return d ? new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: d.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined }).format(d) : 'No date';
  };
  const timeLabel = value => {
    if (!value) return '';
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? '' : new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(d);
  };
  const tasks = () => store.list('tasks', { includeDeleted: true });
  const habits = () => store.list('habits');
  const goals = () => store.list('goals');
  const projects = () => store.list('projects');
  const areas = () => store.list('lifeAreas');
  const activeTasks = () => tasks().filter(item => !item.deletedAt);
  const findById = (collection, id) => store.list(collection, { includeDeleted: true }).find(item => item.id === id);
  const sortDate = (a, b) => String(a.dueDate || a.startAt || '9999').localeCompare(String(b.dueDate || b.startAt || '9999'));
  const completeCount = list => list.filter(item => item.completed).length;
  const makeIcon = name => {
    const paths = {
      sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/>',
      check: '<path d="m5 12 4 4L19 6"/>',
      calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
      leaf: '<path d="M20 4c-8 0-14 3-14 10a6 6 0 0 0 6 6c7 0 10-6 8-16Z"/><path d="M4 21c3-6 7-9 13-12"/>',
      target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
      more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
      search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
      plus: '<path d="M12 5v14M5 12h14"/>',
      arrow: '<path d="M5 12h14m-7-7 7 7-7 7"/>',
      star: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9L12 3Z"/>',
      trash: '<path d="M4 7h16M10 11v6m4-6v6M6 7l1 14h10l1-14M9 7V4h6v3"/>',
      back: '<path d="m15 18-6-6 6-6"/>',
      edit: '<path d="m4 16-.8 4.8L8 20l11-11-4-4L4 16Z"/><path d="m13.5 6.5 4 4"/>',
      clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
      folder: '<path d="M3 6h7l2 2h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6Z"/>',
      note: '<path d="M6 3h9l5 5v13H6z"/><path d="M14 3v6h6M9 13h8m-8 4h8"/>',
      chart: '<path d="M4 19V5m0 14h17M8 15l3-4 3 2 5-7"/>',
      settings: '<path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z"/><path d="m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.7-.6a8 8 0 0 1-1.5.9l-.3 1.8h-2.8l-.3-1.8a8 8 0 0 1-1.5-.9l-1.7.6-1.4-2.4 1.4-1.1a8 8 0 0 1 0-1.8l-1.4-1.1 1.4-2.4 1.7.6a8 8 0 0 1 1.5-.9l.3-1.8h2.8l.3 1.8a8 8 0 0 1 1.5.9l1.7-.6 1.4 2.4-1.4 1.1a8 8 0 0 1 0 1.8Z" transform="translate(-1 -1)"/>',
      close: '<path d="m6 6 12 12M18 6 6 18"/>',
      restore: '<path d="M3 12a9 9 0 1 0 2.6-6.4L3 8"/><path d="M3 3v5h5m4-1v5l3 2"/>',
      menu: '<path d="M4 6h16M4 12h16M4 18h16"/>'
    };
    return `<svg class="gr-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${paths[name] || paths.check}</svg>`;
  };
  function showToast(text) {
    toastText = String(text || 'Saved');
    renderBody();
    clearTimeout(showToast.timer);
    showToast.timer = setTimeout(() => { toastText = ''; renderBody(); }, 2300);
  }
  function titleBlock(eyebrow, title, caption = '') {
    return `<div class="gr-page-heading"><div><span>${esc(eyebrow)}</span><h2>${esc(title)}</h2>${caption ? `<p>${esc(caption)}</p>` : ''}</div></div>`;
  }
  function progressRing(value, label = '') {
    const pct = Math.max(0, Math.min(100, Number(value) || 0));
    return `<div class="gr-progress-ring" style="--gr-progress:${pct * 3.6}deg" role="img" aria-label="${pct}% ${esc(label)}"><span><strong>${pct}%</strong><small>${esc(label)}</small></span></div>`;
  }
  function emptyState(title, text, action, label) {
    return `<div class="gr-empty"><span class="gr-empty-mark">✳</span><strong>${esc(title)}</strong><p>${esc(text)}</p>${action ? `<button class="gr-primary" data-action="${esc(action)}">${esc(label || 'Create one')}</button>` : ''}</div>`;
  }
  function taskCard(task, compact = false) {
    const isLate = task.dueDate && task.dueDate < today() && !task.completed;
    const project = projects().find(item => item.id === task.projectId);
    const due = task.dueDate ? `<span class="gr-chip ${isLate ? 'is-late' : ''}">${makeIcon('calendar')}${esc(dateLabel(task.dueDate))}</span>` : '';
    const repeat = task.repeat && task.repeat !== 'none' ? `<span class="gr-chip">↻ ${esc(task.repeat)}</span>` : '';
    const tags = Array.isArray(task.tags) ? task.tags.slice(0, 2).map(tag => `<span class="gr-tag">${esc(tag)}</span>`).join('') : '';
    return `<article class="gr-task ${task.completed ? 'is-done' : ''} ${compact ? 'is-compact' : ''}">
      <button class="gr-task-check ${task.completed ? 'is-checked' : ''}" data-action="task-toggle" data-id="${esc(task.id)}" aria-label="${task.completed ? 'Mark incomplete' : 'Complete task'}">${task.completed ? makeIcon('check') : ''}</button>
      <button class="gr-task-main" data-action="edit" data-collection="tasks" data-id="${esc(task.id)}"><strong>${esc(task.title)}</strong>${task.notes ? `<span>${esc(task.notes)}</span>` : ''}<small>${due}${task.dueTime ? `<span class="gr-chip">${makeIcon('clock')}${esc(task.dueTime)}</span>` : ''}${project ? `<span class="gr-chip">${makeIcon('folder')}${esc(project.title)}</span>` : ''}${repeat}${tags}</small></button>
      <button class="gr-task-star ${task.favorite ? 'is-on' : ''}" data-action="task-star" data-id="${esc(task.id)}" aria-label="${task.favorite ? 'Remove favorite' : 'Add favorite'}">${makeIcon('star')}</button>
      ${Array.isArray(task.subtasks) && task.subtasks.length ? `<div class="gr-subtask-list">${task.subtasks.map(item => `<button class="gr-subtask ${item.completed ? 'is-done' : ''}" data-action="subtask-toggle" data-id="${esc(task.id)}" data-subtask-id="${esc(item.id)}" aria-pressed="${!!item.completed}"><span>${item.completed ? makeIcon('check') : ''}</span>${esc(item.title || item.text || 'Subtask')}</button>`).join('')}</div>` : ''}
    </article>`;
  }
  function habitCard(habit, date = today()) {
    const done = (habit.logs || []).includes(date);
    const streak = Core.habitStreak(habit, date);
    const consistency = Core.habitConsistency(habit, 30, date);
    return `<article class="gr-habit-card"><button class="gr-habit-check ${done ? 'is-checked' : ''}" data-action="habit-toggle" data-id="${esc(habit.id)}" data-date="${esc(date)}" aria-label="${done ? 'Undo habit for ' + date : 'Complete habit for ' + date}">${done ? makeIcon('check') : ''}</button><div class="gr-habit-copy"><strong>${esc(habit.title)}</strong><small>${esc(habit.target || 'Daily practice')}${streak ? ` · ${streak} day streak` : ''} · ${consistency}% this month</small></div><button class="gr-icon-btn" data-action="edit" data-collection="habits" data-id="${esc(habit.id)}" aria-label="Edit habit">${makeIcon('more')}</button></article>`;
  }
  function goalCard(goal) {
    const pct = Core.goalProgress(goal, activeTasks());
    const area = areas().find(item => item.id === goal.lifeAreaId);
    const deadline = goal.targetDate ? dateLabel(goal.targetDate) : 'No deadline';
    return `<button class="gr-goal-card" data-action="edit" data-collection="goals" data-id="${esc(goal.id)}"><span class="gr-goal-icon">${makeIcon('target')}</span><span class="gr-goal-copy"><strong>${esc(goal.title)}</strong><small>${esc(area?.title || 'Personal goal')} · ${esc(deadline)}</small><span class="gr-bar"><i style="width:${pct}%"></i></span><small>${pct}% complete</small></span><span class="gr-goal-chevron">${makeIcon('arrow')}</span></button>`;
  }
  function eventCard(event) {
    return `<button class="gr-event-card" data-action="edit" data-collection="events" data-id="${esc(event.id)}"><span class="gr-event-time">${esc(timeLabel(event.startAt) || 'All day')}</span><span><strong>${esc(event.title)}</strong><small>${esc(event.location || event.description || 'Event')}</small></span>${makeIcon('arrow')}</button>`;
  }
  function header() {
    return `<header class="gr-header"><button class="gr-brand" data-action="navigate" data-page="today" aria-label="Griply home"><span class="gr-brand-mark">G</span><span>Griply</span></button><div class="gr-header-actions"><span class="gr-save-state" aria-live="polite">${esc(savingLabel)}</span><button class="gr-icon-btn" data-action="search-toggle" aria-label="Search">${makeIcon('search')}</button><button class="gr-icon-btn" data-action="navigate" data-page="more" aria-label="More tools">${makeIcon('more')}</button></div>${query ? `<div class="gr-search"><label>${makeIcon('search')}<input id="grSearch" type="search" value="${esc(query)}" placeholder="Search tasks, goals, notes…" aria-label="Search Griply"><button data-action="search-clear" aria-label="Clear search">${makeIcon('close')}</button></label></div>` : ''}</header>`;
  }
  function bottomNav() {
    const nav = [['today', 'Today', 'sun'], ['tasks', 'Tasks', 'check'], ['calendar', 'Calendar', 'calendar'], ['habits', 'Habits', 'leaf'], ['goals', 'Goals', 'target']];
    return `<nav class="gr-bottom-nav" aria-label="Griply sections">${nav.map(([id, label, icon]) => `<button class="${page === id ? 'is-active' : ''}" data-action="navigate" data-page="${id}" aria-current="${page === id ? 'page' : 'false'}">${makeIcon(icon)}<span>${label}</span></button>`).join('')}</nav>`;
  }
  function todayScreen() {
    const key = today();
    const allTodayTasks = activeTasks().filter(task => task.dueDate === key);
    const todaysTasks = allTodayTasks.filter(task => !task.completed).sort(sortDate);
    const noDate = activeTasks().filter(task => !task.completed && !task.dueDate && !task.projectId).slice(0, 3);
    const todaysHabits = habits().filter(habit => Core.isHabitScheduled(habit, key));
    const todaysEvents = store.list('events').filter(event => String(event.startAt || '').slice(0, 10) === key).sort((a, b) => String(a.startAt).localeCompare(String(b.startAt)));
    const done = completeCount(allTodayTasks);
    const pct = allTodayTasks.length ? Math.round(done / allTodayTasks.length * 100) : 0;
    const friendly = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date());
    return `<div class="gr-dashboard">${titleBlock('YOUR DAY', friendly, 'Make a little progress on what matters.')}
      <section class="gr-day-card"><div><span class="gr-overline">TODAY AT A GLANCE</span><strong>${todaysTasks.length ? `${todaysTasks.length} tasks left` : 'A clear start'}</strong><small>${todaysHabits.length} habits planned${todaysEvents.length ? ` · ${todaysEvents.length} events` : ''}</small></div>${progressRing(pct, 'tasks')}</section>
      <form class="gr-quick-add" data-form="quick-task"><span>${makeIcon('plus')}</span><input name="title" maxlength="160" placeholder="Add a task to today" autocomplete="off" aria-label="Add a task to today"><button type="submit">Add</button></form>
      <section class="gr-section"><div class="gr-section-head"><h3>Today’s tasks</h3><button data-action="navigate" data-page="tasks">See all ${makeIcon('arrow')}</button></div>${todaysTasks.length ? `<div class="gr-task-list">${todaysTasks.slice(0, 5).map(task => taskCard(task, true)).join('')}</div>` : emptyState('Nothing due today', 'Capture a task or move something into your plan.', 'create-task', '＋ Add a task')}${noDate.length && !todaysTasks.length ? `<div class="gr-task-list gr-inbox-preview">${noDate.map(task => taskCard(task, true)).join('')}</div>` : ''}</section>
      ${todaysHabits.length ? `<section class="gr-section"><div class="gr-section-head"><h3>Your habits</h3><button data-action="navigate" data-page="habits">View habits ${makeIcon('arrow')}</button></div><div class="gr-habit-list">${todaysHabits.slice(0, 4).map(habit => habitCard(habit, key)).join('')}</div></section>` : `<section class="gr-section"><div class="gr-section-head"><h3>Build a rhythm</h3><button data-action="create" data-type="habit">＋ Add habit</button></div><p class="gr-muted">A small repeatable action can make the day easier.</p></section>`}
      ${todaysEvents.length ? `<section class="gr-section"><div class="gr-section-head"><h3>On your calendar</h3><button data-action="navigate" data-page="calendar">Open calendar ${makeIcon('arrow')}</button></div><div class="gr-event-list">${todaysEvents.map(eventCard).join('')}</div></section>` : ''}
      <section class="gr-section"><div class="gr-section-head"><h3>Keep moving</h3><button data-action="navigate" data-page="more">Explore ${makeIcon('arrow')}</button></div><div class="gr-shortcut-grid"><button data-action="navigate" data-page="projects">${makeIcon('folder')}Projects</button><button data-action="navigate" data-page="insights">${makeIcon('chart')}Insights</button><button data-action="navigate" data-page="notes">${makeIcon('note')}Notes</button><button data-action="navigate" data-page="areas">${makeIcon('leaf')}Life areas</button></div></section>
    </div>`;
  }
  function taskListForFilter(filter, term = '') {
    let list = tasks();
    if (filter === 'trash') list = list.filter(task => !!task.deletedAt);
    else list = list.filter(task => !task.deletedAt);
    if (filter === 'today') list = list.filter(task => !task.completed && task.dueDate === today());
    else if (filter === 'upcoming') list = list.filter(task => !task.completed && task.dueDate && task.dueDate > today());
    else if (filter === 'completed') list = list.filter(task => task.completed);
    else if (filter === 'favorites') list = list.filter(task => task.favorite && !task.completed);
    else if (filter === 'inbox') list = list.filter(task => !task.projectId && !task.goalId && !task.completed);
    else if (filter === 'all') list = list.filter(task => !task.completed);
    if (term) list = list.filter(task => `${task.title} ${task.notes || ''} ${(task.tags || []).join(' ')}`.toLowerCase().includes(term.toLowerCase()));
    return list.sort(sortDate);
  }
  function tasksScreen() {
    const filters = [['today', 'Today'], ['upcoming', 'Upcoming'], ['inbox', 'Inbox'], ['favorites', 'Starred'], ['completed', 'Done'], ['all', 'All'], ['trash', 'Trash']];
    const list = taskListForFilter(taskFilter, query);
    return `<div class="gr-page-content">${titleBlock('TASKS', query ? 'Search results' : 'Your tasks', `${list.length} ${list.length === 1 ? 'task' : 'tasks'} · capture, plan and finish.`)}
      <div class="gr-filter-row" role="tablist" aria-label="Task filters">${filters.map(([id, label]) => `<button class="${taskFilter === id ? 'is-active' : ''}" data-action="task-filter" data-filter="${id}" role="tab" aria-selected="${taskFilter === id}">${label}</button>`).join('')}</div>
      <div class="gr-list-tools"><span>${taskFilter === 'trash' ? 'Deleted tasks' : taskFilter === 'today' ? dateLabel(today()) : filters.find(f => f[0] === taskFilter)?.[1]}</span><button data-action="create" data-type="task">${makeIcon('plus')} New task</button></div>
      ${list.length ? `<div class="gr-task-list">${list.map(task => task.deletedAt ? `<article class="gr-task gr-trash-task"><span class="gr-task-main"><strong>${esc(task.title)}</strong><small>In trash · ${esc(dateLabel(task.dueDate))}</small></span><button class="gr-icon-btn" data-action="restore" data-id="${esc(task.id)}" aria-label="Restore task">${makeIcon('restore')}</button><button class="gr-icon-btn is-danger" data-action="delete-permanent" data-id="${esc(task.id)}" aria-label="Delete permanently">${makeIcon('trash')}</button></article>` : taskCard(task)).join('')}</div>` : emptyState(query ? 'No matches' : 'This list is clear', query ? 'Try a different word.' : 'Add a task to keep your next step visible.', 'create-task', '＋ Add a task')}
    </div>`;
  }
  function calendarScreen() {
    const year = visibleMonth.getFullYear(), month = visibleMonth.getMonth();
    const weekStartsOn = Number(store.snapshot().data.settings.weekStartsOn) || 0;
    const startDay = (new Date(year, month, 1).getDay() - weekStartsOn + 7) % 7;
    const count = new Date(year, month + 1, 0).getDate();
    const weekdays = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
    const labels = Array.from({ length: 7 }, (_, i) => weekdays.format(new Date(2024, 0, ((weekStartsOn + i) % 7) + 7)));
    const cells = Array(startDay).fill('<span class="gr-calendar-blank"></span>');
    for (let day = 1; day <= count; day++) {
      const date = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const hasTask = activeTasks().some(task => !task.completed && task.dueDate === date);
      const hasEvent = store.list('events').some(event => String(event.startAt || '').slice(0, 10) === date);
      cells.push(`<button class="gr-calendar-day ${date === selectedDate ? 'is-selected' : ''} ${date === today() ? 'is-today' : ''}" data-action="calendar-select" data-date="${date}" aria-label="${esc(dateLabel(date))}"><span>${day}</span>${hasTask || hasEvent ? '<i></i>' : ''}</button>`);
    }
    const agendaTasks = activeTasks().filter(task => !task.completed && task.dueDate === selectedDate).sort(sortDate);
    const agendaEvents = store.list('events').filter(event => String(event.startAt || '').slice(0, 10) === selectedDate).sort((a, b) => String(a.startAt).localeCompare(String(b.startAt)));
    return `<div class="gr-page-content">${titleBlock('PLAN', 'Calendar', 'See what is coming and give your plans a date.')}
      <section class="gr-calendar-card"><header><button class="gr-icon-btn" data-action="calendar-prev" aria-label="Previous month">${makeIcon('back')}</button><strong>${esc(new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(visibleMonth))}</strong><button class="gr-icon-btn" data-action="calendar-next" aria-label="Next month">${makeIcon('arrow')}</button></header><div class="gr-calendar-grid gr-weekdays">${labels.map(label => `<span>${esc(label.slice(0, 2))}</span>`).join('')}</div><div class="gr-calendar-grid">${cells.join('')}</div></section>
      <section class="gr-section gr-agenda"><div class="gr-section-head"><div><span class="gr-overline">AGENDA</span><h3>${esc(dateLabel(selectedDate))}</h3></div><button data-action="create" data-type="event">${makeIcon('plus')} Event</button></div>
      ${agendaEvents.length ? `<div class="gr-event-list">${agendaEvents.map(eventCard).join('')}</div>` : ''}${agendaTasks.length ? `<div class="gr-task-list">${agendaTasks.map(task => taskCard(task, true)).join('')}</div>` : ''}${!agendaEvents.length && !agendaTasks.length ? `<p class="gr-muted">No events or tasks planned for this date.</p>` : ''}
      <button class="gr-secondary gr-full" data-action="create" data-type="task">${makeIcon('plus')} Add task for this day</button></section>
    </div>`;
  }
  function habitsScreen() {
    const scheduled = habits().filter(habit => Core.isHabitScheduled(habit, selectedDate));
    const week = Array.from({ length: 7 }, (_, index) => {
      const d = new Date(); d.setDate(d.getDate() - 6 + index);
      const key = Core.today(d);
      const due = habits().filter(habit => Core.isHabitScheduled(habit, key));
      return { key, label: new Intl.DateTimeFormat(undefined, { weekday: 'narrow' }).format(d), done: due.filter(h => (h.logs || []).includes(key)).length, total: due.length };
    });
    return `<div class="gr-page-content">${titleBlock('HABITS', 'Show up for yourself', 'Track routines, streaks and steady progress.')}
      <div class="gr-habit-summary"><div><strong>${scheduled.filter(h => (h.logs || []).includes(selectedDate)).length}/${scheduled.length}</strong><span>Done today</span></div><div><strong>${habits().reduce((n, habit) => Math.max(n, Core.habitStreak(habit)), 0)}</strong><span>Best current streak</span></div><div><strong>${habits().length}</strong><span>Active habits</span></div></div>
      <section class="gr-section"><div class="gr-week-strip">${week.map(day => `<div class="${day.done ? 'has-done' : ''}"><i style="--gr-day-fill:${day.total ? Math.min(100, day.done / day.total * 100) : 0}%"></i><span>${day.label}</span></div>`).join('')}</section><div class="gr-section-head"><h3>Today’s rhythm</h3><button data-action="create" data-type="habit">${makeIcon('plus')} New habit</button></div>${scheduled.length ? `<div class="gr-habit-list">${scheduled.map(habit => habitCard(habit, selectedDate)).join('')}</div>` : emptyState('Start with one small habit', 'Choose a rhythm you can repeat and track it here.', 'create-habit', '＋ Create a habit')}</section>
      ${habits().length ? `<section class="gr-section"><div class="gr-section-head"><h3>All habits</h3><span class="gr-muted">Tap the habit to edit it</span></div><div class="gr-habit-list">${habits().filter(habit => !scheduled.includes(habit)).map(habit => habitCard(habit)).join('')}</div></section>` : ''}
    </div>`;
  }
  function goalsScreen() {
    const items = goals().sort((a, b) => Number(!!a.completed) - Number(!!b.completed));
    const totalProgress = items.length ? Math.round(items.reduce((n, goal) => n + Core.goalProgress(goal, activeTasks()), 0) / items.length) : 0;
    return `<div class="gr-page-content">${titleBlock('DIRECTION', 'Goals that move you', 'Turn a longer-term idea into clear next steps.')}
      <section class="gr-goal-summary">${progressRing(totalProgress, 'average')}<div><span class="gr-overline">YOUR ACTIVE GOALS</span><strong>${items.filter(g => !g.completed).length} in progress</strong><small>${items.filter(g => g.completed).length} completed · ${activeTasks().filter(t => t.goalId).length} linked tasks</small></div></section>
      <div class="gr-list-tools"><span>Goal board</span><button data-action="create" data-type="goal">${makeIcon('plus')} New goal</button></div>
      ${items.length ? `<div class="gr-goal-list">${items.map(goalCard).join('')}</div>` : emptyState('Pick a direction', 'Set a goal and connect tasks that move it forward.', 'create-goal', '＋ Create a goal')}
      <section class="gr-section"><div class="gr-section-head"><h3>Life areas</h3><button data-action="navigate" data-page="areas">Manage ${makeIcon('arrow')}</button></div>${areas().length ? `<div class="gr-area-chips">${areas().slice(0, 5).map(area => `<span>${esc(area.title)}</span>`).join('')}</div>` : `<p class="gr-muted">Create a life area to group goals by what matters to you.</p>`}</section>
    </div>`;
  }
  function moreScreen() {
    const options = [
      ['projects', 'Projects', 'folder', 'Group tasks into outcomes'], ['areas', 'Life areas', 'leaf', 'Connect your goals to what matters'],
      ['insights', 'Insights', 'chart', 'Review consistency and progress'], ['notes', 'Notes', 'note', 'Keep thoughts with your plans'], ['settings', 'Settings & data', 'settings', 'Theme, reminders and transfer']
    ];
    return `<div class="gr-page-content">${titleBlock('WORKSPACE', 'More from Griply', 'Keep your planning space organised.')}
      <div class="gr-more-list">${options.map(([id, label, icon, subtitle]) => `<button data-action="navigate" data-page="${id}"><span>${makeIcon(icon)}</span><span><strong>${label}</strong><small>${subtitle}</small></span>${makeIcon('arrow')}</button>`).join('')}</div>
      <section class="gr-section"><div class="gr-section-head"><h3>Quick capture</h3></div><div class="gr-shortcut-grid"><button data-action="create" data-type="task">${makeIcon('plus')}Task</button><button data-action="create" data-type="event">${makeIcon('calendar')}Event</button><button data-action="create" data-type="habit">${makeIcon('leaf')}Habit</button><button data-action="create" data-type="note">${makeIcon('note')}Note</button></div></section>
      <p class="gr-footnote">Griply saves on this device. Export a backup in Settings to move your data between versions.</p>
    </div>`;
  }
  function projectsScreen() {
    const list = projects().filter(project => !project.archived);
    return `<div class="gr-page-content">${titleBlock('PROJECTS', 'Move work forward', 'Collect tasks around a shared outcome.')}
      <div class="gr-list-tools"><span>${list.length} projects</span><button data-action="create" data-type="project">${makeIcon('plus')} New project</button></div>
      ${list.length ? `<div class="gr-project-list">${list.map(project => { const linked = activeTasks().filter(task => task.projectId === project.id); const pct = linked.length ? Math.round(completeCount(linked) / linked.length * 100) : 0; return `<button class="gr-project-card" data-action="edit" data-collection="projects" data-id="${esc(project.id)}"><span class="gr-project-color" style="--gr-project-color:${esc(project.color || '#9c8cff')}">${makeIcon('folder')}</span><span><strong>${esc(project.title)}</strong><small>${linked.length} tasks · ${pct}% complete${project.dueDate ? ` · due ${esc(dateLabel(project.dueDate))}` : ''}</small><span class="gr-bar"><i style="width:${pct}%"></i></span></span>${makeIcon('arrow')}</button>`; }).join('')}</div>` : emptyState('No projects yet', 'Make a project when a goal needs a set of related tasks.', 'create-project', '＋ Create a project')}
    </div>`;
  }
  function areasScreen() {
    const list = areas();
    return `<div class="gr-page-content">${titleBlock('LIFE AREAS', 'What matters to you', 'Give your goals context, not just deadlines.')}
      <div class="gr-list-tools"><span>${list.length} areas</span><button data-action="create" data-type="area">${makeIcon('plus')} New area</button></div>
      ${list.length ? `<div class="gr-area-list">${list.map(area => `<button class="gr-area-card" data-action="edit" data-collection="lifeAreas" data-id="${esc(area.id)}"><span class="gr-area-mark" style="--gr-area-color:${esc(area.color || '#93d7bd')}">${makeIcon('leaf')}</span><span><strong>${esc(area.title)}</strong><small>${esc(area.vision || 'Add a short vision for this part of life.')}</small><small>${goals().filter(goal => goal.lifeAreaId === area.id).length} goals</small></span>${makeIcon('arrow')}</button>`).join('')}</div>` : emptyState('Name what matters', 'Create life areas such as health, learning, relationships or work.', 'create-area', '＋ Add life area')}
    </div>`;
  }
  function notesScreen() {
    const list = store.list('notes').sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned));
    return `<div class="gr-page-content">${titleBlock('NOTES', 'A place for the details', 'Keep reflections and ideas alongside your plans.')}
      <div class="gr-list-tools"><span>${list.length} notes</span><button data-action="create" data-type="note">${makeIcon('plus')} New note</button></div>
      ${list.length ? `<div class="gr-note-list">${list.map(note => `<button class="gr-note-card ${note.pinned ? 'is-pinned' : ''}" data-action="edit" data-collection="notes" data-id="${esc(note.id)}"><span>${note.pinned ? makeIcon('star') : makeIcon('note')}</span><span><strong>${esc(note.title || 'Untitled note')}</strong><small>${esc(note.body || 'No text yet')}</small><small>${esc(new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(new Date(note.updatedAt)))}</small></span></button>`).join('')}</div>` : emptyState('Capture a thought', 'Notes stay local to your Griply data and can be included in an export.', 'create-note', '＋ Add a note')}
    </div>`;
  }
  function insightsScreen() {
    const lastSeven = Array.from({ length: 7 }, (_, index) => { const d = new Date(); d.setDate(d.getDate() - 6 + index); const date = Core.today(d); const done = activeTasks().filter(task => task.completedAt && Core.today(new Date(task.completedAt)) === date).length; return { date, done, label: new Intl.DateTimeFormat(undefined, { weekday: 'short' }).format(d) }; });
    const max = Math.max(1, ...lastSeven.map(day => day.done));
    const thisWeek = lastSeven.reduce((n, day) => n + day.done, 0);
    const avgHabit = habits().length ? Math.round(habits().reduce((n, habit) => n + Core.habitConsistency(habit), 0) / habits().length) : 0;
    const activeGoals = goals().filter(goal => !goal.completed);
    const avgGoal = activeGoals.length ? Math.round(activeGoals.reduce((n, goal) => n + Core.goalProgress(goal, activeTasks()), 0) / activeGoals.length) : 0;
    return `<div class="gr-page-content">${titleBlock('INSIGHTS', 'Notice your progress', 'Small patterns help you adjust the plan.')}
      <div class="gr-insight-cards"><article><span>Tasks done · 7 days</span><strong>${thisWeek}</strong><small>${activeTasks().filter(task => !task.completed).length} still open</small></article><article><span>Habit consistency</span><strong>${avgHabit}%</strong><small>Across the last 30 days</small></article><article><span>Goal progress</span><strong>${avgGoal}%</strong><small>${activeGoals.length} active goals</small></article></div>
      <section class="gr-section"><div class="gr-section-head"><h3>Tasks completed</h3><span class="gr-muted">Last 7 days</span></div><div class="gr-week-chart" role="img" aria-label="Tasks completed by day">${lastSeven.map(day => `<div><span>${day.done}</span><i style="--gr-chart-height:${Math.max(8, day.done / max * 100)}%"></i><small>${esc(day.label)}</small></div>`).join('')}</div></section>
      <section class="gr-section"><div class="gr-section-head"><h3>Habit momentum</h3><span class="gr-muted">Current streaks</span></div>${habits().length ? `<div class="gr-habit-list">${habits().map(habit => `<div class="gr-insight-row"><span>${esc(habit.title)}</span><strong>${Core.habitStreak(habit)} day${Core.habitStreak(habit) === 1 ? '' : 's'}</strong></div>`).join('')}</div>` : `<p class="gr-muted">Add a habit to see streaks and consistency here.</p>`}</section>
    </div>`;
  }
  function settingsScreen() {
    const settings = store.snapshot().data.settings;
    return `<div class="gr-page-content">${titleBlock('PREFERENCES', 'Settings & data', 'Your Griply data stays on this device unless you move it.')}
      <section class="gr-settings-card"><h3>Appearance</h3><label class="gr-setting-row"><span><strong>Theme</strong><small>Choose how Griply looks.</small></span><select name="theme" data-setting="theme"><option value="dark" ${settings.theme === 'dark' ? 'selected' : ''}>Dark</option><option value="light" ${settings.theme === 'light' ? 'selected' : ''}>Light</option><option value="system" ${settings.theme === 'system' ? 'selected' : ''}>Use device</option></select></label><label class="gr-setting-row"><span><strong>Week starts on</strong><small>Used by the calendar and weekly summaries.</small></span><select name="weekStartsOn" data-setting="weekStartsOn"><option value="1" ${settings.weekStartsOn === 1 ? 'selected' : ''}>Monday</option><option value="0" ${settings.weekStartsOn === 0 ? 'selected' : ''}>Sunday</option><option value="6" ${settings.weekStartsOn === 6 ? 'selected' : ''}>Saturday</option></select></label></section>
      <section class="gr-settings-card"><h3>Back up and move your data</h3><p>Griply exports a versioned JSON file that can be imported by either edition.</p><div class="gr-settings-actions"><button class="gr-primary" data-action="export">${makeIcon('arrow')} Export data</button><button class="gr-secondary" data-action="import">Import JSON</button><input type="file" accept="application/json,.json" data-action="import-file" hidden></div><small class="gr-setting-hint">Import replaces the current Griply data after the file passes validation.</small></section>
      <section class="gr-settings-card"><h3>Reminders</h3><p>Calendar and task reminders use the Android local-notification service when the host provides it. Calendar sync, account sync and online sign-in are not configured in this repository.</p><button class="gr-secondary" data-action="notifications">Enable notifications</button></section>
      <p class="gr-footnote">Griply ${esc(window.GriplyVersion || '1.0.0')} · Data schema ${Core.SCHEMA_VERSION} · ${esc(savingLabel)}</p>
    </div>`;
  }
  function searchScreen() {
    const term = query.trim().toLowerCase();
    const matches = term ? [
      ...activeTasks().filter(item => `${item.title} ${item.notes || ''} ${(item.tags || []).join(' ')}`.toLowerCase().includes(term)).map(item => ({ kind: 'Task', collection: 'tasks', item })),
      ...goals().filter(item => `${item.title} ${item.description || ''}`.toLowerCase().includes(term)).map(item => ({ kind: 'Goal', collection: 'goals', item })),
      ...habits().filter(item => item.title.toLowerCase().includes(term)).map(item => ({ kind: 'Habit', collection: 'habits', item })),
      ...store.list('notes').filter(item => `${item.title} ${item.body || ''}`.toLowerCase().includes(term)).map(item => ({ kind: 'Note', collection: 'notes', item }))
    ] : [];
    return `<div class="gr-page-content">${titleBlock('SEARCH', 'Find something', `${matches.length} matching records`)}${matches.length ? `<div class="gr-more-list">${matches.map(({ kind, collection, item }) => `<button data-action="edit" data-collection="${collection}" data-id="${esc(item.id)}"><span>${makeIcon(collection === 'tasks' ? 'check' : collection === 'notes' ? 'note' : collection === 'habits' ? 'leaf' : 'target')}</span><span><strong>${esc(item.title)}</strong><small>${kind}</small></span>${makeIcon('arrow')}</button>`).join('')}</div>` : emptyState('Search your workspace', 'Look across tasks, goals, habits and notes.')}</div>`;
  }

  function renderBody() {
    if (!root.querySelector('.gr-app')) return;
    const data = store.snapshot().data;
    root.querySelector('.gr-app').dataset.theme = data.settings.theme === 'system' ? 'dark' : data.settings.theme;
    const body = root.querySelector('#grBody');
    if (!body) return;
    const views = { today: todayScreen, tasks: tasksScreen, calendar: calendarScreen, habits: habitsScreen, goals: goalsScreen, more: moreScreen, projects: projectsScreen, areas: areasScreen, notes: notesScreen, insights: insightsScreen, settings: settingsScreen, search: searchScreen };
    body.innerHTML = (views[page] || todayScreen)() + (toastText ? `<div class="gr-toast" role="status">${esc(toastText)}</div>` : '') + modalHtml();
    root.querySelectorAll('.gr-bottom-nav button').forEach(button => {
      button.classList.toggle('is-active', button.dataset.page === page);
      button.setAttribute('aria-current', button.dataset.page === page ? 'page' : 'false');
    });
    root.querySelectorAll('[data-action="import-file"]').forEach(input => input.hidden = true);
  }
  function render() {
    const previousSearch = root.querySelector('#grSearch')?.value || query;
    if (previousSearch) query = previousSearch;
    root.innerHTML = `<div class="gr-app" data-theme="dark">${header()}<main id="grBody" class="gr-body" tabindex="-1"></main>${bottomNav()}</div>`;
    renderBody();
  }

  const value = (record, key, fallback = '') => record?.[key] == null ? fallback : record[key];
  const field = (label, name, record, { type = 'text', placeholder = '', required = false, valueOverride, options, wide = false, multiple = false } = {}) => {
    const current = valueOverride !== undefined ? valueOverride : value(record, name, '');
    const cls = wide ? ' class="gr-field gr-field-wide"' : ' class="gr-field"';
    if (type === 'textarea') return `<label${cls}><span>${esc(label)}</span><textarea name="${esc(name)}" placeholder="${esc(placeholder)}" ${required ? 'required' : ''}>${esc(current)}</textarea></label>`;
    if (type === 'select') return `<label${cls}><span>${esc(label)}</span><select name="${esc(name)}">${(options || []).map(([option, title]) => `<option value="${esc(option)}" ${String(current) === String(option) ? 'selected' : ''}>${esc(title)}</option>`).join('')}</select></label>`;
    if (type === 'checkbox') return `<label class="gr-check-field"><input type="checkbox" name="${esc(name)}" ${current ? 'checked' : ''}><span>${esc(label)}</span></label>`;
    return `<label${cls}><span>${esc(label)}</span><input type="${esc(type)}" name="${esc(name)}" value="${esc(current)}" placeholder="${esc(placeholder)}" ${required ? 'required' : ''} ${multiple ? 'multiple' : ''}></label>`;
  };
  function pickOptions(items, selected, empty = 'None') {
    return [['', empty], ...items.map(item => [item.id, item.title])];
  }
  function modalHtml() {
    if (!modal) return '';
    const { type, id } = modal;
    const collection = type === 'area' ? 'lifeAreas' : type === 'task' ? 'tasks' : type === 'goal' ? 'goals' : type === 'habit' ? 'habits' : type === 'project' ? 'projects' : type === 'event' ? 'events' : type === 'note' ? 'notes' : 'tags';
    const record = id ? findById(collection, id) : null;
    const heading = record ? `Edit ${type === 'area' ? 'life area' : type}` : `New ${type === 'area' ? 'life area' : type}`;
    const saveLabel = record ? 'Save changes' : `Create ${type === 'area' ? 'life area' : type}`;
    let fields = '';
    if (type === 'task') {
      fields = field('Task name', 'title', record, { placeholder: 'What needs doing?', required: true, wide: true }) + field('Notes', 'notes', record, { type: 'textarea', placeholder: 'Add context or a next step', wide: true }) + '<div class="gr-field-row">' + field('Due date', 'dueDate', record, { type: 'date', valueOverride: record?.dueDate || (page === 'calendar' ? selectedDate : '') }) + field('Time', 'dueTime', record, { type: 'time' }) + '</div><div class="gr-field-row">' + field('Priority', 'priority', record, { type: 'select', valueOverride: record?.priority || 'normal', options: [['low', 'Low'], ['normal', 'Normal'], ['high', 'High']] }) + field('Repeat', 'repeat', record, { type: 'select', options: [['none', 'Does not repeat'], ['daily', 'Daily'], ['weekly', 'Weekly'], ['monthly', 'Monthly'], ['yearly', 'Yearly']] }) + '</div><div class="gr-field-row">' + field('Project', 'projectId', record, { type: 'select', options: pickOptions(projects()) }) + field('Goal', 'goalId', record, { type: 'select', options: pickOptions(goals()) }) + '</div>' + field('Life area', 'lifeAreaId', record, { type: 'select', options: pickOptions(areas()) }) + field('Tags', 'tagsText', null, { placeholder: 'Separate tags with commas', valueOverride: (record?.tags || []).join(', '), wide: true }) + field('Subtasks', 'subtasksText', null, { type: 'textarea', placeholder: 'One subtask per line', valueOverride: (record?.subtasks || []).map(item => item.title || item.text || '').join('\n'), wide: true }) + '<div class="gr-check-row">' + field('Star this task', 'favorite', record, { type: 'checkbox' }) + field('Remind me', 'reminderEnabled', record, { type: 'checkbox' }) + '</div>';
    } else if (type === 'habit') {
      const selectedDays = Array.isArray(record?.days) ? record.days : [1, 2, 3, 4, 5];
      fields = field('Habit name', 'title', record, { placeholder: 'What do you want to repeat?', required: true, wide: true }) + field('Schedule', 'schedule', record, { type: 'select', valueOverride: record?.schedule || 'daily', options: [['daily', 'Every day'], ['weekdays', 'Weekdays'], ['weekends', 'Weekends'], ['weekly', 'Selected days'], ['monthly', 'Monthly']] }) + `<fieldset class="gr-field gr-field-wide gr-days" ${record?.schedule === 'weekly' ? '' : 'hidden'}><legend>Days for a weekly schedule</legend>${['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((day, index) => `<label><input name="days" type="checkbox" value="${index}" ${selectedDays.includes(index) ? 'checked' : ''}><span>${day}</span></label>`).join('')}</fieldset>` + `<label class="gr-field gr-field-wide gr-monthly-field" ${record?.schedule === 'monthly' ? '' : 'hidden'}><span>Day of month</span><input type="number" name="monthDay" min="1" max="31" value="${esc(record?.monthDay || 1)}"></label>` + '<div class="gr-field-row">' + field('Target', 'targetAmount', record, { type: 'number', placeholder: '1' }) + field('Unit', 'unit', record, { placeholder: 'e.g. pages, minutes' }) + '</div>' + field('Connect to a goal', 'goalId', record, { type: 'select', options: pickOptions(goals()) });
    } else if (type === 'goal') {
      fields = field('Goal name', 'title', record, { placeholder: 'What would feel meaningful?', required: true, wide: true }) + field('Why this matters', 'description', record, { type: 'textarea', placeholder: 'Keep your reason visible', wide: true }) + '<div class="gr-field-row">' + field('Start date', 'startDate', record, { type: 'date' }) + field('Target date', 'targetDate', record, { type: 'date' }) + '</div>' + field('Life area', 'lifeAreaId', record, { type: 'select', options: pickOptions(areas()) }) + field('Project', 'projectId', record, { type: 'select', options: pickOptions(projects()) }) + field('Progress', 'progress', record, { type: 'number', placeholder: '0' });
    } else if (type === 'project') {
      fields = field('Project name', 'title', record, { placeholder: 'What are you working toward?', required: true, wide: true }) + field('Description', 'description', record, { type: 'textarea', placeholder: 'A short outcome or definition of done', wide: true }) + '<div class="gr-field-row">' + field('Due date', 'dueDate', record, { type: 'date' }) + field('Status', 'status', record, { type: 'select', options: [['active', 'Active'], ['on-hold', 'On hold'], ['completed', 'Completed']] }) + '</div>' + field('Life area', 'lifeAreaId', record, { type: 'select', options: pickOptions(areas()) }) + field('Color', 'color', record, { type: 'color', valueOverride: record?.color || '#8f7cf5' });
    } else if (type === 'area') {
      fields = field('Life area name', 'title', record, { placeholder: 'e.g. Health, Learning, Work', required: true, wide: true }) + field('Vision', 'vision', record, { type: 'textarea', placeholder: 'How would you like this area to feel?', wide: true }) + field('Color', 'color', record, { type: 'color', valueOverride: record?.color || '#8bd6b7' });
    } else if (type === 'event') {
      const starts = record?.startAt || `${selectedDate}T09:00`;
      fields = field('Event name', 'title', record, { placeholder: 'What is happening?', required: true, wide: true }) + field('Details', 'description', record, { type: 'textarea', placeholder: 'Add a note', wide: true }) + '<div class="gr-field-row">' + field('Starts', 'startAt', record, { type: 'datetime-local', valueOverride: starts }) + field('Ends', 'endAt', record, { type: 'datetime-local', valueOverride: record?.endAt || '' }) + '</div>' + field('Location', 'location', record, { placeholder: 'Optional' }) + '<div class="gr-field-row">' + field('Reminder', 'reminderMinutes', record, { type: 'select', options: [['0', 'None'], ['5', '5 minutes before'], ['15', '15 minutes before'], ['60', '1 hour before']] }) + '</div>' + field('Guests', 'guestsText', null, { placeholder: 'Names or email addresses, separated by commas', valueOverride: (record?.guests || []).join(', '), wide: true });
    } else if (type === 'note') {
      fields = field('Title', 'title', record, { placeholder: 'A thought to keep', wide: true }) + field('Note', 'body', record, { type: 'textarea', placeholder: 'Write here…', wide: true }) + field('Pin this note', 'pinned', record, { type: 'checkbox' });
    } else {
      fields = field('Tag name', 'title', record, { placeholder: 'Tag', required: true, wide: true }) + field('Color', 'color', record, { type: 'color', valueOverride: record?.color || '#a493fa' });
    }
    return `<div class="gr-modal-backdrop" data-action="modal-backdrop"><section class="gr-modal" role="dialog" aria-modal="true" aria-labelledby="grModalTitle"><header><div><span class="gr-overline">GRIPLY</span><h3 id="grModalTitle">${esc(heading)}</h3></div><button class="gr-icon-btn" type="button" data-action="modal-close" aria-label="Close">${makeIcon('close')}</button></header><form data-form="record" data-type="${esc(type)}" data-id="${esc(id || '')}"><div class="gr-form-fields">${fields}</div><footer>${record ? `<button class="gr-text-danger" type="button" data-action="record-delete" data-collection="${esc(collection)}" data-id="${esc(record.id)}">${makeIcon('trash')} Delete</button>` : '<span></span>'}<button class="gr-primary" type="submit">${esc(saveLabel)}</button></footer></form></section></div>`;
  }

  function splitTags(value) { return String(value || '').split(',').map(item => item.trim()).filter(Boolean).slice(0, 20); }
  function localDateTime(value) { return value ? String(value) : ''; }
  function recordFromForm(form) {
    const type = form.dataset.type;
    const data = new FormData(form);
    const result = {};
    for (const [key, value] of data.entries()) if (key !== 'days') result[key] = String(value);
    if (type === 'task') {
      result.favorite = data.has('favorite'); result.reminderEnabled = data.has('reminderEnabled');
      result.tags = splitTags(data.get('tagsText')); result.subtasks = String(data.get('subtasksText') || '').split('\n').map(text => text.trim()).filter(Boolean).map((title, index) => ({ id: `sub_${index}_${Date.now().toString(36)}`, title, completed: false }));
      result.completed = !!findById('tasks', form.dataset.id)?.completed;
      result.priority = ['low', 'normal', 'high'].includes(result.priority) ? result.priority : 'normal';
      result.repeat = ['none', 'daily', 'weekly', 'monthly', 'yearly'].includes(result.repeat) ? result.repeat : 'none';
      result.reminderMinutes = result.reminderEnabled ? 15 : 0;
      result.subtasks = result.subtasks.map((item, index) => ({ ...item, id: findById('tasks', form.dataset.id)?.subtasks?.[index]?.id || item.id, completed: !!findById('tasks', form.dataset.id)?.subtasks?.[index]?.completed }));
      delete result.tagsText; delete result.subtasksText; delete result.reminderEnabled;
    } else if (type === 'habit') {
      result.days = data.getAll('days').map(Number); result.logs = findById('habits', form.dataset.id)?.logs || [];
      result.target = `${result.targetAmount || 1} ${result.unit || 'times'}`.trim(); result.archived = false;
      delete result.targetAmount;
    } else if (type === 'goal') {
      result.progress = Math.max(0, Math.min(100, Number(result.progress) || 0)); result.completed = result.progress >= 100;
    } else if (type === 'project') {
      result.status = ['active', 'on-hold', 'completed'].includes(result.status) ? result.status : 'active';
      result.archived = false;
    } else if (type === 'event') {
      result.startAt = localDateTime(result.startAt); result.endAt = localDateTime(result.endAt);
      result.reminderMinutes = Math.max(0, Number(result.reminderMinutes) || 0); result.guests = splitTags(data.get('guestsText'));
      result.repeat = ['none', 'daily', 'weekly', 'monthly', 'yearly'].includes(result.repeat) ? result.repeat : 'none';
      delete result.guestsText;
    } else if (type === 'note') {
      result.pinned = data.has('pinned');
    } else if (type === 'area') {
      result.archived = false;
    }
    return result;
  }
  async function saveRecord(form) {
    const type = form.dataset.type, id = form.dataset.id, collection = type === 'area' ? 'lifeAreas' : type === 'tag' ? 'tags' : `${type}s`;
    const payload = recordFromForm(form);
    if (type === 'event' && !payload.startAt) throw new Error('Choose a start date and time.');
    let savedRecord;
    if (id) { await store.update(collection, id, payload); savedRecord = findById(collection, id); }
    else { const result = await store.add(collection, payload); savedRecord = result.value; }
    modal = null;
    savingLabel = 'Saved on this device';
    render();
    if (type === 'event' || type === 'task') scheduleReminder(savedRecord?.id || id);
    showToast(id ? 'Changes saved' : `${type === 'area' ? 'Life area' : type[0].toUpperCase() + type.slice(1)} created`);
  }
  function reminderId(id) { return `griply_${String(id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(-48)}`; }
  async function scheduleReminder(id) {
    const event = findById('events', id);
    const task = findById('tasks', id);
    const native = window.GriplyAndroid;
    try { native?.cancelReminder?.(reminderId(id)); } catch (_) {}
    const plugin = window.Capacitor?.Plugins?.LocalNotifications;
    const notificationId = Math.abs(hashId(id));
    try { await plugin?.cancel?.({ notifications: [{ id: notificationId }] }); } catch (_) {}
    const enabled = event ? Number(event.reminderMinutes) > 0 : !!task?.reminderEnabled;
    if ((!event && !task) || !enabled) return;
    const sourceTime = event?.startAt || `${task.dueDate}T${task.dueTime || '09:00'}`;
    const minutes = event ? Number(event.reminderMinutes) : Number(task.reminderMinutes) || 15;
    const start = new Date(sourceTime).getTime() - minutes * 60_000;
    if (!Number.isFinite(start) || start <= Date.now()) return;
    try {
      const title = event?.title || task.title;
      const body = event?.location || event?.description || (task ? 'Task due soon' : 'Starting soon');
      if (native?.scheduleReminder) { native.scheduleReminder(reminderId(id), title, body, start); return; }
      if (plugin?.schedule) {
        const permission = await plugin.checkPermissions?.();
        if (permission?.display === 'granted') await plugin.schedule({ notifications: [{ id: notificationId, title, body, schedule: { at: new Date(start) } }] });
      }
    } catch (_) {}
  }
  function cancelReminder(id) {
    try { window.GriplyAndroid?.cancelReminder?.(reminderId(id)); } catch (_) {}
    const plugin = window.Capacitor?.Plugins?.LocalNotifications;
    try { plugin?.cancel?.({ notifications: [{ id: Math.abs(hashId(id)) }] }); } catch (_) {}
  }
  function hashId(value) { let hash = 0; for (const char of String(value)) hash = (hash * 31 + char.charCodeAt(0)) | 0; return hash || 1; }
  async function handleClick(event) {
    const button = event.target.closest('[data-action]');
    if (!button || !root.contains(button)) return;
    const action = button.dataset.action;
    try {
      if (action === 'navigate') { page = button.dataset.page || 'today'; if (page !== 'calendar') selectedDate = selectedDate || today(); render(); return; }
      if (action === 'create') { modal = { type: button.dataset.type }; renderBody(); return; }
      if (action === 'create-task') { modal = { type: 'task' }; renderBody(); return; }
      if (action === 'create-habit') { modal = { type: 'habit' }; renderBody(); return; }
      if (action === 'create-goal') { modal = { type: 'goal' }; renderBody(); return; }
      if (action === 'create-project') { modal = { type: 'project' }; renderBody(); return; }
      if (action === 'create-area') { modal = { type: 'area' }; renderBody(); return; }
      if (action === 'create-note') { modal = { type: 'note' }; renderBody(); return; }
      if (action === 'edit') { modal = { type: button.dataset.collection === 'lifeAreas' ? 'area' : button.dataset.collection.replace(/s$/, ''), id: button.dataset.id }; renderBody(); return; }
      if (action === 'modal-close' || (action === 'modal-backdrop' && event.target === button)) { modal = null; renderBody(); return; }
      if (action === 'task-filter') { taskFilter = button.dataset.filter; renderBody(); return; }
      if (action === 'task-toggle') {
        const task = findById('tasks', button.dataset.id);
        await store.completeTask(button.dataset.id);
        if (task?.completed) scheduleReminder(task.id); else cancelReminder(task?.id);
        const next = task?.repeat && task.repeat !== 'none' ? store.list('tasks').find(item => item.sourceTaskId === task.id && item.dueDate === Core.nextRepeatDate(task, task.dueDate || today())) : null;
        if (next) scheduleReminder(next.id);
        render(); return;
      }
      if (action === 'task-star') { const task = findById('tasks', button.dataset.id); if (task) await store.update('tasks', task.id, { favorite: !task.favorite }); renderBody(); return; }
      if (action === 'subtask-toggle') { const task = findById('tasks', button.dataset.id); if (task) await store.update('tasks', task.id, { subtasks: (task.subtasks || []).map(item => item.id === button.dataset.subtaskId ? { ...item, completed: !item.completed } : item) }); renderBody(); return; }
      if (action === 'habit-toggle') { await store.toggleHabit(button.dataset.id, button.dataset.date || today()); renderBody(); return; }
      if (action === 'calendar-prev' || action === 'calendar-next') { visibleMonth = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() + (action === 'calendar-prev' ? -1 : 1), 1); renderBody(); return; }
      if (action === 'calendar-select') { selectedDate = button.dataset.date; renderBody(); return; }
      if (action === 'record-delete') { if (['tasks', 'events'].includes(button.dataset.collection)) cancelReminder(button.dataset.id); await store.remove(button.dataset.collection, button.dataset.id); modal = null; render(); showToast('Moved to trash'); return; }
      if (action === 'restore') { await store.update('tasks', button.dataset.id, { deletedAt: null }); scheduleReminder(button.dataset.id); renderBody(); showToast('Task restored'); return; }
      if (action === 'delete-permanent') { cancelReminder(button.dataset.id); await store.remove('tasks', button.dataset.id, { permanent: true }); renderBody(); showToast('Task deleted'); return; }
      if (action === 'search-toggle') { query = query ? '' : ' '; page = 'search'; render(); root.querySelector('#grSearch')?.focus(); return; }
      if (action === 'search-clear') { query = ''; page = 'tasks'; render(); return; }
      if (action === 'export') { exportData(); return; }
      if (action === 'import') { root.querySelector('[data-action="import-file"]')?.click(); return; }
      if (action === 'notifications') { await requestNotificationPermission(); return; }
    } catch (error) { showToast(error.message || 'Could not complete that action'); }
  }
  function exportData() {
    const text = JSON.stringify(store.snapshot(), null, 2);
    const name = `griply-backup-${today()}.json`;
    if (window.SheeshPlatform?.exportDocument && !standalone) { window.SheeshPlatform.exportDocument(name, text, 'application/json'); return; }
    const file = new Blob([text], { type: 'application/json' });
    const url = URL.createObjectURL(file); const link = document.createElement('a');
    link.href = url; link.download = name; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1500);
    showToast('Backup exported');
  }
  async function importFile(input) {
    const file = input.files?.[0]; if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      const check = Core.validateDocument(data);
      if (!check.ok) throw new Error(check.error);
      if (!window.confirm('Import this Griply backup and replace the current data?')) return;
      await store.replace(data);
      page = 'today'; modal = null; render(); showToast('Griply data imported');
    } catch (error) { showToast(error.message || 'Could not import this file'); }
    finally { input.value = ''; }
  }
  async function requestNotificationPermission() {
    try {
      if (window.GriplyAndroid?.requestNotificationPermission) {
        const result = window.GriplyAndroid.requestNotificationPermission();
        showToast(result === 'granted' ? 'Notifications enabled' : result === 'requested' ? 'Choose Allow on the Android permission prompt' : 'Allow notifications in Android settings');
        return;
      }
      const plugin = window.Capacitor?.Plugins?.LocalNotifications;
      if (plugin?.requestPermissions) {
        const result = await plugin.requestPermissions();
        if (result?.display === 'granted') refreshReminders();
        showToast(result?.display === 'granted' ? 'Notifications enabled' : 'Notification access was not granted');
        return;
      }
      showToast('Notifications are not available in this host');
    } catch (_) { showToast('Notification permission could not be requested'); }
  }
  function refreshReminders() {
    for (const task of activeTasks()) if (task.reminderEnabled) scheduleReminder(task.id);
    for (const event of store.list('events')) if (Number(event.reminderMinutes) > 0) scheduleReminder(event.id);
  }
  async function handleSubmit(event) {
    const form = event.target.closest('form[data-form]');
    if (!form || !root.contains(form)) return;
    event.preventDefault();
    try {
      if (form.dataset.form === 'record') { await saveRecord(form); return; }
      if (form.dataset.form === 'quick-task') {
        const title = String(new FormData(form).get('title') || '').trim();
        if (!title) return;
        await store.add('tasks', { title, notes: '', dueDate: today(), dueTime: '', priority: 'normal', repeat: 'none', completed: false, favorite: false, tags: [], subtasks: [] });
        render(); showToast('Task added to today');
      }
    } catch (error) { showToast(error.message || 'Could not save'); }
  }
  function handleInput(event) {
    if (event.target.id === 'grSearch') {
      query = event.target.value;
      page = query ? 'search' : 'tasks';
      renderBody();
    }
  }
  async function handleChange(event) {
    if (event.target.name === 'schedule') {
      const form = event.target.closest('form');
      const schedule = event.target.value;
      const days = form?.querySelector('.gr-days');
      const monthly = form?.querySelector('.gr-monthly-field');
      if (days) days.hidden = schedule !== 'weekly';
      if (monthly) monthly.hidden = schedule !== 'monthly';
      return;
    }
    const setting = event.target.dataset.setting;
    if (setting) {
      const next = setting === 'weekStartsOn' ? Number(event.target.value) : event.target.value;
      await store.updateSettings({ [setting]: next });
      renderBody(); showToast('Preference saved'); return;
    }
    if (event.target.dataset.action === 'import-file') await importFile(event.target);
  }
  function handleChangeSafe(event) {
    handleChange(event).catch(error => showToast(error.message || 'Could not update setting'));
  }
  function onVisibility() {
    if (document.visibilityState === 'hidden') store.flush().catch(() => {});
    else if (store.ready) refreshReminders();
  }
  async function open() {
    root.classList.remove('hidden');
    if (!loaded) { await store.load(); loaded = true; }
    else await store.load();
    render();
    refreshReminders();
    try { tg?.BackButton?.show(); } catch (_) {}
  }
  function close() { modal = null; store.flush().catch(() => {}); }
  function back() {
    if (modal) { modal = null; renderBody(); return true; }
    if (page !== 'today') { page = 'today'; query = ''; render(); return true; }
    return false;
  }
  root.addEventListener('click', event => { handleClick(event); });
  root.addEventListener('submit', handleSubmit);
  root.addEventListener('input', handleInput);
  root.addEventListener('change', handleChangeSafe);
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pagehide', () => store.flush().catch(() => {}));
  window.GriplyApp = { open, close, back, exportData, snapshot: () => store.snapshot(), ready: () => store.ready };
  if (standalone) open().catch(() => { render(); });
})();
