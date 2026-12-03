(() => {
  const tg = window.Telegram?.WebApp;
  const telegramUserId=Number(window.Telegram?.WebApp?.initDataUnsafe?.user?.id)||0;
  const accountScope=telegramUserId>0?'shytphone:user:'+telegramUserId+':':'shytphone:guest:';
  if(telegramUserId>0&&!localStorage.getItem('shytphone-account-storage-migrated-v1')){
    const legacyKeys=Array.from({length:localStorage.length},(_,i)=>localStorage.key(i)).filter(k=>k&&!k.startsWith('shytphone:user:')&&!k.startsWith('shytphone:guest:')&&k!=='shytphone-account-storage-migrated-v1');
    legacyKeys.forEach(k=>{const value=localStorage.getItem(k);if(value!==null)localStorage.setItem(accountScope+k,value);localStorage.removeItem(k)});
    localStorage.setItem('shytphone-account-storage-migrated-v1','1');
  }
  const scopedStorage={
    getItem:key=>localStorage.getItem(accountScope+key),
    setItem:(key,value)=>localStorage.setItem(accountScope+key,String(value)),
    removeItem:key=>localStorage.removeItem(accountScope+key)
  };
  try { tg?.ready(); tg?.expand(); } catch (_) {}

  const pages = document.getElementById('pages');
  const viewport = document.getElementById('viewport');
  const galleryView = document.getElementById('galleryView');
  const aboutView = document.getElementById('aboutView');
  const notesView = document.getElementById('notesView');
  const todoView = document.getElementById('todoView');
  const widgetsView = document.getElementById('widgetsView');
  const calculatorView = document.getElementById('calculatorView');
  const clockView = document.getElementById('clockView');
  const noteEditor = document.getElementById('noteEditor');
  const taskEditor = document.getElementById('taskEditor');
  const recentApps = document.getElementById('recentApps');
  const listSheet = document.getElementById('listSheet');

  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function escapeHtml(s) {
    return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }

  function tickClock() {
    const el = document.getElementById('clock');
    if (!el) return;
    const d = new Date();
    el.textContent = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const td = document.getElementById('topDate');
    if (td) td.textContent = d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  }
  tickClock(); setInterval(tickClock, 30000);

  // Gallery (unchanged core)
  let galleryItems = [], galleryLoaded = false, galleryBusy = false;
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
  function loadGallery() {
    if(galleryBusy)return;
    if(!tg?.Serverless?.call){galleryStatus('Open Shytphone inside Telegram to connect storage.','warning');return}
    galleryBusy=true;
    const sync=document.getElementById('gallerySync');
    if(sync)sync.classList.add('is-loading');
    galleryStatus('Syncing…');
    let settled=false;
    const finish=()=>{galleryBusy=false;if(sync)sync.classList.remove('is-loading')};
    const timeoutId=setTimeout(()=>{
      if(settled)return;
      settled=true;finish();
      galleryStatus('Gallery timed out. Check the storage channel connection and tap Sync to retry.','error');
    },20000);
    try {
      // TGCloud Serverless uses an error-first callback: (error, result).
      // The previous working Gallery implementation used this signature.
      tg.Serverless.call('gallery',{},(error,response)=>{
        if(settled)return;
        settled=true;clearTimeout(timeoutId);finish();
        // The original working code used (err, result). Also accept a one-argument
        // payload for SDK variants that omit the error parameter on success.
        if(response===undefined){
          if(error instanceof Error || (error && (error.message || error.error))){
            galleryStatus(error.message||error.error||'Gallery request failed','error');return;
          }
          response=error;
          error=null;
        }
        if(error){galleryStatus(error.message||String(error),'error');return}
        let result=response?.result??response;
        for(let depth=0;depth<6&&result&&!Array.isArray(result.items);depth++){
          if(typeof result==='string'){try{result=JSON.parse(result);continue}catch(_){break}}
          if(result.error||result.ok===false){galleryStatus(String(result.error||result.message||'Gallery request failed'),'error');return}
          const next=result.data??result.result??result.response??result.body??result.payload;
          if(next===undefined||next===result)break;
          result=next;
        }
        if(result?.error){galleryStatus(String(result.error),'error');return}
        if(!result||!Array.isArray(result.items)){
          const keys=result&&typeof result==='object'?Object.keys(result).join(', '):typeof result;
          galleryStatus('Gallery response format unexpected ('+keys+'). Tap Sync to retry.','error');return
        }
        galleryItems=result.items.filter(item=>item&&typeof item.dataUrl==='string'&&item.dataUrl.startsWith('data:image/'));
        galleryLoaded=true;renderGallery();
        const notes=[];
        if(result.isAdmin===false)notes.push('Bot is not an admin in the storage channel');
        if(result.channelError)notes.push('Channel: '+String(result.channelError));
        if(Number(result.failedCount)>0)notes.push(result.failedCount+' image(s) could not be loaded');
        if(Number(result.indexedCount)===0)notes.push('No images indexed yet');
        const summary=galleryItems.length?galleryItems.length+' photos loaded':'No images available';
        galleryStatus(summary+(notes.length?' · '+notes.join(' · '):''),notes.length?'warning':'info');
      });
    } catch(error){
      if(!settled){settled=true;clearTimeout(timeoutId);finish();}
      galleryStatus(error?.message||'Gallery request failed. Tap Sync to retry.','error');
    }
  }
  document.getElementById('gallerySync')?.addEventListener('click',()=>loadGallery());
  document.getElementById('galleryViewerClose')?.addEventListener('click',()=>document.getElementById('galleryViewer')?.classList.add('hidden'));
  document.getElementById('galleryViewer')?.addEventListener('click',e=>{if(e.target.id==='galleryViewer')e.currentTarget.classList.add('hidden')});

  function openApp(name) {
    if(name!=='notes')closeSecretNotes();
    if(name==='browser'){try{if(tg?.openLink)tg.openLink('https://www.google.com');else window.open('https://www.google.com','_blank','noopener')}catch(_){window.open('https://www.google.com','_blank','noopener')}return}
    trackRecentApp(name);
    [galleryView, aboutView, notesView, todoView, widgetsView, calculatorView, clockView].forEach(v => v && v.classList.add('hidden'));
    if (name === 'gallery') { galleryView?.classList.remove('hidden'); loadGallery(); }
    if (name === 'about') aboutView?.classList.remove('hidden');
    if (name === 'notes') { notesView?.classList.remove('hidden'); if(!notesLoaded)loadNotesFromCloud(); else try { renderNotes(); } catch(_){} }
    if (name === 'widgets') widgetsView?.classList.remove('hidden');
    if (name === 'calculator') calculatorView?.classList.remove('hidden');
    if (name === 'clock') { clockView?.classList.remove('hidden'); try{startClockApp()}catch(_){} }
    if (name === 'todo') { todoView?.classList.remove('hidden'); todoTab = 'today'; try { renderTodos(); } catch(_){} }
    try { tg?.BackButton?.show(); } catch (_) {}
  }
  function closeApp() {
    closeSecretNotes();
    if (currentNoteId && !noteEditor?.classList.contains('hidden')) { saveCurrentNote(); noteEditor?.classList.add('hidden'); currentNoteId = null; }
    [galleryView, aboutView, notesView, todoView, widgetsView, calculatorView, clockView, noteEditor, taskEditor, recentApps, listSheet].forEach(v => v && v.classList.add('hidden'));
    try { tg?.BackButton?.hide(); } catch (_) {}
  }
  document.querySelectorAll('[data-open]').forEach(btn => btn.addEventListener('click', () => openApp(btn.dataset.open)));
  document.querySelectorAll('[data-close]').forEach(btn => btn.addEventListener('click', closeApp));
  document.getElementById('navHome')?.addEventListener('click', closeApp);
  document.getElementById('navBack')?.addEventListener('click', () => {
    if (!taskEditor?.classList.contains('hidden')) { try{saveCurrentTask()}catch(_){} closeTaskEditor(); return; }
    if (!noteEditor?.classList.contains('hidden')) { try{saveCurrentNote()}catch(_){} noteEditor.classList.add('hidden'); return; }
    closeApp();
  });
  const recentAppsList = recentApps?.querySelector('.recent-apps-list');
  const recentStorageKey = 'shytphone-recent-apps-v1';
  let recentOrder = [];
  try { recentOrder = JSON.parse(scopedStorage.getItem(recentStorageKey) || '[]'); } catch (_) {}
  if (!Array.isArray(recentOrder)) recentOrder = [];
  const recentTemplates = new Map([...(recentAppsList?.children || [])].map(card => {
    const name = card.querySelector('[data-reopen]')?.dataset.reopen;
    return [name, card.cloneNode(true)];
  }).filter(([name]) => !!name));
  function renderRecentApps() {
    if (!recentAppsList) return;
    recentAppsList.replaceChildren();
    recentOrder.forEach(name => {
      const template = recentTemplates.get(name);
      if (template) recentAppsList.appendChild(template.cloneNode(true));
    });
    if (!recentAppsList.children.length) {
      const empty = document.createElement('div');
      empty.className = 'recent-empty';
      empty.textContent = 'No recent apps';
      recentAppsList.appendChild(empty);
    }
  }
  function trackRecentApp(name) {
    if (!recentTemplates.has(name)) return;
    recentOrder = [name, ...recentOrder.filter(item => item !== name)].slice(0, 8);
    try { scopedStorage.setItem(recentStorageKey, JSON.stringify(recentOrder)); } catch (_) {}
    renderRecentApps();
  }
  renderRecentApps();
  document.getElementById('navRecent')?.addEventListener('click', () => {
    renderRecentApps();
    recentApps?.classList.toggle('hidden');
  });
  recentApps?.addEventListener('click', e => {
    const dismiss = e.target.closest('[data-dismiss-recent]');
    if (dismiss) {
      const name = dismiss.dataset.dismissRecent;
      recentOrder = recentOrder.filter(item => item !== name);
      try { scopedStorage.setItem(recentStorageKey, JSON.stringify(recentOrder)); } catch (_) {}
      renderRecentApps();
      return;
    }
    const open = e.target.closest('[data-reopen]');
    if (open) {
      recentApps?.classList.add('hidden');
      openApp(open.dataset.reopen);
    }
  });
  document.getElementById('recentClear')?.addEventListener('click', () => {
    recentOrder = [];
    try { scopedStorage.setItem(recentStorageKey, '[]'); } catch (_) {}
    renderRecentApps();
  });
  try {
    tg?.BackButton?.onClick(() => {
      if (!taskEditor?.classList.contains('hidden')) { try{saveCurrentTask()}catch(_){} closeTaskEditor(); return; }
      if (!noteEditor?.classList.contains('hidden')) { try{saveCurrentNote()}catch(_){} noteEditor.classList.add('hidden'); return; }
      closeApp();
    });
  } catch (_) {}

  let pageIdx = window.__launcherPageIndex || 0, startX = 0;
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

  // ==================== NOTES ====================
  let notes = [];
  let notesLoaded = false, notesSaveTimer = null, notesSaveBusy = false, notesSaveAgain = false, notesLegacyImport = false;
  let notesSecretMode=false, notesQuery='';
  function callNotesEndpoint(input, callback) {
    if (!tg?.Serverless?.call) { callback(new Error('Open Shytphone inside Telegram to sync Notes.')); return; }
    try {
      tg.Serverless.call('notes', input, (error, response) => {
        if (response === undefined && error && !(error instanceof Error) && !error.message && !error.error) {
          callback(null, error?.result ?? error);
        } else if (error) callback(error instanceof Error ? error : new Error(error.message || error.error || String(error)));
        else callback(null, response?.result ?? response);
      });
    } catch (error) { callback(error); }
  }
  function loadNotesFromCloud() {
    if (notesLoaded) return;
    const status = document.getElementById('notesStatus');
    if (status) status.textContent = 'Loading your private notes…';
    callNotesEndpoint({ action: 'load' }, (error, result) => {
      if (error) {
        if (status) status.textContent = 'Could not load your notes. Check Telegram connection and reopen Notes.';
        console.warn('Notes load failed', error);
        return;
      }
      notes = Array.isArray(result?.notes) ? result.notes : [];
      if (!notes.length) {
        let legacy = [];
        try { legacy = JSON.parse(scopedStorage.getItem('shytphone-notes-v1') || '[]'); } catch (_) {}
        if (Array.isArray(legacy) && legacy.length && confirm('Import notes saved on this device into this Telegram account? They will become private to this account.')) {
          notes = legacy;
          notesLegacyImport = true;
        }
      }
      notesLoaded = true;
      if (status) status.textContent = '';
      renderNotes();
      if (notesLegacyImport) saveNotes();
    });
  }
  function flushNotesToCloud() {
    if (!notesLoaded) return;
    if (notesSaveTimer) { clearTimeout(notesSaveTimer); notesSaveTimer = null; }
    if (notesSaveBusy) { notesSaveAgain = true; return; }
    notesSaveBusy = true;
    const snapshot = notes.map(n => ({ ...n }));
    callNotesEndpoint({ action: 'save', notes: snapshot }, (error) => {
      notesSaveBusy = false;
      if (error) {
        const status = document.getElementById('notesStatus');
        if (status) status.textContent = 'Notes could not sync. Keep Shytphone open and try again.';
        console.warn('Notes save failed', error);
      } else {
        if (notesLegacyImport) { try { scopedStorage.removeItem('shytphone-notes-v1'); } catch (_) {} notesLegacyImport = false; }
        const status = document.getElementById('notesStatus');
        if (status) status.textContent = '';
      }
      if (notesSaveAgain) { notesSaveAgain = false; flushNotesToCloud(); }
    });
  }
  function saveNotes() {
    if (!notesLoaded) return;
    if (notesSaveTimer) clearTimeout(notesSaveTimer);
    notesSaveTimer = setTimeout(flushNotesToCloud, 450);
  }
  const notesViewModeKey='shytphone-notes-view-mode-v1';
  let notesViewMode=scopedStorage.getItem(notesViewModeKey)||'grid';
  function renderNotes() {
    const grid = document.getElementById('notesGrid');
    const empty = document.getElementById('notesEmpty');
    if (!grid) return;
    const query=notesQuery.trim().toLowerCase();
    const sorted = [...notes].filter(n=>!n.archived&&!!n.secret===notesSecretMode).filter(n=>!query||((n.title||'')+' '+(n.content||'').replace(/<[^>]+>/g,' ')).toLowerCase().includes(query)).sort((a,b) => (b.pinned?1:0)-(a.pinned?1:0) || (b.updated||0)-(a.updated||0));
    empty.style.display = sorted.length ? 'none' : '';
    grid.classList.toggle('list-view',notesViewMode==='list');
    const title=document.getElementById('notesTitleText');if(title)title.textContent=notesSecretMode?'Secret Notes':'Notes';
    grid.innerHTML = sorted.map(n => `<div class="note-card ${n.pinned ? 'pinned' : ''}" data-id="${n.id}"><div class="note-card-title">${escapeHtml(n.title || 'Untitled')}</div><div class="note-card-body">${escapeHtml((n.content || '').replace(/<[^>]+>/g, ' ').slice(0, 120))}</div></div>`).join('');
    grid.querySelectorAll('.note-card').forEach(card => card.addEventListener('click', () => openNoteEditor(card.dataset.id)));
  }
  let currentNoteId = null;
  const editorTitle = document.getElementById('editorTitle');
  const editorContent = document.getElementById('editorContent');
  const formatToolbar = document.getElementById('formatToolbar');
  const formatFab = document.getElementById('formatFab');
  const textColorRow = document.getElementById('textColorRow');
  const noteImageInput = document.getElementById('noteImageInput');
  const noteImgPreview = document.getElementById('noteImgPreview');
  const noteImgPreviewImg = document.getElementById('noteImgPreviewImg');
  const TEXT_COLORS = ['#f2f0fa','#ff8a8a','#f5d89c','#a8e6cf','#7eb8f7','#c7b8f3','#f8a4c8','#8fd4a8'];

  function openNoteEditor(id) {
    if (!notesLoaded) { loadNotesFromCloud(); return; }
    let n = notes.find(x => x.id === id);
    if (!n) { n = { id: uid(), title: '', content: '', pinned: false, archived: false, secret:notesSecretMode, created: Date.now(), updated: Date.now() }; notes.unshift(n); saveNotes(); }
    currentNoteId = n.id;
    if (editorTitle) editorTitle.innerHTML = n.title || '';
    if (editorContent) editorContent.innerHTML = n.content || '';
    document.getElementById('editorPin')?.classList.toggle('active-pin', !!n.pinned);
    noteEditor.classList.remove('hidden');
    bindNoteImages(editorContent);
    linkifyNote(editorContent);
    try { tg?.BackButton?.show(); } catch (_) {}
  }
  function saveCurrentNote() {
    if (!currentNoteId || !notesLoaded) return;
    const n = notes.find(x => x.id === currentNoteId);
    if (!n) return;
    n.title = (editorTitle?.innerText || '').trim();
    const savedContent = editorContent?.cloneNode(true);
    savedContent?.querySelectorAll('.note-img-wrap').forEach(wrap => { wrap.removeAttribute('data-bound'); wrap.classList.remove('selected'); });
    n.content = savedContent?.innerHTML || '';
    n.updated = Date.now();
    const plain = (editorContent?.innerText || '').trim();
    if (!n.title && !plain) notes = notes.filter(x => x.id !== currentNoteId);
    saveNotes(); renderNotes();
  }
  document.getElementById('notesFab')?.addEventListener('click', () => openNoteEditor(null));
  const notesSearchBtn=document.getElementById('notesSearchBtn');
  const notesSearchInput=document.getElementById('notesSearchInput');
  notesSearchBtn?.addEventListener('click',()=>{
    if(!notesSearchInput)return;
    notesSearchInput.classList.toggle('hidden');
    if(!notesSearchInput.classList.contains('hidden'))notesSearchInput.focus();
    else{notesSearchInput.value='';notesQuery='';renderNotes()}
  });
  notesSearchInput?.addEventListener('input',()=>{notesQuery=notesSearchInput.value;renderNotes()});
  document.getElementById('notesViewToggle')?.addEventListener('click',()=>{
    notesViewMode=notesViewMode==='grid'?'list':'grid';
    scopedStorage.setItem(notesViewModeKey,notesViewMode);renderNotes();
  });
  const notesTitleLongPress=document.getElementById('notesTitleLongPress');
  let secretTitleTimer=null,secretTitleTriggered=false;
  function toggleSecretNotes(){
    const accountId=tg?.initDataUnsafe?.user?.id||'local';
    const key='shytphone-secret-notes-passcode-v2-'+accountId;
    let saved=scopedStorage.getItem(key);
    if(!saved){
      const first=prompt('Create a 4-digit passcode for Secret Notes');
      if(!first)return;
      if(!/^\d{4}$/.test(first)){alert('Use exactly 4 digits.');return}
      const again=prompt('Confirm your 4-digit passcode');
      if(first!==again){alert('Passcodes did not match.');return}
      saved=first;scopedStorage.setItem(key,saved);
    }
    const entered=prompt('Enter Secret Notes passcode');
    if(entered!==saved){if(entered!==null)alert('Incorrect passcode.');return}
    notesSecretMode=!notesSecretMode;
    notesQuery='';if(notesSearchInput)notesSearchInput.value='';
    renderNotes();
  }
  function closeSecretNotes(){
    if(!notesSecretMode)return;
    if(currentNoteId&&!noteEditor?.classList.contains('hidden')){saveCurrentNote();noteEditor?.classList.add('hidden');currentNoteId=null}
    notesSecretMode=false;
    notesQuery='';
    if(notesSearchInput)notesSearchInput.value='';
    renderNotes();
  }
  document.addEventListener('visibilitychange',()=>{
    if(document.visibilityState==='hidden'){
      if(currentNoteId)saveCurrentNote();
      closeSecretNotes();
      flushNotesToCloud();
    }
  });
  window.addEventListener('pagehide',()=>{
    if(currentNoteId)saveCurrentNote();
    closeSecretNotes();
    flushNotesToCloud();
  });
  notesTitleLongPress?.addEventListener('pointerdown',e=>{
    secretTitleTriggered=false;
    secretTitleTimer=setTimeout(()=>{secretTitleTriggered=true;toggleSecretNotes()},650);
  });
  ['pointerup','pointercancel','pointerleave'].forEach(type=>notesTitleLongPress?.addEventListener(type,()=>clearTimeout(secretTitleTimer)));
  notesTitleLongPress?.addEventListener('click',e=>{if(secretTitleTriggered){e.preventDefault();e.stopPropagation();secretTitleTriggered=false}else if(notesSecretMode){notesSecretMode=false;renderNotes()}});

  document.getElementById('editorBack')?.addEventListener('click', () => { saveCurrentNote(); noteEditor.classList.add('hidden'); currentNoteId = null; });
  document.getElementById('editorDelete')?.addEventListener('click', () => {
    if (!currentNoteId) return;
    if (confirm('Delete note?')) { notes = notes.filter(x => x.id !== currentNoteId); saveNotes(); renderNotes(); noteEditor.classList.add('hidden'); currentNoteId = null; }
  });
  document.getElementById('editorPin')?.addEventListener('click', () => {
    const n = notes.find(x => x.id === currentNoteId);
    if (!n) return;
    n.pinned = !n.pinned; saveNotes();
    document.getElementById('editorPin').classList.toggle('active-pin', n.pinned);
  });
  document.getElementById('editorArchive')?.addEventListener('click', () => {
    const n = notes.find(x => x.id === currentNoteId);
    if (!n) return;
    n.archived = !n.archived; saveNotes(); renderNotes(); noteEditor.classList.add('hidden');
  });

  if (textColorRow) textColorRow.innerHTML = TEXT_COLORS.map(c => `<button type="button" class="text-swatch" data-color="${c}" style="background:${c}"></button>`).join('');
  formatFab?.addEventListener('click', () => formatToolbar?.classList.toggle('open'));
  formatToolbar?.addEventListener('mousedown', e => e.preventDefault());
  formatToolbar?.querySelectorAll('[data-cmd]').forEach(btn => {
    btn.addEventListener('click', () => { document.execCommand(btn.dataset.cmd, false, btn.dataset.val || null); editorContent?.focus(); });
  });
  textColorRow?.querySelectorAll('.text-swatch').forEach(sw => {
    sw.addEventListener('click', () => { document.execCommand('foreColor', false, sw.dataset.color); editorContent?.focus(); });
  });
  document.getElementById('fmtLink')?.addEventListener('click', () => {
    const url = prompt('Link URL', 'https://');
    if (!url) return;
    document.execCommand('createLink', false, url);
    linkifyNote(editorContent);
  });
  document.getElementById('fmtImage')?.addEventListener('click', () => noteImageInput?.click());
  function compressNoteImage(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Could not read this image.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('This image format could not be opened.'));
        img.onload = () => {
          const scale = Math.min(1, 1200 / Math.max(img.naturalWidth, img.naturalHeight));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
          canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
          const ctx = canvas.getContext('2d');
          if (!ctx) { reject(new Error('Image editor is unavailable.')); return; }
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const webp = canvas.toDataURL('image/webp', 0.72);
          resolve(webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/jpeg', 0.7));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }
  noteImageInput?.addEventListener('change', async () => {
    const file = noteImageInput.files?.[0]; if (!file) return;
    try {
      const src = await compressNoteImage(file);
      insertNoteImage(src);
      saveCurrentNote();
    } catch (error) { alert(error.message || 'Could not attach image.'); }
    finally { noteImageInput.value = ''; }
  });

  function insertNoteImage(src) {
    editorContent?.focus();
    const html = `<span class="note-img-wrap" contenteditable="false" style="width:46%"><img src="${src}" alt=""><span class="note-img-resize"></span></span>&nbsp;`;
    document.execCommand('insertHTML', false, html);
    bindNoteImages(editorContent);
  }
  editorTitle?.addEventListener('input', saveCurrentNote);
  editorContent?.addEventListener('input', saveCurrentNote);

  function bindNoteImages(root) {
    if (!root) return;
    root.querySelectorAll('.note-img-wrap').forEach(wrap => {
      if (wrap.dataset.bound) return;
      wrap.dataset.bound = '1';
      wrap.addEventListener('click', e => {
        e.preventDefault(); e.stopPropagation();
        root.querySelectorAll('.note-img-wrap').forEach(w => w.classList.remove('selected'));
        wrap.classList.add('selected');
        if (e.detail === 2) {
          if (wrap.classList.contains('float-right')) { wrap.classList.remove('float-right'); wrap.classList.add('block'); wrap.style.width = '100%'; }
          else if (wrap.classList.contains('block')) { wrap.classList.remove('block'); wrap.style.width = '46%'; }
          else wrap.classList.add('float-right');
          return;
        }
        if (e.target.classList.contains('note-img-resize')) return;
        clearTimeout(wrap._tapTimer);
        wrap._tapTimer = setTimeout(() => {
          const img = wrap.querySelector('img');
          if (img && noteImgPreview && noteImgPreviewImg) {
            noteImgPreviewImg.src = img.src;
            noteImgPreview.classList.remove('hidden');
          }
        }, 280);
      });
      wrap.querySelector('.note-img-resize')?.addEventListener('pointerdown', e => {
        e.preventDefault(); e.stopPropagation(); clearTimeout(wrap._tapTimer);
        const startX = e.clientX, startW = wrap.getBoundingClientRect().width, parentW = root.getBoundingClientRect().width || 1;
        const move = ev => {
          let pct = ((startW + (ev.clientX - startX)) / parentW) * 100;
          pct = Math.max(25, Math.min(100, pct));
          wrap.style.width = pct + '%';
          if (pct > 90) { wrap.classList.add('block'); wrap.classList.remove('float-right'); } else wrap.classList.remove('block');
        };
        const up = () => { document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); };
        document.addEventListener('pointermove', move);
        document.addEventListener('pointerup', up);
      });
    });
  }
  function linkifyNote(root) {
    if (!root) return;
    root.querySelectorAll('a').forEach(a => {
      a.classList.add('note-link');
      a.setAttribute('target', '_blank');
      a.setAttribute('rel', 'noopener');
      if (!a.dataset.linkBound) {
        a.dataset.linkBound = '1';
        a.addEventListener('click', e => {
          e.preventDefault(); e.stopPropagation();
          const href = a.getAttribute('href'); if (!href) return;
          try { if (tg?.openLink) tg.openLink(href); else window.open(href, '_blank'); } catch { window.open(href, '_blank'); }
        });
      }
    });
  }
  editorContent?.addEventListener('blur', () => linkifyNote(editorContent));
  editorContent?.addEventListener('paste', () => setTimeout(() => linkifyNote(editorContent), 50));
  editorContent?.addEventListener('click', e => {
    const a = e.target.closest('a');
    if (a) {
      e.preventDefault();
      const href = a.getAttribute('href');
      if (href) { try { if (tg?.openLink) tg.openLink(href); else window.open(href, '_blank'); } catch { window.open(href, '_blank'); } }
    }
  });
  document.getElementById('noteImgPreviewClose')?.addEventListener('click', () => noteImgPreview?.classList.add('hidden'));
  noteImgPreview?.addEventListener('click', e => { if (e.target === noteImgPreview) noteImgPreview.classList.add('hidden'); });

  // ==================== TO-DO (core kept) ====================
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
      const raw = scopedStorage.getItem(LISTS_KEY);
      if (!raw) { scopedStorage.setItem(LISTS_KEY, JSON.stringify(DEFAULT_LISTS)); return [...DEFAULT_LISTS]; }
      const p = JSON.parse(raw);
      return Array.isArray(p) && p.length ? p : [...DEFAULT_LISTS];
    } catch { return [...DEFAULT_LISTS]; }
  })();
  const MS_48H = 48 * 60 * 60 * 1000;
  let todos = (() => {
    try {
      const raw = scopedStorage.getItem(TODO_KEY);
      if (!raw) return [];
      let p = JSON.parse(raw);
      if (!Array.isArray(p)) return [];
      const cutoff = Date.now() - MS_48H;
      const kept = p.filter(t => (t.created || 0) >= cutoff || (t.updated || 0) >= cutoff);
      if (kept.length !== p.length) scopedStorage.setItem(TODO_KEY, JSON.stringify(kept));
      return kept;
    } catch { return []; }
  })();
  let todoTab = 'today', activeListFilter = 'all', currentTaskId = null;
  let expandedTodos = new Set();
  function canEdit48h(t) { return Date.now() - (t.updated || t.created || 0) <= MS_48H; }
  function saveTodos() { scopedStorage.setItem(TODO_KEY, JSON.stringify(todos)); try { renderHomeWidget(); } catch(_){} }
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
      if (a.due) return -1; if (b.due) return 1;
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
    const subHtml = subs.length ? `<div class="todo-subs">${subs.map((s, i) => `<div class="todo-sub-row ${s.done ? 'done' : ''}" data-sub="${i}"><button class="todo-sub-check ${s.done ? 'checked' : ''}" aria-label="Toggle subtask"></button><span class="todo-sub-text">${escapeHtml(s.text)}</span></div>`).join('')}</div>` : '';
    const expandHint = subs.length ? `<span class="todo-expand-hint">${expanded ? '▾' : '▸'} ${subs.filter(s=>s.done).length}/${subs.length}</span>` : '';
    return `<div class="todo-item ${t.completed ? 'done' : ''} ${expanded ? 'expanded' : ''}" data-id="${t.id}"><div class="todo-item-main"><button class="todo-check ${t.completed ? 'checked' : ''}" aria-label="Toggle"></button><div class="todo-item-body"><div class="todo-item-title">${escapeHtml(t.title || 'Untitled')} ${expandHint}</div><div class="todo-item-meta">${list ? `<span style="color:${list.color}">${escapeHtml(list.name)}</span>` : ''}${dueLabel ? `<span class="due ${dueClass}">${dueLabel}</span>` : ''}${prio}</div></div><button class="todo-star-btn ${t.starred ? 'starred' : ''}" aria-label="Star">${starSvg}</button></div>${subHtml}</div>`;
  }
  function renderTodos() {
    try { renderHomeWidget(); } catch(_) {}
    const list = getFilteredTodos();
    if (todoEmpty) todoEmpty.style.display = list.length ? 'none' : '';
    updateProgress();
    if (todoTabs) todoTabs.querySelectorAll('.todo-tab').forEach(t => t.classList.toggle('active', t.dataset.tab === todoTab));
    if (todoViewTitle) todoViewTitle.textContent = ({ today: 'Today', upcoming: 'Upcoming', completed: 'Completed' })[todoTab] || 'Today';
    if (!todoListEl) return;
    todoListEl.innerHTML = list.map(taskItemHtml).join('');
    todoListEl.querySelectorAll('.todo-check').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        const id = btn.closest('.todo-item').dataset.id;
        const t = todos.find(x => x.id === id);
        if (!t || !canEdit48h(t)) return;
        const completed = !t.completed;
        const subtasks = (t.subtasks || []).map(s => ({ ...s, done: completed }));
        updateTask(id, { completed, subtasks }); renderTodos();
      });
    });
    todoListEl.querySelectorAll('.todo-star-btn').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        const id = btn.closest('.todo-item').dataset.id;
        const t = todos.find(x => x.id === id); if (!t) return;
        updateTask(id, { starred: !t.starred }); renderTodos();
      });
    });
    todoListEl.querySelectorAll('.todo-item').forEach(el => {
      const id = el.dataset.id; const t = todos.find(x => x.id === id);
      el.querySelector('.todo-item-body')?.addEventListener('click', e => {
        e.stopPropagation();
        if (t && t.subtasks && t.subtasks.length) {
          if (expandedTodos.has(id)) expandedTodos.delete(id); else expandedTodos.add(id);
          renderTodos();
        } else openTaskEditor(id);
      });
    });
    todoListEl.querySelectorAll('.todo-sub-check').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        const row = btn.closest('.todo-sub-row'); const item = btn.closest('.todo-item');
        const id = item.dataset.id; const idx = Number(row.dataset.sub);
        const t = todos.find(x => x.id === id); if (!t || !canEdit48h(t)) return;
        const subtasks = [...(t.subtasks || [])]; if (!subtasks[idx]) return;
        subtasks[idx] = { ...subtasks[idx], done: !subtasks[idx].done };
        const allDone = subtasks.length > 0 && subtasks.every(s => s.done);
        const anyUndone = subtasks.some(s => !s.done);
        let completed = t.completed;
        if (allDone) completed = true; else if (anyUndone && t.completed) completed = false;
        updateTask(id, { subtasks, completed }); expandedTodos.add(id); renderTodos();
      });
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
    document.getElementById('taskList').innerHTML = todoLists.map(l => `<option value="${l.id}" ${l.id === t.listId ? 'selected' : ''}>${escapeHtml(l.name)}</option>`).join('');
    const subtaskList = document.getElementById('subtaskList');
    subtaskList.innerHTML = (t.subtasks || []).map(s => `<div class="subtask-row ${s.done ? 'done' : ''}"><input type="checkbox" ${s.done ? 'checked' : ''}><input type="text" value="${escapeHtml(s.text)}" placeholder="Subtask"></div>`).join('');
    taskEditor.classList.remove('hidden');
  }
  function closeTaskEditor() { taskEditor.classList.add('hidden'); currentTaskId = null; renderTodos(); }
  function saveCurrentTask() {
    if (!currentTaskId) return;
    const title = document.getElementById('taskTitle').value.trim();
    const notesVal = document.getElementById('taskNotes').value.trim();
    if (!title && !notesVal) { deleteTask(currentTaskId); return; }
    const subtasks = [...document.getElementById('subtaskList').querySelectorAll('.subtask-row')].map(row => ({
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
  document.getElementById('todoFab')?.addEventListener('click', () => { const t = createTask({ due: todoTab === 'upcoming' ? '' : todayStr() }); openTaskEditor(t.id); });
  document.getElementById('taskBack')?.addEventListener('click', () => { saveCurrentTask(); closeTaskEditor(); });
  document.getElementById('taskCheck')?.addEventListener('click', () => document.getElementById('taskCheck').classList.toggle('checked'));
  document.getElementById('taskStar')?.addEventListener('click', () => document.getElementById('taskStar').classList.toggle('active-pin'));
  document.getElementById('taskDelete')?.addEventListener('click', () => {
    if (!currentTaskId) return;
    if (confirm('Delete this task?')) { deleteTask(currentTaskId); closeTaskEditor(); }
  });
  document.getElementById('subtaskAdd')?.addEventListener('click', () => {
    const row = document.createElement('div'); row.className = 'subtask-row';
    row.innerHTML = '<input type="checkbox"><input type="text" placeholder="Subtask">';
    document.getElementById('subtaskList').appendChild(row);
    row.querySelector('input[type=text]').focus();
  });
  todoTabs?.addEventListener('click', e => {
    const tab = e.target.closest('.todo-tab'); if (!tab) return;
    todoTab = tab.dataset.tab; renderTodos();
  });

  // Home widget
  function getTodayTasks() {
    return todos.filter(t => canEdit48h(t) && !t.completed && (!t.due || isToday(t.due) || isPast(t.due))).slice(0, 8);
  }
  function renderHomeWidget() {
    const htwList = document.getElementById('htwList');
    const htwEmpty = document.getElementById('htwEmpty');
    if (!htwList) return;
    const list = getTodayTasks();
    if (htwEmpty) htwEmpty.style.display = list.length ? 'none' : '';
    htwList.innerHTML = list.map(t => {
      const subs = (t.subtasks || []).filter(s => s.text).slice(0, 3);
      const subLine = subs.length ? `<div class="htw-item-subs">${subs.map(s => (s.done ? '✓ ' : '— ') + escapeHtml(s.text)).join('<br>')}</div>` : '';
      return `<div class="htw-item ${t.completed ? 'done' : ''}" data-id="${t.id}"><button class="htw-check ${t.completed ? 'checked' : ''}" aria-label="Toggle"></button><div><div class="htw-item-title">${escapeHtml(t.title || 'Untitled')}</div>${subLine}</div></div>`;
    }).join('');
    htwList.querySelectorAll('.htw-check').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        const id = btn.closest('.htw-item').dataset.id;
        const t = todos.find(x => x.id === id); if (!t || !canEdit48h(t)) return;
        const completed = !t.completed;
        updateTask(id, { completed, subtasks: (t.subtasks || []).map(s => ({ ...s, done: completed })) });
        renderHomeWidget(); if (!todoView.classList.contains('hidden')) renderTodos();
      });
    });
    htwList.querySelectorAll('.htw-item').forEach(el => {
      el.addEventListener('click', e => {
        if (e.target.closest('.htw-check')) return;
        openApp('todo'); openTaskEditor(el.dataset.id);
      });
    });
  }
  document.getElementById('htwAdd')?.addEventListener('click', e => {
    e.stopPropagation(); openApp('todo'); const t = createTask({ due: todayStr() }); openTaskEditor(t.id);
  });
  document.getElementById('htwRefresh')?.addEventListener('click', e => { e.stopPropagation(); renderHomeWidget(); });

  // Calculator
  (function initCalc() {
    const display = document.getElementById('calcDisplay');
    const keys = document.getElementById('calcKeys');
    if (!display || !keys || keys.dataset.initialized === 'true') return;
    keys.dataset.initialized = 'true';
    let current = '0', previous = null, operator = null, waitingForOperand = false, hasError = false;
    const clean = n => {
      if (!Number.isFinite(n)) return 'Error';
      if (Object.is(n, -0)) n = 0;
      return String(Number(n.toPrecision(12)));
    };
    function show() {
      display.textContent = hasError ? 'Error' : (current.length > 13 ? Number(current).toExponential(6) : current);
      display.setAttribute('aria-live','polite');
    }
    function clearAll() {
      current='0'; previous=null; operator=null; waitingForOperand=false; hasError=false; show();
    }
    function enterDigit(k) {
      if (hasError) clearAll();
      if (waitingForOperand) { current=k==='.'?'0.':'0'; waitingForOperand=false; }
      if (k==='.') { if (!current.includes('.')) current+='.'; }
      else current=current==='0'?k:current+k;
      show();
    }
    function calculate(a,b,op) {
      if (op==='+') return a+b;
      if (op==='-') return a-b;
      if (op==='*') return a*b;
      if (op==='/') return b===0?NaN:a/b;
      return b;
    }
    function equals() {
      if (previous===null || !operator || hasError) return;
      const result=calculate(Number(previous),Number(current),operator);
      const formatted=clean(result);
      if(formatted==='Error'){hasError=true;current='0';}
      else current=formatted;
      previous=null;operator=null;waitingForOperand=true;show();
    }
    keys.addEventListener('click',e=>{
      const btn=e.target.closest('button[data-k]');
      if(!btn)return;
      const k=btn.dataset.k;
      if(k==='C'){clearAll();return;}
      if('0123456789.'.includes(k) && k.length===1){enterDigit(k);return;}
      if(hasError)return;
      if(k==='±'){if(Number(current)!==0)current=clean(-Number(current));show();return;}
      if(k==='%'){current=clean(Number(current)/100);show();return;}
      if('+-*/'.includes(k)){
        if(previous!==null && operator && !waitingForOperand) equals();
        if(hasError)return;
        previous=current;operator=k;waitingForOperand=true;return;
      }
      if(k==='=')equals();
    });
    show();
  })();

  // Clock app
  let clockTimer = null;
  function startClockApp() {
    const digital = document.getElementById('clockDigital');
    const dateLabel = document.getElementById('clockDateLabel');
    const handH = document.getElementById('handHour');
    const handM = document.getElementById('handMinute');
    const handS = document.getElementById('handSecond');
    function tick() {
      const d = new Date();
      const hh = String(d.getHours()).padStart(2,'0'), mm = String(d.getMinutes()).padStart(2,'0'), ss = String(d.getSeconds()).padStart(2,'0');
      if (digital) digital.textContent = `${hh}:${mm}:${ss}`;
      if (dateLabel) dateLabel.textContent = d.toLocaleDateString([], { weekday:'long', month:'long', day:'numeric' });
      const h = d.getHours() % 12, m = d.getMinutes(), s = d.getSeconds();
      if (handH) handH.style.transform = `rotate(${(h + m/60) * 30}deg)`;
      if (handM) handM.style.transform = `rotate(${(m + s/60) * 6}deg)`;
      if (handS) handS.style.transform = `rotate(${s * 6}deg)`;
    }
    tick();
    if (clockTimer) clearInterval(clockTimer);
    clockTimer = setInterval(tick, 1000);
  }
  document.querySelectorAll('.clock-mode').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.clock-mode').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      const mode = btn.dataset.mode;
      document.getElementById('clockAnalog')?.classList.toggle('hidden-face', mode === 'digital');
      document.getElementById('clockDigital')?.classList.toggle('hidden-face', mode === 'analog');
    });
  });

  try { renderHomeWidget(); } catch(_) {}
  try { renderNotes(); } catch(_) {}
})();
