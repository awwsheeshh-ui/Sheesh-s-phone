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
    sites: [], categories: {}, stamps: [], appNames: {}, theme: 'aurora',
    settings: { sfx: true, sfxVol: 0.8, music: 'off', musicVol: 0.5, anim: true, notifSound: true, stamps: true },
    profile: { name: '', since: 0 }, onboarded: false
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
    out.settings = Object.assign(defaults().settings, x.settings);
    out.profile = Object.assign(defaults().profile, x.profile);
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
      shorts: st.shorts, sites: st.sites, web: st.web, protect: st.protect, alarmSound: st.settings.notifSound !== false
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

  // ---------------------------------------------------------------- sound hooks, naming, achievements, reports
  const sfx = n => { try { window.RefocusFX?.sfx(n); } catch (_) {} };
  const musicApi = () => window.RefocusFX?.music;
  function applyFxConfig() { try { window.RefocusFX?.config({ sfx: S.settings.sfx !== false, sfxVol: S.settings.sfxVol, musicVol: S.settings.musicVol }); } catch (_) {} }
  function sessionName(ts) { const h = new Date(ts).getHours(); return (h < 5 ? 'Night' : h < 12 ? 'Morning' : h < 17 ? 'Afternoon' : h < 21 ? 'Evening' : 'Night') + ' session'; }
  const totalFocusMs = st => st.sessions.reduce((t, x) => t + x.focusMs, 0);
  function longestStreak(st) {
    const days = [...new Set(st.sessions.map(x => startOfDay(x.start)))].sort((a, b) => a - b);
    let best = 0, run = 0, prev = 0;
    days.forEach(d => { run = prev && Math.round((d - prev) / DAY) === 1 ? run + 1 : 1; best = Math.max(best, run); prev = d; });
    return best;
  }
  const ACHIEVEMENTS = [
    { id: 'f1', name: '1H FOCUS', kind: 'focus', goal: 1 * HOUR }, { id: 'f5', name: '5H FOCUS', kind: 'focus', goal: 5 * HOUR },
    { id: 'f10', name: '10H FOCUS', kind: 'focus', goal: 10 * HOUR }, { id: 'f25', name: '25H FOCUS', kind: 'focus', goal: 25 * HOUR },
    { id: 'f50', name: '50H FOCUS', kind: 'focus', goal: 50 * HOUR }, { id: 'f100', name: '100H FOCUS', kind: 'focus', goal: 100 * HOUR },
    { id: 's3', name: '3 DAY STREAK', kind: 'streak', goal: 3 }, { id: 's7', name: '7 DAY STREAK', kind: 'streak', goal: 7 }, { id: 's30', name: '30 DAY STREAK', kind: 'streak', goal: 30 },
    { id: 'p1', name: 'FIRST STAMP', kind: 'stamps', goal: 1 }, { id: 'p10', name: '10 STAMPS', kind: 'stamps', goal: 10 }
  ];
  function achievementState(a, st) {
    const v = a.kind === 'focus' ? totalFocusMs(st) : a.kind === 'streak' ? longestStreak(st) : st.stamps.length;
    return { ...a, value: v, done: v >= a.goal, frac: clamp(v / a.goal, 0, 1) };
  }
  const achievementLabel = a => a.kind === 'focus' ? fmtDur(Math.min(a.value, a.goal)) + ' / ' + fmtDur(a.goal) + ' focused' : a.kind === 'streak' ? Math.min(a.value, a.goal) + ' / ' + a.goal + ' days' : Math.min(a.value, a.goal) + ' / ' + a.goal + ' stamps';
  /** Report for the last full Mon-Sun week, or null until one week has passed since the first session. */
  function weeklyReport(st, now) {
    const first = st.sessions.reduce((m, x) => Math.min(m, x.start), Infinity);
    if (!isFinite(first)) return null;
    const wk = startOfWeek(now) - 7 * DAY, end = wk + 7 * DAY;
    if (first >= end) return null;
    const list = st.sessions.filter(x => x.start >= wk && x.start < end), prevList = st.sessions.filter(x => x.start >= wk - 7 * DAY && x.start < wk);
    const total = list.reduce((t, x) => t + x.focusMs, 0), prev = prevList.reduce((t, x) => t + x.focusMs, 0);
    const byDay = {}, byTag = {}; list.forEach(x => { const k = dayKey(x.start); byDay[k] = (byDay[k] || 0) + x.focusMs; byTag[x.tag] = (byTag[x.tag] || 0) + x.focusMs; });
    const best = Object.entries(byDay).sort((a, b) => b[1] - a[1])[0], top = Object.entries(byTag).sort((a, b) => b[1] - a[1])[0];
    return { from: wk, total, sessions: list.length, days: Object.keys(byDay).length, bestDay: best ? best[0] : '', bestMs: best ? best[1] : 0, topTag: top ? top[0] : '', change: prev ? Math.round((total - prev) / prev * 100) : null };
  }
  const nextReportDate = st => { const first = st.sessions.reduce((m, x) => Math.min(m, x.start), Infinity); return isFinite(first) ? startOfWeek(first) + 7 * DAY : startOfWeek(Date.now()) + 7 * DAY; };

  // ---------------------------------------------------------------- persistence
  function pushConfig() { if (plugin()) native('setConfig', { config: buildNativeConfig(S, Date.now()) }); }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (_) { toast('Storage is full. Delete some stamps.'); }
    // Lets the Autonomous Journal pick up new sessions without Re-Focus being open (read-only listeners).
    try { window.dispatchEvent(new CustomEvent('shytphone-refocus-changed')); } catch (_) {}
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
    ui.sheet = null; ui.stack = []; ui.view = 'session'; ui.wasBreak = false; ui.phaseKey = undefined;
    if (!S.profile.since) S.profile.since = now;
    applyFxConfig(); sfx('start');
    if (S.settings.music && S.settings.music !== 'off') musicApi()?.play(S.settings.music);
    save(); render();
  }
  function finishSession(completed) {
    const a = S.active; if (!a) return;
    const now = Date.now(), focusMs = sessionFocusMs(a, now);
    S.active = null; save();
    musicApi()?.stop(); sfx('bell');
    const rec = { id: a.id, start: a.start, end: Math.min(now, a.endsAt || now), tag: a.tag, mode: a.mode, focusMs, completed, offMs: a.offMs || 0, breaks: a.breaksUsed || 0 };
    ui.sheet = null; ui.stack = [];
    if (focusMs < 30000) { ui.review = null; nav('home'); toast('Session was too short to save'); return; }
    ui.review = { rec, name: sessionName(rec.start), note: '', tag: a.tag, prod: null, dist: null };
    ui.view = 'splash'; render();
    setTimeout(() => { if (ui.view === 'splash') nav('review'); }, 950);
    sessionUsage(rec).then(u => {
      if (!ui.review || ui.review.rec.id !== rec.id) return;
      ui.review.prod = u.productive; ui.review.dist = u.distracting;
      const p = root.querySelector('#rfProd'), d = root.querySelector('#rfDist');
      if (p) p.textContent = u.productive === null ? '--' : fmtDur(u.productive); if (d) d.textContent = u.distracting === null ? '--' : fmtDur(u.distracting);
    });
  }
  async function sessionUsage(rec) {
    const r = await native('getUsage', { start: rec.start, end: rec.end });
    if (!r || !r.granted) return { productive: null, distracting: null };
    const t = { distracting: 0, productive: 0, other: 0 };
    (r.days || []).forEach(d => { const c = categoryTotals(d.apps); t.distracting += c.distracting; t.productive += c.productive; t.other += c.other; });
    return { productive: t.productive, distracting: t.distracting };
  }
  function takeBreak() {
    const a = S.active, now = Date.now(); if (!a || a.paused || a.breakUntil > now || a.mode === 'pomodoro') return;
    if (a.mode === 'timer' && a.breaksUsed >= a.breaks) return toast('No breaks left');
    const dur = a.breakMin * MIN;
    a.breakUntil = now + dur; a.breaksUsed++; a.offMs += dur;
    if (a.mode === 'timer') a.endsAt += dur;
    ui.wasBreak = true; sfx('breakStart');
    save(); render();
  }
  function endBreak() {
    const a = S.active, now = Date.now(); if (!a || a.breakUntil <= now) return;
    const rest = a.breakUntil - now;
    a.offMs -= rest; if (a.mode === 'timer') a.endsAt -= rest; a.breakUntil = 0;
    ui.wasBreak = false; sfx('breakEnd');
    save(); render();
  }
  function togglePause() {
    const a = S.active, now = Date.now(); if (!a || a.breakUntil > now) return;
    if (!a.paused) { a.paused = true; a.pausedAt = now; sfx('pause'); musicApi()?.pause(); }
    else {
      sfx('resume'); musicApi()?.resume();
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
    const brk = a.breakUntil > now || !!(currentPhase(a, now) && !currentPhase(a, now).focus);
    if (ui.phaseKey !== key) {
      if (ui.phaseKey !== undefined && ui.wasBreak !== brk) sfx(brk ? 'breakStart' : 'breakEnd');
      ui.wasBreak = brk; ui.phaseKey = key; return render();
    }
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
    return '<div class="rf-homehead"><button class="rf-avatar" data-act="profile" aria-label="Profile">' + rumi(42, 'idle') + '</button></div>' +
      '<div class="rf-scroll">' + permBanner() +
      (a ? '<button class="rf-card" data-act="goSession"><div class="rf-row"><div class="rf-grow"><strong>Focus session running</strong><div class="rf-dim">' + esc(a.tag) + ' · ' + fmtDur(sessionFocusMs(a, now)) + ' so far</div></div><span class="rf-badge">Return</span></div></button>' : '') +
      '<button type="button" class="rf-ringbtn" data-act="history">' + bigRing(done / goal, 260, 36, fmtDur(done), 'Focus goal ' + fmtDur(goal), homeAnim(done, goal)) + '</button>' +
      '<button class="rf-card rf-st" data-act="tab" data-arg="stats"><div class="rf-row sb"><div><strong class="rf-med">' + (perm.usageAccess ? fmtDur(total) : '--') + '</strong><div class="rf-dim">Screen Time</div></div>' + svgI('chev', 18) + '</div>' +
      '<div class="rf-bar3"><i style="flex:' + (t.productive / sum || .33) + ';background:#7ed957"></i><i style="flex:' + (t.distracting / sum || .33) + ';background:#ff8a1f"></i><i style="flex:' + (t.other / sum || .33) + ';background:#3a3d3a"></i></div></button>' +
      '<button class="rf-card rf-stamp-card" data-act="book"><div><strong>Stamp Book</strong><div class="rf-dim">' + S.stamps.length + ' stamps collected</div></div><span class="rf-bookart">' + bookArt() + '</span></button>' +
      (sch ? '<div class="rf-label">Upcoming schedule</div><div class="rf-card rf-schcard"><div class="rf-row"><span class="rf-schico">' + svgI(sch.s.from < 720 ? 'sun' : sch.s.from < 1020 ? 'cloud' : 'moon', 22) + '</span><div class="rf-grow"><strong>' + esc(sch.s.name) + '</strong><div class="rf-dim">' + fmtTod(sch.s.from) + ' – ' + fmtTod(sch.s.to) + '</div></div>' + pill(sch) + '</div>' +
        (actv && actv.s.breaks ? '<button class="rf-btn mini" data-act="schedBreak" data-arg="' + actv.s.id + '"' + (left <= 0 || actv.s.breakUntil > now ? ' disabled' : '') + '>' + (actv.s.breakUntil > now ? 'On break · ' + fmtDur(actv.s.breakUntil - now) : 'Take a break (' + Math.max(0, left) + ' left)') + '</button>' : '') + '</div>' : '') +
      '</div>' + (a ? '' : '<div class="rf-ctawrap"><button class="rf-cta" data-act="openStart">Start focus timer<span class="go">' + svgI('play', 20) + '</span></button></div>') + navBar();
  }
  function homeAnim(done, goal) { if (ui.homeRingDone || S.settings.anim === false) { ui.homeRingDone = true; return null; } ui.homeRingDone = true; return { f0: 0, f1: done / goal, ms0: 0, ms1: done, dur: 1200 }; }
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
      default: { const x = sheetExtra(s); inner = x.inner; cls = x.cls || ''; break; }
      case 'stampOpts': inner = '<h3 class="c">Stamp</h3><button class="rf-btn" data-act="closeSheet">Keep it</button><button class="rf-linkbtn danger" data-act="delStamp" data-arg="' + s.id + '">Remove stamp</button>'; break;
    }
    return '<div class="rf-back' + (ui.sheetEnter ? ' enter' : '') + '" data-act="backdrop"><div class="rf-sheet ' + cls + '" data-sheet>' + inner + '</div></div>';
  }
  const previewLayer = () => ui.preview === undefined || ui.preview === null ? '' : '<div class="rf-preview" data-act="closePreview">' + poster(ui.preview, 'full') + '<button class="rf-btn" style="max-width:240px">Dismiss</button></div>';

  // ---------------------------------------------------------------- Rumi (replaces the green doll), rings, confetti
  function rumi(size, expr) {
    const A = window.ShytCompanionArt;
    if (A && typeof A.svg === 'function') {
      try {
        const svg = A.svg().replace(/sc-g-/g, 'rfm-g-').replace(/data-expr="[a-z]+"/, 'data-expr="' + (expr || 'idle') + '"');
        return '<span class="rf-rumi" style="width:' + size + 'px;height:' + size + 'px">' + svg + '</span>';
      } catch (_) {}
    }
    return mascot(size);
  }
  /** Thick goal ring with the arrow marker. `anim` = {f0, ms0, ms1, dur} plays a fill animation after render. */
  function bigRing(frac, size, stroke, big, small, anim) {
    const f = clamp(anim ? anim.f0 : frac, 0, 1), c = size / 2, r = (size - stroke) / 2, len = 2 * Math.PI * r, ang = f * 360;
    const mx = c + r * Math.sin(ang * Math.PI / 180), my = c - r * Math.cos(ang * Math.PI / 180), mr = stroke * 0.55;
    const attrs = ' data-len="' + len + '" data-c="' + c + '" data-r="' + r + '"' + (anim ? ' data-anim="1" data-f0="' + anim.f0 + '" data-f1="' + clamp(anim.f1, 0, 1) + '" data-ms0="' + anim.ms0 + '" data-ms1="' + anim.ms1 + '" data-dur="' + (anim.dur || 1300) + '"' : '');
    return '<svg class="rf-bigring" viewBox="0 0 ' + size + ' ' + size + '"' + attrs + '><circle cx="' + c + '" cy="' + c + '" r="' + r + '" fill="none" stroke="#252825" stroke-width="' + stroke + '"/>' +
      '<circle class="rf-arc" cx="' + c + '" cy="' + c + '" r="' + r + '" fill="none" stroke="#7ed957" stroke-width="' + stroke + '" stroke-linecap="round" stroke-dasharray="' + (len * f) + ' ' + len + '" transform="rotate(-90 ' + c + ' ' + c + ')"/>' +
      '<g class="rf-marker" transform="translate(' + mx + ' ' + my + ') rotate(' + ang + ')"><circle r="' + mr + '" fill="#7ed957"/><path d="M-' + mr * .45 + ' 0h' + mr * .9 + 'M' + mr * .05 + ' -' + mr * .4 + 'l' + mr * .4 + ' ' + mr * .4 + 'l-' + mr * .4 + ' ' + mr * .4 + '" stroke="#12320b" stroke-width="' + mr * .22 + '" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g>' +
      '<text class="rf-ringtext" x="50%" y="' + (c + (small ? 2 : size * .08)) + '" font-size="' + Math.round(size * .17) + '" font-weight="700">' + esc(anim ? fmtDur(anim.ms0) : big) + '</text>' +
      (small ? '<rect x="' + (c - size * .2) + '" y="' + (c + size * .07) + '" width="' + size * .4 + '" height="' + size * .075 + '" rx="' + size * .037 + '" fill="#ffffff10"/><text x="50%" y="' + (c + size * .125) + '" font-size="' + Math.round(size * .04) + '" opacity=".65">' + esc(small) + '</text>' : '') + '</svg>';
  }
  function animateRing(svg, done) {
    const arc = svg.querySelector('.rf-arc'), mk = svg.querySelector('.rf-marker'), txt = svg.querySelector('.rf-ringtext');
    const len = +svg.dataset.len, c = +svg.dataset.c, r = +svg.dataset.r, f0 = +svg.dataset.f0, f1 = +svg.dataset.f1, m0 = +svg.dataset.ms0, m1 = +svg.dataset.ms1, dur = +svg.dataset.dur;
    const t0 = performance.now(), ease = t => 1 - Math.pow(1 - t, 3);
    const frame = now => {
      const k = clamp((now - t0) / dur, 0, 1), e = ease(k), f = f0 + (f1 - f0) * e, ang = f * 360;
      arc.setAttribute('stroke-dasharray', (len * f) + ' ' + len);
      mk.setAttribute('transform', 'translate(' + (c + r * Math.sin(ang * Math.PI / 180)) + ' ' + (c - r * Math.cos(ang * Math.PI / 180)) + ') rotate(' + ang + ')');
      if (txt) txt.textContent = fmtDur(m0 + (m1 - m0) * e);
      if (k < 1) requestAnimationFrame(frame); else if (done) done();
    };
    requestAnimationFrame(frame);
  }
  function confetti(n) {
    const host = root.querySelector('.rf-screen'); if (!host || S.settings.anim === false) return;
    const cols = ['#7ed957', '#ffd23f', '#ff8a1f', '#f49bb4', '#7ab8ff'];
    const box = document.createElement('div'); box.className = 'rf-confetti';
    for (let i = 0; i < (n || 36); i++) {
      const p = document.createElement('i');
      p.style.cssText = 'left:' + (10 + Math.random() * 80) + '%;background:' + cols[i % cols.length] + ';--dx:' + ((Math.random() - 0.5) * 220).toFixed(0) + 'px;--r:' + (Math.random() * 720 - 360).toFixed(0) + 'deg;animation-delay:' + (Math.random() * 0.25).toFixed(2) + 's;animation-duration:' + (1.3 + Math.random() * 0.9).toFixed(2) + 's';
      box.appendChild(p);
    }
    host.appendChild(box); setTimeout(() => box.remove(), 2600);
  }

  // ---------------------------------------------------------------- screens: splash, review, ring
  const splashScreen = () => '<div class="rf-splash"><span class="rf-splash-ico">' + svgI('hourglass', 72) + '</span></div>';
  const tagColors = ['#ffd23f', '#4c8bf5', '#9b9b98', '#7ed957', '#ff8a1f', '#f49bb4'];
  const tagColor = t => tagColors[Math.max(0, S.tags.indexOf(t)) % tagColors.length];
  function reviewScreen() {
    const r = ui.review; if (!r) return homeScreen();
    const rec = r.rec, tm = t => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).toLowerCase();
    const chip = (c, id, v, label) => '<div class="rf-revchip"><i style="background:' + c + '"></i><div><b id="' + id + '">' + (v === null ? '--' : fmtDur(v)) + '</b><span>' + label + '</span></div></div>';
    const night = /Night|Evening/.test(r.name) || new Date(rec.start).getHours() >= 17 || new Date(rec.start).getHours() < 5;
    return '<div class="rf-review"><div class="rf-revhead"><div class="rf-dim2" style="justify-content:center">Total focus</div><div class="rf-huge">' + fmtDur(rec.focusMs) + '</div><div class="rf-dim" style="text-align:center">' + tm(rec.start) + ' - ' + tm(rec.end) + '</div></div>' +
      '<div class="rf-revchips">' + chip('#7ed957', 'rfProd', r.prod, 'Productive') + chip('#ff8a1f', 'rfDist', r.dist, 'Distracting') + '</div>' +
      '<label class="rf-field2"><span class="ic">' + svgI(night ? 'moon' : 'sun', 20) + '</span><input type="text" data-in="revName" maxlength="40" placeholder="Session name" value="' + esc(r.name) + '"></label>' +
      '<label class="rf-field2"><span class="ic">' + svgI('menu', 18) + '</span><input type="text" data-in="revNote" maxlength="200" placeholder="What did you focus on? Add notes here" value="' + esc(r.note) + '"></label>' +
      '<button class="rf-field2 tagrow" data-act="revTag"><span class="ic">' + svgI('note', 18) + '</span><span class="rf-grow">Tag</span><span class="rf-tagchip"><i style="background:' + tagColor(r.tag) + '"></i>' + esc(r.tag) + '</span>' + svgI('chev', 16) + '</button>' +
      '<div class="rf-revfoot"><button class="rf-btn" data-act="saveReview">Save</button><button class="rf-linkbtn danger" data-act="deleteReview">Delete</button></div></div>';
  }
  function ringScreen() {
    const g = ui.ring || { from: 0, to: 0, added: 0 }, goal = S.goalMin * MIN, pct = Math.round(g.to / goal * 100);
    const head = pct >= 100 ? 'Daily goal reached!' : g.from === 0 ? 'Great start' : 'Keep going';
    const sub = pct >= 100 ? 'You hit your ' + fmtDur(goal) + ' goal today' : pct + '% of today’s goal is done';
    return '<div class="rf-ringscreen"><div class="rf-sumtop">' + fmtDur(g.added) + '</div>' +
      bigRing(g.to / goal, 250, 34, fmtDur(g.to), 'Focus goal ' + fmtDur(goal), S.settings.anim === false ? null : { f0: g.from / goal, f1: g.to / goal, ms0: g.from, ms1: g.to, dur: 1700 }) +
      '<div class="rf-ringmsg"><b>' + head + '</b><span>' + sub + '</span></div><div class="rf-ringbtn2"><button class="rf-btn" data-act="ringNext">Continue</button></div></div>';
  }

  // ---------------------------------------------------------------- first-run permission setup (permissions only)
  const OB = [
    { key: 'accessibility', icon: 'block', title: 'Allow blocking', label: 'Accessibility service', required: true, ok: () => perm.accessibility, open: 'openAccessibilitySettings',
      text: 'Re-Focus needs the Accessibility service to see which app is open, so it can block the apps you choose while you focus. It never reads what you type.',
      steps: ['Tap “Installed apps” (or “Downloaded apps”)', 'Tap “Re-Focus app blocker”', 'Turn on “Use Re-Focus app blocker”', 'Tap “Allow”'],
      note: 'If the switch is greyed out: open App info, tap ⋮ (top right) and choose “Allow restricted settings”, then try again.', appInfo: true },
    { key: 'usage', icon: 'chart', title: 'See your screen time', label: 'Usage access', required: true, ok: () => perm.usageAccess, open: 'openUsageAccessSettings',
      text: 'Usage access lets Re-Focus show your screen time and stats and enforce daily app limits. It stays on this phone.',
      steps: ['Find “Sheesh’s Phone” in the list', 'Tap it', 'Turn on “Permit usage access”'], note: '' },
    { key: 'notif', icon: 'notif', title: 'Quiet blocked apps', label: 'Notification access', required: false, ok: () => perm.notificationListener, open: 'openNotificationListenerSettings',
      text: 'Optional. Lets Re-Focus silence notifications from blocked apps while you focus. Only the app name is used, never the message.',
      steps: ['Find “Sheesh’s Phone” in the list', 'Turn on notification access', 'Tap “Allow”'], note: '' },
    { key: 'admin', icon: 'lock', title: 'Protect from uninstall', label: 'Device admin', required: false, ok: () => perm.deviceAdmin, open: 'requestDeviceAdmin',
      text: 'Optional. While you focus, Android will not let Re-Focus be uninstalled. You can turn it off any time in Permissions.',
      steps: ['Read the screen that opens', 'Tap “Activate this device admin app”'], note: '' },
    { key: 'camera', icon: 'flip', title: 'Stamp your desk', label: 'Camera', required: false, ok: () => !!S.settings.cameraOk, open: 'camera',
      text: 'Optional. The camera is only used to take the desk photo for your stamp after a session.',
      steps: ['Tap “Allow” when Android asks'], note: '' }
  ];
  const obPending = () => OB.findIndex(o => !o.ok());
  function onboardScreen() {
    const ob = ui.ob || { i: 0 }, st = OB[ob.i];
    const bar = '<div class="rf-obbar">' + OB.map((_, i) => '<i class="' + (i < ob.i ? 'done' : i === ob.i ? 'cur' : '') + '"></i>').join('') + '</div>';
    if (!st) {
      return '<div class="rf-ob">' + bar + '<div class="rf-obbody center"><span class="rf-obdone">' + svgI('check', 44) + '</span><h1>You’re all set</h1><p>Re-Focus is ready. You can change any of this later in Settings.</p>' +
        '<div class="rf-card rf-obsum">' + OB.map(o => '<div class="rf-row sb"><span>' + o.label + '</span><b class="' + (o.ok() ? 'g' : 'd') + '">' + (o.ok() ? 'Allowed' : 'Skipped') + '</b></div>').join('') + '</div></div>' +
        '<div class="rf-obfoot"><button class="rf-btn" data-act="obFinish">Start using Re-Focus</button></div></div>';
    }
    const ok = st.ok();
    return '<div class="rf-ob">' + bar + '<div class="rf-obbody"><span class="rf-obico' + (ok ? ' ok' : '') + '">' + svgI(ok ? 'check' : st.icon, 34) + '</span><h1>' + st.title + '</h1><p>' + st.text + '</p>' +
      '<div class="rf-card rf-obrow"><span>' + st.label + (st.required ? '' : ' <em>(optional)</em>') + '</span>' + (ok ? '<span class="rf-okpill">' + svgI('check', 14) + ' Allowed</span>' : '<button class="rf-allow" data-act="obAllow">Allow</button>') + '</div></div>' +
      '<button class="rf-why2" data-act="obWhy">' + svgI('shield', 16) + ' Why these permissions? ' + svgI(ob.why ? 'down' : 'chev', 14) + '</button>' + (ob.why ? '<div class="rf-dim" style="padding:0 20px 10px">Android keeps these behind special switches so apps cannot get them silently. Re-Focus only uses them to block apps you pick, show your stats and protect your focus time. Nothing leaves your phone.</div>' : '') +
      '<div class="rf-obfoot"><button class="rf-btn" data-act="obNext"' + (st.required && !ok ? ' disabled' : '') + '>' + (st.required && !ok ? 'Allow to continue' : 'Continue') + '</button>' + (!st.required && !ok ? '<button class="rf-linkbtn" data-act="obSkip">Skip for now</button>' : '') + '</div></div>';
  }
  function guideSheet(key) {
    const st = OB.find(o => o.key === key) || OB[0];
    return '<h3>How to allow it</h3><div class="rf-dim c" style="margin:4px 0 12px">' + st.label + '</div><div class="rf-steps">' + st.steps.map((t, i) => '<div class="rf-step"><b>' + (i + 1) + '</b><span>' + t + '</span></div>').join('') + '</div>' +
      (st.note ? '<div class="rf-note">' + st.note + '</div>' : '') + (st.appInfo ? '<button class="rf-btn ghost" data-act="obAppInfo">Open App info</button>' : '') + '<button class="rf-btn" data-act="obGo" data-arg="' + st.key + '">Got it!</button>';
  }

  // ---------------------------------------------------------------- profile & settings
  function profileName() {
    if (S.profile.name) return S.profile.name;
    try { const p = JSON.parse(localStorage.getItem(prefix + 'shytphone-rumi-home-profile-v1') || 'null'); if (p && p.userName) return p.userName; } catch (_) {}
    return 'You';
  }
  function profileScreen() {
    const total = totalFocusMs(S), ach = ACHIEVEMENTS.map(a => achievementState(a, S)), show = ach.filter(a => !a.done).sort((a, b) => b.frac - a.frac).slice(0, 2).concat(ach.filter(a => a.done).slice(-1)).slice(0, 3), rep = weeklyReport(S, Date.now());
    const since = S.profile.since || (S.sessions[0] && S.sessions[0].start) || Date.now();
    const badge = a => '<div class="rf-badge2 ' + (a.done ? 'done' : '') + '"><span class="hex">' + svgI(a.done ? 'check' : 'hourglass', 22) + '</span><b>' + a.name + '</b><div class="rf-pbar"><i style="width:' + Math.round(a.frac * 100) + '%"></i></div><em>' + achievementLabel(a) + '</em></div>';
    return '<div class="rf-prohead"><button class="rf-back-btn" data-act="back" aria-label="Back">' + svgI('back', 22) + '</button><button class="rf-back-btn" data-act="settings" aria-label="Settings">' + svgI('menu', 20) + '</button><div class="rf-rumiwrap">' + rumi(150, 'happy') + '</div></div>' +
      '<div class="rf-scroll"><div class="rf-pname"><h2>' + esc(profileName()) + '</h2><button class="rf-plain" data-act="editName" aria-label="Edit name">' + svgI('pencil', 16) + '</button></div><div class="rf-dim">Focusing since ' + new Date(since).toLocaleDateString([], { month: 'short', year: 'numeric' }) + '</div>' +
      '<div class="rf-sech">Overview</div><div class="rf-card"><div class="rf-row"><span class="rf-bigico">' + svgI('hourglass', 22) + '</span><div><div class="rf-dim">Total Time Focused</div><b class="rf-med">' + fmtDur(total) + '</b></div></div><div class="rf-row" style="margin-top:12px;gap:8px"><div class="rf-mini2"><b>' + S.sessions.length + '</b><span>Sessions</span></div><div class="rf-mini2"><b>' + longestStreak(S) + '</b><span>Best streak</span></div><div class="rf-mini2"><b>' + S.stamps.length + '</b><span>Stamps</span></div></div></div>' +
      '<div class="rf-sec"><h3>Your Achievements</h3><button class="rf-greenlink" data-act="achAll">View all</button></div><div class="rf-badges">' + show.map(badge).join('') + '</div>' +
      '<div class="rf-sec"><h3>Weekly Reports</h3></div>' + (rep ? '<div class="rf-card"><div class="rf-row sb"><strong>' + new Date(rep.from).toLocaleDateString([], { day: 'numeric', month: 'short' }) + ' – ' + new Date(rep.from + 6 * DAY).toLocaleDateString([], { day: 'numeric', month: 'short' }) + '</strong>' + (rep.change === null ? '' : '<span class="rf-vs">' + (rep.change >= 0 ? '↑ ' : '↓ ') + Math.abs(rep.change) + '%</span>') + '</div><div class="rf-row" style="margin-top:12px;gap:8px"><div class="rf-mini2"><b>' + fmtDur(rep.total) + '</b><span>Focused</span></div><div class="rf-mini2"><b>' + rep.sessions + '</b><span>Sessions</span></div><div class="rf-mini2"><b>' + rep.days + '</b><span>Active days</span></div></div>' + (rep.topTag ? '<div class="rf-dim" style="margin-top:10px">Top tag: ' + esc(rep.topTag) + (rep.bestDay ? ' · Best day: ' + new Date(rep.bestDay + 'T00:00:00').toLocaleDateString([], { weekday: 'long' }) + ' (' + fmtDur(rep.bestMs) + ')' : '') + '</div>' : '') + '</div>' :
        '<div class="rf-card"><div class="rf-dim2" style="display:block;text-align:center;padding:8px">Your first weekly report will be available on ' + new Date(nextReportDate(S)).toLocaleDateString([], { month: 'short', day: 'numeric' }) + '</div></div>') + '</div>';
  }
  function settingsScreen() {
    const row = (title, sub, act, value) => '<button class="rf-srow" data-act="' + act + '"><div class="rf-grow"><strong>' + title + '</strong>' + (sub ? '<div class="rf-dim">' + sub + '</div>' : '') + '</div>' + (value ? '<span class="rf-dim2">' + value + '</span>' : '') + svgI('chev', 16) + '</button>';
    const tog = (title, sub, key) => '<div class="rf-srow"><div class="rf-grow"><strong>' + title + '</strong>' + (sub ? '<div class="rf-dim">' + sub + '</div>' : '') + '</div>' + sw(S.settings[key] !== false, 'setTog', key) + '</div>';
    return top('Settings', true) + '<div class="rf-scroll"><div class="rf-sgroup">' + row('Permissions', 'Accessibility, usage, notifications, device admin', 'perms') + row('Run permission setup again', '', 'obRestart') + '</div>' +
      '<div class="rf-sgroup">' + tog('Sound effects', 'Chimes, stamps and the camera shutter', 'sfx') + row('Focus music', 'Plays while a session runs', 'musicSheet', window.RefocusFX ? RefocusFX.musicName(S.settings.music) : 'Off') + tog('Alarm reminder sound', 'Plays with schedule alarm reminders', 'notifSound') + tog('Animations', 'Ring fills, stamp book and screen transitions', 'anim') + tog('Stamp photo after sessions', 'Offer the desk camera after you save a session', 'stamps') + '</div>' +
      '<div class="rf-sgroup">' + row('Daily focus goal', '', 'goalSheet', fmtDur(S.goalMin * MIN)) + row('Stamp Book', S.stamps.length + ' stamps collected', 'book') + '</div>' +
      '<div class="rf-sgroup">' + row('Share Re-Focus with a friend', '', 'shareApp') + '</div>' +
      '<div class="rf-sgroup">' + '<button class="rf-srow danger" data-act="resetAsk"><div class="rf-grow"><strong>Reset Re-Focus data</strong><div class="rf-dim">Deletes sessions, schedules, stamps and settings</div></div>' + svgI('trash', 18) + '</button></div>' +
      '<div class="rf-dim c" style="padding:14px">Re-Focus · part of Sheesh’s Phone</div></div>';
  }

  // ---------------------------------------------------------------- focus session (can't be exited while it runs)
  function sessionScreen() {
    const a = S.active; if (!a) return homeScreen();
    const now = Date.now(), onBreak = a.breakUntil > now, phase = currentPhase(a, now), pBreak = phase && !phase.focus, brk = onBreak || pBreak;
    const label = brk ? 'Break time' : a.mode === 'stopwatch' ? 'Stopwatch' : a.mode === 'pomodoro' ? 'Pomodoro ' + (phase?.round || 1) + '/' + (phase?.rounds || 1) : 'Timer';
    const n = streak(), expr = ui.rumiHappy ? 'happy' : a.paused ? 'sleeping' : brk ? 'sleepy' : 'idle';
    const bubble = a.paused ? 'You have paused the timer. Tap on the timer anytime to resume.' : QUOTES[(Math.floor(a.start / MIN) + (ui.q || 0)) % QUOTES.length];
    const circle = a.paused ?
      '<button class="rf-circle paused" data-act="pause"><div class="rf-tagbtn dim">' + esc(a.tag) + '</div><div class="rf-lbl">' + label + '</div><div class="rf-clock dim" id="rfClock">' + clockText(a, now) + '</div></button>' :
      '<div class="rf-circle ' + (brk ? 'break' : '') + '">' + (brk ? '' : '<button class="rf-tagbtn" data-act="tagSheet">' + esc(a.tag) + ' ' + svgI('down', 14) + '</button>') + '<div class="rf-lbl">' + label + '</div><div class="rf-clock" id="rfClock">' + clockText(a, now) + '</div>' +
      (brk || a.mode === 'pomodoro' ? '' : '<button class="rf-mini" data-act="takeBreak">Take a break</button>') + '</div>';
    const buttons = onBreak ? '<button class="rf-pause" data-act="endBreak">End break time</button>' :
      a.paused ? '<div class="rf-pauserow"><button class="rf-pause ghost" data-act="stopAsk">Stop Focus</button><button class="rf-pause solid" data-act="pause">Resume</button></div>' : '<button class="rf-pause" data-act="pause">Pause</button>';
    return '<div class="rf-stage"><div class="rf-themebg">' + (window.RefocusFX ? RefocusFX.themeHtml(S.theme) : '') + '</div><div class="rf-shade"></div>' +
      '<div class="rf-toppill"><span class="ico">' + svgI('note', 18) + '</span><span>' + (n ? 'Focus streak: ' + n + (n === 1 ? ' day' : ' days') : 'Start your streak today!') + '</span></div>' +
      '<div class="rf-dots"><i class="on"></i><i></i></div>' + circle + '<div class="rf-bubble">' + esc(bubble) + '</div>' +
      '<div class="rf-stage-bar"><button data-act="sessMenu" aria-label="Menu">' + svgI('menu', 20) + '</button><button class="rf-mascot" data-act="cheer" aria-label="Rumi">' + rumi(60, expr) + '</button><button data-act="blockedList" aria-label="Blocked apps">' + svgI(a.ultra.strict ? 'lock' : 'block', 20) + '</button></div>' +
      buttons + '<button class="rf-allowed" data-act="allowedApps"><i></i>Open allowed apps</button></div>';
  }

  // ---------------------------------------------------------------- stamp book with the stamp-flying animation
  const sealSvg = () => '<svg class="rf-sealsvg" viewBox="0 0 100 100"><defs><path id="rfSealPath" d="M50 50 m-35 0 a35 35 0 1 1 70 0 a35 35 0 1 1 -70 0"/></defs><circle cx="50" cy="50" r="47" fill="none" stroke="#2f9e44" stroke-width="3"/><circle cx="50" cy="50" r="42" fill="none" stroke="#2f9e44" stroke-width="1.2"/><circle cx="50" cy="50" r="24" fill="none" stroke="#2f9e44" stroke-width="1.2"/><text font-size="9.5" font-weight="700" fill="#2f9e44" letter-spacing="2.2"><textPath href="#rfSealPath" startOffset="0">CERTIFIED · RE-FOCUS · CERTIFIED · RE-FOCUS ·</textPath></text><g transform="translate(36 36) scale(1.2)" fill="none" stroke="#2f9e44" stroke-width="1.7" stroke-linecap="round"><path d="M7 3h10M7 21h10"/><path d="M8 3c0 5 4 6 4 9s-4 4-4 9M16 3c0 5-4 6-4 9s4 4 4 9"/></g></svg>';
  const rubberSvg = () => '<svg class="rf-rubbersvg" viewBox="0 0 90 120"><defs><radialGradient id="rfWood" cx="40%" cy="35%" r="70%"><stop offset="0" stop-color="#b5763f"/><stop offset=".6" stop-color="#7a4421"/><stop offset="1" stop-color="#4b2812"/></radialGradient></defs><rect x="36" y="58" width="18" height="46" rx="4" fill="#5a3216"/><ellipse cx="45" cy="104" rx="30" ry="9" fill="#2a1608"/><circle cx="45" cy="36" r="34" fill="url(#rfWood)"/><ellipse cx="34" cy="24" rx="12" ry="7" fill="#ffffff" opacity=".18"/></svg>';
  function bookScreen() {
    const days = bookDays(), key = ui.bookDay && days.includes(ui.bookDay) ? ui.bookDay : (days[days.length - 1] || dayKey(Date.now()));
    const i = days.indexOf(key), stamps = S.stamps.filter(s => dayKey(s.date) === key), by = focusByDay(S, Date.now()), ms = by[key] || 0;
    const prevKey = dayKey(addDays(new Date(key + 'T00:00:00').getTime(), -1)), prevMs = by[prevKey] || 0;
    const msg = ms > prevMs ? 'You beat yesterday.' : ms ? 'Keep it steady.' : 'A fresh page.';
    const slots = [[8, 8, -5], [52, 6, 4], [8, 40, 3], [50, 38, -4], [28, 66, 5], [60, 64, -3]];
    const d = new Date(key + 'T00:00:00'), isToday = key === dayKey(Date.now());
    const play = ui.bookPlay && !ui.bookPlay.done && ui.bookPlay.key === key ? ui.bookPlay : null;
    const lines = S.sessions.filter(s => dayKey(s.start) === key).sort((a, b) => a.start - b.start).slice(-3);
    return '<div class="rf-bookscreen"><button class="rf-back-btn abs" data-act="back" aria-label="Back">' + svgI('back', 22) + '</button>' +
      (play ? '<div class="rf-flystamp"><img alt="" src="' + play.img + '"></div>' : '') +
      '<div class="rf-book' + (play ? ' enter' : '') + '"><div class="rf-spine"></div><div class="rf-datetab">' + d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }) + '</div>' +
      '<div class="rf-booklines">' + lines.map((s, n) => '<div class="rf-bookline" data-full="' + esc((s.name || sessionName(s.start)) + ' · ' + fmtDur(s.focusMs)) + '">' + (play ? '' : esc((s.name || sessionName(s.start)) + ' · ' + fmtDur(s.focusMs))) + '</div>').join('') + '</div>' +
      stamps.map((s, n) => { const p = slots[n % slots.length], pend = play && play.id === s.id; return '<button class="rf-pasted' + (pend ? ' pending' : '') + '" data-act="stampOpts" data-arg="' + s.id + '" style="left:' + p[0] + '%;top:' + p[1] + '%;--rot:' + p[2] + 'deg;transform:rotate(' + p[2] + 'deg)"><img alt="Stamp" src="' + s.img + '"></button>'; }).join('') +
      (stamps.length ? '<span class="rf-seal' + (play ? ' hidden' : '') + '">' + sealSvg() + '</span>' : '') + (play ? '<span class="rf-rubber">' + rubberSvg() + '</span>' : '') +
      '<div class="rf-bookfoot"><div class="rf-dim2">' + (isToday ? 'Studied today' : 'Studied') + '</div><div class="rf-hl"><span>' + fmtDur(ms) + '</span></div><div class="rf-bookmsg">' + msg + '<br>Small gap, big habit.</div></div></div>' +
      (play ? '<div class="rf-bookbtns" id="rfBookBtns"><button class="rf-btn" data-act="bookDone">Save</button><button class="rf-sharebtn" data-act="shareStamp" aria-label="Share">' + svgI('share', 20) + '</button></div>' :
        '<div class="rf-booknav"><button data-act="bookShift" data-arg="-1"' + (i <= 0 ? ' disabled' : '') + '>' + svgI('back', 20) + '</button><span class="rf-dim2">' + (days.length ? (i + 1) + ' / ' + days.length : 'No pages yet') + '</span><button data-act="bookShift" data-arg="1"' + (i < 0 || i >= days.length - 1 ? ' disabled' : '') + '>' + svgI('chev', 20) + '</button></div>' +
        (S.stamps.length ? '' : '<div class="rf-empty">After a focus session you can stamp your desk.</div>') + '<button class="rf-btn bookbtn" data-act="newStamp">Add a stamp</button>') + '</div>';
  }
  /** Timeline: book slides in, text types out, the stamp flies onto the page, the rubber stamp presses the seal. */
  function playBook() {
    const bp = ui.bookPlay; if (!bp || bp.running) return; bp.running = true;
    const q = s => root.querySelector(s), later = (ms, fn) => setTimeout(() => { if (ui.view === 'book' && ui.bookPlay === bp) fn(); }, ms);
    const finish = () => { bp.done = true; const b = q('#rfBookBtns'); if (b) b.classList.add('show'); };
    if (S.settings.anim === false) { bp.done = true; render(); return; }
    sfx('paper');
    later(900, () => { // typewriter
      q('.rf-booklines')?.querySelectorAll('.rf-bookline').forEach(el => { const full = el.dataset.full || ''; let k = 0; const iv = setInterval(() => { k++; el.textContent = full.slice(0, k); if (k % 3 === 0) sfx('tick'); if (k >= full.length) clearInterval(iv); }, 38); });
    });
    later(1900, () => { // stamp flies to its slot
      const fly = q('.rf-flystamp'), slot = q('.rf-pasted.pending'), scr = q('.rf-bookscreen'); if (!fly || !slot || !scr) return;
      const fr = fly.getBoundingClientRect(), sr = slot.getBoundingClientRect(), pr = scr.getBoundingClientRect();
      fly.style.setProperty('--tx', (sr.left - fr.left) + 'px'); fly.style.setProperty('--ty', (sr.top - fr.top) + 'px'); fly.style.setProperty('--ts', (sr.width / fr.width).toFixed(3));
      fly.classList.add('go'); sfx('whoosh');
      setTimeout(() => { if (ui.view !== 'book') return; fly.remove(); slot.classList.remove('pending'); slot.classList.add('land'); sfx('stamp'); q('.rf-book')?.classList.add('rf-shake'); }, 780);
    });
    later(3100, () => { // rubber stamp presses the seal
      const rub = q('.rf-rubber'), seal = q('.rf-seal'); if (!rub || !seal) return finish();
      rub.classList.add('down');
      setTimeout(() => { if (ui.view !== 'book') return; sfx('stamp'); seal.classList.remove('hidden'); seal.classList.add('pop'); q('.rf-book')?.classList.add('rf-shake'); }, 320);
      setTimeout(() => { rub.classList.remove('down'); rub.classList.add('up'); }, 760);
      setTimeout(finish, 1200);
    });
  }

  // ---------------------------------------------------------------- extra sheets
  Object.assign(ICONS, {
    share: '<circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8.2 11l7.6-4M8.2 13l7.6 4"/>',
    music: '<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>',
    spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z"/>'
  });
  const menuRow = (icon, title, value, act) => '<button class="rf-row2" data-act="' + act + '"><span class="rf-rowico">' + svgI(icon, 20) + '</span><span class="rf-grow">' + title + '</span><span class="rf-dim2">' + esc(value) + ' ' + svgI('chev', 16) + '</span></button>';
  function sheetExtra(s) {
    const FXr = window.RefocusFX;
    switch (s.type) {
      case 'sessMenu': return { inner: '<div class="rf-card rf-rows">' + menuRow('music', 'Music', FXr ? FXr.musicName(S.settings.music) : 'Off', 'musicSheet') + menuRow('spark', 'Themes', FXr ? FXr.themeName(S.theme) : '', 'themesSheet') + menuRow('block', 'Blocked Apps', S.blocked.length + ' Apps', 'blockedList') + '</div>' };
      case 'themes': return { cls: 'tall', inner: '<h3>Themes</h3>' + ['Nature', 'Cozy'].map(g => '<div class="rf-label">' + g + '</div><div class="rf-themes">' + (FXr ? FXr.themes : []).filter(t => t.group === g).map(t => '<button class="' + (S.theme === t.id ? 'on' : '') + '" data-act="setTheme" data-arg="' + t.id + '"><span class="thumb">' + FXr.themeHtml(t.id) + '</span><span class="nm">' + t.name + '</span></button>').join('') + '</div>').join('') };
      case 'music': return { inner: '<h3>Music</h3><div class="rf-dim c" style="margin:2px 0 8px">Plays while a focus session runs</div>' + (FXr ? FXr.musicList : []).map(([id, name]) => radio(S.settings.music === id, name, '', 'musicPick', id)).join('') };
      case 'guide': return { inner: guideSheet(s.key) };
      case 'pname': return { inner: '<h3 class="c">Your name</h3><input type="text" id="rfNameInput2" maxlength="24" placeholder="Enter username" value="' + esc(S.profile.name) + '"><button class="rf-btn" data-act="savePname">Save</button>' };
      case 'ach': return { cls: 'tall', inner: '<h3>Achievements</h3>' + ACHIEVEMENTS.map(a => achievementState(a, S)).map(a => '<div class="rf-card rf-achrow"><span class="hex ' + (a.done ? 'done' : '') + '">' + svgI(a.done ? 'check' : 'hourglass', 20) + '</span><div class="rf-grow"><strong>' + a.name + '</strong><div class="rf-pbar"><i style="width:' + Math.round(a.frac * 100) + '%"></i></div><div class="rf-dim">' + achievementLabel(a) + '</div></div></div>').join('') };
      case 'resetAsk': return { inner: '<h3 class="c">Delete all Re-Focus data?</h3><div class="rf-dim c" style="margin:6px 0 4px">Sessions, schedules, limits, stamps and settings on this phone will be erased. This can’t be undone.</div><button class="rf-btn danger" data-act="resetDo">Delete everything</button><button class="rf-linkbtn" data-act="closeSheet">Cancel</button>' };
    }
    return { inner: '' };
  }

  // ---------------------------------------------------------------- locking (a running session can't be exited, like Regain)
  const locked = () => !!S.active;
  function nudge() {
    sfx('error'); const c = root.querySelector('.rf-circle'); if (c) { c.classList.remove('rf-shake'); void c.offsetWidth; c.classList.add('rf-shake'); }
    toast('Stop focusing to leave the timer');
  }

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
    sfx('shutter');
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
  const FULL = ['session', 'cam', 'stampEdit', 'book', 'splash', 'review', 'ring', 'onboard', 'profile'];
  function screen() {
    switch (ui.view) {
      case 'session': return sessionScreen();
      case 'splash': return splashScreen();
      case 'review': return reviewScreen();
      case 'ring': return ringScreen();
      case 'onboard': return onboardScreen();
      case 'profile': return profileScreen();
      case 'settings': return settingsScreen();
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
    const anim = S.settings.anim !== false, key = ui.view + '|' + (ui.view === 'home' ? ui.tab : '');
    const enter = key !== ui.prevKey; ui.prevKey = key;
    const sk = ui.sheet ? ui.sheet.type + ':' + ui.stack.length : '';
    ui.sheetEnter = anim && !!sk && sk !== ui.prevSheet; if (sk && sk !== ui.prevSheet) sfx('open'); ui.prevSheet = sk;
    root.classList.toggle('rf-full', FULL.includes(ui.view));
    root.classList.toggle('rf-session', ui.view === 'session');
    root.classList.toggle('rf-noanim', !anim);
    root.innerHTML = '<div class="rf-screen' + (enter && anim ? ' rf-enter' : '') + '" data-view="' + ui.view + '">' + screen() + '</div>' + sheet() + previewLayer() + (ui.toast ? '<div class="rf-toast">' + esc(ui.toast) + '</div>' : '');
    afterRender();
  }
  function afterRender() {
    root.querySelectorAll?.('.rf-wheel').forEach(w => {
      const k = w.dataset.wheel, idx = k === 'h' ? ui.wheel.h : ui.wheel.m / 5; w.scrollTop = idx * 44;
    });
    root.querySelectorAll?.('.rf-bigring[data-anim]').forEach(svg => animateRing(svg));
    if (ui.view === 'ring' && !ui.ringSeen) {
      ui.ringSeen = true; const g = ui.ring || {}, pct = (g.to || 0) / (S.goalMin * MIN);
      if (S.settings.anim !== false) { setTimeout(() => { if (ui.view === 'ring') sfx('sparkle'); }, 250); if (pct >= 1) setTimeout(() => { if (ui.view === 'ring') confetti(46); }, 1500); }
    }
    if (ui.view === 'cam') {
      const v = root.querySelector('#rfVideo');
      if (v && camStream) { v.srcObject = camStream; v.play?.(); } else startCamera();
    }
    if (ui.view === 'book' && ui.bookPlay && !ui.bookPlay.done) playBook();
    if (ui.sheet?.type === 'name') root.querySelector('#rfNameInput')?.focus();
    if (ui.sheet?.type === 'pname') root.querySelector('#rfNameInput2')?.focus();
    if (ui.sheet?.type === 'sites' || ui.sheet?.type === 'allowedSites') root.querySelector('#rfSite')?.focus();
  }
  // ---------------------------------------------------------------- actions
  const nav = view => {
    if (view !== 'cam') stopCamera();
    clearTimeout(ui.sumTimer); ui.sumTimer = 0;
    ui.view = view; ui.sheet = null; ui.stack = []; ui.preview = null; ui.homeRingDone = false; if (view === 'ring') ui.ringSeen = false; render();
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
    ui.tab = tab; ui.view = 'home'; ui.sheet = null; ui.stack = []; if (tab === 'focus') ui.homeRingDone = false; render();
    if (tab === 'stats' || tab === 'focus' || tab === 'blocks') { await loadApps(); await loadUsage(addDays(startOfWeek(Date.now()), -7), Date.now()); render(); }
  }
  function applyAdmin() {
    if (!ui.wantAdmin || !perm.deviceAdmin) return;
    if (ui.wantAdmin === 'ultra') S.ultra.uninstallProtection = true; else S.protect.uninstall = true;
    ui.wantAdmin = null; save(); ui.sheet = null; ui.stack = []; render(); toast('Uninstall protection is on');
  }
  async function askCamera() {
    try {
      const st = await navigator.mediaDevices.getUserMedia({ video: true }); st.getTracks().forEach(t => t.stop());
      S.settings.cameraOk = true; save(); ui.ob.waiting = true; onPermReturn();
    } catch (_) { toast('Camera permission was not granted'); }
  }
  function onPermReturn() {
    if (ui.view !== 'onboard' || !ui.ob || !ui.ob.waiting) return;
    const st = OB[ui.ob.i];
    if (st && st.ok()) {
      ui.ob.waiting = false; sfx('success'); toast(st.label + ' allowed');
      setTimeout(() => { if (ui.view === 'onboard' && OB[ui.ob.i] === st) { ui.ob.i++; render(); } }, 900);
    }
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
    pause() { if (!S.active) return; togglePause(); setSheet(null); },
    stopAsk() { setSheet({ type: 'giveup' }); },
    stayFocused() { if (S.active?.paused) togglePause(); setSheet(null); },
    stopNow() { setSheet(null); finishSession(false); },
    blockedList() { setSheet({ type: 'blocked' }); loadApps().then(render); },
    allowedApps() { setSheet({ type: 'allowed' }); loadApps().then(render); },
    launch(pkg) { native('launchApp', { pkg }); },
    sessMenu() { setSheet({ type: 'sessMenu' }); },
    themesSheet() { openSheet({ type: 'themes' }); },
    musicSheet() { openSheet({ type: 'music' }); },
    setTheme(id) { S.theme = id; save(); sfx('pop'); setSheet(null); },
    cheer() { ui.q = (ui.q || 0) + 1; ui.rumiHappy = true; sfx('pop'); render(); setTimeout(() => { ui.rumiHappy = false; if (ui.view === 'session') render(); }, 1400); },
    tagSheet() { setSheet({ type: 'tags' }); },
    setTag(t) { if (ui.review && ui.view === 'review') { ui.review.tag = t; return setSheet(null); } S.tag = t; if (S.active) S.active.tag = t; save(); setSheet(null); if (S.active) toast('Tag updated'); },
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
    // review / ring
    revTag() { openSheet({ type: 'tags' }); },
    saveReview() {
      const r = ui.review; if (!r) return;
      const rec = { ...r.rec, name: (r.name || '').trim() || sessionName(r.rec.start), note: (r.note || '').trim(), tag: r.tag };
      S.sessions.push(rec); save();
      const to = todayFocus(), same = dayKey(rec.start) === dayKey(Date.now());
      ui.ring = { from: same ? Math.max(0, to - rec.focusMs) : to, to, added: rec.focusMs }; ui.lastRec = rec; ui.review = null;
      sfx('success'); nav('ring');
    },
    deleteReview() { ui.review = null; sfx('close'); ui.tab = 'focus'; nav('home'); toast('Session deleted'); },
    // profile & settings
    profile() { nav('profile'); },
    settings() { nav('settings'); },
    editName() { setSheet({ type: 'pname' }); },
    savePname() { S.profile.name = (root.querySelector('#rfNameInput2')?.value || '').trim().slice(0, 24); save(); setSheet(null); },
    achAll() { setSheet({ type: 'ach' }); },
    setTog(k) { S.settings[k] = !(S.settings[k] !== false); applyFxConfig(); save(); render(); },
    musicPick(id) {
      S.settings.music = id; save(); applyFxConfig(); const m = musicApi(); if (!m) return render();
      clearTimeout(ui.prevT); if (id === 'off') m.stop(); else { m.play(id); if (!S.active) ui.prevT = setTimeout(() => { if (!S.active) m.stop(); }, 5000); }
      render();
    },
    async shareApp() { try { if (navigator.share) await navigator.share({ title: 'Re-Focus', text: 'I use Re-Focus to block distractions and study better.' }); else toast('Sharing isn’t available on this device'); } catch (_) {} },
    resetAsk() { setSheet({ type: 'resetAsk' }); },
    resetDo() { try { localStorage.removeItem(KEY); } catch (_) {} S = defaults(); S.onboarded = true; save(); musicApi()?.stop(); setSheet(null); ui.tab = 'focus'; nav('home'); toast('Re-Focus data deleted'); },
    // first-run permission setup
    obRestart() { ui.ob = { i: 0, why: false, waiting: false }; nav('onboard'); refreshStatus().then(() => { const p = obPending(); ui.ob.i = p < 0 ? OB.length : p; render(); }); },
    obWhy() { ui.ob.why = !ui.ob.why; render(); },
    obAllow() { setSheet({ type: 'guide', key: OB[ui.ob.i].key }); },
    obAppInfo() { native('openAppSettings'); },
    obGo(key) {
      setSheet(null); ui.ob.waiting = true;
      if (key === 'camera') return askCamera();
      const st = OB.find(o => o.key === key); if (st) native(st.open);
    },
    obNext() { sfx('tap'); ui.ob.i++; ui.ob.waiting = false; render(); },
    obSkip() { ui.ob.i++; ui.ob.waiting = false; render(); },
    obFinish() { S.onboarded = true; save(); sfx('success'); ui.tab = 'focus'; nav('home'); },
    // stats
    statsMode(m) { ui.statsMode = m; render(); },
    statsFilter(f) { ui.statsFilter = f; render(); },
    statsShift(a) { ui.statsDate = addDays(ui.statsDate, dir(a) * (ui.statsMode === 'weekly' ? 7 : 1)); statsLoad(); },
    // stamps
    book() { ui.bookDay = ''; ui.bookPlay = null; nav('book'); },
    bookShift(a) { const d = bookDays(), cur = ui.bookDay && d.includes(ui.bookDay) ? ui.bookDay : d[d.length - 1], i = d.indexOf(cur) + dir(a); if (i >= 0 && i < d.length) { ui.bookDay = d[i]; render(); } },
    stampOpts(id) { setSheet({ type: 'stampOpts', id }); },
    delStamp(id) { S.stamps = S.stamps.filter(x => x.id !== id); save(); setSheet(null); },
    newStamp() { ui.camErr = ''; nav('cam'); },
    toStamp() { ACT.newStamp(); },
    ringNext() { ui.summary = ui.lastRec || null; if (S.settings.stamps !== false) { ui.camErr = ''; nav('cam'); } else { ui.tab = 'focus'; nav('home'); } },
    camClose() { ui.summary = null; ui.tab = 'focus'; nav('home'); },
    camFlip() { camFacing = camFacing === 'environment' ? 'user' : 'environment'; stopCamera(); startCamera(); },
    camPick() { camInput().click(); },
    shoot,
    camBack() { nav('cam'); },
    stampFilter(f) { ui.stamp.filter = f; ui.stamp.preview = makeStamp(stampImg, f, ui.stamp.border, stampLabel()); render(); },
    stampBorder(v) { ui.stamp.border = v === '1'; ui.stamp.preview = makeStamp(stampImg, ui.stamp.filter, ui.stamp.border, stampLabel()); render(); },
    saveStamp() {
      const id = uid(), now = Date.now(), rec = ui.summary;
      S.stamps.unshift({ id, date: now, img: ui.stamp.preview, minutes: Math.round((rec?.focusMs || 0) / MIN), title: rec?.name || sessionName(now) });
      ui.stamp = null; stampImg = null; save();
      ui.bookDay = dayKey(now); ui.bookPlay = { id, key: dayKey(now), img: S.stamps[0].img, done: false };
      sfx('success'); nav('book');
    },
    bookDone() { ui.bookPlay = null; ui.summary = null; ui.tab = 'focus'; sfx('success'); nav('home'); },
    async shareStamp() {
      const st = S.stamps[0]; if (!st) return;
      try {
        if (!navigator.share) return toast('Sharing isn’t available on this device');
        const blob = await (await fetch(st.img)).blob(), file = new File([blob], 'refocus-stamp.' + (blob.type.split('/')[1] || 'png'), { type: blob.type });
        if (navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file], text: 'My Re-Focus stamp' }); else await navigator.share({ text: 'I focused ' + fmtDur(todayFocus()) + ' today with Re-Focus' });
      } catch (_) {}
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
    if (S.active) { nudge(); return true; }
    if (ui.view === 'onboard') { if (ui.ob && ui.ob.i > 0) { ui.ob.i--; ui.ob.waiting = false; render(); } else toast('Finish setup to continue'); return true; }
    if (ui.view === 'splash') return true;
    if (ui.view === 'review') { toast('Save or delete this session'); return true; }
    if (ui.view === 'ring') { ACT.ringNext(); return true; }
    const parents = { history: 'home', perms: 'home', book: 'home', cam: 'home', stampEdit: 'cam', schedEdit: 'home', profile: 'home', settings: 'profile' };
    if (ui.view === 'schedEdit') { ui.tab = 'schedule'; ui.ctx = 'session'; }
    if (ui.view === 'cam') ui.summary = null;
    if (ui.view === 'book') ui.bookPlay = null;
    if (parents[ui.view]) { nav(parents[ui.view]); return true; }
    return false;
  }

  const QUIET = new Set(['noop', 'backdrop', 'pickToggle', 'shoot', 'pause', 'takeBreak', 'endBreak', 'startNow', 'saveReview', 'ringNext', 'saveStamp', 'bookDone', 'obGo', 'obNext', 'cheer', 'setTheme', 'deleteReview', 'obFinish']);
  root.addEventListener('pointerdown', () => { try { window.RefocusFX?.unlock(); } catch (_) {} });
  root.addEventListener('click', ev => {
    const el = ev.target.closest?.('[data-act]'); if (!el || !root.contains(el)) return;
    const act = el.dataset.act;
    if (el.classList?.contains('rf-switch') && el.tagName === 'BUTTON') sfx(el.classList.contains('on') ? 'off' : 'on'); else if (!QUIET.has(act)) sfx('tap');
    const fn = ACT[act]; if (typeof fn === 'function') fn(el.dataset.arg, el, ev);
  });
  root.addEventListener('input', ev => {
    const k = ev.target?.dataset?.in; if (!k) return;
    if (k === 'revName' && ui.review) ui.review.name = ev.target.value;
    if (k === 'revNote' && ui.review) ui.review.note = ev.target.value;
    if (k !== 'query') return;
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
    S = load(); applyFxConfig();
    ui.sheet = null; ui.stack = []; ui.homeRingDone = false; ui.ringSeen = false;
    ui.view = S.active ? 'session' : (S.onboarded ? 'home' : 'onboard');
    if (ui.view === 'onboard') ui.ob = { i: 0, why: false, waiting: false };
    render();
    clearInterval(ticker); ticker = setInterval(tick, 1000);
    refreshStatus().then(async () => {
      applyAdmin();
      if (!S.onboarded && ui.view === 'onboard') {
        if (!perm.native) { S.onboarded = true; save(); nav('home'); } else { const p = obPending(); ui.ob.i = p < 0 ? OB.length : p; render(); }
      }
      await loadApps(); await loadUsage(addDays(startOfWeek(Date.now()), -7), Date.now()); save(); if (ui.view !== 'cam') render();
    });
    if (S.active) { tick(); if (S.settings.music && S.settings.music !== 'off') musicApi()?.play(S.settings.music); }
  }
  function close() { clearInterval(ticker); ticker = 0; stopCamera(); clearTimeout(ui.sumTimer); ui.sumTimer = 0; if (!S.active) musicApi()?.stop(); }
  document.addEventListener?.('visibilitychange', () => { if (!document.hidden && !root.classList.contains('hidden')) refreshStatus().then(() => { applyAdmin(); onPermReturn(); if (ui.view !== 'cam' && ui.view !== 'book') render(); }); });
  pushConfig();

  window.ShytphoneRefocus = {
    open, close, back, locked, nudge,
    /** Read-only copy of the saved sessions and daily focus goal, for the Autonomous Journal. */
    snapshot: () => ({ sessions: S.sessions.map(s => ({ ...s })), goalMin: S.goalMin }),
    _test: { fmtDur, fmtClock, buildSession, sessionFocusMs, scheduleActiveAt, nextScheduleStart, buildNativeConfig, focusByDay, categoryTotals, normalize, niceScale, POSTERS: () => POSTERS, sessionName, longestStreak, achievementState, ACHIEVEMENTS: () => ACHIEVEMENTS, weeklyReport, OB: () => OB, state: () => S }
  };
})();
