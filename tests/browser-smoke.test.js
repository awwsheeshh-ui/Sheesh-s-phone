import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';

const activeDoms=new Set();
afterEach(()=>{for(const dom of activeDoms){dom.window.close();activeDoms.delete(dom)}});

function makeApp({initial={},call,plugins={},legacyNotes=false}={}) {
  const errors=[];
  const virtualConsole=new VirtualConsole();virtualConsole.on('jsdomError',err=>errors.push(err));
  const dom=new JSDOM((legacyNotes ? readFileSync('web/index.html','utf8').replace('data-open="notesPro" data-launcher-id="app:notesPro"','data-open="notes" data-launcher-id="app:notesPro"') : readFileSync('web/index.html','utf8')),{url:'https://shytphone.test/',runScripts:'outside-only',pretendToBeVisual:true,virtualConsole});
  const {window}=dom;activeDoms.add(dom);
  const closeWindow=window.close.bind(window);window.close=()=>{activeDoms.delete(dom);closeWindow()};
  for(const [k,v] of Object.entries(initial))window.localStorage.setItem(k,v);
  window.Telegram={WebApp:{initDataUnsafe:{user:{id:123}},ready(){},expand(){},BackButton:{show(){},hide(){},onClick(fn){window.__back=fn}},showAlert(){},Serverless:{call:call||((name,input,cb)=>{
    const defaults={preferences:{data:null,revision:0},goals:{goals:[],tasks:[],revision:0},todos:{data:null,revision:0},notes:{notes:[],updatedAt:0},journal:{entries:[],updatedAt:0},shytlyf:{data:null,updatedAt:0}};
    cb(null,defaults[name]||{ok:true});
  })}}};
  window.confirm=()=>true;window.alert=()=>{};window.prompt=()=>null;window.Capacitor={Plugins:plugins};
  for(const file of ['logos','widget-gallery/registry','widget-gallery/data','widget-gallery/render','widget-gallery/render-connected','widget-gallery/runtime','widget-gallery/home','widget-gallery/ui','launcher','app','music-pro-core','music-pro-visualizers','music-pro','music-pro-ui','goals','preferences','records-model','records','lyf-pro-core','lyf-pro'])window.eval(file==='app'&&legacyNotes ? readFileSync(`web/js/${file}.js`,'utf8').replace("notes: 'notesPro'", "notes: 'notes'").replace("if (name === 'notesPro')", "if (name === 'notes') { notesView?.classList.remove('hidden'); if (notesLoaded) renderNotes(); else loadNotesFromCloud(); } if (name === 'notesPro')") : readFileSync(`web/js/${file}.js`,'utf8'));
  return {dom,window,errors};
}

test('real DOM: Journal opens from the single Journal tile',()=>{
  const {dom,window,errors}=makeApp();
  const d=window.document;
  const tile=d.querySelector('[data-open="journal"]');
  assert.ok(tile);
  assert.equal(tile.textContent.trim(),'Journal');
  tile.click();
  assert.equal(d.getElementById('claudeJournalView').classList.contains('hidden'),false);
  assert.equal(d.getElementById('journalView'),null);
  assert.equal(d.getElementById('journalArenaView'),null);
  assert.equal(errors.length,0,errors.map(e=>e.message).join('; '));
  dom.window.close();
});

test('real DOM: Goals opens, creates a goal and navigates back',()=>{
  const {dom,window,errors}=makeApp();
  const d=window.document;
  d.querySelector('[data-open="goals"]').click();
  assert.equal(d.getElementById('goalsView').classList.contains('hidden'),false);
  d.querySelector('[data-goal-create]').click();
  assert.match(d.getElementById('goalsView').textContent,/Select life area/);
  d.querySelector('[data-area-skip]').click();
  const form=d.getElementById('lgCreateForm');form.elements.title.value='Read more';
  form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
  assert.match(d.getElementById('goalsView').textContent,/Read more/);
  assert.equal(window.SheeshNavigateBack(),true);
  assert.match(d.getElementById('goalsView').textContent,/My goals/);
  assert.equal(errors.length,0);
  dom.window.close();
});

test('real DOM: Goals conflict resolution backs up the remote copy before overwriting',()=>{
  const prefix='shytphone:user:123:';const calls=[];
  const {dom,window,errors}=makeApp({initial:{[prefix+'shytphone-goals-v1']:JSON.stringify([{id:'local',title:'Local'}]),[prefix+'shytphone-goal-tasks-v1']:'[]',[prefix+'shytphone-goals-sync-v1']:JSON.stringify({revision:1,dirty:true})},call(name,input,cb){
    calls.push({name,input});
    if(name==='goals'&&input.action==='load')cb(null,{goals:[{id:'remote',title:'Remote'}],tasks:[],revision:2});
    else if(name==='goals'&&input.action==='save')cb(null,{ok:true,revision:3});
    else if(name==='preferences')cb(null,{data:null,revision:0});else cb(null,{});
  }});
  window.document.querySelector('[data-open="goals"]').click();
  const button=window.document.querySelector('[data-goals-resolve]');assert.ok(button);button.click();
  const backup=JSON.parse(window.localStorage.getItem(prefix+'shytphone-goals-conflict-backup-v1'));
  assert.equal(backup.goals[0].title,'Remote');
  const save=calls.find(c=>c.name==='goals'&&c.input.action==='save');
  assert.equal(save.input.revision,2);assert.equal(save.input.goals[0].title,'Local');
  assert.equal(errors.length,0);
  dom.window.close();
});

test('real DOM: Notes automatically merges an unsynced device copy with cloud notes',async()=>{
  const prefix='shytphone:user:123:';const calls=[];
  const local=[{id:'a',title:'Local',content:'local',updated:20}];
  const remote=[{id:'b',title:'Cloud',content:'cloud',updated:10}];
  const {dom,window,errors}=makeApp({legacyNotes:true,initial:{[prefix+'shytphone-notes-unsynced-v1']:JSON.stringify(local)},call(name,input,cb){
    calls.push({name,input});
    if(name==='notes'&&input.action==='load')cb(null,{notes:remote,updatedAt:42});
    else if(name==='notes'&&input.action==='save')cb(null,{ok:true,updatedAt:43});
    else if(name==='preferences')cb(null,{data:null,revision:0});else cb(null,{});
  }});
  const d=window.document;d.querySelector('[data-open="notes"]').click();
  assert.equal(d.getElementById('notesSyncResolve'),null);assert.equal(d.getElementById('notesSyncBackup'),null);
  assert.match(d.getElementById('notesGrid').textContent,/Local/);assert.match(d.getElementById('notesGrid').textContent,/Cloud/);
  await new Promise(resolve=>setTimeout(resolve,500));
  const save=calls.find(c=>c.name==='notes'&&c.input.action==='save');
  assert.ok(save,'merged notes are automatically sent to cloud');assert.equal(save.input.expectedUpdatedAt,42);
  assert.equal(JSON.stringify(save.input.notes.map(n=>n.title).sort()),JSON.stringify(['Cloud','Local']));
  assert.equal(window.localStorage.getItem(prefix+'shytphone-notes-unsynced-v1'),null,'backup is cleared after successful sync');
  assert.equal(errors.length,0);dom.window.close();
});

test('real DOM: To-Do conflict can choose cloud while retaining a local backup',()=>{
  const prefix='shytphone:user:123:';
  const local=[{id:'a',title:'Local task',listId:'personal',subtasks:[]}];
  const remote={todos:[{id:'b',title:'Cloud task',listId:'personal',subtasks:[]}],lists:[{id:'personal',name:'Personal',color:'#fff'}]};
  const {dom,window,errors}=makeApp({initial:{[prefix+'shytphone-todos-v1']:JSON.stringify(local),[prefix+'shytphone-todos-sync-v1']:JSON.stringify({revision:1,dirty:true})},call(name,input,cb){
    if(name==='todos')cb(null,{data:remote,revision:2});else if(name==='preferences')cb(null,{data:null,revision:0});else cb(null,{});
  }});
  let confirms=0;window.confirm=()=>++confirms===2;
  window.document.querySelector('[data-open="todo"]').click();window.document.getElementById('todoSyncResolve').click();
  assert.equal(JSON.parse(window.localStorage.getItem(prefix+'shytphone-todos-conflict-backup-v1')).todos[0].title,'Local task');
  assert.match(window.document.getElementById('todoList').textContent,/Cloud task/);
  assert.equal(errors.length,0);dom.window.close();
});

