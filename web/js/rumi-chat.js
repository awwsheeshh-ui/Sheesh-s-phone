/* Rumi chat controller — persistent history, deterministic-first routing, honest model status.
 *
 * Order of handling for every user message:
 *   1. (optional, off by default) implicit memory candidates → review inbox, never auto-saved
 *      unless the user set that category to "auto"; sensitive text is never extracted.
 *   2. Deterministic intents (rumi-intents.js → rumi-actions.js). No model required.
 *   3. Otherwise plain conversation with the on-device model — only if it is actually loaded.
 *      If it is not, Rumi says so plainly and non-AI features keep working.
 *
 * Identity: Rumi's name, voice and rules live in ONE place — the native module's
 * RumiPersona.SYSTEM_INSTRUCTION, installed when the engine initialises. This file composes only
 * per-turn CONTEXT (date, preferred name, chosen traits, retrieved memories). It deliberately
 * contains no second persona definition.
 */
(function () {
  'use strict';

  const MAX_MESSAGES = 300;
  const MAX_CONTEXT_CHARS = 1400; // keeps a turn comfortably inside the 4096-token window
  const MODEL_WAIT_MS = 5 * 60 * 1000;

  const TRAIT_WORDS = { playful: 'playful', sweet: 'sweet', chaotic: 'chaotic', sassy: 'a little sassy', shy: 'shy', sleepy: 'sleepy', curious: 'curious', dramatic: 'dramatic' };
  const INTENSITY = ['', 'very gentle', 'soft', 'balanced', 'expressive', 'very expressive'];

  /** Per-turn context only. Returns { text, provided:[{id,text}], label }. */
  function composeTurn({ userText, memories = [], profile = {}, now = new Date() }) {
    const lines = ['[Context for this reply. Private to this phone.]'];
    lines.push('Now: ' + now.toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }));
    if (profile.userName && profile.useUserName !== false) lines.push('The user likes to be called: ' + String(profile.userName).slice(0, 32));
    const traits = (profile.personalities || []).map(t => TRAIT_WORDS[t]).filter(Boolean);
    if (traits.length) lines.push(`Style: ${traits.join(', ')}; intensity ${INTENSITY[profile.intensity] || 'balanced'}.`);
    const provided = [];
    if (memories.length) {
      lines.push('Saved notes the user asked you to keep (may or may not be relevant; do not invent more):');
      let used = lines.join('\n').length;
      for (const m of memories) { const line = '- ' + m.text; if (used + line.length > MAX_CONTEXT_CHARS) break; lines.push(line); used += line.length + 1; provided.push({ id: m.id, text: m.text }); }
    }
    lines.push('[End of context]');
    return { text: lines.join('\n') + '\n' + String(userText).trim(), provided, label: 'Provided to Rumi for this reply' };
  }

  /** Honest, never-green-by-default model health. */
  function modelHealth(status) {
    if (!status || status.ok === false || status.code === 'plugin_absent') return { code: 'unavailable', usable: false, label: 'On-device AI unavailable', detail: 'This build has no local AI module. Memory, tasks and reminders still work.' };
    const state = String(status.state || 'idle');
    const verified = status.gate === 'passed' || status.gate?.state === 'passed';
    const note = verified ? 'Device acceptance test passed.' : 'Not verified on this device (acceptance test not run).';
    const map = {
      idle: { usable: false, label: 'Model not loaded', detail: 'Open Rumi Local AI to download or load the model. ' },
      downloading: { usable: false, label: 'Model downloading', detail: '' },
      verifying: { usable: false, label: 'Checking model file', detail: '' },
      initializing: { usable: false, label: 'Loading model…', detail: '' },
      ready: { usable: true, label: verified ? 'Model ready' : 'Model loaded (unverified)', detail: '' },
      generating: { usable: true, label: 'Rumi is replying…', detail: '' },
      closing: { usable: false, label: 'Releasing model', detail: '' },
      closed: { usable: false, label: 'Model released', detail: 'Load it again to chat with the model. ' },
      failed: { usable: false, label: 'Model failed to start', detail: (status.message || status.code || 'Unknown error') + '. Everything except open-ended chat still works. ' }
    };
    const m = map[state] || { usable: false, label: 'Model: ' + state, detail: '' };
    return { code: state, usable: m.usable, label: m.label, detail: (m.detail + note).trim(), verified };
  }

  function createChat({ memory, actions, intents, ai = null, persistence = null, getProfile = () => ({}), now = () => Date.now(), uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7), onChange = () => {} } = {}) {
    let messages = [], meta = { migratedDaily: false }, loaded = false, busy = null, chain = Promise.resolve();
    const serial = fn => { const r = chain.then(fn, fn); chain = r.catch(() => {}); return r; };

    async function load() {
      if (loaded) return; loaded = true;
      try {
        const saved = persistence ? await persistence.load('chat') : null;
        if (Array.isArray(saved)) messages = saved.filter(m => m && typeof m.id === 'string' && typeof m.text === 'string').slice(-MAX_MESSAGES);
        const m = persistence ? await persistence.load('chatmeta') : null;
        if (m && typeof m === 'object') meta = { ...meta, ...m };
      } catch (_) {}
    }
    const save = async () => { try { await persistence?.save('chat', messages.slice(-MAX_MESSAGES)); } catch (_) {} };
    function add(role, text, extra = {}) {
      const msg = { id: extra.id || uid(), role, text: String(text || ''), at: now(), ...(extra.meta ? { meta: extra.meta } : {}) };
      messages.push(msg); if (messages.length > MAX_MESSAGES) messages = messages.slice(-MAX_MESSAGES);
      try { onChange(msg); } catch (_) {}
      return msg;
    }

    /** One-time import of the Rumi Daily conversation. Idempotent by message id. */
    function migrateDaily(dailyMessages) {
      return serial(async () => {
        await load();
        if (meta.migratedDaily) return { ok: true, migrated: 0, already: true };
        let n = 0; const have = new Set(messages.map(m => m.id));
        for (const d of Array.isArray(dailyMessages) ? dailyMessages : []) {
          if (!d || typeof d.text !== 'string' || !d.text.trim()) continue;
          const id = 'daily:' + String(d.id || d.at || n);
          if (have.has(id)) continue;
          messages.push({ id, role: d.who === 'user' ? 'user' : 'rumi', text: d.text.slice(0, 4000), at: Number(d.at) || now(), meta: { type: 'migrated_daily' } }); n++;
        }
        messages.sort((a, b) => a.at - b.at); messages = messages.slice(-MAX_MESSAGES);
        meta.migratedDaily = true; meta.migratedAt = now();
        await save(); try { await persistence?.save('chatmeta', meta); } catch (_) {}
        return { ok: true, migrated: n };
      });
    }

    async function aiStatus() { try { return ai?.getStatus ? await ai.getStatus() : null; } catch (_) { return null; } }

    /** Plain conversation with the model. Streams into one Rumi message. */
    async function converse(userText, rumiMsg) {
      const status = await aiStatus(); const health = modelHealth(status);
      if (!health.usable) {
        rumiMsg.text = `${health.label}. I can’t hold an open-ended conversation right now, but I can still remember things, manage tasks, reminders, goals and habits, and write journal notes. ${health.detail}`;
        rumiMsg.meta = { type: 'model_unavailable', model: { code: health.code } };
        return;
      }
      const recalled = memory ? memory.retrieve(userText) : { items: [], label: '' };
      const turn = composeTurn({ userText, memories: recalled.items, profile: getProfile() || {}, now: new Date(now()) });
      rumiMsg.text = ''; rumiMsg.meta = { type: 'ai', streaming: true, model: { code: health.code, verified: !!health.verified }, provided: turn.provided, providedLabel: turn.provided.length ? turn.label : '' };
      await new Promise(resolve => {
        let settled = false, unsub = () => {};
        const finish = (patch = {}) => { if (settled) return; settled = true; clearTimeout(timer); try { unsub(); } catch (_) {} rumiMsg.meta.streaming = false; Object.assign(rumiMsg.meta, patch); resolve(); };
        const timer = setTimeout(() => finish({ type: 'ai_error', error: 'timeout' }), MODEL_WAIT_MS);
        unsub = ai.on((name, data) => {
          if (name === 'aiToken') { rumiMsg.text += String(data.text || ''); try { onChange(rumiMsg); } catch (_) {} }
          else if (name === 'aiDone') finish();
          else if (name === 'aiCancelled') finish({ cancelled: true });
          else if (name === 'aiError') finish({ type: 'ai_error', error: String(data.code || 'error'), detail: String(data.message || '').slice(0, 200) });
        });
        Promise.resolve(ai.send(turn.text, { maxOutputTokens: 400 })).then(r => { if (r && r.ok === false) finish({ type: 'ai_error', error: String(r.code || 'send_failed') }); }).catch(() => finish({ type: 'ai_error', error: 'send_failed' }));
      });
      if (rumiMsg.meta.type === 'ai_error') rumiMsg.text = (rumiMsg.text ? rumiMsg.text + '\n\n' : '') + `⚠️ The model reported an error (${rumiMsg.meta.error}). Nothing was changed. You can try again, or use commands like “add task …”.`;
      else if (!rumiMsg.text.trim()) rumiMsg.text = '…(no reply)';
      if (rumiMsg.meta.provided?.length && memory) await memory.markProvided(rumiMsg.meta.provided.map(p => p.id));
    }

    function send(text) {
      return serial(async () => {
        await load();
        const clean = String(text || '').trim().slice(0, 1000);
        if (!clean) return { ok: false, error: 'empty' };
        if (busy) return { ok: false, error: 'busy' };
        const userMsg = add('user', clean);
        let inboxed = 0;
        if (memory) for (const c of memory.extractCandidates(clean)) { const r = await memory.propose(c); if (r.status === 'inboxed') inboxed++; }
        const intent = intents.parse(clean, new Date(now()));
        let reply;
        if (intent.type !== 'none') {
          const r = await actions.handle(intent, { messageId: userMsg.id });
          const type = r.status === 'confirm' ? 'confirm' : r.status === 'info' ? 'info' : r.status === 'clarify' ? 'clarify' : r.status === 'error' ? 'error' : 'action';
          reply = add('rumi', r.message, { meta: { type, actionId: r.actionId, undoable: !!r.undoable, action: r.action || null, intent: intent.type } });
          if (r.status === 'done' && r.undoable) reply.meta.undoable = true;
        } else {
          reply = add('rumi', '…', { meta: { type: 'ai', streaming: true } });
          busy = reply.id;
          try { await converse(clean, reply); } finally { busy = null; }
        }
        if (inboxed) reply.meta = { ...(reply.meta || {}), inboxed };
        await save(); try { onChange(reply); } catch (_) {}
        return { ok: true, message: reply, userMessage: userMsg };
      });
    }

    async function confirm(actionId) { const r = await actions.confirm(actionId); const m = add('rumi', r.message, { meta: { type: r.status === 'done' ? 'action' : 'error', actionId: r.actionId, undoable: !!r.undoable } }); await save(); return { ...r, message: m }; }
    async function cancel(actionId) { const r = await actions.cancel(actionId); const m = add('rumi', r.message, { meta: { type: 'info' } }); await save(); return { ...r, message: m }; }
    async function undo(actionId) { const r = await actions.undo(actionId); const m = add('rumi', r.message, { meta: { type: r.status === 'done' ? 'action' : 'error' } }); await save(); return { ...r, message: m }; }
    async function cancelGeneration() { try { await ai?.cancel?.(); } catch (_) {} }
    async function clearHistory() { return serial(async () => { await load(); messages = []; await save(); return { ok: true }; }); }

    return { load, send, confirm, cancel, undo, cancelGeneration, clearHistory, migrateDaily, history: () => messages.map(m => ({ ...m })), isBusy: () => !!busy, status: aiStatus, modelHealth };
  }

  const api = { composeTurn, modelHealth, createChat, MAX_CONTEXT_CHARS };
  if (typeof window !== 'undefined') window.RumiChat = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
