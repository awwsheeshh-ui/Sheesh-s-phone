/* Rumi long-term memory — pure logic, no DOM, no direct storage.
 *
 * Design rules (see docs/RUMI_MEMORY.md):
 *  - Explicit "Remember that ..." saves immediately.
 *  - Implicit (automatic) learning is OFF by default; each category defaults to "ask".
 *  - Sensitive information is NEVER extracted automatically. If the user explicitly asks
 *    Rumi to remember something sensitive it is kept in the PRIVATE partition (device-only,
 *    excluded from backup). Credentials are refused outright.
 *  - Deleting a memory removes its content from every store. No hash tombstones. "Don't
 *    suggest this again" is a separate, visible, user-managed rule.
 *  - Retrieval reports what was *provided* to the model, never what it "used".
 *
 * Persistence is injected: { load(name) -> Promise<any>, save(name, value) -> Promise }.
 * Names: 'memories' (backup-eligible), 'private' (device-only), 'inbox', 'settings'.
 */
(function () {
  'use strict';

  const CATEGORIES = ['preference', 'fact', 'goal', 'habit', 'instruction', 'other'];
  const MODES = ['off', 'ask', 'auto'];
  const MAX_TEXT = 500;
  const MAX_MEMORIES = 500;
  const MAX_INBOX = 50;
  const PROVIDED_LABEL = 'Provided to Rumi for this reply';

  const SENSITIVE_RULES = [
    ['credential', /\b(password|passcode|passphrase|pin\s*(?:code|number)?|otp|one[- ]time (?:code|password)|cvv|cvc|api[ _-]?key|secret key|private key|recovery (?:code|phrase)|seed phrase|2fa code|login (?:is|:))\b/i],
    ['credential', /\b(?:sk|pk|ghp|xox[bp]|AKIA)[-_A-Za-z0-9]{12,}\b/],
    ['financial', /\b(?:\d[ -]?){13,19}\b/],
    ['financial', /\b(iban|account number|routing number|ifsc|credit card|debit card|bank account|salary|net worth|loan|debt|tax return)\b/i],
    ['government_id', /\b(ssn|social security|aadhaar|aadhar|passport (?:no|number)|driver'?s licen[sc]e|national id|pan card)\b/i],
    ['health', /\b(diagnos\w*|medication|prescri\w+|therapy|therapist|depress\w*|anxiety|panic attack|bipolar|adhd|autis\w+|pregnan\w+|hiv|cancer|diabet\w+|surgery|psychiatr\w+|self[- ]harm|suicid\w+|eating disorder|disorder|illness|allerg\w+)\b/i],
    ['identity', /\b(sexual orientation|i am (?:gay|lesbian|bisexual|trans\w*)|religio\w+|politic\w+|ethnic\w+|caste|immigration status|criminal record)\b/i],
    ['location', /\b(home address|i live at|my address|lives? at \d+|gps|coordinates|\d{1,5}\s+\w+\s+(?:street|st|road|rd|avenue|ave|lane|ln)\b)/i],
    ['contact', /[\w.+-]+@[\w-]+\.[\w.-]+/],
    ['contact', /(?:\+?\d[\d\s().-]{8,}\d)/]
  ];

  function detectSensitive(text) {
    const reasons = new Set();
    const value = String(text || '');
    for (const [reason, re] of SENSITIVE_RULES) if (re.test(value)) reasons.add(reason);
    return [...reasons];
  }

  const normalize = text => String(text || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  const STOP = new Set('a an and are as at be but by for from has have i if in is it me my of on or so that the their then there this to was we what when who will with you your do does did about can could should would just like'.split(' '));
  const tokens = text => normalize(text).split(' ').filter(t => t.length > 1 && !STOP.has(t));

  function defaultSettings() {
    const categories = {};
    CATEGORIES.forEach(c => { categories[c] = 'ask'; });
    return { version: 1, implicitLearning: false, categories, allowSensitiveInPrompt: false, suppressed: [] };
  }

  function cleanSettings(value) {
    const base = defaultSettings();
    const s = value && typeof value === 'object' ? value : {};
    base.implicitLearning = s.implicitLearning === true;
    CATEGORIES.forEach(c => { if (MODES.includes(s.categories?.[c])) base.categories[c] = s.categories[c]; });
    base.allowSensitiveInPrompt = s.allowSensitiveInPrompt === true;
    base.suppressed = Array.isArray(s.suppressed)
      ? s.suppressed.filter(x => x && typeof x.text === 'string').slice(0, 100).map(x => ({ id: String(x.id || ''), text: x.text.slice(0, MAX_TEXT), at: Number(x.at) || 0 }))
      : [];
    return base;
  }

  function cleanMemory(m) {
    if (!m || typeof m !== 'object' || typeof m.id !== 'string' || typeof m.text !== 'string') return null;
    const text = m.text.trim().slice(0, MAX_TEXT);
    if (!text) return null;
    return {
      id: m.id.slice(0, 64), text,
      category: CATEGORIES.includes(m.category) ? m.category : 'other',
      source: ['explicit', 'manual', 'extracted'].includes(m.source) ? m.source : 'manual',
      pinned: m.pinned === true, private: m.private === true, sensitive: m.sensitive === true,
      userPrivate: m.userPrivate === true,
      createdAt: Number(m.createdAt) || 0, updatedAt: Number(m.updatedAt) || 0,
      lastProvidedAt: Number(m.lastProvidedAt) || 0, providedCount: Math.max(0, Number(m.providedCount) || 0)
    };
  }

  /** Strip "remember that ..." style prefixes. */
  function stripRememberPrefix(text) {
    return String(text || '').trim()
      .replace(/^(?:hey\s+rumi[,!]?\s*|rumi[,!]?\s*|please\s+)+/i, '')
      .replace(/^(?:remember|note|keep in mind|don'?t forget|make a note)(?:\s+that|\s+this|\s*:)?\s*/i, '')
      .replace(/^[:\-–\s]+/, '').trim();
  }

  const defaultUid = () => 'm_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  function createMemoryStore({ persistence, now = () => Date.now(), uid = defaultUid } = {}) {
    if (!persistence || typeof persistence.load !== 'function' || typeof persistence.save !== 'function') throw new Error('persistence_required');
    let memories = [], priv = [], inbox = [], settings = defaultSettings(), ready = false, chain = Promise.resolve();

    const serial = fn => { const run = chain.then(fn, fn); chain = run.catch(() => {}); return run; };
    const arr = v => (Array.isArray(v) ? v.map(cleanMemory).filter(Boolean) : []);

    async function init() {
      const [a, b, c, d] = await Promise.all(['memories', 'private', 'inbox', 'settings'].map(n => persistence.load(n).catch(() => null)));
      memories = arr(a); priv = arr(b);
      inbox = Array.isArray(c) ? c.map(cleanMemory).filter(Boolean).slice(0, MAX_INBOX) : [];
      settings = cleanSettings(d); ready = true;
      return api;
    }
    const persist = (...names) => Promise.all(names.map(n => persistence.save(n,
      n === 'memories' ? memories : n === 'private' ? priv : n === 'inbox' ? inbox : settings)));
    const all = () => memories.concat(priv);
    const find = id => all().find(m => m.id === id) || null;
    const findDuplicate = text => { const n = normalize(text); return all().find(m => normalize(m.text) === n) || null; };
    const isSuppressed = text => { const n = normalize(text); return settings.suppressed.some(s => normalize(s.text) === n); };

    /** Explicit save. Saves immediately; refuses credentials; routes sensitive content to the private partition. */
    function remember(rawText, opts = {}) {
      return serial(async () => {
        const text = stripRememberPrefix(rawText).slice(0, MAX_TEXT);
        if (!text) return { ok: false, error: 'empty' };
        const reasons = detectSensitive(text);
        if (reasons.includes('credential')) return { ok: false, error: 'credential_refused', reasons };
        const dup = findDuplicate(text);
        if (dup) return { ok: true, created: false, memory: { ...dup }, duplicate: true };
        if (all().length >= MAX_MEMORIES) return { ok: false, error: 'limit_reached' };
        const sensitive = reasons.length > 0;
        const t = now();
        const memory = cleanMemory({
          id: uid(), text, category: CATEGORIES.includes(opts.category) ? opts.category : guessCategory(text),
          source: opts.source === 'manual' ? 'manual' : 'explicit', pinned: opts.pinned === true,
          private: sensitive || opts.private === true, sensitive,
          // WHERE a memory is stored (device-only partition) and WHETHER the
          // model may ever see it are two decisions. A note the user marked
          // private is never provided to the model, whatever any toggle says;
          // an auto-detected sensitive note lives in the same partition but
          // follows the sensitive-in-prompt consent switch.
          userPrivate: opts.private === true, createdAt: t, updatedAt: t
        });
        (memory.private ? priv : memories).unshift(memory);
        await persist(memory.private ? 'private' : 'memories');
        return { ok: true, created: true, memory: { ...memory }, sensitive: reasons };
      });
    }

    function update(id, patch = {}) {
      return serial(async () => {
        const m = find(id); if (!m) return { ok: false, error: 'not_found' };
        const wasPrivate = m.private;
        if (typeof patch.text === 'string') {
          const text = patch.text.trim().slice(0, MAX_TEXT);
          if (!text) return { ok: false, error: 'empty' };
          const reasons = detectSensitive(text);
          if (reasons.includes('credential')) return { ok: false, error: 'credential_refused', reasons };
          const dup = findDuplicate(text); if (dup && dup.id !== id) return { ok: false, error: 'duplicate' };
          m.text = text; m.sensitive = reasons.length > 0; if (m.sensitive) m.private = true;
        }
        if (CATEGORIES.includes(patch.category)) m.category = patch.category;
        if (typeof patch.pinned === 'boolean') m.pinned = patch.pinned;
        if (typeof patch.private === 'boolean' && !(m.sensitive && patch.private === false)) m.private = patch.private;
        m.updatedAt = now();
        if (wasPrivate !== m.private) {
          memories = memories.filter(x => x.id !== id); priv = priv.filter(x => x.id !== id);
          (m.private ? priv : memories).unshift(m);
          await persist('memories', 'private');
        } else await persist(m.private ? 'private' : 'memories');
        return { ok: true, memory: { ...m } };
      });
    }

    const pin = (id, pinned = true) => update(id, { pinned: !!pinned });

    /** Real deletion: content is removed from every array and every store is rewritten. */
    function remove(id, { suppress = false } = {}) {
      return serial(async () => {
        const m = find(id); if (!m) return { ok: false, error: 'not_found' };
        const text = m.text;
        memories = memories.filter(x => x.id !== id); priv = priv.filter(x => x.id !== id);
        inbox = inbox.filter(x => normalize(x.text) !== normalize(text));
        let touchedSettings = false;
        if (suppress === true) { settings.suppressed.unshift({ id: uid(), text, at: now() }); settings.suppressed = settings.suppressed.slice(0, 100); touchedSettings = true; }
        await persist('memories', 'private', 'inbox', ...(touchedSettings ? ['settings'] : []));
        return { ok: true, deleted: true, suppressed: suppress === true };
      });
    }

    function removeSuppression(id) {
      return serial(async () => { settings.suppressed = settings.suppressed.filter(s => s.id !== id); await persist('settings'); return { ok: true }; });
    }

    function clearAll() {
      return serial(async () => { memories = []; priv = []; inbox = []; await persist('memories', 'private', 'inbox'); return { ok: true }; });
    }

    function list({ category, query, includePrivate = true } = {}) {
      let items = includePrivate ? all() : memories.slice();
      if (category) items = items.filter(m => m.category === category);
      if (query) { const ranked = score(items, query); items = ranked.map(r => r.memory); }
      else items = items.slice().sort((a, b) => (b.pinned - a.pinned) || (b.updatedAt - a.updatedAt));
      return items.map(m => ({ ...m }));
    }

    function score(items, query) {
      const q = tokens(query); if (!q.length) return [];
      const qs = new Set(q), t = now();
      return items.map(memory => {
        const mt = tokens(memory.text);
        let hits = 0; for (const w of mt) if (qs.has(w) || [...qs].some(x => Math.min(w.length, x.length) > 3 && (w.startsWith(x) || x.startsWith(w)))) hits++;
        if (!hits) return null;
        const ageDays = Math.max(0, (t - (memory.updatedAt || memory.createdAt)) / 86400000);
        return { memory, score: hits / Math.sqrt(mt.length || 1) + (memory.pinned ? 0.5 : 0) + 0.2 / (1 + ageDays / 30) };
      }).filter(Boolean).sort((a, b) => b.score - a.score);
    }
    const search = (query, { limit = 10 } = {}) => score(all(), query).slice(0, limit).map(r => ({ ...r.memory }));

    /** Pick memories to include in a prompt. Pinned first, then best matches, within a character budget. */
    function retrieve(query, { budgetChars = 900, limit = 8 } = {}) {
      // The private partition is device-only storage: it never enters a model
      // prompt, whatever the sensitive-memory toggle says. The toggle governs
      // sensitive memories in the backup-eligible partition; private means
      // private, including from the model.
      const eligible = m => !m.userPrivate && (settings.allowSensitiveInPrompt || !m.sensitive);
      const chosen = []; let used = 0;
      const nearDupe = (a, b) => {
        const ta = tokens(a), tb = new Set(tokens(b));
        if (!ta.length) return false;
        let hits = 0; for (const w of ta) if (tb.has(w)) hits++;
        return hits / ta.length > 0.85;
      };
      const take = (m, why) => {
        if (chosen.length >= limit || chosen.some(c => c.id === m.id) || !eligible(m)) return;
        // Two memories saying the same thing waste budget and read as a stutter.
        if (chosen.some(c => nearDupe(c.text, m.text))) return;
        const cost = m.text.length + 4; if (used + cost > budgetChars) return;
        used += cost; chosen.push({ id: m.id, text: m.text, category: m.category, pinned: m.pinned, why });
      };
      all().filter(m => m.pinned).sort((a, b) => b.updatedAt - a.updatedAt).forEach(m => take(m, 'pinned'));
      score(all(), query).forEach(r => take(r.memory, 'matched your message'));
      return { items: chosen, usedChars: used, label: PROVIDED_LABEL };
    }

    /** Record that these memories were put into a prompt. Wording is deliberate: provided, not used. */
    function markProvided(ids) {
      return serial(async () => {
        const t = now(); let a = false, b = false;
        for (const id of ids || []) { const m = find(id); if (m) { m.lastProvidedAt = t; m.providedCount++; if (m.private) b = true; else a = true; } }
        await persist(...(a ? ['memories'] : []), ...(b ? ['private'] : []));
        return { ok: true };
      });
    }

    // ---- settings / consent -------------------------------------------------
    const getSettings = () => JSON.parse(JSON.stringify(settings));
    function setImplicitLearning(on) { return serial(async () => { settings.implicitLearning = on === true; await persist('settings'); return { ok: true, implicitLearning: settings.implicitLearning }; }); }
    function setCategoryMode(category, mode) {
      return serial(async () => {
        if (!CATEGORIES.includes(category) || !MODES.includes(mode)) return { ok: false, error: 'invalid' };
        settings.categories[category] = mode; await persist('settings'); return { ok: true };
      });
    }
    function setAllowSensitiveInPrompt(on) { return serial(async () => { settings.allowSensitiveInPrompt = on === true; await persist('settings'); return { ok: true }; }); }

    // ---- implicit learning (OFF by default) --------------------------------
    /** Candidate extraction from a user message. Pure; returns nothing when learning is off. */
    function extractCandidates(message) {
      if (!settings.implicitLearning) return [];
      const text = String(message || '').trim().slice(0, 600);
      if (!text || detectSensitive(text).length) return [];
      const out = [];
      const rules = [
        ['preference', /\bi (?:really |absolutely )?(?:like|love|enjoy|prefer|hate|dislike)\s+([^.!?\n]{3,120})/i, m => `Likes/prefers: ${m[1].trim()}`],
        ['preference', /\bmy fav(?:ou?rite)?\s+([a-z ]{2,30}?)\s+is\s+([^.!?\n]{2,80})/i, m => `Favourite ${m[1].trim()}: ${m[2].trim()}`],
        ['habit', /\bi (?:usually|always|normally|tend to)\s+([^.!?\n]{3,120})/i, m => `Usually: ${m[1].trim()}`],
        ['goal', /\bi(?:'m| am) (?:studying|preparing|training) for\s+([^.!?\n]{3,100})/i, m => `Preparing for: ${m[1].trim()}`],
        ['goal', /\bmy goal is (?:to )?([^.!?\n]{3,120})/i, m => `Goal: ${m[1].trim()}`],
        ['instruction', /\bplease (?:always|never)\s+([^.!?\n]{3,120})/i, m => `Instruction: ${m[0].replace(/^please\s+/i, '').trim()}`]
      ];
      for (const [category, re, fmt] of rules) { const m = text.match(re); if (m) out.push({ category, text: fmt(m).slice(0, MAX_TEXT) }); }
      return out;
    }

    /** Offer a candidate. Honours the master switch, per-category mode, sensitivity, duplicates and suppression rules. */
    function propose(candidate) {
      return serial(async () => {
        const text = String(candidate?.text || '').trim().slice(0, MAX_TEXT);
        const category = CATEGORIES.includes(candidate?.category) ? candidate.category : 'other';
        if (!settings.implicitLearning) return { status: 'ignored', reason: 'learning_off' };
        if (!text) return { status: 'ignored', reason: 'empty' };
        if (detectSensitive(text).length) return { status: 'ignored', reason: 'sensitive' };
        const mode = settings.categories[category];
        if (mode === 'off') return { status: 'ignored', reason: 'category_off' };
        if (isSuppressed(text)) return { status: 'ignored', reason: 'suppressed' };
        if (findDuplicate(text) || inbox.some(i => normalize(i.text) === normalize(text))) return { status: 'ignored', reason: 'duplicate' };
        const t = now();
        const memory = cleanMemory({ id: uid(), text, category, source: 'extracted', createdAt: t, updatedAt: t });
        if (mode === 'auto') {
          if (all().length >= MAX_MEMORIES) return { status: 'ignored', reason: 'limit_reached' };
          memories.unshift(memory); await persist('memories'); return { status: 'saved', memory: { ...memory } };
        }
        inbox.unshift(memory); inbox = inbox.slice(0, MAX_INBOX); await persist('inbox');
        return { status: 'inboxed', memory: { ...memory } };
      });
    }

    const listInbox = () => inbox.map(m => ({ ...m }));
    function approve(id, edit = {}) {
      return serial(async () => {
        const item = inbox.find(m => m.id === id); if (!item) return { ok: false, error: 'not_found' };
        const text = (typeof edit.text === 'string' ? edit.text : item.text).trim().slice(0, MAX_TEXT);
        if (!text || detectSensitive(text).length) return { ok: false, error: 'sensitive_or_empty' };
        inbox = inbox.filter(m => m.id !== id);
        const dup = findDuplicate(text);
        if (!dup) memories.unshift({ ...item, text, category: CATEGORIES.includes(edit.category) ? edit.category : item.category, updatedAt: now() });
        await persist('memories', 'inbox');
        return { ok: true, created: !dup };
      });
    }
    function reject(id, { suppress = false } = {}) {
      return serial(async () => {
        const item = inbox.find(m => m.id === id); if (!item) return { ok: false, error: 'not_found' };
        inbox = inbox.filter(m => m.id !== id);
        if (suppress) { settings.suppressed.unshift({ id: uid(), text: item.text, at: now() }); settings.suppressed = settings.suppressed.slice(0, 100); }
        await persist('inbox', ...(suppress ? ['settings'] : []));
        return { ok: true, suppressed: suppress === true };
      });
    }
    function clearInbox() { return serial(async () => { inbox = []; await persist('inbox'); return { ok: true }; }); }

    const api = {
      init, remember, update, pin, remove, removeSuppression, clearAll, list, search, retrieve, markProvided,
      getSettings, setImplicitLearning, setCategoryMode, setAllowSensitiveInPrompt,
      extractCandidates, propose, listInbox, approve, reject, clearInbox,
      get: id => { const m = find(id); return m ? { ...m } : null; },
      count: () => ({ normal: memories.length, private: priv.length, inbox: inbox.length }),
      isReady: () => ready
    };
    return api;
  }

  /** Cheap category guess for explicit memories; the user can always change it. */
  function guessCategory(text) {
    const t = String(text || '').toLowerCase();
    if (/\b(always|never|don'?t|do not|please|call me|address me)\b/.test(t)) return 'instruction';
    if (/\b(goal|aim|want to|plan to|preparing|exam|target)\b/.test(t)) return 'goal';
    if (/\b(every (?:day|morning|night|week)|daily|routine|usually|habit)\b/.test(t)) return 'habit';
    if (/\b(like|love|prefer|favou?rite|enjoy|hate|dislike)\b/.test(t)) return 'preference';
    if (/\b(my|i am|i'm|lives?|works?|studies|study)\b/.test(t)) return 'fact';
    return 'other';
  }

  const api = { CATEGORIES, MODES, MAX_TEXT, PROVIDED_LABEL, detectSensitive, normalize, tokens, stripRememberPrefix, guessCategory, defaultSettings, cleanSettings, createMemoryStore };
  if (typeof window !== 'undefined') window.RumiMemoryCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