test('real DOM: Shyt Lyf conflict keeps a backup before using cloud data',()=>{
  const prefix='shytphone:user:123:';
  const local={vision:'Local vision',goals:[],habits:[],plan:[],journal:[],events:[],checkins:[],settings:{}};
  const remote={vision:'Cloud vision',goals:[],habits:[],plan:[],journal:[],events:[],checkins:[],settings:{}};
  const {dom,window,errors}=makeApp({initial:{[prefix+'shytphone-shyt-lyf-v1']:JSON.stringify(local),[prefix+'shytphone-shyt-lyf-sync-v1']:JSON.stringify({version:10,dirty:true})},call(name,input,cb){
    if(name==='shytlyf')cb(null,{data:remote,updatedAt:11});else if(name==='preferences')cb(null,{data:null,revision:0});else cb(null,{});
  }});
  let confirms=0;window.confirm=()=>++confirms===2;
  window.document.querySelector('[data-open="shytlyf"]').click();
  const button=window.document.getElementById('lyfSyncResolve');assert.equal(button.classList.contains('hidden'),false);button.click();
  assert.equal(JSON.parse(window.localStorage.getItem(prefix+'shytphone-shyt-lyf-conflict-backup-v1')).vision,'Local vision');
  assert.equal(JSON.parse(window.localStorage.getItem(prefix+'shytphone-shyt-lyf-v1')).vision,'Cloud vision');
  assert.equal(errors.length,0);dom.window.close();
});

test('real DOM: opening a legacy note removes active HTML and unsafe links',()=>{
  const notes=[{id:'n',title:'<img src=x onerror=evil()>',content:'<p>Hello <b>safe</b><a href="javascript:evil()" onclick="evil()">link</a><img src=x onerror="evil()"><svg onload="evil()"></svg></p>'}];
  const {dom,window,errors}=makeApp({legacyNotes:true,call(name,input,cb){
    if(name==='notes')cb(null,{notes,updatedAt:1});else if(name==='preferences')cb(null,{data:null,revision:0});else cb(null,{});
  }});
  window.document.querySelector('[data-open="notes"]').click();window.document.querySelector('.note-card').click();
  const editor=window.document.getElementById('editorContent');
  assert.ok(editor.querySelector('b'));assert.equal(editor.querySelector('img'),null);assert.equal(editor.querySelector('svg'),null);
  assert.equal(editor.querySelector('a').getAttribute('href'),null);assert.equal(editor.querySelector('a').hasAttribute('onclick'),false);
  assert.equal(window.document.getElementById('editorTitle').querySelector('img'),null);
  assert.equal(errors.length,0);dom.window.close();
});

test('real DOM: custom To-Do list is created and stored without tasks',()=>{
  const {dom,window,errors}=makeApp();window.prompt=()=> 'Study';
  window.document.querySelector('[data-open="todo"]').click();window.document.getElementById('todoFilterBtn').click();
  [...window.document.querySelectorAll('#listSheetItems button')].find(b=>b.textContent.includes('Create list')).click();
  const lists=JSON.parse(window.localStorage.getItem('shytphone:user:123:shytphone-todo-lists-v1'));
  assert.ok(lists.some(l=>l.name==='Study'));assert.equal(errors.length,0);dom.window.close();
});

test('real DOM: Phone settings persist theme and remove simulated Android navigation shell',()=>{
  const {dom,window,errors}=makeApp();window.document.querySelector('[data-open="settings"]').click();
  const d=window.document;
  assert.equal(d.getElementById('systemNav'),null);
  assert.equal(d.getElementById('recentApps'),null);
  assert.equal(d.getElementById('navAutoHideToggle'),null);
  const theme=d.getElementById('themeToggle');
  theme.click();assert.equal(d.body.dataset.theme,'light');assert.equal(theme.getAttribute('aria-checked'),'true');
  const saved=JSON.parse(window.localStorage.getItem('shytphone:user:123:shytphone-phone-ui-v1'));assert.equal(saved.theme,'light');
  assert.ok(d.getElementById('rumiNativeToggle'));
  assert.equal(errors.length,0);dom.window.close();
});

test('real DOM: Shyt Lyf Goal tab mounts the actual Goals app and returns in-app',()=>{
  const data={vision:'',goals:[],habits:[],plan:[],journal:[],events:[],checkins:[],settings:{}};
  const {dom,window,errors}=makeApp({legacyNotes:true,call(name,input,cb){if(name==='shytlyf')cb(null,{data,updatedAt:1});else if(name==='goals')cb(null,{data:{goals:[],tasks:[]},revision:1});else if(name==='preferences')cb(null,{data:null,revision:0});else cb(null,{})}});
  window.document.querySelector('[data-open="shytlyf"]').click();window.document.querySelector('[data-lyf-tab="goals"]').click();
  const goalApp=window.document.getElementById('goalsView');assert.equal(goalApp.parentElement.id,'lyfPanel');assert.ok(goalApp.querySelector('[data-goal-create]'));
  goalApp.querySelector('[data-goals-close]').click();assert.equal(window.document.getElementById('shytLyfView').classList.contains('hidden'),false);assert.equal(goalApp.classList.contains('hidden'),true);
  assert.equal(errors.length,0);dom.window.close();
});

test('real DOM: Shyt Lyf To-do tab mounts the real To-Do app and restores it when switching tabs',()=>{
  const {dom,window,errors}=makeApp();window.document.querySelector('[data-open="shytlyf"]').click();
  const todo=window.document.getElementById('todoView');assert.equal(todo.parentElement.id,'lyfPanel');assert.ok(todo.querySelector('#todoFab'));
  window.document.querySelector('[data-lyf-tab="habits"]').click();assert.notEqual(todo.parentElement.id,'lyfPanel');
  assert.equal(errors.length,0,errors.join('\n'));dom.window.close();
});

test('Goals subtasks automatically complete and reopen their parent task',()=>{
  const prefix='shytphone:user:123:';
  const goals=[{id:'goal1',title:'Study',area:'Education',milestones:[],progressHistory:[]}];
  const tasks=[{id:'task1',goalId:'goal1',title:'Revise',done:false,subtasks:[{id:'s1',title:'One',done:false},{id:'s2',title:'Two',done:false}]}];
  const {dom,window,errors}=makeApp({initial:{[prefix+'shytphone-goals-v1']:JSON.stringify(goals),[prefix+'shytphone-goal-tasks-v1']:JSON.stringify(tasks),[prefix+'shytphone-goals-sync-v1']:JSON.stringify({revision:1,dirty:false})},call(name,input,cb){
    if(name==='goals'&&input.action==='load')cb(null,{goals,tasks,revision:1});else if(name==='preferences')cb(null,{data:null,revision:0});else cb(null,{ok:true,revision:2});
  }});
  const d=window.document;d.querySelector('[data-open="goals"]').click();d.querySelector('[data-goal-open="goal1"]').click();d.querySelector('[data-tab="tasks"]').click();
  d.querySelector('[data-task-toggle-expand="task1"]').click();
  d.querySelector('[data-inline-subtask="task1|s1"]').click();
  assert.equal(JSON.parse(window.localStorage.getItem(prefix+'shytphone-goal-tasks-v1'))[0].done,false);
  assert.equal(d.querySelector('[data-sublist="task1"]').hidden,false);
  d.querySelector('[data-inline-subtask="task1|s2"]').click();
  assert.equal(JSON.parse(window.localStorage.getItem(prefix+'shytphone-goal-tasks-v1'))[0].done,true);
  assert.ok(d.querySelector('[data-task-done="task1"]').classList.contains('done'));
  d.querySelector('[data-inline-subtask="task1|s1"]').click();
  assert.equal(JSON.parse(window.localStorage.getItem(prefix+'shytphone-goal-tasks-v1'))[0].done,false);
  assert.equal(errors.length,0);dom.window.close();
});

