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
  /* A page overflows only when the grid is genuinely taller than the page's
     content box. Measuring the page's own scrollHeight counted its padding, so
     every page looked "overfull" and startup moved apps off page 0 each boot. */
  const MOVABLE_SELECTOR='.app-icon,.launcher-folder,.home-todo-widget,.home-countdown-widget,.home-clock-widget';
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
  function styleTodo(){if(!todo)return;const sizes={small:112,medium:172,large:238};let h=sizes[todoStyle.size]||sizes.medium;const layout=todoStyle.layout||'standard';if(layout==='sticky-portrait')h=Math.max(h,230);if(layout==='sticky-landscape')h=Math.min(h,145);todo.dataset.widgetSize=todoStyle.size||'medium';todo.dataset.layout=layout;todo.style.background=hexRgba(todoStyle.bg,todoStyle.alpha);todo.style.opacity='1';todo.style.height=h+'px';todo.style.minHeight=h+'px';todo.style.maxHeight=h+'px';todo.style.borderRadius=(layout==='sticky-portrait'||layout==='sticky-landscape')?'5px':todoStyle.radius+'px';todo.style.gridColumn=layout==='sticky-landscape'?'span 4':'span 4';todo.style.position='relative';todo.style.left='';todo.style.top='';
    /* Widget Pro designs (glass / modern-dark / soft-gradient) are pure CSS hooks. */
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
    const gear='';
    if(w.dataset.renderedType!==type||(type==='analog'&&!w.querySelector('.wall-clock-face'))){
      const settingsPanel=w.querySelector('.widget-inline-settings');
      let face='';
      if(type==='analog'){
        const ticks=Array.from({length:60},(_,i)=>{
          const major=i%5===0;
          return '<line class="dial-tick '+(major?'major':'')+'" x1="100" y1="'+(major?10:13)+'" x2="100" y2="'+(major?23:17)+'" transform="rotate('+(i*6)+' 100 100)"/>';
        }).join('');
        const labels=Array.from({length:12},(_,i)=>{const n=i===0?12:i;const a=(i*30-90)*Math.PI/180;const x=100+Math.cos(a)*70,y=100+Math.sin(a)*70;return '<text x="'+x.toFixed(1)+'" y="'+y.toFixed(1)+'">'+n+'</text>'}).join('');
        const extras=clockCfg.style==='ornate-wall'?'<circle class="wall-ornament" cx="100" cy="100" r="78"/><circle class="wall-ornament" cx="100" cy="100" r="72"/>':clockCfg.style==='station-wall'?'<circle class="wall-rail" cx="100" cy="100" r="79"/>':clockCfg.style==='modern-wall'?'<circle class="wall-inner-ring" cx="100" cy="100" r="76"/>':clockCfg.style==='minimal-wall'?'<circle class="wall-minimal-ring" cx="100" cy="100" r="82"/>':'';
        face='<div class="hcw-analog-face wall-clock-face" aria-label="Analog wall clock"><svg class="hcw-dial-svg" viewBox="0 0 200 200" aria-hidden="true"><circle class="dial-bezel" cx="100" cy="100" r="97"/><circle class="dial-track" cx="100" cy="100" r="88"/>'+extras+ticks+labels+'</svg><span class="hcw-watch-brand">SHYTPHONE</span><span class="hcw-watch-date"></span><span class="hcw-hand h-hour"></span><span class="hcw-hand h-minute"></span><span class="hcw-hand h-second"></span><span class="hcw-pin"></span></div>';
      }
      else if(type==='flip')face='<div class="hcw-flip"><span class="flip-hour">--</span><i>:</i><span class="flip-minute">--</span></div>';
      else if(type==='text')face='<div class="hcw-text-time">It is <strong class="hcw-time">--:--</strong></div>';
      else face='<div class="hcw-time">--:--</div>';
      w.innerHTML=gear+face+'<div class="hcw-date"></div>';
      if(settingsPanel)w.appendChild(settingsPanel);
      w.dataset.renderedType=type;
    }
    w.dataset.font=clockCfg.font||'sans';
    const dateEl=w.querySelector('.hcw-date');
    if(dateEl)dateEl.style.display=clockCfg.showDate===false?'none':'';
    const watchDate=w.querySelector('.hcw-watch-date');
    if(watchDate)watchDate.style.display=clockCfg.showDate===false?'none':'';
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
    }else if(type==='flip'){
      const h=w.querySelector('.flip-hour'),m=w.querySelector('.flip-minute');
      if(h)h.textContent=String(d.getHours()).padStart(2,'0');
      if(m)m.textContent=String(d.getMinutes()).padStart(2,'0');
    }else if(type==='text'){
      const hour=d.getHours(),period=hour<12?'morning':hour<17?'afternoon':hour<21?'evening':'night';
      const t=w.querySelector('.hcw-text-time');
      if(t)t.innerHTML='It is <strong class="hcw-time">'+time+'</strong> in the '+period;
    }
    const dateEl=w.querySelector('.hcw-date');
    if(dateEl)dateEl.textContent=date;
    const watchDate=w.querySelector('.hcw-watch-date');
    if(watchDate)watchDate.textContent=String(d.getDate()).padStart(2,'0');
  }
  function openManager(type=null,el=null){
    if(!manager)return;
    renderManager(type,el);
    manager.classList.remove('hidden');
  }
  function renderManager(type=null,el=null){
    if(!managerContent)return;
    editorWidgetType=type;
    editorWidgetElement=el;
    if(!type){
      managerContent.innerHTML='<div class="widget-catalogue">'+
        '<button class="widget-catalogue-card" data-open-widget="todo"><span class="catalogue-mark todo-mark"><i></i><i></i><i></i></span><span><strong>To-Do</strong><small>Tasks, priorities and daily lists</small></span><b>›</b></button>'+
        '<button class="widget-catalogue-card" data-open-widget="countdown"><span class="catalogue-mark countdown-mark"><b>12</b><small>DAYS</small></span><span><strong>Countdown</strong><small>Dates, milestones and reminders</small></span><b>›</b></button>'+
        '<button class="widget-catalogue-card" data-open-widget="clock"><span class="catalogue-mark clock-mark"><i></i><i></i><i></i></span><span><strong>Clock</strong><small>Analog, digital, text and flip faces</small></span><b>›</b></button>'+
        '</div><p class="widgets-note">Choose a widget to preview and configure it.</p>';
      managerContent.querySelectorAll('[data-open-widget]').forEach(card=>card.addEventListener('click',()=>{
        const t=card.dataset.openWidget;
        openWidgetEditor(t,t==='todo'?todo:t==='clock'?ensureClock():ensureCountdown());
      }));
      return;
    }
    const labels={todo:'To-Do widget',countdown:'Countdown widget',clock:'Clock widget'};
    managerContent.innerHTML='<div class="widget-editor-head"><button type="button" class="widget-editor-back" data-editor-back>← Widgets</button><div><p class="eyebrow">WIDGET STUDIO</p><h2>'+labels[type]+'</h2></div></div><div class="widget-editor-preview-wrap"><div class="widget-editor-preview-label">LIVE PREVIEW</div><div class="widget-editor-preview" id="widgetEditorPreview"></div>'+(type==='clock'?'<div class="clock-live-face-carousel" data-clock-live-carousel><button type="button" data-clock-type="analog"><span class="mini-analog-face"><i></i></span><b>Analog</b></button><button type="button" data-clock-type="digital"><span class="mini-digital-face">08:45</span><b>Digital</b></button><button type="button" data-clock-type="text"><span class="mini-text-face">It is 8:45</span><b>Text</b></button><button type="button" data-clock-type="flip"><span class="mini-flip-face"><i>08</i><i>45</i></span><b>Flip</b></button></div>':type==='countdown'?'<div class="countdown-live-carousel" data-countdown-live-carousel><button type="button" data-count-style="classic"><span class="count-style-classic">12<small>DAYS LEFT</small></span><b>Classic</b></button><button type="button" data-count-style="ring"><span class="count-style-ring">12</span><b>Ring</b></button><button type="button" data-count-style="ticket"><span class="count-style-ticket">12 days</span><b>Ticket</b></button><button type="button" data-count-style="glass"><span class="count-style-glass">12</span><b>Glass</b></button><button type="button" data-count-style="minimal"><span class="count-style-minimal">12</span><b>Minimal</b></button></div>':'')+'</div><div class="widget-editor-options-head"><h3>Personalize</h3><span>Changes apply instantly</span></div><div class="widget-editor-options" id="widgetEditorOptions"></div><button type="button" class="widget-add-home" data-add-current="'+type+'">Add to home screen</button>';
    managerContent.querySelector('[data-editor-back]')?.addEventListener('click',()=>{editorWidgetType=null;editorWidgetElement=null;renderManager();});
    managerContent.querySelector('[data-add-current]')?.addEventListener('click',()=>{const w=editorWidgetElement|| (type==='clock'?ensureClock():type==='countdown'?ensureCountdown():todo);if(w&&!w.isConnected)grids[0].appendChild(w);saveLayout();manager.classList.add('hidden');});
    managerContent.querySelectorAll('[data-clock-type]').forEach(btn=>btn.addEventListener('click',()=>{clockCfg.type=btn.dataset.clockType;write(CLOCK_KEY,clockCfg);applyClockStyle(editorWidgetElement);applyPresetSize(editorWidgetElement,clockCfg.size||'medium');updateClock(editorWidgetElement);managerContent.querySelectorAll('[data-clock-type]').forEach(x=>x.classList.toggle('selected',x===btn));refreshWidgetEditorPreview();}));
    managerContent.querySelectorAll('[data-count-style]').forEach(btn=>btn.addEventListener('click',()=>{countdown.style=btn.dataset.countStyle;write(COUNTDOWN_KEY,countdown);updateCountdown(editorWidgetElement);applyPresetSize(editorWidgetElement,countdown.size||'medium');managerContent.querySelectorAll('[data-count-style]').forEach(x=>x.classList.toggle('selected',x===btn));refreshWidgetEditorPreview();}));
    managerContent.querySelectorAll('[data-count-style]').forEach(x=>x.classList.toggle('selected',x.dataset.countStyle===(countdown.style||'classic')));
    let countdownScrollTimer=null;
    managerContent.querySelector('[data-countdown-live-carousel]')?.addEventListener('scroll',()=>{
      clearTimeout(countdownScrollTimer);
      countdownScrollTimer=setTimeout(()=>{
        const rail=managerContent.querySelector('[data-countdown-live-carousel]');if(!rail)return;
        const center=rail.getBoundingClientRect().left+rail.clientWidth/2;
        const cards=[...rail.querySelectorAll('[data-count-style]')];
        const nearest=cards.sort((a,b)=>Math.abs(a.getBoundingClientRect().left+a.offsetWidth/2-center)-Math.abs(b.getBoundingClientRect().left+b.offsetWidth/2-center))[0];
        if(nearest&&countdown.style!==nearest.dataset.countStyle)nearest.click();
      },120);
    },{passive:true});
    let liveFaceScrollTimer=null;
    managerContent.querySelector('[data-clock-live-carousel]')?.addEventListener('scroll',()=>{
      clearTimeout(liveFaceScrollTimer);
      liveFaceScrollTimer=setTimeout(()=>{
        const rail=managerContent.querySelector('[data-clock-live-carousel]');if(!rail)return;
        const center=rail.getBoundingClientRect().left+rail.clientWidth/2;
        const cards=[...rail.querySelectorAll('[data-clock-type]')];
        const nearest=cards.sort((a,b)=>Math.abs(a.getBoundingClientRect().left+a.offsetWidth/2-center)-Math.abs(b.getBoundingClientRect().left+b.offsetWidth/2-center))[0];
        if(nearest&&clockCfg.type!==nearest.dataset.clockType)nearest.click();
      },120);
    },{passive:true});
    const preview=managerContent.querySelector('#widgetEditorPreview');
    if(el&&preview){const clone=el.cloneNode(true);clone.removeAttribute('id');clone.classList.add('widget-editor-preview-item');clone.querySelectorAll('[id]').forEach(n=>n.removeAttribute('id'));clone.querySelector('.widget-inline-settings')?.remove();clone.querySelectorAll('button').forEach(b=>b.disabled=true);preview.appendChild(clone);}
    if(el){
      el.querySelector('.widget-inline-settings')?.remove();
      toggleInlineSettings(type,el);
      const panel=el.querySelector('.widget-inline-settings');
      if(panel)managerContent.querySelector('#widgetEditorOptions').appendChild(panel);
    }
    managerContent.querySelectorAll('[data-clock-type]').forEach(x=>x.classList.toggle('selected',x.dataset.clockType===(clockCfg.type||'digital')));
    refreshWidgetEditorPreview();
  }
  function openWidgetEditor(type,el){
    if(!el)return;
    openManager(type,el);
  }
  function refreshWidgetEditorPreview(){
    if(!editorWidgetType||!editorWidgetElement)return;
    const host=managerContent?.querySelector('#widgetEditorPreview');if(!host)return;
    const old=host.firstElementChild;
    if(!old)return;
    const clone=editorWidgetElement.cloneNode(true);
    clone.removeAttribute('id');clone.classList.add('widget-editor-preview-item');
    clone.querySelectorAll('[id]').forEach(n=>n.removeAttribute('id'));
    clone.querySelector('.widget-inline-settings')?.remove();
    clone.querySelectorAll('button').forEach(b=>b.disabled=true);
    if(editorWidgetType==='clock'){applyClockStyle(clone);updateClock(clone)}
    if(editorWidgetType==='countdown')updateCountdown(clone);
    host.replaceChildren(clone);
  }
  window.ShytphoneWidgets={open:()=>openManager()};
  function ensureTodo(){
    let w=document.getElementById('homeTodoWidget');
    if(w)return w;
    w=document.createElement('div');
    w.id='homeTodoWidget';
    w.className='home-todo-widget';
    w.dataset.launcherId='widget-todo';
    w.dataset.size='m';
    w.innerHTML='<div class="htw-header"><span class="htw-title">Today</span><div class="htw-actions"><button type="button" class="htw-add" id="htwAdd" aria-label="Add task">+</button><button type="button" class="htw-refresh" id="htwRefresh" aria-label="Refresh">↻</button></div></div><div class="htw-list" id="htwList"></div><div class="htw-empty" id="htwEmpty">No tasks for today</div><div class="htw-resize" id="htwResize" title="Resize"></div>';
    return w;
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
    el.style.height=height+'px';el.style.minHeight=height+'px';el.style.maxHeight=height+'px';
    el.style.minWidth='0';el.style.width=(isRoundClock||isRoundCountdown)?height+'px':'100%';
    el.style.maxWidth=(isRoundClock||isRoundCountdown)?height+'px':'100%';
    el.style.aspectRatio=(isRoundClock||isRoundCountdown)?'1 / 1':'';
    el.style.borderRadius=(isRoundClock||isRoundCountdown)?'50%':'';
    el.style.padding=(isRoundClock||isRoundCountdown)?'0':'';
    el.style.justifySelf=(isRoundClock||isRoundCountdown)?'center':'stretch';
    el.style.alignItems=(isRoundClock||isRoundCountdown)?'center':'';
    el.style.textAlign=(isRoundClock||isRoundCountdown)?'center':'';
  }
  function toggleInlineSettings(type,el){
    const old=el.querySelector('.widget-inline-settings');if(old){old.remove();return}
    const panel=document.createElement('div');panel.className='widget-inline-settings';
    if(type==='todo'){
      panel.innerHTML='<div class="inline-settings-title">To-Do appearance</div><label>Layout <select data-prop="layout"><option value="standard">Classic card</option><option value="sticky-portrait">Sticky note · Portrait</option><option value="sticky-landscape">Sticky note · Landscape</option><option value="checklist">Checklist paper</option><option value="compact">Compact list</option></select></label><label>Size <select data-prop="size"><option value="small">Small</option><option value="medium">Medium</option><option value="large">Large</option></select></label><label>Background <input type="color" data-prop="bg" value="'+todoStyle.bg+'"></label><label>Transparency <output>'+Math.round(todoStyle.alpha*100)+'%</output><input type="range" min="20" max="100" value="'+Math.round(todoStyle.alpha*100)+'" data-prop="alpha"></label><label>Corner radius <output>'+todoStyle.radius+' px</output><input type="range" min="8" max="36" value="'+todoStyle.radius+'" data-prop="radius"></label>';
      panel.querySelector('[data-prop="size"]').value=todoStyle.size||'medium';
      panel.querySelector('[data-prop="layout"]').value=todoStyle.layout||'standard';
      panel.addEventListener('input',e=>{const p=e.target.dataset.prop;if(!p)return;todoStyle[p]=p==='bg'||p==='size'||p==='layout'?e.target.value:(p==='alpha'?Number(e.target.value)/100:Number(e.target.value));const out=e.target.parentElement.querySelector('output');if(out)out.textContent=p==='alpha'?e.target.value+'%':e.target.value+' px';write(TODO_STYLE_KEY,todoStyle);styleTodo();refreshWidgetEditorPreview()});
    }else if(type==='countdown'){
      panel.innerHTML='<div class="inline-settings-title">Countdown settings</div><label>Design <select data-count="style"><option value="classic">Classic</option><option value="ring">Progress ring</option><option value="ticket">Ticket</option><option value="glass">Glass</option><option value="minimal">Minimal</option></select></label><label>Size <select data-count="size"><option value="small">Small</option><option value="medium">Medium</option><option value="large">Large</option></select></label><label>Title <input type="text" data-count="title" value="'+String(countdown.title||'').replace(/"/g,'&quot;')+'"></label><label>Date & time <input type="datetime-local" data-count="date" value="'+countdown.date+'"></label>';
      panel.querySelector('[data-count="size"]').value=countdown.size||'medium';panel.querySelector('[data-count="style"]').value=countdown.style||'classic';
      panel.addEventListener('input',e=>{const p=e.target.dataset.count;if(!p)return;if(p==='size'){countdown.size=e.target.value;applyPresetSize(el,countdown.size);write(COUNTDOWN_KEY,countdown)}else{countdown[p]=e.target.value;write(COUNTDOWN_KEY,countdown);updateCountdown(el)}refreshWidgetEditorPreview()});
    }else if(type==='clock'){
      panel.innerHTML='<div class="inline-settings-title">Clock widget</div>'+
        '<div class="clock-settings-preview" data-clock-preview><span class="preview-time">12:45</span><small>LIVE PREVIEW</small></div>'+
        '<label>Size <select data-clock="size"><option value="small">Small</option><option value="medium">Medium</option><option value="large">Large</option></select></label>'+
        '<div class="clock-face-picker-label">Choose a wall-clock face <span>Swipe to explore</span></div><div class="clock-face-carousel" data-face-carousel><button type="button" class="clock-face-card" data-face="classic-wall"><span class="face-thumb face-classic-wall"><i></i><b>12</b><em>6</em></span><strong>Classic</strong></button><button type="button" class="clock-face-card" data-face="modern-wall"><span class="face-thumb face-modern-wall"><i></i><b>12</b><em>6</em></span><strong>Modern</strong></button><button type="button" class="clock-face-card" data-face="ornate-wall"><span class="face-thumb face-ornate-wall"><i></i><b>12</b><em>6</em></span><strong>Ornate</strong></button><button type="button" class="clock-face-card" data-face="station-wall"><span class="face-thumb face-station-wall"><i></i><b>12</b><em>6</em></span><strong>Station</strong></button><button type="button" class="clock-face-card" data-face="minimal-wall"><span class="face-thumb face-minimal-wall"><i></i><b>12</b><em>6</em></span><strong>Minimal</strong></button></div>'+
        '<label>Font <select data-clock="font"><option value="sans">Sans</option><option value="mono">Mono</option><option value="serif">Serif</option></select></label>'+
        '<label>Colour <input type="color" data-clock="color" value="'+(clockCfg.color||'#eef0f6')+'"></label>'+
        '<label><input type="checkbox" data-clock="showDate" '+(clockCfg.showDate!==false?'checked':'')+'> Show date</label>';
      panel.querySelector('[data-clock="size"]').value=clockCfg.size||'medium';
      panel.querySelector('[data-clock="font"]').value=clockCfg.font||'sans';
      const preview=panel.querySelector('[data-clock-preview]');
      const updatePreview=()=>{
        panel.querySelectorAll('[data-face]').forEach(card=>card.classList.toggle('selected',card.dataset.face===(clockCfg.style||'classic-wall')));
        const faceCarousel=panel.querySelector('[data-face-carousel]');if(faceCarousel)faceCarousel.style.display=clockCfg.type==='analog'?'flex':'none';
        if(preview){
          preview.dataset.type=clockCfg.type||'digital';
          preview.dataset.style=clockCfg.style||'classic-wall';
          preview.dataset.font=clockCfg.font||'sans';
          preview.style.color=clockCfg.color||'#eef0f6';
          const now=new Date();
          preview.querySelector('.preview-time').textContent=clockCfg.type==='text'
            ? now.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})
            : now.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
          preview.querySelector('small').textContent=(clockCfg.type||'digital').toUpperCase()+' · LIVE PREVIEW';
        }
      };
      const apply=()=>{
        write(CLOCK_KEY,clockCfg);applyClockStyle(el);applyPresetSize(el,clockCfg.size||'medium');updateClock(el);updatePreview();refreshWidgetEditorPreview();
      };
      panel.querySelector('[data-face-carousel]')?.addEventListener('click',e=>{const card=e.target.closest('[data-face]');if(!card)return;clockCfg.style=card.dataset.face;apply()});
      let typeScrollTimer=null;
      panel.querySelector('[data-clock-live-carousel]')?.addEventListener('scroll',()=>{});

      let faceScrollTimer=null;
      panel.querySelector('[data-face-carousel]')?.addEventListener('scroll',()=>{
        clearTimeout(faceScrollTimer);
        faceScrollTimer=setTimeout(()=>{
          const rail=panel.querySelector('[data-face-carousel]');if(!rail)return;
          const center=rail.getBoundingClientRect().left+rail.clientWidth/2;
          const cards=[...rail.querySelectorAll('[data-face]')];
          const nearest=cards.sort((a,b)=>Math.abs(a.getBoundingClientRect().left+a.offsetWidth/2-center)-Math.abs(b.getBoundingClientRect().left+b.offsetWidth/2-center))[0];
          if(nearest&&clockCfg.style!==nearest.dataset.face){clockCfg.style=nearest.dataset.face;apply()}
        },100);
      },{passive:true});
      panel.addEventListener('input',e=>{
        const p=e.target.dataset.clock;if(!p)return;
        if(p==='showDate')clockCfg.showDate=e.target.checked;
        else if(p==='size'){clockCfg.size=e.target.value;applyPresetSize(el,clockCfg.size)}
        else clockCfg[p]=e.target.value;
        apply();
      });
      panel.addEventListener('change',e=>{
        const p=e.target.dataset.clock;if(!p)return;
        if(p==='showDate')clockCfg.showDate=e.target.checked;
        else if(p==='size')clockCfg.size=e.target.value;
        else clockCfg[p]=e.target.value;
        if(p==='size')applyPresetSize(el,clockCfg.size);
        apply();
      });
      updatePreview();
    }
    el.appendChild(panel);
  }
  let contextMenu=null;
  function closeItemMenu(){contextMenu?.remove();contextMenu=null}
  const addLauncherPage=()=>{try{return !!(window.ShytphoneLauncherEdit&&window.ShytphoneLauncherEdit.addPage())}catch(_){return false}};
  function showItemMenu(item){
    if(window.ShytphoneLauncherEdit?.menu(item))return;
    closeItemMenu();
    const isWidget=item.classList.contains('home-todo-widget')||item.classList.contains('home-countdown-widget')||item.classList.contains('home-clock-widget');
    const type=item.classList.contains('home-todo-widget')?'todo':item.classList.contains('home-countdown-widget')?'countdown':'clock';
    contextMenu=document.createElement('div');contextMenu.className='launcher-context-backdrop';
    const title=item.querySelector('b')?.textContent|| (type==='todo'?'To-Do widget':type==='countdown'?'Countdown widget':'Clock widget');
    contextMenu.innerHTML='<div class="launcher-context-menu" role="menu"><div class="launcher-context-title">'+title+'</div>'+(isWidget?'<button data-action="settings">Widget settings</button>':'<button data-action="info">App info</button>')+'<button data-action="remove">Remove from home</button>'+(isWidget?'':'<button data-action="uninstall" class="danger">Uninstall app</button>')+'<button data-action="cancel">Cancel</button></div>';
    document.body.appendChild(contextMenu);
    window.ShytphoneLauncherEdit?.decorateMenu(contextMenu.querySelector('.launcher-context-menu'),item);
    contextMenu.addEventListener('click',e=>{if(e.target===contextMenu){closeItemMenu();return}const action=e.target.closest('[data-action]')?.dataset.action;if(!action)return;closeItemMenu();
      if(action==='settings')openWidgetEditor(type,item);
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
    const item=e.target.closest('.app-grid>.app-icon,.app-grid>.home-todo-widget,.app-grid>.home-countdown-widget,.app-grid>.home-clock-widget');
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
    const item=e.target.closest('.app-grid>.app-icon,.app-grid>.home-todo-widget,.app-grid>.home-countdown-widget,.app-grid>.home-clock-widget');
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
  document.addEventListener('click',e=>{if(Date.now()<suppressClickUntil&&e.target.closest('.app-grid>.app-icon,.app-grid>.home-todo-widget,.app-grid>.home-countdown-widget,.app-grid>.home-clock-widget')){e.preventDefault();e.stopImmediatePropagation()}},true);
  /* Home-screen edit mode (launcher-edit.js) shares this core: pages, grids,
     layout storage and item ids. It must initialise before the saved layout is
     restored, so folders and extra pages exist when their ids are resolved. */
  const launcherEditCore={grids,pages,read,write,saveLayout,setPage,
    getPage:()=>activePage,itemId,closeItemMenu,
    rebalance:()=>rebalanceOverflowPages(),
    tidy:()=>{const packed=compactPages();rebalanceOverflowPages();return packed},
    openManager:(t,el)=>openManager(t,el),LAYOUT_KEY};
  window.ShytphoneLauncherEdit?.init(launcherEditCore);
  restoreLayout();
  if(read(LAYOUT_KEY,null)?.flat().includes('widget-countdown')){const w=ensureCountdown();const saved=read(LAYOUT_KEY,[]);saved.forEach((ids,i)=>{if(ids.includes('widget-countdown'))grids[i].appendChild(w)})}
  if(read(LAYOUT_KEY,null)?.flat().includes('widget-clock')){const w=ensureClock();const saved=read(LAYOUT_KEY,[]);saved.forEach((ids,i)=>{if(ids.includes('widget-clock'))grids[i].appendChild(w)})}
  setInterval(()=>{const w=document.getElementById('homeCountdownWidget');if(w)updateCountdown(w)},30000);
  setInterval(()=>updateClock(),1000); updateClock();
  /* Widget Pro and the widget manager need to put a widget back on the home grid,
     not only restyle one that happens to exist. */
  window.ShytphoneHomeWidgets={
    todo(){const w=ensureTodo();if(!w.isConnected)placeOnLastPage(w);styleTodo();rebalanceOverflowPages();window.ShytphoneHomeTodo?.render?.();return w},
    countdown(){const w=ensureCountdown();if(!w.isConnected)placeOnLastPage(w);rebalanceOverflowPages();return w},
    clock(){const w=ensureClock();if(!w.isConnected)placeOnLastPage(w);rebalanceOverflowPages();return w},
    present(id){return !!document.getElementById(id)?.isConnected},
    rebalance(){return rebalanceOverflowPages()},
    tidy(){const packed=compactPages();rebalanceOverflowPages();return packed},
    refresh(){styleTodo();const c=document.getElementById('homeCountdownWidget');if(c)updateCountdown(c);window.ShytphoneHomeTodo?.render?.()}
  };
  /* Widget Pro edits the same storage keys; re-apply them live so a picked
     design is visible on the home screen without restarting the app. */
  window.addEventListener('shytphone-widget-style-changed',event=>{
    try{
      if(event?.detail?.type==='todo'){todoStyle={...defaultTodoStyle,...read(TODO_STYLE_KEY,{})};styleTodo()}
      else if(event?.detail?.type==='countdown'){countdown=read(COUNTDOWN_KEY,countdown);const w=document.getElementById('homeCountdownWidget');if(w)updateCountdown(w)}
    }catch(_){}
  });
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
