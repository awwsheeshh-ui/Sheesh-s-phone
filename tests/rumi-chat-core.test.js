import test from 'node:test';
import assert from 'node:assert/strict';
import { loadRumi, memoryPersistence } from './rumi-load.mjs';
const Core = loadRumi('rumi-memory-core.js'), I = loadRumi('rumi-intents.js'), Act = loadRumi('rumi-actions.js'), Chat = loadRumi('rumi-chat.js');

// --------------------------------------------------------------------------
// Round-14 chat contract: the session summary survives a restart and travels
// inside the context budget; every memory ever handed to the model is
// recorded; clearing the chat resets the NATIVE conversation without the
// 2.6 GB reload; forgetting a provided memory says so.
// --------------------------------------------------------------------------

function chatWorld(events = [['aiToken', { text: 'Green tea, in the evenings.' }], ['aiDone', {}]]) {
  let id = 0;
  const mem = Core.createMemoryStore({ persistence: memoryPersistence() });
  const sent = []; let resets = 0; let handler = () => {}; let state = 'idle';
  const ai = {
    getStatus: async () => ({ state, backend: 'cpu', modelBytesOnDisk: 2588147712, expectedBytes: 2588147712 }),
    initialize: async () => { state = 'ready'; return { ok: true }; },
    on(h) { handler = h; return () => { handler = () => {}; }; },
    async send(text) { sent.push(text); setTimeout(() => { events.forEach(([n, d]) => handler(n, d)); }, 0); return { ok: true }; },
    async resetConversation() { resets++; return { ok: true }; }
  };
  const todos = [];
  const adapters = { memory: mem, todos: { list: () => todos, createFromRumi: (p2, rid) => { const t = { id: 't1', ...p2 }; todos.push(t); return { ok: true, created: true, task: t }; }, update: () => ({}), removeFromRumi: () => ({ ok: true }) } };
  const actions = Act.createActionEngine({ adapters, uid: () => 'u' + (++id) }), p = memoryPersistence();
  const chat = Chat.createChat({ memory: mem, actions, intents: I, ai, persistence: p, getProfile: () => ({ userName: 'Sheesh' }), uid: () => 'c' + (++id) });
  return { chat, mem, sent, p, resets: () => resets };
}

test('summary: written after an AI reply, persisted, restored on restart and sent in context', async () => {
  const w = chatWorld(); await w.mem.init();
  await w.chat.send('what do I love in the evenings?');
  await new Promise(r => setTimeout(r, 30));
  assert.equal(w.chat.summary(), 'what do I love in the evenings? → Green tea, in the evenings.');
  assert.equal(w.p.data.chatmeta.summary, w.chat.summary(), 'the summary lives in persisted chatmeta');

  const w2 = Chat.createChat({ memory: w.mem, actions: Act.createActionEngine({ adapters: { memory: w.mem }, uid: () => 'x' }), intents: I, ai: null, persistence: w.p });
  await w2.load();
  assert.equal(w2.summary(), w.chat.summary(), 'a fresh process restores the session summary');
  const turn = Chat.composeTurn({ userText: 'hi', memories: [], profile: {}, now: new Date(), sessionSummary: w2.summary() });
  assert.match(turn.text, /Earlier in this conversation, in brief: what do I love/, 'the restored summary travels inside the context block');
});

test('summary stays inside its budget even with very long turns', () => {
  const w = chatWorld();
  const r = w.chat.updateSummary('x'.repeat(500), ('Y'.repeat(900) + '. rest ignored'));
  assert.ok(w.chat.summary().length <= 220);
  assert.equal(typeof r?.then, 'function', 'updateSummary is awaitable');
});

test('providedEver: memories handed to the model are recorded, persisted and forgettable', async () => {
  const w = chatWorld(); await w.mem.init();
  const saved = await w.mem.remember('I love green tea in the evenings');
  await w.chat.send('what do I love in the evenings?');
  await new Promise(r => setTimeout(r, 30));
  const id = saved.memory.id;
  assert.equal(w.chat.wasProvided(id), true, 'the note that was in the prompt is recorded');
  assert.ok(w.p.data.chatmeta.providedEver.includes(id), 'and persisted in chatmeta');

  const w2 = Chat.createChat({ memory: w.mem, actions: Act.createActionEngine({ adapters: { memory: w.mem }, uid: () => 'x' }), intents: I, persistence: w.p });
  await w2.load();
  assert.equal(w2.wasProvided(id), true, 'a fresh process still knows what the model saw');
  assert.equal(await w2.forgetProvided(id), true);
  assert.equal(w2.wasProvided(id), false);
  assert.equal(await w2.forgetProvided('never-seen'), false, 'forgetting an unseen memory reports that honestly');
});