test('adding an unfinished subtask reopens a completed Goals task',()=>{
  const prefix='shytphone:user:123:';const goals=[{id:'g',title:'Goal',milestones:[],progressHistory:[]}];
  const tasks=[{id:'t',goalId:'g',title:'Task',done:true,subtasks:[{id:'s',title:'Done',done:true}]}];
  const {dom,window,errors}=makeApp({initial:{[prefix+'shytphone-goals-v1']:JSON.stringify(goals),[prefix+'shytphone-goal-tasks-v1']:JSON.stringify(tasks),[prefix+'shytphone-goals-sync-v1']:JSON.stringify({revision:1,dirty:false})},call(name,input,cb){if(name==='goals'&&input.action==='load')cb(null,{goals,tasks,revision:1});else if(name==='preferences')cb(null,{data:null,revision:0});else cb(null,{ok:true,revision:2})}});
  const d=window.document;d.querySelector('[data-open="goals"]').click();d.querySelector('[data-goal-open="g"]').click();d.querySelector('[data-tab="tasks"]').click();d.querySelector('[data-task-toggle-expand="t"]').click();d.querySelector('[data-subtask-plus="t"]').click();
  const form=d.querySelector('[data-inline-add="t"]');form.elements.title.value='Next step';form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
  const saved=JSON.parse(window.localStorage.getItem(prefix+'shytphone-goal-tasks-v1'))[0];assert.equal(saved.done,false);assert.equal(saved.subtasks.length,2);
  assert.equal(d.querySelector('[data-sublist="t"]').hidden,false);assert.equal(errors.length,0);dom.window.close();
});

test('Goals home is simplified and custom areas are saved on the clean detail page',()=>{
  const {dom,window,errors}=makeApp();const d=window.document;
  d.querySelector('[data-open="goals"]').click();
  assert.equal(d.querySelector('#lgSearch'),null);assert.equal(d.querySelector('[data-goals-filter]'),null);
  assert.equal(d.querySelectorAll('#goalsView h2').length,1);
  d.querySelector('[data-goal-create]').click();
  assert.deepEqual(Array.from(d.querySelectorAll('[data-area]'),x=>x.dataset.area),['Work & Career','Health','Personal development','Academic','Custom']);
  d.querySelector('[data-area="Custom"]').click();const form=d.querySelector('#lgCreateForm');
  assert.equal(form.elements.customArea.required,true);assert.equal(d.querySelector('.lg-custom-area').hidden,false);
  form.elements.title.value='Learn piano';form.elements.customArea.value='Music';
  form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
  const saved=JSON.parse(window.localStorage.getItem('shytphone:user:123:shytphone-goals-v1'));
  assert.equal(saved[0].area,'Music');assert.equal(d.querySelector('.lg-hero-area').textContent,'Music');
  assert.equal(d.querySelectorAll('#goalsView h2').length,1);assert.equal(d.querySelector('#goalsView h2').textContent,'Learn piano');
  assert.ok(d.querySelector('.lg-cover-wrap [data-goals-back]'));assert.ok(d.querySelector('.lg-cover-wrap [data-goal-menu]'));
  d.querySelector('[data-complete]').click();assert.equal(JSON.parse(window.localStorage.getItem('shytphone:user:123:shytphone-goals-v1'))[0].done,true);
  d.querySelector('[data-goals-back]').click();assert.ok(d.querySelector('#lgFilter'));assert.equal(errors.length,0);dom.window.close();
});

test('Goals cards show compact progress, impact and deadline without a completion shortcut',()=>{
  const prefix='shytphone:user:123:';const tomorrow=new Date();tomorrow.setDate(tomorrow.getDate()+1);
  const deadline=[tomorrow.getFullYear(),String(tomorrow.getMonth()+1).padStart(2,'0'),String(tomorrow.getDate()).padStart(2,'0')].join('-');
  const goals=[{id:'g',title:'Write daily',area:'Health',impact:'High',targetDate:deadline,progress:45,done:false,milestones:[],progressHistory:[]}];
  const {dom,window,errors}=makeApp({initial:{[prefix+'shytphone-goals-v1']:JSON.stringify(goals),[prefix+'shytphone-goal-tasks-v1']:'[]',[prefix+'shytphone-goals-sync-v1']:JSON.stringify({revision:1,dirty:false})},call(name,input,cb){if(name==='goals'&&input.action==='load')cb(null,{goals,tasks:[],revision:1});else if(name==='preferences')cb(null,{data:null,revision:0});else cb(null,{ok:true,revision:2})}});
  const d=window.document;d.querySelector('[data-open="goals"]').click();const card=d.querySelector('.lg-card');
  assert.equal(card.querySelector('strong').textContent,'Write daily');assert.equal(card.querySelector('[role=progressbar]').getAttribute('aria-valuenow'),'45');
  assert.match(card.querySelector('.lg-card-impact').textContent,/High/);assert.equal(card.querySelector('.lg-card-deadline').textContent,'1 day left');
  assert.equal(card.querySelector('[data-goal-toggle]'),null);assert.ok(d.querySelector('.goals-art img').getAttribute('src').endsWith('assets/logos/goals.png'),'the tile uses the one logo file');
  card.querySelector('[data-goal-open]').click();assert.equal(d.querySelector('.lg-hero-info h2').textContent,'Write daily');assert.ok(d.querySelector('[data-complete]'));
  assert.equal(errors.length,0);dom.window.close();
});

test('To-Do drafts open without creating an untitled task and can be saved and edited',()=>{
  const {dom,window,errors}=makeApp();const d=window.document,key='shytphone:user:123:shytphone-todos-v1';
  d.querySelector('[data-open="todo"]').click();d.querySelector('#todoFab').click();
  assert.equal(d.querySelector('#taskEditor').classList.contains('hidden'),false);
  assert.equal(d.activeElement.id,'taskTitle');assert.deepEqual(JSON.parse(window.localStorage.getItem(key)||'[]'),[]);
  d.querySelector('#taskSave').click();assert.equal(d.querySelector('#taskEditor').classList.contains('hidden'),false);
  d.querySelector('#taskBack').click();assert.deepEqual(JSON.parse(window.localStorage.getItem(key)||'[]'),[]);
  d.querySelector('#todoFab').click();d.querySelector('#taskTitle').value='Buy milk';d.querySelector('#taskNotes').value='Two cartons';d.querySelector('#taskSave').click();
  let saved=JSON.parse(window.localStorage.getItem(key));assert.equal(saved.length,1);assert.equal(saved[0].title,'Buy milk');assert.equal(saved[0].notes,'Two cartons');
  d.querySelector('.todo-item-body').click();assert.equal(d.querySelector('#taskEditor').classList.contains('hidden'),false);
  d.querySelector('#taskTitle').value='Buy bread';d.querySelector('#taskSave').click();saved=JSON.parse(window.localStorage.getItem(key));assert.equal(saved.length,1);assert.equal(saved[0].title,'Buy bread');
  assert.equal(errors.length,0);dom.window.close();
});

test('existing untitled tasks can be renamed and a Widget Gallery to-do widget can add tasks',()=>{
  const prefix='shytphone:user:123:',key=prefix+'shytphone-todos-v1';const old=[{id:'old',title:'',notes:'',completed:false,subtasks:[],listId:'personal'}];
  const {dom,window,errors}=makeApp({initial:{[key]:JSON.stringify(old)}});const d=window.document;
  d.querySelector('[data-open="todo"]').click();d.querySelector('.todo-item-body').click();
  d.querySelector('#taskTitle').value='Recovered task';d.querySelector('#taskSave').click();assert.equal(JSON.parse(window.localStorage.getItem(key))[0].title,'Recovered task');
  window.SheeshCloseApp();
  // The home To-Do widget now belongs to Widget Gallery; adding from it goes through the To-Do app's own API.
  assert.equal(window.WidgetGallery.data.act('todo','add','Widget task'),true);
  const saved=JSON.parse(window.localStorage.getItem(key));assert.equal(saved.length,2);assert.ok(saved.some(t=>t.title==='Widget task'));
  assert.equal(errors.length,0);dom.window.close();
});

