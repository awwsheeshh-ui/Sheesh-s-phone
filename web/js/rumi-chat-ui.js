/* Rumi chat, memory manager and nudge controls — UI + wiring.
 *
 * Uses the EXISTING companion overlay through SheeshPlatform.rumiOverlay.react(); it never creates a
 * second overlay or companion. Life data is changed only through the existing adapters.
 */
(() => {
  'use strict';
  const host = document.getElementById('rumiChatView');
  const M = window.RumiMemoryCore, I = window.RumiIntents, A = window.RumiActions, O = window.RumiOutbox, P = window.RumiPolicy, C = window.RumiChat;
  if (!host || !M || !I || !A || !O || !P || !C || window.RumiChatUI) return;

  const uid0 = Number(window.Telegram?.WebApp?.initDataUnsafe?.user?.id) || 0;
  const LS = (uid0 > 0 ? 'shytphone:user:' + uid0 + ':' : 'shytphone:guest:') + 'rumi-companion-v1:';
  const platform = () => window.SheeshPlatform, companion = () => platform()?.rumiCompanion;
  const providers = window.OrbiProviderCore?.create?.({ win: window });
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /** Native persistence when the Android plugin exists; otherwise browser storage, and we say so. */
  const persistence = {
    durability: 'browser_storage',
    async load(name) {
      const c = companion();
      if (c?.isSupported?.()) { const r = await c.load(name); if (r.ok) { persistence.durability = r.durability || 'native'; return r.value; } }
      try { return JSON.parse(localStorage.getItem(LS + name) || 'null'); } catch (_) { return null; }
    },
    async save(name, value) {
      const c = companion();
      if (c?.isSupported?.()) { const r = await c.save(name, value); if (r.ok) return; }
      try { localStorage.setItem(LS + name, JSON.stringify(value)); } catch (_) {}
    }
  };

  const memory = M.createMemoryStore({ persistence });
  const nowMs = () => Date.now();
  let policySettings = P.defaultSettings(), policyState = { lastNudgeAt: 0, sentToday: { date: '', count: 0 }, samples: [], lastExplanation: '' }, reminderCap = null;
  const savePolicy = () => { persistence.save('policy', policySettings); persistence.save('policystate', policyState); };

  const daily = () => window.RumiIntegration;
  const adapters = {
    memory,
    todos: window.ShytphoneTodos, goals: window.ShytphoneGoals, habits: window.ShytphoneHabits, journal: window.ShytphoneClaudeJournal,
    study: { start: m => daily()?.startFocus?.(m), stop: () => daily()?.stopFocus?.(), active: () => daily()?.getState?.().focus?.active || null },
    nudges: {
      pause: m => { policySettings.pausedUntil = nowMs() + m * 60000; savePolicy(); },
      resume: () => { policySettings.pausedUntil = 0; savePolicy(); },
      getPausedUntil: () => policySettings.pausedUntil, setPausedUntil: v => { policySettings.pausedUntil = v; savePolicy(); },
      explainLast: () => policyState.lastExplanation || ''
    },
    reminderCapability: async () => { try { const r = await companion()?.getReminderCapability?.(); if (r?.ok) { reminderCap = r; return r; } } catch (_) {} return null; }
  };
  // Late-bound adapters: these globals may load after this file.
  const live = () => { adapters.todos = window.ShytphoneTodos; adapters.goals = window.ShytphoneGoals; adapters.habits = window.ShytphoneHabits; adapters.journal = window.ShytphoneClaudeJournal; };
  const actions = A.createActionEngine({ adapters, persistence });
  const outbox = O.createOutbox({ persistence });
  const chat = C.createChat({ memory, actions, intents: I, ai: platform()?.rumiAi, providers, persistence, getProfile: () => window.RumiHome?.getProfile?.() || {}, onChange: () => { if (tab === 'chat') renderMessages(); } });

  try {
    window.RumiEcosystem?.register?.('original', {
      label: 'Rumi AI',
      getStatus: () => ({ ok: true, modelUsable: Boolean(health?.usable), label: health?.label || 'Checking' }),
      onMessage: async msg => ({ accepted: true, peer: 'original', note: msg?.topic ? `Rumi AI noted: ${msg.topic}` : '' })
    });
  } catch (_) {}
  let tab = 'chat', ready = null, health = null, memQuery = '';
  const ensure = () => ready || (ready = (async () => {
    live(); await memory.init(); await chat.load();
    try {
      const marker = 'sheeshphone:orbi:gemini-migration:v1';
      if (localStorage.getItem(marker) !== 'done') {
        const old = await companion()?.exportLegacyOrbiData?.();
        if (old?.ok) {
          for (const item of (Array.isArray(old.memories) ? old.memories : [])) {
            const category = ['preference', 'fact', 'goal', 'habit', 'instruction', 'other'].includes(item.category) ? item.category : 'other';
            await memory.remember(item.content, { source: 'manual', category, pinned: !!item.pinned, private: item.privacy === 'private' });
          }
          await chat.importLegacy(old.messages || []);
          localStorage.setItem(marker, 'done');
        }
      }
    } catch (_) { /* Keep app data available; retry this non-destructive import next launch. */ }
    const ps = await persistence.load('policy'); policySettings = P.cleanSettings(ps);
    const st = await persistence.load('policystate'); if (st && typeof st === 'object') policyState = { ...policyState, ...st, samples: Array.isArray(st.samples) ? st.samples.slice(-6) : [] };
    try { await chat.migrateDaily(daily()?.getState?.().messages); } catch (_) {}
    return true;
  })());

  /**
   * One permanent subscription for state events, created once per app load.
   *
   * The pill used to change only on open, on send and on a 60 s poll, so a
   * device whose engine was ready kept showing whatever the last poll had
   * seen. State events are the truth; with the bridge's unsubscribe race fixed
   * a single permanent listener is safe and cannot multiply. It only refreshes
   * health - it never executes tools or streams text, so even a stray second
   * instance could not corrupt a conversation.
   */
  /**
   * Pushes a read-only snapshot of the phone's own state to the native side so
   * the model's read-only tools can answer "what is on my plate today" without
   * the WebView being open. Nothing writable travels this way, and nothing
   * private: public memories only, capped, truncated.
   */
  async function syncContext() {
    const ai = platform()?.rumiAi;
    if (!ai?.syncContext) return;
    const snap = { v: 1, at: Date.now(), openTasks: [], habits: [], goals: [], memories: [], study: {}, policy: null };
    try { snap.openTasks = (window.ShytphoneTodos?.list?.() || []).filter(t => !t.done).slice(0, 40).map(t => ({ title: String(t.title || '').slice(0, 80), due: t.remindAt || t.due || null })); } catch (_) {}
    try {
      const H = window.ShytphoneHabits, day = H?.ymd?.();
      snap.habits = (H?.list?.() || []).slice(0, 30).map(h => ({ title: String(h.title || '').slice(0, 60), doneToday: !!H?.done?.(h.id, day), streak: H?.streak?.(h.id) || 0 }));
      snap.goals = (window.ShytphoneGoals?.list?.() || []).slice(0, 20).map(g => ({ title: String(g.title || '').slice(0, 60), done: !!g.done }));
    } catch (_) {}
    try { snap.memories = memory.list({ includePrivate: false }).slice(0, 40).map(m => ({ text: String(m.text).slice(0, 140), pinned: !!m.pinned })); } catch (_) {}
    try { const st = window.RumiIntegration?.getState?.(); snap.study = { focusActive: !!st?.focus?.active, sessionsToday: Number(st?.focus?.sessionsToday || 0), minutesToday: Number(st?.focus?.minutesToday || 0) }; } catch (_) {}
    try { snap.policy = { ...P.cleanSettings(policySettings), lastNudgeAt: policyState.lastNudgeAt, sentToday: policyState.sentToday || null }; } catch (_) {}
    try { await ai.syncContext(snap); } catch (_) {}
  }

  let healthUnsub = null;
  function subscribeHealth() {
    if (healthUnsub) return;
    const ai = platform()?.rumiAi;
    if (!ai?.on) return;
    healthUnsub = ai.on(name => {
      if (name === 'aiState' || name === 'aiInitialized' || name === 'aiClosed' || name === 'aiError' || name === 'aiVerify') {
        Promise.resolve(refreshHealth()).catch(() => {});
      }
    });
  }

  async function refreshHealth() {
    // The pill and the model-unavailable card both read this. The gate state in
    // status is in-memory, so a restart made a passed device look unverified;
    // the persisted report is what refreshes the truth.
    try {
      const ai = platform()?.rumiAi;
      let report = null;
      try {
        const r = ai?.getAcceptanceReport ? await ai.getAcceptanceReport() : null;
        report = r && r.ok !== false && r.phases ? r : null;
      } catch (_) {}
      health = C.modelHealth(await chat.status(), report);
    } catch (_) { health = C.modelHealth(null); }
    renderHead();
  }

  function render() {
    host.innerHTML = `<div class="rc-wrap"><header class="rc-head"><button type="button" class="back-btn" data-rc-back aria-label="Back">←</button><strong>Rumi</strong><button type="button" class="rc-btn" id="rcReload" title="Reload the on-device model with a clean conversation context" aria-label="Reload model">⟳</button><span class="rc-pill" id="rcPill">…</span></header>
      <nav class="rc-tabs">${['chat', 'memory', 'nudges'].map(t => `<button type="button" data-rc-tab="${t}" class="${t === tab ? 'on' : ''}">${{ chat: 'Chat', memory: 'Memory', nudges: 'Nudges' }[t]}</button>`).join('')}</nav>
      <div class="rc-body" id="rcBody"></div><div id="rcFoot"></div></div>`;
    host.querySelector('[data-rc-back]').onclick = () => window.ShytphoneOpenApp?.('rumiHome');
    // Recovery for a desynced conversation: repeated tails and empty turns are
    // KV-cache state, not a broken model, and a reload is the honest cure.
    const reload = host.querySelector('#rcReload');
    if (reload) reload.onclick = async () => {
      reload.disabled = true; reload.textContent = '…';
      try { await platform()?.rumiAi?.close?.(); await platform()?.rumiAi?.initialize?.({}); } catch (_) {}
      await refreshHealth(); renderMessages();
      reload.disabled = false; reload.textContent = '⟳';
    };
    host.querySelectorAll('[data-rc-tab]').forEach(b => b.onclick = () => { tab = b.dataset.rcTab; render(); });
    renderHead(); if (tab === 'chat') renderChat(); else if (tab === 'memory') renderMemory(); else renderNudges();
  }
  function renderHead() {
    const pill = host.querySelector('#rcPill'); if (!pill || !health) return;
    const selected = providers?.selected?.();
    if (selected && selected.provider !== 'local') {
      pill.textContent = `Cloud · ${selected.label}`; pill.className = 'rc-pill ok'; pill.title = `Responses use ${selected.model || 'the configured model'} through ${selected.label}.`; return;
    }
    pill.textContent = health.label; pill.className = 'rc-pill ' + (health.usable ? 'ok' : 'bad'); pill.title = health.detail;
  }

  // ------------------------------------------------------------------ chat
  function markdownSafe(value) {
    let s = esc(value);
    s = s.replace(/```([\w+-]*)\n([\s\S]*?)```/g, (_m, lang, code) => `<pre><code${lang ? ` data-lang="${esc(lang)}"` : ''}>${code.replace(/\n$/, '')}</code></pre>`);
    s = s.replace(/`([^`\n]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/\*([^*]+)\*/g, '<em>$1</em>');
    return s.replace(/\n/g, '<br>');
  }
  function msgHtml(m) {
    const t = m.meta?.type, pend = t === 'confirm' && actions.pendingList().some(p => p.actionId === m.meta.actionId);
    const prov = m.meta?.provided?.length ? `<small>${esc(m.meta.providedLabel)}: ${m.meta.provided.map(p => esc(p.text)).join(' · ')}</small>` : '';
    const note = t === 'model_unavailable' ? '<small>Non-AI features keep working.</small>' : m.meta?.inboxed ? `<small>${m.meta.inboxed} possible memory waiting in Memory › Review.</small>` : '';
    const tools = m.meta?.tools?.length ? `<small>🔧 asked for: ${m.meta.tools.map(esc).join(', ')}</small>` : '';
    const btns = pend ? `<div class="rc-row"><button class="rc-btn primary" data-rc-confirm="${esc(m.meta.actionId)}">Confirm</button><button class="rc-btn" data-rc-cancel="${esc(m.meta.actionId)}">Cancel</button></div>`
      : m.meta?.undoable && actions.lastUndoable()?.actionId === m.meta.actionId ? `<div class="rc-row"><button class="rc-btn" data-rc-undo="${esc(m.meta.actionId)}">Undo</button></div>`
      : m.meta?.action ? `<div class="rc-row"><button class="rc-btn" data-rc-ui="${esc(m.meta.action.id)}">${esc(m.meta.action.label)}</button></div>` : '';
    const source = m.meta?.source === 'cloud' ? `<small class="orbi-msg-source">Cloud · ${esc(providers?.PROVIDERS?.[m.meta.provider]?.label || m.meta.provider)} · ${esc(m.meta.model)}</small>` : '';
    return `<div class="rc-msg ${m.role === 'user' ? 'user' : ''}">${markdownSafe(m.text)}${source}${tools}${prov}${note}${btns}</div>`;
  }
  function renderMessages() {
    const el = host.querySelector('#rcMsgs'); if (!el) return;
    const stop = host.querySelector('#orbiStop'); if (stop) stop.hidden = !chat.isBusy();
    const hist = chat.history().slice(-60);
    el.innerHTML = hist.length ? hist.map(msgHtml).join('') : '<div class="rc-hint">Say “remember that …”, “add task …”, “remind me to … at 6 pm”, or just talk. Risky changes ask first and can be undone.</div>';
    el.querySelectorAll('[data-rc-confirm]').forEach(b => b.onclick = async () => { await chat.confirm(b.dataset.rcConfirm); renderMessages(); });
    el.querySelectorAll('[data-rc-cancel]').forEach(b => b.onclick = async () => { await chat.cancel(b.dataset.rcCancel); renderMessages(); });
    el.querySelectorAll('[data-rc-undo]').forEach(b => b.onclick = async () => { await chat.undo(b.dataset.rcUndo); renderMessages(); });
    el.querySelectorAll('[data-rc-ui]').forEach(b => b.onclick = () => uiAction(b.dataset.rcUi));
    const body = host.querySelector('#rcBody'); if (body) body.scrollTop = body.scrollHeight;
  }
  function uiAction(id) { if (id === 'open_tasks') window.ShytphoneTodos?.open?.(); else if (id === 'open_memory') { tab = 'memory'; render(); } else if (id === 'open_chat') { tab = 'chat'; render(); } }
  function renderChat() {
    host.querySelector('#rcBody').innerHTML = '<div class="rc-app-strip" aria-label="Original Sheesh\'s Phone apps"><button type="button" class="rc-app-pill" data-rc-app="todo">✓ To-do</button><button type="button" class="rc-app-pill" data-rc-app="goals">◎ Goals</button><button type="button" class="rc-app-pill" data-rc-app="claudeJournal">📔 Journal</button><button type="button" class="rc-app-pill" data-rc-app="sheeshLyfPro">🌱 Habits</button></div><div class="rc-msgs" id="rcMsgs"></div>';
    host.querySelectorAll('[data-rc-app]').forEach(b => b.onclick = () => { window.RumiEcosystem?.apps?.open?.(b.dataset.rcApp) || window.ShytphoneOpenApp?.(b.dataset.rcApp); });
    const config = providers?.configurations?.() || {}, current = providers?.selected?.() || { provider: 'local' };
    host.querySelector('#rcFoot').innerHTML = `<div class="orbi-model-row"><label for="orbiModelSelect">Model</label><select id="orbiModelSelect"><option value="local" ${current.provider === 'local' ? 'selected' : ''}>On-device · LiteRT-LM</option>${Object.entries(providers?.PROVIDERS || {}).map(([id, p]) => `<option value="${id}" ${current.provider === id ? 'selected' : ''} ${config[id]?.model ? '' : 'disabled'}>${esc(p.label)} · ${esc(config[id]?.model || 'configure in AI Settings')}</option>`).join('')}</select><button type="button" class="rc-btn" id="orbiSettingsBtn">Settings</button></div><small class="orbi-source">${current.provider === 'local' ? 'Runs on this device' : `Cloud provider · ${esc(current.model || 'model not set')}`}</small><div class="rc-compose"><textarea id="rcInput" rows="2" maxlength="1000" placeholder="Message an Orbie…"></textarea><button type="button" class="rc-btn primary" id="rcSend">Send</button><button type="button" class="rc-btn" id="orbiStop" hidden>Stop</button></div>`;
    host.querySelector('#orbiModelSelect').onchange = e => {
      try { const id = e.target.value, cfg = config[id] || {}; providers?.choose(id, cfg.model, cfg.baseUrl); renderChat(); renderHead(); }
      catch (err) { window.alert?.(err.message || 'Could not switch models.'); }
    };
    host.querySelector('#orbiSettingsBtn').onclick = () => window.RumiAiHub?.show?.('providers');
    const input = host.querySelector('#rcInput'), send = async () => { const v = input.value.trim(); if (!v) return; input.value = ''; const p = chat.send(v); renderMessages(); await p; renderMessages(); refreshHealth(); syncContext(); };
    host.querySelector('#rcSend').onclick = send; input.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } };
    host.querySelector('#orbiStop').onclick = () => { chat.cancelGeneration(); };
    renderMessages();
  }

  // ------------------------------------------------------------------ memory
  function renderMemory() {
    const s = memory.getSettings(), items = memory.list({ query: memQuery || undefined }), inbox = memory.listInbox(), c = memory.count();
    host.querySelector('#rcFoot').innerHTML = '';
    host.querySelector('#rcBody').innerHTML = `
      <div class="rc-card"><h4>Add a memory</h4><div class="rc-row"><input id="rcMemNew" maxlength="500" placeholder="e.g. I study best at night" style="flex:1"><button class="rc-btn primary" id="rcMemAdd">Save</button></div><div class="rc-hint" id="rcMemMsg">Saved immediately. Passwords and codes are refused; sensitive notes stay on this device only.</div></div>
      <div class="rc-card"><h4>Memories (${c.normal + c.private})</h4><input id="rcMemSearch" placeholder="Search memories" value="${esc(memQuery)}" style="width:100%">
        ${items.map(m => `<div class="rc-item" data-id="${esc(m.id)}"><span>${m.pinned ? '📌 ' : ''}${esc(m.text)}<small>${esc(m.category)} · ${m.private ? '🔒 device only (not backed up)' : 'included in backups'} · ${m.source}${m.providedCount ? ' · provided to Rumi ' + m.providedCount + '×' : ''}</small></span>
          <button class="rc-btn" data-act="pin">${m.pinned ? 'Unpin' : 'Pin'}</button><button class="rc-btn" data-act="edit">Edit</button><button class="rc-btn danger" data-act="del">Delete</button></div>`).join('') || '<div class="rc-hint">Nothing saved yet.</div>'}</div>
      <div class="rc-card"><h4>Learning from conversation</h4><label><input type="checkbox" id="rcImplicit" ${s.implicitLearning ? 'checked' : ''}> Let Rumi suggest memories from what I say (OFF by default)</label>
        <div class="rc-hint">When on, suggestions go to a review inbox unless you set a category to Auto. Sensitive topics are never suggested.</div>
        ${M.CATEGORIES.map(k => `<label>${k}<select data-cat="${k}" ${s.implicitLearning ? '' : 'disabled'}>${M.MODES.map(m => `<option value="${m}" ${s.categories[k] === m ? 'selected' : ''}>${m === 'ask' ? 'Ask me' : m === 'auto' ? 'Auto-save' : 'Off'}</option>`).join('')}</select></label>`).join('')}
        <label><input type="checkbox" id="rcSensPrompt" ${s.allowSensitiveInPrompt ? 'checked' : ''}> Allow sensitive memories to be provided to Rumi in replies</label>
        <div class="rc-hint">Notes you saved as 🔒 private are never provided to the model, whatever this switch says. Auto-detected sensitive notes live in the same device-only partition but follow this switch, because that is what it consents to.</div></div>
      <div class="rc-card"><h4>Review inbox (${inbox.length})</h4>${inbox.map(m => `<div class="rc-item" data-inbox="${esc(m.id)}"><span>${esc(m.text)}<small>${esc(m.category)}</small></span><button class="rc-btn primary" data-ia="ok">Save</button><button class="rc-btn" data-ia="no">Reject</button><button class="rc-btn" data-ia="never">Never suggest</button></div>`).join('') || '<div class="rc-hint">No suggestions waiting.</div>'}</div>
      <div class="rc-card"><h4>“Don’t suggest again” rules (${s.suppressed.length})</h4>${s.suppressed.map(x => `<div class="rc-item"><span>${esc(x.text)}</span><button class="rc-btn" data-sup="${esc(x.id)}">Remove</button></div>`).join('') || '<div class="rc-hint">None. Deleting a memory deletes its text; this list only exists if you ask Rumi not to suggest something again, and its text is shown here.</div>'}</div>
      <div class="rc-card"><h4>Privacy & backup</h4><div class="rc-hint" id="rcBoundary">Loading…</div><div class="rc-row"><button class="rc-btn danger" id="rcWipe">Delete all Rumi data</button></div><div class="rc-hint">Storage: ${esc(persistence.durability)}</div></div>`;
    const $ = sel => host.querySelector(sel), again = () => { renderMemory(); Promise.resolve(syncContext()).catch(() => {}); };
    $('#rcMemAdd').onclick = async () => { const r = await memory.remember($('#rcMemNew').value, { source: 'manual' }); $('#rcMemMsg').textContent = r.ok ? (r.duplicate ? 'Already saved.' : r.sensitive?.length ? 'Saved privately on this device (sensitive).' : 'Saved.') : r.error === 'credential_refused' ? 'Passwords, PINs and codes are not stored. Use a password manager.' : 'Could not save.'; if (r.ok) setTimeout(again, 400); };
    $('#rcMemSearch').oninput = e => { memQuery = e.target.value; clearTimeout(renderMemory.t); renderMemory.t = setTimeout(() => { again(); host.querySelector('#rcMemSearch')?.focus(); }, 250); };
    host.querySelectorAll('.rc-item[data-id]').forEach(row => row.querySelectorAll('[data-act]').forEach(b => b.onclick = async () => {
      const id = row.dataset.id, m = memory.get(id);
      if (b.dataset.act === 'pin') await memory.pin(id, !m.pinned);
      else if (b.dataset.act === 'edit') { const t = window.prompt('Edit memory', m.text); if (t !== null) await memory.update(id, { text: t }); }
      else if (window.confirm('Delete this memory? Its text is removed from this device.')) {
        await memory.remove(id, { suppress: window.confirm('Also stop Rumi from suggesting this again? (Its text will be listed under “Don’t suggest again”.)') });
        // A memory that was ever handed to the model still lives in the native
        // conversation's KV cache. Deleting it from storage alone would leave it
        // in the active context, so the conversation is reset - the engine and
        // the loaded model stay, only the thread starts clean.
        if (await chat.forgetProvided(id)) {
          try { await platform()?.rumiAi?.resetConversation?.(); } catch (_) {}
          $('#rcMemMsg') && ($('#rcMemMsg').textContent = 'Deleted. The open conversation was reset so the deleted note is no longer in Rumi’s active context.');
        }
      }
      again();
    }));
    $('#rcImplicit').onchange = async e => { await memory.setImplicitLearning(e.target.checked); again(); };
    $('#rcSensPrompt').onchange = async e => { await memory.setAllowSensitiveInPrompt(e.target.checked); };
    host.querySelectorAll('[data-cat]').forEach(sel => sel.onchange = async () => { await memory.setCategoryMode(sel.dataset.cat, sel.value); });
    host.querySelectorAll('[data-inbox]').forEach(row => row.querySelectorAll('[data-ia]').forEach(b => b.onclick = async () => { const id = row.dataset.inbox; if (b.dataset.ia === 'ok') await memory.approve(id); else await memory.reject(id, { suppress: b.dataset.ia === 'never' }); again(); }));
    host.querySelectorAll('[data-sup]').forEach(b => b.onclick = async () => { await memory.removeSuppression(b.dataset.sup); again(); });
    $('#rcWipe').onclick = async () => { if (!window.confirm('Delete ALL Rumi memories, chat history, nudge settings and outbox from this device?')) return; await memory.clearAll(); await chat.clearHistory(); await outbox.clear(); policySettings = P.defaultSettings(); policyState = { lastNudgeAt: 0, sentToday: { date: '', count: 0 }, samples: [], lastExplanation: '' }; savePolicy(); try { await companion()?.wipeAll?.(); } catch (_) {} again(); };
    companion()?.getBackupBoundary?.().then(r => { const el = $('#rcBoundary'); if (!el) return; el.innerHTML = r?.ok ? `<b>Backed up:</b> ${r.backedUp.map(esc).join(' ')}<br><b>Never backed up:</b> ${r.excluded.map(esc).join(', ')}.<br>${esc(r.note)}` : 'Running outside the Android app: data stays in this browser only and is not part of Android backup.'; }).catch(() => {});
    if (!companion()?.isSupported?.()) { const el = $('#rcBoundary'); if (el) el.textContent = 'Running outside the Android app: data stays in this browser only and is not part of Android backup.'; }
  }

  // ------------------------------------------------------------------ nudges
  async function sampleUsage() {
    const r = await companion()?.getUsageSample?.(policySettings.sampleWindowMin).catch?.(() => null);
    if (!r || r.unsupported) return { available: false, reason: 'unsupported' };
    if (!r.hasAccess) return { available: false, reason: 'no_access' };
    policyState.samples = [...policyState.samples, { at: r.at || nowMs(), packages: r.packages || [] }].slice(-6);
    (r.packages || []).forEach(p => { policyState.seenApps = { ...(policyState.seenApps || {}), [p.pkg]: p.name }; });
    return { available: true };
  }
  async function tick() {
    try {
      await ensure(); const s = P.cleanSettings(policySettings); if (!s.enabled) return;
      const u = await sampleUsage(); const study = adapters.study.active();
      const d = P.evaluate({ now: new Date(), settings: s, state: policyState, samples: policyState.samples, studySession: study, usageAvailable: u.available });
      if (d.send) { const q = await outbox.enqueue({ ...d.nudge, reason: d.explanation, source: 'nudge' }); if (q.ok && !q.duplicate) { policyState.lastNudgeAt = nowMs(); const day = new Date().toISOString().slice(0, 10); policyState.sentToday = { date: day, count: (policyState.sentToday.date === day ? policyState.sentToday.count : 0) + 1 }; policyState.lastExplanation = d.explanation; } }
      savePolicy(); await pumpOutbox();
    } catch (e) { try { console.warn('[rumi] nudge tick failed', e); } catch (_) {} }
  }
  /** Delivery uses the one existing overlay. "delivered" = overlay accepted it, nothing more. */
  async function pumpOutbox() {
    await outbox.pump(async e => { const o = platform()?.rumiOverlay; if (!o?.react) return { ok: false, error: 'overlay_unavailable' }; const labels = { open_chat: 'Chat', open_tasks: 'Tasks', open_memory: 'Memory', start_study: 'Study', snooze_reminder: 'Snooze', dismiss: 'Dismiss', pause_nudges: 'Pause' }; const r = await o.react({ mood: e.mood, message: e.text, durationMs: 8000, actions: (e.actions || []).slice(0, 3).map(id => ({ id, label: labels[id] || String(id).slice(0, 24) })) }); return { ok: !!r?.ok, error: r?.needsOverlayPermission ? 'needs_overlay_permission' : undefined }; });
  }
  function renderNudges() {
    const s = P.cleanSettings(policySettings); host.querySelector('#rcFoot').innerHTML = '';
    const seen = Object.entries(policyState.seenApps || {}), w = s.studyWindows[0] || { days: [], start: '18:00', end: '20:00' };
    host.querySelector('#rcBody').innerHTML = `
      <div class="rc-card"><h4>Study nudges</h4><label><input type="checkbox" id="pnOn" ${s.enabled ? 'checked' : ''}> Let Rumi check in when an app I labelled “distracting” stays open during study time (OFF by default)</label>
        <div class="rc-hint">Phone usage can’t show what you’re doing, so apps you don’t label are ignored, and nudges are only prompts. Evaluation runs while Sheesh’s Phone is running; Android may pause it in the background.</div>
        <div class="rc-row"><button class="rc-btn" id="pnPause">Pause 1 hour</button><button class="rc-btn" id="pnResume">Resume</button></div>
        <div class="rc-hint">${s.pausedUntil > nowMs() ? 'Paused until ' + new Date(s.pausedUntil).toLocaleTimeString() : 'Not paused'}</div></div>
      <div class="rc-card"><h4>Rules (shown exactly as applied)</h4>
        <label>Quiet hours <input type="number" id="pnQs" min="0" max="23" value="${s.quiet.start}" style="width:60px"> to <input type="number" id="pnQe" min="0" max="23" value="${s.quiet.end}" style="width:60px"></label>
        <label>Cooldown (min) <input type="number" id="pnCd" min="10" max="720" value="${s.cooldownMin}" style="width:80px"></label>
        <label>Max per day <input type="number" id="pnDl" min="0" max="12" value="${s.dailyLimit}" style="width:70px"></label>
        <label>Threshold (min in ${s.sampleWindowMin}) <input type="number" id="pnTh" min="3" max="120" value="${s.thresholdMin}" style="width:70px"></label>
        <label>Study window <input type="time" id="pnWs" value="${esc(w.start)}"> – <input type="time" id="pnWe" value="${esc(w.end)}"> <small>(every day)</small></label>
        <div class="rc-row"><button class="rc-btn primary" id="pnSave">Save rules</button></div></div>
      <div class="rc-card"><h4>App labels</h4>${seen.length ? seen.map(([pkg, name]) => `<div class="rc-item"><span>${esc(name)}<small>${esc(pkg)}</small></span><select data-lbl="${esc(pkg)}">${P.LABELS.map(l => `<option value="${l}" ${(s.labels[pkg]?.label || 'neutral') === l ? 'selected' : ''}>${l}</option>`).join('')}</select></div>`).join('') : '<div class="rc-hint">Apps appear here after Rumi has seen them in use (needs Usage Access). Unlabelled apps are neutral.</div>'}</div>
      <div class="rc-card"><h4>Why did Rumi message me?</h4><div class="rc-hint" id="pnWhy">${esc(policyState.lastExplanation || 'No nudge has been sent yet.')}</div></div>
      <div class="rc-card"><h4>Inter-Rumi Connectivity</h4><label><input type="checkbox" id="pnPeerShare" ${window.RumiEcosystem?.getSharingPolicy?.('original')?.allowPeerExchange !== false ? 'checked' : ''}> Allow controlled peer coordination</label><div class="rc-hint">Connected Rumis (${(window.RumiEcosystem?.listPeers?.() || []).length}): ${(window.RumiEcosystem?.listPeers?.() || []).map(x => esc(x.label)).join(', ') || 'Standalone'}. Private memories are never shared.</div></div>
      <div class="rc-card"><h4>Reminder reliability</h4><div class="rc-hint" id="pnCap">Checking…</div><div class="rc-row"><button class="rc-btn" id="pnExact">Exact-alarm settings</button></div></div>`;
    const $ = sel => host.querySelector(sel), num = (sel, d) => Number($(sel).value) || d;
    $('#pnOn').onchange = e => { policySettings = { ...s, enabled: e.target.checked }; savePolicy(); };
    if ($('#pnPeerShare')) $('#pnPeerShare').onchange = e => { window.RumiEcosystem?.setSharingPolicy?.('original', { allowPeerExchange: e.target.checked }); };
    $('#pnPause').onclick = () => { adapters.nudges.pause(60); renderNudges(); }; $('#pnResume').onclick = () => { adapters.nudges.resume(); renderNudges(); };
    $('#pnSave').onclick = () => { policySettings = P.cleanSettings({ ...policySettings, quiet: { enabled: true, start: num('#pnQs', 22), end: num('#pnQe', 7) }, cooldownMin: num('#pnCd', 45), dailyLimit: Number($('#pnDl').value), thresholdMin: num('#pnTh', 10), studyWindows: [{ days: [], start: $('#pnWs').value, end: $('#pnWe').value }] }); savePolicy(); renderNudges(); };
    host.querySelectorAll('[data-lbl]').forEach(sel => sel.onchange = () => { const labels = { ...policySettings.labels, [sel.dataset.lbl]: { label: sel.value, name: policyState.seenApps?.[sel.dataset.lbl] || sel.dataset.lbl } }; policySettings = P.cleanSettings({ ...policySettings, labels }); savePolicy(); });
    $('#pnExact').onclick = () => companion()?.openExactAlarmSettings?.();
    adapters.reminderCapability().then(r => { const el = $('#pnCap'); if (!el) return; el.innerHTML = r ? `${r.exactAlarms ? 'Exact alarms allowed.' : 'Exact alarms are <b>not</b> allowed: reminders may arrive late.'} Notifications ${r.notificationsAllowed ? 'allowed' : '<b>blocked</b>'}.<br>${(r.caveats || []).map(esc).join('<br>')}` : 'Reminder capability is only available in the Android app. Reminders are best-effort.'; });
  }

  let timer = null;
  async function open(opts) {
    if (opts?.tab && ['chat', 'memory', 'nudges'].includes(String(opts.tab))) tab = String(opts.tab);
    await ensure(); subscribeHealth(); render(); await refreshHealth(); syncContext(); if (!timer) timer = setInterval(tick, 60000);
  }

  /** The hub switches pages without remounting the screen. */
  function setTab(next) {
    if (!['chat', 'memory', 'nudges'].includes(String(next))) return;
    tab = String(next);
    if (ready) render();
  }
  document.addEventListener('click', e => { if (e.target.closest?.('[data-open-rumi-chat]')) { e.preventDefault(); window.ShytphoneOpenApp ? window.ShytphoneOpenApp('orbiAi') : open(); } });
  ensure().then(() => { if (!timer) timer = setInterval(tick, 60000); });
  window.RumiChatUI = { open, tick, memory, chat, outbox, actions, pumpOutbox , setTab };
})();
