import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stripOwnerMarkers, isAllowedImageSize } from '../tgcloud/lib/gallery.js';
import { validateGoals, validateTodos } from '../tgcloud/lib/validation.js';

test('gallery captions cannot inject another ownership marker', () => {
  assert.equal(stripOwnerMarkers('hello [shytphone_user:99]\n[SHYTPHONE_USER:42]'), 'hello');
  assert.equal(isAllowedImageSize(8 * 1024 * 1024, 8 * 1024 * 1024), true);
  assert.equal(isAllowedImageSize(8 * 1024 * 1024 + 1, 8 * 1024 * 1024), false);
});
test('Goals and To-Do validation bounds untrusted snapshots', () => {
  assert.equal(validateGoals([{id:'g',title:'A'}], [{id:'t',goalId:'g',title:'B'}]), true);
  assert.equal(validateGoals([{id:'g',title:'A'.repeat(241)}], []), false);
  assert.equal(validateGoals([], [{id:'t',goalId:'',title:'B'}]), false);
  assert.equal(validateTodos({todos:[{id:'t',title:'Task'}],lists:[{id:'l',name:'List'}]}), true);
  assert.equal(validateTodos({todos:[{id:'t',title:'Task',subtasks:Array(101).fill({})}],lists:[]}), false);
});

test('gallery rejects unknown or invalid image sizes', () => {
  assert.equal(isAllowedImageSize(undefined, 100),false);
  assert.equal(isAllowedImageSize(0, 100),false);
  assert.equal(isAllowedImageSize(101, 100),false);
  assert.equal(isAllowedImageSize(100, 100),true);
});
