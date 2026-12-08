import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';

import {
  createRumi2,
  createMemoryStorage,
  createHostBridge,
  createNativeCompanion,
  ModelRegistry,
  AnthropicRuntime,
  NativeRuntime,
  getRumi2Plugin
} from '../web/js/claude-rumi/core/index.js';
import { mountRumi2UI } from '../web/js/claude-rumi/core/ui.js';

const ROOT = process.cwd();

function makeMemoryLocalStorage() {
  const map = new Map();
  return {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: k => map.delete(k)
  };
}

function loadScript(dom, relPath) {
  const code = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
  vm.runInContext(code, dom.getInternalVMContext(), { filename: relPath });
}

test('Unified Rumi Companion: independent state per Rumi while driving one original ShytphoneCompanion', async () => {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://sheesh.local/', runScripts: 'outside-only' });
  const win = dom.window;
  Object.defineProperty(win, 'localStorage', { value: makeMemoryLocalStorage() });

  const calls = [];
  win.ShytCompanionArt = { svg: () => '<svg data-original-rumi="1"></svg>' };
  win.ShytphoneCompanion = {
    reactToDailyEvent: (mood, text) => calls.push({ type: 'react', mood, text }),
    setMood: (mood, ms) => calls.push({ type: 'mood', mood, ms }),
    say: (text, ms) => calls.push({ type: 'say', text, ms }),
    show: () => calls.push({ type: 'show' }),
    hide: () => calls.push({ type: 'hide' }),
    getState: () => ({ opts: { enabled: true }, mood: 'idle' })
  };

  loadScript(dom, 'web/js/rumi-ecosystem.js');
  const eco = win.RumiEcosystem;
  const cOrig = eco.companion.forRumi('original');
  const cClaude = eco.companion.forRumi('claude');
  const cGemini = eco.companion.forRumi('gemini');

  await cClaude.react('happy', 'Claude says hi');
  await cGemini.react('curious', 'Gemini is thinking');
  cOrig.updateSettings({ bubbles: false });

  assert.equal(cClaude.getState().mood, 'happy');
  assert.equal(cGemini.getState().mood, 'curious');
  assert.equal(cOrig.getState().bubbles, false);
  assert.equal(cClaude.getState().bubbles, true, 'each Rumi has independent companion settings');
  assert.equal(calls.length, 2, 'both drive the single original ShytphoneCompanion');
  assert.equal(cClaude.getAvatarSvg(), '<svg data-original-rumi="1"></svg>');
});

test('Claude Rumi: ModelRegistry discovers remote Anthropic & local Rumi2 models, selects, initializes, and loads', async () => {
  const storage = makeMemoryLocalStorage();
  const mockRumi2 = {
    async getStatus() {
      return {
        installed: true,
        loaded: false,
        selectedProfile: { id: 'qwen2_5_1_5b_q8', displayName: 'Qwen 2.5 1.5B Instruct (Q8)' },
        catalog: [
          { id: 'qwen2_5_1_5b_q8', displayName: 'Qwen 2.5 1.5B Instruct (Q8)', sizeBytes: 1597922856, summary: 'Verified' }
        ]
      };
    },
    async selectProfile() { return { ok: true }; },
    async ensureLoaded() { return { ok: true }; },
    async unload() { return { ok: true }; }
  };

  const fakeFetch = async (url, opts) => {
    assert.equal(url, 'https://api.anthropic.com/v1/messages');
    const headers = opts.headers;
    assert.equal(headers['x-api-key'], 'sk-ant-test-key');
    assert.equal(headers['anthropic-version'], '2023-06-01');
    return {
      ok: true,
      async json() {
        return { content: [{ type: 'text', text: 'Hello from Claude!' }], usage: { output_tokens: 5 } };
      }
    };
  };

  const reg = new ModelRegistry({ storage, rumi2Plugin: mockRumi2, fetchImpl: fakeFetch });
  const catalog = await reg.discover();
  assert.ok(catalog.some(m => m.id === 'claude-sonnet-4-20250514' && m.provider === 'anthropic'), 'discovers Anthropic models');
  assert.ok(catalog.some(m => m.id === 'qwen2_5_1_5b_q8' && m.provider === 'litert-lm'), 'discovers local Rumi2 models');

  const noKeyLoad = await reg.load('claude-sonnet-4-20250514');
  assert.equal(noKeyLoad.ok, false);
  assert.equal(noKeyLoad.reason, 'missing_api_key');

  reg.setApiKey('sk-ant-test-key');
  const okLoad = await reg.load('claude-sonnet-4-20250514');
  assert.equal(okLoad.ok, true);
  assert.equal(reg.getActiveRuntime().isReady(), true);

  const gen = await reg.getActiveRuntime().generate({ system: 'Test', messages: [{ role: 'user', content: 'Hi' }] });
  assert.equal(gen.text, 'Hello from Claude!');

  const winWithRumi2 = { Capacitor: { Plugins: { Rumi2: mockRumi2 } } };
  assert.equal(getRumi2Plugin(winWithRumi2), mockRumi2, 'getRumi2Plugin resolves Capacitor Rumi2 plugin');
  const nat = new NativeRuntime(mockRumi2);
  await nat.refresh();
  assert.equal(nat.info().installed, true);
});

