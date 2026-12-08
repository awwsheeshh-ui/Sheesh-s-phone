// Rumi 2.0 — proactive companion: nudge policy, checkpoint planning, bubble expressions.
//
// Background model: the AI model is NEVER running in the background. JS (when the app is open)
// computes a plan of checkpoints with pre-rendered text. Native code (AlarmManager) wakes at each
// checkpoint, re-checks cheap conditions against rumi2.db (is the task still open? quiet hours? cooldown?)
// and shows the bubble/notification. The same policy function runs in-app for live nudges.

import { addDays, formatHM, inQuietHours, parseHM, quietHoursEnd, startOfDay, ymd } from './time.js';

export const DEFAULT_COMPANION_SETTINGS = {
  enabled: true, bubble: true,
  quiet: { enabled: true, start: '22:30', end: '07:00' },
  minGapMinutes: 90, maxPerDay: 5,
  cooldowns: { overdue: 240, habit: 360, study: 180, report: 1380, morning: 1380, unfinished: 240, inactivity: 720 },
  morningTime: '08:30', studyTime: '17:00', reportTime: '21:00', studyGoalMinutes: 60,
  snoozedUntil: 0
};

export const EXPRESSIONS = ['idle', 'happy', 'thinking', 'speaking', 'sleepy', 'concerned', 'celebrate', 'curious'];

const pick = (list, seed) => list[Math.abs(seed) % list.length];
const daySeed = (d) => d.getFullYear() * 400 + d.getMonth() * 31 + d.getDate();

export function mergeSettings(s) {
  return { ...DEFAULT_COMPANION_SETTINGS, ...(s || {}), quiet: { ...DEFAULT_COMPANION_SETTINGS.quiet, ...(s?.quiet || {}) }, cooldowns: { ...DEFAULT_COMPANION_SETTINGS.cooldowns, ...(s?.cooldowns || {}) } };
}

/**
 * Decide whether to nudge right now.
 * ctx: { now, settings, state:{lastNudgeAt, date, countToday, lastByRule}, tasks, habits, daily, studyActive, lastInteractionAt, name }
 * returns { nudge|null, suppressed: null|'disabled'|'snoozed'|'quiet_hours'|'min_gap'|'daily_cap'|'nothing_to_say' }
 */
