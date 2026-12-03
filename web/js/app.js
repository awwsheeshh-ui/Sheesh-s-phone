(() => {
  const tg = window.Telegram?.WebApp;
  try { tg?.ready(); tg?.expand(); } catch (_) {}

  // ---------- Home / navigation ----------
  const pages = document.getElementById('pages');
  const dots = [...document.querySelectorAll('.dot')];
  const viewport = document.getElementById('viewport');
  const galleryView = document.getElementById('galleryView');
  const aboutView = document.getElementById('aboutView');
  const notesView = document.getElementById('notesView');
  const todoView = document.getElementById('todoView');
  const recentApps = document.getElementById('recentApps');
  const recentAppsList = document.getElementById('recentAppsList');
  const noteEditor = document.getElementById('noteEditor');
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
    todoView?.classList.toggle('hidden', name !== 'todo');
    recentApps?.classList.add('hidden');
    if (name === 'gallery') loadGallery();
    if (name === 'notes') {
      activeTab = 'notes';
      updateTabs();
      renderNotes();
    }
    try { tg?.BackButton?.show(); } catch (_) {}
  }

  function closeApp() {
    if (!noteEditor.classList.contains('hidden')) {
      saveCurrentNote();
      closeEditor();
      return;
    }
    galleryView.classList.add('hidden');
    aboutView.classList.add('hidden');
    notesView.classList.add('hidden');
    todoView?.classList.add('hidden');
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

  // Android system navigation controls
  function currentAppVisible(){return [galleryView,aboutView,notesView,todoView].some(v=>v&&!v.classList.contains("hidden"));}
  function renderRecentApps(){
    if(!recentAppsList)return;
    const items=[["gallery","▧","Gallery"],["notes","▤","Notes"],["todo","✓","To-Do"],["about","⚙","Settings"]];
    recentAppsList.innerHTML=items.map(([id,ico,label])=>"<button type=\"button\" class=\"recent-app-item\" data-recent=\""+id+"\"><span>"+ico+"</span>"+label+"</button>").join("");
  }
  document.getElementById("navHome")?.addEventListener("click",()=>{
    if(noteEditor&&!noteEditor.classList.contains("hidden")){saveCurrentNote();closeEditor();}
    [galleryView,aboutView,notesView,todoView].forEach(v=>v?.classList.add("hidden"));
    recentApps?.classList.add("hidden");
    try{tg?.BackButton?.hide();}catch(_){}
    showPage(0);
  });
  document.getElementById("navBack")?.addEventListener("click",()=>{
    if(recentApps&&!recentApps.classList.contains("hidden")){recentApps.classList.add("hidden");return;}
    if(noteEditor&&!noteEditor.classList.contains("hidden")){saveCurrentNote();closeEditor();return;}
    if(currentAppVisible()){closeApp();return;}
    showPage(page-1);
  });
  document.getElementById("navRecents")?.addEventListener("click",()=>{renderRecentApps();recentApps?.classList.toggle("hidden");});
  document.getElementById("closeRecents")?.addEventListener("click",()=>recentApps?.classList.add("hidden"));
  document.getElementById("clearRecents")?.addEventListener("click",()=>recentApps?.classList.add("hidden"));
  recentAppsList?.addEventListener("click",e=>{const item=e.target.closest("[data-recent]");if(item)openApp(item.dataset.recent);});
  recentApps?.addEventListener("click",e=>{if(e.target===recentApps)recentApps.classList.add("hidden");});
  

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
      galleryGrid.innerHTML = `<div class="gallery-empty"><svg class="gallery-logo-svg" viewBox="0 0 48 48" aria-hidden="true">
  <rect x="4" y="7" width="40" height="34" rx="10" fill="#ffffff" fill-opacity=".16"/>
  <path d="M16 7.5 19 4h10l3 3.5" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="34" cy="15" r="2.6" fill="currentColor"/>
  <circle cx="24" cy="23" r="8" fill="none" stroke="currentColor" stroke-width="2.8"/>
  <path d="m9 35 9-9 6 6 5-5 10 8" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
</svg><strong>Your gallery starts here</strong><p>New images posted after the bot is added to your storage channel will appear here.</p></div>`;
      return;
    }
    galleryGrid.innerHTML = items.map(x =>
      `<div class="gallery-tile"><img loading="lazy" src="${x.dataUrl}" alt="${escapeHtml(x.caption || 'Gallery image')}"><span>${escapeHtml(x.caption || '')}</span></div>`
    ).join('');
  }

  async function loadGallery() {
    const button = document.getElementById('syncGallery');
    if (button.disabled) return;
    button.disabled = true;
    button.classList.add('busy');
    galleryStatus.textContent = 'Checking storage channel…';
    try {
      if (!tg?.initData) throw new Error('Open this mini app inside Telegram to sync your gallery.');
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
      if (!data || data.error) throw new Error(data?.error || 'The Gallery endpoint returned no data.');
      const items = Array.isArray(data.items) ? data.items : [];
      renderGallery(items);

      if (!data.isAdmin) {
        galleryStatus.textContent = data.channelError
          ? 'Could not verify the bot in your storage channel. Check that it is an administrator and try again.'
          : 'The bot is not an administrator in the storage channel. Promote it to an administrator, then post a new image.';
      } else if (!Number(data.indexedCount)) {
        galleryStatus.textContent = 'Channel access is working. No new images have been indexed yet. Post a fresh image after the bot is an administrator, then sync again. Older channel history cannot be imported automatically.';
      } else if (Number(data.failedCount) > 0) {
        galleryStatus.textContent = `Loaded ${items.length} of ${data.indexedCount} indexed images. ${data.failedCount} could not be downloaded.`;
      } else {
        galleryStatus.textContent = `Synced ${items.length} indexed images from your storage channel.`;
      }
    } catch (error) {
      galleryStatus.textContent = error.message || 'Could not sync gallery.';
    } finally {
      button.disabled = false;
      button.classList.remove('busy');
    }
  }

  // Clock & greeting
  const now = new Date();
  document.getElementById('clock').textContent = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  document.getElementById('topDate').textContent = now.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  const h = now.getHours();
  document.getElementById('welcomeName').textContent =
    h < 12 ? 'Good morning.' : h < 18 ? 'Good afternoon.' : 'Good evening.';
  showPage(0);

  // ============================================================
  //                        NOTES APP
  // ============================================================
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

  const TEXT_COLORS = [
    '#f5f5fa', '#1a1a1a', '#e74c3c', '#e67e22', '#f1c40f',
    '#2ecc71', '#3498db', '#9b59b6', '#e91e63', '#00bcd4'
  ];

  let notes = loadNotes();
  let currentNoteId = null;
  let searchQuery = '';
  let activeTab = 'notes'; // notes | pinned | archive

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
      // migrate from v1 if needed
      let raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        const old = localStorage.getItem('shytphone-notes-v1');
        if (old) {
          const parsed = JSON.parse(old);
          if (Array.isArray(parsed)) {
            const migrated = parsed.map(n => ({
              ...n,
              theme: n.color && n.color !== 'default' && n.color !== '#2d2f3a' ? 'cream' : 'default',
              archived: false
            }));
            localStorage.setItem(STORAGE_KEY, JSON.stringify(migrated));
            return migrated;
          }
        }
        return [];
      }
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveNotes() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(notes));
  }

  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function stripHtml(html) {
    const tmp = document.createElement('div');
    tmp.innerHTML = html || '';
    return (tmp.textContent || tmp.innerText || '').trim();
  }

  function previewText(html, max = 140) {
    const t = stripHtml(html);
    return t.length > max ? t.slice(0, max) + '…' : t;
  }

  function createNote(partial = {}) {
    const note = {
      id: uid(),
      title: '',
      content: '',
      theme: 'default',
      pinned: false,
      archived: false,
      created: Date.now(),
      updated: Date.now(),
      ...partial
    };
    notes.unshift(note);
    saveNotes();
    return note;
  }

  function updateNote(id, changes) {
    const idx = notes.findIndex(n => n.id === id);
    if (idx === -1) return null;
    notes[idx] = { ...notes[idx], ...changes, updated: Date.now() };
    saveNotes();
    return notes[idx];
  }

  function deleteNote(id) {
    notes = notes.filter(n => n.id !== id);
    saveNotes();
  }

  function getFilteredNotes() {
    let list = notes;
    if (activeTab === 'pinned') list = notes.filter(n => n.pinned && !n.archived);
    else if (activeTab === 'archive') list = notes.filter(n => n.archived);
    else list = notes.filter(n => !n.archived);

    const q = searchQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter(n =>
      (n.title || '').toLowerCase().includes(q) ||
      stripHtml(n.content).toLowerCase().includes(q)
    );
  }

  function updateTabs() {
    notesTabs.querySelectorAll('.notes-tab').forEach(t => {
      t.classList.toggle('active', t.dataset.tab === activeTab);
    });
    const titles = { notes: 'Notes', pinned: 'Pinned', archive: 'Archive' };
    notesViewTitle.textContent = titles[activeTab] || 'Notes';
  }

  function renderNotes() {
    const list = getFilteredNotes();
    notesEmpty.style.display = list.length ? 'none' : '';

    // empty messages per tab
    if (!list.length) {
      const msgs = {
        notes: ['No notes yet', 'Tap + to capture a thought, list or reminder.'],
        pinned: ['Nothing pinned', 'Pin important notes to find them quickly.'],
        archive: ['Archive is empty', 'Archived notes will appear here.']
      };
      const m = msgs[activeTab] || msgs.notes;
      notesEmpty.querySelector('strong').textContent = m[0];
      notesEmpty.querySelector('p').textContent = m[1];
    }

    notesGrid.innerHTML = list.map(cardHtml).join('');

    notesView.querySelectorAll('.note-card').forEach(el => {
      el.addEventListener('click', () => openEditor(el.dataset.id));
    });
  }

  function cardHtml(n) {
    const theme = n.theme || 'default';
    const title = n.title ? escapeHtml(n.title) : (previewText(n.content, 40) || 'Empty note');
    const preview = n.title ? previewText(n.content) : previewText(n.content, 160);
    const pinIcon = n.pinned
      ? `<span class="pin-badge"><svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M12 17v5"/><path d="M9 10.5V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v6.5l2.5 2.5v1.5H6.5v-1.5L9 10.5z"/></svg></span>`
      : '';
    return `
      <button class="note-card" data-id="${n.id}" data-theme="${theme}">
        ${pinIcon}
        <div class="note-title">${title}</div>
        <div class="note-preview">${escapeHtml(preview)}</div>
      </button>`;
  }

  // ---------- Editor ----------
  function openEditor(id) {
    let note = notes.find(n => n.id === id);
    if (!note) {
      note = createNote();
      id = note.id;
    }
    currentNoteId = id;
    editorTitle.value = note.title || '';
    editorContent.innerHTML = note.content || '';
    applyTheme(note.theme || 'default');
    editorPin.classList.toggle('active-pin', !!note.pinned);
    themePanel.classList.add('hidden');
    formatToolbar.classList.remove('open');
    noteEditor.classList.remove('hidden');
    try { tg?.BackButton?.show(); } catch (_) {}
    setTimeout(() => {
      if (!note.title && !stripHtml(note.content)) editorTitle.focus();
      else editorContent.focus();
    }, 50);
  }

  function closeEditor() {
    noteEditor.classList.add('hidden');
    currentNoteId = null;
    themePanel.classList.add('hidden');
    formatToolbar.classList.remove('open');
    renderNotes();
  }

  function saveCurrentNote() {
    if (!currentNoteId) return;
    const title = editorTitle.value.trim();
    const content = editorContent.innerHTML;
    if (!title && !stripHtml(content)) {
      deleteNote(currentNoteId);
      return;
    }
    updateNote(currentNoteId, { title, content });
  }

  function applyTheme(themeId) {
    noteEditor.dataset.theme = themeId;
    if (currentNoteId) updateNote(currentNoteId, { theme: themeId });
  }

  // Theme swatches
  themeRow.innerHTML = THEMES.map(t =>
    `<button class="theme-swatch" data-theme="${t.id}" title="${t.label}"><span>${t.label}</span></button>`
  ).join('');

  themeRow.addEventListener('click', e => {
    const btn = e.target.closest('.theme-swatch');
    if (!btn) return;
    applyTheme(btn.dataset.theme);
    themeRow.querySelectorAll('.theme-swatch').forEach(s => s.classList.toggle('active', s === btn));
    themePanel.classList.add('hidden');
  });

  // Text color swatches
  textColorRow.innerHTML = TEXT_COLORS.map(c =>
    `<button class="text-swatch" data-color="${c}" style="background:${c}" title="Text color"></button>`
  ).join('');

  textColorRow.addEventListener('click', e => {
    const btn = e.target.closest('.text-swatch');
    if (!btn) return;
    editorContent.focus();
    document.execCommand('foreColor', false, btn.dataset.color);
    textColorRow.querySelectorAll('.text-swatch').forEach(s => s.classList.toggle('active', s === btn));
    scheduleSave();
  });

  // ---------- Events ----------
  notesFab.addEventListener('click', () => {
    const note = createNote();
    openEditor(note.id);
  });

  editorBack.addEventListener('click', () => {
    saveCurrentNote();
    closeEditor();
  });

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
    themeRow.querySelectorAll('.theme-swatch').forEach(s => {
      s.classList.toggle('active', s.dataset.theme === current);
    });
  });

  editorDelete.addEventListener('click', () => {
    if (!currentNoteId) return;
    const note = notes.find(n => n.id === currentNoteId);
    if (!note) return;

    // If not archived → archive it. If already archived → permanent delete.
    if (!note.archived) {
      updateNote(currentNoteId, { archived: true, pinned: false });
      closeEditor();
    } else {
      if (confirm('Permanently delete this note?')) {
        deleteNote(currentNoteId);
        closeEditor();
      }
    }
  });

  // auto-save
  let saveTimer = null;
  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveCurrentNote, 400);
  }
  editorTitle.addEventListener('input', scheduleSave);
  editorContent.addEventListener('input', scheduleSave);

  // search
  notesSearchBtn.addEventListener('click', () => {
    notesSearchBar.classList.remove('hidden');
    notesSearchInput.focus();
  });
  notesSearchClose.addEventListener('click', () => {
    notesSearchBar.classList.add('hidden');
    notesSearchInput.value = '';
    searchQuery = '';
    renderNotes();
  });
  notesSearchInput.addEventListener('input', () => {
    searchQuery = notesSearchInput.value;
    renderNotes();
  });

  // Tabs
  notesTabs.addEventListener('click', e => {
    const btn = e.target.closest('.notes-tab');
    if (!btn) return;
    activeTab = btn.dataset.tab;
    updateTabs();
    renderNotes();
  });

  // Format toolbar
  formatFab.addEventListener('click', () => {
    formatToolbar.classList.toggle('open');
    themePanel.classList.add('hidden');
  });

  formatToolbar.addEventListener('click', e => {
    const btn = e.target.closest('button[data-cmd]');
    if (!btn) return;
    const cmd = btn.dataset.cmd;
    const value = btn.dataset.value || null;

    editorContent.focus();

    if (cmd === 'checklist') {
      insertChecklist();
    } else if (cmd === 'formatBlock') {
      document.execCommand('formatBlock', false, value || 'h2');
    } else {
      document.execCommand(cmd, false, value);
    }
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
    } else {
      editorContent.appendChild(item);
    }
  }

  noteEditor.addEventListener('click', e => {
    if (!e.target.closest('.format-fab-wrap') && !e.target.closest('#themePanel')) {
      formatToolbar.classList.remove('open');
    }
  });

  formatToolbar.addEventListener('mousedown', e => e.preventDefault());
})();
