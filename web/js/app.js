(() => {
  const tg = window.Telegram?.WebApp;
  try { tg?.ready(); tg?.expand(); } catch (_) {}

  const pages = document.getElementById('pages');
  const viewport = document.getElementById('viewport');
  const galleryView = document.getElementById('galleryView');
  const aboutView = document.getElementById('aboutView');
  const notesView = document.getElementById('notesView');
  const todoView = document.getElementById('todoView');
  const widgetsView = document.getElementById('widgetsView');
  const noteEditor = document.getElementById('noteEditor');
  const taskEditor = document.getElementById('taskEditor');
  const recentApps = document.getElementById('recentApps');
  const listSheet = document.getElementById('listSheet');

  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function escapeHtml(s) {
    return String(s || '').replace(/&/g,'&').replace(/</g,'<').replace(/>/g,'>').replace(/"/g,'"');
  }

  // Clock
  function tickClock() {
    const el = document.getElementById('clock');
    if (!el) return;
    const d = new Date();
    el.textContent = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const td = document.getElementById('topDate');
    if (td) td.textContent = d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  }
  tickClock(); setInterval(tickClock, 30000);

  // ==================== GALLERY ====================
  let galleryItems = [];
  let galleryLoaded = false;
  let galleryBusy = false;
  function galleryStatus(message, kind='info') {
    const el=document.getElementById('galleryStatus');
    if(el){el.textContent=message;el.dataset.kind=kind;el.classList.toggle('hidden',!message)}
  }
  function renderGallery() {
    const grid=document.getElementById('galleryGrid');
    const empty=document.getElementById('galleryEmpty');
    if(!grid)return;
    grid.replaceChildren();
    if(!galleryItems.length){empty?.classList.remove('hidden');return}
    empty?.classList.add('hidden');
    galleryItems.forEach(item=>{
      if(!item?.dataUrl)return;
      const card=document.createElement('button');card.type='button';card.className='gallery-item';
      const img=document.createElement('img');img.loading='lazy';img.alt=item.caption||'Stored image';img.src=item.dataUrl;
      card.appendChild(img);
      if(item.caption){const cap=document.createElement('span');cap.textContent=item.caption;card.appendChild(cap)}
      card.addEventListener('click',()=>{
        const viewer=document.getElementById('galleryViewer');
        document.getElementById('galleryViewerImage').src=item.dataUrl;
        document.getElementById('galleryViewerCaption').textContent=item.caption||'';
        viewer?.classList.remove('hidden');
      });
      grid.appendChild(card);
    });
  }
  function loadGallery(force=false) {
    if(galleryBusy)return;
    if(!tg?.Serverless?.call){galleryStatus('Open Shytphone inside Telegram to connect your storage channel.','warning');return}
    galleryBusy=true;
    const sync=document.getElementById('gallerySync');if(sync)sync.classList.add('is-loading');
    galleryStatus('Syncing Telegram storage…');
    try {
      tg.Serverless.call('gallery',{},response=>{
        galleryBusy=false;if(sync)sync.classList.remove('is-loading');
        const result=response?.data||response?.result||response;
        if(response?.error||result?.error){galleryStatus(response?.error||result?.error||'Gallery sync failed.','error');return}
        if(!result||!Array.isArray(result.items)){galleryStatus('Could not read the gallery response. Try again.','error');return}
        galleryItems=result.items;galleryLoaded=true;renderGallery();
        if(result.channelError)galleryStatus('Channel access issue: '+result.channelError,'warning');
        else if(!result.isAdmin)galleryStatus('Make the Shytphone bot an administrator in the storage channel to load images.','warning');
        else if(result.failedCount)galleryStatus(galleryItems.length+' photos loaded · '+result.failedCount+' could not be opened.','warning');
        else if(!galleryItems.length)galleryStatus('No images indexed yet. New channel posts will appear after sync.','info');
        else galleryStatus(galleryItems.length+' photos in your gallery.','success');
      });
    } catch(error){galleryBusy=false;if(sync)sync.classList.remove('is-loading');galleryStatus(error?.message||'Gallery sync failed.','error')}
  }
  document.getElementById('gallerySync')?.addEventListener('click',()=>loadGallery(true));
  document.getElementById('galleryViewerClose')?.addEventListener('click',()=>document.getElementById('galleryViewer')?.classList.add('hidden'));
  document.getElementById('galleryViewer')?.addEventListener('click',e=>{if(e.target.id==='galleryViewer')e.currentTarget.classList.add('hidden')});

  // Navigation
  function openApp(name) {
    [galleryView, aboutView, notesView, todoView, widgetsView].forEach(v => v && v.classList.add('hidden'));
    if (name === 'gallery') { galleryView?.classList.remove('hidden'); if(!galleryLoaded)loadGallery(); }
    if (name === 'about') aboutView?.classList.remove('hidden');
    if (name === 'notes') { notesView?.classList.remove('hidden'); try { renderNotes(); } catch(_){} }
    if (name === 'widgets') widgetsView?.classList.remove('hidden');
    if (name === 'todo') {
      todoView?.classList.remove('hidden');
      todoTab = 'today';
      try { renderTodos(); } catch(_){}
    }
    try { tg?.BackButton?.show(); } catch (_) {}
  }
  function closeApp() {
    [galleryView, aboutView, notesView, todoView, widgetsView, noteEditor, taskEditor, recentApps, listSheet].forEach(v => v && v.classList.add('hidden'));
    try { tg?.BackButton?.hide(); } catch (_) {}
  }
  document.querySelectorAll('[data-open]').forEach(btn => {
    btn.addEventListener('click', () => openApp(btn.dataset.open));
  });
  document.querySelectorAll('[data-close]').forEach(btn => {
    btn.addEventListener('click', closeApp);
  });
  document.getElementById('navHome')?.addEventListener('click', closeApp);
  document.getElementById('navBack')?.addEventListener('click', () => {
    if (!taskEditor?.classList.contains('hidden')) { saveCurrentTask(); closeTaskEditor(); return; }
    if (!noteEditor?.classList.contains('hidden')) { noteEditor.classList.add('hidden'); return; }
    closeApp();
  });
  document.getElementById('navRecent')?.addEventListener('click', () => {
    recentApps?.classList.toggle('hidden');
  });
  document.querySelectorAll('[data-reopen]').forEach(btn => {
    btn.addEventListener('click', () => { recentApps?.classList.add('hidden'); openApp(btn.dataset.reopen); });
  });
  try {
    tg?.BackButton?.onClick(() => {
      if (!taskEditor?.classList.contains('hidden')) { saveCurrentTask(); closeTaskEditor(); return; }
      if (!noteEditor?.classList.contains('hidden')) { noteEditor.classList.add('hidden'); return; }
      closeApp();
    });
  } catch (_) {}

  // Page swipe
  let pageIdx = window.__launcherPageIndex || 0;
  let startX = 0;
  viewport?.addEventListener('touchstart', e => { startX = e.touches[0].clientX; }, { passive: true });
  viewport?.addEventListener('touchend', e => {
    if (window.__shytphoneDragging || Date.now() < (window.__launcherSuppressSwipeUntil || 0)) return;
    pageIdx = window.__launcherPageIndex ?? pageIdx;
    const dx = e.changedTouches[0].clientX - startX;
    if (Math.abs(dx) < 50) return;
    if (dx < 0 && pageIdx < 1) pageIdx++;
    if (dx > 0 && pageIdx > 0) pageIdx--;
    window.__launcherPageIndex = pageIdx;
    pages.style.transform = `translateX(-${pageIdx * 100}%)`;
  }, { passive: true });

  // ==================== NOTES (basic) ====================
  const NOTES_KEY = 'shytphone-notes-v1';
  let notes = [];
  try { notes = JSON.parse(localStorage.getItem(NOTES_KEY) || '[]'); if (!Array.isArray(notes)) notes = []; } catch { notes = []; }
  function saveNotes() { localStorage.setItem(NOTES_KEY, JSON.stringify(notes)); }
  function renderNotes() {
    const grid = document.getElementById('notesGrid');
    const empty = document.getElementById('notesEmpty');
    if (!grid) return;
    empty.style.display = notes.length ? 'none' : '';
    grid.innerHTML = notes.map(n => `
      <div class="note-card ${n.pinned ? 'pinned' : ''}" data-id="${n.id}">
        <div class="note-card-title">${escapeHtml(n.title || 'Untitled')}</div>
        <div class="note-card-body">${escapeHtml((n.content || '').replace(/<[^>]+>/g, ' ').slice(0, 120))}</div>
      </div>`).join('');
    grid.querySelectorAll('.note-card').forEach(card => {
      card.addEventListener('click', () => openNoteEditor(card.dataset.id));
    });
  }
  let currentNoteId = null;
  function openNoteEditor(id) {
    let n = notes.find(x => x.id === id);
    if (!n) { n = { id: uid(), title: '', content: '', pinned: false, created: Date.now(), updated: Date.now() }; notes.unshift(n); saveNotes(); }
    currentNoteId = n.id;
    document.getElementById('editorTitle').innerHTML = n.title || '';
    document.getElementById('editorContent').innerHTML = n.content || '';
    noteEditor.classList.remove('hidden');
    try { tg?.BackButton?.show(); } catch (_) {}
  }
  document.getElementById('notesFab')?.addEventListener('click', () => openNoteEditor(null));
  document.getElementById('editorBack')?.addEventListener('click', () => {
    if (currentNoteId) {
      const n = notes.find(x => x.id === currentNoteId);
      if (n) {
        n.title = document.getElementById('editorTitle').innerText.trim();
        n.content = document.getElementById('editorContent').innerHTML;
        n.updated = Date.now();
        if (!n.title && !document.getElementById('editorContent').innerText.trim()) notes = notes.filter(x => x.id !== currentNoteId);
        saveNotes(); renderNotes();
      }
    }
    noteEditor.classList.add('hidden');
  });
  document.getElementById('editorDelete')?.addEventListener('click', () => {
    if (!currentNoteId) return;
    if (confirm('Delete note?')) { notes = notes.filter(x => x.id !== currentNoteId); saveNotes(); renderNotes(); noteEditor.classList.add('hidden'); }
  });
  document.getElementById('editorPin')?.addEventListener('click', () => {
    const n = notes.find(x => x.id === currentNoteId);
    if (n) { n.pinned = !n.pinned; saveNotes(); }
  });

  // ==================== TO-DO ====================
  const TODO_KEY = 'shytphone-todos-v1';
  const LISTS_KEY = 'shytphone-todo-lists-v1';
  const DEFAULT_LISTS = [
    { id: 'personal', name: 'Personal', color: '#c7b8f3' },
    { id: 'work', name: 'Work', color: '#7eb8f7' },
    { id: 'shopping', name: 'Shopping', color: '#a8e6cf' },
    { id: 'wishlist', name: 'Wishlist', color: '#f5d89c' }
  ];
  let todoLists = (() => {
    try {
      const raw = localStorage.getItem(LISTS_KEY);
      if (!raw) { localStorage.setItem(LISTS_KEY, JSON.stringify(DEFAULT_LISTS)); return [...DEFAULT_LISTS]; }
      const p = JSON.parse(raw);
      return Array.isArray(p) && p.length ? p : [...DEFAULT_LISTS];
    } catch { return [...DEFAULT_LISTS]; }
  })();
  const MS_DAY = 24 * 60 * 60 * 1000;
  const MS_48H = 48 * 60 * 60 * 1000;
  let todos = (() => {
    try {
      const raw = localStorage.getItem(TODO_KEY);
      if (!raw) return [];
      let p = JSON.parse(raw);
      if (!Array.isArray(p)) return [];
      const cutoff = Date.now() - MS_48H;
      const kept = p.filter(t => (t.created || 0) >= cutoff || (t.updated || 0) >= cutoff);
      if (kept.length !== p.length) localStorage.setItem(TODO_KEY, JSON.stringify(kept));
      return kept;
    } catch { return []; }
  })();
  let todoTab = 'today';
  let activeListFilter = 'all';
  let currentTaskId = null;
  let expandedTodos = new Set();

  function canEdit48h(t) {
    const ts = t.updated || t.created || 0;
    return Date.now() - ts <= MS_48H;
  }
  function saveTodos() { localStorage.setItem(TODO_KEY, JSON.stringify(todos)); try { renderHomeWidget(); } catch(_){} }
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
      return (b.updated || 0) - (a.updated || 0);
    });
  }

  const todoListEl = document.getElementById('todoList');
  const todoEmpty = document.getElementById('todoEmpty');
  const todoTabs = document.getElementById('todoTabs');
  const todoViewTitle = document.getElementById('todoViewTitle');
  const todoProgressFill = document.getElementById('todoProgressFill');
  const todoProgressText = document.getElementById('todoProgressText');

  function updateProgress() {
    const relevant = todos.filter(t => t.completed || !isUpcoming(t.due));
    const done = relevant.filter(t => t.completed).length;
    const total = relevant.length;
    const pct = total ? Math.round((done / total) * 100) : 0;
    if (todoProgressFill) todoProgressFill.style.width = pct + '%';
    if (todoProgressText) todoProgressText.textContent = `${done} of ${total} done`;
  }

  function taskItemHtml(t) {
    const list = todoLists.find(l => l.id === t.listId);
    const dueLabel = t.due ? (isToday(t.due) ? 'Today' : isPast(t.due) ? 'Overdue' : t.due) : '';
    const dueClass = t.due && isPast(t.due) && !t.completed ? 'overdue' : '';
    const prio = t.priority && t.priority !== 'none' ? `<span class="prio-${t.priority}">${t.priority}</span>` : '';
    const starSvg = `<svg width="16" height="16" viewBox="0 0 24 24" fill="${t.starred ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.8"><path d="M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1L12 2z"/></svg>`;
    const subs = t.subtasks || [];
    const expanded = expandedTodos.has(t.id);
    const subHtml = subs.length ? `<div class="todo-subs">${subs.map((s, i) => `
      <div class="todo-sub-row ${s.done ? 'done' : ''}" data-sub="${i}">
        <button class="todo-sub-check ${s.done ? 'checked' : ''}" aria-label="Toggle subtask"></button>
        <span class="todo-sub-text">${escapeHtml(s.text)}</span>
      </div>`).join('')}</div>` : '';
    const expandHint = subs.length ? `<span class="todo-expand-hint">${expanded ? '▾' : '▸'} ${subs.filter(s=>s.done).length}/${subs.length}</span>` : '';
    return `<div class="todo-item ${t.completed ? 'done' : ''} ${expanded ? 'expanded' : ''}" data-id="${t.id}">
      <div class="todo-item-main">
        <button class="todo-check ${t.completed ? 'checked' : ''}" aria-label="Toggle"></button>
        <div class="todo-item-body">
          <div class="todo-item-title">${escapeHtml(t.title || 'Untitled')} ${expandHint}</div>
          <div class="todo-item-meta">${list ? `<span style="color:${list.color}">${escapeHtml(list.name)}</span>` : ''}${dueLabel ? `<span class="due ${dueClass}">${dueLabel}</span>` : ''}${prio}</div>
        </div>
        <button class="todo-star-btn ${t.starred ? 'starred' : ''}" aria-label="Star">${starSvg}</button>
      </div>
      ${subHtml}
    </div>`;
  }

  function renderTodos() {
    try { renderHomeWidget(); } catch(_) {}
    const list = getFilteredTodos();
    if (todoEmpty) todoEmpty.style.display = list.length ? 'none' : '';
    updateProgress();
    if (todoTabs) todoTabs.querySelectorAll('.todo-tab').forEach(t => t.classList.toggle('active', t.dataset.tab === todoTab));
    if (todoViewTitle) todoViewTitle.textContent = ({ today: 'Today', upcoming: 'Upcoming', completed: 'Completed' })[todoTab] || 'Today';
    if (!todoListEl) return;
    if (!list.length) {
      const msgs = { today: ['All clear for today', 'Tap + to add a task for today.'], upcoming: ['Nothing upcoming', 'Tasks with future due dates appear here.'], completed: ['No completed tasks', 'Finished tasks will show up here.'] };
      const m = msgs[todoTab] || msgs.today;
      const s = todoEmpty?.querySelector('strong'); const p = todoEmpty?.querySelector('p');
      if (s) s.textContent = m[0]; if (p) p.textContent = m[1];
    }
    todoListEl.innerHTML = list.map(taskItemHtml).join('');

    // Main complete -> cascade all subtasks
    todoListEl.querySelectorAll('.todo-check').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        const id = btn.closest('.todo-item').dataset.id;
        const t = todos.find(x => x.id === id);
        if (!t || !canEdit48h(t)) return;
        const completed = !t.completed;
        const subtasks = (t.subtasks || []).map(s => ({ ...s, done: completed }));
        updateTask(id, { completed, subtasks });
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
    // Expand / collapse on body tap
    todoListEl.querySelectorAll('.todo-item').forEach(el => {
      const id = el.dataset.id;
      const t = todos.find(x => x.id === id);
      el.querySelector('.todo-item-body')?.addEventListener('click', e => {
        e.stopPropagation();
        if (t && t.subtasks && t.subtasks.length) {
          if (expandedTodos.has(id)) expandedTodos.delete(id); else expandedTodos.add(id);
          renderTodos();
        } else {
          openTaskEditor(id);
        }
      });
      el.querySelector('.todo-item-title')?.addEventListener('dblclick', e => {
        e.stopPropagation(); openTaskEditor(id);
      });
    });
    // Subtask inline complete -> cascade main
    todoListEl.querySelectorAll('.todo-sub-check').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        const row = btn.closest('.todo-sub-row');
        const item = btn.closest('.todo-item');
        const id = item.dataset.id;
        const idx = Number(row.dataset.sub);
        const t = todos.find(x => x.id === id);
        if (!t || !canEdit48h(t)) return;
        const subtasks = [...(t.subtasks || [])];
        if (!subtasks[idx]) return;
        subtasks[idx] = { ...subtasks[idx], done: !subtasks[idx].done };
        const allDone = subtasks.length > 0 && subtasks.every(s => s.done);
        const anyUndone = subtasks.some(s => !s.done);
        let completed = t.completed;
        if (allDone) completed = true;
        else if (anyUndone && t.completed) completed = false;
        updateTask(id, { subtasks, completed });
        expandedTodos.add(id);
        renderTodos();
      });
    });
    // Long-press to open editor
    todoListEl.querySelectorAll('.todo-item-main').forEach(main => {
      let timer = null;
      main.addEventListener('touchstart', e => {
        timer = setTimeout(() => openTaskEditor(main.closest('.todo-item').dataset.id), 550);
      }, { passive: true });
      main.addEventListener('touchend', () => clearTimeout(timer));
      main.addEventListener('touchmove', () => clearTimeout(timer));
    });
  }

  function openTaskEditor(id) {
    let t = todos.find(x => x.id === id);
    if (!t) { t = createTask({ due: todayStr() }); id = t.id; }
    currentTaskId = id;
    document.getElementById('taskTitle').value = t.title || '';
    document.getElementById('taskNotes').value = t.notes || '';
    document.getElementById('taskDue').value = t.due || '';
    document.getElementById('taskPriority').value = t.priority || 'none';
    document.getElementById('taskCheck').classList.toggle('checked', !!t.completed);
    document.getElementById('taskStar').classList.toggle('active-pin', !!t.starred);
    const taskList = document.getElementById('taskList');
    taskList.innerHTML = todoLists.map(l => `<option value="${l.id}" ${l.id === t.listId ? 'selected' : ''}>${escapeHtml(l.name)}</option>`).join('');
    renderSubtasks(t.subtasks || []);
    taskEditor.classList.remove('hidden');
    try { tg?.BackButton?.show(); } catch (_) {}
    setTimeout(() => document.getElementById('taskTitle').focus(), 40);
  }
  function closeTaskEditor() { taskEditor.classList.add('hidden'); currentTaskId = null; renderTodos(); }
  function saveCurrentTask() {
    if (!currentTaskId) return;
    const title = document.getElementById('taskTitle').value.trim();
    const notesVal = document.getElementById('taskNotes').value.trim();
    if (!title && !notesVal) { deleteTask(currentTaskId); return; }
    const subtaskList = document.getElementById('subtaskList');
    const subtasks = [...subtaskList.querySelectorAll('.subtask-row')].map(row => ({
      text: row.querySelector('input[type=text]').value.trim(),
      done: row.querySelector('input[type=checkbox]').checked
    })).filter(s => s.text);
    updateTask(currentTaskId, {
      title: title || 'Untitled', notes: notesVal, due: document.getElementById('taskDue').value || '',
      priority: document.getElementById('taskPriority').value, listId: document.getElementById('taskList').value,
      completed: document.getElementById('taskCheck').classList.contains('checked'),
      starred: document.getElementById('taskStar').classList.contains('active-pin'), subtasks
    });
  }
  function renderSubtasks(subs) {
    const subtaskList = document.getElementById('subtaskList');
    subtaskList.innerHTML = (subs || []).map(s => `<div class="subtask-row ${s.done ? 'done' : ''}"><input type="checkbox" ${s.done ? 'checked' : ''}><input type="text" value="${escapeHtml(s.text)}" placeholder="Subtask"></div>`).join('');
    subtaskList.querySelectorAll('input[type=checkbox]').forEach(cb => {
      cb.addEventListener('change', () => cb.closest('.subtask-row').classList.toggle('done', cb.checked));
    });
  }

  document.getElementById('todoFab')?.addEventListener('click', () => {
    const t = createTask({ due: todoTab === 'upcoming' ? '' : todayStr() });
    openTaskEditor(t.id);
  });
  document.getElementById('taskBack')?.addEventListener('click', () => { saveCurrentTask(); closeTaskEditor(); });
  document.getElementById('taskCheck')?.addEventListener('click', () => document.getElementById('taskCheck').classList.toggle('checked'));
  document.getElementById('taskStar')?.addEventListener('click', () => document.getElementById('taskStar').classList.toggle('active-pin'));
  document.getElementById('taskDelete')?.addEventListener('click', () => {
    if (!currentTaskId) return;
    if (confirm('Delete this task?')) { deleteTask(currentTaskId); closeTaskEditor(); }
  });
  document.getElementById('subtaskAdd')?.addEventListener('click', () => {
    const row = document.createElement('div');
    row.className = 'subtask-row';
    row.innerHTML = `<input type="checkbox"><input type="text" placeholder="Subtask">`;
    document.getElementById('subtaskList').appendChild(row);
    row.querySelector('input[type=text]').focus();
  });
  todoTabs?.querySelectorAll('.todo-tab').forEach(tab => {
    tab.addEventListener('click', () => { todoTab = tab.dataset.tab; renderTodos(); });
  });

  // List filter sheet
  document.getElementById('todoFilterBtn')?.addEventListener('click', () => {
    const items = document.getElementById('listSheetItems');
    items.innerHTML = `<div class="list-sheet-item ${activeListFilter==='all'?'active':''}" data-list="all"><span class="list-dot" style="background:#c7b8f3"></span>All</div>` +
      todoLists.map(l => `<div class="list-sheet-item ${activeListFilter===l.id?'active':''}" data-list="${l.id}"><span class="list-dot" style="background:${l.color}"></span>${escapeHtml(l.name)}</div>`).join('');
    items.querySelectorAll('.list-sheet-item').forEach(el => {
      el.addEventListener('click', () => { activeListFilter = el.dataset.list; listSheet.classList.add('hidden'); renderTodos(); });
    });
    listSheet.classList.remove('hidden');
  });
  document.getElementById('listSheetBackdrop')?.addEventListener('click', () => listSheet.classList.add('hidden'));

  // ==================== HOME TO-DO WIDGET ====================
  const htwList = document.getElementById('htwList');
  const htwEmpty = document.getElementById('htwEmpty');
  const homeTodoWidget = document.getElementById('homeTodoWidget');

  function getTodayTasks() {
    return todos.filter(t => {
      if (!canEdit48h(t)) return false;
      if (t.completed) return false;
      return !t.due || isToday(t.due) || isPast(t.due);
    }).slice(0, 8);
  }

  function renderHomeWidget() {
    if (!htwList) return;
    const list = getTodayTasks();
    if (htwEmpty) htwEmpty.style.display = list.length ? 'none' : '';
    htwList.innerHTML = list.map(t => {
      const subs = (t.subtasks || []).filter(s => s.text).slice(0, 3);
      const subLine = subs.length
        ? `<div class="htw-item-subs">${subs.map(s => (s.done ? '✓ ' : '— ') + escapeHtml(s.text)).join('<br>')}</div>`
        : '';
      return `<div class="htw-item ${t.completed ? 'done' : ''}" data-id="${t.id}">
        <button class="htw-check ${t.completed ? 'checked' : ''}" aria-label="Toggle"></button>
        <div><div class="htw-item-title">${escapeHtml(t.title || 'Untitled')}</div>${subLine}</div>
      </div>`;
    }).join('');
    htwList.querySelectorAll('.htw-check').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        const id = btn.closest('.htw-item').dataset.id;
        const t = todos.find(x => x.id === id);
        if (!t || !canEdit48h(t)) return;
        const completed = !t.completed;
        const subtasks = (t.subtasks || []).map(s => ({ ...s, done: completed }));
        updateTask(id, { completed, subtasks });
        renderHomeWidget();
        if (todoView && !todoView.classList.contains('hidden')) renderTodos();
      });
    });
    htwList.querySelectorAll('.htw-item').forEach(el => {
      el.addEventListener('click', e => {
        if (e.target.closest('.htw-check')) return;
        openApp('todo');
        openTaskEditor(el.dataset.id);
      });
    });
  }

  document.getElementById('htwAdd')?.addEventListener('click', e => {
    e.stopPropagation();
    openApp('todo');
    const t = createTask({ due: todayStr() });
    openTaskEditor(t.id);
  });

  // Drag + resize widget
  if (homeTodoWidget && !window.__shytphoneLauncherV2) {
    let drag = null;
    const sizes = ['s', 'm', 'l'];
    const pageEl = homeTodoWidget.closest('.page') || document.getElementById('pages');
    const savedSize = localStorage.getItem('shytphone-htw-size');
    if (savedSize && sizes.includes(savedSize)) homeTodoWidget.dataset.size = savedSize;
    try {
      const pos = JSON.parse(localStorage.getItem('shytphone-htw-pos') || 'null');
      if (pos && typeof pos.top === 'number') {
        homeTodoWidget.classList.add('is-moved');
        homeTodoWidget.style.top = pos.top + 'px';
        homeTodoWidget.style.left = (pos.left != null ? pos.left : 16) + 'px';
      }
    } catch (_) {}

    homeTodoWidget.addEventListener('touchstart', e => {
      if (e.target.closest('.htw-add, .htw-check, .htw-resize, .htw-refresh')) return;
      const touch = e.touches[0];
      const rect = homeTodoWidget.getBoundingClientRect();
      const parentRect = (pageEl || homeTodoWidget.parentElement).getBoundingClientRect();
      drag = {
        startY: touch.clientY, startX: touch.clientX,
        origTop: rect.top - parentRect.top, origLeft: rect.left - parentRect.left,
        moved: false, active: false,
        long: setTimeout(() => {
          if (!drag) return;
          homeTodoWidget.classList.add('dragging', 'is-moved');
          homeTodoWidget.style.top = drag.origTop + 'px';
          homeTodoWidget.style.left = drag.origLeft + 'px';
          drag.active = true;
        }, 420)
      };
    }, { passive: true });

    homeTodoWidget.addEventListener('touchmove', e => {
      if (!drag) return;
      const touch = e.touches[0];
      const dy = touch.clientY - drag.startY;
      const dx = touch.clientX - drag.startX;
      if (!drag.active) {
        if (Math.abs(dy) > 12 || Math.abs(dx) > 12) { clearTimeout(drag.long); drag = null; }
        return;
      }
      e.preventDefault();
      drag.moved = true;
      const parent = pageEl || homeTodoWidget.parentElement;
      const maxTop = Math.max(0, parent.clientHeight - homeTodoWidget.offsetHeight - 8);
      const maxLeft = Math.max(0, parent.clientWidth - homeTodoWidget.offsetWidth - 8);
      homeTodoWidget.style.top = Math.max(0, Math.min(maxTop, drag.origTop + dy)) + 'px';
      homeTodoWidget.style.left = Math.max(8, Math.min(maxLeft, drag.origLeft + dx)) + 'px';
    }, { passive: false });

    homeTodoWidget.addEventListener('touchend', () => {
      if (!drag) return;
      clearTimeout(drag.long);
      if (drag.active && drag.moved) {
        localStorage.setItem('shytphone-htw-pos', JSON.stringify({
          top: parseFloat(homeTodoWidget.style.top) || 0,
          left: parseFloat(homeTodoWidget.style.left) || 16
        }));
      }
      homeTodoWidget.classList.remove('dragging');
      drag = null;
    });

    homeTodoWidget.querySelector('.htw-header')?.addEventListener('dblclick', () => {
      homeTodoWidget.classList.remove('is-moved', 'dragging');
      homeTodoWidget.style.top = ''; homeTodoWidget.style.left = '';
      localStorage.removeItem('shytphone-htw-pos');
    });

    document.getElementById('htwResize')?.addEventListener('click', e => {
      e.stopPropagation();
      const cur = homeTodoWidget.dataset.size || 'm';
      const next = sizes[(sizes.indexOf(cur) + 1) % sizes.length];
      homeTodoWidget.dataset.size = next;
      localStorage.setItem('shytphone-htw-size', next);
    });

    document.getElementById('htwRefresh')?.addEventListener('click', e => {
      e.stopPropagation();
      const cutoff = Date.now() - MS_48H;
      const before = todos.length;
      todos = todos.filter(t => (t.created || 0) >= cutoff || (t.updated || 0) >= cutoff);
      if (todos.length !== before) saveTodos(); else renderHomeWidget();
    });
  }

  try { renderHomeWidget(); } catch (_) {}
  try { renderNotes(); } catch (_) {}
})();
