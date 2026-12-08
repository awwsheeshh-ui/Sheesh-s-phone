// Rumi 2.0 — personal-management domain: tasks, goals, habits, journal, study sessions,
// reminders/alarms (with schedule verification) and the daily report.
// Rumi 2.0 owns this data in its own store. Host apps (To-Do, Goals, Journal) are reached only
// through the documented HostBridge in host.js — never by touching their storage.

import { Collection, makeId } from './storage.js';
import { tokenize } from './memory.js';
import { addDays, formatDuration, formatWhen, nextOccurrence, startOfDay, ymd, parseHM, minutesOfDay } from './time.js';

const PRIORITY_RANK = { high: 0, medium: 1, none: 2, low: 3 };

/** Fuzzy lookup used by "mark X done", "delete the X task"... Returns best match + ambiguity info. */
export function fuzzyFind(items, query, textOf = (x) => x.title) {
  const q = String(query || '').trim();
  if (!q) return { best: null, score: 0, candidates: [] };
  const qt = new Set(tokenize(q));
  const ql = q.toLowerCase();
  const scored = items.map((item) => {
    const text = String(textOf(item) || '');
    const tl = text.toLowerCase();
    const tt = new Set(tokenize(text));
    let inter = 0; qt.forEach((t) => { if (tt.has(t) || [...tt].some((x) => x.length > 3 && (x.startsWith(t) || t.startsWith(x)))) inter++; });
    let score = qt.size ? inter / Math.max(qt.size, 1) * 0.8 + (tt.size ? inter / tt.size * 0.2 : 0) : 0;
    if (tl === ql) score = 1; else if (tl.includes(ql) || ql.includes(tl)) score = Math.max(score, 0.85);
    return { item, score };
  }).filter((s) => s.score >= 0.45).sort((a, b) => b.score - a.score);
  const best = scored[0] || null;
  const ambiguous = best ? scored.filter((s) => s.score >= best.score - 0.05) : [];
  return { best: best?.item || null, score: best?.score || 0, candidates: scored.map((s) => s.item), ambiguous: ambiguous.length > 1 ? ambiguous.map((s) => s.item) : [] };
}

export class Domain {
  constructor({ adapter, now = () => new Date(), id = makeId, scheduler = null }) {
    this.now = now;
    const o = { now, id };
    this.tasksCol = new Collection(adapter, 'tasks', o);
    this.goalsCol = new Collection(adapter, 'goals', o);
    this.habitsCol = new Collection(adapter, 'habits', o);
    this.journalCol = new Collection(adapter, 'journal', o);
    this.sessionsCol = new Collection(adapter, 'sessions', o);
    this.remindersCol = new Collection(adapter, 'reminders', o);
    this.dailyCol = new Collection(adapter, 'daily', o);
    this.scheduler = scheduler;
  }

