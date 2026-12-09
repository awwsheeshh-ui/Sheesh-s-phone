// Claude Rumi — app UI (chat, memory centre, plan, companion settings, model & activity).
// Framework-free DOM so it runs in the Android WebView and in tests (JSDOM). All user text is escaped.

import { formatWhen, formatDuration } from './time.js';
import { MODEL_CATALOG } from './runtime.js';
import { DEFAULT_COMPANION_SETTINGS } from './companion.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const FACES = { idle: '😊', happy: '😄', thinking: '🤔', speaking: '💬', sleepy: '😴', concerned: '🥺', celebrate: '🥳', curious: '🧐' };
const TABS = [['chat', 'Chat'], ['memory', 'Memory'], ['plan', 'Plan'], ['companion', 'Companion'], ['model', 'Model']];
const CHIPS = ['What are my tasks?', 'Remind me to drink water in 20 minutes', 'Set an alarm for 6:30 am', 'What do you know about me?'];

export function mountRumi2UI(root, rumi, { native = null, onChange = () => {}, onClose = null, runtimeControls = null } = {}) {
  let tab = 'chat';
  let busy = false;
  const state = { messages: rumi.brain.history.slice(-30).map((m) => ({ role: m.role, text: m.text })), face: 'idle', planTab: 'tasks', note: '' };

  root.classList.add('r2-root');
  root.innerHTML = `
    <header class="r2-head">
      ${onClose ? '<button class="r2-back" data-r2="close" aria-label="Back">←</button>' : ''}
      <div class="r2-face" id="r2Face" aria-hidden="true">😊</div>
      <div class="r2-title"><strong>Claude Rumi</strong><small id="r2Status">on-device · private</small></div>
    </header>
    <nav class="r2-tabs" role="tablist">${TABS.map(([id, label]) => `<button role="tab" data-r2-tab="${id}" class="r2-tab">${label}</button>`).join('')}</nav>
    <main class="r2-body" id="r2Body"></main>`;
  const $ = (sel) => root.querySelector(sel);
  const body = $('#r2Body');
  const setFace = (f) => { state.face = f; $('#r2Face').textContent = FACES[f] || FACES.idle; $('#r2Face').dataset.expression = f; };

  async function refreshStatus() {
    const info = rumi.runtime?.info?.() || {};
    const ready = rumi.runtime?.isReady?.();
    $('#r2Status').textContent = ready ? `model ready · ${info.label || info.id || ''}`.trim() : 'rules-only (no model loaded) · private';
  }

  // --------------------------------------------------------------- views
  async function render() {
    root.querySelectorAll('[data-r2-tab]').forEach((b) => { const on = b.dataset.r2Tab === tab; b.classList.toggle('active', on); b.setAttribute('aria-selected', String(on)); });
    await ({ chat: renderChat, memory: renderMemory, plan: renderPlan, companion: renderCompanion, model: renderModel })[tab]();
    refreshStatus();
  }

  async function renderChat() {
    body.innerHTML = `
      <div class="r2-chat" id="r2Log" role="log" aria-live="polite">${state.messages.length ? '' : '<p class="r2-hint">Hi! I remember you, manage your day and set real alarms. Try one of these:</p>'}</div>
      <div class="r2-chips" id="r2Chips">${(state.messages.length ? [] : CHIPS).map((c) => `<button class="r2-chip" data-r2-chip="${esc(c)}">${esc(c)}</button>`).join('')}</div>
      <form class="r2-compose" id="r2Form"><input id="r2Input" autocomplete="off" placeholder="Message Claude Rumi…" aria-label="Message Claude Rumi" /><button type="submit" class="r2-send" aria-label="Send">➤</button></form>`;
    const log = $('#r2Log');
    state.messages.forEach((m) => log.append(bubble(m)));
    log.scrollTop = log.scrollHeight;
    $('#r2Form').addEventListener('submit', (e) => { e.preventDefault(); const i = $('#r2Input'); const t = i.value.trim(); if (t) { i.value = ''; send(t); } });
  }
  function bubble(m) {
    const d = document.createElement('div');
    d.className = `r2-msg r2-${m.role === 'user' ? 'user' : 'rumi'}`;
    d.innerHTML = `<span class="r2-text">${esc(m.text).replace(/\n/g, '<br>')}</span>${m.meta ? `<small class="r2-meta">${esc(m.meta)}</small>` : ''}${m.undo ? '<button class="r2-undo" data-r2="undo">↶ Undo</button>' : ''}`;
    return d;
  }
  async function send(text) {
    if (busy) return;
    busy = true;
    const log = $('#r2Log');
    $('#r2Chips')?.replaceChildren();
    const um = { role: 'user', text }; state.messages.push(um); log?.append(bubble(um));
    const live = { role: 'rumi', text: '…' }; const liveEl = bubble(live); log?.append(liveEl);
    setFace('thinking');
    let streamed = '';
    const r = await rumi.brain.handle(text, { onToken: (tok) => { streamed += tok; liveEl.querySelector('.r2-text').textContent = streamed; log.scrollTop = log.scrollHeight; } });
    const msg = { role: 'rumi', text: r.text, undo: r.undoable, meta: r.source === 'llm' ? `${Math.round(r.timings.llmMs || 0)} ms${r.timings.tokensPerSec ? ` · ${Math.round(r.timings.tokensPerSec)} tok/s` : ''}` : r.timings.totalMs > 0 ? `${r.timings.totalMs} ms · ${r.source}` : '' };
    state.messages.push(msg);
    liveEl.replaceWith(bubble(msg));
    if (r.suggestions?.length) { const c = $('#r2Chips'); if (c) c.innerHTML = r.suggestions.filter((s) => s !== 'Undo').map((s) => `<button class="r2-chip" data-r2-chip="${esc(s)}">${esc(s)}</button>`).join(''); }
    setFace(r.expression || 'idle');
    log.scrollTop = log.scrollHeight;
    busy = false;
    native?.bubbleSay?.({ text: r.text.slice(0, 140), expression: r.expression }).catch?.(() => {});
    onChange();
  }

  async function renderMemory() {
    const [mems, pend, mode] = await Promise.all([rumi.memory.list(), rumi.memory.pendingCandidates(), rumi.memory.getLearningMode()]);
    body.innerHTML = `
      <section class="r2-card"><label class="r2-row">Learning from our chats
        <select id="r2Mode"><option value="ask">Ask me first (recommended)</option><option value="auto">Remember automatically</option><option value="off">Only when I say “remember”</option></select></label>
        <p class="r2-hint">Rumi never stores passwords, PINs or card numbers. Everything stays on this phone.</p></section>
      ${pend.length ? `<section class="r2-card"><h3>Suggestions awaiting your OK</h3>${pend.map((c) => `<div class="r2-item"><span>${esc(c.text)}</span><span><button data-r2-approve="${c.id}">Keep</button><button data-r2-reject="${c.id}">No</button></span></div>`).join('')}</section>` : ''}
      <section class="r2-card"><form id="r2MemAdd" class="r2-inline"><input id="r2MemText" placeholder="Tell Rumi something to remember…" /><button>Add</button></form>
        <input id="r2MemSearch" class="r2-search" placeholder="Search memories…" /></section>
      <section class="r2-card" id="r2MemList">${memList(mems)}</section>
      <section class="r2-card"><button data-r2="export">Export memories</button> <button class="r2-danger" data-r2="wipe-memory">Erase all memories</button></section>`;
    $('#r2Mode').value = mode;
    $('#r2Mode').onchange = async (e) => { await rumi.memory.setLearningMode(e.target.value); };
    $('#r2MemAdd').onsubmit = async (e) => { e.preventDefault(); const t = $('#r2MemText').value.trim(); if (!t) return; const r = await rumi.executor.run('memory.remember', { text: t }); state.note = r.message; await render(); };
    $('#r2MemSearch').oninput = async (e) => { const q = e.target.value.trim(); const list = q ? (await rumi.memory.search(q, { limit: 20, minScore: 0.1, touch: false })).map((h) => h.memory) : await rumi.memory.list(); $('#r2MemList').innerHTML = memList(list); };
  }
  const memList = (mems) => (mems.length ? mems.map((m) => `<div class="r2-item" data-mem="${m.id}"><span><b>${esc(m.text)}</b><small>${esc(m.kind)} · importance ${Math.round(m.importance * 100)}%${m.pinned ? ' · 📌' : ''}</small></span><span><button data-r2-pin="${m.id}" aria-label="Pin">📌</button><button data-r2-editmem="${m.id}" aria-label="Edit">✎</button><button data-r2-delmem="${m.id}" aria-label="Delete">🗑</button></span></div>`).join('') : '<p class="r2-hint">Nothing remembered yet.</p>');

  async function renderPlan() {
    const [tasks, goals, habits, journal] = await Promise.all([rumi.domain.listTasks({ filter: 'all' }), rumi.domain.listGoals(), rumi.domain.listHabits(), rumi.domain.listJournal(8)]);
    const now = rumi.now();
    const pt = state.planTab;
    const sub = { tasks: () => `<form id="r2TaskAdd" class="r2-inline"><input id="r2TaskText" placeholder="Add a task (e.g. call mom at 6pm)…" /><button>Add</button></form>${tasks.length ? tasks.map((t) => `<div class="r2-item ${t.status === 'done' ? 'r2-done' : ''}"><label><input type="checkbox" data-r2-task="${t.id}" ${t.status === 'done' ? 'checked' : ''}/> ${esc(t.title)}<small>${t.due ? esc(formatWhen(t.due, now, { withTime: t.hasTime })) : ''}${t.overdue ? ' · overdue' : ''}</small></label><button data-r2-deltask="${t.id}" aria-label="Delete task">🗑</button></div>`).join('') : '<p class="r2-hint">No tasks yet.</p>'}`,
      goals: () => goals.length ? goals.map((g) => `<div class="r2-item"><span><b>${esc(g.title)}</b><small>${g.progress}%</small><progress max="100" value="${g.progress}"></progress></span><span><button data-r2-goal="${g.id}" data-d="-10">−</button><button data-r2-goal="${g.id}" data-d="10">+</button></span></div>`).join('') : '<p class="r2-hint">No goals yet — say “set a goal to …”.</p>',
      habits: () => habits.length ? habits.map((h) => `<div class="r2-item"><span><b>${esc(h.title)}</b><small>${h.streak}-day streak · ${h.rate7}% this week</small></span><button data-r2-habit="${h.id}" ${h.doneToday ? 'disabled' : ''}>${h.doneToday ? 'Done ✓' : 'Log today'}</button></div>`).join('') : '<p class="r2-hint">No habits yet — say “start a habit of …”.</p>',
      journal: () => `<form id="r2JAdd" class="r2-inline"><input id="r2JText" placeholder="Write a journal entry…" /><button>Save</button></form>${journal.map((e) => `<div class="r2-item"><span><b>${esc(e.date)}</b> <small>${esc(e.mood)}</small><br>${esc(e.text)}</span></div>`).join('') || '<p class="r2-hint">Your journal is empty.</p>'}` };
    body.innerHTML = `<div class="r2-subtabs">${['tasks', 'goals', 'habits', 'journal'].map((k) => `<button class="r2-sub ${pt === k ? 'active' : ''}" data-r2-plan="${k}">${k}</button>`).join('')}</div><section class="r2-card">${sub[pt]()}</section>`;
    const bind = (id, fn) => { const f = $(id); if (f) f.onsubmit = async (e) => { e.preventDefault(); await fn(f.querySelector('input').value.trim()); }; };
    bind('#r2TaskAdd', async (t) => { if (t) { await send2(t.startsWith('add') ? t : `add ${t}`); } });
    bind('#r2JAdd', async (t) => { if (t) { await rumi.executor.run('journal.add', { text: t }); onChange(); await render(); } });
  }
  async function send2(text) { const r = await rumi.brain.handle(text); state.messages.push({ role: 'user', text }, { role: 'rumi', text: r.text, undo: r.undoable }); onChange(); await render(); }

  async function renderCompanion() {
    const s = await rumi.getSettings();
    const c = { ...DEFAULT_COMPANION_SETTINGS, ...s.companion, quiet: { ...DEFAULT_COMPANION_SETTINGS.quiet, ...(s.companion?.quiet || {}) } };
    const [rem, bub, caps] = await Promise.all([rumi.domain.listReminders(), native?.bubbleState?.() ?? { supported: false }, rumi.domain.scheduler?.capabilities?.() ?? null]);
    body.innerHTML = `
      <section class="r2-card"><h3>Companion bubble</h3>
        <p class="r2-hint">${bub.supported ? (bub.permission ? 'Overlay permission granted.' : 'Needs “Display over other apps” permission.') : 'The floating bubble is available in the Android app only.'}</p>
        <label class="r2-row">Show bubble <input type="checkbox" id="r2Bubble" ${c.bubble ? 'checked' : ''} ${bub.supported ? '' : 'disabled'}/></label>
        ${bub.supported && !bub.permission ? '<button data-r2="overlay-perm">Grant overlay permission</button>' : ''}</section>
      <section class="r2-card"><h3>Nudges</h3>
        <label class="r2-row">Proactive nudges <input type="checkbox" id="r2Enabled" ${c.enabled ? 'checked' : ''}/></label>
        <label class="r2-row">Quiet hours from <input type="time" id="r2QS" value="${c.quiet.start}"/> to <input type="time" id="r2QE" value="${c.quiet.end}"/></label>
        <label class="r2-row">Study reminder at <input type="time" id="r2Study" value="${c.studyTime}"/></label>
        <label class="r2-row">Daily report at <input type="time" id="r2Report" value="${c.reportTime}"/></label>
        <label class="r2-row">Max nudges per day <input type="number" id="r2Max" min="0" max="12" value="${c.maxPerDay}"/></label>
        <label class="r2-row">Min gap (minutes) <input type="number" id="r2Gap" min="15" max="600" value="${c.minGapMinutes}"/></label>
        <button data-r2="save-companion">Save</button> <button data-r2="preview-nudge">Preview nudge now</button><p class="r2-hint" id="r2NudgeOut"></p></section>
      <section class="r2-card"><h3>Reminders & alarms</h3>${caps && caps.notificationsAllowed === false ? '<p class="r2-warn">Notifications are blocked — alarms cannot ring until you allow them in Android settings.</p>' : ''}
        ${rem.length ? rem.map((r) => `<div class="r2-item"><span>${r.kind === 'alarm' ? '⏰' : '🔔'} <b>${esc(r.title)}</b><small>${esc(formatWhen(r.at, rumi.now()))}${r.background === false ? ' · only while app open' : ''}</small></span><button data-r2-cancelrem="${r.id}">Cancel</button></div>`).join('') : '<p class="r2-hint">No upcoming reminders or alarms.</p>'}</section>
      <section class="r2-card"><h3>Host apps</h3><label class="r2-row">Mirror tasks to the To-Do app <input type="checkbox" id="r2Host" ${s.hostSync ? 'checked' : ''}/></label><p class="r2-hint">One-way. The mirrored task never creates a second reminder.</p></section>`;
    const hostBox = $('#r2Host'); if (hostBox) hostBox.onchange = async (e) => { await rumi.setSettings({ hostSync: e.target.checked }); };
    const bb = $('#r2Bubble'); if (bb) bb.onchange = async (e) => { await rumi.setSettings({ companion: { bubble: e.target.checked } }); await native?.bubble?.(e.target.checked); };
  }

  async function renderModel() {
    const info = rumi.runtime?.info?.() || {};
    const [act, diag] = [await rumi.executor.activity(25), rumi.brain.diagnostics()];
    const turns = diag.turns.filter((t) => t.intent).slice(-8).reverse();
    body.innerHTML = `
      <section class="r2-card"><h3>AI model</h3>
        <p><b>${rumi.runtime?.isReady?.() ? 'Loaded' : 'Not loaded'}</b> — ${esc(info.label || info.id || 'rules-only')}</p>
        ${info.error ? `<p class="r2-warn">${esc(info.error)}</p>` : ''}
        <p class="r2-hint">Commands, memory and reminders work without any model. The model is only used for open conversation, and unloads when idle.</p>
        <button data-r2="load-model">Load model</button> <button data-r2="unload-model">Unload</button>${runtimeControls?.download ? ' <button data-r2="download-model">Download (2.4 GB)</button>' : ''}
        <table class="r2-table"><tr><th>Model</th><th>Role</th><th>Status</th></tr>${MODEL_CATALOG.map((m) => `<tr><td>${esc(m.label)}</td><td>${esc(m.role)}</td><td>${esc(m.status.replace(/-/g, ' '))}</td></tr>`).join('')}</table></section>
      <section class="r2-card"><h3>Self-test</h3><button data-r2="selftest">Run self-test</button><pre id="r2SelfOut" class="r2-pre">Creates, verifies and removes a task and a scheduled reminder, then checks memory.</pre></section>
      <section class="r2-card"><h3>Recent turns</h3><table class="r2-table"><tr><th>Said</th><th>Intent</th><th>Source</th><th>ms</th></tr>${turns.map((t) => `<tr><td>${esc(t.text)}</td><td>${esc(t.intent)}</td><td>${esc(t.source)}</td><td>${t.ms}</td></tr>`).join('') || '<tr><td colspan="4">No turns yet.</td></tr>'}</table></section>
      <section class="r2-card"><h3>Activity history</h3>${act.length ? act.map((a) => `<div class="r2-item"><span><b>${esc(a.tool)}</b> <small>${esc(a.status)} · ${new Date(a.at).toLocaleTimeString()}${a.undone ? ' · undone' : ''}</small><br>${esc(a.summary)}</span>${a.undo && !a.undone ? `<button data-r2-undo-act="${a.id}">Undo</button>` : ''}</div>`).join('') : '<p class="r2-hint">No actions yet.</p>'}</section>`;
  }

  async function selfTest() {
    const out = []; const check = (name, ok, detail = '') => out.push(`${ok ? '✓' : '✗'} ${name}${detail ? ' — ' + detail : ''}`);
    const t = await rumi.executor.run('task.create', { title: '__selftest__' });
    check('create task + verify', t.status === 'ok', t.status);
    if (t.data?.task) { await rumi.domain.deleteTask(t.data.task.id); check('delete task', !(await rumi.domain.tasksCol.get(t.data.task.id))); }
    const r = await rumi.executor.run('reminder.create', { title: '__selftest__', when: new Date(rumi.now().getTime() + 3600000).toISOString() });
    check('schedule reminder + verify with scheduler', r.status === 'ok', r.status === 'ok' ? '' : r.message);
    if (r.data?.reminder) { await rumi.domain.cancelReminder(r.data.reminder.id); check('cancel reminder', !(await rumi.domain.scheduler?.isScheduled?.(r.data.reminder.id))); }
    const m = await rumi.memory.add({ text: '__selftest__ memory', kind: 'note' }); check('memory write', m.ok);
    check('memory search', (await rumi.memory.search('selftest memory', { touch: false })).length > 0);
    if (m.memory) await rumi.memory.remove(m.memory.id);
    check('model runtime', rumi.runtime?.isReady?.() ? true : true, rumi.runtime?.isReady?.() ? 'loaded' : 'not loaded (rules-only mode is fine)');
    $('#r2SelfOut').textContent = out.join('\n');
  }

  // --------------------------------------------------------------- events
  root.addEventListener('click', async (e) => {
    const t = e.target.closest('button, input[type=checkbox]');
    if (!t) return;
    const d = t.dataset;
    if (d.r2Tab) { tab = d.r2Tab; return render(); }
    if (d.r2Chip) return send(d.r2Chip);
    if (d.r2Plan) { state.planTab = d.r2Plan; return render(); }
    if (d.r2 === 'close') return onClose?.();
    if (d.r2 === 'undo') { const r = await rumi.brain.handle('undo'); state.messages.push({ role: 'rumi', text: r.text }); onChange(); return render(); }
    if (d.r2 === 'wipe-memory') { if (root.ownerDocument.defaultView?.confirm?.('Erase everything Rumi remembers about you?') !== false) { await rumi.memory.forgetAll(); onChange(); } return render(); }
    if (d.r2 === 'export') { const data = JSON.stringify(await rumi.memory.exportAll(), null, 2); const w = root.ownerDocument.defaultView; try { const url = w.URL.createObjectURL(new w.Blob([data], { type: 'application/json' })); const a = root.ownerDocument.createElement('a'); a.href = url; a.download = 'rumi2-memory.json'; a.click(); } catch (_) { /* no blob support in tests */ } return; }
    if (d.r2 === 'selftest') return selfTest();
    if (d.r2 === 'load-model') { const r = await rumi.runtime.load?.(); state.note = JSON.stringify(r || {}); return render(); }
    if (d.r2 === 'unload-model') { await rumi.runtime.unload?.(); return render(); }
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
    if (d.r2Editmem) { const m = await rumi.memory.mem.get(d.r2Editmem); const w = root.ownerDocument.defaultView; const next = w?.prompt?.('Edit memory', m.text); if (next && next.trim()) { const r = await rumi.memory.update(d.r2Editmem, { text: next.trim() }); if (!r.ok) w.alert?.('I won\'t store that (it looks sensitive).'); } return render(); }
    if (d.r2Task) { if (t.checked) await rumi.executor.run('done.mark', { taskId: d.r2Task }); else await rumi.domain.reopenTask(d.r2Task); onChange(); return render(); }
    if (d.r2Deltask) { await rumi.executor.run('task.delete', { taskId: d.r2Deltask }, { confirmed: true }); onChange(); return render(); }
    if (d.r2Goal) { const g = await rumi.domain.goalsCol.get(d.r2Goal); await rumi.domain.setGoalProgress(d.r2Goal, g.progress + +d.d); return render(); }
    if (d.r2Habit) { await rumi.executor.run('done.mark', { habitId: d.r2Habit }); onChange(); return render(); }
    if (d.r2Cancelrem) { await rumi.domain.cancelReminder(d.r2Cancelrem); onChange(); return render(); }
    if (d.r2UndoAct) { const r = await rumi.executor.undo(d.r2UndoAct); state.note = r.message; onChange(); return render(); }
  });
  root.addEventListener('keydown', (e) => { if (e.key === 'Escape') onClose?.(); });

  render();
  return { render, send, setTab: (t) => { tab = t; return render(); }, setFace, destroy: () => { root.innerHTML = ''; } };
}

export { formatDuration };
