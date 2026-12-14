// Claude Rumi — HostBridge: direct integration with Sheesh's Phone's ORIGINAL
// To-do, Goals, Habits, Journal, and Reminder systems via RumiEcosystem (or direct globals).
// Falls back cleanly when host apps are absent (e.g., isolated unit tests).

export function createHostBridge(win) {
  const eco = () => win?.RumiEcosystem?.apps || null;
  const todos = () => (win?.ShytphoneTodos && typeof win.ShytphoneTodos.list === 'function' ? win.ShytphoneTodos : null);
  const goals = () => (win?.ShytphoneGoals && typeof win.ShytphoneGoals.dailySnapshot === 'function' ? win.ShytphoneGoals : null);
  const habitsCore = () => (win?.ShytphoneHabits && typeof win.ShytphoneHabits.list === 'function' ? win.ShytphoneHabits : null);
  const journal = () => (win?.ShytphoneClaudeJournal && typeof win.ShytphoneClaudeJournal.createRumiNote === 'function' ? win.ShytphoneClaudeJournal : null);
  const safe = (fn, fallback) => { try { return fn(); } catch (_) { return fallback; } };
  const pad = (n) => String(n).padStart(2, '0');

  function toYmd(d) {
    if (!d) return '';
    const dt = d instanceof Date ? d : new Date(d);
    if (Number.isNaN(dt.getTime())) return '';
    return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
  }
  function toHm(d) {
    if (!d) return '';
    const dt = d instanceof Date ? d : new Date(d);
    if (Number.isNaN(dt.getTime())) return '';
    return `${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
  }

  function normalizeHostTask(t) {
    let dueMs = null;
    if (t.due) {
      const dt = new Date(`${t.due}T${t.dueTime || '09:00'}:00`);
      if (!Number.isNaN(dt.getTime())) dueMs = dt.getTime();
    }
    return {
      id: t.id,
      title: t.title,
      notes: t.notes || '',
      priority: t.priority || 'none',
      status: t.completed ? 'done' : 'open',
      due: dueMs,
      dueStr: t.due || '',
      hasTime: Boolean(t.dueTime),
      overdue: Boolean(!t.completed && dueMs && dueMs < Date.now()),
      isReminder: Boolean(t.isReminder),
      remindAt: t.remindAt || '',
      rumiReminderEnabled: t.rumiReminderEnabled !== false
    };
  }

  return {
    hasDirectAccess: () => Boolean(eco()?.todos?.available?.() || todos()),
    describe: () => ({
      tasks: Boolean(eco()?.todos?.available?.() || todos()),
      goals: Boolean(eco()?.goals?.available?.() || goals()),
      habits: Boolean(eco()?.habits?.available?.() || habitsCore()),
      journal: Boolean(eco()?.journal?.available?.() || journal())
    }),

    // ---- Direct Original To-Do & Reminders ----
    listTasks({ filter = 'open' } = {}) {
      const e = eco()?.todos;
      const raw = e?.available?.() ? e.list() : (todos()?.list?.() || []);
      const mapped = raw.map(normalizeHostTask);
      if (filter === 'open') return mapped.filter((t) => t.status === 'open');
      if (filter === 'done') return mapped.filter((t) => t.status === 'done');
      if (filter === 'overdue') return mapped.filter((t) => t.status === 'open' && t.overdue);
      return mapped;
    },
    createTask({ title, due = null, hasTime = false, priority = 'none', isReminder = false, remindAt = '' } = {}, actionId = '') {
      const dueStr = due ? toYmd(due) : '';
      const dueTime = due && hasTime ? toHm(due) : '';
      const payload = {
        title: String(title || '').trim(),
        due: dueStr,
        dueTime,
        priority: priority || 'none',
        subtasks: [],
        completed: false,
        ...(isReminder ? { isReminder: true, rumiReminderEnabled: true, remindAt: remindAt || (due ? new Date(due).toISOString() : '') } : {})
      };
      const e = eco()?.todos;
      if (e?.available?.()) {
        const res = e.create(payload, actionId || `cr_${Date.now().toString(36)}`);
        return res?.ok ? { ok: true, task: normalizeHostTask(res.task), raw: res.task } : { ok: false, reason: res?.error || 'create_failed' };
      }
      const api = todos();
      if (!api) return { ok: false, reason: 'host_unavailable' };
      return safe(() => {
        const id = actionId || `cr_${Date.now().toString(36)}`;
        const res = api.createFromRumi ? api.createFromRumi(payload, id) : { ok: true, task: api.create(payload) };
        return res?.ok && res.task ? { ok: true, task: normalizeHostTask(res.task), raw: res.task } : { ok: false, reason: 'create_failed' };
      }, { ok: false, reason: 'host_error' });
    },
    updateTask(id, patch = {}) {
      const apiPatch = { ...patch };
      if (patch.due !== undefined) {
        apiPatch.due = patch.due ? toYmd(patch.due) : '';
        if (patch.hasTime && patch.due) apiPatch.dueTime = toHm(patch.due);
      }
      if (patch.status) {
        apiPatch.completed = patch.status === 'done';
        delete apiPatch.status;
      }
      const e = eco()?.todos;
      if (e?.available?.()) return safe(() => e.update(id, apiPatch), null);
      return safe(() => todos()?.update?.(id, apiPatch) || null, null);
    },
    deleteTask(id) {
      const e = eco()?.todos;
      if (e?.available?.()) return e.remove(id);
      return safe(() => todos()?.removeFromRumi?.(id) || { ok: false }, { ok: false });
    },
    restoreTask(task) {
      const e = eco()?.todos;
      if (e?.available?.()) return e.restore(task);
      return safe(() => todos()?.restoreFromRumi?.(task) || { ok: false }, { ok: false });
    },
    completeTask(hostId) {
      const res = this.updateTask(hostId, { completed: true });
      return res ? { ok: true } : { ok: false, reason: 'host_unavailable' };
    },

    // ---- Direct Original Goals ----
    listGoals() {
      const e = eco()?.goals;
      if (e?.available?.()) return e.list();
      return safe(() => goals()?.dailySnapshot?.() || [], []);
    },
    createGoal({ title, deadline = '' } = {}, actionId = '') {
      const e = eco()?.goals;
      if (e?.available?.()) return e.create({ title, targetDate: deadline }, actionId);
      const api = goals();
      if (!api?.createFromRumi) return { ok: false, reason: 'host_unavailable' };
      return safe(() => api.createFromRumi({ title, targetDate: deadline }, actionId || `cr_g_${Date.now().toString(36)}`), { ok: false });
    },
    setGoalProgress(hostId, pct) {
      const e = eco()?.goals;
      if (e?.available?.()) return e.setProgress(hostId, pct);
      const api = goals();
      if (!api || !hostId) return { ok: false, reason: 'host_unavailable' };
      return safe(() => api.setProgressFromRumi(hostId, pct), { ok: false, reason: 'host_error' });
    },
    removeGoal(hostId) {
      const e = eco()?.goals;
      if (e?.available?.()) return e.remove(hostId);
      return safe(() => goals()?.removeFromRumi?.(hostId) || { ok: false }, { ok: false });
    },

    // ---- Direct Original Habits ----
    listHabits() {
      const e = eco()?.habits;
      if (e?.available?.()) return e.list();
      const C = habitsCore();
      if (!C?.list) return [];
      const today = C.ymd?.() || new Date().toISOString().slice(0, 10);
      return safe(() => (C.list('h') || []).map((h) => ({ ...h, doneToday: Boolean(C.done?.(h, today) || C.done?.(h.id, today)), streak: Number(C.streak?.(h.id) || 0) })), []);
    },
    createHabit({ title, time = '' } = {}, actionId = '') {
      const e = eco()?.habits;
      if (e?.available?.()) return e.create({ title, time }, actionId);
      return { ok: false, reason: 'host_unavailable' };
    },
    checkinHabit(id) {
      const e = eco()?.habits;
      if (e?.available?.()) return e.checkin(id);
      return { ok: false, reason: 'host_unavailable' };
    },

    // ---- Direct Original Journal ----
    addJournal(text, actionId = '') {
      const e = eco()?.journal;
      if (e?.available?.()) return e.add(text, { requestId: actionId || `cr_j_${Date.now().toString(36)}` });
      const api = journal();
      if (!api) return { ok: false, reason: 'host_unavailable' };
      return safe(() => api.createRumiNote(text, { requestId: actionId || `cr_j_${Date.now().toString(36)}` }), { ok: false });
    },
    removeJournal(requestId) {
      const e = eco()?.journal;
      if (e?.available?.()) return e.remove(requestId);
      return safe(() => journal()?.removeRumiNote?.(requestId) || { ok: false }, { ok: false });
    },
    listJournal() {
      const e = eco()?.journal;
      if (e?.available?.()) return e.list();
      return [];
    },

    // ---- Backwards-compatible mirror methods ----
    mirrorTask(task) { return this.createTask(task, `rumi2:${task.id}`); },
    mirrorGoal(goal) { return this.createGoal({ title: goal.title, deadline: goal.deadline || '' }, `rumi2:${goal.id}`); }
  };
}

export const NullHost = {
  hasDirectAccess: () => false,
  describe: () => ({ tasks: false, goals: false, habits: false, journal: false }),
  mirrorTask: () => ({ ok: false, reason: 'host_unavailable' }),
  completeTask: () => ({ ok: false }),
  mirrorGoal: () => ({ ok: false }),
  setGoalProgress: () => ({ ok: false })
};
