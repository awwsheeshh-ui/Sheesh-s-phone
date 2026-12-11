/* Re-Focus Pro: one quiet desk. Own storage key; it only reads Re-Focus state. */
(() => {
  'use strict';
  const root = document.getElementById('refocusProView');
  if (!root) return;
  const uidNum = Number(window.Telegram?.WebApp?.initDataUnsafe?.user?.id) || 0;
  const prefix = uidNum ? 'shytphone:user:' + uidNum + ':' : 'shytphone:guest:';
  const KEY = prefix + 'shytphone-refocus-pro-v1';
  const MIN = 60000;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const read = key => { try { return JSON.parse(localStorage.getItem(key)) || {}; } catch (_) { return {}; } };
  const S = { mode: 'timer', minutes: 25, brk: 5, rounds: 4, goal: 120, tag: 'Study', tags: ['Study', 'Work', 'Reading', 'Coding'],
    intent: '', blocked: [], strict: false, blockHome: false, blockNotifications: false, youtubeStudy: false, log: [], run: null, plans: [], limits: [], sites: [], theme: 'paper', pages: [], nudges: true,
    distracting: ['com.instagram.android', 'com.google.android.youtube', 'com.facebook.katana', 'com.snapchat.android', 'com.twitter.android', 'com.reddit.frontpage', 'com.pinterest'],
    shorts: { youtube: false, instagram: false, ytFirst: true, igFirst: true }, web: { browsers: false, adult: false, study: false, allowed: [] },
    protect: { uninstall: false, split: false, floating: false }, ...read(KEY) };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (_) {} };
  let page = 'desk', apps = [], usage = null, week = false, ticker = null, note = '', fresh = null, seen = null;

  const plugin = () => window.Capacitor?.Plugins?.Refocus || null;
  const native = async (method, args) => { try { return await plugin()?.[method]?.(args || {}); } catch (_) { return null; } };
  const refocusState = () => read(prefix + 'shytphone-refocus-v1');

  /* The native blocker holds one config, so keep Re-Focus's schedules and limits in it. */
  function pushBlocker() {
    const api = window.ShytphoneRefocus?._test;
    if (!plugin() || !api) return;
    const c = api.buildNativeConfig(api.normalize(refocusState()), Date.now()), r = S.run;
    const flags = { strict: S.strict, blockHome: S.blockHome, blockNotifications: S.blockNotifications, youtubeStudy: S.youtubeStudy };
    if (r) c.session = { active: true, startedAt: r.start, endsAt: r.length && !r.rest ? Date.now() + left(r) : 0,
      breakUntil: r.pausedAt ? Date.now() + 86400000 : (r.rest ? Date.now() + left(r) : 0), phases: [], blocked: S.blocked, ...flags };
    c.schedules = c.schedules.concat(S.plans.map(x => ({ ...x, ...flags, strict: x.strict, blocked: S.blocked, pausedUntil: 0, breakUntil: x.breakUntil || 0, alarm: { on: !!x.alarm, poster: 0 } })));
    c.limits = c.limits.concat(S.limits.map(l => ({ pkg: l.pkg, limitMs: l.min * MIN, strict: S.strict, emergency: 0, remind: true })));
    c.sites = [...new Set([...c.sites, ...S.sites])];
    for (const key of ['shorts', 'web', 'protect']) for (const k in S[key]) {
      if (k === 'allowed') c[key][k] = [...new Set([...(c[key][k] || []), ...S[key][k]])];
      else c[key][k] = c[key][k] || S[key][k];
    }
    if (S.nudges) c.nudge = { distracting: S.distracting, goalMin: S.goal, doneMin: Math.round(total(back(0)) / MIN),
      dayStart: new Date().setHours(0, 0, 0, 0), studying: !!r && !r.rest && !r.pausedAt };
    native('setConfig', { config: c });
  }
  /* Re-Focus overwrites the shared blocker when it saves, so merge Pro back in. */
  if (plugin()) setInterval(() => {
    const now = localStorage.getItem(prefix + 'shytphone-refocus-v1');
    if (now !== seen) { seen = now; pushBlocker(); }
  }, 3000);

  const elapsed = r => (r.pausedAt || Date.now()) - r.since;
  const left = r => Math.max(0, r.length - elapsed(r));
  const worked = r => r.done + (r.rest ? (r.resume?.length ? r.resume.spent : 0) : r.length ? Math.min(r.length, elapsed(r)) : elapsed(r));
  const clock = ms => { const s = Math.floor(ms / 1000); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
  const day = t => new Date(t).toDateString();
  const total = d => S.log.filter(e => day(e.at) === d).reduce((a, e) => a + e.ms, 0);
  const back = n => { const d = new Date(); d.setDate(d.getDate() - n); return d.toDateString(); };
  function streak() {
    let n = total(back(0)) ? 0 : 1, count = 0;
    while (total(back(n++))) count++;
    return count;
  }

  function start() {
    if (refocusState().active) { note = 'Finish your Re-Focus session first.'; return render(); }
    fresh = null;
    if (S.strict && S.mode === 'stopwatch') { note = 'Strict needs Timer or Pomodoro.'; return render(); }
    S.run = { start: Date.now(), since: Date.now(), length: S.mode === 'stopwatch' ? 0 : S.minutes * MIN,
      round: 1, rest: false, done: 0, pausedAt: 0 };
    note = ''; save(); pushBlocker(); render(); tickOn();
  }
  function finish() {
    const r = S.run, ms = worked(r);
    if (ms >= MIN) S.log.unshift({ at: r.start, ms, tag: S.tag, intent: S.intent });
    S.log = S.log.slice(0, 500);
    if (ms >= MIN) fresh = { at: r.start, min: Math.round(ms / MIN), tag: S.tag, line: '', photo: '' };
    S.run = null; save(); pushBlocker(); tickOff(); render();
    note = '';
  }
  function nextPhase() {
    const r = S.run;
    if (r.resume) { // a manual rest ends where the work stopped
      Object.assign(r, r.resume, { since: Date.now() - r.resume.spent, rest: false, resume: null });
      save(); pushBlocker(); return render();
    }
    if (!r.rest) r.done += r.length;
    if (S.mode !== 'pomodoro' || (!r.rest && r.round >= S.rounds)) {
      r.rest = true; note = 'Done. Well sat.'; return finish();
    }
    if (r.rest) r.round++;
    r.rest = !r.rest;
    r.length = (r.rest ? S.brk : S.minutes) * MIN;
    r.since = Date.now();
    save(); pushBlocker(); render();
  }
  function pause() {
    const r = S.run;
    if (S.strict) return;
    if (r.pausedAt) { r.since += Date.now() - r.pausedAt; r.pausedAt = 0; }
    else r.pausedAt = Date.now();
    save(); pushBlocker(); render();
  }

  function rest() {
    const r = S.run;
    if (S.strict || r.rest || r.pausedAt) return;
    const spent = elapsed(r);
    // Timer keeps its remaining time; a stopwatch banks what is done.
    r.resume = { length: r.length, spent: r.length ? spent : 0 };
    if (!r.length) r.done += spent;
    Object.assign(r, { rest: true, length: S.brk * MIN, since: Date.now() });
    save(); pushBlocker(); render();
  }
  function tick() {
    const r = S.run;
    if (!r) return tickOff();
    if (r.length && !r.pausedAt && !left(r)) return nextPhase();
    const time = root.querySelector('.fp-time');
    if (time) time.textContent = clock(r.length ? left(r) : elapsed(r));
    root.style.setProperty('--fill', r.length ? Math.min(1, elapsed(r) / r.length) : 0);
  }
  const tickOn = () => { tickOff(); ticker = setInterval(tick, 500); tick(); };
  const tickOff = () => { clearInterval(ticker); ticker = null; root.style.setProperty('--fill', 0); };

  const rumi = () => '<div class="fp-rumi" aria-label="Rumi">' + (window.ShytCompanionArt?.svg?.() || '') + '</div>';
  const btn = (act, label, cls = '', val = '') => `<button type="button" class="${cls}" data-act="${act}" data-val="${esc(val)}">${label}</button>`;
  const num = (key, label, min, max) => `<label class="fp-row">${label}<input type="number" data-set="${key}" min="${min}" max="${max}" value="${S[key]}"></label>`;
  const check = (key, label) => `<label class="fp-row">${label}<input type="checkbox" data-set="${key}"${S[key] ? ' checked' : ''}></label>`;
  const head = title => `<header>${btn('desk', '←', 'fp-link')}<h2>${title}</h2><span></span></header>`;

  function desk() {
    const r = S.run;
    if (r) return `<header><span>${r.rest ? 'Rest' : S.mode === 'pomodoro' ? 'Round ' + r.round + ' of ' + S.rounds : esc(S.tag)}</span></header>
      <main>${rumi()}<div class="fp-time">${clock(r.length ? left(r) : elapsed(r))}</div><p>${esc(S.intent) || 'One thing at a time.'}</p></main>
      <footer>${S.strict ? '<p>Strict: stays on until the timer ends.</p>' : btn('pause', r.pausedAt ? 'Resume' : 'Pause', 'fp-main') + (r.rest ? '' : btn('rest', 'Rest ' + S.brk + 'm', 'fp-link')) + btn('allowed', 'Apps', 'fp-link') + btn('finish', S.mode === 'stopwatch' ? 'Finish' : 'End early', 'fp-link')}</footer>`;
    return `<header>${btn('close', 'Close', 'fp-link')}<h2>Re-Focus Pro</h2><span></span></header>
      <main>${rumi()}<p class="fp-lead">I will work on</p>
      <input class="fp-intent" data-set="intent" value="${esc(S.intent)}" placeholder="one thing" maxlength="80" aria-label="Intention">
      <div class="fp-chips">${['timer', 'pomodoro', 'stopwatch'].map(m => btn('mode', m, S.mode === m ? 'on' : '', m)).join('')}</div>
      ${S.mode === 'stopwatch' ? '' : `<div class="fp-step">${btn('less', '−')}<b>${S.minutes}</b><span>min</span>${btn('more', '+')}</div>`}
      <div class="fp-chips">${S.tags.map(t => btn('tag', esc(t), S.tag === t ? 'on' : '', t)).join('')}</div></main>
      <footer><p role="status">${note}</p>${btn('start', 'Begin', 'fp-main')}
      <nav>${btn('journal', 'Journal', 'fp-link')}${btn('plan', 'Plan', 'fp-link')}${btn('time', 'Time', 'fp-link')}${btn('guard', 'Guard · ' + S.blocked.length, 'fp-link')}</nav></footer>`;
  }
  function journal() {
    const days = [6, 5, 4, 3, 2, 1, 0].map(back), max = Math.max(S.goal * MIN, ...days.map(total));
    return head('Journal') + `<main><p class="fp-lead">${Math.round(total(back(0)) / MIN)} of ${S.goal} min today · ${streak()} day streak</p>
      <div class="fp-week">${days.map(d => `<div><i style="height:${total(d) / max * 100}%"></i><small>${d[0]}</small></div>`).join('')}</div>
      ${num('goal', 'Daily goal (min)', 10, 960)}${btn('book', 'Pressed pages · ' + S.pages.length, 'fp-link')}
      ${S.log.slice(0, 30).map(e => `<div class="fp-row"><span>${esc(e.intent || e.tag)}<small>${esc(e.tag)} · ${new Date(e.at).toLocaleDateString()}</small></span><b>${Math.round(e.ms / MIN)}m</b></div>`).join('') || '<p>No sessions yet.</p>'}</main>`;
  }
  function guard() {
    return head('Guard') + `<main>${num('brk', 'Pomodoro break (min)', 1, 60)}${num('rounds', 'Pomodoro rounds', 1, 12)}
      <label class="fp-row">New tag<input data-set="newTag" maxlength="20" placeholder="name"></label>
      ${check('nudges', 'Rumi nudges')}${check('strict', 'Strict mode')}${check('blockHome', 'Block home screen')}${check('blockNotifications', 'Block notifications')}${check('youtubeStudy', 'YouTube study mode')}
      ${toggle('shorts.youtube', 'Block YouTube Shorts')}${toggle('shorts.instagram', 'Block Instagram Reels')}
      ${toggle('web.adult', 'Block adult sites')}${toggle('web.browsers', 'Block browsers')}${toggle('web.study', 'Only allowed websites')}
      ${field('allowSite', 'Allow a website', 'example.org')}${field('blockSite', 'Block a website', 'example.com')}
      <div class="fp-chips">${S.sites.map(x => btn('unsite', esc(x) + ' ×', '', x)).join('')}${S.web.allowed.map(x => btn('unallow', '✓ ' + esc(x) + ' ×', '', x)).join('')}</div>
      ${toggle('protect.uninstall', 'Uninstall protection')}${toggle('protect.split', 'Guard split screen')}${toggle('protect.floating', 'Guard floating windows')}
      <p class="fp-lead">Paper</p><div class="fp-chips">${['paper', 'moss', 'dusk', 'night'].map(t => btn('theme', t, S.theme === t ? 'on' : '', t)).join('')}</div>
      ${plugin() ? `<div class="fp-chips">${btn('perm', 'Accessibility access', '', 'openAccessibilitySettings')}${btn('perm', 'Notification access', '', 'openNotificationListenerSettings')}</div>
      <p class="fp-lead">Tag apps as distracting, tick to block</p>${apps.map(a => `<div class="fp-row"><span>${esc(a.label)}</span><span>${btn('distract', S.distracting.includes(a.pkg) ? 'distracting' : 'fine', '', a.pkg)}<input type="checkbox" data-app="${esc(a.pkg)}" aria-label="Block ${esc(a.label)}"${S.blocked.includes(a.pkg) ? ' checked' : ''}></span></div>`).join('')}` : '<p>App blocking works in the Android app.</p>'}</main>`;
  }
  const hm = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  const toggle = (path, label) => { const [a, b] = path.split('.'); return `<label class="fp-row">${label}<input type="checkbox" data-flag="${path}"${S[a][b] ? ' checked' : ''}></label>`; };
  const field = (key, label, hint) => `<label class="fp-row">${label}<input data-set="${key}" placeholder="${hint}" maxlength="60"></label>`;
  function plan() {
    return head('Plan') + `<main>${S.plans.map(x => `<div class="fp-row"><span><input data-name="${x.id}" value="${esc(x.name)}" maxlength="40" aria-label="Plan name"><small>${'MTWTFSS'.split('').map((d, i) => x.days.includes(i + 1) ? d : '·').join(' ')}</small></span>${btn('onoff', x.enabled ? 'On' : 'Off', '', x.id)}${btn('drop', '×', '', x.id)}</div>
      <div class="fp-row"><input type="time" data-time="from" data-id="${x.id}" value="${hm(x.from)}" aria-label="From"><input type="time" data-time="to" data-id="${x.id}" value="${hm(x.to)}" aria-label="To">${btn('strictPlan', x.strict ? 'Strict' : 'Gentle', '', x.id)}</div>
      <div class="fp-chips">${btn('alarm', x.alarm ? 'Reminder on' : 'Reminder off', x.alarm ? 'on' : '', x.id)}${x.strict ? '' : btn('planBreak', x.breakUntil > Date.now() ? 'On break · end' : 'Break ' + S.brk + 'm', '', x.id)}</div>
      <div class="fp-chips">${[...'MTWTFSS'].map((d, i) => btn('day', d, x.days.includes(i + 1) ? 'on' : '', x.id + ':' + (i + 1))).join('')}</div>`).join('') || '<p>No plans. A plan blocks your chosen apps on a rhythm.</p>'}
      ${btn('newPlan', '+ Add a plan', 'fp-link')}</main>`;
  }
  function time() {
    const days = (usage?.days || []).slice(week ? 0 : -1), sum = {};
    days.forEach(d => Object.entries(d.apps || {}).forEach(([k, v]) => { sum[k] = (sum[k] || 0) + v; }));
    const list = Object.entries(sum).sort((a, b) => b[1] - a[1]).slice(0, 15);
    const all = Object.values(sum).reduce((a, b) => a + b, 0);
    return head('Screen time') + `<main><div class="fp-chips">${btn('today', 'Today', week ? '' : 'on')}${btn('week', '7 days', week ? 'on' : '')}</div>
      ${!usage?.granted ? '<p>Screen time needs usage access in the Android app.</p>' + btn('perm', 'Allow usage access', 'fp-link', 'openUsageAccessSettings')
      : `<p class="fp-lead">${Math.floor(all / 3600000)}h ${Math.round(all / MIN) % 60}m. Set minutes to cap an app per day.</p>` + list.map(([pkg, ms]) => `<label class="fp-row"><span>${esc(apps.find(a => a.pkg === pkg)?.label || pkg)}<small>${Math.round(ms / MIN)} min</small></span><input type="number" min="0" max="600" data-limit="${esc(pkg)}" value="${S.limits.find(l => l.pkg === pkg)?.min || ''}" placeholder="cap"></label>`).join('')}</main>`;
  }
  function book() {
    return head('Pressed pages') + `<main>${S.pages.map(x => `<figure class="fp-page">${x.photo ? `<img src="${esc(x.photo)}" alt="">` : ''}<figcaption>${esc(x.line) || 'A quiet session.'}<small>${esc(x.tag)} · ${x.min} min · ${new Date(x.at).toLocaleDateString()}</small></figcaption></figure>`).join('') || '<p>After a session, press a line or a photo here.</p>'}</main>`;
  }
  function press() {
    return `<header><span>${fresh.min} minutes of ${esc(fresh.tag)}</span></header><main>${rumi()}<p class="fp-lead">Press a page to remember it?</p>
      <input class="fp-intent" data-set="line" maxlength="90" placeholder="one line" value="${esc(fresh.line)}" aria-label="Note">
      <label class="fp-row">${fresh.photo ? 'Photo added' : 'Add a photo'}<input type="file" accept="image/*" data-set="photo"></label></main>
      <footer>${btn('keep', 'Keep page', 'fp-main')}${btn('skip', 'Skip', 'fp-link')}</footer>`;
  }
  function allowed() {
    return head('Allowed apps') + `<main>${apps.filter(a => !S.blocked.includes(a.pkg)).map(a => btn('launch', esc(a.label), 'fp-row', a.pkg)).join('') || '<p>The app list appears in the Android app.</p>'}</main>`;
  }

  function render() {
    root.dataset.theme = S.theme;
    root.dataset.running = S.run ? '1' : '';
    root.innerHTML = '<div class="fp">' + (S.run ? (page === 'allowed' ? allowed() : desk()) : fresh ? press() : ({ journal, guard, plan, time, book }[page] || desk)()) + '</div>';
  }

  root.addEventListener('click', async e => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const { act, val } = b.dataset;
    if (act === 'close') return window.SheeshCloseApp?.();
    if (act === 'start') return start();
    if (act === 'pause') return pause();
    if (act === 'finish') { if (!S.strict) finish(); return; }
    if (act === 'perm') return native(val);
    if (act === 'rest') return rest();
    if (act === 'launch') return native('launchApp', { pkg: val });
    if (act === 'keep') { S.pages.unshift(fresh); S.pages = S.pages.slice(0, 60); }
    if (act === 'keep' || act === 'skip') fresh = null;
    const x = S.plans.find(p => p.id === val.split(':')[0]);
    if (act === 'newPlan') S.plans.push({ id: 'pro' + Date.now(), name: 'Evening study', enabled: true, from: 1080, to: 1200, days: [1, 2, 3, 4, 5], strict: false });
    if (act === 'onoff') x.enabled = !x.enabled;
    if (act === 'alarm') x.alarm = !x.alarm;
    if (act === 'planBreak') x.breakUntil = x.breakUntil > Date.now() ? 0 : Date.now() + S.brk * MIN;
    if (act === 'distract') S.distracting = S.distracting.includes(val) ? S.distracting.filter(v => v !== val) : [...S.distracting, val];
    if (act === 'strictPlan') x.strict = !x.strict;
    if (act === 'drop') S.plans = S.plans.filter(p => p !== x);
    if (act === 'day') { const d = +val.split(':')[1]; x.days = x.days.includes(d) ? x.days.filter(n => n !== d) : [...x.days, d].sort(); }
    if (act === 'unsite') S.sites = S.sites.filter(v => v !== val);
    if (act === 'unallow') S.web.allowed = S.web.allowed.filter(v => v !== val);
    if (act === 'theme') S.theme = val;
    if (act === 'today' || act === 'week') week = act === 'week';
    if (act === 'mode') S.mode = val;
    if (act === 'tag') S.tag = val;
    if (act === 'less') S.minutes = Math.max(5, S.minutes - 5);
    if (act === 'more') S.minutes = Math.min(180, S.minutes + 5);
    if (['desk', 'journal', 'guard', 'plan', 'time', 'book', 'allowed'].includes(act)) page = act;
    if ((act === 'time' || act === 'allowed') && plugin()) apps = (await native('getApps'))?.apps || [];
    if (act === 'time') usage = await native('getUsage', { start: new Date().setHours(0, 0, 0, 0) - 6 * 86400000, end: Date.now() });
    if (act === 'guard' && plugin()) apps = (await native('getApps'))?.apps || [];
    save(); render();
    if (['newPlan', 'onoff', 'strictPlan', 'drop', 'day', 'alarm', 'planBreak', 'distract', 'unsite', 'unallow'].includes(act)) pushBlocker();
  });
  root.addEventListener('change', e => {
    const { set, app, flag, time: edge, id, limit, name } = e.target.dataset, t = e.target;
    if (name) { const x = S.plans.find(v => v.id === name); x.name = t.value.trim() || x.name; save(); return pushBlocker(); }
    if (set === 'line') { fresh.line = t.value; return; }
    if (set === 'photo') return shrink(t.files[0]);
    if (flag) {
      const [a, b] = flag.split('.'); S[a][b] = t.checked;
      if (flag === 'protect.uninstall' && t.checked) native('requestDeviceAdmin');
    } else if (edge) { const [h, m] = t.value.split(':').map(Number); S.plans.find(p => p.id === id)[edge] = h * 60 + m || 0; }
    else if (limit) { S.limits = S.limits.filter(l => l.pkg !== limit); if (+t.value > 0) S.limits.push({ pkg: limit, min: +t.value }); }
    else if (set === 'blockSite' || set === 'allowSite') {
      const v = t.value.trim().toLowerCase().replace(/^https?:\/\/(www\.)?|\/.*$/g, '');
      const list = set === 'blockSite' ? S.sites : S.web.allowed;
      if (v && !list.includes(v)) list.push(v);
      save(); pushBlocker(); return render();
    }
    else if (app) S.blocked = t.checked ? [...S.blocked, app] : S.blocked.filter(p => p !== app);
    else if (set === 'newTag') { const v = t.value.trim(); if (v && !S.tags.includes(v)) S.tags.push(v); t.value = ''; }
    else if (set) S[set] = t.type === 'checkbox' ? t.checked : t.type === 'number' ? Math.min(+t.max, Math.max(+t.min, Math.round(+t.value) || +t.min)) : t.value;
    save(); pushBlocker();
  });
  function shrink(file) {
    if (!file) return;
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, 480 / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = img.width * k; c.height = img.height * k;
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      fresh.photo = c.toDataURL('image/jpeg', .7); URL.revokeObjectURL(url); render();
    };
    img.src = url;
  }

  window.RefocusPro = {
    open() { page = 'desk'; render(); pushBlocker(); if (S.run) tickOn(); },
    close() { tickOff(); },
    back() {
      if (page !== 'desk') { page = 'desk'; render(); return true; }
      return !!(S.run && S.strict);
    }
  };
})();
