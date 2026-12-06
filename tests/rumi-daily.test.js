import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const sandbox={window:{},module:{exports:{}}};
vm.runInNewContext(readFileSync(new URL('../web/js/rumi-daily-core.js',import.meta.url),'utf8'),sandbox);
const core=sandbox.module.exports;

test('Rumi daily check-in date and time bands use the selected local timezone', () => {
  const date = new Date('2026-12-06T23:30:00Z');
  assert.equal(core.dateKey(date, 'Asia/Kolkata'), '2026-12-07');
  assert.equal(core.timeBand(date, 'Asia/Kolkata'), 'morning');
  assert.equal(core.dateKey(date, 'America/Los_Angeles'), '2026-12-06');
});

test('Rumi intent parser recognizes exact task fields and refuses unsupported completion', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(core.parseTaskRequest('Study physics tomorrow at 7 PM for 45 minutes important', new Date('2026-12-06T10:00:00Z')))),
    {intent:'create_task',title:'physics',date:'2026-12-07',time:'19:00',duration:45,priority:'high',missing:[]});
  assert.equal(core.parseTaskRequest('Mark chemistry complete').intent, 'completion_request');
  assert.equal(core.parseTaskRequest('What are my goals').intent, 'unknown');
  assert.equal(core.parseTaskRequest('show my goals').intent, 'show_goals');
});

test('typed event bus validates types and prevents Rumi claiming task completion', () => {
  const bus = core.createEventBus(); let seen = 0;
  bus.subscribe(() => seen++);
  assert.equal(bus.publish('task.completed', {task:{id:'1'}}, 'rumi'), false);
  assert.equal(bus.publish('task.completed', {task:{id:'1'}}, 'todo'), true);
  assert.equal(bus.publish('made.up', {}), false);
  assert.equal(seen, 1);
});

test('quiet hours wrap midnight and adaptive accountability remains explicitly capped', () => {
  assert.equal(core.quietHoursContain(23, 22, 7), true);
  assert.equal(core.quietHoursContain(6, 22, 7), true);
  assert.equal(core.quietHoursContain(12, 22, 7), false);
  assert.equal(core.interventionLevel(100, 3), 3);
  assert.equal(core.interventionLevel(1, 4), 1);
});
