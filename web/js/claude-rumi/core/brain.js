// Rumi 2.0 — the brain: dialogue manager that turns one user message into a verified outcome.
//
//   message ─► pending-state resolver (confirm / missing slot / which-one / learn consent)
//           └► NLU (rules, <5 ms) ─► control | tool | chat
//                 tool:  validate ─► confirm? ─► execute ─► VERIFY ─► reply (+Undo)
//                 chat:  deterministic answers (greeting, identity…) or the model with a small prompt
//                 low confidence: ask / LLM-assisted JSON parse (validated against the tool registry)
//   Every reply is real text: empty model turns are retried, then replaced by a specific, non-repeating fallback.

import { classify, cleanTitle, INTENTS } from './nlu.js';
import { parseWhen, formatWhen } from './time.js';
import { buildPrompt, ensureText, extractJson, estimateTokens } from './runtime.js';
import { expressionFor } from './companion.js';
import { Collection, makeId } from './storage.js';

const EXECUTE_MIN = 0.7;
const ASK_MIN = 0.5;
const REF_RE = /^(?:(?:the )?(?:first|second|third|last|1st|2nd|3rd)(?: one| task)?|(?:it|that|this)(?: one| task)?|\d)$/i;
const ACTIONABLE = /\b(remind|alarm|task|todo|schedule|add|set|create|delete|cancel|done|finish|goal|habit|journal|remember|forget|wake|mark|move|postpone)\b/i;

const pick = (list, seed) => list[Math.abs(seed) % list.length];

export class Brain {
  constructor({ domain, memory, executor, runtime, now = () => new Date(), adapter, getSettings, id = makeId, host = null }) {
    Object.assign(this, { domain, memory, executor, runtime, now, getSettings, host });
    this.messages = new Collection(adapter, 'messages', { now, id });
    this.sessionId = id('ses');
    this.newId = id;
    this.history = [];
    this.pending = null;
    this.focus = {};
    this.turn = 0;
    this.lastReplies = [];
    this.lastProposalTurn = -10;
    this.sessionLog = { tools: [], user: [] };
    this.turns = []; // diagnostics ring buffer
    this.lastInteractionAt = now().getTime();
  }

  setRuntime(rt) { this.runtime = rt; }

  async init() {
    const recent = (await this.messages.all()).sort((a, b) => a.at - b.at).slice(-12);
    this.history = recent.map((m) => ({ role: m.role, text: m.text, at: m.at }));
    return recent;
  }

  async handle(input, { onToken } = {}) {
    const t0 = Date.now();
    const text = String(input ?? '').trim();
    if (!text) return this.reply({ text: "I'm listening — try “what are my tasks?” or “remind me to stretch in 10 minutes”.", intent: 'chat.open', source: 'rules', expression: 'curious' });
    this.turn++;
    this.lastInteractionAt = this.now().getTime();
    await this.record('user', text);
    this.sessionLog.user.push(text.slice(0, 120));
    let out;
    try {
      out = await this.route(text, onToken);
    } catch (e) {
      out = { text: `I hit an internal error (${String(e?.message || e).slice(0, 80)}), and your data is untouched. Please try rephrasing.`, intent: 'error', source: 'fallback', expression: 'concerned', ok: false };
    }
    const learned = await this.maybeLearn(text, out);
    if (learned) out.text = out.source === 'fallback' && out.intent === 'chat.open' ? learned : `${out.text}\n\n${learned}`;
    out.timings = { totalMs: Date.now() - t0, ...(out.timings || {}) };
    this.turns.push({ at: this.now().getTime(), text: text.slice(0, 60), intent: out.intent, confidence: out.confidence, source: out.source, status: out.status, ms: out.timings.totalMs, llmMs: out.timings.llmMs || 0 });
    if (this.turns.length > 50) this.turns.shift();
    await this.record('rumi', out.text, { intent: out.intent });
    this.lastReplies.push(out.text); if (this.lastReplies.length > 4) this.lastReplies.shift();
    if (this.turn % 10 === 0) await this.endSession().catch(() => {});
    return this.reply(out);
  }

  reply(o) {
    return { text: o.text, intent: o.intent || 'chat.open', confidence: o.confidence ?? 1, source: o.source || 'rules', status: o.status || 'ok', expression: o.expression || 'idle', tool: o.tool || null, undoable: !!o.undoable, activityId: o.activityId || null, pending: this.pending ? { type: this.pending.type, question: this.pending.question, options: this.pending.options || null } : null, suggestions: o.suggestions || [], timings: o.timings || {}, usedMemories: o.usedMemories || [], data: o.data };
  }

