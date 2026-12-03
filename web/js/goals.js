(() => {
  'use strict';
  const root=document.getElementById('goalsView');
  if(!root)return;
  const tg=window.Telegram?.WebApp;
  const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const userId=Number(tg?.initDataUnsafe?.user?.id)||0;
  const prefix=userId?'shytphone:user:'+userId+':':'shytphone:guest:';
  const key=prefix+'shytphone-goals-v1';
  const legacyKey=prefix+'shytphone-shyt-lyf-v1';
  const read=(k,fallback)=>{try{return JSON.parse(localStorage.getItem(k))??fallback}catch(_){return fallback}};
  const today=()=>new Date().toLocaleDateString('en-CA');
  const areas=['Work & Career','Sport & Health','Money & Finance','Personal development','Fun & Relaxation','Education & Learning','Family & Friends','Love & Relationships','Spirituality'];
  const areaIcons={'Work & Career':'▣','Sport & Health':'◎','Money & Finance':'◈','Personal development':'✦','Fun & Relaxation':'☼','Education & Learning':'⌘','Family & Friends':'⌂','Love & Relationships':'♡','Spirituality':'✧'};
  const colors=['#8b7cf6','#e879a8','#f08b62','#e5b85c','#62b99b','#5ba9d8','#9b91d1','#d47777','#7d9a83'];
  const icons=['✦','◎','↗','◈','♡','⌁','⌂','✧','☼','⌘','△','◇','⚕','★','♧','☘'];
  const legacy=read(legacyKey,{});
  let goals=read(key,null);
  if(!Array.isArray(goals)){
    goals=Array.isArray(legacy.goals)?legacy.goals.map(g=>({...g,progressHistory:Array.isArray(g.progressHistory)?g.progressHistory:[]})):[];
    localStorage.setItem(key,JSON.stringify(goals));
  }
  let tasks=read(prefix+'shytphone-goal-tasks-v1',null);
  if(!Array.isArray(tasks)){tasks=Array.isArray(legacy.plan)?legacy.plan.filter(t=>t.goalId).map(t=>({id:t.id||uid(),title:t.title||'Untitled task',date:t.date||'',done:!!t.done,goalId:t.goalId})):[];localStorage.setItem(prefix+'shytphone-goal-tasks-v1',JSON.stringify(tasks));}
  let selectedArea='';
  let currentGoal=null;
  let currentTab='overview';
  const syncKey=prefix+'shytphone-goals-sync-v1';
  const syncBackupKey=prefix+'shytphone-goals-conflict-backup-v1';
  const storedSync=read(syncKey,null);
  let syncRevision=Number.isSafeInteger(storedSync?.revision)?storedSync.revision:0;
  let syncDirty=storedSync ? !!storedSync.dirty : !!(goals.length||tasks.length);
  let syncLoaded=false,syncLoading=false,syncBusy=false,syncTimer=null,syncGeneration=0,syncConflict=false;
  function persistSync(){localStorage.setItem(syncKey,JSON.stringify({revision:syncRevision,dirty:syncDirty}))}
  function callGoals(input,callback){
    if(!tg?.Serverless?.call){callback(new Error('Open Shytphone in Telegram to sync Goals.'));return}
    try{tg.Serverless.call('goals',input,(error,response)=>{
      if(response===undefined){if(error instanceof Error||error?.message||error?.error){callback(error);return}response=error;error=null}
      if(error){callback(error);return}
      const result=response?.result??response;
      if(result?.error){callback(new Error(result.error));return}
      callback(null,result);
    })}catch(error){callback(error)}
  }
  function warnConflict(){
    syncConflict=true;
    const message='Goals could not sync because another device has newer changes. Your local Goals are still saved on this device; do not clear app data.';
    console.warn(message);
    if(tg?.showAlert){try{tg.showAlert(message)}catch(_){}}
    if(!root.classList.contains('hidden')&&!root.querySelector('[data-goals-back]'))renderHome();
  }
  function resolveGoalsConflict(){
    if(!syncConflict||syncBusy)return;
    const useDevice=confirm('Use Goals from this device? The cloud copy will be backed up on this device before it is replaced.');
    if(!useDevice&&!confirm('Use cloud Goals instead? This device copy will be backed up before it is replaced. Cancel keeps both unchanged.'))return;
    const generation=syncGeneration;
    callGoals({action:'load'},(error,result)=>{
      if(error||!Array.isArray(result?.goals)||!Array.isArray(result?.tasks)||!Number.isSafeInteger(result.revision)){alert('Could not load the cloud copy. Nothing was changed.');return}
      if(generation!==syncGeneration){alert('Goals changed while resolving. Please try again.');return}
      try{localStorage.setItem(syncBackupKey,JSON.stringify(useDevice?{goals:result.goals,tasks:result.tasks,revision:result.revision}:{goals,tasks,revision:syncRevision}))}catch(_){alert('Could not save a backup on this device. Nothing was changed.');return}
      syncRevision=result.revision;syncConflict=false;syncLoaded=true;
      if(useDevice){syncDirty=true;persistSync();flushGoals()}else{goals=result.goals;tasks=result.tasks;syncDirty=false;localStorage.setItem(key,JSON.stringify(goals));localStorage.setItem(prefix+'shytphone-goal-tasks-v1',JSON.stringify(tasks));persistSync()}
      renderHome();
    });
  }
  function loadGoals(){
    if(syncLoaded){flushGoals();return}
    if(syncLoading||!tg?.Serverless?.call)return;
    syncLoading=true;
    callGoals({action:'load'},(error,result)=>{
      syncLoading=false;
      if(error||!Array.isArray(result?.goals)||!Array.isArray(result?.tasks)||!Number.isSafeInteger(result?.revision)){console.warn('Goals load failed',error||result);return}
      syncLoaded=true;
      if(syncDirty){
        if(syncRevision!==result.revision){warnConflict();return}
        flushGoals();return;
      }
      if(root.querySelector('[data-goals-back]')){syncLoaded=false;return}
      syncRevision=result.revision;
      goals=result.goals;tasks=result.tasks;
      localStorage.setItem(key,JSON.stringify(goals));localStorage.setItem(prefix+'shytphone-goal-tasks-v1',JSON.stringify(tasks));persistSync();
      if(!root.classList.contains('hidden')&&!root.querySelector('[data-goals-back]'))renderHome();
    });
  }
  function flushGoals(){
    if(syncTimer){clearTimeout(syncTimer);syncTimer=null}
    if(!syncLoaded||syncBusy||!syncDirty||syncConflict)return;
    syncBusy=true;const generation=syncGeneration;
    const snapshot={action:'save',goals:JSON.parse(JSON.stringify(goals)),tasks:JSON.parse(JSON.stringify(tasks)),revision:syncRevision};
    callGoals(snapshot,(error,result)=>{
      syncBusy=false;
      if(error){console.warn('Goals sync failed',error);return}
      if(result?.conflict){warnConflict();return}
      if(!result?.ok||!Number.isSafeInteger(result.revision)){console.warn('Goals sync returned an invalid response');return}
      syncRevision=result.revision;syncDirty=syncGeneration!==generation;persistSync();
      if(syncDirty)flushGoals();
    });
  }
  const save=()=>{
    localStorage.setItem(key,JSON.stringify(goals));localStorage.setItem(prefix+'shytphone-goal-tasks-v1',JSON.stringify(tasks));
    syncDirty=true;syncGeneration++;persistSync();
    if(syncTimer)clearTimeout(syncTimer);syncTimer=setTimeout(flushGoals,500);
  };
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')flushGoals()});
  window.addEventListener('pagehide',flushGoals);
  const safeColor=value=>/^#[0-9a-f]{3,8}$/i.test(String(value||''))?value:colors[0];
  const safePosition=value=>/^(?:100|\d{1,2})% (?:100|\d{1,2})%$/.test(String(value||''))?value:'50% 50%';
  const safeBanner=value=>/^data:image\/(?:png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(String(value||''))?value:'';
  const pct=g=>Math.max(0,Math.min(100,Number(g.progress)||0));
  const dateLabel=s=>s?new Date(s+'T12:00:00').toLocaleDateString([],{month:'short',day:'numeric',year:'numeric'}):'Not set';
  const remaining=g=>{if(!g.targetDate)return 'No deadline';const n=Math.ceil((new Date(g.targetDate+'T23:59:59')-new Date())/86400000);return n<0?'Overdue':n===0?'Due today':n+' days left'};
  const goalTasks=g=>tasks.filter(t=>t.goalId===g.id);
  function open(){renderHome();root.classList.remove('hidden');loadGoals();try{tg?.BackButton?.show()}catch(_){}}
  function back(){
    const overlay=root.querySelector('.lg-task-backdrop');
    if(overlay){overlay.remove();return true}
    const button=root.querySelector('[data-goals-back]');
    if(button){button.click();return true}
    return false;
  }
  function close(){root.classList.add('hidden')}
  function renderHome(){
    currentGoal=null;
    const active=goals.filter(g=>!g.done),completed=goals.filter(g=>g.done);
    root.innerHTML='<div class="goals-top"><button class="back-btn" data-goals-close>←</button><div><p class="eyebrow">YOUR DIRECTION</p><h2>My Goals</h2></div><button class="goals-menu" data-goals-filter aria-label="Filter goals">☷</button></div><div class="goals-scroll">'+(syncConflict?'<button class="sync-conflict" data-goals-resolve>Resolve Goals sync conflict</button>':'')+(localStorage.getItem(syncBackupKey)?'<button class="sync-conflict" data-goals-backup>Download Goals conflict backup</button>':'')+'<header class="lg-head"><div><span class="lg-eyebrow">MAKE YOUR DAYS COUNT</span><h2>My goals<span>.</span></h2><p>Small steps. A life that feels like yours.</p></div><button class="lg-add" data-goal-create aria-label="Create goal">＋</button></header><div class="lg-summary"><div><strong>'+active.length+'</strong><span>Active</span></div><div><strong>'+completed.length+'</strong><span>Completed</span></div><div><strong>'+(goals.length?Math.round(goals.reduce((n,g)=>n+pct(g),0)/goals.length):0)+'%</strong><span>Average progress</span></div></div><div class="lg-toolbar"><div class="lg-search">⌕ <input id="lgSearch" placeholder="Find a goal..." aria-label="Find a goal"></div><select id="lgFilter"><option value="active">Active goals</option><option value="all">All goals</option><option value="completed">Completed</option></select></div><div class="lg-section-title"><div><span class="lg-eyebrow">YOUR DIRECTION</span><h3>Goals</h3></div><span>'+goals.length+' total</span></div><div id="lgGoalList"></div></div>';
    const list=root.querySelector('#lgGoalList');
    const card=g=>'<article class="lg-card" style="--lg-accent:'+safeColor(g.color)+'"><button class="lg-card-main" data-goal-open="'+esc(g.id)+'"><span class="lg-icon">'+(safeBanner(g.banner)?'<img src="'+safeBanner(g.banner)+'" alt="" style="object-position:'+safePosition(g.bannerPosition)+'">':esc(g.icon||'✦'))+'</span><span class="lg-card-copy"><span class="lg-eyebrow">'+esc(g.area||'Personal')+' · '+esc(g.impact||'No impact set')+'</span><strong>'+esc(g.title)+'</strong><small>'+esc(g.why||'A little progress, consistently.')+'</small></span><span class="lg-percent">'+pct(g)+'%</span></button><div class="lg-track"><i style="width:'+pct(g)+'%"></i></div><div class="lg-card-foot"><span>'+goalTasks(g).filter(t=>t.done).length+'/'+goalTasks(g).length+' tasks done</span><span>'+esc(remaining(g))+'</span></div><div class="lg-card-actions"><button data-goal-open="'+esc(g.id)+'">Open goal <span>↗</span></button><button data-goal-toggle="'+esc(g.id)+'">'+(g.done?'Reopen':'•••')+'</button></div></article>';
    const filter=()=>{const q=(root.querySelector('#lgSearch')?.value||'').toLowerCase(),f=root.querySelector('#lgFilter')?.value||'active';const found=goals.filter(g=>(f==='all'||(f==='completed'?g.done:!g.done))&&[g.title,g.area,g.why].join(' ').toLowerCase().includes(q));list.innerHTML=found.length?found.map(card).join(''):'<div class="lg-empty"><span>✧</span><h3>'+(goals.length?'No matching goals':'Nothing on the horizon yet.')+'</h3><p>'+(goals.length?'Try another search or filter.':'Choose something that matters to you. We’ll turn it into a clear plan.')+'</p><button data-goal-create>＋ Create a goal</button></div>';bind()};
    const bind=()=>{root.querySelectorAll('[data-goal-open]').forEach(b=>b.addEventListener('click',()=>renderDetail(goals.find(g=>g.id===b.dataset.goalOpen),'overview')));root.querySelectorAll('[data-goal-toggle]').forEach(b=>b.addEventListener('click',()=>{const g=goals.find(x=>x.id===b.dataset.goalToggle);if(!g)return;g.done=!g.done;g.progress=g.done?100:Math.min(99,pct(g));save();renderHome()}));root.querySelectorAll('[data-goal-create]').forEach(b=>b.addEventListener('click',renderAreaPicker))};
    root.querySelector('#lgSearch').addEventListener('input',filter);root.querySelector('#lgFilter').addEventListener('change',filter);
    root.querySelector('[data-goals-close]').addEventListener('click',()=>document.getElementById('navHome')?.click());
    root.querySelector('[data-goals-resolve]')?.addEventListener('click',resolveGoalsConflict);
    root.querySelector('[data-goals-backup]')?.addEventListener('click',()=>{const data=localStorage.getItem(syncBackupKey);if(!data)return;const url=URL.createObjectURL(new Blob([data],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='shytphone-goals-backup.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)});
    root.querySelector('[data-goals-filter]').addEventListener('click',()=>{const f=root.querySelector('#lgFilter');f.value=f.value==='active'?'all':f.value==='all'?'completed':'active';filter()});
    filter();
  }
  function renderAreaPicker(){
    root.innerHTML='<div class="goals-top"><button class="back-btn" data-goals-back>←</button><div><p class="eyebrow">NEW GOAL</p><h2>Select life area</h2></div><button class="goals-skip" data-area-skip>Skip</button></div><div class="goals-scroll"><div class="lg-area-list">'+areas.map(a=>'<button class="lg-area-option" data-area="'+esc(a)+'"><span>'+areaIcons[a]+'</span>'+esc(a)+'<b>›</b></button>').join('')+'</div></div>';
    root.querySelector('[data-goals-back]').addEventListener('click',renderHome);
    root.querySelectorAll('[data-area]').forEach(b=>b.addEventListener('click',()=>{selectedArea=b.dataset.area;renderCreate()}));
    root.querySelector('[data-area-skip]').addEventListener('click',()=>{selectedArea='Personal development';renderCreate()});
  }
  function renderCreate(){
    const start=today();
    root.innerHTML='<div class="goals-top"><button class="back-btn" data-goals-back>←</button><div><p class="eyebrow">PLAN YOUR NEXT CHAPTER</p><h2>New Goal</h2></div><button class="goals-save" form="lgCreateForm" aria-label="Save goal">✓</button></div><div class="goals-scroll"><form id="lgCreateForm" class="lg-form"><button type="button" class="lg-goal-icon" id="lgIconPick">◎<small>✎</small></button><input type="file" id="lgBannerFile" accept="image/*" hidden><button type="button" class="lg-banner-upload" id="lgBannerPick">▧　Add goal cover image</button><div id="lgBannerPreview" class="lg-banner-preview hidden"><div class="lg-crop-frame"><img alt="Goal cover"></div><div class="lg-crop-tools"><label>Horizontal <input id="lgCropX" type="range" min="0" max="100" value="50"></label><label>Vertical <input id="lgCropY" type="range" min="0" max="100" value="50"></label></div><button type="button" id="lgBannerRemove">Remove image</button></div><label class="lg-title-field"><input name="title" maxlength="120" required placeholder="GOAL TITLE"></label><label class="lg-why-field"><textarea name="why" rows="3" placeholder="Why is this goal important to you? What will you gain?"></textarea></label><button type="button" class="lg-form-row" id="lgImpact"><span>Impact</span><b id="lgImpactValue">Select　›</b></button><input type="hidden" name="impact" value="None"><div class="lg-form-row"><span>Start date</span><input name="startDate" type="date" value="'+start+'"></div><div class="lg-form-row"><span>Deadline</span><input name="targetDate" type="date"></div><button type="button" class="lg-form-row" id="lgColor"><span>Color</span><b id="lgColorValue"><i style="background:'+colors[0]+'"></i> Azure Wave　›</b></button><div class="lg-form-row"><span>Life area</span><select name="area">'+areas.map(a=>'<option '+(a===selectedArea?'selected':'')+'>'+esc(a)+'</option>').join('')+'</select></div><label class="lg-form-label">First milestone <input name="milestone" maxlength="120" placeholder="Optional"></label><button class="lg-submit" type="submit">Create goal　↗</button></form></div>';
    root.querySelector('[data-goals-back]').addEventListener('click',renderAreaPicker);
    root.querySelector('#lgImpact').addEventListener('click',()=>{const v=prompt('Impact: None, High, Medium or Low','High');if(v===null)return;const x=['None','High','Medium','Low'].find(a=>a.toLowerCase()===v.trim().toLowerCase());if(!x)return;root.querySelector('[name="impact"]').value=x;root.querySelector('#lgImpactValue').textContent=x+'　›'});
    root.querySelector('#lgColor').addEventListener('click',()=>{const v=prompt('Choose a color number (1–9)','1');if(v===null)return;const n=Math.max(1,Math.min(9,Number(v)||1))-1;root.querySelector('[name="color"]')?.remove();const input=document.createElement('input');input.type='hidden';input.name='color';input.value=colors[n];root.querySelector('#lgCreateForm').append(input);root.querySelector('#lgColorValue').innerHTML='<i style="background:'+colors[n]+'"></i> '+['Lavender','Rose','Coral','Gold','Mint','Blue','Lilac','Blush','Sage'][n]+'　›'});
    root.querySelector('#lgIconPick').addEventListener('click',()=>{const v=prompt('Choose an icon: '+icons.join(' '),'✦');if(v&&icons.includes(v.trim()))root.querySelector('#lgIconPick').firstChild.textContent=v.trim()});
    let bannerData='',bannerPosition='50% 50%';
    root.querySelector('#lgBannerPick').addEventListener('click',()=>root.querySelector('#lgBannerFile').click());
    root.querySelector('#lgBannerFile').addEventListener('change',e=>{const file=e.target.files&&e.target.files[0];if(!file)return;if(!file.type.startsWith('image/'))return alert('Choose an image file.');const reader=new FileReader();reader.onload=()=>{const img=new Image();img.onload=()=>{const scale=Math.min(1,1200/Math.max(img.width,img.height)),canvas=document.createElement('canvas');canvas.width=Math.round(img.width*scale);canvas.height=Math.round(img.height*scale);canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);bannerData=canvas.toDataURL('image/jpeg',.76);const p=root.querySelector('#lgBannerPreview');p.querySelector('img').src=bannerData;p.querySelector('img').style.objectPosition=bannerPosition;p.classList.remove('hidden');root.querySelector('#lgBannerPick').classList.add('hidden')};img.src=reader.result};reader.readAsDataURL(file)});
    ['#lgCropX','#lgCropY'].forEach(sel=>root.querySelector(sel).addEventListener('input',()=>{bannerPosition=root.querySelector('#lgCropX').value+'% '+root.querySelector('#lgCropY').value+'%';root.querySelector('#lgBannerPreview img').style.objectPosition=bannerPosition}));
    root.querySelector('#lgBannerRemove').addEventListener('click',()=>{bannerData='';root.querySelector('#lgBannerPreview').classList.add('hidden');root.querySelector('#lgBannerPick').classList.remove('hidden');root.querySelector('#lgBannerFile').value=''});
    root.querySelector('#lgCreateForm').addEventListener('submit',e=>{e.preventDefault();const d=new FormData(e.currentTarget),title=String(d.get('title')||'').trim();if(!title)return;const g={id:uid(),title,why:String(d.get('why')||'').trim(),area:String(d.get('area')||selectedArea||'Personal development'),impact:String(d.get('impact')||'None'),startDate:String(d.get('startDate')||''),targetDate:String(d.get('targetDate')||''),icon:root.querySelector('#lgIconPick').textContent.replace('✎','').trim()||'✦',banner:bannerData,bannerPosition,color:String(d.get('color')||colors[0]),progress:0,done:false,created:Date.now(),milestones:[],subgoals:[],progressHistory:[],metric:null};const m=String(d.get('milestone')||'').trim();if(m)g.milestones.push({id:uid(),title:m,done:false});goals.unshift(g);save();renderDetail(g,'overview')});
  }
  function openGoalTaskComposer(g){
    const layer=document.createElement('div');layer.className='lg-task-backdrop';
    layer.innerHTML='<form class="lg-task-composer"><div class="lg-task-grabber"></div><div class="lg-task-head"><h3>New task</h3><button type="button" data-task-close>×</button></div><label>Task name<input name="title" required maxlength="140" placeholder="What needs to be done?"></label><label>Description<textarea name="description" rows="2" placeholder="Add details"></textarea></label><div class="lg-task-grid"><label>Due date<input name="date" type="date"></label><label>Priority<select name="priority"><option>Normal</option><option>High</option><option>Low</option></select></label></div><label>Tag<input name="tag" placeholder="e.g. Biology, NCERT"></label><label class="lg-task-check"><input type="checkbox" name="repeat"> Repeat task</label><label class="lg-task-check"><input type="checkbox" name="habit"> Track as habit</label><button class="lg-submit" type="submit">Create task　＋</button></form>';
    root.append(layer);const form=layer.querySelector('form');const close=()=>layer.remove();layer.addEventListener('click',e=>{if(e.target===layer||e.target.closest('[data-task-close]'))close()});
    form.addEventListener('submit',e=>{e.preventDefault();const d=new FormData(form),title=String(d.get('title')||'').trim();if(!title)return;tasks.unshift({id:uid(),title,description:String(d.get('description')||''),date:String(d.get('date')||''),priority:String(d.get('priority')||'Normal'),tag:String(d.get('tag')||''),repeat:d.has('repeat'),habit:d.has('habit'),done:false,goalId:g.id});save();close();renderDetail(g,'tasks')});
  }
  function renderDetail(g,tab){
    if(!g)return renderHome();currentGoal=g;currentTab=tab;g.milestones=g.milestones||[];g.subgoals=g.subgoals||[];g.progressHistory=g.progressHistory||[];
    const linked=goalTasks(g),doneTasks=linked.filter(t=>t.done).length,doneMilestones=g.milestones.filter(m=>m.done).length;
    const nav='<div class="lg-detail-tabs"><button data-tab="overview" class="'+(tab==='overview'?'active':'')+'">Overview</button><button data-tab="roadmap" class="'+(tab==='roadmap'?'active':'')+'">Roadmap <small>'+g.milestones.length+'</small></button><button data-tab="tasks" class="'+(tab==='tasks'?'active':'')+'">Tasks <small>'+linked.length+'</small></button></div>';
    let body='';
    if(tab==='overview')body='<section class="lg-panel"><div class="lg-panel-head"><div><span class="lg-eyebrow">CURRENT PROGRESS</span><h3>How far you’ve come</h3></div><button data-progress>Update</button></div><div class="lg-big-progress"><strong>'+pct(g)+'<small>%</small></strong><div class="lg-track"><i style="width:'+pct(g)+'%"></i></div><span>'+(g.done?'Goal completed':remaining(g))+'</span></div><div class="lg-metrics"><div><strong>'+doneMilestones+'/'+g.milestones.length+'</strong><span>Milestones</span></div><div><strong>'+doneTasks+'/'+linked.length+'</strong><span>Tasks done</span></div><div><strong>'+esc(g.impact||'—')+'</strong><span>Impact</span></div></div></section><section class="lg-panel"><div class="lg-panel-head"><div><span class="lg-eyebrow">THE REASON</span><h3>Why it matters</h3></div></div><p class="lg-reason">'+esc(g.why||'Add a reason to remind yourself why this goal matters.')+'</p><div class="lg-dates"><span>Started <b>'+esc(dateLabel(g.startDate))+'</b></span><span>Deadline <b>'+esc(dateLabel(g.targetDate))+'</b></span></div></section><section class="lg-panel"><div class="lg-panel-head"><div><span class="lg-eyebrow">NEXT UP</span><h3>Roadmap preview</h3></div><button data-tab="roadmap">View all ↗</button></div>'+(g.milestones.slice(0,3).map(m=>'<div class="lg-mini-row"><i class="'+(m.done?'done':'')+'">'+(m.done?'✓':'')+'</i><span>'+esc(m.title)+'</span></div>').join('')||'<p class="lg-muted">Add milestones to turn this goal into manageable steps.</p>')+'</section><section class="lg-panel"><div class="lg-panel-head"><h3>Progress history</h3></div><div class="lg-chart-wrap">'+(g.progressHistory.length?'<svg class="lg-history-chart" viewBox="0 0 320 150" role="img" aria-label="Progress history"><path d="M24 12V126H308" class="lg-chart-axis"/>'+[0,25,50,75,100].map(v=>'<line x1="24" x2="308" y1="'+(126-v*1.08)+'" y2="'+(126-v*1.08)+'" class="lg-chart-grid"/><text x="18" y="'+(130-v*1.08)+'" text-anchor="end" class="lg-chart-label">'+v+'</text>').join('')+'<polyline points="'+g.progressHistory.slice(-12).map((x,i)=>{const xx=28+i*(276/Math.max(1,Math.min(11,g.progressHistory.length-1)));return xx+','+(126-Math.max(0,Math.min(100,Number(x.value)||0))*1.08)}).join(' ')+'" class="lg-chart-line"/>'+g.progressHistory.slice(-12).map((x,i)=>{const xx=28+i*(276/Math.max(1,Math.min(11,g.progressHistory.length-1)));return '<circle cx="'+xx+'" cy="'+(126-Math.max(0,Math.min(100,Number(x.value)||0))*1.08)+'" r="3.5" class="lg-chart-dot"><title>'+esc(x.date||'')+': '+esc(x.value)+'%</title></circle>'}).join('')+'</svg><div class="lg-chart-dates"><span>'+esc(g.progressHistory[Math.max(0,g.progressHistory.length-12)].date||'')+'</span><span>'+esc(g.progressHistory[g.progressHistory.length-1].date||'')+'</span></div>':'<p class="lg-muted">Your progress updates will appear here.</p>')+'</div></section>';
    if(tab==='roadmap')body='<section class="lg-panel"><div class="lg-panel-head"><div><span class="lg-eyebrow">BREAK IT DOWN</span><h3>Your roadmap</h3></div><button data-add-milestone>＋ Add</button></div><p class="lg-muted">A goal becomes easier when you can see the next milestone.</p><div class="lg-roadmap">'+(g.milestones.map((m,i)=>'<label class="lg-roadmap-row"><input type="checkbox" data-milestone="'+esc(m.id)+'" '+(m.done?'checked':'')+'><span class="lg-step-no">'+String(i+1).padStart(2,'0')+'</span><span class="lg-step-copy"><strong>'+esc(m.title)+'</strong><small>'+(m.done?'Completed':'Milestone')+'</small></span><button type="button" data-remove-milestone="'+esc(m.id)+'">×</button></label>').join('')||'<div class="lg-empty"><span>⌁</span><h3>Your roadmap starts here</h3><p>Add milestones that mark meaningful progress.</p></div>')+'</div><button class="lg-outline-wide" data-add-milestone>＋ Add milestone</button></section><section class="lg-panel"><div class="lg-panel-head"><h3>Projects / subgoals</h3><button data-add-project>＋ Add</button></div>'+(g.subgoals.map((x,i)=>'<div class="lg-project-row">◇ '+esc(typeof x==='string'?x:x.title)+'<button data-remove-project="'+i+'">×</button></div>').join('')||'<p class="lg-muted">Group related work into smaller projects.</p>')+'</section>';
    if(tab==='tasks')body='<section class="lg-panel"><div class="lg-panel-head"><div><span class="lg-eyebrow">MAKE IT HAPPEN</span><h3>Goal tasks</h3></div><button data-add-task>＋ Add task</button></div>'+(linked.map(t=>'<label class="lg-task-row '+(t.done?'done':'')+'"><input type="checkbox" data-task="'+esc(t.id)+'" '+(t.done?'checked':'')+'><span>'+esc(t.title)+'</span><small>'+(t.date?esc(t.date):'No date')+'</small></label>').join('')||'<div class="lg-empty"><span>↗</span><h3>No tasks linked yet</h3><p>Add small actions that move this goal forward.</p></div>')+'<button class="lg-outline-wide" data-add-task>＋ Add a task</button></section>';
    root.innerHTML='<div class="goals-top"><button class="back-btn" data-goals-back>←</button><div><p class="eyebrow">'+esc(g.area||'GOAL')+'</p><h2>'+esc(g.title)+'</h2></div><button class="goals-menu" data-goal-menu>⋮</button></div><div class="goals-scroll"><div class="lg-shell"><header class="lg-detail-hero" style="--lg-accent:'+safeColor(g.color)+'">'+(safeBanner(g.banner)?'<img class="lg-detail-cover" src="'+safeBanner(g.banner)+'" style="object-position:'+safePosition(g.bannerPosition)+'" alt="Goal cover">':'')+'<div class="lg-detail-icon">'+esc(g.icon||'✦')+'</div><span class="lg-eyebrow">'+esc(g.area||'Personal')+' · '+esc(g.impact||'')+'</span><h2>'+esc(g.title)+'</h2><p>'+esc(remaining(g))+'</p><button class="lg-more" data-complete>'+(g.done?'Reopen goal':'Mark complete')+'</button></header>'+nav+body+'</div></div>';
    root.querySelector('[data-goals-back]').addEventListener('click',renderHome);
    root.querySelectorAll('[data-tab]').forEach(b=>b.addEventListener('click',()=>renderDetail(g,b.dataset.tab)));
    root.querySelector('[data-complete]').addEventListener('click',()=>{g.done=!g.done;g.progress=g.done?100:Math.min(99,pct(g));save();renderDetail(g,'overview')});
    root.querySelector('[data-goal-menu]').addEventListener('click',()=>{if(confirm('Delete this goal? Its linked tasks will also be removed.')){goals=goals.filter(x=>x.id!==g.id);tasks=tasks.filter(t=>t.goalId!==g.id);save();renderHome()}});
    root.querySelector('[data-progress]')?.addEventListener('click',()=>{const v=prompt('Set progress from 0 to 100',String(pct(g)));if(v===null||v.trim()===''||!Number.isFinite(Number(v)))return;g.progress=Math.max(0,Math.min(100,Number(v)));g.done=g.progress===100;g.progressHistory.push({date:today(),value:g.progress});save();renderDetail(g,'overview')});
    root.querySelectorAll('[data-add-milestone]').forEach(b=>b.addEventListener('click',()=>{const v=prompt('Milestone name');if(!v?.trim())return;g.milestones.push({id:uid(),title:v.trim(),done:false});save();renderDetail(g,'roadmap')}));
    root.querySelectorAll('[data-milestone]').forEach(el=>el.addEventListener('change',()=>{const m=g.milestones.find(x=>x.id===el.dataset.milestone);if(!m)return;m.done=el.checked;const total=g.milestones.length,complete=g.milestones.filter(x=>x.done).length;if(total){g.progress=Math.round(complete/total*100);g.progressHistory.push({date:today(),value:g.progress});g.done=g.progress===100}save();renderDetail(g,'roadmap')}));
    root.querySelectorAll('[data-remove-milestone]').forEach(b=>b.addEventListener('click',()=>{g.milestones=g.milestones.filter(m=>m.id!==b.dataset.removeMilestone);save();renderDetail(g,'roadmap')}));
    root.querySelector('[data-add-project]')?.addEventListener('click',()=>{const v=prompt('Project or subgoal name');if(!v?.trim())return;g.subgoals.push(v.trim());save();renderDetail(g,'roadmap')});
    root.querySelectorAll('[data-remove-project]').forEach(b=>b.addEventListener('click',()=>{g.subgoals.splice(Number(b.dataset.removeProject),1);save();renderDetail(g,'roadmap')}));
    root.querySelectorAll('[data-add-task]').forEach(b=>b.addEventListener('click',()=>openGoalTaskComposer(g)));
    root.querySelectorAll('[data-task]').forEach(el=>el.addEventListener('change',()=>{const t=linked.find(x=>x.id===el.dataset.task);if(!t)return;t.done=el.checked;save();renderDetail(g,'tasks')}));
  }
  window.ShytphoneGoals={open,close,back};
})();