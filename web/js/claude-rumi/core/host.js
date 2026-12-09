// Rumi 2.0 — HostBridge: the ONLY place Rumi 2.0 touches other Sheesh's Phone apps.
//
// Contract (documented in docs/RUMI_2_HOST_INTERFACES.md):
//   * Rumi 2.0 owns its data. Mirroring to host apps is optional (settings.hostSync) and one-way:
//     Rumi 2.0 -> host. It never reads host storage and never mutates host-created items.
//   * Mirrored tasks are created with `rumiReminderEnabled:false` so the host does not schedule a second
//     reminder for the same task (single owner of notifications: Rumi 2.0's scheduler).
//   * Every call is idempotent via `rumi2Id`, and failures never fail the user's request.

export function createHostBridge(win) {
  const todos = () => win?.ShytphoneTodos && typeof win.ShytphoneTodos.create === 'function' ? win.ShytphoneTodos : null;
  const goals = () => win?.ShytphoneGoals && typeof win.ShytphoneGoals.createFromRumi === 'function' ? win.ShytphoneGoals : null;
  const safe = (fn, fallback) => { try { return fn(); } catch (_) { return fallback; } };
  return {
    describe: () => ({ tasks: !!todos(), goals: !!goals(), journal: false }),
    mirrorTask(task) {
      const api = todos();
      if (!api) return { ok: false, reason: 'host_unavailable' };
      return safe(() => {
        const existing = api.list?.().find((t) => t.rumi2Id === task.id);
        if (existing) return { ok: true, hostId: existing.id, status: 'exists' };
        const due = task.due ? new Date(task.due) : null;
        const pad = (n) => String(n).padStart(2, '0');
        const created = api.create({
          title: task.title, notes: task.notes || '', priority: task.priority === 'none' ? 'none' : task.priority,
          due: due ? `${due.getFullYear()}-${pad(due.getMonth() + 1)}-${pad(due.getDate())}` : '', dueTime: due && task.hasTime ? `${pad(due.getHours())}:${pad(due.getMinutes())}` : '',
          rumiReminderEnabled: false, rumi2Id: task.id
        });
        return { ok: true, hostId: created?.id, status: 'created' };
      }, { ok: false, reason: 'host_error' });
    },
    completeTask(hostId) {
      const api = todos();
      if (!api || !hostId) return { ok: false, reason: 'host_unavailable' };
      return safe(() => { api.update(hostId, { completed: true }); return { ok: true }; }, { ok: false, reason: 'host_error' });
    },
    mirrorGoal(goal) {
      const api = goals();
      if (!api) return { ok: false, reason: 'host_unavailable' };
      return safe(() => { const r = api.createFromRumi({ title: goal.title, targetDate: goal.deadline || '' }, `rumi2:${goal.id}`); return { ok: !!r?.ok, hostId: r?.goal?.id }; }, { ok: false, reason: 'host_error' });
    },
    setGoalProgress(hostId, pct) {
      const api = goals();
      if (!api || !hostId) return { ok: false, reason: 'host_unavailable' };
      return safe(() => api.setProgressFromRumi(hostId, pct), { ok: false, reason: 'host_error' });
    }
  };
}

export const NullHost = { describe: () => ({ tasks: false, goals: false, journal: false }), mirrorTask: () => ({ ok: false, reason: 'host_unavailable' }), completeTask: () => ({ ok: false }), mirrorGoal: () => ({ ok: false }), setGoalProgress: () => ({ ok: false }) };
