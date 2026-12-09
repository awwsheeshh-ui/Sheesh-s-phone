import { readFileSync } from 'node:fs';
import vm from 'node:vm';
/** Load a browser-style Rumi module (UMD-ish IIFE) in a fresh sandbox and return its exports. */
export function loadRumi(file, extra = {}) {
  const sandbox = { window: {}, module: { exports: {} }, console, setTimeout, clearTimeout, Intl, Date, Math, JSON, Promise, ...extra };
  vm.runInNewContext(readFileSync(new URL('../web/js/' + file, import.meta.url), 'utf8'), sandbox);
  return sandbox.module.exports;
}
export const memoryPersistence = (seed = {}) => {
  const data = { ...seed }; const writes = [];
  return { data, writes, async load(n) { return data[n] === undefined ? null : JSON.parse(JSON.stringify(data[n])); }, async save(n, v) { data[n] = JSON.parse(JSON.stringify(v)); writes.push(n); } };
};
