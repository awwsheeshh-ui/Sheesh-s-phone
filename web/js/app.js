(() => {
  const tg = window.Telegram?.WebApp;

  // Keep Settings readable: each major section becomes a compact, independently
  // expandable group while preserving the original controls and their IDs.
  function organizeSettingsSections() {
    const screen = document.querySelector('#settingsView .settings-screen');
    if (!screen || screen.dataset.organized === '1') return;
    const headings = [...screen.querySelectorAll(':scope > .sc-settings-title')];
    headings.forEach((heading, index) => {
      const group = document.createElement('details');
      group.className = 'settings-group';
      if (index === 0) group.open = true;
      const summary = document.createElement('summary');
      summary.textContent = heading.textContent.trim();
      group.appendChild(summary);
      screen.insertBefore(group, heading);
      let node = heading.nextElementSibling;
      heading.remove();
      while (node && !node.matches('.sc-settings-title')) {
        const next = node.nextElementSibling;
        group.appendChild(node);
        node = next;
      }
    });
    screen.dataset.organized = '1';
  }
  organizeSettingsSections();
  const telegramUserId=Number(window.Telegram?.WebApp?.initDataUnsafe?.user?.id)||0;
  const accountScope=telegramUserId>0?'shytphone:user:'+telegramUserId+':':'shytphone:guest:';
  if(telegramUserId>0&&!localStorage.getItem('shytphone-account-storage-migrated-v1')){
    const legacyKeys=Array.from({length:localStorage.length},(_,i)=>localStorage.key(i)).filter(k=>k&&!k.startsWith('shytphone:user:')&&!k.startsWith('shytphone:guest:')&&k!=='shytphone-account-storage-migrated-v1');
    legacyKeys.forEach(k=>{const value=localStorage.getItem(k);if(value!==null)localStorage.setItem(accountScope+k,value);localStorage.removeItem(k)});
    localStorage.setItem('shytphone-account-storage-migrated-v1','1');
  }
  // preferences.js loads AFTER this script. Queue early writes so they are still tracked as local changes
  // (otherwise the sync layer sees them later as a foreign difference and shows the "Apply synced preferences" prompt).
  const notifyPrefChanged=key=>{if(window.ShytphonePreferences?.changed)window.ShytphonePreferences.changed(key);else(window.__shytphonePrefQueue=window.__shytphonePrefQueue||[]).push(key)};
  const scopedStorage={
    getItem:key=>localStorage.getItem(accountScope+key),
    setItem:(key,value)=>{localStorage.setItem(accountScope+key,String(value));notifyPrefChanged(key)},
    removeItem:key=>{localStorage.removeItem(accountScope+key);notifyPrefChanged(key)}
  };
  try { tg?.ready(); tg?.expand(); } catch (_) {}

  const pages = document.getElementById('pages');
  const viewport = document.getElementById('viewport');
  const galleryView = document.getElementById('galleryView');
  const galleryProView = document.getElementById('galleryProView');
  const griplyView = document.getElementById('griplyView');
  const musicView = document.getElementById('musicView');
  const musicV2View = document.getElementById('v2_musicView');
  const appStoreView = document.getElementById('appStoreView');
  const toolboxView = document.getElementById('toolboxView');
  const aboutView = document.getElementById('aboutView');
  const notesView = document.getElementById('notesView');
  const claudeJournalView = document.getElementById('claudeJournalView');
  const journal2View = document.getElementById('journal2View');
  const rumiDailyView=document.getElementById('rumiDailyView');
  const rumiAiView=document.getElementById('rumiAiView');
  const rumiChatView=document.getElementById('rumiChatView');
  const rumiHubView=document.getElementById('rumiHubView');
  const claudeRumiView=document.getElementById('claudeRumiView');
  const lyfProView = document.getElementById('lyfProView');
  const todoView = document.getElementById('todoView');
  const widgetGalleryView = document.getElementById('widgetGalleryView');
  const calculatorView = document.getElementById('calculatorView');
  const clockView = document.getElementById('clockView');
  const shytLyfView = document.getElementById('shytLyfView');
  const settingsView = document.getElementById('settingsView');
  const rumiHomeView = document.getElementById('rumiHomeView');
  const goalsView = document.getElementById('goalsView');
  const manifestItView = document.getElementById('manifestItView');
  const refocusView = document.getElementById('refocusView');
  const refocusProView = document.getElementById('refocusProView');
  const recordsView = document.getElementById('recordsView');
  const nightmareView = document.getElementById('nightmareView');
  const browserView = document.getElementById('browserView');
  const noteEditor = document.getElementById('noteEditor');
  const taskEditor = document.getElementById('taskEditor');
  const listSheet = document.getElementById('listSheet');
  const lyfTodoNodes=[todoView,taskEditor,listSheet].filter(Boolean).map(node=>{const anchor=document.createComment('lyf-embedded-todo-anchor');node.parentNode?.insertBefore(anchor,node);return {node,anchor}});
  let lyfTodoMounted=false;
  function unmountLyfTodo(){if(!lyfTodoMounted)return;for(const {node,anchor} of lyfTodoNodes){anchor.parentNode?.insertBefore(node,anchor.nextSibling);node.classList.add('hidden');node.classList.remove('lyf-embedded-todo','lyf-todo-tabs-inline');node.querySelector('#todoTabs')?.classList.remove('lyf-embedded-switcher')}if(todoTabs&&todoView)todoView.appendChild(todoTabs);todoView?.classList.remove('lyf-todo-tabs-inline');todoView?.querySelector('.todo-tools')?.classList.remove('lyf-tools-hidden');lyfTodoMounted=false;shytLyfView?.classList.remove('lyf-todo-embedded')}

  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function escapeHtml(s) {
    return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
  }

  function downloadSyncBackup(name,key){
    const data=scopedStorage.getItem(key);if(data===null)return;
    const filename='shytphone-'+name+'-backup.json';
    if(window.SheeshPlatform?.exportDocument){window.SheeshPlatform.exportDocument(filename,data,'application/json');return}
    const url=URL.createObjectURL(new Blob([data],{type:'application/json'}));
    const a=document.createElement('a');a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  function showSyncBackup(button,key){document.getElementById(button)?.classList.toggle('hidden',scopedStorage.getItem(key)===null)}

  // Parse in an inert template and rebuild only the elements and attributes the
  // editor supports before placing saved, untrusted rich text into the document.
  function sanitizeNoteHtml(html) {
    const template=document.createElement('template');template.innerHTML=String(html||'');
    const allowed=new Set(['DIV','P','BR','B','STRONG','I','EM','U','S','STRIKE','SPAN','A','UL','OL','LI','BLOCKQUOTE','IMG']);
    function clean(parent){
      for(const node of [...parent.childNodes]){
        if(node.nodeType===3)continue;
        if(node.nodeType!==1){node.remove();continue}
        if(!allowed.has(node.tagName)){node.remove();continue}
        const href=node.getAttribute('href')||'',src=node.getAttribute('src')||'',classes=node.getAttribute('class')||'',style=node.getAttribute('style')||'';
        for(const attr of [...node.attributes])node.removeAttribute(attr.name);
        if(node.tagName==='A' && /^https?:\/\//i.test(href)){node.setAttribute('href',href);node.setAttribute('rel','noopener noreferrer');node.setAttribute('target','_blank')}
        if(node.tagName==='IMG'){
          if(/^data:image\/(?:png|jpeg|gif|webp);base64,[a-z0-9+/=]+$/i.test(src))node.setAttribute('src',src);else{node.remove();continue}
          node.setAttribute('alt','');
        }
        const safeClasses=classes.split(/\s+/).filter(x=>['note-img-wrap','note-img-resize','float-right','block','note-check','note-check-box','note-check-text','done'].includes(x));
        if(safeClasses.length)node.className=safeClasses.join(' ');
        if(safeClasses.includes('note-img-wrap'))node.setAttribute('contenteditable','false');
        for(const decl of style.split(';')){
          const [prop,...rest]=decl.split(':');const value=rest.join(':').trim();
          if(prop?.trim().toLowerCase()==='width' && /^(?:[2-9]?[0-9]|100)%$/.test(value))node.style.width=value;
          if(prop?.trim().toLowerCase()==='color' && /^(?:#[0-9a-f]{3,8}|rgb\([\d\s,.%]+\))$/i.test(value))node.style.color=value;
        }
        clean(node);
      }
    }
    clean(template.content);return template.innerHTML;
  }
  function safeNoteLink(href){try{const u=new URL(href);return ['http:','https:'].includes(u.protocol)?u.href:''}catch(_){return ''}}

  function tickClock() {
    const el = document.getElementById('clock');
    if (!el) return;
    const d = new Date();
    el.textContent = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const td = document.getElementById('topDate');
    if (td) td.textContent = d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  }
  tickClock(); setInterval(tickClock, 30000);

  // Gallery — Photos, Albums, selection actions, viewer and private Recently Deleted.
  let galleryItems=[],galleryLoaded=false,galleryBusy=false,galleryNextOffset=null,gallerySelection=new Set(),galleryLongPressTimer=null,galleryLongPressed=false,galleryViewerId=null;
  const GALLERY_META_KEY='shytphone-gallery-ui-v2';
  let galleryMeta={viewMode:'grid',sort:'newest',tab:'photos',filter:'all',albumId:'all',albums:[],assignments:{},trashed:{},favourites:[],names:{},trashPinHash:'',trashPinSalt:''};
  try{galleryMeta={...galleryMeta,...JSON.parse(scopedStorage.getItem(GALLERY_META_KEY)||'{}')}}catch(_){}
  function saveGalleryMeta(){try{scopedStorage.setItem(GALLERY_META_KEY,JSON.stringify(galleryMeta))}catch(_){}}
  function galleryStatus(message,kind='info'){const el=document.getElementById('galleryStatus');if(el){el.textContent=message;el.dataset.kind=kind;el.classList.toggle('hidden',!message)}}
  function galleryItemIsVideo(item){return !!item&&(item.type==='video'||/^video\//i.test(item.mimeType||'')||/^data:video\//i.test(item.dataUrl||'')||/\.(mp4|m4v|webm|mov|ogv|3gp|mkv)$/i.test(item.fileName||''))}
  function galleryDate(item){const n=Number(item?.date||0);return new Date(n>1e12?n:n*1000)}
  function galleryDateLabel(item){const d=galleryDate(item);if(Number.isNaN(d.getTime()))return 'Recently added';const today=new Date(),same=(a,b)=>a.getFullYear()===b.getFullYear()&&a.getMonth()===b.getMonth()&&a.getDate()===b.getDate();if(same(d,today))return 'Today';const yesterday=new Date(today);yesterday.setDate(today.getDate()-1);if(same(d,yesterday))return 'Yesterday';return d.toLocaleDateString(undefined,{weekday:'long',month:'long',day:'numeric'})}
  function galleryItemName(item){return String(galleryMeta.names?.[String(item.id)]||item.caption||item.fileName||'Untitled')}
  function galleryAlbumIds(id){const a=galleryMeta.assignments[String(id)];return Array.isArray(a)?a:[]}
  function galleryIsTrashed(item){return !!galleryMeta.trashed[String(item.id)]}
  function galleryVisibleItems(){
    const q=(document.getElementById('gallerySearch')?.value||'').trim().toLowerCase();
    let items=galleryItems.filter(x=>!galleryIsTrashed(x));
    if(galleryMeta.filter==='videos')items=items.filter(galleryItemIsVideo);
    else if(galleryMeta.filter==='photos')items=items.filter(x=>!galleryItemIsVideo(x));
    else if(galleryMeta.filter==='favourites')items=items.filter(x=>galleryMeta.favourites.includes(String(x.id)));
    if(galleryMeta.albumId==='__camera__')items=items.filter(x=>!galleryItemIsVideo(x));else if(galleryMeta.albumId==='__videos__')items=items.filter(galleryItemIsVideo);else if(galleryMeta.albumId==='__screenshots__')items=items.filter(x=>/screenshot|screen.?record/i.test((x.caption||'')+' '+(x.fileName||'')));else if(galleryMeta.albumId==='__recent__')items=items.filter(x=>Date.now()-galleryDate(x).getTime()<30*86400000);else if(galleryMeta.albumId==='__favourites__')items=items.filter(x=>galleryMeta.favourites.includes(String(x.id)));else if(galleryMeta.albumId==='__motion__')items=items.filter(x=>/motion/i.test((x.caption||'')+' '+(x.fileName||''))||x.type==='motion_photo');else if(galleryMeta.albumId==='__portrait__')items=items.filter(x=>/portrait/i.test((x.caption||'')+' '+(x.fileName||'')));else if(galleryMeta.albumId==='__slowmo__')items=items.filter(x=>galleryItemIsVideo(x)&&/slow.?mo/i.test((x.caption||'')+' '+(x.fileName||'')));else if(galleryMeta.albumId!=='all')items=items.filter(x=>galleryAlbumIds(x.id).includes(galleryMeta.albumId));
    if(q)items=items.filter(x=>galleryItemName(x).toLowerCase().includes(q)||(x.fileName||'').toLowerCase().includes(q));
    items.sort((a,b)=>galleryMeta.sort==='oldest'?galleryDate(a)-galleryDate(b):galleryMeta.sort==='name'?galleryItemName(a).localeCompare(galleryItemName(b)):galleryDate(b)-galleryDate(a));
    return items;
  }
  function galleryTrashItems(){return galleryItems.filter(galleryIsTrashed).sort((a,b)=>(galleryMeta.trashed[String(b.id)]||0)-(galleryMeta.trashed[String(a.id)]||0))}
  function updateGallerySelectionBar(){
    const bar=document.getElementById('gallerySelectionBar'),count=document.getElementById('gallerySelectionCount'),n=gallerySelection.size;
    bar?.classList.toggle('hidden',n===0);if(count)count.textContent=n+' selected';
    const trash=galleryMeta.albumId==='__trash__';
    const move=document.getElementById('gallerySelectionMove'),copy=document.getElementById('gallerySelectionCopy'),del=document.getElementById('gallerySelectionDelete');
    if(move)move.textContent=trash?'Restore':'Move';if(copy)copy.classList.toggle('hidden',trash);if(del)del.textContent=trash?'Delete forever':'Delete';
    document.querySelectorAll('.gallery-item').forEach(card=>{const selected=gallerySelection.has(String(card.dataset.galleryId));card.classList.toggle('selected',selected);const mark=card.querySelector('.gallery-select-mark');if(mark)mark.textContent=selected?'✓':''});
  }
  function toggleGallerySelection(id,forceOn=false){const key=String(id);if(forceOn)gallerySelection.add(key);else if(gallerySelection.has(key))gallerySelection.delete(key);else gallerySelection.add(key);updateGallerySelectionBar()}
  function gallerySelectCard(card,item){
    card.addEventListener('pointerdown',()=>{if(gallerySelection.size)return;galleryLongPressed=false;clearTimeout(galleryLongPressTimer);galleryLongPressTimer=setTimeout(()=>{galleryLongPressed=true;toggleGallerySelection(item.id,true)},480)});
    ['pointerup','pointercancel','pointerleave'].forEach(type=>card.addEventListener(type,()=>clearTimeout(galleryLongPressTimer)));
    card.addEventListener('contextmenu',e=>e.preventDefault());
    card.addEventListener('click',e=>{if(galleryLongPressed){galleryLongPressed=false;e.preventDefault();return}if(gallerySelection.size){toggleGallerySelection(item.id);return}showGalleryViewer(item)});
  }
  function renderGallery(){
    const grid=document.getElementById('galleryGrid'),empty=document.getElementById('galleryEmpty'),albums=document.getElementById('galleryAlbums'),strip=document.getElementById('galleryAlbumStrip');
    if(!grid)return;
    const isAlbums=galleryMeta.tab==='albums',isTrash=galleryMeta.albumId==='__trash__';
    document.querySelectorAll('[data-gallery-tab]').forEach(b=>{const active=b.dataset.galleryTab===galleryMeta.tab;b.classList.toggle('active',active);b.setAttribute('aria-selected',String(active))});
    document.getElementById('gallerySubnav')?.classList.toggle('hidden',isAlbums||isTrash);
    strip?.classList.toggle('hidden',isAlbums||isTrash||galleryMeta.albumId!=='all');
    grid.classList.toggle('list-mode',galleryMeta.viewMode==='list');grid.classList.toggle('compact-mode',galleryMeta.viewMode==='compact');
    document.getElementById('galleryViewModeLabel').textContent=galleryMeta.viewMode==='list'?'List':galleryMeta.viewMode==='compact'?'Compact':'Grid';const galleryHeading=document.getElementById('galleryHeaderTitle'),smartTitles={'__camera__':'Camera','__videos__':'Videos','__screenshots__':'Screenshots','__recent__':'Recent','__favourites__':'Favourites','__motion__':'Motion Photo','__portrait__':'Portrait','__slowmo__':'Slow motion'};if(galleryHeading)galleryHeading.textContent=isAlbums?'Albums':galleryMeta.albumId==='all'?'Photos':galleryMeta.albumId==='__trash__'?'Recently deleted':(galleryMeta.albums.find(a=>a.id===galleryMeta.albumId)?.name||smartTitles[galleryMeta.albumId]||'Photos');
    document.getElementById('gallerySortLabel').textContent=({newest:'Newest',oldest:'Oldest',name:'Name'})[galleryMeta.sort]||'Newest';
    grid.classList.toggle('hidden',isAlbums);
    albums?.classList.toggle('hidden',!isAlbums);
    if(strip){strip.innerHTML='<button type="button" data-gallery-album-filter="all" class="'+(galleryMeta.albumId==='all'?'active':'')+'">All photos</button>'+galleryMeta.albums.map(a=>'<button type="button" data-gallery-album-filter="'+escapeHtml(a.id)+'" class="'+(galleryMeta.albumId===a.id?'active':'')+'">'+escapeHtml(a.name)+'</button>').join('')}
    document.querySelectorAll('[data-gallery-filter]').forEach(b=>b.classList.toggle('active',b.dataset.galleryFilter===galleryMeta.filter));
    if(isAlbums){
      const smart=(id,name,subtitle,icon)=>{const candidates=galleryItems.filter(x=>!galleryIsTrashed(x)&&((id==='__camera__'&&!galleryItemIsVideo(x))||(id==='__videos__'&&galleryItemIsVideo(x))||(id==='__screenshots__'&&/screenshot|screen.?record/i.test((x.caption||'')+' '+(x.fileName||'')))||(id==='__recent__'&&Date.now()-galleryDate(x).getTime()<30*86400000))),cover=candidates.find(x=>!galleryItemIsVideo(x));return '<button type="button" class="gallery-album-card gallery-smart-album" data-gallery-smart-album="'+id+'"><span class="gallery-album-cover">'+(cover?'<img src="'+escapeHtml(cover.dataUrl)+'" alt="">':icon)+'</span><strong>'+name+'</strong><small>'+candidates.length+' items</small></button>'};
      albums.innerHTML='<div class="gallery-album-section-title">Your albums <button type="button" data-gallery-create-album>＋ New</button></div><div class="gallery-album-feature-grid">'+smart('__camera__','Camera','Camera photos','▧')+smart('__videos__','Videos','Video clips','▶')+smart('__screenshots__','Screenshots','Screen captures','▤')+smart('__recent__','Recent','Last 30 days','◷')+'</div>'+(galleryMeta.albums.length?'<div class="gallery-album-section-title">More albums</div><div class="gallery-album-feature-grid">'+galleryMeta.albums.map(a=>'<div class="gallery-album-card"><button type="button" data-gallery-album-open="'+escapeHtml(a.id)+'"><span class="gallery-album-cover">'+(a.cover?'<img src="'+a.cover+'" alt="">':'▧')+'</span><strong>'+escapeHtml(a.name)+'</strong><small>'+galleryItems.filter(x=>!galleryIsTrashed(x)&&galleryAlbumIds(x.id).includes(a.id)).length+' items</small></button><button type="button" class="gallery-album-more" data-gallery-album-manage="'+escapeHtml(a.id)+'" aria-label="Manage '+escapeHtml(a.name)+'">⋮</button></div>').join('')+'</div>':'')+'<div class="gallery-album-section-title">Media types</div><div class="gallery-media-type-list"><button type="button" data-gallery-smart-album="__motion__">◉ <span><b>Motion Photo</b><small>Animated photos</small></span><i>›</i></button><button type="button" data-gallery-smart-album="__portrait__">◉ <span><b>Portrait</b><small>Portrait shots</small></span><i>›</i></button><button type="button" data-gallery-smart-album="__slowmo__">◉ <span><b>Slow motion</b><small>Slow-motion videos</small></span><i>›</i></button></div><div class="gallery-album-section-title">More</div><div class="gallery-media-type-list"><button type="button" data-gallery-smart-album="__favourites__">♡ <span><b>Favourites</b><small>Starred photos and videos</small></span><i>›</i></button><button type="button" data-gallery-trash-open>▣ <span><b>Recently deleted</b><small>'+galleryTrashItems().length+' items · Locked</small></span><i class="gallery-lock-small">⌑</i></button></div>';
      empty?.classList.add('hidden');grid.replaceChildren();gallerySelection.clear();updateGallerySelectionBar();return;
    }
    const items=isTrash?galleryTrashItems():galleryVisibleItems();
    grid.replaceChildren();
    if(!items.length){empty?.classList.remove('hidden');const h=empty.querySelector('strong'),p=empty.querySelector('p'),btn=empty.querySelector('button');if(h)h.textContent=isTrash?'Recently deleted is empty':'No photos found';if(p)p.textContent=isTrash?'Deleted items stay here until you restore or permanently delete them.':'Your photos and videos will appear here.';if(btn)btn.classList.toggle('hidden',isTrash);updateGallerySelectionBar();return}
    empty?.classList.add('hidden');
    let lastDay='';
    items.forEach(item=>{
      if(!item?.dataUrl)return;
      const day=galleryDateLabel(item);
      if(day!==lastDay){const heading=document.createElement('div');heading.className='gallery-day-heading';heading.textContent=day;grid.appendChild(heading);lastDay=day}
      const isVideo=galleryItemIsVideo(item),card=document.createElement('button');card.type='button';card.className='gallery-item';card.dataset.galleryId=String(item.id);if(isVideo)card.dataset.kind='video';
      const media=document.createElement(isVideo?'video':'img');if(isVideo){media.preload='metadata';media.muted=true;media.playsInline=true;media.src=item.dataUrl;media.addEventListener('loadedmetadata',()=>{try{media.currentTime=Math.min(.1,media.duration||0)}catch(_){}},{once:true})}else{media.loading='lazy';media.alt=item.caption||'Gallery photo';media.src=item.dataUrl}
      const mark=document.createElement('span');mark.className='gallery-select-mark';mark.textContent=gallerySelection.has(String(item.id))?'✓':'';card.append(media,mark);
      if(isVideo){const badge=document.createElement('span');badge.className='gallery-play-badge';badge.textContent='▶';card.appendChild(badge)}
      if(galleryMeta.favourites.includes(String(item.id))){const fav=document.createElement('span');fav.className='gallery-fav-mark';fav.textContent='♥';card.appendChild(fav)}
      if(galleryItemName(item)!=='Untitled'){const cap=document.createElement('span');cap.textContent=galleryItemName(item);card.appendChild(cap)}
      gallerySelectCard(card,item);grid.appendChild(card);
    });
    updateGallerySelectionBar();
  }
  function gallerySheet(title,html){
    const back=document.getElementById('gallerySheetBackdrop'),h=document.getElementById('gallerySheetTitle'),body=document.getElementById('gallerySheetBody');
    if(!back||!body)return;h.textContent=title;body.innerHTML=html;back.classList.remove('hidden');
  }
  function closeGallerySheet(){document.getElementById('gallerySheetBackdrop')?.classList.add('hidden')}
  function galleryAlbumPicker(mode,ids){
    const chosen=galleryMeta.albums;
    gallerySheet(mode==='move'?'Move to album':'Copy to album','<p class="gallery-sheet-copy">'+(mode==='move'?'Choose where to move the selected items.':'Add another album without removing the current album.')+'</p><div class="gallery-album-options">'+chosen.map(a=>'<button type="button" data-gallery-target-album="'+escapeHtml(a.id)+'"><span>▧</span>'+escapeHtml(a.name)+'<i>›</i></button>').join('')+'</div><form id="galleryNewAlbumForm" class="gallery-new-album-form"><input name="name" maxlength="48" placeholder="Create a new album"><button type="submit">＋ Create</button></form><button type="button" class="gallery-sheet-cancel" data-gallery-sheet-cancel>Cancel</button>');
    document.querySelectorAll('[data-gallery-target-album]').forEach(b=>b.addEventListener('click',()=>applyGalleryAlbum(mode,ids,b.dataset.galleryTargetAlbum)));
    document.querySelector('[data-gallery-sheet-cancel]')?.addEventListener('click',closeGallerySheet);
    document.getElementById('galleryNewAlbumForm')?.addEventListener('submit',e=>{e.preventDefault();const name=e.currentTarget.elements.name.value.trim();if(!name)return;const album={id:'alb_'+Date.now().toString(36),name};galleryMeta.albums.push(album);saveGalleryMeta();applyGalleryAlbum(mode,ids,album.id)});
  }
  function applyGalleryAlbum(mode,ids,albumId){
    ids.forEach(id=>{const key=String(id),current=galleryAlbumIds(key);galleryMeta.assignments[key]=mode==='move'?[albumId]:[...new Set([...current,albumId])]});
    saveGalleryMeta();gallerySelection.clear();closeGallerySheet();renderGallery();galleryStatus((mode==='move'?'Moved ':'Copied ')+ids.length+' item(s) to album');
  }
  function createGalleryAlbum(){
    gallerySheet('Create album','<form id="galleryCreateAlbumForm" class="gallery-new-album-form gallery-create-album-form"><label>Album name</label><input name="name" maxlength="48" required placeholder="e.g. Travel, Family, Work"><button type="submit">Create album</button></form>');
    document.getElementById('galleryCreateAlbumForm')?.addEventListener('submit',e=>{e.preventDefault();const name=e.currentTarget.elements.name.value.trim();if(!name)return;galleryMeta.albums.push({id:'alb_'+Date.now().toString(36),name});saveGalleryMeta();closeGallerySheet();renderGallery();galleryStatus('Album created')});
  }
  async function shareGalleryItems(items){
    try{if(!navigator.share)throw new Error('Sharing unavailable');const files=[];for(let i=0;i<items.length;i++){const blob=await(await fetch(items[i].dataUrl)).blob();files.push(new File([blob],'media_'+(i+1)+'.'+((blob.type||'image/jpeg').split('/')[1]||'jpg'),{type:blob.type||'image/jpeg'}))}if(!navigator.canShare||navigator.canShare({files}))await navigator.share({files,title:"Shared from Sheesh's Phone"});else throw new Error('This device cannot share these files')}catch(e){galleryStatus(e?.message||'Could not share selected items.','warning')}
  }
  function selectedGalleryItems(){return galleryItems.filter(x=>gallerySelection.has(String(x.id)))}
  function softDeleteGallery(ids){ids.forEach(id=>{galleryMeta.trashed[String(id)]=Date.now();galleryMeta.favourites=galleryMeta.favourites.filter(x=>x!==String(id))});saveGalleryMeta();gallerySelection.clear();renderGallery();galleryStatus(ids.length+' item(s) moved to Recently deleted')}
  function permanentlyDeleteGallery(ids){
    if(!ids.length)return;galleryStatus('Permanently deleting…');
    tg.Serverless.call('gallery_delete',{ids:ids.map(Number)},(error,response)=>{
      const result=response?.result??response??error;if(error&&response!==undefined){galleryStatus(error.message||'Delete failed','error');return}
      const deleted=(result?.deleted||[]).map(String);galleryItems=galleryItems.filter(x=>!deleted.includes(String(x.id)));deleted.forEach(id=>delete galleryMeta.trashed[id]);saveGalleryMeta();gallerySelection.clear();renderGallery();galleryStatus(deleted.length+' item(s) permanently deleted'+(result?.failedCount?' · '+result.failedCount+' failed':''),result?.failedCount?'warning':'info');
    });
  }
  async function galleryPinHash(pin,salt){const data=new TextEncoder().encode(salt+':'+pin);const digest=await crypto.subtle.digest('SHA-256',data);return Array.from(new Uint8Array(digest)).map(x=>x.toString(16).padStart(2,'0')).join('')}
  function openGalleryTrashLock(){
    const lock=document.getElementById('galleryTrashLock'),pin=document.getElementById('galleryTrashPin'),confirmPin=document.getElementById('galleryTrashPinConfirm'),first=!galleryMeta.trashPinHash;
    pin.value='';confirmPin.value='';confirmPin.hidden=!first;pin.placeholder=first?'Create a 4–8 digit PIN':'Enter your Gallery PIN';
    document.getElementById('galleryTrashLockError').textContent=first?'Create a PIN to lock this view on this device.':'Enter your PIN to open Recently deleted.';
    document.getElementById('galleryTrashUnlock').textContent=first?'Set PIN':'Unlock';lock?.classList.remove('hidden');pin.focus();
  }
  document.getElementById('galleryTrashUnlock')?.addEventListener('click',async()=>{
    const pin=document.getElementById('galleryTrashPin').value.trim(),confirmPin=document.getElementById('galleryTrashPinConfirm').value.trim(),error=document.getElementById('galleryTrashLockError');
    if(!/^\d{4,8}$/.test(pin)){error.textContent='Use a 4–8 digit PIN.';return}
    if(!galleryMeta.trashPinHash){
      if(confirmPin!==pin){error.textContent='PINs do not match.';return}
      galleryMeta.trashPinSalt=Array.from(crypto.getRandomValues(new Uint8Array(16))).map(x=>x.toString(16).padStart(2,'0')).join('');
      galleryMeta.trashPinHash=await galleryPinHash(pin,galleryMeta.trashPinSalt);saveGalleryMeta();
    }else if(await galleryPinHash(pin,galleryMeta.trashPinSalt)!==galleryMeta.trashPinHash){error.textContent='Incorrect PIN.';return}
    document.getElementById('galleryTrashLock').classList.add('hidden');galleryMeta.albumId='__trash__';galleryMeta.tab='photos';gallerySelection.clear();renderGallery();
  });
  document.getElementById('galleryTrashCancel')?.addEventListener('click',()=>document.getElementById('galleryTrashLock').classList.add('hidden'));
  function showGalleryViewer(item){
    galleryViewerId=String(item.id);const viewer=document.getElementById('galleryViewer'),img=document.getElementById('galleryViewerImage'),video=document.getElementById('galleryViewerVideo'),cap=document.getElementById('galleryViewerCaption'),isVideo=galleryItemIsVideo(item);
    if(img){img.hidden=isVideo;img.style.display=isVideo?'none':'';if(!isVideo)img.src=item.dataUrl}
    if(video){video.hidden=!isVideo;video.style.display=isVideo?'':'none';if(isVideo){video.src=item.dataUrl;try{video.play?.()?.catch?.(()=>{})}catch(_){}}else{video.pause?.();video.removeAttribute('src');video.load?.()}}
    if(cap)cap.textContent=galleryItemName(item);document.getElementById('galleryViewerTitle').textContent=isVideo?'Video':'Photo';document.getElementById('galleryViewerDate').textContent=galleryDate(item).toLocaleString();document.getElementById('galleryViewerFavourite').textContent=galleryMeta.favourites.includes(String(item.id))?'♥':'♡';viewer?.classList.remove('hidden');
  }
  function hideGalleryViewer(){const video=document.getElementById('galleryViewerVideo');if(video){video.pause?.();video.removeAttribute('src');video.load?.()}document.getElementById('galleryViewer')?.classList.add('hidden');galleryViewerId=null}
  function galleryViewerItem(){return galleryItems.find(x=>String(x.id)===galleryViewerId)}
  document.getElementById('galleryViewerClose')?.addEventListener('click',hideGalleryViewer);
  document.getElementById('galleryViewer')?.addEventListener('click',e=>{if(e.target.id==='galleryViewer')hideGalleryViewer()});
  document.getElementById('galleryViewerFavourite')?.addEventListener('click',()=>{if(!galleryViewerId)return;const id=galleryViewerId;if(galleryMeta.favourites.includes(id))galleryMeta.favourites=galleryMeta.favourites.filter(x=>x!==id);else galleryMeta.favourites.push(id);saveGalleryMeta();document.getElementById('galleryViewerFavourite').textContent=galleryMeta.favourites.includes(id)?'♥':'♡';renderGallery()});
  document.getElementById('galleryViewerShare')?.addEventListener('click',()=>{const item=galleryViewerItem();if(item)shareGalleryItems([item])});
  document.getElementById('galleryViewerDelete')?.addEventListener('click',()=>{if(!galleryViewerId)return;const id=galleryViewerId;hideGalleryViewer();softDeleteGallery([id])});
  document.getElementById('galleryViewerMore')?.addEventListener('click',()=>{if(!galleryViewerId)return;gallerySheet('Photo options','<div class="gallery-settings-options"><button type="button" data-gallery-viewer-action="move">Move to album</button><button type="button" data-gallery-viewer-action="copy">Copy to album</button><button type="button" data-gallery-viewer-action="rename">Rename</button><button type="button" data-gallery-viewer-action="details">View details</button></div>')});
  document.getElementById('galleryViewerEdit')?.addEventListener('click',()=>openGalleryEditor(galleryViewerItem()));
  function openGalleryEditor(item){
    if(!item)return;if(galleryItemIsVideo(item)){galleryStatus('Video editing is not available yet.','warning');return}
    gallerySheet('Edit photo','<div class="gallery-editor"><div class="gallery-editor-preview"><img id="galleryEditorPreview" src="'+item.dataUrl+'" alt="Edit preview"></div><div class="gallery-editor-tools"><button type="button" data-gallery-editor-filter="none" class="active">Original</button><button type="button" data-gallery-editor-filter="grayscale(1)">Mono</button><button type="button" data-gallery-editor-filter="sepia(.65) saturate(1.25)">Warm</button><button type="button" data-gallery-editor-filter="contrast(1.25) saturate(1.2)">Pop</button><button type="button" data-gallery-editor-filter="saturate(.65) hue-rotate(18deg)">Fade</button></div><div class="gallery-editor-tools"><button type="button" id="galleryEditorRotate">↻ Rotate</button><label>Brightness <input type="range" id="galleryEditorBrightness" min="60" max="150" value="100"></label></div><input id="galleryEditorText" maxlength="80" placeholder="Add text (optional)"><button type="button" class="gallery-editor-save" id="galleryEditorSave">Save edited copy</button></div>');
    const body=document.getElementById('gallerySheetBody'),preview=body.querySelector('#galleryEditorPreview');let filter='none',rotation=0,brightness=100;
    body.querySelectorAll('[data-gallery-editor-filter]').forEach(b=>b.addEventListener('click',()=>{filter=b.dataset.galleryEditorFilter;body.querySelectorAll('[data-gallery-editor-filter]').forEach(x=>x.classList.toggle('active',x===b));preview.style.filter=(filter==='none'?'':filter+' ')+'brightness('+brightness+'%)'}));
    body.querySelector('#galleryEditorRotate').addEventListener('click',()=>{rotation=(rotation+90)%360;preview.style.transform='rotate('+rotation+'deg)'});
    body.querySelector('#galleryEditorBrightness').addEventListener('input',e=>{brightness=Number(e.target.value);preview.style.filter=filter+' brightness('+brightness+'%)'});
    body.querySelector('#galleryEditorSave').addEventListener('click',async()=>{const button=body.querySelector('#galleryEditorSave');button.disabled=true;button.textContent='Saving…';try{const image=new Image();image.src=item.dataUrl;await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=reject});const scale=Math.min(1,4096/Math.max(image.naturalWidth,image.naturalHeight)),w=Math.max(1,Math.round(image.naturalWidth*scale)),h=Math.max(1,Math.round(image.naturalHeight*scale)),canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');canvas.width=rotation%180?h:w;canvas.height=rotation%180?w:h;ctx.save();ctx.translate(canvas.width/2,canvas.height/2);ctx.rotate(rotation*Math.PI/180);ctx.filter=(filter==='none'?'':filter+' ')+'brightness('+brightness+'%)';ctx.drawImage(image,-w/2,-h/2,w,h);ctx.restore();const textValue=body.querySelector('#galleryEditorText').value.trim();if(textValue){ctx.save();ctx.font='bold '+Math.max(18,Math.round(canvas.width*.045))+'px sans-serif';ctx.textAlign='center';ctx.lineWidth=4;ctx.strokeStyle='#000b';ctx.fillStyle='#fff';ctx.strokeText(textValue,canvas.width/2,canvas.height- Math.max(24,canvas.height*.06));ctx.fillText(textValue,canvas.width/2,canvas.height-Math.max(24,canvas.height*.06));ctx.restore()}const dataUrl=canvas.toDataURL('image/jpeg',.92),res=await window.SheeshPlatform?.importGalleryDataUrls?.([dataUrl]);if(!res?.imported)throw new Error(res?.errors?.[0]||'This build cannot save an edited copy');closeGallerySheet();await loadGallery();galleryStatus('Edited copy saved to Gallery','success')}catch(error){button.disabled=false;button.textContent='Save edited copy';galleryStatus(error?.message||'Could not save edited photo','error')}});
  }
  document.getElementById('gallerySelectionCancel')?.addEventListener('click',()=>{gallerySelection.clear();renderGallery()});
  document.getElementById('gallerySelectionShare')?.addEventListener('click',()=>shareGalleryItems(selectedGalleryItems()));
  document.getElementById('gallerySelectionMove')?.addEventListener('click',()=>{const ids=[...gallerySelection];if(galleryMeta.albumId==='__trash__'){ids.forEach(id=>delete galleryMeta.trashed[String(id)]);gallerySelection.clear();saveGalleryMeta();renderGallery();galleryStatus('Selected items restored')}else galleryAlbumPicker('move',ids)});
  document.getElementById('gallerySelectionCopy')?.addEventListener('click',()=>galleryAlbumPicker('copy',[...gallerySelection]));
  document.getElementById('gallerySelectionDelete')?.addEventListener('click',()=>{const ids=[...gallerySelection];if(galleryMeta.albumId==='__trash__'){if(confirm('Permanently delete selected items? This cannot be undone.'))permanentlyDeleteGallery(ids)}else softDeleteGallery(ids)});
  document.querySelectorAll('[data-gallery-tab]').forEach(b=>b.addEventListener('click',()=>{galleryMeta.tab=b.dataset.galleryTab;galleryMeta.albumId='all';gallerySelection.clear();saveGalleryMeta();renderGallery()}));
  document.getElementById('gallerySubnav')?.addEventListener('click',e=>{const b=e.target.closest('[data-gallery-filter]');if(!b)return;galleryMeta.filter=b.dataset.galleryFilter;document.querySelectorAll('[data-gallery-filter]').forEach(x=>x.classList.toggle('active',x===b));renderGallery()});
  document.getElementById('galleryAlbumStrip')?.addEventListener('click',e=>{const b=e.target.closest('[data-gallery-album-filter]');if(!b)return;galleryMeta.albumId=b.dataset.galleryAlbumFilter;renderGallery()});
  document.getElementById('galleryAlbums')?.addEventListener('click',e=>{if(e.target.closest('[data-gallery-create-album]')){createGalleryAlbum();return}if(e.target.closest('[data-gallery-trash-open]')){openGalleryTrashLock();return}const manage=e.target.closest('[data-gallery-album-manage]');if(manage){const id=manage.dataset.galleryAlbumManage,album=galleryMeta.albums.find(x=>x.id===id);if(!album)return;gallerySheet('Manage album','<div class="gallery-settings-options"><button type="button" data-gallery-album-action="rename" data-album-id="'+escapeHtml(id)+'">Rename album</button><button type="button" data-gallery-album-action="delete" data-album-id="'+escapeHtml(id)+'">Delete album</button></div>');return}const smart=e.target.closest('[data-gallery-smart-album]');if(smart){galleryMeta.albumId=smart.dataset.gallerySmartAlbum;galleryMeta.filter='all';galleryMeta.tab='photos';renderGallery();return}const b=e.target.closest('[data-gallery-album-open]');if(b){galleryMeta.albumId=b.dataset.galleryAlbumOpen;galleryMeta.tab='photos';renderGallery()}});
  document.getElementById('galleryMenuToggle')?.addEventListener('click',()=>document.getElementById('galleryMenu')?.classList.toggle('hidden'));
  document.getElementById('galleryMenu')?.addEventListener('click',e=>{
    const b=e.target.closest('[data-gallery-menu]');if(!b)return;const menu=document.getElementById('galleryMenu');menu.classList.add('hidden');
    if(b.dataset.galleryMenu==='view')gallerySheet('View mode','<div class="gallery-view-mode-options"><button type="button" data-gallery-view-mode="grid" class="'+(galleryMeta.viewMode==='grid'?'active':'')+'"><i>▦</i>Grid</button><button type="button" data-gallery-view-mode="list" class="'+(galleryMeta.viewMode==='list'?'active':'')+'"><i>☷</i>List</button><button type="button" data-gallery-view-mode="compact" class="'+(galleryMeta.viewMode==='compact'?'active':'')+'"><i>▤</i>Compact</button></div>')
    if(b.dataset.galleryMenu==='sort')gallerySheet('Sort by','<div class="gallery-settings-options">'+[['newest','Newest first'],['oldest','Oldest first'],['name','Name']].map(([v,l])=>'<button type="button" data-gallery-sort="'+v+'">'+(galleryMeta.sort===v?'✓ ':'')+l+'</button>').join('')+'</div>')
    if(b.dataset.galleryMenu==='filter')gallerySheet('Filter media','<div class="gallery-settings-options">'+[['all','All media'],['photos','Photos only'],['videos','Videos only'],['favourites','Favourites']].map(([v,l])=>'<button type="button" data-gallery-set-filter="'+v+'">'+l+'</button>').join('')+'</div>');
    if(b.dataset.galleryMenu==='settings')gallerySheet('Gallery settings','<div class="gallery-settings-options"><button type="button" data-gallery-setting="view">Change view mode</button><button type="button" data-gallery-setting="sort">Change sort order</button><button type="button" data-gallery-setting="pin">Change Recently Deleted PIN</button><button type="button" data-gallery-setting="reset">Reset Gallery filters</button><p class="gallery-settings-note">Album organization, favourites and Recently deleted are saved on this device. The PIN gates the Recently deleted screen; it does not encrypt the original media.</p></div>');
    if(b.dataset.galleryMenu==='sync')loadGallery();
  });
  document.getElementById('gallerySheetBody')?.addEventListener('click',e=>{
    const viewMode=e.target.closest('[data-gallery-view-mode]');if(viewMode){galleryMeta.viewMode=viewMode.dataset.galleryViewMode;saveGalleryMeta();closeGallerySheet();renderGallery();return}
    const sort=e.target.closest('[data-gallery-sort]');if(sort){galleryMeta.sort=sort.dataset.gallerySort;saveGalleryMeta();closeGallerySheet();renderGallery();return}
    const filter=e.target.closest('[data-gallery-set-filter]');if(filter){galleryMeta.filter=filter.dataset.gallerySetFilter;saveGalleryMeta();closeGallerySheet();renderGallery();return}
    const viewerAction=e.target.closest('[data-gallery-viewer-action]');if(viewerAction){const id=galleryViewerId,item=galleryViewerItem();if(viewerAction.dataset.galleryViewerAction==='move'||viewerAction.dataset.galleryViewerAction==='copy'){closeGallerySheet();galleryAlbumPicker(viewerAction.dataset.galleryViewerAction,[id])}else if(item&&viewerAction.dataset.galleryViewerAction==='rename'){const name=prompt('Rename media',galleryItemName(item));if(name&&name.trim()){galleryMeta.names=galleryMeta.names||{};galleryMeta.names[String(item.id)]=name.trim();saveGalleryMeta();closeGallerySheet();document.getElementById('galleryViewerCaption').textContent=name.trim();renderGallery()}}else if(item){gallerySheet('Photo details','<div class="gallery-photo-details"><b>'+escapeHtml(galleryItemName(item))+'</b><span>'+galleryDate(item).toLocaleString()+'</span><span>'+escapeHtml(item.mimeType||'Image')+'</span><span>'+Math.round((item.dataUrl.length||0)*.75/1024)+' KB (approx.)</span></div>')}return}const albumAction=e.target.closest('[data-gallery-album-action]');if(albumAction){const id=albumAction.dataset.albumId,album=galleryMeta.albums.find(x=>x.id===id);if(!album)return;if(albumAction.dataset.galleryAlbumAction==='rename'){const name=prompt('Rename album',album.name);if(name&&name.trim())album.name=name.trim()}else if(albumAction.dataset.galleryAlbumAction==='delete'){if(!confirm('Delete this album? Photos will stay in your Gallery.'))return;galleryMeta.albums=galleryMeta.albums.filter(x=>x.id!==id);Object.keys(galleryMeta.assignments).forEach(key=>galleryMeta.assignments[key]=galleryAlbumIds(key).filter(x=>x!==id));if(galleryMeta.albumId===id)galleryMeta.albumId='all'}saveGalleryMeta();closeGallerySheet();renderGallery();return}const setting=e.target.closest('[data-gallery-setting]');if(!setting)return;
    if(setting.dataset.gallerySetting==='view'){galleryMeta.viewMode=galleryMeta.viewMode==='grid'?'list':galleryMeta.viewMode==='list'?'compact':'grid';saveGalleryMeta();closeGallerySheet();renderGallery()}
    if(setting.dataset.gallerySetting==='sort'){gallerySheet('Sort by','<div class="gallery-settings-options">'+[['newest','Newest first'],['oldest','Oldest first'],['name','Name']].map(([v,l])=>'<button type="button" data-gallery-sort="'+v+'">'+(galleryMeta.sort===v?'✓ ':'')+l+'</button>').join('')+'</div>')}
    if(setting.dataset.gallerySetting==='pin'){closeGallerySheet();(async()=>{if(galleryMeta.trashPinHash){const current=prompt('Enter your current Gallery PIN');if(current===null)return;if(await galleryPinHash(String(current),galleryMeta.trashPinSalt)!==galleryMeta.trashPinHash){galleryStatus('Incorrect current PIN.','error');return}}galleryMeta.trashPinHash='';galleryMeta.trashPinSalt='';saveGalleryMeta();openGalleryTrashLock()})()}
    if(setting.dataset.gallerySetting==='reset'){galleryMeta.filter='all';galleryMeta.sort='newest';galleryMeta.viewMode='grid';galleryMeta.albumId='all';saveGalleryMeta();closeGallerySheet();renderGallery()}
  });
  document.getElementById('gallerySheetClose')?.addEventListener('click',closeGallerySheet);
  document.getElementById('gallerySheetBackdrop')?.addEventListener('click',e=>{if(e.target.id==='gallerySheetBackdrop')closeGallerySheet()});
  document.getElementById('gallerySearchToggle')?.addEventListener('click',()=>{document.getElementById('gallerySearchWrap')?.classList.toggle('hidden');document.getElementById('gallerySearch')?.focus()});
  document.getElementById('gallerySearchClose')?.addEventListener('click',()=>{document.getElementById('gallerySearchWrap')?.classList.add('hidden');document.getElementById('gallerySearch').value='';renderGallery()});
  document.getElementById('gallerySearch')?.addEventListener('input',renderGallery);
  function loadGallery(append=false){
    if(galleryBusy)return;
    if(!tg?.Serverless?.call){galleryStatus('Open Shytphone inside Telegram to connect storage.','warning');return}
    galleryBusy=true;const sync=document.getElementById('gallerySync');if(sync)sync.classList.add('is-loading');galleryStatus('Syncing your Gallery…');
    let settled=false;const finish=()=>{galleryBusy=false;if(sync)sync.classList.remove('is-loading')};
    const timeoutId=setTimeout(()=>{if(settled)return;settled=true;finish();galleryStatus('Gallery timed out. Check the storage channel connection and tap sync to retry.','error')},20000);
    try{tg.Serverless.call('gallery',{offset:append?galleryNextOffset:0},(error,response)=>{
      if(settled)return;settled=true;clearTimeout(timeoutId);finish();
      if(response===undefined){if(error instanceof Error||(error&&(error.message||error.error))){galleryStatus(error.message||error.error||'Gallery request failed','error');return}response=error;error=null}
      if(error){galleryStatus(error.message||String(error),'error');return}
      let result=response?.result??response;
      for(let depth=0;depth<6&&result&&!Array.isArray(result.items);depth++){if(typeof result==='string'){try{result=JSON.parse(result);continue}catch(_){break}}if(result.error||result.ok===false){galleryStatus(String(result.error||result.message||'Gallery request failed'),'error');return}const next=result.data??result.result??result.response??result.body??result.payload;if(next===undefined||next===result)break;result=next}
      if(result?.error||!Array.isArray(result?.items)){galleryStatus('Gallery response format unexpected. Tap sync to retry.','error');return}
      const usable=u=>typeof u==='string'&&(u.startsWith('data:image/')||u.startsWith('data:video/')||u.startsWith('/_capacitor_file_')||u.startsWith('http://localhost/_capacitor_file_')||u.startsWith('https://localhost/_capacitor_file_')||u.startsWith('capacitor://localhost/_capacitor_file_')||u.startsWith('blob:'));
      const incoming=result.items.filter(x=>x&&usable(x.dataUrl));galleryItems=append?[...galleryItems,...incoming.filter(x=>!galleryItems.some(y=>y.id===x.id))]:incoming;
      galleryNextOffset=Number.isSafeInteger(result.nextOffset)?result.nextOffset:null;document.getElementById('galleryMore')?.classList.toggle('hidden',galleryNextOffset===null);galleryLoaded=true;renderGallery();
      const videos=galleryItems.filter(galleryItemIsVideo).length,photos=galleryItems.length-videos;
      const summary=!galleryItems.length?'No media yet':videos?galleryItems.length+' items loaded · '+videos+(videos===1?' video':' videos'):photos+(photos===1?' photo':' photos')+' loaded';
      galleryStatus(summary+(result.failedCount?' · '+result.failedCount+' could not load':''),result.failedCount?'warning':'info');
    })}catch(error){if(!settled){settled=true;clearTimeout(timeoutId);finish()}galleryStatus(error?.message||'Gallery request failed.','error')}
  }
  document.getElementById('gallerySync')?.addEventListener('click',()=>loadGallery());
  const runGalleryImport=async()=>{if(!window.SheeshPlatform?.importGalleryPhotos){galleryStatus('Import is not available on this device.','warning');return}galleryStatus('Opening photo picker…');try{const res=await window.SheeshPlatform.importGalleryPhotos();if(res?.cancelled){galleryStatus('Import cancelled.');return}await loadGallery();if(res?.imported)galleryStatus('Imported '+res.imported+' items')}catch(error){galleryStatus(error?.message||'Could not import media.','error')}};
  document.getElementById('galleryImport')?.addEventListener('click',runGalleryImport);document.getElementById('galleryImportEmpty')?.addEventListener('click',runGalleryImport);document.getElementById('galleryBottomAdd')?.addEventListener('click',()=>galleryMeta.tab==='albums'?createGalleryAlbum():runGalleryImport());
  document.getElementById('galleryMore')?.addEventListener('click',()=>{if(galleryNextOffset!==null)loadGallery(true)});
  document.getElementById('galleryViewer')?.addEventListener('contextmenu',e=>e.preventDefault());
  document.getElementById('galleryViewer')?.addEventListener('click',e=>{const v=document.getElementById('galleryViewerVideo');if(v&&!v.hidden&&e.target===v){if(v.paused){try{v.play?.()?.catch?.(()=>{})}catch(_){}}else v.pause?.()}});
  const PHONE_UI_KEY='shytphone-phone-ui-v1';
  let phoneUi={theme:'dark'};
  try{phoneUi={...phoneUi,...JSON.parse(scopedStorage.getItem(PHONE_UI_KEY)||'{}')}}catch(_){}
  function applyPhoneUi(){
    const theme=phoneUi.theme==='light'?'light':'dark';
    document.documentElement.dataset.theme=theme;document.body.dataset.theme=theme;
    window.SheeshPlatform?.syncThemeWithNative?.(theme);
  }
  function savePhoneUi(){scopedStorage.setItem(PHONE_UI_KEY,JSON.stringify(phoneUi));applyPhoneUi();renderPhoneSettings()}
  /**
   * The report this device actually produced, or null.
   *
   * window.RumiAi only holds a report once the diagnostics screen has been
   * opened in this session, and this card is rendered on a cold start too — so
   * reading it alone told a device that had passed the gate twice that it was
   * "Not verified yet". The persisted copy is the one that survives a restart.
   */
  async function gateReport(ai){
    const live=window.RumiAi?.report?.();
    if(live&&live.phases)return live;
    try{
      const stored=await ai.getAcceptanceReport();
      if(stored&&stored.ok!==false&&stored.phases)return stored;
    }catch(_){}
    return live||null;
  }

  /**
   * What passing meant for the plan that ran.
   *
   * The offline plan has no download or checksum phase at all, so the single
   * wording used for both described phases that never executed. A report says
   * what it ran; the card should not claim more than that.
   */
  function gatePassedText(report){
    const names=(report.phases||[]).map(p=>p&&p.name).filter(Boolean);
    return names.includes('offline_assertion')
      ?'Acceptance gate PASSED offline on this device: the network was confirmed down, the CPU engine initialized, the model replied, a validated tool call was executed and answered, and resources were released cleanly.'
      :'Acceptance gate PASSED on this device: download, checksum, CPU engine init, conversation, validated tool call and clean resource release all succeeded.';
  }

  // Rumi Local AI card, in the Companion settings tab.
  // Deliberately independent of renderRumiNativeSettings(), which returns early
  // when the floating-overlay API is absent: the AI screen must open either way.
  async function renderRumiAiCard(){
    const card=document.getElementById('rumiAiCard');
    if(!card)return;
    const openBtn=document.getElementById('rumiAiOpenBtn');
    const gateBtn=document.getElementById('rumiAiGateBtn');
    const statusEl=document.getElementById('rumiAiStatus');
    const noteEl=document.getElementById('rumiAiNote');
    const ai=window.SheeshPlatform?.rumiAi;
    if(openBtn)openBtn.onclick=()=>{if(window.ShytphoneOpenApp){window.ShytphoneOpenApp('orbiAi');setTimeout(()=>window.RumiAiHub?.show?.('model'),0)}else window.RumiAi?.open?.()};
    if(gateBtn)gateBtn.onclick=async()=>{
      if(!window.confirm('The acceptance test runs for several minutes and needs about 2.6 GB of model storage. Continue?'))return;
      if(window.ShytphoneOpenApp){window.ShytphoneOpenApp('orbiAi');setTimeout(()=>window.RumiAiHub?.show?.('model'),0)}
      gateBtn.disabled=true;
      try{await window.RumiAi?.refresh?.();await ai?.runAcceptanceTest({offline:false})}catch(_){}
      gateBtn.disabled=false;
    };
    if(!ai||!ai.isSupported()){
      if(openBtn)openBtn.disabled=true;
      if(gateBtn)gateBtn.disabled=true;
      if(statusEl)statusEl.textContent='Local AI is only available in the Android APK build that ships the RumiAi module.';
      return;
    }
    let status=null,support=null;
    try{status=await ai.getStatus()}catch(_){}
    try{support=await ai.isAvailable()}catch(_){}
    if(statusEl&&status?.ok){
      const have=Number(status.modelBytesOnDisk||0),need=Number(status.expectedBytes||0);
      const complete=need>0&&have>=need;
      statusEl.textContent=`LiteRT-LM ${status.runtimeVersion||'?'} · ${status.backend||'CPU'} backend · `+
        (complete?`model present (${Math.round(have/(1024*1024))} MiB, checksum-verified)`
                 :`model not downloaded (${Math.round(have/(1024*1024))} MiB of ${Math.round(need/(1024*1024))} MiB)`) +
        ` · ${Number(status.availableBytes||0)/(1024*1024*1024).toFixed?.(1)||0} GB free`;
    }
    if(noteEl){
      if(support&&support.supported===false){
        noteEl.textContent=`Unsupported on this device: ${support.reason||'unknown reason'}. The native library for the pinned runtime cannot load on this ABI, so the model is not offered for download.`;
        if(openBtn)openBtn.disabled=false;
        if(gateBtn)gateBtn.disabled=true;
      }else{
        const report=await gateReport(ai);
        noteEl.textContent=report?.restoredFromBackup
          ?'The stored report was restored from a backup: it did not run on this device, so local AI is still unverified here.'
          :report
          ?(report.passed
            ?gatePassedText(report)
            :'Acceptance gate DID NOT PASS on this device. Open diagnostics for the phase-by-phase report — the CPU path is the only supported one and GPU acceleration is not claimed.')
          :'Not verified yet: a passing build is not proof that on-device inference works. The acceptance gate must report PASSED on this device first.';
      }
    }
  }
  window.addEventListener('rumi-home:settings-open',()=>{renderRumiAiCard().catch(()=>{})});

  async function renderRumiNativeSettings(){
    const rumiApi=window.SheeshPlatform?.rumiOverlay;
    const toggle=document.getElementById('rumiNativeToggle');
    const statusEl=document.getElementById('rumiNativeStatus');
    const permEl=document.getElementById('rumiPermStatus');
    const permBtn=document.getElementById('rumiPermBtn');
    const appInfoBtn=document.getElementById('rumiAppInfoBtn');
    const hideBtn=document.getElementById('rumiNativeHideBtn');
    const resetBtn=document.getElementById('rumiNativeResetBtn');
    const sizeInput=document.getElementById('rumiNativeSize');
    const sizeVal=document.getElementById('rumiNativeSizeVal');
    const sizePreviewArt=document.getElementById('rumiNativeSizePreview');
    const opInput=document.getElementById('rumiNativeOpacity');
    const opVal=document.getElementById('rumiNativeOpacityVal');
    const controlsWrap=document.getElementById('rumiNativeControls');
    const ctxGeneralCard=document.getElementById('rumiContextGeneralCard');
    const actCard=document.getElementById('rumiActivityCard');
    const profCard=document.getElementById('rumiProfilesCard');
    const toolkitCard=document.getElementById('rumiToolkitCard');
    const permCard=document.getElementById('rumiPermissionsCard');
    const privacySummary=document.getElementById('rumiPrivacySummary');
    if(!toggle||!rumiApi)return;
    if(!rumiApi.isSupported()){
      toggle.classList.remove('is-on');toggle.setAttribute('aria-checked','false');toggle.disabled=true;
      if(statusEl)statusEl.textContent='System-wide floating overlay is only available in the Android APK build.';
      if(permEl)permEl.textContent='Using in-app companion inside browser preview.';
      [controlsWrap,ctxGeneralCard,actCard,profCard,toolkitCard,permCard].forEach(c=>{c?.querySelectorAll('button,input,select').forEach(el=>{el.disabled=true})});
      const profList=document.getElementById('rumiProfileList');
      if(profList)profList.innerHTML='<small>App personality profiles are configurable in the Android APK build.</small>';
      const tkList=document.getElementById('rumiToolkitSlotList');
      if(tkList)tkList.innerHTML='<small>Long-press quick actions (Screenshot, To-do, Hide, Pat, Note and Quick action) are active in the Android APK build.</small>';
      return;
    }
    const st=await rumiApi.getStatus();
    const running=!!st.running;
    const canDraw=!!st.canDrawOverlays;
    const hidden=!!st.hidden;
    const cfg=st.settings||{};
    const setSwitch=(el,on)=>{if(!el)return;el.classList.toggle('is-on',!!on);el.setAttribute('aria-checked',String(!!on));el.disabled=false};

    toggle.disabled=false;
    toggle.classList.toggle('is-on',running);
    toggle.setAttribute('aria-checked',String(running));
    if(statusEl){
      statusEl.textContent=running?(hidden?'Paused (hidden) — tap Show overlay when ready':'Active — the same Rumi floats here and over your other apps'):(canDraw?'Ready — turn this on to float Rumi everywhere':'Needs "Display over other apps" permission first');
    }
    if(permEl){
      permEl.textContent=canDraw?'Overlay permission granted (one Rumi everywhere: inside Sheesh\'s Phone and over other apps).':'Overlay permission not granted yet. If greyed out on Android 13+, tap App Info → ⋮ → Allow restricted settings.';
    }
    if(permBtn){
      permBtn.textContent=canDraw?'Overlay permission (Granted)':'Grant overlay permission';
      permBtn.onclick=async()=>{await rumiApi.openOverlaySettings()};
    }
    if(appInfoBtn){
      appInfoBtn.onclick=async()=>{await rumiApi.openAppInfo?.()};
    }
    if(hideBtn){
      hideBtn.disabled=!running;
      hideBtn.textContent=hidden?'Show overlay':'Hide overlay';
      hideBtn.onclick=async()=>{await rumiApi.setHidden(!hidden);renderRumiNativeSettings()};
    }
    if(resetBtn){
      resetBtn.disabled=!canDraw;
      resetBtn.onclick=async()=>{await rumiApi.resetPosition();renderRumiNativeSettings()};
    }
    if(sizeInput&&sizeVal){
      const dp=Number(st.sizeDp)||88;
      sizeInput.value=String(dp);sizeVal.textContent=dp+' dp';
      if(sizePreviewArt){sizePreviewArt.innerHTML=window.SheeshMascot?.avatarSvg?.()||window.ShytCompanionArt?.svg?.()||'♡';sizePreviewArt.style.width=dp+'px';sizePreviewArt.style.height=dp+'px'}
      sizeInput.oninput=()=>{const nextSize=Number(sizeInput.value);sizeVal.textContent=nextSize+' dp';rumiApi.updateConfig({sizeDp:nextSize}).catch(()=>{})};
      sizeInput.onchange=async()=>{await rumiApi.updateConfig({sizeDp:Number(sizeInput.value)});renderRumiNativeSettings()};
    }
    if(opInput&&opVal){
      const pct=Math.round((Number(st.opacity)||1)*100);
      opInput.value=String(pct);opVal.textContent=pct+'%';
      opInput.oninput=()=>{opVal.textContent=opInput.value+'%';rumiApi.updateConfig({opacity:Number(opInput.value)/100}).catch(()=>{})};
      opInput.onchange=async()=>{await rumiApi.updateConfig({opacity:Number(opInput.value)/100});renderRumiNativeSettings()};
    }
    toggle.onclick=async()=>{
      if(running){
        await rumiApi.stopFloating();
      }else{
        if(!canDraw){
          if(permEl)permEl.textContent='Please allow "Display over other apps" in Android Settings, then return here.';
          await rumiApi.openOverlaySettings();
          return;
        }
        try{await rumiApi.requestNotificationPermission()}catch(_){}
        await rumiApi.startFloating();
      }
      renderRumiNativeSettings();
    };

    // Context 2.0 General & Activity controls
    const liveEl=document.getElementById('rumiLiveContextText');
    if(liveEl){
      const extra=[st.mediaPlaying?(st.mediaKind==='video'?'Watching video':'Music playing'):null,st.foregroundLabel||null].filter(Boolean).join(' · ');
      liveEl.textContent='Live state: '+(st.contextState||'IDLE')+(extra?' ('+extra+')':'')+' · On-device only';
    }
    const ctxEnabledBtn=document.getElementById('rumiCtxEnabled');
    const quietBtn=document.getElementById('rumiGlobalQuiet');
    const battBtn=document.getElementById('rumiBatteryFriendly');
    setSwitch(ctxEnabledBtn,cfg.contextAwarenessEnabled!==false);
    setSwitch(quietBtn,!!cfg.globalQuietMode);
    setSwitch(battBtn,!!cfg.batteryFriendlyMode);
    if(ctxEnabledBtn)ctxEnabledBtn.onclick=async()=>{await rumiApi.updateContextSettings({contextAwarenessEnabled:!(cfg.contextAwarenessEnabled!==false)});renderRumiNativeSettings()};
    if(quietBtn)quietBtn.onclick=async()=>{await rumiApi.updateContextSettings({globalQuietMode:!cfg.globalQuietMode});renderRumiNativeSettings()};
    if(battBtn)battBtn.onclick=async()=>{await rumiApi.updateContextSettings({batteryFriendlyMode:!cfg.batteryFriendlyMode});renderRumiNativeSettings()};

    document.querySelectorAll('[data-rumi-intensity]').forEach(btn=>{
      const cur=cfg.animationIntensity||'normal';
      btn.disabled=false;
      btn.classList.toggle('is-on',btn.dataset.rumiIntensity===cur);
      btn.onclick=async()=>{await rumiApi.updateContextSettings({animationIntensity:btn.dataset.rumiIntensity});renderRumiNativeSettings()};
    });

    const fillHours=(selEl,selected)=>{
      if(!selEl)return;
      selEl.disabled=false;
      if(!selEl.options.length){
        for(let h=0;h<24;h++){const o=document.createElement('option');o.value=String(h);o.textContent=String(h).padStart(2,'0')+':00';selEl.appendChild(o);}
      }
      selEl.value=String(selected);
    };
    const qsEl=document.getElementById('rumiQuietStart'),qeEl=document.getElementById('rumiQuietEnd');
    fillHours(qsEl,Number.isFinite(Number(cfg.quietStartHour))?Number(cfg.quietStartHour):23);
    fillHours(qeEl,Number.isFinite(Number(cfg.quietEndHour))?Number(cfg.quietEndHour):6);
    if(qsEl)qsEl.onchange=async()=>{await rumiApi.updateContextSettings({quietStartHour:Number(qsEl.value)});renderRumiNativeSettings()};
    if(qeEl)qeEl.onchange=async()=>{await rumiApi.updateContextSettings({quietEndHour:Number(qeEl.value)});renderRumiNativeSettings()};

    document.querySelectorAll('[data-rumi-act]').forEach(btn=>{
      const key=btn.dataset.rumiAct;
      const on=cfg[key]!==false;
      setSwitch(btn,on);
      btn.onclick=async()=>{await rumiApi.updateContextSettings({[key]:!on});renderRumiNativeSettings()};
    });

    // Optional Android context permissions
    const notifBadge=document.getElementById('rumiPermNotifBadge');
    const usageBadge=document.getElementById('rumiPermUsageBadge');
    const a11yBadge=document.getElementById('rumiPermA11yBadge');
    const adminBadge=document.getElementById('rumiPermDeviceAdminBadge');
    const setBadge=(el,ok)=>{if(!el)return;el.textContent=ok?'Enabled':'Off (optional)';el.classList.toggle('ok',!!ok)};
    setBadge(notifBadge,st.notificationListenerGranted);
    setBadge(usageBadge,st.usageAccessGranted);
    setBadge(a11yBadge,st.accessibilityGranted);
    setBadge(adminBadge,st.deviceAdminGranted);
    const openNotifBtn=document.getElementById('rumiOpenNotifListenerBtn');
    const openUsageBtn=document.getElementById('rumiOpenUsageAccessBtn');
    const openA11yBtn=document.getElementById('rumiOpenA11yBtn');
    const openAdminBtn=document.getElementById('rumiOpenDeviceAdminBtn');
    if(openNotifBtn){openNotifBtn.disabled=false;openNotifBtn.onclick=async()=>{await rumiApi.openNotificationListenerSettings()}}
    if(openUsageBtn){openUsageBtn.disabled=false;openUsageBtn.onclick=async()=>{await rumiApi.openUsageAccessSettings()}}
    if(openA11yBtn){openA11yBtn.disabled=false;openA11yBtn.onclick=async()=>{await rumiApi.openAccessibilitySettings()}}
    if(openAdminBtn){openAdminBtn.disabled=false;openAdminBtn.onclick=async()=>{await rumiApi.openDeviceAdminSettings?.()}}

    if(privacySummary){
      const activeSignals=[
        canDraw?'Overlay':null,
        st.notificationListenerGranted?'MediaSession & Ping':'AudioManager fallback',
        st.usageAccessGranted?'App category':'No app-usage access',
        st.accessibilityGranted?'Focus-only typing':'In-app focus fallback',
        'Battery & local time'
      ].filter(Boolean).join(' · ');
      privacySummary.innerHTML=
        '<div><b>Active signals:</b> '+escapeHtml(activeSignals)+'</div>'+
        '<div><b>Processed locally:</b> Playback state/metadata, foreground app category, text-field focus boolean, battery/charging state, and local clock.</div>'+
        '<div><b>Never collected:</b> Typed text, passwords, messages, notification bodies, screenshots, screen video, or microphone audio.</div>';
    }

    // App personality profiles
    const profList=document.getElementById('rumiProfileList');
    if(profList){
      const profRes=await rumiApi.getAppProfiles();
      const profiles=Array.isArray(profRes?.profiles)?profRes.profiles:[];
      profList.innerHTML='';
      const cats=['MUSIC','VIDEO','MESSAGING','SOCIAL','BROWSER','READING','GAMING','PRODUCTIVITY','OTHER'];
      const behs=[['auto','Auto'],['dance','Dance'],['watch','Popcorn'],['peek','Peek'],['read','Read'],['cheer','Cheer'],['quiet','Quiet']];
      profiles.forEach(p=>{
        const row=document.createElement('div');row.className='rumi-profile-row';
        const top=document.createElement('div');top.className='rumi-profile-top';
        const titleBox=document.createElement('div');
        const nameEl=document.createElement('strong');nameEl.textContent=p.label||p.packageName;
        const pkgEl=document.createElement('small');pkgEl.textContent=p.packageName;
        titleBox.append(nameEl,pkgEl);
        const enBtn=document.createElement('button');enBtn.type='button';enBtn.className='settings-toggle'+(p.enabled!==false?' is-on':'');
        enBtn.setAttribute('role','switch');enBtn.setAttribute('aria-checked',String(p.enabled!==false));enBtn.innerHTML='<span></span>';
        enBtn.onclick=async()=>{await rumiApi.saveAppProfile({...p,enabled:p.enabled===false});renderRumiNativeSettings()};
        top.append(titleBox,enBtn);

        const ctrls=document.createElement('div');ctrls.className='rumi-profile-controls';
        const catSel=document.createElement('select');
        cats.forEach(c=>{const o=document.createElement('option');o.value=c;o.textContent=c;catSel.appendChild(o)});
        catSel.value=p.category||'OTHER';
        catSel.onchange=async()=>{await rumiApi.saveAppProfile({...p,category:catSel.value});renderRumiNativeSettings()};

        const behSel=document.createElement('select');
        behs.forEach(([v,lbl])=>{const o=document.createElement('option');o.value=v;o.textContent=lbl;behSel.appendChild(o)});
        behSel.value=p.preferredBehaviour||'auto';
        behSel.onchange=async()=>{await rumiApi.saveAppProfile({...p,preferredBehaviour:behSel.value});renderRumiNativeSettings()};

        const hideSel=document.createElement('select');
        [['show','Show'],['quiet','Quiet'],['hide','Hide']].forEach(([v,lbl])=>{const o=document.createElement('option');o.value=v;o.textContent=lbl;hideSel.appendChild(o)});
        hideSel.value=p.hideInApp?'hide':(p.quietMode?'quiet':'show');
        hideSel.onchange=async()=>{await rumiApi.saveAppProfile({...p,hideInApp:hideSel.value==='hide',quietMode:hideSel.value==='quiet'});renderRumiNativeSettings()};

        ctrls.append(catSel,behSel,hideSel);
        row.append(top,ctrls);
        profList.appendChild(row);
      });
    }

    // Orbie's fixed six-action panel: only Quick action is configurable.
    const tkList=document.getElementById('rumiToolkitSlotList');
    const tkRestoreBtn=document.getElementById('rumiToolkitRestoreBtn');
    if(tkList){
      const tkCfg=st.toolkit||await rumiApi.getToolkitConfig();
      const enabled=tkCfg.quickActionEnabled!==false;
      const appResult=await rumiApi.getQuickActionApps?.()||{apps:[]};
      const apps=Array.isArray(appResult.apps)?appResult.apps:[];
      tkList.innerHTML='';
      const toggleRow=document.createElement('div');
      toggleRow.className='rumi-toolkit-slot-row';
      const toggleLabel=document.createElement('strong');
      toggleLabel.textContent='Quick action button';
      toggleLabel.style.flex='1';
      const toggleBtn=document.createElement('button');
      toggleBtn.type='button';
      toggleBtn.className='settings-toggle'+(enabled?' is-on':'');
      toggleBtn.setAttribute('role','switch');
      toggleBtn.setAttribute('aria-checked',String(enabled));
      toggleBtn.setAttribute('aria-label','Enable Quick action');
      toggleBtn.innerHTML='<span></span>';
      toggleBtn.onclick=async()=>{await rumiApi.saveQuickActionSettings({enabled:!enabled});renderRumiNativeSettings()};
      toggleRow.append(toggleLabel,toggleBtn);
      tkList.appendChild(toggleRow);

      const appRow=document.createElement('div');
      appRow.className='rumi-toolkit-slot-row';
      const appLabel=document.createElement('label');
      appLabel.textContent='Launch app';
      appLabel.style.minWidth='86px';
      const appSelect=document.createElement('select');
      appSelect.disabled=!enabled;
      const placeholder=document.createElement('option');
      placeholder.value='';
      placeholder.textContent='Choose an installed app';
      appSelect.appendChild(placeholder);
      apps.forEach(app=>{
        const opt=document.createElement('option');
        opt.value=app.packageName;
        opt.textContent=app.label;
        appSelect.appendChild(opt);
      });
      appSelect.value=tkCfg.quickActionPackage||'';
      appSelect.onchange=async()=>{await rumiApi.saveQuickActionSettings({packageName:appSelect.value});renderRumiNativeSettings()};
      appRow.append(appLabel,appSelect);
      tkList.appendChild(appRow);
      const hint=document.createElement('small');
      hint.textContent='The other five tiles stay fixed. Choose any installed app for the sixth tile; long-press that tile to change it quickly.';
      tkList.appendChild(hint);
      if(tkRestoreBtn){
        tkRestoreBtn.disabled=false;
        tkRestoreBtn.textContent='Clear Quick action app';
        tkRestoreBtn.onclick=async()=>{await rumiApi.saveQuickActionSettings({packageName:''});renderRumiNativeSettings()};
      }
    }
  }
  window.SheeshPlatform?.rumiOverlay?.addQuickNotesListener?.(()=>{
    notesLoaded=false;
    if(notesView&&!notesView.classList.contains('hidden'))loadNotesFromCloud();
    window.SheeshPlatform?.rumiOverlay?.consumeQuickNoteDirty?.().catch(()=>{});
  });
  window.SheeshPlatform?.rumiOverlay?.addStatusListener?.((st)=>{
    if(st?.quickNoteDirty){
      notesLoaded=false;
      if(notesView&&!notesView.classList.contains('hidden'))loadNotesFromCloud();
      window.SheeshPlatform?.rumiOverlay?.consumeQuickNoteDirty?.().catch(()=>{});
    }
    if(rumiHomeView&&!rumiHomeView.classList.contains('hidden'))renderRumiNativeSettings();
  });
  let updaterListenerSet=false;
  let updaterDownloadFailed=false;
  const updater=()=>window.Capacitor?.Plugins?.SheeshUpdater;
  const updateFormatBytes=n=>{if(!n)return '0 B';const u=['B','KB','MB','GB'];let x=n,i=0;while(x>=1024&&i<u.length-1){x/=1024;i++}return `${x.toFixed(i?1:0)} ${u[i]}`};
  const formatReleaseNotes=raw=>String(raw||'Release notes were not provided.')
    .replace(/^#{1,6}\s*/gm,'')
    .replace(/^\s*[-*]\s+/gm,'• ')
    .replace(/\*\*(.*?)\*\*/g,'$1')
    .replace(/`([^`]+)`/g,'$1')
    .trim();
  /* ---- New-update sheet -------------------------------------------------------
     Rocket badge + version hand-off + scrollable release notes + a live status
     strip (download percentage / "Downloaded! Launching installer…") and the
     GitHub / Later / Install action row. */
  const UPDATE_RELEASES_URL='https://github.com/awwsheeshh-ui/Sheesh-s-phone/releases';
  let updateDialogAutoInstalled=false;
  const updateVersionLabel=value=>{const v=String(value||'').trim();if(!v)return 'v—';return /^v/i.test(v)?v:`v${v}`};
  function updateNoteLines(raw){
    const lines=formatReleaseNotes(raw)
      .split('\n')
      .map(line=>line.replace(/^[•*·]\s*/,'').replace(/^\s*\d+[.)]\s*/,'').trim())
      .filter(Boolean);
    // The generated changelog opens with "# Sheesh's Phone v1.1.384"; the sheet
    // already shows the title and both versions, so that line is not a note.
    if(lines.length>1&&/^(sheesh.?s phone|release|changelog)\b/i.test(lines[0]))lines.shift();
    return lines.length?lines:['No release notes were provided for this build.'];
  }
  function updateDialogEls(){
    const dialog=document.getElementById('updateDetailsDialog');
    if(!dialog)return null;
    const byId=id=>document.getElementById(id);
    return {
      dialog,
      subtitle:byId('updateDialogSubtitle'),
      current:byId('updateDialogCurrent'),
      latest:byId('updateDialogLatest'),
      notes:byId('updateDialogChangelog'),
      status:byId('updateDialogStatus'),
      statusText:byId('updateDialogStatusText'),
      statusMeta:byId('updateDialogStatusMeta'),
      progressBar:byId('updateDialogProgressBar'),
      primary:byId('updateDialogDownload'),
      primaryLabel:byId('updateDialogPrimaryLabel'),
      later:byId('updateDialogLater'),
      github:byId('updateDialogGithub')
    };
  }
  function paintUpdateDialogStatus(els,kind,text,meta,percent){
    if(!els?.status)return;
    if(!kind){els.status.classList.add('hidden');return}
    els.status.classList.remove('hidden');
    els.status.dataset.kind=kind;
    if(els.statusText)els.statusText.textContent=text||'';
    if(els.statusMeta){els.statusMeta.textContent=meta||'';els.statusMeta.classList.toggle('hidden',!meta)}
    if(els.progressBar){
      const p=Number(percent);
      els.progressBar.style.width=`${Number.isFinite(p)?Math.max(0,Math.min(100,p)):(kind==='ready'?100:0)}%`;
    }
  }
  function paintUpdateDialogPrimary(els,label,disabled){
    if(els?.primaryLabel)els.primaryLabel.textContent=label;
    if(els?.primary)els.primary.disabled=!!disabled;
  }
  function renderUpdateDialog(state,{keepStatus=false}={}){
    const els=updateDialogEls();if(!els||!state)return null;
    if(els.subtitle)els.subtitle.textContent=state.critical?'Important Update':'Release Update';
    if(els.current)els.current.textContent=updateVersionLabel(state.installedVersionName);
    if(els.latest)els.latest.textContent=updateVersionLabel(state.latestVersionName);
    if(els.notes){
      els.notes.textContent='';
      updateNoteLines(state.changelog).forEach((line,index)=>{
        const li=document.createElement('li');
        const step=document.createElement('span');step.className='ud-step';step.textContent=`${index+1}.`;
        const body=document.createElement('span');body.textContent=line;
        li.append(step,body);els.notes.appendChild(li);
      });
    }
    if(els.github)els.github.href=UPDATE_RELEASES_URL;
    // A re-render must not erase live download progress the sheet is showing.
    const liveStatus=!els.status?.classList.contains('hidden')&&['busy','error'].includes(els.status?.dataset.kind||'');
    if(keepStatus&&liveStatus)return els;
    if(state.downloadReady){
      paintUpdateDialogStatus(els,'ready','Downloaded! Launching installer…',`${updateFormatBytes(state.fileSize||0)} · verified on this device`,100);
      paintUpdateDialogPrimary(els,'Install',false);
    } else if(state.downloadActive){
      paintUpdateDialogStatus(els,'busy','Downloading the release…','Starting the secure download',0);
      paintUpdateDialogPrimary(els,'Downloading…',true);
    } else {
      paintUpdateDialogStatus(els,null,'');
      paintUpdateDialogPrimary(els,'Install',false);
    }
    return els;
  }
  /* Mirrors native progress events into the sheet while it is open. */
  function paintUpdateDialogProgress(ev){
    const els=updateDialogEls();if(!els||!els.dialog.open)return;
    const kind=ev?.state||'';
    if(kind==='downloading'){
      const percent=Number(ev.percent)||0;
      paintUpdateDialogPrimary(els,'Downloading…',true);
      paintUpdateDialogStatus(els,'busy','Downloading the release…',`${updateFormatBytes(ev.downloadedBytes||0)} of ${ev.totalBytes?updateFormatBytes(ev.totalBytes):'unknown size'} · ${Math.round(percent)}%`,percent);
      return;
    }
    if(kind==='ready'){
      paintUpdateDialogStatus(els,'ready','Downloaded! Launching installer…',`${updateFormatBytes(ev.size||0)} · SHA-256 and signing certificate verified`,100);
      paintUpdateDialogPrimary(els,'Install',false);
      if(!updateDialogAutoInstalled){updateDialogAutoInstalled=true;setTimeout(()=>openUpdateInstallerFromDialog(),260)}
      return;
    }
    if(kind==='cancelled'||kind==='error'){
      paintUpdateDialogPrimary(els,'Retry',false);
      paintUpdateDialogStatus(els,'error',ev.message||(kind==='cancelled'?'Download cancelled.':'Download failed. Please retry.'),'');
    }
  }
  async function openUpdateInstallerFromDialog(){
    const els=updateDialogEls(),api=updater();
    if(!els||!api||!els.dialog.open)return;
    try{
      const result=await api.installUpdate();
      if(result?.permissionRequired){
        paintUpdateDialogStatus(els,'busy','Allow Sheesh’s Phone to install updates…','On the Android screen that just opened, allow installs, then tap Install again.');
        paintUpdateDialogPrimary(els,'Install',false);
      } else if(result?.installerLaunched){
        paintUpdateDialogStatus(els,'ready','Downloaded! Launching installer…','Confirm the update on the Android install screen. Your data stays put.');
      }
    }catch(error){
      paintUpdateDialogStatus(els,'error',error?.message||'Android could not start the installer.','Tap Install to try again.');
      paintUpdateDialogPrimary(els,'Install',false);
    }
  }
  async function dialogPrimaryAction(){
    updaterDownloadFailed=false;
    const api=updater();if(!api)return;
    const state=await api.getState().catch(()=>null);
    if(state?.downloadReady){await openUpdateInstallerFromDialog();return}
    updateDialogAutoInstalled=false;
    const els=updateDialogEls();
    if(els){paintUpdateDialogStatus(els,'busy','Downloading the release…','Starting the secure download',0);paintUpdateDialogPrimary(els,'Downloading…',true)}
    try{await api.downloadUpdate()}catch(error){
      const failed=updateDialogEls();
      if(failed){paintUpdateDialogStatus(failed,'error',error?.message||'Download failed. You can retry.','');paintUpdateDialogPrimary(failed,'Retry',false)}
      document.getElementById('updateRetryButton')?.classList.remove('hidden');
    }
    await renderUpdater();
  }
  function showUpdateDialog(state){
    const dialog=document.getElementById('updateDetailsDialog');if(!dialog||!state?.updateAvailable)return;
    updateDialogAutoInstalled=false;
    const current=updateDialogEls();
    if(current?.status){current.status.classList.add('hidden');current.status.dataset.kind='ready'}
    renderUpdateDialog(state);
    if(!dialog.open){
      // Older WebViews ship <dialog> without showModal; the sheet must still open.
      if(typeof dialog.showModal==='function')dialog.showModal();
      else dialog.setAttribute('open','');
    }
  }
  function wireUpdateDialog(){
    const els=updateDialogEls();if(!els||els.dialog.dataset.wired==='1')return;
    els.dialog.dataset.wired='1';
    const closeSheet=()=>{if(typeof els.dialog.close==='function')els.dialog.close();else{els.dialog.removeAttribute('open');updateDialogAutoInstalled=false}};
    els.primary?.addEventListener('click',event=>{event.preventDefault();dialogPrimaryAction()});
    els.later?.addEventListener('click',closeSheet);
    els.github?.addEventListener('click',event=>{
      if(window.Capacitor?.Plugins){event.preventDefault();try{window.open(UPDATE_RELEASES_URL,'_blank','noopener')}catch(_){location.href=UPDATE_RELEASES_URL}}
    });
    els.dialog.addEventListener('close',()=>{updateDialogAutoInstalled=false});
  }
  async function renderUpdater(){
    const api=updater();if(!api)return;
    const status=document.getElementById('updateStatus');if(!status)return;
    const current=document.getElementById('updateCurrentVersion'),latest=document.getElementById('updateLatestVersion');
    const checkBtn=document.getElementById('updateCheckButton'),downloadBtn=document.getElementById('updateDownloadButton'),cancelBtn=document.getElementById('updateCancelButton'),retryBtn=document.getElementById('updateRetryButton'),installBtn=document.getElementById('updateInstallButton');
    const progressWrap=document.getElementById('updateProgressWrap');
    const paint=async state=>{
      if(current)current.textContent=state.installedVersionName||'Unknown';
      if(latest)latest.textContent=state.latestVersionName||'—';
      const last=document.getElementById('updateLastCheck');if(last)last.textContent=state.lastSuccessfulCheck?new Date(state.lastSuccessfulCheck).toLocaleString():'Not checked yet';
      const changelogWrap=document.getElementById('updateChangelogWrap'),changelog=document.getElementById('updateChangelog'),releaseV=document.getElementById('updateReleaseVersion');
      /* Notes are not only for a pending download: once the phone already runs the latest
         build, the same block answers "what did that update actually change?". Without this,
         a freshly updated phone said only "up to date" and showed nothing at all. */
      const notesKnown=!!state.changelog&&state.changelog!=='Release notes were not provided.';
      const upToDateOnLatest=!!state.installedVersionName&&state.installedVersionName===state.latestVersionName;
      const showNotes=notesKnown&&(!!state.updateAvailable||upToDateOnLatest);
      changelogWrap?.classList.toggle('hidden',!showNotes);
      if(changelog)changelog.textContent=state.changelog||'Release notes were not provided.';
      const notesVersion=state.updateAvailable?state.latestVersionName:state.installedVersionName;
      if(releaseV)releaseV.textContent=showNotes&&notesVersion?`· ${notesVersion}`:'';
      if(state.installedRecently){status.textContent=`You're all updated to ${state.installedVersionName}! Your app data stayed right where it belongs.`}
      else if(state.updateAvailable)status.textContent=`Version ${state.latestVersionName} is available${state.critical?' · important update':''}. Download and verification happen privately on this device.`;
      else status.textContent=state.lastSuccessfulCheck?'You’re up to date. No newer stable release is available.':'Release checks contact GitHub only. Downloads are verified on this device.';
      checkBtn?.classList.remove('hidden');downloadBtn?.classList.toggle('hidden',!state.updateAvailable||state.downloadReady||state.downloadActive||updaterDownloadFailed);cancelBtn?.classList.toggle('hidden',!state.downloadActive);retryBtn?.classList.toggle('hidden',!state.updateAvailable||state.downloadReady||state.downloadActive||!updaterDownloadFailed);installBtn?.classList.toggle('hidden',!state.downloadReady);
      const showProgress=!!state.updateAvailable&&!!(state.downloadActive||state.downloadReady);
      if(progressWrap)progressWrap.classList.toggle('hidden',!showProgress);
      if(state.updateAvailable&&state.downloadReady){const t=document.getElementById('updateProgressText');if(t)t.textContent='Verified and ready';const p=document.getElementById('updateProgressPercent');if(p)p.textContent='100%';const bar=document.getElementById('updateProgress');if(bar)bar.value=100;status.textContent='The APK passed checksum, package, version and permanent signing-certificate verification. Android is ready to install it.'}
      const prefs=await api.getPreferences?.().catch(()=>null);if(prefs){for(const [id,key] of [['updateAutoToggle','autoChecksEnabled'],['updateRumiToggle','rumiAnnouncementsEnabled']]){const b=document.getElementById(id);b?.classList.toggle('is-on',!!prefs[key]);b?.setAttribute('aria-checked',String(!!prefs[key]))}}
    };
    try{await paint(await api.getState())}catch(e){status.textContent=e?.message||'Native update service is unavailable in this build.'}
    try{const sheet=document.getElementById('updateDetailsDialog');if(sheet?.open)renderUpdateDialog(await api.getState(),{keepStatus:true})}catch(_){}
    if(updaterListenerSet)return;updaterListenerSet=true;
    api.addListener?.('updateProgress',async ev=>{
      paintUpdateDialogProgress(ev);
      const wrap=document.getElementById('updateProgressWrap'),bar=document.getElementById('updateProgress'),txt=document.getElementById('updateProgressText'),pct=document.getElementById('updateProgressPercent'),bytes=document.getElementById('updateByteProgress');
      const state=ev?.state||'';wrap?.classList.toggle('hidden',!['downloading','ready'].includes(state));
      if(state==='downloading'){
        const p=Number(ev.percent)||0;if(bar)bar.value=p;if(pct)pct.textContent=`${p}%`;if(txt)txt.textContent='Downloading and verifying';
        if(bytes)bytes.textContent=`${updateFormatBytes(ev.downloadedBytes||0)} of ${ev.totalBytes?updateFormatBytes(ev.totalBytes):'unknown size'}`;
        const s=document.getElementById('updateStatus');if(s)s.textContent='Downloading to private app storage. Rumi may react as the download progresses.';
        downloadBtn?.classList.add('hidden');cancelBtn?.classList.remove('hidden');retryBtn?.classList.add('hidden');installBtn?.classList.add('hidden');
      } else {
        if(state==='ready'){if(bar)bar.value=100;if(pct)pct.textContent='100%';if(txt)txt.textContent='Verified and ready';if(bytes)bytes.textContent=`${updateFormatBytes(ev.size||0)} · SHA-256 and signing certificate verified`}
        if(state==='error'||state==='cancelled'){updaterDownloadFailed=true;const s=document.getElementById('updateStatus');if(s)s.textContent=ev.message||(state==='cancelled'?'Download cancelled. You can retry when ready.':'Download failed. Please retry.');cancelBtn?.classList.add('hidden');retryBtn?.classList.remove('hidden')}
        await renderUpdater();
      }
    });
    api.addListener?.('updateStateChanged',()=>renderUpdater());
  }
  function setupUpdaterControls(){
    const api=updater();if(!api){const s=document.getElementById('updateStatus');if(s)s.textContent='Native update installation is available in the Sheesh’s Phone Android app.';const b=document.getElementById('updateCheckButton');if(b)b.disabled=true;document.getElementById('updateAutoToggle')?.setAttribute('disabled','');document.getElementById('updateRumiToggle')?.setAttribute('disabled','');return;}
    const on=(id,fn)=>{const el=document.getElementById(id);if(el&&!el.dataset.updaterBound){el.dataset.updaterBound='1';el.addEventListener('click',fn)}};
    on('updateCheckButton',async()=>{const b=document.getElementById('updateCheckButton'),s=document.getElementById('updateStatus');if(b)b.disabled=true;if(s)s.textContent='Checking GitHub for the latest stable release…';try{const result=await api.checkForUpdates();await renderUpdater();if(result.updateAvailable)showUpdateDialog(result)}catch(e){if(s)s.textContent=e?.message||'Could not check for updates. Check your connection and try again.'}finally{if(b)b.disabled=false}});
    const startDownload=async()=>{updaterDownloadFailed=false;const s=document.getElementById('updateStatus');if(s)s.textContent='Downloading the release APK to private app storage…';try{await api.downloadUpdate()}catch(e){if(s)s.textContent=e?.message||'Download failed. You can retry.';document.getElementById('updateRetryButton')?.classList.remove('hidden')}await renderUpdater()};
    on('updateDownloadButton',startDownload);on('updateRetryButton',startDownload);wireUpdateDialog();
    on('updateCancelButton',async()=>{await api.cancelDownload().catch(()=>{});const s=document.getElementById('updateStatus');if(s)s.textContent='Download cancelled. Your current app and its data are unchanged.';await renderUpdater()});
    on('updateInstallButton',async()=>{let message='';try{const r=await api.installUpdate();if(r.permissionRequired)message='Allow Sheesh’s Phone to install updates on the Android screen that just opened, then return and tap Install Update again.'}catch(e){message=e?.message||'Android could not start the installer.'}await renderUpdater();if(message){const s=document.getElementById('updateStatus');if(s)s.textContent=message}});
    for(const [id,key] of [['updateAutoToggle','autoChecksEnabled'],['updateRumiToggle','rumiAnnouncementsEnabled']])on(id,async()=>{const b=document.getElementById(id);const next=!b?.classList.contains('is-on');await api.setPreferences({[key]:next});await renderUpdater()});
    on('updateNotificationsButton',async()=>{try{await api.requestNotificationPermission();const b=document.getElementById('updateNotificationsButton');if(b)b.textContent='Notification settings updated'}catch(e){const s=document.getElementById('updateStatus');if(s)s.textContent=e?.message||'Notification permission was not granted.'}});
    if(!updaterListenerSet)renderUpdater();
  }
  window.addEventListener('sheesh-update-open',()=>{openApp('settings');setTimeout(async()=>{document.getElementById('updaterCard')?.scrollIntoView({behavior:'smooth',block:'start'});await renderUpdater();try{showUpdateDialog(await updater()?.getState())}catch(_){}},250)});
  function renderPhoneSettings(){
    setupUpdaterControls();

    const theme=document.getElementById('themeToggle');
    if(theme){theme.classList.toggle('is-on',phoneUi.theme==='light');theme.setAttribute('aria-checked',String(phoneUi.theme==='light'));theme.setAttribute('aria-label',phoneUi.theme==='light'?'Switch to dark theme':'Switch to white theme');theme.onclick=()=>{phoneUi.theme=phoneUi.theme==='light'?'dark':'light';savePhoneUi()}}
    const lockToggle=document.getElementById('lockScreenToggle'),lockHint=document.getElementById('lockStatusHint'),lockSummary=document.getElementById('lockPinSummary');
    if(lockToggle && tg?.Serverless?.call){
      tg.Serverless.call('access',{action:'status'},(err,res)=>{
        const st=res?.result||res||{};
        const enabled=!!st.lockEnabled,configured=!!st.configured;
        lockToggle.classList.toggle('is-on',enabled);
        lockToggle.setAttribute('aria-checked',String(enabled));
        if(lockHint)lockHint.textContent=configured?(enabled?'Omnitrix dial lock is active on launch':'Lock disabled on launch (PIN saved)'):'Set a 4-digit PIN to enable the Omnitrix dial lock';
        if(lockSummary)lockSummary.textContent=configured?'4-digit Omnitrix code is configured.':'No Omnitrix code set yet.';
        lockToggle.onclick=()=>{
          if(!configured){window.ShytphoneAccessManager?.open?.();return}
          tg.Serverless.call('access',{action:'setLockEnabled',enabled:!enabled},()=>renderPhoneSettings());
        };
      });
    }
    const manageBtn=document.getElementById('lockManageBtn'),lockNowBtn=document.getElementById('lockNowBtn');
    if(manageBtn)manageBtn.onclick=()=>window.ShytphoneAccessManager?.open?.();
    if(lockNowBtn)lockNowBtn.onclick=async()=>{
      if(!tg?.Serverless?.call)return;
      tg.Serverless.call('access',{action:'status'},async(_,res)=>{
        const st=res?.result||res||{};
        if(!st.configured){alert('Set a 4-digit Omnitrix code first.');window.ShytphoneAccessManager?.open?.();return}
        if(!st.lockEnabled)await new Promise(r=>tg.Serverless.call('access',{action:'setLockEnabled',enabled:true},r));
        window.ShytphoneAccessManager?.lockNow?.();
      });
    };
    renderBackupSettings();
  }
  let backupSourceTab='local';
  let backupUsePassword=false;
  let backupIncludeMedia=true;
  function formatBytes(bytes){
    const n=Number(bytes)||0;
    if(n<1024)return n+' B';
    if(n<1048576)return (n/1024).toFixed(1)+' KB';
    return (n/1048576).toFixed(2)+' MB';
  }
  function formatBackupTime(ts){
    const n=Number(ts)||0;
    if(!n)return 'Never';
    try{return new Date(n).toLocaleString()}catch(_){return String(n)}
  }
  async function renderBackupSettings(){
    const api=window.SheeshPlatform?.backup;
    const statusText=document.getElementById('backupStatusText');
    const healthPill=document.getElementById('backupHealthPill');
    const lastDateEl=document.getElementById('backupLastDate');
    const lastRestoreEl=document.getElementById('backupLastRestore');
    const localCountEl=document.getElementById('backupLocalCount');
    const chainEl=document.getElementById('backupChainInfo');
    const incMediaBtn=document.getElementById('backupIncludeMediaToggle');
    const usePwdBtn=document.getElementById('backupUsePasswordToggle');
    const pwdBox=document.getElementById('backupPasswordBox');
    const pwdInput=document.getElementById('backupPasswordInput');
    const fullBtn=document.getElementById('backupNowFullBtn');
    const incBtn=document.getElementById('backupNowIncBtn');
    const importBtn=document.getElementById('importBackupBtn');
    const exportBtn=document.getElementById('exportBackupBtn');
    const listEl=document.getElementById('backupRestoreList');
    const inspectEl=document.getElementById('backupInspectPanel');
    const refreshBtn=document.getElementById('backupRefreshListBtn');

    if(incMediaBtn){
      incMediaBtn.classList.toggle('is-on',backupIncludeMedia);
      incMediaBtn.setAttribute('aria-checked',String(backupIncludeMedia));
      incMediaBtn.onclick=()=>{backupIncludeMedia=!backupIncludeMedia;renderBackupSettings()};
    }
    if(usePwdBtn&&pwdBox){
      usePwdBtn.classList.toggle('is-on',backupUsePassword);
      usePwdBtn.setAttribute('aria-checked',String(backupUsePassword));
      pwdBox.classList.toggle('hidden',!backupUsePassword);
      usePwdBtn.onclick=()=>{backupUsePassword=!backupUsePassword;if(!backupUsePassword&&pwdInput)pwdInput.value='';renderBackupSettings()};
    }
    if(exportBtn)exportBtn.onclick=async()=>{
      try{
        const res=await window.SheeshPlatform?.exportWorkspaceBackup?.();
        if(statusText&&!res?.cancelled)statusText.textContent='JSON backup exported successfully.';
      }catch(e){if(statusText)statusText.textContent=e?.message||'Could not export JSON backup.';}
    };

    if(!api)return;
    let statusData=null;
    try{statusData=await api.getStatus()}catch(e){if(statusText)statusText.textContent=e?.message||'Could not load backup engine status.'}

    if(statusData){
      const hasErr=!!statusData.lastError;
      if(statusText)statusText.textContent=hasErr?('Error: '+statusData.lastError):(statusData.lastStatus||'Offline ready');
      if(healthPill){
        healthPill.textContent=hasErr?'Attention':(statusData.localCount>0?'Protected':'Ready');
        healthPill.classList.toggle('ok',!hasErr&&statusData.localCount>0);
      }
      if(lastDateEl)lastDateEl.textContent=formatBackupTime(statusData.lastBackupTimestamp);
      if(lastRestoreEl)lastRestoreEl.textContent=formatBackupTime(statusData.lastRestoreTimestamp);
      if(localCountEl)localCountEl.textContent=Number(statusData.localCount||0)+' ('+formatBytes(statusData.localTotalBytes)+')';
      if(chainEl)chainEl.textContent=statusData.sequenceNumber?('Seq #'+statusData.sequenceNumber):'No chain yet';

      // Schedule controls
      const sched=statusData.schedule||{};
      const updateSched=async(patch)=>{
        try{await api.setScheduleConfig(patch);renderBackupSettings()}catch(e){if(statusText)statusText.textContent=e?.message||'Could not update schedule.'}
      };
      document.querySelectorAll('#backupFreqSeg [data-backup-freq]').forEach(btn=>{
        const f=btn.dataset.backupFreq;
        btn.classList.toggle('is-on',(sched.frequency||'manual')===f);
        btn.onclick=()=>updateSched({frequency:f});
      });
      const bindSchedSwitch=(id,key,val)=>{
        const el=document.getElementById(id);if(!el)return;
        el.classList.toggle('is-on',!!val);
        el.setAttribute('aria-checked',String(!!val));
        el.onclick=()=>updateSched({[key]:!val});
      };
      bindSchedSwitch('backupSchedWifi','wifiOnly',sched.wifiOnly!==false);
      bindSchedSwitch('backupSchedCharging','chargingOnly',!!sched.chargingOnly);
      bindSchedSwitch('backupSchedBattery','batteryNotLow',sched.batteryNotLow!==false);
      bindSchedSwitch('backupSchedDeviceEnc','useDeviceEncryption',!!sched.useDeviceEncryption);
      bindSchedSwitch('backupSchedDrive','autoUploadDrive',!!sched.autoUploadDrive);

      // Google Drive controls
      const gd=statusData.googleDrive||{};
      const gdText=document.getElementById('backupDriveStatusText');
      const gdPill=document.getElementById('backupDrivePill');
      const gdConnBtn=document.getElementById('backupDriveConnectBtn');
      const gdDiscBtn=document.getElementById('backupDriveDisconnectBtn');
      const gdSyncBtn=document.getElementById('backupDriveSyncLatestBtn');
      if(gdText)gdText.textContent=gd.connected?(gd.accountEmail||'Connected to appDataFolder'):(gd.message||'Optional · Private appDataFolder only');
      if(gdPill){
        gdPill.textContent=gd.connected?'Connected':(gd.configured?'Ready':'Not configured');
        gdPill.classList.toggle('ok',!!gd.connected);
      }
      if(gdConnBtn){
        gdConnBtn.disabled=!gd.configured||!!gd.connected;
        gdConnBtn.onclick=async()=>{
          try{const r=await api.connectGoogleDrive();if(!r?.cancelled)renderBackupSettings()}
          catch(e){if(statusText)statusText.textContent=e?.message||'Google Drive connection failed.'}
        };
      }
      if(gdDiscBtn){
        gdDiscBtn.disabled=!gd.connected;
        gdDiscBtn.onclick=async()=>{await api.disconnectGoogleDrive();renderBackupSettings()};
      }
      if(gdSyncBtn){
        gdSyncBtn.disabled=!gd.connected||!(statusData.lastBackupId);
        gdSyncBtn.onclick=async()=>{
          if(!statusData.lastBackupId)return;
          try{
            if(statusText)statusText.textContent='Uploading backup to Google Drive…';
            await api.uploadBackupToDrive(statusData.lastBackupId);
            if(statusText)statusText.textContent='Uploaded latest backup to Google Drive App Data.';
            renderBackupSettings();
          }catch(e){if(statusText)statusText.textContent=e?.message||'Drive upload failed.'}
        };
      }
    }

    const runCreate=async(backupType)=>{
      const pwd=backupUsePassword?(pwdInput?.value||''):'';
      if(backupUsePassword&&pwd.length<4){
        if(statusText)statusText.textContent='Enter a password of at least 4 characters (or disable password lock).';
        return;
      }
      try{
        if(statusText)statusText.textContent='Creating '+backupType+' backup…';
        const res=await api.createBackup({
          backupType,
          forceFull:backupType==='full',
          includeMediaFiles:backupIncludeMedia,
          password:pwd||undefined,
          useDeviceEncryption:!pwd&&!!(statusData?.schedule?.useDeviceEncryption),
          description:backupType==='incremental'?'Manual incremental backup':'Manual full backup'
        });
        if(pwdInput)pwdInput.value='';
        if(statusText)statusText.textContent=res?.message||'Backup completed.';
        renderBackupSettings();
      }catch(e){if(statusText)statusText.textContent=e?.message||'Backup failed.'}
    };
    if(fullBtn)fullBtn.onclick=()=>runCreate('full');
    if(incBtn)incBtn.onclick=()=>runCreate('incremental');
    if(importBtn)importBtn.onclick=async()=>{
      try{
        const res=await api.importBackupSaf();
        if(res?.cancelled)return;
        if(statusText)statusText.textContent=res?.backup?.backupId?('Imported backup '+res.backup.backupId):('Restored '+Number(res?.imported||0)+' entries.');
        if(!api.isNativeSupported()){setTimeout(()=>location.reload(),600);return}
        renderBackupSettings();
      }catch(e){if(statusText)statusText.textContent=e?.message||'Could not import backup file.'}
    };

    document.querySelectorAll('#backupSourceSeg [data-backup-source]').forEach(btn=>{
      btn.classList.toggle('is-on',btn.dataset.backupSource===backupSourceTab);
      btn.onclick=()=>{backupSourceTab=btn.dataset.backupSource;if(inspectEl)inspectEl.classList.add('hidden');renderBackupSettings()};
    });
    if(refreshBtn)refreshBtn.onclick=()=>renderBackupSettings();

    if(!listEl)return;
    if(!api.isNativeSupported()){
      listEl.innerHTML='<div class="backup-empty">Native encrypted backup archives &amp; restore points run on Android. Use Export JSON / Import File here in browser preview.</div>';
      return;
    }
    try{
      const listed=await api.listBackups(backupSourceTab);
      const backups=Array.isArray(listed?.backups)?listed.backups:[];
      if(!backups.length){
        listEl.innerHTML='<div class="backup-empty">No backups in '+(backupSourceTab==='google_drive'?'Google Drive App Data':'local storage')+' yet.</div>';
        return;
      }
      listEl.innerHTML='';
      backups.forEach(bk=>{
        const card=document.createElement('div');card.className='backup-item';
        const typeLabel=bk.backupType==='incremental'?('Incremental #'+bk.sequenceNumber):'Full';
        card.innerHTML=
          '<div class="backup-item-top"><strong>'+escapeHtml(formatBackupTime(bk.createdAt))+'</strong><div class="backup-item-badges"><span class="backup-badge">'+escapeHtml(typeLabel)+'</span>'+(bk.encrypted?'<span class="backup-badge enc">AES-256</span>':'')+'</div></div>'+
          '<div class="backup-item-meta">'+escapeHtml(bk.description||bk.fileName)+' · '+formatBytes(bk.sizeBytes)+' · '+Number(bk.moduleCount||0)+' modules · '+Number(bk.recordCount||0)+' records</div>'+
          '<div class="backup-item-actions">'+
            '<button type="button" class="primary" data-bk-act="inspect">Inspect / Restore</button>'+
            (backupSourceTab==='local'?'<button type="button" data-bk-act="export">Export</button>':'')+
            (backupSourceTab==='local'&&statusData?.googleDrive?.connected?'<button type="button" data-bk-act="drive">Upload Drive</button>':'')+
            '<button type="button" class="danger" data-bk-act="delete">Delete</button>'+
          '</div>';
        card.querySelector('[data-bk-act="inspect"]').onclick=async()=>{
          if(!inspectEl)return;
          inspectEl.classList.remove('hidden');
          inspectEl.innerHTML='Inspecting backup integrity…';
          try{
            const info=await api.inspectBackup(bk.backupId,backupSourceTab);
            const modKeys=Object.keys(info.manifest?.modules||{});
            const notesHtml=(info.compatibilityNotes||[]).map(n=>'<div>• '+escapeHtml(n)+'</div>').join('');
            const errHtml=(info.errors||[]).map(er=>'<div style="color:#ff9ba6">• '+escapeHtml(er)+'</div>').join('');
            const checksHtml=modKeys.map(m=>'<label><input type="checkbox" value="'+escapeHtml(m)+'" checked> '+escapeHtml(m)+'</label>').join('');
            inspectEl.innerHTML=
              '<div><strong>Backup '+escapeHtml(bk.backupId)+'</strong> · Format v'+Number(info.manifest?.backup_format||1)+' · App v'+escapeHtml(info.manifest?.app_version||'?')+'</div>'+
              notesHtml+errHtml+
              (info.requiresPassword?'<div class="backup-password-box"><input type="password" id="restorePwdInput" placeholder="Enter decryption password"><small>Required to decrypt this archive.</small></div>':'')+
              '<div class="rumi-subhead">Modules to restore (uncheck for selective restore)</div>'+
              '<div class="backup-module-checks" id="restoreModuleChecks">'+checksHtml+'</div>'+
              '<div class="sc-btn-row">'+
                '<button type="button" id="restoreFullConfirmBtn" '+(info.compatible?'':'disabled')+'>Restore Selected / Full</button>'+
                '<button type="button" id="restoreCloseInspectBtn">Close</button>'+
              '</div>';
            inspectEl.querySelector('#restoreCloseInspectBtn').onclick=()=>inspectEl.classList.add('hidden');
            inspectEl.querySelector('#restoreFullConfirmBtn').onclick=async()=>{
              const allBoxes=Array.from(inspectEl.querySelectorAll('#restoreModuleChecks input[type="checkbox"]'));
              const chosen=allBoxes.filter(c=>c.checked).map(c=>c.value);
              if(!chosen.length){alert('Select at least one module to restore.');return}
              const isSelective=chosen.length<allBoxes.length;
              const warnMsg=isSelective
                ?('Restore '+chosen.length+' selected module(s)? A pre-restore safety snapshot will be created first.')
                :'FULL RESTORE WARNING: This will replace your current Notes, Todos, Goals, Journals, Settings, and Rumi data with this backup. A safety snapshot will be created automatically before restoring. Continue?';
              if(!confirm(warnMsg))return;
              const rPwd=inspectEl.querySelector('#restorePwdInput')?.value||'';
              try{
                if(statusText)statusText.textContent='Verifying checksums, creating safety snapshot, and restoring…';
                const rRes=await api.restoreBackup({
                  backupId:bk.backupId,
                  provider:backupSourceTab,
                  password:rPwd||undefined,
                  selectedModules:isSelective?chosen:undefined,
                  confirmFullOverwrite:!isSelective,
                  restoreMediaFiles:true
                });
                if(statusText)statusText.textContent='Restored '+(rRes.restoredModules?.length||0)+' modules safely. Reloading…';
                setTimeout(()=>location.reload(),700);
              }catch(re){
                if(statusText)statusText.textContent=re?.message||'Restore failed safely without corrupting data.';
              }
            };
          }catch(ie){inspectEl.innerHTML='<span style="color:#ff9ba6">'+escapeHtml(ie?.message||'Inspection failed')+'</span>';}
        };
        card.querySelector('[data-bk-act="export"]')?.addEventListener('click',async()=>{
          try{await api.exportBackupSaf(bk.backupId);if(statusText)statusText.textContent='Exported backup archive.'}
          catch(e){if(statusText)statusText.textContent=e?.message||'Export failed.'}
        });
        card.querySelector('[data-bk-act="drive"]')?.addEventListener('click',async()=>{
          try{await api.uploadBackupToDrive(bk.backupId);if(statusText)statusText.textContent='Uploaded to Google Drive App Data.'}
          catch(e){if(statusText)statusText.textContent=e?.message||'Drive upload failed.'}
        });
        card.querySelector('[data-bk-act="delete"]').onclick=async()=>{
          if(!confirm('Delete backup "'+bk.fileName+'"? This cannot be undone.'))return;
          try{
            await api.deleteBackup(bk.backupId,backupSourceTab,false);
            renderBackupSettings();
          }catch(e){
            const msg=e?.message||'Delete failed.';
            if(msg.includes('depend on it')&&confirm(msg+'\n\nDelete this backup AND its dependent incremental backups?')){
              await api.deleteBackup(bk.backupId,backupSourceTab,true);
              renderBackupSettings();
            }else if(statusText){statusText.textContent=msg}
          }
        };
        listEl.appendChild(card);
      });
    }catch(e){
      listEl.innerHTML='<div class="backup-empty">'+escapeHtml(e?.message||'Could not load backups.')+'</div>';
    }
  }
  function organizeSettingsScreen(){
    const screen=document.querySelector('#settingsView .settings-screen');
    if(!screen||screen.dataset.organizedGroups==='1')return;
    const children=Array.from(screen.children);let group=null,groups=[];
    for(const node of children){
      if(node.matches?.('.sc-settings-title')){
        group=document.createElement('details');group.className='settings-group';
        const summary=document.createElement('summary');summary.textContent=node.textContent.trim();group.appendChild(summary);
        screen.insertBefore(group,node);node.remove();groups.push(group);
      }else if(group){group.appendChild(node)}
    }
    if(groups.length){groups[0].open=true;screen.dataset.organizedGroups='1'}
  }
  applyPhoneUi();
  organizeSettingsScreen();

  /* ------------------------------------------------------------------
     Shyt Store v2
     Needs from the surrounding scope: appStoreView, escapeHtml, openApp,
     closeApp and window.ShytphoneLauncher (apps/install/remove/uninstall).
     ------------------------------------------------------------------ */
  const storeIcons={
    gallery:'<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.6"/><path d="m4 18 5-5 4 4 3-3 4 4"/>',
    galleryPro:'<rect x="3" y="4" width="18" height="16" rx="3"/><path d="m4 18 5-5 4 4 3-3 4 4"/>',
    journal:'<path d="M4 20l1-4L16.5 4.5a2 2 0 0 1 3 3L8 19l-4 1z"/><path d="m14 7 3 3"/>',
    journal2:'<path d="M4 20l1-4L16.5 4.5a2 2 0 0 1 3 3L8 19l-4 1z"/><path d="m14 7 3 3"/><path d="M16 16h4l-4 4h4"/>',
    notes:'<path d="M6 3h8l5 5v13H6z"/><path d="M14 3v5h5M9 13h7M9 17h5"/>',
    settings:'<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
    todo:'<circle cx="12" cy="12" r="9"/><path d="m8 12.5 3 3 5-6"/>',
    widgetGallery:'<rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="3" width="8" height="8" rx="2"/><rect x="3" y="13" width="8" height="8" rx="2"/><path d="M17 13v8M13 17h8"/>',
    music:'<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
    about:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.01"/>',
    browser:'<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>',
    calculator:'<rect x="5" y="3" width="14" height="18" rx="3"/><path d="M8 7h8M8 12h.01M12 12h.01M16 12h.01M8 16h.01M12 16h.01M16 16h.01"/>',
    clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    records:'<path d="M3 12h4l3-8 4 16 3-8h4"/>',
    nightmare:'<path d="M5 9V5h4M19 9V5h-4M5 15v4h4M19 15v4h-4M9 12h6"/>',
    goals:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
    refocus:'<path d="M7 3h10M7 21h10"/><path d="M8 3c0 5 4 6 4 9s-4 4-4 9M16 3c0 5-4 6-4 9s4 4 4 9"/>',
    refocusPro:'<path d="M7 3h10M7 21h10"/><path d="M8 3c0 5 4 6 4 9s-4 4-4 9M16 3c0 5-4 6-4 9s4 4 4 9"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/>',
    shytlyf:'<path d="M12 3l2.2 5.8L20 11l-5.8 2.2L12 19l-2.2-5.8L4 11l5.8-2.2z"/>',
    fallback:'<path d="M12 3l2.2 5.8L20 11l-5.8 2.2L12 19l-2.2-5.8L4 11l5.8-2.2z"/>'
  };
  const storeIcon=(route,cls)=>'<svg viewBox="0 0 24 24" aria-hidden="true"'+(cls?' class="'+cls+'"':'')+'>'+(storeIcons[route]||storeIcons.fallback)+'</svg>';
  /* Each app's own artwork, bundled with the phone so a listing looks the same
     offline and online. Keyed by catalog id; in-phone apps fall back to their
     route. Nothing here is shared between apps and nothing is an emoji. */
  const StoreIcons={
    're-focus':'assets/store/re-focus.png','syllabus-tracker':'assets/syllabus-tracker-logo.png',
    nightmare:'assets/neetmare-logo.png','music-v2':'assets/music-v2-logo.svg',
    toolbox:'assets/toolbox-logo.svg',notes:'assets/notes-logo.svg',goals:'assets/goals-logo.png',
    'manifest-it':'assets/manifest-it-logo.svg','lyf-pro':'assets/store/lyf-pro.png',griply:'assets/store/griply.png'
  };
  const StoreRouteIcons={records:'syllabus-tracker',refocus:'re-focus',nightmare:'nightmare',musicV2:'music-v2',toolbox:'toolbox',notes:'notes',goals:'goals',manifestIt:'manifest-it',griply:'griply',sheeshLyfPro:'lyf-pro',shytlyf:'lyf-pro'};
  const storeIconSrc=a=>{const id=String(a?.id||'').replace(/^remote:/,'');const key=StoreIcons[id]?id:StoreRouteIcons[a?.route];return StoreIcons[key]||''};
  const storeAppIcon=a=>a?.iconUrl?'<img class="store-app-logo" src="'+escapeHtml(a.iconUrl)+'" alt="" loading="lazy">':storeIcon(a.route);
  /* Catalog id -> in-phone route. An app that exists in both places is listed
     once: the in-phone app carries its Android edition. */
  const StoreRoutes={'re-focus':'refocus','syllabus-tracker':'records','nightmare':'nightmare','music-v2':'musicV2','toolbox':'toolbox','notes':'notes','refocus-pro':'refocusPro','griply':'griply'};
  const storeCatalog={
    gallery:{category:'Personal',tone:['#70d7c0','#278c91'],tagline:'A private home for your photos.',description:'Keep your personal photos together, browse them in a calm grid, and sync your gallery with your Shytphone bot.',highlights:['Calm, browsable photo grid','Syncs with your Shytphone bot','All your photos in one place']},
    journal2:{category:'Personal',tone:['#f7cdb8','#c9764f'],badge:'New',tagline:'A journal you flip through day by day.',description:'Covers with your own text, a default page for every journal, and pages that open on this week\'s Monday with a real page turn.',highlights:['Cover designs with custom text','One default page for every new day','Page number and day on every page']},
    galleryPro:{category:'Personal',tone:['#2dd4bf','#0f172a'],badge:'Alt',tagline:'Photos and albums, dark and clean.',description:'Date-grouped photos, albums, favourites and a simple editor over the same shared Gallery media.',highlights:['Dense four-column photo grid','Albums and favourites','Same private media as Gallery']},
    journal:{category:'Personal',tone:['#f7cdb8','#c9764f'],badge:'Creative',tagline:'Paper, stickers and your own pages.',description:'Design journal pages with paper styles, templates, stickers, shapes, drawing, text and photos.',highlights:['Paper styles and page templates','Stickers, shapes and drawing','Add text and photos to any page']},
    notes:{category:'Productivity',tone:['#ffd77f','#df8d43'],tagline:'Save thoughts before they disappear.',description:'Create searchable notes, organize your ideas, archive older pages and pick up where you left off.',highlights:['Fast, searchable notes','Organize ideas and archive old pages','Pick up exactly where you left off']},
    settings:{category:'Utilities',tone:['#a6a5ff','#6157c9'],tagline:'Make Shytphone feel like yours.',description:'Choose your appearance and control how phone navigation behaves while you scroll.',highlights:['Light and dark appearance','Control how navigation behaves','Applied across the whole phone']},
    todo:{category:'Productivity',tone:['#83e2b0','#359b7e'],tagline:'A clear plan for what comes next.',description:'Organize tasks by list, set priorities and due dates, track subtasks and keep today in view.',highlights:['Lists, priorities and due dates','Subtasks for bigger jobs','Keep today in view on your home screen']},
    widgetGallery:{category:'Utilities',tone:['#8b9bff','#5560d6'],tagline:'Discover, customise and install widgets.',description:'Browse widget designs for your To-Do, Habits, Goals, Syllabus progress, countdowns, clocks, quotes and time progress. Customise with a live preview, then add to the Sheesh\'s Phone home screen or your Android launcher.',highlights:['Dozens of distinct widget designs','Live customisation studio','Add to the phone or the Android home screen']},
    music:{category:'Personal',tone:['#e1b7ff','#8959c6'],tagline:'Your own music library and player.',description:'Save songs from your bot chat, build a personal library and play them inside Shytphone.',highlights:['Save songs from your bot chat','A personal music library','Built-in player']},
    about:{category:'Utilities',tone:['#b7c5d8','#657c9e'],tagline:'A small corner for Shytphone.',description:'Learn about the phone and explore the built-in tools and experiences.',highlights:['Learn about your Shytphone','Explore built-in tools','A quick tour of the experience']},
    browser:{category:'Utilities',tone:['#8be0e8','#348cb6'],tagline:'A quick window to the web.',description:'Open a website or search from inside your phone.',highlights:['Open any website','Search without leaving the phone','No app switching']},
    calculator:{category:'Utilities',tone:['#a7caff','#557ac4'],tagline:'Everyday maths, close at hand.',description:'A simple calculator for quick sums and small calculations.',highlights:['Quick sums and small calculations','Clean, simple keypad','Always one tap away']},
    clock:{category:'Utilities',tone:['#f4ca83','#cb785d'],tagline:'Keep an eye on the time.',description:'Check the time with a clean clock screen and add clock widgets from Widget Gallery.',highlights:['A clean, glanceable clock screen','Add clock widgets from Widget Gallery','Time at a glance']},
    nightmare:{category:'Productivity',tone:['#b0a2ff','#241a3d'],badge:'NEET',tagline:'One question before a distracting app.',description:'NEETMARE protects only the apps you pick: open one and Orbie asks a question first. A correct answer unlocks that app alone for the length you choose; a wrong answer starts a cooldown. Question packs are data, so new questions arrive through Shytstore without a phone update. It works with or without a REGAIN session and never changes Rumi.',highlights:['Orbie asks one question, then reacts to your answer','Unlocks one app at a time, for the time you choose','Question packs update through Shytstore, not a phone update']},
    records:{category:'Productivity',tone:['#b39cf6','#2d2246'],badge:'Study',tagline:'Your syllabus, chapter tasks and defaults.',description:'Track every chapter of your syllabus, apply reusable task templates, set a default template per subject and keep progress linked to Goals and To-do.',highlights:['Reusable chapter task templates','A default template per subject','Goal and To-do linking that stays in sync']},
    refocus:{category:'Productivity',tone:['#a6ea6f','#2f7d3a'],badge:'Deep work',tagline:'Block distractions and build a focus streak.',description:'Run focus timers, schedule automatic blocking, set app limits and see where your screen time goes. Needs a few Android permissions to block apps.',highlights:['Timer, stopwatch and Pomodoro sessions','Schedules, app limits and Shorts blocking','Screen time stats and a stamp book']},
    refocusPro:{category:'Productivity',tone:['#f3efe6','#b8482a'],badge:'Quiet focus',tagline:'One intention, one timer, with Rumi.',description:'The companion to Re-Focus: run multi-round deep-work blocks, log distractions as they happen, and keep the intention and reflection for every round. Re-Focus keeps its own timers, schedules and blocking — Pro never replaces it.',highlights:['Classic, deep, ultra and sprint block presets','Distraction log and a score for each round','14-day progress chart, streak and daily goal']},
    goals:{category:'Productivity',tone:['#c9b8ff','#7958cb'],badge:'Stay on track',tagline:'Turn what matters into steady progress.',description:'Set meaningful goals, connect tasks and habits, and keep your next steps visible.',highlights:['Set meaningful goals','Connect tasks and habits','Keep your next steps visible']},
    shytlyf:{category:'Personal',tone:['#9ee7d8','#378f83'],badge:"Editor's pick",tagline:'Your personal space for the whole journey.',description:'Bring habits, plans, goals, journaling and activity into one thoughtful daily space.',highlights:['Habits, plans and goals together','Journaling in the same space','Your daily activity at a glance']},
    griply:{category:'Productivity',tone:['#55d6a5','#172b2a'],badge:'Planner',tagline:'Tasks, habits and goals in one calm workspace.',description:'Plan tasks, habits, goals, projects and events, then review your progress and move your data with a versioned backup.',highlights:['Tasks with priorities, subtasks and reminders','Habits, goals, projects, events and notes','Offline access with exportable data']}
  };
  const storeFallback={category:'Utilities',tone:['#9ee7d8','#378f83'],tagline:'A Shytphone app.',description:'A built-in experience, made for Shytphone.',highlights:['Built for Shytphone']};
  const storeFilters=['All','New','Productivity','Personal','Utilities','Installed'];
  const storeFeaturedRoutes=['shytlyf','goals'];
  let storeFilter='All',storeQuery='',storeSelected=null,storeToastTimer=0;
  let remoteStoreApps=[],storeRefreshing=false,storeLastRefresh=0;
  const storeTone=a=>'--a:'+a.tone[0]+';--b:'+a.tone[1];
  /* One listing per app. A catalog entry whose route already exists inside the
     phone is attached to that app as its Android edition, so «Re-Focus» and
     «Re-Focus · Android app» never appear as two separate apps again. Catalog
     entries with no in-phone edition stay as their own Android-only listing. */
  function storeApps(){
    /* Every listing carries its own artwork: the app's published logo if it has one, otherwise
       a glyph. One resolver below decides how that is drawn. */
    const locals=(window.ShytphoneLauncher?.apps?.()||[]).filter(a=>a.route!=='appstore')
      .map(a=>{const entry={...storeFallback,...a,...(storeCatalog[a.route]||{})};if(!entry.iconUrl)entry.iconUrl=storeIconSrc(entry)||'';return entry});
    const byRoute=new Map(locals.map(a=>[a.route,a]));
    const extras=[];
    remoteStoreApps.forEach(remote=>{
      const local=byRoute.get(remote.route);
      if(local){local.android=remote;if(remote.moduleUpdate){local.moduleUpdate=remote.moduleUpdate;local.moduleCatalog=remote}}else extras.push(remote);
    });
    return locals.concat(extras);
  }
  /* The Android edition of a listing: attached to an in-phone app, or the entry
     itself when the app only exists on Android. */
  const storeAndroid=a=>a?.android||(a?.external?a:null);
  function storeModuleVersion(id){return window.ShytstoreModuleRuntime?.getVersion?.(id)||'0.0.0'}
  function storeModuleNeedsUpdate(a){
    const spec=a?.moduleUpdate;if(!spec?.id||!spec.version||!spec.url||!spec.sha256)return false;
    let cached=false;try{const value=JSON.parse(localStorage.getItem('shytphone:shytstore:module:'+spec.id+':v1')||'null');cached=value?.schemaVersion===1&&value?.appId===spec.id&&value?.version===spec.version&&typeof value?.assets?.js==='string'&&typeof value?.assets?.css==='string'}catch(_){}
    if(!cached)return true;
    const parts=v=>String(v||'0').split(/[.+-]/).slice(0,3).map(x=>Number.parseInt(x,10)||0),current=parts(storeModuleVersion(spec.id)),remote=parts(spec.version);
    for(let i=0;i<3;i++){if(remote[i]!==current[i])return remote[i]>current[i]}return false;
  }
  const storeAndroidAvailable=a=>!!storeAndroid(a)?.available;
  function storeAndroidStatus(a){
    const android=storeAndroid(a);
    if(!android||!android.available)return null;
    if(android.installed&&!storeNeedsUpdate(a))return 'Android version installed · v'+(android.installedVersionName||android.installedVersionCode);
    if(android.installed)return 'Android update available';
    return 'Android version available';
  }
  function storeStatus(a){
    if(storeModuleNeedsUpdate(a))return ['Update available in Shytstore',''];
    const androidStatus=storeAndroidStatus(a);
    /* An app that only exists on Android says so; the in-phone apps keep their
       own home-screen state and add the Android edition next to it. */
    if(a.external)return [androidStatus||'Android version unavailable',a.available?'':'off'];
    if(a.installed&&androidStatus)return [(a.onHome?'On your home screen':'Not on your home screen')+' · '+androidStatus,''];
    if(androidStatus)return [androidStatus,''];
    return a.installed?(a.onHome?['On your home screen','']:['Not on your home screen','off']):['Uninstalled','off'];
  }
  /* Update means a newer version, or the same version with different bytes —
     the case where a rebuild was previously offered nothing at all. */
  function storeNeedsUpdate(a){
    const android=storeAndroid(a);
    if(!android||!android.available||!android.installed)return false;
    if(android.installedVersionCode<android.versionCode)return true;
    return android.installedVersionCode===android.versionCode&&!!android.installedSha&&!!android.sha256&&android.installedSha!==android.sha256;
  }
  function storeActionLabel(a){
    if(a.external){const android=storeAndroid(a);if(!android.available)return 'Unavailable';return android.installed?(storeNeedsUpdate(a)?'Update':'Installed'):'Install'}
    return a.installed?(a.onHome?'Open':'Add'):'Install';
  }
  /* The New feed replaces the old Games section: catalog apps that were added
     to the store after this feature first ran and are not downloaded yet,
     plus any installed app with an update waiting. Both kinds leave the feed
     the moment they are downloaded or updated. The known/fresh lists live in
     localStorage purely as UI state — losing them just re-seeds the feed. */
  const storeNewKey='shytstore.new.v1';
  let storeNewState=null;
  function storeNewPrefs(){
    if(storeNewState)return storeNewState;
    try{
      const parsed=JSON.parse(localStorage.getItem(storeNewKey)||'null');
      if(parsed&&parsed.seeded===true&&Array.isArray(parsed.known)&&Array.isArray(parsed.fresh)){storeNewState=parsed;return parsed}
    }catch(_){}
    storeNewState={seeded:false,known:[],fresh:[]};return storeNewState;
  }
  function saveStoreNewPrefs(){try{localStorage.setItem(storeNewKey,JSON.stringify(storeNewState))}catch(_){}}
  /* The first successful refresh with apps is the baseline: everything already
     listed is old news. Apps that appear later become "new" until installed,
     and anything already downloaded drops out of the feed here. */
  function reconcileStoreNew(ids,installedIds){
    const prefs=storeNewPrefs();let changed=false;
    if(!prefs.seeded){
      if(!ids.length)return;
      prefs.seeded=true;prefs.known=ids.slice();prefs.fresh=[];changed=true;
    }else{
      ids.forEach(id=>{if(!prefs.known.includes(id)){prefs.known.push(id);prefs.fresh.unshift(id);changed=true}});
    }
    const kept=prefs.fresh.filter(id=>!installedIds.has(id));
    if(kept.length!==prefs.fresh.length){prefs.fresh=kept;changed=true}
    if(changed)saveStoreNewPrefs();
  }
  function dropFromStoreNew(id){
    const prefs=storeNewPrefs();
    if(!prefs.fresh.includes(id))return;
    prefs.fresh=prefs.fresh.filter(x=>x!==id);saveStoreNewPrefs();
  }
  function storeIsNew(a){
    const android=storeAndroid(a);
    if(!android&&!a?.moduleUpdate)return false;
    if(storeModuleNeedsUpdate(a)||storeNeedsUpdate(a))return true;
    return storeNewPrefs().fresh.includes(android?.id||a.moduleUpdate.id);
  }
  async function refreshRemoteStore({silent=false}={}){
    if(storeRefreshing)return;
    storeRefreshing=true;
    const refreshButton=document.getElementById('storeRefresh');
    if(refreshButton){refreshButton.disabled=true;refreshButton.classList.add('is-refreshing')}
    try{
      const nativeStore=window.Capacitor?.Plugins?.Shytstore;
      if(!nativeStore?.refreshCatalog)throw new Error('Native Shytstore catalog service is unavailable in this build.');
      const catalogResult=await nativeStore.refreshCatalog();
      const manifest=catalogResult?.manifest;
      if(manifest?.schemaVersion!==1||!Array.isArray(manifest.apps))throw new Error('The Shytstore catalog format is invalid.');
      const mapped=[];
      for(const app of manifest.apps){
        const target=app?.platforms?.android;
        const internal=app?.platforms?.internal;
        if(!app?.id||!app.name||(!target&&!internal))continue;
        const androidTarget=target||{};
        const available=androidTarget.available===true&&androidTarget.status==='available'&&!!androidTarget.apkUrl&&/^[a-f0-9]{64}$/i.test(androidTarget.sha256||'');
        const module=internal?.module&&typeof internal.module==='object'?internal.module:null;
        const moduleUpdate=module&&module.id===app.id&&/^\d+\.\d+\.\d+$/.test(module.version||'')&&/^https:\/\/raw\.githubusercontent\.com\//.test(module.url||'')&&/^[a-f0-9]{64}$/i.test(module.sha256||'')?{...module,sha256:module.sha256.toLowerCase()}:null;
        /* Each catalog app maps to its own in-phone route and icon; new apps do
           not have to reuse Re-Focus's presentation. */
        const route=StoreRoutes[app.id]||app.id;
        const catalogEntry=storeCatalog[route]||{};
        mapped.push({
          id:'remote:'+app.id,route,title:app.name,category:app.category||catalogEntry.category||'Utilities',
          tone:catalogEntry.tone||['#a6ea6f','#2f7d3a'],badge:moduleUpdate?'Shytstore update':available?'Android app':'Android edition',
          iconUrl:typeof app.iconUrl==='string'?app.iconUrl:'',
          changelog:Array.isArray(app.changelog)?app.changelog.map(String).slice(0,12):(typeof app.changelog==='string'&&app.changelog.trim()?[app.changelog.trim()]:[]),
          internalAvailable:internal?.available===true,
          moduleUpdate,
          tagline:moduleUpdate?'Built-in app · Shytstore module v'+moduleUpdate.version:'Standalone Android app · v'+(app.version||''),
          description:app.description||'Install this app independently on Android.',
          highlights:Array.isArray(app.highlights)?app.highlights.map(String).slice(0,8):(moduleUpdate?['Updates this in-phone app without replacing Sheesh’s Phone','Saved app data stays in place','Verified Shytstore module package']:['Installs as a separate Android application','Independent app data and update lifecycle','Does not require Sheesh’s Phone to run']),
          external:true,available,version:app.version||'',versionCode:Number(androidTarget.versionCode||0),packageName:androidTarget.packageName||'',
          apkUrl:androidTarget.apkUrl||'',sha256:(androidTarget.sha256||'').toLowerCase(),installed:false,installedVersionCode:0
        });
      }
      if(nativeStore?.getInstalledState){
        await Promise.all(mapped.map(async app=>{
          if(!app.packageName)return;
          try{
            const state=await nativeStore.getInstalledState({packageName:app.packageName});
            app.installed=!!state?.installed;
            app.installedVersionCode=Number(state?.versionCode||0);
            app.installedVersionName=String(state?.versionName||'')||app.installedVersionName||'';
            /* A rebuilt app keeps its version number but not its bytes. Hashing the
               installed APK only in that case keeps a same-version republish from
               being reported as "Installed" with no way to update. */
            if(app.installed&&app.versionCode>0&&app.installedVersionCode===app.versionCode&&app.sha256){
              const exact=await nativeStore.getInstalledState({packageName:app.packageName,sha256:true});
              app.installedSha=String(exact?.sha256||'').toLowerCase();
            }
          }catch(_){}
        }));
      }
      remoteStoreApps=mapped;storeLastRefresh=Date.now();
      reconcileStoreNew(mapped.map(app=>app.id),new Set(mapped.filter(app=>(app.installed&&!storeNeedsUpdate(app))||(app.moduleUpdate&&!storeModuleNeedsUpdate(app))).map(app=>app.id)));
      if(!silent)storeToast('Shytstore is up to date');
    }catch(error){
      if(!silent)storeToast('Could not refresh: '+(error?.message||'check your connection'));
    }finally{
      storeRefreshing=false;
      if(refreshButton){refreshButton.disabled=false;refreshButton.classList.remove('is-refreshing')}
      renderStore();
    }
  }
  function storeToast(msg){
    let t=appStoreView.querySelector('.store-toast');
    if(!t){t=document.createElement('div');t.className='store-toast';t.setAttribute('role','status');appStoreView.appendChild(t)}
    t.textContent=msg;t.classList.add('show');clearTimeout(storeToastTimer);storeToastTimer=setTimeout(()=>t.classList.remove('show'),2200);
  }
  function pollStoreInstall(sessionId,action,app,attempt=0){
    const installer=window.Capacitor?.Plugins?.Shytstore;
    if(!installer?.getInstallStatus)return;
    const next=()=>setTimeout(()=>pollStoreInstall(sessionId,action,app,attempt+1),attempt<3?900:1500);
    const handle=result=>{
      const android=storeAndroid(app)||app;
      if(result?.installed){dropFromStoreNew(android.id);storeToast(app.title+' updated to v'+(result.versionName||android.version||''));storeSelected=null;renderStore();refreshRemoteStore({silent:true});return}
      if(result?.failed){storeToast('Update failed: '+(result.message||'Android rejected the package.')+' — the previously installed version keeps working.');storeSelected=null;renderStore();return}
      if(attempt>90){storeToast('Android is still installing '+app.title+'. Check your notification shade.');renderStore();return}
      if(action?.isConnected)action.textContent=attempt<2?'Waiting for confirmation…':'Installing…';
      next();
    };
    installer.getInstallStatus({sessionId}).then(handle).catch(()=>next());
  }
  /* One install path for the Android edition, whether the app is listed on its
     own or as the Android build of an in-phone app. */
  function installAndroidApp(listing,button){
    const android=storeAndroid(listing);
    if(!android)return;
    if(!android.available){storeToast('This Android build has not been published yet.');return}
    const installer=window.Capacitor?.Plugins?.Shytstore;
    if(!installer?.installApk){storeToast('Android installer is unavailable in this build.');return}
    const startInstall=()=>{
      if(button){button.disabled=true;button.textContent=android.installed?'Updating…':'Preparing…'}
      installer.installApk({url:android.apkUrl,sha256:android.sha256,packageName:android.packageName,versionCode:android.versionCode}).then(result=>{
        if(result?.permissionRequired){storeToast('Allow Shytstore to install apps, then tap '+(android.installed?'Update':'Install')+' again.');renderStore();return}
        if(result?.sessionStarted){storeToast(android.installed?'Updating '+listing.title+' to v'+android.version+'.':'Android is asking you to confirm this install.');pollStoreInstall(result.sessionId,button,listing);return}
        if(result?.installerLaunched){storeToast('Android installer opened. Confirm installation there.');return}
        storeToast('Android installer was not opened.');renderStore();
      }).catch(error=>{storeToast(error?.message||'APK installation failed.');renderStore()});
    };
    if(android.installed){storeUpdateSheet(listing,startInstall);return}
    startInstall();
  }
  /* Update flow: show the published changelog before anything is downloaded. */
  function storeUpdateSheet(app,proceed){
    const android=storeAndroid(app)||{};
    document.querySelector('.store-update-sheet')?.remove();
    const sheet=document.createElement('div');
    sheet.className='store-update-sheet';
    const moduleUpdate=!!app.moduleUpdate;
    const version=moduleUpdate?app.moduleUpdate.version:android.version;
    const from=moduleUpdate?'v'+storeModuleVersion(app.moduleUpdate.id):(android.installed?'v'+(android.installedVersionName||android.installedVersionCode||'installed'):'not installed');
    const notes=moduleUpdate?(app.moduleCatalog?.changelog||app.changelog):android.changelog;
    const fine=moduleUpdate?'Only '+app.title+' is updated. Your saved data, templates and links stay in place, and Sheesh’s Phone is not updated.':'Only the Android app is updated. Its saved data stays in place, and Sheesh’s Phone is not updated.';
    sheet.innerHTML=`<section class="store-update-card" role="dialog" aria-modal="true" aria-labelledby="storeUpdateTitle"><h3 id="storeUpdateTitle">Update ${escapeHtml(app.title)}${moduleUpdate?'':' on Android'}</h3><p class="store-update-meta">${escapeHtml(from)} → <strong>v${escapeHtml(version||'')}</strong></p><ul class="store-update-notes">${(notes&&notes.length?notes:['Bug fixes and improvements.']).map(line=>'<li>'+escapeHtml(line)+'</li>').join('')}</ul><p class="store-update-fine">${escapeHtml(fine)}</p><div class="store-update-actions"><button type="button" class="store-secondary" data-update-cancel>Cancel</button><button type="button" class="store-primary" data-update-confirm>Update to v${escapeHtml(version||'')}</button></div></section>`;
    document.body.append(sheet);
    const close=()=>sheet.remove();
    sheet.addEventListener('click',event=>{if(event.target===sheet)close()});
    sheet.querySelector('[data-update-cancel]').onclick=close;
    sheet.querySelector('[data-update-confirm]').onclick=()=>{close();proceed()};
  }
  /* One tile in a horizontally scrolling shelf, the way the Play Store lays out
     its rows: swipe sideways for more apps, never a long vertical list. */
  function storeTile(a){
    const [status,off]=storeStatus(a);
    const android=storeAndroid(a);
    const action=a.external?(android.available?'Install':'Unavailable'):(a.installed&&a.onHome?'Open':'Install');
    const disabled=a.external&&(!android.available||(android.installed&&!storeNeedsUpdate(a)));
    return `<article class="store-tile" style="${storeTone(a)}"><button type="button" class="store-tile-main" data-store-detail="${a.id}">`+
      `<span class="store-tile-icon">${storeAppIcon(a)}</span>`+
      `<strong>${escapeHtml(a.title)}</strong>`+
      `<small>${escapeHtml(a.tagline)}</small>`+
      `<em><i class="store-dot ${off}"></i>${escapeHtml(status)}</em></button>`+
      `<button type="button" class="store-tile-action ${(a.installed&&a.onHome)||(android&&android.installed)?'installed':''}" data-store-action="${a.id}" ${disabled?'disabled':''}>${escapeHtml(action)}</button></article>`;
  }
  async function updateStoreModule(app,button){
    const spec=app?.moduleUpdate;if(!spec||!storeModuleNeedsUpdate(app))return;
    let url;try{url=new URL(spec.url)}catch(_){storeToast('Shytstore module URL is invalid.');return}
    if(url.protocol!=='https:'||url.hostname!=='raw.githubusercontent.com'||!url.pathname.startsWith('/awwsheeshh-ui/Sheesh-s-phone/main/store/modules/releases/')||url.search||url.hash){storeToast('Shytstore module source is not trusted.');return}
    if(!window.crypto?.subtle){storeToast('This device cannot verify the Shytstore module signature.');return}
    if(button){button.disabled=true;button.textContent='Verifying update…'}
    try{
      const response=await fetch(url.href,{cache:'no-store',credentials:'omit',redirect:'error'});
      if(!response.ok)throw new Error('The module package could not be downloaded.');
      const bytes=await response.arrayBuffer();if(bytes.byteLength>1_250_000)throw new Error('The Shytstore module exceeds the size limit.');
      const digest=await window.crypto.subtle.digest('SHA-256',bytes);
      const actual=[...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,'0')).join('');
      if(actual!==spec.sha256)throw new Error('The downloaded module did not match the Shytstore catalog checksum.');
      const bundle=JSON.parse(new TextDecoder().decode(bytes));
      if(bundle.schemaVersion!==1||bundle.appId!==spec.id||bundle.version!==spec.version||typeof bundle.assets?.js!=='string'||typeof bundle.assets?.css!=='string'||bundle.assets.js.length>1_000_000||bundle.assets.css.length>250_000)throw new Error('The Shytstore module package has an invalid format.');
      const cacheKey='shytphone:shytstore:module:'+spec.id+':v1';
      localStorage.setItem(cacheKey,JSON.stringify({...bundle,sha256:actual,installedAt:Date.now()}));
      storeToast(app.title+' is updated. Reloading Shytphone to apply it…');
      setTimeout(()=>window.location.reload(),350);
    }catch(error){
      storeToast(error?.message||'The Shytstore module update failed.');
      if(button){button.disabled=false;button.textContent='Update '+app.title+' in Shytstore to v'+spec.version}
    }
  }
  /* The search results and the Installed filter are lists, not shelves. */
  function storeRow(a){
    const [status,off]=storeStatus(a);
    const android=storeAndroid(a);
    return `<article class="store-app-row"><button type="button" class="store-app-main" data-store-detail="${a.id}"><span class="store-app-icon" style="${storeTone(a)}">${storeAppIcon(a)}</span><span class="store-app-copy"><strong>${escapeHtml(a.title)}</strong><small>${escapeHtml(a.tagline)}</small><em><i class="store-dot ${off}"></i>${escapeHtml(status)}</em></span></button><button type="button" class="store-app-action ${(a.installed&&a.onHome)||(android&&android.installed)?'installed':''}" data-store-action="${a.id}" ${android&&(!android.available||(android.installed&&!storeNeedsUpdate(a)))?'disabled':''}>${escapeHtml(storeActionLabel(a))}</button></article>`;
  }
  function storeDetailHtml(a){
    const [status,off]=storeStatus(a);
    const android=storeAndroid(a);
    const androidReady=!!android&&android.available;
    /* Two destinations, side by side: this phone, and Android. An app with no
       published Android build says so instead of hiding the button. */
    const installHere=a.external
      ? ''
      : `<button type="button" class="store-primary" data-store-action="${a.id}">${a.installed?(a.onHome?'Open app':'Install in Sheesh’s phone'):'Install'}</button>`;
    const moduleAction=a.moduleUpdate?`<button type="button" class="store-primary store-primary-module" data-store-module-update="${a.id}" ${storeModuleNeedsUpdate(a)?'':'disabled'}>${storeModuleNeedsUpdate(a)?'Update '+escapeHtml(a.title)+' in Shytstore to v'+escapeHtml(a.moduleUpdate.version):escapeHtml(a.title)+' is up to date in Shytstore'}</button>`:'';
    const installAndroid=a.external
      ? `<button type="button" class="store-primary" data-store-action="${a.id}" ${!androidReady||(android.installed&&!storeNeedsUpdate(a))?'disabled':''}>${!androidReady?'Android version unavailable':android.installed&&!storeNeedsUpdate(a)?'Installed on Android':android.installed?'Update Android app to v'+(android.version||''):'Install in Android'}</button>`
      : `<button type="button" class="store-secondary store-primary-android" data-store-android="${a.id}" ${!androidReady||(android.installed&&!storeNeedsUpdate(a))?'disabled':''}>${!androidReady?'Android version unavailable':android.installed&&!storeNeedsUpdate(a)?'Android version installed':android.installed?'Update Android app to v'+(android.version||''):'Install in Android'}</button>`;
    const manage=!a.external&&a.installed?`<div class="store-detail-section"><h3>Manage</h3><div class="store-card store-manage">${a.onHome?`<button type="button" class="store-remove" data-store-remove="${a.id}">Remove from home screen</button>`:''}<button type="button" class="store-uninstall" data-store-uninstall="${a.id}">Uninstall app</button></div></div>`:'';
    const moduleFacts=a.moduleUpdate?`<div><strong>Shytstore module</strong><span>v${escapeHtml(a.moduleUpdate.version)} · updated without replacing the phone app</span></div>`:'';
    const androidFacts=androidReady
      ? `<div><strong>Android app</strong><span>v${escapeHtml(android.version||'')}${android.installed?' · installed v'+escapeHtml(android.installedVersionName||android.installedVersionCode):''}</span></div><div><strong>Package</strong><span>${escapeHtml(android.packageName||'')}</span></div>`
      : `<div><strong>Android app</strong><span>${android?'Android version unavailable':'Android version unavailable'}</span></div>`;
    /* Only when an update is waiting: the published notes, in plain consumer
       language, so the page says what is new before anything is downloaded. */
    const moduleChangelog=a.moduleCatalog?.changelog||a.changelog||[];
    const whatsNew=storeModuleNeedsUpdate(a)||storeNeedsUpdate(a)
      ?`<div class="store-detail-section store-whatnew"><h3>What’s new in v${escapeHtml(a.moduleUpdate?.version||android.version||'')}</h3><ul class="store-card store-highlights">${((a.moduleUpdate?moduleChangelog:(android.changelog||[])).length?(a.moduleUpdate?moduleChangelog:android.changelog):['Bug fixes and improvements.']).map(line=>'<li>'+escapeHtml(line)+'</li>').join('')}</ul></div>`
      :'';
    const kind=a.moduleUpdate?'SHYTPHONE · MODULE':a.external?'ANDROID':androidReady?'SHYTPHONE + ANDROID':'SHYTPHONE';
    return `<header class="store-detail-top"><button type="button" data-store-back aria-label="Back to store">‹</button><span>APP DETAILS</span><button type="button" data-store-back aria-label="Close details">×</button></header>`+
    `<div class="store-detail-body" style="${storeTone(a)}"><div class="store-hero"><span class="store-detail-icon">${storeAppIcon(a)}</span><span class="store-category-label">${escapeHtml(a.category)} · ${kind}</span><h2>${escapeHtml(a.title)}</h2><p class="store-detail-tagline">${escapeHtml(a.tagline)}</p><span class="store-status"><i class="store-dot ${off}"></i>${escapeHtml(status)}</span></div>`+
    `<div class="store-detail-actions">${installHere}${moduleAction}${installAndroid}</div>`+
    whatsNew+
    `<div class="store-detail-section"><h3>About</h3><p class="store-detail-description">${escapeHtml(a.description)}</p></div>`+
    `<div class="store-detail-section"><h3>Highlights</h3><ul class="store-card store-highlights">${a.highlights.map(h=>'<li>'+escapeHtml(h)+'</li>').join('')}</ul></div>`+
    `<div class="store-detail-section"><h3>Good to know</h3><div class="store-card store-detail-facts"><div><strong>${a.moduleUpdate?'Built-in app module':androidReady?'Two ways to install':'Built in'}</strong><span>${a.moduleUpdate?'Runs inside Sheesh’s Phone':androidReady?'Run it inside Sheesh’s Phone, or install the Android version on its own':'Designed for Sheesh’s Phone'}</span></div>${moduleFacts}${androidFacts}<div><strong>Private by design</strong><span>Each edition uses its own app storage</span></div></div></div>`+
    manage+`</div>`;
  }
  /* Sheesh's Phone itself is not in the catalog (it is the catalog), so its own
     update used to live only in Settings while the store showed none at all.
     This row makes it explicit: the installed build, the newer one, and a button
     that opens the same verified update sheet. */
  let storePhoneUpdateState=null;
  async function renderStorePhoneUpdate(box){
    if(!box)return;
    const api=updater();
    if(!api){box.hidden=true;return}
    let state=storePhoneUpdateState;
    if(!state){try{state=storePhoneUpdateState=await api.getState()}catch(_){box.hidden=true;return}}
    if(!state){box.hidden=true;return}
    /* The row only exists when there is something to install. The oversized
       check-for-updates card is gone: the header ↻ already refreshes, and a card
       that only says "you are up to date" was noise above the shelves. */
    if(!state.updateAvailable){box.hidden=true;box.innerHTML='';box.classList.remove('is-available');return}
    const installed=state.installedVersionName||'this build';
    const latest=state.latestVersionName||'—';
    box.hidden=false;
    box.classList.add('is-available');
    box.innerHTML=`<div class="store-phone-update-copy"><span class="store-phone-update-tag">Sheesh’s Phone update</span><strong>v${escapeHtml(installed)} → v${escapeHtml(latest)}</strong><small>${state.critical?'Important update · ':''}Updates the phone app itself. Your apps, packs and data stay put.</small></div><button type="button" class="store-primary store-phone-update-action" data-phone-update>Update</button>`;
    const update=box.querySelector('[data-phone-update]');
    if(update)update.onclick=async()=>{try{const fresh=await api.getState();storePhoneUpdateState=fresh;showUpdateDialog(fresh)}catch(e){storeToast(e?.message||'The update service is unavailable in this build.')}};
  }

  function renderStore(){
    if(!appStoreView)return;
    const el=id=>document.getElementById(id);
    const cats=el('storeCategories'),list=el('storeList'),featured=el('storeFeatured'),detail=el('storeDetail');
    if(!cats||!list||!featured||!detail)return;
    renderStorePhoneUpdate(el('storePhoneUpdate'));
    const apps=storeApps(),q=storeQuery.trim().toLowerCase();
    /* "Updates" is the one list the top bar cannot give you: every app with a
       newer build waiting, in one place. */
    const hasUpdate=a=>storeModuleNeedsUpdate(a)||storeNeedsUpdate(a);
    const inFilter=(a,c)=>c==='All'||(c==='Installed'?a.installed:c==='New'?storeIsNew(a):c==='Updates'?hasUpdate(a):a.category===c);
    cats.innerHTML=storeFilters.map(c=>`<button type="button" data-store-category="${c}" class="${storeFilter===c?'active':''}" aria-pressed="${storeFilter===c}">${c}<i>${apps.filter(a=>inFilter(a,c)).length}</i></button>`).join('');
    appStoreView.querySelectorAll('[data-store-nav]').forEach(button=>button.classList.toggle('active',button.dataset.storeNav===(storeFilter==='Updates'?'updates':storeFilter==='New'?'new':'apps')));
    const found=apps.filter(a=>inFilter(a,storeFilter)&&(!q||(a.title+' '+a.category+' '+a.tagline+' '+a.description).toLowerCase().includes(q)));
    if(storeFilter==='New'&&!q){
      const freshOrder=storeNewPrefs().fresh;
      const isUpdate=a=>storeModuleNeedsUpdate(a)||storeNeedsUpdate(a);
      const versionOf=a=>String(a.moduleUpdate?.version||storeAndroid(a)?.version||'0.0.0').split('.').map(x=>Number.parseInt(x,10)||0);
      found.sort((a,b)=>{
        const ua=isUpdate(a),ub=isUpdate(b);if(ua!==ub)return ua?-1:1;
        if(ua&&ub){const av=versionOf(a),bv=versionOf(b);for(let i=0;i<3;i++)if(av[i]!==bv[i])return bv[i]-av[i];}
        const ai=freshOrder.indexOf(storeAndroid(a)?.id||a.moduleUpdate?.id||a.id),bi=freshOrder.indexOf(storeAndroid(b)?.id||b.moduleUpdate?.id||b.id);
        return (ai<0?Number.MAX_SAFE_INTEGER:ai)-(bi<0?Number.MAX_SAFE_INTEGER:bi);
      });
    }
    const localApps=apps.filter(a=>!a.external),onHome=localApps.filter(a=>a.onHome).length,sub=el('storeSubtitle');
    if(sub)sub.textContent=localApps.length?onHome+' of '+localApps.length+' built-in apps on your home screen':'Browse standalone Android apps and built-in experiences.';
    const clear=el('storeSearchClear');if(clear)clear.hidden=!storeQuery;
    const picks=q||storeFilter!=='All'?[]:storeFeaturedRoutes.map(r=>apps.find(a=>a.route===r)).filter(Boolean);
    featured.innerHTML=picks.map(a=>`<button type="button" class="store-feature" style="${storeTone(a)}" data-store-detail="${a.id}"><span class="store-feature-art">${storeAppIcon(a)}</span><span class="store-feature-badge">${escapeHtml(a.badge||'Featured')}</span><strong>${escapeHtml(a.title)}</strong><em>${escapeHtml(a.tagline)}</em></button>`).join('');
    el('storeListTitle').textContent=q?'Search results':storeFilter==='All'?'Explore apps':storeFilter==='Installed'?'Your apps':storeFilter==='Updates'?'Updates waiting':storeFilter+' apps';
    el('storeCount').textContent=found.length+' app'+(found.length===1?'':'s');
    if(!found.length){
      list.innerHTML='<div class="store-empty"><span>⌕</span><strong>No apps found</strong><p>Try another name or category.</p></div>';
    }else if(!q&&storeFilter==='All'){
      /* Play-Store style shelves: one horizontal row per category that you
         swipe through. Pending updates stay in the New tab instead of being
         repeated in a second copy of the same app. */
      const shelves=[];
      ['Productivity','Personal','Utilities'].forEach(c=>{const g=found.filter(a=>a.category===c);if(g.length)shelves.push([c,g])});
      list.innerHTML=shelves.map(([title,group])=>`<section class="store-group"><div class="store-group-head"><span>${escapeHtml(title)}</span><span>${group.length}</span></div><div class="store-carousel">${group.map(storeTile).join('')}</div></section>`).join('');
    }else{
      list.innerHTML=`<div class="store-group-body">${found.map(storeRow).join('')}</div>`;
    }
    const sel=storeSelected&&apps.find(x=>x.id===storeSelected);
    if(sel){appStoreView.classList.add('is-detail');detail.classList.remove('hidden');detail.innerHTML=storeDetailHtml(sel);return}
    storeSelected=null;appStoreView.classList.remove('is-detail');detail.classList.add('hidden');detail.replaceChildren();
  }
  appStoreView?.addEventListener('click',e=>{
    const t=e.target;if(!t.closest)return;
    const back=t.closest('[data-store-back]');if(back){storeSelected=null;renderStore();return}
    const find=id=>storeApps().find(x=>x.id===id);
    const refresh=t.closest('[data-store-refresh]');if(refresh){refreshRemoteStore();return}
    const moduleButton=t.closest('[data-store-module-update]');if(moduleButton){const app=find(moduleButton.dataset.storeModuleUpdate);if(app?.moduleUpdate)storeUpdateSheet(app,()=>updateStoreModule(app,moduleButton));return}
    const remove=t.closest('[data-store-remove]');
    if(remove){const a=find(remove.dataset.storeRemove);window.ShytphoneLauncher?.remove(remove.dataset.storeRemove);renderStore();storeToast((a?a.title:'App')+' removed from home screen');return}
    const uninstall=t.closest('[data-store-uninstall]');
    if(uninstall){const a=find(uninstall.dataset.storeUninstall);if(confirm('Uninstall this app from Shytphone? Its saved data will be kept. You can install it again from Shyt Store.')){window.ShytphoneLauncher?.uninstall(uninstall.dataset.storeUninstall);renderStore();storeToast((a?a.title:'App')+' uninstalled')}return}
    const internal=t.closest('[data-store-internal]');
    if(internal){
      const route=internal.dataset.storeInternal;
      if(!route||!window.ShytphoneLauncher?.install(route)){storeToast('This app is not available inside Sheesh’s Phone yet.');return}
      const obtained=storeApps().find(x=>x.route===route&&storeAndroid(x));
      if(obtained)dropFromStoreNew(storeAndroid(obtained).id);
      storeSelected=null;renderStore();closeApp();openApp(route);return;
    }
    const action=t.closest('[data-store-action]');
    if(action){const a=find(action.dataset.storeAction);if(!a)return;
      if(a.external){installAndroidApp(a,action);return}
      if(!a.installed||!a.onHome){window.ShytphoneLauncher?.install(a.id);renderStore();storeToast(a.title+' added to home screen')}else{storeSelected=null;renderStore();closeApp();openApp(a.route)}return}
    /* The second button on a detail page: the same app, installed on Android. */
    const androidAction=t.closest('[data-store-android]');
    if(androidAction){const a=find(androidAction.dataset.storeAndroid);if(a)installAndroidApp(a,androidAction);return}
    const nav=t.closest('[data-store-nav]');
    if(nav){
      storeFilter=nav.dataset.storeNav==='updates'?'Updates':nav.dataset.storeNav==='new'?'New':'All';
      storeQuery='';const input=document.getElementById('storeSearch');if(input)input.value='';
      renderStore();return;
    }
    const category=t.closest('[data-store-category]');if(category){storeFilter=category.dataset.storeCategory;renderStore();return}
    if(t.closest('#storeSearchClear')){storeQuery='';const s=document.getElementById('storeSearch');if(s){s.value='';s.focus()}renderStore();return}
    const item=t.closest('[data-store-detail]');if(item){storeSelected=item.dataset.storeDetail;renderStore();const d=document.getElementById('storeDetail');if(d)d.scrollTop=0}
  });
  document.getElementById('storeSearch')?.addEventListener('input',e=>{storeQuery=e.target.value;renderStore()});
  appStoreView?.addEventListener('keydown',e=>{if(e.key==='Escape'&&storeSelected){e.stopPropagation();storeSelected=null;renderStore()}});

  const rumiPending = new Map();
  function rumiErrorPanel(view, title, message) {
    if (!view) return;
    view.innerHTML = '';
    const box = document.createElement('div');
    box.style.cssText = 'padding:24px;color:var(--text,#eef0f6)';
    const h = document.createElement('strong'); h.textContent = title + ' could not open';
    const p = document.createElement('p'); p.textContent = String(message || 'Unknown error');
    const back = document.createElement('button'); back.type = 'button'; back.textContent = 'Back'; back.className = 'back-btn';
    back.addEventListener('click', () => window.SheeshCloseApp?.());
    box.append(h, p, back); view.appendChild(box);
  }
  function runRumiOpen(view, title, open, isReady, readyEvent, hubMode = false) {
    const attempt = () => {
      try {
        Promise.resolve(open()).catch(e => {
          console.warn('[' + title + '] open failed', e);
          if (!hubMode) rumiErrorPanel(view, title, e?.message || e);
        });
      } catch (e) {
        console.warn('[' + title + '] open failed', e);
        if (!hubMode) rumiErrorPanel(view, title, e?.message || e);
      }
    };
    if (isReady()) { attempt(); return; }
    if (rumiPending.has(title)) return;
    if (view && !view.children.length) view.innerHTML = '<div style="padding:24px">Loading ' + title + '…</div>';
    let done = false;
    const finish = () => {
      if (done) return;
      done = true; clearTimeout(timer); clearInterval(poll); rumiPending.delete(title);
      if (readyEvent) window.removeEventListener(readyEvent, onReady);
      if (isReady()) attempt();
      else rumiErrorPanel(view, title, 'Its script did not load. Please restart the app or reinstall the latest build.');
    };
    const onReady = () => finish();
    if (readyEvent) window.addEventListener(readyEvent, onReady);
    const poll = setInterval(() => { if (isReady()) finish(); }, 150);
    const timer = setTimeout(finish, 4000);
    rumiPending.set(title, true);
  }

  function openApp(name) {
    if (name !== 'manifest-it') window.ManifestIt?.close?.();
    if (name !== 'orbiAi') window.ShytphonePreviousApp = name;
    window.ShytphoneActiveApp = name;
    unmountLyfTodo();window.ShytphoneGoals?.unmountEmbedded?.();window.ShytphoneRecords?.close?.();window.ShytphoneRefocus?.close?.();window.SheeshLyfPro?.close?.();
    if(name!=='notes')closeSecretNotes();
    [galleryView, galleryProView, griplyView, refocusProView, musicView, musicV2View, appStoreView, toolboxView, notesView, claudeJournalView, journal2View, lyfProView, todoView, widgetGalleryView, calculatorView, clockView, shytLyfView, settingsView, rumiHomeView, goalsView, refocusView, recordsView, manifestItView, nightmareView, browserView, rumiDailyView, rumiAiView, rumiChatView, rumiHubView, claudeRumiView].forEach(v => v && v.classList.add('hidden'));    // The diagnostics screen keeps a native event subscription while open. Left
    // subscribed behind another view it became a second executor for tool calls
    // the chat was already answering, and two tool-result turns desynced the
    // conversation. Leaving any view drops it; the hub re-opens it per page.
    try { window.RumiAi?.close?.(); } catch (_) {}    try { window.WidgetGallery?.ui?.close?.(); } catch (_) {}
    if (name === 'appstore') { appStoreView?.classList.remove('hidden'); renderStore(); if(!storeLastRefresh||Date.now()-storeLastRefresh>60000)refreshRemoteStore({silent:true}); }
    if (name === 'toolbox') { toolboxView?.classList.remove('hidden'); window.ToolboxApp?.open?.(); }
    if (name === 'gallery') { galleryView?.classList.remove('hidden'); loadGallery(); }
    if (name === 'galleryPro') { galleryProView?.classList.remove('hidden'); window.GalleryProApp?.open?.(); }
    if (name === 'griply') { griplyView?.classList.remove('hidden'); window.GriplyApp?.open?.(); }
    if (name === 'music') { musicView?.classList.remove('hidden'); window.ShytphoneMusic?.open(); }
    if (name === 'musicV2') { musicV2View?.classList.remove('hidden'); window.ShytphoneMusicV2?.open(); }
    if (name === 'about') aboutView?.classList.remove('hidden');
    if (name === 'notes') { notesView?.classList.remove('hidden'); if(!notesLoaded)loadNotesFromCloud(); else try { renderNotes(); } catch(_){} }
    if (name !== 'journal2') { try { window.ShytphoneJournal2?.close(); } catch (_) {} }
    if (name === 'journal') { claudeJournalView?.classList.remove('hidden'); window.ShytphoneClaudeJournal?.open(); }
    if (name === 'journal2') { journal2View?.classList.remove('hidden'); window.ShytphoneJournal2?.open(); }
    if (name === 'sheeshLyfPro') { lyfProView?.classList.remove('hidden'); window.SheeshLyfPro?.open?.(); }
    // 'widgets' / 'widgetPro' are the retired apps; old shortcuts and recents land in Widget Gallery.
    if (name === 'widgetGallery' || name === 'widgets' || name === 'widgetPro' || name === 'widget-pro') { widgetGalleryView?.classList.remove('hidden'); window.WidgetGallery?.ui?.open(); }
    if (name === 'calculator') calculatorView?.classList.remove('hidden');
    if (name === 'clock') { clockView?.classList.remove('hidden'); try{startClockApp()}catch(_){} }
    if (name === 'todo') { todoView?.classList.remove('hidden'); todoTab = 'today'; try { renderTodos(); loadTodosCloud(); } catch(_){} }
    if (name === 'shytlyf') { shytLyfView?.classList.remove('hidden'); if(!lyfLoaded)loadShytLyfFromCloud(); else renderShytLyf(); }
    if (name === 'settings') { settingsView?.classList.remove('hidden'); renderPhoneSettings(); }
    if (name === 'rumiHome') { rumiHomeView?.classList.remove('hidden'); window.RumiHome?.open?.(); renderRumiNativeSettings(); }
    if (name === 'goals') { goalsView?.classList.remove('hidden'); window.ShytphoneGoals?.open(); }
    if (name === 'manifest-it') { manifestItView?.classList.remove('hidden'); window.ManifestIt?.open?.(); }
    if (name === 'refocus') { refocusView?.classList.remove('hidden'); window.ShytphoneRefocus?.open(); }
    if (name === 'refocusPro') { refocusProView?.classList.remove('hidden'); window.RefocusPro?.open(); }
    if (name === 'records') { recordsView?.classList.remove('hidden'); window.ShytphoneRecords?.open(); }
    if (name === 'nightmare') { nightmareView?.classList.remove('hidden'); window.NightmareApp?.open(); }
    if (name === 'browser') { browserView?.classList.remove('hidden'); openBrowser(); }
    if (name === 'rumiDaily') { rumiDailyView?.classList.remove('hidden'); window.RumiIntegration?.openView?.(); }
    if (name === 'orbiAi') {
      rumiHubView?.classList.remove('hidden');
      runRumiOpen(rumiHubView, 'Orbi AI', () => window.RumiAiHub?.open?.({ page: 'chat' }), () => !!window.RumiAiHub?.open, null, true);
    }
    if (name === 'claudeRumi') {
      claudeRumiView?.classList.remove('hidden');
      runRumiOpen(claudeRumiView, 'Claude AI', () => window.ClaudeRumiApp?.open?.(claudeRumiView), () => !!window.ClaudeRumiApp?.open, 'claude-rumi:ready');
    }
    try { tg?.BackButton?.show(); } catch (_) {}
  }
  /* Single Gallery implementation: other scripts (and the share-sheet bridge)
     reload through here instead of rendering a second, competing grid. */
  window.ShytphoneGallery = {
    load: (append = false) => loadGallery(append),
    reload: () => { galleryItems = []; galleryLoaded = false; gallerySelection.clear(); renderGallery(); return loadGallery(); },
    items: () => galleryItems.slice(),
    isVideo: galleryItemIsVideo,
    clearSelection: () => { gallerySelection.clear(); renderGallery(); }
  };
  window.ShytphoneOpenApp = openApp;
  function closeApp() {
    if (window.ShytphoneRefocus?.locked?.()) { try { window.ShytphoneRefocus.nudge(); } catch (_) {} return; }
    if(galleryMeta.albumId==='__trash__'){galleryMeta.albumId='all';saveGalleryMeta()}gallerySelection.clear();document.getElementById('galleryTrashLock')?.classList.add('hidden');document.getElementById('gallerySheetBackdrop')?.classList.add('hidden');
    try { window.SheeshLyfPro?.close?.(); } catch (_) {}
    try { window.ShytphoneClaudeJournal?.close(); } catch (_) {}
    try { window.ShytphoneJournal2?.close(); } catch (_) {}
    try { window.ShytphoneRecords?.close?.(); } catch (_) {}
    try { window.ShytphoneRefocus?.close?.(); } catch (_) {}
    try { window.RefocusPro?.close?.(); } catch (_) {}
    try { window.ManifestIt?.close?.(); } catch (_) {}
    try { window.GriplyApp?.close?.(); } catch (_) {}
    unmountLyfTodo();window.ShytphoneGoals?.unmountEmbedded?.();
    closeSecretPinModal();
    closeSecretNotes();
    if (taskEditor && !taskEditor.classList.contains('hidden')) { saveCurrentTask(); closeTaskEditor(); }
    if (currentNoteId && !noteEditor?.classList.contains('hidden')) { saveCurrentNote(); noteEditor?.classList.add('hidden'); currentNoteId = null; }
    [galleryView, galleryProView, griplyView, refocusProView, musicView, musicV2View, appStoreView, toolboxView, aboutView, notesView, claudeJournalView, journal2View, lyfProView, todoView, widgetGalleryView, calculatorView, clockView, shytLyfView, settingsView, rumiHomeView, goalsView, refocusView, recordsView, manifestItView, nightmareView, browserView, rumiDailyView, rumiAiView, rumiChatView, rumiHubView, claudeRumiView, noteEditor, taskEditor, listSheet].forEach(v => v && v.classList.add('hidden'));    try { window.RumiAi?.close?.(); } catch (_) {}
    try { window.ClaudeRumiApp?.close?.(); } catch (_) {}
    try { tg?.BackButton?.hide(); } catch (_) {}
  }
  window.SheeshCloseApp = closeApp;
  // Delegated so icons that appear later (launcher rebuilds, Widget Pro injected
  // from a loader) still open their app instead of doing nothing.
  document.addEventListener('click', (event) => {
    const btn = event.target.closest?.('[data-open]');
    if (!btn) return;
    openApp(btn.dataset.open);
  });
  document.querySelectorAll('[data-close]').forEach(btn => btn.addEventListener('click', closeApp));
  function navigateBack() {
    if (window.ShytphoneLauncherEdit?.back()) return true;
    if (window.WidgetGallery?.ui?.back?.()) return true;
    if (galleryProView && !galleryProView.classList.contains('hidden') && window.GalleryProApp?.back()) return true;
    const pinModal=document.getElementById('secretPinModal');
    if(pinModal&&!pinModal.classList.contains('hidden')){closeSecretPinModal();return true}
    const accessModal=document.getElementById('accessManagerView');
    if(accessModal&&!accessModal.classList.contains('hidden')){accessModal.classList.add('hidden');return true}
    const shade=document.getElementById('simShade');
    if(shade&&shade.classList.contains('open')){shade.querySelector('#simShadeBackdrop')?.click();return true}
    const viewer=document.getElementById('galleryViewer');
    if(viewer&&!viewer.classList.contains('hidden')){viewer.classList.add('hidden');return true}
    const storeDet=document.getElementById('storeDetail');
    if(storeDet&&!storeDet.classList.contains('hidden')){storeDet.classList.add('hidden');return true}
    if (lyfProView && !lyfProView.classList.contains('hidden') && window.SheeshLyfPro?.back?.()) return true;
    if (musicView && !musicView.classList.contains('hidden') && window.ShytphoneMusic?.back?.()) return true;
    if (musicV2View && !musicV2View.classList.contains('hidden') && window.ShytphoneMusicV2?.back?.()) return true;
    if (griplyView && !griplyView.classList.contains('hidden') && window.GriplyApp?.back?.()) return true;
    if (claudeJournalView && !claudeJournalView.classList.contains('hidden') && window.ShytphoneClaudeJournal?.back?.()) return true;
    if (journal2View && !journal2View.classList.contains('hidden') && window.ShytphoneJournal2?.back?.()) return true;
    if (listSheet && !listSheet.classList.contains('hidden')) { listSheet.classList.add('hidden'); return true; }
    if (shytLyfView && !shytLyfView.classList.contains('hidden') && document.querySelector('#lyfPanel [data-goal-cancel]')) { document.querySelector('#lyfPanel [data-goal-cancel]').click(); return true; }
    if (shytLyfView && !shytLyfView.classList.contains('hidden') && lyfTab !== 'todo') { lyfTab='todo'; renderShytLyf(); return true; }
    if (!taskEditor?.classList.contains('hidden')) { try{saveCurrentTask()}catch(_){} closeTaskEditor(); return true; }
    if (!noteEditor?.classList.contains('hidden')) { try{saveCurrentNote()}catch(_){} noteEditor.classList.add('hidden');currentNoteId=null;formatToolbar?.classList.remove('open');return true; }
    if (refocusView && !refocusView.classList.contains('hidden') && window.ShytphoneRefocus?.back?.()) return true;
    if (refocusProView && !refocusProView.classList.contains('hidden') && window.RefocusPro?.back?.()) return true;
    if (goalsView && !goalsView.classList.contains('hidden') && window.ShytphoneGoals?.back()) return true;
    const anyOpen=[galleryView, galleryProView, griplyView, refocusProView, musicView, musicV2View, appStoreView, toolboxView, aboutView, notesView, claudeJournalView, journal2View, lyfProView, todoView, widgetGalleryView, calculatorView, clockView, shytLyfView, settingsView, rumiHomeView, goalsView, refocusView, recordsView, manifestItView, nightmareView, browserView, rumiDailyView, rumiAiView, rumiChatView, rumiHubView, claudeRumiView].some(v=>v&&!v.classList.contains('hidden'));    if(!anyOpen)return false;
    closeApp();
    return true;
  }
  window.SheeshNavigateBack = navigateBack;
  try {
    tg?.BackButton?.onClick(navigateBack);
  } catch (_) {}

  let pageIdx = window.__launcherPageIndex || 0, startX = 0;
  viewport?.addEventListener('touchstart', e => { startX = e.touches[0].clientX; }, { passive: true });
  viewport?.addEventListener('touchend', e => {
    if (window.__shytphoneDragging || Date.now() < (window.__launcherSuppressSwipeUntil || 0)) return;
    pageIdx = window.__launcherPageIndex ?? pageIdx;
    const dx = e.changedTouches[0].clientX - startX;
    if (Math.abs(dx) < 50) return;
    if (dx < 0 && pageIdx < document.querySelectorAll('.pages > .page').length - 1) pageIdx++;
    if (dx > 0 && pageIdx > 0) pageIdx--;
    window.__launcherPageIndex = pageIdx;
    pages.style.transform = `translateX(-${pageIdx * 100}%)`;
  }, { passive: true });

  // ==================== NOTES ====================
  let notes = [];
  let notesLoaded = false, notesSaveTimer = null, notesSaveBusy = false, notesSaveAgain = false, notesLegacyImport = false;
  let notesVersion=0,notesCloudReady=false,notesGeneration=0;
  const notesBackupKey='shytphone-notes-unsynced-v1';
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
    if (window.__SHEESH_STANDALONE_APP === 'notes') {
      let saved = [];
      try {
        const raw = scopedStorage.getItem(notesBackupKey) ?? scopedStorage.getItem('shytphone-notes-v1');
        const parsed = raw ? JSON.parse(raw) : [];
        if (Array.isArray(parsed)) saved = parsed;
      } catch (_) {}
      notes = saved;
      notesLoaded = true;
      notesCloudReady = false;
      if(repairDuplicateNotes()){try{scopedStorage.setItem(notesBackupKey,JSON.stringify(notes))}catch(_){}}
      if (status) status.textContent = '';
      renderNotes();
      return;
    }
    if (status) status.textContent = 'Loading your private notes…';
    callNotesEndpoint({ action: 'load' }, (error, result) => {
      if (error) {
        if (status) status.textContent = 'Could not load your notes. Check Telegram connection and reopen Notes.';
        console.warn('Notes load failed', error);
        return;
      }
      let backup=null;try{const raw=scopedStorage.getItem(notesBackupKey);if(raw!==null)backup=JSON.parse(raw)}catch(_){}
      if(Array.isArray(backup)){
        notes=backup;notesLoaded=true;notesCloudReady=false;
        if(status)status.textContent='Unsynced device copy. Keep this device data; cloud notes have not been overwritten.';
        document.getElementById('notesSyncResolve')?.classList.remove('hidden');
        renderNotes();return;
      }
      notesVersion=Number.isSafeInteger(result?.updatedAt)?result.updatedAt:0;notesCloudReady=true;
      notes = Array.isArray(result?.notes) ? result.notes : [];
      if(repairDuplicateNotes()){saveNotes();if(status)status.textContent='Merged duplicated copies of the same note. The copies are kept in the conflict backup.'}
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
    if (!notesLoaded || !notesCloudReady) return;
    if (notesSaveTimer) { clearTimeout(notesSaveTimer); notesSaveTimer = null; }
    if (notesSaveBusy) { notesSaveAgain = true; return; }
    notesSaveBusy = true;
    const snapshot = notes.map(n => ({ ...n })),generation=notesGeneration;
    callNotesEndpoint({ action: 'save', notes: snapshot, expectedUpdatedAt: notesVersion }, (error,result) => {
      notesSaveBusy = false;
      if (error || !result?.ok) {
        if(result?.conflict){notesCloudReady=false;document.getElementById('notesSyncResolve')?.classList.remove('hidden')}
        const status = document.getElementById('notesStatus');
        if (status) status.textContent = result?.conflict?'Notes changed on another device. Your unsynced copy is saved here.':'Notes could not sync. Your unsynced copy is saved here.';
        console.warn('Notes save failed', error);
      } else {
        notesVersion=result.updatedAt;
        if(generation===notesGeneration)scopedStorage.removeItem(notesBackupKey);
        if (notesLegacyImport) { try { scopedStorage.removeItem('shytphone-notes-v1'); } catch (_) {} notesLegacyImport = false; }
        const status = document.getElementById('notesStatus');
        if (status) status.textContent = '';
      }
      if (notesSaveAgain) { notesSaveAgain = false; flushNotesToCloud(); }
    });
  }
  const notesConflictBackup='shytphone-notes-conflict-backup-v1';
  showSyncBackup('notesSyncBackup',notesConflictBackup);
  document.getElementById('notesSyncBackup')?.addEventListener('click',()=>downloadSyncBackup('notes',notesConflictBackup));
  document.getElementById('notesSyncResolve')?.addEventListener('click',()=>{
    if(notesSaveBusy)return;
    const useDevice=confirm('Use Notes from this device? The cloud copy will be backed up on this device before it is replaced.');
    if(!useDevice&&!confirm('Use cloud Notes instead? This device copy will be backed up before it is replaced. Cancel keeps both unchanged.'))return;
    const generation=notesGeneration;
    callNotesEndpoint({action:'load'},(error,result)=>{
      if(error||!Array.isArray(result?.notes)||!Number.isSafeInteger(result?.updatedAt)){alert('Could not load the cloud copy. Nothing was changed.');return}
      if(generation!==notesGeneration||!noteEditor?.classList.contains('hidden')){alert('A note changed while resolving. Close the editor and try again.');return}
      try{scopedStorage.setItem(notesConflictBackup,JSON.stringify(useDevice?result.notes:notes))}catch(_){alert('Could not save a backup on this device. Nothing was changed.');return}
      showSyncBackup('notesSyncBackup',notesConflictBackup);notesVersion=result.updatedAt;notesCloudReady=true;
      document.getElementById('notesSyncResolve')?.classList.add('hidden');
      if(useDevice)flushNotesToCloud();else{notes=result.notes;scopedStorage.removeItem(notesBackupKey);renderNotes()}
    });
  });
  /* One note must never become many.
     Copies named "... (conflict copy)" (or repeated copies of copies) are the same
     note wearing a longer name: they are folded back into the oldest-but-newest
     version, and every discarded copy is preserved in the conflict backup so
     nothing is silently thrown away. */
  const CONFLICT_SUFFIX=/\s*\(conflict copy\)\s*$/i;
  function noteRootTitle(title){
    let t=String(title||'').trim(),guard=0;
    while(CONFLICT_SUFFIX.test(t)&&guard++<20)t=t.replace(CONFLICT_SUFFIX,'').trim();
    return t;
  }
  function repairDuplicateNotes(){
    if(!Array.isArray(notes)||notes.length<2)return 0;
    const groups=new Map();
    for(const note of notes){
      const key=(noteRootTitle(note.title)||'untitled').toLowerCase();
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(note);
    }
    const keep=new Set(),dropped=[];
    for(const [,group] of groups){
      if(group.length===1){keep.add(group[0]);continue}
      /* Same lineage: the copy that was edited last wins, so no text is lost. */
      const winner=group.reduce((best,note)=>((Number(note.updated)||0)>(Number(best.updated)||0)?note:best),group[0]);
      winner.title=noteRootTitle(winner.title)||winner.title;
      keep.add(winner);
      group.filter(note=>note!==winner).forEach(note=>dropped.push(note));
    }
    if(!dropped.length)return 0;
    try{
      const previous=JSON.parse(scopedStorage.getItem(notesConflictBackup)||'[]');
      scopedStorage.setItem(notesConflictBackup,JSON.stringify((Array.isArray(previous)?previous:[]).concat(dropped)));
      showSyncBackup('notesSyncBackup',notesConflictBackup);
    }catch(_){}
    notes=notes.filter(note=>keep.has(note));
    return dropped.length;
  }
  function saveNotes() {
    if (!notesLoaded) return;
    notesGeneration++;scopedStorage.setItem(notesBackupKey,JSON.stringify(notes));
    if (notesSaveTimer) clearTimeout(notesSaveTimer);
    notesSaveTimer = setTimeout(flushNotesToCloud, 450);
  }
  const notesViewModeKey='shytphone-notes-view-mode-v1';
  let notesViewMode=scopedStorage.getItem(notesViewModeKey)||'grid';
  let notesArchiveMode=false;
  const selectedNoteIds=new Set();
  let noteSelectionTimer=null,noteLongPressTriggered=false;
  const noteSelectionBar=document.getElementById('notesSelectionBar');
  function renderNoteSelection(){
    const count=selectedNoteIds.size;
    noteSelectionBar?.classList.toggle('hidden',!count);
    const label=document.getElementById('notesSelectionCount');if(label)label.textContent=count+' selected';
    document.getElementById('notesSelectionDelete')?.toggleAttribute('disabled',!count);
    document.getElementById('notesSelectionCancel')?.classList.toggle('hidden',!count);
    document.querySelectorAll('#notesGrid .note-card').forEach(card=>card.classList.toggle('selected',selectedNoteIds.has(card.dataset.id)));
  }
  function toggleNoteSelection(id){if(selectedNoteIds.has(id))selectedNoteIds.delete(id);else selectedNoteIds.add(id);renderNoteSelection()}
  function clearNoteSelection(){selectedNoteIds.clear();renderNoteSelection()}
  document.getElementById('notesSelectionCancel')?.addEventListener('click',clearNoteSelection);
  document.getElementById('notesSelectionDelete')?.addEventListener('click',()=>{
    if(!selectedNoteIds.size)return;
    const count=selectedNoteIds.size;if(!confirm('Delete '+count+' selected note'+(count===1?'':'s')+'? This cannot be undone.'))return;
    notes=notes.filter(n=>!selectedNoteIds.has(n.id));clearNoteSelection();saveNotes();renderNotes();
  });
  document.getElementById('notesArchiveToggle')?.addEventListener('click',e=>{notesArchiveMode=!notesArchiveMode;clearNoteSelection();e.currentTarget.setAttribute('aria-label',notesArchiveMode?'Show active notes':'Show archived notes');e.currentTarget.title=notesArchiveMode?'Back to Notes':'Archive';renderNotes()});
  function renderNotes() {
    const grid = document.getElementById('notesGrid');
    const empty = document.getElementById('notesEmpty');
    if (!grid) return;
    const query=notesQuery.trim().toLowerCase();
    const sorted = [...notes].filter(n=>!!n.archived===notesArchiveMode&&!!n.secret===notesSecretMode).filter(n=>!query||((n.title||'')+' '+(n.content||'').replace(/<[^>]+>/g,' ')).toLowerCase().includes(query)).sort((a,b) => (b.pinned?1:0)-(a.pinned?1:0) || (b.updated||0)-(a.updated||0));
    empty.style.display = sorted.length ? 'none' : '';
    grid.classList.toggle('list-view',notesViewMode==='list');
    const title=document.getElementById('notesTitleText');if(title)title.textContent=notesSecretMode?'Secret Notes':'Notes';
    grid.innerHTML = sorted.map(n => `<div class="note-card ${n.pinned ? 'pinned' : ''}" data-id="${escapeHtml(n.id)}" aria-selected="${selectedNoteIds.has(n.id)}"><div class="note-card-title">${escapeHtml(n.title || 'Untitled')}</div><div class="note-card-body">${escapeHtml((n.content || '').replace(/<[^>]+>/g, ' ').slice(0, 120))}</div><span class="note-card-selected-mark" aria-hidden="true"><svg viewBox="0 0 20 20"><path d="m4 10 4 4 8-9"/></svg></span></div>`).join('');
    grid.querySelectorAll('.note-card').forEach(card=>{
      card.addEventListener('pointerdown',()=>{noteLongPressTriggered=false;clearTimeout(noteSelectionTimer);noteSelectionTimer=setTimeout(()=>{noteLongPressTriggered=true;toggleNoteSelection(card.dataset.id);if(navigator.vibrate)navigator.vibrate(20)},430)});
      ['pointerup','pointercancel','pointerleave'].forEach(type=>card.addEventListener(type,()=>clearTimeout(noteSelectionTimer)));
      card.addEventListener('contextmenu',e=>{e.preventDefault();clearTimeout(noteSelectionTimer);if(noteLongPressTriggered)return;noteLongPressTriggered=true;toggleNoteSelection(card.dataset.id)});
      card.addEventListener('click',()=>{if(noteLongPressTriggered){noteLongPressTriggered=false;return}if(selectedNoteIds.size){toggleNoteSelection(card.dataset.id);return}openNoteEditor(card.dataset.id)});
    });
    renderNoteSelection();
  }
  let currentNoteId = null;
  const editorTitle = document.getElementById('editorTitle');
  const editorContent = document.getElementById('editorContent');
  const formatToolbar = document.getElementById('formatToolbar');
  const formatFab = document.getElementById('formatFab');
  const textColorRow = document.getElementById('textColorRow');
  const noteImageInput = document.getElementById('noteImageInput');
  let noteUndoStack=[],noteRedoStack=[],noteHistoryTimer=null,noteHistoryApplying=false;
  const noteUndoButton=document.getElementById('noteUndo'),noteRedoButton=document.getElementById('noteRedo');
  function noteSnapshot(){return {title:editorTitle?.innerHTML||'',content:editorContent?.innerHTML||''}}
  function updateNoteHistoryButtons(){if(noteUndoButton)noteUndoButton.disabled=noteUndoStack.length<2;if(noteRedoButton)noteRedoButton.disabled=!noteRedoStack.length}
  function pushNoteHistory(){if(noteHistoryApplying||!currentNoteId)return;const snap=noteSnapshot(),last=noteUndoStack[noteUndoStack.length-1];if(last&&last.title===snap.title&&last.content===snap.content)return;noteUndoStack.push(snap);if(noteUndoStack.length>80)noteUndoStack.shift();noteRedoStack=[];updateNoteHistoryButtons()}
  function applyNoteHistory(snap){noteHistoryApplying=true;if(editorTitle)editorTitle.innerHTML=snap.title;if(editorContent)editorContent.innerHTML=snap.content;bindNoteImages(editorContent);bindNoteChecks(editorContent);linkifyNote(editorContent);saveCurrentNote();noteHistoryApplying=false;updateNoteHistoryButtons()}
  function noteHistoryStep(direction){const from=direction==='undo'?noteUndoStack:noteRedoStack,to=direction==='undo'?noteRedoStack:noteUndoStack;if(from.length<(direction==='undo'?2:1))return;to.push(noteSnapshot());if(direction==='undo')from.pop();const target=direction==='undo'?from[from.length-1]:from.pop();if(target)applyNoteHistory(target)}
  noteUndoButton?.addEventListener('click',()=>noteHistoryStep('undo'));noteRedoButton?.addEventListener('click',()=>noteHistoryStep('redo'));
  const TEXT_COLORS = ['#f2f0fa','#ff8a8a','#f5d89c','#a8e6cf','#7eb8f7','#c7b8f3','#f8a4c8','#8fd4a8'];

  function openNoteEditor(id) {
    if (!notesLoaded) { loadNotesFromCloud(); return; }
    let n = notes.find(x => x.id === id);
    if (!n) { n = { id: uid(), title: '', content: '', pinned: false, archived: false, secret:notesSecretMode, created: Date.now(), updated: Date.now() }; notes.unshift(n); saveNotes(); }
    currentNoteId = n.id;
    if (editorTitle) editorTitle.textContent = n.title || '';
    if (editorContent) editorContent.innerHTML = sanitizeNoteHtml(n.content);
    document.getElementById('editorPin')?.classList.toggle('active-pin', !!n.pinned);
    noteEditor.classList.remove('hidden');
    formatToolbar?.classList.remove('open');
    noteUndoStack=[noteSnapshot()];noteRedoStack=[];updateNoteHistoryButtons();
    try{resetEditorSaveButton()}catch(_){}
    bindNoteImages(editorContent);
    bindNoteChecks(editorContent);
    linkifyNote(editorContent);
    try { tg?.BackButton?.show(); } catch (_) {}
  }
  function saveCurrentNote() {
    if (!currentNoteId || !notesLoaded) return;
    const n = notes.find(x => x.id === currentNoteId);
    if (!n) return;
    const previousTitle=n.title||'',previousContent=n.content||'';
    n.title = (editorTitle?.innerText || '').trim();
    const savedContent = editorContent?.cloneNode(true);
    savedContent?.querySelectorAll('.note-img-wrap').forEach(wrap => { wrap.removeAttribute('data-bound'); wrap.classList.remove('selected'); });
    n.content = sanitizeNoteHtml(savedContent?.innerHTML || '');
    n.updated = Date.now();
    const plain = (editorContent?.innerText || '').trim();
    if (!n.title && !plain && !savedContent?.querySelector('img')) notes = notes.filter(x => x.id !== currentNoteId);
    saveNotes(); renderNotes();
    if(n.title!==previousTitle||n.content!==previousContent)window.ShytphoneNotifications?.notify({app:'Notes',title:'Note saved',body:n.title||'Your note was saved.'});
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
  function noteSettingsCall(input){
    return new Promise((resolve,reject)=>{
      if(!tg?.Serverless?.call){reject(new Error('Secret Notes lock is unavailable right now.'));return}
      try{tg.Serverless.call('note_settings',input,(error,response)=>{
        if(response===undefined){if(error instanceof Error||error?.message||error?.error){reject(error);return}response=error;error=null}
        if(error){reject(error);return}const result=response?.result??response;
        if(result?.error)reject(new Error(result.error));else resolve(result);
      })}catch(error){reject(error)}
    });
  }

  let secretModalMode='unlock';
  let secretUnlockBusy=false;
  function closeSecretPinModal(){
    const modal=document.getElementById('secretPinModal');
    if(!modal)return;
    modal.classList.add('hidden');
    const errEl=document.getElementById('secretPinError');
    if(errEl){errEl.textContent='';errEl.classList.add('hidden');}
    ['secretPinCurrent','secretPinInput','secretPinConfirm'].forEach(id=>{const el=document.getElementById(id);if(el)el.value='';});
    document.getElementById('secretPinResetBox')?.classList.add('hidden');
    document.getElementById('secretPinForm')?.classList.remove('hidden');
  }
  function showSecretPinError(msg){
    const errEl=document.getElementById('secretPinError');
    if(!errEl)return;
    errEl.textContent=String(msg||'');
    errEl.classList.toggle('hidden',!msg);
  }
  function openSecretPinModal(mode){
    secretModalMode=mode;
    const modal=document.getElementById('secretPinModal');
    if(!modal)return;
    const titleEl=document.getElementById('secretPinTitle');
    const descEl=document.getElementById('secretPinDesc');
    const curWrap=document.getElementById('secretPinCurrentWrap');
    const inpLabel=document.getElementById('secretPinInputLabel');
    const confWrap=document.getElementById('secretPinConfirmWrap');
    const submitBtn=document.getElementById('secretPinSubmit');
    const links=document.getElementById('secretPinLinks');
    const resetBox=document.getElementById('secretPinResetBox');
    const form=document.getElementById('secretPinForm');
    showSecretPinError('');
    ['secretPinCurrent','secretPinInput','secretPinConfirm'].forEach(id=>{const el=document.getElementById(id);if(el)el.value='';});
    resetBox?.classList.add('hidden');
    form?.classList.remove('hidden');
    if(mode==='create'){
      if(titleEl)titleEl.textContent='Create Secret Notes Passcode';
      if(descEl)descEl.textContent='No passcode is set yet. Choose a 4-digit numeric passcode — it will be asked for every time you open Secret Notes. This is a UI lock to keep casual eyes out, not file encryption.';
      curWrap?.classList.add('hidden');
      if(inpLabel)inpLabel.textContent='New 4-digit passcode';
      confWrap?.classList.remove('hidden');
      if(submitBtn)submitBtn.textContent='Save passcode';
      links?.classList.add('hidden');
    }else if(mode==='change'){
      if(titleEl)titleEl.textContent='Change Secret Notes Passcode';
      if(descEl)descEl.textContent='Enter your current 4-digit passcode and choose a new one. This is a UI lock, not encryption.';
      curWrap?.classList.remove('hidden');
      if(inpLabel)inpLabel.textContent='New 4-digit passcode';
      confWrap?.classList.remove('hidden');
      if(submitBtn)submitBtn.textContent='Update passcode';
      links?.classList.add('hidden');
    }else{
      if(titleEl)titleEl.textContent='Unlock Secret Notes';
      if(descEl)descEl.textContent='Enter your 4-digit Secret Notes passcode to view hidden notes.';
      curWrap?.classList.add('hidden');
      if(inpLabel)inpLabel.textContent='4-digit passcode';
      confWrap?.classList.add('hidden');
      if(submitBtn)submitBtn.textContent='Unlock';
      links?.classList.remove('hidden');
    }
    modal.classList.remove('hidden');
    setTimeout(()=>document.getElementById(mode==='change'?'secretPinCurrent':'secretPinInput')?.focus(),40);
  }
  async function submitSecretPinForm(e){
    e.preventDefault();
    if(secretUnlockBusy)return;
    const pin=String(document.getElementById('secretPinInput')?.value||'').trim();
    const confirmPin=String(document.getElementById('secretPinConfirm')?.value||'').trim();
    const currentPin=String(document.getElementById('secretPinCurrent')?.value||'').trim();
    if(!/^\d{4}$/.test(pin)){showSecretPinError('Passcode must be exactly 4 numeric digits.');return;}
    if((secretModalMode==='create'||secretModalMode==='change')&&pin!==confirmPin){
      showSecretPinError('Passcodes do not match. Please enter the same 4 digits twice.');
      return;
    }
    secretUnlockBusy=true;
    try{
      if(secretModalMode==='create'){
        const res=await noteSettingsCall({action:'create',pin});
        if(!res?.ok){showSecretPinError(res?.error||'Could not save passcode.');return;}
        closeSecretPinModal();
        if(notesView?.classList.contains('hidden')||document.visibilityState==='hidden')return;
        notesSecretMode=true;notesQuery='';if(notesSearchInput)notesSearchInput.value='';renderNotes();
      }else if(secretModalMode==='change'){
        if(!/^\d{4}$/.test(currentPin)){showSecretPinError('Enter your current 4-digit passcode.');return;}
        const res=await noteSettingsCall({action:'change',currentPin,newPin:pin});
        if(!res?.ok){showSecretPinError(res?.error||'Could not change passcode.');return;}
        closeSecretPinModal();
        notesSecretMode=true;notesQuery='';if(notesSearchInput)notesSearchInput.value='';renderNotes();
      }else{
        const res=await noteSettingsCall({action:'verify',pin});
        if(!res?.ok){
          showSecretPinError(res?.retryAfter?`Too many attempts. Try again in ${res.retryAfter}s.`:'Incorrect 4-digit passcode.');
          return;
        }
        closeSecretPinModal();
        if(notesView?.classList.contains('hidden')||document.visibilityState==='hidden')return;
        notesSecretMode=true;notesQuery='';if(notesSearchInput)notesSearchInput.value='';renderNotes();
      }
    }catch(error){
      showSecretPinError(error?.message||'Could not verify Secret Notes passcode.');
    }finally{secretUnlockBusy=false}
  }
  document.getElementById('secretPinForm')?.addEventListener('submit',submitSecretPinForm);
  document.getElementById('secretPinClose')?.addEventListener('click',closeSecretPinModal);
  document.getElementById('secretPinBackdrop')?.addEventListener('click',closeSecretPinModal);
  document.getElementById('secretPinChangeBtn')?.addEventListener('click',()=>openSecretPinModal('change'));
  document.getElementById('secretPinResetBtn')?.addEventListener('click',()=>{
    document.getElementById('secretPinForm')?.classList.add('hidden');
    document.getElementById('secretPinLinks')?.classList.add('hidden');
    document.getElementById('secretPinResetBox')?.classList.remove('hidden');
  });
  document.getElementById('secretPinResetCancel')?.addEventListener('click',()=>openSecretPinModal('unlock'));
  document.getElementById('secretPinResetConfirm')?.addEventListener('click',async()=>{
    try{
      await noteSettingsCall({action:'reset'});
      openSecretPinModal('create');
    }catch(error){showSecretPinError(error?.message||'Could not reset passcode.');}
  });
  async function toggleSecretNotes(){
    if(secretUnlockBusy)return;
    if(notesSecretMode){closeSecretNotes();return}
    secretUnlockBusy=true;
    try{
      const st=await noteSettingsCall({action:'status'});
      if(notesView?.classList.contains('hidden'))return;
      openSecretPinModal(st?.configured?'unlock':'create');
    }catch(error){
      /* Fail closed: an unreadable lock is never treated as "no lock yet", which
         is what let a new passcode be set (and Secret Notes opened) with any four
         digits when the stored record could not be reached. */
      console.warn('Secret Notes status failed',error);
      openSecretPinModal('unlock');
      showSecretPinError('The Notes lock could not be read on this device. Enter your passcode, or reset it from Settings → Security & Lock.');
    }finally{secretUnlockBusy=false}
  }
  document.getElementById('notesSecretBtn')?.addEventListener('click',toggleSecretNotes);
  /* Settings → Security & Lock carries the same control, so the passcode is
     findable without knowing about the (hidden) long-press on the title. */
  document.getElementById('secretNotesPasscodeBtn')?.addEventListener('click',async()=>{
    const btn=document.getElementById('secretNotesPasscodeBtn');
    if(btn)btn.disabled=true;
    try{
      let configured=false;
      try{configured=!!(await noteSettingsCall({action:'status'}))?.configured}catch(_){configured=null}
      if(configured===null){
        closeApp();openApp('notes');setTimeout(()=>{openSecretPinModal('unlock');showSecretPinError('The Notes lock could not be read on this device. Enter your passcode, or reset it below.')},250);
        return;
      }
      closeApp();openApp('notes');
      setTimeout(()=>openSecretPinModal(configured?'change':'create'),250);
    }finally{if(btn)btn.disabled=false}
  });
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
  notesTitleLongPress?.addEventListener('click',e=>{if(secretTitleTriggered){e.preventDefault();e.stopPropagation();secretTitleTriggered=false}else if(notesSecretMode){closeSecretNotes()}});

  /* Explicit Save control for both Notes and Secret Notes.
     Autosave still runs on every keystroke, but people want a button they can
     press (and get an acknowledgement from) before leaving a note. */
  const editorSaveButton = document.getElementById('editorSave');
  let editorSaveAckTimer = null;
  function resetEditorSaveButton() {
    clearTimeout(editorSaveAckTimer);
    if (!editorSaveButton) return;
    editorSaveButton.classList.remove('is-saved');
    editorSaveButton.textContent = 'Save';
    editorSaveButton.removeAttribute('aria-disabled');
  }
  function acknowledgeNoteSaved() {
    if (!editorSaveButton) return;
    editorSaveButton.classList.add('is-saved');
    editorSaveButton.textContent = 'Saved';
    clearTimeout(editorSaveAckTimer);
    editorSaveAckTimer = setTimeout(resetEditorSaveButton, 1600);
  }
  function saveNoteFromButton() {
    if (!currentNoteId) return;
    saveCurrentNote();
    acknowledgeNoteSaved();
    const status = document.getElementById('notesStatus');
    if (status) {
      status.textContent = notesSecretMode ? 'Secret note saved on this device.' : 'Note saved.';
      status.dataset.kind = 'success';
      clearTimeout(saveNoteFromButton.statusTimer);
      saveNoteFromButton.statusTimer = setTimeout(() => { if (status.textContent.match(/saved/i)) status.textContent = ''; }, 2600);
    }
  }
  editorSaveButton?.addEventListener('click', saveNoteFromButton);
  document.getElementById('editorBack')?.addEventListener('click', () => { saveCurrentNote(); noteEditor.classList.add('hidden'); currentNoteId = null; formatToolbar?.classList.remove('open'); resetEditorSaveButton(); });
  document.getElementById('editorDelete')?.addEventListener('click', () => {
    if (!currentNoteId) return;
    if (confirm('Delete note?')) { notes = notes.filter(x => x.id !== currentNoteId); saveNotes(); renderNotes(); noteEditor.classList.add('hidden'); currentNoteId = null; formatToolbar?.classList.remove('open'); }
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
    saveCurrentNote();n.archived = !n.archived;saveNotes();renderNotes();noteEditor.classList.add('hidden');currentNoteId=null;formatToolbar?.classList.remove('open');
  });

  if (textColorRow) textColorRow.innerHTML = TEXT_COLORS.map(c => `<button type="button" class="text-swatch" data-color="${c}" style="background:${c}"></button>`).join('');
  formatFab?.addEventListener('click',e=>{e.stopPropagation();formatToolbar?.classList.toggle('open')});
  document.addEventListener('pointerdown',e=>{if(formatToolbar?.classList.contains('open')&&!e.target.closest('#formatToolbar')&&!e.target.closest('#formatFab'))formatToolbar.classList.remove('open')},true);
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

  /* ---------- checklist items, emoji and strikethrough ----------
     Notes are written on a phone keyboard, so every formatting idea the user
     asked for is a tap, not a markdown convention they have to remember. */
  const EMOJI_SET = ['😀','😂','🥹','😍','😎','🤔','😴','🥳','😭','😤','🙃','😇',
    '❤️','🧡','💛','💚','💙','💜','🖤','🤍','💔','✨','🔥','💯',
    '👍','👎','👏','🙏','💪','🤝','👀','🫶','✅','❌','⚠️','🎉',
    '📌','📝','📚','🎧','🎵','☀️','🌙','⛅','🌧️','🌈','⭐','🌱',
    '🍵','☕','🍕','🍫','🏃','🧘','💤','🕒','📅','💡','🔗','🧠'];
  const emojiPop = document.getElementById('emojiPop');
  if (emojiPop) {
    emojiPop.innerHTML = EMOJI_SET.map(e => `<button type="button" data-emoji="${e}" aria-label="${e}">${e}</button>`).join('');
    emojiPop.querySelectorAll('[data-emoji]').forEach(btn => {
      btn.addEventListener('click', () => {
        insertAtCaret(btn.dataset.emoji);
        emojiPop.classList.add('hidden');
        if (currentNoteId) saveCurrentNote();
      });
    });
  }
  /* WebView and jsdom both get this wrong in different ways: execCommand is the
     only thing that keeps the caret and the undo stack right, but it can refuse,
     so a Range fallback puts the same content at the caret anyway. */
  function insertAtCaret(text, html) {
    editorContent?.focus();
    const cmd = html ? 'insertHTML' : 'insertText';
    try { if (document.execCommand(cmd, false, text)) return true; } catch (_) {}
    const sel = window.getSelection();
    const range = sel && sel.rangeCount ? sel.getRangeAt(0) : null;
    const node = html ? range?.createContextualFragment(text) : document.createTextNode(text);
    if (!node) { editorContent?.appendChild(html ? document.createRange().createContextualFragment(text) : document.createTextNode(text)); return true; }
    if (!range) { editorContent?.appendChild(node); return true; }
    range.deleteContents();
    range.insertNode(node);
    const last = node.nodeType === 11 ? node.lastChild : node;
    if (last) { range.setStartAfter(last); range.collapse(true); sel.removeAllRanges(); sel.addRange(range); }
    return true;
  }
  document.getElementById('fmtEmoji')?.addEventListener('click', () => {
    emojiPop?.classList.toggle('hidden');
    editorContent?.focus();
  });
  document.getElementById('fmtChecklist')?.addEventListener('click', () => {
    insertAtCaret('<div class="note-check"><span class="note-check-box" aria-hidden="true"></span><span class="note-check-text">&nbsp;</span></div>', true);
    bindNoteChecks(editorContent);
    if (currentNoteId) saveCurrentNote();
  });
  function bindNoteChecks(root) {
    if (!root) return;
    root.querySelectorAll('.note-check-box').forEach(box => {
      if (box.dataset.checkBound) return;
      box.dataset.checkBound = '1';
      box.addEventListener('pointerdown', e => e.preventDefault());
      box.addEventListener('click', e => {
        e.preventDefault(); e.stopPropagation();
        const item = box.closest('.note-check');
        if (!item) return;
        item.classList.toggle('done');
        if (currentNoteId) saveCurrentNote();
      });
    });
  }
  editorContent?.addEventListener('input', () => bindNoteChecks(editorContent));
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
  editorTitle?.addEventListener('input',()=>{saveCurrentNote();clearTimeout(noteHistoryTimer);noteHistoryTimer=setTimeout(pushNoteHistory,180)});
  editorContent?.addEventListener('input',()=>{saveCurrentNote();clearTimeout(noteHistoryTimer);noteHistoryTimer=setTimeout(pushNoteHistory,180)});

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
          const href = safeNoteLink(a.getAttribute('href')); if (!href) return;
          try { if (tg?.openLink) tg.openLink(href); else window.open(href, '_blank'); } catch { window.open(href, '_blank'); }
        });
      }
    });
  }
  editorContent?.addEventListener('blur', () => linkifyNote(editorContent));
  editorContent?.addEventListener('paste', e => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData?.getData('text/plain') || ''); });
  editorTitle?.addEventListener('paste', e => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData?.getData('text/plain') || ''); });
  editorContent?.addEventListener('click', e => {
    const a = e.target.closest('a');
    if (a) {
      e.preventDefault();
      const href = safeNoteLink(a.getAttribute('href'));
      if (href) { try { if (tg?.openLink) tg.openLink(href); else window.open(href, '_blank'); } catch { window.open(href, '_blank'); } }
    }
  });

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
  let todoTab = 'today', activeListFilter = 'all', currentTaskId = null, currentTaskDraft = null;
  let expandedTodos = new Set();
  function canEdit48h(t) { return true; }
  const todoSyncKey='shytphone-todos-sync-v1';
  let todoSyncMeta;try{todoSyncMeta=JSON.parse(scopedStorage.getItem(todoSyncKey)||'null')}catch(_){todoSyncMeta=null}
  let todoRevision=Number.isSafeInteger(todoSyncMeta?.revision)?todoSyncMeta.revision:0;
  let todoDirty=todoSyncMeta?!!todoSyncMeta.dirty:(!!todos.length||JSON.stringify(todoLists)!==JSON.stringify(DEFAULT_LISTS));
  let todoCloudLoaded=false,todoCloudLoading=false,todoCloudBusy=false,todoConflict=false,todoGeneration=0,todoTimer=null;
  const todoReadyWaiters=[];
  function settleTodoReady(ok){for(const done of todoReadyWaiters.splice(0))try{done(!!ok)}catch(_){}}
  function todoMeta(){scopedStorage.setItem(todoSyncKey,JSON.stringify({revision:todoRevision,dirty:todoDirty}))}
  function callTodos(input,callback){
    if(!tg?.Serverless?.call){callback(new Error('Telegram unavailable'));return}
    try{tg.Serverless.call('todos',input,(error,response)=>{
      if(response===undefined){if(error instanceof Error||error?.message||error?.error){callback(error);return}response=error;error=null}
      if(error){callback(error);return}const result=response?.result??response;
      if(result?.error){callback(new Error(result.error));return}callback(null,result);
    })}catch(error){callback(error)}
  }
  function todoWarnConflict(){todoConflict=true;document.getElementById('todoSyncResolve')?.classList.remove('hidden');const msg='To-Do has newer changes on another device. Your local tasks are still saved here; use Resolve To-Do sync conflict to choose a copy.';console.warn(msg);try{tg?.showAlert?.(msg)}catch(_){}}
  function resolveTodoConflict(){
    if(!todoConflict||todoCloudBusy)return;
    const useDevice=confirm('Use tasks from this device? The cloud copy will be backed up on this device before it is replaced.');
    if(!useDevice&&!confirm('Use cloud tasks instead? This device copy will be backed up before it is replaced. Cancel keeps both unchanged.'))return;
    const generation=todoGeneration;
    callTodos({action:'load'},(error,result)=>{
      if(error||!Number.isSafeInteger(result?.revision)||(result.data&&(!Array.isArray(result.data.todos)||!Array.isArray(result.data.lists)))){alert('Could not load the cloud copy. Nothing was changed.');return}
      if(generation!==todoGeneration||currentTaskId){alert('A task changed while resolving. Close the editor and try again.');return}
      const remote=result.data||{todos:[],lists:DEFAULT_LISTS};
      try{scopedStorage.setItem('shytphone-todos-conflict-backup-v1',JSON.stringify(useDevice?remote:{todos,lists:todoLists}))}catch(_){alert('Could not save a backup on this device. Nothing was changed.');return}
      showSyncBackup('todoSyncBackup','shytphone-todos-conflict-backup-v1');todoRevision=result.revision;todoConflict=false;todoCloudLoaded=true;document.getElementById('todoSyncResolve')?.classList.add('hidden');
      if(useDevice){todoDirty=true;todoMeta();flushTodosCloud()}else{todos=remote.todos;todoLists=remote.lists;todoDirty=false;scopedStorage.setItem(TODO_KEY,JSON.stringify(todos));scopedStorage.setItem(LISTS_KEY,JSON.stringify(todoLists));todoMeta();renderTodos()}
    });
  }
  document.getElementById('todoSyncResolve')?.addEventListener('click',resolveTodoConflict);
  showSyncBackup('todoSyncBackup','shytphone-todos-conflict-backup-v1');
  document.getElementById('todoSyncBackup')?.addEventListener('click',()=>downloadSyncBackup('todos','shytphone-todos-conflict-backup-v1'));
  function loadTodosCloud(done){
    if(todoCloudLoaded){flushTodosCloud();done?.(!todoConflict);return}
    if(done)todoReadyWaiters.push(done);
    if(todoCloudLoading)return;
    if(!tg?.Serverless?.call){settleTodoReady(true);return}
    todoCloudLoading=true;callTodos({action:'load'},(error,result)=>{
      todoCloudLoading=false;
      if(error||!result||!Number.isSafeInteger(result.revision)){console.warn('To-Do load failed',error||result);settleTodoReady(false);return}
      todoCloudLoaded=true;
      if(todoDirty){if(todoRevision!==result.revision){todoWarnConflict();settleTodoReady(false);return}flushTodosCloud();settleTodoReady(true);return}
      if(currentTaskId){todoCloudLoaded=false;settleTodoReady(false);return}
      if(result.data){if(!Array.isArray(result.data.todos)||!Array.isArray(result.data.lists)){todoCloudLoaded=false;settleTodoReady(false);return}todos=result.data.todos;todoLists=result.data.lists;scopedStorage.setItem(TODO_KEY,JSON.stringify(todos));scopedStorage.setItem(LISTS_KEY,JSON.stringify(todoLists))}
      todoRevision=result.revision;todoMeta();renderTodos();settleTodoReady(true);
    });
  }
  function flushTodosCloud(){
    if(todoTimer){clearTimeout(todoTimer);todoTimer=null}
    if(!todoCloudLoaded||todoCloudBusy||!todoDirty||todoConflict)return;
    todoCloudBusy=true;const generation=todoGeneration;
    callTodos({action:'save',data:JSON.parse(JSON.stringify({todos,lists:todoLists})),revision:todoRevision},(error,result)=>{
      todoCloudBusy=false;if(error){console.warn('To-Do sync failed',error);return}
      if(result?.conflict){todoWarnConflict();return}
      if(!result?.ok||!Number.isSafeInteger(result.revision))return;
      todoRevision=result.revision;todoDirty=todoGeneration!==generation;todoMeta();if(todoDirty)flushTodosCloud();
    });
  }
  function saveTodos() { scopedStorage.setItem(TODO_KEY, JSON.stringify(todos));scopedStorage.setItem(LISTS_KEY,JSON.stringify(todoLists));todoDirty=true;todoGeneration++;todoMeta();if(todoTimer)clearTimeout(todoTimer);todoTimer=setTimeout(flushTodosCloud,500);try { renderHomeWidget(); } catch(_){} }
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden'){if(currentTaskId)saveCurrentTask();flushTodosCloud()}});
  window.addEventListener('pagehide',()=>{if(currentTaskId)saveCurrentTask();flushTodosCloud()});
  function todayStr() { const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-'); }
  function isToday(d) { return d === todayStr(); }
  function isPast(d) { return d && d < todayStr(); }
  function isUpcoming(d) { return d && d > todayStr(); }
  function createTask(partial = {}) {
    const t = { id: uid(), title: '', notes: '', completed: false, starred: false, priority: 'none', due: '', dueTime: '', duration: 0, rumiReminderEnabled: true, listId: 'personal', subtasks: [], created: Date.now(), updated: Date.now(), ...partial };
    todos.unshift(t); saveTodos();
    if(t.title)window.ShytphoneNotifications?.notify({app:'To-Do',title:'Task added',body:t.title});
    window.RumiIntegration?.publish?.('task.created',{task:{...t}},'todo');
    return t;
  }
  function updateTask(id, changes) {
    const i = todos.findIndex(t => t.id === id);
    if (i === -1) return null;
    const before={...todos[i]},wasCompleted=!!todos[i].completed;
    todos[i] = { ...todos[i], ...changes, updated: Date.now() }; saveTodos();
    if(!wasCompleted&&todos[i].completed){window.ShytphoneNotifications?.notify({app:'To-Do',title:'Task completed',body:todos[i].title||'You completed a task.'});window.RumiIntegration?.publish?.('task.completed',{task:{...todos[i]},previous:before},'todo')}
    else if(todos[i].due!==before.due||todos[i].postponedUntil!==before.postponedUntil)window.RumiIntegration?.publish?.('task.postponed',{task:{...todos[i]},previous:before},'todo');
    else if(JSON.stringify(before)!==JSON.stringify(todos[i]))window.RumiIntegration?.publish?.('task.updated',{task:{...todos[i]},previous:before},'todo');
    return todos[i];
  }
  function deleteTask(id) { todos = todos.filter(t => t.id !== id); saveTodos(); }
  function createTodoFromRumi(partial,requestId){
    const key=String(requestId||'').slice(0,100);
    if(!key)return {ok:false,error:'request_id_required'};
    const existing=todos.find(t=>t.rumiRequestId===key);
    if(existing)return {ok:true,created:false,task:{...existing}};
    const task=createTask({...partial,rumiRequestId:key,createdBy:'rumi'});
    return todos.some(t=>t.id===task.id&&t.rumiRequestId===key)?{ok:true,created:true,task:{...task}}:{ok:false,error:'local_save_failed'};
  }
  window.ShytphoneTodos={list:()=>todos.map(t=>({...t,subtasks:(t.subtasks||[]).map(x=>({...x}))})),create:partial=>createTask(partial),createFromRumi:createTodoFromRumi,update:(id,changes)=>updateTask(id,changes),remove:id=>{if(!todos.some(t=>t.id===id))return false;deleteTask(id);return true},ensureLoaded:done=>loadTodosCloud(done),open:()=>openApp('todo'),removeFromRumi:(id)=>{const t=todos.find(x=>x.id===id);if(!t)return {ok:false,error:'not_found'};const snapshot=JSON.parse(JSON.stringify(t));deleteTask(id);return {ok:true,task:snapshot}},restoreFromRumi:(task)=>{if(!task||typeof task.id!=='string')return {ok:false,error:'invalid'};if(todos.some(x=>x.id===task.id))return {ok:true,restored:false};todos.unshift({...task,updated:Date.now()});saveTodos();return {ok:true,restored:true}}};
  function createNextRecurringTask(task){
    const repeat=task.repeat||'none';if(repeat==='none')return;
    const next=new Date((task.due||todayStr())+'T12:00:00');
    if(repeat==='daily')next.setDate(next.getDate()+1);
    else if(repeat==='weekdays'){do{next.setDate(next.getDate()+1)}while(next.getDay()===0||next.getDay()===6)}
    else if(repeat==='weekly')next.setDate(next.getDate()+7);
    else if(repeat==='monthly')next.setMonth(next.getMonth()+1);
    createTask({...task,id:uid(),completed:false,completedAt:0,due:[next.getFullYear(),String(next.getMonth()+1).padStart(2,'0'),String(next.getDate()).padStart(2,'0')].join('-'),created:Date.now(),updated:Date.now(),subtasks:(task.subtasks||[]).map(x=>({...x,done:false})),remindAt:''});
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
    const done = relevant.reduce((n,t)=>n+(t.completed?1:0)+(t.subtasks||[]).filter(x=>x.done).length,0);
    const total = relevant.reduce((n,t)=>n+1+(t.subtasks||[]).length,0);
    const pct = total ? Math.round((done / total) * 100) : 0;
    if (todoProgressFill) todoProgressFill.style.width = pct + '%';
    if (todoProgressText) todoProgressText.textContent = `${done} of ${total} done`;
  }
  function taskItemHtml(t) {
    const list = todoLists.find(l => l.id === t.listId);
    const dueLabel = t.due ? (isToday(t.due) ? 'Today' : isPast(t.due) ? 'Overdue' : t.due) : '';
    const dueClass = t.due && isPast(t.due) && !t.completed ? 'overdue' : '';
    const prio = ['high','medium','low'].includes(t.priority) ? `<span class="prio-${t.priority}">${t.priority}</span>` : '';
    const extraMeta=[...(t.dueTime?[new Date('2000-01-01T'+t.dueTime).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})]:[]),...(t.repeat&&t.repeat!=='none'?['↻ '+t.repeat]:[]),...(t.remindAt?['Reminder']:[]),...(t.duration?[t.duration+' min']:[]),...(t.tags||[]).map(x=>'#'+x)].map(x=>`<span class="todo-extra-meta">${escapeHtml(x)}</span>`).join('');
    const starSvg = `<svg width="16" height="16" viewBox="0 0 24 24" fill="${t.starred ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.8"><path d="M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1L12 2z"/></svg>`;
    const subs = t.subtasks || [];
    const expanded = expandedTodos.has(t.id);
    const subHtml = subs.length ? `<div class="todo-subs">${subs.map((s, i) => `<div class="todo-sub-row ${s.done ? 'done' : ''}" data-sub="${i}"><button class="todo-sub-check ${s.done ? 'checked' : ''}" aria-label="Toggle subtask"></button><span class="todo-sub-text">${escapeHtml(s.text)}</span></div>`).join('')}</div>` : '';
    const expandHint = subs.length ? `<span class="todo-expand-hint">${expanded ? '▾' : '▸'} ${subs.filter(s=>s.done).length}/${subs.length}</span>` : '';
    return `<div class="todo-item ${t.completed ? 'done' : ''} ${expanded ? 'expanded' : ''}" data-id="${escapeHtml(t.id)}"><div class="todo-item-main"><button class="todo-check ${t.completed ? 'checked' : ''}" aria-label="Toggle"></button><div class="todo-item-body"><div class="todo-item-title">${escapeHtml(t.title || 'Untitled')} ${expandHint}</div><div class="todo-item-meta">${list ? `<span style="color:${/^#[0-9a-f]{3,8}$/i.test(list.color||'')?list.color:'#c7b8f3'}">${escapeHtml(list.name)}</span>` : ''}${dueLabel ? `<span class="due ${dueClass}">${escapeHtml(dueLabel)}</span>` : ''}${prio}${extraMeta}</div></div><button class="todo-star-btn ${t.starred ? 'starred' : ''}" aria-label="Star">${starSvg}</button></div>${subHtml}</div>`;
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
        if (e.target.closest('.todo-expand-hint')) {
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
  function openTaskEditor(id, defaults = {}) {
    const t = id ? todos.find(x => x.id === id) : { id: uid(), title: '', notes: '', completed: false, starred: false, priority: 'none', due: '', listId: 'personal', subtasks: [], ...defaults };
    if (!t) return;
    currentTaskId = t.id;
    currentTaskDraft = id ? null : t;
    document.getElementById('taskTitle').value = t.title || '';
    document.getElementById('taskNotes').value = t.notes || '';
    document.getElementById('taskDue').value = t.due || '';
    document.getElementById('taskDueTime').value = /^\d{2}:\d{2}$/.test(t.dueTime||'') ? t.dueTime : '';
    document.getElementById('taskDuration').value = Number(t.duration)||'';
    document.getElementById('taskRumiReminder').checked = t.rumiReminderEnabled !== false;

    document.getElementById('taskCheck').classList.toggle('checked', !!t.completed);
    document.getElementById('taskCheck').setAttribute('aria-label',t.completed?'Mark incomplete':'Mark complete');
    document.getElementById('taskStar').classList.toggle('active-pin', !!t.starred);
    document.getElementById('taskStar').setAttribute('aria-label',t.starred?'Remove star':'Star');
    document.getElementById('taskList').innerHTML = todoLists.map(l => `<option value="${escapeHtml(l.id)}" ${l.id === t.listId ? 'selected' : ''}>${escapeHtml(l.name)}</option>`).join('');
    const goalSelect=document.getElementById('taskGoal');if(goalSelect){const goals=window.ShytphoneGoals?.list?.()||[];goalSelect.innerHTML='<option value="">No linked goal</option>'+goals.map(g=>'<option value="'+escapeHtml(g.id)+'">'+escapeHtml(g.title)+'</option>').join('');goalSelect.value=t.goalId||'';}
    const subtaskList = document.getElementById('subtaskList');
    subtaskList.innerHTML = (t.subtasks || []).map(s => `<div class="subtask-row ${s.done ? 'done' : ''}"><input type="checkbox" ${s.done ? 'checked' : ''}><input type="text" value="${escapeHtml(s.text)}" placeholder="Subtask"></div>`).join('');
    document.getElementById('taskDelete').hidden = !!currentTaskDraft;
    taskEditor.classList.remove('hidden');
    if (currentTaskDraft) document.getElementById('taskTitle').focus();
  }
  function closeTaskEditor() { taskEditor.classList.add('hidden'); currentTaskId = null; currentTaskDraft = null; renderTodos(); if (!todoCloudLoaded) loadTodosCloud(); }
  function saveCurrentTask(requireTitle = false) {
    if (!currentTaskId) return true;
    const title = document.getElementById('taskTitle').value.trim();
    const notesVal = document.getElementById('taskNotes').value.trim();
    if (!title) { if (requireTitle) { document.getElementById('taskTitle').focus(); alert('Please enter a task title.'); return false; } return true; }
    const subtasks = [...document.getElementById('subtaskList').querySelectorAll('.subtask-row')].map(row => ({
      text: row.querySelector('input[type=text]').value.trim(),
      done: row.querySelector('input[type=checkbox]').checked
    })).filter(s => s.text);
    const changes = {
      title, notes: notesVal, due: document.getElementById('taskDue').value || '',
      dueTime: document.getElementById('taskDueTime').value || '', duration:Math.max(0,Math.min(1440,Number(document.getElementById('taskDuration').value)||0)), rumiReminderEnabled:document.getElementById('taskRumiReminder').checked,
      listId: document.getElementById('taskList').value, goalId: document.getElementById('taskGoal')?.value||'',
      completed: document.getElementById('taskCheck').classList.contains('checked'),
      starred: document.getElementById('taskStar').classList.contains('active-pin'), subtasks
    };
    if (currentTaskDraft) { createTask({ ...currentTaskDraft, ...changes }); currentTaskDraft = null; document.getElementById('taskDelete').hidden = false; }
    else updateTask(currentTaskId, changes);
    window.ShytphoneGoals?.linkTodo?.(currentTaskId, changes.goalId);
    return true;
  }
  function openListSheet(){
    const target=document.getElementById('listSheetItems');if(!target||!listSheet)return;
    target.replaceChildren();
    for(const item of [{id:'all',name:'All lists'},...todoLists]){
      const button=document.createElement('button');button.type='button';button.className='list-sheet-item'+(activeListFilter===item.id?' active':'');
      button.textContent=item.name;button.addEventListener('click',()=>{activeListFilter=item.id;listSheet.classList.add('hidden');renderTodos()});target.appendChild(button);
    }
    const add=document.createElement('button');add.type='button';add.className='list-sheet-item';add.textContent='＋ Create list';
    add.addEventListener('click',()=>{if(todoLists.length>=50){alert('You can have up to 50 lists.');return}const name=prompt('List name');if(!name?.trim())return;todoLists.push({id:uid(),name:name.trim().slice(0,100),color:'#c7b8f3'});saveTodos();openListSheet()});target.appendChild(add);
    listSheet.classList.remove('hidden');
  }
  document.getElementById('todoFilterBtn')?.addEventListener('click',openListSheet);
  document.getElementById('listSheetBackdrop')?.addEventListener('click',()=>listSheet?.classList.add('hidden'));
  document.getElementById('todoFab')?.addEventListener('click', () => openTaskEditor(null, { due: todoTab === 'upcoming' ? '' : todayStr() }));
  document.getElementById('taskBack')?.addEventListener('click', () => { saveCurrentTask(); closeTaskEditor(); });
  document.getElementById('taskSave')?.addEventListener('click', () => { if (saveCurrentTask(true)) closeTaskEditor(); });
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
  function syncBrowserConnectivity(){
    const banner=document.getElementById('browserOfflineBanner');
    if(banner)banner.classList.toggle('hidden',navigator.onLine!==false);
  }
  window.addEventListener('online',syncBrowserConnectivity);
  window.addEventListener('offline',syncBrowserConnectivity);
  function navigateBrowser(raw,push=true){
    syncBrowserConnectivity();
    const url=normalizeBrowserUrl(raw);if(!url){const input=document.getElementById('browserAddress');if(input)input.setCustomValidity('Enter a valid website or search');input?.reportValidity();return}
    const input=document.getElementById('browserAddress');if(input){input.setCustomValidity('');input.value=url}
    const frame=document.getElementById('browserFrame');if(frame&&navigator.onLine!==false)frame.src=url;
    const label=document.getElementById('browserPageLabel');if(label)label.textContent=navigator.onLine===false?'Offline':new URL(url).hostname;
    if(push){browserHistory.splice(browserHistoryIndex+1);browserHistory.push(url);if(browserHistory.length>60)browserHistory.shift();browserHistoryIndex=browserHistory.length-1;scopedStorage.setItem('shytphone-browser-history-v1',JSON.stringify(browserHistory))}
  }
  function openBrowser(){syncBrowserConnectivity();renderBrowserBookmarks();if(browserHistoryIndex>=0&&browserHistory[browserHistoryIndex])navigateBrowser(browserHistory[browserHistoryIndex],false);else{const frame=document.getElementById('browserFrame');if(frame)frame.src='about:blank';const label=document.getElementById('browserPageLabel');if(label)label.textContent=navigator.onLine===false?'Offline':'New tab';renderBrowserBookmarks()}}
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
  let lyfData=(()=>{try{const x=JSON.parse(scopedStorage.getItem(LYF_KEY)||'{}');return {vision:String(x.vision||''),goals:Array.isArray(x.goals)?x.goals:[],habits:Array.isArray(x.habits)?x.habits:[],habitVersion:Number(x.habitVersion)||0,plan:Array.isArray(x.plan)?x.plan:[],journal:Array.isArray(x.journal)?x.journal:[],events:Array.isArray(x.events)?x.events:[],checkins:Array.isArray(x.checkins)?x.checkins:[],settings:{agentName:String(x.settings?.agentName||'Shyt Lyf'),habitLabel:String(x.settings?.habitLabel||'Habits'),shareTitle:String(x.settings?.shareTitle||'My journey'),shareQuote:String(x.settings?.shareQuote||'Small steps, every day.')}}}catch(_){return {vision:'',goals:[],habits:[],plan:[],journal:[],events:[],checkins:[],settings:{agentName:'Shyt Lyf',habitLabel:'Habits',shareTitle:'My journey',shareQuote:'Small steps, every day.'}}}})();
  let lyfTab='todo',lyfHabitDetailId='',lyfPlanDate=todayStr(),lyfFocusInterval=null,lyfFocusEnds=0,lyfQuoteIndex=0;
  let lyfLoaded=false,lyfSaveTimer=null,lyfSaveBusy=false,lyfSaveAgain=false,lyfCloudReady=false,lyfGeneration=0;
  const lyfMetaKey='shytphone-shyt-lyf-sync-v1';let lyfMeta;try{lyfMeta=JSON.parse(scopedStorage.getItem(lyfMetaKey)||'null')}catch(_){lyfMeta=null}
  let lyfVersion=Number.isSafeInteger(lyfMeta?.version)?lyfMeta.version:0,lyfDirty=!!lyfMeta?.dirty;
  const saveLyfMeta=()=>scopedStorage.setItem(lyfMetaKey,JSON.stringify({version:lyfVersion,dirty:lyfDirty}));
  function callLyfEndpoint(input,callback){
    if(!tg?.Serverless?.call){callback(new Error('Open Shytphone inside Telegram to sync Shyt Lyf.'));return}
    try{tg.Serverless.call('shytlyf',input,(error,response)=>{
      if(response===undefined&&error&&!(error instanceof Error)&&!error.message&&!error.error)callback(null,error?.result??error);
      else if(error)callback(error instanceof Error?error:new Error(error.message||error.error||String(error)));
      else callback(null,response?.result??response);
    })}catch(error){callback(error)}
  }
  const lyfConflictBackup='shytphone-shyt-lyf-conflict-backup-v1';
  showSyncBackup('lyfSyncBackup',lyfConflictBackup);
  document.getElementById('lyfSyncBackup')?.addEventListener('click',()=>downloadSyncBackup('shyt-lyf',lyfConflictBackup));
  document.getElementById('lyfSyncResolve')?.addEventListener('click',()=>{
    if(lyfSaveBusy)return;
    const useDevice=confirm('Use Shyt Lyf from this device? The cloud copy will be backed up on this device before it is replaced.');
    if(!useDevice&&!confirm('Use cloud Shyt Lyf instead? This device copy will be backed up before it is replaced. Cancel keeps both unchanged.'))return;
    const generation=lyfGeneration;
    callLyfEndpoint({action:'load'},(error,result)=>{
      if(error||!Number.isSafeInteger(result?.updatedAt)||(result.data!==null&&(!result.data||typeof result.data!=='object'||Array.isArray(result.data)))){alert('Could not load the cloud copy. Nothing was changed.');return}
      if(generation!==lyfGeneration||document.querySelector('#lyfPanel .lyf-goal-editor-page')){alert('Shyt Lyf changed while resolving. Close the editor and try again.');return}
      const remote=result.data||{vision:'',goals:[],habits:[],plan:[],journal:[],events:[],checkins:[],settings:{agentName:'Shyt Lyf',habitLabel:'Habits',shareTitle:'My journey',shareQuote:'Small steps, every day.'}};
      try{scopedStorage.setItem(lyfConflictBackup,JSON.stringify(useDevice?remote:lyfData))}catch(_){alert('Could not save a backup on this device. Nothing was changed.');return}
      showSyncBackup('lyfSyncBackup',lyfConflictBackup);lyfVersion=result.updatedAt;lyfCloudReady=true;lyfLoaded=true;
      document.getElementById('lyfSyncResolve')?.classList.add('hidden');
      if(useDevice){lyfDirty=true;saveLyfMeta();flushLyfToCloud()}else{
        lyfData={vision:String(remote.vision||''),goals:Array.isArray(remote.goals)?remote.goals:[],habits:Array.isArray(remote.habits)?remote.habits:[],habitVersion:Number(remote.habitVersion)||0,plan:Array.isArray(remote.plan)?remote.plan:[],journal:Array.isArray(remote.journal)?remote.journal:[],events:Array.isArray(remote.events)?remote.events:[],checkins:Array.isArray(remote.checkins)?remote.checkins:[],settings:{agentName:String(remote.settings?.agentName||'Shyt Lyf'),habitLabel:String(remote.settings?.habitLabel||'Habits'),shareTitle:String(remote.settings?.shareTitle||'My journey'),shareQuote:String(remote.settings?.shareQuote||'Small steps, every day.')}};
        scopedStorage.setItem(LYF_KEY,JSON.stringify(lyfData));lyfDirty=false;saveLyfMeta();renderShytLyf();
      }
    });
  });
  let lyfLoading=false;const lyfReadyWaiters=[];
  function settleLyfReady(ok){for(const done of lyfReadyWaiters.splice(0))try{done(!!ok)}catch(_){}}
  function loadShytLyfFromCloud(done){
    if(lyfLoaded){done?.(true);return}
    if(done)lyfReadyWaiters.push(done);
    if(lyfLoading)return;
    if(!tg?.Serverless?.call){settleLyfReady(true);return}
    lyfLoading=true;
    const panel=document.getElementById('lyfPanel');if(panel)panel.innerHTML='<div class="lyf-empty">Loading your private journey…</div>';
    callLyfEndpoint({action:'load'},(error,result)=>{
      lyfLoading=false;
      if(error){console.warn('Shyt Lyf cloud load failed',error);if(panel)panel.innerHTML='<div class="lyf-empty">Could not load your journey. Check your connection and reopen Shyt Lyf to retry.</div>';settleLyfReady(false);return}
      const remoteVersion=Number.isSafeInteger(result?.updatedAt)?result.updatedAt:0;
      if(lyfDirty){
        lyfLoaded=true;
        if(lyfVersion!==remoteVersion){lyfCloudReady=false;document.getElementById('lyfSyncResolve')?.classList.remove('hidden');renderShytLyf();const msg='Shyt Lyf changed on another device. Your unsynced copy is kept on this device.';console.warn(msg);try{tg?.showAlert?.(msg)}catch(_){};settleLyfReady(false);return}
        lyfCloudReady=true;renderShytLyf();flushLyfToCloud();settleLyfReady(true);return;
      }
      lyfVersion=remoteVersion;lyfCloudReady=true;saveLyfMeta();
      if(result?.data&&typeof result.data==='object'){
        const x=result.data;lyfData={vision:String(x.vision||''),goals:Array.isArray(x.goals)?x.goals:[],habits:Array.isArray(x.habits)?x.habits:[],plan:Array.isArray(x.plan)?x.plan:[],journal:Array.isArray(x.journal)?x.journal:[],events:Array.isArray(x.events)?x.events:[],checkins:Array.isArray(x.checkins)?x.checkins:[],settings:{agentName:String(x.settings?.agentName||'Shyt Lyf'),habitLabel:String(x.settings?.habitLabel||'Habits'),shareTitle:String(x.settings?.shareTitle||'My journey'),shareQuote:String(x.settings?.shareQuote||'Small steps, every day.')}};
        scopedStorage.setItem(LYF_KEY,JSON.stringify(lyfData));
      }
      lyfLoaded=true;renderShytLyf();
      if(!result?.data&&scopedStorage.getItem(LYF_KEY)){lyfDirty=true;saveLyfMeta();flushLyfToCloud()}
      settleLyfReady(true);
    });
  }
  function flushLyfToCloud(){
    if(!lyfLoaded||!lyfCloudReady||!lyfDirty)return;
    if(lyfSaveTimer){clearTimeout(lyfSaveTimer);lyfSaveTimer=null}
    if(lyfSaveBusy){lyfSaveAgain=true;return}
    lyfSaveBusy=true;const snapshot=JSON.parse(JSON.stringify(lyfData)),generation=lyfGeneration;
    callLyfEndpoint({action:'save',data:snapshot,expectedUpdatedAt:lyfVersion},(error,result)=>{
      lyfSaveBusy=false;
      if(error||!result?.ok){if(result?.conflict){lyfCloudReady=false;document.getElementById('lyfSyncResolve')?.classList.remove('hidden');try{tg?.showAlert?.('Shyt Lyf changed on another device. Your unsynced copy is kept here.')}catch(_){}}console.warn('Shyt Lyf cloud save failed',error||result)}
      else{lyfVersion=result.updatedAt;lyfDirty=lyfGeneration!==generation;saveLyfMeta()}
      if(lyfSaveAgain){lyfSaveAgain=false;flushLyfToCloud()}
    });
  }
  const lyfSave=()=>{
    scopedStorage.setItem(LYF_KEY,JSON.stringify(lyfData));
    lyfDirty=true;lyfGeneration++;saveLyfMeta();
    try{window.dispatchEvent(new CustomEvent('shytphone-data-changed',{detail:{source:'habit'}}))}catch(_){}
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
    return {habitPct:total?Math.round(checked/total*100):0,checked,total};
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
  window.ShytphoneLyf={showTab(tab){lyfTab=tab;renderShytLyf()}};
  function renderShytLyf(){
    if(!shytLyfView)return;
    const d=new Date();const date=document.getElementById('lyfDateLabel');if(date)date.textContent=d.toLocaleDateString([],{weekday:'long',month:'long',day:'numeric'}).toUpperCase();
    const stats=lyfStats();const stat=document.getElementById('lyfStats');
    if(stat)stat.innerHTML='<div><strong>'+stats.habitPct+'%</strong><span>'+escapeHtml(lyfData.settings.habitLabel||'Habits')+' today</span></div><div><strong>'+stats.checked+'/'+stats.total+'</strong><span>Checked today</span></div>';
    const greeting=document.getElementById('lyfGreeting');if(greeting)greeting.textContent='Welcome to '+(lyfData.settings.agentName||'Shyt Lyf')+'.';
    document.getElementById('lyfTabs')?.querySelectorAll('[data-lyf-tab]').forEach(b=>b.classList.toggle('active',b.dataset.lyfTab===lyfTab));
    const panel=document.getElementById('lyfPanel');if(!panel)return;
    if(lyfTab!=='todo')unmountLyfTodo();
    shytLyfView?.classList.toggle('lyf-habit-detail-open',lyfTab==='habits'&&!!lyfHabitDetailId);
    if(lyfTab!=='goals')window.ShytphoneGoals?.unmountEmbedded?.();
    if(lyfData.habitVersion!==2){lyfData.habits=lyfData.habits.map(h=>({...h,trackType:h.trackType||'boolean',entries:Array.isArray(h.entries)?h.entries:(h.checkins||[]).map(date=>({date,done:true,value:1})),schedule:h.schedule||{repeat:'daily',days:[]}}));lyfData.habitVersion=2;lyfSave()}
    if(lyfTab==='todo')renderLyfTodo(panel);
    else if(lyfTab==='goals')renderLyfGoals(panel);
    else if(lyfTab==='habits')renderLyfHabits(panel);
    else if(lyfTab==='plan')renderLyfPlan(panel);
    else if(lyfTab==='settings')renderLyfSettings(panel);
    else renderLyfProgress(panel);
  }
  function renderLyfTodo(panel){
    const node=todoView;if(!node)return;
    if(listSheet)node.appendChild(listSheet);
    panel.replaceChildren(node);
    // Keep the task editor at the document level: embedded To-do sits inside
    // a clipped Shyt Lyf panel, which must not constrain the editor viewport.
    if(taskEditor && taskEditor.parentElement !== document.body) document.body.appendChild(taskEditor);node.classList.remove('hidden');node.classList.add('lyf-embedded-todo','lyf-todo-tabs-inline');
    node.querySelector('.todo-tools')?.classList.add('lyf-tools-hidden');
    node.querySelector('#todoTabs')?.classList.add('lyf-embedded-switcher');
    const progress=node.querySelector('#todoProgress'),tabs=node.querySelector('#todoTabs'),scroll=node.querySelector('#todoScroll');
    if(progress&&tabs&&scroll)node.insertBefore(tabs,scroll);
    shytLyfView?.classList.add('lyf-todo-embedded');lyfTodoMounted=true;
    try{renderTodos();loadTodosCloud()}catch(error){console.warn('Could not open embedded To-Do app',error)}
  }
  function renderLyfToday(panel){
    const today=lyfToday(),items=lyfData.plan.filter(x=>x.date===today);
    const journal=lyfData.journal.find(x=>x.date===today);
    panel.innerHTML='<section class="lyf-section"><div class="lyf-section-head"><h3>Today\'s roadmap</h3><button data-lyf-action="add-plan">＋ Add</button></div>'+(items.length?items.map(x=>'<label class="lyf-plan-row '+(x.done?'done':'')+'"><input type="checkbox" data-plan-check="'+escapeHtml(x.id)+'" '+(x.done?'checked':'')+'><span>'+escapeHtml(x.title)+(x.time?' · '+escapeHtml(x.time):'')+(x.minutes?' · '+escapeHtml(x.minutes)+' min':'')+(x.goalId?' · '+escapeHtml(lyfData.goals.find(g=>g.id===x.goalId)?.title||'Goal'):'')+'</span><button type="button" data-focus="'+escapeHtml(x.id)+'">Focus</button></label>').join(''):'<p class="lyf-muted">A fresh day. Add a small step to get started.</p>')+'</section><section class="lyf-section"><h3>Daily journal</h3><textarea id="lyfJournalInput" placeholder="What happened today? What did you learn?">'+escapeHtml(journal?.text||'')+'</textarea><button class="lyf-primary" data-lyf-action="save-journal">Save entry</button></section>';
    panel.querySelector('[data-lyf-action="add-plan"]')?.addEventListener('click',()=>{const title=prompt('What is one step for today?');if(!title?.trim())return;const time=prompt('Time block (HH:MM), optional','')||'';const minutes=Number(prompt('Estimated focus time in minutes, optional','25'))||0;lyfData.plan.unshift({id:uid(),title:title.trim(),date:today,time,minutes,done:false});lyfEvent('plan','Added today\'s step',title.trim());renderShytLyf()});
    panel.querySelectorAll('[data-focus]').forEach(b=>b.addEventListener('click',()=>startLyfFocus(lyfData.plan.find(x=>x.id===b.dataset.focus))));
    panel.querySelectorAll('[data-plan-check]').forEach(el=>el.addEventListener('change',()=>{const item=lyfData.plan.find(x=>x.id===el.dataset.planCheck);if(item){item.done=el.checked;lyfSave();if(item.done)lyfEvent('achievement','Completed a planned step',item.title);renderShytLyf()}}));
    panel.querySelector('[data-lyf-action="save-journal"]')?.addEventListener('click',()=>{const text=panel.querySelector('#lyfJournalInput').value.trim();const old=lyfData.journal.find(x=>x.date===today);if(old)old.text=text;else lyfData.journal.unshift({id:uid(),date:today,text});lyfEvent('journal','Saved a journal entry');lyfSave();renderShytLyf()});
  }
  function renderLyfGoals(panel){
    if(window.ShytphoneGoals?.renderInto){window.ShytphoneGoals.renderInto(panel);return}
    panel.innerHTML='<section class="lyf-section"><p class="lyf-muted">Goals app is loading. Switch tabs and try again.</p></section>';
  }
  const lyfHabitIcons=['✦','●','♥','⚡','☀','☕','📖','🏃','💧','🧘','🌱','🎯'];
  const lyfHabitColors=['#8b7cf6','#f08a72','#43b7a0','#e3ae4b','#4f91e8','#cf72a6'];
  function habitValue(h,date=lyfToday()){const e=(h.entries||[]).find(x=>x.date===date);return Number(e?.value??(e?.done?1:0))||0}
  /* One read path for the three-state model: complete / incomplete / unmarked.
     Legacy rows have no `status` and fall back to the rules the app always used. */
  function habitEntry(h,date){return (h.entries||[]).find(x=>x.date===date)||null}
  function habitState(h,date=lyfToday()){
    const e=habitEntry(h,date);if(!e)return 'unmarked';
    if(e.status==='complete'||e.status==='incomplete'||e.status==='unmarked')return e.status;
    if(h.trackType&&h.trackType!=='boolean'){const v=habitValue(h,date);return v>=Number(h.target||1)?'complete':v>0?'incomplete':'unmarked'}
    return e.done?'complete':(Number(e.value)>0?'incomplete':'unmarked');
  }
  function habitDone(h,date=lyfToday()){return habitState(h,date)==='complete'}
  function habitScheduled(h,date=lyfToday()){
    const schedule=h.schedule||{repeat:'daily',days:[]},d=new Date(date+'T12:00:00'),weekday=d.getDay();
    if(h.startDate&&date<h.startDate||h.deadline&&date>h.deadline)return false;
    if(schedule.repeat==='weekly')return (schedule.days||[]).includes(weekday);
    if(schedule.repeat==='weekdays')return weekday>0&&weekday<6;
    if(schedule.repeat==='weekends')return weekday===0||weekday===6;
    if(schedule.repeat==='custom')return (schedule.days||[]).includes(weekday);
    return true;
  }
  function habitStreak(h){let count=0,d=new Date();for(let i=0;i<366;i++,d.setDate(d.getDate()-1)){const key=d.toLocaleDateString('en-CA');if(!habitScheduled(h,key))continue;if(habitDone(h,key))count++;else if(i>0)break}return count}
  function renderLyfHabits(panel){
    const today=lyfToday();
    if(lyfHabitDetailId){const h=lyfData.habits.find(x=>x.id===lyfHabitDetailId);if(!h){lyfHabitDetailId='';return renderLyfHabits(panel)}return renderLyfHabitDetail(panel,h)}
    panel.classList.remove('lyf-habit-detail');
    const active=lyfData.habits.filter(h=>!h.archived&&habitScheduled(h,today)),done=active.filter(h=>habitDone(h)).length;
    panel.innerHTML = `
      <section class="lyf-habits-head">
        <div><span class="lyf-kicker">BUILD YOUR ROUTINE</span><h2>Habits</h2><p>${done} of ${active.length} completed today</p></div>
        <button class="lyf-habit-add" data-habit-create>＋</button>
      </section>
      <div class="lyf-habit-summary">
        <div><strong>${done}/${active.length}</strong><span>Today</span></div>
        <div><strong>${Math.round(active.length ? done / active.length * 100 : 0)}%</strong><span>Completion</span></div>
        <div><strong>${active.reduce((n,h)=>n+habitStreak(h),0)}</strong><span>Active streak days</span></div>
      </div>
      <div class="lyf-habit-list">
        ${active.map(h => {
          const completed = habitDone(h), value = habitValue(h);
          const artwork = h.cover
            ? `<img class="lyf-habit-list-cover" src="${escapeHtml(h.cover)}" alt="">`
            : `<span class="lyf-habit-symbol" style="--habit-color:${escapeHtml(h.color || lyfHabitColors[0])}">${escapeHtml(h.icon || '✦')}</span>`;
          return `<button class="lyf-habit-card-v2" data-habit-open="${escapeHtml(h.id)}">${artwork}<span class="lyf-habit-main"><strong>${escapeHtml(h.title)}</strong><small>${escapeHtml(h.schedule?.repeat || 'daily')} · ${habitStreak(h)} day streak</small>${h.trackType !== 'boolean' ? `<small>${escapeHtml(value)} / ${escapeHtml(h.target)} ${escapeHtml(h.unit || '')}</small>` : ''}</span><span class="lyf-habit-state ${completed ? 'is-done' : ''}">${completed ? '✓' : '○'}</span></button>`;
        }).join('') || '<div class="lyf-empty"><strong>A fresh start.</strong><p>Create your first habit and build a routine that sticks.</p></div>'}
      </div>`;
    panel.querySelector('[data-habit-create]')?.addEventListener('click',()=>openLyfHabitEditor(panel));
    panel.querySelectorAll('[data-habit-open]').forEach(b=>b.addEventListener('click',()=>{lyfHabitDetailId=b.dataset.habitOpen;renderShytLyf()}));
  }
  function openLyfHabitEditor(panel,existing){
    const h=existing||{id:'',title:'',schedule:{repeat:'daily',days:[]},startDate:lyfToday(),deadline:'',priority:'Normal',tag:'',trackType:'boolean',target:1,unit:'',icon:'✦',color:lyfHabitColors[0],entries:[]};
    const overlay=document.createElement('div');overlay.className='lyf-habit-overlay';
    const goalKey=(Number(tg?.initDataUnsafe?.user?.id)||0)?'shytphone:user:'+Number(tg.initDataUnsafe.user.id)+':shytphone-goals-v1':'shytphone:guest:shytphone-goals-v1';let goals=[];try{goals=JSON.parse(localStorage.getItem(goalKey)||'[]')}catch(_){}
    overlay.innerHTML='<form class="lyf-habit-sheet"><div class="lyf-habit-grabber"></div><header><div><span class="lyf-kicker">'+(existing?'EDIT HABIT':'NEW HABIT')+'</span><h2>'+(existing?'Edit habit':'Create habit')+'</h2></div><button type="button" data-habit-close>×</button></header><label class="lyf-field">Name<input name="title" maxlength="70" required placeholder="e.g. Read 20 pages" value="'+escapeHtml(h.title)+'"></label><div class="lyf-field"><span>Artwork · choose an icon or cover image</span><input type="file" name="coverFile" accept="image/*"><div class="lyf-icon-picks">'+lyfHabitIcons.map(i=>'<button type="button" data-habit-icon="'+i+'" class="'+(h.icon===i?'selected':'')+'">'+i+'</button>').join('')+'</div><div class="lyf-color-picks">'+lyfHabitColors.map(c=>'<button type="button" data-habit-color="'+c+'" style="--swatch:'+c+'" class="'+(h.color===c?'selected':'')+'"></button>').join('')+'</div></div><button type="button" class="lyf-schedule-open" data-habit-schedule><span><small>SCHEDULE</small><strong>'+(h.schedule?.repeat||'daily').replace(/^./,x=>x.toUpperCase())+'</strong></span><b>›</b></button><input type="hidden" name="startDate" value="'+escapeHtml(h.startDate||lyfToday())+'"><input type="hidden" name="deadline" value="'+escapeHtml(h.deadline||'')+'"><div class="lyf-form-row"><label>Priority<select name="priority"><option '+(h.priority==='Low'?'selected':'')+'>Low</option><option '+(h.priority==='Normal'?'selected':'')+'>Normal</option><option '+(h.priority==='High'?'selected':'')+'>High</option></select></label><label>Tag<input name="tag" placeholder="e.g. Health" value="'+escapeHtml(h.tag||'')+'"></label></div><label class="lyf-field">TRACKING TYPE<select name="trackType"><option value="boolean" '+(h.trackType==='boolean'?'selected':'')+'>Complete / Incomplete</option><option value="count" '+(h.trackType==='count'?'selected':'')+'>Count / quantity</option><option value="duration" '+(h.trackType==='duration'?'selected':'')+'>Duration</option><option value="numeric" '+(h.trackType==='numeric'?'selected':'')+'>Numeric target</option></select></label><div class="lyf-form-row lyf-target-row"><label>Daily target<input type="number" name="target" min="1" step="any" value="'+escapeHtml(h.target||1)+'"></label><label>Unit<input name="unit" placeholder="glasses, pages, min" value="'+escapeHtml(h.unit||'')+'"></label></div><label class="lyf-field">LINK TO GOAL<select name="goalId"><option value="">No linked goal</option>'+goals.map(g=>'<option value="'+escapeHtml(g.id)+'" '+(h.goalId===g.id?'selected':'')+'>'+escapeHtml(g.title)+'</option>').join('')+'</select><small>Linked habits will appear in that goal’s Tasks.</small></label><button class="lyf-primary lyf-habit-save" type="submit">Save habit</button></form>';
    panel.appendChild(overlay);let icon=h.icon||'✦',color=h.color||lyfHabitColors[0],schedule={...(h.schedule||{repeat:'daily',days:[]})};
    overlay.querySelector('[data-habit-close]').onclick=()=>overlay.remove();overlay.addEventListener('click',e=>{if(e.target===overlay)overlay.remove()});
    overlay.querySelectorAll('[data-habit-icon]').forEach(b=>b.onclick=()=>{icon=b.dataset.habitIcon;overlay.querySelectorAll('[data-habit-icon]').forEach(x=>x.classList.toggle('selected',x===b))});
    overlay.querySelectorAll('[data-habit-color]').forEach(b=>b.onclick=()=>{color=b.dataset.habitColor;overlay.querySelectorAll('[data-habit-color]').forEach(x=>x.classList.toggle('selected',x===b))});
    overlay.querySelector('[data-habit-schedule]').onclick=()=>{const pop=document.createElement('div');pop.className='lyf-schedule-pop';pop.innerHTML='<div class="lyf-schedule-card"><header><strong>Schedule</strong><button type="button" data-schedule-close>×</button></header><label>Repeat<select name="repeat"><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="custom">Custom days</option></select></label><div class="lyf-date-pair"><label>Start date<input type="date" name="scheduleStart" value="'+escapeHtml(h.startDate||lyfToday())+'"></label><label>Deadline<input type="date" name="scheduleDeadline" value="'+escapeHtml(h.deadline||'')+'"></label></div><div class="lyf-weekdays">'+['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map((d,i)=>'<label><input type="checkbox" value="'+i+'" '+((schedule.days||[]).includes(i)?'checked':'')+'><span>'+d+'</span></label>').join('')+'</div><button type="button" class="lyf-primary" data-schedule-save>Apply schedule</button></div>';overlay.appendChild(pop);const sel=pop.querySelector('[name=repeat]');sel.value=schedule.repeat||'daily';const update=()=>pop.querySelector('.lyf-weekdays').hidden=!['weekly','custom'].includes(sel.value);sel.onchange=update;update();pop.querySelector('[data-schedule-close]').onclick=()=>pop.remove();pop.querySelector('[data-schedule-save]').onclick=()=>{schedule.repeat=sel.value;schedule.days=Array.from(pop.querySelectorAll('.lyf-weekdays input:checked')).map(x=>Number(x.value));overlay.querySelector('[name=startDate]').value=pop.querySelector('[name=scheduleStart]').value;overlay.querySelector('[name=deadline]').value=pop.querySelector('[name=scheduleDeadline]').value;overlay.querySelector('[data-habit-schedule] strong').textContent=schedule.repeat.replace(/^./,x=>x.toUpperCase())+(schedule.days.length?' · '+schedule.days.length+' days':'');pop.remove()}};
    overlay.querySelector('form').onsubmit=e=>{e.preventDefault();const f=e.currentTarget,title=f.elements.title.value.trim();if(!title)return;const finish=cover=>{const data={...h,id:h.id||uid(),title,icon,color,cover:cover||h.cover||'',schedule,startDate:f.elements.startDate.value,deadline:f.elements.deadline.value,priority:f.elements.priority.value,tag:f.elements.tag.value.trim(),trackType:f.elements.trackType.value,target:Math.max(1,Number(f.elements.target.value)||1),unit:f.elements.unit.value.trim(),goalId:f.elements.goalId.value,created:h.created||Date.now(),entries:Array.isArray(h.entries)?h.entries:[]};if(existing)Object.assign(existing,data);else lyfData.habits.unshift(data);if(data.goalId&&window.ShytphoneGoals?.linkHabit)window.ShytphoneGoals.linkHabit(data.id,data.goalId,data.title,habitDone(data));lyfEvent('habit',existing?'Updated habit':'Started a habit',title);lyfSave();overlay.remove();renderShytLyf()};const file=f.elements.coverFile.files?.[0];if(file){const reader=new FileReader();reader.onload=()=>{const img=new Image();img.onload=()=>{const canvas=document.createElement('canvas'),w=1200,hg=Math.round(img.height*w/img.width);canvas.width=w;canvas.height=hg;canvas.getContext('2d').drawImage(img,0,0,w,hg);finish(canvas.toDataURL('image/jpeg',.78))};img.onerror=()=>finish('');img.src=reader.result};reader.readAsDataURL(file)}else finish(h.cover||'')};
  }
  function renderLyfHabitDetail(panel,h){
    const goalList=(()=>{try{return JSON.parse(localStorage.getItem((Number(tg?.initDataUnsafe?.user?.id)||0)?'shytphone:user:'+Number(tg.initDataUnsafe.user.id)+':shytphone-goals-v1':'shytphone:guest:shytphone-goals-v1')||'[]')}catch(_){return []}})();
    const today=lyfToday(),entry=(h.entries||[]).find(x=>x.date===today),done=habitDone(h),last30=Array.from({length:30},(_,i)=>{const d=new Date();d.setDate(d.getDate()-(29-i));const date=d.toLocaleDateString('en-CA');return {date,scheduled:habitScheduled(h,date),done:habitDone(h,date)}}),scheduledDays=last30.filter(x=>x.scheduled).length,completed=last30.filter(x=>x.scheduled&&x.done).length,pct=Math.round(completed/Math.max(1,scheduledDays)*100);
    const cover=/^data:image\/(?:png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(String(h.cover||''))?h.cover:'';
    panel.classList.add('lyf-habit-detail');
    panel.innerHTML='<div class="lyf-habit-detail-page"><article class="lyf-habit-detail-hero" style="--habit-color:'+escapeHtml(h.color||lyfHabitColors[0])+'">'+(cover?'<img class="lyf-habit-detail-cover" src="'+cover+'" alt="">':'<div class="lyf-habit-detail-art">'+escapeHtml(h.icon||'✦')+'</div>')+'<div class="lyf-habit-detail-heading"><div><span class="lyf-kicker">'+escapeHtml(h.tag||'HABIT')+' · '+escapeHtml(h.priority||'Normal')+'</span><h2>'+escapeHtml(h.title)+'</h2><p>'+escapeHtml((h.schedule?.repeat||'daily')+' · '+habitStreak(h)+' day streak')+'</p></div><button class="lyf-habit-edit" data-habit-edit><svg viewBox="0 0 24 24"><path d="m4 16.5-.8 4.3 4.3-.8L19 8.5 15.5 5 4 16.5Z"/><path d="m13.8 6.7 3.5 3.5"/></svg><span>Edit habit</span></button></div></article><section class="lyf-habit-panel lyf-habit-today"><div class="lyf-panel-heading"><div><span class="lyf-kicker">DAILY ACTION</span><h3>Today</h3></div><span class="lyf-today-state '+(done?'is-done':'')+'">'+(done?'Completed':'In progress')+'</span></div>'+(h.trackType==='boolean'?'<button class="lyf-habit-check '+(done?'done':'')+'" data-habit-toggle><span class="lyf-habit-checkmark"><svg viewBox="0 0 24 24"><path d="m5 12 4.5 4.5L19 7"/></svg></span><span>'+(done?'Completed':'Mark complete')+'</span></button>':'<div class="lyf-habit-counter"><button data-habit-step="-1">−</button><strong>'+escapeHtml(entry?.value||0)+' <small>/ '+escapeHtml(h.target)+' '+escapeHtml(h.unit||'')+'</small></strong><button data-habit-step="1">＋</button><input type="number" min="0" step="any" value="'+escapeHtml(entry?.value||0)+'" data-habit-value></div><button class="lyf-primary" data-habit-log>Save today</button>')+'</section><section class="lyf-habit-panel"><div class="lyf-panel-heading"><div><span class="lyf-kicker">LAST 30 DAYS</span><h3>Your progress</h3></div><strong class="lyf-habit-rate">'+pct+'%</strong></div><div class="lyf-habit-metrics"><div><strong>'+completed+'</strong><span>Successful days</span></div><div><strong>'+scheduledDays+'</strong><span>Scheduled days</span></div><div><strong>'+habitStreak(h)+'</strong><span>Current streak</span></div></div><div class="lyf-habit-heatmap">'+last30.map(x=>'<span title="'+x.date+'" class="'+(x.done?'done':x.scheduled?'':'not-scheduled')+'"></span>').join('')+'</div><div class="lyf-habit-chart">'+last30.map(x=>'<i class="'+(x.done?'done':x.scheduled?'':'not-scheduled')+'" title="'+x.date+'"></i>').join('')+'</div></section><section class="lyf-habit-panel"><div class="lyf-panel-heading"><div><span class="lyf-kicker">ROUTINE</span><h3>Schedule & details</h3></div></div><div class="lyf-habit-info-grid"><div><small>Frequency</small><strong>'+escapeHtml(h.schedule?.repeat||'daily')+'</strong></div><div><small>Priority</small><strong>'+escapeHtml(h.priority||'Normal')+'</strong></div><div><small>Start date</small><strong>'+escapeHtml(h.startDate||'Not set')+'</strong></div><div><small>End date</small><strong>'+escapeHtml(h.deadline||'No deadline')+'</strong></div></div>'+(h.goalId?'<p class="lyf-habit-linked-goal">Linked goal · '+escapeHtml(goalList.find(g=>g.id===h.goalId)?.title||'Goal')+'</p>':'')+'</section></div>';
    panel.querySelector('[data-habit-edit]').onclick=()=>openLyfHabitEditor(panel,h);
    panel.querySelector('[data-habit-toggle]')?.addEventListener('click',()=>{const entries=h.entries||(h.entries=[]),i=entries.findIndex(x=>x.date===today);if(i>=0)entries.splice(i,1);else entries.push({date:today,done:true,value:1});if(h.goalId&&window.ShytphoneGoals?.linkHabit)window.ShytphoneGoals.linkHabit(h.id,h.goalId,h.title,habitDone(h));lyfSave();renderShytLyf()});
    panel.querySelectorAll('[data-habit-step]').forEach(b=>b.onclick=()=>{const input=panel.querySelector('[data-habit-value]');input.value=Math.max(0,(Number(input.value)||0)+Number(b.dataset.habitStep)*Number(h.step||1))});
    panel.querySelector('[data-habit-log]')?.addEventListener('click',()=>{const value=Math.max(0,Number(panel.querySelector('[data-habit-value]').value)||0),entries=h.entries||(h.entries=[]),i=entries.findIndex(x=>x.date===today),record={date:today,value,done:value>=Number(h.target||1)};if(i>=0)entries[i]=record;else entries.push(record);if(h.goalId&&window.ShytphoneGoals?.linkHabit)window.ShytphoneGoals.linkHabit(h.id,h.goalId,h.title,habitDone(h));lyfSave();renderShytLyf()});
  }

  function renderLyfPlan(panel){
    const rows=lyfData.plan.map(x=>'<article class="lyf-plan-card '+(x.done?'is-done':'')+'"><button type="button" class="lyf-plan-check" data-plan-check="'+escapeHtml(x.id)+'" aria-label="'+(x.done?'Mark incomplete':'Mark complete')+'" aria-pressed="'+(x.done?'true':'false')+'">'+(x.done?'<svg viewBox="0 0 24 24"><path d="m5 12 4 4L19 6"/></svg>':'')+'</button><button type="button" class="lyf-plan-main" data-plan-edit="'+escapeHtml(x.id)+'"><strong>'+escapeHtml(x.title)+'</strong><span>'+(x.date?escapeHtml(x.date):'No date')+(x.time?' · '+escapeHtml(x.time):'')+(x.minutes?' · '+escapeHtml(x.minutes)+' min':'')+'</span>'+(x.note?'<small>'+escapeHtml(x.note)+'</small>':'')+'</button><button type="button" class="lyf-plan-delete" data-plan-delete="'+escapeHtml(x.id)+'" aria-label="Delete plan">×</button></article>').join('');
    panel.innerHTML='<section class="lyf-section lyf-plans-page"><header class="lyf-plans-header"><div><span class="lyf-kicker">MAKE ROOM FOR WHAT MATTERS</span><h2>Plans</h2><p>'+lyfData.plan.filter(x=>!x.done).length+' upcoming · '+lyfData.plan.filter(x=>x.done).length+' completed</p></div><button type="button" class="lyf-plan-add" data-plan-add>＋ New plan</button></header><div class="lyf-plan-filters"><button type="button" class="active" data-plan-filter="all">All</button><button type="button" data-plan-filter="active">Upcoming</button><button type="button" data-plan-filter="done">Completed</button></div><div class="lyf-plan-list">'+(rows||'<div class="lyf-empty"><strong>Nothing planned yet.</strong><p>Add a plan and give it a date, time and next step.</p></div>')+'</div></section>';
    let filter='all';const apply=()=>{panel.querySelectorAll('[data-plan-filter]').forEach(b=>b.classList.toggle('active',b.dataset.planFilter===filter));panel.querySelectorAll('.lyf-plan-card').forEach(card=>{const item=lyfData.plan.find(x=>x.id===card.querySelector('[data-plan-edit]')?.dataset.planEdit);card.hidden=!!item&&(filter==='active'?item.done:filter==='done'?!item.done:false)})};
    panel.querySelectorAll('[data-plan-filter]').forEach(b=>b.onclick=()=>{filter=b.dataset.planFilter;apply()});
    panel.querySelector('[data-plan-add]')?.addEventListener('click',()=>renderLyfPlanEditor(panel));
    panel.querySelectorAll('[data-plan-edit]').forEach(b=>b.onclick=()=>renderLyfPlanEditor(panel,lyfData.plan.find(x=>x.id===b.dataset.planEdit)));
    panel.querySelectorAll('[data-plan-check]').forEach(b=>b.onclick=()=>{const item=lyfData.plan.find(x=>x.id===b.dataset.planCheck);if(!item)return;item.done=!item.done;lyfSave();if(item.done)lyfEvent('achievement','Completed a planned step',item.title);renderLyfPlan(panel)});
    panel.querySelectorAll('[data-plan-delete]').forEach(b=>b.onclick=()=>{if(!confirm('Delete this plan?'))return;lyfData.plan=lyfData.plan.filter(x=>x.id!==b.dataset.planDelete);lyfSave();renderLyfPlan(panel)});
  }
  function renderLyfPlanEditor(panel,existing){
    const item=existing||{id:'',title:'',date:'',time:'',minutes:25,note:'',goalId:'',done:false},goals=lyfData.goals||[];
    panel.innerHTML='<section class="lyf-section lyf-plan-editor-page"><header class="lyf-plan-editor-head"><button type="button" data-plan-cancel>‹ Plans</button><div><span class="lyf-kicker">'+(existing?'UPDATE PLAN':'PLAN SOMETHING')+'</span><h2>'+(existing?'Edit plan':'Create a plan')+'</h2><p>Give your idea a clear next step.</p></div></header><form id="lyfPlanForm" class="lyf-plan-form"><label>Plan title<input name="title" maxlength="120" required placeholder="What do you want to do?" value="'+escapeHtml(item.title)+'"></label><div class="lyf-plan-form-row"><label>Date<input name="date" type="date" value="'+escapeHtml(item.date||'')+'"></label><label>Time<input name="time" type="time" value="'+escapeHtml(item.time||'')+'"></label></div><label>Estimated duration<div class="lyf-plan-duration"><input name="minutes" type="number" min="0" max="1440" step="5" value="'+escapeHtml(item.minutes??25)+'"><span>minutes</span></div></label><label>Link to goal<select name="goalId"><option value="">No linked goal</option>'+goals.map(g=>'<option value="'+escapeHtml(g.id)+'" '+(item.goalId===g.id?'selected':'')+'>'+escapeHtml(g.title)+'</option>').join('')+'</select></label><label>Notes<textarea name="note" rows="4" maxlength="1200" placeholder="Add details or the first action…">'+escapeHtml(item.note||'')+'</textarea></label><div class="lyf-plan-form-actions"><button type="button" class="lyf-plan-cancel" data-plan-cancel>Cancel</button><button type="submit" class="lyf-primary">'+(existing?'Save changes':'Create plan')+'</button></div></form></section>';
    panel.querySelectorAll('[data-plan-cancel]').forEach(b=>b.onclick=()=>renderLyfPlan(panel));
    panel.querySelector('#lyfPlanForm').onsubmit=e=>{e.preventDefault();const f=e.currentTarget,fd=new FormData(f),title=String(fd.get('title')||'').trim();if(!title){f.elements.title.focus();return}const values={title,date:String(fd.get('date')||''),time:String(fd.get('time')||''),minutes:Math.max(0,Math.min(1440,Number(fd.get('minutes'))||0)),goalId:String(fd.get('goalId')||''),note:String(fd.get('note')||'').trim(),done:!!item.done};if(existing)Object.assign(existing,values);else lyfData.plan.unshift({id:uid(),...values});lyfEvent('plan',existing?'Updated a plan':'Created a plan',title);lyfSave();renderLyfPlan(panel)};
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
  document.getElementById('lyfQuickAdd')?.addEventListener('click',()=>{
    const layer=document.createElement('div');layer.className='lyf-quick-add-overlay';
    layer.innerHTML='<section class="lyf-quick-add-sheet" role="dialog" aria-modal="true" aria-label="Quick create"><header><h3>Create something</h3><button type="button" data-quick-close aria-label="Close">×</button></header><div class="lyf-quick-add-options"><button type="button" data-create="todo"><span>✓</span>To-do task</button><button type="button" data-create="goal"><span>◎</span>Goal</button><button type="button" data-create="habit"><span>↗</span>Habit</button><button type="button" data-create="plan"><span>▤</span>Plan</button></div></section>';
    shytLyfView.appendChild(layer);
    const close=()=>layer.remove();
    layer.querySelector('[data-quick-close]').onclick=close;
    layer.addEventListener('click',e=>{if(e.target===layer)close()});
    layer.querySelectorAll('[data-create]').forEach(button=>button.addEventListener('click',()=>{
      const kind=button.dataset.create;close();
      lyfTab=kind==='todo'?'todo':kind==='goal'?'goals':kind==='habit'?'habits':'plan';
      renderShytLyf();
      requestAnimationFrame(()=>{
        const target=kind==='todo'?'#todoFab':kind==='goal'?'[data-goal-create]':kind==='habit'?'[data-habit-create]':'[data-plan-add]';
        document.querySelector('#lyfPanel '+target)?.click();
      });
    }));
  });

  function checkTodoReminders(){
    const now=Date.now();
    todos.forEach(t=>{if(!t.completed&&t.remindAt&&!t.remindedAt){const at=new Date(t.remindAt).getTime();if(Number.isFinite(at)&&at<=now){t.remindedAt=now;const msg='Reminder: '+(t.title||'Untitled task');try{if(tg?.showPopup)tg.showPopup({title:'Shytphone To-Do',message:msg,buttons:[{type:'ok'}]});else{const toast=document.createElement('div');toast.className='todo-reminder-toast';toast.textContent=msg;document.body.appendChild(toast);setTimeout(()=>toast.remove(),6000)}}catch(_){}}}});
    if(todos.some(t=>t.remindedAt===now))saveTodos();
  }
  setInterval(checkTodoReminders,15000);

  /* Home widgets live in Widget Gallery now. The To-Do app only announces that its data changed
     (renderHomeWidget is called from saveTodos) and exposes the small APIs widgets use. */
  function renderHomeWidget() { try { window.dispatchEvent(new CustomEvent('shytphone-data-changed', { detail: { source: 'todo' } })); } catch (_) {} }
  if (window.ShytphoneTodos) window.ShytphoneTodos.setCompleted = (id, completed) => {
    const t = todos.find(x => x.id === id); if (!t || !canEdit48h(t)) return false;
    updateTask(id, { completed: !!completed, subtasks: (t.subtasks || []).map(s => ({ ...s, done: !!completed })), completedAt: completed ? Date.now() : 0 });
    if (completed) createNextRecurringTask(t);
    if (!todoView.classList.contains('hidden')) renderTodos();
    return true;
  };
  /* Habits live in Shyt Lyf; Widget Gallery marks them through this API so the in-memory state, cloud sync and linked goals stay consistent. */
  /* Single habits contract for the whole phone. Sheesh's Lyf and Lyf 2 used to own
     window.SheeshCore; both are retired, so every consumer (Lyf Pro, Widget Gallery,
     Orbies) talks to this one API, backed by the same Shyt Lyf store as before. */
  window.ShytphoneHabits = {
    ymd: () => lyfToday(),
    done: (habitOrId, date) => { const h = habitOrId && typeof habitOrId === 'object' ? habitOrId : lyfData.habits.find(x => x.id === habitOrId); return h ? habitDone(h, date || lyfToday()) : false; },
    scheduled: (habitOrId, date) => { const h = habitOrId && typeof habitOrId === 'object' ? habitOrId : lyfData.habits.find(x => x.id === habitOrId); return h ? habitScheduled(h, date || lyfToday()) : false; },
    target: habitOrId => { const h = habitOrId && typeof habitOrId === 'object' ? habitOrId : lyfData.habits.find(x => x.id === habitOrId); return Number(h?.target || 1); },
    streak: id => { const h = lyfData.habits.find(x => x.id === id); return h && window.SheeshLyfProCore?.habitStats ? Number(window.SheeshLyfProCore.habitStats(h, lyfToday()).streak || 0) : 0; },
    on: cb => { const fn = () => { try { cb(); } catch (_) {} }; window.addEventListener('shytphone-data-changed', fn); return () => window.removeEventListener('shytphone-data-changed', fn); },
    list: () => lyfData.habits.map(h => JSON.parse(JSON.stringify(h))),
    get: id => { const h=lyfData.habits.find(x=>x.id===id);return h?JSON.parse(JSON.stringify(h)):null; },
    ensureLoaded: done => loadShytLyfFromCloud(done),
    upsert(partial={}) {
      const title=String(partial.title||'').trim().slice(0,80);if(!title)return null;
      const existing=lyfData.habits.find(x=>x.id===partial.id),id=existing?.id||String(partial.id||uid());
      const saved={...(existing||{}),...partial,id,title,entries:Array.isArray(partial.entries)?partial.entries:(existing?.entries||[])};
      if(existing)Object.assign(existing,saved);else lyfData.habits.unshift(saved);
      if(saved.goalId&&window.ShytphoneGoals?.linkHabit)window.ShytphoneGoals.linkHabit(id,saved.goalId,saved.title,habitDone(saved));
      lyfSave();try{renderShytLyf()}catch(_){};return JSON.parse(JSON.stringify(saved));
    },
    remove(id) {
      const i=lyfData.habits.findIndex(x=>x.id===id);if(i<0)return false;
      lyfData.habits.splice(i,1);window.ShytphoneGoals?.linkHabit?.(id,'');lyfSave();try{renderShytLyf()}catch(_){};return true;
    },
    setGoal(id,goalId) {
      const h=lyfData.habits.find(x=>x.id===id);if(!h)return false;
      const goal=(window.ShytphoneGoals?.all?.()||[]).find(g=>g.id===goalId);
      h.goalId=goal?goal.id:'';window.ShytphoneGoals?.linkHabit?.(h.id,h.goalId,h.title,habitDone(h));lyfSave();try{renderShytLyf()}catch(_){};return true;
    },
    state: (habitOrId, date) => { const h = habitOrId && typeof habitOrId === 'object' ? habitOrId : lyfData.habits.find(x => x.id === habitOrId); return h ? habitState(h, date || lyfToday()) : 'unmarked'; },
    /** Legacy two-state write: false means "explicitly not done", never "clear the day". */
    setEntry(id,date,done,value) {
      const h=lyfData.habits.find(x=>x.id===id);if(!h||!/^\d{4}-\d{2}-\d{2}$/.test(String(date)))return false;
      return window.ShytphoneHabits.setState(id,date,done?'complete':'incomplete',value);
    },
    /** Explicit three-state write: 'complete', 'incomplete' or 'unmarked'. */
    setState(id,date,state,value) {
      const h=lyfData.habits.find(x=>x.id===id);if(!h||!/^\d{4}-\d{2}-\d{2}$/.test(String(date)))return false;
      if(state!=='complete'&&state!=='incomplete'&&state!=='unmarked')return false;
      const entries=h.entries||(h.entries=[]),i=entries.findIndex(x=>x.date===date);
      if(state==='unmarked'){if(i>=0)entries.splice(i,1)}
      else{
        const record={date,done:state==='complete',value:value==null?(state==='complete'?Math.max(1,Number(h.target||1)):0):Math.max(0,Number(value)||0),status:state};
        if(i>=0)entries[i]=record;else entries.push(record);
      }
      if(h.goalId)window.ShytphoneGoals?.linkHabit?.(h.id,h.goalId,h.title,habitDone(h));
      lyfSave();try{renderShytLyf()}catch(_){};return true;
    },
    clearEntry(id,date) {
      const h=lyfData.habits.find(x=>x.id===id);if(!h||!/^\d{4}-\d{2}-\d{2}$/.test(String(date)))return false;
      const entries=h.entries||(h.entries=[]),i=entries.findIndex(x=>x.date===date);if(i<0)return true;
      entries.splice(i,1);
      if(h.goalId)window.ShytphoneGoals?.linkHabit?.(h.id,h.goalId,h.title,habitDone(h));
      lyfSave();try{renderShytLyf()}catch(_){};return true;
    },
    toggleToday(id) {
      const h = lyfData.habits.find(x => x.id === id); if (!h) return false;
      const today = lyfToday(), wasDone = habitDone(h);
      return window.ShytphoneHabits.setState(id, today, wasDone ? 'unmarked' : 'complete');
    }
  };

  // Journal is implemented by the dedicated Notebook Studio module.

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
