/*
 * Re-Focus - focus timer, schedules, app blocks, usage stats and a desk-stamp journal.
 * Personal-use take on the Regain app. UI lives here; enforcement lives in Kotlin
 * (RefocusPlugin / RefocusEngine / RefocusAccessibilityService). Without the Android shell
 * the app still works as a timer + journal, it just can't block anything.
 */
(() => {
  'use strict';
  const root = document.getElementById('refocusView');
  if (!root) return;

  // ---------------------------------------------------------------- helpers
  const MIN = 60000, HOUR = 3600000, DAY = 86400000;
  const tg = window.Telegram?.WebApp;
  const userId = Number(tg?.initDataUnsafe?.user?.id) || 0;
  const prefix = userId ? 'shytphone:user:' + userId + ':' : 'shytphone:guest:';
  const KEY = prefix + 'shytphone-refocus-v1';
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = n => String(n).padStart(2, '0');
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const startOfDay = ts => { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const dayKey = ts => { const d = new Date(ts); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  const startOfWeek = ts => { const d = new Date(startOfDay(ts)); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); };
  const addDays = (ts, n) => { const d = new Date(ts); d.setDate(d.getDate() + n); return d.getTime(); };
  const DOW = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
  const DOW_LONG = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

  function fmtDur(ms) {
    const total = Math.floor(ms / MIN);
    if (total <= 0) return ms >= 1000 ? Math.floor(ms / 1000) + 's' : '0m';
    const h = Math.floor(total / 60), m = total % 60;
    return h ? (m ? h + 'h ' + m + 'm' : h + 'h') : m + 'm';
  }
  function fmtClock(ms) {
    const s = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60);
    return (h ? h + ':' + pad(m) : pad(m)) + ':' + pad(s % 60);
  }
  const fmtTod = min => { const h = Math.floor(min / 60), m = min % 60; return pad(h % 12 || 12) + ':' + pad(m) + ' ' + (h < 12 ? 'AM' : 'PM'); };
  const toTimeInput = min => pad(Math.floor(min / 60)) + ':' + pad(min % 60);
  const fromTimeInput = v => { const [h, m] = String(v || '0:0').split(':').map(Number); return (h || 0) * 60 + (m || 0); };

  // ---------------------------------------------------------------- state
  const defaults = () => ({
    v: 1, goalMin: 120, tag: 'Study', tags: ['Study', 'Work', 'Reading', 'Coding'],
    sessions: [], active: null, blocked: [],
    ultra: { strict: false, youtubeStudy: false, uninstallProtection: false, blockNotifications: false, blockHome: false },
    timer: { mode: 'timer', focusMin: 25, breaks: 2, breakMin: 5, pomoFocus: 25, pomoBreak: 5, pomoRounds: 4 },
    schedules: [], limits: [], shorts: { youtube: false, instagram: false, allowFirst: false },
    sites: [], categories: {}, stamps: [], appNames: {}, theme: 'library'
  });
  function normalize(x) {
    const d = defaults();
    if (!x || typeof x !== 'object') return d;
    const out = Object.assign(d, x);
    out.ultra = Object.assign(defaults().ultra, x.ultra);
    out.timer = Object.assign(defaults().timer, x.timer);
    out.shorts = Object.assign(defaults().shorts, x.shorts);
    ['sessions', 'blocked', 'schedules', 'limits', 'sites', 'stamps', 'tags'].forEach(k => { if (!Array.isArray(out[k])) out[k] = d[k]; });
    return out;
  }
  function load() { try { return normalize(JSON.parse(localStorage.getItem(KEY))); } catch (_) { return defaults(); } }
  let S = load();
  const ui = { view: 'home', tab: 'focus', sheet: null, histMode: 'day', histDate: Date.now(), statsMode: 'daily', statsDate: Date.now(),
    statsFilter: 'all', query: '', toast: '', sched: null, pick: null, limit: null, stamp: null, summary: null };
  let perm = { native: false, usageAccess: false, accessibility: false, notificationListener: false, deviceAdmin: false };
  let apps = [];             // [{pkg,label,icon}]
  let appsLoaded = false;
  const usage = {};          // dayStartMs -> {pkg: ms}
  let usageGranted = false;
  let ticker = 0, toastTimer = 0, stampImg = null;

  // The camera input lives outside the re-rendered tree so a refresh mid-capture can't drop the photo.
  let cam = null;
  function camInput() {
    if (cam) return cam;
    cam = document.createElement('input');
    cam.type = 'file'; cam.accept = 'image/*'; cam.setAttribute('capture', 'environment'); cam.hidden = true;
    cam.addEventListener('change', () => { if (cam.files?.[0]) { compose(cam.files[0]); cam.value = ''; } });
    (document.body || root).appendChild(cam);
    return cam;
  }

  // ---------------------------------------------------------------- native bridge
  const plugin = () => window.Capacitor?.Plugins?.Refocus || null;
  async function native(method, args) {
    const p = plugin();
    if (!p || typeof p[method] !== 'function') return null;
    try { return await p[method](args || {}); } catch (_) { return null; }
  }
  const DEMO_APPS = [
    { pkg: 'com.instagram.android', label: 'Instagram' }, { pkg: 'com.google.android.youtube', label: 'YouTube' },
    { pkg: 'com.android.chrome', label: 'Chrome' }, { pkg: 'org.telegram.messenger', label: 'Telegram' },
    { pkg: 'com.whatsapp', label: 'WhatsApp' }, { pkg: 'com.twitter.android', label: 'X' }
  ];
  async function refreshStatus() {
    const st = await native('getStatus');
    perm = st ? Object.assign({ native: true }, st) : { native: false, usageAccess: false, accessibility: false, notificationListener: false, deviceAdmin: false };
  }
  async function loadApps() {
    if (appsLoaded) return;
    const r = await native('getApps');
    apps = r?.apps?.length ? r.apps : (plugin() ? [] : DEMO_APPS);
    apps.forEach(a => { S.appNames[a.pkg] = a.label; });
    appsLoaded = true;
  }
  async function loadUsage(from, to) {
    const r = await native('getUsage', { start: from, end: Math.min(to, Date.now()) });
    if (!r) return;
    usageGranted = !!r.granted;
    (r.days || []).forEach(d => { usage[Number(d.day)] = d.apps || {}; });
  }

  // ---------------------------------------------------------------- pure logic (exported for tests)
  const catGuess = pkg => {
    if (/instagram|facebook|snapchat|tiktok|reddit|netflix|hotstar|twitter|youtube|mxtech|mxplayer|jio(tv|cinema)|primevideo|pinterest|game|ludo|pubg|supercell/i.test(pkg)) return 'distracting';
    if (/docs|drive|calendar|keep|notion|classroom|khanacademy|duolingo|unacademy|byju|physicswallah|coursera|obsidian|todoist|evernote|onenote|office|pdf|scholar/i.test(pkg)) return 'productive';
    return 'other';
  };
  const catOf = pkg => S.categories[pkg] || catGuess(pkg);
  const IGNORED = ['com.android.systemui'];

  function sessionFocusMs(a, now) {
    if (!a) return 0;
    const end = a.paused ? a.pausedAt : now;
    if (a.phases && a.phases.length) {
      return a.phases.reduce((t, p) => p.focus ? t + Math.max(0, Math.min(p.e, end) - Math.min(p.s, end)) : t, 0);
    }
    let off = a.offMs || 0;
    if (a.breakUntil > now) off -= (a.breakUntil - now);
    const upto = a.mode === 'stopwatch' ? end : Math.min(end, a.endsAt);
    return Math.max(0, upto - a.start - off);
  }
  function currentPhase(a, now) {
    if (!a?.phases) return null;
    const i = a.phases.findIndex(p => now >= p.s && now < p.e);
    return i < 0 ? null : { index: i, ...a.phases[i], round: Math.floor(i / 2) + 1, rounds: Math.ceil(a.phases.length / 2) };
  }
  function buildSession(opts, now) {
    const t = opts.timer, ultra = { ...opts.ultra };
    const base = { id: uid(), start: now, tag: opts.tag, mode: t.mode, offMs: 0, paused: false, pausedAt: 0, breakUntil: 0, breaksUsed: 0, ultra };
    if (t.mode === 'stopwatch') { ultra.strict = false; return { ...base, endsAt: 0, breaks: 99, breakMin: t.breakMin }; }
    if (t.mode === 'pomodoro') {
      const phases = []; let cur = now;
      for (let r = 0; r < t.pomoRounds; r++) {
        phases.push({ s: cur, e: cur + t.pomoFocus * MIN, focus: true }); cur += t.pomoFocus * MIN;
        if (r < t.pomoRounds - 1) { phases.push({ s: cur, e: cur + t.pomoBreak * MIN, focus: false }); cur += t.pomoBreak * MIN; }
      }
      return { ...base, endsAt: cur, phases, breaks: 0, breakMin: 0 };
    }
    return { ...base, endsAt: now + t.focusMin * MIN, breaks: t.breaks, breakMin: t.breakMin };
  }
  /** Window end (ms) if the schedule is blocking at [ts], else 0. Mirrors RefocusEngine.scheduleWindowEnd. */
  function scheduleActiveAt(s, ts) {
    if (!s.enabled || ts < (s.pausedUntil || 0) || s.from === s.to) return 0;
    const d = new Date(ts), mod = d.getHours() * 60 + d.getMinutes(), iso = ((d.getDay() + 6) % 7) + 1, prev = iso === 1 ? 7 : iso - 1;
    const days = s.days || [];
    let active, rem;
    if (s.from < s.to) { active = days.includes(iso) && mod >= s.from && mod < s.to; rem = s.to - mod; }
    else if (mod >= s.from) { active = days.includes(iso); rem = 1440 - mod + s.to; }
    else { active = mod < s.to && days.includes(prev); rem = s.to - mod; }
    return active ? ts + rem * MIN : 0;
  }
  function nextScheduleStart(s, ts) {
    if (!s.enabled) return 0;
    for (let off = 0; off < 8; off++) {
      const d = new Date(ts); d.setDate(d.getDate() + off); d.setHours(Math.floor(s.from / 60), s.from % 60, 0, 0);
      const iso = ((d.getDay() + 6) % 7) + 1;
      if ((s.days || []).includes(iso) && d.getTime() > ts && d.getTime() >= (s.pausedUntil || 0)) return d.getTime();
    }
    return 0;
  }
  function buildNativeConfig(st, now) {
    const a = st.active;
    const session = a ? {
      active: true, startedAt: a.start, endsAt: a.mode === 'stopwatch' ? 0 : a.endsAt,
      breakUntil: a.paused ? now + DAY : (a.breakUntil || 0), phases: a.phases || [],
      strict: !!a.ultra.strict, blockHome: !!a.ultra.blockHome, blockNotifications: !!a.ultra.blockNotifications,
      youtubeStudy: !!a.ultra.youtubeStudy, blocked: st.blocked
    } : { active: false };
    return {
      v: 1, session,
      schedules: st.schedules.map(s => ({
        id: s.id, name: s.name, enabled: !!s.enabled, pausedUntil: s.pausedUntil || 0, days: s.days, from: s.from, to: s.to,
        blocked: s.blocked, strict: !!s.strict, blockHome: !!s.blockHome, blockNotifications: !!s.blockNotifications, youtubeStudy: !!s.youtubeStudy
      })),
      limits: st.limits.map(l => ({ pkg: l.pkg, limitMs: l.limitMin * MIN, strict: !!l.strict, emergency: l.emergency || 0 })),
      shorts: st.shorts, sites: st.sites
    };
  }
  function focusByDay(st, now) {
    const out = {};
    st.sessions.forEach(s => { const k = dayKey(s.start); out[k] = (out[k] || 0) + s.focusMs; });
    if (st.active) { const k = dayKey(st.active.start); out[k] = (out[k] || 0) + sessionFocusMs(st.active, now); }
    return out;
  }
  function categoryTotals(appMap, filterFn) {
    const t = { distracting: 0, productive: 0, other: 0 };
    Object.entries(appMap || {}).forEach(([pkg, ms]) => { if (!IGNORED.includes(pkg) && (!filterFn || filterFn(pkg))) t[catOf(pkg)] += ms; });
    return t;
  }

  // ---------------------------------------------------------------- persistence
  function pushConfig() { if (plugin()) native('setConfig', { config: buildNativeConfig(S, Date.now()) }); }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (_) { toast('Storage is full. Delete some stamps.'); }
    pushConfig();
  }
  function toast(msg) {
    ui.toast = msg; clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { ui.toast = ''; const t = root.querySelector('.rf-toast'); if (t) t.remove(); }, 2400);
    render();
  }

  // ---------------------------------------------------------------- session control
  function startSession() {
    if (S.active) return;
    const now = Date.now();
    S.active = buildSession({ timer: S.timer, ultra: S.ultra, tag: S.tag }, now);
    ui.sheet = null; ui.view = 'session'; save(); render();
  }
  function finishSession(completed) {
    const a = S.active; if (!a) return;
    const now = Date.now(), focusMs = sessionFocusMs(a, now);
    S.active = null;
    const rec = { id: a.id, start: a.start, end: Math.min(now, a.endsAt || now), tag: a.tag, mode: a.mode, focusMs, completed };
    if (focusMs >= 30000) S.sessions.push(rec);
    save();
    ui.sheet = null; ui.summary = focusMs >= 30000 ? rec : null; ui.view = ui.summary ? 'summary' : 'home'; render();
  }
  function takeBreak() {
    const a = S.active, now = Date.now(); if (!a || a.paused || a.breakUntil > now || a.mode === 'pomodoro') return;
    if (a.mode === 'timer' && a.breaksUsed >= a.breaks) return toast('No breaks left');
    const dur = a.breakMin * MIN;
    a.breakUntil = now + dur; a.breaksUsed++; a.offMs += dur;
    if (a.mode === 'timer') a.endsAt += dur;
    save(); render();
  }
  function endBreak() {
    const a = S.active, now = Date.now(); if (!a || a.breakUntil <= now) return;
    const rest = a.breakUntil - now;
    a.offMs -= rest; if (a.mode === 'timer') a.endsAt -= rest; a.breakUntil = 0;
    save(); render();
  }
  function togglePause() {
    const a = S.active, now = Date.now(); if (!a || a.breakUntil > now) return;
    if (!a.paused) { a.paused = true; a.pausedAt = now; }
    else {
      const pa = a.pausedAt, d = now - pa; a.paused = false; a.pausedAt = 0;
      if (a.mode === 'timer') a.endsAt += d;
      else if (a.mode === 'stopwatch') a.offMs += d;
      else {
        // phases after the pause slide later; the phase we paused inside is stretched.
        a.phases.forEach(p => { if (p.s >= pa) { p.s += d; p.e += d; } else if (p.e > pa) p.e += d; });
        a.endsAt += d;
      }
    }
    save(); render();
  }
  function tick() {
    const a = S.active, now = Date.now();
    if (!a) return;
    if (!a.paused && a.endsAt && now >= a.endsAt && a.mode !== 'stopwatch') return finishSession(true);
    if (ui.view !== 'session') return;
    const key = (a.breakUntil > now ? 'b' : 'f') + (a.paused ? 'p' : '') + (currentPhase(a, now)?.index ?? '');
    if (ui.phaseKey !== key) { ui.phaseKey = key; return render(); }
    const el = root.querySelector('#rfClock'); if (el) el.textContent = clockText(a, now);
  }
  function clockText(a, now) {
    if (a.breakUntil > now) return fmtClock(a.breakUntil - now);
    if (a.mode === 'stopwatch') return fmtClock(sessionFocusMs(a, now));
    if (a.mode === 'pomodoro') { const p = currentPhase(a, now); return fmtClock(p ? p.e - (a.paused ? a.pausedAt : now) : 0); }
    return fmtClock(a.endsAt - (a.paused ? a.pausedAt : now));
  }

  // ---------------------------------------------------------------- data views
  const todayFocus = () => (focusByDay(S, Date.now())[dayKey(Date.now())] || 0);
  const appLabel = pkg => apps.find(a => a.pkg === pkg)?.label || S.appNames[pkg] || pkg.split('.').pop();
  const appIcon = pkg => {
    const a = apps.find(x => x.pkg === pkg);
    return '<span class="rf-ico">' + (a?.icon ? '<img alt="" src="data:image/png;base64,' + a.icon + '">' : esc(appLabel(pkg).slice(0, 1).toUpperCase())) + '</span>';
  };
  const needsBlocking = () => S.blocked.length || S.schedules.some(s => s.enabled && s.blocked.length) || S.limits.length || S.shorts.youtube || S.shorts.instagram || S.sites.length;
  const permsOk = () => perm.native && perm.accessibility;

  // ---------------------------------------------------------------- rendering primitives
  function ring(frac, size, stroke, big, small, color) {
    const r = (size - stroke) / 2, c = 2 * Math.PI * r, f = clamp(frac, 0, 1);
    return '<svg class="rf-ring" style="width:' + size + 'px;height:' + size + 'px" viewBox="0 0 ' + size + ' ' + size + '">' +
      '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" stroke="#ffffff14" stroke-width="' + stroke + '"/>' +
      '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" stroke="' + (color || '#8ddb5a') + '" stroke-width="' + stroke + '" stroke-linecap="round" stroke-dasharray="' + (c * f) + ' ' + c + '" transform="rotate(-90 ' + size / 2 + ' ' + size / 2 + ')"/>' +
      (big ? '<text x="50%" y="' + (size / 2 + (small ? 2 : 10)) + '" font-size="' + Math.round(size * .19) + '" font-weight="700">' + esc(big) + '</text>' : '') +
      (small ? '<text x="50%" y="' + (size / 2 + size * .15) + '" font-size="11" opacity=".6">' + esc(small) + '</text>' : '') + '</svg>';
  }
  const swView = on => '<i class="rf-switch ' + (on ? 'on' : '') + '"></i>';
  const sw = (on, act, arg) => '<button type="button" class="rf-switch ' + (on ? 'on' : '') + '" role="switch" aria-checked="' + !!on + '" data-act="' + act + '" data-arg="' + esc(arg || '') + '"></button>';
  const top = (title, back, right) => '<header class="rf-top">' + (back ? '<button class="rf-iconbtn round" data-act="back" aria-label="Back">←</button>' : '') + '<h2>' + esc(title) + '</h2>' + (right || '') + '</header>';
  const stepper = (act, val, label) => '<div class="rf-stepper"><button data-act="' + act + '" data-arg="-1">−</button><b>' + esc(label ?? val) + '</b><button data-act="' + act + '" data-arg="1">+</button></div>';
  const segBar = t => {
    const sum = t.distracting + t.productive + t.other || 1;
    return '<div class="rf-bar"><i style="flex:' + t.productive / sum + ';background:var(--rf-green)"></i><i style="flex:' + t.distracting / sum + ';background:var(--rf-orange)"></i><i style="flex:' + t.other / sum + ';background:#3b443c"></i></div>';
  };
  const navBar = () => '<nav class="rf-nav">' + [['focus', '◔', 'Focus'], ['schedule', '▦', 'Schedule'], ['blocks', '⊘', 'Blocks'], ['stats', '▮', 'Stats']]
    .map(([k, i, l]) => '<button data-act="tab" data-arg="' + k + '" class="' + (ui.tab === k ? 'on' : '') + '"><b>' + i + '</b>' + l + '</button>').join('') + '</nav>';

  function permBanner() {
    if (!needsBlocking() || permsOk()) return '';
    const msg = perm.native ? 'Allow the blocker permission so Re-Focus can actually block apps.' : 'Blocking only works in the Android app. You can still use the timer and journal.';
    return '<button class="rf-card rf-warn" data-act="perms"><div class="rf-row"><div class="rf-grow"><strong>Blocking is not active</strong><div class="rf-dim">' + esc(msg) + '</div></div><span>›</span></div></button>';
  }

  // ---------------------------------------------------------------- screens
  function homeScreen() {
    const now = Date.now(), done = todayFocus(), goal = S.goalMin * MIN, a = S.active;
    const t = categoryTotals(usage[startOfDay(now)]), total = t.distracting + t.productive + t.other;
    const next = S.schedules.filter(s => s.enabled || s.pausedUntil > now).map(s => ({ s, at: scheduleActiveAt(s, now) ? now : nextScheduleStart(s, now) })).filter(x => x.at).sort((x, y) => x.at - y.at)[0];
    return top('Re-Focus', false, '<button class="rf-iconbtn" data-act="perms">Permissions</button>') +
      '<div class="rf-scroll">' + permBanner() +
      (a ? '<button class="rf-card" data-act="goSession"><div class="rf-row"><div class="rf-grow"><strong>Focus session running</strong><div class="rf-dim">' + esc(a.tag) + ' · ' + fmtDur(sessionFocusMs(a, now)) + ' so far</div></div><span class="rf-badge">Return</span></div></button>' : '') +
      '<button type="button" style="background:none;border:0;width:100%" data-act="history">' + ring(done / goal, 230, 22, fmtDur(done), 'Focus goal ' + fmtDur(goal)) + '</button>' +
      '<button class="rf-card" data-act="tab" data-arg="stats"><div class="rf-row sb"><strong class="rf-big" style="font-size:20px">' + (perm.usageAccess ? fmtDur(total) : '--') + '</strong><span class="rf-dim">Screen time ›</span></div>' +
      (perm.usageAccess ? segBar(t) : '<div class="rf-dim" style="margin-top:6px">Allow Usage Access to see your screen time.</div>') + '</button>' +
      '<button class="rf-card" data-act="stamps"><div class="rf-row sb"><div><strong>Stamp Book</strong><div class="rf-dim">' + S.stamps.length + ' stamps collected</div></div><span>▤</span></div></button>' +
      (next ? '<div class="rf-dim" style="margin:12px 4px 0">Upcoming schedule</div><div class="rf-card"><div class="rf-row sb"><div><strong>' + esc(next.s.name) + '</strong><div class="rf-dim">' + fmtTod(next.s.from) + ' – ' + fmtTod(next.s.to) + '</div></div><span class="rf-badge">' + (scheduleActiveAt(next.s, now) ? 'Active now' : 'In ' + fmtDur(next.at - now)) + '</span></div></div>' : '') +
      '</div>' + (a ? '' : '<div style="padding:0 16px"><button class="rf-cta" data-act="openStart">Start focus timer<span class="go">▶</span></button></div>') + navBar();
  }

  function historyScreen() {
    const now = Date.now(), byDay = focusByDay(S, now), sel = startOfDay(ui.histDate), goal = S.goalMin * MIN;
    const mode = ui.histMode;
    let body = '';
    if (mode === 'month') {
      const d = new Date(sel), first = new Date(d.getFullYear(), d.getMonth(), 1), days = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(), lead = (first.getDay() + 6) % 7;
      let total = 0, n = 0;
      let cells = DOW.map(x => '<div class="rf-dim">' + x + '</div>').join('');
      for (let i = 0; i < lead; i++) cells += '<button class="none"></button>';
      for (let day = 1; day <= days; day++) {
        const ts = new Date(d.getFullYear(), d.getMonth(), day).getTime(), ms = byDay[dayKey(ts)] || 0; total += ms; if (ms) n++;
        cells += '<button data-act="pickDay" data-arg="' + ts + '" class="' + (ts === sel ? 'sel' : '') + '" style="background:conic-gradient(var(--rf-green) ' + Math.round(clamp(ms / goal, 0, 1) * 360) + 'deg,#232c24 0)"><span style="display:grid;place-items:center;position:absolute;inset:3px;border-radius:50%;background:var(--rf-bg)">' + day + '</span></button>';
      }
      body = '<div class="rf-row sb" style="margin:8px 0"><button class="rf-iconbtn round" data-act="histShift" data-arg="-1">‹</button><strong>' + d.toLocaleDateString([], { month: 'long', year: 'numeric' }) + '</strong><button class="rf-iconbtn round" data-act="histShift" data-arg="1">›</button></div><div class="rf-card"><div class="rf-month">' + cells + '</div></div>' +
        '<div class="rf-row" style="justify-content:space-around;margin:14px 0"><div style="text-align:center"><div class="rf-big">' + fmtDur(total) + '</div><div class="rf-dim">Total focus</div></div><div style="text-align:center"><div class="rf-big">' + fmtDur(n ? total / n : 0) + '</div><div class="rf-dim">Daily avg</div></div></div>';
    } else {
      const wk = startOfWeek(sel);
      body = '<div class="rf-week">' + DOW.map((l, i) => { const ts = addDays(wk, i), ms = byDay[dayKey(ts)] || 0; return '<button data-act="pickDay" data-arg="' + ts + '" class="' + (ts === sel ? 'sel' : '') + '">' + l + ring(ms / goal, 36, 5, '', '') + '</button>'; }).join('') + '</div>' +
        (mode === 'week' ? weekChart(wk, byDay) : '');
    }
    const key = dayKey(sel), list = S.sessions.filter(s => dayKey(s.start) === key).sort((a, b) => a.start - b.start), ms = byDay[key] || 0;
    const tags = {}; list.forEach(s => { tags[s.tag] = (tags[s.tag] || 0) + s.focusMs; });
    const detail = '<div class="rf-card"><div class="rf-row sb"><strong>' + new Date(sel).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'short' }) + '</strong><span class="rf-big" style="font-size:20px">' + fmtDur(ms) + '</span></div></div>' +
      (Object.keys(tags).length ? '<div class="rf-card"><h3>Tags</h3>' + Object.entries(tags).map(([t, v]) => '<div class="rf-row sb" style="margin:6px 0"><span>' + esc(t) + '</span><span class="rf-dim">' + fmtDur(v) + '</span></div><div class="rf-bar"><i style="flex:' + v / ms + ';background:var(--rf-yellow)"></i></div>').join('') + '</div>' : '') +
      '<div class="rf-card"><h3>Sessions</h3>' + (list.length ? list.map(s => '<div class="rf-row sb" style="padding:6px 0"><span>' + new Date(s.start).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ' · ' + esc(s.tag) + '</span><span class="rf-dim">' + fmtDur(s.focusMs) + (s.completed ? '' : ' (stopped)') + '</span></div>').join('') : '<div class="rf-empty">No sessions this day.</div>') + '</div>';
    return top(mode === 'month' ? 'This month' : 'Focus history', true, '<button class="rf-iconbtn" data-act="goalSheet">Goal</button>') +
      '<div class="rf-scroll"><div class="rf-tabs">' + ['day', 'week', 'month'].map(m => '<button data-act="histMode" data-arg="' + m + '" class="' + (mode === m ? 'on' : '') + '">' + m[0].toUpperCase() + m.slice(1) + '</button>').join('') + '</div>' + body + detail + '</div>';
  }
  function weekChart(wk, byDay) {
    const vals = [0, 1, 2, 3, 4, 5, 6].map(i => byDay[dayKey(addDays(wk, i))] || 0), max = Math.max(S.goalMin * MIN, ...vals);
    const total = vals.reduce((a, b) => a + b, 0);
    return '<div class="rf-card"><div class="rf-row sb"><strong class="rf-big">' + fmtDur(total) + '</strong><span class="rf-dim">avg ' + fmtDur(total / 7) + '/day</span></div><svg class="rf-chart" viewBox="0 0 280 130">' +
      vals.map((v, i) => { const h = Math.round(v / max * 100); return '<rect x="' + (i * 40 + 8) + '" y="' + (110 - h) + '" width="26" height="' + Math.max(h, 2) + '" rx="6" fill="' + (v ? '#8ddb5a' : '#2b352c') + '"/><text x="' + (i * 40 + 21) + '" y="125">' + DOW[i] + '</text>'; }).join('') + '</svg></div>';
  }

  function sessionScreen() {
    const a = S.active; if (!a) return homeScreen();
    const now = Date.now(), onBreak = a.breakUntil > now, phase = currentPhase(a, now), pomoBreak = phase && !phase.focus;
    const label = onBreak || pomoBreak ? 'Break time' : a.paused ? 'Paused' : a.mode === 'stopwatch' ? 'Stopwatch' : a.mode === 'pomodoro' ? 'Focus ' + (phase?.round || 1) + '/' + (phase?.rounds || 1) : 'Timer';
    const quotes = ['There is no limit to what you can achieve if you put your mind to it.', 'Small steps, every day.', 'Keep going. You know you are gonna make it.', 'Deep work beats busy work.'];
    return '<div class="rf-stage ' + esc(S.theme) + '">' +
      '<div class="rf-quote">' + esc(quotes[Math.floor(a.start / MIN) % quotes.length]) + '</div>' +
      '<div class="rf-circle ' + (onBreak || pomoBreak ? 'break' : '') + '"><span class="rf-dim" style="color:#fffc">' + esc(a.tag) + '</span><span class="rf-dim" style="color:#fffc">' + label + '</span><div class="rf-clock" id="rfClock">' + clockText(a, now) + '</div>' +
      (onBreak ? '' : (a.mode !== 'pomodoro' && !a.paused ? '<button class="rf-mini" data-act="takeBreak">Take a break</button>' : '')) + '</div>' +
      '<div class="rf-stage-actions"><div class="rf-stage-bar"><button data-act="themeCycle" aria-label="Theme">☰</button><button data-act="blockedList" aria-label="Blocked apps">' + (a.ultra.strict ? '🔒' : '⊘') + '</button></div>' +
      (onBreak ? '<button class="rf-btn" data-act="endBreak">End break time</button>' : '<button class="rf-btn" data-act="pause">' + (a.paused ? 'Resume' : 'Pause') + '</button>') +
      '<button class="rf-mini" data-act="giveUp">' + (a.ultra.strict ? 'Strict mode on' : 'Stop focusing') + '</button></div></div>';
  }
  function summaryScreen() {
    const s = ui.summary;
    return top('Session done', false) + '<div class="rf-scroll" style="text-align:center">' + ring(1, 200, 18, fmtDur(s?.focusMs || 0), s?.completed ? 'Nice focus!' : 'Stopped early') +
      '<div class="rf-dim">' + esc(s?.tag || '') + '</div><button class="rf-btn" data-act="stampNow">Stamp this session</button><button class="rf-btn ghost" data-act="home">Done</button></div>';
  }

  function scheduleScreen() {
    const now = Date.now();
    const rows = S.schedules.map(s => {
      const act = scheduleActiveAt(s, now), nxt = nextScheduleStart(s, now), paused = s.pausedUntil > now;
      const status = !s.enabled || paused ? 'Paused' : act ? 'Active now' : nxt ? 'Starts in ' + fmtDur(nxt - now) : 'No upcoming day';
      return '<div class="rf-card"><div class="rf-row"><button class="rf-grow" style="background:none;border:0;text-align:left;padding:0" data-act="editSched" data-arg="' + s.id + '"><strong>' + esc(s.name) + '</strong><div class="rf-dim">' + fmtTod(s.from) + ' – ' + fmtTod(s.to) + ' · ' + (s.days.length === 7 ? 'Every day' : s.days.map(d => DOW_LONG[d - 1].slice(0, 3)).join(', ')) + '</div><span class="rf-badge">' + status + '</span></button>' + sw(s.enabled && !paused, 'schedToggle', s.id) + '</div></div>';
    }).join('');
    const sug = [['Morning Study', 360, 480], ['Afternoon Study', 840, 960], ['Evening Study', 1080, 1200], ['Night Study', 1260, 1380]].filter(x => !S.schedules.some(s => s.name === x[0]));
    return top('Focus schedules', false) + '<div class="rf-scroll">' + permBanner() + (rows || '<div class="rf-empty">No schedules yet. A schedule blocks your chosen apps automatically at set times.</div>') +
      (sug.length ? '<div class="rf-dim" style="margin:14px 4px 4px">Suggested</div>' + sug.map(x => '<div class="rf-card"><div class="rf-row sb"><div><strong>' + x[0] + '</strong><div class="rf-dim">' + fmtTod(x[1]) + ' – ' + fmtTod(x[2]) + ' · Mon–Fri</div></div><button class="rf-iconbtn round" data-act="addSuggested" data-arg="' + x.join('|') + '">+</button></div></div>').join('') : '') +
      '<button class="rf-btn" data-act="newSched">Create schedule</button></div>' + navBar();
  }
  function schedEditScreen() {
    const d = ui.sched; if (!d) return scheduleScreen();
    const tog = (k, title, sub) => '<div class="rf-field"><div class="rf-grow"><strong>' + title + '</strong><div class="rf-dim">' + sub + '</div></div>' + sw(d[k], 'schedFlag', k) + '</div>';
    return top(d.isNew ? 'New schedule' : 'Edit schedule', true) + '<div class="rf-scroll">' +
      '<input type="text" data-in="schedName" maxlength="40" placeholder="Schedule name" value="' + esc(d.name) + '">' +
      '<div class="rf-field"><span>From</span><input type="time" data-in="schedFrom" value="' + toTimeInput(d.from) + '"></div>' +
      '<div class="rf-field"><span>To</span><input type="time" data-in="schedTo" value="' + toTimeInput(d.to) + '"></div>' +
      '<div class="rf-dim" style="margin:10px 2px 2px">Active days</div><div class="rf-days">' + DOW.map((l, i) => '<button data-act="schedDay" data-arg="' + (i + 1) + '" class="' + (d.days.includes(i + 1) ? 'on' : '') + '">' + l + '</button>').join('') + '</div>' +
      '<button class="rf-field" data-act="pickApps" data-arg="sched"><div class="rf-grow"><strong>Blocked apps</strong><div class="rf-dim">' + d.blocked.length + ' apps</div></div><span>›</span></button>' +
      tog('strict', 'Strict mode', 'No bypass while the schedule is running') + tog('youtubeStudy', 'YouTube Study Mode', 'Keep YouTube, block Shorts') + tog('blockNotifications', 'Block notifications', 'From the blocked apps') + tog('blockHome', 'Block home screen', 'Pressing Home returns here') +
      '<button class="rf-btn" data-act="saveSched">Save</button>' + (d.isNew ? '' : '<button class="rf-btn danger" data-act="delSched">Delete schedule</button>') + '</div>';
  }

  function blocksScreen() {
    const lim = S.limits.map(l => '<button class="rf-app" style="background:none;border:0;border-bottom:1px solid var(--rf-line);width:100%;text-align:left" data-act="editLimit" data-arg="' + esc(l.pkg) + '">' + appIcon(l.pkg) + '<div class="rf-grow"><strong>' + esc(appLabel(l.pkg)) + '</strong><div class="rf-dim">' + fmtDur(l.limitMin * MIN) + ' limit' + (l.strict ? ' · strict' : '') + '</div></div><span>›</span></button>').join('');
    const row = (key, title, sub, on) => '<div class="rf-app"><div class="rf-grow"><strong>' + title + '</strong><div class="rf-dim">' + sub + '</div></div>' + sw(on, 'shorts', key) + '</div>';
    return top('Blocks', false, '<button class="rf-iconbtn" data-act="perms">Permissions</button>') + '<div class="rf-scroll">' + permBanner() +
      '<div class="rf-row sb" style="margin:6px 2px"><strong>App limits</strong><button class="rf-iconbtn" data-act="newLimit">+ Add app</button></div>' +
      '<div class="rf-card">' + (lim || '<div class="rf-empty">Set a daily limit for any app.</div>') + '</div>' +
      '<div class="rf-card"><h3>Block Shorts &amp; Reels</h3>' + row('youtube', 'YouTube Shorts', 'Back out of the Shorts player', S.shorts.youtube) + row('instagram', 'Instagram Reels', 'Back out of Reels', S.shorts.instagram) + row('allowFirst', 'Allow the first one', 'The first swipe is blocked', S.shorts.allowFirst) + '</div>' +
      '<div class="rf-card"><h3>Block websites</h3><div class="rf-row"><input type="text" id="rfSite" placeholder="example.com"><button class="rf-iconbtn" data-act="addSite">Add</button></div>' +
      S.sites.map(s => '<div class="rf-app"><div class="rf-grow">' + esc(s) + '</div><button class="rf-iconbtn round" data-act="delSite" data-arg="' + esc(s) + '">×</button></div>').join('') + '<div class="rf-dim" style="margin-top:8px">Works in Chrome, Brave, Edge, Firefox, Samsung Internet, Vivaldi, Opera and DuckDuckGo.</div></div>' +
      '</div>' + navBar();
  }

  function statsModel() {
    const sel = startOfDay(ui.statsDate), wk = startOfWeek(sel), weekly = ui.statsMode === 'weekly';
    const filt = ui.statsFilter === 'all' ? null : pkg => catOf(pkg) === ui.statsFilter;
    const days = [0, 1, 2, 3, 4, 5, 6].map(i => addDays(wk, i));
    const per = days.map(ts => categoryTotals(usage[ts], filt)), sums = per.map(t => t.distracting + t.productive + t.other);
    const agg = {};
    (weekly ? days : [sel]).forEach(ts => Object.entries(usage[ts] || {}).forEach(([pkg, ms]) => { if (!IGNORED.includes(pkg) && (!filt || filt(pkg))) agg[pkg] = (agg[pkg] || 0) + ms; }));
    const q = ui.query.trim().toLowerCase();
    const list = Object.entries(agg).filter(([pkg]) => !q || appLabel(pkg).toLowerCase().includes(q)).sort((a, b) => b[1] - a[1]);
    const total = weekly ? sums.reduce((a, b) => a + b, 0) : (sums[days.indexOf(sel)] || 0);
    return { sel, wk, weekly, days, per, sums, list, total, cats: categoryTotals(agg) };
  }
  function statsScreen() {
    const { sel, wk, weekly, days, per, sums, list, total, cats } = statsModel(), max = Math.max(1, ...sums);
    const chart = '<svg class="rf-chart" viewBox="0 0 280 130">' + per.map((t, i) => { let y = 110; const x = i * 40 + 8; let g = ''; [['other', '#6f7770'], ['productive', '#8ddb5a'], ['distracting', '#ff8a1f']].forEach(([k, c]) => { const h = Math.round(t[k] / max * 100); if (h) { y -= h; g += '<rect x="' + x + '" y="' + y + '" width="26" height="' + h + '" rx="3" fill="' + c + '"/>'; } }); return g + '<text x="' + (x + 13) + '" y="125" style="' + (days[i] === sel ? 'fill:#fff;font-weight:700' : '') + '">' + DOW[i] + '</text>'; }).join('') + '</svg>';
    return top('Usage stats', false) + '<div class="rf-scroll">' +
      (!perm.usageAccess ? '<button class="rf-card rf-warn" data-act="perms"><strong>Usage Access needed</strong><div class="rf-dim">' + (perm.native ? 'Tap to allow it, then come back.' : 'Stats are only available in the Android app.') + '</div></button>' : '') +
      '<div class="rf-tabs">' + [['daily', 'Daily'], ['weekly', 'Weekly']].map(([k, l]) => '<button data-act="statsMode" data-arg="' + k + '" class="' + (ui.statsMode === k ? 'on' : '') + '">' + l + '</button>').join('') + '</div>' +
      '<div class="rf-chips">' + [['all', 'All apps'], ['distracting', 'Distracting'], ['productive', 'Productive'], ['other', 'Others']].map(([k, l]) => '<button class="rf-chip ' + (ui.statsFilter === k ? 'on' : '') + '" data-act="statsFilter" data-arg="' + k + '">' + l + '</button>').join('') + '</div>' +
      '<div class="rf-row sb" style="margin:6px 0"><button class="rf-iconbtn round" data-act="statsShift" data-arg="-1">‹</button><div style="text-align:center"><div class="rf-big">' + fmtDur(total) + '</div><div class="rf-dim">' + (weekly ? new Date(wk).toLocaleDateString([], { day: 'numeric', month: 'short' }) + ' – ' + new Date(addDays(wk, 6)).toLocaleDateString([], { day: 'numeric', month: 'short' }) : new Date(sel).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'short' })) + '</div></div><button class="rf-iconbtn round" data-act="statsShift" data-arg="1">›</button></div>' +
      '<div class="rf-card">' + chart + '<div class="rf-row" style="justify-content:space-around"><span class="rf-dim"><b style="color:var(--rf-orange)">●</b> ' + fmtDur(cats.distracting) + ' Distracting</span><span class="rf-dim"><b style="color:var(--rf-green)">●</b> ' + fmtDur(cats.productive) + ' Productive</span><span class="rf-dim"><b>●</b> ' + fmtDur(cats.other) + ' Others</span></div></div>' +
      '<input type="search" data-in="query" placeholder="Search apps" value="' + esc(ui.query) + '"><div class="rf-card" id="rfStatList">' + statList(list, weekly) + '</div></div>' + navBar();
  }
  const statList = (list, weekly) => list.length ? list.map(([pkg, ms]) => '<div class="rf-app">' + appIcon(pkg) + '<div class="rf-grow"><strong>' + esc(appLabel(pkg)) + '</strong></div><button class="rf-pill ' + catOf(pkg) + '" data-act="cycleCat" data-arg="' + esc(pkg) + '">' + catOf(pkg) + '</button><span class="rf-dim" style="min-width:48px;text-align:right">' + fmtDur(weekly ? ms / 7 : ms) + (weekly ? '/d' : '') + '</span></div>').join('') : '<div class="rf-empty">' + (perm.usageAccess ? 'No app usage recorded for this period.' : 'Nothing to show yet.') + '</div>';

  function stampsScreen() {
    return top('Stamp Book', true, '<button class="rf-iconbtn" data-act="newStamp">+ Stamp</button>') + '<div class="rf-scroll">' +
      (S.stamps.length ? '<div class="rf-stamps">' + S.stamps.map((s, i) => '<div class="rf-stampwrap"><img alt="Stamp" style="--r:' + ((i % 5) - 2) * 1.5 + 'deg" src="' + s.img + '"><div>' + new Date(s.date).toLocaleDateString([], { day: 'numeric', month: 'short' }) + '</div><button class="rf-pill" data-act="delStamp" data-arg="' + s.id + '">Remove</button></div>').join('') + '</div>' : '<div class="rf-empty">No stamps yet. After a session, photograph your desk to earn one.</div>') + '</div>';
  }
  const FILTERS = { Original: 'none', Warm: 'sepia(.35) saturate(1.3)', Vintage: 'sepia(.65) contrast(.9) brightness(.95)', Mono: 'grayscale(1) contrast(1.1)', Cool: 'hue-rotate(15deg) saturate(1.1) brightness(1.05)', Grainy: 'contrast(1.25) brightness(.92) saturate(.85)' };
  function stampMakerScreen() {
    const st = ui.stamp; if (!st) return stampsScreen();
    return top('New stamp', true) + '<div class="rf-scroll"><img class="rf-stamp-preview" alt="Stamp preview" src="' + st.preview + '"><div class="rf-filters">' +
      Object.keys(FILTERS).map(f => '<button data-act="stampFilter" data-arg="' + f + '" class="' + (st.filter === f ? 'on' : '') + '">' + f + '</button>').join('') + '</div>' +
      '<div class="rf-tabs">' + [['1', 'Border'], ['0', 'Borderless']].map(([v, l]) => '<button data-act="stampBorder" data-arg="' + v + '" class="' + ((st.border ? '1' : '0') === v ? 'on' : '') + '">' + l + '</button>').join('') + '</div>' +
      '<button class="rf-btn" data-act="saveStamp">Save stamp</button><button class="rf-btn ghost" data-act="retake">Retake photo</button></div>';
  }

  function permsScreen() {
    const row = (ok, title, why, act, label) => '<div class="rf-card"><div class="rf-row"><div class="rf-grow"><strong>' + title + '</strong><div class="rf-dim">' + why + '</div></div>' + (ok ? '<span class="rf-badge">On</span>' : '<button class="rf-iconbtn" data-act="' + act + '">' + label + '</button>') + '</div></div>';
    return top('Permissions', true) + '<div class="rf-scroll">' +
      (perm.native ? '' : '<div class="rf-card rf-warn"><strong>Android app only</strong><div class="rf-dim">These switches only exist in the Android app. In a browser the timer and journal still work.</div></div>') +
      row(perm.accessibility, 'Accessibility service', 'Required for blocking. Detects which app is open and, only if you enable them, the Shorts player and browser address bar. Never reads typed text.', 'permAccessibility', 'Allow') +
      row(perm.usageAccess, 'Usage access', 'Required for screen time, stats and daily limits.', 'permUsage', 'Allow') +
      row(perm.notificationListener, 'Notification access', 'Optional. Silences notifications from blocked apps during focus. Only the app name is used.', 'permNotif', 'Allow') +
      row(perm.deviceAdmin, 'Device admin', 'Optional uninstall protection.' + (perm.deviceAdmin ? ' Tap Off to remove it.' : ''), perm.deviceAdmin ? 'permAdminOff' : 'permAdmin', perm.deviceAdmin ? 'Off' : 'Allow') +
      '<div class="rf-card"><strong>Camera</strong><div class="rf-dim">Asked by Android the first time you take a stamp photo.</div></div>' +
      '<div class="rf-dim" style="padding:6px 4px">On some phones (Xiaomi, Oppo, Vivo, Samsung) also allow auto-start and set battery to Unrestricted so the blocker is not killed.</div></div>';
  }

  // ---------------------------------------------------------------- sheets
  function sheet() {
    const s = ui.sheet; if (!s) return '';
    let inner = '';
    if (s.type === 'goal') {
      inner = '<h3>Daily focus goal</h3><div class="rf-row" style="justify-content:center;margin:14px 0">' + stepper('goalStep', S.goalMin, fmtDur(S.goalMin * MIN)) + '</div><button class="rf-btn" data-act="closeSheet">Save</button>';
    } else if (s.type === 'start') {
      const t = S.timer, u = S.ultra;
      const tog = (k, title, sub) => '<div class="rf-field"><div class="rf-grow"><strong>' + title + '</strong><div class="rf-dim">' + sub + '</div></div>' + sw(u[k] && !(k === 'strict' && t.mode === 'stopwatch'), 'ultra', k) + '</div>';
      inner = '<h3>Start focus</h3><div class="rf-tabs">' + [['timer', 'Timer'], ['stopwatch', 'Stopwatch'], ['pomodoro', 'Pomodoro']].map(([k, l]) => '<button data-act="timerMode" data-arg="' + k + '" class="' + (t.mode === k ? 'on' : '') + '">' + l + '</button>').join('') + '</div>' +
        '<div class="rf-chips">' + S.tags.map(g => '<button class="rf-chip ' + (S.tag === g ? 'on' : '') + '" data-act="setTag" data-arg="' + esc(g) + '">' + esc(g) + '</button>').join('') + '<button class="rf-chip" data-act="newTag">+ Tag</button></div>' +
        (t.mode === 'timer' ? '<div class="rf-field"><span>Focus time</span>' + stepper('focusStep', t.focusMin, fmtDur(t.focusMin * MIN)) + '</div><div class="rf-field"><span>Breaks</span>' + stepper('breakCount', t.breaks, t.breaks) + '</div><div class="rf-field"><span>Break length</span>' + stepper('breakLen', t.breakMin, t.breakMin + ' min') + '</div>' : '') +
        (t.mode === 'pomodoro' ? '<div class="rf-field"><span>Focus</span>' + stepper('pFocus', t.pomoFocus, t.pomoFocus + ' min') + '</div><div class="rf-field"><span>Break</span>' + stepper('pBreak', t.pomoBreak, t.pomoBreak + ' min') + '</div><div class="rf-field"><span>Rounds</span>' + stepper('pRounds', t.pomoRounds, t.pomoRounds) + '</div>' : '') +
        (t.mode === 'stopwatch' ? '<div class="rf-dim" style="padding:6px 2px">Counts up until you stop. Strict mode is unavailable.</div>' : '') +
        '<button class="rf-field" data-act="pickApps" data-arg="session"><div class="rf-grow"><strong>Blocked apps</strong><div class="rf-dim">' + S.blocked.length + ' apps' + (permsOk() ? '' : ' · blocking not active') + '</div></div><span>›</span></button>' +
        tog('strict', 'Strict mode', 'You cannot quit until the timer ends') + tog('youtubeStudy', 'YouTube Study Mode', 'Keep YouTube, block Shorts') + tog('blockNotifications', 'Block notifications', 'From the blocked apps') + tog('blockHome', 'Block home screen', 'Pressing Home brings you back') +
        '<div class="rf-field"><div class="rf-grow"><strong>Uninstall protection</strong><div class="rf-dim">' + (perm.deviceAdmin ? 'Device admin is on' : 'Needs device admin (Permissions)') + '</div></div><button class="rf-iconbtn" data-act="perms">' + (perm.deviceAdmin ? 'On' : 'Set up') + '</button></div>' +
        '<button class="rf-btn" data-act="startNow">Start focus now</button>';
    } else if (s.type === 'giveup') {
      inner = S.active?.ultra.strict ? '<h3>Strict mode is on</h3><div class="rf-dim" style="text-align:center">You can’t quit until the timer ends.</div><button class="rf-btn" data-act="closeSheet">Stay focused</button>'
        : '<h3>Giving up early?</h3><button class="rf-btn" data-act="closeSheet">Stay focused</button><button class="rf-btn ghost" data-act="stopNow">Stop focusing</button>';
    } else if (s.type === 'blocked') {
      inner = '<h3>Blocked apps</h3>' + (S.blocked.length ? S.blocked.map(p => '<div class="rf-app">' + appIcon(p) + '<div class="rf-grow">' + esc(appLabel(p)) + '</div><span>🔒</span></div>').join('') : '<div class="rf-empty">No apps selected.</div>');
    } else if (s.type === 'pause') {
      inner = '<h3>Pause this schedule</h3>' + [['today', 'Today'], ['7', '7 days'], ['off', 'Until I turn it on']].map(([k, l]) => '<button class="rf-field" data-act="pauseSched" data-arg="' + k + '">' + l + '</button>').join('') + '<button class="rf-btn ghost" data-act="closeSheet">Cancel</button>';
    } else if (s.type === 'apps') {
      const q = ui.query.trim().toLowerCase(), pick = ui.pick, list = apps.filter(a => !q || a.label.toLowerCase().includes(q));
      inner = '<h3>' + (pick.single ? 'Choose an app' : 'Select apps to block') + '</h3><input type="search" data-in="query" placeholder="Search apps" value="' + esc(ui.query) + '">' +
        (pick.single ? '' : '<div class="rf-chips"><button class="rf-chip" data-act="pickDistracting">Select distracting</button><button class="rf-chip" data-act="pickNone">Clear</button></div>') +
        '<div id="rfPickList">' + pickList(list) + '</div><button class="rf-btn" data-act="pickDone">' + (pick.single ? 'Cancel' : 'Done') + '</button>';
    } else if (s.type === 'limit') {
      const l = ui.limit;
      inner = '<h3>' + esc(appLabel(l.pkg)) + ' limit</h3><div class="rf-field"><span>Daily limit</span>' + stepper('limStep', l.limitMin, fmtDur(l.limitMin * MIN)) + '</div><div class="rf-field"><span>Emergency uses</span>' + stepper('limEmerg', l.emergency, l.emergency) + '</div>' +
        '<div class="rf-field"><div class="rf-grow"><strong>Strict mode</strong><div class="rf-dim">No use after the limit, except emergency uses (5 min each)</div></div>' + sw(l.strict, 'limStrict') + '</div><button class="rf-btn" data-act="saveLimit">Save</button>' + (l.isNew ? '' : '<button class="rf-btn danger" data-act="delLimit">Remove limit</button>');
    } else if (s.type === 'tag') {
      inner = '<h3>New tag</h3><input type="text" id="rfTagInput" maxlength="20" placeholder="e.g. Maths"><button class="rf-btn" data-act="saveTag">Add</button>';
    }
    return '<div class="rf-back" data-act="backdrop"><div class="rf-sheet" data-sheet>' + inner + '</div></div>';
  }
  function pickList(list) {
    const sel = ui.pick.sel;
    if (!list.length) return '<div class="rf-empty">' + (plugin() ? 'No apps found.' : 'The real app list appears in the Android app. Showing sample apps.') + '</div>';
    return list.map(a => '<div class="rf-app" data-act="pickToggle" data-arg="' + esc(a.pkg) + '">' + appIcon(a.pkg) + '<div class="rf-grow"><strong>' + esc(a.label) + '</strong></div><span class="rf-pill ' + catOf(a.pkg) + '">' + catOf(a.pkg) + '</span>' + (ui.pick.single ? '' : swView(sel.has(a.pkg))) + '</div>').join('');
  }

  // ---------------------------------------------------------------- render
  function screen() {
    switch (ui.view) {
      case 'session': return sessionScreen();
      case 'summary': return summaryScreen();
      case 'history': return historyScreen();
      case 'schedEdit': return schedEditScreen();
      case 'stamps': return stampsScreen();
      case 'stampMaker': return stampMakerScreen();
      case 'perms': return permsScreen();
      default:
        return ui.tab === 'schedule' ? scheduleScreen() : ui.tab === 'blocks' ? blocksScreen() : ui.tab === 'stats' ? statsScreen() : homeScreen();
    }
  }
  function render() {
    root.classList.toggle('rf-session', ui.view === 'session');
    root.innerHTML = screen() + sheet() + (ui.toast ? '<div class="rf-toast">' + esc(ui.toast) + '</div>' : '');
  }

  // ---------------------------------------------------------------- actions
  const nav = view => { ui.view = view; ui.sheet = null; render(); root.querySelector('.rf-scroll')?.scrollTo?.(0, 0); };
  const setStep = (obj, key, delta, min, max, step) => { obj[key] = clamp(obj[key] + delta * step, min, max); save(); render(); };
  const dir = arg => Number(arg) || 0;
  function openApps(target, single) {
    ui.pick = { target, single: !!single, sel: new Set(target === 'session' ? S.blocked : target === 'sched' ? ui.sched.blocked : []) };
    ui.query = ''; ui.sheet = { type: 'apps' };
    loadApps().then(render); render();
  }
  async function statsLoad() {
    const wk = startOfWeek(ui.statsDate);
    await loadUsage(wk, addDays(wk, 7)); render();
  }
  async function enterTab(tab) {
    ui.tab = tab; ui.view = 'home'; ui.sheet = null; render();
    if (tab === 'stats' || tab === 'focus') { await loadApps(); await statsLoad(); }
  }
  function compose(file) {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => { stampImg = img; ui.stamp = { filter: 'Original', border: true, preview: makeStamp(img, 'Original', true) }; URL.revokeObjectURL(url); nav('stampMaker'); };
    img.onerror = () => { URL.revokeObjectURL(url); toast('Could not read that photo'); };
    img.src = url;
  }
  function makeStamp(img, filter, border) {
    const W = 360, H = 440, c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'), m = border ? 26 : 0, pw = W - 2 * m, ph = H - 2 * m - (border ? 44 : 0);
    g.fillStyle = '#f6f2e7'; g.fillRect(0, 0, W, H);
    g.save(); g.filter = FILTERS[filter] || 'none';
    const sc = Math.max(pw / img.width, ph / img.height), sw2 = pw / sc, sh = ph / sc;
    g.drawImage(img, (img.width - sw2) / 2, (img.height - sh) / 2, sw2, sh, m, m, pw, ph); g.restore();
    if (border) { g.fillStyle = '#3a372f'; g.font = '600 22px sans-serif'; g.fillText(ui.summary ? fmtDur(ui.summary.focusMs) : fmtDur(todayFocus()), m, H - m - 6); }
    g.globalCompositeOperation = 'destination-out';
    for (let x = 11; x < W; x += 22) for (const y of [0, H]) { g.beginPath(); g.arc(x, y, 7, 0, 7); g.fill(); }
    for (let y = 11; y < H; y += 22) for (const x of [0, W]) { g.beginPath(); g.arc(x, y, 7, 0, 7); g.fill(); }
    const webp = c.toDataURL('image/webp', 0.82);
    return webp.startsWith('data:image/webp') ? webp : c.toDataURL('image/png');
  }

  const ACT = {
    noop() {},
    back() { back(); },
    home() { ui.summary = null; ui.tab = 'focus'; nav('home'); },
    tab(k) { enterTab(k); },
    history() { ui.histDate = Date.now(); nav('history'); },
    perms() { ui.sheet = null; refreshStatus().then(() => nav('perms')); },
    goSession() { nav('session'); },
    openStart() { ui.sheet = { type: 'start' }; refreshStatus().then(render); render(); },
    closeSheet() { ui.sheet = null; render(); },
    backdrop(_, el, ev) { if (ev.target === el) { ui.sheet = null; render(); } },
    goalSheet() { ui.sheet = { type: 'goal' }; render(); },
    goalStep(a) { setStep(S, 'goalMin', dir(a), 15, 960, 15); },
    pickDay(ts) { ui.histDate = Number(ts); render(); },
    histMode(m) { ui.histMode = m; render(); },
    histShift(a) { const d = new Date(ui.histDate); d.setMonth(d.getMonth() + dir(a), 1); ui.histDate = d.getTime(); render(); },
    timerMode(m) { S.timer.mode = m; save(); render(); },
    setTag(t) { S.tag = t; save(); render(); },
    newTag() { ui.sheet = { type: 'tag' }; render(); root.querySelector('#rfTagInput')?.focus(); },
    saveTag() { const v = (root.querySelector('#rfTagInput')?.value || '').trim(); if (v && !S.tags.includes(v)) { S.tags.push(v); S.tag = v; save(); } ui.sheet = { type: 'start' }; render(); },
    focusStep(a) { setStep(S.timer, 'focusMin', dir(a), 5, 480, 5); },
    breakCount(a) { setStep(S.timer, 'breaks', dir(a), 0, 12, 1); },
    breakLen(a) { setStep(S.timer, 'breakMin', dir(a), 1, 30, 1); },
    pFocus(a) { setStep(S.timer, 'pomoFocus', dir(a), 5, 120, 5); },
    pBreak(a) { setStep(S.timer, 'pomoBreak', dir(a), 1, 30, 1); },
    pRounds(a) { setStep(S.timer, 'pomoRounds', dir(a), 1, 12, 1); },
    ultra(k) { S.ultra[k] = !S.ultra[k]; save(); render(); },
    startNow() { if (S.ultra.strict && S.timer.mode !== 'stopwatch' && !permsOk() && needsBlocking()) toast('Blocking is not active, so strict mode only locks this screen.'); startSession(); },
    takeBreak, endBreak, pause: togglePause,
    giveUp() { ui.sheet = { type: 'giveup' }; render(); },
    stopNow() { finishSession(false); },
    blockedList() { ui.sheet = { type: 'blocked' }; loadApps().then(render); render(); },
    themeCycle() { const t = ['library', 'forest', 'night']; S.theme = t[(t.indexOf(S.theme) + 1) % t.length]; save(); render(); },
    pickApps(target) { openApps(target, false); },
    pickToggle(pkg) {
      const p = ui.pick; if (!p) return;
      if (p.single) { ui.limit = { pkg, limitMin: 60, emergency: 2, strict: false, isNew: !S.limits.some(l => l.pkg === pkg) }; const ex = S.limits.find(l => l.pkg === pkg); if (ex) Object.assign(ui.limit, ex, { isNew: false }); ui.sheet = { type: 'limit' }; return render(); }
      p.sel.has(pkg) ? p.sel.delete(pkg) : p.sel.add(pkg);
      const l = root.querySelector('#rfPickList'); if (l) l.innerHTML = pickList(apps.filter(a => !ui.query || a.label.toLowerCase().includes(ui.query.toLowerCase()))); else render();
    },
    pickDistracting() { apps.forEach(a => { if (catOf(a.pkg) === 'distracting') ui.pick.sel.add(a.pkg); }); render(); },
    pickNone() { ui.pick.sel.clear(); render(); },
    pickDone() {
      const p = ui.pick, back2 = p.target === 'session' ? { type: 'start' } : null;
      if (!p.single) { const arr = [...p.sel]; if (p.target === 'session') S.blocked = arr; else if (p.target === 'sched') ui.sched.blocked = arr; save(); }
      ui.sheet = back2; ui.pick = null; render();
    },
    cycleCat(pkg) { const o = ['distracting', 'productive', 'other']; S.categories[pkg] = o[(o.indexOf(catOf(pkg)) + 1) % 3]; save(); render(); },
    newSched() { ui.sched = { isNew: true, id: uid(), name: 'Study Schedule', enabled: true, from: 1080, to: 1200, days: [1, 2, 3, 4, 5], blocked: [...S.blocked], strict: false, blockHome: false, blockNotifications: false, youtubeStudy: false, pausedUntil: 0 }; nav('schedEdit'); },
    editSched(id) { const s = S.schedules.find(x => x.id === id); if (!s) return; ui.sched = JSON.parse(JSON.stringify(s)); nav('schedEdit'); },
    addSuggested(arg) { const [name, from, to] = arg.split('|'); S.schedules.push({ id: uid(), name, enabled: false, from: Number(from), to: Number(to), days: [1, 2, 3, 4, 5], blocked: [...S.blocked], strict: false, blockHome: false, blockNotifications: false, youtubeStudy: false, pausedUntil: 0 }); save(); toast(name + ' added. Turn it on when ready.'); },
    schedDay(d) { const i = Number(d), a = ui.sched.days; a.includes(i) ? a.splice(a.indexOf(i), 1) : a.push(i); a.sort(); render(); },
    schedFlag(k) { ui.sched[k] = !ui.sched[k]; render(); },
    saveSched() {
      const d = ui.sched; if (!d.name.trim()) d.name = 'Study Schedule';
      if (!d.days.length) return toast('Pick at least one day');
      if (d.from === d.to) return toast('Start and end time must differ');
      const rec = { ...d }; delete rec.isNew;
      const i = S.schedules.findIndex(x => x.id === d.id); i >= 0 ? S.schedules[i] = rec : S.schedules.push(rec);
      save(); ui.sched = null; ui.tab = 'schedule'; nav('home'); toast('Schedule saved');
    },
    delSched() { S.schedules = S.schedules.filter(x => x.id !== ui.sched.id); save(); ui.sched = null; ui.tab = 'schedule'; nav('home'); },
    schedToggle(id) {
      const s = S.schedules.find(x => x.id === id), now = Date.now(); if (!s) return;
      if (s.enabled && !(s.pausedUntil > now)) { ui.sheet = { type: 'pause', id }; return render(); }
      s.enabled = true; s.pausedUntil = 0; save(); render();
    },
    pauseSched(k) {
      const s = S.schedules.find(x => x.id === ui.sheet.id), now = Date.now(); if (!s) return;
      if (k === 'today') s.pausedUntil = addDays(startOfDay(now), 1); else if (k === '7') s.pausedUntil = now + 7 * DAY; else s.enabled = false;
      save(); ui.sheet = null; render(); toast('Schedule saved');
    },
    newLimit() { openApps('limit', true); },
    editLimit(pkg) { ui.pick = { single: true, sel: new Set(), target: 'limit' }; ACT.pickToggle(pkg); },
    limStep(a) { setStepUi(ui.limit, 'limitMin', dir(a), 5, 1440, 15); },
    limEmerg(a) { setStepUi(ui.limit, 'emergency', dir(a), 0, 9, 1); },
    limStrict() { ui.limit.strict = !ui.limit.strict; render(); },
    saveLimit() { const l = { pkg: ui.limit.pkg, limitMin: ui.limit.limitMin, emergency: ui.limit.emergency, strict: ui.limit.strict }; const i = S.limits.findIndex(x => x.pkg === l.pkg); i >= 0 ? S.limits[i] = l : S.limits.push(l); save(); ui.sheet = null; ui.pick = null; render(); },
    delLimit() { S.limits = S.limits.filter(x => x.pkg !== ui.limit.pkg); save(); ui.sheet = null; ui.pick = null; render(); },
    shorts(k) { S.shorts[k] = !S.shorts[k]; save(); render(); },
    addSite() {
      const raw = (root.querySelector('#rfSite')?.value || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');
      if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(raw)) return toast('Enter a site like example.com');
      if (!S.sites.includes(raw)) S.sites.push(raw); save(); render();
    },
    delSite(s) { S.sites = S.sites.filter(x => x !== s); save(); render(); },
    statsMode(m) { ui.statsMode = m; render(); },
    statsFilter(f) { ui.statsFilter = f; render(); },
    statsShift(a) { ui.statsDate = addDays(ui.statsDate, dir(a) * (ui.statsMode === 'weekly' ? 7 : 1)); statsLoad(); },
    stamps() { nav('stamps'); },
    newStamp() { camInput().click(); },
    stampNow() { ACT.newStamp(); },
    retake() { ACT.newStamp(); },
    stampFilter(f) { ui.stamp.filter = f; ui.stamp.preview = makeStamp(stampImg, f, ui.stamp.border); render(); },
    stampBorder(v) { ui.stamp.border = v === '1'; ui.stamp.preview = makeStamp(stampImg, ui.stamp.filter, ui.stamp.border); render(); },
    saveStamp() { S.stamps.unshift({ id: uid(), date: Date.now(), img: ui.stamp.preview, minutes: Math.round((ui.summary?.focusMs || 0) / MIN) }); ui.stamp = null; stampImg = null; save(); ui.summary = null; nav('stamps'); toast('Stamp saved'); },
    delStamp(id) { S.stamps = S.stamps.filter(x => x.id !== id); save(); render(); },
    permAccessibility() { native('openAccessibilitySettings'); },
    permUsage() { native('openUsageAccessSettings'); },
    permNotif() { native('openNotificationListenerSettings'); },
    permAdmin() { native('requestDeviceAdmin'); },
    permAdminOff() { native('removeDeviceAdmin').then(() => refreshStatus().then(render)); }
  };
  function setStepUi(obj, key, delta, min, max, step) { obj[key] = clamp(obj[key] + delta * step, min, max); render(); }

  function back() {
    if (ui.sheet) { if (ui.sheet.type === 'apps' && ui.pick) { ACT.pickDone(); return true; } ui.sheet = null; render(); return true; }
    const parents = { history: 'home', stamps: 'home', perms: 'home', summary: 'home', stampMaker: 'stamps', schedEdit: 'home', session: 'home' };
    if (ui.view === 'schedEdit') ui.tab = 'schedule';
    if (parents[ui.view]) { nav(parents[ui.view]); return true; }
    return false;
  }

  root.addEventListener('click', ev => {
    const el = ev.target.closest?.('[data-act]'); if (!el || !root.contains(el)) return;
    const fn = ACT[el.dataset.act]; if (typeof fn === 'function') fn(el.dataset.arg, el, ev);
  });
  root.addEventListener('input', ev => {
    const k = ev.target?.dataset?.in; if (!k) return;
    if (k === 'query') {
      ui.query = ev.target.value;
      const q = ui.query.trim().toLowerCase();
      if (ui.sheet?.type === 'apps' && ui.pick) {
        const l = root.querySelector('#rfPickList');
        if (l) l.innerHTML = pickList(apps.filter(a => !q || a.label.toLowerCase().includes(q)));
      } else if (ui.view === 'home' && ui.tab === 'stats') {
        const m = statsModel(), l = root.querySelector('#rfStatList');
        if (l) l.innerHTML = statList(m.list, m.weekly);
      }
    }
    if (k === 'schedName' && ui.sched) ui.sched.name = ev.target.value;
  });
  root.addEventListener('change', ev => {
    const t = ev.target;
    if (t.dataset?.in === 'schedFrom' && ui.sched) ui.sched.from = fromTimeInput(t.value);
    if (t.dataset?.in === 'schedTo' && ui.sched) ui.sched.to = fromTimeInput(t.value);
  });

  // ---------------------------------------------------------------- lifecycle
  function open() {
    S = load();
    ui.sheet = null; ui.view = S.active ? 'session' : 'home'; ui.tab = ui.tab || 'focus';
    render();
    clearInterval(ticker); ticker = setInterval(tick, 1000);
    refreshStatus().then(async () => { await loadApps(); await loadUsage(startOfDay(Date.now()), Date.now()); save(); render(); });
    if (S.active) tick();
  }
  function close() { clearInterval(ticker); ticker = 0; }
  document.addEventListener?.('visibilitychange', () => { if (!document.hidden && !root.classList.contains('hidden')) refreshStatus().then(render); });
  pushConfig();

  window.ShytphoneRefocus = {
    open, close, back,
    _test: { fmtDur, fmtClock, buildSession, sessionFocusMs, scheduleActiveAt, nextScheduleStart, buildNativeConfig, focusByDay, categoryTotals, normalize, state: () => S }
  };
})();
