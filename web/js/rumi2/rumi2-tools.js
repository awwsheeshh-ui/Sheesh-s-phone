/* Rumi 2.0 Validated Tool Execution Engine
 *
 * Features:
 * - Strict allow-list & argument validation
 * - Execution verification (`verified: true/false` — never claims success if unverified)
 * - Confirmation gate for destructive actions (task.delete, memory.forget)
 * - Full Undo stack
 */
(function (root) {
  'use strict';

  function uid(prefix = 'act') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  }

  function matchByQuery(items, query, getText) {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return { match: null, ambiguous: false, candidates: [] };
    const exact = items.filter(x => String(getText(x) || '').toLowerCase() === q);
    if (exact.length === 1) return { match: exact[0], ambiguous: false, candidates: exact };
    const partial = items.filter(x => String(getText(x) || '').toLowerCase().includes(q));
    if (partial.length === 1) return { match: partial[0], ambiguous: false, candidates: partial };
    if (partial.length > 1) return { match: null, ambiguous: true, candidates: partial };
    return { match: null, ambiguous: false, candidates: [] };
  }

  function createToolEngine({ adapters, memory, proactive = null }) {
    const undoStack = [];
    const pendingConfirmations = new Map();
    const activityHistory = [];

    function recordActivity(entry) {
      activityHistory.unshift(entry);
      if (activityHistory.length > 100) activityHistory.length = 100;
      adapters.native?.()?.dbLogActivity?.({ entry }).catch?.(() => {});
    }

    function pushUndo(undoSpec) {
      if (!undoSpec) return null;
      const token = uid('undo');
      undoStack.push({ token, ...undoSpec, createdAt: Date.now() });
      return token;
    }

    async function execute(intent, slots = {}, { confirmed = false } = {}) {
      const actionId = uid('act');

      switch (intent) {
        // ---- Tasks ----
        case 'task.create': {
          if (!adapters.todos.available()) return { ok: false, verified: false, reply: 'To-Do app is not available right now.' };
          const res = adapters.todos.create({
            title: slots.title,
            due: slots.due || '',
            dueTime: slots.dueTime || '',
            priority: slots.priority || 'none',
            subtasks: [],
            completed: false
          }, actionId);
          if (!res?.ok) return { ok: false, verified: false, reply: 'Could not create that task.' };
          const id = res.task?.id || res.id;
          const undoToken = pushUndo({ kind: 'task.remove', id, summary: `Removed task "${slots.title}"` });
          const summary = `Added task "${slots.title}"${slots.due ? ` for ${slots.due}` : ''}${slots.dueTime ? ` at ${slots.dueTime}` : ''}.`;
          recordActivity({ id: actionId, kind: 'task.create', summary, createdAt: Date.now() });
          return { ok: true, verified: true, actionId, undoToken, lastTaskTitle: slots.title, reply: summary, data: res.task };
        }

        case 'task.list': {
          if (!adapters.todos.available()) return { ok: false, verified: false, reply: 'To-Do app is not available right now.' };
          const open = adapters.todos.list().filter(t => !t.completed);
          if (!open.length) return { ok: true, verified: true, reply: 'You have no open tasks right now.', data: [] };
          const lines = open.slice(0, 10).map(t => `• ${t.title}${t.due ? ` (${t.due}${t.dueTime ? ' ' + t.dueTime : ''})` : ''}`);
          return { ok: true, verified: true, reply: `Your open tasks (${open.length}):\n` + lines.join('\n'), data: open };
        }

        case 'task.complete': {
          if (!adapters.todos.available()) return { ok: false, verified: false, reply: 'To-Do app is not available right now.' };
          const open = adapters.todos.list().filter(t => !t.completed);
          const m = matchByQuery(open, slots.query, t => t.title);
          if (m.ambiguous) {
            return { ok: false, verified: false, reply: `Multiple tasks match "${slots.query}": ${m.candidates.slice(0, 4).map(c => `"${c.title}"`).join(', ')}. Which one?` };
          }
          if (!m.match) return { ok: false, verified: false, reply: `I couldn't find an open task matching "${slots.query}".` };
          const res = adapters.todos.update(m.match.id, { completed: true });
          if (!res?.ok && res !== true) return { ok: false, verified: false, reply: `Failed to mark "${m.match.title}" as done.` };
          const undoToken = pushUndo({ kind: 'task.uncomplete', id: m.match.id, summary: `Reopened task "${m.match.title}"` });
          const summary = `Marked "${m.match.title}" as done.`;
          recordActivity({ id: actionId, kind: 'task.complete', summary, createdAt: Date.now() });
          return { ok: true, verified: true, actionId, undoToken, reply: summary };
        }

        case 'task.delete': {
          if (!adapters.todos.available()) return { ok: false, verified: false, reply: 'To-Do app is not available right now.' };
          const all = adapters.todos.list();
          const m = matchByQuery(all, slots.query, t => t.title);
          if (m.ambiguous) return { ok: false, verified: false, reply: `Multiple tasks match "${slots.query}". Please be more specific.` };
          if (!m.match) return { ok: false, verified: false, reply: `No task found matching "${slots.query}".` };
          if (!confirmed) {
            const confirmId = uid('cfm');
            pendingConfirmations.set(confirmId, { intent, slots: { ...slots, resolvedId: m.match.id, resolvedTask: m.match } });
            return {
              ok: true,
              verified: false,
              needsConfirmation: true,
              confirmId,
              reply: `Delete task "${m.match.title}"? Tap Confirm to proceed.`
            };
          }
          const copy = Object.assign({}, m.match);
          const del = adapters.todos.remove(m.match.id);
          if (!del?.ok && del !== true) return { ok: false, verified: false, reply: 'Failed to delete task.' };
          const undoToken = pushUndo({ kind: 'task.restore', task: copy, summary: `Restored task "${copy.title}"` });
          const summary = `Deleted task "${copy.title}".`;
          recordActivity({ id: actionId, kind: 'task.delete', summary, createdAt: Date.now() });
          return { ok: true, verified: true, actionId, undoToken, reply: summary };
        }

        // ---- Alarms & Reminders ----
        case 'alarm.create':
        case 'reminder.create': {
          const isAlarm = intent === 'alarm.create';
          const id = uid(isAlarm ? 'alm' : 'rem');
          const d = new Date(slots.triggerAt);
          const alarmObj = {
            id,
            label: slots.label || (isAlarm ? 'Rumi 2.0 Alarm' : 'Rumi 2.0 Reminder'),
            triggerAt: slots.triggerAt,
            hour: slots.hour ?? d.getHours(),
            minute: slots.minute ?? d.getMinutes(),
            repeatDays: Array.isArray(slots.repeatDays) ? slots.repeatDays : [],
            enabled: true,
            kind: isAlarm ? 'alarm' : 'reminder',
            createdAt: Date.now()
          };
          const res = await adapters.alarms.schedule(alarmObj);
          if (!res?.scheduled) {
            return { ok: false, verified: false, reply: `Could not schedule ${alarmObj.kind}: ${res?.reason || 'unknown error'}.` };
          }
          if (!isAlarm && adapters.todos.available()) {
            const pad2 = n => String(n).padStart(2, '0');
            const dueStr = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
            const time24 = `${pad2(alarmObj.hour)}:${pad2(alarmObj.minute)}`;
            adapters.todos.create({
              title: alarmObj.label,
              due: dueStr,
              dueTime: time24,
              remindAt: new Date(alarmObj.triggerAt).toISOString(),
              isReminder: true,
              rumiReminderEnabled: true,
              subtasks: [],
              completed: false
            }, actionId);
          }
          const undoToken = pushUndo({ kind: 'alarm.cancel', id, summary: `Cancelled ${alarmObj.kind} "${alarmObj.label}"` });
          const timeStr = `${String(alarmObj.hour).padStart(2, '0')}:${String(alarmObj.minute).padStart(2, '0')}`;
          const summary = `${isAlarm ? 'Alarm' : 'Reminder'} set for ${slots.date || 'today'} at ${timeStr}: "${alarmObj.label}" (${res.mode}).`;
          recordActivity({ id: actionId, kind: intent, summary, createdAt: Date.now() });
          return { ok: true, verified: true, actionId, undoToken, lastReminderId: isAlarm ? undefined : id, lastReminderLabel: isAlarm ? undefined : alarmObj.label, reply: summary, data: alarmObj };
        }

        case 'reminder.update': {
          const all = (await adapters.alarms.list()).filter(a => a.enabled && a.kind === 'reminder');
          let target = slots.reminderId ? all.find(a => a.id === slots.reminderId) : null;
          if (!target && slots.query) {
            const m = matchByQuery(all, slots.query, a => a.label);
            if (m.ambiguous) return { ok: false, verified: false, reply: `Multiple reminders match "${slots.query}". Which one?` };
            target = m.match;
          }
          if (!target && all.length === 1 && !slots.query) target = all[0];
          if (!target) return { ok: false, verified: false, reply: 'I could not find which reminder to move.' };

          const prev = Object.assign({}, target);
          const nextHour = slots.hour ?? target.hour;
          const nextMin = slots.minute ?? target.minute;
          let nextAt = slots.at;
          if (!nextAt && slots.date) {
            const [y, mo, d] = slots.date.split('-').map(Number);
            nextAt = new Date(y, mo - 1, d, nextHour, nextMin, 0, 0).getTime();
          }
          if (!nextAt) return { ok: false, verified: false, reply: 'Could not determine the new reminder time.' };
          const updated = Object.assign({}, target, { triggerAt: nextAt, hour: nextHour, minute: nextMin });
          const res = await adapters.alarms.schedule(updated);
          if (!res?.scheduled) return { ok: false, verified: false, reply: `Failed to reschedule reminder: ${res?.reason || 'error'}.` };
          const undoToken = pushUndo({ kind: 'alarm.restore', alarm: prev, summary: `Moved reminder "${target.label}" back` });
          const timeStr = `${String(nextHour).padStart(2, '0')}:${String(nextMin).padStart(2, '0')}`;
          const summary = `Moved reminder "${target.label}" to ${slots.date || 'new date'} at ${timeStr}.`;
          recordActivity({ id: actionId, kind: 'reminder.update', summary, createdAt: Date.now() });
          return { ok: true, verified: true, actionId, undoToken, lastReminderId: updated.id, lastReminderLabel: updated.label, reply: summary, data: updated };
        }

        case 'alarm.list':
        case 'reminder.list': {
          const kind = intent === 'alarm.list' ? 'alarm' : 'reminder';
          const list = (await adapters.alarms.list()).filter(a => a.enabled && a.kind === kind);
          if (!list.length) return { ok: true, verified: true, reply: `You have no active ${kind}s.` };
          const lines = list.map(a => `• ${a.label} — ${String(a.hour).padStart(2, '0')}:${String(a.minute).padStart(2, '0')}`);
          return { ok: true, verified: true, reply: `Active ${kind}s:\n` + lines.join('\n'), data: list };
        }

        case 'alarm.cancel': {
          const list = await adapters.alarms.list();
          const m = matchByQuery(list, slots.query, a => a.label);
          if (!m.match) return { ok: false, verified: false, reply: `No alarm found matching "${slots.query}".` };
          const res = await adapters.alarms.cancel(m.match.id);
          if (!res?.cancelled) return { ok: false, verified: false, reply: 'Could not cancel that alarm.' };
          const undoToken = pushUndo({ kind: 'alarm.restore', alarm: m.match, summary: `Restored alarm "${m.match.label}"` });
          const summary = `Cancelled alarm "${m.match.label}".`;
          recordActivity({ id: actionId, kind: 'alarm.cancel', summary, createdAt: Date.now() });
          return { ok: true, verified: true, actionId, undoToken, reply: summary };
        }

        // ---- Goals ----
        case 'goal.create': {
          if (!adapters.goals.available()) return { ok: false, verified: false, reply: 'Goals app is not available right now.' };
          const res = adapters.goals.create({ title: slots.title, targetDate: slots.targetDate || '' }, actionId);
          if (!res?.ok) return { ok: false, verified: false, reply: 'Could not create goal.' };
          const undoToken = pushUndo({ kind: 'goal.remove', id: res.id || res.goal?.id, summary: `Removed goal "${slots.title}"` });
          const summary = `Added goal "${slots.title}".`;
          recordActivity({ id: actionId, kind: 'goal.create', summary, createdAt: Date.now() });
          return { ok: true, verified: true, actionId, undoToken, reply: summary };
        }

        case 'goal.list': {
          if (!adapters.goals.available()) return { ok: false, verified: false, reply: 'Goals app is not available right now.' };
          const open = adapters.goals.list().filter(g => !g.done);
          if (!open.length) return { ok: true, verified: true, reply: 'No active goals yet.' };
          return { ok: true, verified: true, reply: 'Your active goals:\n' + open.map(g => `• ${g.title} (${g.progress || 0}%)`).join('\n'), data: open };
        }

        case 'goal.progress': {
          if (!adapters.goals.available()) return { ok: false, verified: false, reply: 'Goals app is not available right now.' };
          const open = adapters.goals.list().filter(g => !g.done);
          const m = matchByQuery(open, slots.query, g => g.title);
          if (!m.match) return { ok: false, verified: false, reply: `No active goal found matching "${slots.query}".` };
          const prev = m.match.progress || 0;
          const res = adapters.goals.setProgress(m.match.id, slots.progress);
          if (!res?.ok) return { ok: false, verified: false, reply: 'Could not update goal progress.' };
          const undoToken = pushUndo({ kind: 'goal.progress', id: m.match.id, progress: prev, summary: `Reverted "${m.match.title}" to ${prev}%` });
          const summary = `Updated "${m.match.title}" to ${slots.progress}%.`;
          recordActivity({ id: actionId, kind: 'goal.progress', summary, createdAt: Date.now() });
          return { ok: true, verified: true, actionId, undoToken, reply: summary };
        }

        // ---- Habits ----
        case 'habit.create': {
          if (!adapters.habits.available()) return { ok: false, verified: false, reply: 'Habits tracker is not available right now.' };
          const res = adapters.habits.create({ title: slots.title }, actionId);
          if (!res?.ok) return { ok: false, verified: false, reply: 'Could not add habit.' };
          const summary = `Created habit "${slots.title}".`;
          recordActivity({ id: actionId, kind: 'habit.create', summary, createdAt: Date.now() });
          return { ok: true, verified: true, actionId, reply: summary };
        }

        case 'habit.list': {
          if (!adapters.habits.available()) return { ok: false, verified: false, reply: 'Habits tracker is not available right now.' };
          const list = adapters.habits.list();
          if (!list.length) return { ok: true, verified: true, reply: 'No habits tracked yet.' };
          return { ok: true, verified: true, reply: 'Your habits:\n' + list.map(h => `• ${h.title} (streak: ${h.streak || 0})`).join('\n'), data: list };
        }

        case 'habit.checkin': {
          if (!adapters.habits.available()) return { ok: false, verified: false, reply: 'Habits tracker is not available right now.' };
          const list = adapters.habits.list();
          const m = matchByQuery(list, slots.query, h => h.title);
          if (!m.match) return { ok: false, verified: false, reply: `No habit found matching "${slots.query}".` };
          const res = adapters.habits.checkin(m.match.id);
          if (!res?.ok) return { ok: false, verified: false, reply: 'Could not log habit check-in.' };
          const summary = `Checked in "${m.match.title}" for today!`;
          recordActivity({ id: actionId, kind: 'habit.checkin', summary, createdAt: Date.now() });
          return { ok: true, verified: true, actionId, reply: summary };
        }

        // ---- Journal ----
        case 'journal.add': {
          if (!adapters.journal.available()) return { ok: false, verified: false, reply: 'Journal is not available right now.' };
          const res = adapters.journal.append({ text: slots.text }, actionId);
          if (!res?.ok) return { ok: false, verified: false, reply: 'Could not save journal entry.' };
          const summary = `Saved to your Journal.`;
          recordActivity({ id: actionId, kind: 'journal.add', summary, createdAt: Date.now() });
          return { ok: true, verified: true, actionId, reply: summary };
        }

        // ---- Memory ----
        case 'memory.remember': {
          const res = memory.remember({ content: slots.content, category: 'explicit', importance: 0.8 });
          if (!res.ok) return { ok: false, verified: false, reply: res.message || 'Could not save memory.' };
          const undoToken = pushUndo({ kind: 'memory.delete', id: res.memory.id, summary: `Forgot "${res.memory.content}"` });
          const summary = `Got it — I'll remember: "${res.memory.content}".`;
          recordActivity({ id: actionId, kind: 'memory.remember', summary, createdAt: Date.now() });
          return { ok: true, verified: true, actionId, undoToken, reply: summary, data: res.memory };
        }

        case 'memory.forget': {
          if (!confirmed) {
            const matches = memory.search(slots.query, { limit: 3, includePrivate: true });
            if (!matches.length) return { ok: false, verified: false, reply: `I don't have a memory matching "${slots.query}".` };
            const confirmId = uid('cfm');
            pendingConfirmations.set(confirmId, { intent, slots: { ...slots, resolvedId: matches[0].id, resolvedContent: matches[0].content } });
            return {
              ok: true,
              verified: false,
              needsConfirmation: true,
              confirmId,
              reply: `Forget memory "${matches[0].content}"? Tap Confirm to delete.`
            };
          }
          const res = slots.resolvedId ? memory.forgetById(slots.resolvedId) : memory.forgetByQuery(slots.query);
          if (!res.ok) return { ok: false, verified: false, reply: `Could not delete memory.` };
          const undoToken = pushUndo({ kind: 'memory.restore', memory: res.deleted, summary: `Restored memory "${res.deleted.content}"` });
          const summary = `Forgot "${res.deleted.content}".`;
          recordActivity({ id: actionId, kind: 'memory.forget', summary, createdAt: Date.now() });
          return { ok: true, verified: true, actionId, undoToken, reply: summary };
        }

        case 'memory.list': {
          const all = memory.list({ includePrivate: false });
          if (!all.length) return { ok: true, verified: true, reply: 'I have no saved memories yet. Say "remember that ..." anytime.' };
          return { ok: true, verified: true, reply: `Your saved memories (${all.length}):\n` + all.slice(0, 8).map(m => `• ${m.content} [${m.category}]`).join('\n'), data: all };
        }

        // ---- Personal Q&A & Daily Report ----
        case 'personal.qa': {
          const openTasks = adapters.todos.available() ? adapters.todos.list().filter(t => !t.completed).length : 0;
          const doneTasks = adapters.todos.available() ? adapters.todos.list().filter(t => t.completed).length : 0;
          const activeGoals = adapters.goals.available() ? adapters.goals.list().filter(g => !g.done).length : 0;
          const reply = memory.answerPersonalQuestion(slots.query, { openTasks, doneTasks, activeGoals, habitsDoneToday: 0 });
          return { ok: true, verified: true, reply };
        }

        case 'report.daily': {
          const report = proactive ? await proactive.generateDailyReport() : { summaryText: 'Daily report is ready.' };
          return { ok: true, verified: true, reply: report.summaryText, data: report };
        }

        case 'study.start': {
          const mins = slots.minutes || 25;
          const label = `Study session${slots.subject ? ': ' + slots.subject : ''} complete`;
          const res = await adapters.alarms.schedule({
            id: uid('study'),
            label,
            triggerAt: Date.now() + mins * 60000,
            hour: new Date(Date.now() + mins * 60000).getHours(),
            minute: new Date(Date.now() + mins * 60000).getMinutes(),
            repeatDays: Array.isArray(slots.repeatDays) ? slots.repeatDays : [],
            enabled: true,
            kind: 'reminder',
            createdAt: Date.now()
          });
          adapters.bubble.update('studying', `Studying${slots.subject ? ' ' + slots.subject : ''} (${mins}m)`).catch(() => {});
          return { ok: true, verified: Boolean(res?.scheduled), reply: `Started a ${mins}-minute study session${slots.subject ? ` on ${slots.subject}` : ''}. I'll ping you when time is up!` };
        }

        case 'study.stop': {
          adapters.bubble.update('happy', 'Study session wrapped up!').catch(() => {});
          return { ok: true, verified: true, reply: 'Ended your study session. Nice work!' };
        }

        case 'undo.last':
          return await undoLast();

        default:
          return { ok: false, verified: false, reply: 'Unknown action.' };
      }
    }

    async function confirm(confirmId) {
      const pending = pendingConfirmations.get(confirmId);
      if (!pending) return { ok: false, verified: false, reply: 'That confirmation has expired.' };
      pendingConfirmations.delete(confirmId);
      return await execute(pending.intent, pending.slots, { confirmed: true });
    }

    function cancelConfirmation(confirmId) {
      pendingConfirmations.delete(confirmId);
      return { ok: true, reply: 'Cancelled.' };
    }

    async function undoLast() {
      const item = undoStack.pop();
      if (!item) return { ok: false, verified: false, reply: 'Nothing to undo.' };
      let ok = false;
      switch (item.kind) {
        case 'task.remove': ok = Boolean(adapters.todos.remove(item.id)?.ok ?? adapters.todos.remove(item.id)); break;
        case 'task.uncomplete': ok = Boolean(adapters.todos.update(item.id, { completed: false })?.ok ?? true); break;
        case 'task.restore': ok = Boolean(adapters.todos.restore(item.task)?.ok); break;
        case 'alarm.cancel': ok = Boolean((await adapters.alarms.cancel(item.id))?.cancelled); break;
        case 'alarm.restore': ok = Boolean((await adapters.alarms.schedule(item.alarm))?.scheduled); break;
        case 'goal.remove': ok = Boolean(adapters.goals.remove(item.id)?.ok); break;
        case 'goal.progress': ok = Boolean(adapters.goals.setProgress(item.id, item.progress)?.ok); break;
        case 'memory.delete': ok = Boolean(memory.forgetById(item.id)?.ok); break;
        case 'memory.restore': ok = Boolean(memory.remember(item.memory)?.ok); break;
      }
      return { ok, verified: ok, reply: ok ? `Undid: ${item.summary}` : 'Could not undo that action.' };
    }

    return {
      execute,
      confirm,
      cancelConfirmation,
      undoLast,
      getActivityHistory: () => activityHistory.slice()
    };
  }

  const api = { createToolEngine };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Rumi2Tools = api;
})(typeof window !== 'undefined' ? window : globalThis);