  // ============================================================ tasks
  async createTask({ title, due = null, hasTime = false, priority = null, notes = '', goalId = null, source = 'rumi2', recurrence = null }) {
    const t = String(title || '').trim();
    if (!t) return { ok: false, reason: 'title_required' };
    const dupe = (await this.tasksCol.all()).find((x) => x.status === 'open' && x.title.toLowerCase() === t.toLowerCase() && (x.due || null) === (due || null));
    if (dupe) return { ok: true, status: 'duplicate', task: dupe };
    const task = await this.tasksCol.put({ title: t, due, hasTime, priority: priority || 'none', notes, goalId, source, recurrence, status: 'open', createdAt: this.now().getTime(), doneAt: null, reminderId: null });
    await this.refreshDaily();
    return { ok: true, status: 'created', task };
  }
  async listTasks({ filter = 'open', scope = 'all' } = {}) {
    const now = this.now();
    const today = startOfDay(now), tomorrow = addDays(today, 1), weekEnd = addDays(today, 7);
    const all = await this.tasksCol.all();
    const dueDate = (t) => (t.due ? new Date(t.due) : null);
    const isOverdue = (t) => { const d = dueDate(t); return t.status === 'open' && d && (t.hasTime ? d < now : d < today); };
    let out = all.filter((t) => {
      if (filter === 'done') return t.status === 'done';
      if (filter === 'overdue') return isOverdue(t);
      if (filter === 'all') return true;
      return t.status === 'open';
    });
    if (scope !== 'all') {
      out = out.filter((t) => {
        const d = dueDate(t);
        if (scope === 'today') return isOverdue(t) || (d && d >= today && d < tomorrow) || !d;
        if (scope === 'tomorrow') return d && d >= tomorrow && d < addDays(tomorrow, 1);
        if (scope === 'week') return isOverdue(t) || (d && d >= today && d < weekEnd);
        return true;
      });
    }
    out.sort((a, b) => (isOverdue(b) - isOverdue(a)) || ((dueDate(a)?.getTime() ?? Infinity) - (dueDate(b)?.getTime() ?? Infinity)) || (PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]) || a.createdAt - b.createdAt);
    return out.map((t) => ({ ...t, overdue: isOverdue(t) }));
  }
  async findTask(query, { status = 'open' } = {}) {
    const items = (await this.tasksCol.all()).filter((t) => status === 'any' || t.status === status);
    return fuzzyFind(items, query);
  }
  async completeTask(id) {
    const t = await this.tasksCol.get(id);
    if (!t) return { ok: false, reason: 'not_found' };
    if (t.status === 'done') return { ok: true, status: 'already_done', task: t };
    const done = await this.tasksCol.put({ ...t, status: 'done', doneAt: this.now().getTime() });
    if (t.reminderId) await this.cancelReminder(t.reminderId, { silent: true });
    await this.refreshDaily();
    return { ok: true, status: 'completed', task: done, previous: t };
  }
  async reopenTask(id) { const t = await this.tasksCol.get(id); if (!t) return { ok: false }; const r = await this.tasksCol.put({ ...t, status: 'open', doneAt: null }); await this.refreshDaily(); return { ok: true, task: r }; }
  async updateTask(id, patch) {
    const t = await this.tasksCol.get(id);
    if (!t) return { ok: false, reason: 'not_found' };
    const next = await this.tasksCol.put({ ...t, ...pickDefined(patch, ['title', 'due', 'hasTime', 'priority', 'notes']) });
    return { ok: true, task: next, previous: t };
  }
  async deleteTask(id) {
    const t = await this.tasksCol.get(id);
    if (!t) return { ok: false, reason: 'not_found' };
    if (t.reminderId) await this.cancelReminder(t.reminderId, { silent: true });
    await this.tasksCol.remove(id);
    await this.refreshDaily();
    return { ok: true, removed: t };
  }
  async restoreTask(task) { await this.tasksCol.put(task); if (task.reminderId && task.status === 'open') { const r = await this.remindersCol.get(task.reminderId); if (r && r.status === 'cancelled') await this.createReminder({ kind: r.kind, title: r.title, at: r.at, linkedTaskId: task.id, recurrence: r.recurrence, reuseId: r.id }); } await this.refreshDaily(); return { ok: true }; }

  // ============================================================ reminders & alarms
  /**
   * Create + schedule + VERIFY. A reminder is only reported as set if the scheduler confirms it
   * holds that exact trigger time; otherwise the stored record is rolled back and the error surfaces.
   */
  async createReminder({ kind = 'reminder', title, at, recurrence = null, linkedTaskId = null, reuseId = null }) {
    const when = at instanceof Date ? at.getTime() : +at;
    if (!Number.isFinite(when)) return { ok: false, reason: 'time_required' };
    const now = this.now().getTime();
    if (when <= now + 1000 && !recurrence) return { ok: false, reason: 'in_past' };
    const norm = String(title || '').trim().toLowerCase();
    const minute = Math.floor(when / 60000);
    const dupe = (await this.remindersCol.all()).find((r) => r.status === 'active' && r.kind === kind && Math.floor(r.at / 60000) === minute && String(r.title || '').trim().toLowerCase() === norm);
    if (dupe) return { ok: true, status: 'duplicate', reminder: dupe };
    const rec = await this.remindersCol.put({ id: reuseId || undefined, kind, title: String(title || '').trim() || (kind === 'alarm' ? 'Alarm' : 'Reminder'), at: when, recurrence, linkedTaskId, status: 'pending', createdAt: now });
    const res = await this.scheduleVerified(rec);
    if (!res.ok) { await this.remindersCol.remove(rec.id); return { ok: false, reason: res.reason, detail: res.detail }; }
    const active = await this.remindersCol.put({ ...rec, status: 'active', background: res.background !== false });
    if (linkedTaskId) { const t = await this.tasksCol.get(linkedTaskId); if (t) await this.tasksCol.put({ ...t, reminderId: active.id }); }
    return { ok: true, status: 'created', reminder: active, background: active.background };
  }
  async scheduleVerified(rec) {
    if (!this.scheduler) return { ok: true, background: false };
    const spec = { id: rec.id, kind: rec.kind, at: rec.at, title: rec.title, recurrence: rec.recurrence || null };
    for (let attempt = 0; attempt < 2; attempt++) {
      let r;
      try { r = await this.scheduler.schedule(spec); } catch (e) { r = { ok: false, error: String(e?.message || e) }; }
      if (!r?.ok) { if (r?.fatal) return { ok: false, reason: r.reason || 'schedule_refused', detail: r.error }; continue; }
      let confirmed = false;
      try { confirmed = await this.scheduler.isScheduled(rec.id, rec.at); } catch (_) { confirmed = false; }
      if (confirmed) return { ok: true, background: r.background !== false };
    }
    return { ok: false, reason: 'not_verified', detail: 'The system did not confirm the alarm was registered.' };
  }
  async cancelReminder(id, { silent = false } = {}) {
    const r = await this.remindersCol.get(id);
    if (!r) return { ok: false, reason: 'not_found' };
    try { await this.scheduler?.cancel(id); } catch (_) { /* record is still cancelled; native sweep removes strays */ }
    const next = await this.remindersCol.put({ ...r, status: 'cancelled' });
    return { ok: true, reminder: next, previous: r, silent };
  }
  async listReminders({ kind = null, includePast = false } = {}) {
    const now = this.now().getTime();
    return (await this.remindersCol.all()).filter((r) => r.status === 'active' && (!kind || r.kind === kind) && (includePast || r.at > now - 60000 || r.recurrence)).sort((a, b) => a.at - b.at);
  }
  async findReminder(query, kind) {
    const items = (await this.listReminders({ kind }));
    const q = String(query || '').trim();
    return { items, ...fuzzyFind(items, q, (r) => `${r.title} ${new Date(r.at).toTimeString().slice(0, 5)}`) };
  }
  /** Native → JS event when a reminder fires. Handles recurrence and bookkeeping. */
  async onFired(id) {
    const r = await this.remindersCol.get(id);
    if (!r) return null;
    if (r.recurrence) {
      const next = nextOccurrence(r.recurrence, new Date(Math.max(this.now().getTime(), r.at)));
      if (next) { const upd = await this.remindersCol.put({ ...r, at: next.getTime() }); await this.scheduleVerified(upd); return upd; }
    }
    return this.remindersCol.put({ ...r, status: 'fired', firedAt: this.now().getTime() });
  }
  /** Re-register every active reminder (after reboot / app update / permission change). Idempotent. */
  async rehydrateSchedule() {
    const now = this.now().getTime();
    let restored = 0, missed = 0;
    for (const r of await this.remindersCol.all()) {
      if (r.status !== 'active') continue;
      if (r.at <= now && !r.recurrence) { await this.remindersCol.put({ ...r, status: 'fired', missed: true }); missed++; continue; }
      const ok = await this.scheduleVerified(r); if (ok.ok) restored++;
    }
    return { restored, missed };
  }

  // ============================================================ goals
  async createGoal({ title, deadline = null }) {
    const t = String(title || '').trim();
    if (!t) return { ok: false, reason: 'title_required' };
    const dupe = (await this.goalsCol.all()).find((g) => g.status === 'active' && g.title.toLowerCase() === t.toLowerCase());
    if (dupe) return { ok: true, status: 'duplicate', goal: dupe };
    const goal = await this.goalsCol.put({ title: t, deadline, progress: 0, status: 'active', history: [], createdAt: this.now().getTime() });
    return { ok: true, status: 'created', goal };
  }
  async listGoals() { return (await this.goalsCol.all()).filter((g) => g.status !== 'deleted').sort((a, b) => a.createdAt - b.createdAt); }
  async setGoalProgress(id, pct) {
    const g = await this.goalsCol.get(id); if (!g) return { ok: false, reason: 'not_found' };
    const progress = Math.max(0, Math.min(100, Math.round(pct)));
    const next = await this.goalsCol.put({ ...g, progress, status: progress >= 100 ? 'done' : 'active', history: [...(g.history || []), { at: this.now().getTime(), progress }].slice(-60) });
    return { ok: true, goal: next, previous: g };
  }
  async deleteGoal(id) { const g = await this.goalsCol.get(id); if (!g) return { ok: false, reason: 'not_found' }; await this.goalsCol.remove(id); return { ok: true, removed: g }; }
  async findGoal(q) { return fuzzyFind(await this.listGoals(), q); }

  // ============================================================ habits
  async createHabit({ title, days = [0, 1, 2, 3, 4, 5, 6], time = null }) {
    const t = String(title || '').trim();
    if (!t) return { ok: false, reason: 'title_required' };
    const dupe = (await this.habitsCol.all()).find((h) => !h.archived && h.title.toLowerCase() === t.toLowerCase());
    if (dupe) return { ok: true, status: 'duplicate', habit: dupe };
    const habit = await this.habitsCol.put({ title: t, days, time, log: [], lastDoneDate: null, archived: false, createdAt: this.now().getTime() });
    return { ok: true, status: 'created', habit };
  }
  async listHabits() {
    const today = ymd(this.now());
    return (await this.habitsCol.all()).filter((h) => !h.archived).sort((a, b) => a.createdAt - b.createdAt).map((h) => ({ ...h, ...this.habitStats(h), doneToday: h.log.includes(today), scheduledToday: h.days.includes(this.now().getDay()) }));
  }
  habitStats(h) {
    const now = this.now();
    const log = new Set(h.log || []);
    const scheduled = (d) => (h.days?.length ? h.days : [0, 1, 2, 3, 4, 5, 6]).includes(d.getDay());
    let streak = 0;
    for (let i = 0; i < 400; i++) {
      const d = addDays(startOfDay(now), -i);
      if (!scheduled(d)) continue;
      if (log.has(ymd(d))) streak++;
      else if (i === 0) continue; // today not done yet doesn't break the streak
      else break;
    }
    let sched7 = 0, done7 = 0;
    for (let i = 0; i < 7; i++) { const d = addDays(startOfDay(now), -i); if (scheduled(d)) { sched7++; if (log.has(ymd(d))) done7++; } }
    return { streak, rate7: sched7 ? Math.round((done7 / sched7) * 100) : 0 };
  }
  async logHabit(id, date = ymd(this.now())) {
    const h = await this.habitsCol.get(id); if (!h) return { ok: false, reason: 'not_found' };
    if (h.log.includes(date)) return { ok: true, status: 'already_logged', habit: h };
    const next = await this.habitsCol.put({ ...h, log: [...h.log, date].sort().slice(-400), lastDoneDate: date >= (h.lastDoneDate || '') ? date : h.lastDoneDate });
    await this.refreshDaily();
    return { ok: true, status: 'logged', habit: next, previous: h, stats: this.habitStats(next) };
  }
  async unlogHabit(id, date = ymd(this.now())) {
    const h = await this.habitsCol.get(id); if (!h) return { ok: false };
    const log = h.log.filter((d) => d !== date);
    const next = await this.habitsCol.put({ ...h, log, lastDoneDate: log[log.length - 1] || null }); await this.refreshDaily(); return { ok: true, habit: next };
  }
  async deleteHabit(id) { const h = await this.habitsCol.get(id); if (!h) return { ok: false, reason: 'not_found' }; await this.habitsCol.remove(id); return { ok: true, removed: h }; }
  async findHabit(q) { return fuzzyFind((await this.habitsCol.all()).filter((h) => !h.archived), q); }

  // ============================================================ journal
  async addJournal({ text, mood = null, source = 'rumi2' }) {
    const t = String(text || '').trim();
    if (!t) return { ok: false, reason: 'text_required' };
    const now = this.now();
    const entry = await this.journalCol.put({ text: t, mood: mood || detectMood(t), date: ymd(now), createdAt: now.getTime(), source });
    await this.refreshDaily();
    return { ok: true, entry };
  }
  async listJournal(limit = 5) { return (await this.journalCol.all()).sort((a, b) => b.createdAt - a.createdAt).slice(0, limit); }
  async deleteJournal(id) { const e = await this.journalCol.get(id); if (!e) return { ok: false }; await this.journalCol.remove(id); await this.refreshDaily(); return { ok: true, removed: e }; }

  // ============================================================ study sessions
  async startStudy({ subject = '', minutes = null }) {
    const active = await this.activeStudy();
    if (active) return { ok: true, status: 'already_running', session: active };
    const s = await this.sessionsCol.put({ subject: String(subject || '').trim(), targetMinutes: minutes, startedAt: this.now().getTime(), endedAt: null, minutes: 0 });
    return { ok: true, status: 'started', session: s };
  }
  async activeStudy() { return (await this.sessionsCol.all()).find((s) => !s.endedAt) || null; }
  async stopStudy() {
    const s = await this.activeStudy(); if (!s) return { ok: false, reason: 'none_active' };
    const end = this.now().getTime();
    const minutes = Math.max(1, Math.round((end - s.startedAt) / 60000));
    const done = await this.sessionsCol.put({ ...s, endedAt: end, minutes });
    await this.refreshDaily();
    return { ok: true, session: done, previous: s };
  }
  async studyMinutesOn(date = this.now()) {
    const d0 = startOfDay(date).getTime(), d1 = addDays(startOfDay(date), 1).getTime();
    return (await this.sessionsCol.all()).filter((s) => s.endedAt && s.startedAt >= d0 && s.startedAt < d1).reduce((n, s) => n + s.minutes, 0);
  }

  // ============================================================ daily snapshot + report
  /** Maintains daily/<date>, a denormalised doc that native background code can read without JS. */
  async refreshDaily() {
    const now = this.now();
    const date = ymd(now);
    const d0 = startOfDay(now).getTime(), d1 = addDays(startOfDay(now), 1).getTime();
    const tasks = await this.tasksCol.all();
    const habits = (await this.habitsCol.all()).filter((h) => !h.archived && (h.days?.length ? h.days : [0, 1, 2, 3, 4, 5, 6]).includes(now.getDay()));
    const studyMinutes = await this.studyMinutesOn(now);
    const prev = (await this.dailyCol.get(date)) || {};
    const studyTarget = prev.studyTarget ?? 0;
    return this.dailyCol.put({
      ...prev, id: date, date,
      tasksDone: tasks.filter((t) => t.doneAt >= d0 && t.doneAt < d1).length,
      tasksOpen: tasks.filter((t) => t.status === 'open').length,
      habitsDone: habits.filter((h) => h.log.includes(date)).length, habitsTotal: habits.length,
      studyMinutes, studyTarget, studyMet: studyTarget > 0 ? studyMinutes >= studyTarget : studyMinutes > 0,
      journalCount: (await this.journalCol.all()).filter((e) => e.date === date).length, updatedAt: now.getTime()
    });
  }
  async setStudyTarget(minutes) { const d = await this.refreshDaily(); await this.dailyCol.put({ ...d, studyTarget: minutes, studyMet: d.studyMinutes >= minutes }); }

  async buildReport({ range = 'day', name = '' } = {}) {
    const now = this.now();
    const days = range === 'week' ? 7 : 1;
    const from = addDays(startOfDay(now), -(days - 1)).getTime();
    const tasks = await this.tasksCol.all();
    const done = tasks.filter((t) => t.doneAt >= from);
    const open = await this.listTasks({ filter: 'open' });
    const overdue = open.filter((t) => t.overdue);
    const habits = await this.listHabits();
    const studyMin = (await this.sessionsCol.all()).filter((s) => s.endedAt && s.startedAt >= from).reduce((n, s) => n + s.minutes, 0);
    const journal = (await this.journalCol.all()).filter((e) => e.createdAt >= from);
    const goals = (await this.listGoals()).filter((g) => g.status === 'active');
    const doneHabits = habits.filter((h) => h.doneToday);
    const lines = [];
    lines.push(`${range === 'week' ? 'Your last 7 days' : 'Today so far'}${name ? `, ${name}` : ''}:`);
    lines.push(`• Tasks: ${done.length} done, ${open.length} open${overdue.length ? ` (${overdue.length} overdue)` : ''}`);
    if (habits.length) lines.push(range === 'day' ? `• Habits: ${doneHabits.length}/${habits.filter((h) => h.scheduledToday).length} done today${habits.some((h) => h.streak >= 2) ? ` · best streak ${Math.max(...habits.map((h) => h.streak))} days` : ''}` : `• Habits: ${Math.round(habits.reduce((n, h) => n + h.rate7, 0) / habits.length)}% average completion`);
    lines.push(`• Study: ${studyMin ? formatDuration(studyMin) : 'no sessions yet'}`);
    if (journal.length) lines.push(`• Journal: ${journal.length} entr${journal.length === 1 ? 'y' : 'ies'}`);
    if (goals.length) lines.push(`• Goals: ${goals.map((g) => `${g.title} ${g.progress}%`).slice(0, 3).join(', ')}`);
    const verdict = done.length + doneHabits.length + (studyMin > 0 ? 1 : 0) === 0 ? 'Nothing logged yet — one small task is a good start.'
      : overdue.length ? `Biggest win available: clear "${overdue[0].title}".` : 'Nice momentum — keep it going.';
    lines.push(verdict);
    return { text: lines.join('\n'), stats: { done: done.length, open: open.length, overdue: overdue.length, studyMin, habitsDone: doneHabits.length, journal: journal.length }, nextTask: open[0] || null };
  }

  // ============================================================ export / wipe
  async exportAll() {
    const [tasks, goals, habits, journal, sessions, reminders] = await Promise.all([this.tasksCol.all(), this.goalsCol.all(), this.habitsCol.all(), this.journalCol.all(), this.sessionsCol.all(), this.remindersCol.all()]);
    return { version: 1, tasks, goals, habits, journal, sessions, reminders };
  }
  async importAll(data, { replace = false } = {}) {
    if (!data || data.version !== 1) return { ok: false, reason: 'invalid_payload' };
    const map = { tasks: this.tasksCol, goals: this.goalsCol, habits: this.habitsCol, journal: this.journalCol, sessions: this.sessionsCol, reminders: this.remindersCol };
    for (const [k, col] of Object.entries(map)) { if (replace) await col.clear(); for (const d of data[k] || []) await col.put(d); }
    await this.rehydrateSchedule();
    await this.refreshDaily();
    return { ok: true };
  }
}

