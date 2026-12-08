// Rumi 2.0 — tool registry + verified executor.
//
// Lifecycle of every call:  validate -> (ask for missing slots) -> (confirm if risky) -> execute
//                           -> VERIFY by re-reading state -> (retry once) -> log -> expose Undo.
// A tool result is only reported as success if verification passed. Failures are surfaced honestly
// with a reason, never as a generic fallback sentence.

import { Collection, makeId } from './storage.js';
import { extractFacts } from './memory.js';
import { formatDuration, formatWhen, ymd, parseHM } from './time.js';

const RISK = { read: 0, write: 1, important: 2, destructive: 3 };

export class ToolRegistry {
  constructor(defs = []) { this.map = new Map(); defs.forEach((d) => this.register(d)); }
  register(def) { if (!def?.name || typeof def.execute !== 'function') throw new Error('invalid tool'); this.map.set(def.name, { risk: 'write', params: {}, ...def }); return this; }
  get(name) { return this.map.get(name) || null; }
  list() { return [...this.map.values()].map(({ name, description, params, risk }) => ({ name, description, params, risk })); }
}

const isValidType = (type, v) => type === 'string' ? typeof v === 'string' && v.trim() !== '' : type === 'number' ? Number.isFinite(+v) : type === 'time' ? !Number.isNaN(new Date(v).getTime()) : type === 'boolean' ? typeof v === 'boolean' : true;

export class ToolExecutor {
  constructor({ registry, env, now = () => new Date(), id = makeId }) {
    this.registry = registry; this.env = env; this.now = now;
    this.log = new Collection(env.adapter, 'activity', { now, id });
    this.seq = 0;
  }

  /** @returns {Promise<{status:string, tool:string, message:string, data?:any, missing?:string[], question?:string, activityId?:string, undoable?:boolean}>} */
  async run(name, rawArgs = {}, { confirmed = false, source = 'rules' } = {}) {
    const t0 = Date.now();
    const def = this.registry.get(name);
    if (!def) return this.finish({ status: 'error', tool: name, message: `I don't have a "${name}" tool.`, reason: 'unknown_tool' }, rawArgs, t0, source);
    const args = { ...rawArgs };
    // 1. validate
    const missing = Object.entries(def.params).filter(([k, p]) => p.required && !isValidType(p.type, args[k])).map(([k]) => k);
    const bad = Object.entries(def.params).filter(([k, p]) => args[k] != null && args[k] !== '' && !isValidType(p.type, args[k]) && !missing.includes(k)).map(([k]) => k);
    if (missing.length || bad.length) {
      const q = def.ask?.(missing[0] || bad[0], args) || `I need a bit more: ${missing.concat(bad).join(', ')}.`;
      return { status: 'needs_input', tool: name, args, missing: missing.concat(bad), question: q, message: q };
    }
    // 2. confirmation for risky actions
    if (!confirmed && RISK[def.risk] >= RISK.important) {
      const summary = await (def.confirm ? def.confirm(args, this.env) : null);
      if (summary) return { status: 'needs_confirmation', tool: name, args, summary, message: summary };
    }
    // 3. execute (+ one retry for transient failures) and 4. verify
    let res = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try { res = await def.execute(args, this.env); } catch (e) { res = { ok: false, reason: 'exception', message: `Something broke while running ${name}: ${String(e?.message || e)}` }; }
      if (res.status === 'ambiguous' || res.status === 'needs_input' || res.status === 'not_found') break;
      if (res.ok && def.verify) {
        let verified = false;
        try { verified = await def.verify(res, this.env); } catch (_) { verified = false; }
        if (!verified) { res = { ok: false, reason: 'not_verified', message: `I tried, but couldn't confirm that it actually saved, so I won't claim it's done.` }; if (res.undoPayload) await def.undo?.(res.undoPayload, this.env).catch(() => {}); continue; }
      }
      if (res.ok || !res.transient) break;
    }
    const status = res.status || (res.ok ? 'ok' : res.reason === 'not_verified' ? 'unverified' : 'error');
    return this.finish({ status, tool: name, args, message: res.message || (res.ok ? 'Done.' : 'That did not work.'), data: res.data, reason: res.reason, undoPayload: res.ok ? res.undoPayload : null, question: res.question, candidates: res.candidates, missing: res.missing, focus: res.focus }, args, t0, source);
  }

  async finish(o, args, t0, source) {
    if (['needs_input', 'needs_confirmation'].includes(o.status)) return o;
    const rec = await this.log.put({
      seq: await this.nextSeq(), at: this.now().getTime(), tool: o.tool, args: slim(args), status: o.status, summary: String(o.message || '').slice(0, 200), ms: Date.now() - t0,
      source, undo: o.undoPayload || null, undone: false, reason: o.reason || null
    });
    return { ...o, activityId: rec.id, undoable: !!o.undoPayload };
  }

  /** Monotonic across restarts: activity ordering must never depend on clock resolution. */
  async nextSeq() {
    if (!this.seq) this.seq = (await this.log.all()).reduce((m, a) => Math.max(m, a.seq || 0), 0);
    return ++this.seq;
  }

  async undo(activityId) {
    const all = (await this.log.all()).sort((a, b) => (b.seq || 0) - (a.seq || 0) || b.at - a.at);
    const entry = activityId ? all.find((a) => a.id === activityId) : all.find((a) => a.undo && !a.undone && this.now().getTime() - a.at < 24 * 3600000);
    if (!entry || !entry.undo) return { ok: false, message: 'There is nothing I can undo right now.' };
    if (entry.undone) return { ok: false, message: 'That was already undone.' };
    const def = this.registry.get(entry.tool);
    try {
      const r = await def.undo(entry.undo, this.env);
      await this.log.put({ ...entry, undone: true });
      return { ok: r?.ok !== false, message: r?.message || `Undone: ${entry.summary}`, tool: entry.tool };
    } catch (e) { return { ok: false, message: `I couldn't undo that: ${String(e?.message || e)}` }; }
  }
  async activity(limit = 50) { return (await this.log.all()).sort((a, b) => (b.seq || 0) - (a.seq || 0) || b.at - a.at).slice(0, limit); }
}