  async record(role, text, extra = {}) {
    this.history.push({ role, text, at: this.now().getTime() });
    if (this.history.length > 40) this.history.shift();
    await this.messages.put({ role, text, at: this.now().getTime(), sessionId: this.sessionId, ...extra });
  }

  // =============================================================== routing
  async route(text, onToken) {
    // 1. pending conversational state first
    if (this.pending) {
      const r = await this.resolvePending(text);
      if (r) return r;
    }
    // 2. classify
    const c = classify(text, { now: this.now(), hasPending: !!this.pending, focus: this.focus });
    const { intent, slots } = c;
    if (intent === 'control.undo') return this.doUndo();
    if (intent === 'control.confirm') return { text: pick(["Sure — what would you like me to do?", "I'm ready. What's next?"], this.turn), intent, source: 'rules', confidence: c.confidence, expression: 'happy' };
    if (intent === 'control.cancel') return { text: pick(['Okay, no problem.', 'Alright, leaving it.'], this.turn), intent, source: 'rules', confidence: c.confidence };
    if (intent.startsWith('chat.')) {
      if (intent === 'chat.open' && ACTIONABLE.test(text) && this.runtime?.isReady() && (await this.getSettings()).llmParse !== false) {
        const parsed = await this.llmParse(text);
        if (parsed) return parsed;
      }
      return this.converse(intent, text, slots, onToken);
    }
    // 3. confidence gate
    if (c.confidence < ASK_MIN) return this.converse('chat.open', text, {}, onToken);
    const call = await this.buildCall(intent, slots, text);
    if (c.confidence < EXECUTE_MIN) {
      const q = this.describeIntent(intent, call.args);
      this.pending = { type: 'confirm', tool: call.name, args: call.args, question: q, tries: 0 };
      return { text: q, intent, confidence: c.confidence, source: 'rules', status: 'needs_confirmation', expression: 'curious' };
    }
    return this.execute(call.name, call.args, intent, c.confidence, 'rules');
  }

  async buildCall(intent, slots, text) {
    const args = { ...slots };
    for (const k of Object.keys(args)) if (args[k] == null || args[k] === '') delete args[k];
    // pronoun / ordinal references resolved against what was just discussed
    if (['done.mark', 'task.delete', 'task.update'].includes(intent)) {
      const q = String(args.query || '').trim();
      if (!q || REF_RE.test(q)) {
        const ref = this.resolveReference(q);
        if (ref) { args.taskId = ref; if (!q) delete args.query; else args.query = ref; }
      }
    }
    if (intent === 'task.update' && args.query && !args.taskId && !args.when && !args.newTitle) delete args.query;
    if (intent === 'task.create' && args.implicit) delete args.implicit;
    return { name: intent, args };
  }

  resolveReference(q) {
    const list = this.focus.list || [];
    const n = /first|^1$/i.test(q) ? 0 : /second|^2$/i.test(q) ? 1 : /third|^3$/i.test(q) ? 2 : /last/i.test(q) ? list.length - 1 : -1;
    if (n >= 0 && list[n]) return list[n];
    return this.focus.taskId || null;
  }

  describeIntent(intent, a) {
    const t = a.title ? `"${a.title}"` : 'that';
    const m = { 'task.create': `Did you want me to add ${t} to your tasks?`, 'reminder.create': `Should I set a reminder for ${t}${a.when ? ` ${formatWhen(a.when, this.now())}` : ''}?`, 'alarm.create': `Should I set an alarm${a.when ? ` for ${formatWhen(a.when, this.now())}` : ''}?`, 'done.mark': `Mark ${a.query ? `"${a.query}"` : 'that'} as done?`, 'goal.create': `Create the goal ${t}?`, 'habit.create': `Start tracking ${t} as a habit?` };
    return m[intent] || `Just to be sure — you want me to do "${intent.replace('.', ' ')}"?`;
  }

  async execute(name, args, intent, confidence, source) {
    const out = await this.executor.run(name, args, { source });
    return this.fromOutcome(out, intent, confidence, source);
  }

