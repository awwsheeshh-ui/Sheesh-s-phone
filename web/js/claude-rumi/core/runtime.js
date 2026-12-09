// Claude Rumi — model runtime interface, real model discovery/registration/loading,
// Anthropic remote API integration, on-device LiteRT-LM bridge, prompt budgeting, and empty-turn guard.

export const PERSONA_SYSTEM =
  'You are Claude Rumi, a warm, thoughtful, concise personal companion living on the user\'s phone. ' +
  'Reply in 1-3 clear sentences, in plain text, like a perceptive friend. Use the facts you are given about the user; never invent facts, tasks, times or memories. ' +
  'If you do not know something about the user, say so and ask. You cannot mutate tasks, alarms or memories in prose; the app handles tool actions separately.';

export const estimateTokens = (s) => Math.ceil(String(s ?? '').length / 3.6);

/** Remote Anthropic Claude models (requires user API key). */
export const ANTHROPIC_MODELS = [
  { id: 'claude-sonnet-4-20250514', label: 'Claude Sonnet 4', provider: 'anthropic', kind: 'remote', role: 'primary reasoning & chat', contextWindow: 200000, note: 'Anthropic API · requires API key' },
  { id: 'claude-3-7-sonnet-20250219', label: 'Claude 3.7 Sonnet', provider: 'anthropic', kind: 'remote', role: 'deep reasoning', contextWindow: 200000, note: 'Anthropic API · requires API key' },
  { id: 'claude-3-5-haiku-20241022', label: 'Claude 3.5 Haiku', provider: 'anthropic', kind: 'remote', role: 'fast everyday chat', contextWindow: 200000, note: 'Anthropic API · low latency' }
];

/** Known on-device LiteRT-LM fallback descriptors when native plugin is queried. */
export const MODEL_CATALOG = [
  { id: 'qwen2_5_1_5b_q8', label: 'Qwen 2.5 1.5B Instruct (Q8)', provider: 'litert-lm', kind: 'local', role: 'on-device conversation', sizeMB: 1524, status: 'on-device-profile' },
  { id: 'gemma-4-e2b-it', label: 'Gemma 4 E2B (LiteRT-LM)', provider: 'litert-lm', kind: 'local', role: 'on-device high capacity', sizeMB: 2468, status: 'on-device-profile' },
  { id: 'qwen3_0_6b', label: 'Qwen 3 0.6B (INT8)', provider: 'litert-lm', kind: 'local', role: 'low-RAM fast chat', sizeMB: 586, status: 'on-device-profile' }
];

export class NullRuntime {
  constructor() { this.id = 'none'; this.capabilities = { stateful: false, streaming: false }; }
  info() { return { id: this.id, ready: false, label: 'No model loaded (rules-only mode)', provider: 'none' }; }
  isReady() { return false; }
  async load() { return { ok: false, reason: 'no_model_selected' }; }
  async unload() { return { ok: true }; }
  async generate() { throw new Error('no_model'); }
  cancel() {}
}

/** Deterministic runtime for tests; `script` is an array of replies/functions or one function. */
export class ScriptedRuntime {
  constructor(script = [], { ready = true, stateful = false } = {}) { this.id = 'scripted'; this.script = script; this.ready = ready; this.calls = []; this.capabilities = { stateful, streaming: true }; this.i = 0; }
  info() { return { id: this.id, ready: this.ready, label: 'Scripted test runtime', provider: 'test' }; }
  isReady() { return this.ready; }
  async load() { this.ready = true; return { ok: true }; }
  async unload() { this.ready = false; return { ok: true }; }
  cancel() {}
  async generate(req, onToken) {
    this.calls.push(req);
    const step = typeof this.script === 'function' ? this.script : this.script[Math.min(this.i++, this.script.length - 1)];
    const text = typeof step === 'function' ? await step(req, this.calls.length) : step;
    if (text instanceof Error) throw text;
    for (const piece of String(text ?? '').match(/\S+\s*/g) || []) onToken?.(piece);
    return { text: String(text ?? ''), ttftMs: 5, tokens: estimateTokens(text), tokensPerSec: 50 };
  }
}

