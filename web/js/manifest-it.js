/* MANIFEST IT! — offline-first personal growth app for Sheesh's Phone.
 * All records stay in this device's local storage; no account or server required. */
(() => {
  'use strict';

  const STORAGE_KEY = 'shytphone:manifest-it:data:v1';
  const ROOT_ID = 'manifestItView';
  const DEFAULT_AFFIRMATIONS = [
    { id: 'a-focus', text: 'I can make steady progress by focusing on the next useful step.', favorite: true },
    { id: 'a-learning', text: 'I am building skill through practice, feedback, and patience.', favorite: false },
    { id: 'a-self', text: 'I can be ambitious and kind to myself at the same time.', favorite: false }
  ];
  const freshData = () => ({ intentions: [], entries: {}, affirmations: DEFAULT_AFFIRMATIONS.map(x => ({ ...x })), gratitude: {}, woops: [], visions: [], sessions: [] });
  let data = loadData();
  let activeTab = 'today';
  let editingId = '';
  let timerHandle = null;
  let rehearsalEndsAt = 0;
  let rehearsalTotal = 0;
  let rehearsalLabel = '';
  let statusMessage = '';

  function loadData() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (saved && typeof saved === 'object') return { ...freshData(), ...saved };
    } catch (_) {}
    return freshData();
  }
  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      statusMessage = 'Saved on this device';
    } catch (_) {
      statusMessage = 'Storage is full — remove an image or old item and try again';
    }
  }
  function id() {
    return globalThis.crypto?.randomUUID?.() || `mi-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }
  function todayKey() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  function dateLabel(value) {
    if (!value) return 'No target date';
    const d = new Date(`${value}T12:00:00`);
    return Number.isNaN(d.getTime()) ? value : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  }
  function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  }
  function allActive() { return data.intentions.filter(item => !item.archived); }
  function completedToday(itemId) { return Boolean(data.entries[`${itemId}:${todayKey()}`]?.complete); }
  function activeView() {
    const root = document.getElementById(ROOT_ID);
    if (!root) return null;
    root.classList.remove('hidden');
    return root;
  }
  function close() {
    if (timerHandle) { clearInterval(timerHandle); timerHandle = null; }
    if (rehearsalEndsAt && rehearsalEndsAt <= Date.now()) finishRehearsal();
  }
  function open() {
    const root = activeView();
    if (!root) return;
    if (!root.dataset.manifestItBound) {
      root.addEventListener('click', onClick);
      root.addEventListener('submit', onSubmit);
      root.addEventListener('input', onInput);
      root.addEventListener('change', onChange);
      root.dataset.manifestItBound = '1';
    }
    render();
    if (rehearsalEndsAt) resumeRehearsalTimer();
  }
  function render() {
    const root = activeView();
    if (!root) return;
    const tabs = [['today', 'Today'], ['intentions', 'Intentions'], ['practice', 'Practice'], ['vision', 'Vision board'], ['journey', 'Journey']];
    root.innerHTML = `<div class="mi-app">
      <header class="mi-header"><div class="mi-brand">${window.SheeshLogos?.img?.('manifest-it', { size: 42, alt: '' }) || ''}<div><p class="mi-kicker">YOUR MIND · YOUR INTENTIONS · YOUR ACTIONS</p><h1>MANIFEST IT<span>!</span></h1></div></div><div class="mi-header-tools"><span class="mi-local-badge"><i></i> ON DEVICE</span><button class="mi-close" data-mi-action="close-app" aria-label="Close Manifest It">×</button></div></header>
      <nav class="mi-tabs" aria-label="Manifest It sections">${tabs.map(([key, label]) => `<button type="button" data-mi-tab="${key}" class="${activeTab === key ? 'is-active' : ''}" aria-current="${activeTab === key ? 'page' : 'false'}">${label}</button>`).join('')}</nav>
      <main class="mi-main">${renderTab()}</main>
      <footer class="mi-footer"><span>${esc(statusMessage || 'Private by design · stored on this device')}</span><span>Intentions support action; they do not guarantee outcomes.</span></footer>
    </div>`;
  }
  function renderTab() {
    if (activeTab === 'intentions') return renderIntentions();
    if (activeTab === 'practice') return renderPractice();
    if (activeTab === 'vision') return renderVision();
    if (activeTab === 'journey') return renderJourney();
    return renderToday();
  }
  function renderToday() {
    const items = allActive();
    const selectedId = items.some(x => x.id === window.__manifestItSelected) ? window.__manifestItSelected : (items[0]?.id || '');
    window.__manifestItSelected = selectedId;
    const entryKey = selectedId ? `${selectedId}:${todayKey()}` : '';
    const entry = entryKey ? (data.entries[entryKey] || {}) : {};
    const done = Object.values(data.entries).filter(e => e?.date === todayKey() && e.complete).length;
    const affirmation = dailyAffirmation();
    return `<section class="mi-hero"><div><p class="mi-kicker">${new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</p><h2>Make room for what matters.</h2><p>Choose one meaningful intention, picture the process, then take a small real-world step.</p></div><div class="mi-hero-orbit" aria-hidden="true"><span></span><b>MI</b></div></section>
      <div class="mi-stat-row"><div class="mi-stat"><b>${items.length}</b><span>active intentions</span></div><div class="mi-stat"><b>${done}</b><span>completed today</span></div><div class="mi-stat"><b>${Object.keys(data.entries).length}</b><span>writing sessions</span></div></div>
      <section class="mi-card mi-daily"><div class="mi-section-head"><div><p class="mi-kicker">TODAY'S PRACTICE</p><h3>Write it into your day</h3></div><span class="mi-step">01 / 03</span></div>
        ${items.length ? `<label class="mi-label" for="miTodayIntention">Choose an intention</label><select id="miTodayIntention" data-mi-select>${items.map(x => `<option value="${esc(x.id)}" ${x.id === selectedId ? 'selected' : ''}>${esc(x.title)}</option>`).join('')}</select>
        <div class="mi-prompt"><span class="mi-prompt-mark">✦</span><p>${esc(items.find(x => x.id === selectedId)?.nextAction || 'What is one small action you can take today?')}</p></div>
        <label class="mi-label" for="miDailyWriting">What do you want to remember about this intention?</label><textarea id="miDailyWriting" data-mi-writing placeholder="Write a thought, plan, or reflection…">${esc(entry.text || '')}</textarea><div class="mi-inline-actions"><span class="mi-save-state" aria-live="polite">${entry.complete ? 'Completed today' : esc(statusMessage || 'Autosaves on this device')}</span><button type="button" class="mi-primary" data-mi-action="complete" data-id="${esc(selectedId)}">${entry.complete ? 'Completed ✓' : 'Complete today’s entry'}</button></div>` : `<div class="mi-empty"><b>Start with one intention.</b><p>Add something that matters to you, and it will appear here for a daily check-in.</p><button type="button" class="mi-primary" data-mi-tab="intentions">Create an intention</button></div>`}
      </section>
      <div class="mi-two-col"><section class="mi-card mi-affirmation"><p class="mi-kicker">A GROUNDED REMINDER</p><blockquote>“${esc(affirmation.text)}”</blockquote><div class="mi-inline-actions"><button type="button" data-mi-action="new-affirmation" class="mi-quiet">Another reminder</button><button type="button" data-mi-action="speak" class="mi-quiet" aria-label="Read affirmation aloud">Read aloud</button></div></section>
      <section class="mi-card mi-next"><p class="mi-kicker">A USEFUL LOOP</p><div class="mi-loop"><span>INTENTION</span><i>→</i><span>PRACTICE</span><i>→</i><span>ACTION</span><i>→</i><span>REFLECT</span></div><p>Progress is the practice you can return to, not a promise about what happens next.</p></section></div>`;
  }
  function renderIntentions() {
    const item = data.intentions.find(x => x.id === editingId) || {};
    return `<section class="mi-page-heading"><p class="mi-kicker">MANIFESTATION STUDIO</p><h2>Intentions with a next step.</h2><p>Keep your hopes connected to actions you can actually take.</p></section>
      <div class="mi-two-col mi-intention-layout"><form class="mi-card mi-form" data-mi-form="intention"><div class="mi-section-head"><div><p class="mi-kicker">${editingId ? 'UPDATE' : 'NEW INTENTION'}</p><h3>${editingId ? 'Shape your intention' : 'What matters to you?'}</h3></div><span class="mi-orb-small">✦</span></div>
        <label class="mi-label">Title<input name="title" required maxlength="90" placeholder="e.g. Feel confident presenting" value="${esc(item.title || '')}"></label>
        <label class="mi-label">Why is this important?<textarea name="why" maxlength="500" placeholder="The meaning behind this intention">${esc(item.why || '')}</textarea></label>
        <label class="mi-label">One next action<textarea name="nextAction" maxlength="250" placeholder="Make it small, clear, and within your control">${esc(item.nextAction || '')}</textarea></label>
        <div class="mi-form-row"><label class="mi-label">Area<select name="category"><option ${item.category === 'Personal' ? 'selected' : ''}>Personal</option><option ${item.category === 'Learning' ? 'selected' : ''}>Learning</option><option ${item.category === 'Health' ? 'selected' : ''}>Health</option><option ${item.category === 'Work' ? 'selected' : ''}>Work</option><option ${item.category === 'Relationships' ? 'selected' : ''}>Relationships</option><option ${item.category === 'Other' ? 'selected' : ''}>Other</option></select></label><label class="mi-label">Target date<input name="targetDate" type="date" value="${esc(item.targetDate || '')}"></label></div>
        <div class="mi-inline-actions"><button class="mi-primary" type="submit">${editingId ? 'Save changes' : 'Add intention'}</button>${editingId ? '<button type="button" class="mi-quiet" data-mi-action="cancel-edit">Cancel</button>' : ''}</div>
      </form><section class="mi-intention-list">${renderIntentionCards()}</section></div>`;
  }
  function renderIntentionCards() {
    if (!data.intentions.length) return '<div class="mi-card mi-empty"><span class="mi-empty-icon">✧</span><b>Your list starts here.</b><p>Add a meaningful intention and connect it to a practical step.</p></div>';
    return data.intentions.map(item => `<article class="mi-card mi-intention-card ${item.archived ? 'is-archived' : ''}"><div class="mi-card-top"><span class="mi-category">${esc(item.category || 'Personal')}</span><div class="mi-card-actions"><button type="button" data-mi-action="favorite" data-id="${esc(item.id)}" aria-label="${item.favorite ? 'Unfavorite' : 'Favorite'}">${item.favorite ? '★' : '☆'}</button><button type="button" data-mi-action="edit" data-id="${esc(item.id)}" aria-label="Edit ${esc(item.title)}">•••</button></div></div><h3>${esc(item.title)}</h3>${item.why ? `<p>${esc(item.why)}</p>` : ''}<div class="mi-next-action"><span>↗</span><span>${esc(item.nextAction || 'Choose one small next action')}</span></div><div class="mi-card-bottom"><span>${item.archived ? 'Archived' : item.targetDate ? `Target · ${dateLabel(item.targetDate)}` : `Added · ${dateLabel(item.createdAt?.slice(0, 10))}`}</span><div>${item.archived ? `<button type="button" data-mi-action="restore" data-id="${esc(item.id)}">Restore</button>` : `<button type="button" data-mi-action="archive" data-id="${esc(item.id)}">Archive</button>`}<button type="button" class="mi-danger-link" data-mi-action="delete-intention" data-id="${esc(item.id)}">Delete</button></div></div></article>`).join('');
  }
  function renderPractice() {
    const date = todayKey();
    const gratitude = data.gratitude[date] || '';
    const duration = 3;
    const remaining = rehearsalEndsAt ? Math.max(0, Math.ceil((rehearsalEndsAt - Date.now()) / 1000)) : 0;
    const mmss = `${String(Math.floor(remaining / 60)).padStart(2, '0')}:${String(remaining % 60).padStart(2, '0')}`;
    return `<section class="mi-page-heading"><p class="mi-kicker">PRACTICE STUDIO</p><h2>Small practices, real presence.</h2><p>Make space to rehearse a process, notice what is working, and choose your response.</p></section>
      <div class="mi-two-col mi-practice-top"><section class="mi-card"><p class="mi-kicker">AFFIRMATION LAB</p><h3>Words you can believe.</h3><div class="mi-affirmation-list">${data.affirmations.map(a => `<div class="mi-affirmation-row"><span>${esc(a.text)}</span><div><button type="button" data-mi-action="speak-item" data-id="${esc(a.id)}" aria-label="Read aloud">◖</button><button type="button" data-mi-action="favorite-affirmation" data-id="${esc(a.id)}">${a.favorite ? '★' : '☆'}</button><button type="button" data-mi-action="delete-affirmation" data-id="${esc(a.id)}" aria-label="Delete affirmation">×</button></div></div>`).join('')}</div><form class="mi-add-line" data-mi-form="affirmation"><input name="text" required maxlength="240" placeholder="Write a personal reminder"><button type="submit" aria-label="Add affirmation">+</button></form></section>
      <section class="mi-card mi-visualize"><p class="mi-kicker">VISUALIZATION STUDIO</p><h3>Rehearse the process.</h3><p>Picture the next steps: what you will do, what may get in the way, and how you will respond. This is practice, not a prediction.</p><label class="mi-label">Session length<select id="miDuration"><option value="3">3 minutes</option><option value="5">5 minutes</option><option value="10">10 minutes</option></select></label><div class="mi-timer" aria-live="polite">${rehearsalEndsAt ? mmss : '03:00'}</div><button type="button" class="mi-primary" data-mi-action="${rehearsalEndsAt ? 'stop-rehearsal' : 'start-rehearsal'}">${rehearsalEndsAt ? 'End practice' : 'Begin rehearsal'}</button></section></div>
      <div class="mi-two-col"><form class="mi-card mi-form" data-mi-form="woop"><p class="mi-kicker">WOOP · PLAN FOR REAL LIFE</p><h3>Hope, obstacle, response.</h3><p class="mi-muted">A useful plan includes both what you want and what could get in the way.</p><label class="mi-label">Wish<input name="wish" required maxlength="180" placeholder="What do you want to work toward?"></label><label class="mi-label">Best outcome<input name="outcome" maxlength="240" placeholder="What would meaningful progress look like?"></label><label class="mi-label">Likely obstacle<input name="obstacle" maxlength="240" placeholder="What might make this difficult?"></label><label class="mi-label">If–then plan<input name="plan" maxlength="240" placeholder="If ___ happens, then I will ___"></label><button type="submit" class="mi-primary">Save my plan</button></form>
      <div class="mi-practice-side"><form class="mi-card mi-form" data-mi-form="gratitude"><p class="mi-kicker">GRATITUDE & REFLECTION</p><h3>Notice what is here.</h3><label class="mi-label" for="miGratitude">One thing I appreciate today</label><textarea id="miGratitude" name="text" maxlength="1000" placeholder="It can be small, ordinary, or personal…">${esc(gratitude)}</textarea><span class="mi-save-state">${esc(statusMessage || 'Autosaves on this device')}</span></form><section class="mi-card mi-woop-list"><p class="mi-kicker">YOUR SAVED PLANS</p>${data.woops.length ? data.woops.slice().reverse().slice(0, 4).map(w => `<article class="mi-woop-item"><b>${esc(w.wish)}</b><p><span>If</span> ${esc(w.obstacle || 'an obstacle comes up')} <span>then</span> ${esc(w.plan || 'I will choose my next step.')}</p><button type="button" data-mi-action="delete-woop" data-id="${esc(w.id)}">Remove</button></article>`).join('') : '<p class="mi-muted">Plans you save will be collected here.</p>'}</section></div></div>`;
  }
  function renderVision() {
    const colors = ['violet', 'cyan', 'gold', 'mint'];
    return `<section class="mi-page-heading"><p class="mi-kicker">VISION BOARD</p><h2>Keep your direction in view.</h2><p>Collect words and images that remind you why the process matters. Your board is saved on this device.</p></section>
      <form class="mi-card mi-add-vision" data-mi-form="vision"><label class="mi-label">Add a visual note<input name="text" required maxlength="220" placeholder="A quality, place, experience, or reminder"></label><label class="mi-label">Choose a color<select name="tone"><option value="violet">Violet</option><option value="cyan">Cyan</option><option value="gold">Gold</option><option value="mint">Mint</option></select></label><button type="submit" class="mi-primary">Add to board</button></form>
      <section class="mi-vision-grid" aria-label="Your vision board">${data.visions.length ? data.visions.map((v, i) => `<article class="mi-vision-note mi-tone-${colors.includes(v.tone) ? v.tone : colors[i % colors.length]}"><span class="mi-vision-star">✦</span><p>${esc(v.text)}</p><button type="button" data-mi-action="delete-vision" data-id="${esc(v.id)}" aria-label="Remove note">×</button></article>`).join('') : '<div class="mi-card mi-empty"><span class="mi-empty-icon">◌</span><b>Start your board with one reminder.</b><p>Use a value, a process you want to practice, or a feeling you want to make room for.</p></div>'}</section>
      <p class="mi-note-disclaimer">A vision board can support reflection and planning. It cannot predict or guarantee outcomes.</p>`;
  }
  function renderJourney() {
    const days = [...new Set(Object.values(data.entries).filter(e => e?.complete).map(e => e.date).filter(Boolean))].sort();
    const current = countCurrentStreak(days);
    const best = countBestStreak(days);
    const today = todayKey();
    const last7 = Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - (6 - i)); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
    const activeDays = last7.filter(x => days.includes(x)).length;
    return `<section class="mi-page-heading"><p class="mi-kicker">MY JOURNEY</p><h2>Notice the practice, not just the outcome.</h2><p>Your history stays yours. A missed day does not erase what you have done.</p></section>
      <div class="mi-stats-grid"><div class="mi-card mi-journey-stat"><span>Current rhythm</span><b>${current} <small>day${current === 1 ? '' : 's'}</small></b><p>Consecutive completed days, including today or yesterday.</p></div><div class="mi-card mi-journey-stat"><span>Longest rhythm</span><b>${best} <small>day${best === 1 ? '' : 's'}</small></b><p>Your longest recorded run. There is no penalty for a break.</p></div><div class="mi-card mi-journey-stat"><span>Writing days</span><b>${days.length}</b><p>Days with at least one completed entry.</p></div><div class="mi-card mi-journey-stat"><span>Last 7 days</span><b>${activeDays}<small> / 7</small></b><p>A simple view of recent consistency.</p></div></div>
      <section class="mi-card mi-history"><div class="mi-section-head"><div><p class="mi-kicker">RECENT CHECK-INS</p><h3>Your writing history</h3></div><span class="mi-ring">${days.length}</span></div>${days.length ? days.slice().reverse().slice(0, 14).map(day => { const count = Object.values(data.entries).filter(e => e?.complete && e.date === day).length; return `<div class="mi-history-row"><span class="mi-history-dot"></span><b>${dateLabel(day)}</b><span>${count} completed entr${count === 1 ? 'y' : 'ies'}</span></div>`; }).join('') : '<p class="mi-muted">Your first completed writing entry will show up here.</p>'}</section>
      <p class="mi-note-disclaimer">This app records practices and reflections. It does not measure whether an outcome is “manifested.”</p>`;
  }
  function dailyAffirmation() {
    const items = data.affirmations.length ? data.affirmations : DEFAULT_AFFIRMATIONS;
    const n = Number(todayKey().replaceAll('-', '')) % items.length;
    return items[n];
  }
  function dateOrdinal(day) { return Math.floor(new Date(`${day}T12:00:00`).getTime() / 86400000); }
  function countCurrentStreak(days) {
    if (!days.length) return 0;
    const set = new Set(days);
    let cursor = dateOrdinal(todayKey());
    if (!set.has(todayKey())) cursor--;
    let count = 0;
    while (set.has(new Date(cursor * 86400000).toISOString().slice(0, 10))) { count++; cursor--; }
    return count;
  }
  function countBestStreak(days) {
    let best = 0, run = 0, prev = null;
    for (const day of days) { const n = dateOrdinal(day); run = prev !== null && n === prev + 1 ? run + 1 : 1; best = Math.max(best, run); prev = n; }
    return best;
  }
  function onInput(event) {
    const target = event.target;
    if (target.matches('[data-mi-writing]')) {
      const itemId = window.__manifestItSelected;
      if (!itemId) return;
      const key = `${itemId}:${todayKey()}`;
      data.entries[key] = { ...(data.entries[key] || {}), intentionId: itemId, date: todayKey(), text: target.value, complete: Boolean(data.entries[key]?.complete), updatedAt: new Date().toISOString() };
      persist();
      const note = target.closest('.mi-daily')?.querySelector('.mi-save-state');
      if (note) note.textContent = statusMessage;
    }
    if (target.matches('#miGratitude')) {
      data.gratitude[todayKey()] = target.value;
      persist();
      const note = target.closest('form')?.querySelector('.mi-save-state');
      if (note) note.textContent = statusMessage;
    }
  }
  function onChange(event) {
    if (event.target.matches('[data-mi-select]')) {
      window.__manifestItSelected = event.target.value;
      render();
    }
  }
  function onSubmit(event) {
    const form = event.target.closest('[data-mi-form]');
    if (!form) return;
    event.preventDefault();
    const values = Object.fromEntries(new FormData(form).entries());
    const kind = form.dataset.miForm;
    if (kind === 'intention') {
      const title = String(values.title || '').trim();
      if (!title) return;
      if (editingId) {
        const item = data.intentions.find(x => x.id === editingId);
        if (item) Object.assign(item, { title, why: String(values.why || '').trim(), nextAction: String(values.nextAction || '').trim(), category: String(values.category || 'Personal'), targetDate: String(values.targetDate || '') });
      } else {
        const item = { id: id(), title, why: String(values.why || '').trim(), nextAction: String(values.nextAction || '').trim(), category: String(values.category || 'Personal'), targetDate: String(values.targetDate || ''), createdAt: new Date().toISOString(), archived: false, favorite: false };
        data.intentions.unshift(item);
        window.__manifestItSelected = item.id;
      }
      editingId = '';
    } else if (kind === 'affirmation') {
      const text = String(values.text || '').trim(); if (text) data.affirmations.unshift({ id: id(), text, favorite: false });
    } else if (kind === 'woop') {
      const wish = String(values.wish || '').trim(); if (wish) data.woops.push({ id: id(), wish, outcome: String(values.outcome || '').trim(), obstacle: String(values.obstacle || '').trim(), plan: String(values.plan || '').trim(), createdAt: new Date().toISOString() });
    } else if (kind === 'gratitude') {
      data.gratitude[todayKey()] = String(values.text || '').trim();
    } else if (kind === 'vision') {
      const text = String(values.text || '').trim(); if (text) data.visions.unshift({ id: id(), text, tone: String(values.tone || 'violet'), createdAt: new Date().toISOString() });
    }
    persist(); render();
  }
  function onClick(event) {
    const tab = event.target.closest('[data-mi-tab]');
    if (tab) { activeTab = tab.dataset.miTab; editingId = ''; render(); return; }
    const button = event.target.closest('[data-mi-action]');
    if (!button) return;
    const action = button.dataset.miAction;
    const itemId = button.dataset.id;
    const intention = data.intentions.find(x => x.id === itemId);
    if (action === 'close-app') { window.SheeshCloseApp?.(); return; }
    if (action === 'complete' && itemId) {
      const key = `${itemId}:${todayKey()}`;
      data.entries[key] = { ...(data.entries[key] || {}), intentionId: itemId, date: todayKey(), complete: true, text: data.entries[key]?.text || '', updatedAt: new Date().toISOString() };
      persist(); render();
    } else if (action === 'edit' && intention) { editingId = itemId; activeTab = 'intentions'; render(); }
    else if (action === 'cancel-edit') { editingId = ''; render(); }
    else if (action === 'favorite' && intention) { intention.favorite = !intention.favorite; persist(); render(); }
    else if (action === 'archive' && intention) { intention.archived = true; persist(); render(); }
    else if (action === 'restore' && intention) { intention.archived = false; persist(); render(); }
    else if (action === 'delete-intention' && intention && globalThis.confirm('Delete this intention? Your writing history will stay in Journey.')) { data.intentions = data.intentions.filter(x => x.id !== itemId); persist(); render(); }
    else if (action === 'favorite-affirmation') { const a = data.affirmations.find(x => x.id === itemId); if (a) { a.favorite = !a.favorite; persist(); render(); } }
    else if (action === 'delete-affirmation') { data.affirmations = data.affirmations.filter(x => x.id !== itemId); if (!data.affirmations.length) data.affirmations = DEFAULT_AFFIRMATIONS.map(x => ({ ...x })); persist(); render(); }
    else if (action === 'speak' || action === 'speak-item') {
      const affirmation = action === 'speak' ? dailyAffirmation() : data.affirmations.find(x => x.id === itemId);
      if (affirmation && globalThis.speechSynthesis && globalThis.SpeechSynthesisUtterance) { speechSynthesis.cancel(); speechSynthesis.speak(new SpeechSynthesisUtterance(affirmation.text)); }
      else { statusMessage = 'Speech is not available on this device'; render(); }
    } else if (action === 'new-affirmation') { activeTab = 'practice'; render(); }
    else if (action === 'delete-woop') { data.woops = data.woops.filter(x => x.id !== itemId); persist(); render(); }
    else if (action === 'delete-vision') { data.visions = data.visions.filter(x => x.id !== itemId); persist(); render(); }
    else if (action === 'start-rehearsal') { startRehearsal(); }
    else if (action === 'stop-rehearsal') { finishRehearsal(); render(); }
  }
  function startRehearsal() {
    const duration = Math.max(1, Math.min(10, Number(document.getElementById('miDuration')?.value || 3)));
    const intention = data.intentions.find(x => x.id === window.__manifestItSelected) || allActive()[0];
    rehearsalLabel = intention?.title || 'Personal reflection';
    rehearsalTotal = duration * 60;
    rehearsalEndsAt = Date.now() + rehearsalTotal * 1000;
    activeTab = 'practice'; render();
    resumeRehearsalTimer();
  }
  function resumeRehearsalTimer() {
    if (timerHandle) clearInterval(timerHandle);
    if (!rehearsalEndsAt) { timerHandle = null; return; }
    timerHandle = setInterval(() => {
      const output = document.querySelector('#manifestItView .mi-timer');
      if (!output) { clearInterval(timerHandle); timerHandle = null; return; }
      const remaining = Math.max(0, Math.ceil((rehearsalEndsAt - Date.now()) / 1000));
      output.textContent = `${String(Math.floor(remaining / 60)).padStart(2, '0')}:${String(remaining % 60).padStart(2, '0')}`;
      if (remaining === 0) { finishRehearsal(); render(); }
    }, 1000);
  }
  function finishRehearsal() {
    if (!rehearsalEndsAt) return;
    const durationSeconds = Math.max(0, Math.min(rehearsalTotal, Math.round((Date.now() - (rehearsalEndsAt - rehearsalTotal * 1000)) / 1000)));
    data.sessions.push({ id: id(), title: rehearsalLabel, date: todayKey(), durationSeconds, createdAt: new Date().toISOString() });
    rehearsalEndsAt = 0; rehearsalTotal = 0; rehearsalLabel = '';
    if (timerHandle) { clearInterval(timerHandle); timerHandle = null; }
    persist();
  }

  window.ManifestIt = { open, close, storageKey: STORAGE_KEY };
})();
