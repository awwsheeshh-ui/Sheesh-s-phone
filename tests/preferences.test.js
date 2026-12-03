import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source=readFileSync('web/js/preferences.js','utf8');
function setup(initial, handler, confirmAnswer=false){
  const store=new Map(Object.entries(initial));const calls=[];const alerts=[];let reloads=0;
  const tg={initDataUnsafe:{user:{id:7}},showAlert:msg=>alerts.push(msg),Serverless:{call(name,input,cb){calls.push(input);handler(input,cb)}}};
  const context={window:{Telegram:{WebApp:tg},location:{reload(){reloads++}},addEventListener(){}},document:{addEventListener(){},getElementById(){return null}},
    localStorage:{getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value),removeItem:key=>store.delete(key)},
    confirm:()=>confirmAnswer,console:{warn(){}},setTimeout:()=>1,clearTimeout(){},JSON,Object,Number};
  runInNewContext(source,context);
  return {context,store,calls,alerts,get reloads(){return reloads}};
}

test('new device imports remote preferences only after confirmation, preserving a backup',()=>{
  const prefix='shytphone:user:7:';
  const state=setup({[prefix+'shytphone-notes-view-mode-v1']:'grid'},(input,cb)=>cb(null,{data:{'shytphone-notes-view-mode-v1':'list'},revision:4}),true);
  assert.equal(state.store.get(prefix+'shytphone-notes-view-mode-v1'),'list');
  assert.equal(JSON.parse(state.store.get(prefix+'shytphone-preferences-backup-v1'))['shytphone-notes-view-mode-v1'],'grid');
  assert.equal(state.reloads,1);
});

test('pending local preference edits do not overwrite a newer remote snapshot',()=>{
  const prefix='shytphone:user:7:';
  const state=setup({[prefix+'shytphone-notes-view-mode-v1']:'grid',[prefix+'shytphone-preferences-sync-v1']:JSON.stringify({dirty:true,revision:1})},(input,cb)=>cb(null,{data:{'shytphone-notes-view-mode-v1':'list'},revision:2}));
  assert.equal(state.calls.length,1);
  assert.equal(state.calls[0].action,'load');
  assert.equal(state.store.get(prefix+'shytphone-notes-view-mode-v1'),'grid');
  assert.equal(state.alerts.length,1);
});
