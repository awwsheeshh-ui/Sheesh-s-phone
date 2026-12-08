// Rumi 2.0 — persistent personal memory.
//
//  * Typed memories (fact / preference / routine / goal / event) with key-based supersede,
//    importance ranking, recency decay, pinning, privacy guard and consent-gated learning.
//  * Retrieval is lexical + synonym + IDF scoring — instant, offline, no embedding model.
//  * Session summaries give long-term conversational continuity without carrying full history.
// Nothing here knows about Rumi 1.0 storage.

import { Collection, makeId } from './storage.js';

const STOP = new Set('a an the and or but if of to in on at for with about from by is are was were be been am do does did have has had i me my mine you your it its this that these those as so not no yes can could will would should what which who whom when where why how there their them they we our us he she his her just also very really please tell know remember recall when where'.split(' '));
const SYN = {
  favorite: ['favourite', 'fav', 'best', 'favorites'], favourite: ['favorite'], fav: ['favorite'],
  exam: ['test', 'exams', 'finals', 'boards', 'midterm', 'interview'], school: ['college', 'university', 'class', 'institute'],
  college: ['school', 'university'], city: ['town', 'live', 'lives', 'location', 'hometown'], job: ['work', 'occupation', 'profession'],
  likes: ['like', 'love', 'enjoy', 'prefer'], routine: ['usually', 'always', 'habit', 'schedule'], name: ['called', 'call']
};

export function tokenize(text) {
  return String(text ?? '').toLowerCase().replace(/[^a-z0-9\u00c0-\uffff\s]/g, ' ').split(/\s+/).filter((t) => t && !STOP.has(t)).map(stem);
}
function stem(t) {
  if (t.length > 5 && t.endsWith('ing')) return t.slice(0, -3);
  if (t.length > 4 && t.endsWith('ies')) return t.slice(0, -3) + 'y';
  if (t.length > 4 && t.endsWith('es')) return t.slice(0, -2);
  if (t.length > 3 && t.endsWith('s') && !t.endsWith('ss')) return t.slice(0, -1);
  if (t.length > 4 && t.endsWith('ed')) return t.slice(0, -2);
  return t;
}
// make synonyms symmetric: exam <-> test, school <-> college ...
for (const [k, vs] of Object.entries({ ...SYN })) { for (const v of vs) { SYN[v] = [...new Set([...(SYN[v] || []), k])]; } }
const expand = (tokens) => { const out = new Set(tokens); tokens.forEach((t) => (SYN[t] || SYN[t + 's'] || []).forEach((s) => out.add(stem(s)))); return out; };

/** Privacy guard: things Rumi must never persist, even if asked in passing. */
export function sensitiveReason(text) {
  const s = String(text ?? '');
  if (/\b(password|passcode|passwd|pin code|\bpin\b|otp|cvv|cvc|secret key|api[_ -]?key|private key|seed phrase|recovery phrase|ssn|social security|aadhaar|aadhar|pan card|bank account|account number)\b/i.test(s)) return 'credentials or identity numbers';
  if (/\b(?:\d[ -]?){13,19}\b/.test(s)) return 'a card-like number';
  if (/\b(?:sk|pk|ghp|xox[bp]|AKIA)[-_A-Za-z0-9]{16,}/.test(s)) return 'an access token';
  return null;
}

const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const trimTail = (s) => String(s).replace(/[\s.!?,;]+$/g, '').replace(/\s+/g, ' ').trim();

