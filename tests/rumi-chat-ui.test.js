import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const windows = [];
test.after(() => windows.forEach(w => w.close()));
function boot({ liveModel = false } = {}) {
  const dom = new JSDOM('<body><section id="rumiChatView"></section></body>', { runScripts: 'outside-only', url: 'https://localhost/' });
  const w = dom.window; w.confirm = () => true; w.prompt = () => null;
  const todos = []; w.ShytphoneTodos = { list: () => todos, createFromRumi: (p, id) => { const t = { id: 't' + (todos.length + 1), ...p }; todos.push(t); return { ok: true, created: true, task: t }; }, update: () => ({}), removeFromRumi: () => ({ ok: true }), open() {} };
  // Event capture so a test can play native events at the screens exactly as
  // the bridge would, including at moments no honest native side would choose.
  const handlers = [];
  const toolCalls = [];
  const ai = {
    getStatus: async () => liveModel
      ? { ok: true, state: 'ready', modelBytesOnDisk: 100, expectedBytes: 100, gate: 'passed' }
      : { state: 'idle' },
    getAcceptanceReport: async () => ({ ok: true, phases: [], passed: true }),
    on: h => { handlers.push(h); let dead = false; return () => { if (dead) return; dead = true; const i = handlers.indexOf(h); if (i >= 0) handlers.splice(i, 1); }; },
    send: async () => ({ ok: true }),
    initialize: async () => ({ ok: true }),
    resetConversation: async () => { w.__resets = (w.__resets || 0) + 1; return { ok: true }; },
    syncContext: async snap => { w.__snaps = (w.__snaps || []); w.__snaps.push(snap); return { ok: true }; },
    executeTool: async a => { toolCalls.push(a?.name || a); return { toolOk: true, json: '{}' }; },
    sendToolResults: async () => ({ ok: true })
  };
  w.SheeshPlatform = { rumiAi: ai, rumiOverlay: { react: async () => ({ ok: true }) } };
  w.__emit = (n, d) => handlers.slice().forEach(h => h(n, d || {}));
  w.__toolCalls = toolCalls;
  for (const f of ['rumi-memory-core.js', 'rumi-intents.js', 'rumi-actions.js', 'rumi-outbox.js', 'rumi-policy.js', 'rumi-chat.js', 'rumi-chat-ui.js']) w.eval(readFileSync(new URL('../web/js/' + f, import.meta.url), 'utf8'));
  windows.push(w);
  return w;
}
const wait = (ms = 30) => new Promise(r => setTimeout(r, ms));

test('chat UI renders, runs a command without a model, and shows honest model status', async () => {
  const w = boot(); assert.ok(w.RumiChatUI);
  await w.RumiChatUI.open(); await wait();
  const host = w.document.getElementById('rumiChatView');
  assert.match(host.textContent, /Chat/); assert.match(host.querySelector('#rcPill').textContent, /Model not loaded|unavailable/);
  host.querySelector('#rcInput').value = 'add task buy milk'; host.querySelector('#rcSend').click(); await wait(60);
  assert.match(host.textContent, /Added “buy milk”/); assert.ok(host.querySelector('[data-rc-undo]'), 'undo offered');
  host.querySelector('#rcInput').value = 'how are you?'; host.querySelector('#rcSend').click(); await wait(60);
  assert.match(host.textContent, /still remember things/);
});

test('memory tab: explicit save works, implicit learning is OFF by default, privacy text is honest', async () => {
  const w = boot(); await w.RumiChatUI.open(); await wait();
  const host = w.document.getElementById('rumiChatView');
  host.querySelector('[data-rc-tab="memory"]').click(); await wait();
  assert.equal(host.querySelector('#rcImplicit').checked, false);
  host.querySelector('#rcMemNew').value = 'I like green tea'; host.querySelector('#rcMemAdd').click(); await wait(600);
  assert.match(host.textContent, /I like green tea/); assert.match(host.textContent, /included in backups/);
  assert.match(host.textContent, /outside the Android app/);
});

test('nudges tab: OFF by default, unlabelled apps are neutral, rules are visible', async () => {
  const w = boot(); await w.RumiChatUI.open(); await wait();
  const host = w.document.getElementById('rumiChatView');
  host.querySelector('[data-rc-tab="nudges"]').click(); await wait();
  assert.equal(host.querySelector('#pnOn').checked, false);
  assert.match(host.textContent, /Unlabelled apps are neutral/); assert.match(host.textContent, /best-effort/);
});

/* Two failures seen on a real OPPO CPH2757 that had passed the gate twice:
 * the chat pill said "Not verified on this device (acceptance test not run)"
 * because status.gate is controller memory and empties on restart, and typing a
 * message produced only a refusal card because an idle engine was treated as a
 * dead end. A third: when the model asked for a tool mid-chat, nothing executed
 * it and the turn closed on the request, so the chat looked like it ignored the
 * message. All three are asserted here against the real screen. */