test('Original App Integration & Duplicate Removal: Claude Rumi & Gemini Rumi create real tasks in ShytphoneTodos and have no Plan/Life Hub tabs', async () => {
  const dom = new JSDOM('<!doctype html><html><body><section id="claudeRumiView"></section><section id="rumi2View"></section></body></html>', {
    url: 'https://sheesh.local/',
    runScripts: 'outside-only'
  });
  const win = dom.window;
  Object.defineProperty(win, 'localStorage', { value: makeMemoryLocalStorage() });

  const todos = [];
  win.ShytphoneTodos = {
    list: () => todos.slice(),
    createFromRumi: (p, id) => {
      const task = { id: id || `t_${todos.length + 1}`, ...p };
      todos.push(task);
      return { ok: true, created: true, task };
    },
    update: (id, patch) => {
      const t = todos.find(x => x.id === id);
      if (!t) return null;
      Object.assign(t, patch);
      return t;
    },
    removeFromRumi: id => {
      const idx = todos.findIndex(x => x.id === id);
      if (idx < 0) return { ok: false };
      todos.splice(idx, 1);
      return { ok: true };
    }
  };
  win.ShytphoneClaudeJournal = {
    createRumiNote: (text, meta) => ({ ok: true, id: `j_${meta?.requestId || '1'}`, text })
  };

  loadScript(dom, 'web/js/rumi-ecosystem.js');

  // 1. Claude Rumi creates task directly in ShytphoneTodos and has no Plan tab
  const claudeHost = createHostBridge(win);
  assert.equal(claudeHost.hasDirectAccess(), true);
  const claude = await createRumi2({ adapter: createMemoryStorage(), host: claudeHost });
  const cRes = await claude.brain.handle('Add a physics study task for tomorrow');
  assert.equal(cRes.status, 'ok');
  assert.equal(todos.length, 1, 'Claude Rumi created real task in ShytphoneTodos');
  assert.match(todos[0].title.toLowerCase(), /physics/);

  const claudeRoot = win.document.getElementById('claudeRumiView');
  const claudeUi = mountRumi2UI(claudeRoot, claude, { native: createNativeCompanion(null, win) });
  assert.equal(claudeRoot.querySelector('[data-r2-tab="plan"]'), null, 'Claude Plan tab removed');
  claudeUi.destroy();

  // 2. Gemini Rumi creates task directly in ShytphoneTodos and has no Life Hub tab
  for (const rel of [
    'web/js/rumi2/rumi2-memory.js',
    'web/js/rumi2/rumi2-nlu.js',
    'web/js/rumi2/rumi2-host-adapters.js',
    'web/js/rumi2/rumi2-tools.js',
    'web/js/rumi2/rumi2-proactive.js',
    'web/js/rumi2/rumi2-brain.js',
    'web/js/rumi2/rumi2-app.js'
  ]) {
    loadScript(dom, rel);
  }
  const gApp = win.Rumi2App.createRumi2App({ doc: win.document, win });
  gApp.open();
  assert.equal(win.document.querySelector('[data-rumi2-tab="life"]'), null, 'Gemini Life Hub tab removed');
  await gApp.sendChat('Add a physics study task for tomorrow');
  assert.equal(todos.length, 2, 'Gemini Rumi created real task in ShytphoneTodos');

  // Verify Gemini Rumi journal adapter works with real ShytphoneClaudeJournal.createRumiNote
  const jRes = gApp.adapters.journal.append({ text: 'Studied physics' }, 'req_1');
  assert.equal(jRes.ok, true);
  await new Promise(r => setTimeout(r, 20));
  dom.window.close();
});

test('Inter-Rumi Connectivity: fault isolation and privacy boundaries', async () => {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://sheesh.local/', runScripts: 'outside-only' });
  const win = dom.window;
  Object.defineProperty(win, 'localStorage', { value: makeMemoryLocalStorage() });
  loadScript(dom, 'web/js/rumi-ecosystem.js');

  const eco = win.RumiEcosystem;
  eco.register('original', {
    label: 'Rumi AI',
    onMessage: async msg => ({ received: msg })
  });
  eco.register('claude', {
    label: 'Claude Rumi',
    onMessage: async () => { throw new Error('simulated claude failure'); }
  });
  eco.register('gemini', {
    label: 'Gemini Rumi',
    onMessage: async msg => ({ received: msg })
  });

  // Fault isolation: failing peer returns safe error and does not affect others
  const failRes = await eco.sendToPeer('original', 'claude', { topic: 'study' });
  assert.equal(failRes.ok, false);
  assert.equal(failRes.reason, 'peer_error');

  // Privacy boundary: private memories and credentials are stripped before delivery
  const okRes = await eco.sendToPeer('original', 'gemini', {
    topic: 'study',
    summary: 'User has physics exam tomorrow',
    memories: [
      { text: 'Studies best at night', private: false },
      { text: 'Secret medical note', private: true },
      { text: 'My password is 1234', private: false }
    ]
  });
  assert.equal(okRes.ok, true);
  assert.deepEqual(okRes.payload.memories, ['Studies best at night']);

  // Disabling peer exchange blocks sharing
  eco.setSharingPolicy('gemini', { allowPeerExchange: false });
  const blocked = await eco.sendToPeer('original', 'gemini', { topic: 'study' });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, 'sharing_disabled');
});

test('UI/UX Overhaul: all three Rumi CSS stylesheets support light & dark themes', () => {
  for (const cssFile of ['web/css/claude-rumi.css', 'web/css/rumi2.css', 'web/css/rumi-chat.css']) {
    const css = fs.readFileSync(path.join(ROOT, cssFile), 'utf8');
    assert.match(css, /body\[data-theme="light"\]/, `${cssFile} supports light theme`);
  }
});