test('Goals task and subtask edit and delete controls preserve task completion',()=>{
  const prefix='shytphone:user:123:', key=prefix+'shytphone-goal-tasks-v1';
  const goals=[{id:'g',title:'Goal',milestones:[],progressHistory:[]}];
  const tasks=[{id:'t',goalId:'g',title:'Task',done:false,subtasks:[{id:'s1',title:'First',done:true},{id:'s2',title:'Second',done:false}]}];
  const {dom,window,errors}=makeApp({initial:{[prefix+'shytphone-goals-v1']:JSON.stringify(goals),[key]:JSON.stringify(tasks),[prefix+'shytphone-goals-sync-v1']:JSON.stringify({revision:1,dirty:false})},call(name,input,cb){if(name==='goals'&&input.action==='load')cb(null,{goals,tasks,revision:1});else if(name==='preferences')cb(null,{data:null,revision:0});else cb(null,{ok:true,revision:2})}});
  const d=window.document;d.querySelector('[data-open="goals"]').click();d.querySelector('[data-goal-open="g"]').click();d.querySelector('[data-tab="tasks"]').click();
  assert.equal(d.querySelector('.lg-task-chevron'),null);d.querySelector('[data-task-toggle-expand="t"]').click();
  const node=d.querySelector('[data-subtask-id="s1"]');node.querySelector('[data-inline-edit]').click();const form=node.querySelector('.lg-subtask-edit');form.elements.title.value='Updated';form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
  assert.equal(JSON.parse(window.localStorage.getItem(key))[0].subtasks[0].title,'Updated');
  window.confirm=()=>false;d.querySelector('[data-subtask-id="s2"] [data-inline-remove]').click();assert.equal(JSON.parse(window.localStorage.getItem(key))[0].subtasks.length,2);
  window.confirm=()=>true;d.querySelector('[data-subtask-id="s2"] [data-inline-remove]').click();let saved=JSON.parse(window.localStorage.getItem(key));assert.equal(saved[0].subtasks.length,1);assert.equal(saved[0].done,true);
  d.querySelector('[data-task-edit="t"]').click();const title=d.querySelector('#lgTaskTitle');title.value='Edited task';title.dispatchEvent(new window.Event('change',{bubbles:true}));d.querySelector('[data-goals-back]').click();
  assert.equal(JSON.parse(window.localStorage.getItem(key))[0].title,'Edited task');d.querySelector('[data-task-remove="t"]').click();assert.equal(JSON.parse(window.localStorage.getItem(key)).length,0);
  assert.equal(errors.length,0);dom.window.close();
});

test('real DOM: Shyt Store lists built-in apps and reinstalls a removed home shortcut',()=>{
  const {dom,window,errors}=makeApp();const d=window.document;
  try{
  const notes=window.ShytphoneLauncher.apps().find(app=>app.route==='notesPro');assert.ok(notes);
  assert.equal(window.ShytphoneLauncher.remove(notes.id),true);
  const shortcut=[...d.querySelectorAll('.app-icon[data-open="notesPro"]')].find(el=>el.dataset.launcherId===notes.id);
  assert.equal(shortcut.hidden,true);
  d.querySelector('[data-open="appstore"]').click();
  assert.match(d.getElementById('storeList').textContent,/Notes/);
  d.querySelector('[data-store-detail="'+notes.id+'"]').click();
  assert.equal(d.getElementById('appStoreView').classList.contains('is-detail'),true);
  assert.match(d.getElementById('storeDetail').textContent,/Private by design/);
  assert.match(d.getElementById('storeDetail').textContent,/Install in Sheesh’s phone/);
  assert.match(d.getElementById('storeDetail').textContent,/Android version unavailable/);
  d.querySelector('[data-store-action="'+notes.id+'"]').click();
  assert.equal(shortcut.hidden,false);
  d.querySelector('[data-open="appstore"]').click();
  d.querySelector('[data-store-detail="'+notes.id+'"]').click();
  d.querySelector('[data-store-back]').click();
  assert.equal(d.getElementById('appStoreView').classList.contains('is-detail'),false);
  assert.equal(errors.length,0);
  }finally{dom.window.close()}
});


test('real DOM: Android editions merge into the phone app and unavailable downloads stay disabled',async()=>{
  const manifest={schemaVersion:1,apps:[{id:'notes',name:'Notes',category:'Productivity',description:'Notes for Android.',iconUrl:null,changelog:[],platforms:{internal:{available:true},android:{available:false,status:'coming_soon',packageName:'com.awwsheeshh.notes',versionCode:1,apkUrl:null,sha256:null}}}]};
  const {dom,window,errors}=makeApp({plugins:{Shytstore:{async refreshCatalog(){return {manifest}},async getInstalledState(){return {installed:false}}}}});
  const d=window.document;
  try{
    d.querySelector('[data-open="appstore"]').click();
    await new Promise(resolve=>setTimeout(resolve,20));
    const search=d.getElementById('storeSearch');search.value='Notes';search.dispatchEvent(new window.Event('input',{bubbles:true}));
    const notes=window.ShytphoneLauncher.apps().find(app=>app.route==='notesPro');
    const rows=[...d.querySelectorAll('.store-app-row')].filter(row=>row.querySelector('.store-app-main')?.dataset.storeDetail===notes.id);
    assert.equal(rows.length,1,'Notes appears once, with the Android edition merged');
    rows[0].querySelector('.store-app-main').click();
    const detail=d.getElementById('storeDetail');
    const phone=detail.querySelector('[data-store-action]');
    const android=detail.querySelector('.store-primary-android');
    assert.equal(phone.textContent,'Open app');
    assert.equal(phone.disabled,false);
    assert.equal(android.textContent,'Android version unavailable');
    assert.equal(android.disabled,true);
    assert.equal(errors.length,0,errors.map(error=>error.message).join('; '));
  }finally{dom.window.close()}
});

test('real DOM: Goals stays one built-in listing and offers its Shytstore module package',async()=>{
  const manifest={schemaVersion:1,apps:[{id:'goals',name:'Goals',category:'Productivity',description:'Goals 2.0',changelog:['Tracker-linked progress and achievements.'],platforms:{internal:{available:true,status:'available',module:{id:'goals',version:'2.0.0',url:'https://raw.githubusercontent.com/awwsheeshh-ui/Sheesh-s-phone/main/store/modules/releases/goals-v2.0.0.json',sha256:'a'.repeat(64)}},android:{available:false,status:'coming_soon',packageName:'',versionCode:0,apkUrl:null,sha256:null}}}]};
  const {dom,window,errors}=makeApp({plugins:{Shytstore:{async refreshCatalog(){return {manifest}},async getInstalledState(){return {installed:false}}}}});
  window.ShytstoreModuleRuntime={getVersion:()=> '2.0.0'};
  const d=window.document;
  try{
    d.querySelector('[data-open="appstore"]').click();
    await new Promise(resolve=>setTimeout(resolve,20));
    const search=d.getElementById('storeSearch');search.value='Goals';search.dispatchEvent(new window.Event('input',{bubbles:true}));
    const rows=[...d.querySelectorAll('.store-app-row')].filter(row=>row.textContent.includes('Goals'));
    assert.equal(rows.length,1,'Goals is not duplicated as a standalone app');
    rows[0].querySelector('.store-app-main').click();
    const detail=d.getElementById('storeDetail');
    const update=detail.querySelector('[data-store-module-update]');
    assert.ok(update,'the built-in Goals detail page exposes the module update');
    assert.match(detail.textContent,/SHYTPHONE · MODULE/);
    assert.match(detail.textContent,/What’s new in v2.0.0/);
    assert.match(detail.textContent,/Tracker-linked progress and achievements/);
    update.click();
    const sheet=d.querySelector('.store-update-sheet');
    assert.ok(sheet,'the published changelog is confirmed before download');
    assert.match(sheet.textContent,/Only Goals is updated/);
    assert.match(sheet.textContent,/Sheesh’s Phone is not updated/);
    sheet.querySelector('[data-update-cancel]').click();
    assert.equal(d.querySelector('.store-update-sheet'),null);
    assert.equal(errors.length,0,errors.map(error=>error.message).join('; '));
  }finally{dom.window.close()}
});

