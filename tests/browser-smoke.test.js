import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';

function makeApp({initial={},call}={}) {
  const errors=[];
  const virtualConsole=new VirtualConsole();virtualConsole.on('jsdomError',err=>errors.push(err));
  const dom=new JSDOM(readFileSync('web/index.html','utf8'),{url:'https://shytphone.test/',runScripts:'outside-only',pretendToBeVisual:true,virtualConsole});
  const {window}=dom;
  for(const [k,v] of Object.entries(initial))window.localStorage.setItem(k,v);
  window.Telegram={WebApp:{initDataUnsafe:{user:{id:123}},ready(){},expand(){},BackButton:{show(){},hide(){},onClick(fn){window.__back=fn}},showAlert(){},Serverless:{call:call||((name,input,cb)=>{
    const defaults={preferences:{data:null,revision:0},goals:{goals:[],tasks:[],revision:0},todos:{data:null,revision:0},notes:{notes:[],updatedAt:0},journal:{entries:[],updatedAt:0},shytlyf:{data:null,updatedAt:0}};
    cb(null,defaults[name]||{ok:true});
  })}}};
  window.confirm=()=>true;window.alert=()=>{};window.prompt=()=>null;
  for(const file of ['launcher','app','goals','preferences'])window.eval(readFileSync(`web/js/${file}.js`,'utf8'));
  return {dom,window,errors};
}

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
  d.getElementById('navBack').click();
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

test('real DOM: Notes conflict resolution retains a downloadable cloud backup',()=>{
  const prefix='shytphone:user:123:';const calls=[];
  const local=[{id:'a',title:'Local',content:'<b>local</b>'}];
  const remote=[{id:'b',title:'Cloud',content:'cloud'}];
  const {dom,window,errors}=makeApp({initial:{[prefix+'shytphone-notes-unsynced-v1']:JSON.stringify(local)},call(name,input,cb){
    calls.push({name,input});
    if(name==='notes'&&input.action==='load')cb(null,{notes:remote,updatedAt:42});
    else if(name==='notes'&&input.action==='save')cb(null,{ok:true,updatedAt:43});
    else if(name==='preferences')cb(null,{data:null,revision:0});else cb(null,{});
  }});
  window.document.querySelector('[data-open="notes"]').click();
  const button=window.document.getElementById('notesSyncResolve');assert.equal(button.classList.contains('hidden'),false);button.click();
  assert.equal(JSON.parse(window.localStorage.getItem(prefix+'shytphone-notes-conflict-backup-v1'))[0].title,'Cloud');
  const save=calls.find(c=>c.name==='notes'&&c.input.action==='save');assert.equal(save.input.expectedUpdatedAt,42);assert.equal(save.input.notes[0].title,'Local');
  assert.equal(window.document.getElementById('notesSyncBackup').classList.contains('hidden'),false);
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

test('real DOM: Journal offline copy can be explicitly synced after backing up cloud data',()=>{
  const prefix='shytphone:user:123:';const calls=[];
  const local=[{id:'a',title:'Local page',content:'local',date:'2026-12-03'}];
  const remote=[{id:'b',title:'Cloud page',content:'cloud',date:'2026-12-03'}];
  const {dom,window,errors}=makeApp({initial:{[prefix+'shytphone-journal-local-v1']:JSON.stringify(local)},call(name,input,cb){
    calls.push({name,input});
    if(name==='journal'&&input.action==='load')cb(null,{entries:remote,updatedAt:30});
    else if(name==='journal'&&input.action==='save')cb(null,{ok:true,updatedAt:31});
    else if(name==='preferences')cb(null,{data:null,revision:0});else cb(null,{});
  }});
  window.document.querySelector('[data-open="journal"]').click();window.document.getElementById('journalSyncResolve').click();
  assert.equal(JSON.parse(window.localStorage.getItem(prefix+'shytphone-journal-conflict-backup-v1'))[0].title,'Cloud page');
  assert.equal(calls.find(c=>c.name==='journal'&&c.input.action==='save').input.expectedUpdatedAt,30);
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
  const {dom,window,errors}=makeApp({call(name,input,cb){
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

test('real DOM: Back from Shyt Lyf goal composer returns to the goal list',()=>{
  const data={vision:'',goals:[],habits:[],plan:[],journal:[],events:[],checkins:[],settings:{}};
  const {dom,window,errors}=makeApp({call(name,input,cb){if(name==='shytlyf')cb(null,{data,updatedAt:1});else if(name==='preferences')cb(null,{data:null,revision:0});else cb(null,{})}});
  window.prompt=()=> 'goal';window.document.querySelector('[data-open="shytlyf"]').click();window.document.getElementById('lyfQuickAdd').click();
  assert.ok(window.document.getElementById('lyfGoalForm'));window.document.getElementById('navBack').click();
  assert.equal(window.document.getElementById('lyfGoalForm'),null);assert.ok(window.document.querySelector('[data-lyf-action="add-goal"]'));
  assert.equal(errors.length,0);dom.window.close();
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
