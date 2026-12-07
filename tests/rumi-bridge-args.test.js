/* The screens and the chat call the native bridge in two different shapes:
 * rumi-ai.js routes everything through one helper that passes a single options
 * object, while rumi-chat.js calls send(text, opts) positionally. For one
 * release the bridge only understood the positional shape, so the diagnostics
 * screen sent the literal string "[object Object]" to the model, the tool
 * catalogue refused the name "[object Object]", and sendToolResults received an
 * empty list which the runtime rejected in silence - a dead Execute button and a
 * conversation that looked broken while the acceptance gate stayed green,
 * because the gate never touches these paths. Both shapes are real callers, so
 * both are asserted here against the real bridge with a recording plugin. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

function boot(plugin) {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://localhost/', runScripts: 'outside-only' });
  const w = dom.window;
  w.Capacitor = { Plugins: { RumiAi: plugin } };
  w.eval(readFileSync(new URL('../web/js/platform-bridge.js', import.meta.url), 'utf8'));
  return w;
}

function recorder() {
  const seen = [];
  const rec = name => async payload => { seen.push({ name, payload }); return { ok: true, toolOk: true, json: '{}' }; };
  return {
    seen,
    plugin: {
      send: rec('send'),
      executeTool: rec('executeTool'),
      sendToolResults: rec('sendToolResults'),
      initialize: rec('initialize'),
      getStatus: async () => ({ ok: true, state: 'ready' })
    }
  };
}

test('the bridge understands both call shapes the screens use', async () => {
  const { seen, plugin } = recorder();
  const ai = boot(plugin).SheeshPlatform.rumiAi;

  await ai.send({ text: 'what time is it on this device?' });
  await ai.send('hello there', { maxOutputTokens: 7 });
  assert.equal(seen[0].payload.text, 'what time is it on this device?', 'object form carries the text');
  assert.equal(seen[1].payload.text, 'hello there', 'positional form still works');
  assert.equal(seen[1].payload.maxOutputTokens, 7);
  for (const s of seen.filter(x => x.name === 'send')) {
    assert.doesNotMatch(s.payload.text, /object Object/, 'no call shape can send a stringified object to the model');
  }

  await ai.executeTool({ name: 'get_current_date_time', arguments: '{}' });
  await ai.executeTool('get_device_info', { includeDisabled: false });
  assert.equal(seen[2].payload.name, 'get_current_date_time', 'object form carries the tool name');
  assert.equal(seen[2].payload.arguments, '{}', 'and an already-stringified argument is not double-encoded');
  assert.equal(seen[3].payload.name, 'get_device_info');
  assert.equal(JSON.parse(seen[3].payload.arguments).includeDisabled, false, 'object arguments are stringified once');

  const results = [{ name: 'get_current_date_time', json: '{"ok":true}' }];
  await ai.sendToolResults({ callId: 'web', results });
  await ai.sendToolResults('chat', results);
  assert.deepEqual(seen[4].payload.results, results, 'object form carries the result list');
  assert.equal(seen[4].payload.callId, 'web');
  assert.deepEqual(seen[5].payload.results, results, 'positional form still works');
  assert.equal(seen[5].payload.callId, 'chat');
});

test('an absent plugin is reported, never thrown', async () => {
  const w = boot(undefined);
  w.Capacitor = { Plugins: {} };
  const ai = w.SheeshPlatform.rumiAi;
  const r = await ai.sendToolResults({ callId: 'web', results: [{ name: 'x', json: '{}' }] });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'plugin_absent');
});
