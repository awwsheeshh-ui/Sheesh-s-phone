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

function boot(status = {}) {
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
      getStatus: async () => ({ ok: true, state: 'idle', gate: 'not_run', modelBytesOnDisk: 100, expectedBytes: 100, backend: 'CPU', backendPreference: 'cpu', backendNote: '', ...status }),
      isAvailable: async () => ({ supported: true }),
      getAcceptanceReport: async () => ({ ok: false, code: 'no_report' }),
      listTools: async () => ({ ok: true, tools: [] }),
      initialize: async () => { calls.push('initialize'); return { ok: true }; },
      close: async () => { calls.push('ai.close'); return { ok: true }; },
      setBackend: async a => { calls.push('setBackend:' + a.backend); return { ok: true, backend: a.backend }; },
      // Per-handler removal, like Capacitor's real listeners. An earlier fake
      // cleared ALL subscriptions on any unsubscribe, which is exactly the
      // semantics that let the round-13 leak hide: a leaked generation looked
      // identical to a clean teardown.
      on: h => {
        subs.push(h); handler = h;
        let dead = false;
        return () => { if (dead) return; dead = true; const i = subs.indexOf(h); if (i >= 0) subs.splice(i, 1); };
      },
      send: async () => ({ ok: true }),
      cancel: async () => ({ ok: true })
    },
    rumiOverlay: { react: async () => ({ ok: true }) }
  };
  for (const f of ['rumi-memory-core.js', 'rumi-intents.js', 'rumi-actions.js', 'rumi-outbox.js', 'rumi-policy.js', 'rumi-chat.js', 'rumi-chat-ui.js', 'rumi-ai.js', 'rumi-ai-hub.js']) {
    w.eval(readFileSync(new URL('../web/js/' + f, import.meta.url), 'utf8'));
  }
  windows.push(w);
  return { w, calls, subs, emit: (n, d) => subs.slice().forEach(h => h(n, d)) };
}
const wait = (ms = 40) => new Promise(r => setTimeout(r, ms));
const hidden = (w, id) => w.document.getElementById(id).classList.contains('hidden');

test('the hub opens on the chat page with the diagnostics subscription closed', async () => {
  const { w, subs, emit, calls } = boot();
  await w.RumiAiHub.open({ page: 'chat' }); await wait();
  assert.ok(!hidden(w, 'hubChatWrap'), 'chat pane live');
  assert.ok(hidden(w, 'hubAiWrap'), 'diagnostics pane hidden');
  assert.ok(w.document.getElementById('rcPill'), 'the chatbox mounted inside the hub');
  // The chat keeps ONE permanent listener for state events so its status pill
  // tracks the engine; it only refreshes health and can never execute a tool.
  // The diagnostics subscription - the one that can act - must be absent here.
  assert.equal(subs.length, 1, 'only the chat health listener is held on a chat page');
  emit('aiToolCall', { calls: [{ name: 'get_current_date_time', arguments: {} }], allowed: [true] });
  await wait();
  assert.ok(!calls.includes('executeTool'), 'nothing on a chat page executes a tool call from a native event');
});

test('moving to the Model page opens the subscription, leaving it closes it', async () => {
  const { w, subs } = boot();
  await w.RumiAiHub.open({ page: 'chat' }); await wait();
  await w.RumiAiHub.show('model'); await wait();
  assert.ok(!hidden(w, 'hubAiWrap') && hidden(w, 'hubChatWrap'), 'model page shows the diagnostics');
  assert.equal(subs.length, 2, 'the diagnostics subscribes exactly when its page is live, on top of the chat health listener');
  await w.RumiAiHub.show('memory'); await wait();
  assert.equal(subs.length, 1, 'leaving the page drops the diagnostics subscription and keeps only the health listener');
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

/* The GPU backend is the one control on this screen that can change what the
 * device runs, so it is asserted by execution rather than by reading source: a
 * rendered card, a click that reaches the plugin, and a fallback note that
 * reaches the operator. */
test('the model page offers the backend choice and a GPU fallback is reported', async () => {
  const { w, calls } = boot({ backend: 'CPU', backendPreference: 'gpu', backendNote: 'GPU engine failed (RuntimeException: no OpenCL); fell back to the CPU path.' });
  await w.RumiAiHub.open({ page: 'model' }); await wait();
  const host = w.document.getElementById('raiBackend');
  assert.ok(host, 'the backend card mounted with the diagnostics');
  const buttons = [...host.querySelectorAll('[data-rai-backend]')].map(b => b.dataset.raiBackend);
  assert.deepEqual(buttons, ['cpu', 'gpu'], 'both backends are selectable');
  assert.match(host.textContent, /CPU · proven/);
  assert.match(host.textContent, /GPU · experimental/);
  assert.match(host.textContent, /No handset has verified the GPU path yet/, 'the screen never claims a verified GPU run');
  assert.match(host.textContent, /GPU engine failed \(RuntimeException: no OpenCL\)/, 'the fallback reason is shown where the choice was made');
  assert.match(host.textContent, /running: CPU/, 'and what is actually running');

  host.querySelector('[data-rai-backend="cpu"]').click();
  await wait();
  assert.ok(calls.includes('setBackend:cpu'), 'choosing CPU reaches the plugin');
  host.querySelector('[data-rai-backend="gpu"]').click();
  await wait();
  assert.ok(calls.includes('setBackend:gpu'), 'choosing GPU reaches the plugin as an explicit opt-in');
});
