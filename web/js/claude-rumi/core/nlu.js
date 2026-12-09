// Rumi 2.0 — intent classification + slot extraction.
//
// Design: a deterministic, explainable classifier that runs in < 5 ms with NO model.
// Every utterance is scored against ordered intent rules built from (explicit object noun)
// x (action verb) x (question/imperative form). The explicit noun always wins, which is what
// fixes the Rumi 1.0 bug where "what are my tasks?" was routed to the reminder tool.
// Low-confidence results are flagged so the brain can ask, or hand over to the LLM parser.

import { parseWhen } from './time.js';

export const INTENTS = [
  'control.undo', 'control.confirm', 'control.cancel',
  'task.create', 'task.list', 'task.update', 'task.delete',
  'done.mark',
  'reminder.create', 'reminder.list', 'reminder.cancel',
  'alarm.create', 'alarm.list', 'alarm.cancel',
  'goal.create', 'goal.list', 'goal.progress', 'goal.delete',
  'habit.create', 'habit.list', 'habit.delete',
  'journal.add', 'journal.list',
  'memory.remember', 'memory.recall', 'memory.forget', 'memory.list',
  'report.daily', 'study.start', 'study.stop', 'companion.quiet',
  'chat.greeting', 'chat.thanks', 'chat.identity', 'chat.capabilities', 'chat.feeling', 'chat.open'
];

