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
  function composeTurn({ userText, memories = [], profile = {}, now = new Date(), sessionSummary = '', contextSummary = '' }) {
    const lines = ['[Context for this reply. Private to this phone.]'];
    lines.push('Now: ' + now.toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }));
    if (profile.userName && profile.useUserName !== false) lines.push('The user likes to be called: ' + String(profile.userName).slice(0, 32));
    const traits = (profile.personalities || []).map(t => TRAIT_WORDS[t]).filter(Boolean);
    if (traits.length) lines.push(`Style: ${traits.join(', ')}; intensity ${INTENSITY[profile.intensity] || 'balanced'}.`);
    // Fixed context goes in BEFORE the notes are budgeted, or the note loop
    // spends money the rules line has not declared (device-run lesson: the
    // composed turn silently overshot MAX_CONTEXT_CHARS).
    // A 2B model over-reaches for tools and then writes nothing, and it ignores
    // notes it was just handed. On-device runs showed it asking list_reminders
    // for task questions and saying it "has no access" to a memory that was in
    // this very block. These rules are prompt logic only - model, runtime and
    // artifact stay exactly as pinned.
    lines.push('Time rule: the local time above is the only clock you have. Never say good morning in the evening (or good evening in the morning) — match the hour you were given, and if you are unsure, greet without naming the time of day.');
    lines.push('Answering rules: if a saved note answers the question, answer from it plainly. ' +
      'Tasks/to-dos are NOT reminders: for tasks, todos or "pending" things use list_open_tasks or get_today_overview; ' +
      'list_reminders is only for time-based alerts. Call a tool only when you need live data; otherwise answer directly in one or two sentences.');
    const provided = [];
    if (memories.length) {
      lines.push('Saved notes the user asked you to keep (may or may not be relevant; do not invent more):');
      let used = lines.join('\n').length;
      for (const m of memories) { const line = '- ' + m.text; if (used + line.length > MAX_CONTEXT_CHARS) break; lines.push(line); used += line.length + 1; provided.push({ id: m.id, text: m.text }); }
      // Compaction must be visible: silently dropping notes and then answering
      // as if all of them were in view is how a model "knows" things it was
      // never told in this turn.
      const omitted = memories.length - provided.length;
      if (omitted > 0) lines.push(`(${omitted} older note${omitted === 1 ? '' : 's'} omitted to stay within the context budget; ask again for details.)`);
    }
    if (contextSummary) lines.push('Current app context: ' + String(contextSummary).slice(0, 240));
    if (sessionSummary) lines.push('Earlier in this conversation, in brief: ' + String(sessionSummary).slice(0, 400));
    lines.push('[End of context]');
    return { text: lines.join('\n') + '\n' + String(userText).trim(), provided, label: 'Provided to Rumi for this reply' };
  }

  /** Honest, never-green-by-default model health. */
  function modelHealth(status, report) {
    if (!status || status.ok === false || status.code === 'plugin_absent') return { code: 'unavailable', usable: false, label: 'On-device AI unavailable', detail: 'This build has no local AI module. Memory, tasks and reminders still work.' };
    const state = String(status.state || 'idle');
    // status.gate is controller memory: after an app restart it reads not_run
    // even on a device whose persisted report says PASSED, and the chat then
    // told an operator with two passing runs that the test had not been run.
    // The persisted report is the durable evidence; a restored one is not.
    const verified = status.gate === 'passed' || status.gate?.state === 'passed'
      || !!(report && report.passed && !report.restoredFromBackup);
    // Name the run, so a pass from an older build or a failed run can never read
    // as "this build, right now, verified": the date is the honest qualifier.
    const when = report && String(report.finishedAt || report.startedAt || '') ? ' on ' + String(report.finishedAt || report.startedAt).slice(0, 10) : '';
    const note = verified ? `Device acceptance test passed${when}.`
      : report && report.passed === false ? `Device acceptance test did not pass on this device${when}; treat replies as unverified.`
      : 'Not verified on this device (acceptance test not run).';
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

  /** Compact, unparaphrased view of tool results for turns the model left empty. */
  function digestToolResults(list) {
    if (!Array.isArray(list) || !list.length) return '';
    const out = [];
    for (const r of list) {
      let j = null; try { j = JSON.parse(r.json); } catch (_) {}
      if (!j || j.error) { out.push(`• ${r.name}: ${j?.error || 'no data'}`); continue; }
      const arr = [].concat(j.openTasks || j.tasks || j.reminders || j.goals || j.memories || j.habits || []);
      const titles = arr.slice(0, 5).map(x => String(x.title || x.text || x.name || '').slice(0, 60)).filter(Boolean);
      const count = Number.isFinite(j.count) ? j.count : arr.length;
      out.push(`• ${r.name}: ${count} item${count === 1 ? '' : 's'}${titles.length ? ' — ' + titles.join('; ') : ''}`);
    }
    return 'The model pulled this data but wrote no reply, so here it is, unparaphrased:\n' + out.join('\n');
  }

  function createChat({ memory, actions, intents, ai = null, providers = null, persistence = null, getProfile = () => ({}), now = () => Date.now(), uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7), onChange = () => {} } = {}) {
    let messages = [], meta = { migratedDaily: false, summary: '', providedEver: [] }, loaded = false, busy = null, chain = Promise.resolve();
    // Session summary and the set of memories ever handed to the model live in
    // the persisted chatmeta: the summary restores conversational context after
    // a process restart without replaying the whole thread into a 32k window,
    // and providedEver is what lets forgetting a memory prove it is gone from
    // the active context (by resetting the conversation) rather than merely
    // gone from storage.
    const serial = fn => { const r = chain.then(fn, fn); chain = r.catch(() => {}); return r; };

    async function load() {
      if (loaded) return; loaded = true;
      try {
        const saved = persistence ? await persistence.load('chat') : null;
        if (Array.isArray(saved)) messages = saved.filter(m => m && typeof m.id === 'string' && typeof m.text === 'string').slice(-MAX_MESSAGES);
        const m = persistence ? await persistence.load('chatmeta') : null;
        if (m && typeof m === 'object') meta = { ...meta, ...m };
        summary = String(meta.summary || '');
        providedEver = Array.isArray(meta.providedEver) ? meta.providedEver.slice(-200) : [];
      } catch (_) {}
    }
    const save = async () => { try { await persistence?.save('chat', messages.slice(-MAX_MESSAGES)); } catch (_) {} };
    // meta is the persisted shape; summary/providedEver are the live closures.
    // Syncing here (not at each call site) is what keeps a restart restoring
    // the same state the session just had.
    const saveMeta = async () => { meta.summary = summary; meta.providedEver = providedEver.slice(-200); try { await persistence?.save('chatmeta', meta); } catch (_) {} };
    let summary = '';
    let providedEver = [];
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

    /** Idempotent import of the retired Gemini Rumi chat history. */
    function importLegacy(messagesToImport) {
      return serial(async () => {
        await load(); const have = new Set(messages.map(m => m.id)); let added = 0;
        for (const old of Array.isArray(messagesToImport) ? messagesToImport : []) {
          const text = String(old?.text || '').trim(); if (!text) continue;
          const id = 'gemini:' + String(old.id || old.createdAt || added).slice(0, 96);
          if (have.has(id)) continue;
          messages.push({ id, role: old.role === 'user' ? 'user' : 'rumi', text: text.slice(0, 4000), at: Number(old.createdAt) || now(), meta: { type: 'migrated_gemini' } });
          have.add(id); added++;
        }
        messages.sort((a, b) => a.at - b.at); messages = messages.slice(-MAX_MESSAGES); await save();
        return { ok: true, added };
      });
    }

    async function aiStatus() { try { return ai?.getStatus ? await ai.getStatus() : null; } catch (_) { return null; } }

    /** The report this device produced, or null. Persisted, so it survives restarts. */
    async function aiReport() {
      try {
        const r = ai?.getAcceptanceReport ? await ai.getAcceptanceReport() : null;
        return r && r.ok !== false && r.phases ? r : null;
      } catch (_) { return null; }
    }

    /** Plain conversation with the model. Streams into one Rumi message. */
    async function converse(userText, rumiMsg) {
      const selected = providers?.selected?.();
      if (selected && selected.provider !== 'local') {
        const recalled = memory ? memory.retrieve(userText) : { items: [], label: '' };
        const contextApp = String(window.ShytphonePreviousApp || window.ShytphoneActiveApp || 'home');
        const contextLabels = { todo: 'To-do', goals: 'Goals', sheeshLyfPro: 'Habits', journal: 'Journal', rumiHome: 'Orbies', home: 'Home' };
        const turn = composeTurn({ userText, memories: recalled.items, profile: getProfile() || {}, now: new Date(now()), sessionSummary: summary, contextSummary: `Recently active app: ${contextLabels[contextApp] || contextApp}.` });
        const previous = messages.filter(m => m.id !== rumiMsg.id).slice(0, -1).slice(-40).map(m => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.text }));
        rumiMsg.text = ''; rumiMsg.meta = { type: 'ai', streaming: true, source: 'cloud', provider: selected.provider, model: selected.model, provided: turn.provided, providedLabel: turn.provided.length ? turn.label : '' };
        try {
          const response = await providers.request({ provider: selected.provider, model: selected.model, messages: [{ role: 'system', content: turn.text.slice(0, Math.max(0, turn.text.length - userText.length)).trim() }, ...previous, { role: 'user', content: userText }], onToken: (_token, full) => { rumiMsg.text = full; try { onChange(rumiMsg); } catch (_) {} } });
          rumiMsg.text = response.text; rumiMsg.meta.streaming = false; rumiMsg.meta.source = 'cloud';
          await updateSummary(userText, rumiMsg.text);
        } catch (error) {
          rumiMsg.meta.streaming = false;
          if (error?.name === 'AbortError') { rumiMsg.meta.cancelled = true; rumiMsg.text = rumiMsg.text || 'Generation stopped.'; }
          else { rumiMsg.meta.type = 'ai_error'; rumiMsg.meta.error = 'provider'; rumiMsg.text = `${error?.message || 'The selected provider failed.'} Your conversation is still saved. Retry or choose another model in the chat selector.`; }
        }
        return;
      }
      let status = await aiStatus();
      let health = modelHealth(status, await aiReport());
      // An engine that is merely idle or released is not a dead end. The model
      // file is verified on disk, initialization is under a second warm, and
      // refusing the conversation here is what made the chat look dead on a
      // device that had passed the gate twice. Load it and carry on; if the
      // load fails, the honest card below still explains everything.
      if (!health.usable && (health.code === 'idle' || health.code === 'closed') && ai?.initialize) {
        const have = Number(status?.modelBytesOnDisk || 0);
        const need = Number(status?.expectedBytes || 0);
        if (status && need > 0 && have >= need) {
          rumiMsg.text = 'Loading the on-device model…';
          rumiMsg.meta = { type: 'ai', streaming: true, model: { code: 'initializing' } };
          try { onChange(rumiMsg); } catch (_) {}
          const r = await Promise.resolve(ai.initialize({})).catch(() => ({ ok: false, code: 'init_failed' }));
          if (!r || r.ok !== false) {
            status = await aiStatus();
            health = modelHealth(status, await aiReport());
          }
        }
      }
      if (!health.usable) {
        rumiMsg.text = `${health.label}. I can’t hold an open-ended conversation right now, but I can still remember things, manage tasks, reminders, goals and habits, and write journal notes. ${health.detail}`;
        rumiMsg.meta = { type: 'model_unavailable', model: { code: health.code } };
        return;
      }
      let contextSummary = '';
      try {
        const active = String(window.ShytphonePreviousApp || '');
        const labels = { todo: 'To-do', goals: 'Goals', sheeshLyfPro: 'Habits', journal: 'Journal', rumiHome: 'Orbies' };
        if (labels[active]) contextSummary = `Recently active app: ${labels[active]}.`;
      } catch (_) {}
      try {
        const eco = typeof window !== 'undefined' ? window.RumiEcosystem : null;
        if (eco?.apps?.todos?.available?.()) {
          const open = eco.apps.todos.list().filter(t => !t.completed);
          if (open.length) contextSummary = `${open.length} open task(s): ${open.slice(0, 3).map(t => t.title).join(', ')}`;
        }
      } catch (_) {}
      const recalled = memory ? memory.retrieve(userText) : { items: [], label: '' };
      const turn = composeTurn({ userText, memories: recalled.items, profile: getProfile() || {}, now: new Date(now()), sessionSummary: summary, contextSummary });
      rumiMsg.text = ''; rumiMsg.meta = { type: 'ai', streaming: true, model: { code: health.code, verified: !!health.verified }, provided: turn.provided, providedLabel: turn.provided.length ? turn.label : '' };
      // converse body scope: the executor below pushes into it, and the
      // empty-turn digest after the executor settles reads it.
      const toolResultsAll = [];
      await new Promise(resolve => {
        let settled = false, unsub = () => {};
        const finish = (patch = {}) => { if (settled) return; settled = true; clearTimeout(timer); try { unsub(); } catch (_) {} rumiMsg.meta.streaming = false; Object.assign(rumiMsg.meta, patch); resolve(); };
        const timer = setTimeout(() => finish({ type: 'ai_error', error: 'timeout' }), MODEL_WAIT_MS);
        // The model ends a turn to ask for a tool and waits. Nothing answered it
        // here, so the turn closed on the request and the chat looked like it
        // had ignored the message. Execute the allow-listed calls and return the
        // results, exactly as the acceptance gate does, then let the model's
        // real answer stream in. The first aiDone belongs to the requesting
        // turn and must not close the message.
        let awaitingToolAnswer = false;
        let toolTurns = 0;
        let graceUsed = false;
        const answerToolCalls = async data => {
          if (toolTurns >= 3) return;
          const calls = Array.isArray(data.calls) ? data.calls : [];
          // Show what the model reached for: a turn that goes quiet while a tool
          // runs looked identical to a turn that was ignored.
          rumiMsg.meta = Object.assign({}, rumiMsg.meta, { tools: calls.map(c => c.name) });
          try { onChange(rumiMsg); } catch (_) {}
          const allowed = Array.isArray(data.allowed) ? data.allowed : calls.map(() => false);
          const usable = calls.filter((_, i) => allowed[i]);
          if (!usable.length) return;
          toolTurns += 1;
          awaitingToolAnswer = true;
          const results = [];
          for (const c of usable) {
            const res = await Promise.resolve(ai.executeTool({ name: c.name, arguments: JSON.stringify(c.arguments || {}) })).catch(() => null);
            results.push({ name: c.name, json: res?.toolOk ? String(res.json || '{}') : JSON.stringify({ error: res?.error || 'tool failed' }) });
          }
          toolResultsAll.push(...results);
          await Promise.resolve(ai.sendToolResults({ callId: 'chat', results })).catch(() => {});
        };
        unsub = ai.on((name, data) => {
          // A finished turn must never act again. Without this, a listener that
          // outlived its turn (see the bridge's async addListener race) kept
          // executing tool calls for every later request, and the runtime's
          // duplicate refusal then surfaced as an error on an unrelated turn.
          if (settled) return;
          if (name === 'aiToken') { rumiMsg.text += String(data.text || ''); try { onChange(rumiMsg); } catch (_) {} }
          else if (name === 'aiToolCall') { answerToolCalls(data); }
          else if (name === 'aiDone') {
            if (awaitingToolAnswer) { awaitingToolAnswer = false; return; }
            // Tokens have arrived after aiDone on device, producing
            // "…(no reply)" in front of a perfectly good answer. Give the stream
            // one short grace window before declaring the turn empty.
            if (!rumiMsg.text.trim() && !graceUsed) {
              graceUsed = true;
              setTimeout(() => { if (!settled) finish(); }, 1200);
              return;
            }
            finish();
          }
          else if (name === 'aiCancelled') finish({ cancelled: true });
          else if (name === 'aiError') {
            // A refused duplicate tool-result send is the runtime guard doing
            // its job, not this turn failing. Finishing here put a scary error
            // bubble on top of a perfectly good answer, and the native state
            // move to failed made the NEXT send claim "Model failed to start"
            // on a device whose engine was running fine.
            if (String(data.code || '') === 'no_pending_tool_turn') return;
            finish({ type: 'ai_error', error: String(data.code || 'error'), detail: String(data.message || '').slice(0, 200) });
          }
        });
        Promise.resolve(ai.send(turn.text, { maxOutputTokens: 400 })).then(r => { if (r && r.ok === false) finish({ type: 'ai_error', error: String(r.code || 'send_failed') }); }).catch(() => finish({ type: 'ai_error', error: 'send_failed' }));
      });
      if (rumiMsg.meta.type === 'ai_error') rumiMsg.text = (rumiMsg.text ? rumiMsg.text + '\n\n' : '') + `⚠️ The model reported an error (${rumiMsg.meta.error}). Nothing was changed. You can try again, or use commands like “add task …”.`;
      else if (!rumiMsg.text.trim()) {
        // On device the model kept ending tool turns with zero prose: the user
        // saw "asked for: list_reminders" and nothing else. The data it pulled
        // is right here - show it unparaphrased instead of an apology, and say
        // plainly that it is raw tool output, not Rumi's words.
        const d = digestToolResults(toolResultsAll);
        rumiMsg.text = d
          ? d + '\n\n(Rumi wrote no reply of her own this turn; the lines above are the raw tool data. Tap ⟳ in the header if replies keep coming back empty: it reloads the model with a clean conversation context.)'
          : '…(no reply) The model ended this turn without text. ' +
            'If replies look stuck or repeated, tap ⟳ in the header: it reloads the model with a clean conversation context.';
      }
      if (rumiMsg.meta.provided?.length && memory) {
        await memory.markProvided(rumiMsg.meta.provided.map(p => p.id));
        const fresh = rumiMsg.meta.provided.map(p => p.id).filter(id => !providedEver.includes(id));
        if (fresh.length) { providedEver = providedEver.concat(fresh).slice(-200); meta.providedEver = providedEver; await saveMeta(); }
      }
      if (rumiMsg.meta.type === 'ai' && rumiMsg.text.trim()) await updateSummary(userText, rumiMsg.text);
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
    async function cancelGeneration() { try { providers?.cancel?.(); } catch (_) {} try { await ai?.cancel?.(); } catch (_) {} }
    async function clearHistory() { return serial(async () => {
      await load(); messages = []; summary = ''; providedEver = [];
      await save(); await saveMeta();
      // Clearing the visible history while the native Conversation keeps its
      // KV cache left the model "remembering" a conversation the user had just
      // deleted. Reset the conversation handle, keep the engine: reloading a
      // 2.6 GB model to forget a chat thread is not proportionate.
      try { await ai?.resetConversation?.(); } catch (_) {}
      return { ok: true, conversationReset: true };
    }); }

    /** True when this memory was ever handed to the model in a prompt. */
    function wasProvided(id) { return providedEver.includes(id); }
    function forgetProvided(id) {
      const had = providedEver.includes(id);
      providedEver = providedEver.filter(x => x !== id);
      return saveMeta().then(() => had);
    }

    function updateSummary(userText, replyText) {
      const gist = String(replyText || '').split(/(?<=[.!?])\s+/)[0] || '';
      summary = (`${String(userText).slice(0, 80)} → ${gist.slice(0, 140)}`).slice(0, 220);
      return saveMeta();
    }

    return { load, send, confirm, cancel, undo, cancelGeneration, clearHistory, migrateDaily, importLegacy, history: () => messages.map(m => ({ ...m })), isBusy: () => !!busy, status: aiStatus, modelHealth, wasProvided, forgetProvided, updateSummary, summary: () => summary };
  }

  const api = { composeTurn, modelHealth, createChat, MAX_CONTEXT_CHARS };
  if (typeof window !== 'undefined') window.RumiChat = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
