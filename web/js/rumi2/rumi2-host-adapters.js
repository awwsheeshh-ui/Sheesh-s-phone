/* Rumi 2.0 Host App & Native Bridge Adapters
 *
 * Clean, documented integration layer between Rumi 2.0 and Sheesh's Phone host apps
 * (To-Do, Goals, Habits/Sheesh's Lyf 2, Journal) + native Rumi2 Capacitor plugin.
 * Never depends on Rumi 1.0 modules.
 */
(function (root) {
  'use strict';

  function getCapacitorRumi2(win = root) {
    return win?.Capacitor?.Plugins?.Rumi2 || win?.SheeshPlatform?.rumi2 || null;
  }

  function createHostAdapters({ win = root, storage = root.localStorage, nativePlugin = null } = {}) {
    const native = () => nativePlugin || getCapacitorRumi2(win);
    const ALARM_FALLBACK_KEY = 'rumi2_alarms_fallback_v1';

    function readFallbackAlarms() {
      try { return JSON.parse(storage?.getItem?.(ALARM_FALLBACK_KEY) || '[]'); } catch (_) { return []; }
    }
    function writeFallbackAlarms(arr) {
      try { storage?.setItem?.(ALARM_FALLBACK_KEY, JSON.stringify(arr)); } catch (_) {}
    }

    const todos = {
      available: () => Boolean(win?.ShytphoneTodos?.list),
      list: () => (win?.ShytphoneTodos?.list?.() || []),
      create: (payload, actionId) => win?.ShytphoneTodos?.createFromRumi?.(payload, actionId) || null,
      update: (id, patch) => win?.ShytphoneTodos?.update?.(id, patch) || null,
      remove: id => win?.ShytphoneTodos?.removeFromRumi?.(id) || null,
      restore: task => win?.ShytphoneTodos?.restoreFromRumi?.(task) || null
    };

    const goals = {
      available: () => Boolean(win?.ShytphoneGoals?.dailySnapshot),
      list: () => (win?.ShytphoneGoals?.dailySnapshot?.() || []),
      create: (payload, actionId) => win?.ShytphoneGoals?.createFromRumi?.(payload, actionId) || null,
      setProgress: (id, progress) => win?.ShytphoneGoals?.setProgressFromRumi?.(id, progress) || null,
      remove: id => win?.ShytphoneGoals?.removeFromRumi?.(id) || null
    };

    const habits = {
      available: () => Boolean(win?.ShytphoneSheeshLyf2?.listHabits),
      list: () => (win?.ShytphoneSheeshLyf2?.listHabits?.() || []),
      create: (payload, actionId) => win?.ShytphoneSheeshLyf2?.createHabitFromRumi?.(payload, actionId) || null,
      checkin: (id, dateStr) => win?.ShytphoneSheeshLyf2?.checkinHabitFromRumi?.(id, dateStr) || null,
      remove: id => win?.ShytphoneSheeshLyf2?.removeHabitFromRumi?.(id) || null
    };

    const journal = {
      available: () => Boolean(win?.ShytphoneClaudeJournal?.appendFromRumi),
      append: (payload, actionId) => win?.ShytphoneClaudeJournal?.appendFromRumi?.(payload, actionId) || null,
      list: () => (win?.ShytphoneClaudeJournal?.listPages?.() || [])
    };

    const alarms = {
      async schedule(alarm) {
        const n = native();
        if (n?.scheduleAlarm) {
          return await n.scheduleAlarm({ alarm, syncSystemClock: false });
        }
        const list = readFallbackAlarms().filter(a => a.id !== alarm.id);
        list.push(alarm);
        writeFallbackAlarms(list);
        return { scheduled: true, id: alarm.id, triggerAt: alarm.triggerAt, mode: 'web_fallback', kind: alarm.kind };
      },
      async cancel(id) {
        const n = native();
        if (n?.cancelAlarm) return await n.cancelAlarm({ id });
        const prev = readFallbackAlarms();
        const next = prev.filter(a => a.id !== id);
        writeFallbackAlarms(next);
        return { cancelled: next.length < prev.length };
      },
      async list() {
        const n = native();
        if (n?.listAlarms) {
          const r = await n.listAlarms();
          return r?.alarms || [];
        }
        return readFallbackAlarms();
      },
      async capability() {
        const n = native();
        if (n?.getAlarmCapability) return await n.getAlarmCapability();
        return { exactAlarms: false, needsSettingsGrant: false, webFallback: true };
      }
    };

    const bubble = {
      async status() {
        const n = native();
        if (n?.getBubbleStatus) return await n.getBubbleStatus();
        return { running: false, overlayGranted: false, webOnly: true };
      },
      async start(mood = 'idle', message = '') {
        const n = native();
        if (n?.startBubble) return await n.startBubble({ mood, message });
        return { started: false, reason: 'native_unavailable' };
      },
      async stop() {
        const n = native();
        if (n?.stopBubble) return await n.stopBubble();
        return { stopped: true };
      },
      async update(mood, message) {
        const n = native();
        if (n?.updateBubbleState) return await n.updateBubbleState({ mood, message });
        return { updated: false };
      }
    };

    return { native, todos, goals, habits, journal, alarms, bubble };
  }

  const api = { createHostAdapters };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Rumi2HostAdapters = api;
})(typeof window !== 'undefined' ? window : globalThis);