function bootWithAi(ai) {
  const dom = new JSDOM('<body><section id="rumiChatView"></section></body>', { runScripts: 'outside-only', url: 'https://localhost/' });
  const w = dom.window; w.confirm = () => true; w.prompt = () => null;
  const todos = []; w.ShytphoneTodos = { list: () => todos, createFromRumi: (p, id) => { const t = { id: 't' + (todos.length + 1), ...p }; todos.push(t); return { ok: true, created: true, task: t }; }, update: () => ({}), removeFromRumi: () => ({ ok: true }), open() {} };
  w.SheeshPlatform = { rumiAi: ai, rumiOverlay: { react: async () => ({ ok: true }) } };
  for (const f of ['rumi-memory-core.js', 'rumi-intents.js', 'rumi-actions.js', 'rumi-outbox.js', 'rumi-policy.js', 'rumi-chat.js', 'rumi-chat-ui.js']) w.eval(readFileSync(new URL('../web/js/' + f, import.meta.url), 'utf8'));
  windows.push(w);
  return w;
}

test('a passed report survives a restart: the chat never claims the gate was not run', async () => {
  const w = bootWithAi({
    getStatus: async () => ({ state: 'idle', gate: 'not_run', modelBytesOnDisk: 10, expectedBytes: 10 }),
    getAcceptanceReport: async () => ({ ok: true, passed: true, phases: [{ name: 'release_resources', ok: true, skipped: false }] }),
    on: () => () => {}
  });
  await w.RumiChatUI.open(); await wait();
  const pill = w.document.getElementById('rumiChatView').querySelector('#rcPill');
  assert.match(pill.title, /Device acceptance test passed/, 'the persisted report is the evidence');
  assert.doesNotMatch(pill.title + pill.textContent, /acceptance test not run/, 'and the stale claim is gone');
});

test('the chat loads a present model and answers a tool request instead of going silent', async () => {
  const calls = [];
  let state = 'idle';
  let handler = () => {};
  const ai = {
    getStatus: async () => ({ state, gate: 'not_run', modelBytesOnDisk: 100, expectedBytes: 100 }),
    getAcceptanceReport: async () => ({ ok: true, passed: true, phases: [] }),
    initialize: async () => { calls.push('initialize'); state = 'ready'; return { ok: true }; },
    on: h => { handler = h; return () => {}; },
    send: async text => {
      calls.push('send:' + String(text).slice(-24));
      setTimeout(() => handler('aiToolCall', { calls: [{ name: 'get_current_date_time', arguments: {} }], allowed: [true], automaticToolCalling: false }), 0);
      setTimeout(() => handler('aiDone', {}), 5);
      return { ok: true };
    },
    executeTool: async o => { calls.push('execute:' + o.name); return { toolOk: true, json: '{"now":"2026-12-08T02:20:00+05:30"}' }; },
    sendToolResults: async o => {
      calls.push('results:' + (Array.isArray(o.results) ? o.results.length : 'NOT_A_LIST'));
      setTimeout(() => handler('aiToken', { text: 'It is 2:20 AM on this device.' }), 0);
      setTimeout(() => handler('aiDone', {}), 5);
      return { ok: true };
    },
    cancel: async () => ({ ok: true })
  };
  const w = bootWithAi(ai);
  await w.RumiChatUI.open(); await wait();
  const host = w.document.getElementById('rumiChatView');
  host.querySelector('#rcInput').value = 'please chat with me about moons';
  host.querySelector('#rcSend').click();
  await wait(250);
  assert.ok(calls.includes('initialize'), 'an idle engine with a verified model is loaded, not refused');
  assert.ok(calls.some(c => c.startsWith('send:')), 'and the question reaches the model');
  assert.ok(calls.includes('execute:get_current_date_time'), 'the requested tool was executed');
  assert.ok(calls.includes('results:1'), 'one result list reached the model, never an empty one');
  assert.match(host.textContent, /2:20 AM on this device/, 'the answer after the tool call is shown');
  assert.doesNotMatch(host.textContent, /can’t hold an open-ended conversation/, 'no refusal card on a device that can answer');
});

/* Round 13, from the device report: a listener generation that outlived its
 * turn kept executing tool calls for later requests; the runtime refused the
 * duplicate send; the refusal then (a) surfaced as an error bubble on top of a
 * good answer and (b) flipped native state to failed so the next send claimed
 * "Model failed to start" on a running engine. Both halves are pinned here. */