/** Remote Anthropic Messages API runtime (BYOK, direct HTTPS fetch). */
export class AnthropicRuntime {
  constructor({ modelId = 'claude-sonnet-4-20250514', apiKey = '', fetchImpl = null, endpoint = 'https://api.anthropic.com/v1/messages' } = {}) {
    this.id = modelId;
    this.modelId = modelId;
    this.apiKey = String(apiKey || '').trim();
    this.fetchImpl = fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    this.endpoint = endpoint;
    this.capabilities = { stateful: false, streaming: true };
    this._ready = Boolean(this.apiKey);
    this._controller = null;
    this._lastError = '';
  }

  setApiKey(key) {
    this.apiKey = String(key || '').trim();
    this._ready = Boolean(this.apiKey);
    this._lastError = '';
  }

  setModel(modelId) {
    if (modelId) {
      this.modelId = modelId;
      this.id = modelId;
    }
  }

  info() {
    const meta = ANTHROPIC_MODELS.find((m) => m.id === this.modelId);
    return {
      id: this.modelId,
      modelId: this.modelId,
      provider: 'anthropic',
      kind: 'remote',
      ready: this._ready,
      loaded: this._ready,
      label: meta?.label || this.modelId,
      hasApiKey: Boolean(this.apiKey),
      error: this._lastError || undefined
    };
  }

  isReady() { return this._ready && Boolean(this.apiKey); }

  async load() {
    if (!this.apiKey) {
      this._ready = false;
      this._lastError = 'Anthropic API key is required.';
      return { ok: false, reason: 'missing_api_key', error: this._lastError };
    }
    if (!this.fetchImpl) {
      this._ready = false;
      this._lastError = 'Network fetch is unavailable in this runtime.';
      return { ok: false, reason: 'fetch_unavailable', error: this._lastError };
    }
    this._ready = true;
    this._lastError = '';
    return { ok: true, id: this.modelId, provider: 'anthropic' };
  }

  async unload() {
    this.cancel();
    this._ready = false;
    return { ok: true };
  }

  cancel() {
    try { this._controller?.abort(); } catch (_) {}
    this._controller = null;
  }

  async generate(req, onToken) {
    if (!this.apiKey) throw new Error('missing_api_key');
    if (!this.fetchImpl) throw new Error('fetch_unavailable');
    this.cancel();
    this._controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const t0 = Date.now();
    const messages = (req.messages || [])
      .filter((m) => m && m.content)
      .map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content) }));

    const res = await this.fetchImpl(this.endpoint, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': this.apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: JSON.stringify({
        model: this.modelId,
        max_tokens: Math.min(Number(req.maxTokens || 320), 1024),
        temperature: req.temperature ?? 0.6,
        system: String(req.system || PERSONA_SYSTEM),
        messages
      }),
      signal: this._controller?.signal
    });

    if (!res.ok) {
      let detail = `HTTP ${res.status}`;
      try {
        const errJson = await res.json();
        detail = errJson?.error?.message || detail;
      } catch (_) {}
      this._lastError = detail;
      throw new Error(detail);
    }

    const data = await res.json();
    const text = Array.isArray(data?.content)
      ? data.content.filter((b) => b?.type === 'text').map((b) => b.text).join('')
      : String(data?.text || '');
    if (text && onToken) {
      for (const chunk of text.match(/\S+\s*/g) || [text]) onToken(chunk);
    }
    this._lastError = '';
    const totalMs = Math.max(1, Date.now() - t0);
    const tokens = Number(data?.usage?.output_tokens || estimateTokens(text));
    return {
      text,
      ttftMs: totalMs,
      tokens,
      tokensPerSec: Math.round((tokens / (totalMs / 1000)) * 10) / 10
    };
  }
}