  fromOutcome(out, intent, confidence, source) {
    if (out.focus) this.focus = { ...this.focus, ...out.focus };
    if (out.status === 'needs_input') {
      this.pending = { type: 'slot', tool: out.tool, args: out.args, missing: out.missing, question: out.question, tries: 0 };
      return { text: out.question, intent, confidence, source, status: 'needs_input', tool: out.tool, expression: 'curious' };
    }
    if (out.status === 'needs_confirmation') {
      this.pending = { type: 'confirm', tool: out.tool, args: out.args, question: `${out.summary}${/\?\s*$|\)$/.test(out.summary) ? '' : ' '}`.trim(), tries: 0 };
      return { text: `${out.summary}\n(yes / no)`, intent, confidence, source, status: 'needs_confirmation', tool: out.tool, expression: 'concerned' };
    }
    if (out.status === 'ambiguous') {
      this.pending = { type: 'disambiguate', tool: out.tool, args: out.args, candidates: out.candidates, question: out.question, options: out.candidates.map((c) => c.label), tries: 0 };
      return { text: out.question, intent, confidence, source, status: 'ambiguous', tool: out.tool, expression: 'curious' };
    }
    this.pending = null;
    if (out.status === 'ok') this.sessionLog.tools.push(out.tool);
    const okk = out.status === 'ok';
    return { text: out.message, intent, confidence, source, status: out.status, tool: out.tool, undoable: out.undoable, activityId: out.activityId, expression: expressionFor({ intent, ok: okk, kind: out.data?.kind }), data: out.data, suggestions: okk && out.undoable ? ['Undo'] : [] };
  }

  async doUndo() {
    const r = await this.executor.undo();
    return { text: r.message, intent: 'control.undo', source: 'rules', status: r.ok ? 'ok' : 'error', expression: r.ok ? 'idle' : 'concerned' };
  }

