import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const windows = [];
test.after(() => windows.forEach(w => w.close()));
function boot() {
  const dom = new JSDOM('<body><section id="rumiChatView"></section></body>', { runScripts: 'outside-only', url: 'https://localhost/' });
  const w = dom.window; w.confirm = () => true; w.prompt = () => null;
  const todos = []; w.ShytphoneTodos = { list: () => todos, createFromRumi: (p, id) => { const t = { id: 't' + (todos.length + 1), ...p }; todos.push(t); return { ok: true, created: true, task: t }; }, update: () => ({}), removeFromRumi: () => ({ ok: true }), open() {} };
  w.SheeshPlatform = { rumiAi: { getStatus: async () => ({ state: 'idle' }), on: () => () => {} }, rumiOverlay: { react: async () => ({ ok: true }) } };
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
