/* Rumi deterministic intent parser.
 *
 * Runs BEFORE any LLM interpretation and does not depend on the model. It turns ordinary text
 * into one of a fixed set of intents. It never produces code, SQL or free-form tool names:
 * the result `type` is always a member of INTENT_TYPES. Anything it does not recognise is
 * { type: 'none' } and may be passed to the chat model as plain conversation.
 *
 * Dates use the device's local time (the WebView's zone). `now` is injectable for tests.
 */
(function () {
  'use strict';

  const INTENT_TYPES = Object.freeze([
    'memory.remember', 'memory.forget', 'memory.list', 'memory.search',
    'todo.create', 'todo.list', 'todo.complete', 'todo.update', 'todo.delete',
    'goal.create', 'goal.list', 'goal.progress',
    'habit.create', 'habit.checkin', 'habit.list',
    'journal.add',
    'reminder.create', 'reminder.list', 'reminder.cancel', 'reminder.snooze',
    'study.start', 'study.stop', 'study.schedule', 'study.status',
    'nudges.pause', 'nudges.resume', 'nudges.why',
    'ui.open_tasks', 'ui.open_memory', 'ui.help',
    'undo.last', 'clarify', 'none'
  ]);

  const pad = n => String(n).padStart(2, '0');
  const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const addDays = (d, n) => { const x = new Date(d.getTime()); x.setDate(x.getDate() + n); return x; };
  const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const NUM_WORDS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, fifteen: 15, twenty: 20, thirty: 30, forty: 40, 'forty-five': 45, sixty: 60 };
  const toNum = s => { const t = String(s || '').toLowerCase(); return NUM_WORDS[t] ?? (/^\d+(?:\.\d+)?$/.test(t) ? Number(t) : NaN); };

  /**
   * Extract a date/time expression. Returns:
   *  { date, time, at, relativeMinutes, rest, ambiguous } — `rest` is the text with the expression removed.
   */
  function parseWhen(input, now = new Date()) {
    let text = ' ' + String(input || '') + ' ';
    const out = { date: '', time: '', at: null, relativeMinutes: 0, rest: '', ambiguous: '' };
    const cut = re => { const m = text.match(re); if (m) text = text.replace(m[0], ' '); return m; };

    let m = cut(/\bin\s+(half an|half a|an?|\d+(?:\.\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty|forty-five|forty|sixty)\s*(minutes?|mins?|hours?|hrs?|days?)\b/i);
    if (m) {
      const half = /^half/i.test(m[1]);
      const n = half ? 0.5 : toNum(m[1]);
      const unit = /^d/i.test(m[2]) ? 1440 : /^h/i.test(m[2]) ? 60 : 1;
      if (Number.isFinite(n) && n > 0) {
        out.relativeMinutes = Math.round(n * unit);
        out.at = now.getTime() + out.relativeMinutes * 60000;
        const d = new Date(out.at); out.date = ymd(d); out.time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
        out.rest = text.replace(/\s+/g, ' ').trim();
        return out;
      }
    }

    let date = null, defaultTime = '';
    if ((m = cut(/\b(\d{4}-\d{2}-\d{2})\b/))) date = m[1];
    else if ((m = cut(/\btomorrow\b/i))) date = ymd(addDays(now, 1));
    else if ((m = cut(/\btonight\b/i))) { date = ymd(now); defaultTime = '20:00'; }
    else if ((m = cut(/\bthis (morning|afternoon|evening)\b/i))) { date = ymd(now); defaultTime = { morning: '09:00', afternoon: '15:00', evening: '18:00' }[m[1].toLowerCase()]; }
    else if ((m = cut(/\btoday\b/i))) date = ymd(now);
    else if ((m = cut(/\b(?:on\s+|next\s+|this\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i))) {
      const target = WEEKDAYS.indexOf(m[1].toLowerCase());
      let diff = (target - now.getDay() + 7) % 7; if (diff === 0) diff = 7;
      date = ymd(addDays(now, diff));
    }
    if ((m = cut(/\b(morning|afternoon|evening)\b/i)) && !defaultTime) defaultTime = { morning: '09:00', afternoon: '15:00', evening: '18:00' }[m[1].toLowerCase()];

    let time = '';
    if ((m = cut(/\b(?:at\s+)?(noon|midday)\b/i))) time = '12:00';
    else if ((m = cut(/\b(?:at\s+)?midnight\b/i))) time = '00:00';
    else if ((m = cut(/\b(?:at\s+)?(\d{1,2})(?::([0-5]\d))?\s*(a\.?m\.?|p\.?m\.?)(?=\W|$)/i))) {
      let h = Number(m[1]); const mi = Number(m[2] || 0), pm = /^p/i.test(m[3]);
      if (h < 1 || h > 12) return { ...out, ambiguous: 'bad_time', rest: text.replace(/\s+/g, ' ').trim() };
      if (pm && h < 12) h += 12; if (!pm && h === 12) h = 0;
      time = `${pad(h)}:${pad(mi)}`;
    } else if ((m = cut(/\b(?:at\s+)?([01]?\d|2[0-3]):([0-5]\d)\b/))) time = `${pad(Number(m[1]))}:${m[2]}`;
    else if ((m = cut(/\bat\s+(\d{1,2})\b(?!\s*(?:min|hour|day|%))/i))) {
      return { ...out, date: date || '', ambiguous: 'meridian', rest: text.replace(/\s+/g, ' ').trim() };
    }
    if (!time && defaultTime && (date || defaultTime)) time = defaultTime;

    if (time && !date) {
      const [h, mi] = time.split(':').map(Number);
      const candidate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, mi);
      date = ymd(candidate.getTime() > now.getTime() ? now : addDays(now, 1));
    }
    out.date = date || ''; out.time = time;
    if (out.date && out.time) {
      const [y, mo, d] = out.date.split('-').map(Number), [h, mi] = out.time.split(':').map(Number);
      out.at = new Date(y, mo - 1, d, h, mi).getTime();
    }
    out.rest = text.replace(/\s+/g, ' ').trim();
    return out;
  }

  const clean = s => String(s || '').replace(/\s+/g, ' ').replace(/^[\s,:;\-–]+|[\s,.:;!?\-–]+$/g, '').replace(/^(?:to|that|about)\s+/i, '').trim();
  const mk = (type, args = {}, extra = {}) => ({ type, args, source: 'rule', ...extra });
  const clarify = question => ({ type: 'clarify', args: { question }, source: 'rule' });

  function parse(raw, now = new Date()) {
    const original = String(raw || '').trim();
    if (!original) return mk('none');
    if (original.length > 600) return mk('none', { reason: 'too_long' });
    let t = original.replace(/^(?:hey\s+|hi\s+|ok(?:ay)?\s+)?rumi[,!:]?\s+/i, '').replace(/^please\s+/i, '').trim();
    const bare = t.replace(/[.!?]+$/g, '').trim();
    let m;

    if (/^(undo|undo (?:that|it|last|the last(?: one)?)|revert that)$/i.test(bare)) return mk('undo.last');
    if (/^(help|what can you do|what can i say)$/i.test(bare)) return mk('ui.help');

    // ---- nudges ---------------------------------------------------------------
    if (/^(?:why (?:did you|was that)|why (?:the|that) nudge|why did you (?:message|nudge|ping) me)\b/i.test(bare)) return mk('nudges.why');
    if ((m = bare.match(/^(?:stop|pause|mute|snooze|silence)\s+(?:the\s+)?(?:nudges?|reminders? from you|distraction (?:nudges?|alerts?)|your nudges?)(?:\s+(?:for|until)\s+(.+))?$/i))) {
      const rest = m[1] || ''; let minutes = 0;
      const dm = rest.match(/(\d+|an?|one|two|three)\s*(hours?|hrs?|minutes?|mins?)/i);
      if (dm) minutes = toNum(dm[1]) * (/^h/i.test(dm[2]) ? 60 : 1);
      else if (/tomorrow/i.test(rest)) minutes = 24 * 60;
      return mk('nudges.pause', { minutes: minutes || 60 });
    }
    if (/^(?:resume|unpause|turn on|start)\s+(?:the\s+)?(?:nudges?|your nudges?)$/i.test(bare)) return mk('nudges.resume');

    // ---- study -----------------------------------------------------------------
    if (/^(?:stop|end|finish|cancel)\s+(?:my\s+|the\s+)?(?:study|focus)(?:\s+(?:session|mode|timer))?$/i.test(bare)) return mk('study.stop');
    if (/^(?:am i studying|study status|how(?:'s| is) my (?:study|focus)(?: session)?)\??$/i.test(bare)) return mk('study.status');
    if ((m = bare.match(/^(?:let'?s\s+|i want to\s+|time to\s+)?(?:start|begin|begin a|start a|open)\s+(?:a\s+|my\s+|the\s+)?(?:(\d+)[- ]?(?:min(?:ute)?s?|m)\s+)?(?:study|focus)(?:\s+(?:session|mode|timer))?(?:\s+(?:for|of)\s+(\d+)\s*(?:min(?:ute)?s?|m|hours?|h)?)?(?:\s+(?:on|for)\s+(.+))?$/i))) {
      let minutes = Number(m[1] || m[2] || 25); if (/hour|h\b/i.test(bare.slice(-8)) && minutes <= 8) minutes *= 60;
      return mk('study.start', { minutes: Math.max(5, Math.min(180, minutes)), subject: clean(m[3] || '') });
    }
    if ((m = bare.match(/^(?:let'?s )?study\s+(?:for\s+)?(\d+)\s*(min(?:ute)?s?|hours?|h)\b(?:\s+(?:on|for)\s+(.+))?$/i))) {
      const n = Number(m[1]) * (/^h/i.test(m[2]) ? 60 : 1);
      return mk('study.start', { minutes: Math.max(5, Math.min(180, n)), subject: clean(m[3] || '') });
    }
    if ((m = bare.match(/^(?:schedule|plan|book)\s+(?:a\s+)?(?:study|focus)(?:\s+(?:session|block|time))?\s*(?:for|on)?\s*(.*)$/i))) {
      const when = parseWhen(m[1], now);
      if (when.ambiguous === 'meridian') return clarify('Is that AM or PM?');
      if (!when.at) return clarify('When should I schedule that study block? For example “tomorrow at 6 pm”.');
      const dur = when.rest.match(/\bfor\s+(\d+)\s*(min(?:ute)?s?|hours?|h)\b/i);
      const minutes = dur ? Number(dur[1]) * (/^h/i.test(dur[2]) ? 60 : 1) : 45;
      const subject = clean(when.rest.replace(/\bfor\s+\d+\s*(?:min(?:ute)?s?|hours?|h)\b/i, '').replace(/\b(?:on|about)\b/i, ''));
      return mk('study.schedule', { date: when.date, time: when.time, at: when.at, minutes: Math.min(240, minutes), subject });
    }

    // ---- memory ------------------------------------------------------------------
    if ((m = t.match(/^(?:remember|keep in mind|make a note|don'?t forget)(?:\s+that|\s+this)?[,:\s]+(.{3,})$/i)) && !/^remember\s+(?:to|me to)\b/i.test(t)) {
      return mk('memory.remember', { text: clean(m[1]) });
    }
    if ((m = bare.match(/^(?:forget|stop remembering|delete (?:the )?memory(?: about| of)?|remove (?:the )?memory(?: about| of)?)\s+(?:that\s+|about\s+)?(.{2,})$/i))) return mk('memory.forget', { query: clean(m[1]) });
    if (/^(?:what do you (?:know|remember) about me|show (?:me )?(?:my )?memor(?:y|ies)|list (?:my )?memor(?:y|ies)|what do you remember)$/i.test(bare)) return mk('memory.list');
    if ((m = bare.match(/^what do you (?:know|remember) about\s+(.+)$/i)) || (m = bare.match(/^(?:search|find) (?:my )?memor(?:y|ies)\s+(?:for|about)\s+(.+)$/i))) return mk('memory.search', { query: clean(m[1]) });
    if (/^(?:open|show) (?:my )?memor(?:y|ies)(?: manager| page)?$/i.test(bare)) return mk('ui.open_memory');

    // ---- journal ------------------------------------------------------------------
    if ((m = t.match(/^(?:journal|dear journal)[:,\s]+(.{3,})$/i)) || (m = t.match(/^(?:write|add|put)\s+(?:this\s+)?(?:in|to|into)\s+(?:my\s+)?journal[:,\s]+(.{3,})$/i)) || (m = t.match(/^(?:add|write|make|create)\s+(?:a\s+)?journal\s+(?:entry|note)(?:\s+(?:saying|that|about))?[:,\s]+(.{3,})$/i))) {
      return mk('journal.add', { text: m[1].trim().slice(0, 4000) });
    }

    // ---- reminders ----------------------------------------------------------------
    if (/^(?:show|list|what are|what'?s)\s+(?:my\s+|all\s+)?(?:upcoming\s+)?reminders?\??$/i.test(bare)) return mk('reminder.list');
    if ((m = bare.match(/^(?:cancel|delete|remove|clear)\s+(?:my\s+|the\s+)?reminder(?:\s+(?:to|about|for))?\s+(.{2,})$/i))) return mk('reminder.cancel', { query: clean(m[1]) });
    if ((m = bare.match(/^snooze(?:\s+(?:that|this|the reminder|my reminder|it))?(?:\s+(?:for|by)\s+(\d+|an?|one|five|ten|fifteen|thirty)\s*(min(?:ute)?s?|hours?|hrs?))?$/i))) {
      const n = m[1] ? toNum(m[1]) : 10; return mk('reminder.snooze', { minutes: Math.max(1, Math.min(720, n * (m[2] && /^h/i.test(m[2]) ? 60 : 1))) });
    }
    // "set alarm for 7:20 am" reached the model on device, which asked for
    // list_reminders and then said nothing. An alarm is a reminder with a time;
    // the deterministic engine owns it, exactly as it owns "remind me".
    if ((m = bare.match(/^(?:set|add|put)\s+(?:an?\s+)?alarm\s+(?:for|at)\s+(.+)$/i))) {
      const rest = clean(m[1]);
      const when = parseWhen(rest, now);
      const title = 'Alarm' + (when.at ? '' : ': ' + rest);
      if (!when.at) return clarify('When should the alarm go off? For example “set alarm for 7:20 am”.');
      return mk('reminder.create', { title, date: when.date, time: when.time, at: when.at, kind: 'task' });
    }
    if ((m = bare.match(/^(?:wake me|wake me up)\s+(?:at|by|before)\s+(.+)$/i))) {
      const when = parseWhen(clean(m[1]), now);
      if (!when.at) return clarify('When should I wake you? For example “wake me at 6:30 am”.');
      return mk('reminder.create', { title: 'Wake up', date: when.date, time: when.time, at: when.at, kind: 'task' });
    }
    if ((m = bare.match(/^(?:set\s+(?:a\s+)?reminder|remind me|reminder)\s*(?:to|about|that|for)?\s*(.*)$/i))) {
      const when = parseWhen(m[1], now);
      if (when.ambiguous === 'meridian') return clarify('Is that AM or PM?');
      if (when.ambiguous === 'bad_time') return clarify('What time did you mean? Use a time like 7 PM or 19:30.');
      const title = clean(when.rest.replace(/\b(?:at|on|by)\s*$/i, ''));
      if (!title) return clarify('What should I remind you about?');
      if (!when.at) return clarify(`When should I remind you to ${title}? For example “in 20 minutes” or “tomorrow at 6 pm”.`);
      if (when.at < now.getTime() - 60000) return clarify('That time has already passed. When should I remind you?');
      return mk('reminder.create', { title: title.slice(0, 140), at: when.at, date: when.date, time: when.time });
    }

    // ---- goals --------------------------------------------------------------------
    if (/^(?:show|list|how are)\s+(?:my\s+)?goals(?:\s+doing)?\??$|^my goals$/i.test(bare)) return mk('goal.list');
    if ((m = bare.match(/^(?:update|set|mark)\s+(?:my\s+)?goal\s+(.+?)\s+(?:to|at|is)\s+(\d{1,3})\s*%(?:\s+(?:done|complete))?$/i))) return mk('goal.progress', { query: clean(m[1]), progress: Math.max(0, Math.min(100, Number(m[2]))) });
    if ((m = bare.match(/^(?:add|create|set|make|new)\s+(?:a\s+|my\s+)?(?:new\s+)?goal(?:\s+(?:to|of|:))?\s*[:\s]\s*(.{3,})$/i)) || (m = bare.match(/^my goal is\s+(?:to\s+)?(.{3,})$/i)) || (m = bare.match(/^i (?:want|aim) to\s+(.{6,})\s+(?:this|by)\s+(?:year|month|week|semester|summer|\d{4})/i))) {
      const when = parseWhen(m[1], now);
      return mk('goal.create', { title: clean(when.rest.replace(/\s+(?:by|before|until|on)\s*$/i, '')).slice(0, 140), targetDate: when.date || '' });
    }

    // ---- habits -------------------------------------------------------------------
    if (/^(?:show|list)\s+(?:my\s+)?habits$|^my habits$/i.test(bare)) return mk('habit.list');
    if ((m = bare.match(/^(?:i\s+(?:did|completed|finished|checked in)|check in|log|tick|mark)\s+(?:my\s+)?(?:habit\s+)?(.+?)\s+habit(?:\s+(?:today|done))?$/i)) || (m = bare.match(/^(?:check in|log|tick off|mark)\s+(?:my\s+)?habit\s+(.+?)(?:\s+(?:today|done|as done))?$/i)) || (m = bare.match(/^i (?:did|completed|finished) my\s+(.+?)\s+(?:routine|habit)\s*(?:today)?$/i))) {
      return mk('habit.checkin', { query: clean(m[1]) });
    }
    if ((m = bare.match(/^(?:add|create|start|begin|new)\s+(?:a\s+|my\s+)?(?:new\s+)?habit(?:\s+(?:of|to|:))?\s*[:\s]\s*(.{3,})$/i)) || (m = bare.match(/^(?:track|help me build)\s+(.{3,}?)\s+(?:every day|daily)$/i))) {
      return mk('habit.create', { title: clean(m[1].replace(/\b(?:every day|daily)\b/i, '')).slice(0, 80) });
    }

    // ---- tasks --------------------------------------------------------------------
    if (/^(?:open|show me)\s+(?:my\s+)?(?:tasks|to-?dos?|todo list)$/i.test(bare)) return mk('ui.open_tasks');
    if (/^(?:show|list|see|view|read(?: out)?|display|what are|what'?s on)\s+(?:me\s+)?(?:all\s+of\s+|all\s+|my\s+|the\s+)*(?:open\s+|pending\s+|active\s+|unfinished\s+|remaining\s+|incomplete\s+)*(?:tasks?|to-?dos?|todo lists?|lists?|things to do)\??$|^(?:what'?s next|what do i have(?: to do)?(?: today)?)\??$|^(?:my tasks|tasks due (?:today|tomorrow))$/i.test(bare)) {
      return mk('todo.list', { scope: /tomorrow/i.test(bare) ? 'tomorrow' : /today/i.test(bare) ? 'today' : /next/i.test(bare) ? 'next' : 'open' });
    }
    // Typos are normal on a phone: "makr hi todo as complete" is a request,
    // not noise. The verb set tolerates the common slips; the action engine
    // still confirms every completion, so a misparse costs one tap, not data.
    if ((m = bare.match(/^(?:mark|makr|marke|markk|set|put)\s+(.+?)\s+(?:as\s+)?(?:done|complete|completed|complet|finished|finshed)$/i)) || (m = bare.match(/^(?:complete|compleat|complet|finish|finsh|tick off|check off|close(?: out)?)\s+(?:my\s+|the\s+|a\s+)?(?:task\s+|to-?do\s+)?(.{2,})$/i)) || (m = bare.match(/^i(?:'ve| have)?\s+(?:just\s+)?(?:finished|completed|done)\s+(.{2,})$/i))) {
      return mk('todo.complete', { query: clean(m[1].replace(/^(?:my|the)\s+(?:task\s+)?/i, '')) });
    }
    if ((m = bare.match(/^(?:delete|remove|trash)\s+(?:my\s+|the\s+)?(?:task|to-?do)\s+(.{2,})$/i))) return mk('todo.delete', { query: clean(m[1]) });
    if ((m = bare.match(/^(?:move|postpone|push|reschedule|snooze)\s+(?:my\s+|the\s+)?(?:task\s+)?(.+?)\s+(?:to|until|till|for)\s+(.+)$/i))) {
      const when = parseWhen(m[2], now);
      if (when.ambiguous === 'meridian') return clarify('Is that AM or PM?');
      if (!when.date) return clarify('Which day should I move it to? For example “tomorrow” or “Friday at 5 pm”.');
      return mk('todo.update', { query: clean(m[1]), due: when.date, dueTime: when.time });
    }
    if ((m = bare.match(/^(?:add|create|new)\s+(?:a\s+)?(?:new\s+)?(?:task|to-?do)(?:\s+(?:to|for|:))?\s*[:\s]?\s*(.{2,})$/i)) || (m = bare.match(/^(?:add)\s+(.{2,}?)\s+(?:to|on)\s+(?:my\s+)?(?:tasks|to-?do(?: list)?)$/i)) || (m = bare.match(/^(?:i need to|i have to|i must|i should|don'?t let me forget to)\s+(.{3,})$/i))) {
      const when = parseWhen(m[1], now);
      if (when.ambiguous === 'meridian') return clarify('Is that AM or PM?');
      if (when.ambiguous === 'bad_time') return clarify('What time did you mean? Use a time like 10 AM or 2:30 PM.');
      let title = when.rest; let priority = 'none';
      if (/\b(high priority|urgent|important)\b/i.test(title)) { priority = 'high'; title = title.replace(/\b(high priority|urgent|important)\b/ig, ' '); }
      else if (/\blow priority\b/i.test(title)) { priority = 'low'; title = title.replace(/\blow priority\b/ig, ' '); }
      const dur = title.match(/\bfor\s+(\d+)\s*(min(?:ute)?s?|hours?|hrs?)\b/i); let duration = 0;
      if (dur) { duration = Math.min(1440, Number(dur[1]) * (/^h/i.test(dur[2]) ? 60 : 1)); title = title.replace(dur[0], ' '); }
      title = clean(title);
      if (!title) return clarify('What should the task be called?');
      return mk('todo.create', { title: title.slice(0, 140), due: when.date, dueTime: when.time, priority, duration });
    }
    return mk('none');
  }

  const api = { INTENT_TYPES, parse, parseWhen };
  if (typeof window !== 'undefined') window.RumiIntents = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