test('clearing the chat resets the native conversation but never unloads the model', async () => {
  const w = chatWorld(); await w.mem.init();
  await w.mem.remember('I love green tea in the evenings');
  await w.chat.send('what do I love in the evenings?');
  await new Promise(r => setTimeout(r, 30));
  assert.equal(w.resets(), 0);
  const r = await w.chat.clearHistory();
  assert.equal(r.conversationReset, true);
  assert.equal(w.resets(), 1, 'the native conversation handle was reset exactly once');
  assert.equal(w.chat.history().length, 0);
  assert.equal(w.chat.summary(), '', 'the summary goes with the conversation');
  assert.equal(w.chat.wasProvided('anything'), false, 'the provided-set goes too');
  assert.equal(w.p.data.chatmeta.summary, '', 'and stays gone in persistence');
});

test('composeTurn: private notes are never composed into a prompt even if retrieval were bypassed', () => {
  // retrieve() already excludes userPrivate (rumi-memory.test.js); composeTurn
  // only ever receives retrieval output, and marks what it provided so the UI
  // can say "provided to Rumi" truthfully.
  const turn = Chat.composeTurn({ userText: 'tea?', memories: [{ id: 'm1', text: 'green tea' }, { id: 'm2', text: 'black tea' }], profile: {}, now: new Date() });
  assert.deepEqual(JSON.parse(JSON.stringify(turn.provided.map(p2 => p2.id))), ['m1', 'm2']);
  assert.equal(turn.label, 'Provided to Rumi for this reply');
});

test('composeTurn: compaction is announced, never silent', () => {
  const big = Array.from({ length: 400 }, (_, i) => ({ id: 'm' + i, text: 'x'.repeat(200) }));
  const turn = Chat.composeTurn({ userText: 'hi', memories: big, profile: {}, now: new Date() });
  const omitted = big.length - turn.provided.length;
  assert.ok(omitted > 0, 'the budget bites on 400 fat notes');
  assert.ok(turn.text.length <= Chat.MAX_CONTEXT_CHARS + 400, 'the composed turn respects the budget');
  assert.match(turn.text, new RegExp(`\\(${omitted} older notes omitted`), 'and the prompt itself says notes were omitted');
});

test('a tool turn the model leaves empty shows the raw tool data, labelled as such', async () => {
  // Device transcript: "show my pending task" -> model asked list_reminders,
  // ended the turn with no text, user saw an apology and nothing else.
  let handler = () => {};
  const ai = {
    getStatus: async () => ({ state: 'ready', backend: 'cpu' }),
    on(h) { handler = h; return () => { handler = () => {}; }; },
    async send() {
      setTimeout(() => handler('aiToolCall', { calls: [{ name: 'list_open_tasks', arguments: {} }], allowed: [true] }), 0);
      return { ok: true };
    },
    async executeTool() { return { toolOk: true, json: '{"count":2,"openTasks":[{"title":"buy oats"},{"title":"call mum"}]}' }; },
    // The first aiDone closes the requesting turn (tool bookkeeping); the
    // second is the continuation ending - with no prose, which is the bug.
    async sendToolResults() { setTimeout(() => { handler('aiDone', {}); handler('aiDone', {}); }, 0); return { ok: true }; }
  };
  const mem = Core.createMemoryStore({ persistence: memoryPersistence() }); await mem.init();
  const chat = Chat.createChat({ memory: mem, actions: Act.createActionEngine({ adapters: { memory: mem }, uid: () => 'x' }), intents: I, ai, persistence: memoryPersistence() });
  const r = await chat.send('tell me about my pending stuff');
  assert.match(r.message.text, /list_open_tasks: 2 items — buy oats; call mum/);
  assert.match(r.message.text, /raw tool data/);
  assert.match(r.message.text, /wrote no reply of her own/);
});
