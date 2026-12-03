import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

test('snapshot compare-and-swap rejects a stale write', async () => {
  const table={userId:'userId',revision:'revision'};
  const rows=new Map();
  const eq=(key,value)=>row=>row[key]===value;
  const and=(...conditions)=>row=>conditions.every(fn=>fn(row));
  const db={
    select(){return {from(){return {where(predicate){return {async get(){return [...rows.values()].find(predicate)}}}}}}},
    insert(){return {values(value){return {onConflictDoNothing(){return {returning(){return {async run(){if(rows.has(value.userId))return [];rows.set(value.userId,{...value});return [{...value}]}}}}}}}}},
    update(){return {set(values){return {where(predicate){return {returning(){return {async run(){const row=rows.get(values.userId);if(!row||!predicate(row))return [];Object.assign(row,values);return [{...row}]}}}}}}}}},
  };
  const source=readFileSync('tgcloud/lib/versioned.js','utf8').replace(/^import .*;\n/gm,'').replaceAll('export async function','async function')+'\n;({loadSnapshot,saveSnapshot})';
  const {saveSnapshot,loadSnapshot}=runInNewContext(source,{db,eq,and,Date});
  assert.equal((await saveSnapshot(table,9,{x:1},0)).ok,true);
  assert.equal((await saveSnapshot(table,9,{x:2},1)).ok,true);
  assert.equal((await saveSnapshot(table,9,{x:3},1)).conflict,true);
  const current=await loadSnapshot(table,9);
  assert.equal(current.revision,2);
  assert.equal(current.data.x,2);
});
