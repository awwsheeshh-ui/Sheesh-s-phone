// Rumi 2.0 — JS wrappers over the Rumi2Native Capacitor plugin (Android).
// Every function degrades to a safe no-op/refusal when the plugin is absent (plain browser).

export function getRumi2Plugin(win) {
  return win?.Capacitor?.Plugins?.Rumi2Native || win?.Rumi2Native || null;
}

/** Android alarms/reminders via AlarmManager.setAlarmClock (exact, Doze-proof, no exact-alarm permission needed). */
export function createNativeScheduler(plugin) {
  return {
    background: true,
    async capabilities() { try { return await plugin.alarmCapabilities(); } catch (e) { return { error: String(e?.message || e) }; } },
    async schedule(spec) {
      let caps = await this.capabilities();
      if (caps && caps.notificationsAllowed === false) {            // Android 13+: ask once, then re-check
        try { await plugin.requestNotifications(); } catch (_) { /* denied or unavailable */ }
        caps = await this.capabilities();
      }
      if (caps && caps.notificationsAllowed === false) return { ok: false, fatal: true, reason: 'notifications_blocked', error: 'Notifications are turned off for Sheesh\'s Phone, so the alarm could not ring. Enable them in Android settings.' };
      try {
        const r = await plugin.alarmSchedule({ id: spec.id, kind: spec.kind, at: spec.at, title: spec.title, recurrenceJson: spec.recurrence ? JSON.stringify(spec.recurrence) : '' });
        return { ok: !!r.ok, background: true, error: r.error, fatal: r.fatal, reason: r.reason };
      } catch (e) { return { ok: false, error: String(e?.message || e) }; }
    },
    async cancel(id) { try { return await plugin.alarmCancel({ id }); } catch (e) { return { ok: false, error: String(e?.message || e) }; } },
    async isScheduled(id, at) { try { const r = await plugin.alarmIsScheduled({ id, at: at ?? 0 }); return !!r.scheduled; } catch (_) { return false; } },
    async list() { try { return (await plugin.alarmList()).alarms || []; } catch (_) { return []; } }
  };
}

/** Replace-all checkpoint plan. Single owner => no duplicate background jobs. */
export function createNativeCompanion(plugin) {
  return {
    async setCheckpoints(plan) { try { return await plugin.companionSetCheckpoints({ planJson: JSON.stringify(plan) }); } catch (e) { return { ok: false, error: String(e?.message || e) }; } },
    async bubble(show) { try { return await plugin.bubbleSetEnabled({ enabled: !!show }); } catch (e) { return { ok: false, error: String(e?.message || e) }; } },
    async bubbleState() { try { return await plugin.bubbleStatus(); } catch (_) { return { supported: false }; } },
    async bubbleSay({ text, expression = 'idle', actions = [] }) { try { return await plugin.bubbleSay({ text, expression, actionsJson: JSON.stringify(actions) }); } catch (_) { return { ok: false }; } },
    async requestOverlayPermission() { try { return await plugin.bubbleRequestPermission(); } catch (_) { return { ok: false }; } },
    async pendingActions() { try { return (await plugin.takePendingActions()).actions || []; } catch (_) { return []; } },
    async diagnostics() { try { return await plugin.diagnostics(); } catch (_) { return {}; } }
  };
}