/** Pull declarative personal facts out of a user message. Pure, deterministic. */
export function extractFacts(text) {
  const raw = String(text ?? '').trim();
  const out = [];
  const push = (f) => out.push({ confidence: 0.8, importance: 0.5, ...f });
  let m;
  if ((m = /\b(?:my name is|call me|i am called|people call me)\s+([a-z][a-z'\-]{1,20}(?:\s[a-z][a-z'\-]{1,20})?)\b/i.exec(raw)) && !/^(?:not|so|very|going|a|an|the)\b/i.test(m[1])) {
    const name = m[1].split(' ').map(cap).join(' ');
    push({ kind: 'fact', key: 'name', value: name, text: `Your name is ${name}`, importance: 0.95 });
  }
  if ((m = /\bi am (\d{1,2}) years? old\b|\bmy age is (\d{1,2})\b/i.exec(raw))) push({ kind: 'fact', key: 'age', value: m[1] || m[2], text: `You are ${m[1] || m[2]} years old`, importance: 0.5 });
  if ((m = /\bmy birthday is (?:on )?(.+?)(?:[.!?]|$)/i.exec(raw))) push({ kind: 'event', key: 'birthday', value: trimTail(m[1]), text: `Your birthday is ${trimTail(m[1])}`, importance: 0.75 });
  if ((m = /\bi (?:live|stay|reside) in ([a-z][a-z .'\-]{1,40}?)(?:[.!?,]|$| and | but )/i.exec(raw)) || (m = /\bi am from ([a-z][a-z .'\-]{1,40}?)(?:[.!?,]|$| and | but )/i.exec(raw))) push({ kind: 'fact', key: 'city', value: trimTail(m[1]).split(' ').map(cap).join(' '), text: `You live in ${trimTail(m[1]).split(' ').map(cap).join(' ')}`, importance: 0.6 });
  if ((m = /\bi (?:study|am studying|go to|attend) (?:at|in) ([a-z][a-z .'\-&]{2,50}?)(?:[.!?,]|$| and | but )/i.exec(raw))) push({ kind: 'fact', key: 'school', value: trimTail(m[1]), text: `You study at ${trimTail(m[1])}`, importance: 0.65 });
  if ((m = /\bmy (exam|test|finals?|boards?|midterms?|interview)s?(?: is| are| will be)? (?:on |in |from |starts? )?(.+?)(?:[.!?]|$)/i.exec(raw)) || (m = /\bi have (?:an? )?(exam|test|interview|presentation|deadline)(?: is)?(?: on| in| for)? (.+?)(?:[.!?]|$)/i.exec(raw))) {
    push({ kind: 'event', key: 'exam', value: trimTail(`${m[1]} ${m[2]}`), text: `Your ${m[1].toLowerCase()} is ${/^(on|in|from)\b/i.test(m[2]) ? '' : 'on '}${trimTail(m[2])}`, importance: 0.85 });
  }
  if ((m = /\bi am (?:studying|preparing for|learning)\s+(.+?)(?:[.!?]|$)/i.exec(raw))) push({ kind: 'goal', key: 'course', value: trimTail(m[1]), text: `You are studying ${trimTail(m[1])}`, importance: 0.75 });
  if ((m = /\bi (?:work as|am working as|work at|work in)\s+(.+?)(?:[.!?]|$)/i.exec(raw)) || (m = /\bi am an? (student|engineer|developer|teacher|doctor|designer|nurse|lawyer|freelancer|artist|writer)\b/i.exec(raw))) push({ kind: 'fact', key: 'occupation', value: trimTail(m[1]), text: `You are ${/^(student|engineer|developer|teacher|doctor|designer|nurse|lawyer|freelancer|artist|writer)$/i.test(m[1]) ? 'a ' : 'working as '}${trimTail(m[1])}`, importance: 0.6 });
  if ((m = /\bmy (?:favou?rite|fav) ([a-z ]{2,25}?) (?:is|are) (.+?)(?:[.!?]|$)/i.exec(raw))) {
    const noun = m[1].trim().toLowerCase();
    push({ kind: 'preference', key: `favorite_${noun.replace(/\s+/g, '_')}`, value: trimTail(m[2]), text: `Your favorite ${noun} is ${trimTail(m[2])}`, importance: 0.6 });
  }
  if ((m = /\bi (like|love|enjoy|prefer|adore) (.+?)(?:[.!?,]|$| but )/i.exec(raw)) && !/^(to be|it when)/i.test(m[2])) push({ kind: 'preference', key: null, value: trimTail(m[2]), text: `You ${m[1].toLowerCase()} ${trimTail(m[2])}`, importance: 0.5, polarity: 'like' });
  if ((m = /\bi (hate|dislike|do not like|cannot stand|can't stand) (.+?)(?:[.!?,]|$| but )/i.exec(raw))) push({ kind: 'preference', key: null, value: trimTail(m[2]), text: `You ${/not like/.test(m[1]) ? 'do not like' : m[1].toLowerCase()} ${trimTail(m[2])}`, importance: 0.5, polarity: 'dislike' });
  if ((m = /\bi (wake up|get up|go to bed|go to sleep|sleep|study|work out|exercise|workout|have lunch|have dinner) (?:at|around|by) ([0-9]{1,2}(?::[0-9]{2})?\s*(?:am|pm)?)/i.exec(raw))) {
    push({ kind: 'routine', key: `routine_${m[1].toLowerCase().replace(/\s+/g, '_')}`, value: trimTail(m[2]), text: `You usually ${m[1].toLowerCase()} around ${trimTail(m[2])}`, importance: 0.7 });
  } else if ((m = /\bi (?:usually|normally|always|generally|typically|often) (.+?)(?:[.!?]|$)/i.exec(raw))) push({ kind: 'routine', key: null, value: trimTail(m[1]), text: `You usually ${trimTail(m[1])}`, importance: 0.55 });
  if ((m = /\bi want to (learn|become|get|achieve|improve|read|build|crack|pass|master|finish|start) (.+?)(?:[.!?]|$)/i.exec(raw))) push({ kind: 'goal', key: null, value: trimTail(`${m[1]} ${m[2]}`), text: `You want to ${trimTail(`${m[1]} ${m[2]}`)}`, importance: 0.65 });
  return out.filter((f) => f.value);
}

const KIND_BASE = { fact: 0.55, preference: 0.5, routine: 0.65, goal: 0.75, event: 0.7, note: 0.5, episode: 0.3 };
const HALF_LIFE_DAYS = 90;

export class MemoryStore {
  constructor({ adapter, now = () => new Date(), id = makeId }) {
    this.now = now;
    this.mem = new Collection(adapter, 'memories', { now, id });
    this.cands = new Collection(adapter, 'memory_candidates', { now, id });
    this.sums = new Collection(adapter, 'summaries', { now, id });
    this.settingsCol = new Collection(adapter, 'settings', { now, id });
  }

  // ------------------------------------------------------------- consent
  async getLearningMode() { return (await this.settingsCol.get('memory'))?.learning || 'ask'; }
  async setLearningMode(mode) {
    if (!['ask', 'auto', 'off'].includes(mode)) throw new Error('learning mode must be ask | auto | off');
    await this.settingsCol.put({ id: 'memory', learning: mode });
    return mode;
  }

  // ------------------------------------------------------------- write
  /** Store a memory. Supersedes by key, merges near-duplicates, refuses sensitive data. */
  async add(input, { explicit = false } = {}) {
    const text = trimTail(input.text || '');
    if (!text) return { ok: false, reason: 'empty' };
    const sens = sensitiveReason(`${text} ${input.value || ''}`);
    if (sens) return { ok: false, reason: 'sensitive', detail: `I won't store ${sens}.` };
    const ts = this.now().getTime();
    const kind = input.kind || 'note';
    const all = await this.mem.all();
    const key = input.key || null;
    if (key) {
      const same = all.find((m) => m.key === key);
      if (same) {
        const changed = same.value !== input.value;
        const updated = await this.mem.put({
          ...same, text, value: input.value ?? same.value, updatedAt: ts, mentions: (same.mentions || 1) + 1,
          importance: Math.min(1, Math.max(same.importance, input.importance ?? 0) + 0.02),
          previous: changed ? [{ value: same.value, text: same.text, at: same.updatedAt }, ...(same.previous || [])].slice(0, 5) : same.previous
        });
        return { ok: true, status: changed ? 'updated' : 'unchanged', memory: updated, previous: changed ? same : null };
      }
    }
    const toks = new Set(tokenize(text));
    const dup = all.find((m) => jaccard(toks, new Set(tokenize(m.text))) >= 0.8);
    if (dup) {
      const merged = await this.mem.put({ ...dup, updatedAt: ts, mentions: (dup.mentions || 1) + 1, importance: Math.min(1, dup.importance + 0.05) });
      return { ok: true, status: 'merged', memory: merged };
    }
    const importance = Math.min(1, Math.max(0, (input.importance ?? KIND_BASE[kind] ?? 0.5) + (explicit ? 0.15 : 0)));
    const memory = await this.mem.put({
      id: input.id, text, kind, key, value: input.value ?? null, tags: input.tags || [], importance,
      confidence: input.confidence ?? (explicit ? 1 : 0.8), source: explicit ? 'explicit' : input.source || 'inferred',
      pinned: !!input.pinned, createdAt: ts, updatedAt: ts, lastAccessAt: null, accessCount: 0, mentions: 1
    });
    return { ok: true, status: 'created', memory };
  }

  async update(id, patch) {
    const cur = await this.mem.get(id);
    if (!cur) return { ok: false, reason: 'not_found' };
    if (patch.text && sensitiveReason(patch.text)) return { ok: false, reason: 'sensitive' };
    const next = await this.mem.put({ ...cur, ...pick(patch, ['text', 'importance', 'pinned', 'tags', 'kind', 'value']), updatedAt: this.now().getTime() });
    return { ok: true, memory: next };
  }

  async remove(id) { const cur = await this.mem.get(id); if (!cur) return { ok: false, reason: 'not_found' }; await this.mem.remove(id); return { ok: true, removed: cur }; }
  async restore(docs) { for (const d of docs) await this.mem.put(d); return { ok: true, restored: docs.length }; }
  async forgetMatching(query) {
    const hits = (await this.search(query, { limit: 10, minScore: 0.35, touch: false })).map((h) => h.memory);
    for (const h of hits) await this.mem.remove(h.id);
    return { ok: true, removed: hits };
  }
  async forgetAll() { const all = await this.mem.all(); await this.mem.clear(); await this.cands.clear(); await this.sums.clear(); return { ok: true, removed: all }; }

  // ------------------------------------------------------------- read
  list({ kind } = {}) { return this.mem.all().then((all) => all.filter((m) => !kind || m.kind === kind).sort((a, b) => b.importance - a.importance || b.updatedAt - a.updatedAt)); }
  byKey(key) { return this.mem.all().then((all) => all.find((m) => m.key === key) || null); }

  /** Ranked retrieval. score = relevance (IDF-weighted) x 0.6 + importance 0.2 + recency 0.1 + pin/use 0.1 */
  async search(query, { limit = 5, minScore = 0.2, touch = true, kinds } = {}) {
    const all = (await this.mem.all()).filter((m) => !kinds || kinds.includes(m.kind));
    const qo = [...new Set(tokenize(query))];
    if (!qo.length || !all.length) return [];
    const docs = all.map((m) => ({ m, t: new Set(tokenize(`${m.text} ${m.key || ''} ${(m.tags || []).join(' ')}`)) }));
    const df = new Map();
    docs.forEach(({ t }) => t.forEach((tok) => df.set(tok, (df.get(tok) || 0) + 1)));
    const N = docs.length;
    const nowMs = this.now().getTime();
    const scored = [];
    for (const { m, t } of docs) {
      let hit = 0, total = 0;
      // each ORIGINAL query token counts once; it matches if the memory has it or any synonym of it
      for (const tok of qo) {
        const w = Math.log(1 + N / (1 + (df.get(tok) || 0))) + 0.2;
        total += w;
        if (t.has(tok)) hit += w; else if ([...expand([tok])].some((x) => x !== tok && t.has(x))) hit += w * 0.85;
      }
      const relevance = total ? hit / total : 0;
      if (relevance <= 0) continue;
      const ageDays = Math.max(0, (nowMs - (m.updatedAt || m.createdAt)) / 86400000);
      const recency = Math.pow(0.5, ageDays / HALF_LIFE_DAYS);
      const use = Math.min(1, (m.accessCount || 0) / 10);
      const score = relevance * 0.6 + m.importance * 0.2 + recency * 0.1 + (m.pinned ? 0.07 : 0) + use * 0.03;
      if (relevance >= minScore * 0.5 && score >= minScore) scored.push({ memory: m, score, relevance });
    }
    scored.sort((a, b) => b.score - a.score);
    const top = scored.slice(0, limit);
    if (touch) for (const h of top) await this.mem.put({ ...h.memory, accessCount: (h.memory.accessCount || 0) + 1, lastAccessAt: nowMs });
    return top;
  }

  /** Deterministic answer to a personal question, straight from stored memory. */
  async answerAttribute(attribute, query = '') {
    const key = ({ name: 'name', age: 'age', birthday: 'birthday', city: 'city', school: 'school', exam: 'exam', occupation: 'occupation', course: 'course' })[attribute];
    if (key) { const m = await this.byKey(key); return { found: !!m, memories: m ? [m] : [] }; }
    if (attribute === 'favorite') {
      const noun = tokenize(query).filter((t) => t !== 'favorite');
      const all = (await this.mem.all()).filter((m) => m.key?.startsWith('favorite_'));
      const hit = all.find((m) => noun.some((n) => m.key.includes(n))) || (noun.length ? null : all[0]);
      return { found: !!hit, memories: hit ? [hit] : [], all };
    }
    if (attribute === 'likes') { const ms = (await this.list({ kind: 'preference' })).filter((m) => !m.key || m.key.startsWith('favorite_')); return { found: ms.length > 0, memories: ms.slice(0, 8) }; }
    if (attribute === 'routine') { const ms = await this.list({ kind: 'routine' }); return { found: ms.length > 0, memories: ms.slice(0, 6) }; }
    const hits = await this.search(query, { limit: 4 });
    return { found: hits.length > 0, memories: hits.map((h) => h.memory) };
  }

  // ------------------------------------------------------------- consent-gated learning
  /** Returns { action: 'stored'|'proposed'|'ignored', ... } according to the learning mode. */
  async learnFrom(text) {
    const mode = await this.getLearningMode();
    const facts = extractFacts(text).filter((f) => !sensitiveReason(f.text));
    if (!facts.length || mode === 'off') return { action: 'ignored', facts: [] };
    if (mode === 'auto') {
      const stored = [];
      for (const f of facts) { const r = await this.add(f, { explicit: false }); if (r.ok && r.status !== 'unchanged') stored.push(r.memory); }
      return { action: stored.length ? 'stored' : 'ignored', stored };
    }
    const existing = await this.mem.all();
    const known = (f) => existing.some((m) => (f.key ? m.key === f.key && m.value === f.value : m.text.toLowerCase() === f.text.toLowerCase()));
    const prior = await this.cands.all();
    const fresh = facts.filter((f) => !known(f) && !prior.some((c) => c.status === 'rejected' && c.text.toLowerCase() === f.text.toLowerCase()) && !prior.some((c) => c.status === 'pending' && c.text.toLowerCase() === f.text.toLowerCase()));
    if (!fresh.length) return { action: 'ignored', facts: [] };
    const proposals = [];
    for (const f of fresh.slice(0, 2)) proposals.push(await this.cands.put({ ...f, status: 'pending', createdAt: this.now().getTime() }));
    return { action: 'proposed', proposals };
  }
  pendingCandidates() { return this.cands.all().then((a) => a.filter((c) => c.status === 'pending')); }
  async approveCandidate(id) {
    const c = await this.cands.get(id); if (!c) return { ok: false, reason: 'not_found' };
    const r = await this.add(c, { explicit: true }); await this.cands.remove(id); return r;
  }
  async rejectCandidate(id) { const c = await this.cands.get(id); if (!c) return { ok: false }; await this.cands.put({ ...c, status: 'rejected' }); return { ok: true }; }

  // ------------------------------------------------------------- summaries
  async addSummary({ sessionId, text, topics = [], turns = 0 }) {
    if (!text) return null;
    return this.sums.put({ id: sessionId, text: trimTail(text), topics, turns, at: this.now().getTime() });
  }
  async recentSummaries(n = 3) { return (await this.sums.all()).sort((a, b) => b.at - a.at).slice(0, n); }

  // ------------------------------------------------------------- backup
  async exportAll() { return { version: 1, memories: await this.mem.all(), candidates: await this.cands.all(), summaries: await this.sums.all(), learning: await this.getLearningMode() }; }
  async importAll(data, { replace = false } = {}) {
    if (!data || data.version !== 1 || !Array.isArray(data.memories)) return { ok: false, reason: 'invalid_payload' };
    if (replace) { await this.mem.clear(); await this.cands.clear(); await this.sums.clear(); }
    for (const m of data.memories) if (!sensitiveReason(m.text)) await this.mem.put(m);
    for (const c of data.candidates || []) await this.cands.put(c);
    for (const s of data.summaries || []) await this.sums.put(s);
    if (data.learning) await this.setLearningMode(data.learning);
    return { ok: true, count: data.memories.length };
  }
}

function jaccard(a, b) { if (!a.size || !b.size) return 0; let i = 0; a.forEach((x) => { if (b.has(x)) i++; }); return i / (a.size + b.size - i); }
function pick(o, keys) { const r = {}; keys.forEach((k) => { if (o[k] !== undefined) r[k] = o[k]; }); return r; }
