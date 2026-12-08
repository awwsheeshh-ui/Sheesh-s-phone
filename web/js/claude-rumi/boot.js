import {
  createRumi2,
  createLocalStorageAdapter,
  InPageScheduler,
  NullRuntime,
  NativeRuntime,
  ModelRegistry,
  createHostBridge,
  createNativeCompanion,
  getRumi2Plugin,
  getRumiAiPlugin,
  createNativeScheduler
} from './core/index.js';
import { mountRumi2UI } from './core/ui.js';

let instance = null;
let ui = null;

async function getInstance() {
  if (instance) return instance;
  const adapter = createLocalStorageAdapter(window.localStorage, 'claude-rumi:doc:');
  const plugin = getRumi2Plugin(window);
  const rumiAiPlugin = getRumiAiPlugin(window);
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

  const modelRegistry = new ModelRegistry({
    storage: window.localStorage,
    rumi2Plugin: plugin,
    rumiAiPlugin
  });

  // Auto-initialize if an Anthropic API key is already saved or local model is already loaded.
  const selectedId = modelRegistry.getSelectedId();
  let runtime = new NullRuntime();
  if (selectedId?.startsWith('claude-') && modelRegistry.config?.apiKey) {
    const loadRes = await modelRegistry.load(selectedId).catch(() => null);
    if (loadRes?.ok) runtime = modelRegistry.getActiveRuntime();
  } else if (plugin || rumiAiPlugin) {
    const nativeRt = new NativeRuntime(plugin || rumiAiPlugin);
    try { await nativeRt.refresh(); } catch (_) {}
    if (nativeRt.isReady()) {
      modelRegistry.activeRuntime = nativeRt;
      runtime = nativeRt;
    }
  }

  const host = createHostBridge(window);
  const nativeCompanion = createNativeCompanion(plugin, window);
  const rumi = await createRumi2({ adapter, scheduler, runtime, host });
  await rumi.domain.rehydrateSchedule();

  // Register with shared RumiEcosystem (failure-isolated, privacy-safe)
  if (window.RumiEcosystem?.register) {
    window.RumiEcosystem.register('claude', {
      label: 'Claude Rumi',
      getStatus: () => ({
        ok: true,
        modelReady: Boolean(rumi.runtime?.isReady?.()),
        modelLabel: rumi.runtime?.info?.()?.label || 'Rules-only'
      }),
      onMessage: async (msg) => {
        if (msg?.topic) {
          return { accepted: true, peer: 'claude', note: `Claude Rumi noted: ${msg.topic}` };
        }
        return { accepted: true, peer: 'claude' };
      }
    });
  }

  instance = { rumi, scheduler, runtime, modelRegistry, nativeCompanion };
  return instance;
}

window.ClaudeRumiApp = {
  async open(root = document.getElementById('claudeRumiView')) {
    if (!root) return null;
    const { rumi, modelRegistry, nativeCompanion } = await getInstance();
    ui?.destroy?.();
    ui = mountRumi2UI(root, rumi, {
      native: nativeCompanion,
      modelRegistry,
      onChange: () => {},
      onClose: () => window.SheeshCloseApp?.()
    });
    root.classList.remove('hidden');
    return ui;
  },
  close() { ui?.destroy?.(); ui = null; },
  instance: getInstance
};
window.dispatchEvent(new Event('claude-rumi:ready'));
