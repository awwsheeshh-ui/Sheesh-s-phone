// Boots the Autonomous Journal scripts in a jsdom window with spy implementations of the source apps.
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

const FILES = ['autojournal-core.js', 'autojournal-pages.js', 'autojournal-art.js', 'autojournal-engine.js', 'autojournal.js'];

export function makeApp({ userId = 1, serverless = null, sources = {}, seed = {}, url = 'https://app.test/', goalWhenReady = null } = {}) {
  const dom = new JSDOM('<!doctype html><body></body>', { url, runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window, writes = [];
  w.Telegram = { WebApp: { initDataUnsafe: { user: { id: userId } }, ...(serverless ? { Serverless: serverless } : {}) } };
  const spyWrites = (name, api, methods) => { for (const m of methods) api[m] = (...a) => { writes.push(name + '.' + m); return null; }; return api; };
  if (sources.habits) w.ShytphoneHabits = spyWrites('habits', { list: () => JSON.parse(JSON.stringify(sources.habits())) }, ['upsert', 'remove', 'setEntry', 'setGoal']);
  if (sources.goals) {
    const api = spyWrites('goals', { all: () => JSON.parse(JSON.stringify(sources.goals())) }, ['createFromRumi', 'removeFromRumi', 'setProgressFromRumi', 'linkHabit']);
    if (goalWhenReady) api.whenReady = goalWhenReady;
    w.ShytphoneGoals = api;
  }
  if (sources.todos) w.ShytphoneTodos = spyWrites('todos', { list: () => JSON.parse(JSON.stringify(sources.todos())) }, ['create', 'update', 'remove']);
  if (sources.refocus) w.ShytphoneRefocus = spyWrites('refocus', { snapshot: () => JSON.parse(JSON.stringify(sources.refocus())) }, ['open', 'close']);
  const scope = 'shytphone:user:' + userId + ':';
  for (const [k, v] of Object.entries(seed)) w.localStorage.setItem(scope + k, typeof v === 'string' ? v : JSON.stringify(v));
  for (const f of FILES) w.eval(fs.readFileSync('web/js/' + f, 'utf8') + '\n//# sourceURL=' + f);
  const nonJournalKeys = () => { const o = {}; for (let i = 0; i < w.localStorage.length; i++) { const k = w.localStorage.key(i); if (!/shytphone-autoj(ournal|demo)-v1:/.test(k)) o[k] = w.localStorage.getItem(k); } return o; };
  return { dom, w, E: w.ShytphoneAutoJournalEngine, UI: w.ShytphoneAutoJournal, C: w.AutoJournalCore, writes, nonJournalKeys, scope, close: () => dom.window.close() };
}