export function evaluateNudge(ctx) {
  const now = ctx.now || new Date();
  const s = mergeSettings(ctx.settings);
  const st = ctx.state || {};
  const nowMs = now.getTime();
  if (!s.enabled) return { nudge: null, suppressed: 'disabled' };
  if (s.snoozedUntil && nowMs < s.snoozedUntil) return { nudge: null, suppressed: 'snoozed' };
  if (inQuietHours(now, s.quiet)) return { nudge: null, suppressed: 'quiet_hours' };
  if (st.lastNudgeAt && nowMs - st.lastNudgeAt < s.minGapMinutes * 60000) return { nudge: null, suppressed: 'min_gap' };
  const countToday = st.date === ymd(now) ? st.countToday || 0 : 0;
  if (countToday >= s.maxPerDay) return { nudge: null, suppressed: 'daily_cap' };

  const name = ctx.name ? `, ${ctx.name}` : '';
  const seed = daySeed(now);
  const candidates = [];
  const cool = (rule) => !(st.lastByRule?.[rule] && nowMs - st.lastByRule[rule] < s.cooldowns[rule] * 60000);
  const hm = now.getHours() * 60 + now.getMinutes();
  const tasks = (ctx.tasks || []).filter((t) => t.status !== 'done');
  const overdue = tasks.filter((t) => t.overdue);
  const habits = ctx.habits || [];

  if (overdue.length && cool('overdue')) {
    const t = overdue[0];
    candidates.push({ rule: 'overdue', priority: 80, expression: 'concerned',
      text: overdue.length === 1 ? pick([`"${t.title}" is past due${name}. Want to finish it or move it?`, `Quick check${name}: "${t.title}" slipped past its time. Still on?`], seed) : `${overdue.length} tasks are overdue${name}, starting with "${t.title}". Shall we tackle one?`,
      actions: [{ id: 'done', label: 'Done ✓', taskId: t.id }, { id: 'snooze', label: 'Later', minutes: 60 }, { id: 'open', label: 'Open Rumi' }] });
  }
  const missed = habits.filter((h) => h.scheduledToday && !h.doneToday && (h.time ? hm >= parseHM(h.time) + 60 : hm >= 20 * 60));
  if (missed.length && cool('habit')) {
    const h = missed[0];
    candidates.push({ rule: 'habit', priority: 70, expression: 'curious',
      text: h.streak >= 3 ? `Your ${h.title} streak is ${h.streak} days${name}. Don't let today break it!` : `You haven't logged "${h.title}" yet today${name}. Done it already?`,
      actions: [{ id: 'habit', label: 'Did it ✓', habitId: h.id }, { id: 'snooze', label: 'Later', minutes: 90 }, { id: 'open', label: 'Open Rumi' }] });
  }
  const studyAt = parseHM(s.studyTime) ?? 17 * 60;
  const studied = ctx.daily?.studyMinutes || 0;
  if (!ctx.studyActive && hm >= studyAt && hm < 21 * 60 && studied < s.studyGoalMinutes && cool('study')) {
    candidates.push({ rule: 'study', priority: 60, expression: 'happy',
      text: studied ? `You've studied ${studied} min today${name} — ${s.studyGoalMinutes - studied} more hits your goal. Start a session?` : pick([`Study time${name}! Even 25 focused minutes counts.`, `It's ${formatHM(studyAt)} — your study window${name}. Want to start?`], seed),
      actions: [{ id: 'study', label: 'Start study' }, { id: 'snooze', label: 'Later', minutes: 60 }, { id: 'open', label: 'Open Rumi' }] });
  }
  const dueToday = tasks.filter((t) => !t.overdue && t.due && new Date(t.due) < addDays(startOfDay(now), 1));
  if (hm >= 18 * 60 && dueToday.length >= 2 && cool('unfinished')) {
    candidates.push({ rule: 'unfinished', priority: 55, expression: 'concerned', text: `${dueToday.length} tasks still due today${name}. Pick the easiest one first?`, actions: [{ id: 'open', label: 'Open Rumi' }, { id: 'snooze', label: 'Later', minutes: 90 }] });
  }
  const reportAt = parseHM(s.reportTime) ?? 21 * 60;
  if (hm >= reportAt && hm < 22 * 60 + 30 && cool('report')) {
    candidates.push({ rule: 'report', priority: 50, expression: 'happy', text: `Your day in review is ready${name}. Tap to see how it went.`, actions: [{ id: 'report', label: 'View report' }, { id: 'dismiss', label: 'Dismiss' }] });
  }
  const morningAt = parseHM(s.morningTime) ?? 8 * 60 + 30;
  if (hm >= morningAt && hm < 11 * 60 && tasks.length && cool('morning')) {
    candidates.push({ rule: 'morning', priority: 40, expression: 'happy', text: `Good morning${name}! You have ${tasks.length} open task${tasks.length === 1 ? '' : 's'} — first up: "${tasks[0].title}".`, actions: [{ id: 'open', label: 'Plan my day' }, { id: 'dismiss', label: 'Dismiss' }] });
  }
  if (ctx.lastInteractionAt && nowMs - ctx.lastInteractionAt > 24 * 3600000 && cool('inactivity')) {
    candidates.push({ rule: 'inactivity', priority: 20, expression: 'curious', text: `Haven't heard from you in a while${name}. How are you doing?`, actions: [{ id: 'open', label: 'Chat' }, { id: 'dismiss', label: 'Dismiss' }] });
  }
  if (!candidates.length) return { nudge: null, suppressed: 'nothing_to_say' };
  candidates.sort((a, b) => b.priority - a.priority);
  return { nudge: candidates[0], suppressed: null };
}

/** State transition after a nudge was actually shown. */
export function recordNudge(state, nudge, now) {
  const date = ymd(now);
  const sameDay = state?.date === date;
  return { ...(state || {}), lastNudgeAt: now.getTime(), date, countToday: (sameDay ? state.countToday || 0 : 0) + 1, lastByRule: { ...(state?.lastByRule || {}), [nudge.rule]: now.getTime() } };
}

/**
 * Pre-compute the next `horizonHours` of checkpoints for the native scheduler. Text is rendered now,
 * so firing needs no model and no JS. `skipIf` lets native drop a checkpoint whose reason has gone away.
 */
