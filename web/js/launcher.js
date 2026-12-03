(() => {
  window.__shytphoneLauncherV2 = true;
  const LAYOUT_KEY='shytphone-launcher-layout-v3';
  const TODO_STYLE_KEY='shytphone-widget-todo-v2';
  const COUNTDOWN_KEY='shytphone-countdown-v1';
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
  const setPage=n=>{activePage=Math.max(0,Math.min(pages.length-1,n));document.getElementById('pages').style.transform='translateX(-'+activePage*100+'%)';window.__launcherPageIndex=activePage};
  const itemId=(el)=>el.dataset.launcherId||(el.dataset.launcherId=el.id||'widget-item');
  grids.forEach((g,gi)=>[...g.children].forEach((el,i)=>{if(!el.dataset.launcherId)el.dataset.launcherId=el.id||((el.dataset.open||'item')+'-'+gi+'-'+i)}));
  const saveLayout=()=>write(LAYOUT_KEY,grids.map(g=>[...g.children].map(itemId)));
  function restoreLayout(){const saved=read(LAYOUT_KEY,null);if(!Array.isArray(saved))return;saved.forEach((ids,i)=>{if(!grids[i])return;ids.forEach(id=>{const el=[...document.querySelectorAll('.app-grid > *')].find(x=>itemId(x)===id);if(el)grids[i].appendChild(el)})})}
  function hexRgba(hex,a){const h=String(hex||'#e889b0').replace('#','');const n=parseInt(h.length===3?h.split('').map(c=>c+c).join(''):h,16);return 'rgba('+(n>>16&255)+','+(n>>8&255)+','+(n&255)+','+a+')'}
  function styleTodo(){if(!todo)return;todo.style.background=hexRgba(todoStyle.bg,todoStyle.alpha);todo.style.opacity='1';todo.style.height=todoStyle.height+'px';todo.style.minHeight='90px';todo.style.maxHeight='none';todo.style.borderRadius=todoStyle.radius+'px';todo.style.gridColumn='span '+todoStyle.span;todo.style.position='relative';todo.style.left='';todo.style.top='';}
  styleTodo();
  const gearSvg='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 8.2a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6Z"/><path d="m19.4 13.5 1.1.9-1.8 3.1-1.4-.5a7.8 7.8 0 0 1-1.5.9l-.2 1.5h-3.6l-.3-1.5a7.8 7.8 0 0 1-1.5-.9l-1.4.5L7 14.4l1.1-.9a7.4 7.4 0 0 1 0-1.8L7 10.8l1.8-3.1 1.4.5a7.8 7.8 0 0 1 1.5-.9l.3-1.5h3.6l.2 1.5a7.8 7.8 0 0 1 1.5.9l1.4-.5 1.8 3.1-1.1.9a7.4 7.4 0 0 1 0 1.8Z"/></svg>';
  function ensureTodoGear(){if(!todo||todo.querySelector('.widget-settings-trigger'))return;const b=document.createElement('button');b.className='widget-settings-trigger';b.type='button';b.setAttribute('aria-label','Customize To-Do widget');b.innerHTML=gearSvg;todo.querySelector('.htw-actions')?.appendChild(b);b.addEventListener('click',e=>{e.stopPropagation();toggleInlineSettings('todo',todo)})}
  function ensureCountdown(){
    let el=document.getElementById('homeCountdownWidget');if(el)return el;
    el=document.createElement('section');el.id='homeCountdownWidget';el.className='home-countdown-widget';el.dataset.launcherId='widget-countdown';
    el.innerHTML='<div class="countdown-top"><div><small>COUNTDOWN</small><b class="countdown-title"></b></div><button class="widget-settings-trigger" type="button" aria-label="Customize countdown">'+gearSvg+'</button></div><div class="countdown-time"></div><div class="countdown-date"></div>';
    el.querySelector('.widget-settings-trigger').addEventListener('click',e=>{e.stopPropagation();toggleInlineSettings('countdown',el)});
    updateCountdown(el);return el;
  }
  function updateCountdown(el){const target=new Date(countdown.date).getTime(),now=Date.now(),diff=Math.max(0,target-now);el.querySelector('.countdown-title').textContent=countdown.title||'My countdown';el.querySelector('.countdown-time').textContent=Number.isFinite(target)?Math.floor(diff/86400000)+' days '+Math.floor(diff%86400000/3600000)+' hrs '+Math.floor(diff%3600000/60000)+' min':'Choose a date';el.querySelector('.countdown-date').textContent=countdown.date?new Date(countdown.date).toLocaleString():'No date set'}
  function toggleInlineSettings(type,el){
    const old=el.querySelector('.widget-inline-settings');if(old){old.remove();return}
    const panel=document.createElement('div');panel.className='widget-inline-settings';
    if(type==='todo'){
      panel.innerHTML='<div class="inline-settings-title">To-Do appearance</div><label>Background <input type="color" data-prop="bg" value="'+todoStyle.bg+'"></label><label>Transparency <output>'+Math.round(todoStyle.alpha*100)+'%</output><input type="range" min="20" max="100" value="'+Math.round(todoStyle.alpha*100)+'" data-prop="alpha"></label><label>Height <output>'+todoStyle.height+' px</output><input type="range" min="90" max="340" step="10" value="'+todoStyle.height+'" data-prop="height"></label><label>Width <output>'+todoStyle.span+'/4 columns</output><input type="range" min="1" max="4" value="'+todoStyle.span+'" data-prop="span"></label><label>Corner radius <output>'+todoStyle.radius+' px</output><input type="range" min="8" max="36" value="'+todoStyle.radius+'" data-prop="radius"></label>';
      panel.addEventListener('input',e=>{const p=e.target.dataset.prop;if(!p)return;todoStyle[p]=p==='bg'?e.target.value:(p==='alpha'?Number(e.target.value)/100:Number(e.target.value));const out=e.target.parentElement.querySelector('output');if(out)out.textContent=p==='alpha'?e.target.value+'%':p==='span'?e.target.value+'/4 columns':e.target.value+' px';write(TODO_STYLE_KEY,todoStyle);styleTodo()});
    }else{
      panel.innerHTML='<div class="inline-settings-title">Countdown settings</div><label>Title <input type="text" data-count="title" value="'+String(countdown.title||'').replace(/"/g,'&quot;')+'"></label><label>Date & time <input type="datetime-local" data-count="date" value="'+countdown.date+'"></label>';
      panel.addEventListener('input',e=>{const p=e.target.dataset.count;if(!p)return;countdown[p]=e.target.value;write(COUNTDOWN_KEY,countdown);updateCountdown(el)});
    }
    el.appendChild(panel);
  }
  function renderManager(){
    if(!managerContent)return;
    managerContent.innerHTML='<div class="widget-store-grid"><article class="widget-store-card"><div class="widget-preview todo-preview"><span class="preview-tick">✓</span><span class="preview-lines"></span><span class="preview-lines short"></span></div><h3>To-Do</h3><p>Today’s tasks at a glance. Add tasks directly from the widget.</p><button data-add-widget="todo">Add to home screen</button><button class="widget-manage" data-new-task="todo">＋ New task</button><button class="widget-manage" data-config-widget="todo">Customize</button></article><article class="widget-store-card"><div class="widget-preview countdown-preview"><span class="preview-calendar"><svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18"/></svg></span><strong>12</strong><small>DAYS LEFT</small></div><h3>Countdown</h3><p>Keep an important date visible on your home screen.</p><button data-add-widget="countdown">Add to home screen</button><button class="widget-manage" data-config-widget="countdown">Set date & title</button></article></div><p class="widgets-note">Choose a widget, add it to your home screen, then use its gear icon to customize it with a live preview.</p>';
    managerContent.querySelector('[data-add-widget="todo"]').addEventListener('click',()=>{if(todo&&!todo.isConnected)grids[0].appendChild(todo);saveLayout();manager.classList.add('hidden')});
    managerContent.querySelector('[data-new-task="todo"]')?.addEventListener('click',()=>{manager.classList.add('hidden');document.getElementById('htwAdd')?.click()});
    managerContent.querySelector('[data-add-widget="countdown"]').addEventListener('click',()=>{const w=ensureCountdown();if(!w.isConnected)grids[0].appendChild(w);saveLayout();manager.classList.add('hidden')});
    managerContent.querySelector('[data-config-widget="todo"]').addEventListener('click',()=>{if(todo&&!todo.isConnected)grids[0].appendChild(todo);manager.classList.add('hidden');setTimeout(()=>toggleInlineSettings('todo',todo),0)});
    managerContent.querySelector('[data-config-widget="countdown"]').addEventListener('click',()=>{const w=ensureCountdown();if(!w.isConnected)grids[0].appendChild(w);manager.classList.add('hidden');setTimeout(()=>toggleInlineSettings('countdown',w),0)});
  }
  function openManager(){document.querySelectorAll('.app-view').forEach(v=>v.classList.add('hidden'));manager?.classList.remove('hidden');renderManager()}
  document.querySelectorAll('[data-open="widgets"]').forEach(b=>b.addEventListener('click',e=>{e.stopImmediatePropagation();openManager()}));
  document.getElementById('widgetsBack')?.addEventListener('click',()=>manager.classList.add('hidden'));
  document.getElementById('navBack')?.addEventListener('click',()=>{if(manager&&!manager.classList.contains('hidden'))manager.classList.add('hidden')});
  ensureTodoGear();
  function beginDrag(item,e){
    const rect=item.getBoundingClientRect(),placeholder=document.createElement('div');
    placeholder.className='launcher-placeholder';
    placeholder.style.height=rect.height+'px';
    placeholder.style.margin=getComputedStyle(item).margin;
    placeholder.style.gridColumn=getComputedStyle(item).gridColumn;
    placeholder.style.gridRow=getComputedStyle(item).gridRow;
    item.parentElement.insertBefore(placeholder,item.nextSibling);
    const ghost=item.cloneNode(true);
    ghost.classList.add('launcher-ghost');
    ghost.style.width=rect.width+'px';
    ghost.style.height=rect.height+'px';
    ghost.style.margin='0';
    document.body.appendChild(ghost);
    drag={item,placeholder,ghost,sourceGrid:item.parentElement,offsetX:e.clientX-rect.left,offsetY:e.clientY-rect.top,pointerId:e.pointerId};
    try{item.setPointerCapture(e.pointerId)}catch(_){}
    item.style.display='none';
    moveGhost(e);
    window.__shytphoneDragging=true;
  }
  function moveGhost(e){
    if(!drag)return;
    drag.ghost.style.left=(e.clientX-drag.offsetX)+'px';
    drag.ghost.style.top=(e.clientY-drag.offsetY)+'px';
  }
  function movePlaceholder(e){
    const viewport=document.getElementById('viewport').getBoundingClientRect();
    if(e.clientX<viewport.left+26&&activePage>0){setPage(activePage-1)}
    else if(e.clientX>viewport.right-26&&activePage<grids.length-1){setPage(activePage+1)}
    const grid=grids[activePage];
    if(!grid.contains(drag.placeholder))grid.appendChild(drag.placeholder);
    const candidates=[...grid.children].filter(x=>x!==drag.placeholder&&x!==drag.item&&!x.classList.contains('launcher-ghost')&&getComputedStyle(x).display!=='none');
    if(!candidates.length){grid.appendChild(drag.placeholder);return}
    let nearest=null,min=Infinity;
    for(const el of candidates){
      const r=el.getBoundingClientRect(),cx=r.left+r.width/2,cy=r.top+r.height/2;
      const dist=Math.pow((e.clientX-cx)/Math.max(1,r.width),2)+Math.pow((e.clientY-cy)/Math.max(1,r.height),2);
      if(dist<min){min=dist;nearest=el}
    }
    if(!nearest){grid.appendChild(drag.placeholder);return}
    const r=nearest.getBoundingClientRect();
    const sameRow=Math.abs(e.clientY-(r.top+r.height/2))<r.height*.42;
    const before=sameRow?e.clientX<r.left+r.width/2:e.clientY<r.top+r.height/2;
    grid.insertBefore(drag.placeholder,before?nearest:nearest.nextSibling);
  }
  function finishDrag(){if(!drag)return;const d=drag;d.item.style.display='';d.placeholder.parentElement.insertBefore(d.item,d.placeholder);d.placeholder.remove();d.ghost.remove();d.item.classList.remove('launcher-source-hidden');saveLayout();suppressClickUntil=Date.now()+650;drag=null;window.__shytphoneDragging=false;window.__launcherSuppressSwipeUntil=Date.now()+500}
  document.addEventListener('pointerdown',e=>{
    if(e.button!==0)return;
    const item=e.target.closest('.app-grid>.app-icon,.app-grid>.home-todo-widget,.app-grid>.home-countdown-widget');
    if(!item||e.target.closest('.widget-settings-trigger,.htw-actions button,.htw-check,.htw-resize,input,textarea'))return;
    const state={item,x:e.clientX,y:e.clientY,lastX:e.clientX,lastY:e.clientY,pointerId:e.pointerId};
    drag={pending:state};
    pressTimer=setTimeout(()=>{
      if(drag?.pending===state)beginDrag(item,{clientX:state.lastX,clientY:state.lastY,pointerId:state.pointerId});
    },260);
  },true);
  document.addEventListener('pointermove',e=>{
    if(drag?.pending){
      drag.pending.lastX=e.clientX;drag.pending.lastY=e.clientY;
      if(Math.hypot(e.clientX-drag.pending.x,e.clientY-drag.pending.y)>18){clearTimeout(pressTimer);drag=null}
      return;
    }
    if(!drag)return;
    moveGhost(e);movePlaceholder(e);e.preventDefault();
  },{passive:false});
  document.addEventListener('pointerup',()=>{clearTimeout(pressTimer);if(drag?.pending){drag=null;return}finishDrag()});
  document.addEventListener('pointercancel',()=>{clearTimeout(pressTimer);if(drag?.pending){drag=null;return}finishDrag()});
  document.addEventListener('click',e=>{if(Date.now()<suppressClickUntil&&e.target.closest('.app-grid>.app-icon,.app-grid>.home-todo-widget,.app-grid>.home-countdown-widget')){e.preventDefault();e.stopImmediatePropagation()}},true);
  restoreLayout();
  if(read(LAYOUT_KEY,null)?.flat().includes('widget-countdown')){const w=ensureCountdown();const saved=read(LAYOUT_KEY,[]);saved.forEach((ids,i)=>{if(ids.includes('widget-countdown'))grids[i].appendChild(w)})}
  setInterval(()=>{const w=document.getElementById('homeCountdownWidget');if(w)updateCountdown(w)},30000);
})();