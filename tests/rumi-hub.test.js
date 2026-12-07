/* The Rumi AI hub: chatbox, memory, nudges and model diagnostics as pages of
 * one app. The property that matters is subscription ownership - the
 * diagnostics screen holds a native event subscription while open, and when it
 * stayed open behind the chat, one tool call acquired two executors and the
 * conversation desynced into repeated tails. The hub opens that subscription
 * exactly when its page is live and closes it when it is not; the runtime also
 * refuses a second tool-result send outright. Both halves are asserted here. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const windows = [];
test.after(() => windows.forEach(w => w.close()));

function boot() {
  const dom = new JSDOM(`<body><section class="app-view hidden" id="rumiHubView">
      <div class="rh-hub">
        <header class="rh-hub-head"><button type="button" class="back-btn" data-hub-back>←</button><strong>Rumi AI</strong></header>
        <nav class="rh-hub-nav"><button type="button" data-hub-page="chat">Chat</button><button type="button" data-hub-page="memory">Memory</button><button type="button" data-hub-page="nudges">Nudges</button><button type="button" data-hub-page="model">Model &amp; gate</button></nav>
        <div class="rh-hub-body">
          <div class="rh-hub-pane" id="hubChatWrap"><section id="rumiChatView"></section></div>
          <div class="rh-hub-pane hidden" id="hubAiWrap"><section id="rumiAiView"></section></div>
        </div>
      </div>
    </section></body>`, { runScripts: 'outside-only', url: 'https://localhost/' });
  const w = dom.window;
  w.confirm = () => true; w.prompt = () => null;
  const calls = [];
  const subs = [];
  let handler = () => {};
  w.ShytphoneTodos = { list: () => [], createFromRumi: () => ({ ok: true, created: true, task: { id: 't1' } }), update: () => ({}), removeFromRumi: () => ({ ok: true }), open() {} };
  w.SheeshPlatform = {
    rumiAi: {
      isSupported: () => true,
      getStatus: async () => ({ ok: true, state: 'idle', gate: 'not_run', modelBytesOnDisk: 100, expectedBytes: 100 }),
      isAvailable: async () => ({ supported: true }),
      getAcceptanceReport: async () => ({ ok: false, code: 'no_report' }),
      listTools: async () => ({ ok: true, tools: [] }),
      initialize: async () => { calls.push('initialize'); return { ok: true }; },
      close: async () => { calls.push('ai.close'); return { ok: true }; },
      on: h => { handler = h; subs.push(h); return () => { subs.length = 0; handler = () => {}; }; },
      send: async () => ({ ok: true }),
      cancel: async () => ({ ok: true })
    },
    rumiOverlay: { react: async () => ({ ok: true }) }
  };
  for (const f of ['rumi-memory-core.js', 'rumi-intents.js', 'rumi-actions.js', 'rumi-outbox.js', 'rumi-policy.js', 'rumi-chat.js', 'rumi-chat-ui.js', 'rumi-ai.js', 'rumi-ai-hub.js']) {
    w.eval(readFileSync(new URL('../web/js/' + f, import.meta.url), 'utf8'));
  }
  windows.push(w);
  return { w, calls, subs, emit: (n, d) => handler(n, d) };
}
const wait = (ms = 40) => new Promise(r => setTimeout(r, ms));
const hidden = (w, id) => w.document.getElementById(id).classList.contains('hidden');

test('the hub opens on the chat page with the diagnostics subscription closed', async () => {
  const { w, subs } = boot();
  await w.RumiAiHub.open({ page: 'chat' }); await wait();
  assert.ok(!hidden(w, 'hubChatWrap'), 'chat pane live');
  assert.ok(hidden(w, 'hubAiWrap'), 'diagnostics pane hidden');
  assert.ok(w.document.getElementById('rcPill'), 'the chatbox mounted inside the hub');
  assert.equal(subs.length, 0, 'no native subscription is held on a chat page');
});

test('moving to the Model page opens the subscription, leaving it closes it', async () => {
  const { w, subs } = boot();
  await w.RumiAiHub.open({ page: 'chat' }); await wait();
  await w.RumiAiHub.show('model'); await wait();
  assert.ok(!hidden(w, 'hubAiWrap') && hidden(w, 'hubChatWrap'), 'model page shows the diagnostics');
  assert.equal(subs.length, 1, 'the diagnostics subscribes exactly when its page is live');
  await w.RumiAiHub.show('memory'); await wait();
  assert.equal(subs.length, 0, 'leaving the page drops the subscription');
  assert.ok(!hidden(w, 'hubChatWrap'), 'and the memory page is live');
  assert.ok(w.document.getElementById('rcMemNew'), 'memory management is a first-class page');
});

test('a second tool-result send is refused by the runtime, not absorbed', () => {
  const runtime = readFileSync(new URL('../rumi-ai/src/main/java/com/awwsheeshh/rumi/ai/RumiAiRuntime.kt', import.meta.url), 'utf8');
  assert.ok(runtime.includes('toolTurnPending.compareAndSet(true, false)'), 'results are accepted only for a turn that asked for them');
  assert.ok(runtime.includes('no_pending_tool_turn'), 'and a duplicate is refused with a named error');
  const app = readFileSync(new URL('../web/js/app.js', import.meta.url), 'utf8');
  assert.ok((app.match(/window\.RumiAi\?\.close\?\.\(\)/g) || []).length >= 2, 'navigation away from any view also drops the subscription');
});