/**
 * Bridges to the on-device LiteRT-LM runtime through either:
 *   - Rumi2 Capacitor plugin (getStatus, selectProfile, ensureLoaded, unload, generate, cancelGeneration)
 *   - RumiAi Capacitor plugin (getStatus, initialize, close, send, cancel)
 *   - Legacy Rumi2Native mock (aiStatus, aiLoad, aiUnload, aiGenerate)
 */
export class NativeRuntime {
  constructor(plugin, { kind = 'auto', profileId = '' } = {}) {
    this.plugin = plugin;
    this.kind = kind;
    this.profileId = profileId;
    this.id = 'litert-lm';
    this.capabilities = { stateful: false, streaming: true };
    this._ready = false;
    this._info = {};
  }

  _mode() {
    if (!this.plugin) return 'none';
    if (typeof this.plugin.ensureLoaded === 'function' || typeof this.plugin.selectProfile === 'function') return 'rumi2';
    if (typeof this.plugin.initialize === 'function' && typeof this.plugin.send === 'function') return 'rumiai';
    if (typeof this.plugin.aiStatus === 'function') return 'legacy';
    return 'none';
  }

  info() {
    return {
      id: this.profileId || this._info?.selectedProfile?.id || this.id,
      provider: 'litert-lm',
      kind: 'local',
      ready: this._ready,
      ...this._info
    };
  }

  isReady() { return this._ready; }

  async refresh() {
    const mode = this._mode();
    try {
      if (mode === 'rumi2') {
        const st = await this.plugin.getStatus();
        this._info = {
          ...st,
          loaded: Boolean(st?.loaded),
          installed: Boolean(st?.installed),
          label: st?.selectedProfile?.displayName || 'LiteRT-LM (Rumi2)'
        };
        this._ready = Boolean(st?.loaded);
      } else if (mode === 'rumiai') {
        const st = await this.plugin.getStatus();
        const ready = st?.state === 'ready' || st?.state === 'generating';
        this._info = {
          ...st,
          loaded: ready,
          installed: Number(st?.modelBytesOnDisk || 0) >= Number(st?.expectedBytes || 1),
          label: 'Gemma 4 E2B (RumiAi)'
        };
        this._ready = ready;
      } else if (mode === 'legacy') {
        this._info = await this.plugin.aiStatus();
        this._ready = Boolean(this._info?.loaded);
      } else {
        this._info = { error: 'No native AI plugin available.' };
        this._ready = false;
      }
    } catch (e) {
      this._info = { error: String(e?.message || e) };
      this._ready = false;
    }
    return this.info();
  }

  async selectProfile(profileId) {
    this.profileId = profileId || '';
    if (this._mode() === 'rumi2' && this.plugin.selectProfile && profileId) {
      await this.plugin.selectProfile({ profileId });
    }
    return this.refresh();
  }

  async load(systemInstruction = PERSONA_SYSTEM) {
    const mode = this._mode();
    let r = { ok: false, reason: 'native_unavailable' };
    if (mode === 'rumi2') {
      if (this.profileId && this.plugin.selectProfile) {
        await this.plugin.selectProfile({ profileId: this.profileId });
      }
      r = await this.plugin.ensureLoaded({ systemInstruction });
    } else if (mode === 'rumiai') {
      r = await this.plugin.initialize({});
    } else if (mode === 'legacy') {
      r = await this.plugin.aiLoad();
    }
    await this.refresh();
    return r;
  }

  async unload() {
    const mode = this._mode();
    let r = { ok: true };
    if (mode === 'rumi2' && this.plugin.unload) r = await this.plugin.unload();
    else if (mode === 'rumiai' && this.plugin.close) r = await this.plugin.close();
    else if (mode === 'legacy' && this.plugin.aiUnload) r = await this.plugin.aiUnload();
    this._ready = false;
    await this.refresh();
    return r;
  }

  cancel() {
    this.plugin?.cancelGeneration?.();
    this.plugin?.cancel?.();
    this.plugin?.aiCancel?.();
  }