export function normalize(raw) {
  let s = String(raw ?? '').replace(/[\u2018\u2019`]/g, "'").replace(/[\u201c\u201d]/g, '"').toLowerCase();
  s = s
    .replace(/\bwhat's\b/g, 'what is').replace(/\bwhere's\b/g, 'where is').replace(/\bwho's\b/g, 'who is')
    .replace(/\bhow's\b/g, 'how is').replace(/\bthat's\b/g, 'that is').replace(/\bit's\b/g, 'it is')
    .replace(/\bi'm\b/g, 'i am').replace(/\bi've\b/g, 'i have').replace(/\bi'll\b/g, 'i will').replace(/\bi'd\b/g, 'i would')
    .replace(/\bdon't\b/g, 'do not').replace(/\bdoesn't\b/g, 'does not').replace(/\bcan't\b/g, 'cannot')
    .replace(/\bgonna\b/g, 'going to').replace(/\bwanna\b/g, 'want to').replace(/\bgotta\b/g, 'have to')
    .replace(/\bpls\b|\bplz\b/g, 'please').replace(/\btmrw\b|\btmr\b/g, 'tomorrow')
    .replace(/\bto-do\b|\bto do\b/g, 'todo').replace(/\btodos\b/g, 'todos');
  return s.replace(/\s+/g, ' ').trim();
}

const RE = {
  task: /\b(tasks?|todos?|todo list|assignments?|homework|chores?|errands?|to ?dos?)\b/,
  reminder: /\b(reminders?)\b/,
  alarm: /\b(alarms?|wake[- ]?up call)\b/,
  goal: /\b(goals?|objectives?)\b/,
  habit: /\b(habits?|streaks?)\b/,
  journal: /\b(journal|diary|journaling)\b/,
  listVerb: /^(?:please )?(?:show|list|view|see|check|read|tell|give|display|open|fetch|get|what|which|how many|any|do i have|am i|is there|are there|whats)\b/,
  question: /\?\s*$|^(?:what|which|how many|how much|do i|did i|am i|is there|are there|any|when|where|who)\b/,
  createVerb: /\b(add|create|make|new|set(?: up)?|schedule|put|note(?: down)?|write down|jot down|save|insert|register|enter)\b/,
  cancelVerb: /\b(cancel|delete|remove|clear|turn off|disable|drop|scrap|discard|stop)\b/,
  updateVerb: /\b(move|reschedule|postpone|push|change|rename|edit|update|shift|delay)\b/,
  doneVerb: /\b(?:i (?:have |just |already |also )?(?:finished|completed|done|did|submitted|wrapped up|ticked|checked off)|mark(?:ed)?\b.*\b(?:as )?(?:done|complete[d]?|finished)|(?:is|are) (?:done|finished|complete[d]?)|tick(?: off)?|check(?:ed)? off|cross(?:ed)? off|done with|finished with|completed)\b/
};

const has = (re, s) => re.test(s);

function priorityOf(s) {
  if (/\b(urgent|asap|critical|top priority|high priority|very important|important)\b/.test(s)) return 'high';
  if (/\blow priority\b|\bwhenever\b|\bno rush\b/.test(s)) return 'low';
  if (/\bmedium priority\b/.test(s)) return 'medium';
  return null;
}

const LEAD = /^(?:(?:hey|hi|ok|okay|so|um|uh)[, ]+)?(?:rumi[, ]+)?(?:(?:please|pls)[, ]+)?(?:(?:can|could|would|will) you(?: please)?[, ]+|i (?:want|need|would like) you to |i would like to |let us |let's |go ahead and )?/i;

/** Strip command scaffolding, time phrases, priority words and list suffixes from a free-text title. */
export function cleanTitle(raw, { stripVerbs = true } = {}) {
  let t = String(raw ?? '').trim();
  for (let i = 0; i < 3; i++) t = t.replace(LEAD, '').trim();
  if (stripVerbs) {
    t = t.replace(/^(?:remind me|ping me|notify me|nudge me)\s*(?:to|about|of|that)?\s*/i, '');
    t = t.replace(/^(?:do not|don't) (?:let me )?forget\s*(?:to|about)?\s*/i, '');
    t = t.replace(/^(?:remember|remind)\s+(?:to|about)\s+/i, '');
    t = t.replace(/^(?:i (?:need|have|must|ought|should|got) to|i am going to|i will|i should)\s+/i, '');
    t = t.replace(/^(?:add|create|make|new|set(?: up)?|schedule|put|insert|note(?: down)?|write down|jot down|save|enter|log)\s+/i, '');
    t = t.replace(/^(?:a|an|the|my|new|another|one more)\s+/gi, '');
    t = t.replace(/^(?:(?:task|todo|to-do|to do|reminder|alarm|goal|habit|item|entry)s?)\b\s*(?:called|named|titled)?\s*(?:to|for|about|that|:|-|–)?\s*/i, '');
    t = t.replace(/^(?:called|named|titled)\s+/i, '');
    t = t.replace(/^(?:to|for|about|that|:|-)\s+/i, '');
  }
  t = t.replace(/\b(?:with )?(?:high|low|medium|urgent|top) priority\b/gi, ' ').replace(/\b(?:asap|urgent)\b/gi, ' ');
  t = t.replace(/\s+(?:to|in|on|into|onto)\s+(?:my |the )?(?:task list|todo list|todos|todo|tasks|task|list|reminders?|checklist)\s*$/i, '');
  t = t.replace(/\s+(?:as )?(?:a )?(?:task|todo|reminder)\s*$/i, '');
  t = t.replace(/\b(?:please|pls)\b/gi, ' ');
  t = t.replace(/^[\s,.:;\-–]+|[\s,.:;\-–?!]+$/g, '').replace(/\s+(?:on|at|by|for|in|to|from|till|until|every|each)$/i, '').replace(/\s+/g, ' ').trim();
  t = t.replace(/\bmy\b/gi, (m, off) => m); // keep first-person words — they are the user's own phrasing
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : '';
}

function timeSlots(raw, now) {
  const w = parseWhen(raw, now);
  return { when: w.date ? w.date.toISOString() : null, hasTime: w.hasTime, recurrence: w.recurrence, rest: w.rest, matched: w.matched, partOfDay: w.partOfDay || null };
}

const words = (s) => (s ? s.split(' ').length : 0);

/**
 * Classify one utterance.
 * @param {string} raw
 * @param {{now?: Date, hasPending?: boolean, focus?: object}} ctx
 * @returns {{intent:string, confidence:number, slots:object, reasons:string[], alternatives:Array}}
 */
export function classify(raw, ctx = {}) {
  const now = ctx.now || new Date();
  const original = String(raw ?? '').trim();
  const n = normalize(original);
  const cands = [];
  const add = (intent, confidence, slots = {}, reason = '') => cands.push({ intent, confidence, slots, reason });
  const nWords = words(n);

  if (!n) return result([{ intent: 'chat.open', confidence: 0.1, slots: {}, reason: 'empty' }]);

  const nouns = {
    task: has(RE.task, n), reminder: has(RE.reminder, n), alarm: has(RE.alarm, n) || /\bwake me\b/.test(n),
    goal: has(RE.goal, n), habit: has(RE.habit, n), journal: has(RE.journal, n)
  };
  const anyDomainNoun = Object.values(nouns).some(Boolean);
  const isQ = has(RE.question, n) || has(RE.listVerb, n);
  const ts = timeSlots(original, now);

  // ---- control phrases (short utterances only; they never contain a domain noun)
  if (!anyDomainNoun || nWords <= 2) {
    if (/^(?:undo|undo (?:that|it|this|the last (?:one|action|thing))|revert(?: that)?|take (?:that|it) back|oops undo|go back)$/.test(n)) add('control.undo', 0.98, {}, 'undo phrase');
    if (nWords <= 4 && /^(?:yes|yeah|yep|yup|sure|ok|okay|do it|go ahead|confirm|correct|right|please do|y|haan|ha|yes please|sounds good|that is right|absolutely|of course)\b[.! ]*$/.test(n)) add('control.confirm', 0.95, {}, 'affirmative');
    if (nWords <= 4 && /^(?:no|nope|nah|cancel|never ?mind|stop|do not|forget it|leave it|n|no thanks|no thank you|not now|skip|skip it)\b[.! ]*$/.test(n)) add('control.cancel', 0.95, {}, 'negative');
  }

  // ---- alarms (explicit noun wins over "reminder" semantics)
  if (nouns.alarm) {
    if (RE.cancelVerb.test(n) && !/\b(?:set|create|add)\b/.test(n)) {
      add('alarm.cancel', 0.93, { query: cleanTitle(ts.rest.replace(/\b(?:alarms?|my|the|all|cancel|delete|remove|clear|turn off|disable|stop)\b/gi, ' ')), all: /\ball\b/.test(n), when: ts.when }, 'alarm + cancel verb');
    } else if (isQ && !RE.createVerb.test(n) && !/\bset\b/.test(n) && !/\bwake me\b/.test(n)) {
      add('alarm.list', 0.93, {}, 'alarm + question');
    } else {
      const label = cleanTitle(ts.rest.replace(/\b(?:alarms?|wake me up|wake me|wake up call|for|called|named|set|an?|the|my|new|up|please|add|create|make)\b/gi, ' '));
      add('alarm.create', ts.when ? 0.95 : 0.85, { when: ts.when, hasTime: ts.hasTime, recurrence: ts.recurrence, title: label && label.length < 60 ? label : '' }, 'alarm noun / wake me');
    }
  }

  // ---- reminders
  const cancelling = RE.cancelVerb.test(n) && !/\b(?:set|create|add|make)\b/.test(n);
  const remindMe = /\b(?:remind me|set (?:a |an )?reminder|ping me|notify me|nudge me|do not (?:let me )?forget|alert me|give me a reminder)\b/.test(n) ||
    (!cancelling && !has(RE.question, n) && /\breminder (?:to|for|about)\b/.test(n));
  if (nouns.reminder || remindMe) {
    if (/\bremind me (?:of |about |what )?(?:my |the |all )?(?:tasks?|todos?|goals?|habits?)\b/.test(n) || (/\bremind me what\b/.test(n) && nouns.task)) {
      add('task.list', 0.9, {}, '"remind me" + task question');
    } else if (nouns.reminder && RE.cancelVerb.test(n) && !remindMe) {
      add('reminder.cancel', 0.93, { query: cleanTitle(ts.rest.replace(/\b(?:reminders?|my|the|all|cancel|delete|remove|clear|stop|turn off)\b/gi, ' ')), all: /\ball\b/.test(n) }, 'reminder + cancel verb');
    } else if (nouns.reminder && isQ && !remindMe) {
      add('reminder.list', 0.93, {}, 'reminder + question');
    } else if (remindMe || (nouns.reminder && RE.createVerb.test(n))) {
      const title = cleanTitle(ts.rest);
      add('reminder.create', title ? (ts.when ? 0.95 : 0.88) : 0.7, { title, when: ts.when, hasTime: ts.hasTime, recurrence: ts.recurrence }, 'remind-me phrase');
    }
  }

  // ---- tasks
  if (nouns.task && !nouns.reminder) {
    if (RE.doneVerb.test(n) && !isQ) {
      add('done.mark', 0.93, { query: doneQuery(original), hint: 'task' }, 'done verb + task noun');
    } else if (RE.cancelVerb.test(n) && !isQ && !RE.createVerb.test(n)) {
      add('task.delete', 0.9, { query: cleanTitle(original.replace(/\b(?:delete|remove|clear|drop|scrap|cancel|discard|my|the|task|todo|from (?:my )?list)\b/gi, ' '), { stripVerbs: false }) }, 'cancel verb + task noun');
    } else if (RE.updateVerb.test(n) && !isQ) {
      add('task.update', 0.88, updateSlots(original, ts), 'update verb + task noun');
    } else if (RE.createVerb.test(n) || /^(?:task|todo)\s*[:\-]/.test(n)) {
      const title = cleanTitle(ts.rest);
      add('task.create', title ? 0.93 : 0.6, { title, when: ts.when, hasTime: ts.hasTime, priority: priorityOf(n), recurrence: ts.recurrence }, 'create verb + task noun');
    } else if (isQ || /\b(?:pending|left|due|overdue|remaining|open|incomplete|completed|finished|done)\b/.test(n) || nWords <= 4) {
      add('task.list', 0.93, listSlots(n), 'task noun + question/list');
    } else {
      add('task.create', 0.55, { title: cleanTitle(ts.rest), when: ts.when, hasTime: ts.hasTime }, 'task noun, unclear action');
    }
  }
  if (!anyDomainNoun || (nouns.task && !nouns.reminder)) {
    // "what do I have to do today", "what is on my plate", "anything due", "what should I do now"
    if (/\bwhat (?:do i have to do|do i need to do|is left|is pending|is on my (?:plate|list|schedule)|have i got)\b|\bwhat should i (?:do|work on)(?: now| today| next| first| tomorrow| this (?:morning|afternoon|evening))?\s*\??$|\banything (?:due|pending|left|to do)\b|\bwhat is due\b|\bwhat is next\b|\bwhat now\b|\bwhat is my plan\b|\bmy plan for (?:today|tomorrow)\b/.test(n)) {
      add('task.list', 0.9, listSlots(n), 'agenda question');
    }
  }

  // ---- done (no explicit noun)
  if (!nouns.task && !nouns.reminder && !nouns.alarm && RE.doneVerb.test(n) && !isQ && !/\bstudy|studying|session\b/.test(n)) {
    const q = doneQuery(original);
    add('done.mark', q ? 0.85 : 0.5, { query: q, hint: nouns.habit ? 'habit' : nouns.goal ? 'goal' : null }, 'done verb');
  }

  // ---- reminders implied: "remember to X" (with a time → reminder, without → task)
  const rememberTo = /^(?:please )?remember to\b/.test(n);
  if (rememberTo) {
    const title = cleanTitle(ts.rest);
    if (ts.when) add('reminder.create', 0.9, { title, when: ts.when, hasTime: ts.hasTime, recurrence: ts.recurrence }, '"remember to" + time');
    else add('task.create', 0.78, { title, when: null, hasTime: false }, '"remember to" without time');
  }

  // ---- bare imperatives with no object noun: "add buy milk", "put dentist on my list", "make a note to call mom"
  const bareAdd = !anyDomainNoun && !ctx.hasPending && (/^(?:please )?(?:add|put|jot down|write down|note down|insert)\s+(?!that\b)(.{2,80})$/.exec(n) || /^(?:please )?make a note to\s+(.{2,80})$/.exec(n));
  if (bareAdd && !/\b(?:memory|memories)\b/.test(n) && !/^(?:add|put) (?:me|us)\b/.test(n)) {
    const title = cleanTitle(ts.rest);
    if (title) add('task.create', 0.8, { title, when: ts.when, hasTime: ts.hasTime, priority: priorityOf(n) }, 'bare "add X" imperative');
  }

  // ---- implicit tasks: "I need to / have to / should X"
  const obligation = /^(?:i (?:need|have|must|ought|got|should|gotta) to|i have got to|i should)\s+(.+)/.exec(n);
  if (obligation && !anyDomainNoun && !ctx.hasPending) {
    const title = cleanTitle(ts.rest);
    const trivial = /^(?:go to sleep|sleep|eat|rest|relax|calm down|stop|breathe)$/.test(obligation[1]);
    add('task.create', trivial ? 0.4 : (ts.when ? 0.8 : 0.72), { title, when: ts.when, hasTime: ts.hasTime, priority: priorityOf(n), implicit: true }, 'obligation phrase');
  }

  // ---- goals
  if (nouns.goal) {
    const pct = /(\d{1,3})\s*(?:%|percent)/.exec(n);
    if (RE.cancelVerb.test(n) && !isQ) add('goal.delete', 0.88, { query: cleanTitle(n.replace(/\b(?:delete|remove|drop|cancel|scrap|my|the|goal|goals)\b/g, ' '), { stripVerbs: false }) }, 'goal + cancel verb');
    else if (pct || /\b(?:progress|reached|achieved|hit|made)\b/.test(n) && /\b(?:update|set|log|record|mark|is|at)\b/.test(n)) {
      const q = n.replace(/\b(?:update|set|log|record|mark|my|the|goal|progress|to|at|is|of|on|reached|achieved|percent)\b|\d{1,3}\s*%?/g, ' ').replace(/\s+/g, ' ').trim();
      add('goal.progress', pct ? 0.9 : 0.6, { query: cleanTitle(q, { stripVerbs: false }), percent: pct ? Math.min(100, +pct[1]) : null }, 'goal + percent');
    } else if (/\bmy goal is\b|\b(?:set|create|add|make|new|start)\b.*\bgoal\b|\bgoal (?:to|of)\b/.test(n) && !isQ) {
      const t = cleanTitle(original.replace(/\bmy goal is\b/i, ''));
      add('goal.create', t ? 0.9 : 0.6, { title: t, when: ts.when }, 'goal creation phrase');
    } else add('goal.list', 0.9, {}, 'goal noun');
  }

  // ---- habits
  if (nouns.habit) {
    if (RE.cancelVerb.test(n) && !isQ) add('habit.delete', 0.88, { query: cleanTitle(n.replace(/\b(?:delete|remove|drop|cancel|stop|my|the|habit|habits|tracking)\b/g, ' '), { stripVerbs: false }) }, 'habit + cancel verb');
    else if (RE.doneVerb.test(n) || /\b(?:log|logged|did)\b/.test(n) && !isQ) add('done.mark', 0.88, { query: doneQuery(original), hint: 'habit' }, 'habit + done');
    else if ((RE.createVerb.test(n) || /\b(?:start|build|begin|track|develop)\b/.test(n) || /\bhabit (?:of|to)\b/.test(n)) && !isQ) {
      const t = cleanTitle(ts.rest.replace(/\b(?:habit|habits)\b/gi, ' ').replace(/\b(?:of|to)\b\s*/i, ' ').replace(/^(?:start|build|begin|track|develop|a|new)\s+/i, ''));
      add('habit.create', t ? 0.9 : 0.6, { title: t, recurrence: ts.recurrence, time: ts.hasTime && ts.when ? ts.when : null, hasTime: ts.hasTime }, 'habit creation phrase');
    } else add('habit.list', 0.9, {}, 'habit noun');
  }

  // ---- journal
  const journalAdd = /\b(?:dear diary|journal entry|journal this|(?:write|add|put|log)\b.*\b(?:journal|diary)|journal\s*[:\-]|diary\s*[:\-]|log my (?:day|mood))\b/.test(n) || /^journal\b/.test(n);
  if (nouns.journal || journalAdd) {
    if (/\b(?:show|read|list|view|open|what|recent|last|past|previous)\b/.test(n) && !/\b(?:write|add|dear diary)\b/.test(n)) add('journal.list', 0.9, {}, 'journal read');
    else {
      const m = /(?:journal|diary|journal entry|dear diary|log my (?:day|mood))\s*[:,\-–]\s*(.+)$/is.exec(original) || /(?:dear diary)[, ]*(.+)$/is.exec(original) || /\b(?:write|add|put)\b.*?\b(?:journal|diary)\b\s*(?:that|:)?\s*(.+)$/is.exec(original);
      const text = (m?.[1] || '').trim();
      add('journal.add', text ? 0.92 : 0.7, { text }, 'journal write');
    }
  }

  // ---- memory
  if (/\bwhat (?:do you|have you) (?:know|remember|learned|learnt|noted)\b.*\b(?:about me|of me)\b|\bwhat have i told you\b|\b(?:show|list|view|open)\b.*\bmemor(?:y|ies)\b|\bwhat is in your memory\b|\btell me about myself\b|\bwhat do you know\b$/.test(n)) {
    add('memory.list', 0.95, {}, 'memory overview');
  }
  const forgetM = /^(?:please )?(?:forget|erase|delete|remove|unlearn)\b\s*(?:that|about|what|my|the|everything about|memory (?:of|about)|the memory (?:of|about))?\s*(.*)$/.exec(n);
  if (forgetM && !nouns.task && !nouns.reminder && !nouns.alarm && !nouns.goal && !nouns.habit && !/^(?:it|that|this)?$/.test(forgetM[1]) && !/^it\b/.test(n.replace(/^(?:please )?forget\s+/, ''))) {
    add('memory.forget', 0.88, { query: forgetM[1].replace(/\b(?:memory|memories)\b/g, '').trim() || n }, 'forget phrase');
  } else if (/\b(?:delete|erase|clear)\b.*\b(?:memory|memories)\b/.test(n) && !/^(?:what|show)/.test(n)) {
    add('memory.forget', 0.85, { query: n.replace(/\b(?:delete|erase|clear|memory|memories|about|my|the|all)\b/g, ' ').replace(/\s+/g, ' ').trim(), all: /\ball\b|\beverything\b/.test(n) }, 'delete memory');
  }
  const rememberThat = /^(?:please )?(?:remember|note|keep in mind|save this|save that|make a note)\b[:,]?\s*(?:that\s+)?(.+)$/i.exec(original);
  if (rememberThat && !rememberTo && !/^(?:please )?remember\b.*\b(?:\?|do you)/.test(n) && !/^(?:do you|can you)\b/.test(n)) {
    add('memory.remember', 0.9, { text: rememberThat[1].trim(), explicit: true }, 'remember phrase');
  }
  if (!anyDomainNoun && !forgetM && /^(?:what|where|when|who|which|how old|how|do you|can you|tell me|whats)\b/.test(n) && !/\b(?:should|shall|could|can|would|will|must) i\b/.test(n)) {
    const attr = personalAttribute(n);
    if (attr) add('memory.recall', 0.9, { attribute: attr.attribute, query: attr.query }, 'personal question');
    else if (/^(?:do you (?:know|remember)|can you (?:recall|remember)|what did i (?:tell|say|mention)|who am i|what do i like|do you know who i am)\b/.test(n)) {
      add('memory.recall', 0.75, { attribute: null, query: n.replace(/^(?:do you (?:know|remember)|can you (?:recall|remember)|what did i (?:tell|say|mention)( you)?( about)?)\s*/, '') }, 'recall phrase');
    }
  }

  // ---- report / study / companion
  if (/\b(?:daily report|my report|how (?:was|did) (?:my|i)\b.*\b(?:day|today|go)|summary of (?:my )?(?:day|today)|how am i doing|recap|how productive|end of day|my progress (?:today|this week)|how did i do|day summary)\b/.test(n) || /^(?:report|summary|progress|stats)$/.test(n)) {
    add('report.daily', 0.92, { range: /\bweek\b/.test(n) ? 'week' : 'day' }, 'report phrase');
  }
  const studyStart = /\b(?:start|begin|starting|beginning|going to|about to|time to|want to|lets|let us|help me)\b.*\b(?:study|studying|revise|revising|focus|focusing|learn|learning|read|reading|practice|practise|practicing)\b/.test(n) || /^(?:study|revise)\b/.test(n);
  if (studyStart && !nouns.task && !nouns.goal && !nouns.habit && !nouns.reminder && !/\b(?:done|finished|stop)\b/.test(n)) {
    const dur = /(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m)\b/.exec(n);
    const minutes = dur ? Math.round(parseFloat(dur[1]) * (/^h/.test(dur[2]) ? 60 : 1)) : null;
    const subj = /\b(?:study|studying|revise|revising|learn|learning|read|reading|practice|practising|practicing|focus on|focusing on)\s+(?:for\s+\d+\s*\w+\s+)?(?:on\s+|about\s+)?(?!for\b)([a-z0-9 +#.\-]{2,40}?)(?:\s+for\s+\d|\s+now|\s+today|$)/.exec(n);
    add('study.start', 0.88, { subject: subj ? subj[1].trim().replace(/^(?:my|the|some)\s+/, '') : '', minutes }, 'study start');
  }
  if (/\b(?:done|finished|stop|stopped|end|ending|over|finish|completed)\b.*\b(?:studying|study session|study|revising|session)\b/.test(n) && !nouns.task) add('study.stop', 0.88, {}, 'study stop');
  if (/\b(?:be quiet|quiet mode|do not disturb|dnd|stop (?:nagging|nudging|bothering|pinging)|snooze (?:nudges|rumi|notifications)|leave me alone|silence|mute (?:rumi|nudges|yourself)?|shut up for)\b/.test(n)) {
    const dur = /(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m)\b/.exec(n);
    const minutes = dur ? Math.round(parseFloat(dur[1]) * (/^h/.test(dur[2]) ? 60 : 1)) : /\bhour\b/.test(n) ? 60 : /\b(?:today|day)\b/.test(n) ? 720 : 60;
    add('companion.quiet', 0.9, { minutes }, 'quiet phrase');
  }

  // ---- chat
  if (/^(?:hi+|hello+|hey+|yo|sup|namaste|hola|good (?:morning|afternoon|evening|night)|gm|gn)\b[ !.,a-z]{0,14}$/.test(n)) add('chat.greeting', 0.9, { part: (/good (morning|afternoon|evening|night)/.exec(n) || [])[1] || null }, 'greeting');
  if (/\b(?:thanks|thank you|thx|thankyou|cheers)\b/.test(n) && nWords <= 6) add('chat.thanks', 0.9, {}, 'thanks');
  if (/\b(?:who are you|what are you|what is your name|your name|are you (?:an? )?(?:ai|bot|robot|real))\b/.test(n)) add('chat.identity', 0.9, {}, 'identity');
  if (/\b(?:what can you do|how do you work|what are your (?:features|abilities|skills)|commands|what do you do)\b/.test(n) || /^help\b/.test(n)) add('chat.capabilities', 0.9, {}, 'capabilities');
  const feel = /\bi (?:am|feel|feeling)\b.*?\b(tired|stressed|sad|anxious|bored|lonely|overwhelmed|exhausted|happy|excited|angry|sleepy|unmotivated|lazy|burnt out|burned out|nervous|worried|down|great|good|awesome|proud|sick|frustrated)\b/.exec(n);
  if (feel) add('chat.feeling', 0.82, { feeling: feel[1] }, 'feeling statement');

  if (!cands.length) add('chat.open', 0.5, {}, 'no rule matched');
  return result(cands);
}

function result(cands) {
  const sorted = cands.map((c, i) => ({ ...c, order: i })).sort((a, b) => b.confidence - a.confidence || a.order - b.order);
  const best = sorted[0];
  return {
    intent: best.intent,
    confidence: best.confidence,
    slots: best.slots,
    reasons: [best.reason],
    alternatives: sorted.slice(1, 4).map(({ intent, confidence }) => ({ intent, confidence }))
  };
}

function listSlots(n) {
  const filter = /\b(?:overdue|late|missed)\b/.test(n) ? 'overdue'
    : /\b(?:done|completed|finished)\b/.test(n) ? 'done'
      : /\bpending|left|remaining|open|incomplete\b/.test(n) ? 'open' : 'open';
  const scope = /\btomorrow\b/.test(n) ? 'tomorrow' : /\bthis week|week\b/.test(n) ? 'week' : /\btoday|tonight|now\b/.test(n) ? 'today' : 'all';
  return { filter, scope };
}

function doneQuery(original) {
  let t = String(original);
  t = t.replace(/\b(?:i (?:have |just |already |also )?(?:finished|completed|done|did|submitted|wrapped up|ticked off|checked off)|mark(?:ed)?|tick(?:ed)?(?: off)?|check(?:ed)? off|cross(?:ed)? off|done with|finished with|(?:is|are) (?:done|finished|complete[d]?)|as (?:done|complete[d]?|finished)|complete[d]?|finished|done)\b/gi, ' ');
  t = t.replace(/\b(?:my|the|task|todo|habit|goal|today|already|please|pls|just|now|for today|off|as|it)\b/gi, ' ');
  t = t.replace(/[.!?,]+/g, ' ').replace(/\s+/g, ' ').trim();
  return t;
}

function updateSlots(original, ts) {
  const rename = /\b(?:rename|change (?:the )?(?:name|title))\b.*?\b(?:to|as)\s+(.+)$/i.exec(original);
  let q = ts.rest.replace(/\b(?:move|reschedule|postpone|push|change|rename|edit|update|shift|delay|my|the|task|todo|it|to|until|till|from|back)\b/gi, ' ').replace(/\s+/g, ' ').trim();
  return { query: cleanTitle(q, { stripVerbs: false }), when: ts.when, hasTime: ts.hasTime, newTitle: rename ? cleanTitle(rename[1]) : null };
}

/** Map a personal question to a memory attribute key (deterministic recall, no model). */
export function personalAttribute(n) {
  const rules = [
    [/\b(?:what is|whats|tell me) my (?:first |full |real )?name\b|\bwho am i\b|\bdo you know my name\b|\bwhat do you call me\b|\bwhat should you call me\b/, 'name'],
    [/\bhow old am i\b|\bwhat is my age\b|\bmy age\b/, 'age'],
    [/\b(?:when is|what is|what's) my birthday\b|\bmy birthday\b/, 'birthday'],
    [/\bwhere do i (?:live|stay)\b|\bwhat city\b.*\b(?:i|my)\b|\bwhere am i from\b|\bmy (?:city|hometown|location)\b/, 'city'],
    [/\bwhere do i (?:study|go to school|go to college)\b|\bwhat (?:school|college|university) do i\b|\bmy (?:school|college|university)\b/, 'school'],
    [/\b(?:what|which) (?:exam|test)\b.*\b(?:i|my)\b|\bwhen is my (?:exam|test|finals?|boards?)\b|\bmy (?:exam|exams)\b/, 'exam'],
    [/\bwhat do i do\b|\bmy (?:job|occupation|profession|work)\b|\bwhat is my job\b/, 'occupation'],
    [/\bwhat is my (?:favou?rite|fav) (\w+(?: \w+)?)\b|\bmy (?:favou?rite|fav) (\w+(?: \w+)?)\b/, 'favorite'],
    [/\bwhat (?:do|did) i (?:like|love|enjoy|prefer)\b|\bwhat are my (?:hobbies|interests|preferences)\b|\bwhat do i like\b/, 'likes'],
    [/\bwhen do i (?:usually |normally )?(?:wake|sleep|study|work|go to bed)\b|\bmy (?:routine|schedule)\b|\bwhat is my routine\b/, 'routine'],
    [/\bwhat is my (?:major|course|subject|stream)\b|\bwhat am i (?:studying|preparing for)\b/, 'course']
  ];
  for (const [re, attribute] of rules) {
    const m = re.exec(n);
    if (m) return { attribute, query: attribute === 'favorite' ? (m[1] || m[2] || '') : n };
  }
  return null;
}
