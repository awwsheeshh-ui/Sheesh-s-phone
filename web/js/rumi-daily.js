/* Rumi Daily: account-scoped conversation, daily check-in, connected app adapters and Study Mode. */
(() => {
  'use strict';
  const Core=window.RumiDailyCore;
  if(!Core||window.RumiDaily)return;
  const user=Number(window.Telegram?.WebApp?.initDataUnsafe?.user?.id)||0;
  const prefix=user>0?'shytphone:user:'+user+':':'shytphone:guest:';
  const STORE=prefix+'shytphone-rumi-daily-v1';
  const DEFAULTS={version:1,integrations:{todo:{enabled:true,briefing:true,report:true,reminders:true},habits:{enabled:true,briefing:true,report:true,reminders:true},goals:{enabled:true,briefing:true,report:true,reminders:false},journal:{enabled:true,report:true},study:{enabled:true,reminders:true},checkin:{enabled:true,reminders:true}},quietHours:{enabled:true,start:23,end:6},paused:false,notificationsEnabled:true,maxIntervention:4,reviewReport:true,reportTime:'21:00',checkinTime:'08:30',timeZone:'',checkins:{},lastCheckinAt:0,reminded:{},ignored:{},snoozed:{},focus:{active:null,history:[]},focusReturnEnabled:false,focusAwayAt:0,pendingReport:null,nativeReportNotices:{},nativeLegacyReportMigrated:false,draft:'',messages:[]};
  const clone=v=>JSON.parse(JSON.stringify(v));
  function readState(){
    try{
      const s=JSON.parse(localStorage.getItem(STORE)||'null');if(!s||typeof s!=='object'||Array.isArray(s))return clone(DEFAULTS);
      const integrations={};for(const [id,defaults] of Object.entries(DEFAULTS.integrations)){const saved=s.integrations?.[id]||{};integrations[id]=Object.fromEntries(Object.keys(defaults).map(key=>[key,typeof saved[key]==='boolean'?saved[key]:defaults[key]]))}
      let zone='';try{if(typeof s.timeZone==='string'&&s.timeZone.length<80){new Intl.DateTimeFormat('en',{timeZone:s.timeZone}).format();zone=s.timeZone}}catch(_){}
      const quietHours={enabled:typeof s.quietHours?.enabled==='boolean'?s.quietHours.enabled:DEFAULTS.quietHours.enabled,start:Number.isInteger(s.quietHours?.start)?Math.max(0,Math.min(23,s.quietHours.start)):DEFAULTS.quietHours.start,end:Number.isInteger(s.quietHours?.end)?Math.max(0,Math.min(23,s.quietHours.end)):DEFAULTS.quietHours.end};
      const state={...clone(DEFAULTS),...s,integrations,quietHours,timeZone:zone,paused:!!s.paused,notificationsEnabled:typeof s.notificationsEnabled==='boolean'?s.notificationsEnabled:true,focusReturnEnabled:!!s.focusReturnEnabled,maxIntervention:Math.max(1,Math.min(4,Number.isFinite(Number(s.maxIntervention))?Math.round(Number(s.maxIntervention)):DEFAULTS.maxIntervention)),reportTime:/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(String(s.reportTime||''))?s.reportTime:DEFAULTS.reportTime,checkinTime:/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(String(s.checkinTime||''))?s.checkinTime:DEFAULTS.checkinTime,checkins:s.checkins&&typeof s.checkins==='object'&&!Array.isArray(s.checkins)?s.checkins:{},reminded:s.reminded&&typeof s.reminded==='object'&&!Array.isArray(s.reminded)?s.reminded:{},ignored:s.ignored&&typeof s.ignored==='object'&&!Array.isArray(s.ignored)?s.ignored:{},snoozed:s.snoozed&&typeof s.snoozed==='object'&&!Array.isArray(s.snoozed)?s.snoozed:{},focus:{...DEFAULTS.focus,...(s.focus&&typeof s.focus==='object'?s.focus:{})},messages:Array.isArray(s.messages)?s.messages.slice(-40).filter(m=>m&&typeof m.text==='string'&&['rumi','user'].includes(m.who)) :[]};
      return state;
    }catch(_){return clone(DEFAULTS)}
  }
  let state=readState(),events=Core.createEventBus(),pendingTask=null,interval=null,chatOpen=false,reportDraft='',reconcileGeneration=0;
  const today=()=>Core.dateKey(new Date(),state.timeZone||undefined);
  const localHour=()=>Number(new Intl.DateTimeFormat('en-US',{timeZone:state.timeZone||undefined,hour:'2-digit',hourCycle:'h23'}).format(new Date()));
  const profile=()=>window.RumiHome?.getProfile?.()||{};
  const context=()=>({...profile(),rumiName:profile().rumiName||'Rumi'});
  function persist(){try{localStorage.setItem(STORE,JSON.stringify(state));window.ShytphonePreferences?.changed?.('shytphone-rumi-daily-v1')}catch(_){}}
  function isQuiet(){return state.paused||Core.quietHoursContain(localHour(),state.quietHours.start,state.quietHours.end,state.quietHours.enabled)}
  function addMessage(who,text,extra={}){
    const msg={id:Date.now().toString(36)+Math.random().toString(36).slice(2,6),who,text:String(text||''),at:Date.now(),...extra};
    state.messages.push(msg);state.messages=state.messages.slice(-40);persist();renderMessage(msg);return msg;
  }
  function dialogue(kind,extra={}){return Core.renderLine(kind,{...context(),...extra});}
  function getTasks(){if(!state.integrations.todo.enabled)return[];try{return window.ShytphoneTodos?.list?.()||[]}catch(_){return[]}}
  function getHabits(){if(!state.integrations.habits.enabled)return[];try{const C=window.SheeshCore;return (C?.list?.('h')||[]).map(h=>({id:h.id,title:h.title,done:!!C.done(h.id,today()),scheduled:!!C.scheduled(h,today()),target:C.target(h),rumiReminderEnabled:h.rumiReminderEnabled!==false,rumiReminderTime:h.rumiReminderTime||'20:00'})).filter(h=>h.scheduled)}catch(_){return[]}}
  function getGoals(){if(!state.integrations.goals.enabled)return[];try{return window.ShytphoneGoals?.dailySnapshot?.()||[]}catch(_){return[]}}
  const validDate=value=>/^\d{4}-\d{2}-\d{2}$/.test(String(value||''));
  const validTime=value=>/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(String(value||''));
  const addDateDays=(value,count)=>{const [y,m,d]=String(value).split('-').map(Number);return new Date(Date.UTC(y,m-1,d+count)).toISOString().slice(0,10)};
  const timeInZone=(date,zone)=>{const p=new Intl.DateTimeFormat('en-GB',{timeZone:zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(date);return p.find(x=>x.type==='hour').value+':'+p.find(x=>x.type==='minute').value};
  function nativeReminder(item){const tz=state.timeZone||Intl.DateTimeFormat().resolvedOptions().timeZone;return {...item,timeZone:tz,useDeviceZone:!state.timeZone}}
  function reportSourceSnapshot(){
    const date=today(),facts=reportData(),integrations=state.integrations;
    const selection={todo:!!(integrations.todo.enabled&&integrations.todo.report),habits:!!(integrations.habits.enabled&&integrations.habits.report),goals:!!(integrations.goals.enabled&&integrations.goals.report),study:!!integrations.study.enabled,checkin:!!integrations.checkin.enabled};
    const sourceResponds=read=>{try{const value=read();return value!==undefined&&value!==null}catch(_){return false}};
    const sources={
      todo:{available:!selection.todo||sourceResponds(()=>window.ShytphoneTodos?.list?.()),data:selection.todo?facts.tasks:{}},
      habits:{available:!selection.habits||sourceResponds(()=>window.SheeshCore?.list?.('h'))&&typeof window.SheeshCore?.done==='function',data:selection.habits?facts.habits:{}},
      goals:{available:!selection.goals||sourceResponds(()=>window.ShytphoneGoals?.dailySnapshot?.()),data:selection.goals?{items:facts.goals}:{}},
      study:{available:!selection.study||Array.isArray(state.focus?.history),data:selection.study?facts.focus:{}},
      checkin:{available:!selection.checkin||!!state.checkins&&typeof state.checkins==='object',data:selection.checkin?{date,checkedIn:!!state.checkins[date],at:Number(state.checkins[date]?.at)||0}:{}}
    };
    return {schema:1,date,capturedAt:Date.now(),timeZone:state.timeZone||Intl.DateTimeFormat().resolvedOptions().timeZone,integrations:selection,sources};
  }
  async function syncNativeDailyReport(){
    if(!window.SheeshPlatform?.isNativeAndroid||typeof window.SheeshPlatform.syncRumiDailyReport!=='function')return {ok:false,unsupported:true};
    const integrations=state.integrations,config={enabled:!!(integrations.journal.enabled&&integrations.journal.report),paused:!!state.paused,reportTime:state.reportTime||'21:00',timeZone:state.timeZone||Intl.DateTimeFormat().resolvedOptions().timeZone,useDeviceZone:!state.timeZone,quietEnabled:!!state.quietHours.enabled,quietStart:state.quietHours.start,quietEnd:state.quietHours.end,integrations:{todo:!!(integrations.todo.enabled&&integrations.todo.report),habits:!!(integrations.habits.enabled&&integrations.habits.report),goals:!!(integrations.goals.enabled&&integrations.goals.report),study:!!integrations.study.enabled,checkin:!!integrations.checkin.enabled}};
    if(state.pendingReport&&!state.nativeLegacyReportMigrated)config.legacyPendingReport=state.pendingReport;
    const result=await window.SheeshPlatform.syncRumiDailyReport(String(user||'guest'),config,reportSourceSnapshot());
    if(result?.legacyPendingImported){state.pendingReport=null;state.nativeLegacyReportMigrated=true;persist()}
    return result;
  }
  let nativeReportFlushPromise=null;
  async function flushNativeDailyReports(){
    if(nativeReportFlushPromise)return nativeReportFlushPromise;
    if(!window.SheeshPlatform?.isNativeAndroid||typeof window.SheeshPlatform.getPendingRumiDailyReports!=='function')return {ok:false,unsupported:true};
    nativeReportFlushPromise=(async()=>{const response=await window.SheeshPlatform.getPendingRumiDailyReports(String(user||'guest')),reports=Array.isArray(response?.reports)?response.reports:[];for(const pending of reports){if(pending.status==='ready'){if(isQuiet()||!state.integrations.journal.enabled||!state.integrations.journal.report)continue;const api=window.ShytphoneClaudeJournal;if(typeof api?.createRumiReport!=='function')continue;const saved=api.createRumiReport(pending.date,pending.content,{accountId:String(user||'guest'),reportId:pending.reportId});if(!saved?.ok)continue;const ack=await window.SheeshPlatform.acknowledgeRumiDailyReport(String(user||'guest'),pending.reportId,pending.date);if(ack?.ok){state.checkins[pending.date]={...(state.checkins[pending.date]||{}),reportSaved:true};state.reportLastCreatedAt=Date.now();persist();}}else if(pending.status==='needs_review'){const noticeId=String(pending.reportId||pending.date)+':'+String(pending.reason||'');if(state.nativeReportNotices?.[noticeId])continue;state.nativeReportNotices={...(state.nativeReportNotices||{}),[noticeId]:true};addMessage('rumi',(pending.reason||'I could not prepare that report because its timestamped data snapshot is unavailable. I kept it pending for review and did not invent or backfill activity.')+(pending.legacyContent?'\n\nSaved earlier draft for your review (not filed):\n'+String(pending.legacyContent).slice(0,3000):''));}}return {ok:true,count:reports.length};})().finally(()=>{nativeReportFlushPromise=null});
    return nativeReportFlushPromise;
  }
  async function reconcileNativeReminders(){
    if(!window.SheeshPlatform?.isNativeAndroid||typeof window.SheeshPlatform.syncRumiReminders!=='function')return {ok:false,unsupported:true};
    await syncNativeDailyReport();
    await flushNativeDailyReports();
    const reminders=[],date=today(),tz=state.timeZone||Intl.DateTimeFormat().resolvedOptions().timeZone;
    if(state.integrations.todo.enabled&&state.integrations.todo.reminders)for(const task of getTasks()){
      if(task.completed||task.rumiReminderEnabled===false)continue;
      const explicitAt=task.remindAt?new Date(task.remindAt).getTime():NaN;
      if(!validDate(task.due)&&!Number.isFinite(explicitAt))continue;
      const localDate=Number.isFinite(explicitAt)?Core.dateKey(new Date(explicitAt),tz):task.due;
      const dueTime=Number.isFinite(explicitAt)?timeInZone(new Date(explicitAt),tz):(validTime(task.dueTime)?task.dueTime:'09:00');
      const dueAt=Number.isFinite(explicitAt)?explicitAt:new Date(localDate+'T'+dueTime).getTime();
      const endAt=new Date(localDate+'T23:59:59').getTime();
      reminders.push(nativeReminder({id:'task:'+String(task.id),kind:'task',localDate,localTime:dueTime,dueAt,endAt,title:'Rumi · '+(task.title||'To-do task'),body:(task.title||'A task on your To-do list')+' is due. Want to open To-do?',route:'todo',completed:false,maxLevel:state.maxIntervention,cooldownMs:30*60000}));
    }
    if(state.integrations.habits.enabled&&state.integrations.habits.reminders)for(const habit of getHabits()){
      if(habit.done||habit.rumiReminderEnabled===false)continue;const reminderTime=validTime(habit.rumiReminderTime)?habit.rumiReminderTime:'20:00';reminders.push(nativeReminder({id:'habit:'+String(habit.id),kind:'habit',localDate:date,localTime:reminderTime,dueAt:new Date(date+'T'+reminderTime).getTime(),title:'Rumi · habit check-in',body:'A gentle check-in for '+(habit.title||'your habit')+'. Open Sheesh’s Lyf when ready.',route:'sheeshLyf',done:false,maxLevel:1,repeatDaily:true}));
    }
    if(state.integrations.checkin.enabled&&state.integrations.checkin.reminders){const already=!!state.checkins[date];const targetDate=already?addDateDays(date,1):date;const checkTime=validTime(state.checkinTime)?state.checkinTime:'08:30';reminders.push(nativeReminder({id:'checkin:daily',kind:'checkin',localDate:targetDate,localTime:checkTime,dueAt:new Date(targetDate+'T'+checkTime).getTime(),repeatDaily:true,title:'Rumi · daily check-in',body:'Morning! Want to check in and see what today holds?',route:'rumi-daily',maxLevel:1}));}
    const active=state.focus.active;if(state.integrations.study.enabled&&state.integrations.study.reminders&&active&&Number(active.endsAt)>Date.now())reminders.push(nativeReminder({id:'study:'+String(active.id)+':'+String(active.phase)+':'+String(active.endsAt),kind:'study',dedupeDate:date,dueAt:Number(active.endsAt),title:active.phase==='break'?'Rumi · break is over':'Rumi · study session',body:active.phase==='break'?'Your break is over. Ready to return?':'Your focus session has ended. Take a breath and check in.',route:'rumi-daily',maxLevel:1}));
    const generation=++reconcileGeneration;let nativeStatus={notificationsEnabled:false};try{nativeStatus=await window.SheeshPlatform.getRumiReminderStatus?.()||nativeStatus}catch(_){}if(generation!==reconcileGeneration)return {ok:false,stale:true};
    const policy={paused:state.paused,notificationsEnabled:state.notificationsEnabled&&nativeStatus.notificationsEnabled!==false,maxIntervention:state.maxIntervention,quietEnabled:state.quietHours.enabled,quietStart:state.quietHours.start,quietEnd:state.quietHours.end,focus:{active:!!active,endsAt:Number(active?.endsAt)||0},integrations:{todo:state.integrations.todo.enabled,todoReminders:state.integrations.todo.reminders,habits:state.integrations.habits.enabled,habitReminders:state.integrations.habits.reminders,study:state.integrations.study.enabled&&state.integrations.study.reminders,checkin:state.integrations.checkin.enabled&&state.integrations.checkin.reminders}};
    const limited=reminders.sort((a,b)=>(a.kind==='checkin'?-1:b.kind==='checkin'?1:(a.dueAt||0)-(b.dueAt||0))).slice(0,200);return window.SheeshPlatform.syncRumiReminders(String(user||'guest'),state.paused||!state.notificationsEnabled||nativeStatus.notificationsEnabled===false?[]:limited,policy);
  }
  function getBriefing(){ 
    const date=today(),todo=state.integrations.todo.enabled&&state.integrations.todo.briefing?getTasks().filter(t=>!t.completed&&(t.due===date||!t.due)):[];
    const habits=state.integrations.habits.enabled&&state.integrations.habits.briefing?getHabits():[];
    const goals=state.integrations.goals.enabled&&state.integrations.goals.briefing?getGoals().filter(g=>!g.done&&g.targetDate===date):[];
    return {date,tasks:todo,habits,goals};
  }
  const dateLabel=s=>s?new Date(s+'T12:00:00').toLocaleDateString([],{month:'short',day:'numeric'}):'';
  function taskLine(t){const when=[t.due===today()?'Today':dateLabel(t.due),t.dueTime?new Date('2000-01-01T'+t.dueTime).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}):''].filter(Boolean).join(' · ');return '• '+(t.title||'Untitled task')+(when?' — '+when:'')+(t.priority&&t.priority!=='none'?' · '+t.priority+' priority':'')}
  function renderBriefing(data){
    if(!data.tasks.length&&!data.habits.length&&!data.goals.length){addMessage('rumi',dialogue('empty'));showQuickActions();return}
    const rows=[];
    if(data.tasks.length){rows.push('Today’s To-do list:');data.tasks.slice(0,6).forEach(t=>rows.push(taskLine(t)));if(data.tasks.length>6)rows.push('…and '+(data.tasks.length-6)+' more.');}
    if(data.habits.length)rows.push('',`Habits: ${data.habits.filter(h=>h.done).length}/${data.habits.length} complete today.`);
    if(data.goals.length)rows.push('',`Goals to keep in view: ${data.goals.slice(0,3).map(g=>g.title+' ('+Math.round(g.progress)+'%)').join(' · ')}`);
    rows.push('',dialogue(data.tasks.length>1?'multiple':'ready'));
    addMessage('rumi',rows.join('\n'));
    if(data.tasks.length)addAction('Open To-do',()=>window.ShytphoneTodos?.open?.());
    if(data.tasks.length)addAction('Start Study Mode',()=>startFocus());
  }
  function checkin(){
    const date=today(),now=Date.now();
    if(state.checkins[date])return false;
    const band=Core.timeBand(new Date(),state.timeZone||undefined),greeting=dialogue(band);
    state.checkins[date]={date,at:now,timezone:state.timeZone||Intl.DateTimeFormat().resolvedOptions().timeZone};state.lastCheckinAt=now;persist();reconcileNativeReminders();
    addMessage('rumi',greeting);renderBriefing(getBriefing());maybeOfferReport();return true;
  }
  function renderMessage(msg){if(!messagesEl)return;const row=document.createElement('article');row.className='rd-message '+(msg.who==='user'?'rd-user':'rd-rumi');row.dataset.messageId=msg.id;const avatar=document.createElement('span');avatar.className='rd-avatar';avatar.textContent=msg.who==='user'?'You':'♡';const body=document.createElement('div');body.className='rd-bubble';body.textContent=msg.text;row.append(avatar,body);messagesEl.append(row);messagesEl.scrollTop=messagesEl.scrollHeight;}
  function replayMessages(){if(!messagesEl)return;messagesEl.replaceChildren();state.messages.slice(-30).forEach(renderMessage)}
  function addAction(label,action){const b=document.createElement('button');b.type='button';b.className='rd-action';b.textContent=label;b.addEventListener('click',action);actionsEl?.append(b)}
  function clearActions(){actionsEl?.replaceChildren()}
  function showQuickActions(){clearActions();[['Add a task','task'],['Plan my study day','study'],['Add a habit','habit'],['Review my goals','goals']].forEach(([label,kind])=>addAction(label,()=>{if(kind==='task'){inputEl?.focus();if(inputEl)inputEl.placeholder='Tell Rumi what you need to do...'}else if(kind==='study')startFocus();else if(kind==='habit'){window.ShytphoneOpenApp?.('sheeshLyf');window.ShytphoneLyf?.showTab?.('habits')}else{window.ShytphoneOpenApp?.('goals')}}))}
  let overlay,openButton,messagesEl,actionsEl,inputEl,sendButton,focusTicker;
  function mount(){
    if(document.getElementById('rumiDailyChat'))return;
    overlay=document.createElement('section');overlay.id='rumiDailyChat';overlay.className='rd-panel hidden';overlay.setAttribute('role','dialog');overlay.setAttribute('aria-label','Rumi conversation');
    overlay.innerHTML='<header class="rd-head"><span class="rd-avatar">♡</span><div><strong id="rdName">Rumi</strong><small>your daily companion</small></div><button type="button" data-rd-settings aria-label="Rumi settings">⚙</button><button type="button" data-rd-close aria-label="Close conversation">×</button></header><div class="rd-content"><div class="rd-messages" id="rdMessages" aria-live="polite"></div><div class="rd-actions" id="rdActions"></div><div id="rdFocus" class="rd-focus hidden"></div></div><form class="rd-compose"><textarea id="rdInput" rows="1" maxlength="500" placeholder="Tell Rumi what you need to do..."></textarea><button id="rdSend" type="submit" aria-label="Send">➤</button></form><div class="rd-settings hidden" id="rdSettings"></div>';
    document.body.append(overlay);messagesEl=overlay.querySelector('#rdMessages');actionsEl=overlay.querySelector('#rdActions');inputEl=overlay.querySelector('#rdInput');sendButton=overlay.querySelector('#rdSend');
    overlay.querySelector('[data-rd-close]').addEventListener('click',()=>{overlay.classList.add('hidden');chatOpen=false;persist()});
    overlay.querySelector('[data-rd-settings]').addEventListener('click',renderSettings);
    overlay.querySelector('.rd-compose').addEventListener('submit',e=>{e.preventDefault();submitInput()});
    inputEl.addEventListener('input',()=>{state.draft=inputEl.value;persist();inputEl.style.height='auto';inputEl.style.height=Math.min(110,inputEl.scrollHeight)+'px'});
    inputEl.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();submitInput()}});
    replayMessages();updateFocusView();
  }
  function toggleChat(){mount();overlay.classList.toggle('hidden');chatOpen=!overlay.classList.contains('hidden');if(chatOpen){inputEl.value=state.draft||'';if(!checkin())replayMessages();inputEl.focus({preventScroll:true});}persist()}
  function speak(kind,extra={}){return addMessage('rumi',dialogue(kind,extra))}
  function parseClock(text){const m=String(text).match(/\b(\d{1,2})(?::([0-5]\d))?\s*(am|pm)\b/i);if(!m)return null;let h=Number(m[1]),min=Number(m[2]||0);if(h<1||h>12)return null;if(m[3].toLowerCase()==='pm'&&h<12)h+=12;if(m[3].toLowerCase()==='am'&&h===12)h=0;return String(h).padStart(2,'0')+':'+String(min).padStart(2,'0')}
  function confirmTask(task){pendingTask={...task,requestId:task.requestId||('rumi:'+user+':'+Date.now().toString(36)+':'+Math.random().toString(36).slice(2,8))};const when=[task.date?dateLabel(task.date):'',task.time?new Date('2000-01-01T'+task.time).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}):'',task.duration?task.duration+' minutes':''].filter(Boolean).join(' · ');speak('confirmTask',{title:task.title,when:when?' — '+when:''});clearActions();addAction('Add to To-do',savePendingTask);addAction('Change it',()=>{inputEl.focus()});addAction('Cancel',()=>{pendingTask=null;clearActions();speak('ready')});}
  function savePendingTask(){if(!pendingTask)return;const api=window.ShytphoneTodos;if(typeof api?.createFromRumi!=='function'){speak('unavailable');return}const t={title:pendingTask.title,due:pendingTask.date||'',dueTime:pendingTask.time||'',duration:pendingTask.duration||0,priority:pendingTask.priority||'none',completed:false,subtasks:[]};const result=api.createFromRumi(t,pendingTask.requestId);if(!result?.ok||!result.task){speak('unavailable');return}const title=result.task.title;pendingTask=null;clearActions();addMessage('rumi',dialogue('taskAdded',{task:title}));}
  function handlePending(text){if(!pendingTask)return false;if(/^(no|cancel|never mind)$/i.test(text)){pendingTask=null;clearActions();speak('ready');return true}if(/^(yes|add it|confirm)$/i.test(text)){savePendingTask();return true}if(!pendingTask.title){pendingTask={title:text.replace(/[.!?]+$/,'').slice(0,140),date:'',time:'',duration:0,priority:'none'};confirmTask(pendingTask);return true}if(pendingTask.clarifyTime&&/^(am|pm)$/i.test(text)){const m=String(pendingTask.rawTime||'').match(/(\d{1,2})(?::([0-5]\d))?/);if(m){let h=Number(m[1]),minute=Number(m[2]||0);if(h<1||h>12){pendingTask=null;speak('error');return true}if(text.toLowerCase()==='pm'&&h<12)h+=12;if(text.toLowerCase()==='am'&&h===12)h=0;pendingTask.time=String(h).padStart(2,'0')+':'+String(minute).padStart(2,'0');pendingTask.date=pendingTask.date||today();pendingTask.clarifyTime=false;confirmTask(pendingTask);return true}}const time=parseClock(text);if(!pendingTask.time&&time){pendingTask.time=time;pendingTask.date=pendingTask.date||today();confirmTask(pendingTask);return true}return false}
  function submitInput(){const text=inputEl.value.trim();if(!text)return;inputEl.value='';state.draft='';inputEl.style.height='auto';persist();addMessage('user',text);if(handlePending(text))return;const intent=Core.parseTaskRequest(text);
    if(intent.intent==='create_task'){if(intent.missing.includes('title')){pendingTask={title:''};speak('askTitle');return}if(intent.missing.includes('time_meridian')){pendingTask={...intent,clarifyTime:true,rawTime:text.match(/\b\d{1,2}(?::[0-5]\d)?\b/)?.[0]||''};addMessage('rumi','Did you mean AM or PM?');return}if(intent.time&&!intent.date)intent.date=today();confirmTask(intent);return}
    if(intent.intent==='clarify'){if(intent.title){pendingTask=intent;speak(intent.missing.includes('time_meridian')?'askTime':'askTitle');return}addMessage('rumi',intent.question||dialogue('error'));return}
    if(intent.intent==='completion_request'){const t=getTasks().find(x=>x.title.toLowerCase()===String(intent.title||'').toLowerCase());if(t){addMessage('rumi',dialogue('completionGuard',{task:t.title}));clearActions();addAction('Open To-do',()=>window.ShytphoneTodos?.open?.());}else speak('completionGuard');return}
    if(intent.intent==='show_tasks'){showTaskList();return}if(intent.intent==='show_habits'){showHabitList();return}if(intent.intent==='show_goals'){showGoalList();return}if(intent.intent==='progress'){showProgress();return}if(intent.intent==='break'){startBreak();return}if(intent.intent==='start_focus'){startFocus();return}
    if(/^(what'?s next|next)$/i.test(text)){showNext();return}if(/^(remind me in|move this to tomorrow)/i.test(text)){addMessage('rumi','I can help you change that in To-do. I won’t move it without your confirmation there.');addAction('Open To-do',()=>window.ShytphoneTodos?.open?.());return}
    addMessage('rumi',dialogue('error'));
  }
  function showTaskList(){const tasks=getTasks().filter(t=>!t.completed).slice(0,8);addMessage('rumi',tasks.length?'Here are your open To-do tasks:\n'+tasks.map(taskLine).join('\n'):'There are no open tasks in the connected To-do list.');addAction('Open To-do',()=>window.ShytphoneTodos?.open?.())}
  function showNext(){const tasks=getTasks().filter(t=>!t.completed).sort((a,b)=>(a.due||'9999').localeCompare(b.due||'9999')||(b.priority==='high')-(a.priority==='high'));if(!tasks.length){addMessage('rumi',dialogue('empty'));showQuickActions();return}const t=tasks[0];addMessage('rumi','Next on your list: '+taskLine(t));addAction('Open To-do',()=>window.ShytphoneTodos?.open?.())}
  function showHabitList(){const habits=getHabits();addMessage('rumi',habits.length?'Today’s habits:\n'+habits.map(h=>'• '+h.title+' — '+(h.done?'done':'not checked yet')).join('\n'):'No habits are scheduled for today in the connected habits app.');addAction('Open Habits',()=>{window.ShytphoneOpenApp?.('sheeshLyf');window.ShytphoneLyf?.showTab?.('habits')})}
  function showGoalList(){const goals=getGoals();addMessage('rumi',goals.length?'Goals with progress:\n'+goals.slice(0,8).map(g=>'• '+g.title+' — '+Math.round(g.progress)+'%'+(g.targetDate?' · due '+dateLabel(g.targetDate):'')).join('\n'):'There are no active goals in the connected Goals app.');addAction('Open Goals',()=>window.ShytphoneOpenApp?.('goals'))}
  function showProgress(){const todos=getTasks(),due=todos.filter(t=>!t.due||t.due===today()),done=due.filter(t=>t.completed).length,habits=getHabits(),checked=habits.filter(h=>h.done).length;addMessage('rumi',`Here’s what the connected apps show today: ${done}/${due.length} To-do tasks complete; ${checked}/${habits.length} scheduled habits checked off.`);}
  function startFocus(minutes=25){if(state.focus.active)return updateFocusView();const session={id:'focus:'+Date.now().toString(36),startedAt:Date.now(),endsAt:Date.now()+minutes*60000,minutes,phase:'focus',completed:false};state.focus.active=session;persist();reconcileNativeReminders();events.publish('focus.started',{session:{...session}},'rumi-study');speak('focusStart');updateFocusView();clearInterval(focusTicker);focusTicker=setInterval(tickFocus,1000);}
  function startBreak(){if(!state.focus.active){addMessage('rumi','There isn’t an active focus round. Want to start one?');addAction('Start Study Mode',()=>startFocus());return}state.focus.active.phase='break';state.focus.active.endsAt=Date.now()+5*60000;persist();reconcileNativeReminders();speak('break');updateFocusView();}
  function tickFocus(){const s=state.focus.active;if(!s){clearInterval(focusTicker);return}const advanced=Core.advanceFocusSession(s,Date.now());if(!advanced.transitions){updateFocusView();return}const completed=advanced.completed.map((item,index)=>({id:String(s.id)+':'+item.endedAt,date:Core.dateKey(new Date(item.endedAt),state.timeZone||undefined),startedAt:item.startedAt,endedAt:item.endedAt,minutes:item.minutes,completed:true}));state.focus.history.push(...completed);state.focus.history=state.focus.history.slice(-120);persist();reconcileNativeReminders();for(const record of completed)events.publish('focus.completed',{session:{...record}},'rumi-study');if(chatOpen&&advanced.transitions===1)speak(advanced.phase==='break'?'focusDone':'return');updateFocusView();}
  function updateFocusView(){const el=document.getElementById('rdFocus');if(!el)return;const s=state.focus.active;if(!s){el.classList.add('hidden');return}el.classList.remove('hidden');const ms=Math.max(0,s.endsAt-Date.now()),m=String(Math.floor(ms/60000)).padStart(2,'0'),sec=String(Math.floor(ms%60000/1000)).padStart(2,'0');el.replaceChildren();const strong=document.createElement('strong');strong.textContent=s.phase==='break'?'Break':'Study Mode';const time=document.createElement('span');time.textContent=m+':'+sec;const stop=document.createElement('button');stop.textContent='End session';stop.onclick=()=>{clearInterval(focusTicker);state.focus.active=null;persist();reconcileNativeReminders();updateFocusView()};el.append(strong,time,stop);}
  async function requestReminderPermission(){const result=await window.SheeshPlatform?.requestRumiReminderPermission?.();if(result?.granted){state.notificationsEnabled=true;persist();reconcileNativeReminders();return true}addMessage('rumi','Android notifications are not enabled. Rumi can still check in while the app is open.');return false}
  function renderSettings(){
    const panel=document.getElementById('rdSettings');if(!panel)return;panel.classList.toggle('hidden');if(panel.classList.contains('hidden'))return;
    const masters=Object.entries(state.integrations).map(([id,prefs])=>'<label><input type="checkbox" data-pref="'+id+'" '+(prefs.enabled?'checked':'')+'> '+id[0].toUpperCase()+id.slice(1)+' integration</label>').join('');
    const appOptions=Object.entries(state.integrations).map(([id,prefs])=>'<div class="rd-app-options"><strong>'+id[0].toUpperCase()+id.slice(1)+'</strong>'+Object.keys(prefs).filter(key=>key!=='enabled').map(option=>'<label><input type="checkbox" data-integration-option="'+id+':'+option+'" '+(prefs[option]?'checked':'')+'>'+option+'</label>').join('')+'</div>').join('');
    panel.innerHTML='<h3>Rumi preferences</h3>'+masters+'<h4>What each app shares</h4>'+appOptions+'<label><input type="checkbox" data-notifications '+(state.notificationsEnabled?'checked':'')+'> Allow Rumi reminder notifications</label><button type="button" data-request-notifications>Enable Android notifications</button><label><input type="checkbox" data-quiet '+(state.quietHours.enabled?'checked':'')+'> Quiet hours</label><div class="rd-settings-row"><label>Quiet from <input type="number" min="0" max="23" data-quiet-start value="'+state.quietHours.start+'"></label><label>until <input type="number" min="0" max="23" data-quiet-end value="'+state.quietHours.end+'"></label></div><label>Accountability level <input type="range" min="1" max="4" data-level value="'+state.maxIntervention+'"></label><label>Daily check-in <input type="time" data-checkin-time value="'+state.checkinTime+'"></label><label>Daily report time <input type="time" data-report-time value="'+state.reportTime+'"></label><label><input type="checkbox" data-focus-return '+(state.focusReturnEnabled?'checked':'')+'> Optional focus return nudges (page visibility only; no app names or screen contents)</label><label><input type="checkbox" data-pause '+(state.paused?'checked':'')+'> Pause Rumi reminders</label><button type="button" data-settings-done>Done</button>';
    panel.querySelectorAll('[data-pref]').forEach(el=>el.addEventListener('change',()=>{state.integrations[el.dataset.pref].enabled=el.checked;persist();reconcileNativeReminders()}));
    panel.querySelectorAll('[data-integration-option]').forEach(el=>el.addEventListener('change',()=>{const [id,key]=el.dataset.integrationOption.split(':');if(state.integrations[id]){state.integrations[id][key]=el.checked;persist();reconcileNativeReminders()}}));
    panel.querySelector('[data-notifications]').onchange=async e=>{state.notificationsEnabled=e.target.checked;persist();if(state.notificationsEnabled&&window.SheeshPlatform?.isNativeAndroid)await requestReminderPermission();else reconcileNativeReminders()};
    panel.querySelector('[data-request-notifications]').onclick=()=>requestReminderPermission();
    panel.querySelector('[data-focus-return]').onchange=e=>{state.focusReturnEnabled=e.target.checked;persist()};
    panel.querySelector('[data-quiet]').onchange=e=>{state.quietHours.enabled=e.target.checked;persist();reconcileNativeReminders()};panel.querySelector('[data-quiet-start]').onchange=e=>{state.quietHours.start=Math.max(0,Math.min(23,Number(e.target.value)));persist();reconcileNativeReminders()};panel.querySelector('[data-quiet-end]').onchange=e=>{state.quietHours.end=Math.max(0,Math.min(23,Number(e.target.value)));persist();reconcileNativeReminders()};panel.querySelector('[data-level]').onchange=e=>{state.maxIntervention=Number(e.target.value);persist();reconcileNativeReminders()};panel.querySelector('[data-report-time]').onchange=e=>{state.reportTime=e.target.value||'21:00';persist();syncNativeDailyReport().then(flushNativeDailyReports)};panel.querySelector('[data-checkin-time]').onchange=e=>{state.checkinTime=e.target.value||'08:30';persist();reconcileNativeReminders()};panel.querySelector('[data-pause]').onchange=e=>{state.paused=e.target.checked;persist();reconcileNativeReminders()};panel.querySelector('[data-settings-done]').onclick=()=>panel.classList.add('hidden');
  }
  function eventReaction(event){if(event.type==='task.postponed'&&event.source==='todo'){const t=event.payload.task||{};if(chatOpen)addMessage('rumi',dialogue('postponed',{task:t.title}));}if(event.type==='task.completed'){ const t=event.payload.task||{};addMessage('rumi',dialogue('completed',{task:t.title||'That task'}));if(window.ShytphoneCompanion?.reactToDailyEvent)window.ShytphoneCompanion.reactToDailyEvent('happy',dialogue('completed',{task:t.title||'That task'}));}
    if(event.type==='habit.completed'&&state.integrations.habits.enabled)addMessage('rumi','Habit checked off: '+(event.payload.habit?.title||'your habit')+'. Nice work. 💜');
    if(event.type==='goal.milestone_reached'&&state.integrations.goals.enabled)addMessage('rumi','A real milestone was reached in '+(event.payload.goal?.title||'your goal')+'. That progress came from you. ✨');
    if(event.type==='goal.progress_updated'&&state.integrations.goals.enabled)addMessage('rumi',(event.payload.goal?.title||'Your goal')+' now shows '+Math.round(event.payload.goal?.progress||0)+'% in Goals.');
  }
  function notify(title,body,identifier=''){if(!state.notificationsEnabled||isQuiet()||state.focus.active?.phase==='focus')return false;const id=title+':'+today()+':'+identifier;try{window.ShytphoneNotifications?.notify?.({app:'Rumi',title,body,route:'rumi-daily'})}catch(_){};try{window.SheeshPlatform?.notifyNative?.({title:'Rumi · '+title,body,id:Math.abs(id.split('').reduce((n,c)=>((n*31+c.charCodeAt(0))|0),7))||1})}catch(_){};try{window.dispatchEvent(new CustomEvent('rumi:notification',{detail:{title,body}}))}catch(_){};return true}
  function evaluateReminders(){
    if(window.SheeshPlatform?.isNativeAndroid)return;
    if(isQuiet()||state.focus.active?.phase==='focus')return;
    const now=Date.now(),date=today();
    for(const t of getTasks()){
      if(t.completed||!state.integrations.todo.reminders)continue;
      const dueDate=t.due||date;if(dueDate!==date)continue;
      const dueAt=new Date(date+'T'+(t.dueTime||'09:00')).getTime();
      const key=date+':'+t.id,record=state.reminded[key]&&typeof state.reminded[key]==='object'?state.reminded[key]:{at:0,count:0};
      if(state.ignored[key]||Number(state.snoozed[t.id])>now)continue;
      const snoozeExpired=Number(state.snoozed[t.id])>0&&Number(state.snoozed[t.id])<=now;if(snoozeExpired)delete state.snoozed[t.id];
      let kind=null,level=Math.max(1,Math.min(state.maxIntervention,Number(record.count||0)+1));
      if(dueAt>now&&dueAt-now<=15*60000&&!record.count)kind='upcoming';
      else if(dueAt<=now){
        if(snoozeExpired)kind='overdue';
        else if(!record.count)kind='due';
        else {const delays=[15,30,60,120],cooldown=delays[Math.min(3,level-2)]*60000;if(level<=state.maxIntervention&&now-record.at>=cooldown)kind='overdue'}
      }
      if(!kind)continue;
      if(kind==='overdue'&&level>state.maxIntervention)continue;
      const text=dialogue(kind==='overdue'&&level>=4?'overdue4':kind==='overdue'&&level>=3?'overdue3':kind,{task:t.title,level});
      record.at=now;record.count=kind==='upcoming'?Math.max(1,record.count):level;state.reminded[key]=record;persist();
      notify(kind==='due'?'Rumi · task due':kind==='upcoming'?'Rumi · coming up':'Rumi · gentle check-in',text,t.id);
      if(chatOpen){addMessage('rumi',text);clearActions();addAction('Open To-do',()=>window.ShytphoneTodos?.open?.());addAction('Snooze 30 min',()=>snoozeTask(t.id,30,key));addAction('Dismiss today',()=>dismissReminder(t.id,key));}
    }
  }
  function dismissReminder(taskId,key=today()+':'+taskId){const n=Number(state.reminded[key]?.count)||0;state.reminded[key]={...(state.reminded[key]||{}),count:Math.min(state.maxIntervention,n+1),dismissedAt:Date.now()};state.ignored[key]=true;persist()}
  function snoozeTask(taskId,minutes=30,key=today()+':'+taskId){state.snoozed[taskId]=Date.now()+Math.max(5,Math.min(240,minutes))*60000;if(state.reminded[key])state.reminded[key].at=Date.now();persist()}
  function reportData(){const date=today(),modules=state.integrations;const allTasks=modules.todo.enabled&&modules.todo.report?getTasks():[];const todays=allTasks.filter(t=>t.due===date||(!t.due&&t.created&&Core.dateKey(new Date(t.created),state.timeZone||undefined)===date));const completed=todays.filter(t=>t.completed),pending=todays.filter(t=>!t.completed);const habits=modules.habits.enabled&&modules.habits.report?getHabits():[];const goals=modules.goals.enabled&&modules.goals.report?getGoals():[];const focus=state.focus.history.filter(s=>s.date===date&&s.completed);return {date,tasks:{total:todays.length,completed:completed.length,pending:pending.map(t=>t.title),completedTitles:completed.map(t=>t.title),postponed:pending.filter(t=>t.postponedUntil).map(t=>t.title)},habits:{total:habits.length,completed:habits.filter(h=>h.done).length,items:habits.map(h=>({title:h.title,done:h.done}))},goals:goals.map(g=>({title:g.title,progress:Number(g.progress)||0,targetDate:g.targetDate||'',milestones:(g.milestones||[]).filter(m=>m.done).map(m=>m.title)})),focus:{sessions:focus.length,minutes:focus.reduce((n,s)=>n+Number(s.minutes||0),0)}}}
  function generateReport(){const d=reportData();const useful=d.tasks.total||d.habits.total||d.goals.length||d.focus.sessions;const lines=[];if(!useful)lines.push("Today was quiet, and that's okay. Tomorrow is another chance.");else{
      lines.push('Daily facts from your connected apps:');lines.push(`Tasks: ${d.tasks.completed}/${d.tasks.total} completed.`);if(d.tasks.completedTitles.length)lines.push('Completed: '+d.tasks.completedTitles.join(', ')+'.');if(d.tasks.pending.length)lines.push('Pending: '+d.tasks.pending.join(', ')+'.');if(d.tasks.postponed.length)lines.push('Postponed: '+d.tasks.postponed.join(', ')+'.');if(d.habits.total)lines.push(`Habits: ${d.habits.completed}/${d.habits.total} scheduled habits checked off.`);if(d.goals.length)lines.push('Goal progress: '+d.goals.slice(0,5).map(g=>g.title+' '+Math.round(g.progress)+'%').join('; ')+'.');if(d.focus.sessions)lines.push(`Focus sessions recorded: ${d.focus.sessions} (${d.focus.minutes} minutes).`);lines.push('Rumi’s note: You showed up for the parts recorded above. Anything unfinished can be reviewed tomorrow.');
    }return {data:d,text:lines.join('\n\n')}}
  function maybeOfferReport(){if(window.SheeshPlatform?.isNativeAndroid||isQuiet()||!state.integrations.journal.enabled||!state.integrations.journal.report)return;const [h,m]=String(state.reportTime||'21:00').split(':').map(Number);const date=today();if(localHour()*60+(new Date().getMinutes())<h*60+m)return;if(state.checkins[date]?.reportSaved||state.pendingReport)return;if(Date.now()-Number(state.reportLastCreatedAt||0)<20*60*60*1000)return;const report=generateReport();state.pendingReport={date:report.data.date,text:report.text};persist();saveReport(report.text,report.data.date)}
  function saveReport(text,reportDate=today()){const api=window.ShytphoneClaudeJournal;if(!state.integrations.journal.enabled||typeof api?.createRumiReport!=='function'){state.pendingReport={date:reportDate,text};persist();return false}const result=api.createRumiReport(reportDate,text);if(!result?.ok){state.pendingReport={date:reportDate,text};persist();return false}state.checkins[reportDate]={...(state.checkins[reportDate]||{}),reportSaved:true};state.reportLastCreatedAt=Date.now();if(state.pendingReport?.date===reportDate)state.pendingReport=null;persist();if(chatOpen)addMessage('rumi',result.localOnly?'Saved today’s factual report to this device’s Journal copy. It can sync when Journal is available.':'Saved today’s factual report to Journal. 💜');return true}
  function retryPendingReport(){if(window.SheeshPlatform?.isNativeAndroid){syncNativeDailyReport().then(flushNativeDailyReports);return}const pending=state.pendingReport;if(!isQuiet()&&pending&&state.integrations.journal.enabled&&state.integrations.journal.report)saveReport(pending.text,pending.date)}
  function startReportScheduler(){setInterval(()=>{evaluateReminders();maybeOfferReport();retryPendingReport()},60000);document.addEventListener('visibilitychange',()=>{if(!document.hidden){tickFocus();evaluateReminders();maybeOfferReport();retryPendingReport();reconcileNativeReminders()}})}
  function setTimeZone(zone){try{new Intl.DateTimeFormat('en',{timeZone:zone}).format();state.timeZone=zone;persist();reconcileNativeReminders();return true}catch(_){return false}}
  window.RumiIntegration={subscribe:events.subscribe,publish:events.publish,types:events.types,settings:()=>clone(state.integrations),setIntegration(id,patch){if(!Object.hasOwn(state.integrations,id)||!patch||typeof patch!=='object')return false;const allowed=Object.keys(state.integrations[id]);for(const [key,value] of Object.entries(patch))if(allowed.includes(key)&&typeof value==='boolean')state.integrations[id][key]=value;persist();reconcileNativeReminders();return true},snapshot:getBriefing,open:()=>{mount();if(overlay.classList.contains('hidden'))toggleChat();else checkin()},checkin,send:text=>{if(!chatOpen)toggleChat();if(inputEl){inputEl.value=String(text||'');submitInput()}},startFocus,snoozeTask,dismissReminder,reportData,generateReport,saveReport,getState:()=>clone(state),setTimeZone,reconcileNativeReminders,requestNotifications:requestReminderPermission};
  const messagesElGetter=()=>document.getElementById('rdMessages');
  function handleRumiOpen(event){const route=event.detail?.route;if(route==='todo')window.ShytphoneOpenApp?.('todo');else if(route==='sheeshLyf'){window.ShytphoneOpenApp?.('sheeshLyf');setTimeout(()=>window.ShytphoneLyf?.showTab?.('habits'),0)}else toggleChat()}
  document.addEventListener('DOMContentLoaded',mount);window.addEventListener('rumi:open-daily',handleRumiOpen);mount();
  if(window.__pendingRumiRoute){const route=window.__pendingRumiRoute;delete window.__pendingRumiRoute;handleRumiOpen({detail:{route}})}
  events.subscribe(eventReaction);
  events.subscribe(event=>{if(['task.created','task.updated','task.completed','task.postponed','habit.completed'].includes(event.type))reconcileNativeReminders()});
  document.addEventListener('visibilitychange',()=>{if(state.focusReturnEnabled&&state.focus.active?.phase==='focus'){if(document.hidden){state.focusAwayAt=Date.now();persist()}else if(state.focusAwayAt){const away=Date.now()-state.focusAwayAt;state.focusAwayAt=0;persist();if(away>60000&&!isQuiet())addMessage('rumi','Welcome back. I only noticed the page was away; I did not record what you viewed. Ready when you are.')}}});
  const C=window.SheeshCore;if(C?.on){let prior=new Map((C.list('h')||[]).map(h=>[h.id,!!C.done(h.id,today())]));C.on(()=>{const date=today(),current=new Map((C.list('h')||[]).map(h=>[h.id,!!C.done(h.id,date)]));for(const h of C.list('h')||[])if(!prior.get(h.id)&&current.get(h.id))events.publish('habit.completed',{habit:{id:h.id,title:h.title,date}},'habits');prior=current;reconcileNativeReminders()})}
  startReportScheduler();reconcileNativeReminders();try{window.Capacitor?.Plugins?.App?.addListener?.('resume',()=>{tickFocus();reconcileNativeReminders();evaluateReminders();maybeOfferReport();retryPendingReport()})?.catch?.(()=>{})}catch(_){}if(state.focus.active){if(state.focus.active.endsAt<=Date.now())tickFocus();else{focusTicker=setInterval(tickFocus,1000);}}
})();
