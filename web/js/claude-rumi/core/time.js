// Rumi 2.0 — natural-language time parsing and formatting.
// Pure functions, no DOM / Node built-ins, local-time semantics (the device timezone).
// `now` is always injected so every behaviour is testable and deterministic.

export const DAY_MS = 86400000;
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const NUM_WORDS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, fifteen: 15, twenty: 20, thirty: 30, forty: 40, 'forty five': 45, fortyfive: 45, sixty: 60, ninety: 90 };
const NUM_RE = '\\d+(?:\\.\\d+)?|a|an|one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty|forty five|forty|sixty|ninety';
const WD_RE = 'monday|tuesday|wednesday|thursday|friday|saturday|sunday';
const WD_SHORT_RE = 'mon|tues|tue|wed|thurs|thur|thu|fri|sat|sun';
const MONTH_RE = 'january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec';

const pad = (n) => String(n).padStart(2, '0');
export const startOfDay = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
export const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseYmd = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '')); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };
export const minutesOfDay = (d) => d.getHours() * 60 + d.getMinutes();

export function parseHM(s) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || ''));
  if (!m) return null;
  const h = +m[1], mi = +m[2];
  return h > 23 || mi > 59 ? null : h * 60 + mi;
}
export const formatHM = (mins) => `${pad(Math.floor(mins / 60) % 24)}:${pad(mins % 60)}`;

