// Loads the browser-style UMD modules of the Autonomous Journal into a clean vm context.
import fs from 'node:fs';
import vm from 'node:vm';

export class MemoryStorage {
  constructor() { this.m = new Map(); }
  get length() { return this.m.size; }
  key(i) { return [...this.m.keys()][i] ?? null; }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
  clear() { this.m.clear(); }
}

export function loadAutoJournal(files = ['autojournal-core.js', 'autojournal-pages.js'], extra = {}) {
  const ctx = vm.createContext({ console, Intl, Date, Math, JSON, ...extra });
  ctx.globalThis = ctx;
  for (const f of files) vm.runInContext(fs.readFileSync('web/js/' + f, 'utf8'), ctx, { filename: f });
  return ctx;
}