test('Notes: long-press selection supports bulk deleting multiple notes',()=>{
  const notes=[{id:'one',title:'First',content:'A'},{id:'two',title:'Second',content:'B'},{id:'three',title:'Third',content:'C'}];
  const {dom,window,errors}=makeApp({legacyNotes:true,call(name,input,cb){if(name==='notes')cb(null,{notes,updatedAt:1});else if(name==='preferences')cb(null,{data:null,revision:0});else cb(null,{ok:true})}});
  const d=window.document;d.querySelector('[data-open="notes"]').click();
  const first=d.querySelector('.note-card[data-id="one"]'),second=d.querySelector('.note-card[data-id="two"]');
  first.dispatchEvent(new window.MouseEvent('contextmenu',{bubbles:true,cancelable:true}));
  first.dispatchEvent(new window.MouseEvent('click',{bubbles:true}));
  second.dispatchEvent(new window.MouseEvent('contextmenu',{bubbles:true,cancelable:true}));
  assert.equal(d.getElementById('notesSelectionBar').classList.contains('hidden'),false);
  assert.equal(d.getElementById('notesSelectionCount').textContent,'2 selected');
  d.getElementById('notesSelectionDelete').click();
  const saved=JSON.parse(window.localStorage.getItem('shytphone:user:123:shytphone-notes-unsynced-v1'));
  assert.deepEqual(saved.map(n=>n.id),['three']);
  assert.equal(errors.length,0);dom.window.close();
});

test('Notes: editor toolbar closes outside, and undo/redo restores text',async()=>{
  const notes=[{id:'note',title:'History',content:'<p>Start</p>'}];
  const {dom,window,errors}=makeApp({legacyNotes:true,call(name,input,cb){if(name==='notes')cb(null,{notes,updatedAt:1});else if(name==='preferences')cb(null,{data:null,revision:0});else cb(null,{ok:true})}});
  const d=window.document;d.querySelector('[data-open="notes"]').click();d.querySelector('.note-card').click();
  const toolbar=d.getElementById('formatToolbar');d.getElementById('formatFab').click();assert.equal(toolbar.classList.contains('open'),true);
  d.body.dispatchEvent(new window.Event('pointerdown',{bubbles:true}));assert.equal(toolbar.classList.contains('open'),false);
  const editor=d.getElementById('editorContent');editor.innerHTML='<p>First edit</p>';editor.dispatchEvent(new window.Event('input',{bubbles:true}));
  await new Promise(resolve=>window.setTimeout(resolve,220));
  editor.innerHTML='<p>Second edit</p>';editor.dispatchEvent(new window.Event('input',{bubbles:true}));
  await new Promise(resolve=>window.setTimeout(resolve,220));
  d.getElementById('noteUndo').click();assert.match(editor.textContent,/First edit/);
  d.getElementById('noteRedo').click();assert.match(editor.textContent,/Second edit/);
  d.getElementById('editorBack').click();assert.equal(d.getElementById('noteEditor').classList.contains('hidden'),true);
  assert.equal(errors.length,0);dom.window.close();
});

test('real DOM: Shyt Lyf embeds the To-do Today/Upcoming/Completed switcher instead of filters',()=>{
  const {dom,window,errors}=makeApp();const d=window.document;
  d.querySelector('[data-open="shytlyf"]').click();
  const view=d.getElementById('todoView'),tabs=d.getElementById('todoTabs');
  assert.equal(view.classList.contains('lyf-embedded-todo'),true);
  assert.equal(view.querySelector('.todo-tools').classList.contains('lyf-tools-hidden'),true);
  assert.equal(tabs.nextElementSibling.id,'todoScroll');
  assert.deepEqual([...tabs.querySelectorAll('[data-tab]')].map(x=>x.dataset.tab),['completed','upcoming','today']);
  tabs.querySelector('[data-tab="upcoming"]').click();
  assert.equal(d.getElementById('todoViewTitle').textContent,'Upcoming');
  d.getElementById('lyfTabs').querySelector('[data-lyf-tab="habits"]').click();
  assert.equal(view.classList.contains('lyf-embedded-todo'),false);
  assert.equal(view.querySelector('.todo-tools').classList.contains('lyf-tools-hidden'),false);
  assert.equal(errors.length,0);dom.window.close();
});

test('real DOM: Habit detail uses a full-width layout and clear completion control',()=>{
  const prefix='shytphone:user:123:';
  const habit={id:'habit-1',title:'Read',trackType:'boolean',entries:[],schedule:{repeat:'daily',days:[]},priority:'Normal',tag:'Study',icon:'✦',color:'#8b7cf6'};
  const data={vision:'',goals:[],habits:[habit],plan:[],journal:[],events:[],checkins:[],settings:{agentName:'Shyt Lyf',habitLabel:'Habits',shareTitle:'My journey',shareQuote:'Small steps.'}};
  const {dom,window,errors}=makeApp({initial:{[prefix+'shytphone-shyt-lyf-v1']:JSON.stringify(data)},call(name,input,cb){if(name==='shytlyf')cb(null,{data,updatedAt:0});else if(name==='preferences')cb(null,{data:null,revision:0});else cb(null,{})}});
  const d=window.document;d.querySelector('[data-open="shytlyf"]').click();d.getElementById('lyfTabs').querySelector('[data-lyf-tab="habits"]').click();
  d.querySelector('[data-habit-open="habit-1"]').click();
  assert.equal(d.getElementById('shytLyfView').classList.contains('lyf-habit-detail-open'),true);
  assert.equal(d.querySelector('#lyfPanel.lyf-habit-detail .lyf-habit-edit').textContent.trim(),'Edit habit');
  const check=d.querySelector('#lyfPanel [data-habit-toggle]');
  assert.ok(check.querySelector('.lyf-habit-checkmark svg'));
  check.click();assert.equal(d.querySelector('#lyfPanel [data-habit-toggle]').classList.contains('done'),true);
  assert.equal(d.querySelector('[data-habit-back]'),null);
  assert.equal(d.querySelector('#lyfPanel .lyf-habit-detail-cover'),null);
  assert.equal(d.getElementById('shytLyfView').classList.contains('lyf-habit-detail-open'),true);
  assert.equal(errors.length,0);dom.window.close();
});

test('real DOM: Plans opens a proper creation page and saves structured fields',()=>{
  const prefix='shytphone:user:123:';
  const data={vision:'',goals:[{id:'g1',title:'NEET'}],habits:[],plan:[],journal:[],events:[],checkins:[],settings:{}};
  const {dom,window,errors}=makeApp({initial:{[prefix+'shytphone-shyt-lyf-v1']:JSON.stringify(data)},call(name,input,cb){if(name==='shytlyf')cb(null,{data,updatedAt:0});else if(name==='preferences')cb(null,{data:null,revision:0});else cb(null,{})}});
  const d=window.document;d.querySelector('[data-open="shytlyf"]').click();d.querySelector('[data-lyf-tab="plan"]').click();
  d.querySelector('[data-plan-add]').click();
  const form=d.getElementById('lyfPlanForm');assert.ok(form);assert.match(d.getElementById('lyfPanel').textContent,/Create a plan/);
  form.elements.title.value='Revise plant kingdom';form.elements.date.value='2026-12-15';form.elements.time.value='18:30';form.elements.minutes.value='45';form.elements.goalId.value='g1';form.elements.note.value='Read NCERT first';
  form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
  assert.match(d.getElementById('lyfPanel').textContent,/Revise plant kingdom/);
  assert.match(d.getElementById('lyfPanel').textContent,/45 min/);
  assert.equal(data.plan.length,1);assert.equal(data.plan[0].goalId,'g1');assert.equal(errors.length,0);dom.window.close();
});

