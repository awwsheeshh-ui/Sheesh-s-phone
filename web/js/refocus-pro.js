/*
 * Re-Focus Pro — the deep-work companion to Re-Focus.
 *
 * Re-Focus runs timers, schedules and app blocking. Pro is a separate app with
 * its own storage key: it plans multi-round deep-work blocks, tracks the
 * distractions you log during them, scores each day, and keeps the intention
 * and reflection for every finished block. Nothing here reads or writes the
 * Re-Focus state, so both apps stay independent.
 */
(() => {
  'use strict';
  const root = document.getElementById('refocusProView');
  if (!root) return;

  const MIN = 60000, DAY = 86400000;
  const tg = window.Telegram?.WebApp;
  const userId = Number(tg?.initDataUnsafe?.user?.id) || 0;
  const prefix = userId ? 'shytphone:user:' + userId + ':' : 'shytphone:guest:';
  const KEY = prefix + 'shytphone-refocus-pro-v1';
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const pad = n => String(n).padStart(2, '0');
  const startOfDay = ts => { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const dayKey = ts => { const d = new Date(ts); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  const fmtClock = ms => {
    const s = Math.max(0, Math.round(ms / 1000));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    return h ? h + ':' + pad(m) + ':' + pad(sec) : pad(m) + ':' + pad(sec);
  };
  const fmtMin = ms => {
    const m = Math.round(ms / MIN);
    if (m < 60) return m + ' min';
    const h = Math.floor(m / 60), r = m % 60;
    return h + 'h' + (r ? ' ' + r + 'm' : '');
  };

  const PRESETS = [
    { id: 'classic', name: 'Classic', work: 25, brk: 5, rounds: 4, note: '25 / 5 · 4 rounds' },
    { id: 'deep', name: 'Deep work', work: 50, brk: 10, rounds: 3, note: '50 / 10 · 3 rounds' },
    { id: 'ultra', name: 'Ultra', work: 90, brk: 20, rounds: 2, note: '90 / 20 · 2 rounds' },
    { id: 'sprint', name: 'Sprint', work: 15, brk: 3, rounds: 4, note: '15 / 3 · 4 rounds' }
  ];

  const defaults = () => ({
    goalMin: 120,
    sessions: [],          // finished work rounds
    active: null,          // { startedAt, workMs, brkMs, rounds, done, phase, phaseEndsAt, pausedAt, pausedTotal, distractions, intention, preset, round }
    tab: 'focus',
    preset: 'deep',
    intention: '',
    lastReflection: ''
  });

  let S = load();
  let ticker = 0;
  let pendingFinish = null;

  function load() {
    let raw = null;
    try { raw = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (_) { raw = null; }
    const base = defaults();
    if (!raw || typeof raw !== 'object') return base;
    const clean = { ...base, ...raw };
    clean.sessions = Array.isArray(clean.sessions) ? clean.sessions.filter(s => s && s.endedAt).slice(-400) : [];
    clean.goalMin = clamp(Number(clean.goalMin) || 120, 15, 720);
    if (!PRESETS.some(p => p.id === clean.preset)) clean.preset = 'deep';
    if (!['focus', 'history'].includes(clean.tab)) clean.tab = 'focus';
    if (clean.active && !(clean.active.startedAt && clean.active.workMs)) clean.active = null;
    return clean;
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (_) {}
  }

  // ------------------------------------------------------------ session math
  function phaseLength(a) { return a.phase === 'break' ? a.brkMs : a.workMs; }
  function remaining(a, now) {
    if (!a) return 0;
    if (a.pausedAt) return Math.max(0, a.phaseEndsAt - a.pausedAt);
    return Math.max(0, a.phaseEndsAt - now);
  }
  function progress(a, now) {
    if (!a) return 0;
    const total = phaseLength(a);
    return clamp(1 - remaining(a, now) / total, 0, 1);
  }
  function presetOf(a) { return PRESETS.find(p => p.id === (a?.preset || S.preset)) || PRESETS[1]; }

  function beginRound(preset, intention) {
    const now = Date.now();
    S.active = {
      id: uid(),
      preset: preset.id,
      intention: String(intention || '').trim().slice(0, 160),
      rounds: preset.rounds,
      round: 1,
      workMs: preset.work * MIN,
      brkMs: preset.brk * MIN,
      phase: 'work',
      startedAt: now,
      phaseEndsAt: now + preset.work * MIN,
      pausedAt: 0,
      pausedTotal: 0,
      distractions: 0
    };
    S.preset = preset.id;
    save();
    render();
  }

  function startBreak() {
    const a = S.active;
    if (!a) return;
    const now = Date.now();
    a.phase = 'break';
    a.phaseEndsAt = now + a.brkMs;
    a.pausedAt = 0;
    a.pausedTotal = 0;
    save();
    render();
  }

  /* Finish the current work round. Called by the ticker, by an explicit "done"
     tap, or on reopen when the phase expired while the app was closed. */
  function finishRound(reason) {
    const a = S.active;
    if (!a || a.phase !== 'work') return null;
    const now = Date.now();
    const workedMs = clamp(phaseLength(a) - remaining(a, now), 0, a.workMs);
    const record = {
      id: a.id,
      endedAt: now,
      day: dayKey(now),
      preset: a.preset,
      round: a.round,
      rounds: a.rounds,
      plannedMs: a.workMs,
      workedMs,
      distractions: a.distractions || 0,
      intention: a.intention || '',
      reflection: '',
      completed: reason !== 'stop',
      score: scoreRound({ workedMs, plannedMs: a.workMs, distractions: a.distractions || 0 })
    };
    S.sessions.push(record);
    S.sessions = S.sessions.slice(-400);
    S.active = null;
    S.tab = 'focus';
    pendingFinish = record;
    save();
    render();
    return record;
  }

  function scoreRound({ workedMs, plannedMs, distractions }) {
    const ratio = plannedMs ? clamp(workedMs / plannedMs, 0, 1) : 0;
    return clamp(Math.round(ratio * 100 - (distractions || 0) * 6), 0, 100);
  }

  function dayStats(key) {
    const rows = S.sessions.filter(s => s.day === key);
    const workedMs = rows.reduce((n, s) => n + (s.workedMs || 0), 0);
    const distractions = rows.reduce((n, s) => n + (s.distractions || 0), 0);
    const score = rows.length ? Math.round(rows.reduce((n, s) => n + (s.score || 0), 0) / rows.length) : 0;
    return { count: rows.length, workedMs, distractions, score };
  }

  function streakDays() {
    let streak = 0;
    for (let i = 0; i < 400; i++) {
      const stats = dayStats(dayKey(Date.now() - i * DAY));
      if (stats.workedMs >= 10 * MIN) streak++;
      else if (i > 0) break;
      else if (!stats.workedMs) continue;
    }
    return streak;
  }

  function last14() {
    const out = [];
    for (let i = 13; i >= 0; i--) {
      const ts = Date.now() - i * DAY;
      out.push({ key: dayKey(ts), ...dayStats(dayKey(ts)) });
    }
    return out;
  }

  // ------------------------------------------------------------------ render
  const icon = (name) => {
    const paths = {
      back: '<path d="M15 5 8 12l7 7"/>',
      play: '<path d="M8 5.5v13l11-6.5z"/>',
      pause: '<rect x="7" y="5" width="4" height="14" rx="1.2"/><rect x="13.5" y="5" width="4" height="14" rx="1.2"/>',
      stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
      skip: '<path d="M6 5.5v13l9-6.5z"/><path d="M18 5v14"/>',
      bell: '<path d="M6.5 17h11l-1.4-2.4V10a4.1 4.1 0 0 0-8.2 0v4.6z"/><path d="M10.4 19.6a2 2 0 0 0 3.2 0"/>',
      gauge: '<path d="M4 17a8 8 0 1 1 16 0"/><path d="m12 17 4-5"/>',
      flame: '<path d="M12 3s5 4.2 5 8.6A5 5 0 0 1 7 12c0-1.8.9-3.1 1.8-4.2.6 1.3 1.4 1.9 2.2 1.9 0-2.6 1-4.7 1-6.7z"/>',
      plus: '<path d="M12 6v12M6 12h12"/>',
      check: '<path d="m5 12.5 4.5 4.5L19 7"/>',
      clock: '<circle cx="12" cy="12" r="8.4"/><path d="M12 7.6V12l3 1.8"/>'
    };
    return '<svg class="rfp-ic" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + (paths[name] || '') + '</svg>';
  };

  function ring(pct, label, sub) {
    const r = 76, c = 2 * Math.PI * r;
    const offset = c * (1 - clamp(pct, 0, 1));
    return `<div class="rfp-ring">
      <svg viewBox="0 0 180 180" aria-hidden="true">
        <circle class="rfp-ring-track" cx="90" cy="90" r="${r}"/>
        <circle class="rfp-ring-fill" cx="90" cy="90" r="${r}" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}"/>
      </svg>
      <div class="rfp-ring-copy"><strong>${esc(label)}</strong><small>${esc(sub)}</small></div>
    </div>`;
  }

  function renderFocus() {
    const a = S.active;
    const now = Date.now();
    const presets = PRESETS.map(p => `<button type="button" class="rfp-preset${p.id === S.preset ? ' on' : ''}" data-rfp-preset="${p.id}"${a ? ' disabled' : ''}>
        <strong>${esc(p.name)}</strong><small>${esc(p.note)}</small></button>`).join('');

    if (a) {
      const preset = presetOf(a);
      const pct = progress(a, now);
      const left = remaining(a, now);
      const working = a.phase === 'work';
      const paused = !!a.pausedAt;
      const controls = `
        <button type="button" class="rfp-btn primary" data-rfp-pause="1">${icon(paused ? 'play' : 'pause')}<span>${paused ? 'Resume' : 'Pause'}</span></button>
        ${working ? `<button type="button" class="rfp-btn" data-rfp-finish="1">${icon('check')}<span>Finish round</span></button>` : ''}
        <button type="button" class="rfp-btn danger" data-rfp-stop="1">${icon('stop')}<span>End session</span></button>`;
      return `<section class="rfp-hero">
        <div class="rfp-hero-head"><span class="rfp-chip ${working ? 'work' : 'break'}">${working ? 'FOCUS' : 'BREAK'} · round ${a.round}/${a.rounds}</span>
          <span class="rfp-chip ghost">${esc(preset.name)}</span></div>
        ${ring(pct, fmtClock(left), paused ? 'paused' : working ? 'left in this round' : 'until the break ends')}
        ${a.intention ? `<p class="rfp-intent">“${esc(a.intention)}”</p>` : ''}
        <div class="rfp-controls">${controls}</div>
        ${working ? `<button type="button" class="rfp-distract" data-rfp-distract="1">${icon('bell')}<span>I got distracted</span><b>${a.distractions || 0}</b></button>` : ''}
      </section>
      <section class="rfp-card">
        <h3>This block</h3>
        <div class="rfp-grid3">
          <div><strong>${fmtMin(a.workMs - remaining(a, now))}</strong><small>focused</small></div>
          <div><strong>${a.distractions || 0}</strong><small>distractions</small></div>
          <div><strong>${Math.round(clamp(1 - remaining(a, now) / a.workMs, 0, 1) * 100)}%</strong><small>of round</small></div>
        </div>
      </section>`;
    }

    const today = dayStats(dayKey(Date.now()));
    const streak = streakDays();
    const goalPct = clamp(today.workedMs / (S.goalMin * MIN), 0, 1);
    return `<section class="rfp-hero">
      <div class="rfp-hero-head"><span class="rfp-chip work">TODAY</span><span class="rfp-chip ghost">${icon('flame')}${streak} day streak</span></div>
      ${ring(goalPct, fmtMin(today.workedMs), 'of ' + fmtMin(S.goalMin * MIN) + ' goal')}
      <p class="rfp-hero-note">${today.count ? today.count + ' round' + (today.count === 1 ? '' : 's') + ' logged · avg score ' + today.score : 'No rounds yet today. Pick a block and start.'}</p>
    </section>
    <section class="rfp-card">
      <h3>Start a block</h3>
      <div class="rfp-presets">${presets}</div>
      <label class="rfp-field"><span>Intention for this block</span>
        <input type="text" maxlength="160" data-rfp-intention placeholder="e.g. finish the Journal 2 crash fix" value="${esc(S.intention)}">
      </label>
      <button type="button" class="rfp-btn primary wide" data-rfp-start="1">${icon('play')}<span>Start ${esc(presetOf({ preset: S.preset }).name.toLowerCase())}</span></button>
    </section>
    <section class="rfp-card">
      <h3>Daily goal</h3>
      <div class="rfp-goalrow"><input type="range" min="15" max="480" step="15" value="${S.goalMin}" data-rfp-goal><strong>${fmtMin(S.goalMin * MIN)}</strong></div>
    </section>`;
  }

  function renderHistory() {
    const days = last14();
    const peak = Math.max(S.goalMin * MIN, ...days.map(d => d.workedMs), MIN);
    const bars = days.map(d => {
      const h = Math.round((d.workedMs / peak) * 100);
      return `<div class="rfp-bar" title="${d.key}"><i style="height:${Math.max(h, d.workedMs ? 6 : 2)}%"></i><span>${d.key.slice(8)}</span></div>`;
    }).join('');
    const rows = S.sessions.slice(-30).reverse().map(s => `<li class="rfp-log">
        <span class="rfp-log-score" data-score="${Math.round((s.score || 0) / 20)}">${s.score}</span>
        <div><strong>${esc(s.intention || 'Focus round')}</strong>
          <small>${new Date(s.endedAt).toLocaleString()} · ${fmtMin(s.workedMs)} · ${s.distractions} distraction${s.distractions === 1 ? '' : 's'}</small>
          ${s.reflection ? `<em>${esc(s.reflection)}</em>` : ''}</div>
      </li>`).join('');
    const total = S.sessions.reduce((n, s) => n + (s.workedMs || 0), 0);
    return `<section class="rfp-card">
        <h3>Last 14 days</h3>
        <div class="rfp-chart">${bars}</div>
        <p class="rfp-hero-note">${fmtMin(total)} focused in ${S.sessions.length} round${S.sessions.length === 1 ? '' : 's'} · streak ${streakDays()} day${streakDays() === 1 ? '' : 's'}</p>
      </section>
      <section class="rfp-card">
        <h3>Session log</h3>
        <ul class="rfp-logs">${rows || '<li class="rfp-empty">Finished rounds land here with their intention, score and reflection.</li>'}</ul>
      </section>`;
  }

  function renderFinishSheet() {
    const done = pendingFinish;
    if (!done) return '';
    return `<div class="rfp-sheet" role="dialog" aria-label="Round finished">
      <div class="rfp-sheet-card">
        <span class="rfp-score-badge">${done.score}<small>score</small></span>
        <h3>${done.completed ? 'Round complete' : 'Round ended early'}</h3>
        <p>${fmtMin(done.workedMs)} focused${done.distractions ? ' · ' + done.distractions + ' distraction' + (done.distractions === 1 ? '' : 's') : ''}</p>
        <label class="rfp-field"><span>What got done?</span>
          <textarea rows="3" maxlength="400" data-rfp-reflection placeholder="One line is enough">${esc(done.reflection || '')}</textarea></label>
        <div class="rfp-sheet-actions">
          <button type="button" class="rfp-btn" data-rfp-discard="1">Skip</button>
          <button type="button" class="rfp-btn primary" data-rfp-save-reflect="1">${icon('check')}<span>Save</span></button>
        </div>
      </div>
    </div>`;
  }

  function render() {
    const tab = S.tab;
    root.innerHTML = `<header class="rfp-top">
        <button type="button" class="rfp-back" data-rfp-back="1" aria-label="Back">${icon('back')}</button>
        <div class="rfp-title"><p>RE-FOCUS PRO</p><h2>${tab === 'history' ? 'Progress' : 'Deep work'}</h2></div>
        <button type="button" class="rfp-link" data-rfp-classic="1">Re-Focus</button>
      </header>
      <div class="rfp-scroll">${tab === 'history' ? renderHistory() : renderFocus()}</div>
      <nav class="rfp-tabs" aria-label="Re-Focus Pro sections">
        <button type="button" class="${tab === 'focus' ? 'on' : ''}" data-rfp-tab="focus">${icon('gauge')}<span>Focus</span></button>
        <button type="button" class="${tab === 'history' ? 'on' : ''}" data-rfp-tab="history">${icon('clock')}<span>Progress</span></button>
      </nav>
      ${renderFinishSheet()}`;
    stopTicker();
    if (S.active) startTicker();
  }

  // ------------------------------------------------------------------ ticker
  function startTicker() {
    if (ticker) return;
    ticker = setInterval(tick, 500);
  }
  function stopTicker() {
    if (ticker) clearInterval(ticker);
    ticker = 0;
  }
  function tick() {
    const a = S.active;
    if (!a) { stopTicker(); return; }
    const now = Date.now();
    if (a.pausedAt) return;
    if (now >= a.phaseEndsAt) {
      if (a.phase === 'work') {
        if (a.round >= a.rounds) { finishRound('complete'); return; }
        a.round += 1;
        startBreak();
        return;
      }
      // Break over: next work round.
      a.phase = 'work';
      a.phaseEndsAt = now + a.workMs;
      a.pausedTotal = 0;
      save();
      render();
      return;
    }
    paintTimer();
  }

  /* Cheap per-tick repaint: only the numbers move, so the DOM is not rebuilt
     five times a second (that used to kill the keyboard and scroll position). */
  function paintTimer() {
    const a = S.active;
    if (!a) return;
    const hero = root.querySelector('.rfp-ring-copy strong');
    const sub = root.querySelector('.rfp-ring-copy small');
    const fill = root.querySelector('.rfp-ring-fill');
    if (!hero || !fill) return;
    hero.textContent = fmtClock(remaining(a, Date.now()));
    if (sub) sub.textContent = a.phase === 'work' ? 'left in this round' : 'until the break ends';
    const r = 76, c = 2 * Math.PI * r;
    fill.setAttribute('stroke-dashoffset', (c * (1 - progress(a, Date.now()))).toFixed(1));
  }

  // ----------------------------------------------------------------- events
  root.addEventListener('click', e => {
    const t = e.target.closest('[data-rfp-back],[data-rfp-tab],[data-rfp-preset],[data-rfp-start],[data-rfp-pause],[data-rfp-finish],[data-rfp-stop],[data-rfp-distract],[data-rfp-classic],[data-rfp-discard],[data-rfp-save-reflect]');
    if (!t) return;
    if (t.dataset.rfpBack) { close(); window.ShytphoneNavigateBack?.(); return; }
    if (t.dataset.rfpTab) { S.tab = t.dataset.rfpTab; save(); render(); return; }
    if (t.dataset.rfpPreset) { S.preset = t.dataset.rfpPreset; save(); render(); return; }
    if (t.dataset.rfpStart) {
      const input = root.querySelector('[data-rfp-intention]');
      S.intention = input ? input.value : '';
      beginRound(presetOf({ preset: S.preset }), S.intention);
      return;
    }
    if (t.dataset.rfpPause) {
      const a = S.active;
      if (!a) return;
      if (a.pausedAt) {
        const pausedFor = Date.now() - a.pausedAt;
        a.pausedTotal = (a.pausedTotal || 0) + pausedFor;
        a.phaseEndsAt += pausedFor;
        a.pausedAt = 0;
      } else {
        a.pausedAt = Date.now();
      }
      save(); render(); return;
    }
    if (t.dataset.rfpFinish) { finishRound('complete'); return; }
    if (t.dataset.rfpStop) { finishRound('stop'); return; }
    if (t.dataset.rfpDistract) {
      if (!S.active) return;
      S.active.distractions = (S.active.distractions || 0) + 1;
      save(); render(); return;
    }
    if (t.dataset.rfpClassic) { window.ShytphoneOpenApp?.('refocus'); return; }
    if (t.dataset.rfpDiscard) { pendingFinish = null; render(); return; }
    if (t.dataset.rfpSaveReflect) {
      const box = root.querySelector('[data-rfp-reflection]');
      const text = (box ? box.value : '').trim().slice(0, 400);
      if (pendingFinish) {
        const row = S.sessions.find(s => s.id === pendingFinish.id);
        if (row) { row.reflection = text; S.lastReflection = text; }
      }
      pendingFinish = null;
      save(); render(); return;
    }
  });

  root.addEventListener('input', e => {
    const goal = e.target.closest('[data-rfp-goal]');
    if (goal) {
      S.goalMin = clamp(Number(goal.value) || 120, 15, 480);
      save();
      const label = root.querySelector('.rfp-goalrow strong');
      if (label) label.textContent = fmtMin(S.goalMin * MIN);
      const copy = root.querySelector('.rfp-ring-copy small');
      if (copy && !S.active) copy.textContent = 'of ' + fmtMin(S.goalMin * MIN) + ' goal';
      const fill = root.querySelector('.rfp-ring-fill');
      if (fill && !S.active) {
        const r = 76, c = 2 * Math.PI * r;
        const today = dayStats(dayKey(Date.now()));
        fill.setAttribute('stroke-dashoffset', (c * (1 - clamp(today.workedMs / (S.goalMin * MIN), 0, 1))).toFixed(1));
      }
      return;
    }
    const intention = e.target.closest('[data-rfp-intention]');
    if (intention) { S.intention = intention.value.slice(0, 160); save(); }
  });

  // A round that expired while the app was closed is settled on return.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || root.classList.contains('hidden')) return;
    settleIfExpired();
  });

  function settleIfExpired() {
    const a = S.active;
    if (!a) return;
    if (!a.pausedAt && Date.now() >= a.phaseEndsAt && a.phase === 'work' && a.round >= a.rounds) finishRound('complete');
    else render();
  }

  let current = false;
  function open() {
    current = true;
    settleIfExpired();
    render();
  }
  function close() {
    current = false;
    stopTicker();
    save();
  }
  function back() {
    if (pendingFinish) { pendingFinish = null; render(); return true; }
    if (S.tab !== 'focus') { S.tab = 'focus'; save(); render(); return true; }
    return false;
  }

  window.RefocusPro = {
    open, close, back,
    refresh: () => { if (current) render(); },
    _test: { fmtClock, fmtMin, scoreRound, dayStats: () => dayStats(dayKey(Date.now())), last14, streakDays, PRESETS, defaults, state: () => S, key: KEY, progress, remaining }
  };
})();
