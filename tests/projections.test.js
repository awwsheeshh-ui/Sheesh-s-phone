import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { projectionData } from '../tgcloud/lib/projection-data.js';

test('normalization extracts all feature collections and tolerates legacy shapes',()=>{
  assert.deepEqual(Object.keys(projectionData('shytlyf',{goals:[],habits:[]})),['shytLyfGoals','shytLyfHabits','shytLyfPlan','shytLyfCheckins','shytLyfJournal','shytLyfEvents']);
  assert.deepEqual(projectionData('todos',{todos:[{id:'t'}],lists:null}),{todoItems:[{id:'t'}],todoLists:[]});
  assert.deepEqual(projectionData('preferences',{'shytphone-browser-bookmarks-v1':'[{"url":"https://example.com"}]'}).userBookmarks,[{url:'https://example.com'}]);
  assert.equal(projectionData('unknown',{}),null);
});

test('partial normalized backfills retry safely and keep other users isolated',async()=>{
  const names=['normalizedSnapshots','noteItems','journalEntries','todoItems','todoLists','goalItems','goalTasks','shytLyfGoals','shytLyfHabits','shytLyfPlan','shytLyfCheckins','shytLyfJournal','shytLyfEvents','userBookmarks','userWidgets'];
  const tables=Object.fromEntries(names.map(name=>[name,{name,userId:'userId',feature:'feature',version:'version',position:'position'}]));
  const data=Object.fromEntries(names.map(name=>[name,[]]));let fail=true;
  const eq=(col,val)=>row=>row[col]===val,lt=(col,val)=>row=>row[col]<val,and=(...p)=>row=>p.every(f=>f(row));
  const db={
    select(){return {from(table){return {where(predicate){return {async get(){return data[table.name].find(predicate)}}}}}}},
    insert(table){return {values(values){return {onConflictDoNothing(){return {async run(){
      if(table.name==='todoLists'&&fail){fail=false;throw new Error('interrupted')}
      for(const row of Array.isArray(values)?values:[values]){
        const unique=table.name==='normalizedSnapshots'?['userId','feature','version']:['userId','version','position'];
        if(!data[table.name].some(old=>unique.every(k=>old[k]===row[k])))data[table.name].push(row);
      }
    }}}}}}},
    delete(table){return {where(predicate){return {async run(){data[table.name]=data[table.name].filter(row=>!predicate(row))}}}}}
  };
  const source=readFileSync('tgcloud/lib/projections.js','utf8').replace(/^import[\s\S]*?from ['"]\.\/projection-data\.js['"];\n/,'').replaceAll('export async function','async function')+'\n;({projectSnapshot})';
  const {projectSnapshot}=runInNewContext(source,{db,eq,lt,and,projectionData,...tables,Date,Number,Object,String,console});
  const snapshot={todos:[{id:'a',title:'Task'}],lists:[{id:'personal',name:'Personal'}]};
  await assert.rejects(projectSnapshot('todos',10,1,snapshot));
  assert.equal(data.normalizedSnapshots.length,0);
  await projectSnapshot('todos',10,1,snapshot);
  assert.equal(data.normalizedSnapshots.length,1);
  assert.equal(data.todoItems.length,1);
  await projectSnapshot('todos',20,1,snapshot);
  await projectSnapshot('todos',10,2,{todos:[],lists:snapshot.lists});
  assert.equal(data.todoItems.filter(row=>row.userId===10).length,0);
  assert.equal(data.todoItems.filter(row=>row.userId===20).length,1);
  assert.equal(data.normalizedSnapshots.some(row=>row.userId===10&&row.version===2),true);
});
