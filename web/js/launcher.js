(() => {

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
  const LAYOUT_KEY='shytphone-launcher-layout-v3';
  /* Snapshot of the layout the launcher wrote while splitting pages. If the
     saved layout is still exactly this, no human changed it since, and the
     pages may be packed back together when they no longer need splitting. */
  const AUTO_SPLIT_KEY='shytphone-launcher-autosplit-v1';
  const REMOVED_KEY='shytphone-removed-home-apps-v1';
  const pages=[...document.querySelectorAll('.pages > .page')];
  const grids=pages.map(p=>p.querySelector('.app-grid'));
  let activePage=0, drag=null, pressTimer=null, suppressClickUntil=0;
  const read=(k,d)=>{try{return JSON.parse(scopedStorage.getItem(k))??d}catch{return d}};
  const write=(k,v)=>scopedStorage.setItem(k,JSON.stringify(v));
  const setPage=n=>{activePage=Math.max(0,Math.min(pages.length-1,n));document.getElementById('pages').style.transform='translateX(-'+activePage*100+'%)';window.__launcherPageIndex=activePage};
  const itemId=(el)=>el.dataset.launcherId||(el.dataset.launcherId=el.id||'widget-item');
  grids.forEach((g,gi)=>[...g.children].forEach((el,i)=>{if(!el.dataset.launcherId)el.dataset.launcherId=el.id||(el.dataset.open?'app:'+el.dataset.open:((el.dataset.widget||'item')+'-'+gi+'-'+i))}));
  const removedHomeItems=new Set(read(REMOVED_KEY,[]));
  grids.forEach(g=>[...g.children].forEach(el=>{if(el.classList.contains('app-icon')&&removedHomeItems.has(itemId(el))){el.hidden=true;el.style.display='none';el.setAttribute('aria-hidden','true')}}));
  const saveLayout=()=>write(LAYOUT_KEY,grids.map(g=>[...g.children].map(itemId)));
  /* A page overflows only when the grid is genuinely taller than the page's
     content box. Measuring the page's own scrollHeight counted its padding, so
     every page looked "overfull" and startup moved apps off page 0 each boot. */
  const MOVABLE_SELECTOR='.app-icon,.launcher-folder,.home-gw-widget';
  function keyboardShrunk(){
    return document.documentElement.dataset.shytKeyboard==='1';
  }
  function movableItem(el){
    return !!el && el.matches(MOVABLE_SELECTOR) && el.parentElement
      && el.parentElement.classList.contains('app-grid')
      && !el.hidden && el.style.display!=='none'
      && !el.classList.contains('in-folder')
      && !el.classList.contains('launcher-placeholder');
  }
  /* A page only splits when the grid is over by more than three quarters of a
     row. A few pixels of rounding (or one sliver of a row) used to be enough to
     move an app off the page on every boot, which is how a neat home screen
     turned into a dozen pages over time. */
  function rowHeight(grid){
    const row=[...grid.children].find(el=>movableItem(el));
    const box=row?.getBoundingClientRect?.();
    const height=box?.height||0;
    if(height>=40)return height;
    return 82;
  }
  function pageOverflows(grid){
    const page=grid?.closest('.page');
    if(!page)return false;
    const styles=getComputedStyle(page);
    const inner=(page.clientHeight||0)-(parseFloat(styles.paddingTop)||0)-(parseFloat(styles.paddingBottom)||0);
    // Hidden pages and a keyboard-shrunk viewport report tiny boxes; treating
    // those as overflow is what persisted a reduced-height layout.
    if(inner<=0||page.clientHeight<120)return false;
    const measured=grid.scrollHeight||Math.ceil(grid.getBoundingClientRect().height)||0;
    const slack=Math.max(24,Math.round(rowHeight(grid)*0.75));
    return measured>inner+slack;
  }
  /* The viewport has to be at its tallest for this orientation and quiet for a
     moment before any page is measured: a boot that happens while the system
     bars, insets or the keyboard are still settling reports a short page, and a
     short page looks "overfull" to any measurement. */
  let maxViewportH=window.innerHeight,maxViewportW=window.innerWidth,lastViewportChangeAt=0;
  function viewportSettled(){
    if(keyboardShrunk())return false;
    if(document.visibilityState==='hidden')return false;
    if(Date.now()-lastViewportChangeAt<420)return false;
    return window.innerHeight>=maxViewportH-2;
  }
  function nextFrame(fn){requestAnimationFrame(()=>requestAnimationFrame(fn))}
  const MAX_AUTO_PAGES=8;
  function rebalanceOverflowPages(){
    if(!viewportSettled())return 0;
    let moved=0;
    for(let i=0;i<grids.length&&moved<500;i++){
      const grid=grids[i];
      while(pageOverflows(grid)&&moved<500){
        // Widgets and folder tiles overflow too — they used to be skipped, so a
        // page full of widgets could never be relieved.
        const candidate=[...grid.children].reverse().find(movableItem);
        if(!candidate)break;
        if(i===grids.length-1){
          if(grids.length>=MAX_AUTO_PAGES)break;
          if(!window.ShytphoneLauncherEdit?.addPage())break;
        }
        // Insert in front so transferred items keep their original order.
        grids[i+1].insertBefore(candidate,grids[i+1].firstChild||null);
        moved++;
      }
    }
    if(moved)saveAutoLayout();
    return moved;
  }
  /* Pack every movable item into as few pages as the current height allows.
     This is the repair for a home screen that was split while the viewport was
     short: items keep their order, empty tail pages go away, and nothing is
     created that a page cannot hold. */
  function compactPages(){
    if(!viewportSettled())return 0;
    const items=[...document.querySelectorAll('.app-grid > *')].filter(movableItem);
    if(items.length<2)return 0;
    const before=grids.length;
    items.forEach(el=>el.remove());
    try{
      let grid=grids[0];
      for(const el of items){
        grid.appendChild(el);
        if(!pageOverflows(grid))continue;
        grid.removeChild(el);
        let next=grids[grids.indexOf(grid)+1];
        if(!next){
          if(grids.length>=MAX_AUTO_PAGES||!window.ShytphoneLauncherEdit?.addPage()){grid.appendChild(el);continue}
          next=grids[grids.length-1];
        }
        next.appendChild(el);
        grid=next;
      }
    }catch(_){
      // Never lose an app because a measurement failed half-way.
      const stray=items.filter(el=>!el.isConnected);
      stray.forEach(el=>grids[0].appendChild(el));
    }
    // Drop the empty pages the pack left behind (never the first one).
    for(let i=grids.length-1;i>0;i--){
      if(grids[i].children.length)break;
      pages[i]?.remove();
      grids.splice(i,1);
      pages.splice(i,1);
    }
    if(activePage>grids.length-1)setPage(grids.length-1);
    const after=grids.length;
    saveAutoLayout();
    return Math.max(0,before-after);
  }
  function saveAutoLayout(){
    saveLayout();
    try{localStorage.setItem(AUTO_SPLIT_KEY,JSON.stringify(read(LAYOUT_KEY,null)))}catch(_){}
  }
  function layoutWasAutoSplit(){
    try{return JSON.stringify(read(LAYOUT_KEY,null))===localStorage.getItem(AUTO_SPLIT_KEY)}catch(_){return false}
  }
  function placeOnLastPage(item){
    let grid=grids[grids.length-1];
    grid.appendChild(item);
    if(pageOverflows(grid)){
      if(window.ShytphoneLauncherEdit?.addPage()){
        grid=grids[grids.length-1];
        grid.appendChild(item);
      }else rebalanceOverflowPages();
    }
    saveLayout();
    return grid;
  }
  function restoreLayout(){const saved=read(LAYOUT_KEY,null);if(!Array.isArray(saved))return;const items=[...document.querySelectorAll('.app-grid > *')];saved.forEach((ids,i)=>{if(!grids[i]||!Array.isArray(ids))return;ids.forEach(id=>{let el=items.find(x=>itemId(x)===id);if(!el&&typeof id==='string'&&id.includes('-')){const legacyApp=items.find(x=>x.dataset.open&&id.startsWith(x.dataset.open+'-'));if(legacyApp)el=legacyApp}if(el)grids[i].appendChild(el)})});const current=JSON.stringify(grids.map(g=>[...g.children].map(itemId)));if(current!==JSON.stringify(saved))saveLayout()}
  function hexRgba(hex,a){const h=String(hex||'#e889b0').replace('#','');const n=parseInt(h.length===3?h.split('').map(c=>c+c).join(''):h,16);return 'rgba('+(n>>16&255)+','+(n>>8&255)+','+(n&255)+','+a+')'}
  let contextMenu=null;
  function closeItemMenu(){contextMenu?.remove();contextMenu=null}
  const addLauncherPage=()=>{try{return !!(window.ShytphoneLauncherEdit&&window.ShytphoneLauncherEdit.addPage())}catch(_){return false}};
  function showItemMenu(item){
    if(window.ShytphoneLauncherEdit?.menu(item))return;
    closeItemMenu();
    if(item.classList.contains('home-gw-widget')&&window.WidgetGallery?.home?.menu(item))return;
    const isWidget=false,type='app';
    contextMenu=document.createElement('div');contextMenu.className='launcher-context-backdrop';
    const title=item.querySelector('b')?.textContent|| (type==='todo'?'To-Do widget':type==='countdown'?'Countdown widget':'Clock widget');
    contextMenu.innerHTML='<div class="launcher-context-menu" role="menu"><div class="launcher-context-title">'+title+'</div>'+(isWidget?'<button data-action="settings">Widget settings</button>':'<button data-action="info">App info</button>')+'<button data-action="remove">Remove from home</button>'+(isWidget?'':'<button data-action="uninstall" class="danger">Uninstall app</button>')+'<button data-action="cancel">Cancel</button></div>';
    document.body.appendChild(contextMenu);
    window.ShytphoneLauncherEdit?.decorateMenu(contextMenu.querySelector('.launcher-context-menu'),item);
    contextMenu.addEventListener('click',e=>{if(e.target===contextMenu){closeItemMenu();return}const action=e.target.closest('[data-action]')?.dataset.action;if(!action)return;closeItemMenu();
      if(action==='info')alert((item.querySelector('b')?.textContent||'App')+'\\nShytphone app shortcut');
      if(action==='remove'){
        if(isWidget){item.remove();saveLayout()}
        else window.ShytphoneLauncher?.remove(itemId(item));
      }
      if(action==='uninstall'&&!isWidget){if(item.dataset.open==='appstore')return;if(confirm('Uninstall this app from Shytphone? Its saved data will be kept. You can install it again from Shyt Store.'))window.ShytphoneLauncher?.uninstall(itemId(item))}
    });
  }
  const UNINSTALLED_KEY='shytphone-uninstalled-apps-v1';
  const uninstalledApps=new Set(read(UNINSTALLED_KEY,[]));
  /* Shyt Lyf and the store itself are core apps. A stale "removed" or
     "uninstalled" entry used to keep Shyt Lyf off the home screen with no way
     back, which is exactly how it went missing. */
  const PROTECTED_ROUTES=new Set(['appstore','shytlyf']);
  const isProtected=el=>!!el&&PROTECTED_ROUTES.has(el.dataset.open);
  (function restoreProtectedApps(){
    let removedDirty=false, uninstalledDirty=false;
    document.querySelectorAll('.app-grid>.app-icon[data-open]').forEach(el=>{
      if(!isProtected(el))return;
      const id=itemId(el);
      if(removedHomeItems.delete(id))removedDirty=true;
      if(uninstalledApps.delete(id))uninstalledDirty=true;
      el.hidden=false;el.style.display='';el.removeAttribute('aria-hidden');
    });
    if(removedDirty)write(REMOVED_KEY,[...removedHomeItems]);
    if(uninstalledDirty)write(UNINSTALLED_KEY,[...uninstalledApps]);
  })();
  window.ShytphoneLauncher={
  apps:()=>[...document.querySelectorAll('.app-grid>.app-icon[data-open]')].map(el=>({id:itemId(el),route:el.dataset.open,title:el.querySelector('b')?.textContent||el.dataset.open,installed:!uninstalledApps.has(itemId(el)),onHome:!el.hidden&&!uninstalledApps.has(itemId(el)),protected:isProtected(el)})),
    rebalance(){return rebalanceOverflowPages()},
    tidy(){const packed=compactPages();rebalanceOverflowPages();return packed},
    install(id){const el=[...document.querySelectorAll('.app-grid>.app-icon[data-open]')].find(node=>itemId(node)===id);if(!el)return false;uninstalledApps.delete(id);el.hidden=false;el.style.display='';el.removeAttribute('aria-hidden');el.classList.remove('in-folder');removedHomeItems.delete(id);write(UNINSTALLED_KEY,[...uninstalledApps]);write(REMOVED_KEY,[...removedHomeItems]);placeOnLastPage(el);rebalanceOverflowPages();setPage(grids.length-1);return true},
    remove(id){const el=[...document.querySelectorAll('.app-grid>.app-icon[data-open]')].find(node=>itemId(node)===id);if(!el||isProtected(el))return false;el.hidden=true;el.style.display='none';removedHomeItems.add(id);write(REMOVED_KEY,[...removedHomeItems]);saveLayout();return true},
    uninstall(id){const el=[...document.querySelectorAll('.app-grid>.app-icon[data-open]')].find(node=>itemId(node)===id);if(!el||isProtected(el))return false;el.hidden=true;el.style.display='none';removedHomeItems.add(id);uninstalledApps.add(id);write(REMOVED_KEY,[...removedHomeItems]);write(UNINSTALLED_KEY,[...uninstalledApps]);saveLayout();return true}
  };
  function beginDrag(item,e){
    const rect=item.getBoundingClientRect(), sourceGrid=item.parentElement;
    activePage=Math.max(0,grids.indexOf(sourceGrid));
    const placeholder=document.createElement('div');
    placeholder.className='launcher-placeholder';
    placeholder.style.width=rect.width+'px';placeholder.style.height=rect.height+'px';
    placeholder.style.gridColumn=getComputedStyle(item).gridColumn;
    placeholder.style.margin=getComputedStyle(item).margin;
    placeholder.style.boxSizing='border-box';
    sourceGrid.insertBefore(placeholder,item);
    const ghost=item.cloneNode(true);
    ghost.classList.add('launcher-ghost');ghost.style.width=rect.width+'px';ghost.style.height=rect.height+'px';
    ghost.style.left=rect.left+'px';ghost.style.top=rect.top+'px';
    ghost.querySelectorAll('button').forEach(b=>b.disabled=true);
    document.body.appendChild(ghost);
    drag={item,ghost,placeholder,sourceGrid,originalNext:item.nextSibling,ox:e.clientX-rect.left,oy:e.clientY-rect.top,pointerId:e.pointerId,startX:e.clientX,startY:e.clientY,moved:false};
    try{item.setPointerCapture(e.pointerId)}catch(_){}
    item.classList.add('launcher-source-hidden');
    window.__shytphoneDragging=true;
  }
  function moveGhost(e){if(!drag||drag.pending)return;drag.ghost.style.left=(e.clientX-drag.ox)+'px';drag.ghost.style.top=(e.clientY-drag.oy)+'px'}
  function movePlaceholder(e){
    if(!drag||drag.pending)return;
    const viewport=document.getElementById('viewport')?.getBoundingClientRect();
    if(viewport){
      const edge=Math.min(42,viewport.width*.12);
      const side=e.clientX<viewport.left+edge?'left':e.clientX>viewport.right-edge?'right':null;
      if(!side)drag.lastEdge=null;
      else if(side!==drag.lastEdge){
        drag.lastEdge=side;
        if(side==='left'&&activePage>0){activePage--;setPage(activePage);grids[activePage].appendChild(drag.placeholder)}
        else if(side==='right'&&(activePage<grids.length-1||addLauncherPage())){activePage=grids.length-1;setPage(activePage);grids[activePage].appendChild(drag.placeholder)}
      }
    }
    const grid=grids[activePage];if(!grid.contains(drag.placeholder))grid.appendChild(drag.placeholder);
    const others=[...grid.children].filter(x=>x!==drag.placeholder&&x!==drag.item&&!x.classList.contains('launcher-ghost')&&!x.classList.contains('launcher-source-hidden'));
    const candidates=others.map(el=>({el,r:el.getBoundingClientRect()})).filter(x=>x.r.width&&x.r.height)
      .sort((a,b)=>Math.abs(a.r.top-b.r.top)>12?a.r.top-b.r.top:a.r.left-b.r.left);
    let before=null;
    for(const c of candidates){
      const cy=c.r.top+c.r.height/2,cx=c.r.left+c.r.width/2;
      const sameRow=Math.abs(e.clientY-cy)<=Math.max(28,c.r.height*.5);
      if(e.clientY<cy-8||(sameRow&&e.clientX<cx)){before=c.el;break}
    }
    if(before)grid.insertBefore(drag.placeholder,before);else grid.appendChild(drag.placeholder);
  }
  function iconUnderPointer(d){
    if(!d||typeof d.lastX!=='number')return null;
    if(typeof document.elementsFromPoint!=='function')return null;
    const stack=document.elementsFromPoint(d.lastX,d.lastY)||[];
    const live=stack.find(el=>!el.closest?.('.launcher-ghost,.launcher-placeholder')&&!el.classList?.contains('launcher-ghost')&&!el.classList?.contains('launcher-placeholder'));
    const icon=live?.closest?.('.app-grid>.app-icon');
    return icon&&icon!==d.item&&!icon.classList.contains('launcher-source-hidden')?icon:null;
  }
  function finishDrag(cancel=false){
    if(!drag)return;
    if(drag.pending){drag=null;clearTimeout(pressTimer);return}
    const d=drag;
    // Dropping an icon onto another icon groups them into a folder.
    if(!cancel&&d.moved){
      const under=iconUnderPointer(d);
      if(under&&under!==d.item){
        const grouped=window.ShytphoneLauncherEdit?.groupApps?.(d.item,under)||window.ShytphoneLauncherEdit?.addToFolder?.(under,d.item);
        if(grouped){
          d.placeholder.remove();d.ghost.remove();d.item.classList.remove('launcher-source-hidden');
          suppressClickUntil=Date.now()+650;drag=null;window.__shytphoneDragging=false;window.__launcherSuppressSwipeUntil=Date.now()+500;
          return;
        }
      }
    }
    const editPageTarget=window.ShytphoneLauncherEdit?.dropTarget?.();
    if(!cancel&&editPageTarget!==null&&editPageTarget!==undefined){
      d.placeholder.remove();d.ghost.remove();d.item.classList.remove('launcher-source-hidden');
      window.ShytphoneLauncherEdit.dropOn(editPageTarget,d.item);
      window.ShytphoneLauncherEdit?.afterMove(d.item);
      suppressClickUntil=Date.now()+650;drag=null;window.__shytphoneDragging=false;window.__launcherSuppressSwipeUntil=Date.now()+500;
      return;
    }
    if(cancel&&d.sourceGrid?.isConnected){
      if(d.originalNext?.parentNode===d.sourceGrid)d.sourceGrid.insertBefore(d.item,d.originalNext);else d.sourceGrid.appendChild(d.item);
      d.placeholder.remove();
    }else if(d.placeholder.parentNode){d.placeholder.parentNode.insertBefore(d.item,d.placeholder);d.placeholder.remove()}
    else d.sourceGrid.appendChild(d.item);
    d.ghost.remove();d.item.classList.remove('launcher-source-hidden');
    if(!cancel)saveLayout();
    if(!cancel)window.ShytphoneLauncherEdit?.afterMove(d.item);
    suppressClickUntil=Date.now()+650;drag=null;window.__shytphoneDragging=false;window.__launcherSuppressSwipeUntil=Date.now()+500;
  }
  let longPressContextShown=false;
  document.addEventListener('contextmenu',e=>{
    const item=e.target.closest('.app-grid>.app-icon,.app-grid>.home-gw-widget');
    if(!item)return;
    e.preventDefault();
    if(contextMenu)return;
    clearTimeout(pressTimer);
    if(drag?.pending)drag=null;
    if(drag&&!drag.pending)finishDrag(true);
    showItemMenu(item);
    longPressContextShown=true;
    suppressClickUntil=Date.now()+900;
  });
  document.addEventListener('pointerdown',e=>{
    if(e.pointerType==='mouse'&&e.button!==0)return;
    const item=e.target.closest('.app-grid>.app-icon,.app-grid>.home-gw-widget');
    if(!item||e.target.closest('input,textarea,select,a'))return;
    const control=e.target.closest('button');if(control&&control!==item)return;
    clearTimeout(pressTimer);
    const state={item,x:e.clientX,y:e.clientY,pointerId:e.pointerId};
    drag={pending:state};
    pressTimer=setTimeout(()=>{
      if(drag?.pending===state){
        beginDrag(item,{clientX:state.x,clientY:state.y,pointerId:state.pointerId});
        if(drag){drag.startX=state.x;drag.startY=state.y;drag.moved=false;drag.longPress=true}
      }
    },430);
  },{passive:true});
  document.addEventListener('pointermove',e=>{
    if(drag){drag.lastX=e.clientX;drag.lastY=e.clientY}
    if(drag?.pending){
      if(Math.hypot(e.clientX-drag.pending.x,e.clientY-drag.pending.y)>18){clearTimeout(pressTimer);drag=null}
      return;
    }
    if(!drag)return;
    if(Math.hypot(e.clientX-drag.startX,e.clientY-drag.startY)>9)drag.moved=true;
    moveGhost(e);movePlaceholder(e);e.preventDefault();
  },{passive:false});
  document.addEventListener('pointerup',()=>{
    clearTimeout(pressTimer);
    if(drag?.pending){drag=null;return}
    if(!drag)return;
    const item=drag.item,wasMoved=drag.moved;
    finishDrag(!wasMoved);
    if(!wasMoved&&!longPressContextShown){showItemMenu(item);suppressClickUntil=Date.now()+900} longPressContextShown=false;
  });
  document.addEventListener('pointercancel',()=>{
    clearTimeout(pressTimer);
    if(drag?.pending){drag=null;return}
    finishDrag(true);
  });
  document.addEventListener('click',e=>{if(Date.now()<suppressClickUntil&&e.target.closest('.app-grid>.app-icon,.app-grid>.home-gw-widget')){e.preventDefault();e.stopImmediatePropagation()}},true);
  /* Home-screen edit mode (launcher-edit.js) shares this core: pages, grids,
     layout storage and item ids. It must initialise before the saved layout is
     restored, so folders and extra pages exist when their ids are resolved. */
  const launcherEditCore={grids,pages,read,write,saveLayout,setPage,
    getPage:()=>activePage,itemId,closeItemMenu,
    rebalance:()=>rebalanceOverflowPages(),
    tidy:()=>{const packed=compactPages();rebalanceOverflowPages();return packed},
    openManager:()=>{window.ShytphoneOpenApp?.('widgetGallery')},LAYOUT_KEY};
  window.ShytphoneLauncherEdit?.init(launcherEditCore);
  // Widget Gallery widgets must exist before the saved layout is restored so each lands on its saved page.
  try{window.WidgetGallery?.home?.mountAll(grids[0])}catch(e){console.error('Widget Gallery mount failed',e)}
  restoreLayout();
  /* Home-screen widgets are owned by Widget Gallery (web/js/widget-gallery/home.js). This is the
     small surface it needs from the launcher: page info, placement, persistence. */
  window.ShytphoneHomeWidgets={
    pageCount:()=>grids.length,
    pageOf:el=>grids.findIndex(g=>g.contains(el)),
    place(el,i){const idx=Math.max(0,Math.min(grids.length-1,Number(i)||0));grids[idx].appendChild(el);saveLayout();rebalanceOverflowPages();saveLayout();return grids.findIndex(g=>g.contains(el))},
    goto(i){setPage(i)},
    addPage(){return !!window.ShytphoneLauncherEdit?.addPage()},
    save(){saveLayout()},
    present(id){return !!document.querySelector('[data-launcher-id="'+id+'"]')?.isConnected},
    rebalance(){return rebalanceOverflowPages()},
    tidy(){const packed=compactPages();rebalanceOverflowPages();return packed}
  };
  // Folders, page dots and tap behaviour from edit mode come last, once every
  // widget above has been re-created and moved back into its saved page.
  window.ShytphoneLauncherEdit?.ready();
  // Split overfull home pages into fixed, non-scrolling pages after every
  // restored app/widget has returned to its saved position.
  /* Measure once the layout has actually settled (styles applied, fonts ready)
     instead of on the first frame, and never while the keyboard has the viewport
     shortened. A page that already fits is left exactly as the user left it. */
  function settleRebalance(){
    const run=()=>nextFrame(()=>{
      const autoSplit=layoutWasAutoSplit();
      if(autoSplit)compactPages();          // put the pages back in order first
      rebalanceOverflowPages();             // then split only what still needs it
    });
    if(document.fonts?.ready)document.fonts.ready.then(run).catch(run); else run();
    // Insets and system bars can settle later than the first paint.
    setTimeout(()=>{if(!document.querySelector('.app-grid'))return;run()},900);
  }
  settleRebalance();
  let rebalanceTimer=0;
  window.addEventListener('resize',()=>{
    const w=window.innerWidth,h=window.innerHeight;
    lastViewportChangeAt=Date.now();
    if(Math.abs(w-maxViewportW)>40){maxViewportW=w;maxViewportH=h}   // rotation
    else if(h>maxViewportH)maxViewportH=h;
    clearTimeout(rebalanceTimer);
    // Wait for the tallest, quietest viewport before measuring anything again.
    rebalanceTimer=setTimeout(()=>{rebalanceOverflowPages()},500);
  },{passive:true});
})();

/* Logo tiles are markup-empty until the one logo file fills them. */
try { window.SheeshLogos?.fill?.(); } catch (_) {}
