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
    schedules: [], limits: [], shorts: { youtube: false, instagram: false, ytFirst: true, igFirst: true },
    web: { browsers: false, adult: false, study: false, allowed: [] }, protect: { uninstall: false, split: false, floating: false },
    sites: [], categories: {}, stamps: [], appNames: {}, theme: 'library'
  });
  function normalize(x) {
    const d = defaults();
    if (!x || typeof x !== 'object') return d;
    const out = Object.assign(d, x);
    out.ultra = Object.assign(defaults().ultra, x.ultra);
    out.timer = Object.assign(defaults().timer, x.timer);
    out.shorts = Object.assign(defaults().shorts, x.shorts);
    if (x.shorts && x.shorts.allowFirst) { out.shorts.ytFirst = true; out.shorts.igFirst = true; }
    out.web = Object.assign(defaults().web, x.web);
    if (!Array.isArray(out.web.allowed)) out.web.allowed = [];
    out.protect = Object.assign(defaults().protect, x.protect);
    ['sessions', 'blocked', 'schedules', 'limits', 'sites', 'stamps', 'tags'].forEach(k => { if (!Array.isArray(out[k])) out[k] = d[k]; });
    return out;
  }
  function load() { try { return normalize(JSON.parse(localStorage.getItem(KEY))); } catch (_) { return defaults(); } }
  let S = load();
  const ui = { view: 'home', tab: 'focus', sheet: null, stack: [], ctx: 'session', histMode: 'day', histDate: Date.now(), statsMode: 'daily', statsDate: Date.now(),
    statsFilter: 'all', query: '', toast: '', sched: null, pick: null, limit: null, stamp: null, summary: null, collapsed: {}, pauseSel: 'today', why: false, wheel: null,
    preview: null, camErr: '', fall: false, fallId: '', bookDay: '', q: 0, wantAdmin: null, sumTimer: 0 };
  let perm = { native: false, usageAccess: false, accessibility: false, notificationListener: false, deviceAdmin: false };
  let apps = [];             // [{pkg,label,icon}]
  let appsLoaded = false;
  const usage = {};          // dayStartMs -> {pkg: ms}
  let usageGranted = false;
  let ticker = 0, toastTimer = 0;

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
      v: 2, session,
      schedules: st.schedules.map(s => ({
        id: s.id, name: s.name, enabled: !!s.enabled, pausedUntil: s.pausedUntil || 0, breakUntil: s.breakUntil || 0, days: s.days, from: s.from, to: s.to,
        blocked: s.blocked, strict: !!s.strict, blockHome: !!s.blockHome, blockNotifications: !!s.blockNotifications, youtubeStudy: !!s.youtubeStudy,
        alarm: { on: !!s.alarmOn, poster: s.alarmPoster || 0 }
      })),
      limits: st.limits.map(l => ({ pkg: l.pkg, limitMs: l.limitMin * MIN, strict: !!l.strict, emergency: l.emergency || 0, remind: l.remind !== false })),
      shorts: st.shorts, sites: st.sites, web: st.web, protect: st.protect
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
    ui.sheet = null; ui.stack = []; ui.view = 'session'; save(); render();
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
  const appIcon = (pkg, size = 36) => {
    const a = apps.find(x => x.pkg === pkg);
    return '<span class="rf-ico" style="width:' + size + 'px;height:' + size + 'px;border-radius:' + Math.round(size * .27) + 'px">' + (a?.icon ? '<img alt="" src="data:image/png;base64,' + a.icon + '">' : esc(appLabel(pkg).slice(0, 1).toUpperCase())) + '</span>';
  };
  const needsBlocking = () => S.blocked.length || S.schedules.some(s => s.enabled && s.blocked.length) || S.limits.length || S.shorts.youtube || S.shorts.instagram || S.sites.length || S.web.browsers || S.web.adult || S.web.study;
  const permsOk = () => perm.native && perm.accessibility;

  // ---------------------------------------------------------------- icons & primitives
  const ICONS = {
    hourglass: '<path d="M7 3h10M7 21h10"/><path d="M8 3c0 5 4 6 4 9s-4 4-4 9M16 3c0 5-4 6-4 9s4 4 4 9"/>',
    calendar: '<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M9 3v4M15 3v4"/>',
    chart: '<path d="M5 20V10M12 20V4M19 20v-7"/>',
    block: '<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>',
    chev: '<path d="M9 6l6 6-6 6"/>', down: '<path d="M6 9l6 6 6-6"/>', back: '<path d="M15 5l-7 7 7 7"/>', left: '<path d="M15 5l-7 7 7 7"/>',
    play: '<path d="M8 5l11 7-11 7z" fill="currentColor"/>', plus: '<path d="M12 5v14M5 12h14"/>', close: '<path d="M6 6l12 12M18 6L6 18"/>',
    check: '<path d="M5 12l5 5 9-10"/>', lock: '<rect x="5" y="11" width="14" height="10" rx="3"/><path d="M8 11V8a4 4 0 018 0v3"/>',
    bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>', shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>', pencil: '<path d="M4 20l1-4L16 5l3 3L8 19z"/>', menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    help: '<path d="M5 5h14v10H10l-5 4z"/><path d="M9 9h6M9 12h4"/>', bell: '<path d="M6 16V11a6 6 0 0112 0v5l2 2H4z"/><path d="M10 21h4"/>',
    notif: '<path d="M6 16V11a6 6 0 0112 0v5l2 2H4z"/><path d="M4 4l16 16"/>', home: '<path d="M4 11l8-7 8 7v9H4z"/>', trash: '<path d="M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13"/>',
    flip: '<path d="M4 8h12l-3-3M20 16H8l3 3"/>', globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
    incog: '<path d="M4 14h16M6 14l1.5-6h9L18 14"/><circle cx="8" cy="17" r="2"/><circle cx="16" cy="17" r="2"/>', yt: '<rect x="3" y="6" width="18" height="12" rx="4"/><path d="M10 9.5l5 2.5-5 2.5z" fill="currentColor"/>',
    split: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M4 12h16"/>', float: '<rect x="4" y="5" width="12" height="10" rx="2"/><rect x="9" y="11" width="11" height="8" rx="2"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4"/>',
    moon: '<path d="M20 14.5A8 8 0 019.5 4 8 8 0 1020 14.5z"/>', cloud: '<path d="M7 18a4 4 0 010-8 5 5 0 019.6-1A4.5 4.5 0 0117 18z"/>',
    note: '<path d="M6 4h9l3 3v13H6z"/><path d="M9 11h6M9 15h4"/>', reels: '<rect x="4" y="4" width="16" height="16" rx="5"/><path d="M4 9h16M9 4l3 5M14 4l3 5M10.5 12.5l4 2.5-4 2.5z" fill="currentColor"/>'
  };
  const svgI = (n, s = 20, extra = '') => '<svg viewBox="0 0 24 24" width="' + s + '" height="' + s + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ' + extra + '>' + (ICONS[n] || '') + '</svg>';
  const mascot = (s = 44) => '<svg viewBox="0 0 48 48" width="' + s + '" height="' + s + '" aria-hidden="true"><path d="M8 10c0-3 2-5 5-5h22c3 0 5 2 5 5v20c0 8-7 13-16 13S8 38 8 30z" fill="#7ed957"/><path d="M14 8c3 3 17 3 20 0" stroke="#4b9c32" stroke-width="3" fill="none" stroke-linecap="round"/><circle cx="17" cy="24" r="5" fill="#fff"/><circle cx="31" cy="24" r="5" fill="#fff"/><circle cx="18" cy="25" r="2.6" fill="#1b2a14"/><circle cx="30" cy="25" r="2.6" fill="#1b2a14"/><path d="M20 33c2.5 2 5.5 2 8 0" stroke="#1b2a14" stroke-width="2.4" fill="none" stroke-linecap="round"/></svg>';
  const bookArt = () => '<svg viewBox="0 0 40 52" width="40" height="52" aria-hidden="true"><rect x="3" y="2" width="32" height="46" rx="4" fill="#7a56d6"/><rect x="3" y="2" width="6" height="46" rx="3" fill="#5a3bb0"/><rect x="14" y="10" width="16" height="12" rx="2" fill="#e8dcff" opacity=".85"/><path d="M14 28h16M14 33h11" stroke="#e8dcff" stroke-width="2" stroke-linecap="round" opacity=".7"/></svg>';

  /** Thick ring with the green arrow marker at the progress head (as in Regain). */
  function bigRing(frac, size, stroke, big, small) {
    const f = clamp(frac, 0, 1), c = size / 2, r = (size - stroke) / 2, len = 2 * Math.PI * r, ang = f * 360;
    const mx = c + r * Math.sin(ang * Math.PI / 180), my = c - r * Math.cos(ang * Math.PI / 180), mr = stroke * 0.55;
    return '<svg class="rf-bigring" viewBox="0 0 ' + size + ' ' + size + '"><circle cx="' + c + '" cy="' + c + '" r="' + r + '" fill="none" stroke="#252825" stroke-width="' + stroke + '"/>' +
      (f > 0 ? '<circle cx="' + c + '" cy="' + c + '" r="' + r + '" fill="none" stroke="#7ed957" stroke-width="' + stroke + '" stroke-linecap="round" stroke-dasharray="' + (len * f) + ' ' + len + '" transform="rotate(-90 ' + c + ' ' + c + ')"/>' : '') +
      '<g transform="translate(' + mx + ' ' + my + ') rotate(' + ang + ')"><circle r="' + mr + '" fill="#7ed957"/><path d="M-' + mr * .45 + ' 0h' + mr * .9 + 'M' + mr * .05 + ' -' + mr * .4 + 'l' + mr * .4 + ' ' + mr * .4 + 'l-' + mr * .4 + ' ' + mr * .4 + '" stroke="#12320b" stroke-width="' + mr * .22 + '" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g>' +
      '<text x="50%" y="' + (c + (small ? 2 : size * .08)) + '" font-size="' + Math.round(size * .17) + '" font-weight="700">' + esc(big) + '</text>' +
      (small ? '<rect x="' + (c - size * .2) + '" y="' + (c + size * .07) + '" width="' + size * .4 + '" height="' + size * .075 + '" rx="' + size * .037 + '" fill="#ffffff10"/><text x="50%" y="' + (c + size * .125) + '" font-size="' + Math.round(size * .04) + '" opacity=".65">' + esc(small) + '</text>' : '') + '</svg>';
  }
  const miniRing = (frac, size, sel) => { const c = size / 2, r = c - 3, len = 2 * Math.PI * r, f = clamp(frac, 0, 1); return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '"><circle cx="' + c + '" cy="' + c + '" r="' + r + '" fill="none" stroke="#2a2d2a" stroke-width="4"/>' + (f > 0 ? '<circle cx="' + c + '" cy="' + c + '" r="' + r + '" fill="none" stroke="#7ed957" stroke-width="4" stroke-linecap="round" stroke-dasharray="' + len * f + ' ' + len + '" transform="rotate(-90 ' + c + ' ' + c + ')"/>' : '') + '</svg>'; };
  const swView = on => '<i class="rf-switch ' + (on ? 'on' : '') + '"></i>';
  const sw = (on, act, arg) => '<button type="button" class="rf-switch ' + (on ? 'on' : '') + '" role="switch" aria-checked="' + !!on + '" data-act="' + act + '" data-arg="' + esc(arg || '') + '"></button>';
  const helpBtn = '<button class="rf-help" data-act="help">' + svgI('help', 16) + ' Help</button>';
  const top = (title, back, right) => '<header class="rf-top">' + (back ? '<button class="rf-back-btn" data-act="back" aria-label="Back">' + svgI('back', 22) + '</button>' : '') + '<h2>' + esc(title) + '</h2>' + (right === undefined ? helpBtn : right) + '</header>';
  const seg = (items, cur, act) => '<div class="rf-seg">' + items.map(([k, l]) => '<button data-act="' + act + '" data-arg="' + k + '" class="' + (cur === k ? 'on' : '') + '">' + l + '</button>').join('') + '</div>';
  const utabs = (items, cur, act) => '<div class="rf-utabs">' + items.map(([k, l]) => '<button data-act="' + act + '" data-arg="' + k + '" class="' + (cur === k ? 'on' : '') + '">' + l + '</button>').join('') + '</div>';
  const roundStepper = (act, val) => '<div class="rf-rstep"><button data-act="' + act + '" data-arg="-1">−</button><b>' + val + '</b><button data-act="' + act + '" data-arg="1" class="plus">+</button></div>';
  const row = (title, value, act, arg) => '<button class="rf-row2" data-act="' + act + '" data-arg="' + esc(arg || '') + '"><span>' + title + '</span><span class="rf-dim2">' + value + ' ' + svgI('chev', 16) + '</span></button>';
  const sheetHead = (title, closeAct) => '<div class="rf-shead"><h3>' + title + '</h3>' + (closeAct === false ? '' : '<button class="rf-x" data-act="' + (closeAct || 'closeSheet') + '" aria-label="Close">' + svgI('close', 18) + '</button>') + '</div>';
  const navBar = () => '<nav class="rf-nav"><div class="rf-navpill">' + [['focus', 'hourglass', 'Focus'], ['schedule', 'calendar', 'Schedule'], ['stats', 'chart', 'Stats']]
    .map(([k, i, l]) => '<button data-act="tab" data-arg="' + k + '" class="' + (ui.tab === k ? 'on' : '') + '">' + svgI(i, 20) + '<span>' + l + '</span></button>').join('') + '</div>' +
    '<div class="rf-navpill solo"><button data-act="tab" data-arg="blocks" class="' + (ui.tab === 'blocks' ? 'on' : '') + '">' + svgI('block', 20) + '<span>Blocks</span></button></div></nav>';
  function permBanner() {
    if (!needsBlocking() || permsOk()) return '';
    const msg = perm.native ? 'Allow the Accessibility permission so Re-Focus can block apps.' : 'Blocking only works in the Android app.';
    return '<button class="rf-card rf-warn" data-act="perms"><div class="rf-row"><div class="rf-grow"><strong>Blocking is not active</strong><div class="rf-dim">' + esc(msg) + '</div></div>' + svgI('chev', 16) + '</div></button>';
  }
  const timelineBar = list => {
    const sorted = list.slice().sort((a, b) => a.start - b.start);
    return '<div class="rf-timeline">' + sorted.map(s => { const d = startOfDay(s.start), l = (s.start - d) / DAY * 100, w = Math.max(1.6, (Math.max(s.end || s.start, s.start + s.focusMs) - s.start) / DAY * 100); return '<i style="left:' + l + '%;width:' + Math.min(w, 100 - l) + '%"></i>'; }).join('') + '</div><div class="rf-tl-labels"><span>12am</span><span>6am</span><span>12pm</span><span>6pm</span><span>12am</span></div>';
  };

  // ---------------------------------------------------------------- screens: focus home
  const streak = () => { const by = focusByDay(S, Date.now()); let n = 0, d = startOfDay(Date.now()); if (!by[dayKey(d)]) d = addDays(d, -1); while (by[dayKey(d)]) { n++; d = addDays(d, -1); } return n; };
  function homeScreen() {
    const now = Date.now(), done = todayFocus(), goal = S.goalMin * MIN, a = S.active;
    const t = categoryTotals(usage[startOfDay(now)]), total = t.distracting + t.productive + t.other, sum = total || 1;
    const sch = S.schedules.map(s => ({ s, act: scheduleActiveAt(s, now), at: scheduleActiveAt(s, now) ? now : nextScheduleStart(s, now) })).sort((x, y) => (y.act ? 1 : 0) - (x.act ? 1 : 0) || (x.at || 9e15) - (y.at || 9e15))[0];
    const pill = x => !x.s.enabled || x.s.pausedUntil > now ? '<span class="rf-spill">❚❚ Paused</span>' : x.act ? '<span class="rf-spill on">● Active now</span>' : '<span class="rf-spill">In ' + fmtDur((x.at || now) - now) + '</span>';
    const actv = sch?.act ? sch : null, left = actv ? (actv.s.breaks || 0) - brkUsed(actv.s) : 0;
    return '<div class="rf-homehead"><button class="rf-avatar" data-act="perms" aria-label="Permissions">' + mascot(38) + '</button></div>' +
      '<div class="rf-scroll">' + permBanner() +
      (a ? '<button class="rf-card" data-act="goSession"><div class="rf-row"><div class="rf-grow"><strong>Focus session running</strong><div class="rf-dim">' + esc(a.tag) + ' · ' + fmtDur(sessionFocusMs(a, now)) + ' so far</div></div><span class="rf-badge">Return</span></div></button>' : '') +
      '<button type="button" class="rf-ringbtn" data-act="history">' + bigRing(done / goal, 260, 36, fmtDur(done), 'Focus goal ' + fmtDur(goal)) + '</button>' +
      '<button class="rf-card rf-st" data-act="tab" data-arg="stats"><div class="rf-row sb"><div><strong class="rf-med">' + (perm.usageAccess ? fmtDur(total) : '--') + '</strong><div class="rf-dim">Screen Time</div></div>' + svgI('chev', 18) + '</div>' +
      '<div class="rf-bar3"><i style="flex:' + (t.productive / sum || .33) + ';background:#7ed957"></i><i style="flex:' + (t.distracting / sum || .33) + ';background:#ff8a1f"></i><i style="flex:' + (t.other / sum || .33) + ';background:#3a3d3a"></i></div></button>' +
      '<button class="rf-card rf-stamp-card" data-act="book"><div><strong>Stamp Book</strong><div class="rf-dim">' + S.stamps.length + ' stamps collected</div></div><span class="rf-bookart">' + bookArt() + '</span></button>' +
      (sch ? '<div class="rf-label">Upcoming schedule</div><div class="rf-card rf-schcard"><div class="rf-row"><span class="rf-schico">' + svgI(sch.s.from < 720 ? 'sun' : sch.s.from < 1020 ? 'cloud' : 'moon', 22) + '</span><div class="rf-grow"><strong>' + esc(sch.s.name) + '</strong><div class="rf-dim">' + fmtTod(sch.s.from) + ' – ' + fmtTod(sch.s.to) + '</div></div>' + pill(sch) + '</div>' +
        (actv && actv.s.breaks ? '<button class="rf-btn mini" data-act="schedBreak" data-arg="' + actv.s.id + '"' + (left <= 0 || actv.s.breakUntil > now ? ' disabled' : '') + '>' + (actv.s.breakUntil > now ? 'On break · ' + fmtDur(actv.s.breakUntil - now) : 'Take a break (' + Math.max(0, left) + ' left)') + '</button>' : '') + '</div>' : '') +
      '</div>' + (a ? '' : '<div class="rf-ctawrap"><button class="rf-cta" data-act="openStart">Start focus timer<span class="go">' + svgI('play', 20) + '</span></button></div>') + navBar();
  }
  const brkUsed = s => (s.breaksDay === dayKey(Date.now()) ? s.breaksUsed || 0 : 0);

  // ---------------------------------------------------------------- history (day / week / month)
  function historyScreen() {
    const now = Date.now(), byDay = focusByDay(S, now), sel = startOfDay(ui.histDate), goal = S.goalMin * MIN, mode = ui.histMode, isToday = sel === startOfDay(now);
    const title = mode === 'month' ? 'This month' : isToday ? 'Today' : new Date(sel).toLocaleDateString([], { day: 'numeric', month: 'short' });
    const wk = startOfWeek(sel);
    const strip = '<div class="rf-week">' + DOW.map((l, i) => { const ts = addDays(wk, i), ms = byDay[dayKey(ts)] || 0; return '<button data-act="pickDay" data-arg="' + ts + '" class="' + (ts === sel ? 'sel' : '') + '"><span>' + l + '</span>' + miniRing(ms / goal, 34) + '</button>'; }).join('') + '</div>';
    let body = '';
    const key = dayKey(sel), list = S.sessions.filter(s => dayKey(s.start) === key).sort((a, b) => a.start - b.start), ms = byDay[key] || 0;
    if (mode === 'month') {
      const d = new Date(sel), first = new Date(d.getFullYear(), d.getMonth(), 1), days = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(), lead = (first.getDay() + 6) % 7;
      let total = 0, n = 0, cells = DOW.map(x => '<div class="rf-dim">' + x + '</div>').join('');
      for (let i = 0; i < lead; i++) cells += '<span></span>';
      for (let day = 1; day <= days; day++) {
        const ts = new Date(d.getFullYear(), d.getMonth(), day).getTime(), v = byDay[dayKey(ts)] || 0; total += v; if (v) n++;
        const tip = ts === sel ? '<div class="rf-tip"><b>' + fmtDur(v) + '</b><span>Goal ' + fmtDur(goal) + '</span></div>' : '';
        cells += '<button data-act="pickDay" data-arg="' + ts + '" class="rf-day ' + (ts === sel ? 'sel' : '') + '">' + miniRing(v / goal, 38) + '<em>' + day + '</em>' + tip + '</button>';
      }
      const m0 = new Date(d.getFullYear(), d.getMonth(), 1);
      body = '<div class="rf-monthnav"><button data-act="histShift" data-arg="-1">' + svgI('back', 18) + '</button><strong>' + m0.toLocaleDateString([], { month: 'long', year: 'numeric' }) + '</strong><button data-act="histShift" data-arg="1">' + svgI('chev', 18) + '</button></div><div class="rf-card rf-cal"><div class="rf-month">' + cells + '</div></div>' +
        '<div class="rf-row" style="justify-content:space-around;margin:18px 0"><div style="text-align:center"><div class="rf-med">' + fmtDur(total) + '</div><div class="rf-dim">Total focus</div></div><div style="text-align:center"><div class="rf-med">' + fmtDur(n ? total / n : 0) + '</div><div class="rf-dim">Daily avg</div></div></div>';
    } else if (mode === 'week') {
      const vals = [0, 1, 2, 3, 4, 5, 6].map(i => byDay[dayKey(addDays(wk, i))] || 0), tot = vals.reduce((a, b) => a + b, 0), mx = Math.max(goal, ...vals);
      body = strip + '<div class="rf-card"><div class="rf-row sb"><strong class="rf-med">' + fmtDur(tot) + '</strong><span class="rf-dim">avg ' + fmtDur(tot / 7) + '/day</span></div><svg class="rf-chart" viewBox="0 0 280 130">' + vals.map((v, i) => { const h = Math.round(v / mx * 100); return '<rect x="' + (i * 40 + 8) + '" y="' + (110 - h) + '" width="26" height="' + Math.max(h, 3) + '" rx="7" fill="' + (v ? '#7ed957' : '#2a2d2a') + '"/><text x="' + (i * 40 + 21) + '" y="125">' + DOW[i] + '</text>'; }).join('') + '</svg></div>';
    } else {
      body = strip + '<div class="rf-ringbtn">' + bigRing(ms / goal, 230, 32, fmtDur(ms), 'Focus goal ' + fmtDur(goal)) + '</div>' + (isToday ? '<div style="text-align:center"><button class="rf-pillbtn" data-act="goalSheet">' + svgI('pencil', 14) + ' Edit Goal</button></div>' : '');
    }
    const tags = {}; list.forEach(s => { tags[s.tag] = (tags[s.tag] || 0) + s.focusMs; });
    const detail = (mode === 'month' ? '<div class="rf-card"><div class="rf-row sb"><strong>' + new Date(sel).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'short' }) + '</strong><b>' + fmtDur(ms) + '</b></div></div>' : '') +
      '<div class="rf-card"><h3>' + (isToday ? 'Todays summary' : 'Summary') + '</h3>' + timelineBar(list) + '</div>' +
      '<div class="rf-card"><h3>Tags</h3>' + (Object.keys(tags).length ? Object.entries(tags).map(([t, v]) => '<div class="rf-row sb" style="margin:6px 0 4px"><span>' + esc(t) + '</span><span class="rf-dim2">' + fmtDur(v) + '</span></div><div class="rf-tagbar"><i style="width:' + Math.max(4, v / ms * 100) + '%"></i></div>').join('') : '<div class="rf-dim">No tags yet.</div>') + '</div>' +
      '<div class="rf-card"><h3>Sessions</h3>' + (list.length ? list.map(s => '<div class="rf-row sb" style="padding:7px 0"><span>' + new Date(s.start).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ' · ' + esc(s.tag) + '</span><span class="rf-dim2">' + fmtDur(s.focusMs) + (s.completed ? '' : ' (stopped)') + '</span></div>').join('') : '<div class="rf-dim">No sessions this day.</div>') + '</div>';
    return top(title, true) + '<div class="rf-scroll">' + seg([['day', 'Day'], ['week', 'Week'], ['month', 'Month']], mode, 'histMode') + body + detail + '</div>';
  }

  // ---------------------------------------------------------------- usage stats
  function niceScale(maxMs) {
    const steps = [5, 10, 15, 30, 60, 120, 180, 300, 600, 900, 1200, 1800];
    const step = steps.find(s => s * MIN * 3 >= maxMs) || 1800;
    return { step: step * MIN, max: step * MIN * 3 };
  }
  const axisLabel = ms => ms >= HOUR ? Math.round(ms / HOUR) + 'h' : Math.round(ms / MIN) + 'm';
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
    const prev = [0, 1, 2, 3, 4, 5, 6].reduce((t, i) => t + sumOf(categoryTotals(usage[addDays(wk, i - 7)])), 0);
    return { sel, wk, weekly, days, per, sums, list, total, cats: categoryTotals(agg), prev, curAll: days.reduce((t, ts) => t + sumOf(categoryTotals(usage[ts])), 0) };
  }
  const sumOf = t => t.distracting + t.productive + t.other;
  function statsChart(m) {
    const sc = niceScale(Math.max(1, ...m.sums)), W = 340, H = 190, L = 34, B = 24, ph = H - B - 8, bw = 24, gap = (W - L - 7 * bw) / 7;
    let g = '';
    for (let i = 0; i <= 3; i++) { const y = 8 + ph - ph * i / 3; g += '<line x1="' + L + '" x2="' + W + '" y1="' + y + '" y2="' + y + '" stroke="#ffffff10"/><text x="' + (L - 6) + '" y="' + (y + 3) + '" text-anchor="end">' + axisLabel(sc.step * i) + '</text>'; }
    m.per.forEach((t, i) => {
      const x = L + gap / 2 + i * (bw + gap); let y = 8 + ph;
      [['distracting', '#ff8a1f'], ['productive', '#7ed957'], ['other', '#8a8d8a']].forEach(([k, c]) => { const h = t[k] / sc.max * ph; if (h > .4) { y -= h; g += '<rect x="' + x + '" y="' + y + '" width="' + bw + '" height="' + h + '" fill="' + c + '" rx="2"/>'; } });
      g += '<text x="' + (x + bw / 2) + '" y="' + (H - 6) + '" text-anchor="middle" style="' + (m.days[i] === m.sel && !m.weekly ? 'fill:#fff;font-weight:700' : '') + '">' + DOW[i] + '</text>';
    });
    return '<svg class="rf-schart" viewBox="0 0 ' + W + ' ' + H + '">' + g + '</svg>';
  }
  const legend = c => '<div class="rf-legend">' + [['distracting', 'Distracting', '#ff8a1f'], ['productive', 'Productive', '#7ed957'], ['other', 'Others', '#8a8d8a']].map(([k, l, col]) => '<div><i style="background:' + col + '"></i><div><b>' + fmtDur(c[k]) + '</b><span>' + l + '</span></div></div>').join('') + '</div>';
  const catName = c => c === 'other' ? 'Others' : c[0].toUpperCase() + c.slice(1);
  const statList = (list, weekly) => list.length ? list.map(([pkg, ms]) => '<button class="rf-approw" data-act="catPick" data-arg="' + esc(pkg) + '">' + appIcon(pkg, 46) + '<div class="rf-grow"><strong>' + esc(appLabel(pkg)) + '</strong><div class="rf-cat ' + catOf(pkg) + '"><i></i>' + catName(catOf(pkg)) + '</div></div><span class="rf-dim2">' + fmtDur(weekly ? ms / 7 : ms) + (weekly ? '(avg)' : '') + ' ' + svgI('chev', 16) + '</span></button>').join('') : '<div class="rf-empty">' + (perm.usageAccess ? 'No app usage recorded for this period.' : 'Allow Usage Access to see your stats.') + '</div>';
  function statsScreen() {
    const m = statsModel(), { sel, wk, weekly } = m;
    const pct = m.prev ? Math.round((m.curAll - m.prev) / m.prev * 100) : 0;
    return top('Usage Stats', false) + utabs([['daily', 'Daily'], ['weekly', 'Weekly']], ui.statsMode, 'statsMode') + '<div class="rf-scroll">' +
      (!perm.usageAccess ? '<button class="rf-card rf-warn" data-act="perms"><strong>Usage Access needed</strong><div class="rf-dim">' + (perm.native ? 'Tap to allow it, then come back.' : 'Stats are only available in the Android app.') + '</div></button>' : '') +
      '<div class="rf-chips2">' + [['all', 'All apps'], ['distracting', 'Distracting'], ['productive', 'Productive'], ['other', 'Others']].map(([k, l]) => '<button class="' + (ui.statsFilter === k ? 'on' : '') + '" data-act="statsFilter" data-arg="' + k + '">' + l + (ui.statsFilter === k ? ' ' + svgI('check', 14) : '') + '</button>').join('') + '</div>' +
      '<div class="rf-statnav"><button data-act="statsShift" data-arg="-1">' + svgI('back', 22) + '</button><div><div class="rf-huge">' + fmtDur(m.total) + '</div><div class="rf-dim2">' + (weekly ? new Date(wk).toLocaleDateString([], { day: 'numeric', month: 'short' }) + ' - ' + new Date(addDays(wk, 6)).toLocaleDateString([], { day: 'numeric', month: 'short' }) : (sel === startOfDay(Date.now()) ? 'Today - ' : '') + new Date(sel).toLocaleDateString([], { weekday: 'short', day: '2-digit', month: 'short' })) + '</div>' +
      (weekly && m.prev ? '<div class="rf-vs">' + (pct === 0 ? '−' : pct > 0 ? '↑' : '↓') + ' ' + Math.abs(pct) + '% vs last week</div>' : '') + '</div><button data-act="statsShift" data-arg="1">' + svgI('chev', 22) + '</button></div>' +
      statsChart(m) + legend(m.cats) +
      '<label class="rf-search">' + svgI('search', 18) + '<input type="search" data-in="query" placeholder="Search apps" value="' + esc(ui.query) + '"></label><div class="rf-card rf-list" id="rfStatList">' + statList(m.list, weekly) + '</div></div>' + navBar();
  }

  // ---------------------------------------------------------------- focus session
  const THEMES = [
    { id: 'library', name: 'Library', group: 'Nature', css: 'radial-gradient(60% 40% at 78% 24%,#ffcf7a99,#0000 70%),repeating-linear-gradient(90deg,#3b2410 0 14px,#52331a 14px 22px,#2c1a0c 22px 34px),linear-gradient(#3a2412,#150c06)' },
    { id: 'forest', name: 'Forest', group: 'Nature', css: 'radial-gradient(70% 45% at 50% 20%,#9be7a455,#0000 70%),repeating-linear-gradient(100deg,#0f3a1e 0 18px,#14502a 18px 30px),linear-gradient(#124a26,#06190c)' },
    { id: 'mountain', name: 'Mountains', group: 'Nature', css: 'radial-gradient(50% 30% at 70% 18%,#ffd8a8aa,#0000 70%),linear-gradient(#27406b 0%,#5b7fa8 45%,#2c3e55 46%,#16202e 100%)' },
    { id: 'rain', name: 'Rain', group: 'Nature', css: 'repeating-linear-gradient(105deg,#ffffff10 0 2px,#0000 2px 14px),linear-gradient(#1c2a3a,#0a1018)' },
    { id: 'lofi', name: 'Lofi room', group: 'Lofi', css: 'radial-gradient(60% 40% at 25% 30%,#ff8fd866,#0000 70%),radial-gradient(60% 40% at 80% 70%,#6fb2ff55,#0000 70%),linear-gradient(#2a1740,#120a22)' },
    { id: 'night', name: 'Night sky', group: 'Lofi', css: 'radial-gradient(2px 2px at 20% 30%,#fff,#0000),radial-gradient(2px 2px at 70% 20%,#fff,#0000),radial-gradient(1.5px 1.5px at 50% 60%,#fff,#0000),radial-gradient(1.5px 1.5px at 85% 75%,#fff,#0000),linear-gradient(#141a4a,#05071a)' },
    { id: 'sunset', name: 'Sunset', group: 'Lofi', css: 'linear-gradient(#3b1f5a 0%,#c4476b 45%,#ff9d57 70%,#1c1020 71%)' },
    { id: 'plain', name: 'Plain', group: 'Lofi', css: 'radial-gradient(80% 50% at 50% 30%,#1c3a20,#07110a)' }
  ];
  const themeCss = id => (THEMES.find(t => t.id === id) || THEMES[0]).css;
  const QUOTES = ['There is no limit to what you can achieve if you put your mind to it.', 'Small steps, every day.', 'Keep going. You know you are gonna make it.', 'Deep work beats busy work.', 'Study hard, so you don’t have to worry about results.'];
  function sessionScreen() {
    const a = S.active; if (!a) return homeScreen();
    const now = Date.now(), onBreak = a.breakUntil > now, phase = currentPhase(a, now), pBreak = phase && !phase.focus;
    const label = onBreak || pBreak ? 'Break time' : a.mode === 'stopwatch' ? 'Stopwatch' : a.mode === 'pomodoro' ? 'Pomodoro ' + (phase?.round || 1) + '/' + (phase?.rounds || 1) : 'Timer';
    const n = streak();
    return '<div class="rf-stage" style="background:' + themeCss(S.theme) + '"><div class="rf-shade"></div>' +
      '<button class="rf-toppill" data-act="history"><span class="ico">' + svgI('note', 18) + '</span><span>' + (n ? 'Focus streak: ' + n + (n === 1 ? ' day' : ' days') : 'Start your streak today!') + '</span>' + svgI('chev', 16) + '</button>' +
      '<div class="rf-dots"><i class="on"></i><i></i></div>' +
      (a.paused ? '<button class="rf-circle paused" data-act="pause"><div class="rf-clock dim" id="rfClock">' + clockText(a, now) + '</div><div class="rf-pausemsg">You have paused the timer. Tap on the timer and time to resume.</div></button>' :
        '<div class="rf-circle ' + (onBreak || pBreak ? 'break' : '') + '">' + (onBreak || pBreak ? '' : '<button class="rf-tagbtn" data-act="tagSheet">' + esc(a.tag) + ' ' + svgI('down', 14) + '</button>') + '<div class="rf-lbl">' + label + '</div><div class="rf-clock" id="rfClock">' + clockText(a, now) + '</div>' +
        (onBreak || pBreak || a.mode === 'pomodoro' ? '' : '<button class="rf-mini" data-act="takeBreak">Take a break</button>') + '</div>') +
      '<div class="rf-bubble">' + esc(QUOTES[(Math.floor(a.start / MIN) + (ui.q || 0)) % QUOTES.length]) + '</div>' +
      '<div class="rf-stage-bar"><button data-act="themes" aria-label="Themes">' + svgI('menu', 20) + '</button><button class="rf-mascot" data-act="cheer" aria-label="Mascot">' + mascot(52) + '</button><button data-act="blockedList" aria-label="Blocked apps">' + svgI(a.ultra.strict ? 'lock' : 'block', 20) + '</button></div>' +
      (onBreak ? '<button class="rf-pause" data-act="endBreak">End break time</button>' : a.paused ? '<button class="rf-pause" data-act="pause">Resume</button>' : '<button class="rf-pause" data-act="pause">Pause</button>') +
      '<button class="rf-allowed" data-act="allowedApps"><i></i>Open allowed apps</button></div>';
  }
  function summaryScreen() {
    const s = ui.summary, done = todayFocus(), goal = S.goalMin * MIN;
    return '<div class="rf-summary" data-act="toStamp"><div class="rf-sumtop">' + fmtDur(s?.focusMs || 0) + '</div>' + bigRing(done / goal, 250, 34, fmtDur(done), 'Focus goal ' + fmtDur(goal)) + '<div class="rf-dim" style="margin-top:22px">' + (s?.completed ? 'Nice focus!' : 'Stopped early') + ' · tap to continue</div></div>';
  }

  // ---------------------------------------------------------------- stamps: camera, editor, book
  const FILTERS = { Original: 'none', Warm: 'sepia(.35) saturate(1.3) brightness(1.02)', Vintage: 'sepia(.65) contrast(.9) brightness(.95)', Mono: 'grayscale(1) contrast(1.1)', Cool: 'hue-rotate(15deg) saturate(1.1) brightness(1.05)', Grainy: 'contrast(1.25) brightness(.92) saturate(.85)' };
  function camScreen() {
    return '<div class="rf-cam"><video id="rfVideo" autoplay playsinline muted></video><div class="rf-camshade"></div><div id="rfFrame" class="rf-frame"></div>' +
      '<button class="rf-camx" data-act="camClose" aria-label="Close">' + svgI('close', 22) + '</button><button class="rf-camflip" data-act="camFlip" aria-label="Flip camera">' + svgI('flip', 22) + '</button>' +
      '<div class="rf-cammsg" id="rfCamMsg" ' + (ui.camErr ? '' : 'hidden') + '><p>Camera isn’t available inside the app.</p><button class="rf-btn mini" data-act="camPick">Choose a photo instead</button></div>' +
      '<div class="rf-camfoot"><button class="rf-shutter" data-act="shoot" aria-label="Take stamp photo"><i></i></button><span>Frame your desk. Tap to stamp.</span></div></div>';
  }
  function stampEditScreen() {
    const st = ui.stamp; if (!st) return homeScreen();
    const thumb = (f, b, label, sel, act, arg) => '<button class="rf-thumb ' + (sel ? 'on' : '') + '" data-act="' + act + '" data-arg="' + arg + '"><span class="img ' + (b ? 'b' : '') + '"><img alt="" src="' + st.thumb + '" style="filter:' + (FILTERS[f] || 'none') + '"></span><em>' + label + '</em></button>';
    return '<div class="rf-edit"><div class="rf-edtop"><button class="rf-back-btn" data-act="camBack" aria-label="Back">' + svgI('back', 22) + '</button><span>' + new Date().toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }) + '</span></div>' +
      '<div class="rf-edbody"><img class="rf-stamp-preview" alt="Stamp preview" src="' + st.preview + '"><div class="rf-filters">' + Object.keys(FILTERS).map(f => thumb(f, true, f, st.filter === f, 'stampFilter', f)).join('') + '</div>' +
      '<div class="rf-filters two">' + thumb(st.filter, true, 'Border', st.border, 'stampBorder', '1') + thumb(st.filter, false, 'Borderless', !st.border, 'stampBorder', '0') + '</div></div>' +
      '<div class="rf-edfoot"><button class="rf-btn" data-act="saveStamp">Save stamp</button><button class="rf-linkbtn" data-act="retake">Retake photo</button></div></div>';
  }
  function bookDays() {
    const keys = new Set([...S.stamps.map(s => dayKey(s.date)), ...S.sessions.map(s => dayKey(s.start))]);
    return [...keys].sort();
  }
  function bookScreen() {
    const days = bookDays(), key = ui.bookDay && days.includes(ui.bookDay) ? ui.bookDay : (days[days.length - 1] || dayKey(Date.now())), i = days.indexOf(key);
    const stamps = S.stamps.filter(s => dayKey(s.date) === key), by = focusByDay(S, Date.now()), ms = by[key] || 0;
    const prevKey = dayKey(addDays(new Date(key + 'T00:00:00').getTime(), -1)), prevMs = by[prevKey] || 0;
    const msg = ms > prevMs ? 'You beat yesterday.' : ms ? 'Keep it steady.' : 'A fresh page.';
    const slots = [[8, 6, -5], [52, 4, 4], [10, 38, 3], [50, 36, -4], [28, 64, 5], [60, 62, -3]];
    const d = new Date(key + 'T00:00:00'), isToday = key === dayKey(Date.now());
    return '<div class="rf-bookscreen"><button class="rf-back-btn abs" data-act="back" aria-label="Back">' + svgI('back', 22) + '</button><div class="rf-fall' + (ui.fall ? ' go' : '') + '"></div>' +
      '<div class="rf-book"><div class="rf-spine"></div><div class="rf-datetab">' + d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }) + '</div>' +
      stamps.map((s, n) => { const p = slots[n % slots.length]; return '<button class="rf-pasted' + (ui.fall && n === 0 && ui.fallId === s.id ? ' land' : '') + '" data-act="stampOpts" data-arg="' + s.id + '" style="left:' + p[0] + '%;top:' + p[1] + '%;transform:rotate(' + p[2] + 'deg)"><img alt="Stamp" src="' + s.img + '"><em>' + (s.minutes ? s.minutes + 'm' : '') + '</em></button>'; }).join('') +
      '<div class="rf-bookfoot"><div class="rf-dim2">' + (isToday ? 'Studied today' : 'Studied') + '</div><div class="rf-hl"><span>' + fmtDur(ms) + '</span></div><div class="rf-bookmsg">' + msg + '<br>Small gap, big habit.</div></div></div>' +
      '<div class="rf-booknav"><button data-act="bookShift" data-arg="-1"' + (i <= 0 ? ' disabled' : '') + '>' + svgI('back', 20) + '</button><span class="rf-dim2">' + (days.length ? (i + 1) + ' / ' + days.length : 'No pages yet') + '</span><button data-act="bookShift" data-arg="1"' + (i < 0 || i >= days.length - 1 ? ' disabled' : '') + '>' + svgI('chev', 20) + '</button></div>' +
      (S.stamps.length ? '' : '<div class="rf-empty">After a focus session you can stamp your desk.</div>') + '<button class="rf-btn bookbtn" data-act="newStamp">Add a stamp</button></div>';
  }

  // ---------------------------------------------------------------- schedules
  const POSTERS = [
    { bg: 'linear-gradient(#2f7a34,#b5481f 40%,#2f7a34)', text: 'Keep going, you know you’re gonna make it.' },
    { bg: 'linear-gradient(#5c9fd6,#2a5d93)', text: 'Bro, go study!!' },
    { bg: 'linear-gradient(#7d3fa8,#ff8a5b 70%,#2b1a3a)', text: 'TIME TO PROVE THEM WRONG' },
    { bg: 'linear-gradient(#35507a,#8a8f9a)', text: 'There is no tomorrow' },
    { bg: 'linear-gradient(#e0884a,#2a2230 70%)', text: 'Study hard, so you don’t have to worry about results.' },
    { bg: 'linear-gradient(#cfcfcf,#8c8c8c)', text: '“I Always Win”' }
  ];
  const poster = (i, cls) => '<span class="rf-poster ' + (cls || '') + '" style="background:' + POSTERS[i % POSTERS.length].bg + '"><em>' + esc(POSTERS[i % POSTERS.length].text) + '</em></span>';
  const schedIcon = s => svgI(s.from < 720 ? 'sun' : s.from < 1020 ? 'cloud' : 'moon', 22);
  const tiles = blocked => '<div class="rf-tiles"><button class="rf-tile green" data-act="pickApps"><div class="rf-tilehead">' + svgI('shield', 22) + '<span class="arrow">›</span><span class="stack">' + blocked.slice(0, 3).map(p => appIcon(p, 26)).join('') + '</span></div><span class="rf-count">' + blocked.length + (blocked.length === 1 ? ' app' : ' apps') + '</span><strong>Blocked apps</strong></button>' +
    '<button class="rf-tile yellow" data-act="ultra">' + svgI('bolt', 110) + '<strong>Ultra focus</strong><span>Achieve non stop focus</span></button></div>';
  function scheduleScreen() {
    const now = Date.now();
    const cards = S.schedules.map(s => {
      const paused = !s.enabled || s.pausedUntil > now, act = scheduleActiveAt(s, now), nxt = nextScheduleStart(s, now);
      const pill = paused ? '<span class="rf-spill">❚❚ Paused</span>' : act ? '<span class="rf-spill on">● Active now</span>' : '<span class="rf-spill">' + (nxt ? 'Starts in ' + fmtDur(nxt - now) : 'No upcoming day') + '</span>';
      return '<div class="rf-card rf-schcard ' + (paused ? 'dim' : '') + '"><div class="rf-row"><button class="rf-grow rf-blockbtn" data-act="editSched" data-arg="' + s.id + '"><div class="rf-row"><span class="rf-schico">' + schedIcon(s) + '</span><strong class="rf-schname">' + esc(s.name) + '</strong></div><div class="rf-dim" style="margin:6px 0 0 34px">' + fmtTod(s.from) + ' - ' + fmtTod(s.to) + ' | ' + (s.days.length === 7 ? 'Every day' : s.days.length === 5 && !s.days.includes(6) && !s.days.includes(7) ? 'Mon - Fri' : s.days.map(d => DOW_LONG[d - 1].slice(0, 3)).join(', ')) + '</div><div style="margin:10px 0 0 0">' + pill + '</div></button>' + sw(s.enabled && !(s.pausedUntil > now), 'schedToggle', s.id) + '</div></div>';
    }).join('');
    const sug = [['Morning Study', 360, 480], ['Afternoon Study', 840, 960], ['Evening Study', 1080, 1200], ['Night Study', 1260, 1380]].filter(x => !S.schedules.some(s => s.name === x[0]));
    return top('Focus Schedules', false, '<button class="rf-help" data-act="history">' + svgI('chart', 16) + ' Progress</button>') + '<div class="rf-scroll">' + permBanner() + cards +
      (sug.length ? '<div class="rf-label">Suggested schedule</div><div class="rf-carousel">' + sug.map(x => '<div class="rf-sugg"><div><strong>' + x[0] + '</strong><div class="rf-dim">' + fmtTod(x[1]) + ' - ' + fmtTod(x[2]) + ' | Mon - Fri</div></div><button class="rf-plus" data-act="addSuggested" data-arg="' + x.join('|') + '" aria-label="Add">' + svgI('plus', 20) + '</button></div>').join('') + '</div><div class="rf-dots2">' + sug.map((_, i) => '<i class="' + (i === 0 ? 'on' : '') + '"></i>').join('') + '</div>' : '') +
      '</div><div class="rf-ctawrap center"><button class="rf-createbtn" data-act="newSched">Create Schedule</button></div>' + navBar();
  }
  function schedEditScreen() {
    const d = ui.sched; if (!d) return scheduleScreen();
    const sel = (key, val) => '<label class="rf-timesel"><span>' + fmtTod(val) + '</span>' + svgI('down', 16) + '<input type="time" data-in="' + key + '" value="' + toTimeInput(val) + '"></label>';
    return '<header class="rf-top"><button class="rf-back-btn" data-act="back" aria-label="Back">' + svgI('back', 22) + '</button><h2>' + esc(d.name) + ' <button class="rf-plain" data-act="renameSched" aria-label="Rename">' + svgI('pencil', 18) + '</button></h2></header><div class="rf-scroll">' +
      '<div class="rf-card"><div class="rf-fromto"><div class="rf-ftline"><i class="a"></i><b></b><i class="b"></i></div><div class="rf-ftrows"><div class="rf-row sb"><span class="rf-dim2">From</span>' + sel('schedFrom', d.from) + '</div><div class="rf-row sb"><span class="rf-dim2">To</span>' + sel('schedTo', d.to) + '</div></div></div><hr class="rf-hr">' +
      '<div class="rf-dim2" style="margin:4px 0 10px">Active days</div><div class="rf-days">' + DOW.map((l, i) => '<button data-act="schedDay" data-arg="' + (i + 1) + '" class="' + (d.days.includes(i + 1) ? 'on' : '') + '">' + l + '</button>').join('') + '</div></div>' +
      '<div class="rf-card"><div class="rf-row">' + poster(d.alarmPoster || 0, 'thumb') + '<div class="rf-grow"><strong>Alarm Reminder</strong><div><button class="rf-linkbtn small" data-act="posters">Change</button></div></div>' + sw(d.alarmOn, 'schedFlag', 'alarmOn') + '</div></div>' +
      '<button class="rf-card rf-rowcard" data-act="breakSheet"><span>Breaks</span><span class="rf-dim2">' + d.breakMin + ' min · ' + d.breaks + ' breaks ' + svgI('chev', 16) + '</span></button>' +
      tiles(d.blocked) + '</div><div class="rf-ctawrap"><button class="rf-btn" data-act="saveSched">Save</button></div>';
  }

  // ---------------------------------------------------------------- blocks tab
  const fmtLimit = min => fmtDur(min * MIN);
  function suggestLimits() {
    const have = new Set(S.limits.map(l => l.pkg)), tot = {};
    Object.values(usage).forEach(m => Object.entries(m || {}).forEach(([p, ms]) => { if (catOf(p) === 'distracting' && !IGNORED.includes(p)) tot[p] = (tot[p] || 0) + ms; }));
    let list = Object.entries(tot).sort((a, b) => b[1] - a[1]).map(x => x[0]).filter(p => !have.has(p));
    if (list.length < 2) list = list.concat(apps.filter(a => catOf(a.pkg) === 'distracting' && !have.has(a.pkg) && !list.includes(a.pkg)).map(a => a.pkg));
    return list.slice(0, 2);
  }
  function blocksScreen() {
    const now = Date.now(), today = usage[startOfDay(now)] || {};
    const limRows = S.limits.map(l => {
      const spent = today[l.pkg] || 0, over = spent >= l.limitMin * MIN;
      return '<button class="rf-card rf-limcard" data-act="editLimit" data-arg="' + esc(l.pkg) + '"><div class="rf-row">' + appIcon(l.pkg, 46) + '<div class="rf-grow"><strong>' + esc(appLabel(l.pkg)) + '</strong><div class="rf-dim">' + fmtDur(spent) + ' spent / ' + fmtLimit(l.limitMin) + '</div></div>' + svgI('chev', 16) + '</div>' +
        (l.strict ? '<div class="rf-limfoot">' + svgI('lock', 14) + ' Strict mode is on till 11:59 pm</div>' : over ? '<div class="rf-limfoot"><i class="dot"></i> Blocking</div>' : '') + '</button>';
    }).join('');
    const sugRows = suggestLimits().map(p => '<div class="rf-card rf-dashed"><div class="rf-row">' + appIcon(p, 46) + '<div class="rf-grow"><strong>' + esc(appLabel(p)) + '</strong><div class="rf-dim">Suggested limit</div></div><button class="rf-addbtn" data-act="addLimitFor" data-arg="' + esc(p) + '">' + svgI('plus', 16) + ' Add</button></div></div>').join('');
    const sh = (key, name, icon, added) => '<div class="rf-card"><div class="rf-row"><span class="rf-bigico ' + key + '">' + svgI(icon, 26) + '</span><strong class="rf-grow">' + name + '</strong>' + (added ? '<button class="rf-addbtn on" data-act="shortsAsk" data-arg="' + key + '">' + svgI('check', 16) + ' Added</button>' : '<button class="rf-addbtn" data-act="shortsAsk" data-arg="' + key + '">' + svgI('plus', 16) + ' Add</button>') + '</div></div>';
    const pr = (key, title, desc) => '<div class="rf-card rf-protect"><div class="rf-grow"><strong>' + title + '</strong><div class="rf-dim">' + desc + '</div></div>' + sw(S.protect[key], 'protect', key) + '</div>';
    return top('Blocks', false) + '<div class="rf-scroll">' + permBanner() +
      '<div class="rf-sec"><h3>App Limits</h3><button class="rf-greenlink" data-act="newLimit">' + svgI('plus', 16) + ' Add App</button></div>' + limRows + sugRows + (limRows || sugRows ? '' : '<div class="rf-empty">Set a daily limit for any app.</div>') +
      '<div class="rf-sec"><h3>Block Shorts</h3></div>' + sh('youtube', 'YouTube Shorts', 'yt', S.shorts.youtube) + sh('instagram', 'IG Reels', 'reels', S.shorts.instagram) +
      '<div class="rf-sec"><h3>Other blocks</h3></div><div class="rf-card"><div class="rf-row"><span class="rf-bigico">' + svgI('globe', 26) + '</span><strong class="rf-grow">Block Websites</strong><button class="rf-addbtn ' + (S.sites.length ? 'on' : '') + '" data-act="sitesSheet">' + (S.sites.length ? svgI('check', 16) + ' ' + S.sites.length : svgI('plus', 16) + ' Add') + '</button></div></div>' +
      '<div class="rf-sec"><h3>Strict mode protections</h3></div>' +
      pr('uninstall', 'Block Re-Focus uninstall', 'Cannot uninstall the app while on (uses Device admin)') + pr('split', 'Block split screen', 'Cannot use blocked apps in split screen') + pr('floating', 'Block floating window', 'Cannot use blocked apps in a floating window') +
      '</div>' + navBar();
  }

  // ---------------------------------------------------------------- permissions
  function permsScreen() {
    const row = (ok, title, why, act, label) => '<div class="rf-card"><div class="rf-row"><div class="rf-grow"><strong>' + title + '</strong><div class="rf-dim">' + why + '</div></div>' + (ok ? '<span class="rf-badge">On</span>' : '<button class="rf-addbtn" data-act="' + act + '">' + label + '</button>') + '</div></div>';
    return top('Permissions', true, '') + '<div class="rf-scroll">' +
      (perm.native ? '' : '<div class="rf-card rf-warn"><strong>Android app only</strong><div class="rf-dim">These switches only exist in the Android app. In a browser the timer and journal still work.</div></div>') +
      row(perm.accessibility, 'Accessibility service', 'Required for blocking. Detects which app is open and, only if you enable them, the Shorts/Reels player and browser address bar. Never reads typed text.', 'permAccessibility', 'Allow') +
      row(perm.usageAccess, 'Usage access', 'Required for screen time, stats and daily limits.', 'permUsage', 'Allow') +
      row(perm.notificationListener, 'Notification access', 'Optional. Silences notifications from blocked apps during focus. Only the app name is used.', 'permNotif', 'Allow') +
      row(perm.deviceAdmin, 'Device admin', 'Optional uninstall protection.' + (perm.deviceAdmin ? ' Tap Off to remove it.' : ''), perm.deviceAdmin ? 'permAdminOff' : 'permAdmin', perm.deviceAdmin ? 'Off' : 'Allow') +
      '<div class="rf-card"><strong>Camera</strong><div class="rf-dim">Asked by Android the first time you take a stamp photo.</div></div>' +
      '<div class="rf-dim" style="padding:6px 4px">On Xiaomi, Oppo, Vivo or Samsung also allow auto-start and set battery to Unrestricted so the blocker is not killed.</div></div>';
  }

  // ---------------------------------------------------------------- sheets
  const O = () => (ui.ctx === 'sched' && ui.sched ? ui.sched : null);
  const blockedOf = () => (O() ? O().blocked : S.blocked);
  const ultraOf = () => O() || S.ultra;
  const breakOf = () => O() || S.timer;
  const radio = (on, title, desc, act, arg) => '<button class="rf-radio ' + (on ? 'on' : '') + '" data-act="' + act + '" data-arg="' + esc(arg) + '"><i></i><div><strong>' + title + '</strong>' + (desc ? '<span>' + desc + '</span>' : '') + '</div></button>';
  const ultraRow = (key, icon, title, desc, extra) => '<div class="rf-urow"><span class="ic">' + svgI(icon, 22) + '</span><div class="rf-grow"><strong>' + title + '</strong><div class="rf-dim">' + desc + '</div>' + (extra || '') + '</div>' + sw(ultraOf()[key], 'ultraTog', key) + '</div>';
  const siteSheet = (title, arr, act, delAct, hint) => sheetHead(title) + '<div class="rf-row"><input type="text" id="rfSite" placeholder="example.com" autocapitalize="off" autocorrect="off"><button class="rf-addbtn" data-act="' + act + '">Add</button></div>' + arr.map(s => '<div class="rf-app2"><div class="rf-grow">' + esc(s) + '</div><button class="rf-x" data-act="' + delAct + '" data-arg="' + esc(s) + '">' + svgI('close', 16) + '</button></div>').join('') + '<div class="rf-dim" style="margin-top:10px">' + hint + '</div>';
  function pickRows(list, sel) {
    const groups = [['distracting', 'Distracting'], ['productive', 'Productive'], ['other', 'Others']];
    return groups.map(([k, name]) => {
      const items = list.filter(a => catOf(a.pkg) === k); if (!items.length) return '';
      const all = items.every(a => sel.has(a.pkg)), open = !ui.collapsed[k];
      return '<div class="rf-card rf-group"><div class="rf-ghead"><button class="rf-plain rf-grow" data-act="collapse" data-arg="' + k + '">' + svgI(open ? 'down' : 'chev', 16) + ' ' + name + '</button>' + sw(all, 'pickGroup', k) + '</div>' +
        (open ? items.map(a => '<div class="rf-prow" data-act="pickToggle" data-arg="' + esc(a.pkg) + '">' + appIcon(a.pkg, 44) + '<div class="rf-grow">' + esc(a.label) + '</div>' + swView(sel.has(a.pkg)) + '</div>').join('') : '') + '</div>';
    }).join('') || '<div class="rf-empty">' + (plugin() ? 'No apps found.' : 'The real app list appears in the Android app. Showing sample apps.') + '</div>';
  }
  function sheet() {
    const s = ui.sheet; if (!s) return '';
    let inner = '', cls = '';
    switch (s.type) {
      case 'help': inner = sheetHead('Help') + '<div class="rf-help-body"><p><b>Focus</b> – start a timer, stopwatch or Pomodoro. Chosen apps are blocked while it runs.</p><p><b>Schedule</b> – block apps automatically at set times. Turn a schedule off to pause it.</p><p><b>Blocks</b> – daily app limits, Shorts/Reels and website blocking.</p><p><b>Stats</b> – tap an app to mark it Distracting, Productive or Others.</p><p>Blocking needs the Accessibility service (tap the avatar for Permissions).</p></div>'; break;
      case 'goal': inner = '<h3 class="c">Daily focus goal</h3><div class="rf-goalrow"><button data-act="goalStep" data-arg="-1">−</button><b>' + fmtDur(S.goalMin * MIN) + '</b><button data-act="goalStep" data-arg="1">+</button></div><button class="rf-btn" data-act="closeSheet">Save</button>'; break;
      case 'start': {
        const t = S.timer;
        inner = seg([['timer', 'Timer'], ['stopwatch', 'Stopwatch'], ['pomodoro', 'Pomodoro']], t.mode, 'timerMode') + '<div class="rf-card rf-rows">' +
          (t.mode === 'timer' ? row('Focus time', t.focusMin + ' mins', 'wheelFocus') + row('Break', t.breaks + ' breaks', 'breakSheet') : '') +
          (t.mode === 'stopwatch' ? row('Break length', t.breakMin + ' mins', 'breakDurSheet') : '') +
          (t.mode === 'pomodoro' ? '<div class="rf-row2"><span>Focus</span>' + roundStepper('pFocus', t.pomoFocus + 'm') + '</div><div class="rf-row2"><span>Break</span>' + roundStepper('pBreak', t.pomoBreak + 'm') + '</div><div class="rf-row2"><span>Rounds</span>' + roundStepper('pRounds', t.pomoRounds) + '</div>' : '') + '</div>' +
          tiles(S.blocked) + '<button class="rf-btn" data-act="toUltra">Continue</button>'; break;
      }
      case 'ultra': {
        const sess = ui.ctx !== 'sched';
        inner = '<h3 class="c">Ultra Focus Settings</h3>' + ultraRow('strict', 'bolt', 'Strict mode', ui.ctx === 'sched' ? 'No bypass while the schedule runs' : 'You cannot quit till timer ends') +
          ultraRow('youtubeStudy', 'yt', 'YouTube Study Mode', 'Keep YouTube, block Shorts', '<span class="rf-fav">♥ Students’ favorite feature</span>') +
          ultraRow('uninstallProtection', 'trash', 'Uninstall Protection', 'Cannot uninstall Re-Focus app') + ultraRow('blockNotifications', 'notif', 'Block Notifications', 'Block notifications from apps') + ultraRow('blockHome', 'home', 'Block home screen', 'Pressing Home brings you back') +
          (sess ? '<button class="rf-btn" data-act="startNow">Start Focus Now</button>' : '<button class="rf-btn" data-act="closeSheet">Done</button>'); break;
      }
      case 'uninstall': inner = sheetHead('Allow these permissions to turn on uninstall protection') + '<div class="rf-row2 plain"><div><strong>Device admin permissions</strong><div class="rf-dim">This helps prevent uninstalling Re-Focus</div></div><button class="rf-allow" data-act="adminAllow">Allow</button></div><button class="rf-why" data-act="why">' + svgI('shield', 18) + ' Why should I give this permission? ' + svgI(ui.why ? 'down' : 'chev', 16) + '</button>' + (ui.why ? '<div class="rf-dim" style="margin:8px 2px">Android only lets an app stop itself being uninstalled if it is a Device admin. Re-Focus requests no other admin power. You can turn it off any time in Permissions.</div>' : ''); break;
      case 'themes': inner = '<h3>Themes</h3>' + ['Nature', 'Lofi'].map(g => '<div class="rf-label">' + g + '</div><div class="rf-themes">' + THEMES.filter(t => t.group === g).map(t => '<button class="' + (S.theme === t.id ? 'on' : '') + '" data-act="setTheme" data-arg="' + t.id + '" style="background:' + t.css + '"><span>' + t.name + '</span></button>').join('') + '</div>').join(''); cls = 'tall'; break;
      case 'blocked': inner = '<h3 class="c">Blocked Apps</h3>' + (S.blocked.length ? S.blocked.map(p => '<div class="rf-prow">' + appIcon(p, 44) + '<div class="rf-grow">' + esc(appLabel(p)) + '</div>' + svgI('lock', 18) + '</div>').join('') : '<div class="rf-empty">No apps selected.</div>'); cls = 'tall'; break;
      case 'allowed': inner = '<h3 class="c">Allowed apps</h3>' + (apps.filter(a => !S.blocked.includes(a.pkg)).map(a => '<button class="rf-prow" data-act="launch" data-arg="' + esc(a.pkg) + '">' + appIcon(a.pkg, 44) + '<div class="rf-grow">' + esc(a.label) + '</div>' + svgI('chev', 16) + '</button>').join('') || '<div class="rf-empty">Open the Android app to launch allowed apps.</div>'); cls = 'tall'; break;
      case 'tags': inner = '<h3 class="c">Tag</h3>' + S.tags.map(g => radio(S.tag === g, esc(g), '', 'setTag', g)).join('') + '<div class="rf-row" style="margin-top:8px"><input type="text" id="rfTagInput" maxlength="20" placeholder="New tag"><button class="rf-addbtn" data-act="saveTag">Add</button></div>'; break;
      case 'giveup': inner = S.active?.ultra.strict ? '<h3 class="c">Strict mode is on</h3><div class="rf-dim c">You can’t quit until the timer ends.</div><button class="rf-btn" data-act="stayFocused">Stay focused</button>' : '<h3 class="c">Giving up early?</h3><button class="rf-btn" data-act="stayFocused">Stay focused</button><button class="rf-linkbtn" data-act="stopNow">Stop focusing</button>'; break;
      case 'wheel': {
        const w = ui.wheel, hrs = Array.from({ length: w.kind === 'limit' ? 24 : 13 }, (_, i) => i), mins = Array.from({ length: 12 }, (_, i) => i * 5);
        inner = '<div class="rf-dim c" style="margin:6px 0 4px">' + (w.kind === 'limit' ? 'Set a daily limit for this app.' : 'Set duration for your focus session.') + '</div><div class="rf-wheelbox"><div class="rf-wband"></div><div class="rf-wheel" data-wheel="h">' + hrs.map(h => '<div data-v="' + h + '" data-u="hours" class="' + (h === w.h ? 'sel' : '') + '">' + h + '</div>').join('') + '</div><div class="rf-wheel" data-wheel="m">' + mins.map(m => '<div data-v="' + m + '" data-u="mins" class="' + (m === w.m ? 'sel' : '') + '">' + m + '</div>').join('') + '</div></div><button class="rf-btn" data-act="wheelOk">Confirm</button>'; break;
      }
      case 'break': { const b = breakOf(); inner = '<h3>Break</h3><div class="rf-card rf-rows"><div class="rf-row2"><span>No. of breaks</span>' + roundStepper('breakCount', b.breaks) + '</div>' + row('Break duration', b.breakMin + ' mins', 'breakDurSheet') + '</div>'; break; }
      case 'breakDur': inner = '<h3>Break duration</h3>' + [3, 5, 10, 15, 20, 30].map(m => radio(breakOf().breakMin === m, m + ' mins', '', 'setBreakDur', m)).join(''); break;
      case 'apps': {
        const q = ui.query.trim().toLowerCase(), list = apps.filter(a => !q || a.label.toLowerCase().includes(q)), w = S.web;
        inner = sheetHead('Select Apps to Block', 'pickDone') + '<label class="rf-search">' + svgI('search', 18) + '<input type="search" data-in="query" placeholder="Search apps" value="' + esc(ui.query) + '"></label>' +
          '<div class="rf-card rf-group"><div class="rf-prow"><span class="rf-webico">' + svgI('globe', 22) + '</span><div class="rf-grow"><strong>Browser apps</strong><div class="rf-dim">' + (w.browsers ? 'Blocked' : 'Allowed completely') + '</div></div>' + sw(w.browsers, 'webTog', 'browsers') + '</div>' +
          '<div class="rf-prow"><span class="rf-webico">' + svgI('incog', 22) + '</span><div class="rf-grow"><strong>Block adult content</strong></div>' + sw(w.adult, 'webTog', 'adult') + '</div>' +
          '<div class="rf-prow"><span class="rf-webico">' + svgI('globe', 22) + '</span><button class="rf-blockbtn rf-grow" data-act="allowedSites"><strong>Study Mode</strong><div class="rf-dim">' + w.allowed.length + ' websites allowed ›</div></button>' + sw(w.study, 'webTog', 'study') + '</div></div>' +
          '<div id="rfPickList">' + pickRows(list, ui.pick.sel) + '</div>'; cls = 'tall'; break;
      }
      case 'limitApps': inner = sheetHead('Select an app', 'closeSheet') + '<label class="rf-search">' + svgI('search', 18) + '<input type="search" data-in="query" placeholder="Search apps" value="' + esc(ui.query) + '"></label><div id="rfPickList">' + (apps.map(a => '<button class="rf-prow" data-act="addLimitFor" data-arg="' + esc(a.pkg) + '">' + appIcon(a.pkg, 44) + '<div class="rf-grow">' + esc(a.label) + '</div>' + svgI('chev', 16) + '</button>').join('') || '<div class="rf-empty">No apps found.</div>') + '</div>'; cls = 'tall'; break;
      case 'limit': {
        const l = ui.limit;
        inner = '<div class="rf-shead"><div class="rf-row">' + appIcon(l.pkg, 34) + '<h3>' + esc(appLabel(l.pkg)) + ' limit</h3></div><button class="rf-x" data-act="closeSheet">' + svgI('close', 18) + '</button></div><hr class="rf-hr">' +
          '<div class="rf-card rf-rows">' + row('Limit', fmtLimit(l.limitMin), 'wheelLimit') + '<div class="rf-row2"><span>No. of emergency use</span>' + roundStepper('limEmerg', l.emergency) + '</div>' + row('Show reminders before limit', l.remind ? 'Yes' : 'No', 'limRemind') +
          '<div class="rf-row2"><div class="rf-grow"><strong>Strict mode</strong><div class="rf-dim">You cannot use the app once the limit is reached</div></div>' + sw(l.strict, 'limStrict') + '</div></div><button class="rf-btn" data-act="saveLimit">' + (l.isNew ? 'Add' : 'Save') + '</button>' + (l.isNew ? '' : '<button class="rf-linkbtn danger" data-act="delLimit">Remove limit</button>'); break;
      }
      case 'shorts': {
        const k = s.key, name = k === 'youtube' ? 'Shorts' : 'Reels', first = k === 'youtube' ? S.shorts.ytFirst : S.shorts.igFirst, added = S.shorts[k];
        inner = '<div class="rf-shead"><div class="rf-row"><span class="rf-bigico ' + k + ' sm">' + svgI(k === 'youtube' ? 'yt' : 'reels', 20) + '</span><h3>Allow first ' + name + '?</h3></div></div><hr class="rf-hr">' +
          radio(first, 'Yes', 'Allow first ' + name.toLowerCase() + ' and block scrolling', 'shortsSet', k + ':1') + radio(!first, 'No', 'All ' + name + ' will be blocked', 'shortsSet', k + ':0') + (added ? '<button class="rf-linkbtn danger" data-act="shortsOff" data-arg="' + k + '">Remove block</button>' : ''); break;
      }
      case 'sites': inner = siteSheet('Block Websites', S.sites, 'addSite', 'delSite', 'Works in Chrome, Brave, Edge, Firefox, Samsung Internet, Vivaldi, Opera and DuckDuckGo.'); break;
      case 'allowedSites': inner = siteSheet('Study Mode websites', S.web.allowed, 'addAllowed', 'delAllowed', 'When Study Mode is on, browsers may only open these sites during a focus session or schedule.'); break;
      case 'cat': inner = '<h3 class="c">' + esc(appLabel(s.pkg)) + '</h3>' + ['distracting', 'productive', 'other'].map(c => radio(catOf(s.pkg) === c, catName(c), '', 'setCat', s.pkg + '|' + c)).join(''); break;
      case 'pause': { const sc = S.schedules.find(x => x.id === s.id); inner = '<h3 class="c" style="margin-bottom:2px">Pause this schedule</h3><div class="rf-dim c" style="margin-bottom:12px">' + esc(sc?.name || '') + '</div><div class="rf-card rf-rows">' + [['today', 'Today'], ['7', '7 days'], ['off', 'Until I turn it ON back']].map(([k, l]) => radio(ui.pauseSel === k, l, '', 'pauseSel', k)).join('') + '</div><button class="rf-btn" data-act="pauseSched">Pause</button><button class="rf-linkbtn danger" data-act="delSchedId" data-arg="' + s.id + '">Delete Schedule</button>'; break; }
      case 'posters': inner = sheetHead('Alarm Reminder') + '<div class="rf-posters">' + POSTERS.map((p, i) => '<button class="' + (ui.sched.alarmPoster === i ? 'on' : '') + '" data-act="setPoster" data-arg="' + i + '">' + poster(i, 'big') + (ui.sched.alarmPoster === i ? '<b>' + svgI('check', 14) + '</b>' : '') + '</button>').join('') + '</div><button class="rf-btn" data-act="previewPoster">Preview</button>'; cls = 'tall'; break;
      case 'name': inner = '<h3 class="c">Schedule name</h3><input type="text" id="rfNameInput" maxlength="40" value="' + esc(ui.sched?.name || '') + '"><button class="rf-btn" data-act="saveName">Save</button>'; break;
      case 'stampOpts': inner = '<h3 class="c">Stamp</h3><button class="rf-btn" data-act="closeSheet">Keep it</button><button class="rf-linkbtn danger" data-act="delStamp" data-arg="' + s.id + '">Remove stamp</button>'; break;
    }
    return '<div class="rf-back" data-act="backdrop"><div class="rf-sheet ' + cls + '" data-sheet>' + inner + '</div></div>';
  }
  const previewLayer = () => ui.preview === undefined || ui.preview === null ? '' : '<div class="rf-preview" data-act="closePreview">' + poster(ui.preview, 'full') + '<button class="rf-btn" style="max-width:240px">Dismiss</button></div>';

  // ---------------------------------------------------------------- camera & stamps
  let camStream = null, camFacing = 'environment', stampImg = null;
  async function startCamera() {
    const v = root.querySelector('#rfVideo'); if (!v) return;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('no camera api');
      stopCamera();
      camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: camFacing, width: { ideal: 1280 }, height: { ideal: 1280 } }, audio: false });
      const v2 = root.querySelector('#rfVideo'); if (!v2) return stopCamera();
      v2.srcObject = camStream; ui.camErr = ''; await v2.play?.();
      root.querySelector('#rfCamMsg')?.setAttribute('hidden', '');
    } catch (_) { ui.camErr = 'unavailable'; root.querySelector('#rfCamMsg')?.removeAttribute('hidden'); }
  }
  function stopCamera() { try { camStream?.getTracks().forEach(t => t.stop()); } catch (_) {} camStream = null; }
  function cover(g, img, x, y, w, h) {
    const sc = Math.max(w / img.width, h / img.height), sw2 = w / sc, sh = h / sc;
    g.drawImage(img, (img.width - sw2) / 2, (img.height - sh) / 2, sw2, sh, x, y, w, h);
  }
  function makeStamp(img, filter, border, label) {
    const W = 300, H = 380, c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'), m = border ? 22 : 0, pw = W - 2 * m, ph = H - 2 * m - (border ? 40 : 0);
    g.fillStyle = '#f6f2e7'; g.fillRect(0, 0, W, H);
    g.save(); g.filter = FILTERS[filter] || 'none'; cover(g, img, m, m, pw, ph); g.restore();
    if (border) { g.fillStyle = '#3a372f'; g.font = '600 20px sans-serif'; g.fillText(label, m, H - m - 4); }
    g.globalCompositeOperation = 'destination-out';
    for (let x = 11; x < W; x += 22) for (const y of [0, H]) { g.beginPath(); g.arc(x, y, 6.5, 0, 7); g.fill(); }
    for (let y = 11; y < H; y += 22) for (const x of [0, W]) { g.beginPath(); g.arc(x, y, 6.5, 0, 7); g.fill(); }
    const webp = c.toDataURL('image/webp', 0.82);
    return webp.startsWith('data:image/webp') ? webp : c.toDataURL('image/png');
  }
  const stampLabel = () => fmtDur(ui.summary ? ui.summary.focusMs : todayFocus());
  function useImage(src) {
    try {
      const t = document.createElement('canvas'); t.width = 120; t.height = 150; cover(t.getContext('2d'), src, 0, 0, 120, 150);
      stampImg = src;
      ui.stamp = { filter: 'Original', border: true, thumb: t.toDataURL('image/jpeg', 0.7), preview: makeStamp(src, 'Original', true, stampLabel()) };
      nav('stampEdit');
    } catch (_) { toast('Could not use that photo'); }
  }
  function shoot() {
    const v = root.querySelector('#rfVideo'), fr = root.querySelector('#rfFrame');
    if (!v || !fr || !v.videoWidth) return toast('Camera is not ready yet');
    const vr = v.getBoundingClientRect(), f = fr.getBoundingClientRect(), vw = v.videoWidth, vh = v.videoHeight;
    const sc = Math.max(vr.width / vw, vr.height / vh), ox = (vr.width - vw * sc) / 2, oy = (vr.height - vh * sc) / 2;
    const c = document.createElement('canvas'); c.width = 600; c.height = Math.round(600 * f.height / f.width);
    c.getContext('2d').drawImage(v, (f.left - vr.left - ox) / sc, (f.top - vr.top - oy) / sc, f.width / sc, f.height / sc, 0, 0, c.width, c.height);
    useImage(c);
  }
  let cam = null;   // fallback file input lives outside the re-rendered tree
  function camInput() {
    if (cam) return cam;
    cam = document.createElement('input');
    cam.type = 'file'; cam.accept = 'image/*'; cam.setAttribute('capture', 'environment'); cam.hidden = true;
    cam.addEventListener('change', () => {
      const file = cam.files?.[0]; if (!file) return;
      const url = URL.createObjectURL(file), img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); useImage(img); };
      img.onerror = () => { URL.revokeObjectURL(url); toast('Could not read that photo'); };
      img.src = url; cam.value = '';
    });
    (document.body || root).appendChild(cam);
    return cam;
  }

  // ---------------------------------------------------------------- render
  const FULL = ['session', 'summary', 'cam', 'stampEdit', 'book'];
  function screen() {
    switch (ui.view) {
      case 'session': return sessionScreen();
      case 'summary': return summaryScreen();
      case 'history': return historyScreen();
      case 'schedEdit': return schedEditScreen();
      case 'book': return bookScreen();
      case 'cam': return camScreen();
      case 'stampEdit': return stampEditScreen();
      case 'perms': return permsScreen();
      default: return ui.tab === 'schedule' ? scheduleScreen() : ui.tab === 'blocks' ? blocksScreen() : ui.tab === 'stats' ? statsScreen() : homeScreen();
    }
  }
  function render() {
    root.classList.toggle('rf-full', FULL.includes(ui.view));
    root.classList.toggle('rf-session', ui.view === 'session');
    root.innerHTML = screen() + sheet() + previewLayer() + (ui.toast ? '<div class="rf-toast">' + esc(ui.toast) + '</div>' : '');
    afterRender();
  }
  function afterRender() {
    root.querySelectorAll?.('.rf-wheel').forEach(w => {
      const k = w.dataset.wheel, idx = k === 'h' ? ui.wheel.h : ui.wheel.m / 5; w.scrollTop = idx * 44;
    });
    if (ui.view === 'cam') {
      const v = root.querySelector('#rfVideo');
      if (v && camStream) { v.srcObject = camStream; v.play?.(); } else startCamera();
    }
    if (ui.view === 'summary' && !ui.sumTimer) ui.sumTimer = setTimeout(() => { ui.sumTimer = 0; if (ui.view === 'summary') nav('cam'); }, 2800);
    if (ui.sheet?.type === 'name') root.querySelector('#rfNameInput')?.focus();
    if (ui.sheet?.type === 'sites' || ui.sheet?.type === 'allowedSites') root.querySelector('#rfSite')?.focus();
  }

  // ---------------------------------------------------------------- actions
  const nav = view => {
    if (view !== 'cam') stopCamera();
    clearTimeout(ui.sumTimer); ui.sumTimer = 0;
    ui.view = view; ui.sheet = null; ui.stack = []; ui.preview = null; render();
    root.querySelector('.rf-scroll')?.scrollTo?.(0, 0);
  };
  const setSheet = s => { ui.sheet = s; ui.stack = []; render(); };
  const openSheet = s => { if (ui.sheet) ui.stack.push(ui.sheet); ui.sheet = s; render(); };
  const closeSheet = () => { ui.sheet = ui.stack.pop() || null; render(); };
  const ctxNow = () => { ui.ctx = ui.view === 'schedEdit' ? 'sched' : 'session'; };
  const persist = () => { if (!O()) save(); render(); };
  const dir = arg => Number(arg) || 0;
  const step = (obj, key, delta, min, max, st) => { obj[key] = clamp(obj[key] + delta * st, min, max); };
  function parseSite(id) {
    return (root.querySelector(id)?.value || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');
  }
  const validSite = s => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(s);
  async function statsLoad() {
    const wk = startOfWeek(ui.statsDate);
    await loadUsage(addDays(wk, -7), addDays(wk, 7)); render();
  }
  async function enterTab(tab) {
    ui.tab = tab; ui.view = 'home'; ui.sheet = null; ui.stack = []; render();
    if (tab === 'stats' || tab === 'focus' || tab === 'blocks') { await loadApps(); await loadUsage(addDays(startOfWeek(Date.now()), -7), Date.now()); render(); }
  }
  function applyAdmin() {
    if (!ui.wantAdmin || !perm.deviceAdmin) return;
    if (ui.wantAdmin === 'ultra') S.ultra.uninstallProtection = true; else S.protect.uninstall = true;
    ui.wantAdmin = null; save(); ui.sheet = null; ui.stack = []; render(); toast('Uninstall protection is on');
  }
  function pickUpdate() {
    const l = root.querySelector('#rfPickList'); if (!l) return render();
    const q = ui.query.trim().toLowerCase(), list = apps.filter(a => !q || a.label.toLowerCase().includes(q));
    l.innerHTML = ui.sheet?.type === 'limitApps' ? limitAppRows(list) : pickRows(list, ui.pick.sel);
  }
  const limitAppRows = list => list.map(a => '<button class="rf-prow" data-act="addLimitFor" data-arg="' + esc(a.pkg) + '">' + appIcon(a.pkg, 44) + '<div class="rf-grow">' + esc(a.label) + '</div>' + svgI('chev', 16) + '</button>').join('') || '<div class="rf-empty">No apps found.</div>';

  const ACT = {
    noop() {},
    back() { back(); },
    home() { ui.summary = null; ui.tab = 'focus'; nav('home'); },
    tab(k) { enterTab(k); },
    history() { ui.histDate = Date.now(); ui.histMode = 'day'; nav('history'); },
    perms() { refreshStatus().then(() => nav('perms')); },
    help() { openSheet({ type: 'help' }); },
    goSession() { nav('session'); },
    openStart() { ui.ctx = 'session'; setSheet({ type: 'start' }); refreshStatus().then(render); },
    closeSheet,
    backdrop(_, el, ev) { if (ev.target !== el) return; if (ui.sheet?.type === 'apps') return ACT.pickDone(); closeSheet(); },
    goalSheet() { setSheet({ type: 'goal' }); },
    goalStep(a) { step(S, 'goalMin', dir(a), 15, 960, 15); save(); render(); },
    pickDay(ts) { ui.histDate = Number(ts); render(); },
    histMode(m) { ui.histMode = m; render(); },
    histShift(a) { const d = new Date(ui.histDate); d.setMonth(d.getMonth() + dir(a), 1); ui.histDate = d.getTime(); render(); },
    // start flow
    timerMode(m) { S.timer.mode = m; save(); render(); },
    pFocus(a) { step(S.timer, 'pomoFocus', dir(a), 5, 120, 5); save(); render(); },
    pBreak(a) { step(S.timer, 'pomoBreak', dir(a), 1, 30, 1); save(); render(); },
    pRounds(a) { step(S.timer, 'pomoRounds', dir(a), 1, 12, 1); save(); render(); },
    toUltra() { ctxNow(); openSheet({ type: 'ultra' }); },
    ultra() { ctxNow(); openSheet({ type: 'ultra' }); },
    ultraTog(k) {
      const u = ultraOf();
      if (k === 'strict' && !O() && S.timer.mode === 'stopwatch' && !u.strict) return toast('Strict mode needs Timer or Pomodoro');
      if (k === 'uninstallProtection' && !u[k] && !perm.deviceAdmin) { ui.wantAdmin = 'ultra'; return openSheet({ type: 'uninstall' }); }
      u[k] = !u[k]; persist();
    },
    startNow() { if (S.ultra.strict && !permsOk() && needsBlocking()) toast('Blocking is not active, so strict mode only locks this screen.'); startSession(); ui.stack = []; },
    takeBreak, endBreak,
    pause() {
      const a = S.active; if (!a) return;
      if (a.paused) { togglePause(); return setSheet(null); }
      togglePause(); setSheet({ type: 'giveup' });
    },
    stayFocused() { if (S.active?.paused) togglePause(); setSheet(null); },
    stopNow() { setSheet(null); finishSession(false); },
    blockedList() { setSheet({ type: 'blocked' }); loadApps().then(render); },
    allowedApps() { setSheet({ type: 'allowed' }); loadApps().then(render); },
    launch(pkg) { native('launchApp', { pkg }); },
    themes() { setSheet({ type: 'themes' }); },
    setTheme(id) { S.theme = id; save(); setSheet(null); },
    cheer() { ui.q = (ui.q || 0) + 1; render(); },
    tagSheet() { setSheet({ type: 'tags' }); },
    setTag(t) { S.tag = t; if (S.active) S.active.tag = t; save(); setSheet(null); },
    saveTag() { const v = (root.querySelector('#rfTagInput')?.value || '').trim(); if (v && !S.tags.includes(v)) S.tags.push(v); if (v) { S.tag = v; if (S.active) S.active.tag = v; save(); } setSheet(null); },
    // app picker
    pickApps() { ctxNow(); ui.pick = { sel: new Set(blockedOf()) }; ui.query = ''; openSheet({ type: 'apps' }); loadApps().then(render); },
    pickToggle(pkg) { const s = ui.pick.sel; s.has(pkg) ? s.delete(pkg) : s.add(pkg); pickUpdate(); },
    pickGroup(k) { const items = apps.filter(a => catOf(a.pkg) === k), all = items.every(a => ui.pick.sel.has(a.pkg)); items.forEach(a => all ? ui.pick.sel.delete(a.pkg) : ui.pick.sel.add(a.pkg)); pickUpdate(); },
    collapse(k) { ui.collapsed[k] = !ui.collapsed[k]; pickUpdate(); },
    pickDone() { const arr = [...ui.pick.sel]; if (O()) O().blocked = arr; else { S.blocked = arr; save(); } ui.pick = null; closeSheet(); },
    webTog(k) { S.web[k] = !S.web[k]; save(); render(); },
    allowedSites() { openSheet({ type: 'allowedSites' }); },
    addAllowed() { const s = parseSite('#rfSite'); if (!validSite(s)) return toast('Enter a site like example.com'); if (!S.web.allowed.includes(s)) S.web.allowed.push(s); save(); render(); },
    delAllowed(s) { S.web.allowed = S.web.allowed.filter(x => x !== s); save(); render(); },
    catPick(pkg) { setSheet({ type: 'cat', pkg }); },
    setCat(arg) { const [pkg, c] = arg.split('|'); S.categories[pkg] = c; save(); setSheet(null); },
    // wheel + breaks
    wheelFocus() { ui.wheel = { kind: 'focus', h: Math.floor(S.timer.focusMin / 60), m: S.timer.focusMin % 60 }; openSheet({ type: 'wheel' }); },
    wheelLimit() { ui.wheel = { kind: 'limit', h: Math.floor(ui.limit.limitMin / 60), m: ui.limit.limitMin % 60 }; openSheet({ type: 'wheel' }); },
    wheelOk() {
      const w = ui.wheel, mins = Math.max(5, w.h * 60 + w.m);
      if (w.kind === 'focus') { S.timer.focusMin = mins; save(); } else ui.limit.limitMin = mins;
      closeSheet();
    },
    breakSheet() { ctxNow(); openSheet({ type: 'break' }); },
    breakDurSheet() { ctxNow(); openSheet({ type: 'breakDur' }); },
    breakCount(a) { step(breakOf(), 'breaks', dir(a), 0, 12, 1); persist(); },
    setBreakDur(m) { breakOf().breakMin = Number(m); if (!O()) save(); closeSheet(); },
    // schedules
    newSched() { ui.ctx = 'sched'; ui.sched = { isNew: true, id: uid(), name: 'Study Schedule', enabled: true, from: 1080, to: 1200, days: [1, 2, 3, 4, 5], blocked: [...S.blocked], strict: false, blockHome: false, blockNotifications: false, youtubeStudy: false, uninstallProtection: false, pausedUntil: 0, breakUntil: 0, breaks: 4, breakMin: 5, alarmOn: false, alarmPoster: 0 }; nav('schedEdit'); },
    editSched(id) { const s = S.schedules.find(x => x.id === id); if (!s) return; ui.ctx = 'sched'; ui.sched = Object.assign({ breaks: 4, breakMin: 5, alarmOn: false, alarmPoster: 0, breakUntil: 0 }, JSON.parse(JSON.stringify(s))); nav('schedEdit'); },
    renameSched() { openSheet({ type: 'name' }); },
    saveName() { const v = (root.querySelector('#rfNameInput')?.value || '').trim(); if (v) ui.sched.name = v.slice(0, 40); closeSheet(); },
    addSuggested(arg) { const [name, from, to] = arg.split('|'); S.schedules.push({ id: uid(), name, enabled: false, from: Number(from), to: Number(to), days: [1, 2, 3, 4, 5], blocked: [...S.blocked], strict: false, blockHome: false, blockNotifications: false, youtubeStudy: false, pausedUntil: 0, breakUntil: 0, breaks: 4, breakMin: 5, alarmOn: false, alarmPoster: 0 }); save(); toast(name + ' added. Turn it on when ready.'); },
    schedDay(d) { const i = Number(d), a = ui.sched.days; a.includes(i) ? a.splice(a.indexOf(i), 1) : a.push(i); a.sort(); render(); },
    schedFlag(k) { ui.sched[k] = !ui.sched[k]; render(); },
    saveSched() {
      const d = ui.sched;
      if (!d.days.length) return toast('Pick at least one day');
      if (d.from === d.to) return toast('Start and end time must differ');
      const rec = { ...d }; delete rec.isNew;
      const i = S.schedules.findIndex(x => x.id === d.id); i >= 0 ? S.schedules[i] = rec : S.schedules.push(rec);
      save(); ui.sched = null; ui.ctx = 'session'; ui.tab = 'schedule'; nav('home'); toast('Schedule saved');
    },
    schedToggle(id) {
      const s = S.schedules.find(x => x.id === id), now = Date.now(); if (!s) return;
      if (s.enabled && !(s.pausedUntil > now)) { ui.pauseSel = 'today'; return setSheet({ type: 'pause', id }); }
      s.enabled = true; s.pausedUntil = 0; save(); render();
    },
    pauseSel(k) { ui.pauseSel = k; render(); },
    pauseSched() {
      const s = S.schedules.find(x => x.id === ui.sheet?.id), now = Date.now(); if (!s) return;
      if (ui.pauseSel === 'today') s.pausedUntil = addDays(startOfDay(now), 1); else if (ui.pauseSel === '7') s.pausedUntil = now + 7 * DAY; else s.enabled = false;
      save(); setSheet(null); toast('Schedule saved');
    },
    delSchedId(id) { S.schedules = S.schedules.filter(x => x.id !== id); save(); setSheet(null); },
    schedBreak(id) {
      const s = S.schedules.find(x => x.id === id), now = Date.now(); if (!s || s.breakUntil > now || brkUsed(s) >= (s.breaks || 0)) return;
      s.breaksDay = dayKey(now); s.breaksUsed = brkUsed(s) + 1; s.breakUntil = now + (s.breakMin || 5) * MIN; save(); render();
    },
    posters() { openSheet({ type: 'posters' }); },
    setPoster(i) { ui.sched.alarmPoster = Number(i); render(); },
    previewPoster() { ui.preview = ui.sched.alarmPoster || 0; render(); },
    closePreview() { ui.preview = null; render(); },
    // limits / shorts / sites
    newLimit() { ui.query = ''; ui.pick = { sel: new Set() }; setSheet({ type: 'limitApps' }); loadApps().then(() => { const l = root.querySelector('#rfPickList'); if (l) l.innerHTML = limitAppRows(apps); }); },
    addLimitFor(pkg) {
      const ex = S.limits.find(l => l.pkg === pkg);
      ui.limit = Object.assign({ pkg, limitMin: 60, emergency: 0, remind: true, strict: false, isNew: !ex }, ex || {}, { isNew: !ex });
      setSheet({ type: 'limit' });
    },
    editLimit(pkg) { ACT.addLimitFor(pkg); },
    limEmerg(a) { step(ui.limit, 'emergency', dir(a), 0, 9, 1); render(); },
    limRemind() { ui.limit.remind = !ui.limit.remind; render(); },
    limStrict() { ui.limit.strict = !ui.limit.strict; render(); },
    saveLimit() { const l = { pkg: ui.limit.pkg, limitMin: ui.limit.limitMin, emergency: ui.limit.emergency, strict: ui.limit.strict, remind: ui.limit.remind }; const i = S.limits.findIndex(x => x.pkg === l.pkg); i >= 0 ? S.limits[i] = l : S.limits.push(l); save(); setSheet(null); },
    delLimit() { S.limits = S.limits.filter(x => x.pkg !== ui.limit.pkg); save(); setSheet(null); },
    shortsAsk(k) { setSheet({ type: 'shorts', key: k }); },
    shortsSet(arg) { const [k, f] = arg.split(':'); S.shorts[k] = true; S.shorts[k === 'youtube' ? 'ytFirst' : 'igFirst'] = f === '1'; save(); setSheet(null); toast((k === 'youtube' ? 'YouTube Shorts' : 'IG Reels') + ' blocked'); },
    shortsOff(k) { S.shorts[k] = false; save(); setSheet(null); },
    sitesSheet() { setSheet({ type: 'sites' }); },
    addSite() { const s = parseSite('#rfSite'); if (!validSite(s)) return toast('Enter a site like example.com'); if (!S.sites.includes(s)) S.sites.push(s); save(); render(); },
    delSite(s) { S.sites = S.sites.filter(x => x !== s); save(); render(); },
    protect(k) {
      if (k === 'uninstall' && !S.protect.uninstall && !perm.deviceAdmin) { ui.wantAdmin = 'protect'; return setSheet({ type: 'uninstall' }); }
      S.protect[k] = !S.protect[k]; save(); render();
    },
    // stats
    statsMode(m) { ui.statsMode = m; render(); },
    statsFilter(f) { ui.statsFilter = f; render(); },
    statsShift(a) { ui.statsDate = addDays(ui.statsDate, dir(a) * (ui.statsMode === 'weekly' ? 7 : 1)); statsLoad(); },
    // stamps
    book() { ui.bookDay = ''; nav('book'); },
    bookShift(a) { const d = bookDays(), cur = ui.bookDay && d.includes(ui.bookDay) ? ui.bookDay : d[d.length - 1], i = d.indexOf(cur) + dir(a); if (i >= 0 && i < d.length) { ui.bookDay = d[i]; render(); } },
    stampOpts(id) { setSheet({ type: 'stampOpts', id }); },
    delStamp(id) { S.stamps = S.stamps.filter(x => x.id !== id); save(); setSheet(null); },
    newStamp() { ui.camErr = ''; nav('cam'); },
    toStamp() { ACT.newStamp(); },
    camClose() { ui.summary = null; nav(ui.summary === null && S.active ? 'session' : 'home'); },
    camFlip() { camFacing = camFacing === 'environment' ? 'user' : 'environment'; stopCamera(); startCamera(); },
    camPick() { camInput().click(); },
    shoot,
    camBack() { nav('cam'); },
    stampFilter(f) { ui.stamp.filter = f; ui.stamp.preview = makeStamp(stampImg, f, ui.stamp.border, stampLabel()); render(); },
    stampBorder(v) { ui.stamp.border = v === '1'; ui.stamp.preview = makeStamp(stampImg, ui.stamp.filter, ui.stamp.border, stampLabel()); render(); },
    saveStamp() {
      const id = uid(), now = Date.now();
      S.stamps.unshift({ id, date: now, img: ui.stamp.preview, minutes: Math.round((ui.summary?.focusMs || 0) / MIN) });
      ui.stamp = null; stampImg = null; ui.summary = null; save();
      ui.bookDay = dayKey(now); ui.fall = true; ui.fallId = id; nav('book');
      setTimeout(() => { ui.fall = false; }, 1400);
    },
    retake() { nav('cam'); },
    why() { ui.why = !ui.why; render(); },
    adminAllow() { native('requestDeviceAdmin'); },
    permAccessibility() { native('openAccessibilitySettings'); },
    permUsage() { native('openUsageAccessSettings'); },
    permNotif() { native('openNotificationListenerSettings'); },
    permAdmin() { native('requestDeviceAdmin'); },
    permAdminOff() { native('removeDeviceAdmin').then(() => refreshStatus().then(render)); }
  };

  function back() {
    if (ui.preview !== null && ui.preview !== undefined) { ui.preview = null; render(); return true; }
    if (ui.sheet) { if (ui.sheet.type === 'apps' && ui.pick) { ACT.pickDone(); return true; } closeSheet(); return true; }
    const parents = { history: 'home', perms: 'home', summary: 'home', book: 'home', cam: 'home', stampEdit: 'cam', session: 'home', schedEdit: 'home' };
    if (ui.view === 'schedEdit') { ui.tab = 'schedule'; ui.ctx = 'session'; }
    if (ui.view === 'cam') ui.summary = null;
    if (parents[ui.view]) { nav(parents[ui.view]); return true; }
    return false;
  }

  root.addEventListener('click', ev => {
    const el = ev.target.closest?.('[data-act]'); if (!el || !root.contains(el)) return;
    const fn = ACT[el.dataset.act]; if (typeof fn === 'function') fn(el.dataset.arg, el, ev);
  });
  root.addEventListener('input', ev => {
    const k = ev.target?.dataset?.in; if (k !== 'query') return;
    ui.query = ev.target.value;
    if (ui.sheet?.type === 'apps' || ui.sheet?.type === 'limitApps') pickUpdate();
    else if (ui.view === 'home' && ui.tab === 'stats') { const m = statsModel(), l = root.querySelector('#rfStatList'); if (l) l.innerHTML = statList(m.list, m.weekly); }
  });
  root.addEventListener('change', ev => {
    const k = ev.target?.dataset?.in;
    if (k === 'schedFrom' && ui.sched) { ui.sched.from = fromTimeInput(ev.target.value); render(); }
    if (k === 'schedTo' && ui.sched) { ui.sched.to = fromTimeInput(ev.target.value); render(); }
  });
  let wheelTimer = 0;
  root.addEventListener('scroll', ev => {
    const w = ev.target; if (!w?.dataset?.wheel || !ui.wheel) return;
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(() => {
      const kids = [...w.children], idx = clamp(Math.round(w.scrollTop / 44), 0, kids.length - 1);
      if (w.dataset.wheel === 'h') ui.wheel.h = idx; else ui.wheel.m = idx * 5;
      kids.forEach((c, i) => c.classList.toggle('sel', i === idx));
    }, 70);
  }, true);

  // ---------------------------------------------------------------- lifecycle
  function open() {
    S = load();
    ui.sheet = null; ui.stack = []; ui.view = S.active ? 'session' : 'home'; ui.tab = ui.tab || 'focus';
    render();
    clearInterval(ticker); ticker = setInterval(tick, 1000);
    refreshStatus().then(async () => { applyAdmin(); await loadApps(); await loadUsage(addDays(startOfWeek(Date.now()), -7), Date.now()); save(); render(); });
    if (S.active) tick();
  }
  function close() { clearInterval(ticker); ticker = 0; stopCamera(); clearTimeout(ui.sumTimer); ui.sumTimer = 0; }
  document.addEventListener?.('visibilitychange', () => { if (!document.hidden && !root.classList.contains('hidden')) refreshStatus().then(() => { applyAdmin(); if (ui.view !== 'cam') render(); }); });
  pushConfig();

  window.ShytphoneRefocus = {
    open, close, back,
    _test: { fmtDur, fmtClock, buildSession, sessionFocusMs, scheduleActiveAt, nextScheduleStart, buildNativeConfig, focusByDay, categoryTotals, normalize, niceScale, POSTERS: () => POSTERS, state: () => S }
  };
})();
