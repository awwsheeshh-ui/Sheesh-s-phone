// Sheesh's Lyf: the screens. The day sits under a sky that follows the clock,
// and every habit is a plant that grows each day it is looked after.
(() => {
  'use strict';
  const C = window.SheeshCore, view = document.getElementById('sheeshLyfView');
  if (!C || !view) return;
  const tg = window.Telegram?.WebApp;
  const {ymd, at, addDays, uid} = C;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const COLORS = ['#E8487C', '#FFAE1F', '#7A5CFF', '#2F86E0', '#F26B3A', '#12A594'];
  const PLANTS = ['Tulip', 'Daisy', 'Cactus', 'Fern', 'Bluebell'];
  const MOODS = [['😞', 'Rough'], ['😕', 'Low'], ['😐', 'Okay'], ['🙂', 'Good'], ['😄', 'Great']];
  const MOOD_COLORS = ['#C9CEE8', '#B9B2F2', '#A9D8F5', '#BDEBC9', '#FFE08A'];
  const WEEK = ['S', 'M', 'T', 'W', 'T', 'F', 'S'], DAYNAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const ICONS = {
    today: 'M12 4v2M12 18v2M4 12h2M18 12h2M6.3 6.3l1.4 1.4M16.3 16.3l1.4 1.4M17.7 6.3l-1.4 1.4M7.7 16.3l-1.4 1.4M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z',
    garden: 'M12 21v-9M12 12c0-4-3-6-7-6 0 4 3 6 7 6zM12 14c0-4 3-6 7-6 0 4-3 6-7 6zM7 21h10',
    goals: 'M6 21V4M6 5h11l-2.5 3.5L17 12H6', focus: 'M12 5a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 9v4l3 2M9 2h6',
    diary: 'M6 3h12v18H6zM9 8h6M9 12h6M9 16h3', gear: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.2 2.2M16.2 16.2l2.2 2.2M18.4 5.6l-2.2 2.2M7.8 16.2l-2.2 2.2',
    back: 'M15 5l-7 7 7 7', plus: 'M12 5v14M5 12h14', check: 'M5 12.5l4.5 4.5L19 7.5', play: 'M8 5l11 7-11 7z', close: 'M6 6l12 12M18 6L6 18', left: 'M14 6l-6 6 6 6', right: 'M10 6l6 6-6 6',
  };
  const icon = n => `<svg viewBox="0 0 24 24" class="sl-ic" aria-hidden="true"><path d="${ICONS[n]}"/></svg>`;

  // ---- plants --------------------------------------------------------------
  function plant(h, stage, droop) {
    const c = /^#[0-9a-f]{6}$/i.test(h.color) ? h.color : COLORS[0], k = (Number(h.plant) || 0) % 5;
    const green = droop ? '#8C9A5B' : '#1E9E6A', dark = droop ? '#6F7C45' : '#137A50';
    const leaf = (x, y, dir, s = 1) => `<path d="M${x} ${y}q${dir * 13 * s} ${-3 * s} ${dir * 15 * s} ${-13 * s}q${-dir * 12 * s} ${-1 * s} ${-dir * 15 * s} ${13 * s}z" fill="${green}"/>`;
    const heads = [
      (x, y) => `<path d="M${x - 9} ${y - 10}q0 15 9 15t9-15l-5 5-4-8-4 8z" fill="${c}"/>`,
      (x, y) => [0, 45, 90, 135, 180, 225, 270, 315].map(a => `<ellipse cx="${x}" cy="${y - 7}" rx="3.6" ry="7" fill="${c}" transform="rotate(${a} ${x} ${y})"/>`).join('') + `<circle cx="${x}" cy="${y}" r="4.5" fill="#FFF2B8"/>`,
      (x, y) => [0, 72, 144, 216, 288].map(a => `<circle cx="${x}" cy="${y - 4}" r="3.8" fill="${c}" transform="rotate(${a} ${x} ${y})"/>`).join('') + `<circle cx="${x}" cy="${y}" r="2.6" fill="#FFF2B8"/>`,
      (x, y) => `<circle cx="${x}" cy="${y}" r="5" fill="${c}"/><circle cx="${x - 7}" cy="${y + 7}" r="3.5" fill="${c}"/><circle cx="${x + 7}" cy="${y + 5}" r="3.5" fill="${c}"/>`,
      (x, y) => `<path d="M${x - 7} ${y + 6}q0-14 7-14t7 14l-3.5-2.5-3.5 3-3.5-3z" fill="${c}"/>`,
    ];
    let body = '';
    if (stage === 0) body = `<ellipse cx="32" cy="56" rx="5" ry="3.5" fill="${c}"/>`;
    else if (k === 2) {
      const top = [0, 46, 36, 30, 26, 22][stage];
      body = `<rect x="25" y="${top}" width="14" height="${60 - top}" rx="7" fill="${green}"/><path d="M32 ${top + 5}V56" stroke="${dark}" stroke-width="1.4" stroke-dasharray="2 3"/>`;
      if (stage >= 2) body += `<path d="M25 49h-5q-4 0-4-4v-7" stroke="${green}" stroke-width="6" fill="none" stroke-linecap="round"/>`;
      if (stage >= 3) body += `<path d="M39 44h5q4 0 4-4v-8" stroke="${green}" stroke-width="6" fill="none" stroke-linecap="round"/>`;
      if (stage === 3) body += `<circle cx="32" cy="${top}" r="4" fill="${c}"/>`;
      if (stage >= 4) body += heads[2](32, top - 2);
      if (stage === 5) body += heads[2](16, 36) + heads[2](48, 30);
    } else {
      const top = [0, 46, 36, 28, 22, 18][stage];
      body = `<path d="M32 60Q${droop ? 31 : 30} ${(top + 60) / 2} ${droop ? 39 : 32} ${droop ? top + 7 : top}" stroke="${dark}" stroke-width="3" fill="none" stroke-linecap="round"/>` + leaf(32, 52, -1, .8) + leaf(32, 50, 1, .8);
      if (stage >= 2) body += leaf(31, 43, -1) + leaf(31, 40, 1);
      if (k === 3) { if (stage >= 3) body += leaf(31, 33, -1, .9) + leaf(32, 30, 1, .9); if (stage >= 4) body += leaf(32, 23, -1, .7) + leaf(32, 22, 1, .7) + heads[3](droop ? 39 : 32, droop ? top + 7 : top); }
      else {
        const hx = droop ? 39 : 32, hy = droop ? top + 8 : top;
        if (stage === 3) body += `<ellipse cx="${hx}" cy="${hy}" rx="4.5" ry="6" fill="${c}"/>`;
        if (stage >= 4) body += heads[k](hx, hy);
        if (stage === 5) body += `<path d="M31 46Q20 40 18 32M33 44Q44 40 47 30" stroke="${dark}" stroke-width="2" fill="none"/><g transform="translate(18 31) scale(.65)">${heads[k](0, 0)}</g><g transform="translate(47 29) scale(.65)">${heads[k](0, 0)}</g>`;
      }
    }
    return `<svg viewBox="0 0 64 80" class="sl-plant" aria-hidden="true">${body}<path d="M16 59h32l-4 18q-1 3-4 3H24q-3 0-4-3z" fill="#C4613F"/><rect x="13" y="57" width="38" height="7" rx="3.5" fill="#E07A52"/></svg>`;
  }
  const plantFor = (h, today = ymd()) => plant(h, C.growth(h).stage, C.thirsty(h, today));

  // ---- state ----------------------------------------------------------------
  const S = {open: false, tab: 'today', detail: null, month: ymd().slice(0, 7), day: ymd(), sheet: null, poured: null, tick: null};
  view.innerHTML = '<div class="sl-app"><header class="sl-top"></header><main class="sl-main"></main><button type="button" class="sl-fab" data-a="add" aria-label="Add">' + icon('plus') + '</button><nav class="sl-tabs" aria-label="Sheesh\'s Lyf sections"></nav><div class="sl-sheetwrap"></div><div class="sl-toast" role="status"></div></div>';
  const $ = s => view.querySelector(s);
  const top = $('.sl-top'), main = $('.sl-main'), tabs = $('.sl-tabs'), wrap = $('.sl-sheetwrap'), toastEl = $('.sl-toast'), fab = $('.sl-fab');

  const name = () => C.get('cfg')?.name || 'Sheesh';
  const habits = () => C.list('h').sort((a, b) => (a.order || 0) - (b.order || 0) || a.id.localeCompare(b.id));
  const goals = () => C.list('g').sort((a, b) => (a.done - b.done) || String(a.due || '9').localeCompare(String(b.due || '9')));
  const tasks = () => C.list('t').sort((a, b) => String(a.time || '99').localeCompare(String(b.time || '99')) || a.id.localeCompare(b.id));
  const dayNote = date => C.get('d:' + date) || {id: 'd:' + date, k: 'd', date, mood: 0, note: ''};
  const nice = (date, opts = {weekday: 'short', day: 'numeric', month: 'short'}) => at(date).toLocaleDateString('en-GB', opts);
  const clock = t => { if (!t) return ''; const [h, m] = t.split(':').map(Number); return ((h + 11) % 12 + 1) + ':' + String(m).padStart(2, '0') + (h < 12 ? ' am' : ' pm'); };
  const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
  const buzz = () => { try { tg?.HapticFeedback?.impactOccurred('light'); } catch (_) {} };
  let toastTimer;
  function toast(text) { toastEl.textContent = text; toastEl.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => toastEl.classList.remove('on'), 2600); }

  function skyOf(date = new Date()) {
    const h = date.getHours() + date.getMinutes() / 60;
    const phase = h >= 5 && h < 9 ? 'dawn' : h >= 9 && h < 17 ? 'day' : h >= 17 && h < 20 ? 'dusk' : 'night';
    const night = phase === 'night';
    // The sun crosses from 5 am to 8 pm; the moon takes the rest.
    const p = night ? (((h - 20 + 24) % 24) / 9) : (h - 5) / 15;
    return {phase, night, x: 8 + p * 84, y: 52 - Math.sin(Math.PI * p) * 38, hello: h < 5 ? 'Still up' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : h < 22 ? 'Good evening' : 'Good night'};
  }

  // ---- today ----------------------------------------------------------------
  function pot(h, today) {
    const value = C.logValue(h.id, today), goal = C.target(h), full = value >= goal;
    return `<button type="button" class="sl-pot ${full ? 'full' : ''} ${S.poured === h.id ? 'poured' : ''}" data-a="water" data-v="${esc(h.id)}" aria-label="${esc(h.title)}, ${value} of ${goal}. ${full ? 'Done today' : 'Tap to water'}">${plantFor(h, today)}<span>${esc(h.title)}</span><small>${full ? 'Done' : goal > 1 ? value + ' / ' + goal + ' ' + esc(h.unit || '') : C.thirsty(h, today) ? 'Thirsty' : 'Tap to water'}</small></button>`;
  }
  function taskRow(t, showDate) {
    const g = t.goal && C.get(t.goal);
    return `<li class="sl-task ${t.done ? 'done' : ''}"><button type="button" class="sl-check" data-a="toggle" data-v="${esc(t.id)}" aria-pressed="${!!t.done}" aria-label="${t.done ? 'Mark not done' : 'Mark done'}: ${esc(t.title)}">${icon('check')}</button><button type="button" class="sl-taskbody" data-a="edittask" data-v="${esc(t.id)}"><b>${esc(t.title)}</b><small>${[showDate && t.date ? nice(t.date) : '', clock(t.time), t.minutes ? t.minutes + ' min' : '', g ? esc(g.title) : ''].filter(Boolean).map(x => `<i>${x}</i>`).join('')}</small></button>${t.done ? '' : `<button type="button" class="sl-mini" data-a="focustask" data-v="${esc(t.id)}" aria-label="Focus on ${esc(t.title)}">${icon('play')}</button>`}</li>`;
  }
  function todayScreen() {
    const today = ymd(), sky = skyOf(), due = habits().filter(h => C.scheduled(h, today)), watered = due.filter(h => C.done(h, today)).length;
    const mine = tasks().filter(t => t.date === today), late = tasks().filter(t => t.date && t.date < today && !t.done), later = tasks().filter(t => !t.done && (!t.date || t.date > today)).sort((a, b) => String(a.date || '9').localeCompare(String(b.date || '9')));
    const now = new Date(), hm = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
    let marked = false;
    const thread = mine.map(t => { let mark = ''; if (!marked && (!t.time || t.time >= hm) && mine.some(x => x.time)) { marked = true; mark = `<li class="sl-now"><span>Now, ${clock(hm)}</span></li>`; } return mark + taskRow(t); }).join('') + (!marked && mine.some(x => x.time) ? `<li class="sl-now"><span>Now, ${clock(hm)}</span></li>` : '');
    const note = dayNote(today);
    const line = !habits().length ? 'Your garden is waiting for its first seed.' : !due.length ? 'No plants need water today.' : watered === due.length ? 'Every plant is watered. Lovely.' : `${watered} of ${due.length} plants watered`;
    return `<section class="sl-sky ${sky.phase}"><div class="sl-orb ${sky.night ? 'moon' : 'sun'}" style="left:${sky.x.toFixed(1)}%;top:${sky.y.toFixed(1)}%"></div>${sky.night ? '<div class="sl-stars"></div>' : '<div class="sl-cloud a"></div><div class="sl-cloud b"></div>'}
      <div class="sl-hello"><h1>${sky.hello},<br>${esc(name())}</h1><p>${line}</p></div>
      <div class="sl-bed">${due.length ? due.map(h => pot(h, today)).join('') : '<button type="button" class="sl-seedcta" data-a="newhabit">Plant a habit</button>'}</div></section>
    <section class="sl-block"><div class="sl-head"><h2>Your day</h2><button type="button" class="sl-link" data-a="newtask">Add task</button></div>
      ${mine.length ? `<ul class="sl-list">${thread}</ul>` : '<p class="sl-empty">Nothing planned yet. Add one thing that would make today count.</p>'}
      ${late.length ? `<div class="sl-head sub"><h3>Left from earlier</h3><button type="button" class="sl-link" data-a="carry">Move all to today</button></div><ul class="sl-list">${late.map(t => taskRow(t, true)).join('')}</ul>` : ''}
      ${later.length ? `<details class="sl-later"><summary>Coming up (${later.length})</summary><ul class="sl-list">${later.map(t => taskRow(t, true)).join('')}</ul></details>` : ''}</section>
    <section class="sl-block"><div class="sl-head"><h2>How is today going?</h2></div>${moodPicker(note)}<input class="sl-line" data-note="${today}" maxlength="2000" placeholder="One line for your diary" value="${esc(note.note)}" aria-label="Diary note for today"></section>`;
  }
  const moodPicker = note => `<div class="sl-moods">${MOODS.map(([face, label], i) => `<button type="button" data-a="mood" data-v="${note.date}:${i + 1}" class="${note.mood === i + 1 ? 'on' : ''}" style="--m:${MOOD_COLORS[i]}" aria-pressed="${note.mood === i + 1}"><span>${face}</span><small>${label}</small></button>`).join('')}</div>`;

  // ---- garden ---------------------------------------------------------------
  const daysLabel = h => !h.days?.length || h.days.length === 7 ? 'Every day' : h.days.join() === '1,2,3,4,5' ? 'Weekdays' : [...h.days].sort().map(d => DAYNAMES[d].slice(0, 3)).join(', ');
  function gardenScreen() {
    const all = habits();
    if (!all.length) return `<section class="sl-block sl-hollow">${plant({plant: 1, color: COLORS[0]}, 4)}<h2>Plant your first habit</h2><p>Water it on the days you keep it up. It sprouts after one day and blooms after fourteen.</p><button type="button" class="sl-primary" data-a="newhabit">Plant a habit</button></section>`;
    return `<section class="sl-plots">${all.map(h => { const g = C.growth(h), s = C.streak(h); return `<button type="button" class="sl-plot" data-a="open" data-v="${esc(h.id)}" style="--c:${esc(h.color)}">${plantFor(h)}<b>${esc(h.title)}</b><small>${g.name}</small><small>${s ? plural(s, 'day') + ' in a row' : daysLabel(h)}</small></button>`; }).join('')}<button type="button" class="sl-plot add" data-a="newhabit">${icon('plus')}<b>New habit</b></button></section>`;
  }
  function calendar(month, cell) {
    const [y, m] = month.split('-').map(Number), first = new Date(y, m - 1, 1), count = new Date(y, m, 0).getDate();
    let out = WEEK.map(d => `<span class="sl-dow">${d}</span>`).join('') + '<span></span>'.repeat(first.getDay());
    for (let d = 1; d <= count; d++) out += cell(month + '-' + String(d).padStart(2, '0'), d);
    return `<div class="sl-monthhead"><button type="button" data-a="month" data-v="-1" aria-label="Previous month">${icon('left')}</button><b>${first.toLocaleDateString('en-GB', {month: 'long', year: 'numeric'})}</b><button type="button" data-a="month" data-v="1" aria-label="Next month" ${month >= ymd().slice(0, 7) ? 'disabled' : ''}>${icon('right')}</button></div><div class="sl-cal">${out}</div>`;
  }
  function habitScreen(h) {
    const today = ymd(), g = C.growth(h), value = C.logValue(h.id, today), goal = C.target(h), linked = h.goal && C.get(h.goal);
    return `<section class="sl-hero" style="--c:${esc(h.color)}">${plantFor(h)}<h1>${esc(h.title)}</h1><p>${g.name}${g.next ? `, ${plural(g.next.left, 'day')} to ${g.next.name.toLowerCase()}` : ''}${C.thirsty(h) ? '. It is thirsty.' : ''}</p>
      <p class="sl-meta">${daysLabel(h)}${goal > 1 ? ', ' + goal + ' ' + esc(h.unit || 'times') : ''}${linked ? ', for ' + esc(linked.title) : ''}</p>
      ${goal > 1 ? `<div class="sl-stepper"><button type="button" data-a="less" data-v="${esc(h.id)}" aria-label="One less">−</button><b>${value}<small> of ${goal}</small></b><button type="button" data-a="water" data-v="${esc(h.id)}" aria-label="One more">+</button></div>` : `<button type="button" class="sl-primary" data-a="${value ? 'less' : 'water'}" data-v="${esc(h.id)}">${value ? 'Undo today' : 'Water for today'}</button>`}</section>
    <section class="sl-block"><dl class="sl-stats"><div><dt>In a row</dt><dd>${C.streak(h)}</dd></div><div><dt>Best run</dt><dd>${C.bestStreak(h)}</dd></div><div><dt>Days kept</dt><dd>${g.days}</dd></div></dl></section>
    <section class="sl-block">${calendar(S.month, (date, d) => { const full = C.done(h, date), some = C.logValue(h.id, date) > 0; return `<button type="button" data-a="backfill" data-v="${date}" class="sl-day ${full ? 'full' : some ? 'some' : ''} ${C.scheduled(h, date) ? '' : 'off'} ${date === today ? 'today' : ''}" ${date > today ? 'disabled' : ''} style="--c:${esc(h.color)}" aria-pressed="${full}" aria-label="${nice(date)}">${d}</button>`; })}<p class="sl-hint">Tap a past day to fill it in or clear it.</p></section>
    <section class="sl-block sl-row"><button type="button" class="sl-secondary" data-a="edithabit" data-v="${esc(h.id)}">Edit habit</button><button type="button" class="sl-danger" data-a="delete" data-v="${esc(h.id)}">Remove plant</button></section>`;
  }

  // ---- goals ----------------------------------------------------------------
  function progress(g) { const n = g.steps?.length || 0, d = g.steps?.filter(s => s.done).length || 0; return {n, d, pct: g.done ? 100 : n ? Math.round(d / n * 100) : 0}; }
  function dueText(g) { if (g.done) return 'Reached'; if (!g.due) return 'No date set'; const n = Math.round((at(g.due) - at(ymd())) / 864e5); return n === 0 ? 'Due today' : n > 0 ? plural(n, 'day') + ' left' : plural(-n, 'day') + ' past the date'; }
  function trail(g) { const p = progress(g); return `<div class="sl-trail" role="img" aria-label="${p.pct}% of the way">${g.steps?.length && g.steps.length <= 14 ? g.steps.map(s => `<i class="${s.done || g.done ? 'on' : ''}"></i>`).join('') : `<span style="width:${p.pct}%"></span>`}<em>⚑</em></div>`; }
  function goalsScreen() {
    const all = goals();
    if (!all.length) return '<section class="sl-block sl-hollow"><div class="sl-flag">⚑</div><h2>Pick somewhere to get to</h2><p>Name a goal, break it into steps, and tick them off one at a time.</p><button type="button" class="sl-primary" data-a="newgoal">New goal</button></section>';
    return `<section class="sl-block">${all.map(g => `<button type="button" class="sl-goal ${g.done ? 'done' : ''}" data-a="open" data-v="${esc(g.id)}"><b>${esc(g.title)}</b><small>${dueText(g)}${g.steps?.length ? `, ${progress(g).d} of ${plural(g.steps.length, 'step')}` : ''}</small>${trail(g)}</button>`).join('')}<button type="button" class="sl-secondary wide" data-a="newgoal">New goal</button></section>`;
  }
  function goalScreen(g) {
    const linkedH = habits().filter(h => h.goal === g.id), linkedT = tasks().filter(t => t.goal === g.id);
    return `<section class="sl-block"><h1 class="sl-title">${esc(g.title)}</h1><p class="sl-meta">${dueText(g)}${g.due ? ', ' + nice(g.due, {day: 'numeric', month: 'long', year: 'numeric'}) : ''}</p>${g.why ? `<blockquote class="sl-why">${esc(g.why)}</blockquote>` : ''}${trail(g)}</section>
    <section class="sl-block"><div class="sl-head"><h2>Steps</h2></div><ul class="sl-list">${(g.steps || []).map(s => `<li class="sl-task ${s.done ? 'done' : ''}"><button type="button" class="sl-check" data-a="step" data-v="${esc(s.id)}" aria-pressed="${!!s.done}" aria-label="Toggle ${esc(s.title)}">${icon('check')}</button><div class="sl-taskbody"><b>${esc(s.title)}</b></div><button type="button" class="sl-mini quiet" data-a="dropstep" data-v="${esc(s.id)}" aria-label="Remove step ${esc(s.title)}">${icon('close')}</button></li>`).join('')}</ul>
      <form class="sl-addstep"><input class="sl-line" name="step" maxlength="120" placeholder="Next step" aria-label="Next step"><button class="sl-secondary">Add</button></form></section>
    ${linkedH.length || linkedT.length ? `<section class="sl-block"><div class="sl-head"><h2>Working towards it</h2></div>${linkedH.length ? `<div class="sl-chips">${linkedH.map(h => `<button type="button" data-a="open" data-v="${esc(h.id)}">${esc(h.title)}</button>`).join('')}</div>` : ''}<ul class="sl-list">${linkedT.map(t => taskRow(t, true)).join('')}</ul></section>` : ''}
    <section class="sl-block sl-row"><button type="button" class="sl-primary" data-a="reach">${g.done ? 'Reopen goal' : 'Mark as reached'}</button><button type="button" class="sl-secondary" data-a="editgoal" data-v="${esc(g.id)}">Edit</button><button type="button" class="sl-danger" data-a="delete" data-v="${esc(g.id)}">Delete</button></section>`;
  }

  // ---- focus ----------------------------------------------------------------
  let pick = {min: 25, task: ''};
  const timer = () => C.disk.json(C.TIMER, null);
  function finishDue() {
    const t = timer(); if (!t || Date.now() < t.end) return;
    C.disk.del(C.TIMER);
    C.put({id: 'f:' + t.id, k: 'f', date: ymd(new Date(t.end)), min: t.min, title: t.title, at: t.end});
    try { tg?.HapticFeedback?.notificationOccurred('success'); } catch (_) {}
    toast(`Focus done: ${t.min} minutes`);
  }
  const left = t => { const s = Math.max(0, Math.ceil((t.end - Date.now()) / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  function focusScreen() {
    const t = timer(), today = ymd(), sessions = C.list('f').filter(f => f.date === today).sort((a, b) => b.at - a.at), total = sessions.reduce((n, f) => n + f.min, 0);
    if (t) { const gone = Math.min(1, 1 - (t.end - Date.now()) / (t.min * 60000)); return `<section class="sl-sunset" style="--p:${gone.toFixed(4)}"><div class="sl-setting"></div><div class="sl-sea"></div><div class="sl-count"><b>${left(t)}</b><p>${esc(t.title || 'Focusing')}</p><button type="button" class="sl-secondary" data-a="stopfocus">Stop early</button></div></section>`; }
    const open = tasks().filter(x => !x.done);
    return `<section class="sl-block sl-focus"><h2>How long until sunset?</h2><div class="sl-durations">${[15, 25, 45, 60].map(m => `<button type="button" data-a="minutes" data-v="${m}" class="${pick.min === m ? 'on' : ''}"><b>${m}</b><small>min</small></button>`).join('')}</div>
      <label class="sl-field">Or set your own<input type="number" inputmode="numeric" min="1" max="240" data-custom value="${pick.min}"></label>
      <label class="sl-field">Working on<select data-focustask><option value="">Nothing in particular</option>${open.map(x => `<option value="${esc(x.id)}" ${pick.task === x.id ? 'selected' : ''}>${esc(x.title)}</option>`).join('')}</select></label>
      <button type="button" class="sl-primary wide" data-a="startfocus">Start focus</button></section>
    <section class="sl-block"><div class="sl-head"><h2>Today</h2><span>${total} min</span></div>${sessions.length ? `<ul class="sl-list">${sessions.map(f => `<li class="sl-session"><b>${esc(f.title || 'Focus')}</b><span>${f.min} min</span></li>`).join('')}</ul>` : '<p class="sl-empty">No focus sessions yet today.</p>'}</section>`;
  }

  // ---- diary ----------------------------------------------------------------
  function dayScore(date) { const due = habits().filter(h => C.scheduled(h, date)); return due.length ? due.filter(h => C.done(h, date)).length / due.length : 0; }
  function keepsakes() {
    const all = habits(), best = Math.max(0, ...all.map(h => C.bestStreak(h))), stage = Math.max(0, ...all.map(h => C.growth(h).stage));
    const doneTasks = C.list('t').filter(t => t.done).length, minutes = C.list('f').reduce((n, f) => n + f.min, 0), entries = C.list('d').filter(d => d.mood || d.note).length;
    return [['💧', 'First drop', 'Water a plant once', stage >= 1], ['🌱', 'Week strong', 'Keep a habit 7 times in a row', best >= 7], ['🌸', 'In bloom', 'Grow one plant to bloom', stage >= 4], ['🌳', 'Deep roots', 'Keep a habit 30 times in a row', best >= 30], ['✅', 'Ten done', 'Finish 10 tasks', doneTasks >= 10], ['⚑', 'Arrived', 'Reach a goal', C.list('g').some(g => g.done)], ['🌅', 'Five suns', 'Focus for 300 minutes', minutes >= 300], ['📔', 'Fortnight', 'Write about 14 days', entries >= 14]];
  }
  function diaryScreen() {
    const today = ymd(), week = Array.from({length: 7}, (_, i) => addDays(today, i - 6)), note = dayNote(S.day);
    const kept = habits().filter(h => C.done(h, S.day)), finished = tasks().filter(t => t.date === S.day && t.done), minutes = C.list('f').filter(f => f.date === S.day).reduce((n, f) => n + f.min, 0), marks = keepsakes();
    return `<section class="sl-block"><div class="sl-head"><h2>Last seven days</h2></div><div class="sl-bars">${week.map(d => `<div><span style="height:${Math.max(4, dayScore(d) * 100)}%"></span><small>${WEEK[at(d).getDay()]}</small></div>`).join('')}</div><p class="sl-hint">Bar height is the share of that day's habits you kept.</p></section>
    <section class="sl-block">${calendar(S.month, (date, d) => { const n = C.get('d:' + date); return `<button type="button" data-a="pickday" data-v="${date}" class="sl-day mood ${date === S.day ? 'picked' : ''} ${date === today ? 'today' : ''}" style="${n?.mood ? '--m:' + MOOD_COLORS[n.mood - 1] : ''}" ${date > today ? 'disabled' : ''} aria-label="${nice(date)}${n?.mood ? ', ' + MOODS[n.mood - 1][1] : ''}">${d}${n?.note ? '<i></i>' : ''}</button>`; })}</section>
    <section class="sl-block"><div class="sl-head"><h2>${S.day === today ? 'Today' : nice(S.day, {weekday: 'long', day: 'numeric', month: 'long'})}</h2></div>${moodPicker(note)}<textarea class="sl-line" rows="4" data-note="${S.day}" maxlength="2000" placeholder="What happened?" aria-label="Diary note">${esc(note.note)}</textarea>
      <p class="sl-meta">${[kept.length ? 'Kept ' + kept.map(h => esc(h.title)).join(', ') : '', finished.length ? plural(finished.length, 'task') + ' done' : '', minutes ? minutes + ' min of focus' : ''].filter(Boolean).join('. ') || 'Nothing logged for this day.'}</p></section>
    <section class="sl-block"><div class="sl-head"><h2>Keepsakes</h2><span>${marks.filter(m => m[3]).length} of ${marks.length}</span></div><ul class="sl-marks">${marks.map(([e, t, how, got]) => `<li class="${got ? 'got' : ''}"><span>${e}</span><div><b>${t}</b><small>${how}</small></div></li>`).join('')}</ul><button type="button" class="sl-secondary wide" data-a="postcard">Make a garden postcard</button></section>`;
  }
  function postcard() {
    const all = habits().slice(0, 8), mins = C.list('f').reduce((n, f) => n + f.min, 0), kept = habits().reduce((n, h) => n + C.growth(h).days, 0);
    const font = 'font-family="system-ui,sans-serif" font-weight="800"';
    const beds = all.map((h, i) => { const cols = Math.min(4, all.length), row = Math.floor(i / 4), x = (1080 - cols * 230) / 2 + (i % 4) * 230; return plantFor(h).replace('<svg ', `<svg x="${x}" y="${520 + row * 300}" width="230" height="288" `); }).join('');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3B3FA8"/><stop offset="1" stop-color="#FF9E7A"/></linearGradient></defs><rect width="1080" height="1350" fill="url(#s)"/><circle cx="850" cy="240" r="110" fill="#FFD36B"/><text x="80" y="200" font-size="76" fill="#fff" ${font}>${esc(name())}'s garden</text><text x="80" y="280" font-size="40" fill="#fff" ${font}>${nice(ymd(), {day: 'numeric', month: 'long', year: 'numeric'})}</text>${beds || ''}<rect y="1120" width="1080" height="230" fill="#17204D"/><text x="80" y="1230" font-size="46" fill="#fff" ${font}>${plural(kept, 'habit day')} kept</text><text x="80" y="1295" font-size="36" fill="#BFC6F0" ${font}>${mins} minutes of focus</text></svg>`;
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas'); canvas.width = 1080; canvas.height = 1350; canvas.getContext('2d').drawImage(img, 0, 0);
      const url = canvas.toDataURL('image/png');
      openSheet('Your postcard', `<img class="sl-card" src="${url}" alt="Postcard of your garden"><p class="sl-hint">If saving does not start, press and hold the picture.</p><a class="sl-primary wide" href="${url}" download="sheesh-garden.png">Save picture</a>`);
    };
    img.onerror = () => toast('Could not draw the postcard');
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  // ---- sheets ---------------------------------------------------------------
  function openSheet(title, body, onSubmit, onChange) {
    wrap.innerHTML = `<div class="sl-scrim" data-a="closesheet"></div><section class="sl-sheet" role="dialog" aria-label="${esc(title)}"><header><h2>${esc(title)}</h2><button type="button" class="sl-mini quiet" data-a="closesheet" aria-label="Close">${icon('close')}</button></header><div class="sl-sheetbody">${body}</div></section>`;
    S.sheet = {onSubmit, onChange};
  }
  const closeSheet = () => { wrap.innerHTML = ''; S.sheet = null; };
  const goalOptions = selected => `<label class="sl-field">Goal<select name="goal"><option value="">None</option>${goals().map(g => `<option value="${esc(g.id)}" ${selected === g.id ? 'selected' : ''}>${esc(g.title)}</option>`).join('')}</select></label>`;
  const field = (label, nameAttr, value, extra = '') => `<label class="sl-field">${label}<input name="${nameAttr}" value="${esc(value)}" ${extra}></label>`;

  function habitSheet(h) {
    const draft = h ? {...h} : {id: 'h:' + uid(), k: 'h', title: '', plant: habits().length % 5, color: COLORS[habits().length % COLORS.length], days: [], target: 1, unit: '', start: ymd(), order: Date.now(), goal: '', rumiReminderEnabled: true, rumiReminderTime: '20:00'};
    const preview = () => plant(draft, 4);
    openSheet(h ? 'Edit habit' : 'Plant a habit', `<form>${field('Habit', 'title', draft.title, 'maxlength="80" required placeholder="Read 20 pages"')}
      <div class="sl-preview">${preview()}</div>
      <fieldset><legend>Plant</legend><div class="sl-chips">${PLANTS.map((p, i) => `<button type="button" data-set="plant" data-v="${i}" class="${draft.plant === i ? 'on' : ''}">${p}</button>`).join('')}</div></fieldset>
      <fieldset><legend>Colour</legend><div class="sl-swatches">${COLORS.map(c => `<button type="button" data-set="color" data-v="${c}" class="${draft.color === c ? 'on' : ''}" style="--c:${c}" aria-label="Colour ${c}"></button>`).join('')}</div></fieldset>
      <fieldset><legend>Days</legend><div class="sl-week">${WEEK.map((d, i) => `<button type="button" data-set="days" data-v="${i}" class="${!draft.days.length || draft.days.includes(i) ? 'on' : ''}" aria-label="${DAYNAMES[i]}">${d}</button>`).join('')}</div></fieldset>
      <div class="sl-two">${field('Times a day', 'target', draft.target, 'type="number" inputmode="numeric" min="1" max="10000"')}${field('Counted in', 'unit', draft.unit, 'maxlength="16" placeholder="glasses"')}</div>
      <label class="sl-field"><span>Rumi reminder</span><input type="checkbox" name="rumiReminderEnabled" ${draft.rumiReminderEnabled !== false ? 'checked' : ''}></label>
      ${field('Rumi reminder time', 'rumiReminderTime', draft.rumiReminderTime || '20:00', 'type="time"')}
      ${goalOptions(draft.goal)}<button class="sl-primary wide">${h ? 'Save habit' : 'Plant it'}</button></form>`,
    f => {
      const title = f.get('title').trim(); if (!title) return;
      C.put({...draft, title, target: Math.min(10000, Math.max(1, Math.round(+f.get('target')) || 1)), unit: f.get('unit').trim(), goal: f.get('goal'), days: draft.days.length === 7 ? [] : draft.days, rumiReminderEnabled: !!f.get('rumiReminderEnabled'), rumiReminderTime: /^\d{2}:\d{2}$/.test(String(f.get('rumiReminderTime')||'')) ? String(f.get('rumiReminderTime')) : '20:00'});
      closeSheet(); toast(h ? 'Habit saved' : 'Planted'); render();
    },
    (key, v, button) => {
      if (key === 'days') {
        const set = new Set(draft.days.length ? draft.days : [0, 1, 2, 3, 4, 5, 6]), d = +v;
        if (set.has(d)) { if (set.size > 1) set.delete(d); } else set.add(d);
        draft.days = [...set].sort(); button.classList.toggle('on', set.has(d)); return;
      }
      draft[key] = key === 'plant' ? +v : v;
      button.parentElement.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === button));
      wrap.querySelector('.sl-preview').innerHTML = preview();
    });
  }
  function taskSheet(t, goalId = '') {
    const draft = t || {id: 't:' + uid(), k: 't', title: '', date: ymd(), time: '', minutes: 0, goal: goalId, done: false};
    openSheet(t ? 'Edit task' : 'New task', `<form>${field('Task', 'title', draft.title, 'maxlength="140" required placeholder="Revise one chapter"')}
      <div class="sl-two">${field('Day', 'date', draft.date, 'type="date"')}${field('Time', 'time', draft.time, 'type="time"')}</div>
      ${field('Minutes it needs', 'minutes', draft.minutes || '', 'type="number" inputmode="numeric" min="0" max="1440"')}${goalOptions(draft.goal)}
      <button class="sl-primary wide">${t ? 'Save task' : 'Add task'}</button>${t ? `<button type="button" class="sl-danger wide" data-a="delete" data-v="${esc(t.id)}">Delete task</button>` : ''}</form>`,
    f => { const title = f.get('title').trim(); if (!title) return; C.put({...draft, title, date: f.get('date'), time: f.get('time'), minutes: Math.max(0, Math.min(1440, +f.get('minutes') || 0)), goal: f.get('goal')}); closeSheet(); render(); });
  }
  function goalSheet(g) {
    const draft = g || {id: 'g:' + uid(), k: 'g', title: '', why: '', due: '', done: false, steps: []};
    openSheet(g ? 'Edit goal' : 'New goal', `<form>${field('Goal', 'title', draft.title, 'maxlength="100" required placeholder="Crack the exam"')}<label class="sl-field">Why it matters<textarea name="why" rows="3" maxlength="400">${esc(draft.why)}</textarea></label>${field('Reach it by', 'due', draft.due, 'type="date"')}<button class="sl-primary wide">${g ? 'Save goal' : 'Create goal'}</button></form>`,
    f => { const title = f.get('title').trim(); if (!title) return; C.put({...draft, title, why: f.get('why').trim(), due: f.get('due')}); closeSheet(); if (!g) { S.tab = 'goals'; S.detail = draft.id; } render(); });
  }
  function addSheet() {
    openSheet('Add to your lyf', `<div class="sl-choices"><button type="button" data-a="newtask"><b>Task</b><small>Something to do on a day</small></button><button type="button" data-a="newhabit"><b>Habit</b><small>Something to keep doing, grown as a plant</small></button><button type="button" data-a="newgoal"><b>Goal</b><small>Somewhere to get to, in steps</small></button></div>`);
  }
  const STATUS = {syncing: 'Syncing', synced: 'Saved to your account', local: 'Saved on this phone', toobig: 'Too large to sync, saved on this phone'};
  function settingsSheet() {
    openSheet('Settings', `<form>${field('Your name', 'name', name(), 'maxlength="24" required')}<button class="sl-primary wide">Save name</button></form>
      <div class="sl-choices"><button type="button" data-a="import"><b>Bring over from Shyt Lyf</b><small>Copies habits, plans, goals and check-ins. Shyt Lyf is not changed.</small></button><button type="button" data-a="export"><b>Download a backup</b><small>Everything in one file</small></button><button type="button" data-a="restore"><b>Restore a backup</b><small>Adds the file's contents back</small></button><button type="button" data-a="wipe" class="warn"><b>Start over</b><small>Erases Sheesh's Lyf only</small></button></div><input type="file" accept="application/json,.json" data-file hidden><p class="sl-hint">${STATUS[C.status()]}</p>`,
    f => { C.put({id: 'cfg', k: 'cfg', name: f.get('name').trim() || 'Sheesh'}); closeSheet(); toast('Name saved'); render(); });
  }

  // ---- shell ----------------------------------------------------------------
  const TABS = [['today', 'Today'], ['garden', 'Garden'], ['goals', 'Goals'], ['focus', 'Focus'], ['diary', 'Diary']];
  function render() {
    if (!S.open) return;
    const item = S.detail && C.get(S.detail); if (S.detail && !item) S.detail = null;
    const keep = main.dataset.screen === (S.detail || S.tab) ? main.scrollTop : 0;
    const bed = main.querySelector('.sl-bed')?.scrollLeft || 0;
    top.innerHTML = `<button type="button" class="sl-mini quiet" data-a="${item ? 'up' : 'exit'}" aria-label="${item ? 'Back' : 'Back to launcher'}">${icon('back')}</button><div><b>${esc(name())}'s Lyf</b><small class="sl-status ${C.status()}">${STATUS[C.status()]}</small></div><button type="button" class="sl-mini quiet" data-a="settings" aria-label="Settings">${icon('gear')}</button>`;
    main.innerHTML = item ? (item.k === 'h' ? habitScreen(item) : goalScreen(item)) : ({today: todayScreen, garden: gardenScreen, goals: goalsScreen, focus: focusScreen, diary: diaryScreen})[S.tab]();
    main.dataset.screen = S.detail || S.tab; main.scrollTop = keep;
    const newBed = main.querySelector('.sl-bed'); if (newBed) newBed.scrollLeft = bed;
    tabs.innerHTML = TABS.map(([k, label]) => `<button type="button" data-a="tab" data-v="${k}" class="${S.tab === k ? 'on' : ''}" ${S.tab === k ? 'aria-current="page"' : ''}>${icon(k)}<span>${label}</span></button>`).join('');
    fab.hidden = !!item || S.tab === 'focus' || S.tab === 'diary';
    S.poured = null;
  }
  function water(id, delta) {
    const h = C.get(id); if (!h) return;
    const today = ymd(), before = C.growth(h).stage, value = C.logValue(id, today);
    if (delta > 0 && C.target(h) === 1 && value) { S.detail = id; S.month = today.slice(0, 7); render(); return; }
    S.poured = delta > 0 ? id : null; C.setLog(id, today, value + delta); buzz();
    const after = C.growth(h); if (after.stage > before) toast(`${h.title} is now at ${after.name.toLowerCase()}`);
    render();
  }
  const actions = {
    exit: () => { if (typeof window.SheeshCloseApp === 'function') window.SheeshCloseApp(); else { close(); view.classList.add('hidden'); } },
    tab: v => { S.tab = v; S.detail = null; S.month = ymd().slice(0, 7); S.day = ymd(); render(); },
    up: () => { S.detail = null; render(); },
    open: v => { S.detail = v; S.month = ymd().slice(0, 7); render(); },
    add: addSheet, closesheet: closeSheet, settings: settingsSheet,
    newtask: () => taskSheet(null, S.detail && C.get(S.detail)?.k === 'g' ? S.detail : ''), newhabit: () => habitSheet(), newgoal: () => goalSheet(),
    edittask: v => taskSheet(C.get(v)), edithabit: v => habitSheet(C.get(v)), editgoal: v => goalSheet(C.get(v)),
    water: v => water(v, 1), less: v => water(v, -1),
    backfill: v => { const h = C.get(S.detail); if (!h) return; if (v < h.start) C.put({...h, start: v}); C.setLog(h.id, v, C.done(h, v) ? 0 : C.target(h)); buzz(); render(); },
    month: v => { const [y, m] = S.month.split('-').map(Number); S.month = ymd(new Date(y, m - 1 + +v, 1)).slice(0, 7); render(); },
    toggle: v => { const t = C.get(v); if (t) { C.put({...t, done: !t.done}); buzz(); render(); } },
    carry: () => { const today = ymd(); for (const t of tasks()) if (t.date && t.date < today && !t.done) C.put({...t, date: today}); render(); },
    mood: v => { const [date, m] = v.split(':'), n = dayNote(date); C.put({...n, mood: n.mood === +m ? 0 : +m}); buzz(); render(); },
    pickday: v => { S.day = v; render(); },
    step: v => editSteps(steps => steps.map(s => s.id === v ? {...s, done: !s.done} : s)),
    dropstep: v => editSteps(steps => steps.filter(s => s.id !== v)),
    reach: () => { const g = C.get(S.detail); C.put({...g, done: !g.done}); if (!g.done) toast('Goal reached'); render(); },
    delete: v => { const item = C.get(v); if (!item || !confirm(`Delete "${item.title}"? This cannot be undone.`)) return; C.remove(v); if (item.k === 'h') for (const m of C.list('m')) if (m.habit === v) C.remove(m.id); if (S.detail === v) S.detail = null; closeSheet(); render(); },
    minutes: v => { pick.min = +v; render(); },
    focustask: v => { const t = C.get(v); pick = {min: t?.minutes ? Math.min(240, t.minutes) : 25, task: v}; S.tab = 'focus'; S.detail = null; render(); },
    startfocus: () => { const t = pick.task && C.get(pick.task), min = Math.max(1, Math.min(240, Math.round(pick.min) || 25)); if (!C.disk.set(C.TIMER, JSON.stringify({id: uid(), end: Date.now() + min * 60000, min, title: t?.title || '', task: pick.task}))) { toast('Phone storage is full'); return; } buzz(); render(); },
    stopfocus: () => { if (confirm('Stop this focus session? It will not be counted.')) { C.disk.del(C.TIMER); render(); } },
    postcard: () => postcard(),
    import: () => { toast('Looking in Shyt Lyf'); C.importShytLyf(n => { closeSheet(); toast(n ? `Brought over ${plural(n, 'item')}` : 'Nothing new to bring over'); render(); }); },
    export: () => {
      const payload = JSON.stringify({app: 'sheesh-lyf', records: C.all()});
      const filename = 'sheesh-lyf-' + ymd() + '.json';
      if (window.SheeshPlatform?.exportDocument) { window.SheeshPlatform.exportDocument(filename, payload, 'application/json'); return; }
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([payload], {type: 'application/json'})); a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    },
    restore: () => wrap.querySelector('[data-file]').click(),
    wipe: () => { if (confirm("Erase everything in Sheesh's Lyf? Shyt Lyf is not touched.") && confirm('Last check: erase it all?')) { C.wipe(); C.disk.del(C.TIMER); closeSheet(); S.tab = 'today'; S.detail = null; render(); } },
  };
  function editSteps(change) { const g = C.get(S.detail); if (g) { C.put({...g, steps: change(g.steps || [])}); buzz(); render(); } }

  view.addEventListener('click', e => {
    const set = e.target.closest('[data-set]'); if (set) { S.sheet?.onChange?.(set.dataset.set, set.dataset.v, set); return; }
    const b = e.target.closest('[data-a]'); if (b && !b.disabled) actions[b.dataset.a]?.(b.dataset.v);
  });
  view.addEventListener('submit', e => {
    e.preventDefault();
    if (e.target.matches('.sl-addstep')) { const title = e.target.elements.step.value.trim(); if (title) { editSteps(steps => [...steps, {id: uid(), title, done: false}]); main.querySelector('.sl-addstep input')?.focus(); } return; }
    S.sheet?.onSubmit?.(new FormData(e.target));
  });
  view.addEventListener('input', e => {
    const el = e.target;
    if (el.dataset.note) { const n = dayNote(el.dataset.note); C.put({...n, note: el.value}); }
    if (el.dataset.custom !== undefined) { pick.min = +el.value; main.querySelectorAll('.sl-durations button').forEach(b => b.classList.toggle('on', +b.dataset.v === pick.min)); }
  });
  view.addEventListener('change', e => {
    if (e.target.dataset.focustask !== undefined) pick.task = e.target.value;
    if (e.target.dataset.file !== undefined) {
      const file = e.target.files?.[0]; if (!file) return;
      file.text().then(text => { const data = JSON.parse(text); if (data?.app !== 'sheesh-lyf') throw new Error(); const n = C.restore(data.records); closeSheet(); toast(n ? 'Backup restored' : 'That backup is empty'); render(); }).catch(() => toast("That file is not a Sheesh's Lyf backup"));
    }
  });
  const typing = () => main.contains(document.activeElement) && document.activeElement.matches('input,textarea,select');
  // Redraw for incoming cloud data, but never under someone's fingers.
  C.on(what => {
    if (!S.open) return;
    if (what === 'full') toast('Phone storage is full. Download a backup.');
    if (what === 'status') { const el = top.querySelector('.sl-status'); if (el) { el.className = 'sl-status ' + C.status(); el.textContent = STATUS[C.status()]; } }
    if (what === 'cloud' && !typing()) render();
  });

  let lastDay = ymd(), beats = 0;
  function beat() {
    finishDue();
    const t = timer(), count = main.querySelector('.sl-count b');
    if (count && t) { count.textContent = left(t); main.querySelector('.sl-sunset').style.setProperty('--p', Math.min(1, 1 - (t.end - Date.now()) / (t.min * 60000)).toFixed(4)); }
    else if (count) render();
    // Move the sun and the "now" line along once a minute.
    if ((++beats % 60 === 0 || ymd() !== lastDay) && !S.sheet && !typing()) { lastDay = ymd(); if (S.tab === 'today' && !S.detail) render(); }
  }
  function open() {
    if (!S.open) { S.open = true; S.tab = 'today'; S.detail = null; S.day = ymd(); S.month = ymd().slice(0, 7); }
    finishDue(); render(); C.refresh();
    clearInterval(S.tick); S.tick = setInterval(beat, 1000);
  }
  function close() { if (!S.open) return; closeSheet(); clearInterval(S.tick); S.open = false; C.sync(); }
  function back() {
    if (!S.open) return false;
    if (S.sheet) { closeSheet(); return true; }
    if (S.detail) { S.detail = null; render(); return true; }
    if (S.tab !== 'today') { actions.tab('today'); return true; }
    return false;
  }
  document.addEventListener('visibilitychange', () => { if (!S.open) return; if (document.visibilityState === 'hidden') C.sync(); else { finishDue(); render(); C.refresh(); } });
  window.addEventListener('online', () => { if (S.open) C.sync(); });
  window.SheeshLyf = {open, close, back};
})();