test('a refused duplicate tool-result send does not kill the turn it lands in', async () => {
  const w = boot({ liveModel: true });
  await w.RumiChatUI.open(); await wait();
  const host = w.document.getElementById('rumiChatView');
  host.querySelector('#rcInput').value = 'what time is it?';
  host.querySelector('#rcSend').click(); await wait(40);
  w.__emit('aiError', { code: 'no_pending_tool_turn', message: 'No tool turn is waiting for results; this send was ignored.' });
  await wait(20);
  w.__emit('aiToken', { text: 'It is 7:12 am.' });
  w.__emit('aiDone', {});
  await wait(60);
  const text = host.textContent;
  assert.match(text, /It is 7:12 am/, 'the real answer survives');
  assert.doesNotMatch(text, /no_pending_tool_turn/, 'the guard refusal is not shown as a turn error');
  assert.doesNotMatch(text, /reported an error/, 'no error bubble on a good turn');
});

test('a finished turn never executes a tool call again', async () => {
  const w = boot({ liveModel: true });
  await w.RumiChatUI.open(); await wait();
  const host = w.document.getElementById('rumiChatView');
  host.querySelector('#rcInput').value = 'hello';
  host.querySelector('#rcSend').click(); await wait(40);
  w.__emit('aiToken', { text: 'hi!' });
  w.__emit('aiDone', {});
  await wait(60);
  assert.equal(w.__toolCalls.length, 0, 'no tool ran during a plain turn');
  // A listener that outlived its turn used to act on every later event.
  w.__emit('aiToolCall', { calls: [{ name: 'list_reminders', arguments: {} }], allowed: [true] });
  await wait(40);
  assert.equal(w.__toolCalls.length, 0, 'a settled turn executes nothing, however loud the event');
});

/* Round 14 privacy/conversation contract, executed: a deleted conversation or a
 * forgotten memory must not survive in the native KV cache, and the read-only
 * snapshot for the model's tools must actually travel. */
test('wiping Rumi data resets the native conversation thread', async () => {
  const w = boot({ liveModel: true });
  await w.RumiChatUI.open(); await wait();
  const host = w.document.getElementById('rumiChatView');
  host.querySelector('[data-rc-tab="memory"]').click(); await wait();
  assert.equal(w.__resets || 0, 0);
  host.querySelector('#rcWipe').click(); await wait(120);
  assert.ok((w.__resets || 0) >= 1, 'clearing history asked the native side for a clean conversation');
});

test('forgetting a memory the model saw resets the conversation; an unseen one does not', async () => {
  const w = boot({ liveModel: true });
  await w.RumiChatUI.open(); await wait();
  let host = w.document.getElementById('rumiChatView');
  host.querySelector('[data-rc-tab="memory"]').click(); await wait();
  host.querySelector('#rcMemNew').value = 'I love green tea in the evenings';
  host.querySelector('#rcMemAdd').click(); await wait(600);
  host.querySelector('[data-rc-tab="chat"]').click(); await wait();
  host.querySelector('#rcInput').value = 'what do I love in the evenings?';
  host.querySelector('#rcSend').click(); await wait(40);
  w.__emit('aiToken', { text: 'Green tea, in the evenings.' });
  w.__emit('aiDone', {}); await wait(80);
  const resetsBefore = w.__resets || 0;
  host.querySelector('[data-rc-tab="memory"]').click(); await wait();
  const rows = [...host.querySelectorAll('.rc-item[data-id]')];
  const seen = rows.find(r => r.textContent.includes('green tea'));
  assert.ok(seen, 'the memory is listed');
  assert.match(seen.textContent, /provided to Rumi/, 'the UI says it was handed to the model');
  seen.querySelector('[data-act="del"]').click(); await wait(120);
  assert.ok((w.__resets || 0) > resetsBefore, 'forgetting a provided memory reset the active context');

  const before2 = w.__resets || 0;
  host.querySelector('#rcMemNew').value = 'My cousin is called Ada';
  host.querySelector('#rcMemAdd').click(); await wait(600);
  const rows2 = [...host.querySelectorAll('.rc-item[data-id]')];
  rows2.find(r => r.textContent.includes('Ada'))?.querySelector('[data-act="del"]').click();
  await wait(120);
  assert.equal(w.__resets || 0, before2, 'a memory the model never saw needs no reset');
});

test('the read-only snapshot for the model tools travels on open and after sends', async () => {
  const w = boot({ liveModel: true });
  w.ShytphoneTodos = { list: () => [{ id: 't1', title: 'buy oats', done: false }, { id: 't2', title: 'done thing', done: true }], createFromRumi: () => ({ ok: true }), update: () => ({}), removeFromRumi: () => ({ ok: true }), open() {} };
  await w.RumiChatUI.open(); await wait(60);
  assert.ok((w.__snaps || []).length >= 1, 'a snapshot was pushed on open');
  const snap = w.__snaps.at(-1);
  assert.deepEqual(snap.openTasks.map(t => t.title), ['buy oats'], 'only open tasks, titles capped');
  assert.equal(snap.memories.every(m => !m.private), true, 'private notes never travel');
  assert.ok(snap.policy && snap.policy.enabled === false, 'nudge policy travels with its OFF default');
});