  async generate(req, onToken) {
    const mode = this._mode();
    const prompt = (req.messages || []).map((m) => (m.role === 'user' ? m.content : `${m.role}: ${m.content}`)).join('\n');

    if (mode === 'rumi2') {
      const turnId = `cr_${Date.now().toString(36)}`;
      return await new Promise((resolve, reject) => {
        let settled = false;
        let streamed = '';
        const handles = [];
        const cleanup = () => handles.forEach((h) => { try { h?.remove?.(); } catch (_) {} });
        const done = (err, val) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          cleanup();
          if (err) reject(err);
          else resolve(val);
        };
        const timer = setTimeout(() => done(null, { text: streamed, ttftMs: 0, tokens: estimateTokens(streamed), tokensPerSec: 0 }), 45000);
        const setup = this.plugin.addListener
          ? Promise.all([
              this.plugin.addListener('rumi2AiToken', (ev) => {
                if (ev?.turnId === turnId && ev?.token) { streamed += ev.token; onToken?.(ev.token); }
              }),
              this.plugin.addListener('rumi2AiDone', (ev) => {
                if (ev?.turnId === turnId) done(null, { text: ev.text || streamed, ttftMs: ev.metrics?.ttftMs || 0, tokens: estimateTokens(ev.text || streamed), tokensPerSec: ev.metrics?.decodeTokPerSec || 0 });
              }),
              this.plugin.addListener('rumi2AiError', (ev) => {
                if (ev?.turnId === turnId) done(new Error(ev.message || ev.code || 'native_error'));
              })
            ]).then((list) => handles.push(...list)).catch(() => {})
          : Promise.resolve();
        setup.then(() => {
          this.plugin.generate({ turnId, prompt, systemInstruction: req.system || PERSONA_SYSTEM }).catch((e) => done(e));
        });
      });
    }

    if (mode === 'legacy') {
      const sub = await this.plugin.addListener?.('rumi2AiToken', (e) => onToken?.(e.text || ''));
      try {
        return await this.plugin.aiGenerate({ system: req.system, prompt, maxTokens: req.maxTokens || 160, temperature: req.temperature ?? 0.7, stateful: false });
      } finally { sub?.remove?.(); }
    }

    throw new Error('native_runtime_unavailable');
  }
}

/**
 * ModelRegistry — discovers available local (LiteRT-LM) and remote (Anthropic Claude) models,
 * manages registration, selection, initialization, and loading.
 */
export class ModelRegistry {
  constructor({ storage = null, rumi2Plugin = null, rumiAiPlugin = null, fetchImpl = null } = {}) {
    this.storage = storage;
    this.rumi2Plugin = rumi2Plugin;
    this.rumiAiPlugin = rumiAiPlugin;
    this.fetchImpl = fetchImpl;
    this.STORAGE_KEY = 'claude-rumi:model-config:v1';
    this.config = this._readConfig();
    this.anthropic = new AnthropicRuntime({
      modelId: this.config.selectedId?.startsWith('claude-') ? this.config.selectedId : ANTHROPIC_MODELS[0].id,
      apiKey: this.config.apiKey || '',
      fetchImpl
    });
    this.nativeRumi2 = rumi2Plugin ? new NativeRuntime(rumi2Plugin, { kind: 'rumi2' }) : null;
    this.nativeRumiAi = rumiAiPlugin ? new NativeRuntime(rumiAiPlugin, { kind: 'rumiai' }) : null;
    this.customModels = [];
    this.activeRuntime = new NullRuntime();
  }

  _readConfig() {
    try {
      const raw = this.storage?.getItem?.(this.STORAGE_KEY);
      return raw ? JSON.parse(raw) : { selectedId: ANTHROPIC_MODELS[0].id, apiKey: '' };
    } catch (_) {
      return { selectedId: ANTHROPIC_MODELS[0].id, apiKey: '' };
    }
  }

  _writeConfig() {
    try { this.storage?.setItem?.(this.STORAGE_KEY, JSON.stringify(this.config)); } catch (_) {}
  }

  registerModel(model) {
    if (!model?.id) return;
    this.customModels = this.customModels.filter((m) => m.id !== model.id);
    this.customModels.push(model);
  }

