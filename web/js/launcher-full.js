(() => {

  const telegramUserId=Number(window.Telegram?.WebApp?.initDataUnsafe?.user?.id)||0;
  const accountScope=telegramUserId>0?'shytphone:user:'+telegramUserId+':':'shytphone:guest:';
  if(telegramUserId>0&&!localStorage.getItem('shytphone-account-storage-migrated-v1')){
    const legacyKeys=Array.from({length:localStorage.length},(_,i)=>localStorage.key(i)).filter(k=>k&&!k.startsWith('shytphone:user:')&&!k.startsWith('shytphone:guest:')&&k!=='shytphone-account-storage-migrated-v1');
    legacyKeys.forEach(k=>{const value=localStorage.getItem(k);if(value!==null)localStorage.setItem(accountScope+k,value);localStorage.removeItem(k)});
    localStorage.setItem('shytphone-account-storage-migrated-v1','1');
  }
  const notifyPrefChanged=key=>{if(window.ShytphonePreferences?.changed)window.ShytphonePreferences.changed(key);else(window.__shytphonePrefQueue=window.__shytphonePrefQueue||[]).push(key)};
  const scopedStorage={
    getItem:key=>localStorage.getItem(accountScope+key),
    setItem:(key,value)=>{localStorage.setItem(accountScope+key,String(value));notifyPrefChanged(key)},
    removeItem:key=>{localStorage.removeItem(accountScope+key);notifyPrefChanged(key)}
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
  grids.forEach((g,gi)=>[...g.children].forEach((el,i)=>{if(!el.dataset.launcherId)el.dataset.launcherId=el.id||(el.dataset.open?'app:'+el.dataset.open:((el.dataset.widget||'item')+'-'+gi+'-'+i))}));
  const removedHomeItems=new Set(read(REMOVED_KEY,[]));
  grids.forEach(g=>[...g.children].forEach(el=>{if(el.classList.contains('app-icon')&&removedHomeItems.has(itemId(el))){el.hidden=true;el.style.display='none';el.setAttribute('aria-hidden','true')}}));
  const saveLayout=()=>write(LAYOUT_KEY,grids.map(g=>[...g.children].map(itemId)));
  function restoreLayout(){const saved=read(LAYOUT_KEY,null);if(!Array.isArray(saved))return;const items=[...document.querySelectorAll('.app-grid > *')];saved.forEach((ids,i)=>{if(!grids[i]||!Array.isArray(ids))return;ids.forEach(id=>{let el=items.find(x=>itemId(x)===id);if(!el&&typeof id==='string'&&id.includes('-')){const legacyApp=items.find(x=>x.dataset.open&&id.startsWith(x.dataset.open+'-'));if(legacyApp)el=legacyApp}if(el)grids[i].appendChild(el)})});const current=JSON.stringify(grids.map(g=>[...g.children].map(itemId)));if(current!==JSON.stringify(saved))saveLayout()}
  function hexRgba(hex,a){const h=String(hex||'#e889b0').replace('#','');const n=parseInt(h.length===3?h.split('').map(c=>c+c).join(''):h,16);return 'rgba('+(n>>16&255)+','+(n>>8&255)+','+(n&255)+','+a+')'}
  function styleTodo(){if(!todo)return;const sizes={small:112,medium:172,large:238};let h=sizes[todoStyle.size]||sizes.medium;const layout=todoStyle.layout||'standard';if(layout==='sticky-portrait')h=Math.max(h,230);if(layout==='sticky-landscape')h=Math.min(h,145);todo.dataset.widgetSize=todoStyle.size||'medium';todo.dataset.layout=layout;todo.style.background=hexRgba(todoStyle.bg,todoStyle.alpha);todo.style.opacity='1';todo.style.height=h+'px';todo.style.minHeight=h+'px';todo.style.maxHeight=h+'px';todo.style.borderRadius=(layout==='sticky-portrait'||layout==='sticky-landscape')?'5px':todoStyle.radius+'px';todo.style.gridColumn=layout==='sticky-landscape'?'span 4':'span 4';todo.style.position='relative';todo.style.left='';todo.style.top='';
    todo.classList.toggle('wp-glass',layout==='glass');
    todo.classList.toggle('wp-modern-dark',layout==='modern-dark');
    todo.classList.toggle('wp-soft-gradient',layout==='soft-gradient');
  }
  styleTodo();
  window.styleTodo = styleTodo;
  window.updateCountdown = function updateCountdown(w){w=w||document.getElementById('homeCountdownWidget');if(!w)return;const style=countdown.style||'classic';w.dataset.style=style;const target=new Date(countdown.date).getTime();const days=Math.max(0,Math.ceil((target-Date.now())/86400000));const title=w.querySelector('.hcd-title');const daysEl=w.querySelector('.hcd-days');if(title)title.textContent=countdown.title||'Countdown';if(daysEl)daysEl.textContent=String(days);w.classList.toggle('countdown-round',style==='ring');};
  window.ensureCountdown = function ensureCountdown(){let w=document.getElementById('homeCountdownWidget');if(w){window.updateCountdown(w);return w;}w=document.createElement('div');w.id='homeCountdownWidget';w.className='home-countdown-widget';w.dataset.launcherId='widget-countdown';w.innerHTML='<div class="hcd-ring"><div class="hcd-title"></div><div class="hcd-days"></div><div class="hcd-label">days left</div></div>';window.updateCountdown(w);return w;};
  window.ShytphoneWidgets={open:function(){if(manager)manager.classList.remove('hidden');}};
  try{restoreLayout();}catch(_){}
})();
