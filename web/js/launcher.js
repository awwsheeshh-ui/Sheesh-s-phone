(() => {

  const telegramUserId=Number(window.Telegram?.WebApp?.initDataUnsafe?.user?.id)||0;
  const accountScope=telegramUserId>0?'shytphone:user:'+telegramUserId+':':'shytphone:guest:';
  if(telegramUserId>0&&!localStorage.getItem('shytphone-account-storage-migrated-v1')){
    const legacyKeys=Array.from({length:localStorage.length},(_,i)=>localStorage.key(i)).filter(k=>k&&!k.startsWith('shytphone:user:')&&!k.startsWith('shytphone:guest:')&&k!=='shytphone-account-storage-migrated-v1');
    legacyKeys.forEach(k=>{const value=localStorage.getItem(k);if(value!==null)localStorage.setItem(accountScope+k,value);localStorage.removeItem(k)});
    localStorage.setItem('shytphone-account-storage-migrated-v1','1');
  }
  const scopedStorage={
    getItem:key=>localStorage.getItem(accountScope+key),
    setItem:(key,value)=>{localStorage.setItem(accountScope+key,String(value));window.ShytphonePreferences?.changed(key)},
    removeItem:key=>{localStorage.removeItem(accountScope+key);window.ShytphonePreferences?.changed(key)}
  };
  const LAYOUT_KEY='shytphone-launcher-layout-v3';
  const TODO_STYLE_KEY='shytphone-widget-todo-v2';
  const COUNTDOWN_KEY='shytphone-countdown-v1';
  const CLOCK_KEY='shytphone-clock-widget-v1';
  const REMOVED_KEY='shytphone-removed-home-apps-v1';
  const pages=[...document.querySelectorAll('.pages > .page')];
  const grids=pages.map(p=>p.querySelector('.app-grid'));
  const todo=document.getElementById('homeTodoWidget');
  const manager=document.getElementById('widgetsView');
  const managerContent=document.getElementById('widgetsContent');
  let activePage=0, drag=null, pressTimer=null, suppressClickUntil=0, editorWidgetType=null, editorWidgetElement=null;
  const read=(k,d)=>{try{return JSON.parse(scopedStorage.getItem(k))??d}catch{return d}};
  const write=(k,v)=>scopedStorage.setItem(k,JSON.stringify(v));
  const defaultTodoStyle={bg:'#e889b0',alpha:1,size:'medium',radius:20,layout:'standard'};
  let todoStyle={...defaultTodoStyle,...read(TODO_STYLE_KEY,{})};
  let countdown=read(COUNTDOWN_KEY,{title:'My countdown',date:'2027-01-01T00:00'});
  let clockCfg=read(CLOCK_KEY,{type:'digital',style:'classic',font:'sans',color:'#eef0f6',showDate:true,size:'medium'});
  if(!['classic-wall','modern-wall','ornate-wall','station-wall','minimal-wall'].includes(clockCfg.style))clockCfg.style='classic-wall';
  const setPage=n=>{activePage=Math.max(0,Math.min(pages.length-1,n));document.getElementById('pages').style.transform='translateX(-'+activePage*100+'%)';window.__launcherPageIndex=activePage};
  const itemId=(el)=>el.dataset.launcherId||(el.dataset.launcherId=el.id||'widget-item');
  grids.forEach((g,gi)=>[...g.children].forEach((el,i)=>{if(!el.dataset.launcherId)el.dataset.launcherId=el.id||((el.dataset.open||'item')+'-'+gi+'-'+i)}));
  const removedHomeItems=new Set(read(REMOVED_KEY,[]));
  grids.forEach(g=>[...g.children].forEach(el=>{if(el.classList.contains('app-icon')&&removedHomeItems.has(itemId(el)))el.hidden=true}));
  const saveLayout=()=>write(LAYOUT_KEY,grids.map(g=>[...g.children].map(itemId)));
  function restoreLayout(){const saved=read(LAYOUT_KEY,null);if(!Array.isArray(saved))return;saved.forEach((ids,i)=>{if(!grids[i])return;ids.forEach(id=>{const el=[...document.querySelectorAll('.app-grid > *')].find(x=>itemId(x)===id);if(el)grids[i].appendChild(el)})})}
  const UNINSTALLED_KEY='shytphone-uninstalled-apps-v1';
  const DEFAULT_UNINSTALLED=['musicPulse','musicStudio','musicAtlas'];
  const uninstalledApps=new Set(read(UNINSTALLED_KEY,null)??DEFAULT_UNINSTALLED);
  DEFAULT_UNINSTALLED.forEach(id=>{
    const el=[...document.querySelectorAll('.app-grid>.app-icon[data-open]')].find(node=>(node.dataset.launcherId||node.dataset.open)===id);
    if(el&&uninstalledApps.has(id))el.hidden=true;
  });
  window.ShytphoneLauncher={
    apps:()=>[...document.querySelectorAll('.app-grid>.app-icon[data-open]')].map(el=>({id:itemId(el),route:el.dataset.open,title:el.querySelector('b')?.textContent||el.dataset.open,installed:!uninstalledApps.has(itemId(el)),onHome:!el.hidden&&!uninstalledApps.has(itemId(el))})).filter(a=>a.route&&a.route!=='appstore'),
    install(id){const el=[...document.querySelectorAll('.app-grid>.app-icon[data-open]')].find(node=>itemId(node)===id);if(!el)return false;uninstalledApps.delete(id);el.hidden=false;removedHomeItems.delete(id);write(UNINSTALLED_KEY,[...uninstalledApps]);write(REMOVED_KEY,[...removedHomeItems]);saveLayout();return true},
    remove(id){const el=[...document.querySelectorAll('.app-grid>.app-icon[data-open]')].find(node=>itemId(node)===id);if(!el||el.dataset.open==='appstore')return false;el.hidden=true;removedHomeItems.add(id);write(REMOVED_KEY,[...removedHomeItems]);saveLayout();return true},
    uninstall(id){const el=[...document.querySelectorAll('.app-grid>.app-icon[data-open]')].find(node=>itemId(node)===id);if(!el||el.dataset.open==='appstore')return false;el.hidden=true;uninstalledApps.add(id);removedHomeItems.add(id);write(UNINSTALLED_KEY,[...uninstalledApps]);write(REMOVED_KEY,[...removedHomeItems]);saveLayout();return true}
  };
  restoreLayout();
  console.info('[Shytphone] launcher ready');
})();
