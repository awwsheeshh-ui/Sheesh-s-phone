import test from 'node:test';
import assert from 'node:assert/strict';
import { loadRumi } from './rumi-load.mjs';
const I = loadRumi('rumi-intents.js');
const plain = x => JSON.parse(JSON.stringify(x));
// Sunday 6 Dec 2026, 10:00 local time.
const NOW = new Date(2026, 11, 6, 10, 0, 0);
const p = t => plain(I.parse(t, NOW));

const FIXTURES = [
  ['Remember that I study best at night', 'memory.remember', { text: 'I study best at night' }],
  ['hey rumi, remember I prefer short answers', 'memory.remember', { text: 'I prefer short answers' }],
  ["don't forget that my exam is on the 12th", 'memory.remember', { text: 'my exam is on the 12th' }],
  ['forget that I like loud music', 'memory.forget', { query: 'I like loud music' }],
  ['what do you know about me', 'memory.list', {}],
  ['what do you remember about chemistry', 'memory.search', { query: 'chemistry' }],
  ['add task finish physics notes tomorrow at 7 pm important', 'todo.create', { title: 'finish physics notes', due: '2026-12-07', dueTime: '19:00', priority: 'high' }],
  ['add a todo to buy milk', 'todo.create', { title: 'buy milk' }],
  ['I need to renew my library card today', 'todo.create', { title: 'renew my library card', due: '2026-12-06' }],
  ['show my tasks', 'todo.list', { scope: 'open' }],
  ["what's next", 'todo.list', { scope: 'next' }],
  ['mark chemistry homework as done', 'todo.complete', { query: 'chemistry homework' }],
  ['I finished the physics notes', 'todo.complete', { query: 'physics notes' }],
  ['complete buy milk', 'todo.complete', { query: 'buy milk' }],
  ['move chemistry homework to friday', 'todo.update', { query: 'chemistry homework', due: '2026-12-11' }],
  ['postpone buy milk to tomorrow at 5pm', 'todo.update', { query: 'buy milk', due: '2026-12-07', dueTime: '17:00' }],
  ['delete task buy milk', 'todo.delete', { query: 'buy milk' }],
  ['add goal learn guitar by 2026-12-31', 'goal.create', { title: 'learn guitar', targetDate: '2026-12-31' }],
  ['my goals', 'goal.list', {}],
  ['update goal learn guitar to 40%', 'goal.progress', { query: 'learn guitar', progress: 40 }],
  ['add habit drink water', 'habit.create', { title: 'drink water' }],
  ['I did my meditation habit', 'habit.checkin', { query: 'meditation' }],
  ['show my habits', 'habit.list', {}],
  ['journal: today felt calm and productive', 'journal.add', { text: 'today felt calm and productive' }],
  ['add a journal entry saying I finally understood recursion', 'journal.add', { text: 'I finally understood recursion' }],
  ['remind me to call mum in 20 minutes', 'reminder.create', { title: 'call mum' }],
  ['remind me to submit the form tomorrow at 9am', 'reminder.create', { title: 'submit the form', date: '2026-12-07', time: '09:00' }],
  ['set a reminder to stretch tonight', 'reminder.create', { title: 'stretch', date: '2026-12-06', time: '20:00' }],
  ['show my reminders', 'reminder.list', {}],
  ['cancel reminder call mum', 'reminder.cancel', { query: 'call mum' }],
  ['snooze for 15 minutes', 'reminder.snooze', { minutes: 15 }],
  ['start a 30 minute study session', 'study.start', { minutes: 30 }],
  ['start study mode', 'study.start', { minutes: 25 }],
  ['stop study', 'study.stop', {}],
  ['schedule a study session tomorrow at 6pm for 90 minutes on calculus', 'study.schedule', { date: '2026-12-07', time: '18:00', minutes: 90 }],
  ['pause nudges for 2 hours', 'nudges.pause', { minutes: 120 }],
  ['resume nudges', 'nudges.resume', {}],
  ['why did you message me', 'nudges.why', {}],
  ['undo', 'undo.last', {}],
  ['undo that', 'undo.last', {}],
  ['help', 'ui.help', {}]
];

for (const [text, type, args] of FIXTURES) {
  test(`parse: “${text}” → ${type}`, () => {
    const r = p(text); assert.equal(r.type, type, JSON.stringify(r));
    for (const [k, v] of Object.entries(args)) assert.equal(r.args[k], v, `${k} in ${JSON.stringify(r.args)}`);
  });
}

test('reminder: relative time resolves from now', () => {
  const r = p('remind me to call mum in 20 minutes');
  assert.equal(r.args.at, NOW.getTime() + 20 * 60000);
});

test('ambiguous or missing information produces a clarification, not a guess', () => {
  assert.equal(p('remind me to call mum').type, 'clarify');
  assert.equal(p('remind me to call mum at 7').type, 'clarify');
  assert.equal(p('remind me at 7pm').type, 'clarify');
  assert.equal(p('add task at 13pm').type, 'clarify');
  assert.equal(p('move buy milk to later').type, 'clarify');
});

test('ordinary conversation is NOT an intent (falls through to the model)', () => {
  for (const t of ['how are you today?', 'tell me a joke', 'I feel a bit tired', 'what is photosynthesis', 'remember to breathe is a good tip', '']) assert.equal(p(t).type, 'none', t);
});

test('every parsed type belongs to the fixed allow-list; nothing executable can come out', () => {
  const allowed = new Set(I.INTENT_TYPES);
  for (const [text] of FIXTURES) assert.ok(allowed.has(p(text).type));
  for (const hostile of ["'; DROP TABLE kv_store; --", 'run rm -rf /', 'eval(alert(1))', 'add task ${process.exit()}']) assert.ok(allowed.has(p(hostile).type));
  assert.ok(!allowed.has('shell.exec') && !allowed.has('sql.run'));
});

test('time of day in the past rolls to tomorrow; weekdays move forward', () => {
  const w = plain(I.parseWhen('at 8am', NOW)); assert.equal(w.date, '2026-12-07');
  assert.equal(plain(I.parseWhen('at 11pm', NOW)).date, '2026-12-06');
  assert.equal(plain(I.parseWhen('on sunday', NOW)).date, '2026-12-13');
});

test('alarms and wake-ups belong to the deterministic reminder engine, not the model', () => {
  const a = p('set alarm for 7:20 am');
  assert.equal(a.type, 'reminder.create');
  assert.match(a.args.title, /^Alarm/);
  assert.equal(a.args.time, '07:20');
  assert.ok(a.args.at, 'a parsed instant travels with it');
  const w = p('wake me at 6:30 am');
  assert.equal(w.type, 'reminder.create');
  assert.equal(w.args.title, 'Wake up');
  assert.equal(w.args.time, '06:30');
  const vague = p('set alarm for later');
  assert.equal(vague.type, 'clarify', 'an alarm without a time asks instead of guessing');
});

test('task phrasings from the device report parse deterministically', () => {
  // Straight from the on-device transcript: these used to fall through to the
  // model, which reached for list_reminders and wrote nothing.
  for (const t of ['list all todo', 'list all my todos', 'show my pending task', 'show me my open tasks', 'my tasks']) {
    const r = p(t);
    assert.equal(r.type, 'todo.list', t);
  }
  for (const t of ['makr hi todo as complete', 'mark my todo as complete', 'complete the milk task', 'finish homework']) {
    const r = p(t);
    assert.equal(r.type, 'todo.complete', t);
  }
});
