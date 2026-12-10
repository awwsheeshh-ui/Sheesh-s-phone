import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { TextDecoder, TextEncoder } from 'node:util';

function setup({ fetchImpl, plugin = null } = {}) {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://sheesh.local/', runScripts: 'outside-only' });
  const win = dom.window, values = new Map();
  win.TextDecoder = TextDecoder; win.TextEncoder = TextEncoder;
  Object.defineProperty(win, 'localStorage', { value: { getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, String(v)), removeItem: k => values.delete(k) } });
  win.SheeshPlatform = { orbiSecrets: plugin };
  win.eval(readFileSync('web/js/orbi/provider-core.js', 'utf8'));
  return { dom, win, values, core: win.OrbiProviderCore.create({ win, storage: win.localStorage, fetchImpl }) };
}

function sse(lines) {
  const bytes = new TextEncoder().encode(lines);
  return new Response(new ReadableStream({ start(controller) { controller.enqueue(bytes); controller.close(); } }), { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

test('Orbi stores model selection but never puts provider keys in browser storage', async () => {
  const secrets = new Map();
  const { core, values, dom } = setup({ plugin: {
    async set(provider, secret) { secrets.set(provider, secret); return { ok: true }; },
    async has(provider) { return { present: secrets.has(provider) }; },
    async get(provider) { return { secret: secrets.get(provider) || '' }; },
    async remove(provider) { secrets.delete(provider); return { ok: true }; }
  } });
  await core.setKey('openai', 'sk-test-secret-value');
  core.configure('openai', 'gpt-test'); core.choose('openai');
  assert.equal(core.selected().model, 'gpt-test');
  assert.equal(JSON.stringify([...values.entries()]).includes('sk-test-secret-value'), false);
  assert.equal(await core.hasKey('openai'), true);
  assert.throws(() => core.configure('compatible', 'local-model', 'http://not-safe.example/v1'), /HTTPS/);
  await core.removeKey('openai'); assert.equal(await core.hasKey('openai'), false);
  dom.window.close();
});

test('Orbi OpenAI-compatible chat streams tokens with the selected provider and model', async () => {
  let call;
  const secrets = { async get() { return { secret: 'sk-in-memory-only' }; } };
  const { core, dom } = setup({ plugin: secrets, fetchImpl: async (url, options) => {
    call = { url, options };
    return sse('data: {"choices":[{"delta":{"content":"Hi "}}]}\n\ndata: {"choices":[{"delta":{"content":"there"}}]}\n\ndata: [DONE]\n\n');
  } });
  core.configure('compatible', 'model-1', 'https://api.example.test/v1'); core.choose('compatible');
  const got = [];
  const answer = await core.request({ messages: [{ role: 'user', content: 'hello' }], onToken: (token, full) => got.push([token, full]) });
  assert.equal(answer.text, 'Hi there'); assert.equal(answer.source, 'cloud');
  assert.equal(call.url, 'https://api.example.test/v1/chat/completions');
  assert.equal(call.options.headers.authorization, 'Bearer sk-in-memory-only');
  assert.deepEqual(got, [['Hi ', 'Hi '], ['there', 'Hi there']]);
  dom.window.close();
});

test('Orbi does not switch models after provider failure', async () => {
  const { core, dom } = setup({ plugin: { async get() { return { secret: 'secret' }; } }, fetchImpl: async () => new Response('', { status: 401 }) });
  core.configure('openai', 'model-a'); core.choose('openai');
  await assert.rejects(core.request({ messages: [{ role: 'user', content: 'hello' }] }), /rejected this API key/);
  assert.equal(core.selected().provider, 'openai'); assert.equal(core.selected().model, 'model-a');
  dom.window.close();
});

test('Orbi app registration replaces Gemini Rumi while preserving Claude Rumi', () => {
  const html = readFileSync('web/index.html', 'utf8');
  assert.match(html, /data-open="orbiAi"[^>]*>[\s\S]*?<b>Orbi AI<\/b>/);
  assert.doesNotMatch(html, /data-open="geminiRumi"|id="rumi2View"|Gemini Rumi/);
  assert.match(html, /data-open="claudeRumi"/); assert.match(html, /id="claudeRumiView"/);
  assert.match(html, /data-hub-page="providers"/); assert.match(html, /data-hub-page="model"/);
});
