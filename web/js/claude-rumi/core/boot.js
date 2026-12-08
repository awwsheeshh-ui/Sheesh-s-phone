// Rumi 2.0 — Sheesh's Phone entry point. Loaded as <script type="module">.
// Wires the Android plugin when present, otherwise a safe browser fallback, then exposes window.Rumi2App.
// Independent of every Rumi 1.0 script: it reads none of their globals and none of their storage keys.

import { createRumi2 } from './index.js';
import { createLocalStorageAdapter, createNativeStorage } from './storage.js';
import { InPageScheduler } from './domain.js';
import { NullRuntime, NativeRuntime } from './runtime.js';
import { createHostBridge } from './host.js';
import { createNativeScheduler, createNativeCompanion, getRumi2Plugin } from './native.js';
import { mountRumi2UI } from './ui.js';

let instance = null;
let ui = null;

async function getInstance() {
  if (instance) return instance;
  const plugin = getRumi2Plugin(window);
  const adapter = plugin ? createNativeStorage(plugin) : createLocalStorageAdapter(window.localStorage);
  const scheduler = plugin ? createNativeScheduler(plugin) : new InPageScheduler({ notify: (s) => { try { if (window.Notification?.permission === 'granted') new window.Notification(s.title || 'Rumi'); else alert(`${s.kind === 'alarm' ? '⏰' : '🔔'} ${s.title}`); } catch (_) { /* page may be hidden */ } } });
  const runtime = plugin ? new NativeRuntime(plugin) : new NullRuntime();
  const rumi = await createRumi2({ adapter, scheduler, runtime, host: createHostBridge(window) });
  const native = plugin ? createNativeCompanion(plugin) : null;
  if (runtime.refresh) await runtime.refresh();
  await rumi.domain.rehydrateSchedule();

  let timer = null;
  const sync = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      try {
        await rumi.domain.refreshDaily();
        if (native) {
          await native.setCheckpoints(await rumi.planCheckpoints());
        }
      } catch (e) { console.warn('[rumi2] background sync failed', e); }
    }, 400);
  };

  // actions tapped on the floating bubble / notification while the app was closed
  async function drainNativeActions() {
    if (!native) return;
    for (const a of await native.pendingActions()) {
      try {
        if (a.id === 'done' && a.taskId) await rumi.executor.run('done.mark', { taskId: a.taskId });
        else if (a.id === 'habit' && a.habitId) await rumi.executor.run('done.mark', { habitId: a.habitId });
        else if (a.id === 'study') await rumi.executor.run('study.start', {});
        else if (a.id === 'snooze') await rumi.executor.run('companion.quiet', { minutes: a.minutes || 60 });
        else if (a.id === 'fired' && a.reminderId) await rumi.domain.onFired(a.reminderId);
        else if (a.id === 'open') window.ShytphoneOpenApp?.('rumi2');
        else if (a.id === 'report') { const r = await rumi.brain.handle('daily report'); ui?.setTab('chat'); void r; }
      } catch (e) { console.warn('[rumi2] pending action failed', a, e); }
    }
    sync();
  }
  window.addEventListener('focus', drainNativeActions);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) drainNativeActions(); });
  await drainNativeActions();
  instance = { rumi, native, sync, plugin };
  sync();
  return instance;
}

window.Rumi2App = {
  async open(root = document.getElementById('rumi2View'), { onClose } = {}) {
    if (!root) return null;
    const { rumi, native, sync, plugin } = await getInstance();
    if (ui) ui.destroy();
    ui = mountRumi2UI(root, rumi, { native, onChange: sync, onClose, runtimeControls: plugin ? { download: () => plugin.aiDownload() } : null });
    return ui;
  },
  close() { ui?.destroy(); ui = null; },
  instance: getInstance
};
// Cold start from a notification/bubble tap: open the app (which then drains the queued actions).
async function checkOpenRequest() {
  const plugin = getRumi2Plugin(window);
  try { if (plugin && (await plugin.hasPendingOpen()).open) window.ShytphoneOpenApp?.('rumi2'); } catch (_) { /* plugin not ready yet */ }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkOpenRequest(); });
setTimeout(checkOpenRequest, 1200);
window.dispatchEvent(new Event('rumi2:ready'));
