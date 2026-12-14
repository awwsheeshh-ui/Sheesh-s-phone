// Claude Rumi — app UI (Chat, Memory, Companion, Model & Provider).
// Framework-free DOM so it runs in the Android WebView and in tests (JSDOM). All user text is escaped.

import { formatWhen } from './time.js';
import { MODEL_CATALOG, ANTHROPIC_MODELS } from './runtime.js';
import { DEFAULT_COMPANION_SETTINGS } from './companion.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TABS = [['chat', 'Chat'], ['memory', 'Memory'], ['companion', 'Companion'], ['model', 'Model']];
const CHIPS = ['Add a physics study task for tomorrow', 'What are my tasks?', 'Remind me to drink water in 20 minutes', 'What do you know about me?'];

export function mountRumi2UI(root, rumi, { native = null, modelRegistry = null, onChange = () => {}, onClose = null, runtimeControls = null } = {}) {
  let tab = 'chat';
  let busy = false;
  const win = root.ownerDocument?.defaultView || (typeof window !== 'undefined' ? window : null);
  const eco = () => win?.RumiEcosystem || null;
  const compInstance = () => eco()?.companion?.forRumi?.('claude') || null;
  const state = {
    messages: rumi.brain.history.slice(-30).map((m) => ({ role: m.role, text: m.text })),
    face: 'idle',
    note: '',
    modelError: ''
  };

  function getMascotSvg() {
    const svg = eco()?.companion?.getArtSvg?.() || win?.ShytCompanionArt?.svg?.() || '';
    return svg || '<span class="r2-avatar-fallback" aria-hidden="true">♡</span>';
  }

  root.classList.add('r2-root');
  root.innerHTML = `
    <header class="r2-head">
      ${onClose ? '<button type="button" class="r2-back" data-r2="close" aria-label="Back">←</button>' : ''}
      <div class="r2-face" id="r2Face" aria-hidden="true">${getMascotSvg()}</div>
      <div class="r2-title">
        <strong>Claude Rumi</strong>
        <small id="r2Status">ready · private</small>
      </div>
      <span class="r2-badge" id="r2Badge">Rules + AI</span>
    </header>
    <nav class="r2-tabs" role="tablist" aria-label="Claude Rumi sections">${TABS.map(([id, label]) => `<button type="button" role="tab" data-r2-tab="${id}" class="r2-tab">${label}</button>`).join('')}</nav>
    <main class="r2-body" id="r2Body"></main>`;

  const $ = (sel) => root.querySelector(sel);
  const body = $('#r2Body');
  const setFace = (f) => {
    state.face = f;
    const el = $('#r2Face');
    if (el) el.dataset.expression = f;
    compInstance()?.setMood?.(f, 2200)?.catch?.(() => {});
  };

  async function refreshStatus() {
    const info = rumi.runtime?.info?.() || {};
    const ready = rumi.runtime?.isReady?.();
    const statusEl = $('#r2Status');
    const badgeEl = $('#r2Badge');
    if (statusEl) {
      statusEl.textContent = ready
        ? `${info.kind === 'remote' ? 'Anthropic API' : 'On-device'} · ${info.label || info.id || 'ready'}`
        : 'Rules-only active · select a model in Model tab';
    }
    if (badgeEl) {
      badgeEl.textContent = ready ? (info.label || 'Model Ready') : 'Offline Ready';
      badgeEl.classList.toggle('is-ready', Boolean(ready));
    }
  }

  async function render() {
    root.querySelectorAll('[data-r2-tab]').forEach((b) => {
      const on = b.dataset.r2Tab === tab;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', String(on));
    });
    const map = { chat: renderChat, memory: renderMemory, companion: renderCompanion, model: renderModel };
    await (map[tab] || renderChat)();
    refreshStatus();
  }

  async function renderChat() {
    body.innerHTML = `
      <div class="r2-app-strip" aria-label="Original Sheesh's Phone apps">
        <button type="button" class="r2-app-pill" data-r2-openapp="todo">✓ To-do</button>
        <button type="button" class="r2-app-pill" data-r2-openapp="goals">◎ Goals</button>
        <button type="button" class="r2-app-pill" data-r2-openapp="claudeJournal">📔 Journal</button>
        <button type="button" class="r2-app-pill" data-r2-openapp="sheeshLyfPro">🌱 Habits</button>
      </div>
      <div class="r2-chat" id="r2Log" role="log" aria-live="polite">
        ${state.messages.length ? '' : `
          <div class="r2-empty">
            <div class="r2-empty-art">${getMascotSvg()}</div>
            <strong>Hey, I'm Claude Rumi</strong>
            <p>I connect directly to your To-do, Goals, Journal, and Reminders, and share one Rumi companion across your phone.</p>
          </div>`}
      </div>
      <div class="r2-chips" id="r2Chips">${(state.messages.length ? [] : CHIPS).map((c) => `<button type="button" class="r2-chip" data-r2-chip="${esc(c)}">${esc(c)}</button>`).join('')}</div>
      <form class="r2-compose" id="r2Form">
        <input id="r2Input" autocomplete="off" placeholder="Message Claude Rumi…" aria-label="Message Claude Rumi" />
        <button type="submit" class="r2-send" id="r2SendBtn" aria-label="Send">Send</button>
      </form>`;
    const log = $('#r2Log');
    state.messages.forEach((m) => log.append(bubble(m)));
    log.scrollTop = log.scrollHeight;
    $('#r2Form').addEventListener('submit', (e) => {
      e.preventDefault();
      const i = $('#r2Input');
      const t = i.value.trim();
      if (t) { i.value = ''; send(t); }
    });
  }

  function bubble(m) {
    const d = root.ownerDocument.createElement('div');
    d.className = `r2-msg r2-${m.role === 'user' ? 'user' : 'rumi'}${m.thinking ? ' is-thinking' : ''}`;
    d.innerHTML = `<span class="r2-text">${m.thinking ? '<span class="r2-dots"><i></i><i></i><i></i></span>' : esc(m.text).replace(/\n/g, '<br>')}</span>${m.meta ? `<small class="r2-meta">${esc(m.meta)}</small>` : ''}${m.undo ? '<button type="button" class="r2-undo" data-r2="undo">↶ Undo</button>' : ''}`;
    return d;
  }

  async function send(text) {
    if (busy) return;
    busy = true;
    const sendBtn = $('#r2SendBtn');
    if (sendBtn) sendBtn.disabled = true;
    const log = $('#r2Log');
    log?.querySelector('.r2-empty')?.remove();
    $('#r2Chips')?.replaceChildren();
    const um = { role: 'user', text };
    state.messages.push(um);
    log?.append(bubble(um));
    const live = { role: 'rumi', text: '', thinking: true };
    const liveEl = bubble(live);
    log?.append(liveEl);
    if (log) log.scrollTop = log.scrollHeight;
    setFace('thinking');

    let streamed = '';
    const r = await rumi.brain.handle(text, {
      onToken: (tok) => {
        streamed += tok;
        liveEl.classList.remove('is-thinking');
        const txt = liveEl.querySelector('.r2-text');
        if (txt) txt.textContent = streamed;
        if (log) log.scrollTop = log.scrollHeight;
      }
    });
    const msg = {
      role: 'rumi',
      text: r.text,
      undo: r.undoable,
      meta: r.source === 'llm'
        ? `${Math.round(r.timings.llmMs || 0)} ms${r.timings.tokensPerSec ? ` · ${Math.round(r.timings.tokensPerSec)} tok/s` : ''}`
        : r.timings.totalMs > 0 ? `${r.timings.totalMs} ms · ${r.source}` : ''
    };
    state.messages.push(msg);
    liveEl.replaceWith(bubble(msg));
    if (r.suggestions?.length) {
      const c = $('#r2Chips');
      if (c) c.innerHTML = r.suggestions.filter((s) => s !== 'Undo').map((s) => `<button type="button" class="r2-chip" data-r2-chip="${esc(s)}">${esc(s)}</button>`).join('');
    }
    setFace(r.expression || 'idle');
    if (log) log.scrollTop = log.scrollHeight;
    busy = false;
    if (sendBtn) sendBtn.disabled = false;
    native?.bubbleSay?.({ text: r.text.slice(0, 140), expression: r.expression }).catch?.(() => {});
    onChange();
  }

  async function renderMemory() {
    const [mems, pend, mode] = await Promise.all([rumi.memory.list(), rumi.memory.pendingCandidates(), rumi.memory.getLearningMode()]);
    body.innerHTML = `
      <section class="r2-card">
        <h3>Memory &amp; Learning</h3>
        <label class="r2-row">Learning from chats
          <select id="r2Mode"><option value="ask">Ask me first (recommended)</option><option value="auto">Remember automatically</option><option value="off">Only when I say “remember”</option></select>
        </label>
        <p class="r2-hint">Claude Rumi keeps its own separate memories on this device and never stores passwords, PINs, or API keys in memory.</p>
      </section>
      ${pend.length ? `<section class="r2-card"><h3>Suggestions awaiting approval</h3>${pend.map((c) => `<div class="r2-item"><span>${esc(c.text)}</span><span class="r2-btn-grp"><button type="button" data-r2-approve="${c.id}">Keep</button><button type="button" class="r2-btn-ghost" data-r2-reject="${c.id}">No</button></span></div>`).join('')}</section>` : ''}
      <section class="r2-card">
        <form id="r2MemAdd" class="r2-inline"><input id="r2MemText" placeholder="Tell Claude Rumi something to remember…" /><button type="submit">Add</button></form>
        <input id="r2MemSearch" class="r2-search" placeholder="Search memories…" />
      </section>
      <section class="r2-card" id="r2MemList">${memList(mems)}</section>
      <section class="r2-card r2-row">
        <button type="button" class="r2-btn-ghost" data-r2="export">Export memories</button>
        <button type="button" class="r2-danger" data-r2="wipe-memory">Erase all</button>
      </section>`;
    $('#r2Mode').value = mode;
    $('#r2Mode').onchange = async (e) => { await rumi.memory.setLearningMode(e.target.value); };
    $('#r2MemAdd').onsubmit = async (e) => {
      e.preventDefault();
      const t = $('#r2MemText').value.trim();
      if (!t) return;
      const r = await rumi.executor.run('memory.remember', { text: t });
      state.note = r.message;
      await render();
    };
    $('#r2MemSearch').oninput = async (e) => {
      const q = e.target.value.trim();
      const list = q ? (await rumi.memory.search(q, { limit: 20, minScore: 0.1, touch: false })).map((h) => h.memory) : await rumi.memory.list();
      $('#r2MemList').innerHTML = memList(list);
    };
  }
  const memList = (mems) => (mems.length
    ? mems.map((m) => `<div class="r2-item" data-mem="${m.id}"><span><b>${esc(m.text)}</b><small>${esc(m.kind)} · ${Math.round(m.importance * 100)}%${m.pinned ? ' · 📌' : ''}</small></span><span class="r2-btn-grp"><button type="button" class="r2-btn-ghost" data-r2-pin="${m.id}" aria-label="Pin">📌</button><button type="button" class="r2-btn-ghost" data-r2-editmem="${m.id}" aria-label="Edit">✎</button><button type="button" class="r2-btn-ghost" data-r2-delmem="${m.id}" aria-label="Delete">🗑</button></span></div>`).join('')
    : '<p class="r2-hint">Nothing remembered yet.</p>');

  async function renderCompanion() {
    const s = await rumi.getSettings();
    const c = { ...DEFAULT_COMPANION_SETTINGS, ...s.companion, quiet: { ...DEFAULT_COMPANION_SETTINGS.quiet, ...(s.companion?.quiet || {}) } };
    const [rem, bub, caps] = await Promise.all([
      rumi.domain.listReminders(),
      native?.bubbleState?.() ?? { supported: false },
      rumi.domain.scheduler?.capabilities?.() ?? null
    ]);
    const ci = compInstance();
    const ciState = ci?.getState?.() || { enabled: true, bubbles: true, mood: 'idle' };
    const sharing = eco()?.getSharingPolicy?.('claude') || { allowPeerExchange: true };
    const peers = eco()?.listPeers?.() || [];

    body.innerHTML = `
      <section class="r2-card">
        <div class="r2-row">
          <div class="r2-comp-hero">
            <div class="r2-comp-art">${getMascotSvg()}</div>
            <div>
              <h3>Unified Rumi Companion</h3>
              <p class="r2-hint">Claude Rumi shares Sheesh's Phone's original Rumi mascot with its own independent mood &amp; nudge state.</p>
            </div>
          </div>
        </div>
        <label class="r2-row">Use floating Rumi mascot <input type="checkbox" id="r2Bubble" ${ciState.enabled ? 'checked' : ''}/></label>
        <label class="r2-row">Show speech bubbles <input type="checkbox" id="r2CompBubbles" ${ciState.bubbles !== false ? 'checked' : ''}/></label>
        <div class="r2-btn-grp">
          <button type="button" class="r2-btn-ghost" data-r2-mood="happy">Happy</button>
          <button type="button" class="r2-btn-ghost" data-r2-mood="curious">Curious</button>
          <button type="button" class="r2-btn-ghost" data-r2-mood="celebrate">Celebrate</button>
          <button type="button" class="r2-btn-ghost" data-r2-openapp="rumiHome">Rumi's Home ↗</button>
        </div>
        ${bub.supported && !bub.permission ? '<button type="button" data-r2="overlay-perm">Grant Android overlay permission</button>' : ''}
      </section>
      <section class="r2-card">
        <h3>Proactive Nudges</h3>
        <label class="r2-row">Proactive nudges <input type="checkbox" id="r2Enabled" ${c.enabled ? 'checked' : ''}/></label>
        <label class="r2-row">Quiet hours from <input type="time" id="r2QS" value="${c.quiet.start}"/> to <input type="time" id="r2QE" value="${c.quiet.end}"/></label>
        <label class="r2-row">Study reminder at <input type="time" id="r2Study" value="${c.studyTime}"/></label>
        <label class="r2-row">Daily report at <input type="time" id="r2Report" value="${c.reportTime}"/></label>
        <label class="r2-row">Max nudges per day <input type="number" id="r2Max" min="0" max="12" value="${c.maxPerDay}"/></label>
        <label class="r2-row">Min gap (minutes) <input type="number" id="r2Gap" min="15" max="600" value="${c.minGapMinutes}"/></label>
        <div class="r2-btn-grp"><button type="button" data-r2="save-companion">Save</button><button type="button" class="r2-btn-ghost" data-r2="preview-nudge">Preview nudge</button></div>
        <p class="r2-hint" id="r2NudgeOut"></p>
      </section>
      <section class="r2-card">
        <h3>Inter-Rumi Connectivity</h3>
        <label class="r2-row">Allow controlled peer coordination <input type="checkbox" id="r2PeerShare" ${sharing.allowPeerExchange ? 'checked' : ''}/></label>
        <p class="r2-hint">Connected Rumis (${peers.length}): ${peers.length ? peers.map((p) => esc(p.label)).join(', ') : 'Standalone mode'}. Private memories are never shared.</p>
      </section>
      <section class="r2-card">
        <h3>Scheduled Reminders &amp; Alarms</h3>
        ${caps && caps.notificationsAllowed === false ? '<p class="r2-warn">Notifications are blocked — allow them in Android settings.</p>' : ''}
        ${rem.length ? rem.map((r) => `<div class="r2-item"><span>${r.kind === 'alarm' ? '⏰' : '🔔'} <b>${esc(r.title)}</b><small>${esc(formatWhen(r.at, rumi.now()))}${r.background === false ? ' · only while app open' : ''}</small></span><button type="button" class="r2-btn-ghost" data-r2-cancelrem="${r.id}">Cancel</button></div>`).join('') : '<p class="r2-hint">No upcoming reminders or alarms.</p>'}
      </section>`;

    const bb = $('#r2Bubble');
    if (bb) bb.onchange = async (e) => {
      ci?.updateSettings?.({ enabled: e.target.checked });
      await rumi.setSettings({ companion: { bubble: e.target.checked } });
      await native?.bubble?.(e.target.checked);
    };
    const cb = $('#r2CompBubbles');
    if (cb) cb.onchange = (e) => { ci?.updateSettings?.({ bubbles: e.target.checked }); };
    const ps = $('#r2PeerShare');
    if (ps) ps.onchange = (e) => { eco()?.setSharingPolicy?.('claude', { allowPeerExchange: e.target.checked }); };
  }

  async function renderModel() {
    const info = rumi.runtime?.info?.() || {};
    const ready = Boolean(rumi.runtime?.isReady?.());
    const catalog = modelRegistry
      ? await modelRegistry.discover()
      : [
          ...ANTHROPIC_MODELS.map((m) => ({ ...m, status: 'needs-api-key', available: true })),
          ...MODEL_CATALOG.map((m) => ({ ...m, status: m.status || 'on-device-profile', available: false }))
        ];
    const selectedId = modelRegistry?.getSelectedId?.() || info.id || catalog[0]?.id || '';
    const hasKey = Boolean(modelRegistry?.config?.apiKey);
    const [act, diag] = [await rumi.executor.activity(20), rumi.brain.diagnostics()];
    const turns = diag.turns.filter((t) => t.intent).slice(-8).reverse();

    body.innerHTML = `
      <section class="r2-card">
        <div class="r2-row">
          <div>
            <h3>Active AI Model</h3>
            <p class="r2-hint">${ready ? `Loaded: <b>${esc(info.label || info.id)}</b>` : 'No model loaded — deterministic commands, tasks, memory &amp; alarms still work offline.'}</p>
          </div>
          <span class="r2-pill ${ready ? 'is-ok' : ''}">${ready ? 'Loaded' : 'Rules-only'}</span>
        </div>
        ${state.modelError || info.error ? `<p class="r2-warn">${esc(state.modelError || info.error)}</p>` : ''}
        <div class="r2-btn-grp">
          <button type="button" data-r2="load-model">Load selected</button>
          <button type="button" class="r2-btn-ghost" data-r2="unload-model">Unload</button>
          ${runtimeControls?.download ? '<button type="button" class="r2-btn-ghost" data-r2="download-model">Download local</button>' : ''}
        </div>
      </section>
      <section class="r2-card">
        <h3>Anthropic Claude API (Remote)</h3>
        <form id="r2KeyForm" class="r2-inline">
          <input type="password" id="r2ApiKey" autocomplete="off" placeholder="${hasKey ? 'API key saved (enter new key to replace)' : 'sk-ant-api03-…'}" value="" />
          <button type="submit">Save key</button>
        </form>
        <p class="r2-hint">${hasKey ? 'API key configured on this device. Select a Claude model below and tap Load selected.' : 'Enter your Anthropic API key to enable Claude Sonnet / Haiku chat.'}</p>
      </section>
      <section class="r2-card">
        <h3>Discovered Model Catalog (${catalog.length})</h3>
        <div class="r2-catalog">
          ${catalog.map((m) => `
            <div class="r2-model-row ${selectedId === m.id ? 'is-selected' : ''}">
              <div>
                <strong>${esc(m.label)}</strong>
                <small>${esc(m.provider || 'local')} · ${esc(m.role || '')}${m.sizeMB ? ` · ${m.sizeMB} MB` : ''}</small>
              </div>
              <div class="r2-btn-grp">
                <span class="r2-status-tag">${esc(String(m.status || 'available').replace(/-/g, ' '))}</span>
                <button type="button" class="r2-btn-ghost" data-r2-select-model="${esc(m.id)}">${selectedId === m.id ? 'Selected' : 'Select'}</button>
              </div>
            </div>
          `).join('')}
        </div>
      </section>
      <section class="r2-card">
        <h3>Diagnostics &amp; Self-test</h3>
        <div class="r2-btn-grp"><button type="button" class="r2-btn-ghost" data-r2="selftest">Run self-test</button></div>
        <pre id="r2SelfOut" class="r2-pre">Verifies tasks, reminders, memory, and model runtime.</pre>
      </section>
      <section class="r2-card">
        <h3>Recent Turns</h3>
        <table class="r2-table"><tr><th>Said</th><th>Intent</th><th>Source</th><th>ms</th></tr>${turns.map((t) => `<tr><td>${esc(t.text)}</td><td>${esc(t.intent)}</td><td>${esc(t.source)}</td><td>${t.ms}</td></tr>`).join('') || '<tr><td colspan="4">No turns yet.</td></tr>'}</table>
      </section>
      <section class="r2-card">
        <h3>Activity History</h3>
        ${act.length ? act.map((a) => `<div class="r2-item"><span><b>${esc(a.tool)}</b> <small>${esc(a.status)} · ${new Date(a.at).toLocaleTimeString()}${a.undone ? ' · undone' : ''}</small><br>${esc(a.summary)}</span>${a.undo && !a.undone ? `<button type="button" class="r2-btn-ghost" data-r2-undo-act="${a.id}">Undo</button>` : ''}</div>`).join('') : '<p class="r2-hint">No actions yet.</p>'}
      </section>`;

    $('#r2KeyForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const val = $('#r2ApiKey')?.value?.trim() || '';
      if (!val || !modelRegistry) return;
      modelRegistry.setApiKey(val);
      const selected = modelRegistry.getSelectedId();
      if (selected.startsWith('claude-')) {
        const res = await modelRegistry.load(selected);
        if (res.ok) rumi.setRuntime(modelRegistry.getActiveRuntime());
        state.modelError = res.ok ? '' : (res.error || res.reason || '');
      }
      await render();
    });
  }

  async function selfTest() {
    const out = [];
    const check = (name, ok, detail = '') => out.push(`${ok ? '✓' : '✗'} ${name}${detail ? ' — ' + detail : ''}`);
    const t = await rumi.executor.run('task.create', { title: '__selftest__' });
    check('create task + verify', t.status === 'ok', t.status);
    if (t.data?.task) {
      if (t.data.direct) rumi.env.host.deleteTask(t.data.task.id);
      else await rumi.domain.deleteTask(t.data.task.id);
      check('cleanup task', true);
    }
    const r = await rumi.executor.run('reminder.create', { title: '__selftest__', when: new Date(rumi.now().getTime() + 3600000).toISOString() });
    check('schedule reminder', r.status === 'ok', r.status === 'ok' ? '' : r.message);
    if (r.data?.reminder) { await rumi.domain.cancelReminder(r.data.reminder.id); }
    const m = await rumi.memory.add({ text: '__selftest__ memory', kind: 'note' });
    check('memory write', m.ok);
    check('memory search', (await rumi.memory.search('selftest memory', { touch: false })).length > 0);
    if (m.memory) await rumi.memory.remove(m.memory.id);
    check('model runtime', true, rumi.runtime?.isReady?.() ? `loaded (${rumi.runtime.info().label})` : 'not loaded (rules-only mode ready)');
    const pre = $('#r2SelfOut');
    if (pre) pre.textContent = out.join('\n');
  }

  root.addEventListener('click', async (e) => {
    const t = e.target.closest('button, input[type=checkbox]');
    if (!t) return;
    const d = t.dataset;
    if (d.r2Tab) { tab = d.r2Tab; return render(); }
    if (d.r2Chip) return send(d.r2Chip);
    if (d.r2Openapp) { eco()?.apps?.open?.(d.r2Openapp) || win?.ShytphoneOpenApp?.(d.r2Openapp); return; }
    if (d.r2Mood) { compInstance()?.react?.(d.r2Mood, `Claude Rumi feels ${d.r2Mood}!`, 2400); return; }
    if (d.r2 === 'close') return onClose?.();
    if (d.r2 === 'undo') { const r = await rumi.brain.handle('undo'); state.messages.push({ role: 'rumi', text: r.text }); onChange(); return render(); }
    if (d.r2 === 'wipe-memory') { if (win?.confirm?.('Erase everything Claude Rumi remembers about you?') !== false) { await rumi.memory.forgetAll(); onChange(); } return render(); }
    if (d.r2 === 'export') { const data = JSON.stringify(await rumi.memory.exportAll(), null, 2); try { const url = win.URL.createObjectURL(new win.Blob([data], { type: 'application/json' })); const a = root.ownerDocument.createElement('a'); a.href = url; a.download = 'claude-rumi-memory.json'; a.click(); } catch (_) {} return; }
    if (d.r2 === 'selftest') return selfTest();
    if (d.r2SelectModel) {
      if (modelRegistry) await modelRegistry.select(d.r2SelectModel);
      state.modelError = '';
      return render();
    }
    if (d.r2 === 'load-model') {
      state.modelError = '';
      if (modelRegistry) {
        const res = await modelRegistry.load();
        if (res?.ok) rumi.setRuntime(modelRegistry.getActiveRuntime());
        else state.modelError = res?.error || res?.reason || 'Could not load selected model.';
      } else {
        const r = await rumi.runtime.load?.();
        if (r && r.ok === false) state.modelError = r.error || r.reason || 'Could not load model.';
      }
      return render();
    }
    if (d.r2 === 'unload-model') {
      if (modelRegistry) { await modelRegistry.unload(); rumi.setRuntime(modelRegistry.getActiveRuntime()); }
      else await rumi.runtime.unload?.();
      state.modelError = '';
      return render();
    }
    if (d.r2 === 'download-model') { await runtimeControls?.download?.(); return render(); }
    if (d.r2 === 'overlay-perm') { await native?.requestOverlayPermission?.(); return render(); }
    if (d.r2 === 'save-companion') {
      const v = (id) => $(id).value;
      await rumi.setSettings({ companion: { enabled: $('#r2Enabled').checked, quiet: { enabled: true, start: v('#r2QS'), end: v('#r2QE') }, studyTime: v('#r2Study'), reportTime: v('#r2Report'), maxPerDay: +v('#r2Max'), minGapMinutes: +v('#r2Gap') } });
      onChange(); return render();
    }
    if (d.r2 === 'preview-nudge') { const r = await rumi.evaluateNudge(); $('#r2NudgeOut').textContent = r.nudge ? `Would say: “${r.nudge.text}”` : `Nothing to say right now (${r.suppressed}).`; return; }
    if (d.r2Approve) { await rumi.memory.approveCandidate(d.r2Approve); return render(); }
    if (d.r2Reject) { await rumi.memory.rejectCandidate(d.r2Reject); return render(); }
    if (d.r2Pin) { const m = await rumi.memory.mem.get(d.r2Pin); await rumi.memory.update(d.r2Pin, { pinned: !m.pinned }); return render(); }
    if (d.r2Delmem) { await rumi.memory.remove(d.r2Delmem); return render(); }
    if (d.r2Editmem) { const m = await rumi.memory.mem.get(d.r2Editmem); const next = win?.prompt?.('Edit memory', m.text); if (next && next.trim()) { const r = await rumi.memory.update(d.r2Editmem, { text: next.trim() }); if (!r.ok) win.alert?.('I won\'t store that (it looks sensitive).'); } return render(); }
    if (d.r2Cancelrem) { await rumi.domain.cancelReminder(d.r2Cancelrem); onChange(); return render(); }
    if (d.r2UndoAct) { const r = await rumi.executor.undo(d.r2UndoAct); state.note = r.message; onChange(); return render(); }
  });

  render();
  return {
    open(t) { tab = TABS.some(([id]) => id === t) ? t : 'chat'; return render(); },
    refresh: render,
    destroy() { root.innerHTML = ''; root.classList.remove('r2-root'); }
  };
}
