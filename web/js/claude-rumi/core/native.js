// Claude Rumi — JS wrappers over Android Capacitor plugins (Rumi2 / RumiAi) and the unified Rumi companion.
// Every function degrades to a safe no-op/refusal when native plugins are absent (plain browser).

export function getRumi2Plugin(win) {
  return win?.Capacitor?.Plugins?.Rumi2 || win?.Rumi2 || win?.Capacitor?.Plugins?.Rumi2Native || win?.Rumi2Native || null;
}

export function getRumiAiPlugin(win) {
  return win?.Capacitor?.Plugins?.RumiAi || win?.SheeshPlatform?.rumiAi || null;
}

/** Android alarms/reminders via Rumi2 AlarmManager or RumiDaily. */
export function createNativeScheduler(plugin) {
  return {
    background: true,
    async capabilities() {
      try {
        if (plugin.getAlarmCapability) return await plugin.getAlarmCapability();
        if (plugin.alarmCapabilities) return await plugin.alarmCapabilities();
        return { exactAlarms: false };
      } catch (e) { return { error: String(e?.message || e) }; }
    },
    async schedule(spec) {
      try {
        if (plugin.scheduleAlarm) {
          const d = new Date(spec.at);
          const alarm = {
            id: spec.id,
            label: spec.title || 'Claude Rumi Reminder',
            triggerAt: spec.at,
            hour: d.getHours(),
            minute: d.getMinutes(),
            repeatDays: Array.isArray(spec.recurrence?.days) ? spec.recurrence.days : [],
            enabled: true,
            kind: spec.kind || 'reminder'
          };
          const r = await plugin.scheduleAlarm({ alarm, syncSystemClock: spec.kind === 'alarm' });
          return { ok: !!(r?.scheduled ?? r?.ok), background: true, error: r?.error, reason: r?.reason };
        }
        if (plugin.alarmSchedule) {
          const r = await plugin.alarmSchedule({
            id: spec.id,
            kind: spec.kind,
            at: spec.at,
            title: spec.title,
            recurrenceJson: spec.recurrence ? JSON.stringify(spec.recurrence) : ''
          });
          return { ok: !!r.ok, background: true, error: r.error, fatal: r.fatal, reason: r.reason };
        }
        return { ok: false, reason: 'scheduler_unavailable' };
      } catch (e) { return { ok: false, error: String(e?.message || e) }; }
    },
    async cancel(id) {
      try {
        if (plugin.cancelAlarm) return await plugin.cancelAlarm({ id });
        if (plugin.alarmCancel) return await plugin.alarmCancel({ id });
        return { ok: false };
      } catch (e) { return { ok: false, error: String(e?.message || e) }; }
    },
    async isScheduled(id, at) {
      try {
        if (plugin.listAlarms) {
          const r = await plugin.listAlarms();
          return (r?.alarms || []).some((a) => a.id === id && a.enabled !== false);
        }
        if (plugin.alarmIsScheduled) {
          const r = await plugin.alarmIsScheduled({ id, at: at ?? 0 });
          return !!r.scheduled;
        }
        return false;
      } catch (_) { return false; }
    },
    async list() {
      try {
        if (plugin.listAlarms) return (await plugin.listAlarms()).alarms || [];
        if (plugin.alarmList) return (await plugin.alarmList()).alarms || [];
        return [];
      } catch (_) { return []; }
    }
  };
}

/**
 * Unified companion bridge for Claude Rumi.
 * Always delegates to Sheesh's Phone's ORIGINAL Rumi companion (never spawns a second mascot or bubble).
 */
export function createNativeCompanion(_plugin, win = typeof window !== 'undefined' ? window : null) {
  const ecoComp = () => win?.RumiEcosystem?.companion?.forRumi?.('claude') || null;
  const hostComp = () => win?.ShytphoneCompanion || null;
  const overlay = () => win?.SheeshPlatform?.rumiOverlay || null;

  return {
    async setCheckpoints() { return { ok: true, unified: true }; },
    async bubble(show) {
      const ec = ecoComp();
      if (ec) ec.updateSettings({ enabled: !!show });
      const hc = hostComp();
      if (hc) {
        if (show) await hc.show?.();
        else await hc.hide?.();
        return { ok: true };
      }
      const ov = overlay();
      if (ov?.isSupported?.()) {
        if (show) await ov.startFloating?.();
        else await ov.setHidden?.(true);
        return { ok: true };
      }
      return { ok: false, reason: 'companion_unavailable' };
    },
    async bubbleState() {
      const ov = overlay();
      if (ov?.isSupported?.()) {
        try {
          const st = await ov.getStatus();
          return { supported: true, permission: !!st?.canDrawOverlays, running: !!st?.running && !st?.hidden, unified: true };
        } catch (_) {}
      }
      const hc = hostComp();
      if (hc) {
        const st = hc.getState?.() || {};
        return { supported: true, permission: true, running: st.opts?.enabled !== false, webUnified: true, unified: true };
      }
      return { supported: false, unified: true };
    },
    async bubbleSay({ text, expression = 'idle' }) {
      const ec = ecoComp();
      if (ec) return ec.react(expression, text, 2600);
      const hc = hostComp();
      if (hc?.reactToDailyEvent) { hc.reactToDailyEvent(expression, text); return { ok: true }; }
      return { ok: false };
    },
    async requestOverlayPermission() {
      const ov = overlay();
      if (ov?.openOverlaySettings) return ov.openOverlaySettings();
      return { ok: false };
    },
    async pendingActions() { return []; },
    async diagnostics() {
      const ov = overlay();
      if (ov?.getStatus) return ov.getStatus().catch(() => ({}));
      return {};
    }
  };
}
