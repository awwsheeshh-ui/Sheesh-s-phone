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
    if (name === 'gallery') loadGallery();
    if (name === 'notes') renderNotes();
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
      galleryGrid.innerHTML = `<div class="gallery-empty"><span>▧</span><strong>Your gallery starts here</strong><p>Post an image in your storage channel, then tap sync. New posts will appear here.</p></div>`;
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
  const STORAGE_KEY = 'shytphone-notes-v1';
  const COLORS = [
    { id: 'default', hex: '#2d2f3a' },
    { id: 'yellow', hex: '#f5d89c' },
    { id: 'red', hex: '#f8c4c4' },
    { id: 'green', hex: '#c9e4c5' },
    { id: 'blue', hex: '#b8d4f0' },
    { id: 'purple', hex: '#e0c4f0' },
    { id: 'orange', hex: '#f5c9a0' },
    { id: 'teal', hex: '#b8e0d8' },
    { id: 'gray', hex: '#d4d4d8' }
  ];

  let notes = loadNotes();
  let currentNoteId = null;
  let searchQuery = '';

  const notesGrid = document.getElementById('notesGrid');
  const pinnedGrid = document.getElementById('pinnedGrid');
  const pinnedSection = document.getElementById('pinnedSection');
  const notesEmpty = document.getElementById('notesEmpty');
  const othersLabel = document.getElementById('othersLabel');
  const notesFab = document.getElementById('notesFab');
  const notesSearchBtn = document.getElementById('notesSearchBtn');
  const notesSearchBar = document.getElementById('notesSearchBar');
  const notesSearchInput = document.getElementById('notesSearchInput');
  const notesSearchClose = document.getElementById('notesSearchClose');

  const editorTitle = document.getElementById('editorTitle');
  const editorContent = document.getElementById('editorContent');
  const editorBack = document.getElementById('editorBack');
  const editorPin = document.getElementById('editorPin');
  const editorColor = document.getElementById('editorColor');
  const editorDelete = document.getElementById('editorDelete');
  const colorPanel = document.getElementById('colorPanel');
  const colorRow = document.getElementById('colorRow');
  const formatFab = document.getElementById('formatFab');
  const formatToolbar = document.getElementById('formatToolbar');

  function loadNotes() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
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
      color: 'default',
      pinned: false,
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
    const q = searchQuery.trim().toLowerCase();
    if (!q) return notes;
    return notes.filter(n =>
      (n.title || '').toLowerCase().includes(q) ||
      stripHtml(n.content).toLowerCase().includes(q)
    );
  }

  function renderNotes() {
    const list = getFilteredNotes();
    const pinned = list.filter(n => n.pinned);
    const others = list.filter(n => !n.pinned);

    pinnedSection.style.display = pinned.length ? '' : 'none';
    othersLabel.style.display = others.length || pinned.length ? '' : 'none';
    if (pinned.length && others.length) othersLabel.textContent = 'OTHERS';
    else othersLabel.textContent = 'NOTES';

    notesEmpty.style.display = list.length ? 'none' : '';

    pinnedGrid.innerHTML = pinned.map(cardHtml).join('');
    notesGrid.innerHTML = others.map(cardHtml).join('');

    // attach click handlers
    notesView.querySelectorAll('.note-card').forEach(el => {
      el.addEventListener('click', () => openEditor(el.dataset.id));
    });
  }

  function cardHtml(n) {
    const color = n.color === 'default' ? '#2d2f3a' : n.color;
    const title = n.title ? escapeHtml(n.title) : (previewText(n.content, 40) || 'Empty note');
    const preview = n.title ? previewText(n.content) : previewText(n.content, 160);
    return `
      <button class="note-card ${n.pinned ? 'pinned' : ''}" data-id="${n.id}" data-color="${color}" style="background:${color}">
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
    applyEditorColor(note.color || 'default');
    editorPin.textContent = note.pinned ? '📍' : '📌';
    colorPanel.classList.add('hidden');
    formatToolbar.classList.remove('open');
    noteEditor.classList.remove('hidden');
    try { tg?.BackButton?.show(); } catch (_) {}
    // focus content if empty title
    setTimeout(() => {
      if (!note.title && !stripHtml(note.content)) editorTitle.focus();
      else editorContent.focus();
    }, 50);
  }

  function closeEditor() {
    noteEditor.classList.add('hidden');
    currentNoteId = null;
    colorPanel.classList.add('hidden');
    formatToolbar.classList.remove('open');
    renderNotes();
  }

  function saveCurrentNote() {
    if (!currentNoteId) return;
    const title = editorTitle.value.trim();
    const content = editorContent.innerHTML;
    // don't keep completely empty notes
    if (!title && !stripHtml(content)) {
      deleteNote(currentNoteId);
      return;
    }
    updateNote(currentNoteId, { title, content });
  }

  function applyEditorColor(color) {
    const hex = color === 'default' ? '#2d2f3a' : color;
    noteEditor.dataset.color = hex;
    // also update the note data
    if (currentNoteId) updateNote(currentNoteId, { color: hex === '#2d2f3a' ? 'default' : hex });
  }

  // build color swatches
  colorRow.innerHTML = COLORS.map(c =>
    `<button class="color-swatch" data-color="${c.hex}" style="background:${c.hex}" title="${c.id}"></button>`
  ).join('');

  colorRow.addEventListener('click', e => {
    const btn = e.target.closest('.color-swatch');
    if (!btn) return;
    applyEditorColor(btn.dataset.color);
    colorRow.querySelectorAll('.color-swatch').forEach(s => s.classList.toggle('active', s === btn));
    colorPanel.classList.add('hidden');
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
    editorPin.textContent = pinned ? '📍' : '📌';
  });

  editorColor.addEventListener('click', () => {
    colorPanel.classList.toggle('hidden');
    formatToolbar.classList.remove('open');
    // highlight current
    const note = notes.find(n => n.id === currentNoteId);
    const current = note?.color === 'default' ? '#2d2f3a' : (note?.color || '#2d2f3a');
    colorRow.querySelectorAll('.color-swatch').forEach(s => {
      s.classList.toggle('active', s.dataset.color === current);
    });
  });

  editorDelete.addEventListener('click', () => {
    if (!currentNoteId) return;
    if (confirm('Delete this note?')) {
      deleteNote(currentNoteId);
      closeEditor();
    }
  });

  // auto-save on input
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

  // ---------- Formatting toolbar ----------
  formatFab.addEventListener('click', () => {
    formatToolbar.classList.toggle('open');
    colorPanel.classList.add('hidden');
  });

  formatToolbar.addEventListener('click', e => {
    const btn = e.target.closest('button[data-cmd]');
    if (!btn) return;
    const cmd = btn.dataset.cmd;
    const value = btn.dataset.value || null;

    editorContent.focus();

    if (cmd === 'checklist') {
      insertChecklist();
    } else if (cmd === 'foreColor') {
      document.execCommand('foreColor', false, value);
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
      // move caret after
      range.setStartAfter(item);
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
    } else {
      editorContent.appendChild(item);
    }
  }

  // close format toolbar when clicking outside
  noteEditor.addEventListener('click', e => {
    if (!e.target.closest('.format-fab-wrap') && !e.target.closest('#colorPanel')) {
      formatToolbar.classList.remove('open');
    }
  });

  // prevent losing focus on toolbar buttons
  formatToolbar.addEventListener('mousedown', e => e.preventDefault());

  // initial render if needed
  // (renderNotes is called when opening the notes view)
})();