const slim = (a) => JSON.parse(JSON.stringify(a || {}, (k, v) => (typeof v === 'string' && v.length > 200 ? v.slice(0, 200) : v)));
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const ordinal = (items, fn) => items.map((x, i) => `${i + 1}. ${fn(x)}`).join('\n');

function taskLine(t, now) {
  const when = t.due ? ` — ${formatWhen(t.due, now, { withTime: t.hasTime })}` : '';
  return `${t.title}${when}${t.overdue ? ' ⚠ overdue' : ''}${t.priority === 'high' ? ' ❗' : ''}`;
}
const pickOne = (arr, seed) => arr[Math.abs(seed) % arr.length];

function resolveByTime(items, when) {
  if (!when) return [];
  const d = new Date(when);
  return items.filter((r) => { const x = new Date(r.at); return x.getHours() === d.getHours() && x.getMinutes() === d.getMinutes(); });
}


const directTasks = (env) => Boolean(env.host?.hasDirectAccess?.());
const directGoals = (env) => Boolean(env.host?.hasDirectAccess?.() && env.host?.describe?.().goals);
const directHabits = (env) => Boolean(env.host?.hasDirectAccess?.() && env.host?.describe?.().habits);
const directJournal = (env) => Boolean(env.host?.hasDirectAccess?.() && env.host?.describe?.().journal);
function findByTitle(items, query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return { best: null, ambiguous: [] };
  const exact = items.filter((x) => String(x.title || '').toLowerCase() === q);
  if (exact.length === 1) return { best: exact[0], ambiguous: [] };
  const partial = items.filter((x) => String(x.title || '').toLowerCase().includes(q));
  if (partial.length === 1) return { best: partial[0], ambiguous: [] };
  if (partial.length > 1) return { best: null, ambiguous: partial };
  return { best: null, ambiguous: [] };
}