test('real DOM: Lyf Pro hydrates shared stores, migrates legacy data once, and links to Records',()=>{
  const prefix='shytphone:user:123:';
  const legacy=[
    {id:'g1',k:'g',title:'Migrated goal',steps:[{title:'First step'}]},
    {id:'h1',k:'h',title:'Morning walk',goal:'g1',days:[0,1,2,3,4,5,6],start:'2025-01-01'},
    {id:'t1',k:'t',title:'Goal task',goal:'g1',done:false}
  ];
  const records={schemaVersion:3,trackers:[],syllabi:[{id:'s1',name:'Biology',mode:'subjects',subjects:[{id:'subject-1',name:'Biology',chapters:[{id:'chapter-1',name:'Cells',subtasks:[{id:'task-1',name:'Review notes',done:false}]}]}]}],revisionItems:[],marksTests:[],templates:[],subjectDefaults:{}};
  const {dom,window,errors}=makeApp({initial:{[prefix+'sheesh-lyf-v1']:JSON.stringify(legacy),[prefix+'progress-records-v1']:JSON.stringify(records)}});
  try{
    window.document.querySelector('[data-open="sheeshLyfPro"]').click();
    const goals=JSON.parse(window.localStorage.getItem(prefix+'shytphone-goals-v1'));
    const goal=goals.find(g=>g.id==='mig-l1-g1');assert.ok(goal);assert.equal(goal.title,'Migrated goal');
    const goalTasks=JSON.parse(window.localStorage.getItem(prefix+'shytphone-goal-tasks-v1'));
    assert.ok(goalTasks.some(t=>t.id==='mig-l1-t1'&&t.goalId===goal.id));
    assert.ok(window.ShytphoneHabits.get('mig-l1-h1'));
    assert.equal(window.localStorage.getItem(prefix+'sheesh-lyf-v1'),JSON.stringify(legacy),'legacy source remains untouched');
    assert.ok(JSON.parse(window.localStorage.getItem(prefix+'sheesh-lyf-pro-v1')).migrated.l1);
    assert.equal(window.ShytphoneRecords.trackerTree()[0].chapters[0].id,'chapter-1');
    assert.equal(window.ShytphoneRecords.setGoalLink('chapter','chapter-1',goal.id,goal.title),true);
    const savedRecords=JSON.parse(window.localStorage.getItem(prefix+'progress-records-v1'));
    assert.equal(savedRecords.syllabi[0].subjects[0].chapters[0].link.goal.id,goal.id);
    assert.ok(window.ShytphoneGoals.get(goal.id));
    assert.equal(errors.length,0,errors.map(error=>error.message).join('; '));
  }finally{dom.window.close()}
});

test('real DOM: Lyf Pro preserves user Goal tasks whose titles resemble legacy Habit links',()=>{
  const {dom,window,errors}=makeApp();
  try{
    window.ShytphoneGoals.upsert({id:'keep-goal',title:'Keep this task'});
    window.ShytphoneGoals.upsertTask('keep-goal',{id:'manual-habit-task',title:'Habit: Plan my week'});
    assert.equal(window.ShytphoneGoals.legacyHabitLinks().some(task=>task.id==='manual-habit-task'),true);
    window.document.querySelector('[data-open="sheeshLyfPro"]').click();
    assert.ok(window.ShytphoneGoals.listTasks('keep-goal').some(task=>task.id==='manual-habit-task'));
    assert.equal(errors.length,0,errors.map(error=>error.message).join('; '));
  }finally{dom.window.close()}
});