  setApiKey(key) {
    this.config.apiKey = String(key || '').trim();
    this._writeConfig();
    this.anthropic.setApiKey(this.config.apiKey);
    return { ok: true, hasApiKey: Boolean(this.config.apiKey) };
  }

  getSelectedId() {
    return this.config.selectedId || ANTHROPIC_MODELS[0].id;
  }

  async discover() {
    const discovered = [];
    const hasKey = Boolean(this.config.apiKey);

    for (const m of ANTHROPIC_MODELS) {
      discovered.push({
        ...m,
        available: true,
        installed: true,
        loaded: this.activeRuntime === this.anthropic && this.anthropic.modelId === m.id && this.anthropic.isReady(),
        requiresKey: true,
        hasKey,
        status: !hasKey ? 'needs-api-key' : (this.activeRuntime === this.anthropic && this.anthropic.modelId === m.id && this.anthropic.isReady() ? 'loaded' : 'ready')
      });
    }

    if (this.nativeRumi2) {
      const info = await this.nativeRumi2.refresh();
      const catalog = Array.isArray(info.catalog) && info.catalog.length ? info.catalog : MODEL_CATALOG;
      for (const p of catalog) {
        const isSelected = info.selectedProfile?.id === p.id;
        const installed = isSelected ? Boolean(info.installed) : false;
        const loaded = isSelected ? Boolean(info.loaded) : false;
        discovered.push({
          id: p.id,
          label: p.displayName || p.label || p.id,
          provider: 'litert-lm',
          kind: 'local',
          role: p.summary || p.role || 'on-device LiteRT-LM',
          sizeMB: p.sizeBytes ? Math.round(p.sizeBytes / (1024 * 1024)) : (p.sizeMB || 0),
          available: true,
          installed,
          loaded,
          requiresKey: false,
          status: loaded ? 'loaded' : installed ? 'installed' : 'not-downloaded'
        });
      }
    } else if (this.nativeRumiAi) {
      const info = await this.nativeRumiAi.refresh();
      discovered.push({
        id: 'rumiai-gemma4-e2b',
        label: info.label || 'Gemma 4 E2B (On-Device)',
        provider: 'litert-lm',
        kind: 'local',
        role: 'on-device LiteRT-LM',
        sizeMB: 2468,
        available: true,
        installed: Boolean(info.installed),
        loaded: Boolean(info.loaded),
        requiresKey: false,
        status: info.loaded ? 'loaded' : info.installed ? 'installed' : 'not-downloaded'
      });
    }

    for (const cm of this.customModels) discovered.push(cm);
    return discovered;
  }

  async select(modelId) {
    this.config.selectedId = modelId;
    this._writeConfig();
    if (modelId.startsWith('claude-')) {
      this.anthropic.setModel(modelId);
    } else if (this.nativeRumi2) {
      await this.nativeRumi2.selectProfile(modelId);
    }
    return { ok: true, selectedId: modelId };
  }

  async load(modelId = this.getSelectedId()) {
    await this.select(modelId);
    if (modelId.startsWith('claude-')) {
      const res = await this.anthropic.load();
      if (res.ok) this.activeRuntime = this.anthropic;
      return res;
    }
    if (this.nativeRumi2) {
      const res = await this.nativeRumi2.load(PERSONA_SYSTEM);
      if (res?.ok !== false) this.activeRuntime = this.nativeRumi2;
      return res;
    }
    if (this.nativeRumiAi) {
      const res = await this.nativeRumiAi.load(PERSONA_SYSTEM);
      if (res?.ok !== false) this.activeRuntime = this.nativeRumiAi;
      return res;
    }
    return { ok: false, reason: 'local_runtime_unavailable', error: 'On-device models require the Android app. Select a Claude API model and add your API key to chat in the browser.' };
  }

  async unload() {
    await this.activeRuntime?.unload?.();
    this.activeRuntime = new NullRuntime();
    return { ok: true };
  }

  getActiveRuntime() {
    return this.activeRuntime;
  }
}

