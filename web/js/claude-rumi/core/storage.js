// Rumi 2.0 — storage abstraction.
//
// Rumi 2.0 owns its own document store; it NEVER reads or writes Rumi 1.0 keys.
// An adapter is a tiny async interface so the same engine runs on:
//   * the native `rumi2.db` SQLite file on Android (createNativeStorage)
//   * localStorage under the `rumi2:` prefix in a plain browser (createLocalStorageAdapter)
//   * an in-memory map in tests (createMemoryStorage)
// Adapter contract: list(col) -> doc[] · get(col,id) -> doc|null · put(col,id,doc) · delete(col,id) · clear(col)

let counter = 0;
export function makeId(prefix = 'r2') {
  counter = (counter + 1) % 1679616;
  const rand = Math.floor(Math.random() * 1679616).toString(36).padStart(4, '0');
  return `${prefix}_${Date.now().toString(36)}${counter.toString(36).padStart(2, '0')}${rand}`;
}

export function createMemoryStorage(seed = {}) {
  const cols = new Map(Object.entries(seed).map(([c, docs]) => [c, new Map(docs.map((d) => [d.id, structuredCloneSafe(d)]))]));
  const col = (c) => { if (!cols.has(c)) cols.set(c, new Map()); return cols.get(c); };
  return {
    kind: 'memory',
    async list(c) { return [...col(c).values()].map(structuredCloneSafe); },
    async get(c, id) { const d = col(c).get(id); return d ? structuredCloneSafe(d) : null; },
    async put(c, id, doc) { col(c).set(id, structuredCloneSafe({ ...doc, id })); },
    async delete(c, id) { col(c).delete(id); },
    async clear(c) { col(c).clear(); }
  };
}

function structuredCloneSafe(v) { return JSON.parse(JSON.stringify(v)); }

export function createLocalStorageAdapter(ls, prefix = 'rumi2:doc:') {
  const keyOf = (c, id) => `${prefix}${c}:${id}`;
  const keysOf = (c) => { const out = []; for (let i = 0; i < ls.length; i++) { const k = ls.key(i); if (k && k.startsWith(`${prefix}${c}:`)) out.push(k); } return out; };
  return {
    kind: 'localStorage',
    async list(c) { return keysOf(c).map((k) => { try { return JSON.parse(ls.getItem(k)); } catch (_) { return null; } }).filter(Boolean); },
    async get(c, id) { try { return JSON.parse(ls.getItem(keyOf(c, id))); } catch (_) { return null; } },
    async put(c, id, doc) { ls.setItem(keyOf(c, id), JSON.stringify({ ...doc, id })); },
    async delete(c, id) { ls.removeItem(keyOf(c, id)); },
    async clear(c) { keysOf(c).forEach((k) => ls.removeItem(k)); }
  };
}

/** Android: documents live in rumi2.db (own SQLite file) behind the Rumi2Native Capacitor plugin. */
export function createNativeStorage(plugin) {
  return {
    kind: 'native-sqlite',
    async list(c) { const r = await plugin.docList({ collection: c }); return (r.docs || []).map((j) => (typeof j === 'string' ? JSON.parse(j) : j)); },
    async get(c, id) { const r = await plugin.docGet({ collection: c, id }); return r.doc ? (typeof r.doc === 'string' ? JSON.parse(r.doc) : r.doc) : null; },
    async put(c, id, doc) { await plugin.docPut({ collection: c, id, json: JSON.stringify({ ...doc, id }) }); },
    async delete(c, id) { await plugin.docDelete({ collection: c, id }); },
    async clear(c) { await plugin.docClear({ collection: c }); }
  };
}

/** Thin typed wrapper over one collection. */
export class Collection {
  constructor(adapter, name, { now = () => new Date(), id = makeId } = {}) {
    this.adapter = adapter; this.name = name; this.now = now; this.newId = id;
  }
  all() { return this.adapter.list(this.name); }
  get(id) { return id ? this.adapter.get(this.name, id) : Promise.resolve(null); }
  async put(doc) {
    const id = doc.id || this.newId(this.name.slice(0, 3));
    const full = { ...doc, id };
    await this.adapter.put(this.name, id, full);
    return full;
  }
  remove(id) { return this.adapter.delete(this.name, id); }
  clear() { return this.adapter.clear(this.name); }
  async find(fn) { return (await this.all()).filter(fn); }
}
