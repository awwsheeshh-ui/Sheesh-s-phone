/* Gemini Rumi Dedicated App Controller (#rumi2View)
 * Independent UI with 5 tabs: Chat, Memory, Life Hub, Companion, Brain & Diagnostics.
 */
(function (root) {
  'use strict';

  function createRumi2App({ doc = root.document, win = root } = {}) {
    const adapters = win.Rumi2HostAdapters.createHostAdapters({ win });
    const memory = win.Rumi2Memory.createMemoryStore({ nativeBridge: adapters.native() });
    const nlu = win.Rumi2NLU;
    const proactive = win.Rumi2Proactive.createProactiveEngine({ adapters });
    const tools = win.Rumi2Tools.createToolEngine({ adapters, memory, proactive });
    const brain = win.Rumi2Brain.createBrain({ nlu, tools, memory, adapters, proactive });

    let activeTab = 'chat';
    let mounted = false;
    let isGenerating = false;
    const chatMessages = [
      {
        role: 'assistant',
        text: 'Hi! I\'m Gemini Rumi — your independent local AI companion. Ask me to manage tasks, set real alarms, track goals/habits, save memories, or chat.',
        intent: 'greeting'
      }
    ];

    function esc(s) {
      return String(s || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    function host() {
      return doc.getElementById('rumi2View');
    }

    function renderShell() {
      const el = host();
      if (!el || mounted) return;
      mounted = true;
      el.innerHTML = `
        <header class="rumi2-header">
          <div class="rumi2-header-left">
            <button type="button" class="rumi2-back-btn" id="rumi2CloseBtn">← Home</button>
            <h2 class="rumi2-title">Gemini Rumi</h2>
          </div>
          <span class="rumi2-pill" id="rumi2ModelPill">Tier-1 Ready</span>
        </header>
        <nav class="rumi2-tabs" role="tablist" aria-label="Gemini Rumi sections">
          <button type="button" class="rumi2-tab is-active" data-rumi2-tab="chat">Chat</button>
          <button type="button" class="rumi2-tab" data-rumi2-tab="memory">Memory</button>
          <button type="button" class="rumi2-tab" data-rumi2-tab="life">Life Hub</button>
          <button type="button" class="rumi2-tab" data-rumi2-tab="companion">Companion</button>
          <button type="button" class="rumi2-tab" data-rumi2-tab="brain">Brain &amp; Diagnostics</button>
        </nav>
        <div class="rumi2-body">
          <section class="rumi2-page" id="rumi2PageChat"></section>
          <section class="rumi2-page hidden" id="rumi2PageMemory"></section>
          <section class="rumi2-page hidden" id="rumi2PageLife"></section>
          <section class="rumi2-page hidden" id="rumi2PageCompanion"></section>
          <section class="rumi2-page hidden" id="rumi2PageBrain"></section>
        </div>
      `;

      el.querySelector('#rumi2CloseBtn')?.addEventListener('click', () => {
        if (typeof win.SheeshCloseApp === 'function') win.SheeshCloseApp();
        else el.classList.add('hidden');
      });

      el.querySelectorAll('[data-rumi2-tab]').forEach(btn => {
        btn.addEventListener('click', () => switchTab(btn.dataset.rumi2Tab));
      });
    }

    function switchTab(tab) {
      activeTab = tab;
      const el = host();
      if (!el) return;
      el.querySelectorAll('[data-rumi2-tab]').forEach(b => {
        b.classList.toggle('is-active', b.dataset.rumi2Tab === tab);
      });
      const map = {
        chat: 'rumi2PageChat',
        memory: 'rumi2PageMemory',
        life: 'rumi2PageLife',
        companion: 'rumi2PageCompanion',
        brain: 'rumi2PageBrain'
      };
      Object.entries(map).forEach(([k, id]) => {
        doc.getElementById(id)?.classList.toggle('hidden', k !== tab);
      });
      renderActiveTab();
    }

    async function sendChat(text) {
      const clean = String(text || '').trim();
      if (!clean || isGenerating) return;
      chatMessages.push({ role: 'user', text: clean });
      const streamingMsg = {
        role: 'assistant',
        text: '…',
        intent: 'thinking',
        streaming: true
      };
      chatMessages.push(streamingMsg);
      isGenerating = true;
      renderChat();

      const res = await brain.processMessage(clean, {
        onStart: () => {
          streamingMsg.text = '';
          streamingMsg.intent = 'streaming';
          const node = doc.getElementById('rumi2StreamingText');
          if (node) node.textContent = '';
        },
        onToken: (_tok, fullSoFar) => {
          streamingMsg.text = fullSoFar;
          const node = doc.getElementById('rumi2StreamingText');
          if (node) {
            node.textContent = fullSoFar;
            const list = doc.getElementById('rumi2MsgList');
            if (list) list.scrollTop = list.scrollHeight;
          }
        }
      });

      isGenerating = false;
      streamingMsg.streaming = false;
      streamingMsg.text = res.reply;
      streamingMsg.intent = res.intent;
      streamingMsg.undoToken = res.undoToken || null;
      streamingMsg.confirmId = res.confirmId || null;
      streamingMsg.implicitMemoryProposal = res.implicitMemoryProposal || null;
      renderChat();
    }

    function renderChat() {
      const page = doc.getElementById('rumi2PageChat');
      if (!page) return;
      const msgsHtml = chatMessages.map((m, idx) => {
        const meta = [];
        if (m.intent && m.role === 'assistant') meta.push(`<span>${esc(m.intent)}</span>`);
        if (m.undoToken) meta.push(`<button type="button" class="rumi2-mini-btn" data-rumi2-undo="${idx}">Undo</button>`);
        if (m.confirmId) {
          meta.push(`<button type="button" class="rumi2-mini-btn" data-rumi2-confirm="${esc(m.confirmId)}">Confirm</button>`);
          meta.push(`<button type="button" class="rumi2-mini-btn" data-rumi2-cancel="${esc(m.confirmId)}">Cancel</button>`);
        }
        if (m.implicitMemoryProposal) {
          meta.push(`<button type="button" class="rumi2-mini-btn" data-rumi2-save-mem="${idx}">Save memory</button>`);
        }
        return `
          <div class="rumi2-msg ${m.role}">
            <div ${m.streaming ? 'id="rumi2StreamingText"' : ''}>${esc(m.text)}</div>
            ${meta.length ? `<div class="rumi2-msg-meta">${meta.join('')}</div>` : ''}
          </div>
        `;
      }).join('');

      page.innerHTML = `
        <div class="rumi2-chat-wrap">
          <div class="rumi2-messages" id="rumi2MsgList">${msgsHtml}</div>
          <div class="rumi2-chips">
            <button type="button" class="rumi2-chip" data-rumi2-quick="Show my tasks">Show my tasks</button>
            <button type="button" class="rumi2-chip" data-rumi2-quick="Set an alarm for 7:00 am">Set 7am alarm</button>
            <button type="button" class="rumi2-chip" data-rumi2-quick="Daily report">Daily report</button>
            <button type="button" class="rumi2-chip" data-rumi2-quick="What do you remember about me?">My memories</button>
          </div>
          <form class="rumi2-compose" id="rumi2ChatForm">
            <input type="text" class="rumi2-input" id="rumi2ChatInput" placeholder="Ask Gemini Rumi anything..." autocomplete="off">
            ${isGenerating ? '<button type="button" class="rumi2-send-btn" id="rumi2StopBtn" style="background:#dc2626">Stop</button>' : '<button type="submit" class="rumi2-send-btn">Send</button>'}
          </form>
        </div>
      `;

      const list = doc.getElementById('rumi2MsgList');
      if (list) list.scrollTop = list.scrollHeight;

      page.querySelectorAll('[data-rumi2-quick]').forEach(b => {
        b.addEventListener('click', () => sendChat(b.dataset.rumi2Quick));
      });
      page.querySelector('#rumi2StopBtn')?.addEventListener('click', () => {
        brain.cancelGeneration?.();
      });
      page.querySelector('#rumi2ChatForm')?.addEventListener('submit', e => {
        e.preventDefault();
        const inp = doc.getElementById('rumi2ChatInput');
        if (inp && inp.value.trim()) {
          const val = inp.value;
          inp.value = '';
          sendChat(val);
        }
      });
      page.querySelectorAll('[data-rumi2-undo]').forEach(b => {
        b.addEventListener('click', async () => {
          const r = await brain.undoLast();
          chatMessages.push({ role: 'assistant', text: r.reply, intent: 'undo.last' });
          renderChat();
        });
      });
      page.querySelectorAll('[data-rumi2-confirm]').forEach(b => {
        b.addEventListener('click', async () => {
          const r = await brain.confirmAction(b.dataset.rumi2Confirm);
          chatMessages.push({ role: 'assistant', text: r.reply, intent: 'confirm' });
          renderChat();
        });
      });
      page.querySelectorAll('[data-rumi2-cancel]').forEach(b => {
        b.addEventListener('click', () => {
          const r = brain.cancelAction(b.dataset.rumi2Cancel);
          chatMessages.push({ role: 'assistant', text: r.reply, intent: 'cancelled' });
          renderChat();
        });
      });
      page.querySelectorAll('[data-rumi2-save-mem]').forEach(b => {
        b.addEventListener('click', () => {
          const msg = chatMessages[Number(b.dataset.rumi2SaveMem)];
          if (msg?.implicitMemoryProposal) {
            memory.remember(msg.implicitMemoryProposal);
            msg.implicitMemoryProposal = null;
            renderChat();
          }
        });
      });
    }

    function renderMemory() {
      const page = doc.getElementById('rumi2PageMemory');
      if (!page) return;
      const settings = memory.getSettings();
      const mems = memory.list({ includePrivate: true });
      const sessions = memory.listSessions(10);

      page.innerHTML = `
        <div class="rumi2-card">
          <h3>Memory Centre (${mems.length})</h3>
          <div class="rumi2-row">
            <span>Implicit learning</span>
            <select id="rumi2ImplicitSel">
              <option value="ask" ${settings.implicitLearning === 'ask' ? 'selected' : ''}>Ask before saving</option>
              <option value="off" ${settings.implicitLearning === 'off' ? 'selected' : ''}>Off</option>
              <option value="auto" ${settings.implicitLearning === 'auto' ? 'selected' : ''}>Auto-save non-sensitive</option>
            </select>
          </div>
          <form id="rumi2AddMemForm" class="rumi2-compose">
            <input type="text" id="rumi2MemInput" class="rumi2-input" placeholder="Add a personal memory...">
            <button type="submit" class="rumi2-send-btn">Save</button>
          </form>
        </div>
        <div class="rumi2-card">
          <h3>Saved Memories</h3>
          ${mems.length ? mems.map(m => `
            <div class="rumi2-mem-item">
              <div><strong>${esc(m.content)}</strong></div>
              <div class="rumi2-msg-meta">
                <span>${esc(m.category)} · ${esc(m.privacy)} · imp ${m.importance.toFixed(2)}</span>
                <button type="button" class="rumi2-mini-btn" data-rumi2-pin="${esc(m.id)}">${m.pinned ? 'Unpin' : 'Pin'}</button>
                <button type="button" class="rumi2-mini-btn" data-rumi2-del-mem="${esc(m.id)}">Delete</button>
              </div>
            </div>
          `).join('') : '<small>No memories saved yet.</small>'}
        </div>
        <div class="rumi2-card">
          <h3>Recent Session Summaries</h3>
          ${sessions.length ? sessions.map(s => `<div class="rumi2-mem-item"><strong>${esc(s.title)}</strong><br><small>${esc(s.summary)}</small></div>`).join('') : '<small>No sessions recorded yet.</small>'}
        </div>
      `;

      page.querySelector('#rumi2ImplicitSel')?.addEventListener('change', e => {
        memory.updateSettings({ implicitLearning: e.target.value });
      });
      page.querySelector('#rumi2AddMemForm')?.addEventListener('submit', e => {
        e.preventDefault();
        const inp = doc.getElementById('rumi2MemInput');
        if (inp?.value?.trim()) {
          memory.remember({ content: inp.value.trim(), category: 'manual', importance: 0.8 });
          renderMemory();
        }
      });
      page.querySelectorAll('[data-rumi2-pin]').forEach(b => {
        b.addEventListener('click', () => {
          const item = mems.find(x => x.id === b.dataset.rumi2Pin);
          if (item) { memory.update(item.id, { pinned: !item.pinned }); renderMemory(); }
        });
      });
      page.querySelectorAll('[data-rumi2-del-mem]').forEach(b => {
        b.addEventListener('click', () => { memory.forgetById(b.dataset.rumi2DelMem); renderMemory(); });
      });
    }

    async function renderLife() {
      const page = doc.getElementById('rumi2PageLife');
      if (!page) return;
      const report = await proactive.generateDailyReport();
      const alarms = await adapters.alarms.list();
      const todos = adapters.todos.available() ? adapters.todos.list().filter(t => !t.completed) : [];
      const goals = adapters.goals.available() ? adapters.goals.list().filter(g => !g.done) : [];

      page.innerHTML = `
        <div class="rumi2-card">
          <h3>Daily Progress Report</h3>
          <pre style="white-space:pre-wrap;margin:0;font-family:inherit;font-size:13px;">${esc(report.summaryText)}</pre>
        </div>
        <div class="rumi2-card">
          <h3>Alarms &amp; Reminders (${alarms.length})</h3>
          ${alarms.length ? alarms.map(a => `
            <div class="rumi2-row">
              <span>${esc(a.label)} (${String(a.hour).padStart(2, '0')}:${String(a.minute).padStart(2, '0')})</span>
              <button type="button" class="rumi2-btn danger" data-rumi2-cancel-alarm="${esc(a.id)}">Cancel</button>
            </div>
          `).join('') : '<small>No alarms scheduled.</small>'}
        </div>
        <div class="rumi2-card">
          <h3>Open Tasks (${todos.length}) &amp; Active Goals (${goals.length})</h3>
          <small>${todos.slice(0, 5).map(t => '• ' + esc(t.title)).join('<br>') || 'No open tasks'}</small>
        </div>
      `;

      page.querySelectorAll('[data-rumi2-cancel-alarm]').forEach(b => {
        b.addEventListener('click', async () => {
          await adapters.alarms.cancel(b.dataset.rumi2CancelAlarm);
          renderLife();
        });
      });
    }

    async function renderCompanion() {
      const page = doc.getElementById('rumi2PageCompanion');
      if (!page) return;
      const bubble = await adapters.bubble.status();
      const cfg = proactive.getConfig();

      page.innerHTML = `
        <div class="rumi2-card">
          <h3>Floating Interactive Bubble</h3>
          <div class="rumi2-row">
            <span>Status: <strong>${bubble.running ? 'Active' : 'Stopped'}</strong> · Overlay: ${bubble.overlayGranted ? 'Granted' : 'Needs permission'}</span>
            <button type="button" class="rumi2-btn" id="rumi2ToggleBubble">${bubble.running ? 'Stop Bubble' : 'Start Bubble'}</button>
          </div>
          <div class="rumi2-row">
            <span>Test mood expression</span>
            <div>
              <button type="button" class="rumi2-mini-btn" data-rumi2-mood="happy">Happy</button>
              <button type="button" class="rumi2-mini-btn" data-rumi2-mood="studying">Studying</button>
              <button type="button" class="rumi2-mini-btn" data-rumi2-mood="reminding">Reminding</button>
            </div>
          </div>
        </div>
        <div class="rumi2-card">
          <h3>Proactive Nudges &amp; Quiet Hours</h3>
          <div class="rumi2-row">
            <span>Proactive accountability</span>
            <button type="button" class="rumi2-btn" id="rumi2ToggleProactive">${cfg.enabled ? 'Enabled' : 'Paused'}</button>
          </div>
          <div class="rumi2-row">
            <span>Quiet hours</span>
            <span>${esc(cfg.quietStart)} – ${esc(cfg.quietEnd)}</span>
          </div>
          <div class="rumi2-row">
            <span>Cooldown: ${cfg.cooldownMinutes} min · Daily cap: ${cfg.dailyCap}</span>
            <button type="button" class="rumi2-btn" id="rumi2EvalNudgeBtn">Check Nudge Now</button>
          </div>
          <div id="rumi2NudgePreview"></div>
        </div>
      `;

      page.querySelector('#rumi2ToggleBubble')?.addEventListener('click', async () => {
        if (bubble.running) await adapters.bubble.stop();
        else {
          if (!bubble.overlayGranted) await adapters.native()?.requestOverlayPermission?.();
          await adapters.bubble.start('idle', 'Gemini Rumi bubble is active!');
        }
        renderCompanion();
      });
      page.querySelectorAll('[data-rumi2-mood]').forEach(b => {
        b.addEventListener('click', () => adapters.bubble.update(b.dataset.rumi2Mood, `Mood: ${b.dataset.rumi2Mood}`));
      });
      page.querySelector('#rumi2ToggleProactive')?.addEventListener('click', () => {
        proactive.updateConfig({ enabled: !cfg.enabled });
        renderCompanion();
      });
      page.querySelector('#rumi2EvalNudgeBtn')?.addEventListener('click', () => {
        const res = proactive.evaluateNudge(new Date());
        const out = doc.getElementById('rumi2NudgePreview');
        if (out) out.innerHTML = `<small>${res.shouldNudge ? esc(res.nudge.message) : 'Suppressed: ' + esc(res.reason)}</small>`;
      });
    }

    async function renderBrain() {
      const page = doc.getElementById('rumi2PageBrain');
      if (!page) return;
      const n = adapters.native();
      const status = n?.getStatus ? await n.getStatus().catch(() => null) : null;
      const activity = tools.getActivityHistory();
      const pill = doc.getElementById('rumi2ModelPill');
      if (pill && status) {
        pill.textContent = status.loaded ? `${status.activeBackend} Loaded` : (status.installed ? 'Model Ready' : 'Tier-1 Active');
      }

      const profiles = status?.catalog || [
        { id: 'qwen2_5_1_5b_q8', displayName: 'Qwen 2.5 1.5B Instruct (Q8)', expectedSm7550DecodeTokPerSec: '11–16 tok/s', expectedSm7550TtftSec: '1.8–3.2 s', recommended: true },
        { id: 'gemma3_1b_q4', displayName: 'Gemma 3 1B IT (INT4)', expectedSm7550DecodeTokPerSec: '22–32 tok/s', expectedSm7550TtftSec: '1.0–2.0 s', recommended: false },
        { id: 'qwen3_0_6b', displayName: 'Qwen 3 0.6B (Ultra-Fast)', expectedSm7550DecodeTokPerSec: '28–40 tok/s', expectedSm7550TtftSec: '0.7–1.4 s', recommended: false }
      ];

      page.innerHTML = `
        <div class="rumi2-card">
          <h3>AI Model &amp; Runtime Status</h3>
          <div class="rumi2-row"><span>Runtime</span><strong>${esc(status?.runtimeLibrary || 'LiteRT-LM 0.18.0 (Web fallback in browser)')}</strong></div>
          <div class="rumi2-row"><span>Selected</span><strong>${esc(status?.selectedProfile?.displayName || 'Qwen 2.5 1.5B Instruct (Q8)')}</strong></div>
          <div class="rumi2-row"><span>Backend</span>
            <div>
              <button type="button" class="rumi2-mini-btn" id="rumi2BackendCpu">CPU (4T)</button>
              <button type="button" class="rumi2-mini-btn" id="rumi2BackendGpu">GPU (Adreno)</button>
            </div>
          </div>
          <div class="rumi2-row">
            <button type="button" class="rumi2-btn" id="rumi2DownloadBtn">${status?.installed ? 'Installed ✓' : 'Download Model'}</button>
            <button type="button" class="rumi2-btn" id="rumi2LoadBtn">${status?.loaded ? 'Unload' : 'Load Model'}</button>
            <button type="button" class="rumi2-btn" id="rumi2BenchmarkBtn">Run Benchmark</button>
          </div>
          <div id="rumi2BenchOut" style="margin-top:8px;font-size:12px;"></div>
        </div>
        <div class="rumi2-card">
          <h3>Available On-Device Profiles</h3>
          ${profiles.map(p => `
            <div class="rumi2-mem-item">
              <div class="rumi2-row">
                <strong>${esc(p.displayName)} ${p.recommended ? '★' : ''}</strong>
                <button type="button" class="rumi2-mini-btn" data-rumi2-profile="${esc(p.id)}">Select</button>
              </div>
              <small>SM7550 est: ${esc(p.expectedSm7550DecodeTokPerSec)} · TTFT ${esc(p.expectedSm7550TtftSec)}</small>
            </div>
          `).join('')}
        </div>
        <div class="rumi2-card">
          <h3>Activity &amp; Tool Audit (${activity.length})</h3>
          ${activity.length ? activity.slice(0, 12).map(a => `<div class="rumi2-mem-item"><strong>${esc(a.kind)}</strong>: ${esc(a.summary)}</div>`).join('') : '<small>No tool actions executed yet.</small>'}
        </div>
      `;

      page.querySelector('#rumi2BackendCpu')?.addEventListener('click', async () => { await n?.setBackend?.({ backend: 'cpu' }); renderBrain(); });
      page.querySelector('#rumi2BackendGpu')?.addEventListener('click', async () => { await n?.setBackend?.({ backend: 'gpu' }); renderBrain(); });
      page.querySelector('#rumi2DownloadBtn')?.addEventListener('click', async () => { await n?.startDownload?.(); renderBrain(); });
      page.querySelector('#rumi2LoadBtn')?.addEventListener('click', async () => {
        if (status?.loaded) await n?.unload?.();
        else await n?.ensureLoaded?.({ systemInstruction: 'You are Gemini Rumi.' });
        renderBrain();
      });
      page.querySelector('#rumi2BenchmarkBtn')?.addEventListener('click', async () => {
        const out = doc.getElementById('rumi2BenchOut');
        if (!n?.runBenchmark) { if (out) out.textContent = 'Benchmark requires Android device.'; return; }
        if (out) out.textContent = 'Running benchmark on device...';
        const r = await n.runBenchmark().catch(e => ({ ok: false, error: e?.message || 'failed' }));
        if (out) {
          out.textContent = r.ok
            ? `Measured (${r.coldStart ? 'cold' : 'warm'}): init ${r.initTimeMs}ms, TTFT ${r.metrics?.ttftMs}ms, decode ${(r.metrics?.decodeTokPerSec || 0).toFixed(2)} tok/s, RSS ${Math.round((r.metrics?.peakRssKb || 0)/1024)} MB`
            : `Benchmark failed: ${r.error}`;
        }
      });
      page.querySelectorAll('[data-rumi2-profile]').forEach(b => {
        b.addEventListener('click', async () => { await n?.selectProfile?.({ profileId: b.dataset.rumi2Profile }); renderBrain(); });
      });
    }

    function renderActiveTab() {
      if (activeTab === 'chat') renderChat();
      else if (activeTab === 'memory') renderMemory();
      else if (activeTab === 'life') renderLife();
      else if (activeTab === 'companion') renderCompanion();
      else if (activeTab === 'brain') renderBrain();
    }

    function open(opts = {}) {
      renderShell();
      host()?.classList.remove('hidden');
      switchTab(opts.tab || activeTab || 'chat');
    }

    return { open, switchTab, sendChat, brain, memory, tools, proactive, adapters };
  }

  const api = { createRumi2App };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Rumi2App = api;
  if (typeof window !== 'undefined' && window.document) {
    window.addEventListener('rumi2:open', () => {
      if (typeof window.ShytphoneOpenApp === 'function') window.ShytphoneOpenApp('rumi2');
    });
  }
})(typeof window !== 'undefined' ? window : globalThis);
