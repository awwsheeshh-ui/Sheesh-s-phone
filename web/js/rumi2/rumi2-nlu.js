/* Rumi 2.0 Semantic + Structural Intent Classifier & Slot Extractor
 *
 * Completely independent of Rumi 1.0's rumi-intents.js.
 * Handles natural-language variations, anaphora ("that reminder", "it"),
 * and ambiguous time clarification ("at six" -> "6:00 AM or 6:00 PM?").
 */
(function (root) {
  'use strict';

  const pad = n => String(n).padStart(2, '0');
  const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const addDays = (d, n) => { const x = new Date(d.getTime()); x.setDate(x.getDate() + n); return x; };
  const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const HOUR_WORDS = {
    one: 1, two: 2, three: 3, four: 4, five: 5, six: 6,
    seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12
  };

  function parseHourToken(tok) {
    const t = String(tok || '').toLowerCase();
    if (HOUR_WORDS[t] !== undefined) return HOUR_WORDS[t];
    if (/^\d{1,2}$/.test(t)) return Number(t);
    return NaN;
  }

  function extractRepeatDays(input) {
    let text = String(input || '');
    const days = new Set();
    if (/\b(every\s*day|daily)\b/i.test(text)) {
      [1, 2, 3, 4, 5, 6, 7].forEach(d => days.add(d));
      text = text.replace(/\b(every\s*day|daily)\b/gi, ' ');
    }
    if (/\b(weekdays?|mon(?:day)?\s*(?:to|-)\s*fri(?:day)?)\b/i.test(text)) {
      [2, 3, 4, 5, 6].forEach(d => days.add(d));
      text = text.replace(/\b(weekdays?|mon(?:day)?\s*(?:to|-)\s*fri(?:day)?)\b/gi, ' ');
    }
    if (/\bweekends?\b/i.test(text)) {
      [1, 7].forEach(d => days.add(d));
      text = text.replace(/\bweekends?\b/gi, ' ');
    }
    if (/\bevery\s+/i.test(text)) {
      WEEKDAYS.forEach((w, idx) => {
        const re = new RegExp(`\\b${w}\\b`, 'i');
        if (re.test(text)) {
          days.add(idx + 1);
          text = text.replace(re, ' ');
        }
      });
      text = text.replace(/\bevery\b/gi, ' ').replace(/\band\b/gi, ' ');
    }
    return { repeatDays: Array.from(days).sort((a, b) => a - b), rest: text.replace(/\s+/g, ' ').trim() };
  }

  function extractDateTime(input, now = new Date()) {
    let text = ' ' + String(input || '') + ' ';
    const cut = re => { const m = text.match(re); if (m) text = text.replace(m[0], ' '); return m; };

    let m = cut(/\bin\s+(\d+(?:\.\d+)?)\s*(minutes?|mins?|hours?|hrs?)\b/i);
    if (m) {
      const mins = Math.round(Number(m[1]) * (/^h/i.test(m[2]) ? 60 : 1));
      const at = now.getTime() + mins * 60000;
      const d = new Date(at);
      return {
        date: ymd(d),
        time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
        hour: d.getHours(),
        minute: d.getMinutes(),
        at,
        ambiguous: '',
        rest: text.replace(/\s+/g, ' ').trim()
      };
    }

    let date = '';
    if ((m = cut(/\b(\d{4}-\d{2}-\d{2})\b/))) date = m[1];
    else if (cut(/\btomorrow\b/i)) date = ymd(addDays(now, 1));
    else if (cut(/\btoday\b/i)) date = ymd(now);
    else if ((m = cut(/\b(?:on\s+|next\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i))) {
      const target = WEEKDAYS.indexOf(m[1].toLowerCase());
      let diff = (target - now.getDay() + 7) % 7;
      if (diff === 0) diff = 7;
      date = ymd(addDays(now, diff));
    }

    let time = '';
    let hour = null;
    let minute = 0;
    let ambiguous = '';
    let ambiguousHour = null;
    const hourWordRe = 'one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\\d{1,2}';

    if ((m = cut(new RegExp(`\\b(?:at\\s+)?(${hourWordRe})(?::([0-5]\\d))?\\s*(a\\.?m\\.?|p\\.?m\\.?)(?=\\W|$)`, 'i')))) {
      let h = parseHourToken(m[1]);
      const mi = Number(m[2] || 0);
      const pm = /^p/i.test(m[3]);
      if (h >= 1 && h <= 12) {
        if (pm && h < 12) h += 12;
        if (!pm && h === 12) h = 0;
        hour = h;
        minute = mi;
        time = `${pad(h)}:${pad(mi)}`;
      }
    } else if ((m = cut(/\b(?:at\s+)?([01]?\d|2[0-3]):([0-5]\d)\b/))) {
      hour = Number(m[1]);
      minute = Number(m[2]);
      time = `${pad(hour)}:${pad(minute)}`;
    } else if ((m = cut(new RegExp(`\\bat\\s+(${hourWordRe})\\b(?!\\s*(?:min|hour|day|%))`, 'i')))) {
      const h = parseHourToken(m[1]);
      if (h >= 1 && h <= 12) {
        ambiguous = 'meridian';
        ambiguousHour = h;
      }
    } else if (cut(/\btonight\b/i)) {
      hour = 20; minute = 0; time = '20:00';
      if (!date) date = ymd(now);
    }

    if (time && !date) {
      const cand = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute, 0, 0);
      date = ymd(cand.getTime() > now.getTime() ? now : addDays(now, 1));
    }

    let at = null;
    if (date && time) {
      const [y, mo, d] = date.split('-').map(Number);
      at = new Date(y, mo - 1, d, hour, minute, 0, 0).getTime();
    }

    return { date, time, hour, minute, at, ambiguous, ambiguousHour, rest: text.replace(/\s+/g, ' ').trim() };
  }

  function cleanTitle(s) {
    return String(s || '')
      .replace(/^(?:to|that|for|about|called|named|my|the)\s+/i, '')
      .replace(/\s+(?:task|todo|to-do|reminder|alarm)$/i, '')
      .replace(/\s+/g, ' ')
      .replace(/^[\s,:;-]+|[\s,.!?;:-]+$/g, '')
      .trim();
  }

  function classify(raw, context = {}, now = new Date()) {
    const original = String(raw || '').trim();
    if (!original) return { intent: 'chat.general', confidence: 0, slots: {} };

    const stripped = original.replace(/^(?:hey\s+|hi\s+|ok(?:ay)?\s+)?rumi(?:\s*2(?:\.0)?)?[,!:]?\s+/i, '').trim();
    const bare = stripped.replace(/[.!?]+$/g, '').trim();

    // 0. Resolve pending meridian clarification ("am" / "pm" / "in the morning")
    if (context.pendingClarification && /^(?:(a\.?m\.?|morning)|(p\.?m\.?|evening|night))$/i.test(bare)) {
      const pc = context.pendingClarification;
      const isPm = /^(?:p\.?m\.?|evening|night)$/i.test(bare);
      let h = pc.hour;
      if (isPm && h < 12) h += 12;
      if (!isPm && h === 12) h = 0;
      const cand = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, 0, 0, 0);
      const targetDate = cand.getTime() > now.getTime() ? now : addDays(now, 1);
      const at = new Date(targetDate.getFullYear(), targetDate.getMonth(), targetDate.getDate(), h, 0, 0, 0).getTime();
      return {
        intent: pc.intent,
        confidence: 0.96,
        slots: { label: pc.label, triggerAt: at, hour: h, minute: 0, date: ymd(targetDate), time: `${pad(h)}:00` }
      };
    }

    // 1. Undo
    if (/^(?:undo|undo that|undo last|revert that)$/i.test(bare)) {
      return { intent: 'undo.last', confidence: 1.0, slots: {} };
    }

    // 2. Daily Progress Report
    if (/^(?:daily report|progress report|how did i do today|today'?s summary|give me my daily report)$/i.test(bare)) {
      return { intent: 'report.daily', confidence: 0.98, slots: {} };
    }

    // 3. Alarms (strictly separated from tasks & reminders)
    if (/^(?:list|show|what are)\s+(?:my\s+)?alarms?$/i.test(bare)) {
      return { intent: 'alarm.list', confidence: 0.98, slots: {} };
    }
    let m;
    if ((m = bare.match(/^(?:cancel|delete|remove|turn off|disable)\s+(?:the\s+|my\s+)?(.+?)\s+alarm$/i)) ||
        (m = bare.match(/^(?:cancel|delete|remove|turn off|disable)\s+(?:the\s+|my\s+)?alarm\s*(?:for|at|called)?\s*(.+)$/i))) {
      return { intent: 'alarm.cancel', confidence: 0.95, slots: { query: cleanTitle(m[1]) } };
    }
    if ((m = bare.match(/^(?:set|create|add|schedule)\s+(?:an?\s+)?alarm\b(.*)$/i)) ||
        (m = bare.match(/^wake me up\b(.*)$/i))) {
      const rep = extractRepeatDays(m[1]);
      const when = extractDateTime(rep.rest, now);
      if (when.ambiguous === 'meridian') {
        const label = cleanTitle(when.rest.replace(/\b(?:for|labeled|called)\b/i, '')) || 'Rumi 2.0 Alarm';
        return {
          intent: 'clarify',
          confidence: 0.92,
          slots: {
            question: `Is that ${when.ambiguousHour}:00 AM or ${when.ambiguousHour}:00 PM?`,
            pendingClarification: { intent: 'alarm.create', hour: when.ambiguousHour, label }
          }
        };
      }
      if (!when.at) {
        return { intent: 'clarify', confidence: 0.9, slots: { question: 'What time should I set that alarm for? (e.g., "7:00 am")' } };
      }
      const label = cleanTitle(when.rest.replace(/\b(?:for|labeled|called)\b/i, '')) || 'Rumi 2.0 Alarm';
      return { intent: 'alarm.create', confidence: 0.97, slots: { label, triggerAt: when.at, hour: when.hour, minute: when.minute, date: when.date, time: when.time, repeatDays: rep.repeatDays } };
    }

    // 4. Tasks (NEVER routes to reminders!)
    if (/^(?:show|list|view|what are|check|get)\s+(?:my\s+)?(?:(?:pending|open|remaining|today'?s)\s+)?(?:tasks?|to-?dos?|todo list)(?:\s+(?:for\s+today|left|pending))?$/i.test(bare) ||
        /^(?:what do i have to do|what tasks do i have|what'?s left(?: for me)?(?: today)?|anything left today|what'?s on my to-?do|my tasks)$/i.test(bare)) {
      return { intent: 'task.list', confidence: 0.98, slots: {} };
    }
    if ((m = bare.match(/^(?:add|create|new)\s+(?:a\s+)?(?:task|to-?do)\s*:?\s*(.+)$/i)) ||
        (m = bare.match(/^(?:add|create|new)\s+(?:a|an)\s+(.+?)\s+(?:task|to-?do)(?:\s+(.*))?$/i)) ||
        (m = bare.match(/^i need to\s+(.+)$/i))) {
      const rawTaskText = [m[1], m[2]].filter(Boolean).join(' ').trim();
      const when = extractDateTime(rawTaskText, now);
      const priority = /\b(urgent|high|important)\b/i.test(when.rest) ? 'high' : 'none';
      const title = cleanTitle(when.rest.replace(/\b(urgent|high|important)\b/gi, ''));
      if (!title) return { intent: 'clarify', confidence: 0.85, slots: { question: 'What should I title that task?' } };
      return { intent: 'task.create', confidence: 0.95, slots: { title, due: when.date, dueTime: when.time, priority } };
    }
    if (/^(?:mark|complete|finish|done)\s+(?:it|that|this)(?:\s+(?:as\s+)?(?:done|complete|completed))?$/i.test(bare) && context.lastTaskTitle) {
      return { intent: 'task.complete', confidence: 0.9, slots: { query: context.lastTaskTitle } };
    }
    if ((m = bare.match(/^(?:mark|complete|finish|check off)\s+(.+?)(?:\s+(?:as\s+)?(?:done|complete|completed))?$/i)) ||
        (m = bare.match(/^i (?:finished|completed)\s+(.+)$/i))) {
      return { intent: 'task.complete', confidence: 0.92, slots: { query: cleanTitle(m[1]) } };
    }
    if ((m = bare.match(/^(?:delete|remove)\s+(?:the\s+)?(?:task|to-?do)\s+(.+)$/i))) {
      return { intent: 'task.delete', confidence: 0.95, slots: { query: cleanTitle(m[1]) } };
    }

    // 5. Reminders (including move/reschedule with anaphora)
    if (/^(?:show|list|what are)\s+(?:my\s+)?(?:pending\s+)?reminders?$/i.test(bare)) {
      return { intent: 'reminder.list', confidence: 0.97, slots: {} };
    }
    if ((m = bare.match(/^(?:move|reschedule|postpone|shift)\s+(?:that|the|my)?\s*(?:(.+?)\s+)?reminder\s+(?:to|for)\s+(.+)$/i))) {
      const when = extractDateTime(m[2], now);
      if (when.ambiguous === 'meridian') {
        return { intent: 'clarify', confidence: 0.9, slots: { question: `Is that ${when.ambiguousHour}:00 AM or ${when.ambiguousHour}:00 PM?` } };
      }
      if (!when.date && !when.at) {
        return { intent: 'clarify', confidence: 0.88, slots: { question: 'When should I move that reminder to?' } };
      }
      const query = cleanTitle(m[1] || '') || context.lastReminderLabel || '';
      return {
        intent: 'reminder.update',
        confidence: 0.94,
        slots: { query, reminderId: context.lastReminderId || '', date: when.date, time: when.time, hour: when.hour, minute: when.minute, at: when.at }
      };
    }
    if ((m = bare.match(/^(?:remind me(?:\s+to)?|set a reminder(?:\s+to)?)\s+(.+)$/i))) {
      const when = extractDateTime(m[1], now);
      if (when.ambiguous === 'meridian') {
        const label = cleanTitle(when.rest) || 'Reminder';
        return {
          intent: 'clarify',
          confidence: 0.91,
          slots: {
            question: `Is that ${when.ambiguousHour}:00 AM or ${when.ambiguousHour}:00 PM?`,
            pendingClarification: { intent: 'reminder.create', hour: when.ambiguousHour, label }
          }
        };
      }
      if (!when.at) {
        return { intent: 'clarify', confidence: 0.88, slots: { question: 'When should I remind you? (e.g., "in 20 minutes" or "tomorrow at 9am")' } };
      }
      const label = cleanTitle(when.rest) || 'Reminder';
      return { intent: 'reminder.create', confidence: 0.96, slots: { label, triggerAt: when.at, date: when.date, time: when.time } };
    }

    // 6. Goals
    if (/^(?:show|list|what are)\s+(?:my\s+)?(?:(?:current|active|open)\s+)?goals?$/i.test(bare) || /^my goals$/i.test(bare)) {
      return { intent: 'goal.list', confidence: 0.97, slots: {} };
    }
    if ((m = bare.match(/^(?:add|create|new|set)\s+(?:a\s+)?goal\s*:?\s*(.+)$/i))) {
      const when = extractDateTime(m[1], now);
      const title = cleanTitle(when.rest);
      if (!title) return { intent: 'clarify', confidence: 0.85, slots: { question: 'What goal would you like to add?' } };
      return { intent: 'goal.create', confidence: 0.95, slots: { title, targetDate: when.date || '' } };
    }
    if ((m = bare.match(/^(?:update|set)\s+goal\s+(.+?)\s+(?:to\s+)?(\d{1,3})\s*%$/i))) {
      return { intent: 'goal.progress', confidence: 0.95, slots: { query: cleanTitle(m[1]), progress: Math.min(100, Number(m[2])) } };
    }

    // 7. Habits
    if (/^(?:show|list|what are)\s+(?:my\s+)?habits?$/i.test(bare)) {
      return { intent: 'habit.list', confidence: 0.97, slots: {} };
    }
    if ((m = bare.match(/^(?:add|create|new)\s+(?:a\s+)?habit\s*:?\s*(.+)$/i))) {
      return { intent: 'habit.create', confidence: 0.95, slots: { title: cleanTitle(m[1]) } };
    }
    if ((m = bare.match(/^(?:i did|check in|log|complete)\s+(?:my\s+)?(.+?)(?:\s+habit)?$/i)) && /\bhabit\b/i.test(bare)) {
      return { intent: 'habit.checkin', confidence: 0.94, slots: { query: cleanTitle(m[1]) } };
    }

    // 8. Journal
    if ((m = bare.match(/^(?:journal|add (?:a )?journal entry(?: saying)?|log journal)\s*[:,-]?\s*(.+)$/i))) {
      return { intent: 'journal.add', confidence: 0.96, slots: { text: m[1].trim() } };
    }

    // 9. Study Mode
    if ((m = bare.match(/^(?:start|begin)\s+(?:a\s+)?(?:(\d+)\s*(?:min(?:ute)?s?|m)\s+)?study(?:\s+session)?(?:\s+(?:on|for)\s+(.+))?$/i))) {
      return { intent: 'study.start', confidence: 0.94, slots: { minutes: Number(m[1] || 25), subject: cleanTitle(m[2] || '') } };
    }
    if (/^(?:stop|end)\s+study(?:\s+session)?$/i.test(bare)) {
      return { intent: 'study.stop', confidence: 0.94, slots: {} };
    }

    // 10. Memory
    if ((m = bare.match(/^(?:remember(?:\s+that)?|don'?t forget(?:\s+that)?)\s*[,:]?\s*(.+)$/i)) && !/^remember\s+to\b/i.test(bare)) {
      return { intent: 'memory.remember', confidence: 0.96, slots: { content: m[1].trim() } };
    }
    if ((m = bare.match(/^(?:forget|delete memory(?: about)?)\s+(.+)$/i))) {
      return { intent: 'memory.forget', confidence: 0.94, slots: { query: cleanTitle(m[1]) } };
    }
    if (/^(?:what do you (?:know|remember) about me|show my memories|list memories)$/i.test(bare)) {
      return { intent: 'memory.list', confidence: 0.96, slots: {} };
    }

    // 11. Personal Q&A
    if (/^(?:who am i|what'?s my name|what is my name|do you remember .+|what do you remember about .+|what am i preparing for|how am i doing|what do i like|what are my preferences)$/i.test(bare)) {
      return { intent: 'personal.qa', confidence: 0.93, slots: { query: bare } };
    }

    // 12. Conversational fallback -> Tier 2 LLM or contextual synthesis (never triggers tools)
    return { intent: 'chat.general', confidence: 0.5, slots: { text: stripped } };
  }

  const api = { classify, extractDateTime };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Rumi2NLU = api;
})(typeof window !== 'undefined' ? window : globalThis);
