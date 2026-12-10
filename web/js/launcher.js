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
  function ensureClock(){
    let w=document.getElementById('homeClockWidget');
    if(!w){
      w=document.createElement('div');
      w.id='homeClockWidget';w.className='home-clock-widget';w.dataset.launcherId='widget-clock';
    }
    applyClockStyle(w);
    applyPresetSize(w,clockCfg.size||'medium');
    updateClock(w);
    return w;
  }
  function applyClockStyle(w){
    if(!w)return;
    const type=clockCfg.type||'digital';
    w.dataset.type=type;
    w.dataset.style=clockCfg.style||'classic';
    w.dataset.font=clockCfg.font||'sans';
    w.style.color=clockCfg.color||'#eef0f6';
    const isAnalog=type==='analog';
    w.style.setProperty('--clock-accent',clockCfg.color||'#eef0f6');
    w.style.background=isAnalog?'transparent':'';
    w.style.border=isAnalog?'0':'';
    w.style.boxShadow=isAnalog?'none':'';
    w.style.padding=isAnalog?'0':'';
    w.style.borderRadius=isAnalog?'0':'';
    w.style.gap=isAnalog?'0':'';
    if(w.dataset.renderedType!==type||(type==='analog'&&!w.querySelector('.wall-clock-face'))){
      const settingsPanel=w.querySelector('.widget-inline-settings');
      let face='';
      if(type==='analog'){
        const ticks=Array.from({length:60},(_,i)=>{const major=i%5===0;return '<line class="dial-tick '+(major?'major':'')+'" x1="100" y1="'+(major?10:13)+'" x2="100" y2="'+(major?23:17)+'" transform="rotate('+(i*6)+' 100 100)"/>';}).join('');
        const labels=Array.from({length:12},(_,i)=>{const n=i===0?12:i;const a=(i*30-90)*Math.PI/180;const x=100+Math.cos(a)*70,y=100+Math.sin(a)*70;return '<text x="'+x.toFixed(1)+'" y="'+y.toFixed(1)+'">'+n+'</text>'}).join('');
        face='<div class="hcw-analog-face wall-clock-face" aria-label="Analog wall clock"><svg class="hcw-dial-svg" viewBox="0 0 200 200" aria-hidden="true"><circle class="dial-bezel" cx="100" cy="100" r="97"/><circle class="dial-track" cx="100" cy="100" r="88"/>'+ticks+labels+'</svg><span class="hcw-watch-brand">SHYTPHONE</span><span class="hcw-watch-date"></span><span class="hcw-hand h-hour"></span><span class="hcw-hand h-minute"></span><span class="hcw-hand h-second"></span><span class="hcw-pin"></span></div>';
      } else if(type==='flip') face='<div class="hcw-flip"><span class="flip-hour">--</span><i>:</i><span class="flip-minute">--</span></div>';
      else if(type==='text') face='<div class="hcw-text-time">It is <strong class="hcw-time">--:--</strong></div>';
      else face='<div class="hcw-time">--:--</div>';
      w.innerHTML=face+'<div class="hcw-date"></div>';
      if(settingsPanel)w.appendChild(settingsPanel);
      w.dataset.renderedType=type;
    }
    const dateEl=w.querySelector('.hcw-date');
    if(dateEl)dateEl.style.display=clockCfg.showDate===false?'none':'';
  }
  function updateClock(w){
    w=w||document.getElementById('homeClockWidget');
    if(!w)return;
    const d=new Date(),type=w.dataset.type||clockCfg.type||'digital';
    const time=d.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
    const date=d.toLocaleDateString([],{weekday:'short',month:'short',day:'numeric'});
    const t=w.querySelector('.hcw-time');
    if(t)t.textContent=time;
    if(type==='analog'){
      const h=w.querySelector('.h-hour'),m=w.querySelector('.h-minute'),sec=w.querySelector('.h-second');
      const hours=d.getHours()%12,mins=d.getMinutes(),secs=d.getSeconds();
      if(h)h.style.transform='rotate('+((hours+mins/60)*30)+'deg)';
      if(m)m.style.transform='rotate('+((mins+secs/60)*6)+'deg)';
      if(sec)sec.style.transform='rotate('+(secs*6)+'deg)';
    } else if(type==='flip'){
      const h=w.querySelector('.flip-hour'),m=w.querySelector('.flip-minute');
      if(h)h.textContent=String(d.getHours()).padStart(2,'0');
      if(m)m.textContent=String(d.getMinutes()).padStart(2,'0');
    }
    const dateEl=w.querySelector('.hcw-date');
    if(dateEl)dateEl.textContent=date;
  }
  function ensureCountdown(){
    let w=document.getElementById('homeCountdownWidget');
    if(w){updateCountdown(w);applyPresetSize(w,countdown.size||'medium');return w;}
    w=document.createElement('div');
    w.id='homeCountdownWidget';
    w.className='home-countdown-widget';
    w.dataset.launcherId='widget-countdown';
    w.innerHTML='<div class="hcd-ring"><div class="hcd-title"></div><div class="hcd-days"></div><div class="hcd-label">days left</div></div>';
    applyPresetSize(w,countdown.size||'medium');
    updateCountdown(w);
    return w;
  }
  function updateCountdown(w){
    w=w||document.getElementById('homeCountdownWidget'); if(!w) return;
    const style=countdown.style||'classic';
    let ring=w.querySelector('.hcd-ring');
    if(!ring){ring=document.createElement('div');ring.className='hcd-ring';['.hcd-title','.hcd-days','.hcd-label'].forEach(sel=>{const node=w.querySelector(sel);if(node)ring.appendChild(node)});w.appendChild(ring)}
    w.dataset.style=style;
    const target=new Date(countdown.date).getTime();
    const days=Math.max(0,Math.ceil((target-Date.now())/86400000));
    const title=w.querySelector('.hcd-title'); const daysEl=w.querySelector('.hcd-days');
    if(title) title.textContent=countdown.title||'Countdown';
    if(daysEl) daysEl.textContent=String(days);
    w.classList.toggle('countdown-round',style==='ring');
    if(style==='ring')applyPresetSize(w,countdown.size||'medium');
    else if(w.dataset.widgetSize)applyPresetSize(w,countdown.size||'medium');
  }
  function applyPresetSize(el,size){
    const presets={small:{cols:2,height:112},medium:{cols:4,height:150},large:{cols:4,height:205}};
    const p=presets[size]||presets.medium;
    el.dataset.widgetSize=size;
    const isRoundClock=el.classList.contains('home-clock-widget')&&(clockCfg.type||'digital')==='analog';
    const isRoundCountdown=el.classList.contains('home-countdown-widget')&&(countdown.style||'classic')==='ring';
    const roundSize={small:144,medium:194,large:236};
    const clockDiameter=roundSize[size]||roundSize.medium;
    const height=(isRoundClock||isRoundCountdown)?clockDiameter:p.height;
    el.style.gridColumn='span '+((isRoundClock||isRoundCountdown)?2:p.cols);
    el.style.height=height+'px';
    el.style.minHeight=height+'px';
    el.style.maxHeight=height+'px';
  }
  window.ShytphoneWidgets={open:()=>{if(manager){manager.classList.remove('hidden'); if(managerContent){managerContent.innerHTML='<div class="widget-catalogue"><button class="widget-catalogue-card" data-open-widget="todo"><strong>To-Do</strong></button><button class="widget-catalogue-card" data-open-widget="countdown"><strong>Countdown</strong></button><button class="widget-catalogue-card" data-open-widget="clock"><strong>Clock</strong></button></div>';managerContent.querySelectorAll('[data-open-widget]').forEach(b=>b.addEventListener('click',()=>{const t=b.dataset.openWidget;if(t==='todo'&&todo){todo.scrollIntoView({behavior:'smooth'});}else if(t==='countdown')ensureCountdown();else if(t==='clock')ensureClock();});}}}};
  window.styleTodo = styleTodo;
  window.updateCountdown = updateCountdown;
  window.ensureCountdown = ensureCountdown;
  window.ensureClock = ensureClock;
  // Drag/layout restore
  try{restoreLayout();}catch(_){}
  setInterval(()=>{try{updateCountdown();}catch(_){}},30000);
  setInterval(()=>{try{updateClock();}catch(_){}},1000);
  try{updateClock();}catch(_){}
})();
