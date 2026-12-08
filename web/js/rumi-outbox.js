/* Rumi durable outbox for companion bubble messages.
 *
 * Properties (all unit-tested):
 *  - Stable ids: `o:<dedupeKey>`; enqueueing the same live key twice is a no-op (duplicate protection).
 *  - Lease + retry: claimDue() leases an entry; if delivery is not confirmed the lease lapses and
 *    the entry is retried with backoff until maxAttempts, then it becomes `failed`.
 *  - Expiry: stale nudges are dropped (`expired`) instead of being shown late.
 *  - Acknowledgement: `delivered` means "the overlay accepted it"; `acked` means the user acted on
 *    it (opened/dismissed). The two are never conflated.
 *  - Bubble actions come from a fixed allow-list. Anything else is stripped on enqueue and refused
 *    on dispatch. No code, SQL or arbitrary intents can ride in an outbox entry.
 */
(function () {
  'use strict';

  const BUBBLE_ACTIONS = Object.freeze(['open_chat', 'open_tasks', 'open_memory', 'start_study', 'snooze_reminder', 'dismiss', 'pause_nudges']);
  const MOODS = Object.freeze(['idle', 'happy', 'sad', 'sleepy', 'surprised', 'love', 'focused', 'mischievous', 'sassy']);
  const LIMITS = { maxEntries: 60, keepTerminal: 25, leaseMs: 60 * 1000, maxText: 220 };
  const BACKOFF_MS = [30 * 1000, 2 * 60 * 1000, 10 * 60 * 1000];

  const sanitizeActions = list => (Array.isArray(list) ? list : []).filter(a => BUBBLE_ACTIONS.includes(a)).filter((a, i, all) => all.indexOf(a) === i).slice(0, 3);

  function createOutbox({ persistence = null, now = () => Date.now(), maxAttempts = 3 } = {}) {
    let entries = [], loaded = false, chain = Promise.resolve();
    const serial = fn => { const r = chain.then(fn, fn); chain = r.catch(() => {}); return r; };
    const live = e => e.state === 'pending' || e.state === 'leased' || e.state === 'delivered';

    async function load() {
      if (loaded) return; loaded = true;
      try {
        const saved = persistence ? await persistence.load('outbox') : null;
        if (Array.isArray(saved)) entries = saved.filter(e => e && typeof e.id === 'string' && typeof e.text === 'string');
      } catch (_) {}
    }
    const save = async () => { try { await persistence?.save('outbox', entries); } catch (_) {} };

    function sweep() {
      const t = now();
      entries.forEach(e => {
        if (live(e) && e.state !== 'delivered' && t >= e.expiresAt) e.state = 'expired';
        if (e.state === 'leased' && t >= e.leaseUntil) e.state = e.attempts >= e.maxAttempts ? 'failed' : 'pending';
      });
      const terminal = entries.filter(e => !live(e)).sort((a, b) => b.createdAt - a.createdAt);
      const drop = new Set(terminal.slice(LIMITS.keepTerminal).map(e => e.id));
      entries = entries.filter(e => !drop.has(e.id)).slice(-LIMITS.maxEntries);
    }

    /** Add a message. `dedupeKey` should identify the *situation* (e.g. `distraction:com.x:2026-12-06T10`). */
    function enqueue({ dedupeKey, text, mood = 'idle', actions = [], reason = '', ttlMs = 30 * 60 * 1000, source = 'rumi' }) {
      return serial(async () => {
        await load(); sweep();
        const clean = String(text || '').trim().slice(0, LIMITS.maxText);
        if (!clean || !dedupeKey) return { ok: false, error: 'invalid' };
        const id = 'o:' + String(dedupeKey).slice(0, 120);
        const existing = entries.find(e => e.id === id);
        if (existing && live(existing)) return { ok: true, duplicate: true, entry: { ...existing } };
        if (existing) entries = entries.filter(e => e.id !== id);
        const t = now();
        const entry = { id, source, text: clean, mood: MOODS.includes(mood) ? mood : 'idle', actions: sanitizeActions(actions), reason: String(reason || '').slice(0, 600),
          createdAt: t, expiresAt: t + Math.max(60000, ttlMs), attempts: 0, maxAttempts, nextAttemptAt: t, leaseUntil: 0, state: 'pending' };
        entries.push(entry); await save();
        return { ok: true, entry: { ...entry } };
      });
    }

    /** Lease entries that are due. Caller must markDelivered/fail them, or the lease lapses and they retry. */
    function claimDue(limit = 1) {
      return serial(async () => {
        await load(); sweep();
        const t = now(), due = entries.filter(e => e.state === 'pending' && e.nextAttemptAt <= t && t < e.expiresAt).sort((a, b) => a.createdAt - b.createdAt).slice(0, limit);
        due.forEach(e => { e.state = 'leased'; e.attempts++; e.leaseUntil = t + LIMITS.leaseMs; e.nextAttemptAt = t + (BACKOFF_MS[Math.min(e.attempts - 1, BACKOFF_MS.length - 1)]); });
        if (due.length) await save();
        return due.map(e => ({ ...e }));
      });
    }

    const mutate = (id, fn) => serial(async () => { await load(); const e = entries.find(x => x.id === id); if (!e) return { ok: false, error: 'not_found' }; const r = fn(e); await save(); return { ok: true, entry: { ...e }, ...(r || {}) }; });
    const markDelivered = id => mutate(id, e => { if (e.state === 'leased' || e.state === 'pending') { e.state = 'delivered'; e.deliveredAt = now(); } });
    const fail = (id, error = '') => mutate(id, e => { e.lastError = String(error).slice(0, 200); e.state = e.attempts >= e.maxAttempts ? 'failed' : 'pending'; });
    const ack = (id, action = 'dismiss') => mutate(id, e => { if (live(e)) { e.state = 'acked'; e.ackedAt = now(); e.ackAction = BUBBLE_ACTIONS.includes(action) ? action : 'dismiss'; } });
    const list = () => entries.map(e => ({ ...e }));
    const clear = () => serial(async () => { await load(); entries = []; await save(); return { ok: true }; });

    /** Run an allow-listed bubble action through caller-supplied handlers. Unknown ids are refused. */
    async function dispatchAction(actionId, handlers = {}) {
      if (!BUBBLE_ACTIONS.includes(actionId)) return { ok: false, error: 'action_not_allowed' };
      const h = handlers[actionId]; if (typeof h !== 'function') return { ok: false, error: 'no_handler' };
      try { await h(); return { ok: true }; } catch (e) { return { ok: false, error: 'handler_failed' }; }
    }

    /** Deliver due entries through `deliver(entry) -> Promise<{ok}>`. Safe to call repeatedly. */
    async function pump(deliver, { limit = 1 } = {}) {
      const due = await claimDue(limit), results = [];
      for (const e of due) {
        let r; try { r = await deliver(e); } catch (err) { r = { ok: false, error: String(err && err.message || err) }; }
        if (r && r.ok) await markDelivered(e.id); else await fail(e.id, r?.error || 'delivery_failed');
        results.push({ id: e.id, ok: !!(r && r.ok) });
      }
      return results;
    }

    return { enqueue, claimDue, markDelivered, fail, ack, list, clear, pump, dispatchAction, sweep: () => serial(async () => { await load(); sweep(); await save(); }), BUBBLE_ACTIONS };
  }

  const api = { createOutbox, sanitizeActions, BUBBLE_ACTIONS, MOODS, LIMITS };
  if (typeof window !== 'undefined') window.RumiOutbox = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
