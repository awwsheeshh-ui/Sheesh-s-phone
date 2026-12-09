import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

test('schema retains legacy tables and declares distinct normalized indexes',()=>{
  const tables=new Map(),indexes=new Set();
  const col=name=>({name,notNull(){return this},primaryKey(){return this},default(){return this}});
  const index=name=>({on(...columns){assert.equal(indexes.has(name),false,`duplicate index ${name}`);indexes.add(name);return {name,columns}}});
  const table=(name,columns,build)=>{assert.equal(tables.has(name),false,`duplicate table ${name}`);const value={name,columns,indexes:build?.(columns)};tables.set(name,value);return value};
  const source=readFileSync('tgcloud/schema.js','utf8').replace(/^import .*;\n/,'').replaceAll('export const','const');
  runInNewContext(source,{table,integer:col,text:col,json:col,index,uniqueIndex:index,sql:()=>({})});
  for(const name of ['gallery_items','gallery_upload_sessions','user_notes','user_shyt_lyf','user_journal','user_claude_journal','user_claude_journal2','user_sheesh_lyf','user_sheesh_lyf2','user_goals','user_todos','user_preferences','normalized_snapshots','note_items','journal_entries','todo_items','todo_lists','goal_items','goal_tasks','shyt_lyf_habits','shyt_lyf_plan','shyt_lyf_checkins','shyt_lyf_journal','shyt_lyf_events','user_bookmarks','user_widgets','journal_media','music_items','music_upload_sessions','music_playlists','app_access_members','app_lock_settings','app_access_visits'])assert.ok(tables.has(name),name);
  assert.ok(tables.get('normalized_snapshots').columns.counts);
});