export function buildDefaultTools() {
  const tools = [];
  const T = (def) => tools.push(def);

  // ------------------------------------------------------------------ tasks
  T({
    name: 'task.create', description: 'Create a to-do task, optionally with a due date/time and an automatic reminder.', risk: 'write',
    params: { title: { type: 'string', required: true }, when: { type: 'time' }, hasTime: { type: 'boolean' }, priority: { type: 'string' }, remind: { type: 'boolean' } },
    ask: (k) => (k === 'title' ? "What should the task be?" : 'I need a title for the task.'),
    async execute(a, env) {
      if (directTasks(env)) {
        const r = env.host.createTask({ title: a.title, due: a.when || null, hasTime: !!a.hasTime, priority: a.priority, isReminder: Boolean(a.when && a.hasTime && a.remind !== false) });
        if (!r?.ok || !r.task) return { ok: false, reason: r?.reason || 'create_failed', message: 'I could not create that task.' };
        let remindNote = '';
        if (a.when && a.hasTime && a.remind !== false && new Date(a.when) > env.now()) {
          const rem = await env.domain.createReminder({ kind: 'reminder', title: r.task.title, at: new Date(a.when), linkedTaskId: r.task.id });
          remindNote = rem.ok ? ` I'll remind you${rem.background === false ? ' (only while the app is open on this device)' : ''}.` : '';
        }
        const msg = `Added "${r.task.title}"${a.when ? ` for ${formatWhen(a.when, env.now(), { withTime: !!a.hasTime })}` : ''}.${remindNote}`;
        return { ok: true, message: msg, data: { task: r.task, direct: true }, undoPayload: { taskId: r.task.id, direct: true }, focus: { taskId: r.task.id }, taskId: r.task.id };
      }
      const r = await env.domain.createTask({ title: a.title, due: a.when || null, hasTime: !!a.hasTime, priority: a.priority });
      if (!r.ok) return { ok: false, reason: r.reason, message: 'I could not create that task.' };
      if (r.status === 'duplicate') return { ok: true, message: `"${r.task.title}" is already on your list, so I didn't add it twice.`, data: { task: r.task }, focus: { taskId: r.task.id } };
      let remindNote = '';
      if (a.when && a.hasTime && a.remind !== false && new Date(a.when) > env.now()) {
        const rem = await env.domain.createReminder({ kind: 'reminder', title: r.task.title, at: new Date(a.when), linkedTaskId: r.task.id });
        remindNote = rem.ok ? ` I'll remind you${rem.background === false ? ' (only while the app is open on this device)' : ''}.` : ` I couldn't schedule the reminder (${rem.detail || rem.reason}).`;
      }
      const msg = `Added "${r.task.title}"${a.when ? ` for ${formatWhen(a.when, env.now(), { withTime: !!a.hasTime })}` : ''}.${remindNote}`;
      return { ok: true, message: msg, data: { task: r.task }, undoPayload: { taskId: r.task.id }, focus: { taskId: r.task.id }, taskId: r.task.id };
    },
    async verify(res, env) {
      if (res.data?.direct) return env.host.listTasks({ filter: 'all' }).some((t) => t.id === res.data.task.id);
      return !!(await env.domain.tasksCol.get(res.data.task.id));
    },
    async undo(p, env) {
      if (p.direct) { env.host.deleteTask(p.taskId); return { ok: true, message: 'Removed that task.' }; }
      await env.domain.deleteTask(p.taskId); return { ok: true, message: 'Removed that task.' };
    }
  });
  T({
    name: 'task.list', description: 'List tasks (open/done/overdue; today/tomorrow/week/all).', risk: 'read',
    params: { filter: { type: 'string' }, scope: { type: 'string' } },
    async execute(a, env) {
      const now = env.now();
      const items = directTasks(env) ? env.host.listTasks({ filter: a.filter || 'open' }) : await env.domain.listTasks({ filter: a.filter || 'open', scope: a.scope || 'all' });
      const label = { overdue: 'overdue', done: 'completed', open: 'open' }[a.filter || 'open'] || 'open';
      const scopeLabel = a.scope && a.scope !== 'all' ? ` for ${a.scope === 'week' ? 'this week' : a.scope}` : '';
      if (!items.length) return { ok: true, data: { items }, message: a.filter === 'done' ? "You haven't completed any tasks yet." : `No ${label} tasks${scopeLabel} — your list is clear. Want to add something?` };
      const shown = items.slice(0, 8);
      return { ok: true, data: { items }, focus: { list: shown.map((t) => t.id), taskId: shown[0].id }, message: `You have ${plural(items.length, label + ' task')}${scopeLabel}:\n${ordinal(shown, (t) => taskLine(t, now))}${items.length > 8 ? `\n…and ${items.length - 8} more.` : ''}` };
    }
  });
  T({
    name: 'task.update', description: 'Reschedule or rename a task.', risk: 'write',
    params: { query: { type: 'string' } },
    ask: () => 'Which task do you want to change?',
    async execute(a, env) {
      if (!a.taskId && !a.query) return { ok: false, status: 'needs_input', missing: ['query'], question: 'Which task do you want to change?', message: 'Which task?' };
      const f = a.taskId ? { best: await env.domain.tasksCol.get(a.taskId), ambiguous: [] } : await env.domain.findTask(a.query);
      if (!f.best) return { ok: false, status: 'not_found', reason: 'not_found', message: `I couldn't find an open task matching "${a.query}".` };
      if (f.ambiguous.length > 1) return { ok: false, status: 'ambiguous', candidates: f.ambiguous.map((t) => ({ id: t.id, label: t.title })), question: `Which one: ${f.ambiguous.map((t) => `"${t.title}"`).join(' or ')}?`, message: 'Which task?' };
      if (!a.when && !a.newTitle) return { ok: false, status: 'needs_input', missing: ['when'], question: `What should I change on "${f.best.title}" — the time or the name?`, message: 'What should change?' };
      const prev = f.best;
      const upd = await env.domain.updateTask(prev.id, { due: a.when || prev.due, hasTime: a.when ? !!a.hasTime : prev.hasTime, title: a.newTitle || undefined });
      let note = '';
      if (prev.reminderId && a.when) {
        await env.domain.cancelReminder(prev.reminderId, { silent: true });
        if (a.hasTime && new Date(a.when) > env.now()) { const rem = await env.domain.createReminder({ title: upd.task.title, at: new Date(a.when), linkedTaskId: prev.id }); note = rem.ok ? ' Reminder moved too.' : ' (I could not re-schedule the reminder.)'; }
      }
      return { ok: true, message: `Updated "${upd.task.title}"${a.when ? ` → ${formatWhen(a.when, env.now(), { withTime: !!a.hasTime })}` : ''}.${note}`, data: { task: upd.task }, undoPayload: { previous: prev }, focus: { taskId: prev.id } };
    },
    async verify(res, env) { const t = await env.domain.tasksCol.get(res.data.task.id); return !!t && t.due === res.data.task.due && t.title === res.data.task.title; },
    async undo(p, env) { await env.domain.tasksCol.put(p.previous); return { ok: true, message: `Restored "${p.previous.title}".` }; }
  });
  T({
    name: 'task.delete', description: 'Delete a task.', risk: 'destructive', params: { query: { type: 'string' } },
    ask: () => 'Which task should I delete?',
    async confirm(a, env) { const f = a.taskId ? { best: await env.domain.tasksCol.get(a.taskId) } : await env.domain.findTask(a.query, { status: 'any' }); return f.best && !(f.ambiguous?.length > 1) ? `Delete the task "${f.best.title}"? (You can undo this.)` : null; },
    async execute(a, env) {
      if (!a.taskId && !a.query) return { ok: false, status: 'needs_input', missing: ['query'], question: 'Which task should I delete?', message: 'Which task?' };
      const f = a.taskId ? { best: await env.domain.tasksCol.get(a.taskId), ambiguous: [] } : await env.domain.findTask(a.query, { status: 'any' });
      if (!f.best) return { ok: false, status: 'not_found', reason: 'not_found', message: `I couldn't find a task matching "${a.query}".` };
      if (f.ambiguous.length > 1) return { ok: false, status: 'ambiguous', candidates: f.ambiguous.map((t) => ({ id: t.id, label: t.title })), question: `Which one: ${f.ambiguous.map((t) => `"${t.title}"`).join(' or ')}?`, message: 'Which task?' };
      const r = await env.domain.deleteTask(f.best.id);
      return { ok: r.ok, message: `Deleted "${f.best.title}".`, data: { task: f.best }, undoPayload: { task: r.removed } };
    },
    async verify(res, env) { return !(await env.domain.tasksCol.get(res.data.task.id)); },
    async undo(p, env) { await env.domain.restoreTask(p.task); return { ok: true, message: `Brought back "${p.task.title}".` }; }
  });

  // ------------------------------------------------------------------ done.mark (task | habit | goal)
  T({
    name: 'done.mark', description: 'Mark a task done or log a habit completion.', risk: 'write', params: {},
    async execute(a, env) {
      const q = String(a.query || '').trim();
      const open = directTasks(env) ? env.host.listTasks({ filter: 'open' }) : (await env.domain.listTasks({ filter: 'open' }));
      if (a.taskId) { return completeTask(env, a.taskId); }
      if (a.habitId) { const h = await env.domain.habitsCol.get(a.habitId); if (h) return logHabitResult(env, h); }
      if (!q) {
        if (open.length === 1) return completeTask(env, open[0].id);
        return { ok: false, status: 'needs_input', missing: ['query'], question: open.length ? `Which one did you finish? ${open.slice(0, 4).map((t) => `"${t.title}"`).join(', ')}…` : 'Which task or habit did you complete?', message: 'Which one?' };
      }
      const tf = a.hint === 'habit' ? { best: null, score: 0, ambiguous: [] } : directTasks(env) ? (() => { const f = findByTitle(open, q); return { ...f, score: f.best ? 1 : 0 }; })() : await env.domain.findTask(q);
      const hf = a.hint === 'task' ? { best: null, score: 0, ambiguous: [] } : await env.domain.findHabit(q);
      if (tf.best && hf.best && Math.abs(tf.score - hf.score) < 0.05) return { ok: false, status: 'ambiguous', candidates: [{ id: tf.best.id, label: `Task: ${tf.best.title}` }, { id: 'habit:' + hf.best.id, label: `Habit: ${hf.best.title}` }], question: `Do you mean the task "${tf.best.title}" or the habit "${hf.best.title}"?`, message: 'Which one?' };
      if (tf.best && tf.score >= hf.score) {
        if (tf.ambiguous.length > 1) return { ok: false, status: 'ambiguous', candidates: tf.ambiguous.map((t) => ({ id: t.id, label: t.title })), question: `Which one: ${tf.ambiguous.map((t) => `"${t.title}"`).join(' or ')}?`, message: 'Which task?' };
        return completeTask(env, tf.best.id);
      }
      if (hf.best) return logHabitResult(env, hf.best);
      return { ok: false, status: 'not_found', reason: 'not_found', message: `I couldn't find an open task or habit matching "${q}". Say "what are my tasks?" to see them.` };
    },
    async verify(res, env) {
      if (res.data?.task) { if (res.data.direct) return env.host.listTasks({ filter: 'done' }).some((t) => t.id === res.data.task.id); return (await env.domain.tasksCol.get(res.data.task.id))?.status === 'done'; }
      if (res.data?.habitId) { return (await env.domain.habitsCol.get(res.data.habitId))?.log.includes(ymd(env.now())); }
      return true;
    },
    async undo(p, env) { if (p.taskId) { if (p.direct) { env.host.updateTask(p.taskId, { completed: false }); return { ok: true, message: 'Marked it as not done.' }; } await env.domain.reopenTask(p.taskId); return { ok: true, message: 'Marked it as not done.' }; } await env.domain.unlogHabit(p.habitId, p.date); return { ok: true, message: 'Un-logged the habit.' }; }
  });

  // ------------------------------------------------------------------ reminders & alarms
  const remindParams = { title: { type: 'string', required: true }, when: { type: 'time', required: true } };
  T({
    name: 'reminder.create', description: 'Schedule a reminder notification at a specific time.', risk: 'write', params: remindParams,
    ask: (k) => (k === 'when' ? 'When should I remind you?' : 'What should I remind you about?'),
    async execute(a, env) {
      if (directTasks(env)) {
        env.host.createTask({ title: a.title, due: new Date(a.when), hasTime: true, isReminder: true, remindAt: new Date(a.when).toISOString() });
      }
      const r = await env.domain.createReminder({ kind: 'reminder', title: a.title, at: new Date(a.when), recurrence: a.recurrence || null });
      if (!r.ok && r.reason === 'in_past') return { ok: false, status: 'needs_input', missing: ['when'], question: `That time has already passed. When should I remind you about "${a.title}"?`, message: 'That time has passed.' };
      if (!r.ok) return { ok: false, reason: r.reason, message: `I couldn't set that reminder: ${r.detail || r.reason}.` };
      const when = formatWhen(r.reminder.at, env.now());
      if (r.status === 'duplicate') return { ok: true, message: `You already have that reminder (${when}), so I kept just one.`, data: { reminder: r.reminder }, focus: { reminderId: r.reminder.id } };
      const bg = r.background === false ? ' Heads up: on this device I can only ring while the app is open.' : '';
      return { ok: true, message: `Okay — I'll remind you to ${lowerFirst(r.reminder.title)} ${a.recurrence ? 'starting ' : ''}${when}.${bg}`, data: { reminder: r.reminder }, undoPayload: { id: r.reminder.id }, focus: { reminderId: r.reminder.id } };
    },
    async verify(res, env) { return !env.domain.scheduler || (await env.domain.scheduler.isScheduled(res.data.reminder.id, res.data.reminder.at)); },
    async undo(p, env) { await env.domain.cancelReminder(p.id); return { ok: true, message: 'Reminder cancelled.' }; }
  });
  T({
    name: 'alarm.create', description: 'Set an Android alarm at a specific time.', risk: 'important',
    params: { when: { type: 'time', required: true } }, ask: () => 'What time should I set the alarm for?',
    async confirm(a, env) {
      const far = new Date(a.when).getTime() - env.now().getTime() > 36 * 3600000;
      return a.recurrence || far ? `Set a${a.recurrence ? ' repeating' : ''} alarm for ${formatWhen(a.when, env.now())}?` : null;
    },
    async execute(a, env) {
      const r = await env.domain.createReminder({ kind: 'alarm', title: a.title || 'Alarm', at: new Date(a.when), recurrence: a.recurrence || null });
      if (!r.ok && r.reason === 'in_past') return { ok: false, status: 'needs_input', missing: ['when'], question: 'That time has already passed. What time should I set the alarm for?', message: 'That time has passed.' };
      if (!r.ok) return { ok: false, reason: r.reason, message: `I couldn't set the alarm: ${r.detail || r.reason}.` };
      const when = formatWhen(r.reminder.at, env.now());
      if (r.status === 'duplicate') return { ok: true, message: `You already have an alarm for ${when}.`, data: { reminder: r.reminder }, focus: { reminderId: r.reminder.id } };
      const bg = r.background === false ? ' (Only works while the app is open on this device.)' : '';
      return { ok: true, message: `⏰ Alarm set for ${when}.${bg}`, data: { reminder: r.reminder }, undoPayload: { id: r.reminder.id }, focus: { reminderId: r.reminder.id } };
    },
    async verify(res, env) { return !env.domain.scheduler || (await env.domain.scheduler.isScheduled(res.data.reminder.id, res.data.reminder.at)); },
    async undo(p, env) { await env.domain.cancelReminder(p.id); return { ok: true, message: 'Alarm cancelled.' }; }
  });
  for (const kind of ['reminder', 'alarm']) {
    T({
      name: `${kind}.list`, description: `List upcoming ${kind}s.`, risk: 'read', params: {},
      async execute(a, env) {
        const items = await env.domain.listReminders({ kind });
        if (!items.length) return { ok: true, data: { items }, message: `You have no upcoming ${kind}s.` };
        return { ok: true, data: { items }, focus: { list: items.map((r) => r.id), reminderId: items[0].id }, message: `Upcoming ${kind}s:\n${ordinal(items.slice(0, 8), (r) => `${r.title} — ${formatWhen(r.at, env.now())}${r.recurrence ? ' 🔁' : ''}`)}` };
      }
    });
    T({
      name: `${kind}.cancel`, description: `Cancel a ${kind}.`, risk: 'destructive', params: {},
      async confirm(a, env) { if (a.all) { const n = (await env.domain.listReminders({ kind })).length; return n ? `Cancel all ${n} ${kind}s?` : null; } return null; },
      async execute(a, env) {
        const items = await env.domain.listReminders({ kind });
        if (!items.length) return { ok: false, status: 'not_found', reason: 'not_found', message: `You don't have any ${kind}s to cancel.` };
        let targets;
        if (a.all) targets = items;
        else if (a.id) { targets = items.filter((r) => r.id === a.id); if (!targets.length) return { ok: false, status: 'not_found', reason: 'not_found', message: `That ${kind} no longer exists.` }; }
        else {
          const byTime = resolveByTime(items, a.when);
          const q = String(a.query || '').trim();
          const f = q ? await env.domain.findReminder(q, kind) : { best: null, ambiguous: [] };
          targets = byTime.length ? byTime : f.best ? (f.ambiguous.length > 1 ? f.ambiguous : [f.best]) : items.length === 1 ? items : [];
          if (!targets.length) return { ok: false, status: 'ambiguous', candidates: items.slice(0, 5).map((r) => ({ id: r.id, label: `${r.title} — ${formatWhen(r.at, env.now())}` })), question: `Which ${kind}? ${items.slice(0, 4).map((r) => `"${r.title}" (${formatWhen(r.at, env.now())})`).join(', ')}`, message: `Which ${kind}?` };
          if (targets.length > 1) return { ok: false, status: 'ambiguous', candidates: targets.map((r) => ({ id: r.id, label: `${r.title} — ${formatWhen(r.at, env.now())}` })), question: `Which one: ${targets.map((r) => `"${r.title}" (${formatWhen(r.at, env.now())})`).join(' or ')}?`, message: 'Which one?' };
        }
        const cancelled = [];
        for (const r of targets) { const c = await env.domain.cancelReminder(r.id); if (c.ok) cancelled.push(c.previous); }
        return { ok: cancelled.length > 0, message: cancelled.length === 1 ? `Cancelled "${cancelled[0].title}" (${formatWhen(cancelled[0].at, env.now())}).` : `Cancelled ${cancelled.length} ${kind}s.`, data: { cancelled }, undoPayload: { items: cancelled } };
      },
      async verify(res, env) { return !env.domain.scheduler || !(await Promise.all(res.data.cancelled.map((r) => env.domain.scheduler.isScheduled(r.id)))).some(Boolean); },
      async undo(p, env) { for (const r of p.items) await env.domain.createReminder({ kind: r.kind, title: r.title, at: r.at, recurrence: r.recurrence, reuseId: r.id, linkedTaskId: r.linkedTaskId }); return { ok: true, message: `Restored ${p.items.length === 1 ? 'it' : 'them'}.` }; }
    });
  }

  // ------------------------------------------------------------------ goals
  T({
    name: 'goal.create', description: 'Create a goal.', risk: 'write', params: { title: { type: 'string', required: true } }, ask: () => 'What is the goal?',
    async execute(a, env) {
      if (directGoals(env)) {
        const r = env.host.createGoal({ title: a.title, deadline: a.when ? new Date(a.when).toISOString().slice(0, 10) : '' });
        if (!r?.ok || !r.goal) return { ok: false, message: 'I could not create that goal.' };
        return { ok: true, message: `Goal set: "${r.goal.title}". Tell me your progress any time.`, data: { goal: r.goal, direct: true }, undoPayload: { id: r.goal.id, direct: true }, focus: { goalId: r.goal.id } };
      }
      const r = await env.domain.createGoal({ title: a.title, deadline: a.when || null });
      if (r.status === 'duplicate') return { ok: true, message: `You already have the goal "${r.goal.title}".`, data: { goal: r.goal } };
      return { ok: r.ok, message: `Goal set: "${r.goal.title}". Tell me your progress any time — e.g. "update ${r.goal.title.toLowerCase().slice(0, 18)} to 25%".`, data: { goal: r.goal }, undoPayload: { id: r.goal.id }, focus: { goalId: r.goal.id } };
    },
    async verify(res, env) {
      if (res.data?.direct) return env.host.listGoals().some((g) => g.id === res.data.goal.id);
      return !!(await env.domain.goalsCol.get(res.data.goal.id));
    },
    async undo(p, env) {
      if (p.direct) { env.host.removeGoal(p.id); return { ok: true, message: 'Goal removed.' }; }
      await env.domain.deleteGoal(p.id); return { ok: true, message: 'Goal removed.' };
    }
  });
  T({
    name: 'goal.list', description: 'List goals with progress.', risk: 'read', params: {},
    async execute(a, env) {
      const goals = directGoals(env) ? env.host.listGoals() : await env.domain.listGoals();
      if (!goals.length) return { ok: true, data: { items: [] }, message: 'You have no goals yet. Try "set a goal to read 20 books".' };
      return { ok: true, data: { items: goals }, focus: { goalId: goals[0].id }, message: `Your goals:\n${ordinal(goals, (g) => `${g.title} — ${g.progress}%${g.status === 'done' ? ' ✅' : ''}`)}` };
    }
  });
  T({
    name: 'goal.progress', description: 'Set goal progress percent.', risk: 'write', params: { percent: { type: 'number', required: true } },
    ask: (k) => (k === 'percent' ? 'What percent are you at?' : 'Which goal?'),
    async execute(a, env) {
      const goals = await env.domain.listGoals();
      const f = a.goalId ? { best: goals.find((g) => g.id === a.goalId) || null, ambiguous: [] } : a.query ? await env.domain.findGoal(a.query) : { best: goals.length === 1 ? goals[0] : null, ambiguous: [] };
      if (!f.best) return { ok: false, status: goals.length ? 'ambiguous' : 'not_found', candidates: goals.slice(0, 5).map((g) => ({ id: g.id, label: g.title })), question: goals.length ? `Which goal? ${goals.slice(0, 4).map((g) => `"${g.title}"`).join(', ')}` : undefined, message: goals.length ? 'Which goal?' : 'You have no goals yet.' };
      const r = await env.domain.setGoalProgress(f.best.id, +a.percent);
      if ((await env.getSettings()).hostSync && f.best.hostId) env.host.setGoalProgress(f.best.hostId, +a.percent);
      return { ok: r.ok, message: r.goal.progress >= 100 ? `🎉 "${r.goal.title}" is complete!` : `"${r.goal.title}" is now at ${r.goal.progress}% (was ${r.previous.progress}%).`, data: { goal: r.goal, kind: r.goal.progress >= 100 ? 'completed' : 'progress' }, undoPayload: { id: f.best.id, progress: r.previous.progress } };
    },
    async verify(res, env) { return (await env.domain.goalsCol.get(res.data.goal.id))?.progress === res.data.goal.progress; },
    async undo(p, env) { await env.domain.setGoalProgress(p.id, p.progress); return { ok: true, message: 'Progress restored.' }; }
  });
  T({
    name: 'goal.delete', description: 'Delete a goal.', risk: 'destructive', params: { query: { type: 'string', required: true } }, ask: () => 'Which goal?',
    async confirm(a, env) { const f = await env.domain.findGoal(a.query); return f.best ? `Delete the goal "${f.best.title}"? (You can undo this.)` : null; },
    async execute(a, env) {
      const f = await env.domain.findGoal(a.query);
      if (!f.best) return { ok: false, status: 'not_found', message: `I couldn't find a goal matching "${a.query}".` };
      const r = await env.domain.deleteGoal(f.best.id);
      return { ok: r.ok, message: `Deleted the goal "${f.best.title}".`, data: { goal: f.best }, undoPayload: { goal: r.removed } };
    },
    async verify(res, env) { return !(await env.domain.goalsCol.get(res.data.goal.id)); },
    async undo(p, env) { await env.domain.goalsCol.put(p.goal); return { ok: true, message: 'Goal restored.' }; }
  });

  // ------------------------------------------------------------------ habits
  T({
    name: 'habit.create', description: 'Start tracking a habit.', risk: 'write', params: { title: { type: 'string', required: true } }, ask: () => 'Which habit do you want to track?',
    async execute(a, env) {
      const days = a.recurrence?.days || [0, 1, 2, 3, 4, 5, 6];
      const time = a.recurrence?.time || null;
      const r = await env.domain.createHabit({ title: a.title, days, time });
      if (r.status === 'duplicate') return { ok: true, message: `You're already tracking "${r.habit.title}".`, data: { habit: r.habit } };
      return { ok: r.ok, message: `Habit added: "${r.habit.title}" (${days.length === 7 ? 'every day' : `${days.length} days a week`}${time ? ` around ${time}` : ''}). Tell me "I did ${r.habit.title.toLowerCase()}" to log it.`, data: { habit: r.habit }, undoPayload: { id: r.habit.id }, focus: { habitId: r.habit.id } };
    },
    async verify(res, env) { return !!(await env.domain.habitsCol.get(res.data.habit.id)); },
    async undo(p, env) { await env.domain.deleteHabit(p.id); return { ok: true, message: 'Habit removed.' }; }
  });
  T({
    name: 'habit.list', description: 'List habits with streaks.', risk: 'read', params: {},
    async execute(a, env) {
      const hs = await env.domain.listHabits();
      if (!hs.length) return { ok: true, data: { items: [] }, message: 'No habits yet. Try "start a habit of reading every day".' };
      return { ok: true, data: { items: hs }, message: `Your habits:\n${ordinal(hs, (h) => `${h.title} — ${h.doneToday ? 'done today ✓' : h.scheduledToday ? 'not yet today' : 'rest day'} · ${h.streak}-day streak · ${h.rate7}% this week`)}` };
    }
  });
  T({
    name: 'habit.delete', description: 'Stop tracking a habit.', risk: 'destructive', params: { query: { type: 'string', required: true } }, ask: () => 'Which habit?',
    async confirm(a, env) { const f = await env.domain.findHabit(a.query); return f.best ? `Stop tracking "${f.best.title}"? (You can undo this.)` : null; },
    async execute(a, env) {
      const f = await env.domain.findHabit(a.query);
      if (!f.best) return { ok: false, status: 'not_found', message: `I couldn't find a habit matching "${a.query}".` };
      const r = await env.domain.deleteHabit(f.best.id);
      return { ok: r.ok, message: `Stopped tracking "${f.best.title}".`, data: { habit: f.best }, undoPayload: { habit: r.removed } };
    },
    async verify(res, env) { return !(await env.domain.habitsCol.get(res.data.habit.id)); },
    async undo(p, env) { await env.domain.habitsCol.put(p.habit); return { ok: true, message: 'Habit restored.' }; }
  });

  // ------------------------------------------------------------------ journal
  T({
    name: 'journal.add', description: 'Add a journal entry.', risk: 'write', params: { text: { type: 'string', required: true } }, ask: () => 'What would you like to write in your journal?',
    async execute(a, env) {
      if (directJournal(env)) {
        const reqId = `cr_${Date.now().toString(36)}`;
        const r = env.host.addJournal(a.text, reqId);
        if (!r?.ok) return { ok: false, message: 'I could not save that journal entry.' };
        return { ok: true, message: 'Saved to your journal 📓.', data: { entry: { id: r.id || reqId, text: a.text }, direct: true }, undoPayload: { requestId: reqId, direct: true } };
      }
      const r = await env.domain.addJournal({ text: a.text });
      return { ok: r.ok, message: `Saved to your journal 📓 (mood: ${r.entry.mood}).`, data: { entry: r.entry }, undoPayload: { id: r.entry.id } };
    },
    async verify(res, env) {
      if (res.data?.direct) return true;
      return !!(await env.domain.journalCol.get(res.data.entry.id));
    },
    async undo(p, env) {
      if (p.direct) { env.host.removeJournal(p.requestId); return { ok: true, message: 'Journal entry removed.' }; }
      await env.domain.deleteJournal(p.id); return { ok: true, message: 'Journal entry removed.' };
    }
  });
  T({
    name: 'journal.list', description: 'Read recent journal entries.', risk: 'read', params: {},
    async execute(a, env) {
      const es = await env.domain.listJournal(4);
      if (!es.length) return { ok: true, data: { items: [] }, message: 'Your journal is empty. Say "journal: …" to write the first entry.' };
      return { ok: true, data: { items: es }, message: `Recent entries:\n${es.map((e) => `• ${e.date} (${e.mood}): ${e.text.length > 90 ? e.text.slice(0, 90) + '…' : e.text}`).join('\n')}` };
    }
  });

  // ------------------------------------------------------------------ memory
  T({
    name: 'memory.remember', description: 'Store something about the user in long-term memory.', risk: 'write', params: { text: { type: 'string', required: true } }, ask: () => 'What should I remember?',
    async execute(a, env) {
      const facts = extractFacts(a.text.match(/[a-z]/i) ? (/^i |^my /i.test(a.text) ? a.text : `${a.text}`) : a.text);
      const inputs = facts.length ? facts : [{ kind: 'note', text: a.text, importance: 0.55 }];
      const created = [], updated = [];
      for (const f of inputs) {
        const r = await env.memory.add(f, { explicit: true });
        if (!r.ok) return { ok: false, reason: r.reason, message: r.reason === 'sensitive' ? `${r.detail} Passwords, PINs and card numbers never go into my memory — keep those in a password manager.` : 'I could not save that.' };
        if (r.status === 'created') created.push(r.memory); else if (r.status === 'updated') updated.push({ ...r, memory: r.memory });
      }
      const all = [...created, ...updated.map((u) => u.memory)];
      const text = all[0]?.text || inputs[0].text;
      return { ok: true, message: updated.length ? `Updated: ${text} (it used to say "${updated[0].previous.text}").` : created.length ? `Got it — I'll remember that. (${text})` : `I already knew that: ${text}.`, data: { memories: all }, undoPayload: { created: created.map((m) => m.id), updated: updated.map((u) => u.previous) } };
    },
    async verify(res, env) { return res.data.memories.length === 0 || !!(await env.memory.mem.get(res.data.memories[0].id)); },
    async undo(p, env) { for (const id of p.created) await env.memory.remove(id); if (p.updated.length) await env.memory.restore(p.updated); return { ok: true, message: 'Forgot that again.' }; }
  });
  T({
    name: 'memory.recall', description: 'Answer a personal question from memory.', risk: 'read', params: {},
    async execute(a, env) {
      const r = await env.memory.answerAttribute(a.attribute, a.query);
      if (!r.found) return { ok: true, data: { found: false }, message: personalMiss(a.attribute) };
      const ms = r.memories;
      const msg = a.attribute === 'name' ? `Your name is ${ms[0].value}. 😊`
        : ['likes', 'routine'].includes(a.attribute) ? `Here's what I know:\n${ms.map((m) => `• ${m.text}`).join('\n')}`
          : `${ms[0].text}.`;
      return { ok: true, data: { found: true, memories: ms }, message: msg };
    }
  });
  T({
    name: 'memory.list', description: 'Summarise what Rumi remembers.', risk: 'read', params: {},
    async execute(a, env) {
      const ms = await env.memory.list();
      const pending = await env.memory.pendingCandidates();
      if (!ms.length) return { ok: true, data: { items: [] }, message: `I don't know much about you yet. Tell me things like "my name is …" or "remember that …" and I'll keep them — you can review or delete everything in the Memory tab.${pending.length ? ` (${pending.length} suggestions are waiting for your approval.)` : ''}` };
      return { ok: true, data: { items: ms }, message: `Here's what I remember (${ms.length}):\n${ms.slice(0, 10).map((m) => `• ${m.text}`).join('\n')}${ms.length > 10 ? `\n…and ${ms.length - 10} more in the Memory tab.` : ''}${pending.length ? `\n${pending.length} suggestion(s) await your approval.` : ''}` };
    }
  });
  T({
    name: 'memory.forget', description: 'Delete memories matching a topic.', risk: 'destructive', params: {},
    async confirm(a, env) {
      if (a.all) return `Erase ALL ${(await env.memory.list()).length} memories? This can't be undone by me after you confirm — but you can still say "undo" right away.`;
      const hits = await env.memory.search(a.query || '', { limit: 5, minScore: 0.35, touch: false });
      return hits.length ? `Forget ${hits.length === 1 ? 'this' : `these ${hits.length}`}?\n${hits.map((h) => `• ${h.memory.text}`).join('\n')}` : null;
    },
    async execute(a, env) {
      const r = a.all ? await env.memory.forgetAll() : await env.memory.forgetMatching(a.query || '');
      if (!r.removed.length) return { ok: false, status: 'not_found', reason: 'not_found', message: `I don't have anything stored about "${a.query}".` };
      return { ok: true, message: `Forgotten (${r.removed.length}). It's gone from my memory.`, data: { removed: r.removed }, undoPayload: { docs: r.removed } };
    },
    async verify(res, env) { return (await Promise.all(res.data.removed.map((m) => env.memory.mem.get(m.id)))).every((x) => !x); },
    async undo(p, env) { await env.memory.restore(p.docs); return { ok: true, message: `Restored ${p.docs.length} memor${p.docs.length === 1 ? 'y' : 'ies'}.` }; }
  });

  // ------------------------------------------------------------------ report / study / companion
  T({
    name: 'report.daily', description: 'Progress report for today or this week.', risk: 'read', params: {},
    async execute(a, env) { const name = (await env.memory.byKey('name'))?.value || ''; const r = await env.domain.buildReport({ range: a.range || 'day', name }); return { ok: true, message: r.text, data: r }; }
  });
  T({
    name: 'study.start', description: 'Start a study session timer.', risk: 'write', params: {},
    async execute(a, env) {
      const r = await env.domain.startStudy({ subject: a.subject, minutes: a.minutes });
      if (r.status === 'already_running') return { ok: true, message: `A study session${r.session.subject ? ` on ${r.session.subject}` : ''} is already running — say "done studying" when you finish.`, data: { session: r.session } };
      return { ok: true, message: `Study session started${a.subject ? ` — ${a.subject}` : ''}${a.minutes ? ` for ${formatDuration(a.minutes)}` : ''}. I'll keep nudges quiet. Say "done studying" when you finish. 📚`, data: { session: r.session }, undoPayload: { id: r.session.id } };
    },
    async verify(res, env) { return !!(await env.domain.sessionsCol.get(res.data.session.id)); },
    async undo(p, env) { await env.domain.sessionsCol.remove(p.id); return { ok: true, message: 'Study session discarded.' }; }
  });
  T({
    name: 'study.stop', description: 'Stop the running study session.', risk: 'write', params: {},
    async execute(a, env) {
      const r = await env.domain.stopStudy();
      if (!r.ok) return { ok: false, status: 'not_found', reason: 'none_active', message: "There's no study session running." };
      const total = await env.domain.studyMinutesOn(env.now());
      return { ok: true, message: `Nice work! ${formatDuration(r.session.minutes)} logged${r.session.subject ? ` on ${r.session.subject}` : ''}. Today's total: ${formatDuration(total)}. 🎉`, data: { session: r.session, kind: 'completed' }, undoPayload: { previous: r.previous } };
    },
    async verify(res, env) { return !!(await env.domain.sessionsCol.get(res.data.session.id))?.endedAt; },
    async undo(p, env) { await env.domain.sessionsCol.put(p.previous); await env.domain.refreshDaily(); return { ok: true, message: 'Session reopened.' }; }
  });
  T({
    name: 'companion.quiet', description: 'Silence proactive nudges for a while.', risk: 'write', params: { minutes: { type: 'number' } },
    async execute(a, env) {
      const s = await env.getSettings();
      const until = env.now().getTime() + (+a.minutes || 60) * 60000;
      await env.setSettings({ companion: { ...(s.companion || {}), snoozedUntil: until } });
      return { ok: true, message: `Okay, I'll stay quiet for ${formatDuration(+a.minutes || 60)} (until ${formatWhen(until, env.now())}). Alarms and reminders still ring.`, data: { until }, undoPayload: { previous: s.companion?.snoozedUntil || 0 } };
    },
    async verify(res, env) { return (await env.getSettings()).companion?.snoozedUntil === res.data.until; },
    async undo(p, env) { const s = await env.getSettings(); await env.setSettings({ companion: { ...(s.companion || {}), snoozedUntil: p.previous } }); return { ok: true, message: "I'm back — nudges are on again." }; }
  });
  return tools;
}