const POS = /\b(great|good|happy|amazing|awesome|proud|excited|productive|fun|love|relaxed|calm|wonderful|better|win|won)\b/i;
const NEG = /\b(bad|sad|tired|stressed|anxious|angry|upset|lonely|exhausted|awful|terrible|worried|overwhelmed|frustrated|sick|down|lazy|unproductive)\b/i;
export function detectMood(text) { const p = POS.test(text), n = NEG.test(text); return p && !n ? 'good' : n && !p ? 'low' : p && n ? 'mixed' : 'neutral'; }

function pickDefined(o, keys) { const r = {}; keys.forEach((k) => { if (o[k] !== undefined) r[k] = o[k]; }); return r; }

// -------------------------------------------------------------- schedulers
/** Test double + contract reference for the scheduler interface the native plugin implements. */
export class FakeScheduler {
  constructor() { this.items = new Map(); this.failNext = 0; this.dropNext = 0; this.background = true; this.calls = []; }
  async schedule(spec) {
    this.calls.push({ op: 'schedule', spec });
    if (this.failNext > 0) { this.failNext--; return { ok: false, error: 'simulated failure' }; }
    if (this.dropNext > 0) { this.dropNext--; return { ok: true, background: this.background }; } // claims success but registers nothing
    this.items.set(spec.id, { ...spec });
    return { ok: true, background: this.background };
  }
  async cancel(id) { this.calls.push({ op: 'cancel', id }); this.items.delete(id); return { ok: true }; }
  async isScheduled(id, at) { const i = this.items.get(id); return !!i && (at == null || i.at === at); }
  async list() { return [...this.items.values()]; }
}

/** Browser fallback: works only while the page is alive. Reports background:false so replies stay honest. */
export class InPageScheduler {
  constructor({ notify = null, setT = (f, ms) => setTimeout(f, ms), clearT = (h) => clearTimeout(h), now = () => Date.now() } = {}) { this.items = new Map(); this.timers = new Map(); this.notify = notify; this.setT = setT; this.clearT = clearT; this.nowFn = now; }
  async schedule(spec) {
    this.items.set(spec.id, spec);
    const delay = Math.max(0, spec.at - this.nowFn());
    if (this.timers.has(spec.id)) this.clearT(this.timers.get(spec.id));
    if (delay < 2147483000) this.timers.set(spec.id, this.setT(() => this.notify?.(spec), delay));
    return { ok: true, background: false };
  }
  async cancel(id) { this.items.delete(id); if (this.timers.has(id)) { this.clearT(this.timers.get(id)); this.timers.delete(id); } return { ok: true }; }
  async isScheduled(id, at) { const i = this.items.get(id); return !!i && (at == null || i.at === at); }
  async list() { return [...this.items.values()]; }
}
export { formatWhen, formatDuration, parseHM, minutesOfDay };
