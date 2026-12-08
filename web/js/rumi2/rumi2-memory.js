/* Rumi 2.0 Persistent Long-Term Memory Engine
 * Completely independent of Rumi 1.0's rumi-memory-core.js.
 * Supports importance ranking, hybrid keyword/tag search, privacy tiers,
 * consent-gated implicit learning, session summaries, and personal Q&A.
 */
(function (root) {
  'use strict';

  const STORAGE_PREFIX = 'rumi2_memory_v1:';
  const SESSION_PREFIX = 'rumi2_sessions_v1:';
  const SETTINGS_PREFIX = 'rumi2_mem_settings_v1:';

  const CREDENTIAL_RE = /\b(password|passcode|pin\s*code|otp|api[_\s-]?key|secret[_\s-]?key|cvv|credit\s*card|ssn|bearer\s+token)\b/i;
  const SENSITIVE_RE = /\b(salary|income|diagnosis|medication|therapy|debt|bank\s*account)\b/i;

  function uid(prefix = 'mem') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function tokenize(text) {
    return String(text || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter(w => w.length >= 2 && !['do','you','what','the','for','and','are','was','how','can','did','does','with','about','that','this','have','has','had'].includes(w));
  }

  function createMemoryStore({ storage = root.localStorage, scope = 'default', nativeBridge = null } = {}) {
    const memKey = STORAGE_PREFIX + scope;
    const sessKey = SESSION_PREFIX + scope;
    const setKey = SETTINGS_PREFIX + scope;

    function readJson(key, fallback) {
      try {
        const raw = storage?.getItem?.(key);
        return raw ? JSON.parse(raw) : fallback;
      } catch (_) {
        return fallback;
      }
    }

    function writeJson(key, val) {
      try {
        storage?.setItem?.(key, JSON.stringify(val));
      } catch (_) {}
    }

    function getSettings() {
      return Object.assign({
        implicitLearning: 'ask', // 'off' | 'ask' | 'auto'
        allowSensitiveInPrompt: false,
        userName: '',
        companionName: 'Rumi 2.0'
      }, readJson(setKey, {}));
    }

    function updateSettings(patch) {
      const next = Object.assign(getSettings(), patch || {});
      writeJson(setKey, next);
      return next;
    }

    function list(options = {}) {
      const { includePrivate = true, category = '' } = options;
      const all = readJson(memKey, []);
      return all
        .filter(m => (includePrivate || m.privacy !== 'private'))
        .filter(m => (!category || m.category === category))
        .sort((a, b) => (Number(b.pinned) - Number(a.pinned)) || (b.importance - a.importance) || (b.updatedAt - a.updatedAt));
    }

    function saveAll(items) {
      writeJson(memKey, items);
    }

    function remember({ content, category = 'general', importance = 0.65, pinned = false, privacy = 'normal', tags = [] }) {
      const clean = String(content || '').trim();
      if (!clean) return { ok: false, error: 'empty_content' };
      if (CREDENTIAL_RE.test(clean)) {
        return { ok: false, error: 'credential_refused', message: 'For your safety, Rumi 2.0 never stores passwords, PINs, OTPs, or API keys.' };
      }
      const effectivePrivacy = SENSITIVE_RE.test(clean) && privacy === 'normal' ? 'sensitive' : privacy;
      const items = readJson(memKey, []);
      const norm = clean.toLowerCase();
      const existingIdx = items.findIndex(m => m.content.toLowerCase() === norm);
      const now = Date.now();
      if (existingIdx >= 0) {
        const updated = Object.assign({}, items[existingIdx], {
          category,
          importance: Math.max(items[existingIdx].importance, importance),
          pinned: pinned || items[existingIdx].pinned,
          privacy: effectivePrivacy,
          tags: Array.from(new Set([...(items[existingIdx].tags || []), ...tags])),
          updatedAt: now
        });
        items[existingIdx] = updated;
        saveAll(items);
        nativeBridge?.dbUpsertMemory?.({ memory: updated }).catch?.(() => {});
        return { ok: true, memory: updated, deduplicated: true };
      }

      const item = {
        id: uid('mem'),
        category,
        content: clean,
        importance: Math.max(0.1, Math.min(1.0, Number(importance) || 0.65)),
        pinned: Boolean(pinned),
        privacy: effectivePrivacy,
        tags: Array.from(new Set([...(tags || []), ...tokenize(clean).slice(0, 6)])),
        accessCount: 0,
        createdAt: now,
        updatedAt: now,
        lastAccessedAt: now
      };
      items.push(item);
      saveAll(items);
      nativeBridge?.dbUpsertMemory?.({ memory: item }).catch?.(() => {});
      return { ok: true, memory: item, deduplicated: false };
    }

    function update(id, patch) {
      const items = readJson(memKey, []);
      const idx = items.findIndex(m => m.id === id);
      if (idx < 0) return { ok: false, error: 'not_found' };
      const next = Object.assign({}, items[idx], patch, { updatedAt: Date.now() });
      items[idx] = next;
      saveAll(items);
      nativeBridge?.dbUpsertMemory?.({ memory: next }).catch?.(() => {});
      return { ok: true, memory: next };
    }

    function forgetById(id) {
      const items = readJson(memKey, []);
      const target = items.find(m => m.id === id);
      if (!target) return { ok: false, error: 'not_found' };
      saveAll(items.filter(m => m.id !== id));
      nativeBridge?.dbDeleteMemory?.({ id }).catch?.(() => {});
      return { ok: true, deleted: target };
    }

    function forgetByQuery(query) {
      const q = String(query || '').trim().toLowerCase();
      if (!q) return { ok: false, error: 'empty_query' };
      const items = readJson(memKey, []);
      const matches = items.filter(m => m.content.toLowerCase().includes(q) || (m.tags || []).some(t => t.includes(q)));
      if (matches.length === 0) return { ok: false, error: 'not_found' };
      if (matches.length > 1) return { ok: false, ambiguous: true, matches };
      return forgetById(matches[0].id);
    }

    function search(query, { limit = 6, includePrivate = false, forPrompt = false } = {}) {
      const settings = getSettings();
      const qTokens = tokenize(query);
      const qLower = String(query || '').toLowerCase();
      const now = Date.now();
      const candidates = list({ includePrivate }).filter(m => {
        if (forPrompt && m.privacy === 'sensitive' && !settings.allowSensitiveInPrompt) return false;
        if (forPrompt && m.privacy === 'private') return false;
        return true;
      });

      const scored = candidates.map(m => {
        const mTokens = new Set([...tokenize(m.content), ...(m.tags || [])]);
        let overlap = 0;
        for (const t of qTokens) {
          if (mTokens.has(t)) overlap += 1;
        }
        const keywordScore = qTokens.length ? (overlap / qTokens.length) : 0;
        const substringBoost = qLower && m.content.toLowerCase().includes(qLower) ? 0.35 : 0;
        const ageDays = Math.max(0, (now - m.updatedAt) / 86400000);
        const recency = Math.exp(-ageDays / 30) * 0.15;
        const score = (m.pinned ? 1.5 : 0) + (m.importance * 0.5) + (keywordScore * 0.6) + substringBoost + recency;
        return { memory: m, score, overlap };
      });

      return scored
        .filter(x => qTokens.length === 0 || x.overlap > 0 || x.memory.pinned)
        .sort((a, b) => b.score - a.score)
        .slice(0, limit)
        .map(x => x.memory);
    }

    function detectImplicitCandidate(userText) {
      const settings = getSettings();
      if (settings.implicitLearning === 'off') return null;
      const t = String(userText || '').trim();
      if (!t || CREDENTIAL_RE.test(t) || SENSITIVE_RE.test(t)) return null;
      const patterns = [
        { re: /\bmy name is\s+([A-Za-z][A-Za-z\s'-]{1,30})/i, category: 'identity', importance: 0.95 },
        { re: /\bi (?:prefer|like|love|enjoy|hate|dislike)\s+(.{3,80})/i, category: 'preference', importance: 0.75 },
        { re: /\bi (?:usually|always)\s+study\s+(.{3,80})/i, category: 'routine', importance: 0.8 },
        { re: /\bmy goal is to\s+(.{3,80})/i, category: 'goal', importance: 0.85 }
      ];
      for (const p of patterns) {
        const m = t.match(p.re);
        if (m) {
          const candidate = { content: t, category: p.category, importance: p.importance };
          if (settings.implicitLearning === 'auto') {
            const res = remember(candidate);
            return res.ok ? { autoSaved: true, memory: res.memory } : null;
          }
          return { pendingApproval: true, candidate };
        }
      }
      return null;
    }

    function saveSessionSummary(session) {
      const sessions = readJson(sessKey, []);
      const idx = sessions.findIndex(s => s.id === session.id);
      const record = Object.assign({
        id: session.id || uid('sess'),
        title: session.title || 'Chat Session',
        summary: session.summary || '',
        messageCount: session.messageCount || 0,
        createdAt: session.createdAt || Date.now(),
        updatedAt: Date.now()
      }, session);
      if (idx >= 0) sessions[idx] = record;
      else sessions.unshift(record);
      writeJson(sessKey, sessions.slice(0, 50));
      nativeBridge?.dbSaveSession?.({ session: record }).catch?.(() => {});
      return record;
    }

    function listSessions(limit = 20) {
      return readJson(sessKey, []).slice(0, limit);
    }

    function summarizeMessages(messages) {
      const userMsgs = (messages || []).filter(m => m.role === 'user').map(m => m.text.trim()).filter(Boolean);
      if (!userMsgs.length) return 'Empty session';
      const first = userMsgs[0].slice(0, 70);
      const last = userMsgs[userMsgs.length - 1].slice(0, 70);
      return userMsgs.length === 1
        ? `Discussed: ${first}`
        : `Started with "${first}" (${userMsgs.length} user turns; latest: "${last}")`;
    }

    function answerPersonalQuestion(query, hostSummary = {}) {
      const q = String(query || '').toLowerCase();
      const settings = getSettings();
      const all = list({ includePrivate: false });

      if (/\b(my name|who am i)\b/i.test(q)) {
        const nameMem = all.find(m => /my name is\s+/i.test(m.content) || m.category === 'identity');
        const name = settings.userName || (nameMem ? nameMem.content.replace(/^.*my name is\s+/i, '').trim() : '');
        if (name) return `You're ${name}.` + (all.length > 1 ? ` I also keep ${all.length} personal memories for you.` : '');
        return `I don't know your name yet — tell me "my name is ..." and I'll remember it!`;
      }

      if (/\b(how am i doing|my progress|summary|overview)\b/i.test(q)) {
        const openTasks = hostSummary.openTasks ?? 0;
        const doneTasks = hostSummary.doneTasks ?? 0;
        const activeGoals = hostSummary.activeGoals ?? 0;
        const habitsDone = hostSummary.habitsDoneToday ?? 0;
        return `Here's where things stand: ${doneTasks} task(s) completed, ${openTasks} open task(s), ${activeGoals} active goal(s), and ${habitsDone} habit check-in(s) today.`;
      }

      const relevant = search(query, { limit: 4, includePrivate: false });
      if (relevant.length) {
        return 'Here is what I remember:\n' + relevant.map(m => `• ${m.content} (${m.category})`).join('\n');
      }
      if (all.length) {
        return `I have ${all.length} saved memories, including: "${all[0].content}". Ask me something more specific or check the Memory tab.`;
      }
      return `I don't have any saved memories about that yet. Tell me "remember that ..." anytime!`;
    }

    function clearAll() {
      writeJson(memKey, []);
      writeJson(sessKey, []);
    }

    return {
      getSettings,
      updateSettings,
      list,
      remember,
      update,
      forgetById,
      forgetByQuery,
      search,
      detectImplicitCandidate,
      saveSessionSummary,
      listSessions,
      summarizeMessages,
      answerPersonalQuestion,
      clearAll
    };
  }

  const api = { createMemoryStore, tokenize };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Rumi2Memory = api;
})(typeof window !== 'undefined' ? window : globalThis);
