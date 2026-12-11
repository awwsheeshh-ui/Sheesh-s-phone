/* Nightmare — question-based access gate for chosen distracting apps.
 *
 * This file is the *contract*: plain data in, plain data out, no DOM and no
 * timers, so it runs in the phone, in the standalone gate page and in Node
 * tests. The Kotlin side (android/.../nightmare/NightmareBank.kt) mirrors these
 * rules and both are checked against tests/fixtures/nightmare-cases.json.
 *
 *   SETTINGS / normalizeSettings        what the user configured
 *   validatePack / mergePack / removePack   question packs (data only, versioned)
 *   evaluate(question, answer)          one answer, every supported type
 *   selectQuestion(bank, opts)          history-aware question choice
 *   grant / unlockedUntil / startCooldown / purge   per-app access + cooldown
 *   REACTIONS / reaction(event, rng)    Orbie's lines and expressions
 */
(() => {
  'use strict';
  if (window.NightmareCore) return;

  const SCHEMA_VERSION = 1;
  const ENGINE_VERSION = '1.0.0';

  const TYPES = [
    'single_select',
    'multi_select',
    'true_false',
    'assertion_reason',
    'match_pairs',
    'numerical',
    'statement_based'
  ];

  /* Answers are always comparable strings, so one evaluator covers every surface. */
  const TYPE_HINTS = {
    single_select: 'Tap one option.',
    multi_select: 'Tap every option that is correct.',
    true_false: 'True or false?',
    assertion_reason: 'Choose the option that fits assertion and reason.',
    match_pairs: 'Match every item on the left.',
    numerical: 'Type the number.',
    statement_based: 'Choose the option that fits the statements.'
  };

  const DEFAULT_SETTINGS = Object.freeze({
    enabled: false,
    protectedApps: [],          // package names, chosen one by one; never "all apps"
    durations: [5, 10, 15, 30], // minutes offered after a correct answer
    customDuration: true,
    cooldownMinutes: 10,
    autoUpdatePacks: true,
    showHistory: true
  });

  const clampInt = (v, lo, hi, fallback) => {
    const n = Math.round(Number(v));
    if (!Number.isFinite(n)) return fallback;
    return Math.max(lo, Math.min(hi, n));
  };

  const cleanDurations = list => {
    // Out-of-range values are dropped, not clamped: a 400-minute entry is a
    // mistake, not a request for four hours of access.
    const out = [...new Set((Array.isArray(list) ? list : [])
      .map(v => Math.round(Number(v)))
      .filter(v => Number.isFinite(v) && v >= 1 && v <= 240))].sort((a, b) => a - b);
    return out.length ? out : DEFAULT_SETTINGS.durations.slice();
  };

  function normalizeSettings(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const apps = Array.isArray(src.protectedApps) ? src.protectedApps : [];
    const unique = [...new Set(apps.map(v => String(v == null ? '' : v).trim()).filter(Boolean))];
    return {
      enabled: !!src.enabled,
      protectedApps: unique,
      durations: cleanDurations(src.durations),
      customDuration: src.customDuration !== false,
      cooldownMinutes: clampInt(src.cooldownMinutes, 1, 180, DEFAULT_SETTINGS.cooldownMinutes),
      autoUpdatePacks: src.autoUpdatePacks !== false,
      showHistory: src.showHistory !== false
    };
  }

  const isProtected = (settings, pkg) =>
    normalizeSettings(settings).protectedApps.indexOf(String(pkg || '')) !== -1;

  /* ---------------------------------------------------------------- packs --- */

  const PACK_ID = /^[a-z0-9][a-z0-9._-]{2,63}$/;
  const MAX_QUESTIONS = 20000;

  const str = v => (typeof v === 'string' ? v.trim() : '');
  const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const semver = v => {
    const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(str(v));
    return m ? m.slice(1).map(Number) : null;
  };
  const semverAtLeast = (have, need) => {
    const a = semver(have), b = semver(need);
    if (!a || !b) return false;
    for (let i = 0; i < 3; i += 1) {
      if (a[i] > b[i]) return true;
      if (a[i] < b[i]) return false;
    }
    return true;
  };

  const optionList = q => {
    if (q.type === 'true_false' && !Array.isArray(q.options)) {
      return [{ id: 'true', text: 'True' }, { id: 'false', text: 'False' }];
    }
    return Array.isArray(q.options) ? q.options : [];
  };

  /** Validates one question; returns a list of problems (empty = valid). */
  function checkQuestion(q, index, seenIds) {
    const where = 'question ' + (index + 1);
    const errors = [];
    if (!isObj(q)) return [where + ': must be an object'];
    const id = str(q.id);
    if (!id) errors.push(where + ': missing id');
    else if (seenIds.has(id)) errors.push(where + ': duplicate question id "' + id + '"');
    else seenIds.add(id);
    if (!TYPES.includes(q.type)) errors.push(where + ': unsupported type "' + str(q.type) + '"');
    if (!str(q.question)) errors.push(where + ': missing question text');
    if (!str(q.explanation)) errors.push(where + ': missing explanation');
    if (!Array.isArray(q.correct_answers) || !q.correct_answers.length) {
      errors.push(where + ': missing correct_answers');
      return errors;
    }

    const options = optionList(q);
    const ids = options.map(o => str(o && o.id));
    if (q.type !== 'numerical') {
      if (!options.length) errors.push(where + ': no options');
      if (options.some(o => !isObj(o) || !str(o.id) || !str(o.text))) errors.push(where + ': every option needs id and text');
      if (new Set(ids).size !== ids.length) errors.push(where + ': duplicate option ids');
      if (q.type === 'true_false' && Array.isArray(q.options) && (ids.length !== 2 || ids.sort().join() !== 'false,true')) {
        errors.push(where + ': true_false options must be exactly the ids "true" and "false"');
      }
    }

    const answers = q.correct_answers.map(str);
    switch (q.type) {
      case 'single_select':
      case 'true_false':
      case 'assertion_reason':
      case 'statement_based':
        if (answers.length !== 1) errors.push(where + ': needs exactly one correct answer');
        answers.forEach(a => { if (!ids.includes(a)) errors.push(where + ': correct answer "' + a + '" is not an option'); });
        break;
      case 'multi_select':
        answers.forEach(a => { if (!ids.includes(a)) errors.push(where + ': correct answer "' + a + '" is not an option'); });
        if (new Set(answers).size !== answers.length) errors.push(where + ': duplicate correct answers');
        break;
      case 'match_pairs': {
        const rights = (Array.isArray(q.matches) ? q.matches : []).map(m => str(m && m.id));
        if (!rights.length) errors.push(where + ': match_pairs needs a matches list');
        const lefts = new Set();
        answers.forEach(pair => {
          const [left, right] = pair.split('=').map(str);
          if (!left || !right) errors.push(where + ': correct answer "' + pair + '" must look like "L=R"');
          else {
            if (!ids.includes(left)) errors.push(where + ': unknown left item "' + left + '"');
            if (!rights.includes(right)) errors.push(where + ': unknown right item "' + right + '"');
            if (lefts.has(left)) errors.push(where + ': left item "' + left + '" is matched twice');
            lefts.add(left);
          }
        });
        if (lefts.size && lefts.size !== ids.length) errors.push(where + ': every left item needs a match');
        break;
      }
      case 'numerical':
        if (answers.length !== 1) errors.push(where + ': needs exactly one correct answer');
        if (!Number.isFinite(Number(answers[0]))) errors.push(where + ': correct answer must be a number');
        if (q.tolerance != null && !(Number(q.tolerance) >= 0)) errors.push(where + ': tolerance must be zero or positive');
        break;
      default:
        break;
    }
    return errors;
  }

  /**
   * Validates a pack without touching anything. A rejected pack is never
   * installed, so a bad import can not damage the packs already on the phone.
   */
  function validatePack(raw) {
    const errors = [];
    const warnings = [];
    if (!isObj(raw)) return { ok: false, errors: ['The file is not a question-pack object.'], warnings, pack: null };
    if (Number(raw.schema_version) !== SCHEMA_VERSION) {
      errors.push('schema_version must be ' + SCHEMA_VERSION + ' (found ' + String(raw.schema_version) + ').');
    }
    const packId = str(raw.pack_id);
    if (!PACK_ID.test(packId)) errors.push('pack_id must be 3-64 lowercase letters, digits, dots, dashes or underscores.');
    if (!str(raw.pack_name)) errors.push('pack_name is required.');
    if (!Number.isInteger(Number(raw.version)) || Number(raw.version) < 1) errors.push('version must be a whole number of 1 or more.');
    const engine = str(raw.minimum_engine_version);
    if (!semver(engine)) errors.push('minimum_engine_version must look like "1.0.0".');
    else if (!semverAtLeast(ENGINE_VERSION, engine)) errors.push('This pack needs Nightmare ' + engine + ' or newer; this build is ' + ENGINE_VERSION + '.');
    const questions = Array.isArray(raw.questions) ? raw.questions : [];
    if (!questions.length) errors.push('questions must contain at least one question.');
    if (questions.length > MAX_QUESTIONS) errors.push('A pack may contain at most ' + MAX_QUESTIONS + ' questions.');

    const seen = new Set();
    questions.forEach((q, i) => errors.push(...checkQuestion(q, i, seen)));

    if (!errors.length) {
      const types = {};
      questions.forEach(q => { types[q.type] = (types[q.type] || 0) + 1; });
      Object.keys(types).forEach(t => {
        if (types[t] < 3) warnings.push('Only ' + types[t] + ' ' + t + ' question(s): the same one may come up again.');
      });
    }

    const pack = errors.length ? null : {
      schema_version: SCHEMA_VERSION,
      pack_id: packId,
      pack_name: str(raw.pack_name),
      version: Number(raw.version),
      minimum_engine_version: engine,
      description: str(raw.description),
      source: str(raw.source),
      questions: questions.map(q => normalizeQuestion(q))
    };
    return { ok: !errors.length, errors, warnings, pack };
  }

  function normalizeQuestion(q) {
    const out = {
      id: str(q.id),
      type: q.type,
      subject: str(q.subject),
      chapter: str(q.chapter),
      topic: str(q.topic),
      difficulty: str(q.difficulty) || 'medium',
      question: str(q.question),
      explanation: str(q.explanation),
      correct_answers: q.correct_answers.map(v => str(v)),
      enabled: q.enabled !== false
    };
    if (q.options != null) out.options = optionList(q).map(o => ({ id: str(o.id), text: str(o.text) }));
    else if (q.type === 'true_false') out.options = optionList(q);
    if (Array.isArray(q.matches)) out.matches = q.matches.map(m => ({ id: str(m.id), text: str(m.text) }));
    if (Array.isArray(q.statements)) out.statements = q.statements.map(s => ({ id: str(s.id), text: str(s.text) }));
    if (q.tolerance != null) out.tolerance = Number(q.tolerance) || 0;
    if (str(q.source)) out.source = str(q.source);
    return out;
  }

  /**
   * Library = { packs: [{...pack, source:'manual'|'shytstore', enabled, installedAt}] }.
   * A newer version of the same pack replaces the old one; manually imported
   * packs are never replaced by a downloaded one.
   */
  function mergePack(library, pack, opts) {
    const o = opts || {};
    const lib = Array.isArray(library) ? library.map(p => Object.assign({}, p)) : [];
    const existing = lib.findIndex(p => p.pack_id === pack.pack_id);
    const source = o.source === 'shytstore' ? 'shytstore' : 'manual';
    if (existing === -1) {
      lib.push(Object.assign({}, pack, { source, enabled: o.enabled !== false, installedAt: o.now || null }));
      return { ok: true, replaced: false, library: lib };
    }
    const current = lib[existing];
    if (source === 'shytstore' && current.source === 'manual') {
      return { ok: false, reason: 'manual-pack-kept', library: lib };
    }
    if (Number(pack.version) < Number(current.version)) {
      return { ok: false, reason: 'older-version', library: lib };
    }
    lib[existing] = Object.assign({}, pack, {
      source: Number(pack.version) > Number(current.version) ? source : current.source,
      enabled: current.enabled !== false,
      installedAt: o.now || current.installedAt || null
    });
    return { ok: true, replaced: true, library: lib };
  }

  function removePack(library, packId) {
    return (Array.isArray(library) ? library : []).filter(p => p.pack_id !== packId);
  }

  function setPackEnabled(library, packId, enabled) {
    return (Array.isArray(library) ? library : []).map(p => p.pack_id === packId ? Object.assign({}, p, { enabled: !!enabled }) : p);
  }

  const activeQuestions = library => (Array.isArray(library) ? library : [])
    .filter(p => p.enabled !== false && Array.isArray(p.questions))
    .reduce((all, p) => all.concat(p.questions.filter(q => q.enabled !== false).map(q => Object.assign({}, q, { pack_id: p.pack_id }))), []);

  /* ------------------------------------------------------------- answers ---- */

  const normText = v => String(v == null ? '' : v).trim();

  function evaluate(question, answer) {
    const q = question || {};
    const expected = (q.correct_answers || []).map(normText);
    let correct = false;
    let given = '';

    if (q.type === 'multi_select') {
      const list = Array.isArray(answer) ? answer.map(normText) : [];
      given = list.slice().sort().join(', ');
      correct = list.length === expected.length &&
        list.slice().sort().join(',') === expected.slice().sort().join(',');
    } else if (q.type === 'match_pairs') {
      const list = Array.isArray(answer) ? answer.map(normText) : [];
      given = list.slice().sort().join(', ');
      correct = list.length === expected.length &&
        list.slice().sort().join(',') === expected.slice().sort().join(',');
    } else if (q.type === 'numerical') {
      const value = Number(answer);
      const want = Number(expected[0]);
      const tolerance = Math.abs(Number(q.tolerance) || 0);
      given = normText(answer);
      correct = Number.isFinite(value) && Number.isFinite(want) && Math.abs(value - want) <= tolerance;
    } else {
      given = normText(answer);
      correct = expected.length === 1 && given === expected[0];
    }

    return {
      correct,
      expected: expected.slice().sort().join(', '),
      expectedText: expectedText(question),
      given,
      explanation: normText(q.explanation),
      type: q.type
    };
  }

  /** Human-readable version of the expected answer, for the feedback card. */
  function expectedText(question) {
    const q = question || {};
    const ids = (q.correct_answers || []).map(normText);
    const text = id => {
      const list = Array.isArray(q.options) ? q.options : optionList(q);
      const hit = list.find(o => normText(o.id) === id);
      if (hit) return normText(hit.text);
      const right = (q.matches || []).find(m => normText(m.id) === id);
      return right ? normText(right.text) : id;
    };
    if (q.type === 'match_pairs') {
      return ids.map(pair => {
        const [left, right] = pair.split('=');
        const l = (q.options || []).find(o => normText(o.id) === normText(left));
        return (l ? normText(l.text) : normText(left)) + ' → ' + text(normText(right));
      }).join('; ');
    }
    if (q.type === 'numerical') return ids.join(' / ');
    return ids.map(text).join(' + ');
  }

  /* ------------------------------------------------------------ selection --- */

  const sameFilter = (q, f) => (!f.subject || q.subject === f.subject) &&
    (!f.chapter || q.chapter === f.chapter) &&
    (!f.topic || q.topic === f.topic) &&
    (!f.difficulty || q.difficulty === f.difficulty);

  /**
   * Picks a question, avoiding anything in `recent` (ids) while alternatives
   * exist. Falls back to the whole filtered set when the history covers it, so
   * a small pack still works — it just repeats less than "always the same one".
   */
  function selectQuestion(questions, opts) {
    const o = opts || {};
    const rng = typeof o.rng === 'function' ? o.rng : Math.random;
    const pool = (Array.isArray(questions) ? questions : []).filter(Boolean).filter(q => q.enabled !== false);
    const filtered = pool.filter(q => sameFilter(q, o.filters || {}));
    if (!filtered.length) return null;
    const recent = new Set(o.recent || []);
    const fresh = filtered.filter(q => !recent.has(q.id));
    const list = fresh.length ? fresh : filtered;
    return list[Math.floor(rng() * list.length) % list.length];
  }

  /* ------------------------------------------------------- access + cooldown - */

  const state = raw => {
    const s = isObj(raw) ? raw : {};
    return {
      grants: isObj(s.grants) ? Object.assign({}, s.grants) : {},
      cooldowns: isObj(s.cooldowns) ? Object.assign({}, s.cooldowns) : {},
      history: Array.isArray(s.history) ? s.history.slice(-200) : [],
      seen: isObj(s.seen) ? Object.assign({}, s.seen) : {}
    };
  };

  const normalizeAccess = raw => {
    const s = state(raw);
    const out = { grants: {}, cooldowns: {} };
    Object.keys(s.grants).forEach(k => { if (Number(s.grants[k]) > 0) out.grants[k] = Number(s.grants[k]); });
    Object.keys(s.cooldowns).forEach(k => { if (Number(s.cooldowns[k]) > 0) out.cooldowns[k] = Number(s.cooldowns[k]); });
    return out;
  };

  /** Wall-clock epoch millis, never a countdown: it survives background, sleep and reboots. */
  function grant(raw, pkg, minutes, now) {
    const s = normalizeAccess(raw);
    const ms = Math.max(1, Math.round(Number(minutes) || 0)) * 60000;
    s.grants[String(pkg)] = Number(now) + ms;
    return s;
  }

  function unlockedUntil(raw, pkg, now) {
    const until = Number(normalizeAccess(raw).grants[String(pkg)] || 0);
    return until > Number(now) ? until : 0;
  }

  function startCooldown(raw, pkg, minutes, now) {
    const s = normalizeAccess(raw);
    s.cooldowns[String(pkg)] = Number(now) + Math.max(1, Math.round(Number(minutes) || 0)) * 60000;
    return s;
  }

  function cooldownLeft(raw, pkg, now) {
    const until = Number(normalizeAccess(raw).cooldowns[String(pkg)] || 0);
    return until > Number(now) ? until - Number(now) : 0;
  }

  function purge(raw, now) {
    const s = normalizeAccess(raw);
    Object.keys(s.grants).forEach(k => { if (s.grants[k] <= Number(now)) delete s.grants[k]; });
    Object.keys(s.cooldowns).forEach(k => { if (s.cooldowns[k] <= Number(now)) delete s.cooldowns[k]; });
    return s;
  }

  /** Everything the gate needs to decide, in one call. */
  function gateDecision(access, settings, pkg, now) {
    const s = normalizeSettings(settings);
    if (!s.enabled) return { gate: false, reason: 'disabled' };
    if (!isProtected(s, pkg)) return { gate: false, reason: 'unprotected' };
    const until = unlockedUntil(access, pkg, now);
    if (until) return { gate: false, reason: 'granted', until };
    const cool = cooldownLeft(access, pkg, now);
    if (cool) return { gate: true, reason: 'cooldown', cooldownUntil: Number(now) + cool };
    return { gate: true, reason: 'question' };
  }

  /* -------------------------------------------------------------- Orbie ----- */

  /* Tone: a friend who is on your side, never a scold. One line per event,
     picked at random, so repeats do not feel canned. */
  const REACTIONS = {
    gate_enter: {
      expression: 'surprised', priority: 5, skippable: true,
      lines: ['Hold on. One question first.', 'Not so fast — earn this one.', 'Before that app: one question.']
    },
    question_presented: {
      expression: 'curious', priority: 3, skippable: true,
      lines: ['Let’s see what you remember.', 'This one is quick.', 'Answer it and it’s yours.']
    },
    answer_waiting: { expression: 'watching', priority: 1, skippable: true, lines: [] },
    answer_correct: {
      expression: 'happy', priority: 4, skippable: false,
      lines: ['Correct. You earned it.', 'That’s right — how long do you need?', 'Nice recall.']
    },
    answer_wrong: {
      expression: 'sad', priority: 4, skippable: false,
      lines: ['Not quite. Take another look.', 'Close — this one needs a revision.', 'No access yet. Here’s the answer.']
    },
    answer_explanation: { expression: 'focused', priority: 2, skippable: true, lines: [] },
    access_duration_selection: {
      expression: 'curious', priority: 2, skippable: true,
      lines: ['How long do you actually need?', 'Pick a time — it starts now.']
    },
    access_granted: {
      expression: 'excited', priority: 5, skippable: false,
      lines: ['Go on. I’ll be back when it ends.', 'Unlocked for this app only.']
    },
    user_gave_up: {
      expression: 'nervous', priority: 3, skippable: false,
      lines: ['Okay — no access this time.', 'Fine. I’ll keep it closed.']
    },
    cooldown_started: {
      expression: 'sad', priority: 3, skippable: false,
      lines: ['We’ll try again after the break.', 'Cooldown started. See you in a bit.']
    },
    access_expired: { expression: 'watching', priority: 2, skippable: true, lines: ['Time’s up. Next time, another question.'] },
    gate_exit: { expression: 'idle', priority: 1, skippable: true, lines: [] }
  };

  function reaction(event, rng) {
    const config = REACTIONS[event] || REACTIONS.answer_waiting;
    const roll = typeof rng === 'function' ? rng : Math.random;
    const lines = config.lines || [];
    return {
      event,
      expression: config.expression,
      priority: config.priority,
      skippable: config.skippable !== false,
      line: lines.length ? lines[Math.floor(roll() * lines.length) % lines.length] : ''
    };
  }

  const fmtDuration = ms => {
    const total = Math.max(0, Math.round(Number(ms) / 60000));
    if (total < 60) return total + ' min';
    const h = Math.floor(total / 60), m = total % 60;
    return m ? h + 'h ' + m + 'm' : h + 'h';
  };

  const fmtTime = ts => new Date(Number(ts)).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  window.NightmareCore = {
    SCHEMA_VERSION,
    ENGINE_VERSION,
    TYPES,
    TYPE_HINTS,
    DEFAULT_SETTINGS,
    REACTIONS,
    normalizeSettings,
    isProtected,
    validatePack,
    mergePack,
    removePack,
    setPackEnabled,
    activeQuestions,
    evaluate,
    expectedText,
    selectQuestion,
    grant,
    unlockedUntil,
    startCooldown,
    cooldownLeft,
    purge,
    gateDecision,
    reaction,
    fmtDuration,
    fmtTime
  };
})();
