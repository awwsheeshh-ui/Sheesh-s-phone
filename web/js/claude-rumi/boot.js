import {
  createRumi2,
  createLocalStorageAdapter,
  InPageScheduler,
  NullRuntime,
  NativeRuntime,
  getRumi2Plugin,
  createNativeScheduler
} from './core/index.js';
import { mountRumi2UI } from './core/ui.js';

let instance = null;
let ui = null;

async function getInstance() {
  if (instance) return instance;
  const adapter = createLocalStorageAdapter(window.localStorage, 'claude-rumi:doc:');
  const plugin = getRumi2Plugin(window);
  const scheduler = plugin
    ? createNativeScheduler(plugin)
    : new InPageScheduler({
        notify: (item) => {
          try {
            const text = `${item.kind === 'alarm' ? '⏰' : '🔔'} ${item.title || 'Claude Rumi reminder'}`;
            if (window.Notification?.permission === 'granted') new window.Notification(item.title || 'Claude Rumi');
            else window.alert(text);
          } catch (_) {}
        }
      });
  const runtime = plugin ? new NativeRuntime(plugin) : new NullRuntime();
  if (plugin) {
    try { await runtime.refresh(); } catch (_) {}
  }
  const rumi = await createRumi2({ adapter, scheduler, runtime });
  await rumi.domain.rehydrateSchedule();
  instance = { rumi, scheduler, runtime };
  return instance;
}

window.ClaudeRumiApp = {
  async open(root = document.getElementById('claudeRumiView')) {
    if (!root) return null;
    const { rumi } = await getInstance();
    ui?.destroy?.();
    ui = mountRumi2UI(root, rumi, { onChange: () => {}, onClose: () => window.SheeshCloseApp?.() });
    root.classList.remove('hidden');
    return ui;
  },
  close() { ui?.destroy?.(); ui = null; },
  instance: getInstance
};
window.dispatchEvent(new Event('claude-rumi:ready'));