test('real DOM: Lyf Pro Goal details compute task, habit, and Tracker completion counts',()=>{
  const now=new Date(),today=[now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-');
  const prefix='shytphone:user:123:';
  const lyf={vision:'',goals:[],habits:[{id:'daily-reading',title:'Read daily',goalId:'progress-goal',trackType:'boolean',startDate:today,schedule:{repeat:'daily'},entries:[{date:today,done:true,value:1}]}],plan:[],journal:[],events:[],checkins:[],settings:{}};
  const records={schemaVersion:3,trackers:[],syllabi:[{id:'syllabus-1',name:'Biology',mode:'subjects',subjects:[{id:'subject-1',name:'Biology',chapters:[{id:'chapter-done',name:'Cells',subtasks:[{id:'task-done',name:'Review',done:true}]},{id:'chapter-open',name:'Genetics',subtasks:[{id:'task-open',name:'Practice',done:false}]}]}]}],revisionItems:[],marksTests:[],templates:[],subjectDefaults:{}};
  const {dom,window,errors}=makeApp({initial:{[prefix+'shytphone-shyt-lyf-v1']:JSON.stringify(lyf),[prefix+'progress-records-v1']:JSON.stringify(records)},call(name,input,cb){
    if(name==='shytlyf')cb(null,{data:lyf,updatedAt:0});
    else if(name==='goals'&&input.action==='load')cb(null,{goals:[],tasks:[],revision:0});
    else if(name==='preferences')cb(null,{data:null,revision:0});
    else cb(null,{ok:true});
  }});
  try{
    const goal=window.ShytphoneGoals.upsert({id:'progress-goal',title:'Study biology'});
    window.ShytphoneGoals.upsertTask(goal.id,{id:'task-finished',title:'Read notes',done:true});
    window.ShytphoneGoals.upsertTask(goal.id,{id:'task-pending',title:'Practice questions',done:false});
    assert.equal(window.ShytphoneRecords.setGoalLink('subject','subject-1',goal.id,goal.title),true);
    window.document.querySelector('[data-open="sheeshLyfPro"]').click();
    // Active goals intentionally no longer appear on Today; open the dedicated Goals tab.
    assert.equal(window.document.querySelector('#lyfProView [data-act="tab"][data-tab="goals"]')?.textContent.trim(), 'Goals');
    window.document.querySelector('#lyfProView [data-act="tab"][data-tab="goals"]').click();
    window.document.querySelector('#lyfProView [data-act="open-goal"][data-id="progress-goal"]').click();
    const metrics=[...window.document.querySelectorAll('#lyfProView .lp-summary .lp-metrics > div')];
    assert.equal(metrics[0].querySelector('b').textContent,'50%');
    assert.equal(metrics[0].querySelector('small').textContent,'2/4 units');
    assert.equal(metrics[1].querySelector('b').textContent,'100%');
    assert.equal(metrics[1].querySelector('small').textContent,'1/1 occurrences');
    const subjectCard=[...window.document.querySelectorAll('#lyfProView .lp-tracker-card')].find(node=>node.querySelector('.lp-kind')?.textContent==='Subject');
    assert.ok(subjectCard);assert.match(subjectCard.querySelector('.lp-tracker-count').textContent,/1\/2 chapters/);
    // Required redesign pieces: horizontal bar, actions above the cover, and the
    // Success metric / Goal information cards sitting as their own blocks.
    const detail=window.document.getElementById('lyfProView');
    assert.ok(detail.querySelector('.lp-big-track'),'overall progress is a horizontal bar');
    assert.equal(detail.querySelector('.lp-goal-actions + .lp-goal-detail-cover, .lp-goal-actions ~ .lp-goal-detail-cover')!==null,true,'cover follows the action row');
    for(const label of ['Success metric','Goal information','Roadmap','Achievements','Habits','Trackers']){
      assert.ok(detail.textContent.includes(label),label+' section present');
    }
    assert.match(detail.querySelector('.lp-info').textContent,/Progress source/);
    assert.equal(window.ShytphoneGoals.get('progress-goal').metric,null,'no metric until the user adds one');
    window.document.querySelector('#lyfProView [data-act="edit-metric"]').click();
    const metricForm=[...window.document.querySelectorAll('#lyfProView form.lp-sheet')].pop();
    metricForm.elements.label.value='Chapters';
    metricForm.elements.current.value='3';
    metricForm.elements.target.value='12';
    metricForm.elements.unit.value='chapters';
    metricForm.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
    const savedMetric=window.ShytphoneGoals.get('progress-goal').metric;
    assert.deepEqual([savedMetric.label,savedMetric.unit,savedMetric.current,savedMetric.target],['Chapters','chapters',3,12]);
    assert.match(window.document.querySelector('#lyfProView .lp-metric').textContent,/3 \/ 12 chapters/);
    assert.equal(errors.length,0,errors.map(error=>error.message).join('; '));
  }finally{dom.window.close()}
});

test('real DOM: Music Pro opens its player screen and reports an empty library',async()=>{
  const {dom,window,errors}=makeApp({call(name,input,cb){if(name==='music')cb(null,{items:[],count:0,indexedCount:0,nextOffset:null,failedCount:0});else if(name==='preferences')cb(null,{data:null,revision:0});else cb(null,{})}})
  const d=window.document;d.querySelector('[data-open="musicPro"]').click();
  assert.equal(d.getElementById('musicProView').classList.contains('hidden'),false);
  assert.ok(window.ShytphoneMusicPro);
  await new Promise(resolve=>setImmediate(resolve));await new Promise(resolve=>setImmediate(resolve));
  assert.match(d.getElementById('mpMain').textContent,/Your library is empty/);
  assert.equal(d.querySelectorAll('[data-open="music"],[data-open="musicV2"]').length,0,'the old Music tiles are gone');
  assert.equal(errors.length,0,errors.map(e=>e.message).join('; '));dom.window.close();
});

test('real DOM: Gallery renders imported Capacitor file URLs alongside data URLs',async()=>{
  const items=[
    {id:'g1',dataUrl:'https://localhost/_capacitor_file_/data/user/0/com.awwsheeshh.sheeshsphone/files/sheesh_media/gallery/photo.jpg',title:'photo.jpg',mimeType:'image/jpeg'},
    {id:'g2',dataUrl:'data:image/png;base64,iVBORw0KGgo=',title:'inline.png',mimeType:'image/png'}
  ];
  const {dom,window,errors}=makeApp({call(name,input,cb){
    if(name==='gallery')cb(null,{items,count:2,indexedCount:2,nextOffset:null,failedCount:0});
    else if(name==='preferences')cb(null,{data:null,revision:0});
    else cb(null,{});
  }});
  const d=window.document;
  d.querySelector('[data-open="gallery"]').click();
  await new Promise(resolve=>setImmediate(resolve));
  const imgs=[...d.querySelectorAll('#galleryGrid img')];
  assert.equal(imgs.length,2);
  assert.equal(imgs[0].getAttribute('src'),items[0].dataUrl);
  assert.match(d.getElementById('galleryStatus').textContent,/2 photos loaded/);
  assert.equal(errors.length,0);dom.window.close();
});

test('real DOM: legacy Notes title delegates Secret Notes unlock to Omnitrix',async()=>{
  const notes=[{id:'n1',title:'Hidden note',content:'Top secret',secret:true,updated:10}];
  const {dom,window,errors}=makeApp({legacyNotes:true,call(name,input,cb){
    if(name==='notes')cb(null,{notes,updatedAt:10});
    else if(name==='preferences')cb(null,{data:null,revision:0});
    else cb(null,{});
  }});
  let unlockCalls=0;window.ShytphoneOmnitrix={unlock:async()=>{unlockCalls++}};
  const d=window.document;d.querySelector('[data-open="notes"]').click();
  await new Promise(resolve=>setImmediate(resolve));
  const title=d.getElementById('notesTitleLongPress');
  title.dispatchEvent(new window.Event('pointerdown',{bubbles:true}));
  await new Promise(resolve=>setTimeout(resolve,700));
  title.dispatchEvent(new window.Event('pointerup',{bubbles:true}));
  assert.equal(unlockCalls,1,'the Omnitrix lock is the only authentication path');
  assert.match(d.getElementById('notesGrid').textContent,/Hidden note/);
  assert.equal(d.getElementById('notesSecretBtn'),null);
  assert.equal(d.getElementById('secretPinModal'),null);
  assert.equal(errors.length,0);dom.window.close();
});

test('real DOM: Music Pro plays large tracks (>8MB) via fileUrl fetch without rejecting size',async()=>{
  const tracks=[{
    id:101,fileId:'m1',title:'queen and joker',fileName:'queen and joker.mp3',
    mimeType:'audio/mpeg',fileSize:14*1024*1024,fileUrl:'https://localhost/_capacitor_file_/music/queen.mp3',
    storedLocation:'/music/queen.mp3',dbStatus:'indexed',sourceType:'local-file',source:'local-saf',chunkCount:4
  }];
  const {dom,window,errors}=makeApp({call(name,input,cb){
    if(name==='music')cb(null,{items:tracks,count:1,indexedCount:1,nextOffset:null,failedCount:0});
    else if(name==='preferences')cb(null,{data:null,revision:0});
    else cb(null,{});
  }});
  const fetched=[];
  window.HTMLMediaElement.prototype.play=async function(){};
  window.HTMLMediaElement.prototype.pause=function(){};
  window.HTMLMediaElement.prototype.load=function(){};
  window.HTMLMediaElement.prototype.canPlayType=()=> 'probably';
  const mp3=new Uint8Array(4096);mp3[0]=0xFF;mp3[1]=0xFB;mp3[2]=0x90;
  window.fetch=async(url)=>{fetched.push(url);return {ok:true,blob:async()=>new window.Blob([mp3],{type:'audio/mpeg'})};};
  window.URL.createObjectURL=()=>'blob:music-queen';
  window.URL.revokeObjectURL=()=>{};
  const d=window.document;
  d.querySelector('[data-open="musicPro"]').click();
  for(let i=0;i<4;i++)await new Promise(resolve=>setImmediate(resolve));
  d.querySelector('#musicProView [data-act="tab"][data-page="library"]').click();
  d.querySelector('#musicProView .mp-row[data-act="play-track"][data-id="101"]').click();
  for(let i=0;i<6;i++)await new Promise(resolve=>setImmediate(resolve));
  assert.ok(fetched.includes(tracks[0].fileUrl),'the file was fetched from its fileUrl');
  assert.equal(window.__MusicPro.cur,101);
  assert.equal(window.__MusicPro.lastError,null,'no size rejection');
  assert.equal(errors.length,0,errors.map(e=>e.message).join('; '));dom.window.close();
});

test('the retired Sheesh Lyf and Sheesh Lyf 2 apps are gone and Lyf Pro is the only successor',()=>{
  for(const file of ['web/js/sheesh-lyf.js','web/js/sheesh-lyf-core.js','web/js/sheesh-lyf2.js','web/js/sheesh-lyf2-core.js','web/css/sheesh-lyf.css','web/css/sheesh-lyf2.css'])assert.equal(existsSync(file),false,file+' deleted');
  const html=readFileSync('web/index.html','utf8');
  assert.doesNotMatch(html,/sheesh-lyf\.css|sheesh-lyf2\.css|js\/sheesh-lyf|sheeshLyfView|sheeshLyf2View|data-open="sheeshLyf"|data-open="sheeshLyf2"/);
  assert.equal(html.split('data-open="sheeshLyfPro"').length-1,1,'one Lyf Pro tile');
  const {dom,window,errors}=makeApp();
  try{
    const d=window.document;
    assert.equal(d.querySelector('[data-open="sheeshLyf"]'),null);
    assert.equal(d.querySelector('[data-open="sheeshLyf2"]'),null);
    assert.equal(d.getElementById('sheeshLyfView'),null);
    assert.equal(d.getElementById('sheeshLyf2View'),null);
    assert.equal(window.ShytphoneSheeshLyf2,undefined);
    assert.equal(window.SheeshCore,undefined);
    d.querySelector('[data-open="sheeshLyfPro"]').click();
    assert.equal(d.getElementById('lyfProView').classList.contains('hidden'),false,'Lyf Pro still opens');
    const tabs=[...d.querySelectorAll('#lyfProView .lp-dock button')].map(b=>b.textContent.trim());
    assert.deepEqual(tabs,['To-do','Calendar','Habits','Goals','Insights'],'required Pro navigation');
    assert.equal(errors.length,0,errors.map(e=>e.message).join('; '));
  }finally{dom.window.close()}
});

test('Rumi report saves a visible Journal page once and remains idempotent on retry',()=>{
  const {dom,window,errors}=makeApp();
  window.eval(readFileSync('web/js/claude-journal-assets.js','utf8'));
  window.eval(readFileSync('web/js/claude-journal.js','utf8'));
  window.eval(readFileSync('web/js/claude-journal-editor.js','utf8'));
  const journal=window.ShytphoneClaudeJournal;
  const date='2026-12-06',text='Tasks: 1/2 completed.\n\nPending: Read a chapter.';
  assert.equal(journal.createRumiReport(date,text).retryable,true,'first call loads journal data');
  const first=journal.createRumiReport(date,text);
  assert.equal(first.ok,true);assert.equal(first.created,true);
  const second=journal.createRumiReport(date,'different retry copy');
  assert.equal(second.ok,true);assert.equal(second.created,false);assert.equal(second.id,first.id);
  assert.match(first.id,new RegExp('^rumi-report:[a-f0-9]{24}:'+date+'$'));
  const nativeId='rumi-report:0123456789abcdef01234567:'+date;
  const native=journal.createRumiReport(date,'Native handoff', {accountId:'123',reportId:nativeId});
  assert.equal(native.id,nativeId);
  const stored=JSON.parse(window.localStorage.getItem('shytphone:user:123:shytphone-claude-journal-local-v1'));
  const entry=stored.find(item=>item.id===first.id);
  assert.ok(entry);assert.equal(entry.bookId,'rumi-reports-book');
  assert.equal(entry.title,"Rumi’s Report");
  assert.match(entry.page.objects[0].text,/Tasks: 1\/2 completed/);
  assert.equal(errors.length,0,errors.map(e=>e.message).join('; '));
  dom.window.close();
});

test('real DOM: the AI assistants are gone from the home grid, Orbies stay',()=>{
  const {window}=makeApp();
  const d=window.document;
  assert.equal(d.querySelector('.app-grid>.app-icon[data-open="orbiAi"]'),null,'no Orbi AI app');
  assert.equal(d.querySelector('.app-grid>.app-icon[data-open="claudeRumi"]'),null,'no Claude AI app');
  assert.equal(d.getElementById('rumiHubView'),null,'the AI hub view is gone');
  assert.equal(d.getElementById('claudeRumiView'),null,'the Claude AI view is gone');
  assert.equal(window.ShytphoneLauncher.apps().some(a=>a.route==='orbiAi'||a.route==='claudeRumi'),false,
    'the launcher does not list them either');

  const orbies=d.querySelector('.app-grid>.app-icon[data-open="rumiHome"]');
  assert.ok(orbies,'the Orbies keep their app');
  assert.equal(orbies.querySelector('b')?.textContent,'Orbies');
});

test('real DOM: Lyf Pro Plans reuses structured nested plan pages and items',()=>{
  const {dom,window,errors}=makeApp({call(name,input,cb){if(name==='preferences')cb(null,{data:null,revision:0});else cb(null,{})}});
  try{
    const d=window.document, records=new Map(), uid=(()=>{let n=0;return()=> 'pro-plan-'+(++n)})();
    const C={
      put:r=>{records.set(r.id,{...r});return records.get(r.id)},
      get:id=>records.get(id)||null,
      update:(id,patch)=>{const r=records.get(id);if(!r)return null;Object.assign(r,patch);return r},
      list:k=>[...records.values()].filter(r=>r.k===k),
      plansIn:parent=>[...records.values()].filter(r=>r.k==='p'&&(r.parent||'')===(parent||'')),
      itemsOf:id=>[...records.values()].filter(r=>r.k==='pi'&&r.plan===id),
      subtree:id=>{const ids=[id];for(let i=0;i<ids.length;i++)for(const p of [...records.values()])if(p.k==='p'&&p.parent===ids[i]&&!ids.includes(p.id))ids.push(p.id);return ids},
      planCount:id=>{const ids=new Set(C.subtree(id)),items=[...records.values()].filter(r=>r.k==='pi'&&ids.has(r.plan));return {done:items.filter(x=>x.done).length,total:items.length,pages:ids.size-1}},
      finish:(r,done)=>C.update(r.id,{done}),
      drop:id=>records.delete(id),
      uid
    };
    window.SheeshCore2=C;
    C.put({id:'pro-plan-test',k:'p',title:'NEET roadmap',note:'A structured plan',color:'#4f8f84',parent:'',tags:[],goal:''});
    C.put({id:'pro-plan-sub-test',k:'p',title:'Biology',note:'',color:'#4f8f84',parent:'pro-plan-test',tags:[],goal:''});
    C.put({id:'pro-plan-item-test',k:'pi',plan:'pro-plan-sub-test',title:'Finish Plant Kingdom',note:'',date:'',done:false,doneAt:0});
    d.querySelector('[data-open="sheeshLyfPro"]').click();
    // Plans is no longer a dock tab; it is one tap away from Insights.
    d.querySelector('#lyfProView [data-act="tab"][data-tab="insights"]').click();
    d.querySelector('#lyfProView [data-act="tab"][data-tab="plans"]').click();
    d.querySelector('#lyfProView [data-act="plan-open"][data-id="pro-plan-test"]').click();
    assert.ok([...d.querySelectorAll('#lyfProView .lp-sec-h h2')].some(x=>x.textContent==='Subpages'));
    assert.ok([...d.querySelectorAll('#lyfProView .lp-sec-h h2')].some(x=>x.textContent==='Items'));
    d.querySelector('#lyfProView [data-act="plan-open"][data-id="pro-plan-sub-test"]').click();
    d.querySelector('#lyfProView [data-act="plan-item-toggle"][data-id="pro-plan-item-test"]').click();
    assert.equal(C.get('pro-plan-item-test').done,true);
    assert.equal(errors.length,0,errors.map(error=>error.message).join('; '));
  }finally{dom.window.close()}
});

test('Shytstore quick actions update the correct edition and New is only in bottom navigation', async()=>{
  const manifest={schemaVersion:1,apps:[
    {id:'music-v2',name:'Music Pro',version:'1.0.4',category:'Personal',changelog:['Fix playback'],platforms:{internal:{available:true},android:{available:true,status:'available',packageName:'com.awwsheeshh.musicv2',versionCode:5,apkUrl:'https://example.test/music.apk',sha256:'a'.repeat(64)}}},
    {id:'goals',name:'Goals',version:'2.0.0',category:'Productivity',changelog:['Goals changes'],platforms:{internal:{available:true,module:{id:'goals',version:'2.0.0',url:'https://raw.githubusercontent.com/awwsheeshh-ui/Sheesh-s-phone/main/store/modules/releases/goals-v2.0.0.json',sha256:'b'.repeat(64)}},android:{available:false}}}
  ]};
  const calls=[];
  const {dom,window}=makeApp({plugins:{Shytstore:{async refreshCatalog(){return {manifest}},async getInstalledState(){return {installed:true,versionCode:4,versionName:'1.0.3'}},async installApk(input){calls.push(input);return {installerLaunched:true}}}}});
  window.ShytstoreModuleRuntime={getVersion:()=> '1.0.0'};
  const d=window.document;
  try{
    d.querySelector('[data-open="appstore"]').click();await new Promise(r=>setTimeout(r,30));
    assert.equal(d.querySelector('[data-store-category="New"]'),null);
    assert.ok(d.querySelector('[data-store-nav="new"]'));
    d.querySelector('[data-store-nav="updates"]').click();
    const music=window.ShytphoneLauncher.apps().find(a=>a.route==='musicPro');
    const button=d.querySelector(`[data-store-quick-action="${music.id}"]`);
    assert.equal(button.textContent,'Update');assert.equal(button.disabled,false);button.click();
    assert.match(d.querySelector('.store-update-sheet').textContent,/on Android/);
    d.querySelector('[data-update-confirm]').click();await new Promise(r=>setTimeout(r,0));
    assert.equal(calls.length,1);assert.equal(calls[0].packageName,'com.awwsheeshh.musicv2');
    const goals=window.ShytphoneLauncher.apps().find(a=>a.route==='goals');
    const moduleButton=d.querySelector(`[data-store-quick-action="${goals.id}"]`);
    assert.equal(moduleButton.textContent,'Update');moduleButton.click();
    assert.match(d.querySelector('.store-update-sheet').textContent,/Only Goals is updated/);
    d.querySelector('[data-update-cancel]').click();
  }finally{dom.window.close()}
});
