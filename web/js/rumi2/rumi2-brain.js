/* Rumi 2.0 Two-Tier Hybrid Brain Orchestrator
 *
 * Tier 1: Deterministic NLU + Verified Tool Execution + Personal Q&A (<15 ms, zero model load)
 * Tier 2: On-device LiteRT-LM inference with genuine progressive token streaming,
 *         cancellation support, and guaranteed non-empty conversational fallback.
 */
(function (root) {
  'use strict';

  function createBrain({ nlu, tools, memory, adapters, proactive }) {
    const context = {
      sessionId: `sess_${Date.now().toString(36)}`,
      lastTaskTitle: '',
      lastReminderId: '',
      lastReminderLabel: '',
      pendingClarification: null,
      turns: [],
      pendingImplicitMemory: null
    };
    let activeTurnId = null;

    function buildCompactSystemPrompt(userQuery) {
      const mems = memory.search(userQuery, { limit: 5, includePrivate: false, forPrompt: true });
      const memBlock = mems.length
        ? 'Known user context:\n' + mems.map(m => `- ${m.content}`).join('\n')
        : 'No saved user facts yet.';
      const openTasks = adapters.todos.available() ? adapters.todos.list().filter(t => !t.completed).slice(0, 4) : [];
      const taskBlock = openTasks.length
        ? 'Open tasks: ' + openTasks.map(t => t.title).join(', ')
        : 'Open tasks: none.';
      return [
        'You are Rumi 2.0, a warm, concise, practical local-first AI companion on Sheesh\'s Phone.',
        'Answer directly in 1-3 clear sentences. Never invent completed actions or fake data.',
        memBlock,
        taskBlock
      ].join('\n\n');
    }

    function buildContextualFallback(userText, reason = '') {
      const t = String(userText || '').trim();
      const q = t.toLowerCase();
      if (/^(hi|hello|hey|yo|sup|good morning|good evening|good afternoon)\b/i.test(q)) {
        const openCount = adapters.todos.available() ? adapters.todos.list().filter(x => !x.completed).length : 0;
        const name = memory.getSettings().userName;
        const greet = name ? `Hey ${name}!` : 'Hey!';
        return openCount > 0
          ? `${greet} You have ${openCount} open task(s) today. Want to review them, set an alarm, or start a study block?`
          : `${greet} I'm ready whenever you are — ask me to manage tasks, set alarms, save memories, or chat.`;
      }
      if (/\b(help|what can you do|commands)\b/i.test(q)) {
        return 'I can manage tasks ("add task ...", "show my tasks"), set real Android alarms ("set an alarm for 7 am"), track goals & habits, save memories ("remember that ..."), write journal entries, and generate your daily report.';
      }
      const personal = memory.search(t, { limit: 2, includePrivate: false });
      if (personal.length) {
        return `From what I remember (${personal[0].content}), I'm here to help with "${t}". Download or load an on-device model in Brain & Diagnostics for full open-ended chat, or give me a direct task/alarm/memory command!`;
      }
      const suffix = reason ? ` (Local LLM note: ${reason})` : '';
      return `I heard "${t}". My fast command brain handles tasks, alarms, reminders, goals, habits, journal, and memory offline right now — for open-ended chat, make sure a local model is downloaded in the Brain tab.${suffix}`;
    }

    async function callOnDeviceLlm(userText, { onStart, onToken } = {}) {
      const n = adapters.native?.();
      if (!n?.generate || !n?.getStatus) {
        return { usedLlm: false, text: buildContextualFallback(userText) };
      }
      const status = await n.getStatus().catch(() => null);
      if (!status?.installed) {
        return { usedLlm: false, text: buildContextualFallback(userText, 'no model installed yet') };
      }

      const sysPrompt = buildCompactSystemPrompt(userText);
      const recent = context.turns.slice(-4).map(t => `${t.role === 'user' ? 'User' : 'Rumi'}: ${t.text}`).join('\n');
      const fullPrompt = recent ? `${recent}\nUser: ${userText}` : userText;
      const turnId = `turn_${Date.now().toString(36)}`;
      activeTurnId = turnId;
      onStart?.(turnId);

      return await new Promise(resolve => {
        let settled = false;
        let streamed = '';
        const handles = [];
        const cleanup = () => {
          if (activeTurnId === turnId) activeTurnId = null;
          handles.forEach(h => { try { h?.remove?.(); } catch (_) {} });
        };
        const finish = (text, usedLlm, metrics = null, cancelled = false) => {
          if (settled) return;
          settled = true;
          cleanup();
          const finalText = String(text || '').trim() || buildContextualFallback(userText, cancelled ? 'cancelled' : 'empty model output');
          resolve({ usedLlm, text: finalText, metrics, cancelled });
        };

        const timer = setTimeout(() => finish(streamed, Boolean(streamed)), 45_000);

        const listenerSetup = n.addListener
          ? Promise.all([
              n.addListener('rumi2AiToken', ev => {
                if (ev?.turnId === turnId && ev?.token) {
                  streamed += ev.token;
                  onToken?.(ev.token, streamed);
                }
              }),
              n.addListener('rumi2AiDone', ev => {
                if (ev?.turnId === turnId) {
                  clearTimeout(timer);
                  finish(ev.text || streamed, true, ev.metrics || null, false);
                }
              }),
              n.addListener('rumi2AiError', ev => {
                if (ev?.turnId === turnId) {
                  clearTimeout(timer);
                  finish(streamed || buildContextualFallback(userText, ev.message || ev.code), false, null, false);
                }
              }),
              n.addListener('rumi2AiCancelled', ev => {
                if (ev?.turnId === turnId) {
                  clearTimeout(timer);
                  const partial = ev.partialText || streamed;
                  finish(partial ? `${partial} (stopped)` : 'Generation cancelled.', false, null, true);
                }
              })
            ]).then(list => handles.push(...list)).catch(() => {})
          : Promise.resolve();

        listenerSetup.then(() => {
          n.generate({ turnId, prompt: fullPrompt, systemInstruction: sysPrompt })
            .then(res => {
              if (res && res.started === false) {
                clearTimeout(timer);
                finish(buildContextualFallback(userText, res.error || 'not started'), false);
              }
            })
            .catch(err => {
              clearTimeout(timer);
              finish(buildContextualFallback(userText, err?.message || 'bridge error'), false);
            });
        });
      });
    }

    async function cancelGeneration() {
      const n = adapters.native?.();
      if (!activeTurnId || !n?.cancelGeneration) return { cancelled: false };
      return await n.cancelGeneration().catch(() => ({ cancelled: false }));
    }

    async function processMessage(rawText, callbacks = {}) {
      const text = String(rawText || '').trim();
      if (!text) return { reply: 'Say or type something and I\'m on it!', intent: 'empty' };

      const userMsg = { id: `m_${Date.now()}`, sessionId: context.sessionId, role: 'user', text, createdAt: Date.now() };
      context.turns.push(userMsg);
      adapters.native?.()?.dbSaveMessage?.({ message: userMsg }).catch?.(() => {});

      const implicit = memory.detectImplicitCandidate(text);
      if (implicit?.pendingApproval) {
        context.pendingImplicitMemory = implicit.candidate;
      }

      const parsed = nlu.classify(text, context, new Date());
      let result;

      if (parsed.intent === 'clarify') {
        context.pendingClarification = parsed.slots.pendingClarification || null;
        result = { reply: parsed.slots.question, intent: 'clarify', verified: true };
      } else if (parsed.intent !== 'chat.general') {
        context.pendingClarification = null;
        const exec = await tools.execute(parsed.intent, parsed.slots);
        if (exec.lastTaskTitle) context.lastTaskTitle = exec.lastTaskTitle;
        if (exec.lastReminderId) context.lastReminderId = exec.lastReminderId;
        if (exec.lastReminderLabel) context.lastReminderLabel = exec.lastReminderLabel;
        result = {
          reply: exec.reply,
          intent: parsed.intent,
          verified: Boolean(exec.verified),
          undoToken: exec.undoToken || null,
          needsConfirmation: Boolean(exec.needsConfirmation),
          confirmId: exec.confirmId || null,
          data: exec.data || null,
          tier: 'tier1_deterministic'
        };
      } else {
        context.pendingClarification = null;
        const llm = await callOnDeviceLlm(parsed.slots.text || text, callbacks);
        result = {
          reply: llm.text,
          intent: 'chat.general',
          verified: true,
          usedLlm: llm.usedLlm,
          cancelled: Boolean(llm.cancelled),
          metrics: llm.metrics || null,
          tier: llm.usedLlm ? 'tier2_llm' : 'tier1_contextual_fallback'
        };
      }

      if (implicit?.pendingApproval) {
        result.implicitMemoryProposal = implicit.candidate;
      }

      const botMsg = {
        id: `m_${Date.now()}_r`,
        sessionId: context.sessionId,
        role: 'assistant',
        text: result.reply,
        intent: result.intent,
        verified: result.verified !== false,
        createdAt: Date.now()
      };
      context.turns.push(botMsg);
      adapters.native?.()?.dbSaveMessage?.({ message: botMsg }).catch?.(() => {});

      memory.saveSessionSummary({
        id: context.sessionId,
        title: context.turns[0]?.text?.slice(0, 42) || 'Rumi 2.0 Chat',
        summary: memory.summarizeMessages(context.turns),
        messageCount: context.turns.length
      });

      callbacks.onDone?.(result);
      return result;
    }

    return {
      processMessage,
      cancelGeneration,
      confirmAction: id => tools.confirm(id),
      cancelAction: id => tools.cancelConfirmation(id),
      undoLast: () => tools.undoLast(),
      getContext: () => ({ ...context, turns: context.turns.slice() })
    };
  }

  const api = { createBrain };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Rumi2Brain = api;
})(typeof window !== 'undefined' ? window : globalThis);