export function formatClock(d) {
  let h = d.getHours();
  const ap = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${pad(d.getMinutes())} ${ap}`;
}

export function formatWhen(date, now = new Date(), { withTime = true } = {}) {
  if (!date) return 'no time set';
  const d = new Date(date);
  const diffDays = Math.round((startOfDay(d) - startOfDay(now)) / DAY_MS);
  let day;
  if (diffDays === 0) day = 'today';
  else if (diffDays === 1) day = 'tomorrow';
  else if (diffDays === -1) day = 'yesterday';
  else if (diffDays > 1 && diffDays < 7) day = WEEKDAYS[d.getDay()].replace(/^./, (c) => c.toUpperCase());
  else day = `${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3).replace(/^./, (c) => c.toUpperCase())}${d.getFullYear() !== now.getFullYear() ? ' ' + d.getFullYear() : ''}`;
  return withTime ? `${day} at ${formatClock(d)}` : day;
}

export function formatDuration(minutes) {
  const m = Math.round(minutes);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}

/** Is `date` inside the quiet-hours window? Handles windows that wrap past midnight (e.g. 22:30 → 07:00). */
export function inQuietHours(date, quiet) {
  if (!quiet || quiet.enabled === false) return false;
  const s = parseHM(quiet.start), e = parseHM(quiet.end);
  if (s == null || e == null || s === e) return false;
  const m = minutesOfDay(new Date(date));
  return s < e ? m >= s && m < e : m >= s || m < e;
}

/** Next instant (>= from) at which quiet hours end. */
export function quietHoursEnd(from, quiet) {
  const e = parseHM(quiet?.end);
  if (e == null) return new Date(from);
  const d = startOfDay(from);
  d.setMinutes(e);
  if (d <= from) d.setDate(d.getDate() + 1);
  return d;
}

const numOf = (tok) => {
  const t = String(tok).toLowerCase();
  return /^\d/.test(t) ? parseFloat(t) : NUM_WORDS[t] ?? 1;
};

const PART_OF_DAY = { morning: 8 * 60, noon: 12 * 60, afternoon: 15 * 60, evening: 18 * 60, night: 21 * 60, tonight: 20 * 60, midnight: 0 };

/**
 * Extract a date/time (and recurrence) from free text.
 * Returns { date, hasTime, hasDate, recurrence, matched[], rest }.
 *  - date is null when no temporal expression was found.
 *  - hasTime=false means only a day was given; `date` then carries a 09:00 default.
 *  - rest is the text with all temporal phrases removed (for title cleaning).
 */
export function parseWhen(input, now = new Date()) {
  let text = ` ${String(input ?? '')} `;
  const out = { date: null, hasTime: false, hasDate: false, recurrence: null, matched: [], rest: '' };
  const take = (re) => {
    const m = re.exec(text);
    if (!m) return null;
    out.matched.push(m[0].trim());
    text = text.slice(0, m.index) + ' ' + text.slice(m.index + m[0].length);
    return m;
  };

  // 1. recurrence ("every day", "daily", "every monday", "every weekday")
  let rec = take(new RegExp(`\\b(?:every|each)\\s+(day|morning|afternoon|evening|night|weekday|weekend|${WD_RE})s?\\b`, 'i'));
  if (rec) {
    const w = rec[1].toLowerCase();
    if (w === 'weekday') out.recurrence = { freq: 'weekly', days: [1, 2, 3, 4, 5] };
    else if (w === 'weekend') out.recurrence = { freq: 'weekly', days: [0, 6] };
    else if (WEEKDAYS.includes(w)) out.recurrence = { freq: 'weekly', days: [WEEKDAYS.indexOf(w)] };
    else out.recurrence = { freq: 'daily', days: [0, 1, 2, 3, 4, 5, 6] };
    if (PART_OF_DAY[w] != null) out.partOfDay = w;
  } else if ((rec = take(/\b(daily|everyday|nightly)\b/i))) {
    out.recurrence = { freq: 'daily', days: [0, 1, 2, 3, 4, 5, 6] };
  }

  let base = null; // Date (midnight) when a day is known
  let minutes = null; // minutes-of-day when a time is known
  let abs = null; // absolute instant (relative durations)

  // 2. relative duration: "in 20 minutes", "in an hour", "after 2 hours"
  let m = take(new RegExp(`\\b(?:in|after)\\s+(?:about\\s+|around\\s+)?(half an hour|a couple of (?:hours|minutes)|(${NUM_RE})\\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?))\\b`, 'i'));
  if (m) {
    const whole = m[1].toLowerCase();
    let ms;
    if (whole === 'half an hour') ms = 30 * 60000;
    else if (whole.startsWith('a couple of')) ms = (whole.includes('hour') ? 2 * 3600000 : 2 * 60000);
    else {
      const n = numOf(m[2]);
      const u = m[3].toLowerCase();
      if (u.startsWith('s')) ms = n * 1000;
      else if (u.startsWith('mi')) ms = n * 60000;
      else if (u.startsWith('h')) ms = n * 3600000;
      else if (u.startsWith('d')) ms = n * DAY_MS;
      else ms = n * 7 * DAY_MS;
      if (u.startsWith('d') || u.startsWith('w')) {
        base = startOfDay(new Date(now.getTime() + ms));
        out.hasDate = true;
        ms = null;
      }
    }
    if (ms != null) { abs = new Date(now.getTime() + ms); out.hasDate = true; }
  }

  // 3. day words
  if (!abs && !base) {
    m = take(/\b(day after tomorrow|tomorrow|tomorow|tmrw|tmr|tonight|today)\b/i);
    if (m) {
      const w = m[1].toLowerCase();
      out.hasDate = true;
      if (w === 'day after tomorrow') base = addDays(startOfDay(now), 2);
      else if (w === 'today' || w === 'tonight') base = startOfDay(now);
      else base = addDays(startOfDay(now), 1);
      if (w === 'tonight') { out.partOfDay = 'tonight'; }
    }
  }
  if (!abs && !base) {
    m = take(new RegExp(`\\b(?:(this|next|coming|on)\\s+)?(${WD_RE})\\b`, 'i')) ||
      take(new RegExp(`\\b(this|next|coming|on)\\s+(${WD_SHORT_RE})\\b`, 'i'));
    if (m) {
      const key = m[2].toLowerCase();
      const idx = WEEKDAYS.findIndex((d) => d.startsWith(key.slice(0, 3)));
      let delta = (idx - now.getDay() + 7) % 7;
      if (delta === 0 && (m[1] || '').toLowerCase() === 'next') delta = 7;
      else if (delta === 0) delta = 0;
      if ((m[1] || '').toLowerCase() === 'next' && delta < 7 && delta > 0 && idx <= now.getDay()) delta += 0;
      base = addDays(startOfDay(now), delta);
      out.hasDate = true;
    }
  }
  if (!abs && !base) {
    m = take(/\bnext week\b/i);
    if (m) { base = addDays(startOfDay(now), 7); out.hasDate = true; }
    else if ((m = take(/\b(?:this )?weekend\b/i))) {
      base = addDays(startOfDay(now), (6 - now.getDay() + 7) % 7);
      out.hasDate = true;
    }
  }

  // 4. explicit calendar dates
  if (!abs && !base) {
    let dm = take(/\b(\d{4})-(\d{2})-(\d{2})\b/);
    if (dm) { base = new Date(+dm[1], +dm[2] - 1, +dm[3]); out.hasDate = true; }
    else if ((dm = take(new RegExp(`\\b(?:on\\s+)?(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTH_RE})\\b`, 'i')))) {
      base = resolveMonthDay(+dm[1], dm[2], now); out.hasDate = true;
    } else if ((dm = take(new RegExp(`\\b(?:on\\s+)?(${MONTH_RE})\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`, 'i')))) {
      base = resolveMonthDay(+dm[2], dm[1], now); out.hasDate = true;
    }
  }

  // 5. clock time
  if (!abs) {
    let hour = null, min = 0, mer = null;
    let tm = take(/\bat\s*([01]?\d|2[0-3])([0-5]\d)\b(?!\s*(?:am|pm|a\.m|p\.m))/i);
    if (tm && tm[1].length >= 1 && tm[0].replace(/\D/g, '').length === 4) { hour = +tm[1]; min = +tm[2]; mer = 'h24'; }
    else {
      if (tm) { text = ` ${tm[0]} ${text}`; out.matched.pop(); } // not military after all, restore
      tm = take(/(?:\b(?:at|by|around|@)\s*)?\b(\d{1,2}):(\d{2})\s*(a\.?m\.?|p\.?m\.?)?(?!\w)/i) ||
        take(/(?:\b(?:at|by|around|@)\s*)?\b(\d{1,2})\.(\d{2})\s*(a\.?m\.?|p\.?m\.?)(?!\w)/i);
      if (tm) { hour = +tm[1]; min = +tm[2]; mer = tm[3] ? tm[3][0].toLowerCase() : null; }
      else if ((tm = take(/(?:\b(?:at|by|around|@)\s*)?\b(\d{1,2})\s*(a\.?m\.?|p\.?m\.?)(?!\w)/i))) { hour = +tm[1]; min = 0; mer = tm[2][0].toLowerCase(); }
      else if ((tm = take(/\b(?:at|by|around|@)\s*(\d{1,2})\b(?!\s*(?:%|percent|minutes?|mins?|hours?|hrs?|days?|times?))/i))) { hour = +tm[1]; min = 0; mer = null; }
      else if ((tm = take(/\b(?:at\s+)?(noon|midday)\b/i))) { hour = 12; mer = 'h24'; }
      else if ((tm = take(/\b(?:at\s+)?midnight\b/i))) { hour = 0; mer = 'h24'; }
    }
    if (hour != null && hour <= 24 && min <= 59) {
      if (mer === 'a' || mer === 'p') {
        if (hour === 12) hour = mer === 'a' ? 0 : 12; else if (mer === 'p' && hour < 12) hour += 12;
        minutes = hour * 60 + min;
      } else if (mer === 'h24' || hour >= 13 || hour === 0) {
        minutes = (hour % 24) * 60 + min;
      } else {
        minutes = -(hour * 60 + min) - 1; // ambiguous 1..12, resolved below
      }
    }
  }

  // 6. part of day
  const pod = (take(/\b(?:this\s+)?(morning|afternoon|evening|night|noon)\b/i) || [])[1]?.toLowerCase() || out.partOfDay || null;
  if (pod) out.partOfDay = pod === 'tonight' ? 'night' : pod;

  // ---- resolve -----
  const dayHint = out.partOfDay;
  if (minutes != null && minutes < 0) {
    const raw = -minutes - 1; // hh*60+mm with hh in 1..12
    const h12 = Math.floor(raw / 60) % 12, mm = raw % 60;
    const am = h12 * 60 + mm, pm = (h12 + 12) * 60 + mm;
    if (dayHint === 'morning') minutes = am;
    else if (dayHint === 'afternoon' || dayHint === 'evening' || dayHint === 'night') minutes = pm;
    else {
      const baseDay = base ? new Date(base) : startOfDay(now);
      const cand = [am, pm].map((x) => { const d = new Date(baseDay); d.setMinutes(x); return { x, d }; });
      const future = cand.filter((c) => c.d > now);
      if (base && base > startOfDay(now)) minutes = h12 >= 7 && h12 <= 11 ? am : pm; // future day: sensible default
      else minutes = (future[0] || cand[0]).x;
    }
  }
  if (minutes == null && dayHint && PART_OF_DAY[dayHint] != null && (base || out.recurrence || out.hasDate)) {
    minutes = PART_OF_DAY[dayHint];
  }
  if (minutes == null && dayHint && !base && !out.recurrence && !abs) {
    minutes = PART_OF_DAY[dayHint];
    base = startOfDay(now);
  }

  if (abs) {
    out.date = abs; out.hasTime = true;
  } else if (base || minutes != null) {
    let d = base ? new Date(base) : startOfDay(now);
    if (minutes != null) {
      d.setMinutes(minutes);
      out.hasTime = true;
      if (!base && d <= now) d = addDays(d, 1); // bare "at 5pm" already passed today → tomorrow
      out.hasDate = true;
    } else {
      d.setHours(9, 0, 0, 0); // day only: default 09:00, hasTime stays false
    }
    out.date = d;
  }
  if (out.recurrence && minutes != null) out.recurrence.time = formatHM(((minutes % 1440) + 1440) % 1440);
  else if (out.recurrence && out.date && out.hasTime) out.recurrence.time = formatHM(minutesOfDay(out.date));
  out.rest = text.replace(/\s+/g, ' ').trim();
  return out;
}

function resolveMonthDay(day, monthTok, now) {
  const mi = MONTHS.findIndex((x) => x.startsWith(monthTok.toLowerCase().slice(0, 3)));
  let d = new Date(now.getFullYear(), mi, day);
  if (d < startOfDay(now)) d = new Date(now.getFullYear() + 1, mi, day);
  return d;
}

/** Next occurrence of a recurrence rule strictly after `after`. */
export function nextOccurrence(rec, after) {
  const mins = parseHM(rec?.time) ?? 9 * 60;
  const days = rec?.days?.length ? rec.days : [0, 1, 2, 3, 4, 5, 6];
  for (let i = 0; i < 8; i++) {
    const d = addDays(startOfDay(after), i);
    d.setMinutes(mins);
    if (days.includes(d.getDay()) && d > after) return d;
  }
  return null;
}
