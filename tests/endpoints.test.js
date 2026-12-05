import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { sanitizeRichHtml } from '../tgcloud/lib/sanitize.js';

const source=readFileSync('tgcloud/endpoints/notes.js','utf8').replace(/^import .*;\n/gm,'').replace('export default async function','async function endpoint')+'\n;endpoint';
const table={userId:'userId'};
class EndpointError extends Error {}
function endpointFor({row,result,projects}){
  const db={select(){return {from(){return {where(){return {async get(){return row}}}}}}}};
  return runInNewContext(source,{db,EndpointError,eq:()=>true,userNotes:table,sanitizeRichHtml,async requireUser(ctx){const id=ctx?.initData?.user?.id;if(!Number.isSafeInteger(id)||id<=0)throw new EndpointError('Open Shytphone from Telegram to sync your data.');return id;},
    async saveLegacy(...args){return result},async tryProjectSnapshot(...args){projects.push(args)},Number,Array,JSON});
}

test('Notes endpoint backfills sanitized legacy data only for the authenticated user',async()=>{
  const projects=[];const endpoint=endpointFor({row:{updatedAt:5,notes:[{id:'n',title:'Note',content:'<b>ok</b><script>bad()</script>'}]},projects});
  const response=await endpoint({action:'load'},{initData:{user:{id:22}}});
  assert.equal(response.notes[0].content,'<b>ok</b>');
  assert.equal(projects[0][0],'notes');assert.equal(projects[0][1],22);assert.equal(projects[0][2],5);
  await assert.rejects(endpoint({action:'load'},{}),/Open Shytphone/);
});
test('Notes endpoint projects successful writes, never rejected stale writes',async()=>{
  const notes=[{id:'n',title:'Note',content:'<img src=x onerror=evil()>text'}];const projects=[];
  const conflict=endpointFor({projects,result:{ok:false,conflict:true}});
  assert.equal((await conflict({action:'save',notes,expectedUpdatedAt:1},{initData:{user:{id:22}}})).conflict,true);
  assert.equal(projects.length,0);
  const ok=endpointFor({projects,result:{ok:true,updatedAt:7}});
  await ok({action:'save',notes,expectedUpdatedAt:1},{initData:{user:{id:22}}});
  assert.equal(projects[0][3][0].content,'text');assert.equal(projects[0][2],7);
});
