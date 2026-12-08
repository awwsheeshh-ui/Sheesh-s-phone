// Rumi 2.0 — composition root. One call wires storage, memory, domain, tools, brain and runtime.
//
//   const rumi = await createRumi2({ adapter, runtime, scheduler, host, now });
//   const reply = await rumi.brain.handle('remind me to drink water in 20 minutes');

import { createMemoryStorage, Collection, makeId } from './storage.js';
import { MemoryStore } from './memory.js';
import { Domain, FakeScheduler, InPageScheduler } from './domain.js';
import { ToolExecutor, ToolRegistry, buildDefaultTools } from './tools.js';
import { Brain } from './brain.js';
import { NullRuntime } from './runtime.js';
import { NullHost } from './host.js';
import { DEFAULT_COMPANION_SETTINGS, evaluateNudge, mergeSettings, planCheckpoints, recordNudge } from './companion.js';

export const DEFAULT_SETTINGS = { hostSync: false, llmParse: true, maxTokens: 120, promptBudget: 380, companion: {} };

export async function createRumi2({ adapter = createMemoryStorage(), runtime = new NullRuntime(), scheduler = null, host = NullHost, now = () => new Date(), id = makeId } = {}) {
  const settingsCol = new Collection(adapter, 'settings', { now, id });
  const getSettings = async () => { const s = (await settingsCol.get('app')) || {}; return { ...DEFAULT_SETTINGS, ...s, companion: mergeSettings(s.companion) }; };
  const setSettings = async (patch) => { const cur = (await settingsCol.get('app')) || {}; const next = { ...cur, ...patch, companion: patch.companion ? { ...(cur.companion || {}), ...patch.companion } : cur.companion }; await settingsCol.put({ ...next, id: 'app' }); return getSettings(); };

  const memory = new MemoryStore({ adapter, now, id });
  const domain = new Domain({ adapter, now, id, scheduler });
  const env = { adapter, domain, memory, host, now, getSettings, setSettings };
  const registry = new ToolRegistry(buildDefaultTools());
  const executor = new ToolExecutor({ registry, env, now, id });
  const brain = new Brain({ domain, memory, executor, runtime, now, adapter, getSettings, id, host });
  await brain.init();
  const nudgeState = new Collection(adapter, 'nudge_state', { now, id });

  return {
    brain, memory, domain, executor, registry, env, adapter, getSettings, setSettings, now,
    get runtime() { return brain.runtime; },
    setRuntime(rt) { brain.setRuntime(rt); },
    /** In-app proactive evaluation (same policy native code applies at checkpoint time). */
    async evaluateNudge() {
      const settings = await getSettings();
      const [tasks, habits, daily, st] = await Promise.all([domain.listTasks({ filter: 'open' }), domain.listHabits(), domain.refreshDaily(), nudgeState.get('state')]);
      const name = (await memory.byKey('name'))?.value || '';
      const r = evaluateNudge({ now: now(), settings: settings.companion, state: st || {}, tasks, habits, daily, studyActive: !!(await domain.activeStudy()), lastInteractionAt: brain.lastInteractionAt, name });
      return r;
    },
    async markNudgeShown(nudge) { const st = (await nudgeState.get('state')) || {}; await nudgeState.put({ ...recordNudge(st, nudge, now()), id: 'state' }); },
    async planCheckpoints() {
      const settings = await getSettings();
      const [tasks, habits] = await Promise.all([domain.listTasks({ filter: 'open' }), domain.listHabits()]);
      const name = (await memory.byKey('name'))?.value || '';
      return planCheckpoints({ now: now(), settings: settings.companion, tasks, habits, name });
    },
    async wipeEverything() { for (const c of ['memories', 'memory_candidates', 'summaries', 'tasks', 'goals', 'habits', 'journal', 'sessions', 'reminders', 'daily', 'messages', 'activity', 'nudge_state']) await new Collection(adapter, c).clear(); brain.history = []; return { ok: true }; }
  };
}

export { createMemoryStorage, FakeScheduler, InPageScheduler, NullRuntime, DEFAULT_COMPANION_SETTINGS };
export { ScriptedRuntime, NativeRuntime, AnthropicRuntime, ModelRegistry, ANTHROPIC_MODELS, MODEL_CATALOG, buildPrompt, ensureText, extractJson } from './runtime.js';
export { createLocalStorageAdapter, createNativeStorage } from './storage.js';
export { createHostBridge } from './host.js';
export { createNativeScheduler, createNativeCompanion, getRumi2Plugin, getRumiAiPlugin } from './native.js';
export { classify } from './nlu.js';
