/* Rumi 2.0 Proactive Companion & Daily Report Engine
 *
 * Evaluates unfinished tasks, missed habits, and study accountability without
 * loading the AI model. Enforces quiet hours, cooldowns, and daily caps.
 */
(function (root) {
  'use strict';

  function parseHm(hm, fallbackMin) {
    const m = String(hm || '').match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return fallbackMin;
    return Math.min(23, Number(m[1])) * 60 + Math.min(59, Number(m[2]));
  }

  function isWithinQuietHours(nowDate, quietStart = '22:30', quietEnd = '07:00') {
    const cur = nowDate.getHours() * 60 + nowDate.getMinutes();
    const start = parseHm(quietStart, 22 * 60 + 30);
    const end = parseHm(quietEnd, 7 * 60);
    if (start <= end) return cur >= start && cur < end;
    return cur >= start || cur < end;
  }

  function createProactiveEngine({ adapters, storage = root.localStorage, scope = 'default' }) {
    const SETTINGS_KEY = `rumi2_proactive_cfg_v1:${scope}`;
    const STATE_KEY = `rumi2_proactive_state_v1:${scope}`;

    function readJson(k, fb) {
      try { const r = storage?.getItem?.(k); return r ? JSON.parse(r) : fb; } catch (_) { return fb; }
    }
    function writeJson(k, v) {
      try { storage?.setItem?.(k, JSON.stringify(v)); } catch (_) {}
    }

    function getConfig() {
      return Object.assign({
        enabled: true,
        quietStart: '22:30',
        quietEnd: '07:00',
        cooldownMinutes: 45,
        dailyCap: 6,
        studyReminderMinutes: 60
      }, readJson(SETTINGS_KEY, {}));
    }

    function updateConfig(patch) {
      const next = Object.assign(getConfig(), patch || {});
      writeJson(SETTINGS_KEY, next);
      const n = adapters.native?.();
      n?.setSetting?.({ key: 'proactive_enabled', value: String(next.enabled) }).catch?.(() => {});
      n?.setSetting?.({ key: 'quiet_start', value: next.quietStart }).catch?.(() => {});
      n?.setSetting?.({ key: 'quiet_end', value: next.quietEnd }).catch?.(() => {});
      n?.setSetting?.({ key: 'nudge_cooldown_min', value: String(next.cooldownMinutes) }).catch?.(() => {});
      return next;
    }

    function evaluateNudge(now = new Date()) {
      const cfg = getConfig();
      if (!cfg.enabled) return { shouldNudge: false, reason: 'disabled' };
      if (isWithinQuietHours(now, cfg.quietStart, cfg.quietEnd)) {
        return { shouldNudge: false, reason: 'quiet_hours' };
      }

      const todayStr = now.toISOString().slice(0, 10);
      const state = readJson(STATE_KEY, { lastNudgeMs: 0, day: todayStr, countToday: 0 });
      if (state.day !== todayStr) {
        state.day = todayStr;
        state.countToday = 0;
      }
      if (state.countToday >= cfg.dailyCap) return { shouldNudge: false, reason: 'daily_cap' };
      if (now.getTime() - state.lastNudgeMs < cfg.cooldownMinutes * 60000) {
        return { shouldNudge: false, reason: 'cooldown' };
      }

      const todos = adapters.todos.available() ? adapters.todos.list() : [];
      const openTasks = todos.filter(t => !t.completed);
      const overdue = openTasks.filter(t => t.due && t.due < todayStr);
      const habits = adapters.habits.available() ? adapters.habits.list() : [];
      const missedHabits = habits.filter(h => !h.doneToday);

      let nudge = null;
      if (overdue.length > 0) {
        nudge = {
          category: 'unfinished_task',
          message: `You have ${overdue.length} overdue task(s), starting with "${overdue[0].title}". Want to tackle or reschedule it?`,
          mood: 'reminding'
        };
      } else if (missedHabits.length > 0 && now.getHours() >= 16) {
        nudge = {
          category: 'missed_routine',
          message: `Gentle check-in: "${missedHabits[0].title}" is still open today. Ready to check it off?`,
          mood: 'idle'
        };
      } else if (openTasks.length > 0) {
        nudge = {
          category: 'study_accountability',
          message: `Next up on your list: "${openTasks[0].title}". Want to start a 25-minute focus block?`,
          mood: 'studying'
        };
      }

      if (!nudge) return { shouldNudge: false, reason: 'nothing_pending' };

      state.lastNudgeMs = now.getTime();
      state.countToday += 1;
      writeJson(STATE_KEY, state);
      adapters.bubble.update(nudge.mood, nudge.message).catch(() => {});
      return { shouldNudge: true, nudge };
    }

    async function generateDailyReport(now = new Date()) {
      const todayStr = now.toISOString().slice(0, 10);
      const todos = adapters.todos.available() ? adapters.todos.list() : [];
      const doneTasks = todos.filter(t => t.completed);
      const openTasks = todos.filter(t => !t.completed);
      const goals = adapters.goals.available() ? adapters.goals.list() : [];
      const activeGoals = goals.filter(g => !g.done);
      const habits = adapters.habits.available() ? adapters.habits.list() : [];
      const habitsDone = habits.filter(h => h.doneToday);
      const alarms = await adapters.alarms.list();
      const activeAlarms = alarms.filter(a => a.enabled);

      const lines = [
        `Daily Report (${todayStr})`,
        `• Tasks: ${doneTasks.length} completed, ${openTasks.length} remaining`,
        `• Habits: ${habitsDone.length}/${habits.length} checked in today`,
        `• Goals: ${activeGoals.length} active`,
        `• Alarms & Reminders: ${activeAlarms.length} active`
      ];
      if (openTasks.length > 0) {
        lines.push(`• Top priority: "${openTasks[0].title}"`);
      }

      return {
        date: todayStr,
        tasksDone: doneTasks.length,
        tasksPending: openTasks.length,
        habitsDone: habitsDone.length,
        habitsTotal: habits.length,
        activeGoals: activeGoals.length,
        activeAlarms: activeAlarms.length,
        summaryText: lines.join('\n')
      };
    }

    return {
      getConfig,
      updateConfig,
      isWithinQuietHours,
      evaluateNudge,
      generateDailyReport
    };
  }

  const api = { createProactiveEngine, isWithinQuietHours };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Rumi2Proactive = api;
})(typeof window !== 'undefined' ? window : globalThis);
