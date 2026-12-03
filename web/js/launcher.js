(() => {
  const LAYOUT_KEY='shytphone-launcher-layout-v3';
  const TODO_STYLE_KEY='shytphone-widget-todo-v2';
  const COUNTDOWN_KEY='shytphone-countdown-v1';
  const CLOCK_KEY='shytphone-clock-widget-v1';
  const pages=[...document.querySelectorAll('.pages > .page')];
  const grids=pages.map(p=>p.querySelector('.app-grid'));
  const todo=document.getElementById('homeTodoWidget');
  const manager=document.getElementById('widgetsView');
  const managerContent=document.getElementById('widgetsContent');
  let activePage=0, drag=null, pressTimer=null, suppressClickUntil=0;
  const read=(k,d)=>{try{return JSON.parse(localStorage.getItem(k))??d}catch{return d}};
  const write=(k,v)=>localStorage.setItem(k,JSON.stringify(v));
  const defaultTodoStyle={bg:'#e889b0',alpha:1,height:170,span:4,radius:20};
  let todoStyle={...defaultTodoStyle,...read(TODO_STYLE_KEY,{})};
  let countdown=read(COUNTDOWN_KEY,{title:'My countdown',date:'2027-01-01T00:00'});
  let clockCfg=read(CLOCK_KEY,{style:'default',font:'sans',color:'#eef0f6',showDate:true});
  const setPage=n=>{activePage=Math.max(0,Math.min(pages.length-1,n));document.getElementById('pages').style.transform='translateX(-'+activePage*100+'%)';window.__launcherPageIndex=activePage};
  const itemId=(el)=>el.dataset.launcherId||(el.dataset.launcherId=el.id||'widget-item');
  grids.forEach((g,gi)=>[...g.children].forEach((el,i)=>{if(!el.dataset.launcherId)el.dataset.launcherId=el.id||((el.dataset.open||'item')+'-'+gi+'-'+i)}));
  const saveLayout=()=>write(LAYOUT_KEY,grids.map(g=>[...g.children].map(itemId)));
  function restoreLayout(){const saved=read(LAYOUT_KEY,null);if(!Array.isArray(saved))return;saved.forEach((ids,i)=>{if(!grids[i])return;ids.forEach(id=>{const el=[...document.querySelectorAll('.app-grid > *')].find(x=>itemId(x)===id);if(el)grids[i].appendChild(el)})})}
  function hexRgba(hex,a){const h=String(hex||'#e889b0').replace('#','');const n=parseInt(h.length===3?h.split('').map(c=>c+c).join(''):h,16);return 'rgba('+(n>>16&255)+','+(n>>8&255)+','+(n&255)+','+a+')'}
  function styleTodo(){if(!todo)return;todo.style.background=hexRgba(todoStyle.bg,todoStyle.alpha);todo.style.opacity='1';todo.style.height=todoStyle.height+'px';todo.style.minHeight='90px';todo.style.maxHeight='none';todo.style.borderRadius=todoStyle.radius+'px';todo.style.gridColumn='span '+todoStyle.span;todo.style.position='relative';todo.style.left='';todo.style.top='';}
  styleTodo();
  function ensureClock(){
    let w=document.getElementById('homeClockWidget');
    if(w) return w;
    w=document.createElement('div');
    w.id='homeClockWidget';
    w.className='home-clock-widget';
    w.dataset.launcherId='widget-clock';
    w.innerHTML='<button type="button" class="widget-settings-trigger" data-config-widget="clock" aria-label="Customize">⚙</button><div class="hcw-time" id="hcwTime">--:--</div><div class="hcw-date" id="hcwDate"></div>';
    applyClockStyle(w);
    updateClock(w);
    w.querySelector('[data-config-widget="clock"]')?.addEventListener('click',e=>{e.stopPropagation();toggleInlineSettings('clock',w)});
    return w;
  }
  function applyClockStyle(w){
    if(!w) return;
    w.dataset.style=clockCfg.style||'default';
    w.dataset.font=clockCfg.font||'sans';
    w.style.color=clockCfg.color||'#eef0f6';
    const dateEl=w.querySelector('.hcw-date');
    if(dateEl) dateEl.style.display=clockCfg.showDate===false?'none':'';
  }
  function updateClock(w){
    w=w||document.getElementById('homeClockWidget');
    if(!w) return;
    const d=new Date();
    const t=w.querySelector('.hcw-time');
    const dateEl=w.querySelector('.hcw-date');
    if(t) t.textContent=d.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
    if(dateEl) dateEl.textContent=d.toLocaleDateString([],{weekday:'short',month:'short',day:'numeric'});
  }
  function openManager(){
    if(!manager)return;
    renderManager();
    manager.classList.remove('hidden');
  }
  function renderManager(){
    if(!managerContent)return;
    managerContent.innerHTML='<div class="widget-store-grid"><article class="widget-store-card"><div class="widget-preview todo-preview"><span class="preview-tick">✓</span><span class="preview-lines"></span><span class="preview-lines short"></span></div><h3>To-Do</h3><p>Today\'s tasks at a glance.</p><button data-add-widget="todo">Add to home screen</button><button class="widget-manage" data-new-task="todo">＋ New task</button><button class="widget-manage" data-config-widget="todo">Customize</button></article><article class="widget-store-card"><div class="widget-preview countdown-preview"><strong>12</strong><small>DAYS LEFT</small></div><h3>Countdown</h3><p>Keep an important date visible.</p><button data-add-widget="countdown">Add to home screen</button><button class="widget-manage" data-config-widget="countdown">Set date & title</button></article><article class="widget-store-card"><div class="widget-preview" style="display:grid;place-items:center;min-height:70px;background:linear-gradient(155deg,#1e2433,#12151c);border-radius:12px;color:#eef0f6;font-weight:700;font-size:22px">12:45</div><h3>Clock</h3><p>Live clock. Change style, colour and font.</p><button data-add-widget="clock">Add to home screen</button><button class="widget-manage" data-config-widget="clock">Customize</button></article></div><p class="widgets-note">Add widgets, then use the gear icon to customize.</p>';
    managerContent.querySelector('[data-add-widget="todo"]')?.addEventListener('click',()=>{if(todo&&!todo.isConnected)grids[0].appendChild(todo);saveLayout();manager.classList.add('hidden')});
    managerContent.querySelector('[data-new-task="todo"]')?.addEventListener('click',()=>{manager.classList.add('hidden');document.getElementById('htwAdd')?.click()});
    managerContent.querySelector('[data-config-widget="todo"]')?.addEventListener('click',()=>{if(todo&&!todo.isConnected)grids[0].appendChild(todo);manager.classList.add('hidden');setTimeout(()=>toggleInlineSettings('todo',todo),0)});
    managerContent.querySelector('[data-add-widget="countdown"]')?.addEventListener('click',()=>{const w=ensureCountdown();if(!w.isConnected)grids[0].appendChild(w);saveLayout();manager.classList.add('hidden')});
    managerContent.querySelector('[data-config-widget="countdown"]')?.addEventListener('click',()=>{const w=ensureCountdown();if(!w.isConnected)grids[0].appendChild(w);manager.classList.add('hidden');setTimeout(()=>toggleInlineSettings('countdown',w),0)});
    managerContent.querySelector('[data-add-widget="clock"]')?.addEventListener('click',()=>{const w=ensureClock();if(!w.isConnected)grids[0].appendChild(w);saveLayout();manager.classList.add('hidden')});
    managerContent.querySelector('[data-config-widget="clock"]')?.addEventListener('click',()=>{const w=ensureClock();if(!w.isConnected)grids[0].appendChild(w);manager.classList.add('hidden');setTimeout(()=>toggleInlineSettings('clock',w),0)});
  }
  document.querySelectorAll('[data-open="widgets"]').forEach(b=>b.addEventListener('click',e=>{e.stopImmediatePropagation();openManager()}));
  document.getElementById('widgetsBack')?.addEventListener('click',()=>manager.classList.add('hidden'));
  function ensureCountdown(){
    let w=document.getElementById('homeCountdownWidget');
    if(w) return w;
    w=document.createElement('div');
    w.id='homeCountdownWidget';
    w.className='home-countdown-widget';
    w.dataset.launcherId='widget-countdown';
    w.innerHTML='<button type="button" class="widget-settings-trigger" data-config-widget="countdown" aria-label="Customize">⚙</button><div class="hcd-title"></div><div class="hcd-days"></div><div class="hcd-label">days left</div>';
    updateCountdown(w);
    w.querySelector('[data-config-widget="countdown"]')?.addEventListener('click',e=>{e.stopPropagation();toggleInlineSettings('countdown',w)});
    return w;
  }
  function updateCountdown(w){
    w=w||document.getElementById('homeCountdownWidget'); if(!w) return;
    const target=new Date(countdown.date).getTime();
    const days=Math.max(0,Math.ceil((target-Date.now())/86400000));
    const title=w.querySelector('.hcd-title'); const daysEl=w.querySelector('.hcd-days');
    if(title) title.textContent=countdown.title||'Countdown';
    if(daysEl) daysEl.textContent=String(days);
  }
  function toggleInlineSettings(type,el){
    const old=el.querySelector('.widget-inline-settings');if(old){old.remove();return}
    const panel=document.createElement('div');panel.className='widget-inline-settings';
    if(type==='todo'){
      panel.innerHTML='<div class="inline-settings-title">To-Do appearance</div><label>Background <input type="color" data-prop="bg" value="'+todoStyle.bg+'"></label><label>Transparency <output>'+Math.round(todoStyle.alpha*100)+'%</output><input type="range" min="20" max="100" value="'+Math.round(todoStyle.alpha*100)+'" data-prop="alpha"></label><label>Height <output>'+todoStyle.height+' px</output><input type="range" min="90" max="340" step="10" value="'+todoStyle.height+'" data-prop="height"></label><label>Width <output>'+todoStyle.span+'/4 columns</output><input type="range" min="1" max="4" value="'+todoStyle.span+'" data-prop="span"></label><label>Corner radius <output>'+todoStyle.radius+' px</output><input type="range" min="8" max="36" value="'+todoStyle.radius+'" data-prop="radius"></label>';
      panel.addEventListener('input',e=>{const p=e.target.dataset.prop;if(!p)return;todoStyle[p]=p==='bg'?e.target.value:(p==='alpha'?Number(e.target.value)/100:Number(e.target.value));const out=e.target.parentElement.querySelector('output');if(out)out.textContent=p==='alpha'?e.target.value+'%':p==='span'?e.target.value+'/4 columns':e.target.value+' px';write(TODO_STYLE_KEY,todoStyle);styleTodo()});
    }else if(type==='countdown'){
      panel.innerHTML='<div class="inline-settings-title">Countdown settings</div><label>Title <input type="text" data-count="title" value="'+String(countdown.title||'').replace(/"/g,'"')+'"></label><label>Date & time <input type="datetime-local" data-count="date" value="'+countdown.date+'"></label>';
      panel.addEventListener('input',e=>{const p=e.target.dataset.count;if(!p)return;countdown[p]=e.target.value;write(COUNTDOWN_KEY,countdown);updateCountdown(el)});
    }else if(type==='clock'){
      panel.innerHTML='<div class="inline-settings-title">Clock style</div>'+
        '<label>Style <select data-clock="style"><option value="default">Default</option><option value="neon">Neon</option><option value="minimal">Minimal</option><option value="bold">Bold</option></select></label>'+
        '<label>Font <select data-clock="font"><option value="sans">Sans</option><option value="mono">Mono</option><option value="serif">Serif</option></select></label>'+
        '<label>Colour <input type="color" data-clock="color" value="'+(clockCfg.color||'#eef0f6')+'"></label>'+
        '<label><input type="checkbox" data-clock="showDate" '+(clockCfg.showDate!==false?'checked':'')+'> Show date</label>';
      panel.querySelector('[data-clock="style"]').value=clockCfg.style||'default';
      panel.querySelector('[data-clock="font"]').value=clockCfg.font||'sans';
      const apply=()=>{write(CLOCK_KEY,clockCfg);applyClockStyle(el);updateClock(el)};
      panel.addEventListener('input',e=>{const p=e.target.dataset.clock;if(!p)return;if(p==='showDate')clockCfg.showDate=e.target.checked;else clockCfg[p]=e.target.value;apply()});
      panel.addEventListener('change',e=>{const p=e.target.dataset.clock;if(!p)return;if(p==='showDate')clockCfg.showDate=e.target.checked;else clockCfg[p]=e.target.value;apply()});
    }
    el.appendChild(panel);
  }
  let drag=null;
  function beginDrag(item,e){
    const r=item.getBoundingClientRect();
    const ghost=item.cloneNode(true);ghost.classList.add('launcher-ghost');ghost.style.width=r.width+'px';ghost.style.height=r.height+'px';ghost.style.left=r.left+'px';ghost.style.top=r.top+'px';document.body.appendChild(ghost);
    const placeholder=document.createElement('div');placeholder.className='launcher-placeholder';placeholder.style.height=r.height+'px';placeholder.style.gridColumn=getComputedStyle(item).gridColumn;item.parentElement.insertBefore(placeholder,item);item.classList.add('launcher-source-hidden');
    drag={item,ghost,placeholder,ox:e.clientX-r.left,oy:e.clientY-r.top};window.__shytphoneDragging=true;
  }
  function moveGhost(e){if(!drag)return;drag.ghost.style.left=(e.clientX-drag.ox)+'px';drag.ghost.style.top=(e.clientY-drag.oy)+'px';}
  function movePlaceholder(e){
    if(!drag)return;const grid=grids[activePage];if(!grid.contains(drag.placeholder))grid.appendChild(drag.placeholder);
    const others=[...grid.children].filter(x=>x!==drag.placeholder&&x!==drag.item&&!x.classList.contains('launcher-ghost'));
    let inserted=false;
    for(const el of others){const r=el.getBoundingClientRect();const vertical=e.clientY<r.top+r.height/2;const horizontal=e.clientX<r.left+r.width/2;if(e.clientY<r.bottom&&((vertical&&e.clientY>=r.top)||(e.clientX<r.right&&horizontal))){grid.insertBefore(drag.placeholder,el);inserted=true;break}}
    if(!inserted)grid.appendChild(drag.placeholder);
  }
  function finishDrag(){if(!drag)return;const d=drag;d.placeholder.parentElement.insertBefore(d.item,d.placeholder);d.placeholder.remove();d.ghost.remove();d.item.classList.remove('launcher-source-hidden');saveLayout();suppressClickUntil=Date.now()+650;drag=null;window.__shytphoneDragging=false;window.__launcherSuppressSwipeUntil=Date.now()+500}
  document.addEventListener('pointerdown',e=>{
    if(e.button!==0)return;const item=e.target.closest('.app-grid>.app-icon,.app-grid>.home-todo-widget,.app-grid>.home-countdown-widget,.app-grid>.home-clock-widget');if(!item||e.target.closest('.widget-settings-trigger,.htw-actions button,input,textarea'))return;
    const state={item,x:e.clientX,y:e.clientY,event:e};drag={pending:state};
    pressTimer=setTimeout(()=>{if(drag?.pending===state){beginDrag(item,state.event)}},180);
  });
  document.addEventListener('pointermove',e=>{
    if(drag?.pending){if(Math.hypot(e.clientX-drag.pending.x,e.clientY-drag.pending.y)>10){clearTimeout(pressTimer);drag=null}return}
    if(!drag)return;moveGhost(e);movePlaceholder(e);e.preventDefault();
  },{passive:false});
  document.addEventListener('pointerup',()=>{clearTimeout(pressTimer);if(drag?.pending){drag=null;return}finishDrag()});
  document.addEventListener('pointercancel',()=>{clearTimeout(pressTimer);if(drag?.pending){drag=null;return}finishDrag()});
  document.addEventListener('click',e=>{if(Date.now()<suppressClickUntil&&e.target.closest('.app-grid>.app-icon,.app-grid>.home-todo-widget,.app-grid>.home-countdown-widget,.app-grid>.home-clock-widget')){e.preventDefault();e.stopImmediatePropagation()}},true);
  restoreLayout();
  if(read(LAYOUT_KEY,null)?.flat().includes('widget-countdown')){const w=ensureCountdown();const saved=read(LAYOUT_KEY,[]);saved.forEach((ids,i)=>{if(ids.includes('widget-countdown'))grids[i].appendChild(w)})}
  if(read(LAYOUT_KEY,null)?.flat().includes('widget-clock')){const w=ensureClock();const saved=read(LAYOUT_KEY,[]);saved.forEach((ids,i)=>{if(ids.includes('widget-clock'))grids[i].appendChild(w)})}
  setInterval(()=>{const w=document.getElementById('homeCountdownWidget');if(w)updateCountdown(w)},30000);
  setInterval(()=>updateClock(),15000); updateClock();
})();
