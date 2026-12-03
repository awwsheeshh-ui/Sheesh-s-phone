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
  const journalView = document.getElementById('journalView');
  const journalEditor = document.getElementById('journalEditor');
  const todoView = document.getElementById('todoView');
  const widgetsView = document.getElementById('widgetsView');
  const calculatorView = document.getElementById('calculatorView');
  const clockView = document.getElementById('clockView');
  const shytLyfView = document.getElementById('shytLyfView');
  const browserView = document.getElementById('browserView');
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
  let galleryItems = [], galleryLoaded = false, galleryBusy = false, gallerySelection = new Set(), galleryLongPressTimer = null, galleryLongPressed = false;
  function galleryStatus(message, kind='info') {
    const el=document.getElementById('galleryStatus');
    if(el){el.textContent=message;el.dataset.kind=kind;el.classList.toggle('hidden',!message)}
  }
  function updateGallerySelectionBar(){
    const bar=document.getElementById('gallerySelectionBar');
    const count=document.getElementById('gallerySelectionCount');
    const n=gallerySelection.size;
    bar?.classList.toggle('hidden',n===0);
    if(count)count.textContent=n+' selected';
    document.querySelectorAll('.gallery-item').forEach(card=>{
      const selected=gallerySelection.has(String(card.dataset.galleryId));
      card.classList.toggle('selected',selected);
      const mark=card.querySelector('.gallery-select-mark');if(mark)mark.textContent=selected?'✓':'';
    });
  }
  function toggleGallerySelection(id,forceOn=false){
    const key=String(id);
    if(forceOn)gallerySelection.add(key);
    else if(gallerySelection.has(key))gallerySelection.delete(key);
    else gallerySelection.add(key);
    updateGallerySelectionBar();
  }
  function renderGallery() {
    const grid=document.getElementById('galleryGrid');
    const empty=document.getElementById('galleryEmpty');
    if(!grid)return;
    grid.replaceChildren();
    if(!galleryItems.length){empty?.classList.remove('hidden');updateGallerySelectionBar();return}
    empty?.classList.add('hidden');
    galleryItems.forEach(item=>{
      if(!item?.dataUrl)return;
      const card=document.createElement('button');card.type='button';card.className='gallery-item';card.dataset.galleryId=String(item.id);
      const img=document.createElement('img');img.loading='lazy';img.alt=item.caption||'Stored image';img.src=item.dataUrl;
      const mark=document.createElement('span');mark.className='gallery-select-mark';mark.textContent=gallerySelection.has(String(item.id))?'✓':'';
      card.append(img,mark);
      if(item.caption){const cap=document.createElement('span');cap.textContent=item.caption;card.appendChild(cap)}
      card.addEventListener('pointerdown',()=>{
        if(gallerySelection.size)return;
        galleryLongPressed=false;clearTimeout(galleryLongPressTimer);
        galleryLongPressTimer=setTimeout(()=>{galleryLongPressed=true;toggleGallerySelection(item.id,true)},520);
      });
      ['pointerup','pointercancel','pointerleave'].forEach(type=>card.addEventListener(type,()=>clearTimeout(galleryLongPressTimer)));
      card.addEventListener('contextmenu',e=>e.preventDefault());
      card.addEventListener('click',e=>{
        if(galleryLongPressed){galleryLongPressed=false;e.preventDefault();return}
        if(gallerySelection.size){toggleGallerySelection(item.id);return}
        const viewer=document.getElementById('galleryViewer');
        document.getElementById('galleryViewerImage').src=item.dataUrl;
        document.getElementById('galleryViewerCaption').textContent=item.caption||'';
        viewer?.classList.remove('hidden');
      });
      grid.appendChild(card);
    });
    updateGallerySelectionBar();
  }
  function deleteSelectedGallery(){
    const ids=[...gallerySelection].map(Number);if(!ids.length||galleryBusy)return;
    const button=document.getElementById('gallerySelectionDelete');if(button)button.disabled=true;
    galleryStatus('Deleting selected photos from your Gallery and storage channel…');
    const finish=()=>{if(button)button.disabled=false};
    try{
      tg.Serverless.call('gallery_delete',{ids},(error,response)=>{
        finish();
        let result=response===undefined?error:(response?.result??response);
        if(response===undefined&&(error instanceof Error||error?.message||error?.error)){galleryStatus(error.message||error.error||'Could not delete photos.','error');return}
        if(error&&response!==undefined){galleryStatus(error.message||String(error),'error');return}
        if(typeof result==='string'){try{result=JSON.parse(result)}catch(_){}}
        if(result?.error||result?.ok===false||result?.message){galleryStatus(String(result.error||result.message||'Could not delete photos.'),'error');return}
        const deleted=(Array.isArray(result?.deleted)?result.deleted:[]).map(String);
        galleryItems=galleryItems.filter(item=>!deleted.includes(String(item.id)));
        gallerySelection.clear();renderGallery();
        const failed=Array.isArray(result?.failed)?result.failed:[];
        galleryStatus(deleted.length+' photo(s) deleted from Gallery'+(failed.length?' · '+failed.length+' could not be deleted':''),failed.length?'warning':'info');
      });
    }catch(error){finish();galleryStatus(error?.message||'Could not delete photos.','error')}
  }
  document.getElementById('gallerySelectionCancel')?.addEventListener('click',()=>{gallerySelection.clear();renderGallery()});
  document.getElementById('gallerySelectionDelete')?.addEventListener('click',deleteSelectedGallery);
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
        if(Number(result.failedCount)>0){const first=result.failedItems?.[0]?.error;notes.push(result.failedCount+' image(s) could not be loaded'+(first?' ('+first+')':''));}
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
  document.getElementById('galleryViewer')?.addEventListener('contextmenu',e=>e.preventDefault());
  document.getElementById('galleryViewerClose')?.addEventListener('click',()=>document.getElementById('galleryViewer')?.classList.add('hidden'));
  document.getElementById('galleryViewer')?.addEventListener('click',e=>{if(e.target.id==='galleryViewer')e.currentTarget.classList.add('hidden')});

  function openApp(name) {
    if(name!=='notes')closeSecretNotes();
    trackRecentApp(name);
    [galleryView, aboutView, notesView, journalView, todoView, widgetsView, calculatorView, clockView, shytLyfView, browserView].forEach(v => v && v.classList.add('hidden'));
    if (name === 'gallery') { galleryView?.classList.remove('hidden'); loadGallery(); }
    if (name === 'about') aboutView?.classList.remove('hidden');
    if (name === 'notes') { notesView?.classList.remove('hidden'); if(!notesLoaded)loadNotesFromCloud(); else try { renderNotes(); } catch(_){} }
    if (name === 'journal') { journalView?.classList.remove('hidden'); if(!journalLoaded)loadJournal(); else renderJournal(); }
    if (name === 'widgets') widgetsView?.classList.remove('hidden');
    if (name === 'calculator') calculatorView?.classList.remove('hidden');
    if (name === 'clock') { clockView?.classList.remove('hidden'); try{startClockApp()}catch(_){} }
    if (name === 'todo') { todoView?.classList.remove('hidden'); todoTab = 'today'; try { renderTodos(); } catch(_){} }
    if (name === 'shytlyf') { shytLyfView?.classList.remove('hidden'); if(!lyfLoaded)loadShytLyfFromCloud(); else renderShytLyf(); }
    if (name === 'browser') { browserView?.classList.remove('hidden'); openBrowser(); }
    try { tg?.BackButton?.show(); } catch (_) {}
  }
  function closeApp() {
    closeSecretNotes();
    if (journalEditor && !journalEditor.classList.contains('hidden')) { try { saveJournalEntry(); } catch (_) {} }
    if (currentNoteId && !noteEditor?.classList.contains('hidden')) { saveCurrentNote(); noteEditor?.classList.add('hidden'); currentNoteId = null; }
    [galleryView, aboutView, notesView, journalView, todoView, widgetsView, calculatorView, clockView, shytLyfView, browserView, noteEditor, taskEditor, recentApps, listSheet].forEach(v => v && v.classList.add('hidden'));
    try { tg?.BackButton?.hide(); } catch (_) {}
  }
  document.querySelectorAll('[data-open]').forEach(btn => btn.addEventListener('click', () => openApp(btn.dataset.open)));
  document.querySelectorAll('[data-close]').forEach(btn => btn.addEventListener('click', closeApp));
  document.getElementById('navHome')?.addEventListener('click', closeApp);
  document.getElementById('navBack')?.addEventListener('click', () => {
    if (!taskEditor?.classList.contains('hidden')) { try{saveCurrentTask()}catch(_){} closeTaskEditor(); return; }
    if (!noteEditor?.classList.contains('hidden')) { try{saveCurrentNote()}catch(_){} noteEditor.classList.add('hidden'); return; }
    if (journalEditor && !journalEditor.classList.contains('hidden')) { saveJournalEntry(); journalEditor.classList.add('hidden'); return; }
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
      flushLyfToCloud();
    }
  });
  window.addEventListener('pagehide',()=>{
    if(currentNoteId)saveCurrentNote();
    closeSecretNotes();
    flushNotesToCloud();
    flushLyfToCloud();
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
      return p;
    } catch { return []; }
  })();
  let todoTab = 'today', activeListFilter = 'all', currentTaskId = null;
  let expandedTodos = new Set();
  function canEdit48h(t) { return true; }
  function saveTodos() { scopedStorage.setItem(TODO_KEY, JSON.stringify(todos)); try { renderHomeWidget(); } catch(_){} }
  function todayStr() { const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-'); }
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
  function createNextRecurringTask(task){
    const repeat=task.repeat||'none';if(repeat==='none')return;
    const next=new Date((task.due||todayStr())+'T12:00:00');
    if(repeat==='daily')next.setDate(next.getDate()+1);
    else if(repeat==='weekdays'){do{next.setDate(next.getDate()+1)}while(next.getDay()===0||next.getDay()===6)}
    else if(repeat==='weekly')next.setDate(next.getDate()+7);
    else if(repeat==='monthly')next.setMonth(next.getMonth()+1);
    createTask({...task,id:uid(),completed:false,completedAt:0,due:next.toISOString().slice(0,10),created:Date.now(),updated:Date.now(),subtasks:(task.subtasks||[]).map(x=>({...x,done:false})),remindAt:''});
  }
  let todoSearchQuery='',todoPriorityFilter='all',todoSortMode='smart';
  function getFilteredTodos() {
    let list = [...todos];
    if (activeListFilter !== 'all') list = list.filter(t => t.listId === activeListFilter);
    if (todoTab === 'today') list = list.filter(t => !t.completed && (isToday(t.due) || isPast(t.due) || !t.due));
    else if (todoTab === 'upcoming') list = list.filter(t => !t.completed && isUpcoming(t.due));
    else if (todoTab === 'completed') list = list.filter(t => t.completed);
    if(todoSearchQuery){const q=todoSearchQuery.toLowerCase();list=list.filter(t=>[t.title,t.notes,...(t.tags||[]),...(t.subtasks||[]).map(s=>s.text)].join(' ').toLowerCase().includes(q))}
    if(todoPriorityFilter!=='all')list=list.filter(t=>(t.priority||'none')===todoPriorityFilter);
    if(todoSortMode==='alpha')return list.sort((a,b)=>(a.title||'').localeCompare(b.title||''));
    if(todoSortMode==='created')return list.sort((a,b)=>(b.created||0)-(a.created||0));
    if(todoSortMode==='due')return list.sort((a,b)=>(a.due||'9999').localeCompare(b.due||'9999'));
    return list.sort((a, b) => {
      if (a.starred !== b.starred) return a.starred ? -1 : 1;
      const rank={high:0,medium:1,low:2,none:3};if((rank[a.priority]??3)!==(rank[b.priority]??3))return (rank[a.priority]??3)-(rank[b.priority]??3);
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
    const extraMeta=[...(t.repeat&&t.repeat!=='none'?['↻ '+t.repeat]:[]),...(t.remindAt?['Reminder']:[]),...(t.duration?[t.duration+' min']:[]),...(t.tags||[]).map(x=>'#'+x)].map(x=>`<span class="todo-extra-meta">${escapeHtml(x)}</span>`).join('');
    const starSvg = `<svg width="16" height="16" viewBox="0 0 24 24" fill="${t.starred ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.8"><path d="M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1L12 2z"/></svg>`;
    const subs = t.subtasks || [];
    const expanded = expandedTodos.has(t.id);
    const subHtml = subs.length ? `<div class="todo-subs">${subs.map((s, i) => `<div class="todo-sub-row ${s.done ? 'done' : ''}" data-sub="${i}"><button class="todo-sub-check ${s.done ? 'checked' : ''}" aria-label="Toggle subtask"></button><span class="todo-sub-text">${escapeHtml(s.text)}</span></div>`).join('')}</div>` : '';
    const expandHint = subs.length ? `<span class="todo-expand-hint">${expanded ? '▾' : '▸'} ${subs.filter(s=>s.done).length}/${subs.length}</span>` : '';
    return `<div class="todo-item ${t.completed ? 'done' : ''} ${expanded ? 'expanded' : ''}" data-id="${t.id}"><div class="todo-item-main"><button class="todo-check ${t.completed ? 'checked' : ''}" aria-label="Toggle"></button><div class="todo-item-body"><div class="todo-item-title">${escapeHtml(t.title || 'Untitled')} ${expandHint}</div><div class="todo-item-meta">${list ? `<span style="color:${list.color}">${escapeHtml(list.name)}</span>` : ''}${dueLabel ? `<span class="due ${dueClass}">${dueLabel}</span>` : ''}${prio}${extraMeta}</div></div><button class="todo-star-btn ${t.starred ? 'starred' : ''}" aria-label="Star">${starSvg}</button></div>${subHtml}</div>`;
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
        updateTask(id, { completed, subtasks, completedAt: completed?Date.now():0 });
        if(completed)createNextRecurringTask(t);
        renderTodos();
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
        updateTask(id, { subtasks, completed, completedAt:completed?Date.now():0 }); if(allDone)createNextRecurringTask(t); expandedTodos.add(id); renderTodos();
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
    const reminderEl=document.getElementById('taskReminder');if(reminderEl)reminderEl.value=t.remindAt||'';
    const repeatEl=document.getElementById('taskRepeat');if(repeatEl)repeatEl.value=t.repeat||'none';
    const durationEl=document.getElementById('taskDuration');if(durationEl)durationEl.value=t.duration||'';
    const tagsEl=document.getElementById('taskTags');if(tagsEl)tagsEl.value=(t.tags||[]).join(', ');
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
      starred: document.getElementById('taskStar').classList.contains('active-pin'), subtasks,
      remindAt: document.getElementById('taskReminder')?.value||'', remindedAt:0,
      repeat: document.getElementById('taskRepeat')?.value||'none',
      duration: Number(document.getElementById('taskDuration')?.value)||0,
      tags: (document.getElementById('taskTags')?.value||'').split(',').map(x=>x.trim()).filter(Boolean).slice(0,8)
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
  document.getElementById('todoSearch')?.addEventListener('input',e=>{todoSearchQuery=e.target.value.trim();renderTodos()});
  document.getElementById('todoPriorityFilter')?.addEventListener('change',e=>{todoPriorityFilter=e.target.value;renderTodos()});
  document.getElementById('todoSort')?.addEventListener('change',e=>{todoSortMode=e.target.value;renderTodos()});
  todoTabs?.addEventListener('click', e => {
    const tab = e.target.closest('.todo-tab'); if (!tab) return;
    todoTab = tab.dataset.tab; renderTodos();
  });


  // Shytphone in-app browser. Pages that prohibit iframe embedding can still be opened externally.
  const browserHistory=(()=>{try{return JSON.parse(scopedStorage.getItem('shytphone-browser-history-v1')||'[]')}catch(_){return []}})();let browserHistoryIndex=browserHistory.length-1;
  const browserBookmarks=(()=>{try{return JSON.parse(scopedStorage.getItem('shytphone-browser-bookmarks-v1')||'[]')}catch(_){return []}})();
  function normalizeBrowserUrl(raw){
    let value=String(raw||'').trim();if(!value)return '';
    if(!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)){
      value=value.includes('.')&&!value.includes(' ')?'https://'+value:'https://www.google.com/search?q='+encodeURIComponent(value);
    }
    try{const u=new URL(value);if(!['http:','https:'].includes(u.protocol))return '';return u.href}catch(_){return ''}
  }
  function navigateBrowser(raw,push=true){
    const url=normalizeBrowserUrl(raw);if(!url){const input=document.getElementById('browserAddress');if(input)input.setCustomValidity('Enter a valid website or search');input?.reportValidity();return}
    const input=document.getElementById('browserAddress');if(input){input.setCustomValidity('');input.value=url}
    const frame=document.getElementById('browserFrame');if(frame)frame.src=url;
    const label=document.getElementById('browserPageLabel');if(label)label.textContent=new URL(url).hostname;
    if(push){browserHistory.splice(browserHistoryIndex+1);browserHistory.push(url);if(browserHistory.length>60)browserHistory.shift();browserHistoryIndex=browserHistory.length-1;scopedStorage.setItem('shytphone-browser-history-v1',JSON.stringify(browserHistory))}
  }
  function openBrowser(){if(browserHistoryIndex>=0&&browserHistory[browserHistoryIndex])navigateBrowser(browserHistory[browserHistoryIndex],false);else{const frame=document.getElementById('browserFrame');if(frame)frame.src='about:blank';const label=document.getElementById('browserPageLabel');if(label)label.textContent='New tab';renderBrowserBookmarks()}}
  function renderBrowserBookmarks(){const rail=document.getElementById('browserQuicklinks');if(!rail)return;const defaults=[['Google','https://www.google.com'],['Wikipedia','https://www.wikipedia.org'],['YouTube','https://www.youtube.com']];rail.innerHTML=defaults.map(([name,url])=>'<button data-url="'+url+'">'+name+'</button>').join('')+browserBookmarks.map(b=>'<button data-url="'+escapeHtml(b.url)+'">'+escapeHtml(b.title||new URL(b.url).hostname)+'</button>').join('')+'<button id="browserBookmarkCurrent">＋ Bookmark current</button>';rail.querySelector('#browserBookmarkCurrent')?.addEventListener('click',()=>{const url=browserHistory[browserHistoryIndex];if(!url)return;const title=prompt('Bookmark name',new URL(url).hostname);if(!title?.trim())return;if(!browserBookmarks.some(b=>b.url===url)){browserBookmarks.push({url,title:title.trim()});scopedStorage.setItem('shytphone-browser-bookmarks-v1',JSON.stringify(browserBookmarks))}renderBrowserBookmarks()})}
  document.getElementById('browserGo')?.addEventListener('click',()=>navigateBrowser(document.getElementById('browserAddress')?.value));
  document.getElementById('browserAddress')?.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();navigateBrowser(e.currentTarget.value)}});
  document.getElementById('browserQuicklinks')?.addEventListener('click',e=>{const b=e.target.closest('[data-url]');if(b)navigateBrowser(b.dataset.url)});
  document.getElementById('browserReload')?.addEventListener('click',()=>{const f=document.getElementById('browserFrame');if(f&&f.src)f.src=f.src});
  document.getElementById('browserBack')?.addEventListener('click',()=>{if(browserHistoryIndex>0){browserHistoryIndex--;navigateBrowser(browserHistory[browserHistoryIndex],false)}});
  document.getElementById('browserForward')?.addEventListener('click',()=>{if(browserHistoryIndex<browserHistory.length-1){browserHistoryIndex++;navigateBrowser(browserHistory[browserHistoryIndex],false)}});
  document.getElementById('browserHome')?.addEventListener('click',()=>{browserHistoryIndex=-1;const frame=document.getElementById('browserFrame');if(frame)frame.src='about:blank';const input=document.getElementById('browserAddress');if(input)input.value='';const label=document.getElementById('browserPageLabel');if(label)label.textContent='New tab';renderBrowserBookmarks()});
  document.getElementById('browserOpenExternal')?.addEventListener('click',()=>{const url=browserHistory[browserHistoryIndex];if(!url)return;try{if(tg?.openLink)tg.openLink(url);else window.open(url,'_blank','noopener')}catch(_){window.open(url,'_blank','noopener')}});

  // Shyt Lyf: private, account-scoped life journey data.
  const LYF_KEY='shytphone-shyt-lyf-v1';
  let lyfData=(()=>{try{const x=JSON.parse(scopedStorage.getItem(LYF_KEY)||'{}');return {vision:String(x.vision||''),goals:Array.isArray(x.goals)?x.goals:[],habits:Array.isArray(x.habits)?x.habits:[],plan:Array.isArray(x.plan)?x.plan:[],journal:Array.isArray(x.journal)?x.journal:[],events:Array.isArray(x.events)?x.events:[],checkins:Array.isArray(x.checkins)?x.checkins:[],settings:{agentName:String(x.settings?.agentName||'Shyt Lyf'),habitLabel:String(x.settings?.habitLabel||'Habits'),shareTitle:String(x.settings?.shareTitle||'My journey'),shareQuote:String(x.settings?.shareQuote||'Small steps, every day.')}}}catch(_){return {vision:'',goals:[],habits:[],plan:[],journal:[],events:[],checkins:[],settings:{agentName:'Shyt Lyf',habitLabel:'Habits',shareTitle:'My journey',shareQuote:'Small steps, every day.'}}}})();
  let lyfTab='today',lyfPlanDate=todayStr(),lyfFocusInterval=null,lyfFocusEnds=0,lyfQuoteIndex=0;
  let lyfLoaded=false,lyfSaveTimer=null,lyfSaveBusy=false,lyfSaveAgain=false;
  function callLyfEndpoint(input,callback){
    if(!tg?.Serverless?.call){callback(new Error('Open Shytphone inside Telegram to sync Shyt Lyf.'));return}
    try{tg.Serverless.call('shytlyf',input,(error,response)=>{
      if(response===undefined&&error&&!(error instanceof Error)&&!error.message&&!error.error)callback(null,error?.result??error);
      else if(error)callback(error instanceof Error?error:new Error(error.message||error.error||String(error)));
      else callback(null,response?.result??response);
    })}catch(error){callback(error)}
  }
  function loadShytLyfFromCloud(){
    const panel=document.getElementById('lyfPanel');if(panel)panel.innerHTML='<div class="lyf-empty">Loading your private journey…</div>';
    callLyfEndpoint({action:'load'},(error,result)=>{
      if(error){console.warn('Shyt Lyf cloud load failed',error);lyfLoaded=true;renderShytLyf();return}
      if(result?.data&&typeof result.data==='object'){
        const x=result.data;lyfData={vision:String(x.vision||''),goals:Array.isArray(x.goals)?x.goals:[],habits:Array.isArray(x.habits)?x.habits:[],plan:Array.isArray(x.plan)?x.plan:[],journal:Array.isArray(x.journal)?x.journal:[],events:Array.isArray(x.events)?x.events:[],checkins:Array.isArray(x.checkins)?x.checkins:[],settings:{agentName:String(x.settings?.agentName||'Shyt Lyf'),habitLabel:String(x.settings?.habitLabel||'Habits'),shareTitle:String(x.settings?.shareTitle||'My journey'),shareQuote:String(x.settings?.shareQuote||'Small steps, every day.')}};
        scopedStorage.setItem(LYF_KEY,JSON.stringify(lyfData));
      }
      lyfLoaded=true;renderShytLyf();
      if(!result?.data&&(lyfData.goals.length||lyfData.habits.length||lyfData.plan.length||lyfData.journal.length))flushLyfToCloud();
    });
  }
  function flushLyfToCloud(){
    if(!lyfLoaded)return;
    if(lyfSaveTimer){clearTimeout(lyfSaveTimer);lyfSaveTimer=null}
    if(lyfSaveBusy){lyfSaveAgain=true;return}
    lyfSaveBusy=true;const snapshot=JSON.parse(JSON.stringify(lyfData));
    callLyfEndpoint({action:'save',data:snapshot},error=>{
      lyfSaveBusy=false;
      if(error)console.warn('Shyt Lyf cloud save failed',error);
      if(lyfSaveAgain){lyfSaveAgain=false;flushLyfToCloud()}
    });
  }
  const lyfSave=()=>{
    scopedStorage.setItem(LYF_KEY,JSON.stringify(lyfData));
    if(!lyfLoaded)return;
    if(lyfSaveTimer)clearTimeout(lyfSaveTimer);
    lyfSaveTimer=setTimeout(flushLyfToCloud,500);
  };
  const lyfEvent=(type,title,detail='')=>{lyfData.events.unshift({id:uid(),type,title,detail,at:Date.now()});lyfData.events=lyfData.events.slice(0,250);lyfSave()};
  const lyfDate=(d)=>new Date(d+'T12:00:00').toLocaleDateString([],{month:'short',day:'numeric'});
  const lyfToday=()=>new Date().toLocaleDateString('en-CA');
  function lyfStats(){
    const active=lyfData.goals.filter(g=>!g.done).length;
    const milestones=lyfData.goals.reduce((n,g)=>n+(g.milestones||[]).filter(m=>m.done).length,0);
    const checked=lyfData.habits.filter(h=>(h.checkins||[]).includes(lyfToday())).length;
    const total=lyfData.habits.length;
    return {active,milestones,habitPct:total?Math.round(checked/total*100):0};
  }
  function startLyfFocus(item){
    if(!item)return;
    clearInterval(lyfFocusInterval);
    lyfFocusEnds=Date.now()+Math.max(1,Number(item.minutes)||25)*60000;
    let toast=document.getElementById('lyfFocusToast');
    if(!toast){toast=document.createElement('div');toast.id='lyfFocusToast';toast.className='lyf-focus-toast';document.body.appendChild(toast)}
    const tick=()=>{
      const left=Math.max(0,lyfFocusEnds-Date.now()),mins=Math.floor(left/60000),secs=Math.floor(left%60000/1000);
      toast.innerHTML='<strong>Focus session</strong><span>'+escapeHtml(item.title)+'</span><b>'+String(mins).padStart(2,'0')+':'+String(secs).padStart(2,'0')+'</b><button type="button" id="lyfFocusStop">Stop</button>';
      toast.querySelector('#lyfFocusStop')?.addEventListener('click',()=>{clearInterval(lyfFocusInterval);lyfFocusInterval=null;toast.remove()});
      if(left<=0){clearInterval(lyfFocusInterval);lyfFocusInterval=null;lyfEvent('focus','Completed a focus block',item.title);toast.querySelector('strong').textContent='Focus block complete';toast.querySelector('b').textContent='00:00';setTimeout(()=>toast.remove(),7000)}
    };
    tick();lyfFocusInterval=setInterval(tick,1000);
  }
  function renderShytLyf(){
    if(!shytLyfView)return;
    const d=new Date();const date=document.getElementById('lyfDateLabel');if(date)date.textContent=d.toLocaleDateString([],{weekday:'long',month:'long',day:'numeric'}).toUpperCase();
    const stats=lyfStats();const stat=document.getElementById('lyfStats');
    if(stat)stat.innerHTML='<div><strong>'+stats.active+'</strong><span>Active goals</span></div><div><strong>'+stats.milestones+'</strong><span>Milestones</span></div><div><strong>'+stats.habitPct+'%</strong><span>'+(lyfData.settings.habitLabel||'Habits')+' today</span></div>';
    const greeting=document.getElementById('lyfGreeting');if(greeting)greeting.textContent='Welcome to '+(lyfData.settings.agentName||'Shyt Lyf')+'.';
    document.getElementById('lyfTabs')?.querySelectorAll('[data-lyf-tab]').forEach(b=>b.classList.toggle('active',b.dataset.lyfTab===lyfTab));
    const panel=document.getElementById('lyfPanel');if(!panel)return;
    if(lyfTab==='today')renderLyfToday(panel);
    else if(lyfTab==='goals')renderLyfGoals(panel);
    else if(lyfTab==='habits')renderLyfHabits(panel);
    else if(lyfTab==='plan')renderLyfPlan(panel);
    else if(lyfTab==='settings')renderLyfSettings(panel);
    else renderLyfProgress(panel);
  }
  function renderLyfToday(panel){
    const today=lyfToday(),items=lyfData.plan.filter(x=>x.date===today);
    const journal=lyfData.journal.find(x=>x.date===today);
    panel.innerHTML='<section class="lyf-section"><div class="lyf-section-head"><h3>Today\'s roadmap</h3><button data-lyf-action="add-plan">＋ Add</button></div>'+(items.length?items.map(x=>'<label class="lyf-plan-row '+(x.done?'done':'')+'"><input type="checkbox" data-plan-check="'+x.id+'" '+(x.done?'checked':'')+'><span>'+escapeHtml(x.title)+(x.time?' · '+escapeHtml(x.time):'')+(x.minutes?' · '+x.minutes+' min':'')+(x.goalId?' · '+escapeHtml(lyfData.goals.find(g=>g.id===x.goalId)?.title||'Goal'):'')+'</span><button type="button" data-focus="'+x.id+'">Focus</button></label>').join(''):'<p class="lyf-muted">A fresh day. Add a small step to get started.</p>')+'</section><section class="lyf-section"><div class="lyf-section-head"><h3>Focus goals</h3><button data-lyf-tab-link="goals">View all</button></div>'+(lyfData.goals.filter(g=>!g.done).slice(0,3).map(g=>'<div class="lyf-goal-mini"><strong>'+escapeHtml(g.title)+'</strong><div class="lyf-progress"><i style="width:'+Math.min(100,Math.max(0,Number(g.progress)||0))+'%"></i></div><small>'+Math.round(Number(g.progress)||0)+'% complete</small></div>').join('')||'<p class="lyf-muted">Create your first goal to build a roadmap.</p>')+'</section><section class="lyf-section"><h3>Daily journal</h3><textarea id="lyfJournalInput" placeholder="What happened today? What did you learn?">'+escapeHtml(journal?.text||'')+'</textarea><button class="lyf-primary" data-lyf-action="save-journal">Save entry</button></section>';
    panel.querySelector('[data-lyf-action="add-plan"]')?.addEventListener('click',()=>{const title=prompt('What is one step for today?');if(!title?.trim())return;const time=prompt('Time block (HH:MM), optional','')||'';const minutes=Number(prompt('Estimated focus time in minutes, optional','25'))||0;const goalName=prompt('Link to a goal (optional): '+lyfData.goals.map(g=>g.title).join(', '),'')||'';const linked=lyfData.goals.find(g=>g.title.toLowerCase()===goalName.toLowerCase());lyfData.plan.unshift({id:uid(),title:title.trim(),date:today,time,minutes,goalId:linked?.id||'',done:false});lyfEvent('plan','Added today\'s step',title.trim());renderShytLyf()});
    panel.querySelectorAll('[data-focus]').forEach(b=>b.addEventListener('click',()=>startLyfFocus(lyfData.plan.find(x=>x.id===b.dataset.focus))));
    panel.querySelectorAll('[data-plan-check]').forEach(el=>el.addEventListener('change',()=>{const item=lyfData.plan.find(x=>x.id===el.dataset.planCheck);if(item){item.done=el.checked;lyfSave();if(item.done)lyfEvent('achievement','Completed a planned step',item.title);renderShytLyf()}}));
    panel.querySelector('[data-lyf-tab-link]')?.addEventListener('click',()=>{lyfTab='goals';renderShytLyf()});
    panel.querySelector('[data-lyf-action="save-journal"]')?.addEventListener('click',()=>{const text=panel.querySelector('#lyfJournalInput').value.trim();const old=lyfData.journal.find(x=>x.date===today);if(old)old.text=text;else lyfData.journal.unshift({id:uid(),date:today,text});lyfEvent('journal','Saved a journal entry');lyfSave();renderShytLyf()});
  }
  function renderLyfGoals(panel){
    const goals=lyfData.goals||[];
    const active=goals.filter(g=>!g.done), completed=goals.filter(g=>g.done);
    const safeColor=v=>/^#[0-9a-f]{6}$/i.test(String(v||''))?v:'#8b7cf6';
    const areas=['Work & Career','Sport & Health','Money & Finance','Personal development','Fun & Relaxation','Education & Learning','Family & Friends','Love & Relationships','Spirituality'];
    const colors=['#8b7cf6','#e879a8','#f08b62','#e5b85c','#62b99b','#5ba9d8','#9b91d1','#d47777','#7d9a83'];
    const icons=['✦','◎','↗','◈','♡','⌁','⌂','✧','☼','⌘','△','◇'];
    const esc=escapeHtml;
    const goalById=id=>goals.find(g=>g.id===id);
    const tasksFor=g=>(lyfData.plan||[]).filter(x=>x.goalId===g.id);
    const milestonesFor=g=>g.milestones||[];
    const pct=g=>Math.max(0,Math.min(100,Number(g.progress)||0));
    const daysLeft=g=>{if(!g.targetDate)return 'No deadline';const n=Math.ceil((new Date(g.targetDate+'T23:59:59')-new Date())/86400000);return n<0?'Overdue':n===0?'Due today':n+' days left'};
    const goalCard=g=>'<article class="lg-card" style="--lg-accent:'+safeColor(g.color)+'"><button class="lg-card-main" data-lg-open="'+g.id+'"><span class="lg-icon">'+esc(g.icon||'✦')+'</span><span class="lg-card-copy"><span class="lg-eyebrow">'+esc(g.area||'Personal')+' · '+esc(g.impact||'No impact set')+'</span><strong>'+esc(g.title)+'</strong><small>'+esc(g.why||'A little progress, consistently.')+'</small></span><span class="lg-percent">'+pct(g)+'%</span></button><div class="lg-track"><i style="width:'+pct(g)+'%"></i></div><div class="lg-card-foot"><span>'+tasksFor(g).filter(t=>t.done).length+'/'+tasksFor(g).length+' tasks done</span><span>'+esc(daysLeft(g))+'</span></div><div class="lg-card-actions"><button data-lg-open="'+g.id+'">Open goal <span>↗</span></button><button data-lg-edit="'+g.id+'">•••</button></div></article>';
    const renderHome=()=>{
      panel.innerHTML='<div class="lg-shell"><header class="lg-head"><div><span class="lg-eyebrow">MAKE YOUR DAYS COUNT</span><h2>My goals<span>.</span></h2><p>Small steps. A life that feels like yours.</p></div><button class="lg-add" data-lg-create aria-label="Create goal">＋</button></header><div class="lg-summary"><div><strong>'+active.length+'</strong><span>Active</span></div><div><strong>'+completed.length+'</strong><span>Completed</span></div><div><strong>'+(goals.length?Math.round(goals.reduce((n,g)=>n+pct(g),0)/goals.length):0)+'%</strong><span>Average progress</span></div></div><div class="lg-toolbar"><div class="lg-search">⌕ <input id="lgSearch" placeholder="Find a goal..." aria-label="Find a goal"></div><select id="lgFilter" aria-label="Filter goals"><option value="active">Active goals</option><option value="all">All goals</option><option value="completed">Completed</option></select></div><div class="lg-section-title"><div><span class="lg-eyebrow">YOUR DIRECTION</span><h3>Goals</h3></div><span>'+goals.length+' total</span></div><div id="lgGoalList">'+(goals.length?goals.map(goalCard).join(''):'<div class="lg-empty"><span>✧</span><h3>Nothing on the horizon yet.</h3><p>Choose something that matters to you. We’ll turn it into a clear plan.</p><button data-lg-create>＋ Create your first goal</button></div>')+'</div></div>';
      const list=panel.querySelector('#lgGoalList');
      const filter=()=>{const q=(panel.querySelector('#lgSearch')?.value||'').toLowerCase(),f=panel.querySelector('#lgFilter')?.value||'active';const found=goals.filter(g=>(f==='all'||(f==='completed'?g.done:!g.done))&&[g.title,g.area,g.why].join(' ').toLowerCase().includes(q));list.innerHTML=found.length?found.map(goalCard).join(''):'<div class="lg-empty"><h3>No matching goals</h3><p>Try another search or filter.</p></div>';bindCards()};
      const bindCards=()=>{panel.querySelectorAll('[data-lg-open]').forEach(b=>b.addEventListener('click',()=>renderDetail(goalById(b.dataset.lgOpen),'overview')));panel.querySelectorAll('[data-lg-edit]').forEach(b=>b.addEventListener('click',()=>{const g=goalById(b.dataset.lgEdit);if(g&&confirm('Mark this goal as '+(g.done?'active':'completed')+'?')){g.done=!g.done;g.progress=g.done?100:Math.min(99,pct(g));lyfEvent(g.done?'achievement':'goal',g.done?'Completed a goal':'Reopened a goal',g.title);lyfSave();renderShytLyf()}}))};
      panel.querySelector('#lgSearch')?.addEventListener('input',filter);panel.querySelector('#lgFilter')?.addEventListener('change',filter);bindCards();
      panel.querySelectorAll('[data-lg-create]').forEach(b=>b.addEventListener('click',renderCreate));
    };
    const renderCreate=()=>{
      panel.innerHTML='<div class="lg-shell"><button class="lg-back" data-lg-back>← All goals</button><header class="lg-form-head"><span class="lg-eyebrow">A NEW CHAPTER</span><h2>Create a goal</h2><p>Give your intention a name, a reason and a direction.</p></header><form id="lgCreateForm" class="lg-form"><label>What do you want to achieve?<input name="title" maxlength="120" required placeholder="e.g. Get into my dream college"></label><label>Why does it matter?<textarea name="why" rows="3" placeholder="Write what achieving this would mean to you..."></textarea></label><div class="lg-field-grid"><label>Life area<select name="area">'+areas.map(a=>'<option>'+a+'</option>').join('')+'</select></label><label>Impact<select name="impact"><option value="None">None</option><option value="High">High</option><option value="Medium" selected>Medium</option><option value="Low">Low</option></select></label><label>Start date<input name="startDate" type="date" value="'+new Date().toLocaleDateString('en-CA')+'"></label><label>Deadline<input name="targetDate" type="date"></label></div><div class="lg-choice"><span>Choose an icon</span><div class="lg-icon-choices">'+icons.map((v,i)=>'<label><input type="radio" name="icon" value="'+v+'" '+(!i?'checked':'')+'><span>'+v+'</span></label>').join('')+'</div></div><div class="lg-choice"><span>Choose a colour</span><div class="lg-colors">'+colors.map((v,i)=>'<label><input type="radio" name="color" value="'+v+'" '+(!i?'checked':'')+'><i style="--swatch:'+v+'"></i></label>').join('')+'</div></div><label class="lg-first-step">First milestone <span>Optional</span><input name="milestone" maxlength="120" placeholder="What's the first meaningful step?"></label><button class="lg-submit" type="submit">Create goal <span>↗</span></button></form></div>';
      panel.querySelector('[data-lg-back]')?.addEventListener('click',renderHome);
      panel.querySelector('#lgCreateForm')?.addEventListener('submit',e=>{e.preventDefault();const d=new FormData(e.currentTarget),title=String(d.get('title')||'').trim();if(!title)return;const g={id:uid(),title,why:String(d.get('why')||'').trim(),area:String(d.get('area')||'Personal'),impact:String(d.get('impact')||'Medium'),startDate:String(d.get('startDate')||''),targetDate:String(d.get('targetDate')||''),icon:String(d.get('icon')||'✦'),color:safeColor(d.get('color')),progress:0,done:false,created:Date.now(),milestones:[],subgoals:[],progressHistory:[]};const m=String(d.get('milestone')||'').trim();if(m)g.milestones.push({id:uid(),title:m,done:false,created:Date.now()});goals.unshift(g);lyfEvent('goal','Created goal',title);lyfSave();renderDetail(g,'overview')});
      panel.querySelector('input[name="title"]')?.focus();
    };
    const renderDetail=(g,tab)=>{
      if(!g)return renderHome();g.milestones=g.milestones||[];g.subgoals=g.subgoals||[];g.progressHistory=g.progressHistory||[];
      const tasks=tasksFor(g),doneTasks=tasks.filter(t=>t.done).length,doneMilestones=g.milestones.filter(m=>m.done).length;
      const nav='<div class="lg-detail-tabs"><button data-lg-tab="overview" class="'+(tab==='overview'?'active':'')+'">Overview</button><button data-lg-tab="roadmap" class="'+(tab==='roadmap'?'active':'')+'">Roadmap <small>'+g.milestones.length+'</small></button><button data-lg-tab="tasks" class="'+(tab==='tasks'?'active':'')+'">Tasks <small>'+tasks.length+'</small></button></div>';
      let body='';
      if(tab==='overview')body='<section class="lg-panel"><div class="lg-panel-head"><div><span class="lg-eyebrow">CURRENT PROGRESS</span><h3>How far you’ve come</h3></div><button data-lg-progress>Update</button></div><div class="lg-big-progress"><strong>'+pct(g)+'<small>%</small></strong><div class="lg-track"><i style="width:'+pct(g)+'%"></i></div><span>'+(g.done?'Goal completed':daysLeft(g))+'</span></div><div class="lg-metrics"><div><strong>'+doneMilestones+'/'+g.milestones.length+'</strong><span>Milestones</span></div><div><strong>'+doneTasks+'/'+tasks.length+'</strong><span>Tasks done</span></div><div><strong>'+esc(g.impact||'—')+'</strong><span>Impact</span></div></div></section><section class="lg-panel"><div class="lg-panel-head"><div><span class="lg-eyebrow">THE REASON</span><h3>Why it matters</h3></div></div><p class="lg-reason">'+esc(g.why||'Add a reason to remind yourself why this goal matters.')+'</p><div class="lg-dates"><span>Started <b>'+esc(g.startDate||'Not set')+'</b></span><span>Deadline <b>'+esc(g.targetDate||'Not set')+'</b></span></div></section><section class="lg-panel"><div class="lg-panel-head"><div><span class="lg-eyebrow">NEXT UP</span><h3>Roadmap preview</h3></div><button data-lg-tab="roadmap">View all ↗</button></div>'+(g.milestones.slice(0,3).map(m=>'<div class="lg-mini-row"><i class="'+(m.done?'done':'')+'">'+(m.done?'✓':'')+'</i><span>'+esc(m.title)+'</span></div>').join('')||'<p class="lg-muted">Add milestones to turn this goal into manageable steps.</p>')+'</section>';
      if(tab==='roadmap')body='<section class="lg-panel"><div class="lg-panel-head"><div><span class="lg-eyebrow">BREAK IT DOWN</span><h3>Your roadmap</h3></div><button data-lg-add-milestone>＋ Add</button></div><p class="lg-muted">A goal becomes easier when you can see the next milestone.</p><div class="lg-roadmap">'+(g.milestones.map((m,i)=>'<label class="lg-roadmap-row"><input type="checkbox" data-lg-milestone="'+m.id+'" '+(m.done?'checked':'')+'><span class="lg-step-no">'+String(i+1).padStart(2,'0')+'</span><span class="lg-step-copy"><strong>'+esc(m.title)+'</strong><small>'+(m.done?'Completed':'Milestone')+'</small></span><button type="button" data-lg-remove-milestone="'+m.id+'" aria-label="Remove milestone">×</button></label>').join('')||'<div class="lg-empty"><span>⌁</span><h3>Your roadmap starts here</h3><p>Add milestones that mark meaningful progress.</p></div>')+'</div><button class="lg-outline-wide" data-lg-add-milestone>＋ Add milestone</button></section><section class="lg-panel"><div class="lg-panel-head"><h3>Projects / subgoals</h3><button data-lg-add-project>＋ Add</button></div>'+(g.subgoals.map((x,i)=>'<div class="lg-project-row"><span>◇</span>'+esc(typeof x==='string'?x:x.title)+'<button data-lg-remove-project="'+i+'">×</button></div>').join('')||'<p class="lg-muted">Group related work into smaller projects.</p>')+'</section>';
      if(tab==='tasks')body='<section class="lg-panel"><div class="lg-panel-head"><div><span class="lg-eyebrow">MAKE IT HAPPEN</span><h3>Goal tasks</h3></div><button data-lg-add-task>＋ Add task</button></div><p class="lg-muted">Tasks linked here also stay in your Shyt Lyf To-Do list.</p>'+(tasks.map(t=>'<label class="lg-task-row '+(t.done?'done':'')+'"><input type="checkbox" data-lg-task="'+t.id+'" '+(t.done?'checked':'')+'><span>'+esc(t.title)+'</span><small>'+(t.date?esc(t.date):'No date')+'</small></label>').join('')||'<div class="lg-empty"><span>↗</span><h3>No tasks linked yet</h3><p>Add small actions that move this goal forward.</p></div>')+'<button class="lg-outline-wide" data-lg-add-task>＋ Add a task</button></section>';
      panel.innerHTML='<div class="lg-shell"><button class="lg-back" data-lg-back>← All goals</button><header class="lg-detail-hero" style="--lg-accent:'+safeColor(g.color)+'"><div class="lg-detail-icon">'+esc(g.icon||'✦')+'</div><span class="lg-eyebrow">'+esc(g.area||'Personal')+' · '+esc(g.impact||'')+'</span><h2>'+esc(g.title)+'</h2><p>'+esc(daysLeft(g))+'</p><button class="lg-more" data-lg-complete>'+(g.done?'Reopen goal':'Mark complete')+'</button></header>'+nav+body+'</div>';
      panel.querySelector('[data-lg-back]')?.addEventListener('click',renderHome);
      panel.querySelectorAll('[data-lg-tab]').forEach(b=>b.addEventListener('click',()=>renderDetail(g,b.dataset.lgTab)));
      panel.querySelector('[data-lg-progress]')?.addEventListener('click',()=>{const v=prompt('Set progress from 0 to 100',String(pct(g)));if(v===null||v.trim()===''||!Number.isFinite(Number(v)))return;g.progress=Math.max(0,Math.min(100,Number(v)));g.done=g.progress===100;g.progressHistory.push({date:lyfToday(),value:g.progress});lyfEvent('progress','Updated goal progress',g.title+' · '+g.progress+'%');lyfSave();renderDetail(g,'overview')});
      panel.querySelector('[data-lg-complete]')?.addEventListener('click',()=>{g.done=!g.done;g.progress=g.done?100:Math.min(99,pct(g));lyfEvent(g.done?'achievement':'goal',g.done?'Completed a goal':'Reopened a goal',g.title);lyfSave();renderDetail(g,'overview')});
      panel.querySelectorAll('[data-lg-add-milestone]').forEach(b=>b.addEventListener('click',()=>{const v=prompt('Milestone name');if(!v?.trim())return;g.milestones.push({id:uid(),title:v.trim(),done:false,created:Date.now()});lyfEvent('milestone','Added milestone',g.title+' · '+v.trim());lyfSave();renderDetail(g,'roadmap')}));
      panel.querySelectorAll('[data-lg-milestone]').forEach(el=>el.addEventListener('change',()=>{const m=g.milestones.find(x=>x.id===el.dataset.lgMilestone);if(!m)return;m.done=el.checked;const total=g.milestones.length,complete=g.milestones.filter(x=>x.done).length;if(total)g.progress=Math.round(complete/total*100);g.done=g.progress===100;g.progressHistory.push({date:lyfToday(),value:g.progress});lyfEvent(m.done?'achievement':'milestone',m.done?'Reached a milestone':'Updated milestone',g.title+' · '+m.title);lyfSave();renderDetail(g,'roadmap')}));
      panel.querySelectorAll('[data-lg-remove-milestone]').forEach(b=>b.addEventListener('click',()=>{if(!confirm('Remove this milestone?'))return;g.milestones=g.milestones.filter(m=>m.id!==b.dataset.lgRemoveMilestone);lyfSave();renderDetail(g,'roadmap')}));
      panel.querySelector('[data-lg-add-project]')?.addEventListener('click',()=>{const v=prompt('Project or subgoal name');if(!v?.trim())return;g.subgoals.push(v.trim());lyfSave();renderDetail(g,'roadmap')});
      panel.querySelectorAll('[data-lg-remove-project]').forEach(b=>b.addEventListener('click',()=>{g.subgoals.splice(Number(b.dataset.lgRemoveProject),1);lyfSave();renderDetail(g,'roadmap')}));
      panel.querySelectorAll('[data-lg-add-task]').forEach(b=>b.addEventListener('click',()=>{const v=prompt('Task to move this goal forward');if(!v?.trim())return;lyfData.plan.unshift({id:uid(),title:v.trim(),date:'',done:false,goalId:g.id});lyfEvent('plan','Added a goal task',g.title+' · '+v.trim());lyfSave();renderDetail(g,'tasks')}));
      panel.querySelectorAll('[data-lg-task]').forEach(el=>el.addEventListener('change',()=>{const t=tasks.find(x=>x.id===el.dataset.lgTask);if(!t)return;t.done=el.checked;lyfSave();renderDetail(g,'tasks')}));
    };
    renderHome();
  }
  function renderLyfHabits(panel){
    const today=lyfToday();
    panel.innerHTML='<div class="lyf-section-head"><h3>'+escapeHtml(lyfData.settings.habitLabel||'Habits')+'</h3><button data-lyf-action="add-habit">＋ New habit</button></div>'+lyfData.habits.map(h=>{const checked=(h.checkins||[]).includes(today);const streak=(h.checkins||[]).slice().sort().reverse().reduce((n,d,i,arr)=>{if(i===0&&d===today)return n+1;if(i===0)return n;const prev=new Date(arr[i-1]+'T12:00:00'),cur=new Date(d+'T12:00:00');return prev-cur===86400000*n?n+1:n},0);return '<article class="lyf-habit-card"><div><h3>'+escapeHtml(h.title)+'</h3><p>'+escapeHtml(h.frequency||'Daily')+' · '+streak+' day streak'+(h.goalId?' · '+escapeHtml(lyfData.goals.find(g=>g.id===h.goalId)?.title||''):'')+'</p></div><button class="'+(checked?'checked':'')+'" data-habit-check="'+h.id+'">'+(checked?'✓':'○')+'</button></article>'}).join('')+(lyfData.habits.length?'':'<div class="lyf-empty"><strong>Build consistency, one habit at a time.</strong><p>Add a habit and check it off each day.</p></div>');
    panel.querySelector('[data-lyf-action="add-habit"]')?.addEventListener('click',()=>{const title=prompt('Habit name');if(!title?.trim())return;const frequency=prompt('Schedule (Daily, Weekdays, 3× weekly, etc.)','Daily')||'Daily';const goalName=prompt('Link to a goal (optional): '+lyfData.goals.map(g=>g.title).join(', '),'')||'';const linked=lyfData.goals.find(g=>g.title.toLowerCase()===goalName.toLowerCase());lyfData.habits.push({id:uid(),title:title.trim(),frequency,goalId:linked?.id||'',created:Date.now(),checkins:[]});lyfEvent('habit','Started a habit',title.trim());lyfSave();renderShytLyf()});
    panel.querySelectorAll('[data-habit-check]').forEach(b=>b.addEventListener('click',()=>{const h=lyfData.habits.find(x=>x.id===b.dataset.habitCheck);if(!h)return;h.checkins=h.checkins||[];h.checkins=h.checkins.includes(today)?h.checkins.filter(x=>x!==today):[...h.checkins,today];lyfEvent('habit',h.checkins.includes(today)?'Checked off habit':'Changed habit check-in',h.title);lyfSave();renderShytLyf()}));
  }
  function renderLyfPlan(panel){
    const items=lyfData.plan.filter(x=>x.date===lyfPlanDate);
    const inbox=lyfData.plan.filter(x=>!x.date&&!x.done);
    panel.innerHTML='<section class="lyf-section"><div class="lyf-section-head"><h3>Task inbox</h3><button data-lyf-action="add-inbox">＋ Capture</button></div>'+(inbox.map(x=>'<label class="lyf-plan-row"><input type="checkbox" data-inbox-check="'+x.id+'"><span>'+escapeHtml(x.title)+'</span></label>').join('')||'<p class="lyf-muted">Capture ideas and tasks here before scheduling them.</p>')+'</section><section class="lyf-section"><div class="lyf-section-head"><h3>Daily roadmap</h3><button data-lyf-action="add-plan">＋ Add step</button></div><input class="lyf-date-input" type="date" id="lyfPlanDate" value="'+lyfPlanDate+'">'+(items.map(x=>'<label class="lyf-plan-row '+(x.done?'done':'')+'"><input type="checkbox" data-plan-check="'+x.id+'" '+(x.done?'checked':'')+'><span>'+escapeHtml(x.title)+(x.time?' · '+escapeHtml(x.time):'')+(x.minutes?' · '+x.minutes+' min':'')+(x.goalId?' · '+escapeHtml(lyfData.goals.find(g=>g.id===x.goalId)?.title||'Goal'):'')+'</span><button type="button" data-focus="'+x.id+'">Focus</button><button type="button" data-plan-delete="'+x.id+'">×</button></label>').join('')||'<p class="lyf-muted">Nothing planned for this date.</p>')+'</section><section class="lyf-section"><h3>Journey journal</h3><p class="lyf-muted">Your entries are kept by date in your personal Shytphone space.</p><button data-lyf-tab-link="today">Open today</button></section>';
    panel.querySelector('[data-lyf-action="add-inbox"]')?.addEventListener('click',()=>{const title=prompt('Capture a task or idea');if(!title?.trim())return;lyfData.plan.unshift({id:uid(),title:title.trim(),date:'',done:false});lyfEvent('inbox','Captured an idea',title.trim());lyfSave();renderShytLyf()});
    panel.querySelectorAll('[data-inbox-check]').forEach(el=>el.addEventListener('change',()=>{const x=lyfData.plan.find(i=>i.id===el.dataset.inboxCheck);if(x){x.date=lyfPlanDate;lyfSave();renderShytLyf()}}));
    panel.querySelector('#lyfPlanDate')?.addEventListener('change',e=>{lyfPlanDate=e.target.value||todayStr();renderShytLyf()});
    panel.querySelector('[data-lyf-action="add-plan"]')?.addEventListener('click',()=>{const title=prompt('Plan step for '+lyfPlanDate);if(!title?.trim())return;const time=prompt('Time block (HH:MM), optional','')||'';const minutes=Number(prompt('Estimated focus time in minutes, optional','25'))||0;const goalName=prompt('Link to a goal (optional): '+lyfData.goals.map(g=>g.title).join(', '),'')||'';const linked=lyfData.goals.find(g=>g.title.toLowerCase()===goalName.toLowerCase());lyfData.plan.unshift({id:uid(),title:title.trim(),date:lyfPlanDate,time,minutes,goalId:linked?.id||'',done:false});lyfEvent('plan','Added a planned step',title.trim());lyfSave();renderShytLyf()});
    panel.querySelectorAll('[data-focus]').forEach(b=>b.addEventListener('click',()=>startLyfFocus(lyfData.plan.find(x=>x.id===b.dataset.focus))));
    panel.querySelectorAll('[data-plan-check]').forEach(el=>el.addEventListener('change',()=>{const x=lyfData.plan.find(i=>i.id===el.dataset.planCheck);if(x){x.done=el.checked;lyfSave();if(x.done)lyfEvent('achievement','Completed a planned step',x.title);renderShytLyf()}}));
    panel.querySelectorAll('[data-plan-delete]').forEach(b=>b.addEventListener('click',()=>{lyfData.plan=lyfData.plan.filter(x=>x.id!==b.dataset.planDelete);lyfSave();renderShytLyf()}));
    panel.querySelector('[data-lyf-tab-link]')?.addEventListener('click',()=>{lyfTab='today';renderShytLyf()});
  }
  function renderLyfInsights(panel){
    const events=lyfData.events.slice(0,30);const days=Array.from({length:28},(_,i)=>{const d=new Date();d.setDate(d.getDate()-(27-i));return d.toLocaleDateString('en-CA')});
    const active=lyfData.goals.filter(g=>!g.done).length,done=lyfData.goals.filter(g=>g.done).length;
    panel.innerHTML='<section class="lyf-section"><h3>Journey overview</h3><div class="lyf-insight-stats"><div><strong>'+active+'</strong><span>In progress</span></div><div><strong>'+done+'</strong><span>Achieved</span></div><div><strong>'+lyfData.habits.length+'</strong><span>Habits</span></div><div><strong>'+lyfData.events.length+'</strong><span>Journey events</span></div></div></section><section class="lyf-section"><h3>Activity heatmap · 28 days</h3><div class="lyf-heatmap">'+days.map(day=>{const count=lyfData.plan.filter(x=>x.date===day&&x.done).length+lyfData.habits.filter(h=>(h.checkins||[]).includes(day)).length;return '<i title="'+day+' · '+count+' activities" data-level="'+(count===0?0:count===1?1:count<=3?2:3)+'"></i>'}).join('')+'</div></section><section class="lyf-section"><h3>Goal progress</h3>'+(lyfData.goals.map(g=>'<div class="lyf-goal-mini"><strong>'+escapeHtml(g.title)+'</strong><div class="lyf-progress"><i style="width:'+Math.min(100,Math.max(0,g.progress||0))+'%"></i></div><small>'+Math.round(g.progress||0)+'%</small></div>').join('')||'<p class="lyf-muted">Your goal charts will appear here.</p>')+'</section><section class="lyf-section"><h3>Journey timeline</h3>'+(events.map(e=>'<div class="lyf-event"><i></i><div><strong>'+escapeHtml(e.title)+'</strong><p>'+escapeHtml(e.detail||'')+'</p><small>'+new Date(e.at).toLocaleString([],{dateStyle:'medium',timeStyle:'short'})+'</small></div></div>').join('')||'<p class="lyf-muted">Your milestones, habits, and achievements will build your timeline.</p>')+'</section><section class="lyf-section"><h3>Journal archive</h3>'+(lyfData.journal.map(j=>'<article class="lyf-journal-entry"><strong>'+lyfDate(j.date)+'</strong><p>'+escapeHtml(j.text)+'</p></article>').join('')||'<p class="lyf-muted">No journal entries yet.</p>')+'</section>';
  }

  const lyfMindsets=[
    'Consistency beats intensity when intensity cannot last.',
    'You do not need a perfect day. You need a next step.',
    'Progress is often quiet before it becomes visible.',
    'Keep promises to yourself in small, repeatable ways.',
    'A setback is information, not an identity.',
    'Build systems that make the right action easier.',
    'Your pace is allowed to be different from everyone else’s.',
    'Start where you are. Improve what you can. Repeat.',
    'The goal is not to do everything; it is to keep moving.',
    'Small efforts compound when you return to them.'
  ];
  function lyfStreakStats(){
    const days=[...new Set((lyfData.checkins||[]).filter(x=>Number(x.intensity)>0).map(x=>x.date))].sort();
    const set=new Set(days),today=lyfToday();
    let current=0,probe=new Date(today+'T12:00:00');
    if(!set.has(today)){probe.setDate(probe.getDate()-1)}
    while(set.has(probe.toLocaleDateString('en-CA'))){current++;probe.setDate(probe.getDate()-1)}
    let longest=0,run=0,prev=null;
    days.forEach(day=>{const d=new Date(day+'T12:00:00');if(prev&&d-prev===86400000)run++;else run=1;longest=Math.max(longest,run);prev=d});
    const xp=(lyfData.checkins||[]).reduce((n,x)=>n+Math.max(0,Number(x.intensity)||0)*45,0);
    return {days:days.length,current,longest,xp,level:1+Math.floor(xp/1000),levelProgress:xp%1000};
  }
  function renderLyfProgress(panel){
    const today=lyfToday(),stats=lyfStreakStats(),days=Array.from({length:90},(_,i)=>{const d=new Date();d.setDate(d.getDate()-(89-i));return d.toLocaleDateString('en-CA')});
    const todayEntry=(lyfData.checkins||[]).find(x=>x.date===today);
    const badges=[
      ['first','First step','Complete your first check-in',stats.days>=1],
      ['week','One week','Log 7 active days',stats.days>=7],
      ['month','One month','Log 30 active days',stats.days>=30],
      ['quarter','90-day builder','Log 90 active days',stats.days>=90],
      ['streak7','Seven in a row','Reach a 7-day streak',stats.longest>=7],
      ['streak30','A month strong','Reach a 30-day streak',stats.longest>=30],
      ['xp1k','Level up','Earn 1,000 XP',stats.xp>=1000],
      ['xp5k','Momentum','Earn 5,000 XP',stats.xp>=5000],
      ['goal','Goal getter','Create 5 goals',lyfData.goals.length>=5],
      ['achiever','Milestone maker','Complete a goal',lyfData.goals.some(g=>g.done)]
    ];
    const checkinDays=new Map((lyfData.checkins||[]).map(x=>[x.date,Number(x.intensity)||0]));
    panel.innerHTML=
      '<section class="lyf-section"><div class="lyf-section-head"><h3>Daily check-in</h3><span class="lyf-muted">'+lyfDate(today)+'</span></div><p class="lyf-muted">Choose how much progress you made today. XP is based on your intensity.</p><div class="lyf-intensity">'+[1,2,3].map(n=>'<button data-intensity="'+n+'" class="'+(Number(todayEntry?.intensity)===n?'active':'')+'"><strong>'+n+'</strong><span>'+['Light','Steady','Strong'][n-1]+'</span><small>+'+(n*45)+' XP</small></button>').join('')+'</div><textarea id="lyfCheckinNote" placeholder="A short note about today…">'+escapeHtml(todayEntry?.note||'')+'</textarea><button class="lyf-primary" data-lyf-action="save-checkin">Save check-in</button></section>'+
      '<section class="lyf-section"><h3>Consistency</h3><div class="lyf-insight-stats"><div><strong>'+stats.current+'</strong><span>Current streak</span></div><div><strong>'+stats.longest+'</strong><span>Longest streak</span></div><div><strong>'+stats.days+'</strong><span>Active days</span></div></div><div class="lyf-xp-card"><div><span>LEVEL '+stats.level+'</span><strong>'+stats.xp+' XP</strong></div><div class="lyf-progress"><i style="width:'+(stats.levelProgress/10)+'%"></i></div><small>'+stats.levelProgress+' / 1,000 XP to level '+(stats.level+1)+'</small></div></section>'+
      '<section class="lyf-section"><h3>90-day activity</h3><div class="lyf-heatmap lyf-heatmap-90">'+days.map(day=>'<i title="'+day+' · '+(checkinDays.get(day)||0)+' intensity" data-level="'+(checkinDays.get(day)||0)+'"></i>').join('')+'</div><div class="lyf-heatmap-legend"><span>Less</span><i data-level="0"></i><i data-level="1"></i><i data-level="2"></i><i data-level="3"></i><span>More</span></div></section>'+
      '<section class="lyf-section"><div class="lyf-section-head"><h3>Achievements</h3><span class="lyf-muted">'+badges.filter(x=>x[3]).length+'/10 unlocked</span></div><div class="lyf-badge-grid">'+badges.map(b=>'<article class="lyf-badge '+(b[3]?'unlocked':'locked')+'"><span>'+ (b[3]?'✦':'·') +'</span><strong>'+b[1]+'</strong><small>'+b[2]+'</small></article>').join('')+'</div></section>'+
      '<section class="lyf-section"><div class="lyf-section-head"><h3>Mindset</h3><button data-lyf-action="next-quote">Next ↗</button></div><blockquote class="lyf-mindset-quote" id="lyfMindsetQuote">'+lyfMindsets[lyfQuoteIndex%lyfMindsets.length]+'</blockquote><small class="lyf-muted">'+(lyfQuoteIndex%lyfMindsets.length+1)+' / '+lyfMindsets.length+'</small></section>'+
      '<section class="lyf-section"><div class="lyf-section-head"><h3>Share card designer</h3><span class="lyf-muted">Preview</span></div><div class="lyf-share-card"><small>SHYTPHONE · MY JOURNEY</small><h2>'+escapeHtml(lyfData.settings.shareTitle)+'</h2><strong>Level '+stats.level+' · '+stats.xp+' XP</strong><p>'+escapeHtml(lyfData.settings.shareQuote)+'</p><footer>'+stats.current+' day streak · '+stats.days+' active days</footer></div><button class="lyf-primary" data-lyf-action="share-card">Share journey</button></section>';
    panel.querySelectorAll('[data-intensity]').forEach(b=>b.addEventListener('click',()=>{panel.querySelectorAll('[data-intensity]').forEach(x=>x.classList.toggle('active',x===b));panel.dataset.selectedIntensity=b.dataset.intensity}));
    panel.querySelector('[data-lyf-action="save-checkin"]')?.addEventListener('click',()=>{const intensity=Number(panel.dataset.selectedIntensity||todayEntry?.intensity||1),note=panel.querySelector('#lyfCheckinNote').value.trim();const existing=(lyfData.checkins||[]).find(x=>x.date===today);if(existing){existing.intensity=intensity;existing.note=note}else lyfData.checkins.push({id:uid(),date:today,intensity,note});lyfEvent('checkin','Logged a daily check-in',intensity+' intensity');lyfSave();renderShytLyf()});
    panel.querySelector('[data-lyf-action="next-quote"]')?.addEventListener('click',()=>{lyfQuoteIndex=(lyfQuoteIndex+1)%lyfMindsets.length;renderShytLyf()});
    panel.querySelector('[data-lyf-action="share-card"]')?.addEventListener('click',async()=>{const stats=lyfStreakStats(),text=lyfData.settings.shareTitle+'\nLevel '+stats.level+' · '+stats.xp+' XP\n'+stats.current+' day streak · '+stats.days+' active days\n'+lyfData.settings.shareQuote;try{if(navigator.share)await navigator.share({title:'My Shytphone journey',text});else if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(text);alert('Share card text copied.')}else alert(text)}catch(_){}});
  }
  function renderLyfSettings(panel){
    const cfg=lyfData.settings;
    panel.innerHTML='<section class="lyf-section"><h3>Personal space</h3><label class="lyf-setting-field">Agent / space name<input id="lyfAgentName" maxlength="32" value="'+escapeHtml(cfg.agentName)+'"></label><label class="lyf-setting-field">Habit section label<input id="lyfHabitLabel" maxlength="24" value="'+escapeHtml(cfg.habitLabel)+'"></label><label class="lyf-setting-field">Share-card title<input id="lyfShareTitle" maxlength="40" value="'+escapeHtml(cfg.shareTitle)+'"></label><label class="lyf-setting-field">Share-card quote<input id="lyfShareQuote" maxlength="100" value="'+escapeHtml(cfg.shareQuote)+'"></label><button class="lyf-primary" data-lyf-action="save-settings">Save settings</button></section><section class="lyf-section lyf-danger-zone"><h3>Reset journey data</h3><p class="lyf-muted">This permanently clears goals, habits, plans, journal entries, check-ins and activity history for this account.</p><button data-lyf-action="reset-journey">Reset my journey</button></section>';
    panel.querySelector('[data-lyf-action="save-settings"]')?.addEventListener('click',()=>{cfg.agentName=panel.querySelector('#lyfAgentName').value.trim()||'Shyt Lyf';cfg.habitLabel=panel.querySelector('#lyfHabitLabel').value.trim()||'Habits';cfg.shareTitle=panel.querySelector('#lyfShareTitle').value.trim()||'My journey';cfg.shareQuote=panel.querySelector('#lyfShareQuote').value.trim()||'Small steps, every day.';lyfEvent('settings','Updated personal space settings');lyfSave();renderShytLyf()});
    panel.querySelector('[data-lyf-action="reset-journey"]')?.addEventListener('click',()=>{if(!confirm('This will erase your entire Shyt Lyf journey for this account. Continue?'))return;const phrase=prompt('Type RESET to confirm the second step:');if(phrase!=='RESET')return;lyfData={vision:'',goals:[],habits:[],plan:[],journal:[],events:[],checkins:[],settings:cfg};lyfSave();renderShytLyf()});
  }
  document.getElementById('lyfTabs')?.addEventListener('click',e=>{const b=e.target.closest('[data-lyf-tab]');if(!b)return;lyfTab=b.dataset.lyfTab;renderShytLyf()});
  document.getElementById('lyfQuickAdd')?.addEventListener('click',()=>{const choice=prompt('Create what? Type: goal, habit, or plan','goal');if(!choice)return;lyfTab=choice.toLowerCase().startsWith('h')?'habits':choice.toLowerCase().startsWith('p')?'plan':'goals';renderShytLyf();document.querySelector('#lyfPanel [data-lyf-action="add-'+(lyfTab==='habits'?'habit':lyfTab==='plan'?'plan':'goal')+'"]')?.click()});

  function checkTodoReminders(){
    const now=Date.now();
    todos.forEach(t=>{if(!t.completed&&t.remindAt&&!t.remindedAt){const at=new Date(t.remindAt).getTime();if(Number.isFinite(at)&&at<=now){t.remindedAt=now;const msg='Reminder: '+(t.title||'Untitled task');try{if(tg?.showPopup)tg.showPopup({title:'Shytphone To-Do',message:msg,buttons:[{type:'ok'}]});else{const toast=document.createElement('div');toast.className='todo-reminder-toast';toast.textContent=msg;document.body.appendChild(toast);setTimeout(()=>toast.remove(),6000)}}catch(_){}}}});
    if(todos.some(t=>t.remindedAt===now))saveTodos();
  }
  setInterval(checkTodoReminders,15000);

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
      const subs = (t.subtasks || []).filter(s => s.text).slice(0, 4);
      const completedSubs=subs.filter(s=>s.done).length;
      const subLine = subs.length ? `<div class="htw-subtask-block"><div class="htw-subtask-progress"><span>${completedSubs}/${subs.length} steps</span><i><b style="width:${Math.round(completedSubs/subs.length*100)}%"></b></i></div><div class="htw-item-subs">${subs.map(s => `<div class="htw-subtask-row ${s.done?'done':''}"><span class="htw-subtask-dot">${s.done?'✓':''}</span><span>${escapeHtml(s.text)}</span></div>`).join('')}</div></div>` : '';
      return `<div class="htw-item ${t.completed ? 'done' : ''}" data-id="${t.id}"><button class="htw-check ${t.completed ? 'checked' : ''}" aria-label="Toggle"></button><div class="htw-item-content"><div class="htw-item-title">${escapeHtml(t.title || 'Untitled')}</div>${subLine}</div></div>`;
    }).join('');
    htwList.querySelectorAll('.htw-check').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        const id = btn.closest('.htw-item').dataset.id;
        const t = todos.find(x => x.id === id); if (!t || !canEdit48h(t)) return;
        const completed = !t.completed;
        updateTask(id, { completed, subtasks: (t.subtasks || []).map(s => ({ ...s, done: completed })), completedAt: completed?Date.now():0 });
        if(completed)createNextRecurringTask(t);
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

  // ==================== JOURNAL ====================
  let journalEntries=[],journalLoaded=false,journalBusy=false,journalSaveTimer=null,journalSaving=false,journalSaveAgain=false;
  let currentJournalId=null,journalAttachmentData=null,journalSketchDirty=false;
  const journalLocalKey='shytphone-journal-local-v1';
  const journalEl=id=>document.getElementById(id);
  function callJournalEndpoint(payload,callback){
    if(!tg?.Serverless?.call){callback(new Error('Open Shytphone inside Telegram to sync your Journal.'));return}
    try{tg.Serverless.call('journal',payload,(error,response)=>{
      if(response===undefined){if(error instanceof Error||(error&&(error.message||error.error))){callback(error);return}response=error;error=null}
      if(error){callback(error);return}
      const result=response?.result??response;
      if(result?.error){callback(new Error(result.error));return}
      callback(null,result);
    })}catch(error){callback(error)}
  }
  function loadJournal(){
    if(journalBusy)return;journalBusy=true;
    const status=journalEl('journalTodayLabel');if(status)status.textContent='SYNCING YOUR NOTEBOOK…';
    callJournalEndpoint({action:'load'},(error,result)=>{
      journalBusy=false;
      if(error){
        try{journalEntries=JSON.parse(scopedStorage.getItem(journalLocalKey)||'[]')}catch(_){journalEntries=[]}
        if(status)status.textContent='PRIVATE NOTEBOOK · DEVICE COPY';
      }else{
        journalEntries=Array.isArray(result?.entries)?result.entries:[];
        if(status)status.textContent='YOUR PRIVATE NOTEBOOK';
      }
      journalLoaded=true;renderJournal();
    });
  }
  function persistJournal(){
    if(!journalLoaded)return;
    if(journalSaveTimer)clearTimeout(journalSaveTimer);
    journalSaveTimer=setTimeout(flushJournal,450);
  }
  function flushJournal(){
    if(!journalLoaded)return;
    if(journalSaving){journalSaveAgain=true;return}
    journalSaving=true;
    const snapshot=journalEntries.map(x=>({...x}));
    if(!tg?.Serverless?.call){scopedStorage.setItem(journalLocalKey,JSON.stringify(snapshot));journalSaving=false;return}
    callJournalEndpoint({action:'save',entries:snapshot},error=>{
      journalSaving=false;
      const status=journalEl('journalTodayLabel');
      if(error){if(status)status.textContent='SYNC FAILED · YOUR CURRENT EDITS ARE STILL HERE';console.warn('Journal sync failed',error)}
      else if(status)status.textContent='PRIVATE NOTEBOOK · SYNCED';
      if(journalSaveAgain){journalSaveAgain=false;flushJournal()}
    });
  }
  function renderJournal(){
    const list=journalEl('journalEntryList'),empty=journalEl('journalEmpty');if(!list)return;
    const date=journalEl('journalDateFilter')?.value||'';
    const notebook=journalEl('journalNotebook')?.value||'all';
    const entries=journalEntries.filter(e=>(!date||e.date===date)&&(notebook==='all'||e.notebook===notebook)).sort((a,b)=>(b.date||'').localeCompare(a.date||'')||(b.updatedAt||0)-(a.updatedAt||0));
    list.replaceChildren();if(empty)empty.classList.toggle('hidden',entries.length>0);
    entries.forEach(entry=>{
      const card=document.createElement('button');card.type='button';card.className='journal-entry-card template-'+(entry.template||'lined');
      const heading=document.createElement('div');heading.className='journal-entry-heading';
      const title=document.createElement('strong');title.textContent=entry.title||'Untitled page';
      const mood=document.createElement('span');mood.textContent=entry.mood||'🙂';
      heading.append(title,mood);
      const preview=document.createElement('p');preview.textContent=(entry.content||'').slice(0,150)||'A quiet page, waiting for words…';
      const meta=document.createElement('small');meta.textContent=(entry.date||'')+' · '+(entry.notebook||'daily')+(entry.tags?.length?' · '+entry.tags.join(', '):'');
      card.append(heading,preview,meta);
      if(entry.attachment){const file=document.createElement('small');file.className='journal-card-attachment';file.textContent='▧ '+entry.attachment.name;card.append(file)}
      card.addEventListener('click',()=>openJournalEditor(entry.id));list.appendChild(card);
    });
    if(empty&&entries.length===0)empty.classList.remove('hidden');
  }
  function clearJournalSketch(){
    const canvas=journalEl('journalSketch');if(!canvas)return;
    const ctx=canvas.getContext('2d');ctx.clearRect(0,0,canvas.width,canvas.height);journalSketchDirty=true;
  }
  function journalSetTheme(theme){
    const paper=journalEl('journalPaper');if(!paper)return;
    const themes=['cream','rose','lavender','sage','ocean','midnight','graphite'];
    const value=themes.includes(theme)?theme:'cream';
    paper.className='journal-paper theme-'+value;
    paper.dataset.theme=value;
    journalEl('journalThemePicker')?.classList.add('hidden');
  }
  function journalTodayKey(){const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
  function journalDateLabel(value){
    const parts=String(value||journalTodayKey()).split('-').map(Number);
    const d=parts.length===3?new Date(parts[0],parts[1]-1,parts[2]):new Date();
    return d.toLocaleDateString(undefined,{weekday:'long',day:'numeric',month:'long',year:'numeric'});
  }
  function renderJournalMoodStickers(stickers=[]){
    const layer=journalEl('journalStickerLayer');if(!layer)return;
    const paper=journalEl('journalPaper');if(paper)layer.style.height=Math.max(paper.scrollHeight,paper.clientHeight)+'px';
    layer.replaceChildren();
    (Array.isArray(stickers)?stickers:[]).forEach((sticker,index)=>{
      const node=document.createElement('button');node.type='button';node.className='journal-mood-sticker';
      node.textContent=sticker.emoji||'🙂';node.style.left=(Number(sticker.x)||10)+'%';node.style.top=(Number(sticker.y)||15)+'%';
      node.dataset.stickerIndex=String(index);node.setAttribute('aria-label','Move mood sticker');layer.appendChild(node);
    });
  }
  function openJournalEditor(id=null){
    currentJournalId=id;
    const entry=journalEntries.find(e=>e.id===id)||{id:uid(),title:'',content:'',date:journalTodayKey(),mood:'🙂',template:'lined',notebook:'daily',tags:[],reminder:'',attachment:null,sketch:'',moodStickers:[],theme:'cream',fontSize:16};
    journalAttachmentData=entry.attachment||null;
    journalEl('journalEditorLabel').textContent=id?'EDIT PAGE':'NEW PAGE';
    journalEl('journalTitle').value=entry.title||'';
    journalEl('journalEntryDate').value=entry.date||journalTodayKey();
    journalEl('journalAutoDate').textContent=journalDateLabel(entry.date);
    journalEl('journalMood').value=entry.mood||'🙂';
    journalEl('journalEntryNotebook').value=entry.notebook||'daily';
    journalEl('journalContent').value=entry.content||'';
    journalEl('journalContent').style.fontSize=(Number(entry.fontSize)||16)+'px';
    journalEl('journalFontSize').value=String(Number(entry.fontSize)||16);
    journalSetTheme(entry.theme||'cream');
    journalEl('journalTags').value=(entry.tags||[]).join(', ');
    const attachmentLabel=journalEl('journalAttachmentName');attachmentLabel.replaceChildren();
    if(entry.attachment?.dataUrl){const link=document.createElement('a');link.href=entry.attachment.dataUrl;link.target='_blank';link.rel='noopener';link.textContent='Open image · '+entry.attachment.name;attachmentLabel.appendChild(link)}
    journalEl('journalDelete').style.display=id?'':'none';
    renderJournalMoodStickers(entry.moodStickers||[]);
    journalEl('journalSketchWrap')?.classList.add('hidden');
    clearJournalSketch();journalSketchDirty=false;
    if(entry.sketch){const img=new Image();img.onload=()=>{const c=journalEl('journalSketch');c.getContext('2d').drawImage(img,0,0,c.width,c.height)};img.src=entry.sketch}
    journalEl('journalFormatToolbar')?.classList.remove('open');
    journalEditor?.classList.remove('hidden');
    setTimeout(()=>journalEl('journalContent')?.focus(),80);
  }
  function saveJournalEntry(){
    if(!journalLoaded)return;
    const content=journalEl('journalContent').value;
    const old=journalEntries.find(e=>e.id===currentJournalId);
    const title=content.split(/\r?\n/).map(x=>x.trim()).find(Boolean)?.slice(0,180)||old?.title||'';
    if(!title&&!content.trim()&&!journalAttachmentData){journalEditor?.classList.add('hidden');return}
    const canvas=journalEl('journalSketch');
    const sketch=journalSketchDirty?canvas.toDataURL('image/png'):old?.sketch||'';
    const moodStickers=[...journalEl('journalStickerLayer').querySelectorAll('.journal-mood-sticker')].map(node=>({emoji:node.textContent,x:parseFloat(node.style.left)||0,y:parseFloat(node.style.top)||0}));
    const entry={id:currentJournalId||uid(),title,content,date:journalEl('journalEntryDate').value||journalTodayKey(),mood:journalEl('journalMood').value||'🙂',template:old?.template||'lined',notebook:journalEl('journalEntryNotebook').value||'daily',tags:journalEl('journalTags').value.split(',').map(x=>x.trim()).filter(Boolean).slice(0,20),reminder:'',attachment:journalAttachmentData,sketch,moodStickers,theme:journalEl('journalPaper').dataset.theme||'cream',fontSize:Number(journalEl('journalFontSize').value)||16,updatedAt:Date.now(),remindedAt:old?.remindedAt||0};
    const index=journalEntries.findIndex(e=>e.id===entry.id);if(index>=0)journalEntries[index]=entry;else journalEntries.push(entry);
    persistJournal();renderJournal();journalEditor?.classList.add('hidden');currentJournalId=null;journalSketchDirty=false;
  }
  journalEl('journalNew')?.addEventListener('click',()=>openJournalEditor());
  journalEl('journalEditorBack')?.addEventListener('click',()=>{saveJournalEntry()});
  journalEl('journalSave')?.addEventListener('click',saveJournalEntry);
  journalEl('journalSaveBottom')?.addEventListener('click',saveJournalEntry);
  journalEl('journalDelete')?.addEventListener('click',()=>{
    if(!currentJournalId)return;
    journalEntries=journalEntries.filter(e=>e.id!==currentJournalId);persistJournal();renderJournal();journalEditor?.classList.add('hidden');currentJournalId=null;
  });
  journalEl('journalDateFilter')?.addEventListener('change',renderJournal);
  journalEl('journalNotebook')?.addEventListener('change',renderJournal);
  journalEl('journalThemeButton')?.addEventListener('click',()=>journalEl('journalThemePicker')?.classList.toggle('hidden'));
  journalEl('journalThemePicker')?.addEventListener('click',e=>{const button=e.target.closest('[data-journal-theme]');if(!button)return;journalSetTheme(button.dataset.journalTheme)});
  journalEl('journalFontSize')?.addEventListener('change',e=>{journalEl('journalContent').style.fontSize=e.target.value+'px'});
  journalEl('journalSketchToggle')?.addEventListener('click',()=>journalEl('journalSketchWrap')?.classList.toggle('hidden'));
  journalEl('journalImageAttach')?.addEventListener('click',()=>journalEl('journalAttachment')?.click());
  journalEl('journalStickerLayer')?.addEventListener('pointerdown',e=>{
    const node=e.target.closest('.journal-mood-sticker');if(!node)return;
    e.preventDefault();node.setPointerCapture(e.pointerId);
    const move=ev=>{if(!node.hasPointerCapture(ev.pointerId))return;const paper=journalEl('journalPaper'),rect=paper.getBoundingClientRect();const x=Math.max(2,Math.min(94,(ev.clientX-rect.left)/rect.width*100));const y=Math.max(2,Math.min(94,(ev.clientY-rect.top+paper.scrollTop)/Math.max(paper.scrollHeight,rect.height)*100));node.style.left=x+'%';node.style.top=y+'%'};
    const finish=ev=>{try{node.releasePointerCapture(ev.pointerId)}catch(_){}node.removeEventListener('pointermove',move);node.removeEventListener('pointerup',finish);node.removeEventListener('pointercancel',finish)};
    node.addEventListener('pointermove',move);node.addEventListener('pointerup',finish);node.addEventListener('pointercancel',finish);
  });
  document.querySelectorAll('[data-mood-sticker]').forEach(btn=>btn.addEventListener('click',()=>{
    const layer=journalEl('journalStickerLayer'),paper=journalEl('journalPaper'),count=layer.querySelectorAll('.journal-mood-sticker').length,node=document.createElement('button');
    if(paper)layer.style.height=Math.max(paper.scrollHeight,paper.clientHeight)+'px';
    node.type='button';node.className='journal-mood-sticker';node.textContent=btn.dataset.moodSticker;node.style.left=(12+(count%4)*20)+'%';node.style.top=(20+Math.floor(count/4)*13)+'%';node.dataset.stickerIndex=String(count);node.setAttribute('aria-label','Move mood sticker');layer.appendChild(node);
  }));
  journalEl('journalFormatFab')?.addEventListener('click',()=>journalEl('journalFormatToolbar')?.classList.toggle('open'));
  journalEl('journalFormatToolbar')?.addEventListener('mousedown',e=>e.preventDefault());
  journalEl('journalFormatToolbar')?.querySelectorAll('[data-journal-format]').forEach(btn=>btn.addEventListener('click',()=>{
    const area=journalEl('journalContent');if(!area)return;
    const kind=btn.dataset.journalFormat,start=area.selectionStart,end=area.selectionEnd;
    const selected=area.value.slice(start,end),lineStart=area.value.lastIndexOf('\n',Math.max(0,start-1))+1;
    let before='',after='',replacement=selected||'Write here';
    if(kind==='bold'){before='**';after='**'}
    else if(kind==='italic'){before='_';after='_'}
    else if(kind==='underline'){before='<u>';after='</u>'}
    else if(kind==='heading'){const prefix=area.value.slice(lineStart,start);if(!prefix.startsWith('## ')){area.setRangeText('## ',lineStart,lineStart,'end')}area.focus();return}
    else if(kind==='bullet'){replacement='• '+(selected||'List item').replace(/\n/g,'\n• ')}
    else if(kind==='check'){replacement='☐ '+(selected||'Task')}
    else if(kind==='date'){replacement=new Date().toLocaleDateString([], {day:'numeric',month:'short',year:'numeric'})}
    area.setRangeText(before+replacement+after,start,end,'select');area.focus();
  }));

  journalEl('journalAttachment')?.addEventListener('change',e=>{
    const file=e.target.files?.[0];if(!file)return;
    if(file.size>350000){journalEl('journalAttachmentName').textContent='File too large (max 350 KB)';e.target.value='';return}
    const reader=new FileReader();reader.onload=()=>{journalAttachmentData={name:file.name,type:file.type,dataUrl:String(reader.result)};const host=journalEl('journalAttachmentName');host.replaceChildren();const link=document.createElement('a');link.href=journalAttachmentData.dataUrl;link.target='_blank';link.rel='noopener';link.textContent='Open attachment · '+file.name;host.appendChild(link)};reader.readAsDataURL(file);
  });
  journalEl('journalClearSketch')?.addEventListener('click',clearJournalSketch);
  journalEl('journalSketch')?.addEventListener('pointerdown',e=>{const c=e.currentTarget,r=c.getBoundingClientRect(),ctx=c.getContext('2d');c.setPointerCapture(e.pointerId);ctx.beginPath();ctx.moveTo((e.clientX-r.left)*c.width/r.width,(e.clientY-r.top)*c.height/r.height);ctx.strokeStyle='#303849';ctx.lineWidth=5;ctx.lineCap='round';ctx.lineJoin='round';journalSketchDirty=true});
  journalEl('journalSketch')?.addEventListener('pointermove',e=>{if(!e.currentTarget.hasPointerCapture(e.pointerId))return;const c=e.currentTarget,r=c.getBoundingClientRect(),ctx=c.getContext('2d');ctx.lineTo((e.clientX-r.left)*c.width/r.width,(e.clientY-r.top)*c.height/r.height);ctx.stroke()});
  journalEl('journalSketch')?.addEventListener('pointerup',e=>{try{e.currentTarget.releasePointerCapture(e.pointerId)}catch(_){}});
  journalEl('journalSketch')?.addEventListener('pointercancel',e=>{try{e.currentTarget.releasePointerCapture(e.pointerId)}catch(_){}});

  journalEl('journalExport')?.addEventListener('click',()=>{
    const text=journalEntries.slice().sort((a,b)=>(a.date||'').localeCompare(b.date||'')).map(e=>'# '+(e.title||'Untitled')+'\\n'+(e.date||'')+' · '+(e.mood||'')+'\\n\\n'+(e.content||'')).join('\\n\\n---\\n\\n');
    const blob=new Blob([text],{type:'text/markdown'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='shytphone-journal.md';a.click();URL.revokeObjectURL(url);
  });


  function syncKeyboardNav(){
    const active=document.activeElement;
    const typing=!!active?.matches?.('input:not([type="hidden"]):not([type="button"]):not([type="checkbox"]):not([type="radio"]),textarea,[contenteditable="true"]');
    document.body.classList.toggle('keyboard-open',typing);
  }
  document.addEventListener('focusin',syncKeyboardNav);
  document.addEventListener('focusout',()=>setTimeout(syncKeyboardNav,120));
  window.visualViewport?.addEventListener('resize',syncKeyboardNav);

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
