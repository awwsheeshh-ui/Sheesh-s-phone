(() => {
  const tg = window.Telegram?.WebApp;
  try { tg?.ready(); tg?.expand(); } catch (_) {}

  const pages = document.getElementById('pages');
  const dots = [...document.querySelectorAll('.dot')];
  const viewport = document.getElementById('viewport');
  const galleryView = document.getElementById('galleryView');
  const aboutView = document.getElementById('aboutView');
  const notesView = document.getElementById('notesView');
  const noteEditor = document.getElementById('noteEditor');
  const todoView = document.getElementById('todoView');
  const taskEditor = document.getElementById('taskEditor');
  const listSheet = document.getElementById('listSheet');
  const galleryGrid = document.getElementById('galleryGrid');
  const galleryStatus = document.getElementById('galleryStatus');
  const galleryCount = document.getElementById('galleryCount');

  let page = 0, startX = 0, startY = 0;

  function showPage(next) {
    page = Math.max(0, Math.min(1, next));
    pages.style.transform = `translateX(-${page * 50}%)`;
    dots.forEach((dot, i) => dot.classList.toggle('active', i === page));
  }

  function openApp(name) {
    galleryView.classList.toggle('hidden', name !== 'gallery');
    aboutView.classList.toggle('hidden', name !== 'about');
    notesView.classList.toggle('hidden', name !== 'notes');
    todoView.classList.toggle('hidden', name !== 'todo');
    if (name === 'gallery') loadGallery();
    if (name === 'notes') {
      activeTab = 'notes';
      updateTabs();
      renderNotes();
    }
    if (name === 'todo') {
      todoTab = 'today';
      updateTodoTabs();
      renderTodos();
    }
    try { tg?.BackButton?.show(); } catch (_) {}
  }

  function closeApp() {
    if (!noteEditor.classList.contains('hidden')) {
      saveCurrentNote();
      closeEditor();
      return;
    }
    if (taskEditor && !taskEditor.classList.contains('hidden')) {
      saveCurrentTask();
      closeTaskEditor();
      return;
    }
    galleryView.classList.add('hidden');
    aboutView.classList.add('hidden');
    notesView.classList.add('hidden');
    if (todoView) todoView.classList.add('hidden');
    if (listSheet) listSheet.classList.add('hidden');
    try { tg?.BackButton?.hide(); } catch (_) {}
  }

  document.querySelectorAll('[data-open]').forEach(b =>
    b.addEventListener('click', () => openApp(b.dataset.open))
  );
  document.querySelectorAll('[data-back]').forEach(b =>
    b.addEventListener('click', closeApp)
  );
  document.getElementById('prevPage').addEventListener('click', () => showPage(page - 1));
  document.getElementById('nextPage').addEventListener('click', () => showPage(page + 1));
  dots.forEach(dot => dot.addEventListener('click', () => showPage(Number(dot.dataset.goto))));
  tg?.BackButton?.onClick(closeApp);

  viewport.addEventListener('touchstart', e => {
    startX = e.changedTouches[0].clientX;
    startY = e.changedTouches[0].clientY;
  }, { passive: true });
  viewport.addEventListener('touchend', e => {
    const dx = e.changedTouches[0].clientX - startX;
    const dy = e.changedTouches[0].clientY - startY;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      showPage(page + (dx < 0 ? 1 : -1));
    }
  }, { passive: true });

  document.getElementById('syncGallery').addEventListener('click', loadGallery);

  function escapeHtml(v) {
    return String(v || '').replace(/[&<>"']/g, c =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])
    );
  }

  function renderGallery(items) {
    galleryCount.textContent = items.length ? `${items.length} items` : 'Your moments';
    if (!items.length) {
      galleryGrid.innerHTML = `<div class="gallery-empty"><span>▧</span><strong>Your gallery starts here</strong><p>Images posted to your storage channel will appear here.</p></div>`;
      return;
    }
    galleryGrid.innerHTML = items.map(x =>
      `<div class="gallery-tile"><img loading="lazy" src="${x.dataUrl}" alt="${escapeHtml(x.caption || 'Gallery image')}"><span>${escapeHtml(x.caption || '')}</span></div>`
    ).join('');
  }

  async function loadGallery() {
    const button = document.getElementById('syncGallery');
    button.classList.add('busy');
    galleryStatus.textContent = 'Syncing storage channel…';
    try {
      if (!tg?.initData) throw new Error('Open this mini app inside Telegram to load the gallery.');
      const data = await new Promise((resolve, reject) => {
        const serverless = tg?.Serverless;
        if (!serverless || typeof serverless.call !== 'function') {
          return reject(new Error('Telegram server connection is unavailable. Open Shytphone from its bot.'));
        }
        serverless.call('gallery', {}, (err, result) => {
          if (err) return reject(new Error(err.message || 'Gallery could not be loaded.'));
          resolve(result?.result ?? result);
        });
      });
      if (data?.error) throw new Error(data.error);
      renderGallery(Array.isArray(data.items) ? data.items : []);
      galleryStatus.textContent = 'Showing the latest indexed images from your storage channel.';
    } catch (error) {
      renderGallery([]);
      galleryStatus.textContent = error.message || 'Could not sync gallery.';
    } finally {
      button.classList.remove('busy');
    }
  }

  const now = new Date();
  document.getElementById('clock').textContent = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  document.getElementById('topDate').textContent = now.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  const h = now.getHours();
  document.getElementById('welcomeName').textContent =
    h < 12 ? 'Good morning.' : h < 18 ? 'Good afternoon.' : 'Good evening.';
  showPage(0);

  // ==================== NOTES ====================
  const STORAGE_KEY = 'shytphone-notes-v2';
  const THEMES = [
    { id: 'default', label: 'Dark' },
    { id: 'notebook', label: 'Notebook' },
    { id: 'grid', label: 'Grid' },
    { id: 'dotted', label: 'Dotted' },
    { id: 'cream', label: 'Cream' },
    { id: 'dark-lined', label: 'Lined' },
    { id: 'slate', label: 'Slate' }
  ];
  const TEXT_COLORS = ['#f5f5fa', '#1a1a1a', '#e74c3c', '#e67e22', '#f1c40f', '#2ecc71', '#3498db', '#9b59b6', '#e91e63', '#00bcd4'];

  let notes = loadNotes();
  let currentNoteId = null;
  let searchQuery = '';
  let activeTab = 'notes';

  const notesGrid = document.getElementById('notesGrid');
  const notesEmpty = document.getElementById('notesEmpty');
  const notesFab = document.getElementById('notesFab');
  const notesSearchBtn = document.getElementById('notesSearchBtn');
  const notesSearchBar = document.getElementById('notesSearchBar');
  const notesSearchInput = document.getElementById('notesSearchInput');
  const notesSearchClose = document.getElementById('notesSearchClose');
  const notesViewTitle = document.getElementById('notesViewTitle');
  const notesTabs = document.getElementById('notesTabs');
  const editorTitle = document.getElementById('editorTitle');
  const editorContent = document.getElementById('editorContent');
  const editorBack = document.getElementById('editorBack');
  const editorPin = document.getElementById('editorPin');
  const editorTheme = document.getElementById('editorTheme');
  const editorDelete = document.getElementById('editorDelete');
  const themePanel = document.getElementById('themePanel');
  const themeRow = document.getElementById('themeRow');
  const formatFab = document.getElementById('formatFab');
  const formatToolbar = document.getElementById('formatToolbar');
  const textColorRow = document.getElementById('textColorRow');

  function loadNotes() {
    try {
      let raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        const old = localStorage.getItem('shytphone-notes-v1');
        if (old) {
          const parsed = JSON.parse(old);
          if (Array.isArray(parsed)) {
            const migrated = parsed.map(n => ({ ...n, theme: n.color && n.color !== 'default' && n.color !== '#2d2f3a' ? 'cream' : 'default', archived: false }));
            localStorage.setItem(STORAGE_KEY, JSON.stringify(migrated));
            return migrated;
          }
        }
        return [];
      }
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch { return []; }
  }
  function saveNotes() { localStorage.setItem(STORAGE_KEY, JSON.stringify(notes)); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function stripHtml(html) { const tmp = document.createElement('div'); tmp.innerHTML = html || ''; return (tmp.textContent || tmp.innerText || '').trim(); }
  function previewText(html, max = 140) { const t = stripHtml(html); return t.length > max ? t.slice(0, max) + '…' : t; }

  function createNote(partial = {}) {
    const note = { id: uid(), title: '', content: '', theme: 'default', pinned: false, archived: false, created: Date.now(), updated: Date.now(), ...partial };
    notes.unshift(note); saveNotes(); return note;
  }
  function updateNote(id, changes) {
    const idx = notes.findIndex(n => n.id === id);
    if (idx === -1) return null;
    notes[idx] = { ...notes[idx], ...changes, updated: Date.now() }; saveNotes(); return notes[idx];
  }
  function deleteNote(id) { notes = notes.filter(n => n.id !== id); saveNotes(); }

  function getFilteredNotes() {
    let list = notes;
    if (activeTab === 'pinned') list = notes.filter(n => n.pinned && !n.archived);
    else if (activeTab === 'archive') list = notes.filter(n => n.archived);
    else list = notes.filter(n => !n.archived);
    const q = searchQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter(n => (n.title || '').toLowerCase().includes(q) || stripHtml(n.content).toLowerCase().includes(q));
  }

  function updateTabs() {
    notesTabs.querySelectorAll('.notes-tab').forEach(t => t.classList.toggle('active', t.dataset.tab === activeTab));
    notesViewTitle.textContent = ({ notes: 'Notes', pinned: 'Pinned', archive: 'Archive' })[activeTab] || 'Notes';
  }

  function renderNotes() {
    const list = getFilteredNotes();
    notesEmpty.style.display = list.length ? 'none' : '';
    if (!list.length) {
      const msgs = { notes: ['No notes yet', 'Tap + to capture a thought, list or reminder.'], pinned: ['Nothing pinned', 'Pin important notes to find them quickly.'], archive: ['Archive is empty', 'Archived notes will appear here.'] };
      const m = msgs[activeTab] || msgs.notes;
      notesEmpty.querySelector('strong').textContent = m[0];
      notesEmpty.querySelector('p').textContent = m[1];
    }
    notesGrid.innerHTML = list.map(cardHtml).join('');
    notesView.querySelectorAll('.note-card').forEach(el => el.addEventListener('click', () => openEditor(el.dataset.id)));
  }

  function cardHtml(n) {
    const theme = n.theme || 'default';
    const title = n.title ? escapeHtml(n.title) : (previewText(n.content, 40) || 'Empty note');
    const preview = n.title ? previewText(n.content) : previewText(n.content, 160);
    const pinIcon = n.pinned ? `<span class="pin-badge"><svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M12 17v5"/><path d="M9 10.5V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v6.5l2.5 2.5v1.5H6.5v-1.5L9 10.5z"/></svg></span>` : '';
    return `<button class="note-card" data-id="${n.id}" data-theme="${theme}">${pinIcon}<div class="note-title">${title}</div><div class="note-preview">${escapeHtml(preview)}</div></button>`;
  }

  function openEditor(id) {
    let note = notes.find(n => n.id === id);
    if (!note) { note = createNote(); id = note.id; }
    currentNoteId = id;
    editorTitle.value = note.title || '';
    editorContent.innerHTML = note.content || '';
    applyTheme(note.theme || 'default');
    editorPin.classList.toggle('active-pin', !!note.pinned);
    themePanel.classList.add('hidden');
    formatToolbar.classList.remove('open');
    noteEditor.classList.remove('hidden');
    try { tg?.BackButton?.show(); } catch (_) {}
    setTimeout(() => { if (!note.title && !stripHtml(note.content)) editorTitle.focus(); else editorContent.focus(); }, 50);
  }
  function closeEditor() { noteEditor.classList.add('hidden'); currentNoteId = null; themePanel.classList.add('hidden'); formatToolbar.classList.remove('open'); renderNotes(); }
  function saveCurrentNote() {
    if (!currentNoteId) return;
    const title = editorTitle.value.trim();
    const content = editorContent.innerHTML;
    if (!title && !stripHtml(content)) { deleteNote(currentNoteId); return; }
    updateNote(currentNoteId, { title, content });
  }
  function applyTheme(themeId) { noteEditor.dataset.theme = themeId; if (currentNoteId) updateNote(currentNoteId, { theme: themeId }); }

  themeRow.innerHTML = THEMES.map(t => `<button class="theme-swatch" data-theme="${t.id}" title="${t.label}"><span>${t.label}</span></button>`).join('');
  themeRow.addEventListener('click', e => {
    const btn = e.target.closest('.theme-swatch');
    if (!btn) return;
    applyTheme(btn.dataset.theme);
    themeRow.querySelectorAll('.theme-swatch').forEach(s => s.classList.toggle('active', s === btn));
    themePanel.classList.add('hidden');
  });
  textColorRow.innerHTML = TEXT_COLORS.map(c => `<button class="text-swatch" data-color="${c}" style="background:${c}" title="Text color"></button>`).join('');
  textColorRow.addEventListener('click', e => {
    const btn = e.target.closest('.text-swatch');
    if (!btn) return;
    editorContent.focus();
    document.execCommand('foreColor', false, btn.dataset.color);
    textColorRow.querySelectorAll('.text-swatch').forEach(s => s.classList.toggle('active', s === btn));
    scheduleSave();
  });

  notesFab.addEventListener('click', () => { const note = createNote(); openEditor(note.id); });
  editorBack.addEventListener('click', () => { saveCurrentNote(); closeEditor(); });
  editorPin.addEventListener('click', () => {
    if (!currentNoteId) return;
    const note = notes.find(n => n.id === currentNoteId);
    if (!note) return;
    const pinned = !note.pinned;
    updateNote(currentNoteId, { pinned });
    editorPin.classList.toggle('active-pin', pinned);
  });
  editorTheme.addEventListener('click', () => {
    themePanel.classList.toggle('hidden');
    formatToolbar.classList.remove('open');
    const note = notes.find(n => n.id === currentNoteId);
    const current = note?.theme || 'default';
    themeRow.querySelectorAll('.theme-swatch').forEach(s => s.classList.toggle('active', s.dataset.theme === current));
  });
  editorDelete.addEventListener('click', () => {
    if (!currentNoteId) return;
    const note = notes.find(n => n.id === currentNoteId);
    if (!note) return;
    if (!note.archived) { updateNote(currentNoteId, { archived: true, pinned: false }); closeEditor(); }
    else if (confirm('Permanently delete this note?')) { deleteNote(currentNoteId); closeEditor(); }
  });

  let saveTimer = null;
  function scheduleSave() { clearTimeout(saveTimer); saveTimer = setTimeout(saveCurrentNote, 400); }
  editorTitle.addEventListener('input', scheduleSave);
  editorContent.addEventListener('input', scheduleSave);

  notesSearchBtn.addEventListener('click', () => { notesSearchBar.classList.remove('hidden'); notesSearchInput.focus(); });
  notesSearchClose.addEventListener('click', () => { notesSearchBar.classList.add('hidden'); notesSearchInput.value = ''; searchQuery = ''; renderNotes(); });
  notesSearchInput.addEventListener('input', () => { searchQuery = notesSearchInput.value; renderNotes(); });
  notesTabs.addEventListener('click', e => {
    const btn = e.target.closest('.notes-tab');
    if (!btn) return;
    activeTab = btn.dataset.tab;
    updateTabs();
    renderNotes();
  });

  formatFab.addEventListener('click', () => { formatToolbar.classList.toggle('open'); themePanel.classList.add('hidden'); });
  formatToolbar.addEventListener('click', e => {
    const btn = e.target.closest('button[data-cmd]');
    if (!btn) return;
    const cmd = btn.dataset.cmd;
    const value = btn.dataset.value || null;
    editorContent.focus();
    if (cmd === 'checklist') insertChecklist();
    else if (cmd === 'formatBlock') document.execCommand('formatBlock', false, value || 'h2');
    else document.execCommand(cmd, false, value);
    scheduleSave();
  });
  function insertChecklist() {
    const item = document.createElement('div');
    item.className = 'checklist-item';
    item.innerHTML = `<input type="checkbox"><span contenteditable="true">New item</span>`;
    const sel = window.getSelection();
    if (sel.rangeCount) {
      const range = sel.getRangeAt(0);
      range.deleteContents();
      range.insertNode(item);
      range.setStartAfter(item);
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
    } else editorContent.appendChild(item);
  }
  noteEditor.addEventListener('click', e => {
    if (!e.target.closest('.format-fab-wrap') && !e.target.closest('#themePanel')) formatToolbar.classList.remove('open');
  });
  formatToolbar.addEventListener('mousedown', e => e.preventDefault());

  // ==================== TO-DO ====================
  const TODO_KEY = 'shytphone-todos-v1';
  const LISTS_KEY = 'shytphone-todo-lists-v1';
  const DEFAULT_LISTS = [
    { id: 'personal', name: 'Personal', color: '#c7b8f3' },
    { id: 'work', name: 'Work', color: '#7eb8f7' },
    { id: 'shopping', name: 'Shopping', color: '#a8e6cf' },
    { id: 'wishlist', name: 'Wishlist', color: '#f5d89c' }
  ];

  let todoLists = loadLists();
  let todos = loadTodos();
  let todoTab = 'today';
  let activeListFilter = 'all';
  let currentTaskId = null;

  const todoListEl = document.getElementById('todoList');
  const todoEmpty = document.getElementById('todoEmpty');
  const todoFab = document.getElementById('todoFab');
  const todoTabs = document.getElementById('todoTabs');
  const todoViewTitle = document.getElementById('todoViewTitle');
  const todoProgressFill = document.getElementById('todoProgressFill');
  const todoProgressText = document.getElementById('todoProgressText');
  const todoFilterBtn = document.getElementById('todoFilterBtn');
  const taskTitle = document.getElementById('taskTitle');
  const taskNotes = document.getElementById('taskNotes');
  const taskDue = document.getElementById('taskDue');
  const taskPriority = document.getElementById('taskPriority');
  const taskList = document.getElementById('taskList');
  const taskCheck = document.getElementById('taskCheck');
  const taskStar = document.getElementById('taskStar');
  const taskBack = document.getElementById('taskBack');
  const taskDelete = document.getElementById('taskDelete');
  const subtaskList = document.getElementById('subtaskList');
  const subtaskAdd = document.getElementById('subtaskAdd');
  const listSheetItems = document.getElementById('listSheetItems');
  const listSheetBackdrop = document.getElementById('listSheetBackdrop');

  function loadLists() {
    try {
      const raw = localStorage.getItem(LISTS_KEY);
      if (!raw) { localStorage.setItem(LISTS_KEY, JSON.stringify(DEFAULT_LISTS)); return [...DEFAULT_LISTS]; }
      const p = JSON.parse(raw);
      return Array.isArray(p) && p.length ? p : [...DEFAULT_LISTS];
    } catch { return [...DEFAULT_LISTS]; }
  }
  function loadTodos() {
    try {
      const raw = localStorage.getItem(TODO_KEY);
      if (!raw) return [];
      const p = JSON.parse(raw);
      return Array.isArray(p) ? p : [];
    } catch { return []; }
  }
  function saveTodos() { localStorage.setItem(TODO_KEY, JSON.stringify(todos)); }

  function todayStr() { return new Date().toISOString().slice(0, 10); }
  function isToday(d) { return d === todayStr(); }
  function isPast(d) { return d && d < todayStr(); }
  function isUpcoming(d) { return d && d > todayStr(); }

  function createTask(partial = {}) {
    const t = { id: uid(), title: '', notes: '', completed: false, starred: false, priority: 'none', due: '', listId: 'personal', subtasks: [], created: Date.now(), updated: Date.now(), ...partial };
    todos.unshift(t); saveTodos(); return t;
  }
  function updateTask(id, changes) {
    const i = todos.findIndex(t => t.id === id);
    if (i === -1) return null;
    todos[i] = { ...todos[i], ...changes, updated: Date.now() }; saveTodos(); return todos[i];
  }
  function deleteTask(id) { todos = todos.filter(t => t.id !== id); saveTodos(); }

  function getFilteredTodos() {
    let list = todos;
    if (activeListFilter !== 'all') list = list.filter(t => t.listId === activeListFilter);
    if (todoTab === 'today') list = list.filter(t => !t.completed && (isToday(t.due) || isPast(t.due) || !t.due));
    else if (todoTab === 'upcoming') list = list.filter(t => !t.completed && isUpcoming(t.due));
    else if (todoTab === 'completed') list = list.filter(t => t.completed);
    return list.sort((a, b) => {
      if (a.starred !== b.starred) return a.starred ? -1 : 1;
      if (a.due && b.due) return a.due.localeCompare(b.due);
      if (a.due) return -1;
      if (b.due) return 1;
      return b.updated - a.updated;
    });
  }

  function updateTodoTabs() {
    todoTabs.querySelectorAll('.todo-tab').forEach(t => t.classList.toggle('active', t.dataset.tab === todoTab));
    todoViewTitle.textContent = ({ today: 'Today', upcoming: 'Upcoming', completed: 'Completed' })[todoTab] || 'Today';
  }

  function updateProgress() {
    const relevant = todos.filter(t => t.completed || !isUpcoming(t.due));
    const done = relevant.filter(t => t.completed).length;
    const total = relevant.length;
    const pct = total ? Math.round((done / total) * 100) : 0;
    todoProgressFill.style.width = pct + '%';
    todoProgressText.textContent = `${done} of ${total} done`;
  }

  function renderTodos() {
    const list = getFilteredTodos();
    todoEmpty.style.display = list.length ? 'none' : '';
    updateProgress();
    if (!list.length) {
      const msgs = { today: ['All clear for today', 'Tap + to add a task for today.'], upcoming: ['Nothing upcoming', 'Tasks with future due dates appear here.'], completed: ['No completed tasks', 'Finished tasks will show up here.'] };
      const m = msgs[todoTab] || msgs.today;
      todoEmpty.querySelector('strong').textContent = m[0];
      todoEmpty.querySelector('p').textContent = m[1];
    }
    todoListEl.innerHTML = list.map(taskItemHtml).join('');
    todoListEl.querySelectorAll('.todo-check').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        const id = btn.closest('.todo-item').dataset.id;
        const t = todos.find(x => x.id === id);
        if (!t) return;
        updateTask(id, { completed: !t.completed });
        renderTodos();
      });
    });
    todoListEl.querySelectorAll('.todo-star-btn').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        const id = btn.closest('.todo-item').dataset.id;
        const t = todos.find(x => x.id === id);
        if (!t) return;
        updateTask(id, { starred: !t.starred });
        renderTodos();
      });
    });
    todoListEl.querySelectorAll('.todo-item').forEach(el => {
      el.addEventListener('click', () => openTaskEditor(el.dataset.id));
    });
  }

  function taskItemHtml(t) {
    const list = todoLists.find(l => l.id === t.listId);
    const dueLabel = t.due ? (isToday(t.due) ? 'Today' : isPast(t.due) ? 'Overdue' : t.due) : '';
    const dueClass = t.due && isPast(t.due) && !t.completed ? 'overdue' : '';
    const prio = t.priority && t.priority !== 'none' ? `<span class="prio-${t.priority}">${t.priority}</span>` : '';
    const starSvg = `<svg width="16" height="16" viewBox="0 0 24 24" fill="${t.starred ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.8"><path d="M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1L12 2z"/></svg>`;
    return `<div class="todo-item ${t.completed ? 'done' : ''}" data-id="${t.id}"><button class="todo-check ${t.completed ? 'checked' : ''}" aria-label="Toggle"></button><div class="todo-item-body"><div class="todo-item-title">${escapeHtml(t.title || 'Untitled')}</div><div class="todo-item-meta">${list ? `<span style="color:${list.color}">${escapeHtml(list.name)}</span>` : ''}${dueLabel ? `<span class="due ${dueClass}">${dueLabel}</span>` : ''}${prio}${t.subtasks && t.subtasks.length ? `<span>${t.subtasks.filter(s=>s.done).length}/${t.subtasks.length}</span>` : ''}</div></div><button class="todo-star-btn ${t.starred ? 'starred' : ''}" aria-label="Star">${starSvg}</button></div>`;
  }

  function openTaskEditor(id) {
    let t = todos.find(x => x.id === id);
    if (!t) { t = createTask({ due: todayStr() }); id = t.id; }
    currentTaskId = id;
    taskTitle.value = t.title || '';
    taskNotes.value = t.notes || '';
    taskDue.value = t.due || '';
    taskPriority.value = t.priority || 'none';
    taskCheck.classList.toggle('checked', !!t.completed);
    taskStar.classList.toggle('active-pin', !!t.starred);
    taskList.innerHTML = todoLists.map(l => `<option value="${l.id}" ${l.id === t.listId ? 'selected' : ''}>${escapeHtml(l.name)}</option>`).join('');
    renderSubtasks(t.subtasks || []);
    taskEditor.classList.remove('hidden');
    try { tg?.BackButton?.show(); } catch (_) {}
    setTimeout(() => taskTitle.focus(), 40);
  }
  function closeTaskEditor() { taskEditor.classList.add('hidden'); currentTaskId = null; renderTodos(); }
  function saveCurrentTask() {
    if (!currentTaskId) return;
    const title = taskTitle.value.trim();
    const notesVal = taskNotes.value.trim();
    if (!title && !notesVal) { deleteTask(currentTaskId); return; }
    const subtasks = [...subtaskList.querySelectorAll('.subtask-row')].map(row => ({
      text: row.querySelector('input[type=text]').value.trim(),
      done: row.querySelector('input[type=checkbox]').checked
    })).filter(s => s.text);
    updateTask(currentTaskId, {
      title: title || 'Untitled', notes: notesVal, due: taskDue.value || '',
      priority: taskPriority.value, listId: taskList.value,
      completed: taskCheck.classList.contains('checked'),
      starred: taskStar.classList.contains('active-pin'), subtasks
    });
  }
  function renderSubtasks(subs) {
    subtaskList.innerHTML = (subs || []).map(s => `<div class="subtask-row ${s.done ? 'done' : ''}"><input type="checkbox" ${s.done ? 'checked' : ''}><input type="text" value="${escapeHtml(s.text)}" placeholder="Subtask"></div>`).join('');
    subtaskList.querySelectorAll('input[type=checkbox]').forEach(cb => {
      cb.addEventListener('change', () => cb.closest('.subtask-row').classList.toggle('done', cb.checked));
    });
  }

  todoFab.addEventListener('click', () => {
    const t = createTask({ due: todoTab === 'upcoming' ? '' : todayStr() });
    openTaskEditor(t.id);
  });
  taskBack.addEventListener('click', () => { saveCurrentTask(); closeTaskEditor(); });
  taskCheck.addEventListener('click', () => taskCheck.classList.toggle('checked'));
  taskStar.addEventListener('click', () => taskStar.classList.toggle('active-pin'));
  taskDelete.addEventListener('click', () => {
    if (!currentTaskId) return;
    if (confirm('Delete this task?')) { deleteTask(currentTaskId); closeTaskEditor(); }
  });
  subtaskAdd.addEventListener('click', () => {
    const row = document.createElement('div');
    row.className = 'subtask-row';
    row.innerHTML = `<input type="checkbox"><input type="text" placeholder="Subtask">`;
    subtaskList.appendChild(row);
    row.querySelector('input[type=text]').focus();
    row.querySelector('input[type=checkbox]').addEventListener('change', e => row.classList.toggle('done', e.target.checked));
  });
  todoTabs.addEventListener('click', e => {
    const btn = e.target.closest('.todo-tab');
    if (!btn) return;
    todoTab = btn.dataset.tab;
    updateTodoTabs();
    renderTodos();
  });
  todoFilterBtn.addEventListener('click', () => {
    listSheetItems.innerHTML = `<button class="list-sheet-item ${activeListFilter === 'all' ? 'active' : ''}" data-list="all"><span class="list-dot" style="background:#c7b8f3"></span> All lists</button>` +
      todoLists.map(l => `<button class="list-sheet-item ${activeListFilter === l.id ? 'active' : ''}" data-list="${l.id}"><span class="list-dot" style="background:${l.color}"></span> ${escapeHtml(l.name)}</button>`).join('');
    listSheet.classList.remove('hidden');
  });
  listSheetBackdrop.addEventListener('click', () => listSheet.classList.add('hidden'));
  listSheetItems.addEventListener('click', e => {
    const btn = e.target.closest('.list-sheet-item');
    if (!btn) return;
    activeListFilter = btn.dataset.list;
    listSheet.classList.add('hidden');
    renderTodos();
  });

  // ==================== SYSTEM NAVIGATION ====================
  const navBackButton = document.getElementById('navBack');
  const navHomeButton = document.getElementById('navHome');
  const navRecentsButton = document.getElementById('navRecents');
  const recentApps = document.getElementById('recentApps');
  const recentClose = document.getElementById('recentClose');

  function currentAppName() {
    if (!todoView.classList.contains('hidden')) return 'todo';
    if (!notesView.classList.contains('hidden')) return 'notes';
    if (!galleryView.classList.contains('hidden')) return 'gallery';
    if (!aboutView.classList.contains('hidden')) return 'about';
    return null;
  }
  function hideRecents() { recentApps?.classList.add('hidden'); }
  function systemBack() {
    if (recentApps && !recentApps.classList.contains('hidden')) { hideRecents(); return; }
    if (listSheet && !listSheet.classList.contains('hidden')) { listSheet.classList.add('hidden'); return; }
    if (noteEditor && !noteEditor.classList.contains('hidden')) { saveCurrentNote(); closeEditor(); return; }
    if (taskEditor && !taskEditor.classList.contains('hidden')) { saveCurrentTask(); closeTaskEditor(); return; }
    if (currentAppName()) { closeApp(); return; }
    showPage(page - 1);
  }
  function systemHome() {
    hideRecents();
    if (noteEditor && !noteEditor.classList.contains('hidden')) { saveCurrentNote(); closeEditor(); }
    if (taskEditor && !taskEditor.classList.contains('hidden')) { saveCurrentTask(); closeTaskEditor(); }
    closeApp();
    showPage(0);
  }
  navBackButton?.addEventListener('click', systemBack);
  navHomeButton?.addEventListener('click', systemHome);
  navRecentsButton?.addEventListener('click', () => recentApps?.classList.toggle('hidden'));
  recentClose?.addEventListener('click', hideRecents);
  recentApps?.querySelectorAll('[data-reopen]').forEach(button => {
    button.addEventListener('click', () => {
      const app = button.dataset.reopen;
      hideRecents();
      if (noteEditor && !noteEditor.classList.contains('hidden')) { saveCurrentNote(); closeEditor(); }
      if (taskEditor && !taskEditor.classList.contains('hidden')) { saveCurrentTask(); closeTaskEditor(); }
      openApp(app);
    });
  });
  document.addEventListener('keydown', event => { if (event.key === 'Escape') systemBack(); });

})();