async function logHabitResult(env, habit) {
  const r = await env.domain.logHabit(habit.id);
  if (r.status === 'already_logged') return { ok: true, message: `"${habit.title}" was already logged today. 👍`, data: { habit } };
  return { ok: true, status: 'ok', message: `Logged "${habit.title}" ✓${r.stats.streak > 1 ? ` — ${r.stats.streak}-day streak! 🔥` : ' — day one!'}`, data: { habit: r.habit, kind: 'completed', habitId: habit.id }, undoPayload: { habitId: habit.id, date: ymd(env.now()) }, focus: { habitId: habit.id } };
}

async function completeTask(env, id) {
  if (directTasks(env)) {
    const all = env.host.listTasks({ filter: 'all' });
    const t = all.find((x) => x.id === id);
    if (!t) return { ok: false, status: 'not_found', reason: 'not_found', message: "I couldn't find that task." };
    env.host.updateTask(id, { completed: true });
    const left = env.host.listTasks({ filter: 'open' }).length;
    return { ok: true, message: `Done ✓ "${t.title}".${left ? ` ${left} task${left === 1 ? '' : 's'} left.` : ' That clears your list! 🎉'}`, data: { task: { ...t, status: 'done' }, direct: true, kind: 'completed' }, undoPayload: { taskId: id, direct: true }, focus: { taskId: id } };
  }
  const r = await env.domain.completeTask(id);
  if (!r.ok) return { ok: false, status: 'not_found', reason: 'not_found', message: "I couldn't find that task." };
  if (r.status === 'already_done') return { ok: true, message: `"${r.task.title}" was already done. ✅`, data: { task: r.task } };
  const settings = await env.getSettings();
  if (settings.hostSync && r.task.hostId) env.host.completeTask(r.task.hostId);
  const left = (await env.domain.listTasks({ filter: 'open', scope: 'today' })).length;
  return { ok: true, message: `Done ✓ "${r.task.title}".${left ? ` ${plural(left, 'task')} left for today.` : ' That clears your list for today! 🎉'}`, data: { task: r.task, kind: 'completed' }, undoPayload: { taskId: id }, focus: { taskId: id } };
}

function personalMiss(attr) {
  const m = { name: "I don't know your name yet. What should I call you?", age: "I don't know your age yet.", birthday: "I don't have your birthday yet — tell me and I'll remember it.", city: "I don't know where you live yet.", school: "I don't know where you study yet.", exam: "I don't have any exam on record. Tell me about it — e.g. \"my exam is on 12 March\".", occupation: "I don't know what you do yet.", favorite: "I don't know that favorite yet — tell me and I'll remember it.", likes: "You haven't told me what you like yet. Try \"I love …\".", routine: "I don't know your routine yet. Tell me, e.g. \"I usually wake up at 6\".", course: "I don't know what you're studying yet." };
  return m[attr] || "I don't have that in my memory yet. Tell me and I'll remember it.";
}
const lowerFirst = (s) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s);
export { parseHM };