export function buildPrompt({ memories = [], summaries = [], history = [], openTasks = [], goals = [], userText, now = new Date(), budgetTokens = 480, stateful = false }) {
  const dateLine = `Now: ${now.toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}.`;
  let used = estimateTokens(PERSONA_SYSTEM) * (stateful ? 0 : 1) + estimateTokens(userText) + estimateTokens(dateLine) + 12;
  const facts = [];
  for (const m of memories.slice(0, 5)) {
    const line = `- ${String(m.text).slice(0, 140)}`;
    const t = estimateTokens(line);
    if (used + t > budgetTokens) break;
    facts.push(line); used += t;
  }
  const taskLines = [];
  for (const task of (openTasks || []).slice(0, 4)) {
    const line = `- ${String(task.title || '').slice(0, 80)}${task.due ? ` (${task.due})` : ''}`;
    const t = estimateTokens(line);
    if (used + t > budgetTokens) break;
    taskLines.push(line); used += t;
  }
  const goalLines = [];
  for (const g of (goals || []).slice(0, 3)) {
    const line = `- ${String(g.title || '').slice(0, 70)} (${g.progress ?? 0}%)`;
    const t = estimateTokens(line);
    if (used + t > budgetTokens) break;
    goalLines.push(line); used += t;
  }
  const recap = [];
  for (const s of summaries.slice(0, 2)) {
    const line = `- ${String(s.text).slice(0, 160)}`;
    const t = estimateTokens(line);
    if (used + t > budgetTokens) break;
    recap.push(line); used += t;
  }
  const turns = [];
  if (!stateful) {
    for (let i = history.length - 1; i >= 0 && turns.length < 6; i--) {
      const h = history[i];
      const t = estimateTokens(h.text) + 4;
      if (used + t > budgetTokens) break;
      turns.unshift({ role: h.role === 'user' ? 'user' : 'assistant', content: String(h.text).slice(0, 400) }); used += t;
    }
  }
  const ctx = [
    dateLine,
    facts.length ? `What you know about the user:\n${facts.join('\n')}` : '',
    taskLines.length ? `Open tasks:\n${taskLines.join('\n')}` : '',
    goalLines.length ? `Active goals:\n${goalLines.join('\n')}` : '',
    recap.length ? `Earlier conversations:\n${recap.join('\n')}` : ''
  ].filter(Boolean).join('\n');
  const messages = [...turns, { role: 'user', content: `${ctx}\n\nUser: ${userText}` }];
  return { system: PERSONA_SYSTEM, messages, estTokens: used, usedMemoryIds: memories.slice(0, facts.length).map((m) => m.id) };
}

export function cleanModelText(t) {
  return String(t ?? '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/<\|?(?:end_of_turn|eot_id|im_end|endoftext)\|?>/gi, '').replace(/<start_of_turn>\s*\w*/gi, '')
    .replace(/^\s*(?:rumi|claude rumi|assistant|model)\s*:\s*/i, '').replace(/\s+/g, ' ').trim();
}

export async function ensureText(runtime, req, onToken) {
  const attempts = [];
  const minimal = { system: req.system, messages: [req.messages[req.messages.length - 1]], maxTokens: Math.min(req.maxTokens || 160, 100), temperature: 0.8 };
  for (const [i, r] of [req, minimal].entries()) {
    try {
      const res = await runtime.generate(r, i === 0 ? onToken : undefined);
      const text = cleanModelText(res?.text);
      attempts.push({ attempt: i, chars: text.length });
      if (text.length >= 2 && !/^\{?\s*"?(?:tool|name|function)"?\s*:/.test(text)) return { ok: true, text, attempts, metrics: res };
    } catch (e) { attempts.push({ attempt: i, error: String(e?.message || e) }); }
  }
  return { ok: false, text: '', attempts };
}

export function extractJson(text) {
  const s = String(text ?? '');
  const start = s.indexOf('{');
  if (start < 0) return null;
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true; else if (c === '{') depth++; else if (c === '}' && --depth === 0) { try { return JSON.parse(s.slice(start, i + 1)); } catch (_) { return null; } }
  }
  return null;
}
