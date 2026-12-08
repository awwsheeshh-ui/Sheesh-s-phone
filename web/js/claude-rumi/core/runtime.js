// Rumi 2.0 — model runtime interface, prompt budgeting, empty-turn guard.
//
// The brain only ever talks to a `ModelRuntime`:
//   { id, capabilities:{stateful,streaming}, info(), isReady(), load(), unload(),
//     generate({system,messages,maxTokens,temperature}, onToken) -> {text, ttftMs, tokens, tokensPerSec},
//     cancel() }
// Swapping Gemma 4 E2B for another model (or llama.cpp / AICore later) means writing one adapter.

export const PERSONA_SYSTEM =
  'You are Rumi, a warm, concise personal companion living on the user\'s phone. ' +
  'Reply in 1-3 short sentences, in plain text, like a close friend. Use the facts you are given about the user; never invent facts, tasks, times or memories. ' +
  'If you do not know something about the user, say so and ask. You cannot change tasks, alarms or memories in this reply; the app does that separately.';

export const estimateTokens = (s) => Math.ceil(String(s ?? '').length / 3.6);

/** Models Rumi 2.0 knows about. Only the pinned entry is device-verified; others are candidates. */
export const MODEL_CATALOG = [
  { id: 'gemma-4-e2b-it', label: 'Gemma 4 E2B (LiteRT-LM)', role: 'primary conversation', sizeMB: 2468, status: 'pinned-device-verified', verified: { device: 'OPPO CPH2757', prefillTps: 79.5, decodeTps: 7.7, ttftSec: 6.3, peakRssGiB: 1.67 } },
  { id: 'gemma-3-1b-it', label: 'Gemma 3 1B int4', role: 'fast-chat candidate', sizeMB: 557, status: 'candidate-unmeasured-on-device', note: 'chat only, not a tool router' },
  { id: 'qwen3-0.6b', label: 'Qwen3 0.6B', role: 'low-RAM candidate / JSON parser', sizeMB: 586, status: 'candidate-unmeasured-on-device' }
];

export class NullRuntime {
  constructor() { this.id = 'none'; this.capabilities = { stateful: false, streaming: false }; }
  info() { return { id: this.id, ready: false, label: 'No model (rules-only mode)' }; }
  isReady() { return false; }
  async load() { return { ok: false, reason: 'no_model' }; }
  async unload() { return { ok: true }; }
  async generate() { throw new Error('no_model'); }
  cancel() {}
}

/** Deterministic runtime for tests; `script` is an array of replies/functions or one function. */
export class ScriptedRuntime {
  constructor(script = [], { ready = true, stateful = false } = {}) { this.id = 'scripted'; this.script = script; this.ready = ready; this.calls = []; this.capabilities = { stateful, streaming: true }; this.i = 0; }
  info() { return { id: this.id, ready: this.ready, label: 'Scripted test runtime' }; }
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

/** Bridges to the on-device runtime through the Rumi2Native Capacitor plugin (see native.js). */
export class NativeRuntime {
  constructor(plugin) { this.plugin = plugin; this.id = 'litert-lm'; this.capabilities = { stateful: true, streaming: true }; this._ready = false; this._info = {}; this._off = null; }
  info() { return { id: this.id, ready: this._ready, ...this._info }; }
  isReady() { return this._ready; }
  async refresh() { try { this._info = await this.plugin.aiStatus(); this._ready = !!this._info.loaded; } catch (e) { this._info = { error: String(e?.message || e) }; this._ready = false; } return this.info(); }
  async load() { const r = await this.plugin.aiLoad(); await this.refresh(); return r; }
  async unload() { const r = await this.plugin.aiUnload(); this._ready = false; return r; }
  cancel() { this.plugin.aiCancel?.(); }
  async generate(req, onToken) {
    const sub = await this.plugin.addListener('rumi2AiToken', (e) => onToken?.(e.text || ''));
    try {
      const prompt = req.messages.map((m) => (m.role === 'user' ? m.content : `${m.role}: ${m.content}`)).join('\n');
      return await this.plugin.aiGenerate({ system: req.system, prompt, maxTokens: req.maxTokens || 120, temperature: req.temperature ?? 0.7, stateful: this.capabilities.stateful });
    } finally { sub?.remove?.(); }
  }
}

/**
 * Build a SMALL prompt. Prefill on the target SoC is ~80 tok/s, so every prompt token costs ~12 ms
 * of time-to-first-token: the dynamic part is capped (default 380 tokens ≈ 4.7 s worst case, typically far less).
 * With a stateful native session the persona/history already sit in the KV cache, so only the delta is sent.
 */
export function buildPrompt({ memories = [], summaries = [], history = [], userText, now = new Date(), budgetTokens = 380, stateful = false }) {
  const dateLine = `Now: ${now.toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}.`;
  let used = estimateTokens(PERSONA_SYSTEM) * (stateful ? 0 : 1) + estimateTokens(userText) + estimateTokens(dateLine) + 10;
  const facts = [];
  for (const m of memories.slice(0, 5)) {
    const line = `- ${String(m.text).slice(0, 140)}`;
    const t = estimateTokens(line);
    if (used + t > budgetTokens) break;
    facts.push(line); used += t;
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
  const ctx = [dateLine, facts.length ? `What you know about the user:\n${facts.join('\n')}` : '', recap.length ? `Earlier conversations:\n${recap.join('\n')}` : ''].filter(Boolean).join('\n');
  const messages = [...turns, { role: 'user', content: `${ctx}\n\nUser: ${userText}` }];
  return { system: PERSONA_SYSTEM, messages, estTokens: used, usedMemoryIds: memories.slice(0, facts.length).map((m) => m.id) };
}

export function cleanModelText(t) {
  return String(t ?? '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/<\|?(?:end_of_turn|eot_id|im_end|endoftext)\|?>/gi, '').replace(/<start_of_turn>\s*\w*/gi, '')
    .replace(/^\s*(?:rumi|assistant|model)\s*:\s*/i, '').replace(/\s+/g, ' ').trim();
}

/** A turn that produced no usable text is retried once with a minimal prompt, then reported as failed (never silently empty). */
export async function ensureText(runtime, req, onToken) {
  const attempts = [];
  const minimal = { system: req.system, messages: [req.messages[req.messages.length - 1]], maxTokens: Math.min(req.maxTokens || 120, 80), temperature: 0.9 };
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

/** Pull the first balanced JSON object out of model output (models wrap JSON in prose or code fences). */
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
