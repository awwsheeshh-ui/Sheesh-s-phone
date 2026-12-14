(() => {
  'use strict';
  const root=document.getElementById('goalsView');
  if(!root)return;
  const rootAnchor=document.createComment?.('goals-app-anchor')||null;if(rootAnchor)root.parentNode?.insertBefore(rootAnchor,root);
  let embedded=false;
  const tg=window.Telegram?.WebApp;
  const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);
  /* Ids arrive from three places: this build (strings), older builds and the
     Goals cloud function (numbers), and Lyf Pro's migration (strings). Every
     lookup used to compare them with ===, so a single numeric id from the
     cloud made that goal impossible to open, edit or delete. Ids are strings
     everywhere now, and the API also compares loosely for outside callers. */
  const sid=v=>v==null?'':String(v);
  const sameId=(a,b)=>sid(a)===sid(b);
  function normalizeIds(list){
    return (Array.isArray(list)?list:[]).map(g=>{
      const out={...g,id:sid(g.id)||uid()};
      out.milestones=(g.milestones||[]).map(m=>({...m,id:sid(m.id)||uid()}));
      out.subgoals=(g.subgoals||[]).map(x=>({...x,id:sid(x.id)||uid(),parentId:sid(x.parentId)}));
      return out;
    });
  }
  /* Records saved by builds before the id fix can be missing an id entirely, and a
     double-tapped Save used to create several identical copies. Repair on read so
     nothing is lost: every goal gets an id (so it opens), and copies that are
     indistinguishable - same text, colour and creation window, with no children or
     history of their own - collapse into the first one. A genuinely separate goal
     always has its own timestamp or its own work attached, so it survives. */
  const goalSignature = g => JSON.stringify([String(g.title || ''), String(g.why || ''), String(g.area || ''), String(g.impact || ''), String(g.startDate || ''), String(g.targetDate || ''), String(g.color || ''), (g.milestones || []).length, (g.subgoals || []).length, (g.achievements || []).length, (g.progressHistory || []).length]);
  function repairGoals(list, taskList){
    const out = [], bySignature = new Map();
    for (const raw of Array.isArray(list) ? list : []) {
      const g = { ...raw };
      if (!g.id) g.id = String(uid());
      const hasWork = !!g.progressSourceMode || !!g.done || Number(g.progress) > 0 || (taskList || []).some(t => sameId(t.goalId, g.id));
      const key = goalSignature(g) + '|' + Math.round((Number(g.created) || 0) / 5000);
      if (!hasWork && bySignature.has(key)) continue;
      if (!hasWork) bySignature.set(key, g);
      out.push(g);
    }
    return { goals: out, changed: out.length !== (Array.isArray(list) ? list.length : 0) };
  }
  function normalizeTaskIds(list){
    return (Array.isArray(list)?list:[]).map(t=>({...t,id:sid(t.id)||uid(),goalId:sid(t.goalId),subgoalId:sid(t.subgoalId),todoId:sid(t.todoId)}));
  }
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const userId=Number(tg?.initDataUnsafe?.user?.id)||0;
  const prefix=userId?'shytphone:user:'+userId+':':'shytphone:guest:';
  const key=prefix+'shytphone-goals-v1';
  const legacyKey=prefix+'shytphone-shyt-lyf-v1';
  const read=(k,fallback)=>{try{return JSON.parse(localStorage.getItem(k))??fallback}catch(_){return fallback}};
  const today=()=>new Date().toLocaleDateString('en-CA');
  const areas=['Work & Career','Health','Personal development','Academic','Custom'];
  const areaIcons={'Work & Career':'<svg class="lg-area-ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="7" width="18" height="13" rx="2.6"/><path d="M9 7V5.4A1.4 1.4 0 0 1 10.4 4h3.2A1.4 1.4 0 0 1 15 5.4V7M3 12.4h18"/></svg>','Health':'<svg class="lg-area-ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20.2 4.8 13a4.4 4.4 0 0 1 6.2-6.2l1 1 1-1A4.4 4.4 0 0 1 19.2 13z"/></svg>','Personal development':'<svg class="lg-area-ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.4 14 9l5.6 2-5.6 2-2 5.6-2-5.6L4.4 11 10 9z"/><path d="M18.6 16.6l.8 2.4 2.4.8-2.4.8-.8 2.4-.8-2.4-2.4-.8 2.4-.8z"/></svg>','Academic':'<svg class="lg-area-ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M2.6 9.2 12 4.6l9.4 4.6L12 13.8z"/><path d="M6.4 11.4v4.2c0 1.6 2.5 2.9 5.6 2.9s5.6-1.3 5.6-2.9v-4.2M20.8 10v4.6"/></svg>','Custom':'<svg class="lg-area-ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="7.4"/><path d="M12 8.6v6.8M8.6 12h6.8"/></svg>'};
  const colors=['#8b7cf6','#e879a8','#f08b62','#e5b85c','#62b99b','#5ba9d8','#9b91d1','#d47777','#7d9a83'];
  const icons=['✦','◎','↗','◈','♡','⌁','⌂','✧','☼','⌘','△','◇','⚕','★','♧','☘'];
  const legacy=read(legacyKey,{});
  let goals=read(key,null);
  if(!Array.isArray(goals)){
    goals=Array.isArray(legacy.goals)?legacy.goals.map(g=>({...g,progressHistory:Array.isArray(g.progressHistory)?g.progressHistory:[]})):[];
    localStorage.setItem(key,JSON.stringify(goals));
  }
  goals=normalizeIds(goals);
  let tasks=read(prefix+'shytphone-goal-tasks-v1',null);
  if(!Array.isArray(tasks)){tasks=Array.isArray(legacy.plan)?legacy.plan.filter(t=>t.goalId).map(t=>({id:t.id||uid(),title:t.title||'Untitled task',date:t.date||'',done:!!t.done,goalId:t.goalId})):[];localStorage.setItem(prefix+'shytphone-goal-tasks-v1',JSON.stringify(tasks));}
  tasks=normalizeTaskIds(tasks);
  { const repaired=repairGoals(goals,tasks); goals=repaired.goals; if(repaired.changed){try{localStorage.setItem(key,JSON.stringify(goals))}catch(_){}} }
  let selectedArea='';
  let currentGoal=null;
  let currentTab='overview';
  const expandedTasks=new Set();
  function updateTaskCompletion(t){
    if(Array.isArray(t.subtasks)&&t.subtasks.length)t.done=t.subtasks.every(sub=>!!sub.done);
    if(t.todoId)todoApi()?.update(t.todoId,{completed:!!t.done,subtasks:(t.subtasks||[]).map(sub=>({text:sub.title,done:!!sub.done}))});
  }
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
  const goalsReadyWaiters=[];
  function settleGoalsReady(ok){for(const done of goalsReadyWaiters.splice(0))try{done(!!ok)}catch(_){}}
  function loadGoals(done){
    if(syncLoaded){flushGoals();done?.(!syncConflict);return}
    if(done)goalsReadyWaiters.push(done);
    if(syncLoading)return;
    if(!tg?.Serverless?.call){settleGoalsReady(true);return}
    syncLoading=true;
    callGoals({action:'load'},(error,result)=>{
      syncLoading=false;
      if(error||!Array.isArray(result?.goals)||!Array.isArray(result?.tasks)||!Number.isSafeInteger(result?.revision)){console.warn('Goals load failed',error||result);settleGoalsReady(false);return}
      syncLoaded=true;
      if(syncDirty){
        if(syncRevision!==result.revision){warnConflict();settleGoalsReady(false);return}
        flushGoals();settleGoalsReady(true);return;
      }
      if(root.querySelector('[data-goals-back]')){syncLoaded=false;settleGoalsReady(false);return}
      syncRevision=result.revision;
      tasks=normalizeTaskIds(result.tasks);({goals}=repairGoals(normalizeIds(result.goals),tasks));goalEventSnapshot=new Map(goals.map(g=>[g.id,{progress:Number(g.progress)||0,done:!!g.done,milestones:new Map((g.milestones||[]).map(m=>[m.id,!!m.done]))}]));
      localStorage.setItem(key,JSON.stringify(goals));localStorage.setItem(prefix+'shytphone-goal-tasks-v1',JSON.stringify(tasks));persistSync();
      if(!root.classList.contains('hidden')&&!root.querySelector('[data-goals-back]'))renderHome();
      settleGoalsReady(true);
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
  let goalEventSnapshot=new Map(goals.map(g=>[g.id,{progress:Number(g.progress)||0,done:!!g.done,milestones:new Map((g.milestones||[]).map(m=>[m.id,!!m.done]))}]));
  function publishGoalChanges(){
    for(const g of goals){const previous=goalEventSnapshot.get(g.id);if(!previous)continue;const progress=Number(g.progress)||0;
      if(progress!==previous.progress)window.RumiIntegration?.publish?.('goal.progress_updated',{goal:{id:g.id,title:g.title,progress,targetDate:g.targetDate||''},previousProgress:previous.progress},'goals');
      for(const m of g.milestones||[])if(m.done&&!previous.milestones.get(m.id))window.RumiIntegration?.publish?.('goal.milestone_reached',{goal:{id:g.id,title:g.title,progress},milestone:{id:m.id,title:m.title}},'goals');
    }
    goalEventSnapshot=new Map(goals.map(g=>[g.id,{progress:Number(g.progress)||0,done:!!g.done,milestones:new Map((g.milestones||[]).map(m=>[m.id,!!m.done]))}]));
  }
  function rebuildGoalContributions(){
    for(const g of goals){
      const previous=g.progressSources||{},sources={};
      for(const m of g.milestones||[])sources['milestone:'+m.id]={ref:'milestone:'+m.id,title:m.title,done:!!m.done};
      const linked=goalTasks(g),bySubgoal=new Map();for(const t of linked)if(t.subgoalId)bySubgoal.set(t.subgoalId,[...(bySubgoal.get(t.subgoalId)||[]),t]);
      const children=new Map();for(const sg of g.subgoals||[])children.set(sg.parentId||'', [...(children.get(sg.parentId||'')||[]),sg]);
      const subgoalDone=(sg,seen=new Set())=>{if(seen.has(sg.id))return !!sg.done;seen.add(sg.id);const child=(children.get(sg.id)||[]),tasksFor=bySubgoal.get(sg.id)||[];const units=[...child.map(x=>subgoalDone(x,new Set(seen))),...tasksFor.map(x=>!!x.done)];return units.length?units.every(Boolean):!!sg.done};
      for(const sg of g.subgoals||[])if(!sg.parentId)sources['subgoal:'+sg.id]={ref:'subgoal:'+sg.id,title:sg.title,done:subgoalDone(sg)};
      for(const t of linked)if(!t.subgoalId)sources['goal-task:'+t.id]={ref:'goal-task:'+t.id,title:t.title,done:!!t.done};
      for(const [ref,source] of Object.entries(previous))if(ref.startsWith('tracker:'))sources[ref]=source;
      const entries=Object.values(sources),prior=Number(g.progress)||0,wasMode=!!g.progressSourceMode;
      g.progressSources=sources;
      if(entries.length){g.progressSourceMode=true;g.progress=Math.round(entries.filter(x=>x.done).length/entries.length*100);g.done=g.progress===100}
      else if(wasMode){g.progressSourceMode=true;g.progress=0;g.done=false}
      // Keep legacy/manual progress if no measurable record units exist yet.
      if(g.progress!==prior&&g.progressHistory)g.progressHistory.push({date:today(),value:g.progress});
      g.achievements=Array.isArray(g.achievements)?g.achievements:[];
      for(const [ref,source] of Object.entries(sources))if(source.done&&!previous[ref])recordAchievement(g,'complete:'+ref,'Completed '+source.title,ref.split(':')[0]+'-completion');
    }
  }
  const save=()=>{
    for(const g of goals)if(!g.id)g.id=String(uid());
    rebuildGoalContributions();
    publishGoalChanges();
    localStorage.setItem(key,JSON.stringify(goals));localStorage.setItem(prefix+'shytphone-goal-tasks-v1',JSON.stringify(tasks));
    syncDirty=true;syncGeneration++;persistSync();
    if(syncTimer)clearTimeout(syncTimer);syncTimer=setTimeout(flushGoals,500);
  };
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')flushGoals()});
  window.addEventListener('pagehide',flushGoals);
  window.addEventListener('load',()=>{window.RumiIntegration?.subscribe?.(event=>{if(!['task.completed','task.updated','task.created'].includes(event?.type))return;const todo=event.payload?.task;if(!todo?.id)return;let changed=false;for(const task of tasks)if(task.todoId===todo.id){const next=!!todo.completed;if(task.done!==next){task.done=next;task.subtasks=(todo.subtasks||task.subtasks||[]).map(x=>({id:x.id||uid(),title:x.text||x.title,done:!!x.done}));changed=true}}if(changed){save();if(currentGoal&&goalTasks(currentGoal).some(t=>t.todoId===todo.id))renderDetail(currentGoal,currentTab)}})});
  const safeColor=value=>/^#[0-9a-f]{3,8}$/i.test(String(value||''))?value:colors[0];
  const safePosition=value=>/^(?:100|\d{1,2})% (?:100|\d{1,2})%$/.test(String(value||''))?value:'50% 50%';
  const safeBanner=value=>/^data:image\/(?:png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(String(value||''))?value:'';
  const pct=g=>Math.max(0,Math.min(100,Number(g.progress)||0));
  function refreshProgress(g){
    if(g.progressSourceMode){const sources=Object.values(g.progressSources||{});g.progress=sources.length?Math.round(sources.filter(s=>s.done).length/sources.length*100):0;g.done=g.progress===100;return}
    const units=[...(g.milestones||[]),...(g.subgoals||[]),...goalTasks(g)];
    if(units.length){g.progress=Math.round(units.filter(x=>x.done).length/units.length*100);g.done=g.progress===100}
  }
  function replaceProgressSources(goalId, sources){
    const g=goals.find(x=>sameId(x.id,goalId));if(!g)return {ok:false,error:'not_found'};
    const previous={...(g.progressSources||{})},next=Object.fromEntries(Object.entries(previous).filter(([ref])=>!ref.startsWith('tracker:')));
    for(const source of Array.isArray(sources)?sources:[]){const ref=String(source?.ref||'').slice(0,200);if(ref)next[ref]={ref,title:String(source.title||'Tracker activity').slice(0,140),done:!!source.done}}
    if(g.progressSourceMode&&JSON.stringify(previous)===JSON.stringify(next))return {ok:true,changed:false,progress:pct(g)};
    if((Array.isArray(sources)&&sources.length)||g.progressSourceMode)g.progressSourceMode=true;g.progressSources=next;g.achievements=Array.isArray(g.achievements)?g.achievements:[];
    for(const [ref,source] of Object.entries(next))if(source.done&&!previous[ref]&&!g.achievements.some(a=>a.id==='complete:'+ref))g.achievements.push({id:'complete:'+ref,title:'Completed '+source.title,sourceRef:ref,at:new Date().toISOString(),kind:'tracker-completion'});
    refreshProgress(g);save();return {ok:true,changed:true,progress:pct(g)};
  }
  const dateLabel=s=>s?new Date(s+'T12:00:00').toLocaleDateString([],{month:'short',day:'numeric',year:'numeric'}):'Not set';
  const remaining=g=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(String(g.targetDate||'')))return 'No deadline';const date=new Date(g.targetDate+'T12:00:00'),now=new Date();if(!Number.isFinite(date.getTime()))return 'No deadline';const n=Math.round((Date.UTC(date.getFullYear(),date.getMonth(),date.getDate())-Date.UTC(now.getFullYear(),now.getMonth(),now.getDate()))/86400000);return n<0?'Overdue':n===0?'Due today':n===1?'1 day left':n+' days left'};
  const goalTasks=g=>tasks.filter(t=>t.goalId===g.id);
  const todoApi=()=>window.ShytphoneTodos;
  window.ShytphoneGoals={open,close,back,renderInto(container){if(!container)return;embedded=true;container.replaceChildren(root);root.classList.remove('hidden');renderHome();loadGoals()},unmountEmbedded(){if(!embedded)return;embedded=false;root.classList.add('hidden');rootAnchor.parentNode?.insertBefore(root,rootAnchor.nextSibling)},list:()=>goals.map(g=>({id:g.id,title:g.title})),createFromRumi:(partial,requestId)=>{const key=String(requestId||'').slice(0,100);if(!key)return {ok:false,error:'request_id_required'};const existing=goals.find(g=>g.rumiRequestId===key);if(existing)return {ok:true,created:false,goal:{id:existing.id,title:existing.title}};const title=String(partial?.title||'').trim().slice(0,140);if(!title)return {ok:false,error:'title_required'};const g={id:uid(),title,why:'',area:'Personal development',impact:'High',startDate:'',targetDate:String(partial?.targetDate||''),icon:'',banner:'',bannerPosition:50,color:'#8b5cf6',progress:0,done:false,created:Date.now(),milestones:[],subgoals:[],progressHistory:[],metric:null,rumiRequestId:key,createdBy:'rumi'};goals.unshift(g);save();return {ok:true,created:true,goal:{id:g.id,title:g.title}}},removeFromRumi:(id)=>{const g=goals.find(x=>sameId(x.id,id));if(!g)return {ok:false,error:'not_found'};const snapshot=JSON.parse(JSON.stringify(g));goals=goals.filter(x=>!sameId(x.id,id));save();return {ok:true,goal:snapshot}},setProgressFromRumi:(id,progress)=>{const g=goals.find(x=>sameId(x.id,id));if(!g)return {ok:false,error:'not_found'};const previous=Number(g.progress)||0;if(g.progressSourceMode)return {ok:true,previous,progress:g.progress};g.progress=Math.max(0,Math.min(100,Math.round(Number(progress)||0)));save();return {ok:true,previous,progress:g.progress}},replaceProgressSources,progressModel:'Tracker-linked sources use equal weight; duplicate stable source references collapse, and reopening changes their state rather than adding progress. If no sources have been synced yet, existing manual/legacy progress remains unchanged.',dailySnapshot:()=>goals.map(g=>({id:g.id,title:g.title,progress:Number(g.progress)||0,targetDate:g.targetDate||'',done:!!g.done,milestones:(g.milestones||[]).map(m=>({id:m.id,title:m.title,done:!!m.done}))})),linkHabit:(habitId,goalId,title,done)=>{const id='habit:'+habitId;let task=tasks.find(t=>t.habitId===habitId);if(!goalId){tasks=tasks.filter(t=>t.habitId!==habitId);save();return}if(!task){task={id,habitId,title:'Habit: '+title,goalId,done:!!done,subtasks:[],date:''};tasks.unshift(task)}else{task.title='Habit: '+title;task.goalId=goalId;task.done=!!done}save()},linkTodo:(todoId,goalId)=>{const todo=todoApi()?.list?.().find(t=>t.id===todoId);tasks=tasks.filter(t=>t.todoId!==todoId);if(todo&&goalId)tasks.unshift({id:todoId,todoId,title:todo.title,description:todo.notes||'',date:todo.due||'',done:!!todo.completed,goalId,subtasks:(todo.subtasks||[]).map(x=>({id:x.id||uid(),title:x.text||x.title,done:!!x.done}))});save()}};
  function open(){renderHome();root.classList.remove('hidden');loadGoals();try{tg?.BackButton?.show()}catch(_){}}
  function back(){
    const overlay=root.querySelector('.lg-task-backdrop');
    if(overlay){overlay.remove();return true}
    const button=root.querySelector('[data-goals-back]');
    if(button){button.click();return true}
    return false;
  }
  function close(){if(embedded){window.ShytphoneGoals.unmountEmbedded();window.ShytphoneLyf?.showTab('todo')}else root.classList.add('hidden')}
  function renderHome(){
    currentGoal=null;
    const active=goals.filter(g=>!g.done),completed=goals.filter(g=>g.done);
    root.innerHTML='<div class="goals-top"><button class="back-btn" data-goals-close>←</button><div></div></div><div class="goals-scroll">'+(syncConflict?'<button class="sync-conflict" data-goals-resolve>Resolve Goals sync conflict</button>':'')+(localStorage.getItem(syncBackupKey)?'<button class="sync-conflict" data-goals-backup>Download Goals conflict backup</button>':'')+'<header class="lg-head"><div><span class="lg-eyebrow">MAKE YOUR DAYS COUNT</span><h2>My goals<span>.</span></h2><p>Small steps. A life that feels like yours.</p></div><button class="lg-add" data-goal-create aria-label="Create goal">＋</button></header><div class="lg-summary"><div><strong>'+active.length+'</strong><span>Active</span></div><div><strong>'+completed.length+'</strong><span>Completed</span></div><div><strong>'+(goals.length?Math.round(goals.reduce((n,g)=>n+pct(g),0)/goals.length):0)+'%</strong><span>Average progress</span></div></div><div class="lg-toolbar"><select id="lgFilter" aria-label="Filter goals"><option value="active">Active goals</option><option value="all">All goals</option><option value="completed">Completed</option></select></div><div class="lg-section-title"><span>'+goals.length+' total</span></div><div id="lgGoalList"></div></div>';
    const list=root.querySelector('#lgGoalList');
    const card=g=>'<article class="lg-card" style="--lg-accent:'+safeColor(g.color)+'"><button class="lg-card-main" data-goal-open="'+esc(g.id)+'"><span class="lg-icon">'+(safeBanner(g.banner)?'<img src="'+safeBanner(g.banner)+'" alt="" style="object-position:'+safePosition(g.bannerPosition)+'">':esc(g.icon||'✦'))+'</span><span class="lg-card-copy"><strong>'+esc(g.title)+'</strong><span class="lg-card-meta"><span class="lg-card-progress"><span class="lg-track" role="progressbar" aria-label="Goal progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+pct(g)+'"><i style="width:'+pct(g)+'%"></i></span><span>'+pct(g)+'%</span></span><span class="lg-card-impact">⚡ '+esc(g.impact||'No impact set')+'</span><span class="lg-card-deadline">'+esc(remaining(g))+'</span></span></span></button></article>';
    const filter=()=>{const f=root.querySelector('#lgFilter')?.value||'active';const found=goals.filter(g=>f==='all'||(f==='completed'?g.done:!g.done));list.innerHTML=found.length?found.map(card).join(''):'<div class="lg-empty"><span>✧</span><h3>'+(goals.length?'No matching goals':'Nothing on the horizon yet.')+'</h3><p>'+(goals.length?'Try another filter.':'Choose something that matters to you. We’ll turn it into a clear plan.')+'</p><button data-goal-create>＋ Create a goal</button></div>';bind()};
    const bind=()=>{root.querySelectorAll('[data-goal-open]').forEach(b=>b.addEventListener('click',()=>renderDetail(goals.find(g=>g.id===b.dataset.goalOpen),'overview')));root.querySelectorAll('[data-goal-create]').forEach(b=>b.addEventListener('click',renderAreaPicker))};
    root.querySelector('#lgFilter').addEventListener('change',filter);
    root.querySelector('[data-goals-close]').addEventListener('click',()=>{if(embedded)close();else document.getElementById('navHome')?.click()});
    root.querySelector('[data-goals-resolve]')?.addEventListener('click',resolveGoalsConflict);
    root.querySelector('[data-goals-backup]')?.addEventListener('click',()=>{const data=localStorage.getItem(syncBackupKey);if(!data)return;if(window.SheeshPlatform?.exportDocument){window.SheeshPlatform.exportDocument('shytphone-goals-backup.json',data,'application/json');return;}const url=URL.createObjectURL(new Blob([data],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='shytphone-goals-backup.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)});
    filter();
  }
  function renderAreaPicker(){
    root.innerHTML='<div class="goals-top"><button class="back-btn" data-goals-back>←</button><div><p class="eyebrow">NEW GOAL</p><h2>Select life area</h2></div><button class="goals-skip" data-area-skip>Skip</button></div><div class="goals-scroll"><div class="lg-area-list">'+areas.map(a=>'<button class="lg-area-option" data-area="'+esc(a)+'"><span>'+areaIcons[a]+'</span>'+esc(a)+'<b>›</b></button>').join('')+'</div></div>';
    root.querySelector('[data-goals-back]').addEventListener('click',renderHome);
    root.querySelectorAll('[data-area]').forEach(b=>b.addEventListener('click',()=>{selectedArea=b.dataset.area;renderCreate()}));
    root.querySelector('[data-area-skip]').addEventListener('click',()=>{selectedArea='Personal development';renderCreate()});
  }
  function renderCreate(){
    const startDate=today();
    const names=['Lavender','Rose','Coral','Gold','Mint','Blue','Lilac','Blush','Sage'];
    let bannerData='',bannerPosition='50% 50%',chosenIcon='✦',visualMode='icon',chosenColor=colors[0];
    root.innerHTML='<div class="goals-top"><button class="back-btn" data-goals-back>←</button><div><p class="eyebrow">NEW GOAL</p><h2>Create goal</h2></div><button class="goals-save" form="lgCreateForm" aria-label="Save goal">✓</button></div><div class="goals-scroll"><form id="lgCreateForm" class="lg-form lg-clean-form"><div class="lg-art-picker"><button type="button" id="lgArtButton" class="lg-art-button"><span id="lgArtPreview">✦</span><small>Choose artwork</small></button><input type="file" id="lgBannerFile" accept="image/*" hidden><div class="lg-art-options hidden" id="lgArtOptions"><button type="button" data-art-mode="icon">Choose logo</button><button type="button" data-art-mode="image">Upload image</button></div><div id="lgIconGrid" class="lg-icon-grid hidden">'+icons.map(x=>'<button type="button" data-goal-icon="'+esc(x)+'">'+esc(x)+'</button>').join('')+'</div><div id="lgBannerPreview" class="lg-banner-preview hidden"><div class="lg-crop-frame"><img alt="Artwork preview"></div><div class="lg-crop-tools"><label>Horizontal<input id="lgCropX" type="range" min="0" max="100" value="50"></label><label>Vertical<input id="lgCropY" type="range" min="0" max="100" value="50"></label></div><button type="button" id="lgBannerRemove">Remove image</button></div></div><input name="title" maxlength="120" required placeholder="Goal name"><textarea name="why" rows="2" placeholder="Why does this goal matter? (optional)"></textarea><div class="lg-clean-row"><span>Impact</span><div class="lg-impact-options">'+['Low','Medium','High'].map(x=>'<button type="button" data-impact="'+x+'" class="'+(x==='High'?'selected':'')+'">'+x+'</button>').join('')+'</div><input type="hidden" name="impact" value="High"></div><div class="lg-clean-dates"><label>Start date<input name="startDate" type="date" value="'+startDate+'"></label><label>Deadline<input name="targetDate" type="date"></label></div><div class="lg-clean-colors"><span>Goal colour</span><div class="lg-color-palette">'+colors.map((c,i)=>'<button type="button" data-goal-color="'+c+'" aria-label="'+names[i]+'" title="'+names[i]+'" class="'+(i===0?'selected':'')+'" style="--swatch:'+c+'"></button>').join('')+'</div></div><label class="lg-clean-area">Life area<select name="area">'+areas.map(a=>'<option '+(a===selectedArea?'selected':'')+'>'+esc(a)+'</option>').join('')+'</select></label><label class="lg-custom-area" hidden>Custom life area<input name="customArea" maxlength="80" placeholder="Name your life area"></label><button class="lg-submit" type="submit">Create goal</button></form></div>';
    root.querySelector('[data-goals-back]').addEventListener('click',renderAreaPicker);
    const areaSelect=root.querySelector('[name=area]'),customArea=root.querySelector('[name=customArea]'),customLabel=root.querySelector('.lg-custom-area');
    const updateCustomArea=()=>{const custom=areaSelect.value==='Custom';customLabel.hidden=!custom;customArea.required=custom};
    areaSelect.addEventListener('change',updateCustomArea);customArea.addEventListener('input',()=>customArea.setCustomValidity(''));updateCustomArea();
    const artOptions=root.querySelector('#lgArtOptions'),iconGrid=root.querySelector('#lgIconGrid'),preview=root.querySelector('#lgBannerPreview'),artPreview=root.querySelector('#lgArtPreview');
    root.querySelector('#lgArtButton').addEventListener('click',()=>artOptions.classList.toggle('hidden'));
    root.querySelectorAll('[data-art-mode]').forEach(b=>b.addEventListener('click',()=>{artOptions.classList.add('hidden');if(b.dataset.artMode==='icon'){visualMode='icon';bannerData='';preview.classList.add('hidden');root.querySelector('#lgBannerFile').value='';iconGrid.classList.remove('hidden');artPreview.textContent=chosenIcon;artPreview.style.backgroundImage='none'}else{visualMode='image';iconGrid.classList.add('hidden');root.querySelector('#lgBannerFile').click()}}));
    root.querySelectorAll('[data-goal-icon]').forEach(b=>b.addEventListener('click',()=>{chosenIcon=b.dataset.goalIcon;visualMode='icon';bannerData='';preview.classList.add('hidden');artPreview.textContent=chosenIcon;artPreview.style.backgroundImage='none';iconGrid.classList.add('hidden')}));
    root.querySelector('#lgBannerFile').addEventListener('change',e=>{const file=e.target.files?.[0];if(!file)return;if(!file.type.startsWith('image/'))return alert('Choose an image file.');const reader=new FileReader();reader.onload=()=>{const img=new Image();img.onload=()=>{const scale=Math.min(1,1200/Math.max(img.width,img.height)),canvas=document.createElement('canvas');canvas.width=Math.round(img.width*scale);canvas.height=Math.round(img.height*scale);canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);bannerData=canvas.toDataURL('image/jpeg',.76);visualMode='image';preview.querySelector('img').src=bannerData;preview.classList.remove('hidden');iconGrid.classList.add('hidden');artPreview.innerHTML='<img src="'+bannerData+'" alt="">'};img.src=reader.result};reader.readAsDataURL(file)});
    ['#lgCropX','#lgCropY'].forEach(sel=>root.querySelector(sel).addEventListener('input',()=>{bannerPosition=root.querySelector('#lgCropX').value+'% '+root.querySelector('#lgCropY').value+'%';preview.querySelector('img').style.objectPosition=bannerPosition}));
    root.querySelector('#lgBannerRemove').addEventListener('click',()=>{bannerData='';visualMode='icon';preview.classList.add('hidden');root.querySelector('#lgBannerFile').value='';artPreview.textContent=chosenIcon;artPreview.querySelector('img')?.remove()});
    root.querySelectorAll('[data-impact]').forEach(b=>b.addEventListener('click',()=>{root.querySelectorAll('[data-impact]').forEach(x=>x.classList.toggle('selected',x===b));root.querySelector('[name="impact"]').value=b.dataset.impact}));
    root.querySelectorAll('[data-goal-color]').forEach(b=>b.addEventListener('click',()=>{chosenColor=b.dataset.goalColor;root.querySelectorAll('[data-goal-color]').forEach(x=>x.classList.toggle('selected',x===b))}));
    root.querySelector('#lgCreateForm').addEventListener('submit',e=>{e.preventDefault();const d=new FormData(e.currentTarget),title=String(d.get('title')||'').trim();if(!title)return;if(d.get('area')==='Custom'&&!String(d.get('customArea')||'').trim()){customArea.setCustomValidity('Enter a life area');customArea.reportValidity();return}const g={id:uid(),title,why:String(d.get('why')||'').trim(),area:String(d.get('area')==='Custom'?d.get('customArea')||'':d.get('area')||selectedArea||'Personal development').trim(),impact:String(d.get('impact')||'High'),startDate:String(d.get('startDate')||''),targetDate:String(d.get('targetDate')||''),icon:visualMode==='icon'?chosenIcon:'',banner:visualMode==='image'?bannerData:'',bannerPosition,color:chosenColor,progress:0,done:false,created:Date.now(),milestones:[],subgoals:[],progressHistory:[],metric:null};goals.unshift(g);save();renderDetail(g,'overview')});
  }
  function milestoneRows(g){
    return g.milestones.map((m,i)=>'<div class="lg-roadmap-row '+(m.done?'completed':'')+'"><input type="checkbox" data-milestone="'+esc(m.id)+'" '+(m.done?'checked':'')+' aria-label="Complete '+esc(m.title)+'"><span class="lg-step-no">'+(i+1)+'</span><span class="lg-step-copy"><strong>'+esc(m.title)+'</strong><small>'+(m.done?'Completed':m.date?'Due '+dateLabel(m.date):'Milestone')+'</small></span><button type="button" data-edit-milestone="'+esc(m.id)+'" aria-label="Edit milestone">'+gicon('rename','lg-ic lg-step-ic')+'</button><button type="button" data-remove-milestone="'+esc(m.id)+'" aria-label="Remove milestone">'+gicon('delete','lg-ic lg-step-ic lg-step-remove')+'</button></div>').join('')||'<p class="lg-muted">Add a milestone when you are ready.</p>';
  }
  function updateMilestoneProgress(g,refresh){
    const total=g.milestones.length,complete=g.milestones.filter(x=>x.done).length;
    if(total){g.progress=Math.round(complete/total*100);g.progressHistory.push({date:today(),value:g.progress});g.done=g.progress===100}
    if(refresh)renderDetail(g,'overview');
  }
  function openMilestoneComposer(g,editing){
    const isEdit=!!editing;
    const layer=document.createElement('div');layer.className='lg-task-backdrop';
    layer.innerHTML='<form class="lg-task-composer lg-milestone-composer" aria-label="'+(isEdit?'Edit milestone':'Add milestones')+'"><div class="lg-task-head"><h3>'+(isEdit?'Edit milestone':'Build your roadmap')+'</h3><button type="button" data-milestone-close aria-label="Close">×</button></div><label for="lgMilestoneTitle">Milestone name</label><input id="lgMilestoneTitle" name="title" maxlength="140" placeholder="e.g. Finish the first prototype" autocomplete="off" value="'+esc(editing?.title||'')+'"><label for="lgMilestoneDate">Target date <span class="lg-muted">(optional)</span></label><input id="lgMilestoneDate" name="date" type="date" value="'+esc(editing?.date||'')+'"><p class="lg-milestone-hint" aria-live="polite">'+(isEdit?'Update the step in your roadmap.':'Add milestones one at a time to turn this goal into a clear path.')+'</p><div class="lg-milestone-actions">'+(isEdit?'<button type="button" data-milestone-cancel>Cancel</button>':'<button type="button" data-milestone-more>Add another</button>')+'<button type="submit">'+(isEdit?'Save changes':'Save roadmap')+'</button></div></form>';
    root.append(layer);const form=layer.querySelector('form'),input=form.elements.title,date=form.elements.date,hint=layer.querySelector('.lg-milestone-hint');let added=0;
    const close=()=>layer.remove();
    const add=()=>{const title=input.value.trim();if(!title){input.focus();return false}g.milestones.push({id:uid(),title,date:date.value,done:false});updateMilestoneProgress(g,false);save();root.querySelector('.lg-roadmap').innerHTML=milestoneRows(g);added++;hint.textContent=added+' milestone'+(added===1?'':'s')+' added to your roadmap';input.value='';date.value='';input.focus();return true};
    form.addEventListener('submit',e=>{e.preventDefault();const title=input.value.trim();if(!title){if(!isEdit&&added){close();return}input.focus();return}if(isEdit){editing.title=title;editing.date=date.value;save();close();renderDetail(g,'overview')}else if(add())close()});
    layer.querySelector('[data-milestone-more]')?.addEventListener('click',add);
    layer.querySelector('[data-milestone-cancel]')?.addEventListener('click',close);
    layer.querySelector('[data-milestone-close]').addEventListener('click',close);
    layer.addEventListener('click',e=>{if(e.target===layer)close()});input.focus();
  }

  function openTaskPicker(layer,type,form){
    layer.querySelector('.lg-picker-backdrop')?.remove();const labels={date:'Choose date',priority:'Choose priority',tag:'Add tag'};const value=type==='date'?form.elements.date.value:type==='priority'?form.elements.priority.value:form.elements.tag.value;const sheet=document.createElement('div');sheet.className='lg-picker-backdrop';
    sheet.innerHTML='<div class="lg-picker-card"><div class="lg-task-grabber"></div><div class="lg-task-head"><h3>'+labels[type]+'</h3><button type="button" data-picker-close>×</button></div>'+(type==='date'?'<input type="date" data-picker-value value="'+esc(value)+'">':type==='priority'?'<div class="lg-picker-options">'+['Normal','High','Low'].map(x=>'<button type="button" data-picker-option="'+x+'" class="'+(x===value?'selected':'')+'">'+x+'</button>').join('')+'</div>':'<input data-picker-value maxlength="40" placeholder="Add a tag" value="'+esc(value)+'">')+'<button type="button" class="lg-submit" data-picker-save>Save</button></div>';
    layer.append(sheet);let selected=value;const close=()=>sheet.remove();sheet.querySelector('[data-picker-close]').addEventListener('click',close);sheet.querySelectorAll('[data-picker-option]').forEach(b=>b.addEventListener('click',()=>{selected=b.dataset.pickerOption;sheet.querySelectorAll('[data-picker-option]').forEach(x=>x.classList.toggle('selected',x===b))}));
    sheet.querySelector('[data-picker-save]').addEventListener('click',()=>{if(type==='date')form.elements.date.value=sheet.querySelector('[data-picker-value]').value;else if(type==='priority')form.elements.priority.value=selected;else form.elements.tag.value=sheet.querySelector('[data-picker-value]').value.trim();const v=type==='date'?form.elements.date.value:type==='priority'?form.elements.priority.value:form.elements.tag.value;const chip=layer.querySelector('[data-task-'+type+']');const chipIcon=gicon(type==='date'?'calendar':type==='priority'?'bolt':'tag','lg-ic lg-chip-ic');chip.innerHTML=v?(chipIcon+'<span>'+esc(String(v))+'</span>'):(chipIcon+'<span>'+({date:'Date',priority:'Priority',tag:'Tags'}[type])+'</span>');close()});sheet.addEventListener('click',e=>{if(e.target===sheet)close()});
  }
  function openGoalTaskComposer(g){
    const layer=document.createElement('div');layer.className='lg-task-backdrop';
    layer.innerHTML='<form class="lg-task-composer lg-clean-task"><div class="lg-task-grabber"></div><div class="lg-task-head"><h3>New task</h3><button type="button" data-task-close>×</button></div><select name="existingTodo"><option value="">Create a new To-Do</option>'+(todoApi()?.list?.()||[]).filter(t=>!t.goalId).map(t=>'<option value="'+esc(t.id)+'">Link: '+esc(t.title||'Untitled')+'</option>').join('')+'</select><label class="lg-editor-field"><span>Attach to subgoal</span><select name="subgoalId"><option value="">No subgoal</option>'+(g.subgoals||[]).map(sg=>'<option value="'+esc(sg.id)+'">'+esc(sg.title)+'</option>').join('')+'</select></label><input name="title" maxlength="140" placeholder="Task name"><textarea name="description" rows="2" placeholder="Description (optional)"></textarea><div class="lg-task-meta"><button type="button" data-task-date>＋ Date</button><button type="button" data-task-priority>＋ Priority</button><button type="button" data-task-tag>＋ Tags</button></div><input type="date" name="date" hidden><select name="priority" hidden><option>Normal</option><option>High</option><option>Low</option></select><input name="tag" hidden><div class="lg-task-selected" aria-live="polite"></div><button class="lg-submit" type="submit">Create task</button></form>';
    root.append(layer);const form=layer.querySelector('form'),close=()=>layer.remove();
    layer.addEventListener('click',e=>{if(e.target===layer||e.target.closest('[data-task-close]'))close()});
    layer.querySelector('[data-task-date]').addEventListener('click',()=>openTaskPicker(layer,'date',form));
    layer.querySelector('[data-task-priority]').addEventListener('click',()=>openTaskPicker(layer,'priority',form));
    layer.querySelector('[data-task-tag]').addEventListener('click',()=>openTaskPicker(layer,'tag',form));
    form.addEventListener('submit',e=>{e.preventDefault();const d=new FormData(form),title=String(d.get('title')||'').trim(),existing=String(d.get('existingTodo')||'');if(!existing&&!title){form.elements.title.focus();return}let todo;if(existing){todo=todoApi()?.list?.().find(x=>sameId(x.id,existing));if(!todo)return;todoApi()?.update(existing,{goalId:g.id});}else{if(!title)return;todo=todoApi()?.create({title,notes:String(d.get('description')||''),due:String(d.get('date')||''),completed:false,goalId:g.id,subtasks:[]})||{id:uid(),title,done:false,goalId:g.id,subtasks:[]};}tasks.unshift({id:todo.id,todoId:todo.id,title:todo.title,description:todo.notes||'',date:todo.due||'',priority:String(d.get('priority')||'Normal'),tag:String(d.get('tag')||''),done:!!todo.completed,goalId:g.id,subgoalId:String(d.get('subgoalId')||''),subtasks:(todo.subtasks||[]).map(x=>({id:x.id||uid(),title:x.text||x.title,done:!!x.done}))});save();close();renderDetail(g,'tasks')});
  }
  function renderGoalTask(g,t){
    t.subtasks=Array.isArray(t.subtasks)?t.subtasks:[];
    const priority=String(t.priority||'Normal');
    const tags=Array.isArray(t.tags)?t.tags.join(', '):String(t.tag||'');
    root.innerHTML='<div class="goals-top lg-task-editor-top"><button class="back-btn" data-goals-back aria-label="Back to tasks">←</button><div><p class="eyebrow">GOAL TASK</p><h2>Edit task</h2></div><button class="goals-save" id="lgTaskSave">Save</button></div><div class="goals-scroll lg-task-detail lg-task-editor"><div class="lg-task-editor-card"><label class="lg-task-complete-line"><input type="checkbox" id="lgTaskDone" '+(t.done?'checked':'')+'><span>Mark task complete</span></label><label class="lg-editor-field lg-editor-title"><span>Task name</span><input id="lgTaskTitle" value="'+esc(t.title)+'" maxlength="140" placeholder="Task name" required></label><label class="lg-editor-field"><span>Description</span><textarea id="lgTaskDescription" rows="4" placeholder="Add context or notes">'+esc(t.description||'')+'</textarea></label><div class="lg-editor-grid"><label class="lg-editor-field"><span>Due date</span><input id="lgTaskDate" type="date" value="'+esc(t.date||'')+'"></label><label class="lg-editor-field"><span>Priority</span><select id="lgTaskPriority">'+['Normal','High','Low'].map(x=>'<option value="'+x+'" '+(x===priority?'selected':'')+'>'+x+'</option>').join('')+'</select></label></div><label class="lg-editor-field"><span>Tags</span><input id="lgTaskTags" value="'+esc(tags)+'" maxlength="160" placeholder="e.g. focus, work, quick-win"></label><label class="lg-editor-field"><span>Attach to subgoal</span><select id="lgTaskSubgoal"><option value="">No subgoal</option>'+(g.subgoals||[]).map(sg=>'<option value="'+esc(sg.id)+'" '+(t.subgoalId===sg.id?'selected':'')+'>'+esc(sg.title)+'</option>').join('')+'</select></label></div><section class="lg-subtasks lg-task-editor-subtasks"><div class="lg-panel-head"><div><span class="lg-eyebrow">BREAK IT DOWN</span><h3>Subtasks</h3></div><span id="lgSubtaskCount">'+t.subtasks.filter(x=>x.done).length+'/'+t.subtasks.length+'</span></div><div id="lgSubtaskList">'+t.subtasks.map(x=>'<div class="lg-subtask-row" data-subtask-row="'+esc(x.id)+'"><input type="checkbox" data-subtask="'+esc(x.id)+'" '+(x.done?'checked':'')+' aria-label="Complete '+esc(x.title)+'"><span>'+esc(x.title)+'</span><button type="button" data-subtask-edit="'+esc(x.id)+'" aria-label="Edit subtask">'+gicon('rename','lg-ic lg-step-ic')+'</button><button type="button" data-subtask-remove="'+esc(x.id)+'" aria-label="Remove subtask">×</button></div>').join('')+'</div><form id="lgSubtaskForm" class="lg-subtask-add"><input name="title" maxlength="140" required placeholder="＋ Add a subtask"><button type="submit">Add</button></form></section><div class="lg-task-editor-footer"><button type="button" class="lg-task-delete" id="lgTaskDelete">Delete task</button><span>Changes are saved to your linked To-Do.</span></div></div>';
    const titleInput=root.querySelector('#lgTaskTitle');
    const descriptionInput=root.querySelector('#lgTaskDescription');
    const doneInput=root.querySelector('#lgTaskDone');
    const updateSubtaskCount=()=>{const complete=t.subtasks.filter(x=>x.done).length;root.querySelector('#lgSubtaskCount').textContent=complete+'/'+t.subtasks.length};
    const commitTitle=()=>{const next=titleInput.value.trim();if(!next)return;t.title=next;if(t.todoId)todoApi()?.update(t.todoId,{title:next});save()};
    titleInput.addEventListener('change',commitTitle);titleInput.addEventListener('blur',commitTitle);
    const persist=()=>{t.title=titleInput.value.trim()||t.title;t.description=descriptionInput.value;t.date=root.querySelector('#lgTaskDate').value;t.priority=root.querySelector('#lgTaskPriority').value;t.tag=root.querySelector('#lgTaskTags').value.trim();t.subgoalId=root.querySelector('#lgTaskSubgoal').value;t.done=doneInput.checked;if(t.todoId)todoApi()?.update(t.todoId,{title:t.title,notes:t.description,due:t.date,priority:t.priority,completed:t.done,subtasks:t.subtasks.map(s=>({text:s.title,done:!!s.done}))});save();renderDetail(g,'tasks')};
    root.querySelector('[data-goals-back]').addEventListener('click',()=>renderDetail(g,'tasks'));
    root.querySelector('#lgTaskSave').addEventListener('click',()=>{if(!titleInput.value.trim()){titleInput.focus();return}persist()});
    doneInput.addEventListener('change',()=>{t.done=doneInput.checked;t.subtasks.forEach(s=>s.done=t.done);updateSubtaskCount();root.querySelectorAll('[data-subtask]').forEach(el=>el.checked=t.done);if(t.todoId)todoApi()?.update(t.todoId,{completed:t.done,subtasks:t.subtasks.map(s=>({text:s.title,done:s.done}))});save()});
    root.querySelector('#lgSubtaskForm').addEventListener('submit',e=>{e.preventDefault();const input=e.currentTarget.elements.title,title=input.value.trim();if(!title)return;t.subtasks.push({id:uid(),title,done:false});updateTaskCompletion(t);save();renderGoalTask(g,t)});
    root.querySelectorAll('[data-subtask]').forEach(el=>el.addEventListener('change',()=>{const sub=t.subtasks.find(x=>x.id===el.dataset.subtask);if(sub){sub.done=el.checked;updateTaskCompletion(t);save();updateSubtaskCount();doneInput.checked=!!t.done}}));
    root.querySelectorAll('[data-subtask-edit]').forEach(el=>el.addEventListener('click',()=>{const sub=t.subtasks.find(x=>x.id===el.dataset.subtaskEdit);if(!sub)return;const next=prompt('Edit subtask',sub.title);if(next===null)return;const value=next.trim();if(!value)return;sub.title=value;save();renderGoalTask(g,t)}));
    root.querySelectorAll('[data-subtask-remove]').forEach(el=>el.addEventListener('click',()=>{t.subtasks=t.subtasks.filter(x=>x.id!==el.dataset.subtaskRemove);updateTaskCompletion(t);save();renderGoalTask(g,t)}));
    root.querySelector('#lgTaskDelete').addEventListener('click',()=>{if(confirm('Delete this task?')){if(t.todoId)todoApi()?.delete?.(t.todoId);tasks=tasks.filter(x=>x.id!==t.id);save();renderDetail(g,'tasks')}});
  }
  const editIcon='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4"/></svg>';
  const deleteIcon='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13M10 10v7M14 10v7"/></svg>';
  function progressChartMarkup(g,range){
    const all=(g.progressHistory||[]).filter(x=>x&&x.date&&Number.isFinite(Number(x.value))).slice().sort((a,b)=>String(a.date).localeCompare(String(b.date)));
    const days=range==='7d'?7:range==='30d'?30:Infinity;
    const cutoff=Number.isFinite(days)?new Date(Date.now()-days*86400000).toLocaleDateString('en-CA'):'';
    const points=all.filter(x=>!cutoff||x.date>=cutoff);
    const values=points.length?points:[];
    const coords=values.map((p,i)=>({x:values.length===1?50:10+i*80/(values.length-1),y:88-(Math.max(0,Math.min(100,Number(p.value)))*.76),value:Math.round(Number(p.value)),date:p.date}));
    const poly=coords.map(p=>p.x+','+p.y).join(' ');
    const latest=coords.length?coords[coords.length-1].value:pct(g);
    const first=coords.length?coords[0].value:pct(g);
    const delta=latest-first;
    const fmt=d=>{const date=new Date(d+'T12:00:00');return Number.isNaN(date.getTime())?d:date.toLocaleDateString(undefined,{month:'short',day:'numeric'})};
    return '<section class="lg-panel lg-clean-panel lg-progress-history"><div class="lg-panel-head"><div><span class="lg-eyebrow">HISTORY</span><h3>Progress over time</h3></div><div class="lg-chart-delta '+(delta>=0?'positive':'negative')+'">'+(delta>0?'+':'')+delta+'%</div></div><div class="lg-chart-ranges" role="group" aria-label="Chart time range">'+[['7d','7D'],['30d','30D'],['all','All']].map(([v,label])=>'<button type="button" data-progress-range="'+v+'" class="'+(range===v?'active':'')+'" aria-pressed="'+(range===v?'true':'false')+'">'+label+'</button>').join('')+'</div>'+(coords.length?'<div class="lg-chart-wrap"><svg class="lg-progress-chart" viewBox="0 0 100 100" role="img" aria-label="Goal progress history, '+coords.length+' recorded points"><path class="lg-chart-grid" d="M8 12H94 M8 50H94 M8 88H94"/><polyline class="lg-chart-line" points="'+poly+'"/>'+coords.map(p=>'<circle class="lg-chart-point" cx="'+p.x+'" cy="'+p.y+'" r="2.4"><title>'+p.value+'% · '+fmt(p.date)+'</title></circle>').join('')+'</svg><div class="lg-chart-labels"><span>'+fmt(coords[0].date)+'</span><strong>'+latest+'% current</strong><span>'+fmt(coords[coords.length-1].date)+'</span></div></div>':'<div class="lg-chart-empty"><span>◌</span><b>No progress history yet</b><small>Update progress or complete a milestone to start tracking your trend.</small></div>')+'</section>';
  }
  /* Crisp stroke icons for the goal menu and hero chips — the old glyphs
     text glyphs rendered at different sizes and weights on Android. */
  const ICO = {
    rename: '<path d="M4 20h4l9.5-9.5a2.8 2.8 0 0 0-4-4L4 16v4z"/><path d="m13.8 7.2 3 3"/>',
    area: '<path d="M20.6 13.4 12 22l-8.6-8.6A2 2 0 0 1 3 12V4h8a2 2 0 0 1 1.4.6z"/><circle cx="7.8" cy="7.8" r="1.5"/>',
    duplicate: '<rect x="9" y="9" width="11" height="11" rx="2.4"/><path d="M15 5.4A2.4 2.4 0 0 0 12.6 3H5.4A2.4 2.4 0 0 0 3 5.4v7.2A2.4 2.4 0 0 0 5.4 15"/>',
    complete: '<circle cx="12" cy="12" r="8.4"/><path d="m8.4 12.2 2.6 2.6 4.8-5.2"/>',
    reopen: '<circle cx="12" cy="12" r="8.4"/><path d="M12 8v4.6l3 1.8"/>',
    delete: '<path d="M4 7h16M9.5 7V4.2h5V7M6.5 7l1 13.2h9L17.5 7"/><path d="M10.5 11v5.6M13.5 11v5.6"/>',
    dots: '<circle cx="12" cy="5.4" r="1.7" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.7" fill="currentColor" stroke="none"/><circle cx="12" cy="18.6" r="1.7" fill="currentColor" stroke="none"/>',
    bolt: '<path d="M13.4 2.6 5 13.6h5.2L9.4 21.4 19 10.4h-5.4z"/>',
    flag: '<path d="M6 21V4.2c3.4-1.6 6.6-.4 9.6.8 1.4.6 2.4.6 3.4.2v8.4c-1 .4-2 .4-3.4-.2-3-1.2-6.2-2.4-9.6-.8"/><path d="M6 21h7"/>',
    calendar: '<rect x="3.6" y="5.4" width="16.8" height="15" rx="2.6"/><path d="M3.6 10h16.8M8.4 3.4v3.6M15.6 3.4v3.6"/>',
    tag: '<path d="M20.4 13.2 13.2 20.4a2 2 0 0 1-2.8 0L3.6 13.6V4.4a.8.8 0 0 1 .8-.8H13l7.4 6.8a2 2 0 0 1 0 2.8z"/><circle cx="8.2" cy="8.6" r="1.4"/>'
  };
  const gicon = (name, cls) => '<svg class="' + (cls || 'lg-ic') + '" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + (ICO[name] || '') + '</svg>';

  function recordAchievement(g,id,title,kind){g.achievements=Array.isArray(g.achievements)?g.achievements:[];if(!g.achievements.some(a=>a.id===id))g.achievements.push({id,title,kind,at:new Date().toISOString()})}
  function subgoalMarkup(g){
    const list=g.subgoals||[],children=new Map();for(const item of list){const key=item.parentId||'';children.set(key,[...(children.get(key)||[]),item])}
    const rows=(parent='',depth=0)=> (children.get(parent)||[]).map((item,index)=>'<div class="lg-roadmap-row '+(item.done?'completed':'')+'" style="margin-left:'+Math.min(depth,4)*14+'px"><input type="checkbox" data-subgoal-done="'+esc(item.id)+'" '+(item.done?'checked':'')+' aria-label="Complete '+esc(item.title)+'"><span class="lg-step-no">'+(index+1)+'</span><span class="lg-step-copy"><strong>'+esc(item.title)+'</strong><small>'+((item.done?'Completed':'Subgoal')+(item.parentId?' · nested':''))+'</small></span><button type="button" data-subgoal-edit="'+esc(item.id)+'" aria-label="Edit subgoal">'+gicon('rename')+'</button><button type="button" data-subgoal-up="'+esc(item.id)+'" aria-label="Move subgoal up">↑</button><button type="button" data-subgoal-down="'+esc(item.id)+'" aria-label="Move subgoal down">↓</button></div>'+rows(item.id,depth+1)).join('');
    return '<section class="lg-panel lg-clean-panel"><div class="lg-panel-head"><div><span class="lg-eyebrow">BREAK IT DOWN</span><h3>Subgoals</h3></div><button type="button" data-subgoal-add>＋ Add</button></div><p class="lg-muted">Subgoals roll into goal progress once; their tasks remain separate linked records.</p><div class="lg-roadmap">'+(rows()||'<p class="lg-muted">Add a subgoal to build a nested plan.</p>')+'</div><form data-subgoal-form class="lg-subtask-add"><input name="title" maxlength="140" required placeholder="New subgoal"><select name="parent"><option value="">Top-level subgoal</option>'+list.map(x=>'<option value="'+esc(x.id)+'">Child of '+esc(x.title)+'</option>').join('')+'</select><button type="submit">Add</button></form></section>';
  }
  function renderDetail(g,tab){
    if(!g)return renderHome();currentGoal=g;currentTab=tab;g.milestones=g.milestones||[];g.subgoals=g.subgoals||[];g.progressHistory=g.progressHistory||[];
    const linked=goalTasks(g);let todoSnapshotChanged=false;linked.forEach(t=>{const todo=t.todoId&&todoApi()?.list?.().find(x=>x.id===t.todoId);if(todo){const nextSubtasks=(todo.subtasks||[]).map(x=>({id:x.id||uid(),title:x.text||x.title,done:!!x.done}));if(t.title!==todo.title||t.description!==(todo.notes||'')||t.date!==(todo.due||'')||t.done!==!!todo.completed||JSON.stringify(t.subtasks||[])!==JSON.stringify(nextSubtasks))todoSnapshotChanged=true;t.title=todo.title;t.description=todo.notes||'';t.date=todo.due||'';t.done=!!todo.completed;t.subtasks=nextSubtasks}});if(todoSnapshotChanged)save();const doneTasks=linked.filter(t=>t.done).length,doneMilestones=g.milestones.filter(m=>m.done).length;
    const nav='';
    const artwork=safeBanner(g.banner)?'<img class="lg-detail-cover lg-full-cover" src="'+safeBanner(g.banner)+'" style="object-position:'+safePosition(g.bannerPosition)+'" alt="Goal cover">':'<div class="lg-detail-cover lg-cover-fallback"><span>'+esc(g.icon||'✦')+'</span></div>';
    let body='';
    if(tab==='overview')body='<section class="lg-panel lg-clean-panel"><div class="lg-panel-head"><div><span class="lg-eyebrow">PROGRESS</span><h3>Your progress</h3></div><button data-progress>Update</button></div><div class="lg-big-progress"><strong>'+pct(g)+'<small>%</small></strong><div class="lg-track"><i style="width:'+pct(g)+'%"></i></div><span>'+esc(remaining(g))+'</span></div><div class="lg-metrics"><div><strong>'+doneMilestones+'/'+g.milestones.length+'</strong><span>Milestones</span></div><div><strong>'+doneTasks+'/'+linked.length+'</strong><span>Tasks done</span></div><div><strong>'+esc(g.impact||'—')+'</strong><span>Impact</span></div></div><p class="lg-muted">Progress is recalculated as the equal-weight completion rate of top-level milestones, top-level subgoals (including their child tasks), unassigned Goal tasks, and linked Tracker records. Stable source IDs prevent double counting.</p><section class="lg-connected-sources"><h4>Connected records</h4>'+((Object.values(g.progressSources||{}).filter(s=>s.ref.startsWith('tracker:')).map(s=>'<div><span class="'+(s.done?'done':'')+'">'+(s.done?'✓':'○')+'</span><b>'+esc(s.title)+'</b><small>'+esc(s.ref)+'</small></div>').join(''))||'<p class="lg-muted">No Tracker records linked yet. Link a subject, chapter, or task from Syllabus Tracker.</p>')+'</section></section>'+progressChartMarkup(g,g.progressRange||'30d')+'<section class="lg-panel lg-clean-panel"><div class="lg-panel-head"><h3>Roadmap</h3><button type="button" class="lg-roadmap-add" data-add-milestone aria-label="Add milestone"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button></div><div class="lg-roadmap">'+milestoneRows(g)+'</div></section><section class="lg-panel lg-clean-panel"><div class="lg-panel-head"><h3>Why it matters</h3></div><p class="lg-reason">'+esc(g.why||'No description added.')+'</p><div class="lg-dates"><span>Start <b>'+esc(dateLabel(g.startDate))+'</b></span><span>Deadline <b>'+esc(dateLabel(g.targetDate))+'</b></span></div></section>';
    if(tab==='subgoals')body=subgoalMarkup(g);
    if(tab==='achievements')body='<section class="lg-panel lg-clean-panel"><div class="lg-panel-head"><div><span class="lg-eyebrow">MILESTONES & MOMENTUM</span><h3>Achievements</h3></div><span>'+(g.achievements||[]).length+'</span></div><p class="lg-muted">A record of completion events across your Goal, Tracker, and tasks. Reopening an item changes current progress, not its history.</p><div class="lg-roadmap">'+((g.achievements||[]).slice().reverse().map(a=>'<div class="lg-roadmap-row completed"><span class="lg-step-no">✦</span><span class="lg-step-copy"><strong>'+esc(a.title)+'</strong><small>'+esc(a.kind||'completion')+' · '+esc(a.at?new Date(a.at).toLocaleDateString(): 'Recorded')+'</small></span></div>').join(''))+' '+g.milestones.filter(m=>m.done&&!((g.achievements||[]).some(a=>a.id==='milestone:'+m.id))).map(m=>'<div class="lg-roadmap-row completed"><span class="lg-step-no">✦</span><span class="lg-step-copy"><strong>'+esc(m.title)+'</strong><small>Milestone complete</small></span></div>').join('')+((g.achievements||[]).length||g.milestones.some(m=>m.done)?'':'<p class="lg-muted">Your completed milestones, subgoals and linked Tracker units will appear here.</p>')+'</div></section>';
    if(tab==='tasks')body='<section class="lg-panel lg-clean-panel"><div class="lg-panel-head"><div><span class="lg-eyebrow">NEXT ACTIONS</span><h3>Tasks</h3></div><button type="button" class="lg-task-page-add" data-add-task aria-label="Add task"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button></div><div class="lg-task-list-clean">'+(linked.map(t=>'<div class="lg-task-expand"><div class="lg-task-row"><button class="lg-task-check '+(t.done?'done':'')+'" type="button" data-task-done="'+esc(t.id)+'">'+(t.done?'✓':'')+'</button><button class="lg-task-item-clean '+(expandedTasks.has(t.id)?'expanded':'')+'" type="button" aria-expanded="'+(expandedTasks.has(t.id)?'true':'false')+'" data-task-toggle-expand="'+esc(t.id)+'"><span class="lg-task-item-copy"><strong>'+esc(t.title)+'</strong><small>'+(t.subtasks?.length||0)+' subtasks · '+esc(t.date||'No date')+' · '+esc(t.priority||'Normal')+(t.tag?' · #'+esc(t.tag):'')+'</small></span></button><button type="button" class="lg-row-action" data-task-edit="'+esc(t.id)+'" aria-label="Edit task">'+editIcon+'</button><button type="button" class="lg-row-action" data-task-remove="'+esc(t.id)+'" aria-label="Delete task">'+deleteIcon+'</button></div><div class="lg-task-sublist" data-sublist="'+esc(t.id)+'" '+(expandedTasks.has(t.id)?'':'hidden')+'><div class="lg-subtask-list">'+((t.subtasks||[]).map(s=>'<div class="lg-subtask-node" data-subtask-id="'+esc(s.id)+'"><label class="lg-subtask-inline"><input type="checkbox" data-inline-subtask="'+esc(t.id)+'|'+esc(s.id)+'" '+(s.done?'checked':'')+'><span>'+esc(s.title)+'</span></label><button type="button" class="lg-row-action" data-inline-edit aria-label="Edit subtask">'+editIcon+'</button><button type="button" class="lg-row-action" data-inline-remove aria-label="Delete subtask">'+deleteIcon+'</button><form class="lg-subtask-edit" hidden><input name="title" value="'+esc(s.title)+'" maxlength="140" required aria-label="Subtask name"><button type="submit">Save</button><button type="button" data-edit-cancel>Cancel</button></form></div>').join('')||'<p class="lg-no-subtasks">No subtasks yet</p>')+'</div><button type="button" class="lg-subtask-plus" data-subtask-plus="'+esc(t.id)+'" aria-label="Add subtask">＋</button><form class="lg-inline-subtask-add" data-inline-add="'+esc(t.id)+'" hidden><input name="title" placeholder="Subtask name" required><button type="submit">Add</button></form></div></div>').join('')||'<div class="lg-empty"><h3>No tasks yet</h3><p>Add one small action to get started.</p></div>')+'</div></section>';
    root.innerHTML='<div class="goals-scroll lg-detail-scroll"><div class="lg-shell"><header class="lg-detail-hero lg-clean-hero" style="--lg-accent:'+safeColor(g.color)+'"><div class="lg-cover-wrap">'+artwork+'<button type="button" class="lg-cover-control lg-cover-back" data-goals-back aria-label="Back to goals">←</button><button type="button" class="lg-cover-control lg-cover-menu" data-goal-menu aria-label="Goal options" aria-haspopup="menu" aria-expanded="false">'+gicon('dots','lg-dots')+'</button><div class="lg-goal-menu" role="menu" hidden><button type="button" role="menuitem" data-goal-rename>'+gicon('rename')+'<span>Rename goal</span></button><button type="button" role="menuitem" data-goal-area>'+gicon('area')+'<span>Change life area</span></button><button type="button" role="menuitem" data-goal-duplicate>'+gicon('duplicate')+'<span>Duplicate goal</span></button><button type="button" role="menuitem" data-goal-complete>'+gicon(g.done?'reopen':'complete')+'<span>'+(g.done?'Reopen goal':'Mark complete')+'</span></button><button type="button" role="menuitem" class="danger" data-goal-delete>'+gicon('delete')+'<span>Delete goal</span></button></div></div><div class="lg-hero-info"><button type="button" class="lg-area-crumb" data-goal-area aria-label="Change life area">'+gicon('area','lg-ic lg-crumb-ic')+'<span class="lg-hero-area">'+esc(g.area||'Personal development')+'</span><span aria-hidden="true">›</span></button><h2>'+esc(g.title)+'</h2><button type="button" class="lg-complete-pill" data-complete aria-pressed="'+(g.done?'true':'false')+'">'+(g.done?'✓ Completed':'✓ Mark complete')+'</button><div class="lg-hero-meta"><span>'+gicon('bolt','lg-ic lg-chip-ic')+esc(g.impact||'No impact set')+'</span><span>'+gicon('flag','lg-ic lg-chip-ic')+esc(g.targetDate?dateLabel(g.targetDate):'No deadline')+'</span></div></div></header>'+body+'</div></div><div class="lg-floating-nav"><div class="lg-floating-switch"><button data-tab="overview" class="'+(tab==='overview'?'active':'')+'"><span>Overview</span></button><button data-tab="subgoals" class="'+(tab==='subgoals'?'active':'')+'"><span>Subgoals</span></button><button data-tab="tasks" class="'+(tab==='tasks'?'active':'')+'"><span>Tasks</span></button><button data-tab="achievements" class="'+(tab==='achievements'?'active':'')+'"><span>Achievements</span></button></div><button type="button" class="lg-floating-add" data-floating-add aria-label="Add task">＋</button></div>';
    root.querySelector('[data-goals-back]').addEventListener('click',renderHome);
    root.querySelectorAll('[data-tab]').forEach(b=>b.addEventListener('click',()=>renderDetail(g,b.dataset.tab)));
    root.querySelector('[data-subgoal-add]')?.addEventListener('click',()=>root.querySelector('[data-subgoal-form] input[name=title]')?.focus());
    root.querySelector('[data-subgoal-form]')?.addEventListener('submit',e=>{e.preventDefault();const f=e.currentTarget,title=f.elements.title.value.trim();if(!title)return;const parentId=f.elements.parent.value;g.subgoals.push({id:uid(),title,parentId,done:false});save();renderDetail(g,'subgoals')});
    root.querySelectorAll('[data-subgoal-done]').forEach(el=>el.addEventListener('change',()=>{const sg=g.subgoals.find(x=>x.id===el.dataset.subgoalDone);if(!sg)return;sg.done=el.checked;if(sg.done)recordAchievement(g,'complete:subgoal:'+sg.id,'Completed subgoal '+sg.title,'subgoal-completion');save();renderDetail(g,'subgoals')}));
    root.querySelectorAll('[data-subgoal-edit]').forEach(el=>el.addEventListener('click',()=>{const sg=g.subgoals.find(x=>x.id===el.dataset.subgoalEdit);if(!sg)return;const title=prompt('Edit subgoal',sg.title);if(title===null||!title.trim())return;sg.title=title.trim();save();renderDetail(g,'subgoals')}));
    const moveSubgoal=(id,delta)=>{const sg=g.subgoals.find(x=>x.id===id);if(!sg)return;const siblings=g.subgoals.filter(x=>(x.parentId||'')===(sg.parentId||'')),at=siblings.indexOf(sg),to=at+delta;if(to<0||to>=siblings.length)return;const a=g.subgoals.indexOf(sg),other=g.subgoals.indexOf(siblings[to]);[g.subgoals[a],g.subgoals[other]]=[g.subgoals[other],g.subgoals[a]];save();renderDetail(g,'subgoals')};
    root.querySelectorAll('[data-subgoal-up]').forEach(el=>el.addEventListener('click',()=>moveSubgoal(el.dataset.subgoalUp,-1)));root.querySelectorAll('[data-subgoal-down]').forEach(el=>el.addEventListener('click',()=>moveSubgoal(el.dataset.subgoalDown,1)));
    const goalMenu=root.querySelector('.lg-goal-menu'),menuButton=root.querySelector('[data-goal-menu]');
    // The cover is edge-to-edge and wider than the viewport, so an absolutely
    // positioned menu anchored to it landed half off-screen. Reparent it to the
    // view so its right edge stays put.
    if(goalMenu&&goalMenu.parentElement!==root)root.appendChild(goalMenu);
    const closeGoalMenu=()=>{goalMenu.hidden=true;menuButton.setAttribute('aria-expanded','false')};
    menuButton.addEventListener('click',()=>{goalMenu.hidden=!goalMenu.hidden;menuButton.setAttribute('aria-expanded',String(!goalMenu.hidden))});
    root.querySelector('[data-goal-rename]').addEventListener('click',()=>{closeGoalMenu();const title=prompt('Rename goal',g.title);if(title===null)return;const clean=title.trim();if(!clean)return;g.title=clean;save();renderDetail(g,tab)});
    function openAreaPicker(){closeGoalMenu();const layer=document.createElement('div');layer.className='lg-area-picker-backdrop';layer.innerHTML='<section class="lg-area-picker" role="dialog" aria-modal="true" aria-label="Choose life area"><header><div><small>ORGANIZE GOAL</small><h3>Move to life area</h3></div><button type="button" data-area-close aria-label="Close">×</button></header><div class="lg-area-picker-list">'+areas.map(a=>'<button type="button" data-pick-area="'+esc(a)+'" class="'+(a===g.area?'selected':'')+'"><span>'+(areaIcons[a]||areaIcons['Custom'])+'</span><b>'+esc(a)+'</b><span class="check">'+(a===g.area?'✓':'›')+'</span></button>').join('')+'</div></section>';root.append(layer);const close=()=>layer.remove();layer.addEventListener('click',e=>{if(e.target===layer)close()});layer.querySelector('[data-area-close]').addEventListener('click',close);layer.querySelectorAll('[data-pick-area]').forEach(b=>b.addEventListener('click',()=>{g.area=b.dataset.pickArea;save();renderDetail(g,tab)}))}
    root.querySelectorAll('[data-goal-area]').forEach(b=>b.addEventListener('click',openAreaPicker));
    root.querySelector('[data-goal-duplicate]').addEventListener('click',()=>{closeGoalMenu();const copy=JSON.parse(JSON.stringify(g));copy.id=uid();copy.title=g.title+' (copy)';copy.done=false;copy.progress=0;copy.created=Date.now();copy.milestones=(copy.milestones||[]).map(m=>({...m,id:uid(),done:false}));copy.progressHistory=[];goals.unshift(copy);save();renderDetail(copy,'overview')});
    root.querySelector('[data-complete]')?.addEventListener('click',()=>{g.done=!g.done;g.progress=g.done?100:Math.min(99,pct(g));save();renderDetail(g,tab)});
    root.querySelector('[data-goal-complete]').addEventListener('click',()=>{closeGoalMenu();g.done=!g.done;g.progress=g.done?100:Math.min(99,pct(g));save();renderDetail(g,tab)});
    root.querySelector('[data-goal-delete]').addEventListener('click',()=>{closeGoalMenu();if(confirm('Delete this goal? Its linked tasks will also be removed.')){goals=goals.filter(x=>x.id!==g.id);tasks=tasks.filter(t=>t.goalId!==g.id);save();renderHome()}});
    root.addEventListener('click',e=>{if(!e.target.closest('.lg-cover-menu')&&!e.target.closest('.lg-goal-menu'))closeGoalMenu()});
    root.querySelector('[data-progress]')?.addEventListener('click',()=>{const v=prompt('Set progress from 0 to 100',String(pct(g)));if(v===null||v.trim()===''||!Number.isFinite(Number(v)))return;g.progress=Math.max(0,Math.min(100,Number(v)));g.done=g.progress===100;g.progressHistory.push({date:today(),value:g.progress});save();renderDetail(g,'overview')});
    root.querySelectorAll('[data-progress-range]').forEach(b=>b.addEventListener('click',()=>{g.progressRange=b.dataset.progressRange;renderDetail(g,'overview')}));
    root.querySelectorAll('[data-add-milestone]').forEach(b=>b.addEventListener('click',()=>openMilestoneComposer(g)));root.querySelectorAll('[data-edit-milestone]').forEach(b=>b.addEventListener('click',()=>{const m=g.milestones.find(x=>x.id===b.dataset.editMilestone);if(m)openMilestoneComposer(g,m)}));
    root.querySelectorAll('[data-milestone]').forEach(el=>el.addEventListener('change',()=>{const m=g.milestones.find(x=>x.id===el.dataset.milestone);if(!m)return;m.done=el.checked;if(m.done)recordAchievement(g,'complete:milestone:'+m.id,'Completed milestone '+m.title,'milestone-completion');updateMilestoneProgress(g,false);save();renderDetail(g,'overview')}));
    root.querySelectorAll('[data-remove-milestone]').forEach(b=>b.addEventListener('click',()=>{g.milestones=g.milestones.filter(m=>m.id!==b.dataset.removeMilestone);updateMilestoneProgress(g,false);save();renderDetail(g,'overview')}));
    root.querySelectorAll('[data-add-task]').forEach(b=>b.addEventListener('click',()=>openGoalTaskComposer(g)));
    root.querySelector('[data-floating-add]')?.addEventListener('click',()=>openGoalTaskComposer(g));
    root.querySelectorAll('[data-task-toggle-expand]').forEach(b=>b.addEventListener('click',()=>{const panel=b.closest('.lg-task-expand')?.querySelector('[data-sublist]');if(!panel)return;panel.hidden=!panel.hidden;b.classList.toggle('expanded',!panel.hidden);b.setAttribute('aria-expanded',String(!panel.hidden));if(panel.hidden)expandedTasks.delete(b.dataset.taskToggleExpand);else expandedTasks.add(b.dataset.taskToggleExpand)}));
    root.querySelectorAll('[data-task-edit]').forEach(b=>b.addEventListener('click',()=>{const t=linked.find(x=>x.id===b.dataset.taskEdit);if(t)renderGoalTask(g,t)}));
    root.querySelectorAll('[data-task-remove]').forEach(b=>b.addEventListener('click',()=>{const t=linked.find(x=>x.id===b.dataset.taskRemove);if(t&&confirm('Delete this task and its subtasks?')){tasks=tasks.filter(x=>x!==t);expandedTasks.delete(t.id);save();renderDetail(g,'tasks')}}));
    root.querySelectorAll('.lg-subtask-node').forEach(node=>{
      const taskId=node.closest('[data-sublist]').dataset.sublist,t=linked.find(x=>x.id===taskId),sub=t?.subtasks?.find(x=>x.id===node.dataset.subtaskId),form=node.querySelector('.lg-subtask-edit');
      if(!sub)return;
      node.querySelector('[data-inline-edit]').addEventListener('click',()=>{form.hidden=false;form.elements.title.focus();form.elements.title.select()});
      node.querySelector('[data-edit-cancel]').addEventListener('click',()=>{form.hidden=true;form.elements.title.value=sub.title});
      form.addEventListener('submit',e=>{e.preventDefault();const title=form.elements.title.value.trim();if(!title)return;sub.title=title;save();renderDetail(g,'tasks')});
      node.querySelector('[data-inline-remove]').addEventListener('click',()=>{if(!confirm('Delete this subtask?'))return;t.subtasks=t.subtasks.filter(x=>x!==sub);updateTaskCompletion(t);save();renderDetail(g,'tasks')});
    });
    root.querySelectorAll('[data-task-done]').forEach(b=>b.addEventListener('click',()=>{const t=linked.find(x=>x.id===b.dataset.taskDone);if(t){t.done=!t.done;t.subtasks=Array.isArray(t.subtasks)?t.subtasks:[];t.subtasks.forEach(s=>s.done=t.done);if(t.done)recordAchievement(g,'complete:goal-task:'+t.id,'Completed task '+t.title,'task-completion');if(t.todoId)todoApi()?.update(t.todoId,{completed:t.done,subtasks:t.subtasks.map(s=>({text:s.title,done:s.done}))});save();renderDetail(g,'tasks')}}));
    root.querySelectorAll('[data-inline-subtask]').forEach(el=>el.addEventListener('change',()=>{const [taskId,subId]=el.dataset.inlineSubtask.split('|'),t=tasks.find(x=>x.id===taskId),sub=t?.subtasks?.find(x=>x.id===subId);if(sub){sub.done=el.checked;updateTaskCompletion(t);save();renderDetail(g,'tasks')}}));
    root.querySelectorAll('[data-subtask-plus]').forEach(b=>b.addEventListener('click',()=>{const form=b.closest('[data-sublist]')?.querySelector('[data-inline-add]');if(form){form.hidden=false;form.querySelector('input').focus();b.hidden=true}}));
    root.querySelectorAll('[data-inline-add]').forEach(form=>form.addEventListener('submit',e=>{e.preventDefault();const t=tasks.find(x=>x.id===form.dataset.inlineAdd),title=form.elements.title.value.trim();if(!t||!title)return;t.subtasks=Array.isArray(t.subtasks)?t.subtasks:[];t.subtasks.push({id:uid(),title,done:false});updateTaskCompletion(t);expandedTasks.add(t.id);save();renderDetail(g,'tasks')}));
  }

  // Lyf Pro works through the canonical Goals store so its edits participate in
  // the same local persistence, cloud conflict handling, and contribution model.
  const cloneGoalValue=value=>JSON.parse(JSON.stringify(value));
  const findGoalTask=id=>tasks.find(t=>t.id===id);
  const api={
    all:()=>goals.map(cloneGoalValue),
    get:id=>{const g=goals.find(x=>sameId(x.id,id));return g?cloneGoalValue(g):null},
    whenReady:done=>loadGoals(done),
    upsert(partial={}){
      const title=String(partial.title||'').trim().slice(0,140);if(!title)return null;
      let g=partial.id&&goals.find(x=>sameId(x.id,partial.id));
      if(g)Object.assign(g,partial,{title});
      else{g={title,why:'',area:'Personal development',impact:'Medium',startDate:'',targetDate:'',icon:'',banner:'',bannerPosition:'50% 50%',color:colors[0],progress:0,done:false,created:Date.now(),milestones:[],subgoals:[],progressHistory:[],metric:null,...partial,title};g.id=String(partial.id||g.id||uid());goals.unshift(g)}
      g.milestones=Array.isArray(g.milestones)?g.milestones:[];g.subgoals=Array.isArray(g.subgoals)?g.subgoals:[];g.progressHistory=Array.isArray(g.progressHistory)?g.progressHistory:[];
      save();return cloneGoalValue(g);
    },
    remove(id){if(!goals.some(g=>sameId(g.id,id)))return false;goals=goals.filter(g=>!sameId(g.id,id));tasks=tasks.filter(t=>!sameId(t.goalId,id));save();return true},
    listTasks:goalId=>tasks.filter(t=>sameId(t.goalId,goalId)).map(cloneGoalValue),
    upsertTask(goalId,partial={}){
      const g=goals.find(x=>sameId(x.id,goalId));if(!g)return null;
      const title=String(partial.title||findGoalTask(partial.id)?.title||'').trim().slice(0,160);
      let t=partial.id&&findGoalTask(partial.id);
      if(t)Object.assign(t,partial,{goalId,title:title||t.title});
      else{if(!title)return null;t={title,done:false,subtasks:[],goalId,...partial,goalId};t.id=String(partial.id||t.id||uid());tasks.unshift(t)}
      t.subtasks=Array.isArray(t.subtasks)?t.subtasks:[];updateTaskCompletion(t);save();return cloneGoalValue(t);
    },
    removeTask(id){const before=tasks.length;tasks=tasks.filter(t=>t.id!==id);if(before===tasks.length)return false;save();return true},
    upsertMilestone(goalId,partial={}){
      const g=goals.find(x=>sameId(x.id,goalId));if(!g)return null;g.milestones=Array.isArray(g.milestones)?g.milestones:[];
      const title=String(partial.title||g.milestones.find(x=>x.id===partial.id)?.title||'').trim().slice(0,140);if(!title)return null;
      let m=partial.id&&g.milestones.find(x=>x.id===partial.id);
      if(m)Object.assign(m,partial,{title});else{m={title,date:'',done:false,...partial,title};m.id=String(partial.id||m.id||uid());g.milestones.push(m)}
      updateMilestoneProgress(g,false);save();return cloneGoalValue(m);
    },
    removeMilestone(goalId,id){const g=goals.find(x=>sameId(x.id,goalId));if(!g)return false;const before=(g.milestones||[]).length;g.milestones=(g.milestones||[]).filter(x=>x.id!==id);if(before===g.milestones.length)return false;updateMilestoneProgress(g,false);save();return true},
    upsertSubgoal(goalId,partial={}){
      const g=goals.find(x=>sameId(x.id,goalId));if(!g)return null;g.subgoals=Array.isArray(g.subgoals)?g.subgoals:[];
      const title=String(partial.title||g.subgoals.find(x=>x.id===partial.id)?.title||'').trim().slice(0,140);if(!title)return null;
      let s=partial.id&&g.subgoals.find(x=>x.id===partial.id);
      if(s)Object.assign(s,partial,{title});else{s={title,parentId:'',done:false,...partial,title};s.id=String(partial.id||s.id||uid());g.subgoals.push(s)}
      save();return cloneGoalValue(s);
    },
    removeSubgoal(goalId,id){
      const g=goals.find(x=>sameId(x.id,goalId));if(!g)return false;const all=g.subgoals||[];if(!all.some(x=>x.id===id))return false;
      const remove=new Set([id]);let changed=true;while(changed){changed=false;for(const s of all)if(s.parentId&&remove.has(s.parentId)&&!remove.has(s.id)){remove.add(s.id);changed=true}}
      g.subgoals=all.filter(s=>!remove.has(s.id));for(const t of goalTasks(g))if(remove.has(t.subgoalId))t.subgoalId='';save();return true;
    },
    recalculate(){save();return true},
    legacyHabitLinks:()=>tasks.filter(t=>!t.habitId&&/^Habit\s*:/i.test(String(t.title||''))).map(cloneGoalValue),
    linkHabit(habitId,goalId,title,done){
      if(habitId==null){const before=tasks.length;tasks=tasks.filter(t=>t.habitId||!/^Habit\s*:/i.test(String(t.title||'')));if(tasks.length!==before)save();return}
      const id='habit:'+habitId;let t=tasks.find(x=>x.habitId===habitId);
      if(!goalId){if(t){tasks=tasks.filter(x=>x!==t);save()}return}
      if(!goals.some(g=>sameId(g.id,goalId)))return false;
      if(!t){t={id,habitId,title:'Habit: '+String(title||''),goalId,done:!!done,subtasks:[],date:''};tasks.unshift(t)}
      else{t.title='Habit: '+String(title||'');t.goalId=goalId;t.done=!!done}
      save();return true;
    }
  };
  Object.assign(window.ShytphoneGoals,api);

})();