  // =============================================================== pending-state resolution
  async resolvePending(text) {
    const p = this.pending;
    const c = classify(text, { now: this.now(), hasPending: true });
    const strongCommand = c.confidence >= 0.85 && !c.intent.startsWith('control.') && !c.intent.startsWith('chat.');

    if (c.intent === 'control.cancel' || (c.intent === 'control.undo' && p.type !== 'confirm')) {
      this.pending = null;
      return { text: pick(['Okay, cancelled — nothing was changed.', 'No problem, I dropped that.'], this.turn), intent: 'control.cancel', source: 'rules', expression: 'idle' };
    }

    if (p.type === 'confirm') {
      if (c.intent === 'control.confirm') {
        this.pending = null;
        const out = await this.executor.run(p.tool, p.args, { confirmed: true, source: 'rules' });
        return this.fromOutcome(out, p.tool, 1, 'rules');
      }
      if (strongCommand) { this.pending = null; return null; }
      if (p.tries++ >= 1) { this.pending = null; return null; }
      return { text: `${p.question.replace(/\s*\(yes \/ no\)\s*$/, '')} Please answer yes or no.`, intent: 'control.confirm', source: 'rules', status: 'needs_confirmation', expression: 'curious' };
    }

    if (p.type === 'learn') {
      if (c.intent === 'control.confirm' || /^(?:yes|yeah|sure|ok|okay|please|save it|remember it)\b/i.test(text)) {
        this.pending = null;
        const saved = [];
        for (const id of p.ids) { const r = await this.memory.approveCandidate(id); if (r.ok) saved.push(r.memory.text); }
        return { text: saved.length ? `Saved: ${saved.join('; ')}. You can edit or delete it anytime in the Memory tab.` : 'Hmm, that suggestion has expired.', intent: 'memory.remember', source: 'rules', expression: 'happy' };
      }
      if (c.intent === 'control.cancel') return null;
      for (const id of p.ids) await this.memory.rejectCandidate(id);
      this.pending = null;
      return null; // user moved on: treat as a normal message, and the suggestion is dropped
    }

    if (p.type === 'slot') {
      const slot = p.missing?.[0];
      let args = { ...p.args };
      if (slot === 'when') {
        const w = parseWhen(text, this.now());
        if (w.date && (w.hasTime || p.tool !== 'alarm.create')) { args.when = w.date.toISOString(); args.hasTime = w.hasTime; if (w.recurrence) args.recurrence = w.recurrence; }
        else if (strongCommand) { this.pending = null; return null; }
        else return this.reask(p, 'I need a time — for example “in 20 minutes”, “at 6 pm” or “tomorrow at 7:30”.');
      } else if (slot === 'percent') {
        const m = /(\d{1,3})/.exec(text);
        if (!m) { if (strongCommand) { this.pending = null; return null; } return this.reask(p, 'Just give me a number, like 40.'); }
        args.percent = Math.min(100, +m[1]);
      } else if (slot === 'query') {
        if (strongCommand) { this.pending = null; return null; }
        args.query = cleanTitle(text, { stripVerbs: false }) || text;
      } else {
        if (strongCommand) { this.pending = null; return null; }
        args[slot] = cleanTitle(text) || text;
      }
      this.pending = null;
      const out = await this.executor.run(p.tool, args, { source: 'rules' });
      return this.fromOutcome(out, p.tool, 1, 'rules');
    }

    if (p.type === 'disambiguate') {
      const t = text.toLowerCase();
      let idx = /\b(first|1st|one|1)\b/.test(t) ? 0 : /\b(second|2nd|two|2)\b/.test(t) ? 1 : /\b(third|3rd|three|3)\b/.test(t) ? 2 : /\b(last)\b/.test(t) ? p.candidates.length - 1 : -1;
      if (idx < 0) {
        const hit = p.candidates.findIndex((cand) => { const l = cand.label.toLowerCase(); return t.length > 2 && (l.includes(t) || t.split(/\s+/).filter((w) => w.length > 2).some((w) => l.includes(w))); });
        idx = hit;
      }
      if (idx < 0 || !p.candidates[idx]) { if (strongCommand) { this.pending = null; return null; } return this.reask(p, `Please pick one: ${p.candidates.map((c, i) => `${i + 1}) ${c.label}`).join('  ')}`); }
      const cand = p.candidates[idx];
      const args = { ...p.args };
      if (p.tool === 'done.mark') { if (cand.id.startsWith('habit:')) args.habitId = cand.id.slice(6); else args.taskId = cand.id; }
      else if (['task.update', 'task.delete'].includes(p.tool)) args.taskId = cand.id;
      else if (/^(reminder|alarm)\.cancel$/.test(p.tool)) { args.id = cand.id; delete args.all; }
      else if (p.tool === 'goal.progress') args.goalId = cand.id;
      else args.query = cand.label;
      this.pending = null;
      const out = await this.executor.run(p.tool, args, { source: 'rules' });
      return this.fromOutcome(out, p.tool, 1, 'rules');
    }
    this.pending = null;
    return null;
  }

  reask(p, text) {
    if (p.tries++ >= 1) { this.pending = null; return { text: "No worries — let's drop that. Tell me again whenever you're ready.", intent: 'control.cancel', source: 'rules' }; }
    return { text: `${p.question}\n${text}`, intent: p.tool, source: 'rules', status: p.type === 'slot' ? 'needs_input' : 'ambiguous', expression: 'curious' };
  }

  // =============================================================== LLM-assisted parse (validated)
  async llmParse(text) {
    const tools = this.executor.registry;
    const intents = INTENTS.filter((i) => tools.get(i)).join(', ');
    const nowIso = this.now().toISOString();
    const req = {
      system: 'You convert a request into JSON. Output ONLY one JSON object, no prose.',
      messages: [{ role: 'user', content: `Now: ${nowIso}\nIntents: ${intents}\nSlots: title, when (ISO time), query, text, percent.\nRequest: ${text}\nJSON: {"intent":"","slots":{}}` }],
      maxTokens: 70, temperature: 0.1
    };
    let res;
    try { res = await this.runtime.generate(req); } catch (_) { return null; }
    const j = extractJson(res?.text);
    if (!j || typeof j.intent !== 'string' || !tools.get(j.intent)) return null;
    const slots = typeof j.slots === 'object' && j.slots ? j.slots : {};
    const args = {};
    for (const [k, v] of Object.entries(slots)) if (['title', 'query', 'text', 'when', 'percent'].includes(k) && v != null && v !== '') args[k] = k === 'percent' ? +v : String(v);
    if (args.when && Number.isNaN(new Date(args.when).getTime())) delete args.when; else if (args.when) args.hasTime = true;
    const out = await this.executor.run(j.intent, args, { source: 'llm-parse' });
    const r = this.fromOutcome(out, j.intent, 0.6, 'llm-parse');
    r.timings = { llmMs: res?.ttftMs || 0 };
    return r;
  }

  // =============================================================== conversation
  async converse(intent, text, slots, onToken) {
    const settings = await this.getSettings();
    const name = (await this.memory.byKey('name'))?.value || '';
    const nm = name ? `, ${name}` : '';
    const seed = this.turn + text.length;
    const open = this.host?.hasDirectAccess?.() ? this.host.listTasks({ filter: 'open' }) : (await this.domain.listTasks({ filter: 'open', scope: 'today' }));
    if (intent === 'chat.greeting') {
      const h = this.now().getHours();
      const part = slots.part || (h < 5 ? 'night' : h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening');
      const agenda = open.length ? ` You have ${open.length} open task${open.length === 1 ? '' : 's'} today — want to see ${open.length === 1 ? 'it' : 'them'}?` : ' Your task list is clear — what shall we do?';
      return { text: `Good ${part}${nm}! 😊${agenda}`, intent, source: 'rules', expression: 'happy', suggestions: ['What are my tasks?', 'How was my day?'] };
    }
    if (intent === 'chat.thanks') return { text: pick(['Anytime! 💜', `Always happy to help${nm}.`, "You're welcome!"], seed), intent, source: 'rules', expression: 'happy' };
    if (intent === 'chat.identity') return { text: `I'm Claude Rumi — your personal companion that lives entirely on this phone. I remember you, manage your tasks, goals, habits and journal, set real alarms and reminders, and nudge you when it matters. Nothing leaves your device.`, intent, source: 'rules', expression: 'happy' };
    if (intent === 'chat.capabilities') return { text: 'I can:\n• tasks — “add buy milk”, “what are my tasks?”, “mark it done”\n• reminders & alarms — “remind me to call mom at 6pm”, “set an alarm for 6:30 am”\n• goals & habits — “set a goal to read 20 books”, “start a habit of meditation”\n• journal & reports — “journal: …”, “how was my day?”\n• memory — “remember that my exam is on 12 March”, “what do you know about me?”\n• study — “start studying physics for 45 minutes”\nSay “undo” to reverse my last action.', intent, source: 'rules', expression: 'happy', suggestions: ['What are my tasks?', 'What do you know about me?'] };
    if (intent === 'chat.feeling' && !this.runtime?.isReady()) {
      const f = slots.feeling || '';
      const low = /tired|stressed|sad|anxious|lonely|overwhelmed|exhausted|sleepy|unmotivated|lazy|burn|nervous|worried|down|sick|frustrated|angry|bored/.test(f);
      const extra = low ? (open.length ? ` Want to pick just one small task? Your easiest one might be “${open[open.length - 1].title}”.` : ' Want to write a quick journal entry about it?') : ' Want to log it in your journal?';
      return { text: low ? `I'm sorry you're feeling ${f}${nm}. That's okay — being kind to yourself counts.${extra}` : `Love that${nm}! Glad you're feeling ${f}.${extra}`, intent, source: 'rules', expression: low ? 'concerned' : 'happy', suggestions: ['Journal: ' + (f ? `feeling ${f} today` : '')] };
    }
    // ---- model path
    if (this.runtime?.isReady()) {
      const hits = await this.memory.search(text, { limit: 4 });
      const summaries = await this.memory.recentSummaries(2);
      const goalsList = this.host?.hasDirectAccess?.() ? this.host.listGoals() : [];
      const prompt = buildPrompt({ memories: hits.map((h) => h.memory), summaries, history: this.history.slice(0, -1), openTasks: open, goals: goalsList, userText: text, now: this.now(), budgetTokens: settings.promptBudget || 480, stateful: !!this.runtime.capabilities?.stateful });
      const req = { system: prompt.system, messages: prompt.messages, maxTokens: settings.maxTokens || 120, temperature: 0.7 };
      const t1 = Date.now();
      const g = await ensureText(this.runtime, req, onToken);
      const llmMs = Date.now() - t1;
      if (g.ok) return { text: g.text, intent, source: 'llm', expression: intent === 'chat.feeling' ? 'concerned' : 'speaking', usedMemories: prompt.usedMemoryIds, timings: { llmMs, ttftMs: g.metrics?.ttftMs, tokensPerSec: g.metrics?.tokensPerSec, promptTokens: prompt.estTokens } };
      this.turns.push({ at: this.now().getTime(), event: 'empty_model_turn', attempts: g.attempts });
      const fb = this.fallbackReply(text, name, open, true);
      return { text: fb.text, intent, source: 'fallback', expression: 'concerned', suggestions: fb.suggestions, timings: { llmMs } };
    }
    const fb = this.fallbackReply(text, name, open, false);
    return { text: fb.text, intent, source: 'fallback', expression: 'curious', suggestions: fb.suggestions };
  }

  /** Specific, non-repeating fallback: acknowledges the question type and offers concrete next steps. */
  fallbackReply(text, name, open, modelFailed) {
    const t = text.toLowerCase();
    const nm = name ? `, ${name}` : '';
    const kind = /\b(joke|story|poem|song|riddle)\b/.test(t) ? 'creative' : /^(?:why|how|what|who|when|where|explain|define|tell me)\b/.test(t) ? 'question' : /\?\s*$/.test(t) ? 'question' : 'statement';
    const topic = text.replace(/[?!.]+$/, '').slice(0, 48);
    const why = modelFailed ? 'my language model gave me nothing for that one' : 'my language model isn\'t loaded right now (Claude Rumi → Model)';
    const options = {
      question: [
        `That's a general-knowledge question${nm}, and ${why}. I can still answer anything about *you*, your tasks, goals, habits and day.`,
        `I'd rather not guess${nm} — ${why}. Ask me about your plans, memories or progress and I'll answer instantly.`,
        `Honest answer: ${why}, so I can't reason about that. Want me to check your tasks or what I remember about you?`,
        `I can't properly answer “${topic}” right now — ${why}. Ask me about your own plans and I'm instant.`,
        `“${topic}” is outside what I can do without my language model${nm}; ${why}. Tasks, memories, habits and reports all still work.`
      ],
      creative: [`I'd love to, but ${why}. Meanwhile I can lift the mood the practical way: want to see what you've already ticked off today?`, `Creative stuff needs my language model, and ${why}.`],
      statement: [
        `Got it${nm}. If you want me to act on it, try “add …”, “remind me …” or “remember that …”.`,
        `I heard you${nm}. Should I turn that into a task, a journal entry, or something to remember?`,
        `Thanks for telling me${nm}. Say “journal: …” to keep it, or “remember that …” so I can recall it later.`
      ]
    };
    let list = options[kind];
    let attempt = 0, text2;
    do { text2 = list[(this.turn + attempt) % list.length]; attempt++; } while (this.lastReplies.some((r) => r.startsWith(text2.slice(0, 40))) && attempt < list.length);
    const suggestions = ['What can you do?', open.length ? 'What are my tasks?' : 'Add a task'];
    return { text: text2, suggestions };
  }

  // =============================================================== consent-gated learning
  async maybeLearn(text, out) {
    if (/^(?:memory|control)\./.test(out.intent || '') || out.status === 'needs_input' || out.status === 'needs_confirmation' || out.status === 'ambiguous') return null;
    if (/\?\s*$/.test(text)) return null;
    let r;
    try { r = await this.memory.learnFrom(text); } catch (_) { return null; }
    if (r.action === 'stored') return `📝 Noted: ${r.stored.map((m) => m.text).join('; ')}.`;
    if (r.action === 'proposed' && !this.pending && this.turn - this.lastProposalTurn >= 3) {
      this.lastProposalTurn = this.turn;
      const ps = r.proposals;
      this.pending = { type: 'learn', ids: ps.map((p) => p.id), question: `Want me to remember: ${ps.map((p) => p.text).join('; ')}?`, tries: 0 };
      return `💭 ${this.pending.question} (yes / no)`;
    }
    return null;
  }

  // =============================================================== sessions
  async endSession() {
    const toolsUsed = [...new Set(this.sessionLog.tools)];
    if (!this.sessionLog.user.length) return null;
    const text = `Talked about: ${this.sessionLog.user.slice(0, 3).map((u) => `“${u}”`).join(', ')}${toolsUsed.length ? `. Actions: ${toolsUsed.join(', ')}` : ''}.`;
    const s = await this.memory.addSummary({ sessionId: this.sessionId, text, topics: toolsUsed, turns: this.sessionLog.user.length });
    this.sessionLog = { tools: [], user: [] };
    this.sessionId = this.newId('ses');
    return s;
  }

  diagnostics() { return { turns: this.turns.slice(-20), runtime: this.runtime?.info?.() || null, history: this.history.length, pending: this.pending?.type || null, estimateTokens: estimateTokens(this.history.map((h) => h.text).join(' ')) }; }
}
