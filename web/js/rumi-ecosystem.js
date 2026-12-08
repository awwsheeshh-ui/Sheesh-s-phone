/* Rumi Ecosystem — Shared Integration Layer
 *
 * Connects all three independent Rumi AI implementations (Original Rumi, Claude Rumi,
 * Gemini Rumi) to:
 *   1. Sheesh's Phone's ORIGINAL system apps (To-do, Goals, Habits, Journal, Reminders)
 *   2. Sheesh's Phone's ORIGINAL floating Rumi mascot & companion (one mascot, independent state per Rumi)
 *   3. Controlled inter-Rumi connectivity with strict privacy boundaries & failure isolation
 */
(function (root) {
  'use strict';

  const RUMI_IDS = ['original', 'claude', 'gemini'];
  const STORAGE_PREFIX = 'rumi-ecosystem:v1:';
  const CREDENTIAL_RE = /\b(password|passwd|pin|passcode|otp|cvv|secret\s*key|api\s*key|token|bearer)\b/i;

  function safeCall(fn, fallback = null) {
    try { return fn(); } catch (_) { return fallback; }
  }

  function readJson(storage, key, fallback) {
    try {
      const raw = storage?.getItem?.(STORAGE_PREFIX + key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function writeJson(storage, key, value) {
    try {
      storage?.setItem?.(STORAGE_PREFIX + key, JSON.stringify(value));
      return true;
    } catch (_) {
      return false;
    }
  }

  function createRumiEcosystem({ win = root, storage = root.localStorage } = {}) {
    const peers = new Map();
    const listeners = new Map();
    const companionStates = new Map();

    // ------------------------------------------------------------------
    // 1. Event Bus (failure-isolated)
    // ------------------------------------------------------------------
    function on(event, handler) {
      if (!event || typeof handler !== 'function') return () => {};
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(handler);
      return () => {
        try { listeners.get(event)?.delete(handler); } catch (_) {}
      };
    }

    function emit(event, detail = {}) {
      const set = listeners.get(event);
      if (!set || !set.size) return 0;
      let delivered = 0;
      for (const fn of [...set]) {
        try {
          fn(detail);
          delivered++;
        } catch (_) {
          // One Rumi's listener failure must never affect other Rumis.
        }
      }
      return delivered;
    }

    // ------------------------------------------------------------------
    // 2. Shared Original Sheesh's Phone System Apps Bridge
    // ------------------------------------------------------------------
    const apps = {
      open(appId) {
        return safeCall(() => {
          if (typeof win?.ShytphoneOpenApp === 'function') {
            win.ShytphoneOpenApp(appId);
            return true;
          }
          return false;
        }, false);
      },

      todos: {
        available: () => Boolean(win?.ShytphoneTodos?.list && (win?.ShytphoneTodos?.createFromRumi || win?.ShytphoneTodos?.create)),
        list: () => safeCall(() => win.ShytphoneTodos.list() || [], []),
        create: (payload, actionId) => safeCall(() => {
          const api = win?.ShytphoneTodos;
          if (!api) return { ok: false, error: 'todos_unavailable' };
          const id = actionId || `eco_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
          const res = api.createFromRumi ? api.createFromRumi(payload, id) : { ok: true, task: api.create(payload) };
          if (res?.ok && res.task) emit('app:todos:changed', { action: 'create', task: res.task });
          return res;
        }, { ok: false, error: 'todos_error' }),
        update: (id, patch) => safeCall(() => {
          const res = win?.ShytphoneTodos?.update?.(id, patch);
          if (res) emit('app:todos:changed', { action: 'update', id, patch });
          return res;
        }, null),
        remove: (id) => safeCall(() => {
          const res = win?.ShytphoneTodos?.removeFromRumi?.(id);
          if (res?.ok) emit('app:todos:changed', { action: 'remove', id });
          return res;
        }, { ok: false }),
        restore: (task) => safeCall(() => {
          const res = win?.ShytphoneTodos?.restoreFromRumi?.(task);
          if (res?.ok) emit('app:todos:changed', { action: 'restore', task });
          return res;
        }, { ok: false }),
        open: () => apps.open('todo')
      },

      goals: {
        available: () => Boolean(win?.ShytphoneGoals?.dailySnapshot),
        list: () => safeCall(() => win.ShytphoneGoals.dailySnapshot() || [], []),
        create: (payload, actionId) => safeCall(() => {
          const api = win?.ShytphoneGoals;
          if (!api?.createFromRumi) return { ok: false, error: 'goals_unavailable' };
          const id = actionId || `eco_g_${Date.now().toString(36)}`;
          const res = api.createFromRumi(payload, id);
          if (res?.ok) emit('app:goals:changed', { action: 'create', goal: res.goal });
          return res;
        }, { ok: false, error: 'goals_error' }),
        setProgress: (id, progress) => safeCall(() => {
          const res = win?.ShytphoneGoals?.setProgressFromRumi?.(id, progress);
          if (res?.ok) emit('app:goals:changed', { action: 'progress', id, progress: res.progress });
          return res;
        }, { ok: false }),
        remove: (id) => safeCall(() => {
          const res = win?.ShytphoneGoals?.removeFromRumi?.(id);
          if (res?.ok) emit('app:goals:changed', { action: 'remove', id });
          return res;
        }, { ok: false }),
        open: () => apps.open('goals')
      },

      habits: {
        _core: () => win?.ShytphoneSheeshLyf2?.listHabits ? null : (win?.SheeshCore2 || win?.SheeshCore || null),
        available: () => Boolean(win?.ShytphoneSheeshLyf2?.listHabits || win?.SheeshCore2?.list || win?.SheeshCore?.list),
        list: () => safeCall(() => {
          if (win?.ShytphoneSheeshLyf2?.listHabits) return win.ShytphoneSheeshLyf2.listHabits() || [];
          const C = win?.SheeshCore2 || win?.SheeshCore;
          if (!C?.list) return [];
          const today = C.ymd?.() || new Date().toISOString().slice(0, 10);
          return (C.list('h') || []).map(h => ({
            ...h,
            doneToday: Boolean(C.done?.(h, today) || C.done?.(h.id, today)),
            streak: Number(C.streak?.(h.id) || 0)
          }));
        }, []),
        create: (payload, actionId) => safeCall(() => {
          if (win?.ShytphoneSheeshLyf2?.createHabitFromRumi) {
            const res = win.ShytphoneSheeshLyf2.createHabitFromRumi(payload, actionId);
            if (res?.ok) emit('app:habits:changed', { action: 'create', habit: res.habit });
            return res;
          }
          const C = win?.SheeshCore2 || win?.SheeshCore;
          if (!C?.put) return { ok: false, error: 'habits_unavailable' };
          const id = 'h:rumi-' + String(actionId || Date.now().toString(36)).replace(/[^a-z0-9]/gi, '').slice(-16);
          const existing = C.get?.(id);
          if (existing) return { ok: true, created: false, habit: existing };
          const count = (C.list?.('h') || []).length;
          const habit = {
            id,
            k: 'h',
            title: String(payload?.title || '').trim(),
            plant: count % 5,
            color: '#8b5cf6',
            days: Array.isArray(payload?.days) ? payload.days : [],
            target: Number(payload?.target || 1),
            unit: '',
            start: C.ymd?.() || new Date().toISOString().slice(0, 10),
            order: Date.now(),
            goal: '',
            rumiReminderEnabled: true,
            rumiReminderTime: payload?.time || '20:00'
          };
          C.put(habit);
          emit('app:habits:changed', { action: 'create', habit });
          return { ok: true, created: true, habit };
        }, { ok: false, error: 'habits_error' }),
        checkin: (id, dateStr) => safeCall(() => {
          if (win?.ShytphoneSheeshLyf2?.checkinHabitFromRumi) {
            const res = win.ShytphoneSheeshLyf2.checkinHabitFromRumi(id, dateStr);
            if (res?.ok) emit('app:habits:changed', { action: 'checkin', id });
            return res;
          }
          const C = win?.SheeshCore2 || win?.SheeshCore;
          if (!C?.setLog) return { ok: false, error: 'habits_unavailable' };
          const h = C.get?.(id);
          if (!h) return { ok: false, error: 'not_found' };
          const day = dateStr || C.ymd?.() || new Date().toISOString().slice(0, 10);
          C.setLog(h.id, day, C.target?.(h) || 1);
          emit('app:habits:changed', { action: 'checkin', id });
          return { ok: true };
        }, { ok: false }),
        remove: (id) => safeCall(() => {
          if (win?.ShytphoneSheeshLyf2?.removeHabitFromRumi) {
            return win.ShytphoneSheeshLyf2.removeHabitFromRumi(id);
          }
          const C = win?.SheeshCore2 || win?.SheeshCore;
          if (!C?.del) return { ok: false };
          C.del(id);
          emit('app:habits:changed', { action: 'remove', id });
          return { ok: true };
        }, { ok: false }),
        open: () => apps.open('sheeshLyf2')
      },

      journal: {
        available: () => Boolean(win?.ShytphoneClaudeJournal?.createRumiNote || win?.ShytphoneClaudeJournal?.appendFromRumi),
        add: (text, metadata = {}) => safeCall(() => {
          const J = win?.ShytphoneClaudeJournal;
          if (!J) return { ok: false, error: 'journal_unavailable' };
          const reqId = String(metadata?.requestId || `eco_j_${Date.now().toString(36)}`);
          const res = J.createRumiNote
            ? J.createRumiNote(text, { ...metadata, requestId: reqId })
            : J.appendFromRumi?.({ text, ...metadata }, reqId);
          if (res?.ok) emit('app:journal:changed', { action: 'add', id: res.id });
          return res || { ok: false };
        }, { ok: false, error: 'journal_error' }),
        remove: (requestId) => safeCall(() => win?.ShytphoneClaudeJournal?.removeRumiNote?.(requestId) || { ok: false }, { ok: false }),
        list: () => safeCall(() => {
          const J = win?.ShytphoneClaudeJournal;
          if (J?.listPages) return J.listPages() || [];
          const core = win?.ShytphoneClaudeJournalCore;
          if (core?.J?.entries) return core.J.entries.filter(e => e.kind === 'page');
          return [];
        }, []),
        open: () => apps.open('claudeJournal')
      },

      reminders: {
        available: () => apps.todos.available(),
        list: () => apps.todos.list().filter(t => !t.completed && t.remindAt && t.rumiReminderEnabled !== false),
        create: ({ title, due, dueTime, remindAt, actionId } = {}) => apps.todos.create({
          title,
          due: due || '',
          dueTime: dueTime || '',
          remindAt: remindAt || '',
          isReminder: true,
          rumiReminderEnabled: true,
          subtasks: [],
          completed: false
        }, actionId),
        cancel: (id) => apps.todos.update(id, { rumiReminderEnabled: false }),
        open: () => apps.open('todo')
      }
    };

    // ------------------------------------------------------------------
    // 3. Unified Original Rumi Mascot & Companion Coordinator
    // ------------------------------------------------------------------
    function defaultCompanionState(rumiId) {
      return readJson(storage, `companion:${rumiId}`, {
        id: rumiId,
        enabled: true,
        bubbles: true,
        mood: 'idle',
        lastMessage: '',
        lastAt: 0,
        frequency: 'normal'
      });
    }

    function getCompanionInstance(rumiId) {
      const id = String(rumiId || 'original');
      if (!companionStates.has(id)) {
        companionStates.set(id, defaultCompanionState(id));
      }

      const persist = () => writeJson(storage, `companion:${id}`, companionStates.get(id));
      const hostCompanion = () => win?.ShytphoneCompanion || null;
      const hostOverlay = () => win?.SheeshPlatform?.rumiOverlay || null;
      const artSvg = () => safeCall(() => win?.ShytCompanionArt?.svg?.() || '', '');

      function isSuppressed() {
        const st = companionStates.get(id);
        return !st.enabled;
      }

      return {
        id,
        getState: () => ({
          ...companionStates.get(id),
          hostConnected: Boolean(hostCompanion() || hostOverlay()?.isSupported?.()),
          native: Boolean(hostCompanion()?.native || hostOverlay()?.isSupported?.())
        }),
        getAvatarSvg: artSvg,
        updateSettings(patch = {}) {
          const cur = companionStates.get(id);
          const next = { ...cur, ...patch, id };
          companionStates.set(id, next);
          persist();
          emit('companion:settings', { rumiId: id, state: { ...next } });
          return { ...next };
        },
        say(text, durationMs = 2800) {
          const msg = String(text || '').trim().slice(0, 160);
          const cur = companionStates.get(id);
          cur.lastMessage = msg;
          cur.lastAt = Date.now();
          persist();
          if (!msg || isSuppressed() || !cur.bubbles) return Promise.resolve({ ok: false, suppressed: true });
          const hc = hostCompanion();
          if (hc?.say) return Promise.resolve(safeCall(() => hc.say(msg, durationMs), { ok: false }));
          const ov = hostOverlay();
          if (ov?.react) return Promise.resolve(safeCall(() => ov.react({ message: msg, durationMs }), { ok: false }));
          return Promise.resolve({ ok: false, reason: 'companion_unavailable' });
        },
        setMood(mood, durationMs = 2800) {
          const m = String(mood || 'idle');
          const cur = companionStates.get(id);
          cur.mood = m;
          cur.lastAt = Date.now();
          persist();
          if (isSuppressed()) return Promise.resolve({ ok: false, suppressed: true });
          const hc = hostCompanion();
          if (hc?.setMood) return Promise.resolve(safeCall(() => hc.setMood(m, durationMs), { ok: false }));
          const ov = hostOverlay();
          if (ov?.react) return Promise.resolve(safeCall(() => ov.react({ mood: m, message: '', durationMs }), { ok: false }));
          return Promise.resolve({ ok: false, reason: 'companion_unavailable' });
        },
        react(mood, message, durationMs = 2800) {
          const m = String(mood || 'happy');
          const msg = String(message || '').trim().slice(0, 160);
          const cur = companionStates.get(id);
          cur.mood = m;
          if (msg) cur.lastMessage = msg;
          cur.lastAt = Date.now();
          persist();
          if (isSuppressed()) return Promise.resolve({ ok: false, suppressed: true });
          const hc = hostCompanion();
          if (hc?.reactToDailyEvent) return Promise.resolve(safeCall(() => hc.reactToDailyEvent(m, cur.bubbles ? msg : ''), { ok: false }));
          const ov = hostOverlay();
          if (ov?.react) return Promise.resolve(safeCall(() => ov.react({ mood: m, message: cur.bubbles ? msg : '', durationMs }), { ok: false }));
          return Promise.resolve({ ok: false, reason: 'companion_unavailable' });
        },
        show: () => Promise.resolve(safeCall(() => hostCompanion()?.show?.(), null)),
        hide: () => Promise.resolve(safeCall(() => hostCompanion()?.hide?.(), null)),
        sleep: () => Promise.resolve(safeCall(() => hostCompanion()?.sleep?.(), null)),
        wake: () => Promise.resolve(safeCall(() => hostCompanion()?.wake?.(), null)),
        resetPosition: () => Promise.resolve(safeCall(() => hostCompanion()?.resetPosition?.(), null)),
        getHostStatus: () => safeCall(() => hostCompanion()?.getState?.() || null, null)
      };
    }

    const companion = {
      forRumi: getCompanionInstance,
      isUnified: () => true,
      getArtSvg: () => safeCall(() => win?.ShytCompanionArt?.svg?.() || '', '')
    };

    // ------------------------------------------------------------------
    // 4. Inter-Rumi Connectivity, Privacy Boundaries & Fault Isolation
    // ------------------------------------------------------------------
    function getSharingPolicy(rumiId) {
      return readJson(storage, `sharing:${rumiId}`, { allowPeerExchange: true });
    }

    function setSharingPolicy(rumiId, patch = {}) {
      const next = { ...getSharingPolicy(rumiId), ...patch };
      writeJson(storage, `sharing:${rumiId}`, next);
      return next;
    }

    function sanitizeSharedPayload(payload) {
      if (!payload || typeof payload !== 'object') return null;
      const clean = {};
      if (payload.topic) clean.topic = String(payload.topic).slice(0, 160);
      if (payload.summary && !CREDENTIAL_RE.test(payload.summary)) {
        clean.summary = String(payload.summary).slice(0, 600);
      }
      if (Array.isArray(payload.memories)) {
        clean.memories = payload.memories
          .filter(m => m && !m.private && m.privacy !== 'private' && !m.sensitive)
          .map(m => String(m.text || m.content || '').slice(0, 160))
          .filter(t => t && !CREDENTIAL_RE.test(t))
          .slice(0, 5);
      }
      if (Array.isArray(payload.tasks)) {
        clean.tasks = payload.tasks.slice(0, 8).map(t => ({
          id: t.id || '',
          title: String(t.title || '').slice(0, 120),
          due: t.due || '',
          completed: Boolean(t.completed)
        }));
      }
      return clean;
    }

    function register(id, descriptor = {}) {
      if (!id) return false;
      peers.set(id, {
        id,
        label: descriptor.label || id,
        getStatus: typeof descriptor.getStatus === 'function' ? descriptor.getStatus : () => ({ ok: true }),
        onMessage: typeof descriptor.onMessage === 'function' ? descriptor.onMessage : null,
        registeredAt: Date.now()
      });
      emit('peer:registered', { id, label: descriptor.label || id });
      return true;
    }

    function unregister(id) {
      return peers.delete(id);
    }

    function listPeers() {
      const out = [];
      for (const [id, peer] of peers.entries()) {
        const status = safeCall(() => peer.getStatus(), { ok: false, error: 'status_error' });
        out.push({ id, label: peer.label, status, policy: getSharingPolicy(id) });
      }
      return out;
    }

    async function sendToPeer(fromId, toId, payload = {}) {
      if (!fromId || !toId || fromId === toId) return { ok: false, reason: 'invalid_peer' };
      const fromPolicy = getSharingPolicy(fromId);
      const toPolicy = getSharingPolicy(toId);
      if (!fromPolicy.allowPeerExchange || !toPolicy.allowPeerExchange) {
        return { ok: false, reason: 'sharing_disabled' };
      }
      const target = peers.get(toId);
      if (!target) return { ok: false, reason: 'peer_unavailable' };
      const safePayload = sanitizeSharedPayload(payload);
      if (!safePayload) return { ok: false, reason: 'empty_payload' };
      try {
        const response = target.onMessage ? await target.onMessage({ from: fromId, ...safePayload }) : { accepted: true };
        emit('peer:exchange', { from: fromId, to: toId, topic: safePayload.topic || '' });
        return { ok: true, from: fromId, to: toId, payload: safePayload, response };
      } catch (err) {
        return { ok: false, reason: 'peer_error', error: String(err?.message || err) };
      }
    }

    return {
      version: 1,
      rumiIds: RUMI_IDS.slice(),
      apps,
      companion,
      on,
      emit,
      register,
      unregister,
      listPeers,
      sendToPeer,
      getSharingPolicy,
      setSharingPolicy,
      sanitizeSharedPayload
    };
  }

  const instance = createRumiEcosystem();
  instance.createRumiEcosystem = createRumiEcosystem;
  if (typeof module !== 'undefined' && module.exports) module.exports = instance;
  root.RumiEcosystem = instance;
})(typeof window !== 'undefined' ? window : globalThis);
