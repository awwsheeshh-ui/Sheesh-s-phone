(() => {
  window.__shytphoneLauncherV2 = true;
  const KEY='shytphone-launcher-layout-v2';
  const WKEY='shytphone-widget-style-v1';
  const pages=[...document.querySelectorAll('.pages > .page')];
  const grids=pages.map(p=>p.querySelector('.app-grid'));
  const widget=document.getElementById('homeTodoWidget');
  const view=document.getElementById('widgetsView');
  const content=document.getElementById('widgetsContent');
  let activePage=0, drag=null;
  document.querySelectorAll('.app-grid').forEach((g,gi)=>[...g.children].forEach((el,i)=>{el.dataset.launcherId=el.id||((el.dataset.open||'widget')+'-'+gi+'-'+i)}));
  const read=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback}catch{return fallback}};
  const write=(key,value)=>localStorage.setItem(key,JSON.stringify(value));
  const applyPage=()=>{document.getElementById('pages').style.transform='translateX(-'+activePage*100+'%)';window.__launcherPageIndex=activePage};
  const save=()=>write(KEY,grids.map(g=>[...g.children].map(x=>x.dataset.launcherId)));
  const findItem=key=>[...document.querySelectorAll('.app-grid > *')].find(x=>x.dataset.launcherId===key);
  function restore(){
    const saved=read(KEY,null); if(!Array.isArray(saved))return;
    saved.forEach((keys,i)=>{if(!grids[i]||!Array.isArray(keys))return;keys.forEach(key=>{const el=findItem(key);if(el)grids[i].appendChild(el)})});
  }
  function setWidgetStyle(s){
    if(!widget)return;
    widget.style.setProperty('--widget-bg',s.bg||'#e889b0');
    widget.style.setProperty('--widget-alpha',String(s.alpha??1));
    widget.style.height=(s.height||170)+'px';
    widget.style.borderRadius=(s.radius||20)+'px';
    widget.style.gridColumn='span '+(s.span||4);
    widget.style.opacity=String(s.alpha??1);
    widget.dataset.size='custom';
  }
  let style=read(WKEY,{bg:'#e889b0',alpha:1,height:170,radius:20,span:4});
  setWidgetStyle(style);
  function renderManager(){
    if(!content)return;
    content.innerHTML='<div class="widget-manager-card"><div class="widget-manager-top"><div><b>Today · To-Do</b><small>Home screen widget</small></div><label class="switch"><input id="widgetEnabled" type="checkbox" checked><span></span></label></div><p class="widget-manager-desc">Drag this widget on your home screen to move it between app icons and pages.</p><label>Background colour <input id="widgetBg" type="color" value="'+style.bg+'"></label><label>Transparency <output id="widgetAlphaOut">'+Math.round(style.alpha*100)+'%</output><input id="widgetAlpha" type="range" min="25" max="100" value="'+Math.round(style.alpha*100)+'"></label><label>Height <output id="widgetHeightOut">'+style.height+' px</output><input id="widgetHeight" type="range" min="90" max="340" step="10" value="'+style.height+'"></label><label>Width <output id="widgetSpanOut">'+(style.span||4)+' / 4 columns</output><input id="widgetSpan" type="range" min="1" max="4" value="'+(style.span||4)+'"></label><label>Corner radius <output id="widgetRadiusOut">'+style.radius+' px</output><input id="widgetRadius" type="range" min="8" max="36" value="'+style.radius+'"></label><button class="widget-reset" id="widgetReset">Reset appearance</button></div><p class="widgets-note">More widgets can be added here as their apps become available.</p>';
    const enabled=content.querySelector('#widgetEnabled'); enabled.checked=!!widget?.isConnected;
    enabled.addEventListener('change',()=>{if(enabled.checked){if(!widget.isConnected)grids[0].appendChild(widget)}else widget.remove();save()});
    const bind=(id,prop,format)=>{const el=content.querySelector('#'+id),out=content.querySelector('#'+id+'Out');el.addEventListener('input',()=>{style={...style,[prop]:id==='widgetAlpha'?Number(el.value)/100:Number(el.value)};if(id==='widgetBg')style.bg=el.value;setWidgetStyle(style);if(out)out.textContent=format(el.value);write(WKEY,style)})};
    bind('widgetBg','bg',v=>v);bind('widgetAlpha','alpha',v=>v+'%');bind('widgetHeight','height',v=>v+' px');bind('widgetSpan','span',v=>v+' / 4 columns');bind('widgetRadius','radius',v=>v+' px');
    content.querySelector('#widgetReset').addEventListener('click',()=>{style={bg:'#e889b0',alpha:1,height:170,radius:20,span:4};write(WKEY,style);setWidgetStyle(style);renderManager()});
  }
  function openManager(){document.querySelectorAll('.app-view').forEach(v=>v.classList.add('hidden'));view?.classList.remove('hidden');renderManager()}
  document.querySelectorAll('[data-open="widgets"]').forEach(b=>b.addEventListener('click',e=>{e.stopImmediatePropagation();openManager()}));
  document.getElementById('widgetsBack')?.addEventListener('click',()=>view.classList.add('hidden'));
  document.getElementById('navHome')?.addEventListener('click',()=>view?.classList.add('hidden'));
  document.getElementById('navBack')?.addEventListener('click',()=>{if(view&&!view.classList.contains('hidden'))view.classList.add('hidden')});
  function itemAt(x,y,exclude){return [...document.querySelectorAll('.app-grid > *')].find(el=>el!==exclude&&(()=>{const r=el.getBoundingClientRect();return x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom})())}
  document.addEventListener('pointerdown',e=>{
    const item=e.target.closest('.app-grid > .app-icon, .app-grid > .home-todo-widget');if(!item||e.button!==0)return;
    drag={item,x:e.clientX,y:e.clientY,lastX:e.clientX,lastY:e.clientY,started:false};
  });
  document.addEventListener('pointermove',e=>{
    if(!drag)return;drag.lastX=e.clientX;drag.lastY=e.clientY;
    if(!drag.started&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<12)return;
    drag.started=true;window.__shytphoneDragging=true;drag.item.classList.add('launcher-dragging');
    const bounds=document.getElementById('viewport')?.getBoundingClientRect()||{left:0,right:innerWidth};
    const edge=30;
    if(e.clientX<bounds.left+edge&&activePage>0){activePage=0;applyPage();grids[0].appendChild(drag.item)}
    else if(e.clientX>bounds.right-edge&&activePage<grids.length-1){activePage=1;applyPage();grids[1].appendChild(drag.item)}
    const target=itemAt(e.clientX,e.clientY,drag.item);
    if(target){const r=target.getBoundingClientRect();const after=(e.clientY-r.top)>r.height/2||((e.clientY-r.top)>r.height*.25&&e.clientX>r.left+r.width/2);target.parentElement.insertBefore(drag.item,after?target.nextSibling:target)}
    e.preventDefault();
  },{passive:false});
  document.addEventListener('pointerup',()=>{
    if(!drag)return;
    drag.item.classList.remove('launcher-dragging');
    if(drag.started){save();window.__launcherSuppressSwipeUntil=Date.now()+350;}
    drag=null;window.__shytphoneDragging=false;
  });
  restore();
  window.addEventListener('storage',e=>{if(e.key===WKEY){style=read(WKEY,style);setWidgetStyle(style)}});
})();