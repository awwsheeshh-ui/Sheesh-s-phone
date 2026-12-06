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
  const UNINSTALLED_KEY='shytphone-uninstalled-apps-v1';
  const DEFAULT_UNINSTALLED=['musicPulse','musicStudio','musicAtlas'];
  const uninstalledApps=new Set(read(UNINSTALLED_KEY,null)??DEFAULT_UNINSTALLED);
  DEFAULT_UNINSTALLED.forEach(id=>{
    const el=[...document.querySelectorAll('.app-grid>.app-icon[data-open]')].find(node=>(node.dataset.launcherId||node.dataset.open)===id);
    if(el&&uninstalledApps.has(id))el.hidden=true;
  });
  const itemId=(el)=>el.dataset.launcherId||(el.dataset.launcherId=el.id||'widget-item');
  window.ShytphoneLauncher={
    apps:()=>[...document.querySelectorAll('.app-grid>.app-icon[data-open]')].map(el=>({id:itemId(el),route:el.dataset.open,title:el.querySelector('b')?.textContent||el.dataset.open,installed:!uninstalledApps.has(itemId(el)),onHome:!el.hidden&&!uninstalledApps.has(itemId(el))})).filter(a=>a.route&&a.route!=='appstore'),
    install(id){const el=[...document.querySelectorAll('.app-grid>.app-icon[data-open]')].find(node=>itemId(node)===id);if(!el)return false;uninstalledApps.delete(id);el.hidden=false;write(UNINSTALLED_KEY,[...uninstalledApps]);return true},
    remove(id){const el=[...document.querySelectorAll('.app-grid>.app-icon[data-open]')].find(node=>itemId(node)===id);if(!el||el.dataset.open==='appstore')return false;el.hidden=true;return true},
    uninstall(id){const el=[...document.querySelectorAll('.app-grid>.app-icon[data-open]')].find(node=>itemId(node)===id);if(!el||el.dataset.open==='appstore')return false;el.hidden=true;uninstalledApps.add(id);write(UNINSTALLED_KEY,[...uninstalledApps]);return true}
  };
  console.info('[Shytphone] launcher ready with store music apps');
})();
