/* Gemini Rumi Host App & Native Bridge Adapters
 *
 * Connects Gemini Rumi directly to Sheesh's Phone's ORIGINAL system apps
 * (To-Do, Goals, Habits, Journal, Reminders) and the unified Rumi companion
 * (never spawning a separate floating mascot or duplicate bubble).
 */
(function (root) {
  'use strict';

  function getCapacitorRumi2(win = root) {
    return win?.Capacitor?.Plugins?.Rumi2 || win?.SheeshPlatform?.rumi2 || null;
  }

  function createHostAdapters({ win = root, storage = root.localStorage, nativePlugin = null } = {}) {
    const native = () => nativePlugin || getCapacitorRumi2(win);
    const eco = () => win?.RumiEcosystem || null;
    const ALARM_FALLBACK_KEY = 'rumi2_alarms_fallback_v1';

    function readFallbackAlarms() {
      try { return JSON.parse(storage?.getItem?.(ALARM_FALLBACK_KEY) || '[]'); } catch (_) { return []; }
    }
    function writeFallbackAlarms(arr) {
      try { storage?.setItem?.(ALARM_FALLBACK_KEY, JSON.stringify(arr)); } catch (_) {}
    }

    const todos = {
      available: () => Boolean(win?.ShytphoneTodos?.list || eco()?.apps?.todos?.available?.()),
      list: () => (win?.ShytphoneTodos?.list?.() || eco()?.apps?.todos?.list?.() || []),
      create: (payload, actionId) => win?.ShytphoneTodos?.createFromRumi?.(payload, actionId) || eco()?.apps?.todos?.create?.(payload, actionId) || null,
      update: (id, patch) => win?.ShytphoneTodos?.update?.(id, patch) || eco()?.apps?.todos?.update?.(id, patch) || null,
      remove: id => win?.ShytphoneTodos?.removeFromRumi?.(id) || eco()?.apps?.todos?.remove?.(id) || null,
      restore: task => win?.ShytphoneTodos?.restoreFromRumi?.(task) || eco()?.apps?.todos?.restore?.(task) || null
    };

    const goals = {
      available: () => Boolean(win?.ShytphoneGoals?.dailySnapshot || eco()?.apps?.goals?.available?.()),
      list: () => (win?.ShytphoneGoals?.dailySnapshot?.() || eco()?.apps?.goals?.list?.() || []),
      create: (payload, actionId) => win?.ShytphoneGoals?.createFromRumi?.(payload, actionId) || eco()?.apps?.goals?.create?.(payload, actionId) || null,
      setProgress: (id, progress) => win?.ShytphoneGoals?.setProgressFromRumi?.(id, progress) || eco()?.apps?.goals?.setProgress?.(id, progress) || null,
      remove: id => win?.ShytphoneGoals?.removeFromRumi?.(id) || eco()?.apps?.goals?.remove?.(id) || null
    };

    const habits = {
      available: () => Boolean(win?.ShytphoneSheeshLyf2?.listHabits || eco()?.apps?.habits?.available?.()),
      list: () => {
        if (win?.ShytphoneSheeshLyf2?.listHabits) return win.ShytphoneSheeshLyf2.listHabits() || [];
        return eco()?.apps?.habits?.list?.() || [];
      },
      create: (payload, actionId) => {
        if (win?.ShytphoneSheeshLyf2?.createHabitFromRumi) return win.ShytphoneSheeshLyf2.createHabitFromRumi(payload, actionId);
        return eco()?.apps?.habits?.create?.(payload, actionId) || null;
      },
      checkin: (id, dateStr) => {
        if (win?.ShytphoneSheeshLyf2?.checkinHabitFromRumi) return win.ShytphoneSheeshLyf2.checkinHabitFromRumi(id, dateStr);
        return eco()?.apps?.habits?.checkin?.(id, dateStr) || null;
      },
      remove: id => {
        if (win?.ShytphoneSheeshLyf2?.removeHabitFromRumi) return win.ShytphoneSheeshLyf2.removeHabitFromRumi(id);
        return eco()?.apps?.habits?.remove?.(id) || null;
      }
    };

    const journal = {
      available: () => Boolean(win?.ShytphoneClaudeJournal?.createRumiNote || win?.ShytphoneClaudeJournal?.appendFromRumi || eco()?.apps?.journal?.available?.()),
      append: (payload, actionId) => {
        const J = win?.ShytphoneClaudeJournal;
        if (J?.createRumiNote) {
          const text = typeof payload === 'string' ? payload : (payload?.text || '');
          return J.createRumiNote(text, { requestId: actionId || `g_${Date.now().toString(36)}` });
        }
        if (J?.appendFromRumi) return J.appendFromRumi(payload, actionId);
        return eco()?.apps?.journal?.add?.(typeof payload === 'string' ? payload : (payload?.text || ''), { requestId: actionId }) || null;
      },
      list: () => {
        if (win?.ShytphoneClaudeJournal?.listPages) return win.ShytphoneClaudeJournal.listPages() || [];
        return eco()?.apps?.journal?.list?.() || [];
      }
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

    // Unified Rumi Mascot & Companion (delegates to original Sheesh's Phone Rumi companion)
    const compInstance = () => eco()?.companion?.forRumi?.('gemini') || null;
    const hostComp = () => win?.ShytphoneCompanion || null;
    const hostOverlay = () => win?.SheeshPlatform?.rumiOverlay || null;

    const bubble = {
      async status() {
        const ci = compInstance();
        const st = ci?.getState?.() || {};
        const ov = hostOverlay();
        if (ov?.isSupported?.()) {
          try {
            const os = await ov.getStatus();
            return { running: !!os?.running && !os?.hidden, overlayGranted: !!os?.canDrawOverlays, unified: true, instance: st };
          } catch (_) {}
        }
        const hc = hostComp();
        if (hc) {
          const hs = hc.getState?.() || {};
          return { running: hs.opts?.enabled !== false, overlayGranted: true, webOnly: !hc.native, unified: true, instance: st };
        }
        return { running: Boolean(st.enabled), overlayGranted: false, webOnly: true, unified: true, instance: st };
      },
      async start(mood = 'idle', message = '') {
        const ci = compInstance();
        ci?.updateSettings?.({ enabled: true });
        await hostComp()?.show?.();
        if (ci) await ci.react(mood, message, 2600);
        else hostComp()?.reactToDailyEvent?.(mood, message);
        return { started: true, unified: true };
      },
      async stop() {
        const ci = compInstance();
        ci?.updateSettings?.({ enabled: false });
        await hostComp()?.hide?.();
        return { stopped: true, unified: true };
      },
      async update(mood, message) {
        const ci = compInstance();
        if (ci) await ci.react(mood, message, 2600);
        else hostComp()?.reactToDailyEvent?.(mood, message);
        return { updated: true, unified: true };
      }
    };

    return { native, todos, goals, habits, journal, alarms, bubble };
  }

  const api = { createHostAdapters };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Rumi2HostAdapters = api;
})(typeof window !== 'undefined' ? window : globalThis);