export function planCheckpoints({ now = new Date(), settings, tasks = [], habits = [], name = '', horizonHours = 48 }) {
  const s = mergeSettings(settings);
  const end = now.getTime() + horizonHours * 3600000;
  const out = [];
  const add = (cp) => { if (cp.at > now.getTime() + 30000 && cp.at <= end) out.push({ expression: 'happy', cooldownMinutes: s.cooldowns[cp.rule] ?? 60, ...cp }); };
  const nm = name ? `, ${name}` : '';
  for (const t of tasks.filter((x) => x.status === 'open' && x.due)) {
    const d = new Date(t.due);
    const at = t.hasTime ? d.getTime() + 30 * 60000 : addDays(startOfDay(d), 1).getTime() + 9 * 3600000;
    add({ id: `cp_overdue_${t.id}`, rule: 'overdue', at, expression: 'concerned', text: `"${t.title}" is past due${nm}. Still on it?`, skipIf: [{ collection: 'tasks', id: t.id, field: 'status', equals: 'done' }], actions: [{ id: 'done', label: 'Done ✓', taskId: t.id }, { id: 'snooze', label: 'Later', minutes: 60 }, { id: 'open', label: 'Open Rumi' }], priority: 80 });
  }
  for (let i = 0; i <= Math.ceil(horizonHours / 24); i++) {
    const day = addDays(startOfDay(now), i);
    const date = ymd(day);
    const at = (hmStr, fallback) => { const x = new Date(day); x.setMinutes(parseHM(hmStr) ?? fallback); return x.getTime(); };
    for (const h of habits.filter((x) => !x.archived && (x.days?.length ? x.days : [0, 1, 2, 3, 4, 5, 6]).includes(day.getDay()))) {
      const when = h.time ? at(h.time, 0) + 60 * 60000 : at('20:00', 1200);
      add({ id: `cp_habit_${h.id}_${date}`, rule: 'habit', at: when, expression: 'curious', text: h.streak >= 3 ? `Your ${h.title} streak is ${h.streak} days${nm} — keep it alive!` : `Did you get to "${h.title}" today${nm}?`, skipIf: [{ collection: 'habits', id: h.id, field: 'lastDoneDate', equals: date }], actions: [{ id: 'habit', label: 'Did it ✓', habitId: h.id }, { id: 'snooze', label: 'Later', minutes: 90 }, { id: 'open', label: 'Open Rumi' }], priority: 70 });
    }
    add({ id: `cp_study_${date}`, rule: 'study', at: at(s.studyTime, 1020), expression: 'happy', text: `Study time${nm}! Even 25 focused minutes counts.`, skipIf: [{ collection: 'daily', id: date, field: 'studyMet', equals: true }], actions: [{ id: 'study', label: 'Start study' }, { id: 'snooze', label: 'Later', minutes: 60 }, { id: 'open', label: 'Open Rumi' }], priority: 60 });
    add({ id: `cp_morning_${date}`, rule: 'morning', at: at(s.morningTime, 510), text: `Good morning${nm}! Tap to plan your day.`, actions: [{ id: 'open', label: 'Plan my day' }, { id: 'dismiss', label: 'Dismiss' }], priority: 40 });
    add({ id: `cp_report_${date}`, rule: 'report', at: at(s.reportTime, 1260), text: `Your day in review is ready${nm}.`, actions: [{ id: 'report', label: 'View report' }, { id: 'dismiss', label: 'Dismiss' }], priority: 50 });
  }
  return out.sort((a, b) => a.at - b.at).slice(0, 120);
}

/** Map what just happened to a bubble expression. */
export function expressionFor({ intent = '', ok = true, kind = '' } = {}) {
  if (!ok) return 'concerned';
  if (/^done\.mark|habit|goal\.progress/.test(intent) && kind === 'completed') return 'celebrate';
  if (/^chat\.thanks|chat\.greeting/.test(intent)) return 'happy';
  if (/^chat\.feeling/.test(intent)) return 'concerned';
  if (/^memory\.recall|memory\.list/.test(intent)) return 'curious';
  if (/^companion\.quiet/.test(intent)) return 'sleepy';
  if (/^(task|reminder|alarm|goal|habit|journal|memory)\./.test(intent)) return 'happy';
  return 'idle';
}

export function quietUntil(now, settings) { return inQuietHours(now, mergeSettings(settings).quiet) ? quietHoursEnd(now, mergeSettings(settings).quiet) : null; }
